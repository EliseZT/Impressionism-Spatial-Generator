"""Derive stronger color variation from the exact source patches of the first brush study."""
import hashlib
import json
from pathlib import Path
import shutil

import cv2
import numpy as np
from PIL import Image

original=Path("outputs/inhabiting-perception-phase-07-materials")
output=Path("outputs/inhabiting-perception-phase-07-chromatic-brushwork")
sources=Path(r"D:\桌面\skills\workflow demo\impressionist paintings dataset")
config=json.loads((original/"material-config.json").read_text(encoding="utf-8"))
config.update(schema="hybrid-chromatic-brushwork/v1", tonal_gain=.88, chroma_gain=.36,
              color_detail_method="RGB residual from an opaque source patch, Gaussian band pass sigma 1.25 and 13 source pixels, channel median centered, 98th-percentile normalization, 14 pixel edge taper. Original grayscale tile remains the bump map.")
luma=np.array([.2126,.7152,.0722],dtype="float32")
position=np.arange(256)
fade=np.clip(np.minimum(position,255-position)/14,0,1)
taper=fade[:,None]*fade[None,:]
for identity,record in config["materials"].items():
    path=sources/record["source_path"]
    if hashlib.sha256(path.read_bytes()).hexdigest()!=record["source_sha256"]:
        raise ValueError(f"Source fragment changed: {identity}")
    with Image.open(path) as image:
        patch=np.asarray(image.convert("RGBA").crop(tuple(record["tile_crop_xyxy"])))
    assert np.all(patch[:,:,3]>=record["opaque_alpha_threshold"])
    rgb=patch[:,:,:3].astype("float32")/255
    band=cv2.GaussianBlur(rgb,(0,0),1.25)-cv2.GaussianBlur(rgb,(0,0),13)
    band-=np.median(band,axis=(0,1))
    tone=band@luma
    chroma=band-tone[:,:,None]
    tonal_scale=max(float(np.quantile(np.abs(tone),.98)),.014)
    chroma_scale=max(float(np.quantile(np.abs(chroma),.98)),.011)
    detail=.28*np.clip(tone/tonal_scale,-1,1)[:,:,None]+.29*np.clip(chroma/chroma_scale,-1,1)
    detail=cv2.resize(detail,(256,256),interpolation=cv2.INTER_CUBIC)*taper[:,:,None]
    texture=np.rint(np.clip(.5+detail,0,1)*255).astype("uint8")
    relative=Path("brush-tiles")/(identity+"-chromatic.png")
    (output/relative).parent.mkdir(parents=True,exist_ok=True)
    Image.fromarray(texture).save(output/relative)
    shutil.copy2(original/record["tile_path"],output/record["tile_path"])
    record.update(color_tile_path=relative.as_posix(),tonal_p98=tonal_scale,chroma_p98=chroma_scale)
(output/"material-config.json").write_text(json.dumps(config,indent=2)+"\n",encoding="utf-8")
