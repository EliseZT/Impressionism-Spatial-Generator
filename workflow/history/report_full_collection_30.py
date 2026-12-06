from pathlib import Path
from hashlib import sha256
from shutil import copy2,copytree
from statistics import median
import json
from PIL import Image, ImageDraw, ImageFont, ImageOps

work=Path("work/full-collection-30")
results=work/"Results"
output=Path("outputs/Studio Collection - 30 Collages")
output.mkdir(exist_ok=True)
report=json.loads((results/"verification-results.json").read_text(encoding="utf8"))
protocol=json.loads((work/"protocol.json").read_text(encoding="utf8"))
cases=report["cases"]
assert len(cases)==30 and all(r["status"]=="passed" and not r.get("errors") for r in cases),cases
assert len(protocol["sourceCutouts"])==sum(r["layers"] for r in cases)
for subdir in ("Collages","Renders"):
    images=list((results/subdir).glob("*.png"))
    assert len(images)==30 and len({sha256(path.read_bytes()).digest() for path in images})==30
    for path in images:
        with Image.open(path) as image:
            image.verify()
        with Image.open(path) as image:
            assert max(high-low for low,high in image.convert("RGB").resize((120,90)).getextrema())>=30,path

fonts=Path("C:/Windows/Fonts")
title=ImageFont.truetype(fonts/"georgia.ttf",48)
heading=ImageFont.truetype(fonts/"segoeuib.ttf",25)
body=ImageFont.truetype(fonts/"segoeui.ttf",20)
paper,ink,muted="#f3efe5","#202925","#4e6258"

for page in range(3):
    first=page*10+1;last=first+9
    sheet=Image.new("RGB",(1994,1720),paper);draw=ImageDraw.Draw(sheet)
    draw.text((27,23),"Impressionist Collage Collection",font=title,fill=ink)
    draw.text((30,86),f"Studies {first:02}–{last:02}   ·   Editable collage at left   ·   Studio 3D render at right",font=body,fill=muted)
    for i,row in enumerate(cases[page*10:page*10+10]):
        x=30+(i%2)*984;y=139+(i//2)*309
        draw.text((x,y),row["id"]+" · "+row["title"],font=heading,fill=ink)
        draw.text((x,y+33),f"{row['approach']}  ·  {row['layers']} layers  ·  {row['prototype']}",font=body,fill=muted)
        for j,(directory,suffix) in enumerate((("Collages","collage"),("Renders","artistic-render"))):
            path=results/directory/f"{row['id']}-{suffix}.png"
            with Image.open(path) as img:
                resized=ImageOps.contain(img.convert("RGB"),(460,233),Image.Resampling.LANCZOS)
            sheet.paste(resized,(x+j*476+(460-resized.width)//2,y+62))
    file=f"Contact Sheet {first:02}-{last:02}.jpg"
    sheet.save(results/file,quality=91,subsampling=0)
    copy2(results/file,output/file)

low=[r for r in protocol["sourceCutouts"].values() if not r["topReferenceEligible"]]
sizes=[r["geometryElements"] for r in cases]
collect=[
    "# Impressionist Collage Collection",
    "",
    f"Thirty new editable Studio projects use {len(protocol['sourceCutouts'])} cutouts from {protocol['uniquePaintingCount']} different original Impressionist paintings. The source selection used the full {protocol['cataloguePaintings']}-painting catalogue, with {min(r['layers'] for r in cases)}–{max(r['layers'] for r in cases)} distinct paintings in each composition.",
    "",
    "The six approaches are horizons with focal discs, torn windows, diagonal routes, garden framing, vertical ascent and repeated silhouettes. Mask sources, crop coordinates, roles and provenance are listed in the protocol.",
    "",
    "All 30 projects reopened and rendered in the production Studio. Verification confirmed finite geometry, one assigned composition reference per layer and a clear virtual ground route. The artistic exports use an orthographic view and the Hybrid Painting preset.",
    "",
    f"The geometry counts range from {min(sizes)} to {max(sizes)} elements. The median scripted browser run was {median(r['ms'] for r in cases)/1000:.2f} seconds and includes canvas export, scene generation and project saving.",
    "",
    f"Visual matching searched {protocol['referencePool']} measured references per new cutout. " +
    (f"{len(low)} cutouts used a labeled low-coverage result." if low else "Every assigned reference met the frozen feature-coverage threshold."),
    "",
    f"New audio suggestions use the categories of the {protocol['screenedRecordings']} screened natural recordings. Playback was tested in five cases and starts only after interaction.",
    "",
    "Each project persists as editable layers through My Projects. Collages and Renders contain the PNG exports. Scenes contains editable collage exports and spatial scene exports. Source artwork and licence are recorded by cutout in protocol.json.",
]
(results/"README.md").write_text("\n".join(collect)+"\n",encoding="utf8")
copy2(results/"README.md",output/"Collection Report.md")
copy2(work/"protocol.json",results/"protocol.json")
print("Thirty unique collage PNGs and thirty unique render PNGs verified; three contact sheets composed.")
