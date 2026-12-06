from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json
import os
from PIL import Image, ImageDraw, ImageFont

root = Path("work/phase08-site")
out = Path("outputs/inhabiting-perception-reference-translation")
launcher = """@echo off
cd /d "%~dp0"
where py >nul 2>&1
if not errorlevel 1 (
  py -3 serve-local.py
) else (
  python serve-local.py
)
if errorlevel 1 pause
"""
server = '''from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import webbrowser

root = Path(__file__).resolve().parent / "dist"
with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(root))) as server:
    url = f"http://127.0.0.1:{server.server_port}/studio/"
    print("Spatial Studio is running at " + url, flush=True)
    if "--no-open" not in sys.argv:
        webbrowser.open(url)
    print("Keep this window open while you use the studio.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
'''
package = out / "Local Reference Studio.zip"
temporary=package.with_name(f".{os.getpid()}-studio.tmp")
with ZipFile(temporary, "w", ZIP_DEFLATED, compresslevel=5) as z:
    z.writestr("Start Studio.cmd", launcher.replace("\n","\r\n"))
    z.writestr("serve-local.py", server)
    z.writestr("START HERE.txt",
               "Extract the archive. On Windows, double-click Start Studio.cmd. Python 3 is required.\r\n"
               "Open the collage, select Generate 3D space, choose a prototype, then select Apply composition to 3D.\r\n"
               "The local site uses the included painting previews, measured matches and screened landscape audio.\r\n")
    for relative in ["dist","spatial-src"]:
        for path in sorted((root/relative).rglob("*")):
            if path.is_file() and "node_modules" not in path.parts:
                z.write(path,path.relative_to(root).as_posix())
with ZipFile(temporary) as z:
    assert z.testzip() is None
    assert "dist/studio/index.html" in z.namelist()
    assert "spatial-src/engine/reference-spatial.mjs" in z.namelist()
temporary.replace(package)

metrics_path=out/"controlled-comparison-metrics.json"
if metrics_path.is_file():
    metrics=json.loads(metrics_path.read_text(encoding="utf-8"))
    fonts=Path("C:/Windows/Fonts")
    font=lambda name,size: ImageFont.truetype(fonts/name,size)
    board=Image.new("RGB",(1570,1242),"#f5f2e8")
    draw=ImageDraw.Draw(board)
    draw.text((28,22),"From separate fragments to shared structure",font=font("georgia.ttf",42),fill="#223332")
    draw.text((31,81),"One frozen collage · Common orthographic camera · Clay finish",font=font("segoeui.ttf",20),fill="#465a53")
    panels=[("before","Previous translation"),("P02","P02 · Frame and void"),("P04","P04 · Twisted vertical sequence"),("P08","P08 · Radial courtyard")]
    for i,(key,label) in enumerate(panels):
        x=30+775*(i%2); y=127+550*(i//2)
        draw.text((x,y),label,font=font("segoeuib.ttf",23),fill="#263e3a")
        with Image.open(Path("work")/f"reference-sample-{key}.png") as picture:
            board.paste(picture.convert("RGB").resize((745,473),Image.Resampling.LANCZOS),(x,y+34))
        count=metrics[key]["count"]
        draw.text((x,y+507),f"{count} geometry elements",font=font("segoeui.ttf",18),fill="#465a53")
    temp_picture=out/f".{os.getpid()}-comparison.tmp"
    board.save(temp_picture,format="JPEG",quality=93,subsampling=0)
    temp_picture.replace(out/"before-after-and-prototypes.jpg")
