"""Compose and register a 30-project collection from the complete local catalogue."""
from argparse import ArgumentParser
from datetime import datetime, timezone
from hashlib import sha256
from importlib.util import module_from_spec,spec_from_file_location
import json
import math
from pathlib import Path
import random
import sqlite3
import sys

import numpy as np
from PIL import Image, ImageDraw

ROOT=Path("D:/桌面/skills/workflow demo")
STUDIO=ROOT/"Local Reference Studio"
WORK=Path("work/full-collection-30")
BATCH="full-catalogue-collection-30/v1"
SEED=530214

# Ordered production layouts. Width is the placed long horizontal extent in canvas pixels.
# Coordinates stay in the output artboard; crop centres below stay in original-painting space.
LAYOUTS={
 "Horizon and focal disc":[
  ("sky",480,150,1090,-3,2.35),("terrain",481,547,1080,5,2.48),("disc",545,302,340,9,1.0),
  ("shore",355,456,630,-9,3.22),("subject",703,389,137,12,.91),("foreground",300,640,865,5,2.35),
  ("mark",793,269,95,-17,1.28)],
 "Torn window and nested scene":[
  ("sky",468,145,1075,6,2.35),("terrain",486,552,1060,-6,2.43),("window",521,326,442,-11,1.29),
  ("frame",521,326,442,-11,1.29),("connector",403,538,531,-22,3.1),("subject",705,416,151,12,.79),
  ("mark",262,280,115,16,1.38)],
 "Diagonal route and crossing":[
  ("sky",471,147,1070,-4,2.3),("terrain",489,548,1058,6,2.48),("ridge",708,286,325,20,.94),
  ("connector",458,450,688,-24,3.55),("window",270,327,254,-11,1.18),("foreground",703,655,693,6,2.5),
  ("subject",673,365,145,13,.72),("mark",829,283,85,21,1.25)],
 "Garden framing and layered foreground":[
  ("sky",480,151,1100,2,2.3),("terrain",488,539,1050,-4,2.35),("ridge",101,280,281,-18,.68),
  ("ridge",868,314,259,18,.78),("disc",562,304,315,11,1.0),("subject",414,443,190,-8,.8),
  ("foreground",353,642,930,3,2.75),("mark",748,479,115,13,1.25)],
 "Vertical ascent and floating fragments":[
  ("sky",465,156,1080,-2,2.30),("terrain",511,558,1090,5,2.35),("upright",534,314,333,10,.74),
  ("connector",657,413,552,-54,3.45),("subject",333,452,160,-12,.91),
  ("foreground",638,645,823,-3,2.42),("mark",724,176,139,23,1.21),("mark",804,255,83,-14,1.34)],
 "Repeated silhouettes and scale rhythm":[
  ("sky",483,151,1070,-3,2.27),("terrain",482,551,1080,4,2.36),("window",382,327,398,-14,1.35),
  ("subject",424,456,158,13,.81),("subject",576,405,113,-12,.83),("subject",699,349,91,18,.86),
  ("foreground",356,654,871,5,2.51)],
}

