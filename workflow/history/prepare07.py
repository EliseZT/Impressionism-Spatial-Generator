"""Freeze a source collage and prepare the recorded feature/match inputs."""
import json
import hashlib
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

root = Path(r"D:\桌面\skills\workflow demo")
impressionist = root / "impressionist paintings dataset"
abstract = root / "abstract_dataset"
review = Path("outputs/inhabiting-perception-phase-07")
review.mkdir(parents=True,exist_ok=True)


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


fragment_data = {row["id"]:row for row in read(impressionist/"phase03_features/features_raw.json")["rows"]}
reference_data = {row["id"]:row for row in read(abstract/"phase03_features/features_raw.json")["rows"]}
phase04 = read(root/"inhabiting-perception-phase-04/recommendations.json")
matches = {row["fragment_id"]:row for row in phase04["rows"]}
placements = [
    ("painting_227_sem_001","Park path",3.3,-3.9,4.8,4.7,-11,.96),
    ("painting_124_abs_004","Water reflection",3.2,2.3,5.0,4.5,10,.89),
    ("painting_141_sem_001","Bridge", -3.4,-2.3,5.4,4.1,-8,1.0),
    ("painting_211_sem_001","Dancer", -3.05,3.6,3.1,4.5,13,.97),
]

width, height = 18, 15
ppm = 67
canvas = Image.new("RGBA", (width*ppm,height*ppm), "#e9ece5")
draw = ImageDraw.Draw(canvas)
for x in range(width+1):
    draw.line((x*ppm,0,x*ppm,height*ppm),fill="#dce2da")
for y in range(height+1):
    draw.line((0,y*ppm,width*ppm,y*ppm),fill="#dce2da")
layers = []
for order,(identity,label,x,z,w,h,yaw,opacity) in enumerate(placements):
    source = fragment_data[identity]
    path = impressionist/source["input_path"]
    with Image.open(path) as handle:
        original = handle.convert("RGBA")
    bounds = original.getchannel("A").getbbox()
    tight = original.crop(bounds)
    scale = min(w/tight.width,h/tight.height)
    extent = (tight.width*scale,tight.height*scale)
    piece = tight.resize(tuple(round(value*ppm) for value in extent),Image.Resampling.LANCZOS)
    piece.putalpha(piece.getchannel("A").point(lambda n:round(n*opacity)))
    piece = piece.rotate(yaw,Image.Resampling.BICUBIC,expand=True)
    center = ((x+width/2)*ppm,(z+height/2)*ppm)
    canvas.alpha_composite(piece,tuple(round(a-b/2) for a,b in zip(center,piece.size)))
    mapping = {}
    for kind in ("weighted","random"):
        pick = matches[identity][kind][0]
        entry = reference_data[pick["reference_id"]]
        mapping[kind] = dict(id=pick["reference_id"],title=entry["title"],distance=pick["distance"],
                             source_path=entry["input_path"], features=entry["features"])
    layers.append(dict(fragment_id=identity,painting_id=source["painting_id"],label=label,
                       title=source["title"],source_path=source["input_path"],alpha_bbox_xyxy=bounds,
                       source_sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                       center_xz=[x,z],rotation_y_degrees=yaw,opacity=opacity,layer_order=order,
                       bounding_size_xz=extent,features=source["features"],matched=mapping))
canvas.convert("RGB").save(review/"source-collage.png")
data = dict(schema="controlled-collage/v1",world_units="meters",collage_size_xz=[width,height],
            preview_pixels_per_meter=ppm,layers=layers,
            phase04_random_seed=phase04["config"]["random_seed"],
            phase04_weights=phase04["weights"])
(review/"source-collage.json").write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
