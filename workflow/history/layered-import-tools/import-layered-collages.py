from argparse import ArgumentParser
from copy import deepcopy
from datetime import datetime
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import os
from shutil import copy2
import sqlite3
import tempfile
from zipfile import ZipFile
import base64

from PIL import Image

parser=ArgumentParser()
parser.add_argument("--studio",type=Path,required=True)
parser.add_argument("--package",type=Path,required=True)
parser.add_argument("--evidence",type=Path,required=True)
args=parser.parse_args()
studio=args.studio.resolve()
sources=studio.parent/"impressionist paintings dataset"/"paintings"
storage=studio/"studio-data"
assets_dir=storage/"assets"
db_path=storage/"studio.sqlite3"
stamp=datetime.now().strftime("%Y%m%d-%H%M%S-%f")
marker="studio-validation-20-layered-collages/v1"

def digest(path):
    return sha256(path.read_bytes()).hexdigest()

def loads(raw):
    return json.loads(raw)

def payload(record):
    return json.dumps(record,ensure_ascii=False,allow_nan=False,separators=(",",":"))

def need(test,message):
    if not test:
        raise ValueError(message)

def make_preview(file):
    with Image.open(BytesIO(file)) as image:
        image.thumbnail((320,240),Image.Resampling.LANCZOS)
        buffer=BytesIO()
        image.convert("RGB").save(buffer,"WEBP",quality=82)
    return "data:image/webp;base64,"+base64.b64encode(buffer.getvalue()).decode("ascii")

evidence=loads(args.evidence.read_text(encoding="utf8").strip().removeprefix("export default ").removesuffix(";"))["fragments"]
site=loads((studio/"dist/data/impressionist.json").read_text(encoding="utf8"))
catalog={record["id"]:record for record in site}
role_names={"sky":"background","terrain":"foreground","disc":"primary focal point","window":"primary focal point",
            "frame":"portal","ribbon":"connector","ridge":"midground","rise":"midground","accent":"secondary focal point"}
