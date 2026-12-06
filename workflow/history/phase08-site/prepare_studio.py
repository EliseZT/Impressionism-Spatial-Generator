"""Generate the optional starting collage from the frozen Phase 07 layout."""
import json
import os
from pathlib import Path

site=Path(__file__).resolve().parent
outputs=Path(os.environ.get("PERCEPTION_EXPERIMENT_OUTPUTS",site.parent.parent/"outputs"))
collage=json.loads((outputs/"inhabiting-perception-phase-07/source-collage.json").read_text(encoding="utf8"))
atlas=json.loads((site/"dist/data/atlas.json").read_text(encoding="utf8"))
available={row["id"] for row in atlas}
width,height=960,680
scale=min(width/collage["collage_size_xz"][0],height/collage["collage_size_xz"][1])
layers=[]
for row in sorted(collage["layers"],key=lambda row:row["layer_order"]):
    x,z=row["center_xz"]
    assert row["fragment_id"] in available
    layers.append(dict(id=row["fragment_id"],x=width/2+x*scale,y=height/2+z*scale,
                       width=row["bounding_size_xz"][0]*scale,angle=-row["rotation_y_degrees"],opacity=row["opacity"]))
state=dict(source="Phase 07 source collage",selected="painting_141_sem_001",layers=layers)
(site/"dist/data/studio-starter.json").write_text(json.dumps(state,indent=2)+"\n",encoding="utf8")
