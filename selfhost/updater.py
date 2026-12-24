"""Reader host updater. Only fixed Compose operations and a pinned GHCR repository."""
import datetime
import gzip
import hashlib
import socket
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


def candidate(channel, revision=None):
    if channel not in CHANNELS:
        raise ValueError()
    pair = {}
    for service in SERVICES:
        repo = PREFIX + '-' + service
        tag = repo + ':' + (channel+'-'+revision[:10] if revision else channel)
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


def image_preview(state, removable=None):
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
            if removable is not None:
                removable[ident] = sorted(digests)
            candidates.append(int(size))
    return dict(count=len(sizes), size=sum(sizes), candidates=len(candidates),
                candidateSize=sum(candidates))


POLICY = dict(keep=3, failedDays=7)
JOURNAL = Path('.rss-migration.json')
BACKUP_FILES = {'env', 'pins.json', 'database.sql.gz', 'files.tar.gz', 'complete'}
MIGRATION_FILES = {'compose.yaml', 'compose.override.yaml', 'updates.json', '.env',
                   'updater.py', 'volumes.json', 'counts.json', 'complete'}
MOUNTS = {'database': ('db', '/var/lib/mysql', '/original-db'), 'files': ('api', '/data', '/data')}


def require(ok):
    if not ok:
        raise ValueError('Unsafe or stale storage selection')


def folders(root, allowed):
    base = Path(root)
    require(not base.is_symlink())
    for path in sorted(base.glob('*'), reverse=True):
        if re.fullmatch('[0-9]{19}', path.name) and not path.is_symlink() and path.is_dir():
            files = list(path.iterdir())
            safe = all(f.name in allowed and not f.is_symlink() and f.is_file() for f in files)
            yield path, safe, sum(f.stat().st_size for f in files if not f.is_symlink() and f.is_file())


def ordinary(policy):
    complete = 0
    for path, safe, size in folders('backups', BACKUP_FILES):
        done = (path/'complete').is_file()
        when = int(path.name)//10**9
        age = time.time() - when
        valid = safe and (not done or all((path/name).is_file() for name in BACKUP_FILES))
        complete += int(done and valid)
        locked = not valid or (done and complete == 1)
        due = complete > policy['keep'] if done else policy['failedDays'] and age >= policy['failedDays']*86400
        yield dict(id='backup-'+path.name, kind='backup' if done else 'partial', time=when,
                   size=size, locked=locked, due=bool(due and not locked)), path


def prune(policy):
    if JOURNAL.exists():
        return
    for item, path in ordinary(policy):
        if item['due']:
            shutil.rmtree(path)


def inspect_container(name):
    return json.loads(run('docker', 'container', 'inspect', name, timeout=5))[0]


def active_volumes():
    active = {}
    for key, (service, destination, _) in MOUNTS.items():
        meta = inspect_container(compose('ps', '-q', service))
        require(meta['State']['Running'])
        mount, = [m for m in meta['Mounts'] if m['Destination'] == destination]
        require(mount['Type'] == 'volume' and mount['Driver'] == 'local')
        active[key] = mount['Name']
    return active


def migration(path):
    stamp = path.name
    manifest = json.loads((path/'volumes.json').read_text())
    original = manifest['original']
    working = {key: 'reader_rss_'+stamp+'_'+key for key in MOUNTS}
    require(set(original) == set(MOUNTS) and len(set(original.values())) == 2)
    require(manifest['working'] == working == active_volumes())
    require(not set(original.values()).intersection(working.values()))
    project = json.loads(compose('config', '--format', 'json'))['name']
    holder = inspect_container('reader-rss-backup-'+stamp)
    require(holder['State']['Status'] in ('created', 'exited') and len(holder['Mounts']) == 2)
    for key, (_, _, destination) in MOUNTS.items():
        name = original[key]
        require(name == project+'_'+key)
        mount, = [m for m in holder['Mounts'] if m['Destination'] == destination]
        require(mount['Type'] == 'volume' and mount['Name'] == name and not mount['RW'])
        volume = json.loads(run('docker', 'volume', 'inspect', name))[0]
        require(volume['Driver'] == 'local' and not volume['Options'] and
                volume['Labels']['com.docker.compose.project'] == project and
                volume['Labels']['com.docker.compose.volume'] == key)
        require(run('docker', 'ps', '-aq', '--no-trunc', '--filter', 'volume='+name) == holder['Id'])
    return holder['Id'], original


