import argparse
from collections import Counter
import json
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(r"D:\桌面\skills\workflow demo")
IMP = ROOT / "impressionist paintings dataset"
ABS = ROOT / "abstract_dataset"
LIB = IMP / "fragment_library"
REVIEW = Path("outputs/inhabiting-perception-phase-03")
LONG_SIDE = 384

DEFINITIONS = {
    "lightness_p10": "CIELAB L* 归一到 0–1 后的第 10 百分位。",
    "lightness_p50": "CIELAB L* 归一到 0–1 后的中位数。",
    "lightness_p90": "CIELAB L* 归一到 0–1 后的第 90 百分位。",
    "lightness_contrast": "L*/100 的第 90 与第 10 百分位之差。",
    "saturation_median": "HSV 饱和度的中位数，范围 0–1。",
    "saturation_p90": "HSV 饱和度的第 90 百分位。",
    "achromatic_share": "HSV 饱和度 < 0.15 的有效像素占比。",
    **{f"hue_{i}": f"饱和度 ≥ 0.15 且色相在 [{i*45}, {(i+1)*45}) 度的像素占有效像素比例。"
       for i in range(8)},
    "edge_share": "有效内区中，平滑 L* 的 Sobel 梯度幅值 ≥ 0.018 的比例。",
    "edge_grid_sd": "4×4 网格局部边缘比例的标准差。仅计算有效内区至少覆盖 25% 且不少于 24 像素的格子。",
    "edge_grid_entropy": "各有效格边缘计数所占比例的 Shannon 熵，除以有效格数的自然对数。",
    "density_lr_delta": "有效内区右半与左半边缘比例之差。",
    "density_tb_delta": "有效内区下半与上半边缘比例之差。",
    "tensor_coherence": "边缘位置的结构张量一致性均值，(λ₁−λ₂)/(λ₁+λ₂)。",
    **{f"direction_{i}": f"折叠至 [0°,180°) 的轮廓切向中，[{i*22.5:g}°, {(i+1)*22.5:g}°) 区间的加权比例。"
       for i in range(8)},
    "contour_length_p75": "长度 ≥ 12 像素的 Canny 轮廓中，第 75 百分位的跨点弧长除以 384。",
    "long_contour_share": "轮廓总弧长中，长度 ≥ 48 像素的轮廓所占比例。",
    "turn_median_deg": "合格 Canny 轮廓沿弧长每 4 像素采样，相邻走向夹角的中位数，单位度。",
    "turn_gentle_share": "轮廓采样点中，夹角在 [12°, 45°) 的比例。",
    "turn_sharp_share": "轮廓采样点中，夹角在 [45°, 150°) 的比例。",
    "texture_fine": "L* 减去 σ=1.2 的平滑结果，取有效内区的均方根。",
    "texture_coarse": "σ=1.2 与 σ=3.5 平滑后的 L* 之差，取有效内区的均方根。",
    "quiet_share": "有效内区中局部边缘密度 < 0.055 且局部细纹强度 < 0.012 的比例，是低活动代理。",
    "quiet_largest_share": "最大八连通低活动区占有效内区的比例。",
    "repeat_x": "密度图沿横向移 12、24、48 像素，在有效重叠区算 Pearson 相关。取可算位移的最大值。",
    "repeat_y": "同 repeat_x，方向为纵向。",
}


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def save_json(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(".json.part")
    partial.write_text(json.dumps(content, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
                       encoding="utf-8")
    partial.replace(path)


def inputs():
    split = load_json(LIB / "split.json")
    records = load_json(LIB / "fragments.json")["fragments"]
    assert not set(split["dev"]) & set(split["holdout"])
    first = load_json(Path("outputs/inhabiting-perception-phase-01/prototype_manifest.json"))
    for rec in records:
        if rec["painting_id"] in split["dev"]:
            yield "impressionist", rec
    for rec in first["abstract"]:
        yield "abstract", rec


def read_image(domain, rec):
    if domain == "abstract":
        with Image.open(ROOT / rec["path"]) as original:
            rgb = np.asarray(original.convert("RGB"))
        return rgb, np.ones(rgb.shape[:2], bool), dict(
            id=rec["id"], painting_id=rec["id"], title=rec["title"], artist=rec["artist"],
            input_path=Path(rec["path"]).relative_to(ABS.name).as_posix(),
            visual_group=rec["visual_feature"], crop_xyxy=[0, 0, rgb.shape[1], rgb.shape[0]])
    with Image.open(LIB / rec["fragment_file"]) as fragment:
        rgba = np.asarray(fragment.convert("RGBA"))
    with Image.open(LIB / rec["mask_file"]) as image:
        assert image.size == tuple(rec["image_size_wh"]), rec["fragment_id"]
        mask = np.asarray(image.crop(tuple(rec["crop_box_xyxy"])).convert("L")) >= 128
    alpha = rgba[..., 3] >= 128
    assert mask.shape == alpha.shape and np.any(mask & alpha), rec["fragment_id"]
    return rgba[..., :3], mask & alpha, dict(
        id=rec["fragment_id"], painting_id=rec["painting_id"], title=rec["title"],
        artist=rec["artist"], input_path="fragment_library/"+rec["fragment_file"],
        mask_path="fragment_library/"+rec["mask_file"], crop_xyxy=rec["crop_box_xyxy"],
        source=rec["source"], kind=rec["kind"], label=rec["label"],
        alpha_mask_disagreement=int(np.count_nonzero(alpha ^ mask)))


def resize(rgb, valid):
    coords = cv.boundingRect(valid.astype("uint8"))
    x, y, w, h = coords
    rgb = rgb[y:y+h, x:x+w].astype("float32") / 255
    weight = valid[y:y+h, x:x+w].astype("float32")
    scale = LONG_SIDE / max(w, h)
    size = (max(1, round(w*scale)), max(1, round(h*scale)))
    method = cv.INTER_AREA if scale < 1 else cv.INTER_LINEAR
    mixed = cv.resize(weight, size, interpolation=method)
    rgb = cv.resize(rgb * weight[..., None], size, interpolation=method)
    np.divide(rgb, np.maximum(mixed[..., None], 1e-6), out=rgb)
    return rgb.clip(0, 1), mixed >= 0.5, scale


def smooth(values, mask, sigma):
    weight = mask.astype("float32")
    numerator = cv.GaussianBlur(values*weight, (0, 0), sigma)
    denominator = cv.GaussianBlur(weight, (0, 0), sigma)
    return numerator / np.maximum(denominator, 1e-6)


def contours(gray, inner):
    edges = cv.Canny(np.rint(gray.clip(0, 1)*255).astype("uint8"), 24, 55, L2gradient=True)
    outlines, _ = cv.findContours(edges * inner, cv.RETR_LIST, cv.CHAIN_APPROX_NONE)
    lengths, turns, paths = [], [], []
    for outline in outlines:
        points = outline.reshape(-1, 2).astype("float32")
        steps = np.linalg.norm(np.diff(points, axis=0), axis=1)
        distances = np.r_[0, steps.cumsum()]
        length = distances[-1]
        if length < 12:
            continue
        t = np.arange(0, length, 4)
        sampled = np.stack([np.interp(t, distances, axis) for axis in points.T], axis=-1)
        segment = np.diff(sampled, axis=0)
        angles = np.arctan2(segment[:, 1], segment[:, 0])
        delta = np.degrees(np.abs((np.diff(angles)+np.pi) % (2*np.pi)-np.pi))
        turns.extend(delta[delta < 150])
        lengths.append(length)
        paths.append(outline)
    return np.asarray(lengths), np.asarray(turns), paths


def repetition(density, valid, axis):
    correlations = []
    density = np.swapaxes(density, axis, 0)
    valid = np.swapaxes(valid, axis, 0)
    for lag in (12, 24, 48):
        if lag >= density.shape[0]:
            continue
        paired = valid[lag:] & valid[:-lag]
        if paired.sum() < 64:
            continue
        a, b = density[lag:][paired], density[:-lag][paired]
        if a.std() > 1e-6 and b.std() > 1e-6:
            correlations.append(float(np.corrcoef(a,b)[0,1]))
    return max(correlations) if correlations else None


def palette(rgb, mask):
    pixels = np.rint(rgb[mask] * 255).astype("uint8")
    pix = Image.fromarray(pixels[None, ...]).quantize(colors=5, dither=Image.Dither.NONE)
    table = pix.getpalette()
    return [{"rgb": table[index*3:index*3+3], "share": count/len(pixels)}
            for count, index in sorted(pix.getcolors(), reverse=True)]


def measure(domain, record):
    return measure_pixels(*read_image(domain, record))


def measure_pixels(rgb, valid, metadata):
    rgb, valid, ratio = resize(rgb, valid)
    assert valid.any(), metadata["id"]
    border = cv.getStructuringElement(cv.MORPH_ELLIPSE, (9, 9))
    inner = cv.erode(valid.astype("uint8"), border, borderType=cv.BORDER_CONSTANT, borderValue=0).astype(bool)
    if inner.sum() < 64:
        inner[:] = False
    height, width = inner.shape
    lab = cv.cvtColor(rgb, cv.COLOR_RGB2Lab)
    hsv = cv.cvtColor(rgb, cv.COLOR_RGB2HSV)
    light = lab[..., 0]/100
    fine = smooth(light, valid, 1.2)
    coarse = smooth(light, valid, 3.5)
    gx = cv.Sobel(fine, cv.CV_32F, 1, 0, scale=1/8)
    gy = cv.Sobel(fine, cv.CV_32F, 0, 1, scale=1/8)
    magnitude = np.hypot(gx, gy)
    edge = (magnitude >= .018) & inner
    xx, yy, xy = [smooth(field, inner, 2) for field in (gx*gx, gy*gy, gx*gy)]
    coherence = np.hypot(xx-yy, 2*xy)/np.maximum(xx+yy, 1e-9)
    direction = (np.degrees(.5*np.arctan2(2*xy, xx-yy))+90) % 180
    weights = (coherence*magnitude)[edge]
    hist = np.histogram(direction[edge], bins=np.linspace(0, 180, 9), weights=weights)[0]
    density = smooth(edge.astype("float32"), inner, 7)
    quiet = (density < .055) & (smooth(np.abs(light-fine), inner, 7) < .012) & inner
    _, _, stats, _ = cv.connectedComponentsWithStats(quiet.astype("uint8"), connectivity=8)
    counts, cells = [], []
    for y in np.array_split(np.arange(height), 4):
        for x in np.array_split(np.arange(width), 4):
            indexes = np.ix_(y, x)
            n = inner[indexes].sum()
            if n >= max(24, len(y)*len(x)*.25):
                counts.append(edge[indexes].sum())
                cells.append(counts[-1]/n)
    p = np.asarray(counts)
    if p.sum() and len(p) > 1:
        positive = p[p > 0]/p.sum()
        entropy = -np.sum(positive*np.log(positive))/np.log(len(p))
    else:
        entropy = None
    lengths, turns, paths = contours(fine, inner)
    sat = hsv[..., 1][valid]
    hue = hsv[..., 0][valid]
    light_q = np.quantile(light[valid], [.1, .5, .9])
    l10, l50, l90 = light_q
    hue_hist = np.histogram(hue[sat >= .15], bins=np.linspace(0, 360, 9))[0] / len(sat)

    def share(values, support):
        return values[support].mean() if support.any() else None

    def delta(axis):
        a, b = np.array_split(edge, 2, axis)
        va, vb = np.array_split(inner, 2, axis)
        return b[vb].mean()-a[va].mean() if va.any() and vb.any() else None

    features = dict(lightness_p10=l10, lightness_p50=l50, lightness_p90=l90,
                    lightness_contrast=l90-l10, saturation_median=np.median(sat),
                    saturation_p90=np.quantile(sat,.9), achromatic_share=(sat<.15).mean())
    features.update({f"hue_{i}": item for i, item in enumerate(hue_hist)})
    features.update(edge_share=share(edge, inner), edge_grid_sd=np.std(cells) if len(cells)>1 else None,
                    edge_grid_entropy=entropy, density_lr_delta=delta(1), density_tb_delta=delta(0),
                    tensor_coherence=share(coherence,edge))
    features.update({f"direction_{i}": item/hist.sum() if hist.sum()>0 else None
                     for i, item in enumerate(hist)})
    features.update(
        contour_length_p75=np.quantile(lengths,.75)/LONG_SIDE if lengths.size else None,
        long_contour_share=lengths[lengths>=48].sum()/lengths.sum() if lengths.size else None,
        turn_median_deg=np.median(turns) if turns.size else None,
        turn_gentle_share=((turns>=12)&(turns<45)).mean() if turns.size else None,
        turn_sharp_share=(turns>=45).mean() if turns.size else None,
        texture_fine=np.sqrt(share((light-fine)**2, inner)) if inner.any() else None,
        texture_coarse=np.sqrt(share((fine-coarse)**2, inner)) if inner.any() else None,
        quiet_share=share(quiet, inner),
        quiet_largest_share=max(stats[1:, cv.CC_STAT_AREA], default=0)/inner.sum() if inner.any() else None,
        repeat_x=repetition(density, inner, 1), repeat_y=repetition(density, inner, 0))
    assert features.keys() == DEFINITIONS.keys()
    metadata.update(scale=ratio, coverage=float(valid.mean()), analysis_pixels=int(valid.sum()),
                    interior_pixels=int(inner.sum()), palette=palette(rgb,valid),
                    mask_geometry={"tight_box_fill":float(valid.mean()), "width_over_height":width/height},
                    features={key: float(value) if value is not None else None for key, value in features.items()})
    return metadata, (rgb, valid, edge, direction, coherence, density, quiet, paths)


def render(title, rows, path):
    font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 14)
    bold = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", 17)
    labels = ("Input + palette", "Sobel edges", "Direction", "Contours", "Edge density", "Low activity")
    canvas = Image.new("RGB", (1122, 66+145*len(rows)), "#f4f3ef")
    draw = ImageDraw.Draw(canvas)
    draw.text((12, 7), title, fill="#1c2430", font=bold)
    for column, label in enumerate(labels):
        draw.text((12+185*column, 39), label, fill="#1c2430", font=font)
    for row, (metadata, maps) in enumerate(rows):
        rgb, valid, edge, direction, coherence, density, quiet, paths = maps
        base = np.rint(rgb*255).astype("uint8")
        base[~valid] = (208, 215, 218)
        edge_map = np.repeat(np.where(valid, np.where(edge, 238, 36), 183)[..., None], 3, axis=2)
        hsv = np.stack([direction*2, np.full_like(direction,.84), np.clip(coherence,.28,1)], axis=-1)
        directions = np.rint(cv.cvtColor(hsv.astype("float32"), cv.COLOR_HSV2RGB)*255).astype("uint8")
        orientations = (base*.38).astype("uint8")
        orientations[edge] = directions[edge]
        orientations[~valid] = (208,215,218)
        outlines = (base*.55).astype("uint8")
        cv.drawContours(outlines, paths, -1, (255, 195, 66), 1)
        outlines[~valid] = (208,215,218)
        heat = cv.applyColorMap(np.rint(np.clip(density/.42,0,1)*255).astype("uint8"), cv.COLORMAP_VIRIDIS)[...,::-1].copy()
        heat[~valid] = (208,215,218)
        quiet_rgb = (base*.53).astype("uint8")
        quiet_rgb[quiet] = (86,221,190)
        quiet_rgb[~valid] = (208,215,218)
        y = 66+145*row
        draw.line((12,y,1110,y), fill="#cbcdd0")
        for column, array in enumerate((base, edge_map, orientations, outlines, heat, quiet_rgb)):
            image = Image.fromarray(array.astype("uint8"))
            image.thumbnail((171,105), Image.Resampling.LANCZOS)
            canvas.paste(image,(12+185*column+(171-image.width)//2,y+4+(105-image.height)//2))
        start = 12
        for swatch in metadata["palette"]:
            count = round(170*swatch["share"])
            draw.rectangle((start,y+112,start+count,y+120),fill=tuple(swatch["rgb"]))
            start += count
        draw.text((12,y+122), metadata["id"], fill="#1c2430", font=font)
    path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(path, quality=94)


def render_gabor(rows, path):
    font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 14)
    canvas = Image.new("RGB", (756, 36+131*len(rows)), "#f4f3ef")
    draw = ImageDraw.Draw(canvas)
    for column, label in enumerate(("Input", "Sobel density", "Gabor λ=6 px", "Gabor λ=18 px")):
        draw.text((10+188*column,9), label, fill="#1c2430", font=font)
    for index, (row, maps) in enumerate(rows):
        rgb, valid, _, _, _, density, _, _ = maps
        light = cv.cvtColor(rgb, cv.COLOR_RGB2Lab)[...,0]/100
        base = np.rint(rgb*255).astype("uint8")
        base[~valid] = (208,215,218)
        maps_to_draw = [base]
        for wavelength in (None, 6, 18):
            if wavelength is None:
                response, support, limit = density, valid, .42
            else:
                sigma = wavelength/2
                size = 2*int(np.ceil(2*sigma))+1
                support = cv.erode(valid.astype("uint8"),np.ones((size,size),"uint8"),
                                   borderType=cv.BORDER_CONSTANT,borderValue=0).astype(bool)
                responses = []
                for theta in np.arange(4)*np.pi/4:
                    pair = []
                    for phase in (0,np.pi/2):
                        kernel = cv.getGaborKernel((size,size),sigma,theta,wavelength,1,phase,ktype=cv.CV_32F)
                        kernel -= kernel.mean()
                        kernel /= np.abs(kernel).sum()
                        pair.append(cv.filter2D(light,-1,kernel))
                    responses.append(np.hypot(*pair))
                response, limit = np.max(responses,axis=0), .08
            colored = cv.applyColorMap(np.rint(np.clip(response/limit,0,1)*255).astype("uint8"),
                                       cv.COLORMAP_VIRIDIS)[...,::-1].copy()
            colored[~support] = (208,215,218)
            maps_to_draw.append(colored)
        y = 36+131*index
        for column,array in enumerate(maps_to_draw):
            image = Image.fromarray(array)
            image.thumbnail((172,104))
            canvas.paste(image,(10+188*column+(172-image.width)//2,y+(104-image.height)//2))
        draw.text((10,y+106),row["id"],fill="#1c2430",font=font)
    canvas.save(path,quality=94)


def normalize(groups):
    parameters = {}
    for key in DEFINITIONS:
        weighted = []
        for rows in groups.values():
            present = [row for row in rows if row["features"][key] is not None]
            by_painting = Counter(row["painting_id"] for row in present)
            weighted.extend((row["features"][key], .5/len(by_painting)/by_painting[row["painting_id"]])
                            for row in present)
        values, weights = np.asarray(sorted(weighted), dtype="float64").T
        q1, median, q3 = np.interp([.25,.5,.75], (np.cumsum(weights)-weights/2)/weights.sum(), values)
        spread = q3-q1
        method = "weighted_IQR"
        if spread <= 1e-9:
            spread = np.sqrt(np.average((values-np.average(values,weights=weights))**2,weights=weights))
            method = "weighted_SD"
        if spread <= 1e-9:
            spread, method = 1.0, "constant_scale_1"
        parameters[key] = dict(center=float(median), scale=float(spread), method=method)
    return parameters


def export(groups, metadata, reviews):
    parameters = normalize(groups)
    fields = list(DEFINITIONS)
    shared = dict(fields=fields, parameters=parameters, algorithm="(value - weighted_median) / scale",
                  weights="equal domain, equal artwork inside domain, equal measured rows within artwork",
                  fit_counts={name:len(rows) for name,rows in groups.items()}, missing="null in JSON; NaN in NPZ")
    for domain, folder in (("impressionist",IMP),("abstract",ABS)):
        target = folder / "phase03_features"
        rows = groups[domain]
        vectors = [[((row["features"][key]-parameters[key]["center"])/parameters[key]["scale"])
                    if row["features"][key] is not None else None for key in fields] for row in rows]
        ids = [row["id"] for row in rows]
        save_json(target/"features_raw.json", dict(rows=rows))
        save_json(target/"vectors_normalized.json", dict(fields=fields, ids=ids, vectors=vectors))
        save_json(target/"normalization.json", shared)
        save_json(target/"feature_definitions.json", dict(parameters=metadata, fields=DEFINITIONS))
        path = target/"vectors_normalized.part.npz"
        np.savez_compressed(path, ids=np.array(ids), fields=np.array(fields), vectors=np.array(vectors,dtype=float))
        path.replace(target/"vectors_normalized.npz")
        if reviews:
            render(f"{domain.capitalize()}  /  Representative features", reviews[domain], target/"feature_review.jpg")
        with np.load(target/"vectors_normalized.npz", allow_pickle=False) as check:
            assert check["vectors"].shape == (len(ids),len(fields))
            assert check["ids"].tolist() == ids
            assert not np.isinf(check["vectors"]).any()
    return shared


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--pilot", action="store_true")
    args = parser.parse_args()
    source = list(inputs())
    selected = {
        "impressionist": ["painting_141_sem_001","painting_024_sem_001","painting_072_abs_001","painting_097_abs_002"],
        "abstract": ["abstract_162","abstract_007","abstract_080","abstract_239"],
    }
    groups = {key: [] for key in selected}
    reviews = {key: [] for key in selected}
    for domain, record in source:
        key = record["fragment_id"] if domain=="impressionist" else record["id"]
        representative = key in selected[domain]
        if args.pilot and not representative:
            continue
        metadata, maps = measure(domain, record)
        groups[domain].append(metadata)
        if representative:
            reviews[domain].append((metadata,maps))
    left, right = ([next(row for row in reviews[domain] if row[0]["id"]==key)
                    for key in selected[domain]] for domain in selected)
    pairs = [item for pair in zip(left,right) for item in pair]
    path = Path("work/pilot03.jpg") if args.pilot else REVIEW/"representative-features.jpg"
    render("Phase 03  /  Fragment and abstract artwork pairs", pairs, path)
    for domain, rows in groups.items():
        print(domain, len(rows), "rows")
    if args.pilot:
        for item in pairs:
            row = item[0]
            print(row["id"], {k:row["features"][k] for k in
                 ("edge_share","tensor_coherence","turn_median_deg","quiet_share")})
        return
    assert len({row["id"] for rows in groups.values() for row in rows}) == len(source)
    for domain, folder in (("impressionist", IMP), ("abstract", ABS)):
        target = folder / "phase03_features"
        target.mkdir(parents=True, exist_ok=True)
        render_gabor(reviews[domain], target/"gabor-pilot.jpg")
    export(groups, dict(
        long_side=LONG_SIDE, resize="tight crop, aspect-preserving, mask-weighted",
        input_mask="intersection of crop alpha and original recorded mask, both >= 128",
        pixel_convention="x right, y down; horizontal is 0 degrees",
        color="sRGB to OpenCV float CIELAB and HSV; five median-cut swatches for review only",
        smoothing="masked Gaussian sigma 1.2 and 3.5 pixels",
        interior="elliptical 9 x 9 erosion; spatial metrics unavailable if fewer than 64 pixels",
        edge="Sobel 3 x 3 scale 1/8; threshold 0.018",
        tensor="sigma 2 on Sobel products, directions weighted by magnitude times coherence",
        contour="Canny 24/55 on smoothed L* scaled 0–255; RETR_LIST, CHAIN_APPROX_NONE; open traversal; excludes turns >= 150°",
        density="masked Gaussian sigma 7 for local edge density and local mean fine texture",
        frames="Full abstract work files retained; no automatic trimming applied",
        warnings="Contours can trace both sides of an edge. Low activity also includes atmosphere. Rhythm is a proxy.",
        mask_geometry="Fragment crop fill and aspect ratio are descriptive only; not in vectors.",
    ), reviews)
    report = {
        "features": len(DEFINITIONS),
        "split": load_json(LIB/"split.json"),
        "counts": {domain:len(rows) for domain,rows in groups.items()},
        "kinds": Counter(row.get("kind") for row in groups["impressionist"]),
        "alpha_mask_disagreements": sum(row["alpha_mask_disagreement"]>0 for row in groups["impressionist"]),
        "missing": {domain:{key:sum(row["features"][key] is None for row in rows) for key in DEFINITIONS}
                    for domain,rows in groups.items()},
        "representatives": [row[0] for row in pairs],
    }
    save_json(REVIEW/"review-summary.json", report)


if __name__ == "__main__":
    main()
