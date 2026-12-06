from pathlib import Path
from io import BytesIO
from collections import defaultdict
from hashlib import sha256
import base64
import json
import math
import random
import shutil

import numpy as np
from PIL import Image, ImageDraw

import phase03 as features
import phase04 as matching

features.cv.setNumThreads(1)


ROOT = Path("D:/桌面/skills/workflow demo")
SOURCE_SITE = ROOT / "Local Reference Studio"
IMP = ROOT / "impressionist paintings dataset"
ABS = ROOT / "abstract_dataset"
WORK = Path("work/studio-holdout-layered-20")
DIST = WORK / "dist"
PROTOCOL = 51220
randomizer = random.Random(PROTOCOL)


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


for folder in ("dist", "spatial-src"):
    shutil.copytree(SOURCE_SITE / folder, WORK / folder, dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns("node_modules"))
data_module = WORK / "spatial-src/engine/hybrid-data.mjs"
payload = json.loads(data_module.read_text(encoding="utf-8").strip().removeprefix("export default ").removesuffix(";"))
atlas = read(DIST / "data/atlas.json")
catalog = read(DIST / "data/impressionist.json")
catalog_by_id = {row["id"]: row for row in catalog}
previous_feature_rows = read(IMP / "phase03_features/features_raw.json")["rows"]
split = read(IMP / "fragment_library/split.json")
known = {row["painting_id"] for row in previous_feature_rows} | {row["painting_id"] for row in atlas}
known |= {entry["paintingId"] for entry in payload["fragments"].values()}
holdout = list(split["holdout"])
pilot = {row["paintingId"] for row in read(Path("work/studio-holdout-20/protocol.json"))["sourcePaintings"]}
assert not set(holdout) & known

groups = defaultdict(list)
for row in catalog:
    if row["id"] not in known | set(holdout) | pilot and (IMP / "paintings" / (row["id"] + ".jpg")).is_file():
        groups[row["category"]].append(row["id"])
for values in groups.values():
    randomizer.shuffle(values)
categories = sorted(groups)
chosen = []
while len(chosen) < 20:
    for category in categories:
        if groups[category] and len(chosen) < 20:
            chosen.append(groups[category].pop())
assert len(set(chosen)) == 20 and not set(chosen) & known

normalizer = read(IMP / "phase03_features/normalization.json")
frozen_reference_rows, refs, reference_normalizer = matching.load_dataset(ABS)
assert normalizer == reference_normalizer
assert set(refs) == set(payload["references"])
config = read(ROOT / "inhabiting-perception-phase-04/matching_config.json")
config = {**matching.CONFIG, **{key:value for key,value in config.items() if key in matching.CONFIG}}
total = sum(config["weights"].values())
weights = {key: n / total for key, n in config["weights"].items()}

media = DIST / "media/holdout20"
media.mkdir(parents=True, exist_ok=True)
new_atlas = {}
records = {}
vectors = {}
source_records = []
def measure_crop(rgb, mask, row):
    previous = features.read_image
    features.read_image = lambda *_: (rgb, mask, row.copy())
    try:
        return features.measure("impressionist", row)[0]
    finally:
        features.read_image = previous


def thumb(path):
    with Image.open(path) as image:
        image.thumbnail((300,300),Image.Resampling.LANCZOS)
        image=image.convert("RGBA")
        buffer=BytesIO()
        image.save(buffer,"WEBP",quality=82,method=2)
    return "data:image/webp;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")



