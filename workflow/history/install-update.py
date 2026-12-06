from argparse import ArgumentParser
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
from shutil import copy2
import sqlite3

source=Path(__file__).resolve().parent/"Studio"
parser=ArgumentParser(description="Install the Studio update with backups and preserve existing user records.")
parser.add_argument("--target",type=Path,default=Path("D:/桌面/skills/workflow demo/Local Reference Studio"))
args=parser.parse_args()
target=args.target.resolve()
if not source.is_dir() or source.resolve()==target:
    raise SystemExit("Extract the complete package outside the installation folder first.")
paths=json.loads((source.parent/"update-files.json").read_text(encoding="utf8"))
backup=target/("Foundation backup "+datetime.now().strftime("%Y%m%d-%H%M%S-%f"))


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def install(path):
    dst=(target/path).resolve()
    if not dst.is_relative_to(target):
        raise SystemExit(f"Unexpected path {path}")
    src=source/path
    if dst.is_file():
        if digest(src)==digest(dst):
            return
        old=backup/path
        old.parent.mkdir(parents=True,exist_ok=True)
        copy2(dst, old)
    dst.parent.mkdir(parents=True,exist_ok=True)
    temporary=dst.with_name(dst.name+".studio-update")
    copy2(src,temporary)
    temporary.replace(dst)


fresh=not (target/"dist/studio/index.html").is_file()
if fresh:
    paths=[str(item.relative_to(source)) for item in source.rglob("*") if item.is_file() and
           item.relative_to(source).parts[0]!="studio-data"]
for path in paths:
    install(Path(path))

seed=source/"studio-data"
data=target/"studio-data"
data.mkdir(parents=True,exist_ok=True)
for entry in (seed/"assets").rglob("*"):
    if not entry.is_file():
        continue
    relative=entry.relative_to(seed)
    dst=(data/relative).resolve()
    if not dst.is_relative_to(data.resolve()):
        raise SystemExit("Unexpected asset path.")
    if dst.is_file() and digest(entry)!=digest(dst):
        raise SystemExit(f"An asset already exists with different contents: {relative}")
    if not dst.exists():
        dst.parent.mkdir(parents=True,exist_ok=True)
        copy2(entry,dst)
with sqlite3.connect(data/"studio.sqlite3") as conn:
    conn.execute("ATTACH DATABASE ? AS sample",(str(seed/"studio.sqlite3"),))
    for table in ("assets","projects","drafts"):
        conn.execute(f"CREATE TABLE IF NOT EXISTS main.{table}(id TEXT PRIMARY KEY, record TEXT NOT NULL)")
        conn.execute(f"INSERT OR IGNORE INTO main.{table} SELECT id,record FROM sample.{table}")
    conn.execute("PRAGMA user_version=1")
print(f"Studio updated at {target}")
if backup.exists():
    print(f"Previous files saved at {backup}")
print("Double-click Start Studio.cmd in the installation folder after closing the old server.")
