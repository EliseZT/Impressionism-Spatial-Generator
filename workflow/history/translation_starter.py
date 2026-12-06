import base64
import json
from pathlib import Path

work=Path("work/phase08-site/dist")
out=Path("outputs/inhabiting-perception-phase-06")
starter=json.loads(Path("outputs/inhabiting-perception-phase-09/starter-collage.json").read_text(encoding="utf8"))
atlas={row["id"]:row for row in json.loads((work/"data/atlas.json").read_text(encoding="utf8"))}
thumbnails={}
for layer in starter["layers"]:
    row=atlas[layer["fragmentId"]]
    asset=work/row["asset"]
    thumbnails[row["id"]]=dict(title=row["title"],
                               url="data:image/webp;base64,"+base64.b64encode(asset.read_bytes()).decode("ascii"))
(out/"translation-starter.mjs").write_text(
    "export default "+json.dumps(dict(collage=starter,thumbnails=thumbnails),ensure_ascii=False)+";\n",encoding="utf8")
