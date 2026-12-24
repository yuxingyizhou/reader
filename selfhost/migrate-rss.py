#!/usr/bin/env python3
"""One-time RSS storage migration for systemd installations of Reader."""
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import time

ROOT = Path('/opt/reader')
SERVICE = 'reader-updater.service'
JOURNAL = Path('.rss-migration.json')
STATE = Path('updates.json')
PINS = Path('compose.override.yaml')
BASE = Path('compose.yaml')
FILES = (BASE, PINS, STATE, Path('.env'), Path('updater.py'))
OLD = '4bc065a301bb32663c93309de7463afe40e39735ad91a9d1ccc95495697d29e7'
PREFIX = 'ghcr.io/yuxingyizhou/reader-'
TARGET = dict(
    api=PREFIX+'api@sha256:c5466ce81828e64c855310056457f740dc0b542aa81a0b404dcd87903926068b',
    web=PREFIX+'web@sha256:e065d2dfe14a94c5590b21da1b830f22d3d5a23cb81d0d74bc452a0c891bd454',
    revision='f62cf263055e06d5658248794d74c38444ee7eda', version='main-f62cf26305',
    schema='35faacb91a4472bd68dd1cd654b239e727ec79f09eff2d59ac24554b34323fdf')
VOLUMES = {'database': ('db', '/var/lib/mysql'), 'files': ('api', '/data')}
TABLES = ('user', 'shelf_entries', 'reading_notes', 'reader_uploads', 'reader_progress',
          'reader_annotations', 'reader_bookmarks', 'library_content_items',
          'library_rss_article_state', 'library_rss_archives', 'rss_articles', 'device_documents')


def check(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def say(*parts):
    print(*parts, flush=True)


def run(*args, timeout=900):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, timeout=timeout).stdout.decode().strip()


def docker(*args, **kwargs):
    return run('docker', *args, **kwargs)


def compose(*args):
    return docker('compose', '-f', str(BASE), '-f', str(PINS), *args)


def atomic(path, data):
    tmp = path.with_name(path.name+'.reader-tmp')
    with tmp.open('wb') as f:
        f.write(data if isinstance(data, bytes) else json.dumps(data).encode())
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(path)


def load(path):
    return json.loads(path.read_text(encoding='utf8'))


def service(action):
    run('systemctl', action, SERVICE, timeout=90)


def status():
    with socket.socket(socket.AF_UNIX) as sock:
        sock.settimeout(5)
        sock.connect('run/control.sock')
        sock.sendall(b'{"action":"status"}\n')
        return json.loads(sock.makefile('rb').readline())


def verify_updater(current):
    for _ in range(30):
        try:
            data = status()
            if data['current'] == current and data['enabled']:
                return
        except (OSError, KeyError, ValueError):
            pass
        time.sleep(1)
    raise RuntimeError('后台更新器未返回预期版本')


def ready(state):
    check(state.get('stage') == 'idle' and not state.get('pending'), '更新器正在操作，请稍后再试')
    check(state['channel'] == 'main', '仅支持 main 渠道，未修改配置')


def inspect(service_name):
    cid = compose('ps', '-q', service_name)
    check(cid and '\n' not in cid, service_name+' 未正常运行')
    return json.loads(docker('inspect', cid))[0]


def image(pair, key):
    ref = pair[key]
    check(re.fullmatch(re.escape(PREFIX+key)+r'@sha256:[a-f0-9]{64}', ref), '镜像来源不匹配')
    meta = json.loads(docker('image', 'inspect', ref))[0]
    labels = meta['Config']['Labels']
    check(labels['reader.schema'] == pair['schema'] and
          labels['org.opencontainers.image.revision'] == pair['revision'] and
          labels['org.opencontainers.image.version'] == pair['version'], '镜像版本校验失败')
    return meta['Id']


def mounted(key):
    service_name, destination = VOLUMES[key]
    mounts = inspect(service_name)['Mounts']
    mount = next(m for m in mounts if m['Destination'] == destination)
    check(mount['Type'] == 'volume' and mount['Driver'] == 'local', '只支持默认的本机 Docker 数据卷')
    return mount['Name']


def query(sql):
    return compose('exec', '-T', 'db', 'sh', '-ec',
                   'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -ureader -N -B reader -e "$1"', 'sql', sql)


