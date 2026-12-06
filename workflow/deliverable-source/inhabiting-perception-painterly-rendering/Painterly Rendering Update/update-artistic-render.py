from argparse import ArgumentParser
from datetime import datetime
from hashlib import sha256
from pathlib import Path
from shutil import copy2
import json
import os

here = Path(__file__).resolve().parent
parser = ArgumentParser()
parser.add_argument("--target",type=Path,default=Path("D:/桌面/skills/workflow demo/Local Reference Studio"))
target = parser.parse_args().target.resolve()
if not (target / "Start Studio.cmd").is_file():
    raise SystemExit("The selected directory does not contain the Local Reference Studio launcher.")
manifest=json.loads((here/"manifest.json").read_text(encoding="utf8"))
changes=[]
for name,info in manifest.items():
    current=(target/name).resolve()
    staged=here/"files"/name
    if not current.is_relative_to(target) or not current.parent.is_dir():
        raise SystemExit("Unexpected Studio path: "+str(current))
    digest=sha256(current.read_bytes()).hexdigest() if current.is_file() else None
    if sha256(staged.read_bytes()).hexdigest()!=info["after"]:
        raise SystemExit("A patch file failed its checksum: "+name)
    if digest==info["after"]:
        continue
    if digest!=info["before"]:
        raise SystemExit("Preserved a locally edited file. No changes were made: "+str(current))
    changes.append((name,current,staged,digest is not None))
if not changes:
    print("The painterly update is already installed.")
    raise SystemExit
backup=target/datetime.now().strftime("Painterly backup %Y%m%d-%H%M%S-%f")
for name,current,_,existed in changes:
    if existed:
        slot=backup/name
        slot.parent.mkdir(parents=True,exist_ok=True)
        copy2(current,slot)
done=[]
try:
    for name,current,staged,existed in changes:
        temporary=current.with_name("."+current.name+".painterly-staging")
        copy2(staged,temporary)
        os.replace(temporary,current)
        done.append((name,current,existed))
except OSError:
    for name,current,existed in reversed(done):
        if existed:
            copy2(backup/name,current)
        else:
            current.unlink()
    raise
print("Updated: "+str(target))
print("Backup: "+str(backup))
print("Refresh Studio with Ctrl+F5.")
