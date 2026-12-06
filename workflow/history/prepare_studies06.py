import base64
import io
import json
from pathlib import Path

from PIL import Image, ImageOps

root = Path(r"D:\桌面\skills\workflow demo")
paintings = root / "impressionist paintings dataset"
abstract = root / "abstract_dataset"
output = Path("outputs/inhabiting-perception-phase-06")


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def thumb(path):
    with Image.open(path) as image:
        art = image.convert("RGBA")
    art.thumbnail((220,120),Image.Resampling.LANCZOS)
    tile = Image.new("RGBA",(220,120),"#dfe3df")
    tile.alpha_composite(art,((220-art.width)//2,(120-art.height)//2))
    buffer = io.BytesIO()
    tile.convert("RGB").save(buffer,format="JPEG",quality=85)
    return "data:image/jpeg;base64,"+base64.b64encode(buffer.getvalue()).decode("ascii")


left = {r["id"]:r for r in read(paintings/"phase03_features/features_raw.json")["rows"]}
right = {r["id"]:r for r in read(abstract/"phase03_features/features_raw.json")["rows"]}
ranked = {r["fragment_id"]:r["weighted"] for r in
          read(root/"inhabiting-perception-phase-04/recommendations.json")["rows"]}
examples = [
    ("Bridge and concentric arcs","painting_141_sem_001","abstract_162"),
    ("Reflections and dispersed shapes","painting_124_abs_004","abstract_080"),
    ("Dancer and intersecting planes","painting_211_sem_001","abstract_001"),
    ("Vegetation and diffuse color","painting_072_abs_001","abstract_087"),
    ("Park path and repeated grid","painting_227_sem_001","abstract_132"),
    ("Low-contrast sky and solid forms","painting_097_abs_002","abstract_105"),
]
studies = []
for name,fragment,reference in examples:
    source,right_row = left[fragment],right[reference]
    a,b=source["features"],right_row["features"]
    match = next(row for row in ranked[fragment] if row["reference_id"]==reference)
    histogram = [((a[f"direction_{i}"] or 0)*.4+(b[f"direction_{i}"] or 0)*.6) for i in range(8)]
    axis = max(range(8),key=histogram.__getitem__)*22.5+11.25
    axis = axis if axis<=90 else axis-180
    curves = [(row["turn_gentle_share"] or 0)+.55*(row["turn_sharp_share"] or 0) for row in (a,b)]
    studies.append(dict(
        id=fragment, name=name, fragmentId=fragment, referenceId=reference,
        fragmentTitle=source["title"], referenceTitle=right_row["title"],
        rank=match["rank"],distance=match["distance"],
        axisDegrees=round(axis,2), curve=min(1,(curves[0]+curves[1])*.75),
        density=min(1,.18+1.35*((a["edge_share"] or 0)+(b["edge_share"] or 0))/2),
        openness=min(1,.24+((a["quiet_share"] or 0)+(b["quiet_share"] or 0))*.6),
        fragmentImage=thumb(paintings/source["input_path"]), referenceImage=thumb(abstract/right_row["input_path"]),
    ))
(output/"studies.mjs").write_text("export default "+json.dumps(studies,ensure_ascii=False,indent=2)+";\n",encoding="utf-8")
