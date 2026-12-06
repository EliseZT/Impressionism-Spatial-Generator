from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


folder = Path("outputs/inhabiting-perception-phase-11")
fonts = Path("C:/Windows/Fonts")
title = ImageFont.truetype(fonts / "georgia.ttf", 42)
label = ImageFont.truetype(fonts / "segoeuib.ttf", 22)
board = Image.new("RGB", (1600, 665), "#f5f5ed")
draw = ImageDraw.Draw(board)
draw.text((26, 19), "Spatial Studio · Atmosphere studies", font=title, fill="#1d2c30")
for index, (name, filename) in enumerate([
    ("Warm haze", "warm-haze.png"),
    ("Blue dusk", "blue-dusk.png"),
]):
    x = 26 + index * 783
    draw.text((x, 87), name, font=label, fill="#3e4d55")
    with Image.open(folder / filename) as scene:
        board.paste(scene.convert("RGB").resize((765, 522), Image.Resampling.LANCZOS), (x, 117))
board.save(folder / "atmosphere-comparison.jpg", quality=92, subsampling=0)
