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


ROOT = Path("D:/桌面/skills/workflow demo")
SOURCE_SITE = ROOT / "Local Reference Studio"
IMP = ROOT / "impressionist paintings dataset"
ABS = ROOT / "abstract_dataset"
WORK = Path("work/studio-holdout-20")
DIST = WORK / "dist"
PROTOCOL = 50620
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
assert not set(holdout) & known

groups = defaultdict(list)
for row in catalog:
    if row["id"] not in known | set(holdout) and (IMP / "paintings" / (row["id"] + ".jpg")).is_file():
        groups[row["category"]].append(row["id"])
for values in groups.values():
    randomizer.shuffle(values)
categories = sorted(groups)
chosen = holdout[:]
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
crop_templates = [
    (.06, .07, .72, .65), (.29, .09, .94, .72), (.12, .35, .78, .96), (.34, .33, .94, .92),
]
polygons = [
    [(.03,.14),(.85,.04),(.98,.29),(.94,.82),(.67,.96),(.08,.88)],
    [(.10,.05),(.96,.19),(.92,.89),(.60,.98),(.05,.77),(.02,.37)],
    [(.05,.10),(.74,.03),(.96,.17),(.93,.70),(.76,.96),(.07,.97)],
    [(.04,.20),(.28,.04),(.91,.08),(.98,.88),(.60,.97),(.05,.72)],
]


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
        image.save(buffer,"WEBP",quality=82,method=4)
    return "data:image/webp;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


for idx, painting_id in enumerate(chosen):
    painting = catalog_by_id[painting_id]
    original = IMP / "paintings" / (painting_id + ".jpg")
    with Image.open(original) as loaded:
        image = loaded.convert("RGB")
    source_records.append({"paintingId": painting_id, "title": painting["title"], "artist": painting["artist"],
                           "source": painting["source"], "license": painting["license"],
                           "split": "frozen holdout" if painting_id in holdout else "archive-only holdout",
                           "sha256": sha256(original.read_bytes()).hexdigest()})
    shift = idx % 4
    for index in range(4):
        identity = f"{painting_id}_heldout_{index + 1:02}"
        template = crop_templates[(index+shift)%len(crop_templates)]
        box = tuple(round(coordinate * (image.width if axis%2==0 else image.height)) for axis,coordinate in enumerate(template))
        crop = image.crop(box)
        crop.thumbnail((500,500),Image.Resampling.LANCZOS)
        smooth_alpha = Image.new("L", (crop.width*2,crop.height*2))
        points = polygons[(idx+2*index)%len(polygons)]
        if (idx+index)%5:
            ImageDraw.Draw(smooth_alpha).polygon([(round(x*(smooth_alpha.width-1)),round(y*(smooth_alpha.height-1)))
                                                  for x,y in points],fill=255)
        else:
            ImageDraw.Draw(smooth_alpha).ellipse((1,1,smooth_alpha.width-2,smooth_alpha.height-2),fill=255)
        mask_image = smooth_alpha.resize(crop.size,Image.Resampling.LANCZOS)
        rgba = crop.convert("RGBA")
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
        assert hits[0]["eligible"], identity
        asset = f"media/holdout20/{identity}.webp"
        path = DIST / asset
        rgba.save(path,"WEBP",quality=89,method=4)
        payload["fragments"][identity]={"id":identity,"category":painting["category"],"title":painting["title"],
                                       "paintingId":painting_id,"size":rgba.size,"thumb":thumb(path),"features":values,"matches":hits}
        new_atlas[identity] = {"id":identity,"painting_id":painting_id,"category":painting["category"],
                               "title":painting["title"],"artist":painting["artist"],"asset":asset,"audio":[],
                               "matches":{"weighted":hits,"random":[],"human":[]},"label":"Held-out crop","kind":"holdout"}
        records[identity]={"paintingId":painting_id,"sourceBoxXYXY":box,"dimensions":rgba.size,
                           "method":"Deterministic polygon or ellipse cutout from the original image",
                           "referenceMatches":hits}
        vectors[identity] = result

write(DIST/"data/atlas.json",atlas+list(new_atlas.values()))
data_module.write_text("export default "+json.dumps(payload,ensure_ascii=False,separators=(",",":"),allow_nan=False)+";\n",encoding="utf-8")

styles=[
    ("Open pair",2,"P08"),("Offset triad",3,"P01"),("Diagonal sweep",4,"P04"),("Perimeter frame",5,"P02"),("Interwoven six",6,"P06"),
    ("Opposed panels",2,"P02"),("Axial triad",3,"P04"),("Broken ring",4,"P08"),("Terraced band",5,"P06"),("Switchback",6,"P01"),
    ("Near and far",2,"P04"),("Frame and gap",3,"P02"),("Orthogonal crossing",4,"P06"),("Broken axis",5,"P01"),("Radial six",6,"P08"),
    ("Twin anchors",2,"P01"),("Open corner",3,"P06"),("Interrupted perimeter",4,"P02"),("Radial counterweight",5,"P08"),("Vertically staggered",6,"P04"),
]
ids = []
for j in range(4):
    order = chosen[:]
    random.Random(PROTOCOL+j).shuffle(order)
    ids.extend(f"{painting_id}_heldout_{j+1:02}" for painting_id in order)
# Allocate without replacement and prevent the same source painting appearing twice in a collage.
remaining = ids[:]
scenes = []
for index,(title,count,proto) in enumerate(styles):
    used=set()
    selections=[]
    for i in range(count):
        eligible=[item for item in remaining if records[item]["paintingId"] not in used]
        count_left={key:sum(records[item]["paintingId"]==key for item in remaining) for key in chosen}
        identity=max(eligible,key=lambda item:count_left[records[item]["paintingId"]])
        used.add(records[identity]["paintingId"])
        remaining.remove(identity)
        theta=2*math.pi*i/count+index*.38
        mode=index%5
        if mode==0:
            cx=480+(255 if i%2 else -235);cy=276+(i%2)*126
        elif mode==1:
            cx=480+247*math.cos(theta);cy=340+155*math.sin(theta)
        elif mode==2:
            t=i/max(count-1,1)-.5
            cx=480+t*520;cy=340+t*245+(66 if i%2 else -45)
        elif mode==3:
            cx=480+265*math.cos(theta);cy=340+182*math.sin(theta)
        else:
            cx=480+210*math.cos(theta);cy=340+140*math.sin(theta)
        width=[298,228,191,246,164,221][(i+index)%6]+randomizer.randint(-18,22)
        # Respect the artboard for elongated portrait crops.
        w,h=records[identity]["dimensions"]
        width=min(width,round(256*w/h))
        selections.append({"id":identity,"x":round(cx+randomizer.uniform(-17,17),1),
                           "y":round(cy+randomizer.uniform(-17,17),1),"width":width,
                           "angle":round((math.sin(theta)*27 if mode!=3 else 0)+randomizer.uniform(-13,13),1),
                           "opacity":round(.72+.27*randomizer.random(),2)})
    scenes.append({"id":f"Study-{index+1:02}","title":title,"prototype":proto,"layers":selections})
assert not remaining
assert len({layer["id"] for scene in scenes for layer in scene["layers"]})==80
write(WORK/"protocol.json",{"seed":PROTOCOL,"developmentPaintingIds":sorted(known),"sourcePaintings":source_records,
                           "records":records,"scenes":scenes,"frozenNormalizerCounts":normalizer["fit_counts"],
                           "matchingConfig":config,"heldoutFeatureCount":len(vectors)})
print(f"Prepared {len(scenes)} cases, {len(records)} real crops, {len(chosen)} disjoint paintings and {len(refs)} frozen references.")
