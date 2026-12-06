from argparse import ArgumentParser
from pathlib import Path
from shutil import copy2

parser=ArgumentParser()
parser.add_argument("--target",type=Path,default=Path("D:/桌面/skills/workflow demo/Studio Validation - 20 Layered Collages"))
target=parser.parse_args().target.resolve()
here=Path(__file__).resolve().parent
source=here/"Results"
if not (source/"verification-results.json").is_file():
    raise SystemExit("Extract the entire ZIP before saving.")
files=sorted(path for path in source.rglob("*") if path.is_file())
pending=[]
for path in files:
    output=(target / path.relative_to(source)).resolve()
    if not output.is_relative_to(target):
        raise SystemExit("Unexpected destination: "+str(output))
    if output.exists():
        if output.is_file() and output.read_bytes()==path.read_bytes():
            continue
        raise SystemExit("An existing result was preserved. Choose another destination: "+str(output))
    pending.append((path,output))
for path,output in pending:
    output.parent.mkdir(parents=True,exist_ok=True)
    copy2(path,output)
print(str(len(pending))+" files copied to "+str(target))
