"""Audit prototype audio, extract Librosa features and run official ImageBind."""

import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import shutil
import sys
from types import ModuleType

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(r"D:\桌面\skills\workflow demo")
OUTPUT = ROOT / "inhabiting-perception-phase-05"
AUDIO = ROOT / "Landscape_Audio_Dataset/nature_100_work"
MODEL = ROOT / "ImageBind"
IMAGES = ROOT / "impressionist paintings dataset"
SR = 16000
CLIP_SAMPLES = 2 * SR
TAGS = {
    "ocean": {"sea", "ocean", "wave", "beach", "coast", "coastline", "shore", "boat", "sailboat", "cliff", "harbor"},
    "stream": {"stream", "river", "creek", "bridge", "water reflection", "waterfall"},
    "wetland": {"pond", "marsh", "wetland", "reed", "lake", "water lily", "water lilies", "lily pad"},
    "vegetation": {"tree", "tree line", "forest", "foliage", "branch", "leaf", "garden", "bush"},
    "birds": {"bird", "birds", "garden", "tree", "forest", "nest"},
    "insects": {"insect", "insects", "grass", "flower", "meadow", "garden"},
    "wind": {"wind", "cloud", "sky", "grass", "tree line", "hill", "cliff"},
    "rain": {"rain", "cloud", "storm", "puddle", "water reflection"},
    "thunder": {"thunder", "storm", "lightning"},
    "open_land": {"meadow", "field", "hill", "path", "road", "haystack", "grass", "landscape"},
}


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def write(path, value):
    temp = path.with_suffix(".json.part")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)+"\n", encoding="utf-8")
    temp.replace(path)


def npz(path, **arrays):
    staging = path.with_suffix(".part.npz")
    np.savez_compressed(staging, **arrays)
    staging.replace(path)


