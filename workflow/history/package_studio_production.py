from pathlib import Path
from hashlib import sha256
from shutil import copy2
from statistics import median
from zipfile import ZipFile,ZIP_DEFLATED
import json
import sqlite3

work=Path("work")
site=work/"studio-production"
installed=Path("D:/桌面/skills/workflow demo/Local Reference Studio")
out=Path("outputs/Studio Production")
verified=json.loads((site/"production-verification.json").read_text(encoding="utf8"))
summary=json.loads((site/"complete-summary.json").read_text(encoding="utf8"))
assert len(verified["cases"])==5 and not verified["errors"]
audio=json.loads((site/"dist/data/audio-preview-measurements.json").read_text(encoding="utf8"))
assert len(audio["measurements"])==84
with sqlite3.connect(work/"studio-production-test-data/studio.sqlite3") as db:
    seed=[]
    for test in verified["cases"]:
        previous=db.execute("SELECT record FROM projects WHERE id=?",(test["projectId"],)).fetchone()[0]
        row=json.loads(previous)
        stable="project_production_holdout_"+test["primary"].lower()
        row.update(id=stable,projectId=None,projectRevision=None,revision=1)
        seed.append(row)
        test["projectId"]=stable
assert all(len(row["collage"]["layers"])==4 and row["preview"] for row in seed)
verify_file=out/"Validation Results.json"
verify_file.write_text(json.dumps({"catalogue":summary,"browser":verified},indent=2)+"\n",encoding="utf8")

baseline=verified["timings"]["baseline"]
release=verified["timings"]["release"]
before_size=(installed/"dist/assets/studio-spatial.js").stat().st_size
after_size=(site/"dist/assets/studio-spatial.js").stat().st_size
lines=["# Local Studio production validation","",
       "## Held-out verification","",
       "Eight original paintings were excluded from the known development and prior study lists before testing. "
       "The five held-out layouts used the frozen 25-reference pool. The expanded Studio reopened the saved cases, "
       "rendered the five original topology choices, and retained the selected references.","",
       "| Prototype | Layers | Open time (ms) | Generate time (ms) |",
       "| --- | ---: | ---: | ---: |"]
lines.extend(f"| {case['primary']} | {case['layers']} | {case['openMs']} | {case['geometryMs']} |" for case in verified["cases"])
lines.extend(["","## Relative timings","",
       "One headless Chromium session compared the earlier and upgraded seven-layer example over localhost. "
       "Each timing is the median of three runs and includes browser and test interactions.","",
       "| Measurement | Earlier build | Production build |","| --- | ---: | ---: |",
       f"| Open editable project (ms) | {median(r['openMs'] for r in baseline):.0f} | {median(r['openMs'] for r in release):.0f} |",
       f"| Generate scene and reference cards (ms) | {median(r['geometryMs'] for r in baseline):.0f} | {median(r['geometryMs'] for r in release):.0f} |",
       f"| Spatial JavaScript bundle, uncompressed (bytes) | {before_size:,} | {after_size:,} |",
       f"| Original paintings mounted on initial library view | 300 | 48 |","",
       "Spatial rebuilds reuse meshes when their shape is unchanged. Saved projects restore objects in one batch. "
       "Source evidence and full reference geometry load when needed. Audio has a three-request decode limit, "
       "a 24 MiB decoded-buffer budget for the screened preview set, cancellation outside the audible set, and click-to-play.","",
       f"All {len(audio['measurements'])} approved files decoded successfully. Preview measurements use decoded channel 0 at 16 kHz. "
       "They describe the packaged listening previews. Existing ImageBind scores were retained for measured fragments; new catalogue sound suggestions use screened categories.",""])
(out/"Validation Report.md").write_text("\n".join(lines),encoding="utf8")
copy2(site/"dist/data/asset-attribution.json",out/"Asset Attribution.json")
assets=[p.relative_to(site) for p in site.rglob("*") if p.is_file()
        and "__pycache__" not in p.parts and p.name not in {"holdout-index.json","holdout-summary.json",
        "holdout-verification.json","complete-summary.json","baseline-timings.json","production-verification.json"}]
changes=[p.as_posix() for p in sorted(assets) if not (installed/p).is_file() or
         sha256((site/p).read_bytes()).digest()!=sha256((installed/p).read_bytes()).digest()]
package=out/"Studio Production Release.zip"
with ZipFile(package,"w",ZIP_DEFLATED,compresslevel=4) as z:
    for f in assets:
        z.write(site/f,(Path("Studio")/f).as_posix())
    for file in ("Install Production Update.cmd","install-production.py"):
        z.write(work/file,file)
    z.writestr("update-files.json",json.dumps(changes,indent=2)+"\n")
    z.writestr("Validation Projects.json",json.dumps(seed,ensure_ascii=False,indent=2)+"\n")
    for file in ("Deployment.md","Validation Report.md","Validation Results.json","Asset Attribution.json"):
        z.write(out/file,"Documentation/"+file)
with ZipFile(package) as z:
    assert z.testzip() is None
    assert "Studio/dist/data/catalogue-reference-vectors.json" in z.namelist()
print(f"Production ZIP verified. {len(assets)} files, {len(changes)} update files, 5 seeded validation projects.")
