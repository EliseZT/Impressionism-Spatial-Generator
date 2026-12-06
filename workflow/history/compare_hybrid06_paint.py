from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


folder = Path("outputs/inhabiting-perception-phase-06")
panels = [
    ("Neutral", "neutral-preview.png"),
    ("Collage colours", "collage-colours-preview.png"),
    ("Collage colours + brushwork · 80%", "collage-brushwork-preview.png"),
]
fonts = Path("C:/Windows/Fonts")
title = ImageFont.truetype(fonts / "georgia.ttf", 39)
label = ImageFont.truetype(fonts / "segoeuib.ttf", 21)
caption = ImageFont.truetype(fonts / "segoeui.ttf", 19)
sheet = Image.new("RGB", (1590, 722), "#f4f6ef")
draw = ImageDraw.Draw(sheet)
draw.text((25, 18), "Spatial Grammar Lab · Collage surfaces", font=title, fill="#182f29")
draw.text((26, 70), "Same geometry, camera and lighting in all three views", font=caption, fill="#425f55")

for index, (heading, filename) in enumerate(panels):
    x = 25 + index * 520
    with Image.open(folder / filename) as png:
        view = png.convert("RGB")
    draw.text((x, 112), heading, font=label, fill="#213e35")
    sheet.paste(view.resize((500, 337), Image.Resampling.LANCZOS), (x, 148))
    detail = view.crop((411, 239, 663, 335)).resize((500, 190), Image.Resampling.LANCZOS)
    sheet.paste(detail, (x, 504))

sheet.save(folder / "collage-material-comparison.jpg", quality=93, subsampling=0)
