"""Offline tests using the exact audited April files, plus synthetic official responses."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
import sys
from repair import BASE_CHIP, BASE_QUOTE, CHIP, QUOTE, DAY, MARKET, blob, inputs, merge, run
from shadow import restore_pins

REPO = Path(sys.argv.pop(1)).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[2]

def payload(symbols, date=DAY, net=1):
    rows=[]
    for s in symbols:
        r=["0"]*24
        r[0]=s
        r[4]=str(net);r[13]="0";r[16]="0";r[19]="0";r[22]="0";r[23]=str(net)
        rows.append(r)
    return json.dumps({"date":date,"tables":[{"data":rows}]}).encode()

class Tests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.month,self.targets,self.base=inputs(REPO)
        self.missing=sorted(self.targets - self.base.keys())

    def test_exact_audit(self):
        self.assertEqual(len(self.targets),845)
        self.assertEqual(len(self.missing),326)
        r=run(REPO,self.root/"audit")
        self.assertEqual(r["matchedAfter"],519)
        self.assertEqual(r["thresholdRows"],592)
        self.assertFalse(r["adequate"])
        self.assertEqual(blob((REPO/CHIP).read_bytes()),BASE_CHIP)
        self.assertEqual(blob((REPO/QUOTE).read_bytes()),BASE_QUOTE)
        self.assertEqual(blob((self.root/"audit/2025-04.original.json").read_bytes()),BASE_CHIP)

    def test_72_does_not_pass_73_does(self):
        f=self.root/"synthetic.json"
        f.write_bytes(payload(self.missing[:72]))
        r=run(REPO,self.root/"a",offline=[("daily",f)])
        self.assertEqual(r["matchedAfter"],591)
        self.assertFalse(r["adequate"])
        f.write_bytes(payload(self.missing[72:73]))
        r=run(REPO,self.root/"b",offline=[("daily",f)],prior=self.root/"a")
        self.assertEqual(r["matchedAfter"],592)
        self.assertTrue(r["adequate"])
        self.assertEqual(len(r["unknown"]),253)
        self.assertNotEqual(r["candidateBlob"],BASE_CHIP)
        before=json.loads((REPO/CHIP).read_bytes())
        after=json.loads((self.root/"b/2025-04.json").read_bytes())
        for d in before:
            if d!=DAY: self.assertEqual(before[d],after[d])
        self.assertEqual(before[DAY]["上市"],after[DAY]["上市"])
        for k,v in self.base.items(): self.assertEqual(after[DAY][MARKET][k],v)

    def test_reject_wrong_date_and_conflict(self):
        f=self.root/"fake.json";f.write_bytes(payload(self.missing[:1],"2025-04-08"))
        r=run(REPO,self.root/"wrong-date",offline=[("daily",f)])
        self.assertEqual(r["matchedAfter"],519)
        self.assertEqual(r["attempts"][0]["status"],"rejected")
        k=next(k for k,v in self.base.items() if v!=[1,0,0,1,1])
        f.write_bytes(payload([k,self.missing[0]]))
        r=run(REPO,self.root/"conflict",offline=[("daily",f)])
        self.assertEqual(r["matchedAfter"],519)
        self.assertIn("conflict",r["attempts"][0]["error"].lower())

    def test_explicit_zero_only(self):
        f=self.root/"zero.json";f.write_bytes(payload(self.missing[:1],net=0))
        r=run(REPO,self.root/"zero",offline=[("daily",f)])
        self.assertEqual(r["matchedAfter"],520)
        rows=json.loads((self.root/"zero/2025-04.json").read_bytes())[DAY][MARKET]
        self.assertEqual(rows[self.missing[0]],[0,0,0,0,0])
        self.assertNotIn(self.missing[1],rows)

    def test_probe_bulk_response_no_gain(self):
        # Mock server ignores id and returns an already archived matching row.
        k,v=next((k,v) for k,v in self.base.items() if v==[1,0,0,1,1])
        r=run(REPO,self.root/"probe",online=True,limit=1,fetch=lambda *args:payload([k]))
        self.assertEqual(r["matchedAfter"],519)
        self.assertEqual(len(r["attempts"]),4)
        self.assertIn("target-not-returned",r["attempts"][-1]["status"])

    def test_reject_in_repo_output(self):
        with self.assertRaises(ValueError):
            run(REPO,REPO/"this-must-not-be-created")

    def test_frozen_blob_restores_only_shadow(self):
        source=self.root/"git";source.mkdir()
        subprocess.run(["git","init","-q",str(source)],check=True)
        raw=(REPO/CHIP).read_bytes()
        oid=subprocess.check_output(["git","-C",str(source),"hash-object","-w","--stdin"],input=raw).decode().strip()
        self.assertEqual(oid,BASE_CHIP)
        shadow=self.root/"shadow";dst=shadow/CHIP;dst.parent.mkdir(parents=True)
        changed=raw+b"\n";dst.write_bytes(changed)
        report=restore_pins(source,shadow,{CHIP:BASE_CHIP})
        self.assertEqual(report[CHIP]["source"],blob(changed))
        self.assertEqual(dst.read_bytes(),raw)
        self.assertEqual((REPO/CHIP).read_bytes(),raw)

if __name__=="__main__":
    unittest.main()
