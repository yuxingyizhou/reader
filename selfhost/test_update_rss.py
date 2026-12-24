"""Regression checks for the one-time RSS updater, no Docker access required."""
import importlib.util
import os
from pathlib import Path
import socketserver
import threading
import tempfile
import unittest
from unittest.mock import patch

import updater


spec = importlib.util.spec_from_file_location("rss_script", Path(__file__).with_name("migrate-rss.py"))
script = importlib.util.module_from_spec(spec)
spec.loader.exec_module(script)


@unittest.skipUnless(hasattr(socketserver,'UnixStreamServer'),'requires Unix sockets')
class ControlTest(unittest.TestCase):
    def test_new_release_is_visible_over_updater_socket(self):
        with tempfile.TemporaryDirectory() as tmp:
            original=os.getcwd()
            try:
                os.chdir(tmp)
                Path('run').mkdir()
                updater.atomic(updater.STATE,updater.initial(script.TARGET,'main'))
                with socketserver.UnixStreamServer('run/control.sock',updater.Handler) as server:
                    server.manager=updater.Manager()
                    server.timeout=3
                    thread=threading.Thread(target=server.handle_request)
                    thread.start()
                    script.verify_updater(script.TARGET)
                    thread.join()
            finally:
                os.chdir(original)


class RssUpgradeTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(tmp.name)
        self.old = dict(script.TARGET, version="old", schema=script.OLD)
        self.state = dict(updater.initial(self.old, 'main'), auto=True, hour=2)
        script.atomic(script.STATE, self.state)
        script.atomic(script.PINS, {'services': {'api': {'image':'a'}, 'web': {'image':'w'}}})
        script.BASE.write_bytes(b'services: {}\r\nvolumes:\r\n  database:\r\n  files:\r\n')
        for file in script.FILES:
            if not file.exists():
                file.write_text("fixture")
        self.ops = []
        def record(*args, **kwargs):
            self.ops.append(args)
            if args[:2] == ('image','inspect'):
                return 'mysql-id'
            if args[:1] == ('inspect',):
                return 'exited 0'
            return ''
        def mounts(name):
            if 'external: true' in script.BASE.read_text():
                return script.load(Path(script.load(script.JOURNAL)['folder'])/'volumes.json')['working'][name]
            return 'old-'+name
        def mock(target, **kwargs):
            handle = patch.multiple(target, **kwargs)
            handle.start()
            self.addCleanup(handle.stop)
        mock(script, service=record, docker=record, compose=record, status=lambda:self.state,
             inspect=lambda k:dict(Id='db', Image='mysql-id', Config={'Image':'mysql'}),
             image=lambda *args:'mysql-id', mounted=mounts, verify_updater=record,
             check_space=record, clone=record, counts=lambda:{}, up=record,
             web_check=record, check_data=record, say=record)
        mock(script.subprocess, run=lambda *args,**kwargs:script.subprocess.CompletedProcess([],0))
        mock(script.signal, signal=record)

    def test_keeps_settings_and_is_idempotent(self):
        script.migrate()
        after=script.load(script.STATE)
        self.assertEqual(after['current'],script.TARGET)
        self.assertEqual((after['auto'],after['hour'],after['channel']),(True,2,'main'))
        self.assertFalse(script.JOURNAL.exists())
        self.state=after
        self.ops.clear()
        script.migrate()
        self.assertNotIn(('stop',),self.ops)

    def test_faults_restore_config_and_state(self):
        for step in ('clone','check_data'):
            before={f:f.read_bytes() for f in script.FILES}
            with patch.object(script,step,side_effect=RuntimeError('fixture')):
                with self.assertRaisesRegex(RuntimeError,'fixture'):
                    script.migrate()
            self.assertEqual(before,{f:f.read_bytes() for f in script.FILES})
            self.assertFalse(script.JOURNAL.exists())

    def test_refuse_unknown_schema_and_busy_updater(self):
        for changes in ({'stage':'backup'},{'current':dict(self.old,schema='unknown')}):
            script.atomic(script.STATE,dict(self.state,**changes))
            with self.assertRaises(RuntimeError):
                script.migrate()
            self.assertNotIn(('stop',),self.ops)