def cold_items(state):
    for path, safe, size in folders('migration-backups', MIGRATION_FILES):
        item = dict(id='migration-'+path.name, kind='migration', time=int(path.name)//10**9,
                    size=size, locked=True, incomplete=True)
        try:
            require(safe and not JOURNAL.exists() and (path/'complete').is_file())
            holder, original = migration(path)
            lines = run('docker', 'run', '--rm', '--network=none', '--read-only', '--user', '0',
                        '--volumes-from', holder+':ro', '--entrypoint', 'du', state['current']['api'],
                        '-sk', '/original-db', '/data', timeout=30).splitlines()
            require(len(lines) == 2)
            item.update(size=size+sum(int(line.split()[0])*1024 for line in lines),
                        locked=False, incomplete=False)
        except (ValueError, TypeError, KeyError, OSError, subprocess.SubprocessError):
            pass  # Keep unverified backups visible but never offer deletion.
        yield item, path


def storage_preview(state):
    disk = shutil.disk_usage('.')
    policy = state.get('retention', POLICY)
    items = [item for item, _ in ordinary(policy)]
    complete = sum(i['kind']=='backup' for i in items)
    partial = len(items)-complete
    items.extend(item for item, _ in cold_items(state))
    items.sort(key=lambda i:i['time'], reverse=True)
    total = sum(i['size'] for i in items)
    extra = sum(i['size'] for i in items if i.get('due'))
    usage = {}
    for key, (service, dest, _) in MOUNTS.items():
        try:
            usage[key] = int(compose('exec', '-T', '-u', '0', service, 'du', '-sk', dest, timeout=20).split()[0])*1024
        except (OSError, ValueError, subprocess.SubprocessError):
            usage[key] = None
    try:
        refs = {}
        images = image_preview(state, refs)
        images["ids"] = sorted(refs)
    except (OSError, ValueError, subprocess.SubprocessError):
        images = None
    return dict(total=disk.total, free=disk.free, used=disk.used, backups=total,
                complete=complete, partial=partial, extra=extra, images=images,
                items=items, policy=policy, usage=usage)


def clean(state, selection):
    require(not JOURNAL.exists())
    ordinary_paths = {i['id']: path for i,path in ordinary(state.get('retention', POLICY)) if not i['locked']}
    cold = {}
    if any(key.startswith('migration-') for key in selection):
        for path, safe, _ in folders('migration-backups', MIGRATION_FILES):
            key = 'migration-'+path.name
            if key in selection and safe and (path/'complete').is_file():
                cold[key] = (path, *migration(path))
    images = {}
    if 'images' in selection:
        image_preview(state, images)
        require(images and sorted(images) == selection['images'])
    require(all(key in ordinary_paths or key in cold or key == 'images' for key in selection))
    for refs in images.values():
        for ref in refs:
            run('docker', 'image', 'rm', '--no-prune', ref)
    for path, holder, original in cold.values():
        require(migration(path) == (holder, original))
        run('docker', 'container', 'rm', holder)
        for name in original.values():
            run('docker', 'volume', 'rm', name)
        shutil.rmtree(path)
    for key in selection:
        if key in ordinary_paths:
            shutil.rmtree(ordinary_paths[key])



class Manager:
    def __init__(self):
        self.state = json.loads(STATE.read_text())
        self.busy = False
        self.next_cleanup = time.monotonic()+3600

    def save(self, **changes):
        with LOCK:
            new = {**self.state, **changes}
            atomic(STATE, new)
            self.state = new

    def finish(self, event, **changes):
        entry = dict(time=int(time.time()), event=event, version=changes.get('current', self.state['current'])['version'])
        self.save(stage='idle', history=[entry, *self.state['history'][:19]], **changes)

    def switch(self, target, *, library_migration=False, retain_all=False):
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
        if not retain_all:
            self.maintain()

    def maintain(self):
        self.next_cleanup = time.monotonic()+86400
        try:
            prune(self.state.get('retention', POLICY))
        except (OSError, ValueError):
            print('Backup retention failed', flush=True)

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
                return dict(s, stage='checking') if self.busy and s['stage']=='idle' else s
            if self.busy or s['stage'] != 'idle':
                raise ValueError()
            if action in ('storage', 'cleanup', 'retention'):
                require(not s['pending'] and not JOURNAL.exists())
                if action == 'retention':
                    keep, days = data['keep'], data['failedDays']
                    require(type(keep) is int and keep in (1, 3, 5, 10))
                    require(type(days) is int and days in (0, 7, 14, 30))
                    self.save(retention=dict(keep=keep, failedDays=days))
                    return {'saved': True}
                report = storage_preview(s)
                available = {i['id']: i['size'] for i in report['items'] if not i['locked']}
                if report['images'] and report['images']['candidates']:
                    available['images'] = report['images']['ids']
                token = hashlib.sha256(json.dumps(available, sort_keys=True).encode()).hexdigest()
                if action == 'storage':
                    return dict(report, token=token)
                ids = data['ids']
                require(data['token'] == token and isinstance(ids, list) and 1 <= len(ids) <= 20)
                require(all(isinstance(k, str) and k in available for k in ids))
                clean(s, {key: available[key] for key in ids})
                if 'migration-'+str(s.get('lastBackup')) in ids:
                    self.save(lastBackup=None)
                return {'removed': len(set(ids))}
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
            if time.monotonic() >= self.next_cleanup:
                self.maintain()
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


