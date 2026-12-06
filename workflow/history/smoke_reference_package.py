from pathlib import Path
from subprocess import Popen, PIPE
from urllib.request import urlopen
from zipfile import ZipFile
import re
import sys

package = Path("outputs/inhabiting-perception-reference-translation/Local Reference Studio.zip")
staging = Path("work/reference-package-smoke")
with ZipFile(package) as archive:
    assert archive.testzip() is None
    archive.extractall(staging)
with Popen([sys.executable, "-u", str(staging / "serve-local.py"), "--no-open"], stdout=PIPE, stderr=PIPE, text=True) as process:
    try:
        line = process.stdout.readline()
        url = re.search(r"http://127\.0\.0\.1:\d+", line).group()
        with urlopen(url+"/studio/", timeout=8) as page:
            html=page.read()
            assert b"id=\"composition-primary\"" in html and b"id=\"spatial-restore\"" in html
        with urlopen(url+"/assets/studio-spatial.js", timeout=8) as scene:
            assert b"Radial courtyard" in scene.read()
        with urlopen(url+"/media/listening/nature_112.ogg", timeout=8) as audio:
            assert audio.read(4)==b"OggS"
    finally:
        process.terminate()
        process.wait(timeout=8)
print("Extracted package, local launcher, translated site bundle and recorded Ogg asset verified.")
