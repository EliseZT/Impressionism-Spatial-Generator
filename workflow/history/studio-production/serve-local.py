"""Loopback Studio API, using indexed SQLite records and immutable local asset files."""
import argparse
import gzip
from contextlib import contextmanager
from datetime import datetime, timezone
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
import math
import mimetypes
import os
from pathlib import Path
import re
import sqlite3
import tempfile
from urllib.parse import urlsplit
from uuid import uuid4
import webbrowser

import cv2
import numpy as np
from PIL import Image, ImageDraw

import phase03
import phase04
from category_audio import RULES

HERE = Path(__file__).resolve().parent
DIST = HERE / "dist"
MAX_JSON = 8 * 1024 * 1024
ID = re.compile(r"[a-zA-Z0-9_-]{1,120}\Z")
ROLES = {"background","midground","foreground","primary focal point","secondary focal point","connector","portal","atmospheric fragment"}
cv2.setNumThreads(1)


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def js(value):
    return json.dumps(value, allow_nan=False, ensure_ascii=False, separators=(",", ":"))


def now():
    return datetime.now(timezone.utc).isoformat()


def check(test, message):
    if not test:
        raise ValueError(message)


def name(value):
    check(isinstance(value,str) and 0<len(value.strip())<=120,"Enter a name between 1 and 120 characters.")
    return value.strip()


def image_file(image, mode="PNG"):
    data = BytesIO()
    image.save(data, mode)
    return data.getvalue()


