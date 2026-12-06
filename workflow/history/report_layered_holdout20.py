from pathlib import Path
from hashlib import sha256
from shutil import copytree
from zipfile import ZipFile, ZIP_DEFLATED
from statistics import median
from collections import Counter
from PIL import Image, ImageDraw, ImageFont, ImageOps
import json
import math


out = Path("outputs/Studio Validation - 20 Layered Collages")
work = Path("work/studio-holdout-layered-20")
protocol = json.loads((work/"protocol.json").read_text(encoding="utf8"))
verification = json.loads((out/"verification-results.json").read_text(encoding="utf8"))
cases = verification["cases"]
assert len(cases) == 20
assert verification.get("mobileViewportWidth")==390
assert all(row["status"]=="passed" for row in cases), cases
for fixture in protocol["scenes"]:
    identity=fixture["id"]
    layers=json.loads((out/"Scenes"/f"{identity}-collage.json").read_text(encoding="utf8"))["layers"]
    assert [layer["zIndex"] for layer in layers]==list(range(len(layers)))
    assert all(layer["compositionReference"]["eligible"] for layer in layers)
    assert all((work/"dist"/layer["sourceAsset"].lstrip("/")).is_file() for layer in layers)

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
assert len(col_png)==len(render_png)==len(cases)==20
for collection in (col_png,render_png):
    assert len({sha256(path.read_bytes()).digest() for path in collection})==20
    for path in collection:
        with Image.open(path) as artwork:
            artwork.verify()
        with Image.open(path) as artwork:
            sample=artwork.convert("RGB").resize((160,120))
            assert max(high-low for low,high in sample.getextrema())>=30, path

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
    "The 20 paintings came from the local archive. All were absent from the development fragment atlas, the fitted Phase 03 feature records and the preceding browser pilot. This validation uses 128 different crops. Source artwork, pixel bounds and the digitally cut mask method are recorded in the test protocol.",
    "",
    "The existing Phase 03 feature definitions, frozen normalisation parameters and Phase 04 matching weights were reused against the same 25 composition references. The test used the current D: Studio copied to a working directory and served on localhost over HTTP. A browser fixture placed the layers using the Studio's own Fabric routines. It then used the actual collage export, 3D generation, prototype controls, renderer, first-person navigation and archive ambience controls. Each layout uses six or seven distinct source paintings. Large landscape fields frame medium focal cutouts and smaller accents. Five approaches were studied: layered horizon, torn aperture, diagonal passage, framed clearing and fragmented threshold. All use scaling, rotation and deliberate front-to-back layer order. The main renders use the Hybrid Painting preset and an orthographic camera.",
    "",
    "## Stability and limitations",
    "",
]
if verified:
    summary.extend([
        f"- The largest-to-smallest placed width ratio ranged from {min(row['widthRatio'] for row in verified):.1f} to {max(row['widthRatio'] for row in verified):.1f}. Each collage had {min(row['rotated'] for row in verified)}–{max(row['rotated'] for row in verified)} layers rotated by more than two degrees.",
        f"- All {len(col_png)+len(render_png)} image exports opened successfully and both groups contained 20 distinct PNGs.",
        f"- Responsive layout was checked at {verification.get('mobileViewportWidth', 'an unrecorded')} px.",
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
                "- Source Cutouts contains the exact transparency-preserving WebP assets referenced by the collage exports.",
                "- The test protocol records artwork identity, source, licence, crop coordinates, draw order and assigned real match scores.",
                "- The verification results contain per-case runtime, geometry counts and navigation findings."])
(out/"README.md").write_text("\n".join(summary)+"\n",encoding="utf8")
(out/"heldout-protocol.json").write_text(json.dumps(protocol,ensure_ascii=False,indent=2)+"\n",encoding="utf8")

launcher = """@echo off
cd /d "%~dp0"
python -c "import sys; assert sys.version_info >= (3, 9)" >nul 2>&1
if not errorlevel 1 (
  python save-results.py
) else (
  py -3 save-results.py
)
pause
"""
installer = '''from argparse import ArgumentParser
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
'''
copytree(work/"dist/media/holdout20",out/"Source Cutouts",dirs_exist_ok=True)
assert len(list((out/"Source Cutouts").glob("*.webp")))==len(protocol["records"])
bundle=out.parent/"Studio Validation - 20 Layered Collages.zip"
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
