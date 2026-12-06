"""Build a lightweight, searchable artwork library from the supplied Met/NGA folder."""
from __future__ import annotations

import argparse
import csv
import json
import re
from pathlib import Path

from PIL import Image, ImageOps


CATEGORY_RULES = {
    "人物": r"\b(woman|women|man|men|girl|girls|boy|boys|people|person|figure|figures|dancer|dancers|nude|child|children|couple|family|portrait)\b",
    "花卉": r"\b(flower|flowers|bouquet|chrysanthemum|chrysanthemums|rose|roses|lilies|lily|blossom|blossoms|petal|petals)\b",
    "水景": r"\b(sea|seaside|seacoast|coast|coastal|beach|water|river|lake|bay|ocean|harbor|harbour|boat|boats|sail|sailing|wave|waves|shore|shoreline|cliff|cliffs)\b",
    "植物": r"\b(tree|trees|garden|meadow|field|fields|grass|grassy|plant|plants|vine|vines|leaf|leaves|wood|woods|forest|orchard|landscape|hill|hills|mountain|mountains)\b",
    "建筑": r"\b(building|buildings|house|houses|cottage|cottages|church|churches|street|streets|village|town|city|farm|farmhouse|bridge|bridges|roof|roofs|architecture|room|rooms|studio)\b",
    "动物": r"\b(animal|animals|cow|cows|horse|horses|dog|dogs|cat|cats|bird|birds|ibis|sheep|goat|goats)\b",
    "静物": r"\b(still life|peach|peaches|grape|grapes|fruit|fruits|vase|vases|basket|bowl|table|flowers and|arrangement)\b",
    "天空": r"\b(sky|cloud|clouds|cloudy|sunset|sunrise|sunlight|sunshine|dusk|dawn)\b",
}


def categorize(text: str) -> list[str]:
    value = text.casefold()
    categories = [name for name, pattern in CATEGORY_RULES.items() if re.search(pattern, value)]
    if not categories:
        categories = ["风景"]
    elif "植物" in categories and any(word in value for word in ("landscape", "meadow", "hill", "mountain")):
        categories.append("风景")
    return categories


def add_csv_rows(source: Path, filename: str, institution: str, image_dir: Path, target_dir: Path, records: list[dict]) -> None:
    institution_slug = "met" if institution == "The Met" else "nga"
    with (source / filename).open("r", encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            image_name = Path(row.get("filename", "")).name
            image_path = image_dir / image_name
            if not image_path.is_file():
                continue
            ident = f"{institution_slug}-{Path(image_name).stem}"
            output = target_dir / f"{ident}.webp"
            if not output.exists() or output.stat().st_mtime < image_path.stat().st_mtime:
                with Image.open(image_path) as opened:
                    image = ImageOps.exif_transpose(opened).convert("RGB")
                    image.thumbnail((1400, 1400), Image.Resampling.LANCZOS)
                    image.save(output, "WEBP", quality=86, method=5)
            description = row.get("description") or row.get("content") or ""
            tags = row.get("tags") or ""
            title = row.get("title") or Path(image_name).stem
            artist = row.get("author") or ""
            categories = categorize(" ".join((title, tags, description)))
            records.append({
                "id": ident,
                "title": title,
                "artist": artist,
                "institution": institution,
                "source": row.get("source") or "",
                "image": f"/app/static/artworks/{output.name}",
                "categories": categories,
                "tags": tags,
                "description": description,
                "date": row.get("date") or row.get("date_begin") or row.get("begin_year") or "",
                "medium": row.get("medium") or "",
                "license": row.get("license") or f"{institution} Open Access",
                "search": " ".join((title, artist, institution, tags, description, " ".join(categories))).casefold(),
            })


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", nargs="?", default=r"LOCAL_HOME\Desktop\Met_Impressionist_NonPortraits")
    parser.add_argument("--output", default="static/artworks")
    args = parser.parse_args()
    source = Path(args.source)
    images = source / "images"
    target = Path(args.output)
    target.mkdir(parents=True, exist_ok=True)
    records: list[dict] = []
    add_csv_rows(source, "met_impressionist_non_portraits.csv", "The Met", images, target, records)
    add_csv_rows(source, "nga_impressionist_non_portraits.csv", "National Gallery of Art", images, target, records)
    records.sort(key=lambda record: (record["institution"], record["title"]))
    manifest = target.parent / "artwork_manifest.json"
    manifest.write_text(json.dumps(records, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Prepared {len(records)} works; manifest: {manifest.resolve()}")


if __name__ == "__main__":
    main()
