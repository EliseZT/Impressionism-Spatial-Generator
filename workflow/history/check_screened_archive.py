from pathlib import Path
import tarfile, subprocess, hashlib
checkout=Path("work/phase08-site")
head=subprocess.check_output(["git","-C",str(checkout),"rev-parse","HEAD"],text=True).strip()
fetch=checkout/".git/FETCH_HEAD"
assert fetch.read_text().startswith(head+"\t")
assert not subprocess.check_output(["git","-C",str(checkout),"status","--porcelain"],text=True)
archive=Path("work/phase08-screened-deploy.tar.gz").resolve()
with tarfile.open(archive) as tar:
    files={m.name:m for m in tar.getmembers() if m.isfile()}
    expected={p.relative_to(checkout).as_posix():p for p in (checkout/"dist").rglob("*") if p.is_file()}
    expected["dist/.openai/hosting.json"]=checkout/".openai/hosting.json"
    assert files.keys()==expected.keys()
    for key,p in expected.items():
        got=tar.extractfile(files[key]).read()
        assert got==p.read_bytes(),key
print(head)
print(archive)
print("Archive verified against checkout at fetched remote HEAD.")