def counts():
    values = query(' UNION ALL '.join('SELECT COUNT(*) FROM `'+t+'`' for t in TABLES)).splitlines()
    check(len(values) == len(TABLES), '数据检查不完整')
    return dict(zip(TABLES, map(int, values)))


def helper(mounts, script):
    args = ['run', '--rm', '--network=none', '--read-only', '--user=0', '--entrypoint=sh']
    for spec in mounts:
        args.extend(['-v', spec])
    return docker(*args, TARGET['api'], '-ec', script, timeout=86400)


def check_space(volumes):
    total = 0
    for volume in volumes.values():
        check(not json.loads(docker('volume','inspect',volume))[0].get('Options'), '不支持外部挂载的数据卷')
        size, free = helper([volume+':/src:ro'], "du -sk /src | cut -f1; df -Pk /src | tail -1 | awk '{print $4}'").split()
        total += int(size)
    required = int(total*1.25)+1024**2
    say('Docker 可用 %.2f GiB，迁移预留至少 %.2f GiB' % (int(free)/1024**2, required/1024**2))
    check(int(free) >= required and shutil.disk_usage('.').free >= 128*1024**2, '剩余空间不足')


def clone(source, dest):
    check(not docker('volume', 'ls', '-q', '--filter', 'name=^'+dest+'$'), '目标卷已存在')
    docker('volume', 'create', '--label', 'reader.rss-migration=1', dest)
    helper([source+':/src:ro',dest+':/dst'], r"""
        test -z "$(ls -A /dst)"
        cp -a /src/. /dst/
        cd /src
        find . -type f -exec sh -ec 'for f do cmp "$f" "/dst/$f" || exit 1; done' sh {} +
        sync
    """)


def with_volumes(base, volumes):
    text = base.decode().replace('\r\n','\n')
    for key, name in volumes.items():
        pattern = r'(?m)^  '+key+r':[ \t]*$'
        check(len(re.findall(pattern,text)) == 1, 'compose.yaml 不是标准数据卷布局')
        text = re.sub(pattern, '  '+key+':\n    external: true\n    name: '+name, text)
    return text.encode()


def up(key):
    compose('up','-d','--no-deps','--force-recreate','--pull','never',
            '--wait','--wait-timeout','600', key)


def check_data(expected, migrated):
    actual = counts()
    check(actual == expected, '迁移前后数据数量不符')
    if migrated:
        check(query("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() "
                    "AND table_name IN ('device_documents','rss_articles') AND column_name='rss_body_id'") == '2',
              '正文引用列缺失')
        query('SELECT COUNT(*) FROM rss_bodies; SELECT COUNT(*) FROM rss_retention')
    say('数据检查通过，账号',actual['user'],'书架',actual['shelf_entries'],'RSS 归档',actual['rss_articles'])


def web_check(pair):
    for key in ('web','api'):
        check(inspect(key)['Image'] == image(pair,key), key+' 镜像未切换')
    for path in ('/', '/api/readyz'):
        compose('exec','-T','web','wget','-T','10','-qO-','--header','Host: localhost','http://127.0.0.1'+path)


def restore(folder):
    say('正在恢复原配置、原数据卷和原镜像…')
    service('stop')
    compose('stop','-t','15','web','api')
    compose('stop','-t','180','db')
    for file in (BASE,PINS,STATE):
        atomic(file,(folder/file).read_bytes())
    before = load(STATE)['current']
    up('db')
    up('api')
    up('web')
    web_check(before)
    service('start')
    verify_updater(before)
    JOURNAL.unlink()
    say('已恢复',before['version'],'备份保留在',folder.resolve())


