from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
out=Path('outputs/inhabiting-perception-phase-06')
cards=[('lattice','Beam lattice'),('fins','Fin array'),('plates','Stepped plates'),('ribbon','Curved ribbon'),('vault','Vaulted canopy'),('field','Column field'),('hybrid','Hybrid assembly')]
canvas=Image.new('RGB',(1300,555),'#f4f5f0')
draw=ImageDraw.Draw(canvas)
font=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',18)
title=ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf',27)
draw.text((18,12),'Seven parametric generators',fill='#20332c',font=title)
draw.text((18,47),'Axonometric views with the same source study and control settings',fill='#52615e',font=font)
for i,(key,name) in enumerate(cards):
    with Image.open(f'work/phase06-{key}.png') as handle:
        image=handle.crop((int(handle.width*.13),45,int(handle.width*.87),handle.height-46))
    image.thumbnail((307,205),Image.Resampling.LANCZOS)
    x=18+(i%4)*321
    y=86+(i//4)*230
    draw.rectangle((x,y,x+309,y+214),fill='#ffffff',outline='#d9ded9')
    canvas.paste(image,(x+1,y+1))
    draw.text((x+10,y+184),name,fill='#20332c',font=font)
canvas.save(out/'generator-comparison.jpg',quality=94)

