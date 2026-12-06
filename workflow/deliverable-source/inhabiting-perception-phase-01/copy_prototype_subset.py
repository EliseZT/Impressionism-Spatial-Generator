"""Copy the Phase 01 review set to the local dataset directory."""

import argparse
import filecmp
import json
from pathlib import Path
import shutil


def copy_checked(source, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists():
        if not filecmp.cmp(source, destination, shallow=False):
            raise FileExistsError(f"Existing copy differs: {destination}")
        return
    temporary = destination.with_suffix(destination.suffix + ".part")
    shutil.copy2(source, temporary)
    if not filecmp.cmp(source, temporary, shallow=False):
        raise IOError(f"Verification failed: {temporary}")
    temporary.rename(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Verify input paths without writing.")
    args = parser.parse_args()
    package = Path(__file__).resolve().parent
    manifest = json.loads((package / "prototype_manifest.json").read_text(encoding="utf-8"))
    source_root = Path(manifest["root"])
    destination = source_root / "inhabiting-perception-phase-01"
    pairs = []
    for key in ("impressionist", "abstract", "audio"):
        for row in manifest[key]:
            if key == "impressionist":
                fields = [("path", f'impressionist/{row["split"]}')]
            elif key == "abstract":
                fields = [("path", "abstract")]
            else:
                fields = [("original_path", "audio/originals"), ("preview_path", "audio/previews")]
            for field, folder in fields:
                relative = Path(row[field])
                local_path = Path(folder) / relative.name
                pairs.append((source_root / relative, destination / local_path))
                row[f"source_{field}"] = row[field]
                row[field] = local_path.as_posix()
    media_count = len(pairs)
    for name in (
        "README.md", "EXPERIMENT_LOG.md", "prototype_manifest.json", "dataset_inventory.json",
        "development-contact.jpg", "held_out-contact.jpg", "abstract-contact.jpg",
    ):
        pairs.append((package / name, destination / name))
    size = sum(source.stat().st_size for source, _ in pairs)
    print(f"{media_count} media files; {size / 1024**2:.1f} MiB; {destination}")
    if args.check:
        return
    for source, target in pairs:
        copy_checked(source, target)
    manifest["source_root"] = str(source_root)
    manifest["root"] = str(destination)
    manifest_path = destination / "prototype_manifest_local.json"
    content = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
    if manifest_path.exists() and manifest_path.read_text(encoding="utf-8") != content:
        raise FileExistsError(f"Existing manifest differs: {manifest_path}")
    if not manifest_path.exists():
        temporary = manifest_path.with_suffix(".json.part")
        temporary.write_text(content, encoding="utf-8")
        temporary.rename(manifest_path)
    print("Copies verified byte for byte.")


if __name__ == "__main__":
    main()
