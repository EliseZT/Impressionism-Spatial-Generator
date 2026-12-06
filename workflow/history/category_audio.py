"""Rerank Phase 05 ImageBind scores using the user's fragment folders."""

from collections import Counter
import filecmp
import json
from pathlib import Path
import shutil

import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(r"D:\桌面\skills\workflow demo")
PAINTINGS = ROOT / "impressionist paintings dataset"
CLASSIFIED = PAINTINGS / "fragment_library/by_category"
PHASE = ROOT / "inhabiting-perception-phase-05"
OUTPUT = PHASE / "category_based_matching"
REVIEW = Path("outputs/inhabiting-perception-phase-05-category-matching")
RULES = {
    "abstract_region": (["wind", "open_land"], "Neutral outdoor ambience for fragments without a literal subject."),
    "boat": (["ocean", "stream", "wind"], "Water and wind associated with boats in coastal or inland settings."),
    "haystack": (["open_land", "insects", "wind"], "Open fields, insects and wind around an agricultural subject."),
    "human_figure": (["open_land", "birds"], "Outdoor background for figures. The pool contains natural recordings."),
    "shadow": (["wind", "vegetation"], "Indirect environmental ambience for an ambiguous visual cue."),
    "sky_cloud": (["wind", "rain", "thunder"], "Weather sounds linked to sky and cloud forms."),
    "structure": (["open_land", "wind"], "Outdoor ambience around built forms. The pool contains natural recordings."),
    "tree": (["vegetation", "birds", "wind"], "Foliage, birds and wind associated with individual trees."),
    "treeline": (["vegetation", "birds", "wind", "insects"], "Broader woodland ambience for groups of trees."),
    "water": (["stream", "ocean", "wetland"], "Flowing freshwater, coastal water or wetland ambience."),
}


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, content):
    staging = path.with_suffix(".json.part")
    staging.write_text(json.dumps(content, ensure_ascii=False, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    staging.replace(path)


def review_sheet(rows):
    font_path = "C:/Windows/Fonts/segoeui.ttf"
    body = ImageFont.truetype(font_path, 15)
    heading = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", 22)
    small = ImageFont.truetype(font_path, 13)
    canvas = Image.new("RGB", (1150, 68 + 115*len(RULES)), "#f4f1ed")
    draw = ImageDraw.Draw(canvas)
    draw.text((14, 10), "Category-based image–audio matching", font=heading, fill="#20323c")
    draw.text((14, 39), "One fragment per folder · Five sounds ranked by ImageBind within the allowed categories",
              font=body, fill="#20323c")
    for index, (category, (allowed, _)) in enumerate(sorted(RULES.items())):
        row = next(row for row in rows if row["fragment_category"] == category)
        y = 68 + index*115
        draw.line((14, y, 1134, y),fill="#c8c7c2")
        with Image.open(PAINTINGS/row["classified_image"]) as handle:
            fragment = handle.convert("RGBA")
        fragment.thumbnail((147,73),Image.Resampling.LANCZOS)
        canvas.paste(fragment,(14,y+7),fragment)
        draw.text((14,y+83),row["fragment_id"],font=small,fill="#20323c")
        draw.text((173,y+9),category.replace("_"," ").title(),font=body,fill="#20323c")
        draw.text((173,y+31)," / ".join(name.replace("_"," ") for name in allowed),font=small,fill="#465963")
        for rank, item in enumerate(row["recommendations"]):
            x = 173 + rank*191
            draw.text((x,y+57),f'{rank+1}. {item["audio_category"].replace("_"," ").title()}',font=body,fill="#20323c")
            draw.text((x,y+82),f'{item["audio_id"]} · {item["cosine_similarity"]:.3f}',font=small,fill="#465963")
    canvas.save(OUTPUT/"category_review.jpg", quality=94)


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    recordings = {row["audio_id"]:row for row in read(PHASE/"librosa_features.json")["recordings"]}
    features = {row["id"]:row for row in read(PAINTINGS/"phase03_features/features_raw.json")["rows"]}
    original = {row["fragment_id"]:row["recommendations"][0]
                for row in read(PHASE/"imagebind_recommendations.json")["rows"]}
    folders = {path.name for path in CLASSIFIED.iterdir() if path.is_dir()}
    if folders != set(RULES):
        raise ValueError(f"Unexpected category folders: {sorted(folders ^ set(RULES))}")
    with np.load(PHASE/"imagebind_similarity.npz",allow_pickle=False) as bundle:
        fragment_ids = bundle["fragment_ids"].tolist()
        audio_ids = bundle["audio_ids"].tolist()
        recording_scores = bundle["recording_cosine"]
        clip_ids = bundle["segment_ids"].tolist()
        clip_scores = bundle["segment_cosine"]
    image_indexes = {identity:index for index,identity in enumerate(fragment_ids)}
    clip_indexes = {identity:index for index,identity in enumerate(clip_ids)}
    rows = []
    for image in sorted(CLASSIFIED.glob("*/*.png")):
        identity, category = image.stem, image.parent.name
        meta = features[identity]
        if not filecmp.cmp(image,PAINTINGS/meta["input_path"],shallow=False):
            raise ValueError(f"ImageBind scores do not belong to the classified image {identity}")
        allowed, rationale = RULES[category]
        i = image_indexes[identity]
        eligible = [j for j,audio_id in enumerate(audio_ids) if recordings[audio_id]["category"] in allowed]
        if len(eligible) < 5:
            raise ValueError(f"Not enough in-category recordings for {category}")
        picks = []
        for rank,j in enumerate(sorted(eligible,key=lambda j:(-float(recording_scores[i,j]),audio_ids[j]))[:5],1):
            audio = recordings[audio_ids[j]]
            best = max(audio["segments"],key=lambda row:float(clip_scores[i,clip_indexes[row["segment_id"]]]))
            picks.append(dict(rank=rank,audio_id=audio_ids[j],audio_category=audio["category"],
                              cosine_similarity=float(recording_scores[i,j]),best_segment_id=best["segment_id"],
                              best_segment_cosine=float(clip_scores[i,clip_indexes[best["segment_id"]]]),
                              segment_start_seconds=best["start_seconds"],segment_stop_seconds=best["stop_seconds"],
                              original_path=audio["original_path"],preview_path=audio["preview_path"],
                              source_url=audio["source_url"]))
        assert len({pick["audio_id"] for pick in picks}) == 5
        rows.append(dict(fragment_id=identity,painting_id=meta["painting_id"],fragment_category=category,
                         classified_image=image.relative_to(PAINTINGS).as_posix(),allowed_audio_categories=allowed,
                         mapping_rationale=rationale,candidate_recordings=len(eligible),
                         unconstrained_top_audio_id=original[identity]["audio_id"],
                         unconstrained_top_audio_category=original[identity]["category"],
                         recommendations=picks))
    assert len(rows) == len(fragment_ids) and {row["fragment_id"] for row in rows} == set(fragment_ids)
    categories = {}
    for category,(allowed,rationale) in sorted(RULES.items()):
        group = [row for row in rows if row["fragment_category"]==category]
        categories[category] = dict(fragment_count=len(group),allowed_audio_categories=allowed,rationale=rationale,
                                    top_rank_audio_categories=Counter(row["recommendations"][0]["audio_category"] for row in group))
    changed = sum(row["recommendations"][0]["audio_id"] != row["unconstrained_top_audio_id"] for row in rows)
    summary = dict(fragments=len(rows),folder_categories=len(categories),recommendations=len(rows)*5,
                   first_rank_changed=changed,categories=categories)
    write(OUTPUT/"category_rules.json", {key:dict(allowed_audio_categories=allowed,rationale=rationale)
                                        for key,(allowed,rationale) in RULES.items()})
    write(OUTPUT/"category_recommendations.json", dict(
        method="Folder-category filter followed by descending measured ImageBind cosine similarity",
        modality_scores="Reused from the verified Phase 05 ImageBind matrix for byte-identical fragments",
        summary=summary, rows=rows))
    write(OUTPUT/"category_summary.json",summary)
    review_sheet(rows)
    table = "\n".join(f'| {key} | {value["fragment_count"]} | {", ".join(value["allowed_audio_categories"])} |'
                      for key,value in categories.items())
    report = f"""# Phase 05 revision · Category-based sound matching

The category folders are the source of truth for visual classification. All 159 files correspond one-to-one and match the original ImageBind inputs byte for byte. Each fragment gets five distinct recommendations. The category mapping restricts the pool first, then the original measured ImageBind recording cosine determines rank within that pool. Ties are broken by recording ID. Source audio categories come from the existing reviewed inventory.

| Fragment folder | Fragments | Allowed sound categories |
| --- | ---: | --- |
{table}

This changed the first-ranked recording for **{changed} of {len(rows)} fragments** compared with unrestricted ImageBind. Abstract regions and shadows use an explicit ambient assignment because the folders leave the depicted scene unspecified. Human figures use outdoor ambience because the audio pool consists of natural recordings. The mapping is a design choice. Scores and clip offsets are measured outputs.

The complete English revision is in `{OUTPUT}`. `category_recommendations.json` contains the five ranked recordings per fragment, their timings, and the previous top result for comparison. `category_rules.json` records the category assignments. `category_review.jpg` shows a representative fragment from each folder. The unrestricted Phase 05 results remain available in the parent directory.
"""
    REVIEW.mkdir(parents=True,exist_ok=True)
    for folder in (OUTPUT,REVIEW):
        (folder/"README.md").write_text(report,encoding="utf-8")
    for filename in ("category_review.jpg","category_summary.json"):
        shutil.copy2(OUTPUT/filename, REVIEW/filename)
    current = Path(__file__).resolve()
    if current != (OUTPUT/"run_category_matching.py").resolve():
        shutil.copy2(current,OUTPUT/"run_category_matching.py")
    print(summary)


if __name__ == "__main__":
    main()
