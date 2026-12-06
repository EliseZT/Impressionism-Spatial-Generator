"""Build matched overview and in-frame detail comparisons."""

import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

folder=Path("outputs/inhabiting-perception-phase-07-materials")
params=json.loads((folder/"material-parameters.json").read_text(encoding="utf8"))
dpr=params["pixel_ratio"]
detail=tuple(round(value*dpr) for value in params["crop_detail_base_xyxy"])
overview=tuple(round(value*dpr) for value in (0,134,1080,726))
panel_width=486
sheet=Image.new("RGB",(1496,739),"#f3f4ef")
draw=ImageDraw.Draw(sheet)
title=ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf",28)
head=ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf",18)
body=ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf",15)
ink="#20342d"
draw.text((18,12),"Hybrid composition · Material comparison",font=title,fill=ink)
draw.text((18,46),"Same Phase 07 geometry, axonometric camera, lighting and framing",font=body,fill="#4e635c")
views=[]
for index,shot in enumerate(params["screenshots"]):
    path=folder/shot["file"]
    assert hashlib.sha256(path.read_bytes()).hexdigest()==shot["screenshot_sha256"]
    with Image.open(path) as image:
        assert list(image.size)==params["render_pixels"]
        frame=image.convert("RGB")
    views.append(np.asarray(frame).astype("int16"))
    x=14+index*494
    draw.text((x,74),shot["label"],font=head,fill=ink)
    upper=frame.crop(overview)
    upper.thumbnail((panel_width,276),Image.Resampling.LANCZOS)
    sheet.paste(upper,(x,103))
    lower=frame.crop(detail)
    lower.thumbnail((panel_width,345),Image.Resampling.LANCZOS)
    sheet.paste(lower,(x,391))
draw.text((14,366),"Matched crops from the same screenshots",font=body,fill="#4e635c")
sheet.save(folder/"material-comparison.jpg",quality=95)

assert not np.array_equal(views[0],views[1])
assert not np.array_equal(views[1],views[2])
delta=np.abs(views[1]-views[2]).max(axis=2)
x0,y0,x1,y1=detail
checks={
    "identical_element_counts":len({row["elements"] for row in params["screenshots"]})==1,
    "pixel_dimensions":params["render_pixels"],
    "overview_crop_pixels_xyxy":list(overview),
    "detail_crop_pixels_xyxy":list(detail),
    "brushwork_changed_pixels":int(np.count_nonzero(delta)),
    "brushwork_changed_pixels_in_detail":int(np.count_nonzero(delta[y0:y1,x0:x1])),
}
(folder/"verification.json").write_text(json.dumps(checks,indent=2)+"\n",encoding="utf8")
print(json.dumps(checks))
