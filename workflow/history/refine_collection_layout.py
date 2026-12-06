from pathlib import Path
import sqlite3,json
work=Path("work/full-collection-30")
protocol=json.loads((work/"protocol.json").read_text(encoding="utf8"))
take={2,4,6,8,12,14,16,19,22,24,27,29}
with sqlite3.connect(work/"studio-data/studio.sqlite3") as db:
    for scene in protocol["scenes"]:
        identity=scene["projectId"]
        n=int(scene["id"].split("-")[-1])
        if n not in take or scene.get("backgroundTreatment"):
            continue
        row=json.loads(db.execute("SELECT record FROM projects WHERE id=?",(identity,)).fetchone()[0])
        sky=row["collage"]["layers"][0]["transform"]
        sky["centerY"]+=46 if n%2==0 else 31
        sky["scaleX"]*=1.22
        sky["scaleY"]*=1.22
        db.execute("UPDATE projects SET record=? WHERE id=?",(json.dumps(row,ensure_ascii=False),identity))
        scene["backgroundTreatment"]="overlapping continuous painted fields"
(work/"protocol.json").write_text(json.dumps(protocol,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
