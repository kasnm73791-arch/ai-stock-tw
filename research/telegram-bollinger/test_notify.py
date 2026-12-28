import json
import tempfile
import unittest
from pathlib import Path
from notify import deliver, messages

class TestNotify(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.path=Path(self.tmp.name)/"state.json"
        self.path.write_text('{"version":1,"date":"","parts":{}}')
        self.data={"date":"2026-12-28","listed":1081,"ready":999,"signals":[{"code":"2033","name":"佳大","price":30,"turnRatio":2.3,"eligible":True,"v40Rank":4}]}
        self.calls=[]
    def tearDown(self): self.tmp.cleanup()
    def save(self,p,s): p.write_text(json.dumps(s))
    def send(self,m): self.calls.append(m);return True
    def test_duplicate(self):
        self.assertEqual(deliver(self.path,self.data,self.send,self.save),1)
        self.assertEqual(deliver(self.path,self.data,self.send,self.save),0)
        self.assertEqual(len(self.calls),1)
    def test_uncertain(self):
        with self.assertRaises(RuntimeError): deliver(self.path,self.data,lambda m: False,self.save)
        with self.assertRaises(RuntimeError): deliver(self.path,self.data,self.send,self.save)
        self.assertEqual(self.calls,[])
    def test_reserve_failure(self):
        def fail(p,s): raise OSError("push failed")
        with self.assertRaises(OSError): deliver(self.path,self.data,self.send,fail)
        self.assertEqual(self.calls,[])
    def test_zero(self):
        self.data["signals"]=[]
        self.assertEqual(deliver(self.path,self.data,self.send,self.save),0)
        self.assertEqual(self.calls,[])
    def test_chunk_and_low_liquidity(self):
        s=dict(self.data["signals"][0],eligible=False,v40Rank=None)
        self.data["signals"]=[s]*101
        parts=messages(self.data)
        self.assertEqual(len(parts),6)
        self.assertEqual(sum(x.count("未達回測價量門檻") for x in parts),101)
    def test_revised_day(self):
        deliver(self.path,self.data,self.send,self.save)
        self.data["signals"][0]["price"]=31
        with self.assertRaises(ValueError): deliver(self.path,self.data,self.send,self.save)
        self.assertEqual(len(self.calls),1)
