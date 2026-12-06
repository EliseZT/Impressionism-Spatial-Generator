"""Choose sRGB swatches and derive brush-detail tiles from real collage fragments."""

import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image


ROOT = Path(r"D:\桌面\skills\workflow demo\impressionist paintings dataset")
PHASE = Path("outputs/inhabiting-perception-phase-07")
OUTPUT = Path("outputs/inhabiting-perception-phase-07-materials")
TEXTURES = OUTPUT / "brush-tiles"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def rgb_hex(rgb):
    return "#"+"".join(f"{n:02x}" for n in rgb)


def extract_tile(path):
    with Image.open(path) as source:
        rgba = np.asarray(source.convert("RGBA"))
    gray = cv2.cvtColor(rgba[:,:,:3],cv2.COLOR_RGB2GRAY).astype("float32")/255
    opaque=(rgba[:,:,3]>=250).astype("float32")
    blur=cv2.GaussianBlur(gray*opaque,(0,0),5)
    weight=cv2.GaussianBlur(opaque,(0,0),5)
    residual=gray-blur/np.maximum(weight,1e-5)
    side=min(240,int(min(gray.shape)*.55))
    while side>=48:
        side=side//2*2+1
        fully_opaque=cv2.erode(opaque,np.ones((side,side),"uint8"),borderType=cv2.BORDER_CONSTANT,borderValue=0)
        energy=cv2.boxFilter(residual**2,-1,(side,side))
        score=np.where(fully_opaque>.99,energy,-1)
        y,x=np.unravel_index(score.argmax(),gray.shape)
        if score[y,x]>=0:
            break
        side=int(side*.8)
    else:
        raise ValueError(f"No solid brush patch in {path.name}")
    h=side//2
    box=(int(x-h),int(y-h),int(x+h+1),int(y+h+1))
    patch=residual[box[1]:box[3],box[0]:box[2]]
    assert np.all(opaque[box[1]:box[3],box[0]:box[2]])
    patch=patch-np.median(patch)
    scale=max(float(np.quantile(np.abs(patch),.97)),.02)
    norm=cv2.resize(np.clip(patch/scale,-1,1),(256,256),interpolation=cv2.INTER_CUBIC)
    step=np.arange(256)
    fade=np.clip(np.minimum(step,255-step)/14,0,1)
    encoded=np.uint8(np.rint(np.clip(.5+.43*norm*fade[:,None]*fade[None,:],0,1)*255))
    return Image.fromarray(encoded),box,scale


TEXTURES.mkdir(parents=True,exist_ok=True)
source=read(PHASE/"source-collage.json")
phase03={row["id"]:row for row in read(ROOT/"phase03_features/features_raw.json")["rows"]}
materials={}
for layer in source["layers"]:
    fragment=layer["fragment_id"]
    record=phase03[fragment]
    path=ROOT/record["input_path"]
    if hashlib.sha256(path.read_bytes()).hexdigest()!=layer["source_sha256"]:
        raise ValueError(f"Original fragment differs from Phase 07: {fragment}")
    palette=record["palette"]
    bright=max(palette,key=lambda swatch:np.dot([.2126,.7152,.0722],swatch["rgb"]))
    tile,box,p97=extract_tile(path)
    name=fragment+"-brush.png"
    tile.save(TEXTURES/name)
    materials[fragment]=dict(
        label=layer["label"],main_color=rgb_hex(palette[0]["rgb"]),light_color=rgb_hex(bright["rgb"]),
        full_palette=palette,source_path=record["input_path"],source_sha256=layer["source_sha256"],
        tile_path=f"brush-tiles/{name}",tile_crop_xyxy=box,
        extracted_high_pass_p97=p97,opaque_alpha_threshold=250,
    )
config=dict(schema="hybrid-material-compare/v1",model_id="d-hybrid",camera="axon",pixel_ratio=1.5,
            repeat_m=1.35,albedo_detail_gain=.54,bump_scale=.034,
            crop_detail_base_xyxy=[540,320,870,550],materials=materials,
            connector_materials={"left":"painting_141_sem_001","right":"painting_124_abs_004"},
            assignment="Planes use the most frequent sRGB swatch; columns and supporting ribbons use the lightest palette swatch. Shared connectors inherit the bridge on the left and the water reflection on the right.",
            tile_method="Select a high-detail opaque fragment patch; subtract a Gaussian low pass with sigma 5 source pixels; robustly scale absolute residual by its 97th percentile; taper tile edges over 14 pixels.")
(OUTPUT/"material-config.json").write_text(json.dumps(config,indent=2)+"\n",encoding="utf8")