def migrate():
    if JOURNAL.exists():
        restore(Path(load(JOURNAL)['folder']))
        raise SystemExit('已恢复中断前的版本。要再次迁移，请重新运行。')
    state = load(STATE)
    ready(state)
    old = state['current']
    verify_updater(old)
    if old['schema'] == TARGET['schema']:
        web_check(old)
        say('已是兼容版本',old['version'],'无需重复迁移。')
        return
    check(old['schema'] == OLD, '不支持此数据库版本，未改动数据')
    say('正在准备镜像，当前版本',old['version'],'目标版本',TARGET['version'])
    for key in ('api','web'):
        check(inspect(key)['Image'] == image(old,key), '当前容器与更新器记录不一致')
        if subprocess.run(['docker','image','inspect',TARGET[key]],stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL,timeout=30).returncode:
            docker('pull',TARGET[key])
        image(TARGET,key)
    existing = {key:mounted(key) for key in VOLUMES}
    db = inspect('db')
    check(db['Image'] == docker('image','inspect','--format','{{.Id}}',db['Config']['Image']),
          'MySQL 镜像有变动，请先核实原版本')
    stamp = str(time.time_ns())
    folder = Path('migration-backups')/stamp
    volumes = {k:'reader_rss_'+stamp+'_'+k for k in VOLUMES}
    new_base = with_volumes(BASE.read_bytes(),volumes)
    check_space(existing)
    folder.mkdir(parents=True,mode=0o700)
    ready(status())
    service('stop')
    try:
        state = load(STATE)
        ready(state)
        check(state['current'] == old, '准备期间版本发生变化')
        for file in FILES:
            shutil.copyfile(file,folder/file)
        atomic(folder/'volumes.json',dict(original=existing,working=volumes,mysql=db['Image']))
        atomic(JOURNAL,dict(folder=str(folder)))
        say('暂停服务，冷备份目录', folder.resolve())
        compose('stop','-t','15','web','api')
        before = counts()
        atomic(folder/'counts.json',before)
        compose('stop','-t','180','db')
        check(docker('inspect','--format','{{.State.Status}} {{.State.ExitCode}}',db['Id'])=='exited 0',
              'MySQL 未正常停机')
        for key, volume in existing.items():
            check(not docker('ps','-q','--filter','volume='+volume), '仍有容器正在使用原卷')
            say('复制并逐文件核验',key)
            clone(volume,volumes[key])
        # A stopped container keeps the original volumes and API image out of volume/image prune.
        docker('create','--name','reader-rss-backup-'+stamp,'--network=none',
               '-v',existing['database']+':/original-db:ro','-v',existing['files']+':/data:ro',
               '--entrypoint','true',old['api'])
        (folder/'complete').touch()
        atomic(BASE,new_base)
        pins = load(PINS)
        for key in ('api','web'):
            pins['services'][key]['image'] = TARGET[key]
        atomic(PINS,pins)
        compose('config','-q')
        say('在副本上启动 MySQL 和新版 API…')
        up('db')
        check(mounted('database') == volumes['database'], '数据库卷不符')
        up('api')
        check(mounted('files') == volumes['files'], '文件卷不符')
        check_data(before,True)
        now = int(time.time())
        entry = dict(time=now,event='installed',version=TARGET['version'])
        state.update(current=TARGET,latest=TARGET,checked=now,stage='idle',pending=None,
                     failed=None,previous=[],lastBackup=stamp,history=[entry,*state['history'][:19]])
        atomic(STATE,state)
        service('start')
        verify_updater(TARGET)
        up('web')
        web_check(TARGET)
        JOURNAL.unlink()
    except BaseException:
        for sig in (signal.SIGINT,signal.SIGTERM,getattr(signal,"SIGHUP",signal.SIGTERM)):
            signal.signal(sig,signal.SIG_IGN)
        if JOURNAL.exists():
            restore(folder)
        else:
            service('start')
        raise
    say('升级完成',TARGET['version'],'后台更新器已就绪。原数据卷和配置备份保留在',folder.resolve())


def interrupt(sig, frame):
    raise RuntimeError('收到中断信号 '+str(sig))


def main():
    import fcntl
    check(os.geteuid()==0,'请使用 sudo python3 运行')
    os.umask(0o077)
    os.chdir(ROOT)
    check(ROOT.stat().st_uid==0 and not ROOT.stat().st_mode & 0o022,'安装目录权限异常')
    for path in FILES:
        check(path.is_file() and not path.is_symlink(),'缺少标准安装文件 '+str(path))
    for name in list(os.environ):
        if name.startswith(('COMPOSE_', 'DOCKER_')) or name in ('DB_PASSWORD','AUTH_SECRET','APP_ORIGIN'):
            del os.environ[name]
    for sig in (signal.SIGTERM,getattr(signal,"SIGHUP",signal.SIGTERM)):
        signal.signal(sig,interrupt)
    with open('.rss-migration.lock','a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        migrate()


if __name__=='__main__':
    try:
        main()
    except (Exception,KeyboardInterrupt) as e:
        say('迁移未完成。',str(e))
        if JOURNAL.exists():
            say('恢复未完成，请保留原卷与备份，排除故障后重新执行同一脚本。')
        sys.exit(1)
