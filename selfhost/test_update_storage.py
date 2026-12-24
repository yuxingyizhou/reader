import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import updater as u


class StorageTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(temp.name)
        u.atomic(u.STATE, u.initial(dict(api='api', web='web'), 'main'))
        self.manager = u.Manager()
        for key in ('compose', 'run'):
            mock = patch.object(u, key, side_effect=OSError())
            mock.start()
            self.addCleanup(mock.stop)

    def folder(self, days, complete=True):
        path = Path('backups') / str(time.time_ns() - days * 86400 * 10**9)
        path.mkdir(parents=True)
        for name in u.BACKUP_FILES if complete else ['env']:
            (path/name).touch()
        return path

    def test_retention(self):
        backups = [self.folder(i) for i in range(5)]
        fresh, old = self.folder(5, False), self.folder(9, False)
        u.prune(u.POLICY)
        self.assertEqual([p.exists() for p in backups], [True]*3+[False]*2)
        self.assertTrue(fresh.exists())
        self.assertFalse(old.exists())
        self.manager.request(dict(action='retention', keep=1, failedDays=0))
        u.prune(u.Manager().state['retention'])
        self.assertTrue(backups[0].exists())
        self.assertFalse(backups[1].exists())
        with self.assertRaises(ValueError):
            self.manager.request(dict(action='retention', keep=True, failedDays=0))

    def test_only_fresh_selection_and_never_latest(self):
        first, second = self.folder(1), self.folder(2)
        report = self.manager.request(dict(action='storage'))
        msg = dict(action='cleanup', token=report['token'])
        for key in ('backup-'+first.name, '../updates.json', 'images'):
            with self.assertRaises(ValueError):
                self.manager.request(dict(msg, ids=[key]))
        self.assertTrue(first.exists() and second.exists())
        msg['ids'] = ['backup-'+second.name]
        self.folder(0)
        with self.assertRaises(ValueError):
            self.manager.request(msg)
        msg['token'] = self.manager.request(dict(action='storage'))['token']
        self.manager.request(msg)
        self.assertTrue(first.exists())
        self.assertFalse(second.exists())

    def test_exclusions(self):
        path = self.folder(10, False)
        (path/'unrelated').touch()
        other = self.folder(11, False)
        u.JOURNAL.touch()
        u.prune(u.POLICY)
        self.assertTrue(other.exists())
        with self.assertRaises(ValueError):
            self.manager.request(dict(action='cleanup'))
        u.JOURNAL.unlink()
        u.prune(u.POLICY)
        self.assertTrue(path.exists())
        self.manager.busy = True
        with self.assertRaises(ValueError):
            self.manager.request(dict(action='cleanup'))

    def test_image_scope(self):
        import json
        def line(letter, tagged=False):
            repo = u.PREFIX+'-api'
            digest = repo+'@sha256:'+letter*64
            return letter+' 123 '+json.dumps([digest])+' '+json.dumps([repo+':main'] if tagged else [])
        state = self.manager.state
        state['previous'] = [dict(api=u.PREFIX+'-api@sha256:'+'a'*64, web='x')]
        refs = {}
        with patch.object(u, 'run', side_effect=['container','b','a b c d',
                '\n'.join([line('a'),line('b'),line('c',True),line('d')])]):
            self.assertEqual(u.image_preview(state, refs)['candidates'], 1)
        self.assertEqual(list(refs), ['d'])


    def test_migration_must_match_current_mounts_and_exclusive_holder(self):
        import json
        path = Path('migration-backups/1798123862315592300')
        path.mkdir(parents=True)
        original = {k:'reader_'+k for k in u.MOUNTS}
        working = {k:'reader_rss_'+path.name+'_'+k for k in u.MOUNTS}
        u.atomic(path/'volumes.json', dict(original=original, working=working))
        holder = dict(Id='owner', State={'Status':'created'}, Mounts=[
            dict(Type='volume', Destination=d, Name=original[key], RW=False)
            for key, (_,_,d) in u.MOUNTS.items()])
        def docker(*args, **kwargs):
            if args[1]=='ps':
                return 'owner'
            key = args[-1].split('_')[-1]
            return json.dumps([dict(Driver='local', Options=None, Labels={
                'com.docker.compose.project':'reader','com.docker.compose.volume':key})])
        with patch.object(u,'active_volumes',return_value=working) as active, \
             patch.object(u,'inspect_container',return_value=holder), \
             patch.object(u,'compose',return_value='{"name":"reader"}'), \
             patch.object(u,'run',side_effect=docker) as run:
            self.assertEqual(u.migration(path), ('owner', original))
            active.return_value = original
            with self.assertRaises(ValueError):
                u.migration(path)
            active.return_value = working
            run.side_effect = lambda *a: 'owner\nother' if a[1]=='ps' else docker(*a)
            with self.assertRaises(ValueError):
                u.migration(path)
