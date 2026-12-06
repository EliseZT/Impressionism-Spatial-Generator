"""Assemble controlled comparison sheets and record geometry observations."""
import json
import math
from pathlib import Path
from statistics import mean

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

out = Path("outputs/inhabiting-perception-phase-07")
root = Path(r"D:\桌面\skills\workflow demo")
data = json.loads((out/"experiment-parameters.json").read_text(encoding="utf8"))
source = json.loads((out/"source-collage.json").read_text(encoding="utf8"))
models = {model["id"]:model for model in data["models"]}
main_ids = data["comparison"]["main_conditions"]
names = {
    "a-direct":"A · Direct translation",
    "b-constructivist":"B · Constructivist mapping",
    "c-field":"C · Curvilinear field mapping",
    "d-hybrid":"D · Hybrid mapping",
    "baseline-random":"Random references",
}
font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf",16)
bold = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf",21)
title = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf",28)
small = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf",13)


def raster_metrics(model):
    ppm=40
    width,depth=source["collage_size_xz"]
    full = Image.new("1",(width*ppm,depth*ppm))
    low = Image.new("1", full.size)
    f,l = ImageDraw.Draw(full),ImageDraw.Draw(low)

    def xy(x,z):
        return (x+width/2)*ppm,(z+depth/2)*ppm

    for item in model["items"]:
        kind=item["primitive"]
        if kind=="box":
            theta=item["angle"]
            corners=[xy(item["x"]+x*math.cos(theta)+z*math.sin(theta),
                        item["z"]-x*math.sin(theta)+z*math.cos(theta))
                     for x,z in [(-item["w"]/2,-item["d"]/2),(item["w"]/2,-item["d"]/2),
                                 (item["w"]/2,item["d"]/2),(-item["w"]/2,item["d"]/2)]]
            f.polygon(corners,fill=1)
            if item["y"]-item["h"]/2<=.6 and item["y"]+item["h"]/2>=0:
                l.polygon(corners,fill=1)
        if kind=="cylinder":
            x,z=xy(item["x"],item["z"])
            radius=item["radius"]*ppm
            bounds=(x-radius,z-radius,x+radius,z+radius)
            f.ellipse(bounds,fill=1)
            l.ellipse(bounds,fill=1)
        if kind=="strip":
            for a,b in zip(item["points"],item["points"][1:]):
                offset=math.atan2(b[2]-a[2],b[0]-a[0])+math.pi/2
                dx=math.cos(offset)*item["width"]/2
                dz=math.sin(offset)*item["width"]/2
                quad=[xy(a[0]+dx,a[2]+dz),xy(b[0]+dx,b[2]+dz),
                      xy(b[0]-dx,b[2]-dz),xy(a[0]-dx,a[2]-dz)]
                f.polygon(quad,fill=1)
                if min(a[1],b[1])-item["thickness"]/2<=.6:
                    l.polygon(quad,fill=1)
    return dict(elements=len(model["items"]),projected_site_percent=float(np.asarray(full).mean()*100),
                low_band_site_percent=float(np.asarray(low).mean()*100))


metrics={key:raster_metrics(model) for key,model in models.items()}


def render_png(identity,view,size):
    with Image.open(out/"screenshots"/f"{identity}-{view}.png") as handle:
        image=handle.convert("RGB")
    if view=="axon":
        image=image.crop((0,128,image.width,722))
    else:
        image=image.crop((70,34,image.width-70,image.height-34))
    return ImageOps.contain(image,size,Image.Resampling.LANCZOS)


def main_sheet(view):
    w,h=614,367 if view=="axon" else 460
    canvas=Image.new("RGB",(1262,76+2*(h+14)),"#f4f5f1")
    draw=ImageDraw.Draw(canvas)
    draw.text((17,10),"Four compositions from one collage",font=title,fill="#22342e")
    sub=("Matched axonometric cameras" if view=="axon" else "Matched overhead plan cameras")
    draw.text((17,45),f"{sub} · 18 × 15 m base · shared lighting and neutral materials",font=font,fill="#53645e")
    for i,key in enumerate(main_ids):
        x=12+(i%2)*(w+12)
        y=76+(i//2)*(h+14)
        draw.rectangle((x,y,x+w,y+h),fill="#fdfdfa",outline="#d8ded7")
        photo=render_png(key,view,(w-2,h-42))
        canvas.paste(photo,(x+(w-photo.width)//2,y+1))
        draw.text((x+12,y+h-37),names[key],font=bold,fill="#22342e")
        draw.text((x+w-110,y+h-33),f'{metrics[key]["elements"]} elements',font=small,fill="#53645e")
    canvas.save(out/("composition-comparison.jpg" if view=="axon" else "plan-comparison.jpg"),quality=93)


def matching_sheet():
    canvas=Image.new("RGB",(1262,1054),"#f4f5f1")
    draw=ImageDraw.Draw(canvas)
    draw.text((17,10),"Reference choice with fixed spatial grammar",font=title,fill="#22342e")
    draw.text((17,45),"Constructivist generator in both columns · Same collage, seed, material and cameras",
              font=font,fill="#53645e")
    entries=[("b-constructivist","weighted","Feature-based references"),("baseline-random","random","Random references")]
    for i,(key,mode,label) in enumerate(entries):
        x=15+i*624
        draw.text((x,75),label,font=bold,fill="#22342e")
        for view,y,size in [("axon",109,(610,335)),("plan",450,(610,436))]:
            draw.rectangle((x,y,x+610,y+size[1]),fill="#e9ebe7")
            image=render_png(key,view,size)
            canvas.paste(image,(x+(610-image.width)//2,y))
        draw.text((x,895),"References in collage layer order",font=font,fill="#53645e")
        for column,row in enumerate(source["layers"]):
            match=row["matched"][mode]
            with Image.open(root/"abstract_dataset"/match["source_path"]) as handle:
                image=ImageOps.contain(handle.convert("RGB"),(142,100),Image.Resampling.LANCZOS)
            px=x+151*column
            draw.rectangle((px,918,px+144,1018),fill="#e0e4de")
            canvas.paste(image,(px+(144-image.width)//2,918+(100-image.height)//2))
            draw.text((px,1024),match["id"],font=small,fill="#22342e")
    canvas.save(out/"matching-comparison.jpg",quality=93)


main_sheet("axon")
main_sheet("plan")
matching_sheet()
distances={mode:mean(layer["matched"][mode]["distance"] for layer in source["layers"])
           for mode in ("weighted","random")}
report={"geometry_metrics":metrics,"mean_phase04_reference_distance":distances,"metric_resolution_m":.025,
        "low_band_height_m":.6}
(out/"review-metrics.json").write_text(json.dumps(report,indent=2)+"\n",encoding="utf8")
print(json.dumps(report,indent=2))
