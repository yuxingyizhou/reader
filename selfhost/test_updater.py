import datetime
import json
import socket
import socketserver
import threading
import os
import tempfile
import unittest
from unittest.mock import patch

import updater as u


def release(name):
    return dict(api='api-' + name, web='web-' + name, schema='same', version=name, revision=name)


class TestUpdates(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(temp.name)
        self.old, self.new = release('old'), release('new')
        u.atomic(u.STATE, dict(u.initial(self.old, 'main'), latest=self.new))
        self.manager = u.Manager()
        self.log = []
        for name in ('run','compose','backup','start'):
            mock = patch.object(u, name, side_effect=lambda *args, op=name, **kwargs: self.log.append((op, args)))
            setattr(self, name, mock.start())
            self.addCleanup(mock.stop)

    def test_library_upgrade_is_operator_only_and_pinned(self):
        old = dict(self.old, schema='d4e1cca6f947f3d2b70e929bd170c60f1f1607fde2b2cc79f8e375239433699b')
        target = dict(self.new, schema='4bc065a301bb32663c93309de7463afe40e39735ad91a9d1ccc95495697d29e7')
        self.manager.save(current=old, latest=target)
        with self.assertRaises(ValueError):
            self.manager.request(dict(action='install', **target))
        with self.assertRaises(ValueError):
            self.manager.switch(self.new, library_migration=True)
        self.run.side_effect = lambda *args, **kwargs: 'inactive'
        with patch.object(u, 'candidate', return_value=target):
            with self.assertRaises(SystemExit):
                u.main(['migrate-library', 'unrelated'])
            u.main(['migrate-library', target['revision']])
        self.backup.assert_called_once_with(old['api'])
        self.start.assert_called_once_with(target)
        self.assertEqual(u.Manager().state['current'], target)

    def test_immediate_stop_backup_start(self):
        self.manager.work('install', self.new)
        self.assertEqual(self.log[2:], [('compose', ('stop','web','api')), ('backup',('api-old',)), ('start',(self.new,))])
        self.assertEqual(u.Manager().state['previous'], [self.old])

    def test_stale_or_mismatched_requests_denied(self):
        for action in ('install','rollback','shell'):
            with self.assertRaises(ValueError):
                self.manager.request(dict(action=action,api='arbitrary',web='web-new'))
        self.manager.save(latest=dict(self.new,schema='different'))
        with self.assertRaises(ValueError):
            self.manager.request(dict(action='install',**self.new))
        self.assertFalse(self.log)

    def test_backup_failure_never_starts_candidate(self):
        self.backup.side_effect = OSError()
        self.manager.work('install',self.new)
        self.start.assert_called_once_with(self.old)
        self.assertEqual(u.Manager().state['history'][0]['event'],'restored')

    def test_unhealthy_release_rolls_back(self):
        self.start.side_effect = [RuntimeError(),None]
        self.manager.work('install',self.new)
        self.assertEqual([c.args[0] for c in self.start.call_args_list],[self.new,self.old])
        self.assertEqual(u.Manager().state['current'],self.old)

    def test_interrupted_switch_and_recovery_failure(self):
        self.manager.save(stage='starting',pending=self.new)
        self.start.side_effect = RuntimeError()
        u.Manager().recover()
        self.assertEqual(u.Manager().state['stage'],'manual')
        self.start.side_effect = None
        u.Manager().recover()
        self.assertIsNone(u.Manager().state['pending'])

    def test_auto_once_and_exclusion(self):
        now=datetime.datetime(2026,12,14,4,10)
        m=self.manager
        m.save(checked=now.timestamp())
        with patch.object(m,'request') as send:
            m.tick(now)
            send.assert_not_called()
            m.save(auto=True)
            m.tick(now)
            m.tick(now)
            send.assert_called_once_with(dict(action='install',api='api-new',web='web-new'))
        m.busy=True
        with self.assertRaises(ValueError):
            m.request({'action':'check'})

    def test_channel_change_clears_candidate(self):
        state=self.manager.request(dict(action='settings',channel='stable',hour=3,auto=False))
        self.assertEqual(state['checked'],0)
        self.assertIsNone(state['latest'])

    def test_pair_must_share_revision_and_schema(self):
        def metadata(service, revision):
            repo=u.PREFIX+'-'+service
            return json.dumps([{'RepoDigests':[repo+'@sha256:'+'a'*64],
                'Config':{'Labels':{'org.opencontainers.image.version':'v1.0.0',
                    'org.opencontainers.image.revision':revision,'reader.schema':'c'*64}}}])
        self.run.side_effect=['',metadata('api','a'*40),'',metadata('web','b'*40)]
        with self.assertRaises(ValueError):
            u.candidate('stable')
        self.run.side_effect=['',metadata('api','b'*40),'',metadata('web','b'*40)]
        pair=u.candidate('stable')
        self.assertTrue(pair['api'].startswith(u.PREFIX+'-api@sha256:'))

    def test_control_protocol(self):
        # Use loopback only on Windows where UnixStreamServer isn't available.
        unix=hasattr(socketserver,'UnixStreamServer')
        server_type=socketserver.UnixStreamServer if unix else socketserver.TCPServer
        with server_type('control.sock' if unix else ('127.0.0.1',0),u.Handler) as server:
            server.manager=self.manager
            server.timeout=3
            def send(message):
                thread=threading.Thread(target=server.handle_request)
                thread.start()
                with socket.socket(server.address_family) as client:
                    client.settimeout(3)
                    client.connect(server.server_address)
                    client.sendall(json.dumps(message).encode()+b'\n')
                    response=json.loads(client.recv(8192))
                thread.join()
                return response
            self.assertEqual(send({'action':'status'})['current'],self.old)
            self.assertEqual(send({'action':'exec'})['error']['code'],'UPDATE_REJECTED')
