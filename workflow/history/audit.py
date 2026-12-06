import csv
import json
from collections import Counter
from pathlib import Path

root = Path(r"D:\桌面\skills\workflow demo")
out = Path("outputs/inhabiting-perception-phase-01")
out.mkdir(parents=True, exist_ok=True)

def write_json(name, value):
    (out / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

def csv_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))

def unique(rows):
    by_id = {row["id"]: row for row in rows}
    assert len(by_id) == len(rows)
    return by_id

def rel(path):
    return path.relative_to(root).as_posix()

def missing(rows, field):
    return sum(row.get(field) in (None, "", []) for row in rows)

inventory = {}
summary = {}
for key, folder, work in [
    ("impressionist", "impressionist paintings dataset", "_work"),
    ("abstract", "abstract_dataset", "_work_abstract"),
]:
    base = root / folder
    rows = json.loads((base / "paintings/paintings.json").read_text(encoding="utf-8-sig"))
    reviews = unique(csv_rows(base / work / "review.csv"))
    assert set(unique(rows)) == set(reviews)
    files = {p.name for p in (base / "paintings").glob("*.jpg")}
    assert files == {row["image"] for row in rows}
    for row in rows:
        path = base / "paintings" / row["image"]
        row.update(path=rel(path), bytes=path.stat().st_size,
                   manual_license_status=reviews[row["id"]]["manual_license_status"],
                   audit_note=reviews[row["id"]]["audit_note"])
    inventory[key] = rows
    summary[key] = dict(count=len(rows), categories=Counter(row["category"] for row in rows),
                        license_verified_true=sum(row.get("license_verified") is True for row in rows),
                        missing={field: missing(rows, field) for field in (
                            "artist", "title", "year", "date_display", "category", "source", "source_url",
                            "license", "manual_license_status",
                            *(("brushwork",) if key == "impressionist" else ("keywords", "artist_death_year"))
                        )})

base = root / "Landscape_Audio_Dataset/nature_100_work"
rows = csv_rows(base / "review_voice_clean.csv")
unique(rows)
for row in rows:
    assert row["status"] in ("", "reject")
    row["availability"] = "excluded" if row["status"] == "reject" else "active"
    for field in ("original", "preview"):
        path = base / row[f"{field}_file"]
        assert path.is_file(), path
        row[f"{field}_path"] = rel(path)
        row[f"{field}_bytes"] = path.stat().st_size
for field, suffixes in {"original": {".wav", ".flac"}, "preview": {".mp3"}}.items():
    assert {rel(path) for path in base.rglob("*") if path.is_file() and path.suffix.lower() in suffixes} == {
        row[f"{field}_path"] for row in rows
    }
active = [row for row in rows if row["availability"] == "active"]
inventory["audio"] = rows
summary["audio"] = dict(count=len(rows), active=len(active), excluded=len(rows)-len(active),
                        active_categories=Counter(row["category"] for row in active),
                        active_quality_flags=sum(bool(row["quality_flags"]) for row in active),
                        missing={field: missing(active, field) for field in (
                            "author", "title", "duration_sec", "source_duration_sec", "source_sample_rate_hz",
                            "source_channels", "source_url", "license", "license_url", "original_sha256",
                            "preview_sha256", "note"
                        )},
                        absent_fields=["recording_date", "location", "equipment", "manual_listening_result"])
summary["empty_derived_artifacts"] = [
    rel(path) for path in (base.parent / "nature_100_analysis").iterdir()
    if path.read_bytes().strip() in (b"", b"[]", b"{}")
]
site_json = base.parent / "nature_100_site/sounds.json"
if site_json.read_bytes().strip() in (b"", b"[]", b"{}"):
    summary["empty_derived_artifacts"].append(rel(site_json))

