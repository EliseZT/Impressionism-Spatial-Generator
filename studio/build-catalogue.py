"""Build full-archive visual evidence with the frozen Phase 03 normalizer."""
import argparse
from concurrent.futures import ProcessPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import sqlite3

import cv2
import numpy as np
from PIL import Image

import phase03
import phase04
from category_audio import RULES
from reference_contours import extract_shape

ROOT=Path(__file__).resolve().parent
DIST=ROOT/"dist"
cv2.setNumThreads(1)
FIELDS={"edge_share","tensor_coherence","turn_gentle_share","turn_sharp_share","contour_length_p75",
        "long_contour_share","quiet_share","quiet_largest_share","lightness_contrast","repeat_x","repeat_y",
        "density_lr_delta","density_tb_delta",*(f"direction_{i}" for i in range(8))}
TEST_GROUPS=(("landscape","water"),("water","landscape"),("figure","portrait"),("landscape","other"),
             ("urban","landscape"),("still_life","figure"),("water","landscape"),("other","portrait"))


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    temp=path.with_suffix(".tmp")
    temp.write_text(json.dumps(value,ensure_ascii=False,allow_nan=False,separators=(",",":"))+"\n",encoding="utf8")
    temp.replace(path)


def measure(item):
    row,source,domain=item
    with Image.open(source) as handle:
        size=handle.size
        image=handle.convert("RGB")
    image.thumbnail((640,640),Image.Resampling.LANCZOS)
    rgb=np.asarray(image)
    mask=np.ones(rgb.shape[:2],dtype=bool)
    metadata={"id":row["id"],"title":row["title"],"artist":row["artist"],"source":row["source"],
              "label":row["category"],"kind":"whole painting","input_path":source.name}
    result=phase03.measure_pixels(rgb,mask,metadata)[0]
    shape=extract_shape(source) if domain=="abstract" else None
    return row["id"],size,result["features"],shape


def vector(features,norm):
    return {key:None if features[key] is None else (features[key]-p["center"])/p["scale"]
            for key,p in norm["parameters"].items()}


def ranks(values, pool, config, weights, catalog):
    threshold=config["minimum_weighted_coverage"]
    scores=[(rid,*phase04.distance(values,v,config,weights)[:2]) for rid,v in pool.items()]
    scores.sort(key=lambda row:(row[2]<threshold,row[1],row[0]))
    return [{"id":rid,"title":catalog[rid]["title"],"artist":catalog[rid]["artist"],
             "distance":distance,"coverage":measured,"eligible":measured>=threshold,"rank":rank}
            for rank,(rid,distance,measured) in enumerate(scores[:5],1)]


