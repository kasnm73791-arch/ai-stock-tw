import datetime as dt
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import run
import watch20


def alert():
    return dict(id='上市:1477', name='聚陽', age=3, price=249, start='2026-11-27',
                rank=10, first=235, high=244.5, ma5=240, previous=243, kind='突破')


class DeliveryTests(unittest.TestCase):
    def test_chunking_and_silence(self):
        self.assertEqual(watch20.messages('2026-12-23', []), [])
        day = '2026-12-02'
        parts = watch20.messages(day, [alert()] * 130)
        self.assertGreater(len(parts), 1)
        self.assertEqual(sum(p.count('1477') for p in parts), 130)
        self.assertTrue(all(len(p.encode('utf-16-le')) <= 8192 for p in parts))
        self.assertIn('244.5', parts[0])
        self.assertIn('回檔再轉強', watch20.messages(day, [dict(alert(), kind='再轉強')])[0])

    @patch.dict(os.environ, TELEGRAM_BOT_TOKEN='fake', TELEGRAM_CHAT_ID='fake')
    def test_reserve_before_send_and_retry_only_rejected(self):
        state = {'date': 'd', 'outbox': [{'text': k, 'status': 'ready'} for k in 'abcd'],
                 'receipts': {'d': {'chunks': ['ready'] * 4}}}
        saved = []
        def save(_, s):
            saved.append(s['receipts']['d']['chunks'].copy())
        def send(k):
            self.assertEqual(saved[-1]['abcd'.index(k)], 'reserved')
            return {'a':'sent', 'b':'rejected', 'c':'uncertain', 'd':'sent'}[k]
        with self.assertRaises(RuntimeError):
            watch20.deliver(None, state, save, send)
        self.assertEqual(saved[-1], ['sent', 'rejected', 'uncertain', 'sent'])
        retry = Mock(return_value='sent')
        watch20.deliver(None, state, save, retry)
        retry.assert_called_once_with('b')
        self.assertEqual(saved[-1], ['sent', 'sent', 'uncertain', 'sent'])
        watch20.deliver(None, state, save, retry)
        retry.assert_called_once_with('b')

    @patch.dict(os.environ, TELEGRAM_BOT_TOKEN='fake', TELEGRAM_CHAT_ID='fake')
    def test_failed_checkpoint_does_not_send(self):
        state = {'date':'d', 'outbox':[{'status':'ready','text':'one'}],
                 'receipts':{'d':{'chunks':['ready']}}}
        send = Mock()
        with self.assertRaises(OSError):
            watch20.deliver(None, state, Mock(side_effect=OSError), send)
        send.assert_not_called()

    def test_independent_from_original_notifications(self):
        with patch.object(run, 'main', side_effect=ValueError), patch.object(watch20, 'main') as watch:
            with self.assertRaises(ValueError):
                run.run_all('source', 'state')
            watch.assert_called_once()

    @patch.dict(os.environ, TELEGRAM_BOT_TOKEN='fake', TELEGRAM_CHAT_ID='fake')
    def test_same_day_repeat_and_preclose(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            directory = root / 'data/v03'
            directory.mkdir(parents=True)
            date = '2026-12-24'
            start = '2026-12-23'
            path = root / 'state.json'
            watch = root / 'watch20.json'
            watch.write_text(json.dumps(dict(version=1, date=start, top=[], watch={}, receipts={})))
            (directory / 'history.json').write_text(json.dumps(dict(complete=True, days={date:[]})))
            send = Mock(return_value='sent')
            def save(p, s):
                self.assertEqual(p, watch)
                p.write_text(json.dumps(s))
            def check(hour):
                watch20.main(root, path, save, send, dt.datetime(2026,12,24,hour,0))
            check(13)
            send.assert_not_called()
            def advance(state, *args):
                state['date'] = date
                return [alert()]
            with patch.object(watch20, 'history', return_value=([start,date], [{},{}])), \
                    patch.object(watch20, 'confirmed', return_value=[]), \
                    patch.object(watch20, 'step', side_effect=advance):
                check(18)
                check(19)
                send.assert_called_once()
                self.assertEqual(json.loads(watch.read_text())['receipts'][date]['chunks'], ['sent'])
            self.assertFalse(path.exists())

    def test_mismatched_feeds(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for version, target in [(37,'v37m'), (40,'v40')]:
                f = root / 'data' / target / 'live.json'
                f.parent.mkdir(parents=True)
                f.write_text(json.dumps(dict(complete=True, total=1000, engineVersion=version,
                                             date='2026-12-23' if version==37 else '2026-12-22', picks=[])))
            with self.assertRaises(ValueError):
                watch20.confirmed(root, '2026-12-23', [])

    def test_calendar_hole(self):
        d = dt.date(2026,1,1)
        days = [(d+dt.timedelta(days=i)).isoformat() for i in range(245)
                if (d+dt.timedelta(days=i)).weekday() < 5]
        with self.assertRaisesRegex(ValueError, 'calendar gap'):
            watch20.history({'complete':True,'days':dict.fromkeys(days[:35]+days[36:161],[]),'closed':[]})
