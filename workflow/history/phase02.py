import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

project = Path("outputs/inhabiting-perception-phase-01")
out = Path("outputs/inhabiting-perception-phase-02")
source = json.loads((project / "prototype_manifest.json").read_text(encoding="utf-8"))
paintings = [row for row in source["impressionist"] if row["split"] == "development"]

# Hand-traced anchors on the source preview, as percentages from the upper left.
# The second region and reference point constrain color segmentation.
annotations = {
    4: ("左侧近岸船体", [(0,78),(14,79),(19,82),(26,84),(22,90),(12,93),(0,94)], (42,59,100,78), (80,69)),
    24: ("前景破浪", [(0,73),(12,68),(23,60),(37,63),(49,53),(59,58),(69,50),(83,45),(100,39),(100,55),(83,61),(73,70),(60,71),(49,78),(32,74),(20,84),(0,87)], (8,3,93,43), (42,15)),
    68: ("右侧高树与相邻小树", [(70,67),(72,50),(74,47),(75,59),(76,34),(78,9),(80,17),(82,8),(84,25),(85,43),(87,16),(89,28),(91,50),(94,61),(98,65),(96,72),(75,73)], (0,74,100,100), (45,92)),
    124: ("左侧宫殿立面", [(0,0),(69,0),(69,49),(64,58),(53,63),(27,59),(0,50)], (0,65,100,100), (74,85)),
    211: ("前景舞者", [(39,38),(44,38),(47,44),(52,50),(48,53),(52,59),(60,66),(55,71),(47,72),(43,81),(46,87),(40,92),(35,91),(38,85),(39,71),(31,70),(28,65),(35,54),(36,46)], (36,12,100,100), (83,70)),
    49: ("右侧深色帆船", [(89,41),(93,40),(96,44),(99,43),(98,55),(96,69),(91,82),(85,86),(79,83),(76,80),(77,73),(82,63),(85,53)], (1,44,77,100), (22,76)),
    72: ("上部睡莲簇", [(46,26),(49,20),(59,18),(66,22),(72,13),(80,15),(90,20),(93,27),(87,33),(77,31),(69,35),(60,31),(52,32)], (0,11,100,75), (24,37)),
    87: ("右侧前景人物", [(78,29),(82,28),(85,33),(85,38),(89,46),(89,53),(93,67),(96,80),(92,88),(77,91),(71,89),(76,76),(77,65),(75,56),(77,46),(76,39)], (2,34,70,100), (23,78)),
    141: ("弧形桥身", [(0,36),(8,26),(21,17),(37,11),(52,9),(65,9),(78,12),(90,18),(100,23),(100,39),(87,31),(73,27),(61,24),(49,24),(36,26),(23,31),(9,43),(0,51)], (0,51,100,100), (45,69)),
    227: ("园路", [(0,100),(12,88),(22,77),(29,66),(39,58),(47,50),(53,48),(60,51),(66,58),(67,67),(79,80),(92,92),(100,100)], (0,2,100,65), (24,41)),
    17: ("前景中央船体", [(47,48),(51,43),(54,45),(59,55),(66,59),(73,71),(70,81),(64,91),(55,88),(45,81),(43,69),(45,57)], (0,0,88,45), (56,22)),
    2: ("右侧海崖与坡地", [(43,100),(57,86),(60,75),(64,60),(72,54),(80,51),(86,52),(89,46),(94,48),(94,36),(100,38),(100,100)], (0,37,69,91), (23,59)),
    231: ("近景建筑群", [(3,82),(9,68),(15,63),(22,51),(33,48),(34,38),(49,34),(58,41),(63,51),(73,54),(75,62),(87,65),(91,86),(87,96),(61,100),(31,100),(13,94)], (0,0,100,65), (21,16)),
    97: ("海面中央细帆与远岸", [(0,49),(12,48),(24,47),(35,51),(49,53),(58,51),(67,48),(73,51),(76,55),(67,60),(56,60),(39,58),(27,58),(13,54),(0,55)], (0,0,100,48), (58,28)),
    235: ("右岸树列与建筑", [(65,45),(71,37),(76,32),(82,29),(87,30),(93,25),(100,25),(100,61),(90,61),(80,56),(70,54)], (5,54,95,100), (48,77)),
    239: ("前景岸边与小屋", [(0,68),(8,66),(15,68),(23,73),(29,79),(41,84),(54,90),(68,94),(79,100),(0,100)], (0,2,100,64), (50,39)),
}