# Palette and subject editorial choices from contact sheets spanning the 300 catalogue entries.
# A slash selects an existing object silhouette from the relevant source painting.
CASES=[
 ("The Apricot Tide","Horizon and focal disc",[194,147,233,59,"017/001",24,179]),
 ("Quiet Sun over Rocks","Horizon and focal disc",[115,184,70,251,"068/001",202,173]),
 ("The Violet Waterline","Horizon and focal disc",[6,197,174,206,"004/003",123,221]),
 ("A Field Beyond the Sea","Horizon and focal disc",[270,220,186,103,"002/001",219,30]),
 ("Warm Harbour, Cold Sky","Horizon and focal disc",[118,170,279,229,"239/001",15,249]),
 ("Window of Blue Rain","Torn window and nested scene",[9,202,300,100,235,"211/002",288]),
 ("A Window for the Orchard","Torn window and nested scene",[107,255,150,247,180,"087/005",236]),
 ("Evening Inside the Hill","Torn window and nested scene",[93,248,174,263,294,"214/006",234]),
 ("A Door in the Pale Coast","Torn window and nested scene",[106,266,124,193,204,"068/012",265]),
 ("Small Country behind the Glass","Torn window and nested scene",[103,222,215,289,138,243,8]),
 ("Crossing the Channel","Diagonal route and crossing",[55,159,254,245,249,267,"124/002",132]),
 ("A Path through the Pines","Diagonal route and crossing",[178,196,195,227,91,272,"002/002",92]),
 ("The Bridge of Roses","Diagonal route and crossing",[125,252,276,141,237,180,"087/004",207]),
 ("River over Rooftops","Diagonal route and crossing",[101,187,149,159,215,275,"068/013",259]),
 ("Dunes at an Angle","Diagonal route and crossing",[59,251,10,136,221,270,"017/003",95]),
 ("The Green Theatre","Garden framing and layered foreground",[206,242,5,283,23,"214/003",212,285]),
 ("Pink Orchard, Amber Guest","Garden framing and layered foreground",[225,275,201,164,30,"211/003",190,213]),
 ("Blue Shade, Yellow Path","Garden framing and layered foreground",[77,96,109,108,186,128,240,278]),
 ("Figures under a Flower Sun","Garden framing and layered foreground",[148,79,54,180,69,"087/008",219,154]),
 ("The Back Garden of the Sea","Garden framing and layered foreground",[140,289,244,195,176,"214/004",264,156]),
 ("From the Water to the Tower","Vertical ascent and floating fragments",[173,117,135,170,101,204,174,221]),
 ("Cloud Ladder at Dusk","Vertical ascent and floating fragments",[112,294,259,238,"211/005",257,104,197]),
 ("Floating House in Blue","Vertical ascent and floating fragments",[13,224,158,252,217,202,140,293]),
 ("A Sail above the Grove","Vertical ascent and floating fragments",[115,185,109,18,"017/004",91,300,161]),
 ("The Stair behind the Clouds","Vertical ascent and floating fragments",[106,198,78,1,"214/007",247,128,92]),
 ("Seven Notes by the Quay","Repeated silhouettes and scale rhythm",[151,64,132,"004/002","017/001","239/001",266]),
 ("Three Guests of the Meadow","Repeated silhouettes and scale rhythm",[107,219,272,"087/003","211/006","214/005",190]),
 ("A Procession across the Tide","Repeated silhouettes and scale rhythm",[270,175,184,"004/001","068/001","017/002",24]),
 ("Afternoon Figures in Blue","Repeated silhouettes and scale rhythm",[11,265,145,"211/001","214/001","087/007",206]),
 ("The Last Sails in the Pink Bay","Repeated silhouettes and scale rhythm",[174,179,299,"017/004","004/003","239/001",147]),
]

PROFILES={
 "sky":[(0,0),(1,0),(1,.84),(.8,.93),(.62,.84),(.44,.95),(.23,.87),(0,1)],
 "terrain":[(0,.34),(.17,.19),(.32,.23),(.50,.08),(.67,.17),(.84,.08),(1,.28),(1,1),(0,1)],
 "shore":[(.01,.33),(.17,.38),(.33,.29),(.64,.38),(.82,.17),(.99,.09),(.96,.54),(.74,.69),(.49,.78),(.20,.76),(.01,.92)],
 "window":[(.06,.22),(.17,.12),(.36,.14),(.51,.04),(.70,.09),(.90,.20),(.96,.44),(.92,.70),(.76,.90),(.55,.92),(.36,.97),(.15,.82),(.03,.61)],
 "ridge":[(0,.83),(.05,.55),(.18,.4),(.31,.43),(.43,.15),(.61,.04),(.79,.17),(.88,.42),(.96,.64),(.93,.94),(.66,.98),(.32,.93)],
 "connector":[(.01,.49),(.18,.34),(.38,.37),(.61,.21),(.81,.13),(.99,.10),(.99,.55),(.8,.57),(.54,.68),(.27,.79),(.02,.97)],
 "upright":[(.19,.93),(.08,.74),(.15,.53),(.36,.35),(.41,.12),(.55,.035),(.70,.15),(.76,.39),(.94,.62),(.81,.87),(.59,.96),(.39,.92)],
 "foreground":[(0,.76),(.07,.49),(.16,.53),(.23,.24),(.35,.30),(.44,.15),(.57,.08),(.67,.25),(.80,.23),(.91,.41),(1,.55),(1,1),(0,1)],
 "mark":[(.07,.70),(.23,.42),(.37,.18),(.55,.21),(.72,.09),(.93,.25),(.97,.49),(.80,.72),(.61,.91),(.33,.96),(.13,.86)],
 "subject":[(.06,.81),(.12,.64),(.25,.51),(.34,.38),(.39,.17),(.60,.08),(.69,.25),(.75,.40),(.87,.59),(.95,.79),(.86,.91),(.51,.96),(.28,.91)],
}
ROLES={"sky":"background","terrain":"midground","shore":"connector","disc":"primary focal point","subject":"secondary focal point",
       "foreground":"foreground","window":"primary focal point","frame":"portal","connector":"connector",
       "ridge":"midground","mark":"secondary focal point","upright":"primary focal point"}
