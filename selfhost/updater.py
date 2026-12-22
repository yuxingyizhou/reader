"""Reader host updater. Only fixed Compose operations and a pinned GHCR repository."""
import datetime
import gzip
import json
import os
from pathlib import Path
import re
import shutil
import socketserver
import subprocess
import sys
import threading
import time

STATE = Path('updates.json')
PINS = Path('compose.override.yaml')
SOCKET = Path('run/control.sock')
PREFIX = 'ghcr.io/yuxingyizhou/reader'
SERVICES = ('api', 'web')
LOCK = threading.RLock()
COMPOSE = ('docker', 'compose', '-f', 'compose.yaml', '-f', str(PINS))
CHANNELS = ('stable', 'main')


def atomic(path, value):
    tmp = path.with_suffix('.tmp')
    with tmp.open('w') as out:
        json.dump(value, out)
        out.flush()
        os.fsync(out)
    tmp.replace(path)


def run(*args, output=subprocess.PIPE, timeout=900):
    result = subprocess.run(args, stdout=output, timeout=timeout, check=True)
    return result.stdout.decode().strip() if output == subprocess.PIPE else None


def compose(*args, **kwargs):
    return run(*COMPOSE, *args, **kwargs)


def candidate(channel):
    if channel not in CHANNELS:
        raise ValueError()
    pair = {}
    for service in SERVICES:
        repo = PREFIX + '-' + service
        tag = repo + ':' + channel
        run('docker', 'pull', tag)
        meta = json.loads(run('docker', 'image', 'inspect', tag))[0]
        labels = meta['Config']['Labels']
        identity = dict(version=labels['org.opencontainers.image.version'],
                        revision=labels['org.opencontainers.image.revision'],
                        schema=labels['reader.schema'])
        pattern = r'v\d+\.\d+\.\d+' if channel == 'stable' else r'main-[0-9a-f]{10}'
        if (not re.fullmatch(pattern, identity['version']) or
                not re.fullmatch('[0-9a-f]{40}', identity['revision']) or
                not re.fullmatch('[0-9a-f]{64}', identity['schema']) or
                (pair and any(pair[k] != v for k, v in identity.items()))):
            raise ValueError('unmatched release')
        pair.update(identity)
        pair[service] = next(d for d in meta['RepoDigests']
                             if re.fullmatch(re.escape(repo) + '@sha256:[0-9a-f]{64}', d))
    return pair


def pin(pair):
    atomic(PINS, {'services': {
        'web': {'image': pair['web']},
        'api': {'image': pair['api'], 'group_add': [str(SOCKET.parent.stat().st_gid)],
                'volumes': ['./run:/run/reader-updater:ro']}}})


def start(pair):
    pin(pair)
    compose('up', '-d', '--no-deps', '--wait', '--wait-timeout', '90', *SERVICES)
    for service in SERVICES:
        container = compose('ps', '-q', service)
        actual = run('docker', 'inspect', '--format', '{{.Image}}', container)
        if actual != run('docker', 'image', 'inspect', '--format', '{{.Id}}', pair[service]):
            raise RuntimeError('image mismatch')
    for path in ('/', '/api/readyz'):
        compose('exec', '-T', 'web', 'wget', '-T', '10', '-qO-', '--header', 'Host: localhost', 'http://127.0.0.1' + path, timeout=20)


def backup(image):
    path = Path('backups') / str(time.time_ns())
    path.mkdir(parents=True)
    shutil.copyfile('.env', path / 'env')
    shutil.copyfile(PINS, path / 'pins.json')
    for name, command in [
        ('database.sql.gz', ['exec', '-T', 'db', 'sh', '-ec',
         'MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump -ureader --single-transaction '
         '--no-tablespaces --set-gtid-purged=OFF --hex-blob reader']),
        ('files.tar.gz', ['docker', 'run', '--rm', '--network=none', '--read-only',
                          '--volumes-from', compose('ps', '-a', '-q', 'api') + ':ro',
                          '--entrypoint', 'tar', image, '-C', '/data', '-cf', '-', '.'])
    ]:
        with gzip.open(path / name, 'wb', compresslevel=1) as out:
            # Stream instead of holding the database or EPUB archive in memory.
            with subprocess.Popen(command if command[0] == 'docker' else [*COMPOSE, *command], stdout=subprocess.PIPE) as proc:
                try:
                    while chunk := proc.stdout.read(1024 * 1024):
                        if shutil.disk_usage(path).free < 256 * 1024**2:
                            raise RuntimeError('backup space exhausted')
                        out.write(chunk)
                except BaseException:
                    proc.kill()
                    raise
                if proc.wait():
                    raise RuntimeError('backup failed')
        with gzip.open(path / name, 'rb') as data:
            if not data.read(512):
                raise RuntimeError('empty backup')
            while data.read(1024 * 1024):
                pass
    (path / 'complete').touch()
    return path.name