# Backdrop and ground carry the largest scale; the open focal cutout and small accents
# make separate visual beats. Layer coordinates are Fabric artboard pixels.
families = [
    ("Layered horizon", [
      ("sky", 481,159,965,-5,1,2.55), ("disc", 542,321,315,14,1,1.05),
      ("terrain", 475,556,955,6,1,2.75), ("rise", 250,472,364,-13,.95,1.82),
      ("accent", 759,362,124,19,1,1.2), ("accent", 682,411,81,-13,.96,1.3)]),
    ("Torn aperture", [
      ("sky", 479,159,1000,7,1,2.15), ("terrain", 504,538,1000,-8,1,2.5),
      ("window", 511,343,397,-12,1,1.18), ("frame", 511,343,475,-12,1,1.18),
      ("rise", 250,563,313,25,.97,1.72), ("accent", 717,206,121,-22,1,1.4)]),
    ("Diagonal passage", [
      ("sky", 438,209,994,-8,1,2.26), ("terrain", 512,549,994,6,1,2.72),
      ("ridge", 707,357,333,-27,.98,1.55), ("ribbon", 453,451,617,-21,1,3.9),
      ("accent", 214,414,125,14,1,1.12), ("accent", 790,254,103,-16,1,1.32)]),
    ("Framed clearing", [
      ("sky", 499,185,971,-3,1,2.24), ("terrain", 501,548,980,-3,1,2.73),
      ("ridge", 152,280,304,-18,1,.84), ("ridge", 841,312,261,24,.97,.97),
      ("disc", 538,337,308,11,1,1.17), ("rise", 414,566,424,-12,.96,2.1),
      ("accent", 650,446,103,-23,1,1.35)]),
    ("Fragmented threshold", [
      ("sky", 482,180,988,5,1,2.35), ("terrain", 504,556,980,-6,1,2.87),
      ("window", 343,355,365,-16,1,1.24), ("ribbon", 544,403,524,19,.96,4.1),
      ("ridge", 721,451,347,-23,1,1.55), ("accent", 617,256,117,23,1,1.15),
      ("accent", 765,310,81,-19,1,1.25)]),
]
titles = [
  "Copper Tide", "Blue Through the Breach", "Path across the Bank", "The Enclosed Meadow", "Broken Estuary",
  "Apricot Horizon", "Light behind the Paper", "Two Shores", "An Opening in Green", "Fold in the Field",
  "An Unlikely Dawn", "The Cutaway Garden", "Crossing at Dusk", "Shelter for the Sky", "The Far Edge",
  "A Sun Below the Ridge", "A Window in the Hills", "The Slanted Crossing", "The Overgrown Portal", "Interrupted Shoreline",
]
prototypes = [
  ("P08","P01","P04","P02","P06"),
  ("P02","P04","P08","P06","P01"),
  ("P04","P02","P06","P01","P08"),
  ("P01","P06","P02","P08","P04"),
]
profiles = {
  "sky":[(.0,.02),(.98,.01),(1,.84),(.81,.93),(.57,.83),(.42,.95),(.12,.88),(0,.97)],
  "terrain":[(0,.35),(.15,.21),(.33,.26),(.58,.06),(.74,.19),(1,.29),(1,1),(0,1)],
  "window":[(.03,.21),(.25,.10),(.41,.14),(.63,.02),(.88,.16),(.97,.43),(.90,.79),(.78,.89),(.43,.93),(.22,.98),(.05,.75)],
  "ridge":[(.03,.84),(.11,.61),(.25,.66),(.29,.38),(.41,.39),(.53,.13),(.65,.06),(.77,.27),(.92,.34),(.98,.88),(.69,.96),(.27,.91)],
  "rise":[(.02,.86),(.19,.55),(.29,.51),(.42,.33),(.62,.31),(.73,.07),(.88,.24),(.98,.88),(.79,.96),(.35,.94)],
  "ribbon":[(.01,.29),(.23,.35),(.51,.20),(.79,.25),(.99,.06),(.98,.47),(.76,.57),(.56,.67),(.31,.71),(.02,.98)],
  "accent":[(.05,.65),(.25,.42),(.31,.21),(.57,.33),(.80,.05),(.98,.20),(.76,.76),(.48,.93),(.25,.88)],
}
role_offsets = (0, 7, 3, 14, 10, 16, 5)
images = {}
for painting_id in chosen:
    art = catalog_by_id[painting_id]
    original = IMP / "paintings" / (painting_id + ".jpg")
    with Image.open(original) as loaded:
        images[painting_id] = loaded.convert("RGB")
    source_records.append({"paintingId":painting_id,"title":art["title"],"artist":art["artist"],
                           "source":art["source"],"license":art["license"],"split":"fresh archive-only holdout",
                           "sha256":sha256(original.read_bytes()).hexdigest()})


def torn(profile, width, height, roughness=.011):
    points = []
    for (x,y),(a,b) in zip(profile, profile[1:] + profile[:1]):
        segments = max(2, round(math.hypot(x-a,y-b)*25))
        for s in range(segments):
            t=s/segments
            dx=randomizer.uniform(-roughness,roughness) if s else 0
            dy=randomizer.uniform(-roughness,roughness) if s else 0
            points.append((round((x+(a-x)*t+dx)*(width-1)),round((y+(b-y)*t+dy)*(height-1))))
    return points


