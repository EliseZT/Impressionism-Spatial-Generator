"""Install the Studio web data from an extracted OneDrive dataset folder."""
import argparse
import json
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent
REQUIRED = (
    "impressionist paintings dataset/fragment_library/fragments.json",
    "abstract_dataset/phase03_features/features_raw.json",
    "abstract_dataset/phase03_features/vectors_normalized.json",
    "abstract_dataset/phase03_features/normalization.json",
    "inhabiting-perception-phase-04/matching_config.json",
    "studio-runtime/data/asset-attribution.json",
)
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("datasets", type=Path, help="Path to the extracted Public_Candidate folder")
parser.add_argument("--review-overlay", type=Path, help="Optional local copy of Hold_For_Review")
parser.add_argument("--storage", type=Path, help="Install the reviewed project snapshot in a separate local folder")
args = parser.parse_args()
if args.storage and not args.review_overlay:
    parser.error("--storage requires --review-overlay")
sources = args.datasets.resolve()
missing = [name for name in REQUIRED if not (sources / name).is_file()]
if missing:
    parser.error("Missing dataset files under " + str(sources) + ":\n" + "\n".join(missing))

studio = ROOT / "studio"
overlays = [sources]
if args.review_overlay:
    review = args.review_overlay.resolve()
    if not (review / "studio-runtime").is_dir():
        parser.error("Invalid review overlay: " + str(review))
    if not (review / "studio-storage/studio.sqlite3").is_file():
        parser.error("Missing project snapshot under " + str(review))
    overlays.append(review)

for folder in overlays:
    for name in ("data", "media"):
        incoming = folder / "studio-runtime" / name
        if incoming.is_dir():
            shutil.copytree(incoming, studio / "dist" / name, dirs_exist_ok=True)
    storage = folder / "studio-storage"
    if folder != sources and storage.is_dir():
        target = args.storage.resolve() if args.storage else studio / "studio-data"
        if target.exists() and any(target.iterdir()):
            print(f"Existing project storage retained at {target}. Use --storage with a new folder to load the snapshot separately.")
        else:
            shutil.copytree(storage, target, dirs_exist_ok=True)
            print(f"Historical project snapshot installed at {target}.")

(studio / "Dataset Root.txt").write_text(str(sources) + "\n", encoding="utf-8")
credits = json.loads((studio / "dist/data/asset-attribution.json").read_text(encoding="utf-8-sig"))
missing = [row["asset"] for row in credits if not (studio / "dist" / row["asset"]).is_file()]
if missing:
    parser.error(f"{len(missing)} attributed previews are missing. First missing preview: {missing[0]}")
print("Studio files installed. Run python studio/start-studio.py")
if args.storage:
    print(f'To open the separate history, add --storage "{args.storage.resolve()}"')

