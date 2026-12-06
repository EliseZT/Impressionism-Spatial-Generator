from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from statistics import median
from collections import Counter
from PIL import Image, ImageDraw, ImageFont, ImageOps
import json
import math


out = Path("outputs/Studio Validation - 20 Collages")
work = Path("work/studio-holdout-20")
protocol = json.loads((work/"protocol.json").read_text(encoding="utf8"))
verification = json.loads((out/"verification-results.json").read_text(encoding="utf8"))
cases = verification["cases"]
assert len(cases) == 20
fonts = Path("C:/Windows/Fonts")
title_font = ImageFont.truetype(fonts/"georgia.ttf", 42)
heading = ImageFont.truetype(fonts/"segoeuib.ttf", 22)
body = ImageFont.truetype(fonts/"segoeui.ttf", 17)
small = ImageFont.truetype(fonts/"segoeui.ttf", 15)
prototype_names = {"P01":"Orthogonal assemblage","P02":"Frame and void","P04":"Twisted vertical sequence",
                   "P06":"Modular spatial framework","P08":"Radial courtyard"}
paper,ink,muted = "#f4f1e7","#263332","#486057"


def fitted(path, w, h):
    with Image.open(path) as source:
        photo=source.convert("RGB")
        return ImageOps.contain(photo,(w,h),Image.Resampling.LANCZOS)