GUIDANCE={"sky":"sky_cloud","shore":"water","foreground":"vegetation","ridge":"tree","disc":"abstract_region",
          "frame":"abstract_region","connector":"abstract_region","mark":"abstract_region"}
PROTOTYPES=("P08","P02","P04","P01","P06")

def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))

def write(path, value):
    path.write_text(json.dumps(value,ensure_ascii=False,allow_nan=False,indent=2)+"\n",encoding="utf8")

def painting_key(value):
    return f"painting_{int(str(value).split('/')[0]):03}"

def torn(rng,outline,width,height,roughness=.012):
    result=[]
    for (x,y),(a,b) in zip(outline,outline[1:]+outline[:1]):
        count=max(2,round(math.hypot(a-x,b-y)*32))
        for i in range(count):
            t=i/count
            px=x+(a-x)*t+(rng.uniform(-roughness,roughness) if i else 0)
            py=y+(b-y)*t+(rng.uniform(-roughness,roughness) if i else 0)
            result.append((round(px*(width-1)),round(py*(height-1))))
    return result

def crop_box(size,role,ratio,rng,attempt=0):
    w,h=size
    portion={"sky":.96,"terrain":.97,"shore":.88,"foreground":.87,"disc":.58,"frame":.84,
             "window":.88,"connector":.92,"upright":.83,"ridge":.84,"subject":.86,"mark":.49}[role]
    cw=min(w,h*ratio)*portion;ch=cw/ratio
    vx=.51+rng.uniform(-.13,.13)
    vy={"sky":.02,"terrain":.81,"shore":.74,"foreground":.90,"disc":.45,"frame":.47,
        "window":.48,"connector":.68,"upright":.48,"ridge":.47,"subject":.50,"mark":.52}[role]
    if attempt:
        vy=(.30,.58,.76)[attempt-1]
        vx=(.36,.57,.67)[attempt-1]
    vy=max(0,min(1,vy+rng.uniform(-.055,.055)))
    x=(w-cw)*vx;y=(h-ch)*vy
    return (round(x),round(y),round(x+cw),round(y+ch))

def shape_mask(role,size,rng):
    w,h=size
    high=Image.new("L",(w*2,h*2));draw=ImageDraw.Draw(high)
    if role=="disc":
        draw.ellipse((3,3,high.width-4,high.height-4),fill=255)
    else:
        profile=PROFILES["window"] if role in ("frame","window") else PROFILES[role]
        draw.polygon(torn(rng,profile,*high.size,.009 if role in ("frame","window") else .013),fill=255)
        if role=="frame":
            inner=[(.5+(x-.5)*.68,.49+(y-.5)*.67) for x,y in profile]
            draw.polygon(torn(rng,inner,*high.size,.013),fill=0)
    return high.resize(size,Image.Resampling.LANCZOS)

def crop_semantic(model,identity,source):
    rec=model.semantic[identity]
    full=model.draw_mask({"semanticId":identity,"operations":[]},source.size,rec["painting_id"])
    box=full.getbbox()
    if not box:
        raise ValueError("Empty semantic mask for "+identity)
    crop=source.crop(box)
    crop.thumbnail((680,680),Image.Resampling.LANCZOS)
    return box,crop,full.crop(box).resize(crop.size,Image.Resampling.LANCZOS),rec["category"]

