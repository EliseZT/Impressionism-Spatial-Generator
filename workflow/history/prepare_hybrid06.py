"""Bundle real fragment, reference, and measurement records for the offline lab."""

import base64
import io
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(r"D:\桌面\skills\workflow demo")
SITE = Path("work/phase08-site/dist")
OUT = Path("outputs/inhabiting-perception-phase-06")


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def thumbnail(path, longest, alpha=False):
    with Image.open(path) as handle:
        image = handle.convert("RGBA" if alpha else "RGB")
    image.thumbnail((longest,longest),Image.Resampling.LANCZOS)
    buffer=io.BytesIO()
    image.save(buffer,"WEBP",quality=72,method=4)
    return "data:image/webp;base64,"+base64.b64encode(buffer.getvalue()).decode("ascii")


def extract_shape(path):
    with Image.open(path) as handle:
        image=handle.convert("RGB")
    image.thumbnail((420,420),Image.Resampling.LANCZOS)
    a=np.asarray(image)
    gray=cv2.cvtColor(a,cv2.COLOR_RGB2GRAY)
    edge=cv2.Canny(cv2.GaussianBlur(gray,(5,5),1.25),37,90)
    height,width=edge.shape
    edge[:4]=0
    edge[-4:]=0
    edge[:,:4]=0
    edge[:,-4:]=0
    contours,_=cv2.findContours(edge,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
    usable=[path for path in contours if cv2.arcLength(path,False)>=max(width,height)*.045]
    longest=sorted(usable,key=lambda path:cv2.arcLength(path,False),reverse=True)[:28]
    paths=[]
    for path in longest:
        compact=cv2.approxPolyDP(path,1.3,False).reshape(-1,2)
        if len(compact)>=2:
            paths.append([(round(x/width,4),round(y/height,4)) for x,y in compact])
    ys,xs=np.nonzero(edge)
    center=(float(xs.mean()/width),float(ys.mean()/height)) if len(xs) else (.5,.5)
    regions=np.array_split(edge,3,axis=0)
    gradient=[float(section.mean()/255) for section in regions]
    return dict(paths=paths,edgeCentroid=center,fragmentation=min(1,len(usable)/80),
                gradient=gradient,aspect=width/height,contours=len(usable))


site_atlas=read(SITE/"data/atlas.json")
site_abstract={row["id"]:row for row in read(SITE/"data/abstract.json")}
impressionist=ROOT/"impressionist paintings dataset"
phase3=read(impressionist/"phase03_features/features_raw.json")["rows"]
phase3_by={row["id"]:row for row in phase3}
ref3=read(ROOT/"abstract_dataset/phase03_features/features_raw.json")["rows"]
data=dict(
    defaultCollage=read(Path("outputs/inhabiting-perception-phase-09/starter-collage.json")),
    fragments={},references={},
)
feature_names={"edge_share","tensor_coherence","turn_gentle_share","turn_sharp_share",
               "contour_length_p75","long_contour_share","quiet_share","quiet_largest_share",
               "lightness_contrast","repeat_x","repeat_y","density_lr_delta","density_tb_delta",
               *(f"direction_{i}" for i in range(8))}
for row in site_atlas:
    identity=row["id"]
    datum=phase3_by[identity]
    with Image.open(SITE/row["asset"]) as handle:
        size=handle.size
    data["fragments"][identity]=dict(id=identity,category=row["category"],title=row["title"],
        paintingId=row["painting_id"],size=size,thumb=thumbnail(SITE/row["asset"],230,True),
        features={key:value for key,value in datum["features"].items() if key in feature_names},
        matches=row["matches"]["weighted"])
for row in ref3:
    identity=row["id"]
    archive=site_abstract[identity]
    original=ROOT/"abstract_dataset"/row["input_path"]
    data["references"][identity]=dict(
        id=identity,title=row["title"],artist=row["artist"],category=archive["category"],source=archive["source"],
        thumb=thumbnail(SITE/archive["asset"],380),geometry=extract_shape(original),
        features={key:value for key,value in row["features"].items() if key in feature_names})
assert len(data["fragments"])==159 and len(data["references"])==25
(OUT/"hybrid-data.mjs").write_text("export default "+json.dumps(data,ensure_ascii=False,
    separators=(",",":"),allow_nan=False)+";\n",encoding="utf8")
