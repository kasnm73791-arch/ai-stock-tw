"""Run the unmodified V6.2 generator in an independent frozen-input checkout."""
import argparse
import json
import os
import subprocess
import tarfile
from pathlib import Path
from repair import blob, new_output, write

CONFIG_BLOB = "aa21402e1acbdd44cc394119511605f70b25eeb8"

def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args])

def restore_pins(repo, shadow, pins):
    result = {}
    for rel, expected in pins.items():
        # Only manifest's regular monthly data files; reject path traversal.
        p = Path(rel)
        if p.parent != Path("data/v12/chips") or p.suffix != ".json" or len(p.stem) != 7:
            raise ValueError(f"Unexpected pin path {rel}")
        dest = shadow / p
        before = dest.read_bytes() if dest.exists() else None
        if before is None or blob(before) != expected:
            data = git(repo, "cat-file", "blob", expected)
            if blob(data) != expected:
                raise ValueError(f"Frozen blob mismatch {rel}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        if blob(dest.read_bytes()) != expected:
            raise ValueError(f"Frozen copy failed {rel}")
        result[rel] = {"source": blob(before) if before is not None else None, "frozen": expected}
    return result

def journal(root):
    return {str(p.relative_to(root)): p.read_bytes() for directory in ("data/v62/journal","data/research-web/journal")
            for p in (root / directory).glob("????-??-??.json")}

def run(repo, out, ref, execute):
    repo = Path(repo).resolve()
    commit = git(repo, "rev-parse", "--verify", ref+"^{commit}").decode().strip()
    out = new_output(repo, out)
    # Read one immutable commit so all live source files agree; ignore uncommitted changes.
    archive = out / "source.tar"
    with archive.open("wb") as f:
        subprocess.run(["git","-C",str(repo),"archive","--format=tar",commit,"data","research-web"],stdout=f,check=True)
    root = out / "shadow"
    root.mkdir()
    with tarfile.open(archive) as t:
        if any(not (m.isfile() or m.isdir()) for m in t.getmembers()):
            raise ValueError("Unexpected link or special path in archive")
        t.extractall(root, filter="data")
    archive.unlink()
    cfgraw = (root / "research-web/v62-config.json").read_bytes()
    if blob(cfgraw) != CONFIG_BLOB:
        raise ValueError("V6.2 config changed; start a separate reviewed experiment")
    pins = json.loads(cfgraw)["chipBlobs"]
    if len(pins) != 24:
        raise ValueError("Unexpected count of V6.2 chips")
    pin_report = restore_pins(repo, root, pins)
    prior = journal(root)
    report = {"sourceCommit":commit,"pins":pin_report,"generatorRan":False,"shadowOnly":True}
    write(out/"shadow-audit.json", report)
    if execute:
        # Explicitly override both paths. No workflow, push, bot or trade execution.
        env = {**os.environ, "RESEARCH_WEB_ROOT":str(root),"RESEARCH_WEB_OUT":str(root/"data/research-web")}
        with (out/"generator.log").open("w",encoding="utf-8") as log:
            proc = subprocess.run(["node",str(root/"research-web/generate.cjs")],cwd=root,env=env,stdout=log,stderr=subprocess.STDOUT)
        status = json.loads((root/"data/v62/status.json").read_bytes())
        after = journal(root)
        unchanged = all(after.get(k)==v for k,v in prior.items())
        report.update(generatorRan=True,exitCode=proc.returncode,v62Status=status,journalBytesUnchanged=unchanged,
                      passed=proc.returncode==0 and status.get("ok") is True and status.get("date")==status.get("requested") and unchanged)
        write(out/"shadow-audit.json",report)
        if not report["passed"]:
            raise RuntimeError("Shadow verification did not pass; inspect audit and log")
    return report

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repo",required=True,type=Path)
    p.add_argument("--out",required=True,type=Path)
    p.add_argument("--ref",default="HEAD")
    p.add_argument("--run",action="store_true")
    args=p.parse_args()
    run(args.repo,args.out,args.ref,args.run)

if __name__=="__main__":
    main()