def tracks(category, audio):
    tag={"landscape":"treeline","urban":"structure","figure":"human_figure"}.get(category,category)
    categories=RULES.get(tag,RULES["abstract_region"])[0]
    selected=[]
    for group in categories:
        matches=sorted((a for a in audio if a["category"]==group),
                       key=lambda r:(not r.get("prototype"),r["id"]))
        selected.extend(matches[:2])
    return [{"id":r["id"],"category":r["category"],"clip":r["asset"],"start":0,"stop":None,
             "method":"screened category fallback"} for r in selected[:5]]


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--datasets",type=Path,required=True)
    parser.add_argument("--exclude",type=Path)
    parser.add_argument("--holdout",action="store_true")
    parser.add_argument("--workers",type=int,default=4)
    args=parser.parse_args()
    root=args.datasets
    src=root/"impressionist paintings dataset"
    original=src/"paintings"
    abs_root=root/"abstract_dataset"
    galleries={name:read(DIST/"data"/(name+".json")) for name in ("impressionist","abstract","audio")}
    paintings={p["id"]:p for p in galleries["impressionist"]}
    references={p["id"]:p for p in galleries["abstract"]}
    audio=[a for a in galleries["audio"] if a["status"]=="active"]
    _,frozen,norm=phase04.load_dataset(abs_root)
    declaration=read(root/"inhabiting-perception-phase-04/matching_config.json")
    config={**phase04.CONFIG,**{key:v for key,v in declaration.items() if key in phase04.CONFIG}}
    weights=config["weights"]
    weights={k:v/sum(weights.values()) for k,v in weights.items()}

    excluded=set(read(src/"fragment_library/split.json")["dev"])
    excluded.update(read(src/"fragment_library/split.json")["holdout"])
    excluded.update(r["painting_id"] for r in read(DIST/"data/atlas.json"))
    if args.exclude and args.exclude.exists():
        excluded.update(read(args.exclude))
    with sqlite3.connect(f"file:{(root/'Local Reference Studio/studio-data/studio.sqlite3').as_posix()}?mode=ro",uri=True) as db:
        excluded.update(json.loads(r[0])["painting_id"] for r in db.execute("SELECT record FROM assets"))
    seen_hashes={sha256((original/(identity+".jpg")).read_bytes()).hexdigest() for identity in excluded if identity in paintings}
    holdout=[]
    for preferred in TEST_GROUPS:
        candidates=sorted((r for r in paintings.values() if r["category"] in preferred and r["id"] not in excluded
                           and r["id"] not in holdout),key=lambda row:(preferred.index(row["category"]),row["id"]))
        for candidate in candidates:
            fingerprint=sha256((original/(candidate["id"]+".jpg")).read_bytes()).hexdigest()
            if fingerprint not in seen_hashes:
                holdout.append(candidate["id"]);seen_hashes.add(fingerprint);break
    assert len(holdout)==8
    rows=[paintings[key] for key in holdout] if args.holdout else list(paintings.values())
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        parsed=list(pool.map(measure,[(row,original/(row["id"]+".jpg"),"impressionist") for row in rows]))
        extra=[] if args.holdout else list(pool.map(measure,[
            (row,abs_root/"paintings"/(row["id"]+".jpg"),"abstract") for row in references.values() if row["id"] not in frozen
        ]))
    all_vectors={**frozen,**{identity:vector(values,norm) for identity,size,values,shape in extra}}
    expanded={identity:{"id":identity,"title":references[identity]["title"],"artist":references[identity]["artist"],
        "category":references[identity]["category"],"source":references[identity]["source"],
        "thumb":"/"+references[identity]["asset"],"geometry":shape,
        "features":{k:v for k,v in values.items() if k in FIELDS}}
        for identity,size,values,shape in extra}
    items={}
    for painting_id,size,values,_ in parsed:
        painting=paintings[painting_id]
        identity="catalogue_"+painting_id
        measured=vector(values,norm)
        hits=ranks(measured,all_vectors,config,weights,references)
        items[identity]={"id":identity,"version":1,"origin":"catalogue","cuttingMethod":"whole",
          "name":painting["title"],"title":painting["title"],"artist":painting["artist"],"painting_id":painting_id,
          "category":painting["category"],"tags":[painting["category"]],"asset":f"api/paintings/{painting_id}/original",
          "thumbnail":painting["asset"],"original":f"/api/paintings/{painting_id}/original",
          "dimensions":size,"sourceDimensions":size,"sourceBox":[0,0,*size],"source":painting["source"],"license":painting["license"],
          "recipe":{"full":True,"operations":[]},"features":{k:v for k,v in values.items() if k in FIELDS},
          "matches":{"weighted":hits,"random":[],"human":[]},"audio":tracks(painting["category"],audio),
          "recommendationStatus":{"visual":"measured whole painting","audio":"screened category fallback"}}
    profile="holdout" if args.holdout else "complete"
    info={"profile":profile,"impressionist":len(items),"abstract":len(all_vectors),"newReferenceEvidence":len(expanded),
          "activeAudio":len(audio),"originalSemanticAssets":len(read(DIST/"data/atlas.json")),
          "frozenFitCounts":norm["fit_counts"],"holdoutPaintingIds":holdout,"excludedFromHoldout":len(excluded)}
    data_dir=DIST/"data"
    if args.holdout:
        write(ROOT/"holdout-index.json",items)
    else:
        write(data_dir/"catalogue-painting-assets.json",items)
        write(data_dir/"catalogue-reference-evidence.json",expanded)
        write(data_dir/"catalogue-reference-vectors.json",all_vectors)
        attribution=[]
        for kind in ("impressionist","abstract","audio"):
            for row in galleries[kind]:
                attribution.append({"id":row["id"],"collection":kind,"title":row["title"],
                    "creator":row.get("artist") or row.get("author"),"source":row.get("source"),
                    "license":row.get("license"),"licenseUrl":row.get("license_url"),
                    "provider":row.get("provider"),"asset":row.get("asset")})
        write(data_dir/"asset-attribution.json",attribution)
        write(data_dir/"production-catalogue.json",info)
    write(ROOT/(profile+"-summary.json"),info)
    print(info,flush=True)

if __name__=="__main__":
    main()