painting_choices = [
    (4, "水平流动", "岸线与地平线平行展开，近岸小船给出横向尺度。"),
    (24, "水平流动", "多层浪带横贯画面，斜向破浪打断平行节奏。"),
    (68, "垂直方向", "右侧高树在低平的水岸和建筑上方形成显著竖向重心。"),
    (124, "垂直方向", "立面与水中倒影构成竖向延伸，实体边缘进入水面后变软。"),
    (211, "垂直方向", "长窗重复上升，舞者和地面斜线提供方向对照。"),
    (49, "点状分布", "大小不同的帆分散在水面，疏密与尺度共同建立纵深。"),
    (72, "点状分布", "睡莲以不规则小簇悬浮在色场中，空隙宽窄变化明显。"),
    (87, "点状分布", "人物色块分散在明暗相间的草地上，同时出现聚集与间隔。"),
    (141, "曲线运动", "桥拱提供连续曲线，桥下碎笔触形成尺度对比。"),
    (227, "曲线运动", "园路沿林缘转弯，两侧树丛共同引导视线深入。"),
    (17, "体量与边界", "深色船体密集重叠，形成清楚的轮廓和狭窄空隙。"),
    (2, "体量与边界", "海崖将画面切成开阔海面与高密度草地两个区域。"),
    (231, "体量与边界", "阶梯状建筑块面沿坡叠置，明暗交界形成层次。"),
    (97, "氛围渐变", "海天采用相近的灰调，低对比边缘检验渐隐。"),
    (235, "氛围渐变", "两岸向中部浅色远景收拢，水面反射弱化远处边界。"),
    (239, "氛围渐变", "前岸深、水面浅、远天灰，明度跨较大区域缓慢变化。"),
    (106, "水平流动", "沙地和薄云带提供低对比、少物体的横向结构。"),
    (219, "点状分布", "少量浅色人物和花点散布在旷地，可检验稀疏构图。"),
    (214, "点状分布", "高密人群与上方树冠叠加，可检验拥挤分布中的节奏。"),
    (265, "体量与边界", "建筑集中于一侧，水面倒影把清晰实体边缘变为断续色带。"),
]
abstract_choices = {
    "轴线与交叉": [2, 7, 30, 61, 236],
    "曲线与环形": [42, 95, 162, 202, 221],
    "块面与负空间": [4, 18, 34, 115, 248],
    "重复与疏密": [15, 68, 80, 132, 181],
    "软边与有机形态": [1, 87, 105, 143, 239],
}
paintings, abstract, audio = (unique(inventory[key]) for key in inventory)
manifest = dict(root=str(root), status="proposed", impressionist=[], abstract=[], audio=[])
for i, (n, feature, reason) in enumerate(painting_choices):
    manifest["impressionist"].append(dict(
        paintings[f"painting_{n:03d}"], split="development" if i < 16 else "held_out",
        visual_feature=feature, selection_reason=reason,
    ))
for feature, numbers in abstract_choices.items():
    for n in numbers:
        manifest["abstract"].append(dict(abstract[f"abstract_{n:03d}"], visual_feature=feature))
for category in sorted(summary["audio"]["active_categories"]):
    eligible = sorted((row for row in active if row["category"] == category and not row["quality_flags"]),
                      key=lambda row: (float(row["source_duration_sec"]), row["id"]))
    for fraction in (0, 1/3, 2/3, 1):
        row = eligible[round(fraction * (len(eligible)-1))]
        manifest["audio"].append(dict(audio[row["id"]], selection_reason="类别内按原始录音时长的排序位置抽样，原审查表质量告警栏为空"))
for key, expected in [("impressionist", 20), ("abstract", 25), ("audio", 40)]:
    assert len(unique(manifest[key])) == expected
write_json("dataset_inventory.json", dict(root=str(root), summary=summary, datasets=inventory))
write_json("prototype_manifest.json", manifest)
(Path("work") / "summary.txt").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"inventory": {k: len(v) for k, v in inventory.items()},
                  "proposed": {k: len(manifest[k]) for k in inventory}}, ensure_ascii=True))