def point(position, size):
    return tuple(round(p * (dimension - 1) / 100) for p, dimension in zip(position, size))

def roi_box(percent, size):
    x0, y0 = point(percent[:2], size)
    x1, y1 = point(percent[2:], size)
    return x0, y0, x1 + 1, y1 + 1

def palette_mask(image, roi, seed):
    crop = image.crop(roi)
    reduced = crop.copy()
    reduced.thumbnail((480, 480))
    softened = reduced.filter(ImageFilter.GaussianBlur(2))
    indexed = softened.quantize(colors=5, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    x = min(indexed.width - 1, (seed[0] - roi[0]) * indexed.width // crop.width)
    y = min(indexed.height - 1, (seed[1] - roi[1]) * indexed.height // crop.height)
    color = indexed.getpixel((x, y))
    binary = np.where(np.asarray(indexed) == color, 255, 0).astype(np.uint8)
    local = Image.fromarray(binary).filter(ImageFilter.MedianFilter(5))
    mask = Image.new("L", image.size)
    mask.paste(local.resize(crop.size, Image.Resampling.NEAREST), roi[:2])
    palette = indexed.getpalette()
    return mask, palette[color * 3:color * 3 + 3]

def contour_mask(image, roi, seed):
    crop = image.crop(roi)
    small = crop.convert("L")
    small.thumbnail((480, 480))
    edges = small.filter(ImageFilter.GaussianBlur(1.2)).filter(ImageFilter.FIND_EDGES)
    edge_pixels = np.asarray(edges, dtype=np.uint8)
    boundary = np.where(edge_pixels >= 20, 255, 0).astype(np.uint8)
    boundary[[0, -1], :] = 255
    boundary[:, [0, -1]] = 255
    barrier = Image.fromarray(boundary).filter(ImageFilter.MaxFilter(3))
    sx = (seed[0] - roi[0]) * small.width // crop.width
    sy = (seed[1] - roi[1]) * small.height // crop.height
    ys, xs = np.where(np.asarray(barrier) == 0)
    nearest = ((xs - sx) ** 2 + (ys - sy) ** 2).argmin()
    used = (int(xs[nearest]), int(ys[nearest]))
    ImageDraw.floodfill(barrier, used, 128)
    region = np.where(np.asarray(barrier) == 128, 255, 0).astype(np.uint8)
    mask = Image.new("L", image.size)
    mask.paste(Image.fromarray(region).resize(crop.size, Image.Resampling.NEAREST), roi[:2])
    return mask, used

def save_fragment(row, image, mask, method, details):
    key = f'{row["id"]}_{method}'
    box = mask.getbbox()
    assert box is not None
    cropped_mask = mask.crop(box)
    fragment = image.crop(box).convert("RGBA")
    fragment.putalpha(cropped_mask)
    paths = {"fragment": f"fragments/{key}.png", "mask": f"masks/{key}.png",
             "crop_mask": f"crop_masks/{key}.png"}
    for path, item in zip(paths.values(), (fragment, mask, cropped_mask)):
        item.save(out / path)
    assert Image.open(out / paths["mask"]).getbbox() == box
    assert Image.open(out / paths["fragment"]).getchannel("A").tobytes() == cropped_mask.tobytes()
    return dict(id=key, painting_id=row["id"], painting_path=row["path"], title=row["title"],
                artist=row["artist"], width=image.width, height=image.height, method=method,
                crop_xyxy=box, **paths, **details)

def place(canvas, picture, x, y, w, h):
    picture = picture.copy()
    picture.thumbnail((w, h), Image.Resampling.LANCZOS)
    position = (x+(w-picture.width)//2, y+(h-picture.height)//2)
    canvas.paste(picture, position, picture.getchannel("A") if picture.mode == "RGBA" else None)

def contact(filename, ids, methods, records):
    width, row_h = 1020, 159
    column = width // (len(methods) + 1)
    page = Image.new("RGB", (width, 48 + row_h * len(ids)), "#eeece7")
    draw = ImageDraw.Draw(page)
    font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 17)
    small = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 13)
    headers = ["原画与裁剪范围"] + [{"semantic": "语义轮廓 · 手工", "palette": "抽象色块 · 调色板",
                                 "contour": "边缘区域 · 试验"}[method] for method in methods]
    colors = {"semantic": "#ffbd43", "palette": "#47ebf2", "contour": "#fa77c5"}
    for j, title in enumerate(headers):
        draw.text((column*j+14, 12), title, fill="#262521", font=font)
    for idx, row in enumerate(ids):
        y = 48 + idx*row_h
        with Image.open(Path(source["root"]) / row["path"]) as handle:
            original = handle.convert("RGB")
        original.thumbnail((column-22, 121), Image.Resampling.LANCZOS)
        annotation = ImageDraw.Draw(original)
        for method in methods:
            rec = records[row["id"], method]
            x0, y0, x1, y1 = rec["crop_xyxy"]
            annotation.rectangle((int(x0*original.width/rec["width"]), int(y0*original.height/rec["height"]),
                                  int((x1-1)*original.width/rec["width"]), int((y1-1)*original.height/rec["height"])),
                                 outline=colors[method], width=2)
        draw.line((0,y,width,y),fill="#d5d1c9")
        place(page, original, 8, y+5, column-16, 121)
        draw.text((12,y+131), row["id"], fill="#262521", font=small)
        for j, method in enumerate(methods, 1):
            rec = records[row["id"], method]
            x = column*j+8
            draw.rectangle((x,y+5,x+column-16,y+125), fill="#d5dbdb")
            with Image.open(out / rec["fragment"]) as handle:
                place(page, handle, x+4, y+7, column-24, 117)
            label = rec.get("subject", rec["id"])
            draw.text((x+3,y+131), label, fill="#262521", font=small)
    page.save(out / filename, quality=92)

for folder in ("fragments", "masks", "crop_masks"):
    (out / folder).mkdir(parents=True, exist_ok=True)
records = {}
trials = {24, 124, 141, 235}
for row in paintings:
    n = int(row["id"].split("_")[-1])
    subject, polygon, percent, anchor = annotations[n]
    with Image.open(Path(source["root"]) / row["path"]) as handle:
        image = handle.convert("RGB")
    vertices = [point(p, image.size) for p in polygon]
    semantic = Image.new("L", image.size)
    ImageDraw.Draw(semantic).polygon(vertices, fill=255)
    records[row["id"], "semantic"] = save_fragment(row, image, semantic, "semantic",
                                                    dict(subject=subject, polygon_xy=vertices))
    roi = roi_box(percent, image.size)
    seed = point(anchor, image.size)
    palette, color = palette_mask(image, roi, seed)
    records[row["id"], "palette"] = save_fragment(row, image, palette, "palette",
                                                  dict(roi_xyxy=roi, seed_xy=seed, palette_rgb=color))
    if n in trials:
        contour, used = contour_mask(image, roi, seed)
        records[row["id"], "contour"] = save_fragment(row, image, contour, "contour",
                                                      dict(roi_xyxy=roi, seed_xy=seed, working_seed_xy=used,
                                                           review_status="trial"))

assert len(paintings) == 16 and len(records) == 36
for index in range(0, len(paintings), 4):
    contact(f"review-{index//4+1}.jpg", paintings[index:index+4], ["semantic", "palette"], records)
contact("contour-comparison.jpg", [row for row in paintings if int(row["id"].split("_")[-1]) in trials],
        ["semantic", "palette", "contour"], records)
manifest = {
    "painting_root": source["root"],
    "coordinates": "Original image pixels, top-left origin; xyxy uses exclusive right and bottom",
    "mask_values": {"background": 0, "retained": 255},
    "status": "proposed",
    "fragments": list(records.values()),
}
(out / "fragment_manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
                                             encoding="utf-8")
print(f"{len(paintings)} paintings; {len(records)} fragments")