def hashfile(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def feature_arrays(y, librosa):
    win, hop = 512, 160
    magnitude = np.abs(librosa.stft(y, n_fft=win, hop_length=hop))
    rms = librosa.feature.rms(S=magnitude, frame_length=win)[0]
    centroid = librosa.feature.spectral_centroid(S=magnitude, sr=SR)[0]
    bandwidth = librosa.feature.spectral_bandwidth(S=magnitude, sr=SR)[0]
    rolloff = librosa.feature.spectral_rolloff(S=magnitude, sr=SR, roll_percent=.85)[0]
    flatness = librosa.feature.spectral_flatness(S=magnitude)[0]
    zcr = librosa.feature.zero_crossing_rate(y, frame_length=win, hop_length=hop)[0]
    mel = librosa.feature.melspectrogram(S=magnitude**2, sr=SR, n_fft=win, n_mels=40)
    if not hasattr(librosa.feature, "mfcc"):
        raise RuntimeError("Librosa MFCC extraction is unavailable")
    mfcc = librosa.feature.mfcc(S=librosa.power_to_db(mel), n_mfcc=13)
    log_mel = np.log1p(100*mel)
    flux = np.maximum(0, np.diff(log_mel, axis=1)).mean(axis=0)
    return {
        "rms": rms, "spectral_centroid_hz": centroid, "spectral_bandwidth_hz": bandwidth,
        "spectral_rolloff_85_hz": rolloff, "spectral_flatness": flatness,
        "zero_crossing_rate": zcr, "positive_log_mel_flux": flux,
        **{f"mfcc_{i+1:02d}": values for i,values in enumerate(mfcc)},
    }


def summarize(y, librosa):
    return {name: {"mean":float(values.mean()), "sd":float(values.std()),
                   "median":float(np.median(values))}
            for name, values in feature_arrays(y,librosa).items()}


def preprocess():
    import librosa
    import soundfile as sf
    from scipy.signal import resample_poly
    from math import gcd

    with (AUDIO/"review_voice_clean.csv").open(encoding="utf-8-sig",newline="") as stream:
        registry = list(csv.DictReader(stream))
    indexed = {row["id"]:row for row in registry}
    assert len(indexed) == len(registry)
    chosen = read(ROOT/"inhabiting-perception-phase-01/prototype_manifest.json")["audio"]
    chosen_ids = {row["id"] for row in chosen}
    assert len(chosen_ids) == len(chosen) == 40
    audit = []
    for row in registry:
        source = AUDIO / row["original_file"]
        preview = AUDIO / row["preview_file"]
        status = "excluded" if row["status"]=="reject" else "active"
        assert row["status"] in ("","reject")
        audit.append(dict(audio_id=row["id"],category=row["category"],status=status,
                          selected=row["id"] in chosen_ids,original_exists=source.is_file(),
                          preview_exists=preview.is_file(), quality_flag=bool(row["quality_flags"])))
    assert all(row["original_exists"] and row["preview_exists"] for row in audit)
    measurements, samples, segment_ids = [], [], []
    for index, candidate in enumerate(chosen,1):
        row = indexed[candidate["id"]]
        assert not row["status"] and not row["quality_flags"]
        path = AUDIO/row["original_file"]
        preview = AUDIO/row["preview_file"]
        if hashfile(path) != row["original_sha256"] or hashfile(preview) != row["preview_sha256"]:
            raise ValueError(f"Recorded checksum mismatch for {row['id']}")
        signal, source_rate = sf.read(path, dtype="float32", always_2d=True)
        if not np.isfinite(signal).all():
            raise ValueError(f"Invalid samples in {path}")
        divisor = gcd(SR,source_rate)
        y = resample_poly(signal.mean(axis=1), SR//divisor, source_rate//divisor)
        assert len(y) >= CLIP_SAMPLES
        starts = np.rint(np.linspace(0,len(y)-CLIP_SAMPLES,3)).astype(int)
        segments = []
        for i, begin in enumerate(starts,1):
            clip = y[begin:begin+CLIP_SAMPLES]
            identity = f'{row["id"]}_clip_{i:02d}'
            samples.append(clip.astype("float32"))
            segment_ids.append(identity)
            segments.append(dict(segment_id=identity,start_seconds=float(begin/SR),
                                 stop_seconds=float((begin+CLIP_SAMPLES)/SR),
                                 features=summarize(clip,librosa)))
        measurements.append(dict(
            audio_id=row["id"], category=row["category"], title_english=row["category"].replace("_"," ").title(),
            source_url=row["source_url"], original_title=row["title"], author=row["author"],
            license=row["license"], license_url=row["license_url"],
            original_path=path.relative_to(ROOT).as_posix(), preview_path=preview.relative_to(ROOT).as_posix(),
            original_sha256=row["original_sha256"], preview_sha256=row["preview_sha256"],
            original_duration_seconds=len(signal)/source_rate, original_sample_rate_hz=source_rate,
            original_channels=signal.shape[1], original_peak_dbfs=float(20*np.log10(max(1e-12,np.abs(signal).max()))),
            original_near_full_scale_fraction=float((np.abs(signal)>=.999).mean()),
            features=summarize(y,librosa), segments=segments))
        if index % 5 == 0:
            print(f"Librosa: {index}/{len(chosen)} recordings",flush=True)
    write(OUTPUT/"audio_inventory.json",dict(
        counts=Counter(row["status"] for row in audit), selected=len(chosen),
        selected_categories=Counter(row["category"] for row in measurements), rows=audit))
    write(OUTPUT/"librosa_features.json", dict(
        librosa_version=librosa.__version__, sample_rate_hz=SR, frame_length=512, hop_length=160,
        preprocessing="SoundFile decode; channel mean; polyphase resample; original amplitude retained",
        segments="Three 2-second windows: beginning, middle and end",
        methods={"rms":"RMS of Hann-window STFT frames (512 samples)",
                 "spectral_centroid_hz":"Magnitude-weighted mean frequency",
                 "spectral_bandwidth_hz":"Magnitude-weighted second central moment, expressed as standard deviation",
                 "spectral_rolloff_85_hz":"Frequency below which 85 percent of the magnitude lies",
                 "spectral_flatness":"Geometric mean divided by arithmetic mean of power spectrum",
                 "zero_crossing_rate":"Fraction of sign changes per frame",
                 "positive_log_mel_flux":"Mean positive change of log(1 + 100 * power Mel) across bands",
                 "mfcc_01_to_13":"First 13 MFCCs from a 40-band power Mel representation"},
        recordings=measurements))
    npz(OUTPUT/"preprocessed_segments.npz", segment_ids=np.array(segment_ids),
        sample_rate_hz=np.array(SR), waveforms=np.array(samples))


def fragments():
    data = read(IMAGES/"phase03_features/features_raw.json")["rows"]
    split = read(IMAGES/"fragment_library/split.json")
    assert all(row["painting_id"] in split["dev"] for row in data)
    assert len({row["id"] for row in data}) == len(data)
    return data


def semantic_baseline(images, audio):
    output = []
    for row in images:
        label = row["label"].strip().lower()
        # Compare vocabulary only, with no title-based or acoustic inference.
        related = {kind: int(label in keywords) for kind,keywords in TAGS.items()}
        matches = [a for a in audio if related[a["category"]]]
        output.append(dict(fragment_id=row["id"], label=label,
                           covered=bool(matches),
                           recommendations=[dict(audio_id=a["audio_id"], category=a["category"], score=1)
                                            for a in sorted(matches,key=lambda item:item["audio_id"])[:5]]))
    write(OUTPUT/"semantic_tag_baseline.json", dict(
        method="Exact English fragment tag/category lookup; no embedding similarity.",
        source="Recorded fragment label; automatic labels may be inaccurate.",
        tie_break="Recording ID ascending; no arbitrary zero-score recommendations.",
        categories={key:sorted(value) for key,value in TAGS.items()},
        covered=sum(row["covered"] for row in output), rows=output))


def imagebind(images, audio, limit=None):
    sys.path[:0] = [str(MODEL/"deps"),str(MODEL/"ImageBind-main")]
    import torch
    from torch.nn.functional import normalize, pad
    from torchvision.transforms import functional as vision
    # Load Meta's model modules without importing the optional video/audio loaders.
    package = ModuleType("imagebind")
    package.__path__ = [str(MODEL/"ImageBind-main/imagebind")]
    sys.modules.setdefault("imagebind",package)
    from imagebind.models.imagebind_model import ModalityType, imagebind_huge

    checkpoint = MODEL/"imagebind_huge.pth"
    if not checkpoint.exists() or checkpoint.stat().st_size != 4803584173:
        raise FileNotFoundError("The official 4,803,584,173-byte ImageBind checkpoint is not available.")
    torch.set_num_threads(8)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    # Fbank itself has no torchaudio dependency. The unused MFCC helper does.
    kaldi_path = MODEL/"kaldi_v2_10.py"
    kaldi = {"__name__":"imagebind_kaldi_fbank"}
    exec(compile(kaldi_path.read_text(encoding="utf-8").replace("import torchaudio\n",""), str(kaldi_path), "exec"),kaldi)
    print(f"Loading official ImageBind weights on {device}",flush=True)
    state = torch.load(checkpoint,map_location="cpu",weights_only=True,mmap=True)
    model = imagebind_huge(pretrained=False).eval()
    model.load_state_dict(state,strict=True,assign=True)
    del state
    model.to(device)

    select = images[:limit] if limit else images
    image_embeddings, audio_embeddings, clip_embeddings = [], [], []
    audio_ids = [row["audio_id"] for row in audio]
    means = (0.48145466,0.4578275,0.40821073)
    stds = (0.26862954,0.26130258,0.27577711)
    with np.load(OUTPUT/"preprocessed_segments.npz",allow_pickle=False) as source:
        waves = source["waveforms"]
        clip_ids = source["segment_ids"].tolist()
    mean_matte = tuple(round(t*255) for t in means)

    def image_tensor(row):
        with Image.open(IMAGES/row["input_path"]) as file:
            rgba = file.convert("RGBA")
        rgba = rgba.crop(rgba.getchannel("A").getbbox())
        background = Image.new("RGBA",rgba.size,mean_matte+(255,))
        background.alpha_composite(rgba)
        square = ImageOps.pad(background.convert("RGB"),(224,224),Image.Resampling.BICUBIC,color=mean_matte)
        return vision.normalize(vision.to_tensor(square),means,stds)

    def audio_tensor(wave):
        waveform = torch.from_numpy(wave.copy()).unsqueeze(0)
        fbank = kaldi["fbank"](waveform-waveform.mean(), htk_compat=True,sample_frequency=SR,
                              use_energy=False,window_type="hanning",num_mel_bins=128,
                              dither=0.,frame_length=25,frame_shift=10).T
        return ((pad(fbank,(0,204-fbank.shape[-1]))+4.268)/9.138).unsqueeze(0)

    with torch.inference_mode():
        for start in range(0,len(waves),6):
            batch = torch.stack([audio_tensor(wave) for wave in waves[start:start+6]]).to(device)
            embedding = model({ModalityType.AUDIO:batch})[ModalityType.AUDIO].float().cpu()
            clip_embeddings.append(normalize(embedding,dim=-1).numpy())
            if (start//6)%5==0:
                print(f"ImageBind audio: {min(start+6,len(waves))}/{len(waves)} clips",flush=True)
        clip_matrix = np.concatenate(clip_embeddings)
        audio_matrix = normalize(torch.from_numpy(clip_matrix.reshape(len(audio),3,-1).mean(axis=1)),
                                 dim=-1).numpy()
        for start in range(0,len(select),2):
            batch = torch.stack([image_tensor(row) for row in select[start:start+2]]).to(device)
            embedding = model({ModalityType.VISION:batch})[ModalityType.VISION].float().cpu()
            image_embeddings.append(normalize(embedding,dim=-1).numpy())
            if start%16==0 or start+2>=len(select):
                print(f"ImageBind images: {min(start+2,len(select))}/{len(select)}",flush=True)
    image_matrix = np.concatenate(image_embeddings)
    similarities = np.clip(image_matrix @ audio_matrix.T,-1,1)
    segment_scores = np.clip(image_matrix @ clip_matrix.T,-1,1)
    assert similarities.shape == (len(select),len(audio_ids)) and np.isfinite(similarities).all()
    assert np.isfinite(segment_scores).all() and image_matrix.shape[1] == audio_matrix.shape[1] == 1024
    if limit:
        print(f"Pilot cosine score range: {similarities.min():.4f} to {similarities.max():.4f}",flush=True)
        return
    ids = [row["id"] for row in select]
    npz(OUTPUT/"imagebind_similarity.npz",fragment_ids=np.array(ids),audio_ids=np.array(audio_ids),
        segment_ids=np.array(clip_ids), recording_cosine=similarities, segment_cosine=segment_scores,
        image_embeddings=image_matrix,audio_embeddings=audio_matrix,segment_embeddings=clip_matrix)
    rows = []
    for index,row in enumerate(select):
        ranked = sorted(range(len(audio)),key=lambda j:(-float(similarities[index,j]),audio_ids[j]))[:5]
        picks = []
        for position, j in enumerate(ranked,1):
            local = int(segment_scores[index,j*3:j*3+3].argmax())
            segment = audio[j]["segments"][local]
            picks.append(dict(rank=position,audio_id=audio_ids[j],category=audio[j]["category"],
                              cosine_similarity=float(similarities[index,j]),
                              best_segment_id=segment["segment_id"],
                              segment_start_seconds=segment["start_seconds"],
                              segment_stop_seconds=segment["stop_seconds"],
                              best_segment_cosine=float(segment_scores[index,j*3+local]),
                              source_url=audio[j]["source_url"], preview_path=audio[j]["preview_path"],
                              original_path=audio[j]["original_path"]))
        rows.append(dict(fragment_id=ids[index],painting_id=row["painting_id"],label=row["label"],
                         recommendations=picks))
    write(OUTPUT/"imagebind_recommendations.json",dict(
        method="Meta pretrained ImageBind Huge, L2-normalized embedding cosine similarity",
        checkpoint_url="https://dl.fbaipublicfiles.com/imagebind/imagebind_huge.pth",
        checkpoint_sha256=hashfile(checkpoint),device=device,torch_version=str(torch.__version__),
        audio_aggregation="Mean of three unit clip embeddings, then L2 normalize",
        image_preprocessing="Tight alpha box, neutral CLIP-mean matte, square letterbox, CLIP normalization",
        audio_preprocessing="16 kHz mono; three 2-second windows; Kaldi 128-bin log Mel; 204 frames",
        rows=rows))


def make_review(images, audio):
    audio_by_id = {row["audio_id"]:row for row in audio}
    image_by_id = {row["id"]:row for row in images}
    recommendations = read(OUTPUT/"imagebind_recommendations.json")["rows"]
    by_painting = {}
    for row in recommendations:
        by_painting.setdefault(row["painting_id"],row)
    demo = list(by_painting.values())[::2]
    font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf",17)
    bold = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf",22)
    canvas = Image.new("RGB",(1060,64+122*len(demo)), "#f2efe9")
    draw = ImageDraw.Draw(canvas)
    draw.text((16,10),"ImageBind image–audio retrieval",font=bold,fill="#233342")
    draw.text((16,37),"Top five by recording cosine. The offset locates the best measured two-second clip.",font=font,fill="#233342")
    for i,row in enumerate(demo):
        y = 65+122*i
        draw.line((16,y,1043,y),fill="#ccc4b7")
        with Image.open(IMAGES/image_by_id[row["fragment_id"]]["input_path"]) as image:
            picture=image.convert("RGBA")
            picture.thumbnail((196,85))
        canvas.paste(picture,(16,y+7),picture)
        draw.text((16,y+95),row["fragment_id"],font=font,fill="#233342")
        for j,hit in enumerate(row["recommendations"]):
            x=225+164*j
            metadata=audio_by_id[hit["audio_id"]]
            draw.text((x,y+12),metadata["title_english"],font=font,fill="#233342")
            draw.text((x,y+39),hit["audio_id"],font=font,fill="#233342")
            draw.text((x,y+65),f'{hit["cosine_similarity"]:.3f} | {hit["segment_start_seconds"]:.1f}s',font=font,fill="#233342")
    canvas.save(OUTPUT/"imagebind_review.jpg",quality=94)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode",choices=("preprocess","match","all"),default="all")
    parser.add_argument("--pilot",type=int)
    args=parser.parse_args()
    OUTPUT.mkdir(parents=True,exist_ok=True)
    script=Path(__file__).resolve()
    if script!=(OUTPUT/"run_audio_matching.py").resolve():
        shutil.copy2(script,OUTPUT/"run_audio_matching.py")
    if args.mode in ("preprocess","all"):
        preprocess()
    images=fragments()
    audio=read(OUTPUT/"librosa_features.json")["recordings"]
    semantic_baseline(images,audio)
    if args.mode in ("match","all"):
        imagebind(images,audio,args.pilot)
        if not args.pilot:
            make_review(images,audio)


if __name__=="__main__":
    main()