def initial(pair, channel):
    return dict(enabled=True, current=pair, channel=channel, auto=False, hour=4,
                checked=0, latest=None, previous=[], history=[], stage='idle',
                pending=None, failed=None, lastDay='', lastBackup=None)


def image_preview(state):
    # Inventory only. Docker shares layers, so logical sizes are not reclaimable bytes.
    pinned = set()
    for pair in [state['current'], *state['previous'], state.get('latest'), state.get('pending')]:
        if pair:
            pinned.update(pair[k] for k in SERVICES)
    containers = run('docker', 'ps', '-aq', timeout=3).split()
    used = set(run('docker', 'container', 'inspect', '--format', '{{.Image}}',
                   *containers, timeout=4).split()) if containers else set()
    ids = run('docker', 'image', 'ls', '-aq', '--no-trunc', '--filter',
              'reference=' + PREFIX + '-*', timeout=3).split()
    if not ids:
        return dict(count=0, size=0, candidates=0, candidateSize=0)
    lines = run('docker', 'image', 'inspect', '--format',
                '{{.Id}} {{.Size}} {{json .RepoDigests}} {{json .RepoTags}}',
                *sorted(set(ids)), timeout=5)
    sizes, candidates = [], []
    repos = {PREFIX + '-' + k for k in SERVICES}
    for line in lines.splitlines():
        ident, size, raw = line.split(' ', 2)
        digests, offset = json.JSONDecoder().raw_decode(raw)
        tags = json.loads(raw[offset:]) or []
        refs = set(digests or []) | set(tags)
        if not any(ref.split('@')[0].split(':')[0] in repos for ref in refs):
            continue
        sizes.append(int(size))
        if (ident not in used and not tags and digests and not pinned.intersection(refs)
                and all(ref.split('@')[0] in repos for ref in digests)):
            candidates.append(int(size))
    return dict(count=len(sizes), size=sum(sizes), candidates=len(candidates),
                candidateSize=sum(candidates))


def storage_preview(state):
    disk = shutil.disk_usage('.')
    folders = sorted((p for p in Path('backups').glob('*')
                      if p.name.isdigit() and not p.is_symlink() and p.is_dir()), reverse=True)
    total = extra = complete = partial = 0
    for folder in folders:
        size = sum(p.stat().st_size for p in folder.iterdir()
                   if not p.is_symlink() and p.is_file())
        total += size
        if (folder / 'complete').is_file():
            complete += 1
            if complete > 3:
                extra += size
        else:
            partial += 1
    try:
        images = image_preview(state)
    except (OSError, ValueError, subprocess.SubprocessError):
        images = None
    return dict(total=disk.total, free=disk.free, used=disk.used, backups=total,
                complete=complete, partial=partial, extra=extra, images=images)