def contact(subset,label):
    width,height=1816,1640
    canvas=Image.new("RGB",(width,height),paper)
    draw=ImageDraw.Draw(canvas)
    draw.text((25,20),"Unseen-painting studies",font=title_font,fill=ink)
    draw.text((27,76),f"Studies {label}   ·   Studio collage at left   ·   Orthographic artistic render at right",
              font=body,fill=muted)
    for i,row in enumerate(subset):
        x=24+(i%2)*896;y=125+(i//2)*300
        ident=row["case"]
        draw.text((x,y),f"{ident} · {row['title']}",font=heading,fill=ink)
        status=(f"{row['prototype']} {prototype_names[row['prototype']]}  ·  {row['layers']} layers  ·  "+
                (f"{row['elements']} spatial elements" if row["status"]=="passed" else "See verification log"))
        draw.text((x,y+29),status,font=small,fill=muted)
        for j,path in enumerate([out/"Collages"/(ident+"-collage.png"),out/"Renders"/(ident+"-artistic-render.png")]):
            if not path.is_file():
                draw.text((x+j*433,y+128),"Render unavailable",font=body,fill=muted)
                continue
            photo=fitted(path,425,230)
            x0=x+j*433+(425-photo.width)//2
            canvas.paste(photo,(x0,y+53))
    filename="Contact Sheet "+label.replace("–","-")+".jpg"
    canvas.save(out/filename,quality=91,subsampling=0)
    return filename


sheets=[contact(cases[:10],"01–10"),contact(cases[10:],"11–20")]
verified=[row for row in cases if row["status"]=="passed"]
by_scene={scene["id"]:scene for scene in protocol["scenes"]}
col_png = sorted((out/"Collages").glob("*.png"))
render_png = sorted((out/"Renders").glob("*.png"))
failures=[row for row in cases if row["status"]!="passed"]
clearance=[row for row in verified if row["clearanceAdjustments"]]
element_counts=[row["elements"] for row in verified]
times=sorted(row["stageMs"] for row in verified)
nav_counts=sum(row["walked"] for row in verified)
counts_by_proto=Counter(row["prototype"] for row in verified)
summary=[
    "# Studio validation with 20 held-out collages",
    "",
    f"**{len(verified)} of 20 browser runs passed.** The export contains {len(col_png)} collage PNGs and {len(render_png)} artistic render PNGs.",
    "",
    "## Test design",
    "",
    "The 20 paintings came from the local archive. Four were in its frozen painting-level holdout split and sixteen were archive-only works absent from the development fragment atlas and the fitted Phase 03 feature records. The test fixtures use 80 different polygon or ellipse crops from the paintings. The cropping method is recorded by source image and pixel bounds. These crops were created for this validation and were not processed with SAM3.",
    "",
    "The existing Phase 03 feature definitions, frozen normalisation parameters and Phase 04 matching weights were reused against the same 25 composition references. The test used a copy of the current D: Studio served over HTTP. A browser fixture placed the layers using the Studio's own Fabric routines. It then used the actual collage export, 3D generation, prototype controls, renderer, first-person navigation and archive ambience controls. Layouts used two to six fragments. The main renders use the Hybrid Painting preset and an orthographic camera.",
    "",
    "## Stability and limitations",
    "",
]
if verified:
    summary.extend([
        f"- {sum(row['routeClear'] for row in verified)} generated ground routes passed the Studio's clearance check. {nav_counts} cases included keyboard movement and a saved first-person view. Other passing cases entered and exited first-person view.",
        f"- The output geometry ranged from {min(element_counts)} to {max(element_counts)} elements. {len(clearance)} passing scenes recorded at least one element withheld to maintain a reserved clearance.",
        f"- Median Studio generation, curation and JSON export took {median(times)/1000:.2f} s. The observed 95th percentile was {times[math.ceil(.95*len(times))-1]/1000:.2f} s in this single Chromium session. These timings include test interactions and export.",
        "- Archive ambience decoding and playback were exercised in four cases. New fragment-to-audio recommendations were outside this visual holdout test.",
    ])
summary.append(f"- Browser errors recorded across the run: {len(verification['errors'])}.")
if failures:
    for row in failures:
        summary.append(f"- {row['case']} · {row['error']}")
summary.extend([
    "",
    "The test addresses held-out input handling, rendering and the prototype's virtual clearance check. It does not establish prior exposure in external pretrained models or physical building performance.",
    "",
    "## Results",
    "",
    "| Study | Prototype | Layers | Geometry | Ground route | Result |",
    "| --- | --- | --- | --- | --- | --- |",
])
summary.extend(f"| {row['case']} · {by_scene[row['case']]['title']} | {row['prototype']} | {row['layers']} | "+
               (f"{row['elements']} | Clear | Pass |" if row["status"]=="passed" else "See logs | — | Failed |") for row in cases)
summary.extend(["","## Files","","- ["+sheets[0]+"]("+sheets[0].replace(" ","%20")+")",
                "- ["+sheets[1]+"]("+sheets[1].replace(" ","%20")+")",
                "- The Collages and Renders folders contain full-resolution PNGs, and Scenes contains actual collage and scene exports.",
                "- The test protocol records artwork identity, source, licence, crop coordinates, draw order and assigned real match scores.",
                "- The verification results contain per-case runtime, geometry counts and navigation findings."])
(out/"README.md").write_text("\n".join(summary)+"\n",encoding="utf8")
(out/"heldout-protocol.json").write_text(json.dumps(protocol,ensure_ascii=False,indent=2)+"\n",encoding="utf8")

launcher = """@echo off
cd /d "%~dp0"
where py >nul 2>&1
if not errorlevel 1 (
  py -3 save-results.py
) else (
  python save-results.py
)
pause
"""
installer = '''from argparse import ArgumentParser
from pathlib import Path
from shutil import copy2

parser=ArgumentParser()
parser.add_argument("--target",type=Path,default=Path("D:/桌面/skills/workflow demo/Studio Validation - 20 Collages"))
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
'''
bundle=out.parent/"Studio Validation - 20 Collages.zip"
with ZipFile(bundle,"w",ZIP_DEFLATED,compresslevel=5) as z:
    z.writestr("Save Results to D Drive.cmd",launcher.replace("\n","\r\n"))
    z.writestr("save-results.py",installer)
    for file in sorted(out.rglob("*")):
        if file.is_file():
            z.write(file,Path("Results")/file.relative_to(out))
with ZipFile(bundle) as z:
    assert z.testzip() is None
    assert len([name for name in z.namelist() if name.startswith("Results/Collages/")])==len(col_png)
    assert len([name for name in z.namelist() if name.startswith("Results/Renders/")])==len(render_png)
print(f"Verified archive: {len(col_png)} collages, {len(render_png)} renders, {counts_by_proto}, {len(verification['errors'])} browser errors.")
