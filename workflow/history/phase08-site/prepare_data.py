"""Build the website's static, English data snapshots from the experiment records."""
from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
from pathlib import Path
import shutil

import numpy as np
from PIL import Image, ImageOps
from scipy.signal import resample_poly
import soundfile as sf
from screen_audio_site import CleanRecommendations, screened_audio

SITE=Path(__file__).resolve().parent
DIST=SITE/"dist"
ROOT=Path(os.environ.get("PERCEPTION_DATA_ROOT",r"D:\桌面\skills\workflow demo"))
WORK=SITE.parent.parent
OUT=Path(os.environ.get("PERCEPTION_EXPERIMENT_OUTPUTS",WORK/"outputs"))
PHASE1=OUT/"inhabiting-perception-phase-01"
PHASE4=ROOT/"inhabiting-perception-phase-04"
PHASE5=ROOT/"inhabiting-perception-phase-05"
PAINTINGS=ROOT/"impressionist paintings dataset"


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def json_file(name,value):
    path=DIST/"data"/(name+".json")
    path.parent.mkdir(parents=True,exist_ok=True)
    def clean(entry):
        if isinstance(entry,float) and not math.isfinite(entry):
            return None
        if isinstance(entry,list):
            return [clean(item) for item in entry]
        if isinstance(entry,dict):
            return {key:clean(item) for key,item in entry.items()}
        return entry
    path.write_text(json.dumps(clean(value),ensure_ascii=False,separators=(",",":"),allow_nan=False),encoding="utf-8")


def photo(path,asset,maximum=530,alpha=False):
    target=DIST/asset
    target.parent.mkdir(parents=True,exist_ok=True)
    if target.is_file() and target.stat().st_mtime>=path.stat().st_mtime:
        return
    with Image.open(path) as handle:
        image=ImageOps.exif_transpose(handle).convert("RGBA" if alpha else "RGB")
    image.thumbnail((maximum,maximum),Image.Resampling.LANCZOS)
    image.save(target,"WEBP",quality=79,method=4)