class Studio:
    def __init__(self, sources, storage):
        self.sources, self.storage = sources.resolve(), storage.resolve()
        self.imp = self.sources / "impressionist paintings dataset"
        self.lib = self.imp / "fragment_library"
        self.assets = self.storage/"assets"
        self.assets.mkdir(parents=True,exist_ok=True)
        self.catalogue={}
        path=DIST/"data/catalogue-painting-assets.json"
        if path.is_file():
            self.catalogue=read(path)
        self.paintings = {x["id"]:x for x in read(DIST/"data/impressionist.json")}
        self.atlas = {x["id"]:x for x in read(DIST/"data/atlas.json")}
        self.rooms = {x["id"]:x for x in read(DIST/"data/abstract.json")}
        self.audio = {x["id"]:x for x in read(DIST/"data/audio.json") if x["status"]=="active"}
        self.semantic = {x["fragment_id"]:x for x in read(self.lib/"fragments.json")["fragments"]}
        self.semantic_by_painting = {}
        for rec in self.semantic.values():
            if rec["kind"]=="semantic":
                self.semantic_by_painting.setdefault(rec["painting_id"],[]).append(rec)
        _, self.references, self.normalizer = phase04.load_dataset(self.sources/"abstract_dataset")
        expanded=DIST/"data/catalogue-reference-vectors.json"
        if expanded.is_file():
            self.references={**self.references,**read(expanded)}
        self.references = {key:val for key,val in self.references.items() if key in self.rooms}
        config = read(self.sources/"inhabiting-perception-phase-04/matching_config.json")
        self.config = {**phase04.CONFIG,**{key:value for key,value in config.items() if key in phase04.CONFIG}}
        weights = self.config["weights"]
        self.weights = {key:value/sum(weights.values()) for key,value in weights.items()}
        with self.db() as connection:
            connection.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, record TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, record TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY, record TEXT NOT NULL);
                PRAGMA user_version=1;
            """)

    @contextmanager
    def db(self):
        conn=sqlite3.connect(self.storage/"studio.sqlite3",timeout=15)
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def get(self, table, key, conn=None):
        if conn is None:
            with self.db() as opened:
                return self.get(table,key,opened)
        row=conn.execute(f"SELECT record FROM {table} WHERE id=?",(key,)).fetchone()
        if row:
            return json.loads(row[0])
        return None

    def rows(self, table):
        with self.db() as conn:
            return [json.loads(x[0]) for x in conn.execute(f"SELECT record FROM {table}")]

    def put(self, table, key, row, conn):
        conn.execute(f"INSERT INTO {table} VALUES (?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record",
                     (key,js(row)))

    def source(self, identity):
        if identity not in self.paintings:
            raise FileNotFoundError("Painting is unavailable in the catalogue.")
        path=self.imp/"paintings"/(identity+".jpg")
        if not path.is_file():
            raise FileNotFoundError("The original painting file is missing. Check the dataset folder.")
        return path

    def semantic_mask(self, identity):
        rec=self.semantic.get(identity)
        if not rec:
            raise FileNotFoundError("Semantic mask is unavailable.")
        return self.lib/rec["mask_file"]

    def paint_info(self, identity):
        path=self.source(identity)
        with Image.open(path) as art:
            dimensions=art.size
        items=[{"id":r["fragment_id"],"tag":r["category"],"box":r["crop_box_xyxy"]}
               for r in self.semantic_by_painting.get(identity,[]) if tuple(r["image_size_wh"])==dimensions]
        return {**self.paintings[identity],"dimensions":dimensions,"semantic":items,
                "original":f"/api/paintings/{identity}/original"}

    def draw_mask(self, recipe, original_size, painting_id):
        operations=recipe.get("operations",[])
        check(isinstance(operations,list) and len(operations)<=250,"Reduce the number of mask steps.")
        mask=Image.new("L",original_size)
        stored=recipe.get("assetMaskId")
        if stored:
            check(isinstance(stored,str) and ID.fullmatch(stored),"Invalid stored mask ID.")
            asset=self.get("assets",stored)
            check(asset and asset["painting_id"]==painting_id and tuple(asset["sourceDimensions"])==original_size,
                  "The stored mask does not match this original painting.")
            with Image.open(self.assets/stored/"mask.png") as image:
                check(image.size==original_size,"The stored mask has invalid dimensions.")
                mask=image.convert("L")
        basis=recipe.get("semanticId")
        if basis:
            rec=self.semantic.get(basis)
            check(rec and rec["painting_id"]==painting_id and tuple(rec["image_size_wh"])==original_size,
                  "The semantic mask does not match this original painting.")
            with Image.open(self.semantic_mask(basis)) as im:
                base=np.array(im.convert("L"))
            if base.shape==original_size[::-1]:
                mask=Image.fromarray(base).point(lambda level: 255 if level else 0)
            else:
                box=tuple(rec["crop_box_xyxy"])
                check(base.shape==(box[3]-box[1],box[2]-box[0]),"Semantic mask coordinates are invalid.")
                mask.paste(Image.fromarray(base).point(lambda level:255 if level else 0),box[:2])
            percent=recipe.get("context",0)
            check(type(percent) in (int,float) and 0<=percent<=20,"Choose context between 0 and 20 percent.")
            radius=min(480,round(min(original_size)*percent/100))
            if radius:
                # Euclidean dilation samples the surrounding original pixels.
                mask=Image.fromarray((cv2.distanceTransform(255-np.asarray(mask),cv2.DIST_L2,5)<=radius).astype("uint8")*255)
        if recipe.get("full"):
            mask.paste(255,(0,0,*original_size))
        draw=ImageDraw.Draw(mask)
        for op in operations:
            tool=op.get("tool")
            pts=op.get("points",[])
            check(tool in {"lasso","polygon","rectangle","ellipse","brush","invert"} and len(pts)<=2600,
                  "Invalid mask operation.")
            check(all(isinstance(pt,list) and len(pt)==2 and all(type(n) in (float,int) and math.isfinite(n) and 0<=n<=original_size[i] for i,n in enumerate(pt)) for pt in pts),
                  "Mask points are outside the source painting.")
            points=[tuple(round(n) for n in pt) for pt in pts]
            fill=0 if op.get("subtract") else 255
            if tool=="invert":
                mask=Image.fromarray(255-np.asarray(mask))
                draw=ImageDraw.Draw(mask)
            elif tool in {"lasso","polygon"} and len(points)>=3:
                draw.polygon(points,fill=fill)
            elif tool in {"rectangle","ellipse"} and len(points)==2:
                a,b=points
                getattr(draw,tool)((min(a[0],b[0]),min(a[1],b[1]),max(a[0],b[0]),max(a[1],b[1])),fill=fill)
            elif tool=="brush" and points:
                radius=op.get("radius")
                check(type(radius) in (int,float) and 1<=radius<=1000,"Invalid brush radius.")
                draw.line(points,fill=fill,width=round(2*radius),joint="curve") if len(points)>1 else None
                for x,y in points:
                    draw.ellipse((x-radius,y-radius,x+radius,y+radius),fill=fill)
        return mask

    def render_mask(self, body):
        painting_id=body.get("paintingId")
        with Image.open(self.source(painting_id)) as art:
            image=art.convert("RGB")
        recipe=body.get("recipe",{})
        check(isinstance(recipe,dict),"Invalid fragment recipe.")
        return image,self.draw_mask(recipe,image.size,painting_id)

    def evaluate(self, rgb, mask, body, identity, art, bounds):
        valid=np.asarray(mask)>0
        pixels=np.asarray(rgb)[valid]
        quantized=(pixels//32)*32+16
        colors,amount=np.unique(quantized,axis=0,return_counts=True)
        palette=colors[np.argsort(amount)[-5:][::-1]].tolist()
        row={"id":identity,"painting_id":art["id"],"title":art["title"],"artist":art["artist"],
             "kind":"artistic crop","label":body["tags"][0],"source":art["source"],"crop_xyxy":list(bounds)}
        # Reuse the production Phase 03 extractor with an already decoded crop.
        values=phase03.measure_pixels(np.asarray(rgb),valid,row)[0]["features"]
        norm={k:None if values[k] is None else (values[k]-p["center"])/p["scale"]
              for k,p in self.normalizer["parameters"].items()}
        scored=[(key,*phase04.distance(norm,vector,self.config,self.weights)[:2])
                for key,vector in self.references.items()]
        threshold=self.config["minimum_weighted_coverage"]
        scored.sort(key=lambda pair:(pair[2]<threshold,pair[1],pair[0]))
        visual=[dict(id=key,distance=distance,coverage=coverage,eligible=coverage>=threshold,rank=rank,
                     title=self.rooms[key]["title"],artist=self.rooms[key]["artist"])
                for rank,(key,distance,coverage) in enumerate(scored[:5],1)]
        priorities=list(dict.fromkeys(c for tag in body["tags"] for c in RULES.get(tag,((),))[0]))
        priorities=priorities or list(RULES["abstract_region"][0])
        # No new ImageBind similarity is available for a new mask. Use screened category suggestions.
        tracks=[]
        for cat in priorities:
            pool=[r for r in self.audio.values() if r["category"]==cat and (DIST/r["asset"]).is_file()]
            pool.sort(key=lambda row:(not row.get("prototype",False), row["id"]))
            tracks.extend(pool[:2])
        tracks=[dict(id=r["id"],category=r["category"],clip=r["asset"],start=0,stop=None,
                     method="screened category fallback") for r in tracks[:5]]
        return values,norm,palette,visual,tracks

    def create_asset(self, body):
        check(body.get("schema")=="studio.fragment/v1","Choose a studio.fragment/v1 asset.")
        art=self.paintings.get(body.get("paintingId"))
        if not art:
            raise FileNotFoundError("Source painting missing.")
        title=name(body.get("name"))
        origin=body.get("origin","manual")
        check(origin in {"manual","ai","codex"},"Invalid creation source.")
        tags=body.get("tags",[])
        check(isinstance(tags,list) and len(tags)<=20 and all(isinstance(t,str) and 0<len(t)<=50 for t in tags),"Invalid tags.")
        tags=list(dict.fromkeys(t.strip().lower().replace(" ","_") for t in tags if t.strip())) or ["abstract_region"]
        body={**body,"tags":tags}
        parent=body.get("parentId")
        former=(self.get("assets",parent) or self.atlas.get(parent) or self.catalogue.get(parent)) if parent else None
        check(not parent or former and former["painting_id"]==art["id"],"Parent fragment belongs to another painting.")
        method=body.get("cuttingMethod","mixed")
        check(method in {"semantic","contextual","lasso","polygon","rectangle","ellipse","brush","whole","mixed"},"Unknown cutting method.")
        role=body.get("spatialRole","")
        check(not role or role in ROLES,"Unknown spatial role.")
        rgb,mask=self.render_mask(body)
        box=mask.getbbox()
        check(box and min(box[2]-box[0],box[3]-box[1])>=16,"Draw a selection at least 16 pixels wide and high.")
        crop=rgb.crop(box)
        cut_mask=mask.crop(box)
        check(np.count_nonzero(cut_mask)>=160,"The selection must contain at least 160 source pixels.")
        identity="fragment_"+uuid4().hex
        values,norm,palette,matches,tracks=self.evaluate(crop,cut_mask,body,identity,art,box)
        rgba=crop.convert("RGBA")
        rgba.putalpha(cut_mask)
        thumb=rgba.copy();thumb.thumbnail((320,320),Image.Resampling.LANCZOS)
        base="api/files/"+identity+"/"
        created=now()
        row=dict(id=identity,name=title,title=art["title"],artist=art["artist"],painting_id=art["id"],category=tags[0],
                 tags=tags,asset=base+"fragment.png",thumbnail=base+"thumbnail.png",mask=base+"mask.png",
                 original=f"/api/paintings/{art['id']}/original",source=art["source"],license=art["license"],
                 sourceDimensions=rgb.size,sourceBox=box,sourceSHA256=sha256(self.source(art["id"]).read_bytes()).hexdigest(),
                 dimensions=rgba.size,origin=origin,cuttingMethod=method,
                 recipe=body["recipe"],parentId=parent,version=(former.get("version",1)+1 if former else 1),
                 created=created,modified=created,palette=palette,features=values,normalized=norm,
                 matches={"weighted":matches,"random":[],"human":[]},audio=tracks,
                 recommendationStatus={"visual":"measured","audio":"screened category fallback"}, spatialRole=role,archived=False)
        with tempfile.TemporaryDirectory(dir=self.assets) as stage:
            folder=Path(stage)/identity
            folder.mkdir()
            for file,img in (("fragment.png",rgba),("thumbnail.png",thumb),("mask.png",mask)):
                img.save(folder/file)
            with self.db() as conn:
                folder.replace(self.assets/identity)
                self.put("assets",identity,row,conn)
        return row

    def refresh_asset(self, identity):
        row=self.get("assets",identity)
        if not row:
            raise FileNotFoundError("Fragment not found.")
        with Image.open(self.assets/identity/"fragment.png") as image:
            rgba=image.convert("RGBA")
        values,norm,palette,matches,tracks=self.evaluate(rgba.convert("RGB"),rgba.getchannel("A"),row,identity,
                                                          self.paintings[row["painting_id"]],row["sourceBox"])
        row.update(features=values,normalized=norm,palette=palette,matches={"weighted":matches,"random":[],"human":[]},
                   audio=tracks,modified=now())
        with self.db() as conn:
            conn.execute("BEGIN IMMEDIATE")
            latest=self.get("assets",identity,conn)
            row.update(name=latest["name"],archived=latest["archived"])
            self.put("assets",identity,row,conn)
        return row

    def edit_asset(self, identity, body):
        with self.db() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row=self.get("assets",identity,conn)
            if not row:
                raise FileNotFoundError("Fragment not found.")
            if "name" in body:
                row["name"]=name(body["name"])
            if "archived" in body:
                row["archived"]=body["archived"] is True
            row["modified"]=now()
            self.put("assets",identity,row,conn)
        return row

    def project(self, body, identity=None, draft=False):
        check(body.get("schema")=="studio.project/v1","Choose a studio.project/v1 project.")
        title=name(body.get("name"))
        collage=body.get("collage")
        check(isinstance(collage,dict) and collage.get("schema")=="inhabiting-perception.collage/v1","Invalid collage state.")
        dims=collage.get("canvas",{})
        check(dims.get("width")==960 and dims.get("height")==680,"This Studio supports the 960 × 680 artboard.")
        layers=collage.get("layers")
        check(isinstance(layers,list) and len(layers)<=64,"A project supports up to 64 layers.")
        instances=set()
        for layer in layers:
            fragment=layer.get("fragmentId")
            instance=layer.get("instanceId")
            check(isinstance(instance,str) and ID.fullmatch(instance) and instance not in instances,"Invalid or duplicate canvas instance.")
            instances.add(instance)
            check(fragment in self.atlas or fragment in self.catalogue or self.get("assets",fragment),"A project fragment is missing: "+str(fragment))
            transform=layer.get("transform",{})
            check(all(type(transform.get(key)) in (int,float) and math.isfinite(transform[key]) and abs(transform[key])<=10000 for key in
                      ("centerX","centerY","scaleX","scaleY","angleDegrees","opacity")) and
                  .001<=min(transform["scaleX"],transform["scaleY"])<=max(transform["scaleX"],transform["scaleY"])<=35 and
                  0<=transform["opacity"]<=1,"Invalid layer transform.")
            crop=layer.get("crop",{})
            check(all(type(crop.get(k)) in (int,float) and math.isfinite(crop[k]) and 0<=crop[k]<=20000 for k in ("x","y","width","height"))
                  and crop["width"]>0 and crop["height"]>0,"Invalid layer crop.")
        method=body.get("creationMethod","manual")
        check(method in {"manual","ai-assisted","ai-generated","codex"},"Invalid project creation method.")
        preview=body.get("preview")
        check(not preview or isinstance(preview,str) and len(preview)<800000 and preview.startswith("data:image/webp;base64,"),"Invalid project thumbnail.")
        with self.db() as conn:
            conn.execute("BEGIN IMMEDIATE")
            table="drafts" if draft else "projects"
            current=self.get(table,identity,conn) if identity else None
            if identity and not draft:
                check(current and not current.get("archived"),"Project has been archived or is missing.")
                if body.get("revision")!=current["revision"]:
                    raise Conflict("This project has a newer save. Use Save As to keep your changes.")
            row={key:body.get(key) for key in ("collage","spatial","preview","projectId","projectRevision")}
            row.update(schema="studio.project/v1",id=identity or "project_"+uuid4().hex,name=title,
                       creationMethod=method,created=current["created"] if current else now(),modified=now(),
                       revision=(current["revision"]+1 if current else 1),archived=False)
            self.put(table,row["id"],row,conn)
        return row

    def project_metadata(self, identity, body):
        with self.db() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row=self.get("projects",identity,conn)
            if not row:
                raise FileNotFoundError("Project not found.")
            if "name" in body:
                row["name"]=name(body["name"])
            if "archived" in body:
                row["archived"]=body["archived"] is True
            row.update(modified=now(),revision=row["revision"]+1)
            self.put("projects",identity,row,conn)
        return row


class Conflict(ValueError):
    pass


class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,studio,**kwargs):
        self.studio=studio
        super().__init__(*args,directory=str(DIST),**kwargs)

    def api_response(self, code, content, content_type="application/json; charset=utf-8", cache=None, etag=None):
        if etag and self.headers.get("If-None-Match")==etag:
            self.send_response(304)
            self.send_header("ETag",etag)
            self.send_header("Cache-Control",cache)
            self.end_headers()
            return
        payload=content if isinstance(content,bytes) else js(content).encode("utf8")
        self.send_response(code)
        self.send_header("Content-Type",content_type)
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Cache-Control",cache or "no-store")
        if etag:
            self.send_header("ETag",etag)
        if content_type.startswith("application/json") and len(payload)>=4096:
            self.send_header("Vary","Accept-Encoding")
            if any(part.strip()=="gzip" for part in self.headers.get("Accept-Encoding","").split(",")):
                payload=gzip.compress(payload,compresslevel=3)
                self.send_header("Content-Encoding","gzip")
        self.send_header("Content-Length",str(len(payload)))
        self.end_headers()
        if self.command!="HEAD":
            self.wfile.write(payload)

    def file(self, path, cache="private, max-age=0, must-revalidate"):
        stat=path.stat()
        etag=f'"{stat.st_mtime_ns:x}-{stat.st_size:x}"'
        unchanged=self.headers.get("If-None-Match")==etag
        self.api_response(200,b"" if unchanged else path.read_bytes(),
                          mimetypes.guess_type(path)[0] or "application/octet-stream",cache,etag)

    def end_headers(self):
        if not urlsplit(self.path).path.startswith("/api/"):
            self.send_header("X-Content-Type-Options","nosniff")
            path=urlsplit(self.path).path
            if path.startswith(("/media/","/assets/")):
                self.send_header("Cache-Control","private, max-age=0, must-revalidate")
        super().end_headers()

    def dispatch(self):
        path=urlsplit(self.path).path
        route=path.strip("/").split("/")[1:]
        s=self.studio
        try:
            origin=self.headers.get("Origin")
            allowed={f"http://127.0.0.1:{self.server.server_port}",f"http://localhost:{self.server.server_port}"}
            check(self.headers.get("Host") in {x.removeprefix("http://") for x in allowed},"Use the local Studio address.")
            if self.command in {"GET","HEAD"}:
                if route==["assets"]:
                    return self.api_response(200,s.rows("assets"))
                if route==["projects"]:
                    rows=[{k:v for k,v in row.items() if k not in {"collage","spatial"}} |
                          {"layers":len(row["collage"]["layers"])} for row in s.rows("projects") if not row["archived"]]
                    return self.api_response(200,sorted(rows,key=lambda r:r["modified"],reverse=True))
                if len(route)==2 and route[0] in {"projects","drafts","assets"} and ID.fullmatch(route[1]):
                    row=s.get(*route)
                    if route[0]=="assets" and row is None:
                        row=s.catalogue.get(route[1])
                    if route[0]=="drafts":
                        return self.api_response(200,row)
                    if row and (route[0]=="assets" or not row.get("archived")):
                        return self.api_response(200,row)
                if len(route)==2 and route[0]=="paintings":
                    return self.api_response(200,s.paint_info(route[1]))
                if len(route)==3 and route[0]=="paintings" and route[-1]=="original":
                    return self.file(s.source(route[1]))
                if len(route)==2 and route[0]=="semantic-masks":
                    return self.file(s.semantic_mask(route[1]))
                if len(route)==3 and route[0]=="files" and ID.fullmatch(route[1]) and route[-1] in {"fragment.png","thumbnail.png","mask.png"}:
                    return self.file(s.assets/route[1]/route[-1],"private, max-age=31536000, immutable")
                raise FileNotFoundError("Studio record not found.")
            check(not origin or origin in allowed,"Only the local Studio can write records.")
            check(self.headers.get_content_type()=="application/json","Send JSON to the Studio API.")
            length=int(self.headers.get("Content-Length",0))
            check(0<length<=MAX_JSON,"The request is empty or too large.")
            body=json.loads(self.rfile.read(length),parse_constant=lambda x:None)
            check(isinstance(body,dict),"Send a JSON object.")
            if self.command=="POST" and route==["mask-preview"]:
                _,mask=s.render_mask(body)
                mask.thumbnail((1200,1200),Image.Resampling.LANCZOS)
                return self.api_response(200,image_file(mask),"image/png")
            if self.command=="POST" and route==["assets"]:
                return self.api_response(201,s.create_asset(body))
            if self.command=="POST" and len(route)==3 and route[0]=="assets" and ID.fullmatch(route[1]) and route[-1]=="recommendations":
                return self.api_response(200,s.refresh_asset(route[1]))
            if self.command=="POST" and route==["projects"]:
                return self.api_response(201,s.project(body))
            if len(route)==2 and ID.fullmatch(route[1]):
                group,identity=route
                if self.command=="PUT" and group in {"projects","drafts"}:
                    return self.api_response(200,s.project(body,identity,draft=group=="drafts"))
                if self.command=="PATCH" and group=="assets":
                    return self.api_response(200,s.edit_asset(identity,body))
                if self.command=="PATCH" and group=="projects":
                    return self.api_response(200,s.project_metadata(identity,body))
            raise FileNotFoundError("Studio route not found.")
        except Conflict as error:
            self.api_response(409,{"error":str(error)})
        except FileNotFoundError as error:
            self.api_response(404,{"error":str(error) if error.filename is None else "A local file is missing."})
        except (ValueError,TypeError,AttributeError,KeyError) as error:
            self.api_response(400,{"error":str(error)})
        except ConnectionError:
            return
        except (OSError,sqlite3.Error):
            self.log_error("Local write or database access failed.")
            self.api_response(500,{"error":"Studio could not access its local storage."})

    def do_GET(self):
        if self.path.startswith("/api/"):
            return self.dispatch()
        try:
            return super().do_GET()
        except ConnectionError:
            return

    def do_HEAD(self):
        if self.path.startswith("/api/"):
            return self.dispatch()
        return super().do_HEAD()

    do_POST=do_PUT=do_PATCH=dispatch


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--sources",type=Path,default=Path(os.getenv("STUDIO_DATASETS",str(HERE.parent))))
    parser.add_argument("--storage",type=Path,default=HERE/"studio-data")
    parser.add_argument("--port",type=int,default=8765)
    parser.add_argument("--no-open",action="store_true")
    args=parser.parse_args()
    studio=Studio(args.sources,args.storage)
    with ThreadingHTTPServer(("127.0.0.1",args.port),partial(Handler,studio=studio)) as server:
        url=f"http://127.0.0.1:{server.server_port}/studio/"
        print("Studio is running at "+url,flush=True)
        if not args.no_open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