def layout_case(k,items,case_id,rng):
    flip=1 if k%5 in (0,2,3) else -1
    mod=k%5-2
    factor=1+mod*.027
    portal_anchor=None
    planned=[]
    for i,(role,x,y,width,angle,ratio) in enumerate(items):
        if role in ("window","frame") and len(items)==7 and items[3][0]=="frame":
            if portal_anchor is None:portal_anchor=(rng.uniform(-40,40),rng.uniform(-23,23),rng.uniform(.94,1.08),rng.uniform(-5,5))
            dx,dy,scale,extra=portal_anchor
        elif role in ("sky","terrain"):
            dx,dy,scale,extra=rng.uniform(-18,18),rng.uniform(-10,10),rng.uniform(.97,1.045),rng.uniform(-3,3)
        else:
            dx,dy,scale,extra=rng.uniform(-32,32),rng.uniform(-23,23),rng.uniform(.88,1.12),rng.uniform(-5,5)
        breadth=width*scale if role in ("sky","terrain") else width*scale*factor
        opacity=1 if role in ("sky","terrain","foreground","frame","subject","disc") else rng.choice((.95,.98,1))
        planned.append({"instanceId":f"{case_id}-layer-{i+1:02}","role":role,
                    "x":round(480+flip*(x+dx-480),2),"y":round(y+dy,2),"width":round(breadth,2),
                    "angle":round(flip*angle+extra,2),"opacity":opacity,"ratio":ratio})
    return planned

def load_studio():
    sys.path.insert(0,str(STUDIO))
    spec=spec_from_file_location("installed_studio",STUDIO/"serve-local.py")
    module=module_from_spec(spec);spec.loader.exec_module(module)
    return module