created_assets,created_projects={},{}
with ZipFile(args.package) as archive, tempfile.TemporaryDirectory(prefix="layered-import-") as temp:
    scratch=Path(temp)
    def data(path):
        return loads(archive.read("Results/"+path))
    protocol=data("heldout-protocol.json")
    need(len(protocol["scenes"])==20 and len(protocol["records"])==128,"Unexpected batch size.")
    provenance={row["paintingId"]:row for row in protocol["sourcePaintings"]}
    dimensions={}
    for identity,row in provenance.items():
        path=sources/(identity+".jpg")
        need(digest(path)==row["sha256"],"Original source hash changed for "+identity)
        with Image.open(path) as im:
            dimensions[identity]=im.size

    for test in protocol["scenes"]:
        study=test["id"]
        number=int(study.rsplit("-",1)[-1])
        project_id=f"project_layered_validation_{number:02}"
        collage=data(f"Scenes/{study}-collage.json")
        prior_scene=data(f"Scenes/{study}-scene.json")
        need(len(collage["layers"])>=4,"Incomplete collage "+study)
        need([layer["fragmentId"] for layer in collage["layers"]]==[layer["id"] for layer in test["layers"]],
             "Unexpected source mapping in "+study)
        date=collage["exportedAt"]
        for planned,layer in zip(test["layers"],collage["layers"],strict=True):
            identity=layer["fragmentId"]
            old_record=protocol["records"][identity]
            old_evidence=evidence[identity]
            painting=old_record["paintingId"]
            need(old_evidence["paintingId"]==layer["paintingId"]==painting,"Painting provenance disagrees for "+identity)
            need(old_evidence["matches"]==old_record["referenceMatches"],"Ranked references disagree for "+identity)
            box=tuple(old_record["sourceBoxXYXY"])
            size=dimensions[painting]
            need(0<=box[0]<box[2]<=size[0] and 0<=box[1]<box[3]<=size[1],"Invalid source coordinates for "+identity)
            source_image=archive.read(f"Results/Source Cutouts/{identity}.webp")
            with Image.open(BytesIO(source_image)) as handle:
                rgba=handle.convert("RGBA")
            need(list(rgba.size)==old_record["dimensions"],"Cutout pixel dimensions disagree for "+identity)
            need(rgba.size==(layer["sourceDimensions"]["width"],layer["sourceDimensions"]["height"]),
                 "Layer dimensions disagree for "+identity)
            folder=scratch/identity
            folder.mkdir()
            rgba.save(folder/"fragment.png")
            thumbnail=rgba.copy()
            thumbnail.thumbnail((320,320),Image.Resampling.LANCZOS)
            thumbnail.save(folder/"thumbnail.png")
            mask=Image.new("L",size)
            mask.paste(rgba.getchannel("A").resize((box[2]-box[0],box[3]-box[1]),Image.Resampling.LANCZOS),box[:2])
            mask.save(folder/"mask.png")
            art=catalog[painting]
            region=role_names[planned["role"]]
            base=f"api/files/{identity}/"
            created_assets[identity]=dict(id=identity,name=f"{study} · {planned['role'].capitalize()}", title=art["title"],
                artist=art["artist"],painting_id=painting,category=old_evidence["category"],
                tags=[old_evidence["category"],planned["role"]],asset=base+"fragment.png",
                thumbnail=base+"thumbnail.png",mask=base+"mask.png",original=f"/api/paintings/{painting}/original",
                source=art["source"],license=art["license"],sourceDimensions=size,sourceBox=box,dimensions=rgba.size,
                sourceSHA256=provenance[painting]["sha256"],origin="codex",cuttingMethod="mixed",
                recipe={"assetMaskId":identity,"operations":[]},parentId=None,version=1,created=date,modified=date,
                features=old_evidence["features"],matches={"weighted":old_record["referenceMatches"],"random":[],"human":[]},
                audio=[],recommendationStatus={"visual":"measured in original validation","audio":"no recommendation in original validation"},
                spatialRole=region,archived=False,sourceStudy=study,importBatch=marker)
            layer.update(sourceAsset="/"+base+"fragment.png",fragmentVersion=1,visible=True,locked=False,
                         spatialRole=region,group="")
            if collage.get("fabric",{}).get("objects"):
                collage["fabric"]["objects"][layer["zIndex"]]["src"]=layer["sourceAsset"]
        spatial={key:deepcopy(prior_scene[key]) for key in
                 ("settings","appearance","atmosphere","review","soundscape","navigation")}
        spatial["composition"]={"parameters":prior_scene["composition"]["parameters"]}
        spatial["artistic"]={key:value for key,value in prior_scene["artistic"].items() if key!="elements"}
        need(spatial["composition"]["parameters"]["primary"]==test["prototype"],"Prototype disagrees for "+study)
        created_projects[project_id]=dict(schema="studio.project/v1",id=project_id,name=f"{study} · {test['title']}",
            collage=collage,spatial=spatial,preview=make_preview(archive.read(f"Results/Collages/{study}-collage.png")),
            creationMethod="codex",created=date,modified=date,revision=1,archived=False,importBatch=marker,
            projectId=None,projectRevision=None)

    need(len(created_assets)==128 and len(created_projects)==20,"The complete batch was not prepared.")
    backup_dir=studio/("Layered collages import backup "+stamp)
    backup_dir.mkdir()
    copy2(studio/"serve-local.py",backup_dir/"serve-local.py")
    with sqlite3.connect(db_path,timeout=20) as active, sqlite3.connect(backup_dir/"studio.sqlite3") as backup:
        active.backup(backup)
    new_assets,new_projects=0,0
    with sqlite3.connect(db_path,timeout=20) as db:
        db.execute("BEGIN IMMEDIATE")
        for table,records in (("assets",created_assets),("projects",created_projects)):
            for identity,record in records.items():
                existing=db.execute(f"SELECT record FROM {table} WHERE id=?",(identity,)).fetchone()
                if existing:
                    need(loads(existing[0]).get("importBatch")==marker,"ID already exists outside this import: "+identity)
                    continue
                if table=="assets":
                    folder=assets_dir/identity
                    folder.mkdir(exist_ok=True)
                    for name in ("fragment.png","thumbnail.png","mask.png"):
                        src=scratch/identity/name
                        dest=folder/name
                        if dest.exists():
                            need(digest(dest)==digest(src),"An existing cutout file differs: "+str(dest))
                        else:
                            tmp=dest.with_suffix(".staging")
                            copy2(src,tmp)
                            os.replace(tmp,dest)
                    new_assets+=1
                else:
                    new_projects+=1
                db.execute(f"INSERT INTO {table} VALUES (?,?)",(identity,payload(record)))
    print(f"Saved {new_projects} new editable projects and {new_assets} new reusable assets; batch total 20 / 128.")
    print(f"Backup: {backup_dir.name}")