scenes = []
for case_index, title in enumerate(titles):
    family, layout = families[case_index%len(families)]
    variation = case_index//len(families)
    case_id=f"Study-{case_index+1:02}"
    placements = []
    for layer,(role,cx,cy,width,angle,opacity,ratio) in enumerate(layout):
        painting_id = chosen[(case_index+role_offsets[layer])%len(chosen)]
        painting = catalog_by_id[painting_id]
        original = IMP / "paintings" / (painting_id + ".jpg")
        image = images[painting_id]
        for attempt in range(12):
            use = (.94 if role in ("sky","terrain") else .59) + randomizer.uniform(-.045,.045)
            if attempt:
                use=randomizer.uniform(.64,.97)
            w=min(image.width, round(image.height*ratio))*use
            h=w/ratio
            vertical_position={"sky":.09,"terrain":.94,"rise":.72,"ribbon":.59}.get(role,.47)
            x=round((image.width-w)*randomizer.uniform(.13,.87))
            if attempt:
                vertical_position=randomizer.random()
            y=round((image.height-h)*min(1,max(0,vertical_position+(randomizer.uniform(-.13,.13) if attempt==0 else 0))))
            box=(x,y,round(x+w),round(y+h))
            identity=f"{painting_id}_layered_{case_index+1:02}_{layer+1:02}"
            crop=image.crop(box)
            crop.thumbnail((600,600),Image.Resampling.LANCZOS)
            smooth_alpha=Image.new("L",(crop.width*2,crop.height*2))
            aw,ah=smooth_alpha.size
            draw=ImageDraw.Draw(smooth_alpha)
            shape=role
            if role=="disc":
                draw.ellipse((3,3,aw-4,ah-4),fill=255)
            elif role=="frame":
                profile=profiles["window"]
                outer=[(.5+(x-.5)*1.03,.5+(y-.5)*1.03) for x,y in profile]
                inner=[(.5+(x-.5)*.70,.5+(y-.5)*.73) for x,y in profile]
                draw.polygon(torn(outer,aw,ah),fill=255)
                draw.polygon(torn(inner,aw,ah),fill=0)
            else:
                draw.polygon(torn(profiles[shape],aw,ah),fill=255)
            mask_image=smooth_alpha.resize(crop.size,Image.Resampling.LANCZOS)
            rgba=crop.convert("RGBA")
            rgba.putalpha(mask_image)
            raw = {"id":identity,"painting_id":painting_id,"title":painting["title"],"artist":painting["artist"],
                   "input_path":original.name,"crop_xyxy":list(box),"kind":"held-out geometric crop",
                   "label":painting["category"],"source":painting["source"]}
            result = measure_crop(np.asarray(crop),np.asarray(mask_image)>=128,raw)
            values = result["features"]
            vector = {key:None if values[key] is None else
                      (values[key]-param["center"])/param["scale"] for key,param in normalizer["parameters"].items()}
            compared = {ref:matching.distance(vector,refvec,config,weights) for ref,refvec in refs.items()}
            threshold = config["minimum_weighted_coverage"]
            ranked = sorted(compared,key=lambda ref:(compared[ref][1]<threshold,compared[ref][0],ref))[:5]
            hits=[{"id":ref,"distance":compared[ref][0],"coverage":compared[ref][1],"eligible":compared[ref][1]>=threshold,
                   "rank":rank,"title":frozen_reference_rows[ref]["title"],"artist":frozen_reference_rows[ref]["artist"]}
                  for rank,ref in enumerate(ranked,1)]
            if hits[0]["eligible"]:
                break
        else:
            raise ValueError(f"No eligible reference for {identity}: {hits[0]}")
        asset = f"media/holdout20/{identity}.webp"
        path = DIST / asset
        rgba.save(path,"WEBP",quality=89,method=2)
        payload["fragments"][identity]={"id":identity,"category":painting["category"],"title":painting["title"],
                                       "paintingId":painting_id,"size":rgba.size,"thumb":thumb(path),"features":values,"matches":hits}
        new_atlas[identity] = {"id":identity,"painting_id":painting_id,"category":painting["category"],
                               "title":painting["title"],"artist":painting["artist"],"asset":asset,"audio":[],
                               "matches":{"weighted":hits,"random":[],"human":[]},"label":"Held-out crop","kind":"holdout"}
        records[identity]={"paintingId":painting_id,"sourceBoxXYXY":box,"dimensions":rgba.size,
                           "method":"Layered editorial cutout from the original image",
                           "role":role,"referenceMatches":hits}
        vectors[identity] = result


        # Keep the window and its outer paper frame registered while the other layers shift.
        flip=1 if variation in (0,2) else -1
        shift_x=(variation-1.5)*20 if role in ("window","frame") else randomizer.uniform(-35,35)
        shift_y=(variation-1.5)*12 if role in ("window","frame") else randomizer.uniform(-27,27)
        width_scale=1+(variation-1.5)*.06 if role in ("window","frame") else randomizer.uniform(.90,1.08)
        placements.append({"id":identity,"x":round(480+flip*(cx-480+shift_x),1),
                           "y":round(cy+shift_y,1),"width":round(width*width_scale),
                           "angle":round(angle*flip+((variation-1.5)*3 if role in ("window","frame") else randomizer.uniform(-5,5)),1),
                           "opacity":opacity,"role":role})
    assert len({records[item["id"]]["paintingId"] for item in placements})==len(placements)
    scenes.append({"id":case_id,"title":title,"approach":family,
                   "prototype":prototypes[variation][case_index%len(families)],"layers":placements})
assert not set(chosen) & (known | pilot | set(holdout))
assert len(records)==sum(len(scene["layers"]) for scene in scenes)
write(DIST/"data/atlas.json",atlas+list(new_atlas.values()))
data_module.write_text("export default "+json.dumps(payload,ensure_ascii=False,separators=(",",":"),allow_nan=False)+";\n",encoding="utf-8")

write(WORK/"protocol.json",{"seed":PROTOCOL,"developmentPaintingIds":sorted(known),"excludedPriorPilotPaintingIds":sorted(pilot),"sourcePaintings":source_records,
                           "records":records,"scenes":scenes,"frozenNormalizerCounts":normalizer["fit_counts"],
                           "matchingConfig":config,"heldoutFeatureCount":len(vectors)})
print(f"Prepared {len(scenes)} cases, {len(records)} real crops, {len(chosen)} disjoint paintings and {len(refs)} frozen references.")
