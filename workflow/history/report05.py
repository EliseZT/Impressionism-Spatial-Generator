"""Verify and summarize actual Phase 05 outputs."""

from collections import Counter
from pathlib import Path
import shutil

import numpy as np

from phase05 import MODEL, OUTPUT, read, write


def main():
    inventory = read(OUTPUT/"audio_inventory.json")
    recordings = read(OUTPUT/"librosa_features.json")["recordings"]
    recommendations = read(OUTPUT/"imagebind_recommendations.json")
    baseline = read(OUTPUT/"semantic_tag_baseline.json")
    clips = {}
    audio = {}
    for recording in recordings:
        audio[recording["audio_id"]] = recording
        for segment in recording["segments"]:
            clips[segment["segment_id"]] = segment
    rows = recommendations["rows"]
    assert len(rows) == 159 and len(audio) == 40 and len(clips) == 120
    with np.load(OUTPUT/"imagebind_similarity.npz",allow_pickle=False) as data:
        scores = data["recording_cosine"]
        segments = data["segment_cosine"]
        ids = data["audio_ids"].tolist()
        segment_ids = data["segment_ids"].tolist()
        assert scores.shape == (159,40) and segments.shape == (159,120)
        assert np.isfinite(scores).all() and np.isfinite(segments).all()
        assert data["fragment_ids"].tolist() == [row["fragment_id"] for row in rows]
        assert np.allclose(scores, data["image_embeddings"]@data["audio_embeddings"].T,atol=1e-6)
        assert np.allclose(segments, data["image_embeddings"]@data["segment_embeddings"].T,atol=1e-6)
        for name in ("image_embeddings","audio_embeddings","segment_embeddings"):
            assert np.allclose(np.linalg.norm(data[name],axis=1),1,atol=1e-6)
        for index,row in enumerate(rows):
            expected = sorted(range(len(ids)),key=lambda j:(-float(scores[index,j]),ids[j]))[:5]
            assert len(row["recommendations"]) == 5
            for column,rec in zip(expected,row["recommendations"],strict=True):
                assert rec["audio_id"] == ids[column] and rec["cosine_similarity"] == float(scores[index,column])
                best = column*3+int(segments[index,column*3:column*3+3].argmax())
                assert rec["best_segment_id"] == segment_ids[best]
                assert rec["best_segment_id"] in clips
                assert rec["best_segment_cosine"] == float(segments[index,best])
    top = [row["recommendations"][0] for row in rows]
    frequency = Counter(row["category"] for row in top)
    top_recordings = Counter(row["audio_id"] for row in top)
    summaries = {row["fragment_id"]:row for row in baseline["rows"] if row["covered"]}
    baseline_overlap = sum(
        any(hit["audio_id"] in {p["audio_id"] for p in summaries[row["fragment_id"]]["recommendations"]}
            for hit in row["recommendations"])
        for row in rows if row["fragment_id"] in summaries
    )
    statistics = dict(
        model="Meta pretrained ImageBind Huge",
        fragments=len(rows), recordings=len(audio), segments=len(clips), embedding_dimensions=1024,
        recording_comparisons=int(scores.size), segment_comparisons=int(segments.size),
        cosine_min=float(scores.min()), cosine_max=float(scores.max()),
        top_one_cosine_median=float(np.median([row["cosine_similarity"] for row in top])),
        top_one_categories=frequency, top_one_recordings=top_recordings,
        semantic_tag_coverage=len(summaries), both_methods_share_a_recommendation=baseline_overlap,
        checkpoint_sha256=recommendations["checkpoint_sha256"],
    )
    write(OUTPUT/"summary.json",statistics)
    workspace = Path("outputs/inhabiting-perception-phase-05")
    workspace.mkdir(parents=True,exist_ok=True)
    demo = []
    for identity in ("painting_141_sem_001","painting_097_abs_002","painting_124_abs_004"):
        row = next((row for row in rows if row["fragment_id"]==identity),None)
        if row:
            hit = row["recommendations"][0]
            demo.append(f'| `{identity}` | {hit["category"].replace("_"," ")} | `{hit["audio_id"]}` | '
                        f'{hit["cosine_similarity"]:.3f} | {hit["segment_start_seconds"]:.1f} |')
    example_table = "\n".join(demo)
    mode_categories = ", ".join(f"{item.replace('_',' ')} ({count})" for item,count in frequency.most_common(4))
    doc = f"""# Phase 05 · Image–audio retrieval

**ImageBind ran successfully on {recommendations['device'].upper()}. No fallback was used for the model scores.**

The audio audit located {inventory['counts']['active']} active and {inventory['counts']['excluded']} excluded recordings, each with an original and preview file. The run used the Phase 01 subset of **40 active recordings**, four per category. Source and preview SHA-256 hashes matched their recorded values for all 40. The original audio and fragment files were read in place.

## Audio preparation and descriptors

SoundFile decoded the original WAV or FLAC. Channels were averaged and resampled to mono 16 kHz using polyphase resampling. Original amplitude was retained. Librosa computed RMS, spectral centroid, bandwidth, 85% roll-off, flatness, zero crossing rate, positive Mel flux and 13 MFCCs over the full resampled recordings. The same descriptors were computed on three two-second windows per recording, spaced at the beginning, middle and end. The analysis frame is 512 samples with a 160-sample hop. The feature file contains the mean, standard deviation and median for each descriptor.

## Matching

The official ImageBind Huge checkpoint was loaded with strict parameter validation. The alpha-bounded fragments were composited over a neutral matte and letterboxed to 224×224 to retain their aspect ratios. Audio windows use the Kaldi 128-bin log-Mel implementation from TorchAudio 2.10 and ImageBind's 204-frame normalization. The Windows runner uses SoundFile and SciPy for decoding and resampling.

ImageBind generated 1,024-dimensional embeddings for {len(rows)} development fragments and 120 audio windows. Three unit clip vectors were averaged and renormalized per recording. The final results contain **{scores.size:,} recording similarities** and **{segments.size:,} diagnostic clip similarities**. All are cosine similarities between actual embeddings. They are not probabilities. For each of the five unique recordings per fragment, the strongest sampled window and its time offset in the original are included. The original file may be longer than its MP3 preview.

| Fragment | First-ranked category | Recording | Cosine | Original offset (s) |
| --- | --- | --- | ---: | ---: |
{example_table}

The median first-ranked cosine was **{statistics['top_one_cosine_median']:.3f}**. The most frequent first-ranked categories were {mode_categories}. The exact-tag baseline covered {len(summaries)} fragments, and {baseline_overlap} of those shared at least one recommended recording with ImageBind. This is descriptive overlap, not a listening-quality evaluation. Source fragment labels were inherited and can be inaccurate. Only three windows were embedded per recording, so other events in the original may be missed. The run did not perform a new speech review or a human listening evaluation.

## Files

Full results are in `{OUTPUT}`.

| File | Contents |
| --- | --- |
| `audio_inventory.json` | Active/excluded inventory, selected IDs and file checks |
| `librosa_features.json` | Recording and segment descriptors, source metadata and provenance |
| `preprocessed_segments.npz` | Three 16 kHz mono signals per recording and their IDs |
| `imagebind_similarity.npz` | Embeddings and full recording and segment cosine matrices, with row and column IDs |
| `imagebind_recommendations.json` | Top five per fragment with source paths, clip offsets and cosine values |
| `imagebind_review.jpg` | Representative results with fragment thumbnails |
| `semantic_tag_baseline.json` | Separate exact-tag comparison, including uncovered fragments |
| `summary.json` | Run counts, score range and recommendation frequencies |
| `run_audio_matching.py` | Reproduction script for feature extraction and ImageBind matching |

Exported descriptions and field names are English. Original source titles and contributor names are preserved as attribution. Official weights and dependencies are in `{MODEL}`. The checkpoint SHA-256 is `{recommendations['checkpoint_sha256']}`.

[Meta ImageBind](https://github.com/facebookresearch/ImageBind) · [TorchAudio Kaldi preprocessing](https://github.com/pytorch/audio/blob/v2.10.0/src/torchaudio/compliance/kaldi.py)
"""
    for folder in (OUTPUT,workspace):
        (folder/"README.md").write_text(doc,encoding="utf-8")
    for name in ("imagebind_review.jpg","summary.json"):
        shutil.copy2(OUTPUT/name,workspace/name)
    print(statistics)


if __name__=="__main__":
    main()