class Manager:
    def __init__(self):
        self.state = json.loads(STATE.read_text())
        self.busy = False

    def save(self, **changes):
        with LOCK:
            new = {**self.state, **changes}
            atomic(STATE, new)
            self.state = new

    def finish(self, event, **changes):
        entry = dict(time=int(time.time()), event=event, version=changes.get('current', self.state['current'])['version'])
        self.save(stage='idle', history=[entry, *self.state['history'][:19]], **changes)

    def switch(self, target, *, library_migration=False):
        old = self.state['current']
        if library_migration:
            # Explicit operator upgrade only. No schema exceptions in the HTTP or timer paths.
            if (old['schema'], target['schema']) != (
                'd4e1cca6f947f3d2b70e929bd170c60f1f1607fde2b2cc79f8e375239433699b',
                '4bc065a301bb32663c93309de7463afe40e39735ad91a9d1ccc95495697d29e7',
            ):
                raise ValueError('Unexpected schema pair, refusing library migration')
        elif target['schema'] != old['schema']:
            raise ValueError('manual migration required')
        for service in SERVICES:
            try:
                run('docker', 'image', 'inspect', target[service])
            except subprocess.CalledProcessError:
                run('docker', 'pull', target[service])
        if shutil.disk_usage('.').free < 512 * 1024**2:
            raise RuntimeError('disk full')
        self.save(stage='stopping', pending=target)
        compose('stop', 'web', 'api')
        self.save(stage='backup')
        name = backup(old['api'])
        self.save(stage='starting', lastBackup=name)
        start(target)
        previous = [old] + [p for p in self.state['previous'] if p != target]
        self.finish('installed', current=target, previous=previous[:3], pending=None, failed=None)
        # Never prune unrelated images on the host.
        for path in sorted(Path('backups').glob('*/complete'), reverse=True)[3:]:
            shutil.rmtree(path.parent, ignore_errors=True)

    def recover(self):
        try:
            self.save(stage='recovering')
            compose('up', '-d', '--wait', '--no-recreate', 'db')
            start(self.state['current'])
            self.finish('restored', failed=self.state['pending'], pending=None)
        except Exception:
            self.save(stage='manual')
            print('Recovery failed. Inspect Compose services.', flush=True)

    def work(self, action, target):
        try:
            self.save(stage='checking' if action == 'check' else 'pulling')
            if action == 'check':
                pair = candidate(self.state['channel'])
                self.save(stage='idle', latest=pair, checked=int(time.time()))
            else:
                self.switch(target)
        except Exception as error:
            print('Update failed:', self.state['stage'], type(error).__name__, flush=True)
            if self.state['pending']:
                self.recover()
            else:
                self.finish('failed', **({'latest': None, 'checked': int(time.time())} if action == 'check' else {}))
        finally:
            with LOCK:
                self.busy = False

    def request(self, data):
        with LOCK:
            s = self.state
            action = data['action']
            if action == 'status':
                return s
            if self.busy or s['stage'] != 'idle':
                raise ValueError()
            if action == 'storage':
                return storage_preview(s)
            if action == 'settings':
                channel, auto, hour = data['channel'], data['auto'], data['hour']
                if channel not in CHANNELS or type(auto) != bool or type(hour) != int or not 0 <= hour <= 23:
                    raise ValueError()
                reset = dict(latest=None, checked=0) if channel != s['channel'] else {}
                self.save(channel=channel, auto=auto, hour=hour, **reset)
                return self.state
            target = None
            if action in ('install', 'rollback'):
                options = [s['latest']] if action == 'install' else s['previous']
                target = next((p for p in options if p and p['api'] == data['api'] and p['web'] == data['web']), None)
                if not target or target == s['current'] or target['schema'] != s['current']['schema']:
                    raise ValueError()
                if action == 'rollback':
                    self.save(auto=False)
            elif action != 'check':
                raise ValueError()
            self.busy = True
            threading.Thread(target=self.work, args=(action, target)).start()
            return {'accepted': True}

    def tick(self, now):
        with LOCK:
            s = self.state
            if self.busy or s['stage'] != 'idle':
                return
            if now.timestamp() - s['checked'] >= 21600:
                self.request({'action': 'check'})
                return
            target = s['latest']
            day = now.date().isoformat()
            if (s['auto'] and now.hour == s['hour'] and s['lastDay'] != day and target
                    and target != s['current'] and target != s['failed']
                    and target['schema'] == s['current']['schema']):
                self.save(lastDay=day)
                self.request(dict(action='install', api=target['api'], web=target['web']))

class Handler(socketserver.StreamRequestHandler):
    timeout = 4

    def handle(self):
        try:
            result = self.server.manager.request(json.loads(self.rfile.readline(2048)))
        except Exception:
            result = {'error': {'code': 'UPDATE_REJECTED'}}
        self.wfile.write(json.dumps(result).encode())


def serve():
    manager = Manager()
    if manager.state['pending']:
        manager.recover()
    elif manager.state['stage'] != 'idle':
        manager.finish('failed')
    SOCKET.unlink(missing_ok=True)
    with socketserver.UnixStreamServer(str(SOCKET), Handler) as server:
        os.chown(SOCKET, 0, SOCKET.parent.stat().st_gid)
        SOCKET.chmod(0o660)
        server.manager = manager
        server.timeout = 1
        while True:
            server.handle_request()
            manager.tick(datetime.datetime.now())


def main(args):
    os.umask(0o077)
    if len(args) == 2 and args[0] == 'init' and not STATE.exists() and not PINS.exists():
        channel = args[1]
        pair = candidate(channel)
        pin(pair)
        atomic(STATE, initial(pair, channel))
        compose('up', '-d', '--wait', 'db')
        start(pair)
    elif len(args) == 2 and args[0] == 'migrate-library':
        # Run from the installation directory with reader-updater.service stopped.
        manager = Manager()
        if manager.state['stage'] != 'idle' or manager.state['pending']:
            raise SystemExit('Update already in progress')
        if run('systemctl', 'show', 'reader-updater.service', '-p', 'ActiveState', '--value') != 'inactive':
            raise SystemExit('Stop reader-updater.service first')
        target = candidate('main')
        if target['revision'] != args[1]:
            raise SystemExit('Unexpected main revision')
        try:
            manager.switch(target, library_migration=True)
        except Exception:
            if manager.state['pending']:
                manager.recover()
            raise
        manager.save(latest=target, checked=int(time.time()))
    elif args == ['serve']:
        serve()
    elif args == ['recover']:
        # Operator stops the systemd service before emergency recovery.
        manager = Manager()
        manager.save(auto=False)
        manager.recover()
        if manager.state['stage'] != 'idle':
            raise SystemExit(1)
    else:
        raise SystemExit('Expected init stable|main, serve or recover')


if __name__ == '__main__':
    main(sys.argv[1:])
