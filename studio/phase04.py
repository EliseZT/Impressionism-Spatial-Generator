"""Compute the Phase 04 composition atlas from the Phase 03 dataset exports."""

import argparse
import hashlib
import json
from pathlib import Path
import random
import shutil
from statistics import mean

import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(r"D:\桌面\skills\workflow demo")
CONFIG = {
    "weights": {"colour": 5, "direction": 20, "curvature": 20, "density": 10,
                "rhythm": 15, "continuity": 20, "negative_space": 10},
    "distance_cap": 4,
    "missing_field_cost": .5,
    "minimum_weighted_coverage": .75,
    "random_seed": 42,
}
GROUPS = {
    "colour": ("saturation_median", "achromatic_share", *(f"hue_{i}" for i in range(8))),
    "direction": tuple(f"direction_{i}" for i in range(8)),
    "curvature": ("turn_median_deg", "turn_gentle_share", "turn_sharp_share"),
    "density": ("edge_share", "edge_grid_sd", "edge_grid_entropy", "density_lr_delta", "density_tb_delta"),
    "rhythm": ("repeat_x", "repeat_y"),
    "continuity": ("tensor_coherence", "contour_length_p75", "long_contour_share"),
    "negative_space": ("quiet_share", "quiet_largest_share"),
}
NAMES = {
    "colour": "色彩", "direction": "方向", "curvature": "曲率", "density": "疏密",
    "rhythm": "节奏", "continuity": "连续性", "negative_space": "低活动区",
}


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, content):
    temp = path.with_suffix(path.suffix + ".part")
    temp.write_text(json.dumps(content, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    temp.replace(path)


def load_dataset(folder):
    features = folder / "phase03_features"
    raw = read(features / "features_raw.json")["rows"]
    data = read(features / "vectors_normalized.json")
    normalizer = read(features / "normalization.json")
    assert len(data["ids"]) == len(raw) == len(data["vectors"])
    assert len(data["ids"]) == len(set(data["ids"]))
    assert [row["id"] for row in raw] == data["ids"]
    assert data["fields"] == normalizer["fields"]
    vectors = {identity: dict(zip(data["fields"], row, strict=True))
               for identity, row in zip(data["ids"], data["vectors"], strict=True)}
    return {row["id"]: row for row in raw}, vectors, normalizer


def distance(left, right, config, weights):
    cap = config["distance_cap"]
    penalty = config["missing_field_cost"]
    costs, coverage, details = {}, {}, {}
    for group, fields in GROUPS.items():
        valid = {key: min(abs(left[key]-right[key])/cap, 1)
                 for key in fields if left[key] is not None and right[key] is not None}
        costs[group] = (sum(valid.values()) + (len(fields)-len(valid))*penalty)/len(fields)
        coverage[group] = len(valid)/len(fields)
        details[group] = valid
    total = sum(weights[key]*costs[key] for key in weights)
    measured = sum(weights[key]*coverage[key] for key in weights)
    return float(total), float(measured), costs, coverage, details


def scored_reference(identity, result, config, weights, source, reference):
    total, measured, costs, coverage, details = result
    matched = sorted((group for group in GROUPS if weights[group] and details[group]),
                     key=lambda group: (-(weights[group]*(1-costs[group])*coverage[group]), group))
    strengths = matched[:2]
    largest_gap = max(matched, key=lambda group: weights[group] * costs[group]) if matched else None
    selected_fields = [min(details[group], key=details[group].get) for group in strengths]
    return {
        "reference_id": identity,
        "title": reference["title"],
        "artist": reference["artist"],
        "distance": total,
        "weighted_coverage": measured,
        "eligible": measured >= config["minimum_weighted_coverage"],
        "similar_groups": strengths,
        "largest_weighted_gap_group": largest_gap,
        "examples": [{"field": key, "fragment_raw": source["features"][key],
                      "reference_raw": reference["features"][key]} for key in selected_fields],
        "group_details": {group: {
            "distance": costs[group], "weighted_contribution": weights[group]*costs[group],
            "coverage": coverage[group], "field_distances": details[group],
        } for group in GROUPS},
    }


def validate_human(assignments, fragments, references):
    if not isinstance(assignments, dict):
        raise ValueError("Human selections must be a JSON object, keyed by fragment ID.")
    for identity, selected in assignments.items():
        if identity not in fragments or not isinstance(selected, list) or len(selected) > 5:
            raise ValueError(f"Invalid human selection for {identity}")
        if any(not isinstance(item, str) or item not in references for item in selected):
            raise ValueError(f"Unknown reference ID in selection for {identity}")
        if len(set(selected)) != len(selected):
            raise ValueError(f"Duplicate reference in selection for {identity}")


def compute(fragments, references, left, right, config, human):
    weights = config["weights"]
    if set(weights) != set(GROUPS) or any(not np.isfinite(value) or value < 0 for value in weights.values()):
        raise ValueError("Each known group needs a finite, nonnegative weight.")
    scale = sum(weights.values())
    if (scale <= 0 or not np.isfinite(scale) or not np.isfinite(config["distance_cap"])
            or config["distance_cap"] <= 0 or not 0 <= config["missing_field_cost"] <= 1
            or not 0 <= config["minimum_weighted_coverage"] <= 1):
        raise ValueError("The weight sum and distance cap must be positive, and fractions must be in [0,1].")
    weights = {group: value/scale for group, value in weights.items()}
    validate_human(human, fragments, references)
    pool = sorted(references)
    rows = []
    for identity, sample in fragments.items():
        results = {other: distance(left[identity], right[other], config, weights) for other in pool}
        threshold = config["minimum_weighted_coverage"]
        eligible_count = sum(results[other][1] >= threshold for other in pool)
        ranked_ids = sorted(pool, key=lambda other: (results[other][1] < threshold, results[other][0], other))[:5]
        seed = int.from_bytes(hashlib.sha256(f'{config["random_seed"]}:{identity}'.encode()).digest()[:8], "big")
        random_ids = random.Random(seed).sample(pool, 5)

        def detail(ids):
            return [dict(rank=i, **scored_reference(other, results[other], config, weights, sample,
                                                    references[other]))
                    for i, other in enumerate(ids, start=1)]

        rows.append(dict(fragment_id=identity, painting_id=sample["painting_id"],
                         label=sample.get("label"), kind=sample.get("kind"), eligible_count=eligible_count,
                         weighted=detail(ranked_ids), random=detail(random_ids),
                         human=detail(human.get(identity, []))))
    return rows, weights


def thumbnail(path, size):
    with Image.open(path) as handle:
        picture = handle.convert("RGBA")
        picture.thumbnail(size, Image.Resampling.LANCZOS)
        return picture


def make_atlas(folder, rows, all_pictures, mode, per_page=8):
    width, tile_width, row_height = 1380, 222, 184
    face = "C:/Windows/Fonts/msyh.ttc"
    regular = ImageFont.truetype(face, 15)
    small = ImageFont.truetype(face, 13)
    large = ImageFont.truetype(face, 21)
    names = {"weighted": "加权匹配", "random": "随机基线", "human": "人工基线"}
    pages = []
    for offset in range(0, len(rows), per_page):
        batch = rows[offset:offset+per_page]
        page = Image.new("RGB", (width, 62+row_height*len(batch)), "#f2efe9")
        draw = ImageDraw.Draw(page)
        draw.text((18,11), f"{names[mode]}   ·   {offset+1}–{offset+len(batch)} / {len(rows)}",
                  font=large, fill="#27343c")
        draw.text((18,39), "左列为印象派片段，右侧为构成参考。距离越小，当前特征权重下越接近。",
                  font=small, fill="#44525a")
        for line, row in enumerate(batch):
            y = 62+row_height*line
            items = [(row["fragment_id"], None), *((pick["reference_id"], pick) for pick in row[mode])]
            draw.line((17,y,width-18,y), fill="#b6b2a9")
            for column, (identity,pick) in enumerate(items):
                x = 18+tile_width*column
                draw.rectangle((x,y+9,x+208,y+117), fill="#dce0de")
                picture = all_pictures[identity]
                page.paste(picture, (x+(208-picture.width)//2,y+9+(108-picture.height)//2),picture)
                if pick is None:
                    draw.text((x,y+122),identity,font=regular,fill="#172730")
                    label = f'{row["kind"]} · {row["label"]}'[:28]
                    draw.text((x,y+144),label,font=small,fill="#526068")
                    continue
                draw.text((x,y+122),f'{pick["rank"]}. {identity}   {pick["distance"]:.3f}',
                          font=regular,fill="#172730")
                if mode == "weighted":
                    points = "、".join(NAMES[group] for group in pick["similar_groups"])
                    gap = NAMES.get(pick["largest_weighted_gap_group"], "无")
                    if pick["eligible"]:
                        caption = f"接近 {points} ｜差异 {gap}"
                    else:
                        caption = f'低覆盖暂列 {pick["weighted_coverage"]:.0%} ｜ {points}'
                    draw.text((x,y+145),caption,font=small,fill="#526068")
                else:
                    draw.text((x,y+145),f'特征覆盖 {pick["weighted_coverage"]:.0%}',font=small,fill="#526068")
        name = f"{mode}-{offset//per_page+1:02d}.jpg"
        page.save(folder/name,quality=93)
        pages.append(name)
    return pages


def blind_sheets(folder, pictures, ids, prefix):
    font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 15)
    names = []
    for offset in range(0,len(ids),40):
        batch = ids[offset:offset+40]
        grid = Image.new("RGB",(1150,136*((len(batch)+4)//5)), "#f2efe9")
        draw = ImageDraw.Draw(grid)
        for index, identity in enumerate(batch):
            x, y = (index%5)*230, (index//5)*136
            photo = pictures[identity]
            draw.rectangle((x+7,y+5,x+222,y+111),fill="#dce0de")
            grid.paste(photo,(x+(230-photo.width)//2,y+6+(104-photo.height)//2),photo)
            draw.text((x+7,y+114),identity,font=font,fill="#172730")
        name = f"{prefix}-{offset//40+1:02d}.jpg"
        grid.save(folder/name,quality=93)
        names.append(name)
    return names


def summarize(rows):
    available = [row for row in rows if row["weighted"]]
    human = [row for row in rows if row["human"]]
    both = [row for row in human if row["weighted"]]
    return dict(
        fragments=len(rows), full_weighted_top_five=sum(len(row["weighted"])==5 for row in rows),
        full_coverage_top_five=sum(all(pick["eligible"] for pick in row["weighted"]) for row in rows),
        low_coverage_fragments=[row["fragment_id"] for row in rows if any(not pick["eligible"] for pick in row["weighted"])],
        random_seeded_top_five=sum(len(row["random"])==5 for row in rows),
        human_completed=len(human),
        human_choices_total=sum(len(row["human"]) for row in human),
        weighted_mean_top_five_distance=mean(pick["distance"] for row in available for pick in row["weighted"]),
        random_mean_top_five_distance=mean(pick["distance"] for row in rows for pick in row["random"]),
        human_mean_selected_distance=mean(pick["distance"] for row in human for pick in row["human"]) if human else None,
        human_choice_recall_at_five=mean(
            len({pick["reference_id"] for pick in row["human"]} & {pick["reference_id"] for pick in row["weighted"]})
            /len(row["human"]) for row in both) if both else None,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    output = args.output or args.root / "inhabiting-perception-phase-04"
    output.mkdir(parents=True, exist_ok=True)
    image_root = args.root / "impressionist paintings dataset"
    reference_root = args.root / "abstract_dataset"
    fragments, left, normalization = load_dataset(image_root)
    references, right, reference_normalization = load_dataset(reference_root)
    if normalization != reference_normalization:
        raise ValueError("Phase 03 exports use different normalization parameters.")
    if not set(key for fields in GROUPS.values() for key in fields) <= set(normalization["fields"]):
        raise ValueError("Phase 03 input lacks one or more matching features.")
    config_path = output / "matching_config.json"
    if not config_path.exists():
        write(config_path, CONFIG)
    config = read(config_path)
    selection = output / "human_selections.json"
    if not selection.exists():
        write(selection, {})
    human = read(selection)
    rows, weights = compute(fragments, references, left, right, config, human)
    summary = summarize(rows)
    assert all(len(row["weighted"]) == len(row["random"]) == 5 for row in rows)
    assert all(row["weighted"] == sorted(row["weighted"],key=lambda pick:(not pick["eligible"],pick["distance"],pick["reference_id"]))
               for row in rows)
    write(output/"recommendations.json", dict(config=config, weights=weights, groups=GROUPS,
                                             summary=summary, rows=rows))
    write(output/"fragment_catalog.json", {key:{field:row[field] for field in
          ("painting_id","input_path","kind","label","title")} for key,row in fragments.items()})
    write(output/"reference_catalog.json", {key:{field:row[field] for field in
          ("input_path","title","artist","visual_group")} for key,row in references.items()})
    pictures = {**{key:thumbnail(image_root/row["input_path"],(200,104)) for key,row in fragments.items()},
                **{key:thumbnail(reference_root/row["input_path"],(200,104)) for key,row in references.items()}}
    atlas = output/"atlas"
    atlas.mkdir(exist_ok=True)
    pages = {mode:make_atlas(atlas,rows,pictures,mode) for mode in ("weighted","random")}
    blind = (blind_sheets(atlas,pictures,list(fragments),"blind-fragments")
             + blind_sheets(atlas,pictures,list(references),"blind-references"))
    if any(row["human"] for row in rows):
        pages["human"] = make_atlas(atlas,[row for row in rows if row["human"]],pictures,"human")
    write(output/"summary.json", dict(**summary, references=len(references), atlas_pages=pages, blind_review=blind))
    lines = ["# 第四阶段 · 构成匹配图集", ""]
    headings = {"weighted":"加权匹配","random":"随机基线","human":"人工基线"}
    for mode, names in pages.items():
        lines.extend([f'## {headings[mode]}', "",
                      " · ".join(f"[{index}](atlas/{name})" for index,name in enumerate(names,1)), ""])
    if not summary["human_completed"]:
        lines.extend(["## 人工基线", "", "待填写 human_selections.json 后生成。", ""])
    lines.extend(["## 人工盲选素材", "",
                  " · ".join(f"[{name.removesuffix('.jpg')}](atlas/{name})" for name in blind), ""])
    (output/"ATLAS_INDEX.md").write_text("\n".join(lines),encoding="utf-8")
    script = Path(__file__).resolve()
    if script != (output/"run_matching.py").resolve():
        shutil.copy2(script,output/"run_matching.py")
    print(json.dumps(summary,ensure_ascii=False))


if __name__ == "__main__":
    main()