def main():
    parser=ArgumentParser()
    parser.add_argument("--limit",type=int,default=30)
    args=parser.parse_args()
    WORK.mkdir(parents=True,exist_ok=True)
    storage=WORK/"studio-data"
    model=load_studio().Studio(ROOT,storage)
    dates=datetime.now(timezone.utc).isoformat()
    assert len(model.paintings)==300 and len(model.references)==300 and len(model.audio)==84
    meta={}
    scenes=[]
    source_hash={}
    with model.db() as db:
        for k,(title,approach,source_ids) in enumerate(CASES[:args.limit]):
            assert len(source_ids)==len(LAYOUTS[approach])
            assert len({painting_key(p) for p in source_ids})==len(source_ids),title
            case_id=f"Collection-{k+1:02}"
            layers=[]
            for i,(placement,source_id) in enumerate(zip(layout_case(k,LAYOUTS[approach],case_id,random.Random(SEED+500+k)),source_ids,strict=True)):
                rng=random.Random(SEED+k*100+i)
                p_id=painting_key(source_id);art=model.paintings[p_id];path=model.source(p_id)
                if p_id not in source_hash:source_hash[p_id]=sha256(path.read_bytes()).hexdigest()
                with Image.open(path) as opened:source=opened.convert("RGB")
                role=placement["role"]
                source_text=str(source_id)
                if "/" in source_text:
                    semantic=p_id+"_sem_"+source_text.split("/")[1]
                    box,crop,mask,tag=crop_semantic(model,semantic,source)
                    method="semantic"
                else:
                    semantic=None
                    box=crop_box(source.size,role,placement["ratio"],rng)
                    crop=source.crop(box)
                    crop.thumbnail((680,680),Image.Resampling.LANCZOS)
                    mask=shape_mask(role,crop.size,rng)
                    tag=GUIDANCE.get(role,art["category"])
                    method="ellipse" if role=="disc" else "mixed"
                identity=f"{p_id}_collection_{k+1:02}_{i+1:02}"
                tags=list(dict.fromkeys([tag,art["category"]]))
                values,norm,palette,matches,tracks=model.evaluate(crop,mask,{"tags":tags},identity,art,box)
                if not semantic and not matches[0]["eligible"]:
                    for attempt in range(1,4):
                        box_next=crop_box(source.size,role,placement["ratio"],rng,attempt)
                        crop_next=source.crop(box_next)
                        crop_next.thumbnail((680,680),Image.Resampling.LANCZOS)
                        mask_next=shape_mask(role,crop_next.size,rng)
                        next_values,next_norm,next_palette,next_matches,next_tracks=model.evaluate(
                            crop_next,mask_next,{"tags":tags},identity,art,box_next)
                        if next_matches[0]["coverage"]>matches[0]["coverage"]:
                            box,crop,mask=box_next,crop_next,mask_next
                            values,norm,palette,matches,tracks=next_values,next_norm,next_palette,next_matches,next_tracks
                        if matches[0]["eligible"]:
                            break
                assert matches and matches[0]["coverage"]>=.5,(identity,matches[0])
                rgba=crop.convert("RGBA")
                rgba.putalpha(mask)
                folder=model.assets/identity;folder.mkdir(exist_ok=True)
                rgba.save(folder/"fragment.png",optimize=False)
                thumb=rgba.copy();thumb.thumbnail((300,300),Image.Resampling.LANCZOS);thumb.save(folder/"thumbnail.png")
                clean=Image.new("L",source.size)
                clean.paste(mask.resize((box[2]-box[0],box[3]-box[1]),Image.Resampling.LANCZOS),box[:2])
                clean.save(folder/"mask.png")
                base=f"api/files/{identity}/"
                record=dict(id=identity,name=f"{title} · {role.capitalize()} {i+1}",title=art["title"],artist=art["artist"],painting_id=p_id,
                    category=tag,tags=tags,asset=base+"fragment.png",thumbnail=base+"thumbnail.png",mask=base+"mask.png",
                    original=f"/api/paintings/{p_id}/original",source=art["source"],license=art["license"],
                    sourceDimensions=source.size,sourceBox=box,sourceSHA256=source_hash[p_id],dimensions=rgba.size,
                    origin="codex",cuttingMethod=method,recipe={"assetMaskId":identity,"operations":[]},
                    parentId=None,semanticSourceId=semantic,version=1,created=dates,modified=dates,palette=palette,
                    features=values,normalized=norm,matches={"weighted":matches,"random":[],"human":[]},audio=tracks,
                    recommendationStatus={"visual":"measured against 300 full-catalogue references","audio":"screened category fallback"},
                    spatialRole=ROLES[role],archived=False,importBatch=BATCH)
                model.put("assets",identity,record,db)
                meta[identity]={"paintingId":p_id,"sourceBox":box,"sourceSHA256":source_hash[p_id],
                     "method":method,"role":role,"semanticSourceId":semantic,"title":art["title"],"artist":art["artist"],
                     "source":art["source"],"license":art["license"],"referenceIds":[r["id"] for r in matches],"topReferenceCoverage":matches[0]["coverage"],
                     "topReferenceEligible":matches[0]["eligible"]}
                width,height=rgba.size
                track=tracks[0] if tracks else None
                layers.append({"fragmentId":identity,"instanceId":placement["instanceId"],"paintingId":p_id,"category":tag,
                    "sourceAsset":"/"+record["asset"],"sourceDimensions":{"width":width,"height":height},"crop":{"x":0,"y":0,"width":width,"height":height},
                    "transform":{"centerX":placement["x"],"centerY":placement["y"],"angleDegrees":placement["angle"],
                        "scaleX":placement["width"]/width,"scaleY":placement["width"]/width,"opacity":placement["opacity"]},
                    "zIndex":i,"visible":True,"locked":False,"spatialRole":ROLES[role],
                    "group":"Window" if role in ("frame","window") and approach.startswith("Torn") else "",
                    "fragmentVersion":1,"compositionReference":{"id":matches[0]["id"]},
                    "audioRecommendation":{"id":track["id"]} if track else None})
            project_id=f"project_full_collection_{k+1:02}"
            prototype=PROTOTYPES[(k//5+k%5)%len(PROTOTYPES)]
            # Case records use the same project schema as the UI save and restore service.
            scene=dict(schema="studio.project/v1",id=project_id,name=f"{case_id} · {title}",creationMethod="codex",
                created=dates,modified=dates,revision=1,archived=False,preview=None,projectId=None,projectRevision=None,
                importBatch=BATCH,collage={"schema":"inhabiting-perception.collage/v1","canvas":{"width":960,"height":680,"background":"#f8f7f1"},
                    "stacking":"back to front","layers":layers},spatial={"composition":{"parameters":{"primary":prototype}}})
            model.put("projects",project_id,scene,db)
            scenes.append({"id":case_id,"title":title,"approach":approach,"prototype":prototype,"projectId":project_id,
                "layers":[layer["fragmentId"] for layer in layers]})
            print(f"{case_id} {title}: {len(layers)} layers.",flush=True)
    write(WORK/"protocol.json",{"importBatch":BATCH,"seed":SEED,"cataloguePaintings":len(model.paintings),
        "referencePool":len(model.references),"screenedRecordings":len(model.audio),"uniquePaintingCount":len(source_hash),
        "sourceCutouts":meta,"scenes":scenes})
    print(f"{len(scenes)} collages, {len(meta)} cutouts, {len(source_hash)} source paintings.",flush=True)

if __name__=="__main__":
    main()