def live_status():
    with socket.socket(socket.AF_UNIX) as sock:
        sock.settimeout(5)
        sock.connect(str(SOCKET))
        sock.sendall(b'{"action":"status"}\n')
        return json.loads(sock.makefile('rb').readline())


def upgrade(revision):
    import fcntl
    require(os.geteuid() == 0 and re.fullmatch('[a-f0-9]{40}', revision))
    source = Path(__file__).read_bytes()
    os.chdir('/opt/reader')
    require(Path('.').stat().st_uid == 0 and not Path('.').stat().st_mode & 0o022)
    for name in list(os.environ):
        if name.startswith(('COMPOSE_', 'DOCKER_')) or name in ('DB_PASSWORD','AUTH_SECRET','APP_ORIGIN'):
            del os.environ[name]
    with open('.rss-migration.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        require(not JOURNAL.exists())
        target = candidate('main', revision)
        require(target['revision'] == revision)
        status = live_status()
        require(status['stage'] == 'idle' and not status['pending'])
        if status['current']['schema'] != target['schema']:
            raise SystemExit('请先完成 RSS 数据库迁移。')
        install_release(source, status, target)


def install_release(source, status, target):
    import signal
    file = Path('updater.py')
    require(file.is_file() and not file.is_symlink())
    unit = 'reader-updater.service'
    if status['current'] == target and file.read_bytes() == source:
        print('已是当前版本', target['version'])
        return
    saved = Path('updater-before-'+str(time.time_ns())+'.py')
    shutil.copyfile(file, saved)
    def interrupted(*_):
        raise KeyboardInterrupt()
    for sig in (signal.SIGTERM, getattr(signal, 'SIGHUP', signal.SIGTERM)):
        signal.signal(sig, interrupted)
    try:
        run('systemctl', 'stop', unit, timeout=100)
        manager = Manager()
        state = manager.state
        require(state['stage'] == 'idle' and not state['pending'] and state['current'] == status['current'])
        tmp = Path('updater.py.new')
        tmp.write_bytes(source)
        tmp.replace(file)
        if target != state['current']:
            manager.switch(target, retain_all=True)
            manager.save(latest=target if state['channel']=='main' else None, checked=int(time.time()))
        run('systemctl', 'start', unit)
        for _ in range(30):
            try:
                if live_status()['current'] == target:
                    print('升级完成', target['version'], '原更新器保存在', saved.resolve())
                    return
            except (OSError, ValueError):
                pass
            time.sleep(1)
        raise RuntimeError('Updater health check failed')
    except BaseException:
        for sig in (signal.SIGINT, signal.SIGTERM, getattr(signal, 'SIGHUP', signal.SIGTERM)):
            signal.signal(sig, signal.SIG_IGN)
        run('systemctl', 'stop', unit, timeout=100)
        try:
            saved.replace(file)
            current = Manager()
            if current.state['pending']:
                current.recover()
            elif current.state['current'] == target and target != status['current']:
                current.save(pending=target, current=status['current'], previous=status['previous'])
                current.recover()
        finally:
            run('systemctl', 'start', unit)
        raise


def main(args):
    os.umask(0o077)
    if len(args) == 2 and args[0] == 'upgrade':
        upgrade(args[1])
    elif len(args) == 2 and args[0] == 'init' and not STATE.exists() and not PINS.exists():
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