def clip_preview(row):
    target=DIST/row["asset"]
    target.parent.mkdir(parents=True,exist_ok=True)
    source=ROOT/row["source_file"]
    if not target.is_file() or target.stat().st_mtime<source.stat().st_mtime:
        with sf.SoundFile(source) as handle:
            rate=handle.samplerate
            wave=handle.read(min(len(handle),rate*12),dtype="float32",always_2d=True).mean(axis=1)
        divisor=math.gcd(rate,24000)
        sf.write(target,np.clip(resample_poly(wave,24000//divisor,rate//divisor),-1,1),24000,subtype="VORBIS")


def duration(value):
    try:
        seconds=float(value)
    except (ValueError,TypeError):
        return None
    return round(seconds,1) if math.isfinite(seconds) else None


inventory=read(PHASE1/"dataset_inventory.json")["datasets"]
subset=read(ROOT/"inhabiting-perception-phase-01/prototype_manifest.json")
split=read(PAINTINGS/"fragment_library/split.json")
visual=read(PHASE4/"recommendations.json")
sound=read(PHASE5/"category_based_matching/category_recommendations.json")
features=read(PAINTINGS/"phase03_features/features_raw.json")["rows"]
visual_by={row["fragment_id"]:row for row in visual["rows"]}
sound_by={row["fragment_id"]:row for row in sound["rows"]}
selected_refs={row["id"] for row in subset["abstract"]}
selected_audio={row["id"] for row in subset["audio"]}
eligible_audio,withheld_audio=screened_audio(ROOT)
clean_matcher=CleanRecommendations(PHASE5,eligible_audio)
catalog={}
tasks=[]
archive={}
for dataset in ("impressionist","abstract","audio"):
    rows=[]
    for item in inventory[dataset]:
        identity=item["id"]
        if dataset=="audio" and identity not in eligible_audio:
            continue
        row=dict(id=identity,title=item["title"],category=item["category"],
                 source=item["source_url"],license=item["license"])
        if dataset=="audio":
            row.update(author=item["author"],license_url=item["license_url"],
                       status=item["availability"],duration=duration(item["source_duration_sec"]),
                       prototype=identity in selected_audio)
            row["asset"]=f"media/listening/{identity}.ogg"
            tasks.append((clip_preview,({**row,"source_file":item["original_path"]},)))
        else:
            label=("Development" if identity in split["dev"] else "Held out") if dataset=="impressionist" else "Prototype reference"
            row.update(artist=item["artist"],date=item["date_display"],provider=item["source"],
                       asset=f"media/{dataset}/{identity}.webp",
                       prototype=identity in (set(split["dev"]+split["holdout"]) if dataset=="impressionist" else selected_refs))
            if row["prototype"]:
                row["subset_label"]=label
            tasks.append((photo,(ROOT/item["path"],row["asset"])))
        catalog[identity]=row
        rows.append(row)
    archive[dataset]=rows
    json_file(dataset,rows)

fragments=[]
for row in features:
    identity=row["id"]
    by_image=visual_by[identity]
    by_audio=sound_by[identity]
    asset=f"media/fragments/{identity}.webp"
    tasks.append((photo,(PAINTINGS/by_audio["classified_image"],asset,500,True)))
    matches={}
    for mode in ("weighted","random"):
        matches[mode]=[dict(id=hit["reference_id"],distance=hit["distance"],
                            strengths=hit["similar_groups"],difference=hit["largest_weighted_gap_group"],
                            eligible=hit["eligible"],coverage=hit["weighted_coverage"])
                       for hit in by_image[mode]]
    tracks=clean_matcher.rank(identity,by_audio["allowed_audio_categories"])
    fragments.append(dict(id=identity,painting_id=row["painting_id"],title=row["title"],artist=row["artist"],
                          asset=asset,category=by_audio["fragment_category"],kind=row["kind"],
                          allowed_audio_categories=by_audio["allowed_audio_categories"],
                          matches=matches,audio=tracks))
assert len(fragments)==159 and set(visual_by)==set(sound_by)=={row["id"] for row in fragments}
assert all(0<len(f["audio"])<=5 and len(f["matches"]["weighted"])==len(f["matches"]["random"])==5 for f in fragments)
json_file("atlas",fragments)
json_file("overview",dict(
    impressionist=len(archive["impressionist"]),abstract=len(archive["abstract"]),
    audio=len(archive["audio"]),prototype_art=len(selected_refs),prototype_audio=len(selected_audio & eligible_audio),development=len(split["dev"]),
    held_out=len(split["holdout"]),fragments=len(fragments),
    audio_categories=len({row["category"] for row in archive["audio"]}),
    weighted_matches=sum(len(row["matches"]["weighted"]) for row in fragments),
    audio_matches=sum(len(row["audio"]) for row in fragments),
))
hero=next(item for item in inventory["impressionist"] if item["id"]=="painting_141")
tasks.append((photo,(ROOT/hero["path"],"media/hero.webp",1550)))
with ThreadPoolExecutor(max_workers=8) as workers:
    list(workers.map(lambda job:job[0](*job[1]),tasks))
with np.load(PHASE5/"preprocessed_segments.npz",allow_pickle=False) as samples:
    clips={str(key):wave for key,wave in zip(samples["segment_ids"],samples["waveforms"],strict=True)}
    rate=int(samples["sample_rate_hz"])
    for fragment in fragments:
        for track in fragment["audio"]:
            target=DIST/track["clip"]
            target.parent.mkdir(parents=True,exist_ok=True)
            if not target.exists():
                sf.write(target,np.clip(clips[target.stem],-1,1),rate,subtype="VORBIS")
for source,target in [
    (OUT/"inhabiting-perception-phase-07/composition-comparison.jpg","composition-comparison.jpg"),
    (OUT/"inhabiting-perception-phase-07/matching-comparison.jpg","matching-comparison.jpg"),
    (OUT/"inhabiting-perception-phase-07-chromatic-brushwork/brushwork-comparison.jpg","material-comparison.jpg"),
]:
    folder=DIST/"media/studies"
    folder.mkdir(parents=True,exist_ok=True)
    shutil.copy2(source,folder/target)
for dataset in archive.values():
    assert all(not row.get("asset") or (DIST/row["asset"]).is_file() for row in dataset)
for fragment in fragments:
    assert (DIST/fragment["asset"]).is_file()
    assert all((DIST/track["clip"]).is_file() and track["id"] in catalog for track in fragment["audio"])
    assert all(hit["id"] in selected_refs for mode in fragment["matches"].values() for hit in mode)
listening={row["asset"] for row in archive["audio"]}
segments={track["clip"] for fragment in fragments for track in fragment["audio"]}
for directory, keep in [("listening",listening),("segments",segments)]:
    media_dir=DIST/"media"/directory
    for path in media_dir.glob("nature_*.ogg"):
        if path.relative_to(DIST).as_posix() not in keep:
            assert path.resolve().parent==media_dir.resolve()
            path.unlink()
print(f"Validated {sum(len(rows) for rows in archive.values())} archive records and {len(fragments)} atlas entries.")
print(f"{len(eligible_audio)} screened sounds; additionally withheld {len(withheld_audio)} candidates; "
      f"{len(selected_audio & eligible_audio)} screened prototype recordings; "
      f"{sum(len(row['audio']) for row in fragments)} ranked sound recommendations.")
