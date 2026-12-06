from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import numpy as np
base=Path('outputs/inhabiting-perception-phase-07-materials')
out=Path('outputs/inhabiting-perception-phase-07-chromatic-brushwork')
paths=[base/'03-palette-and-brushwork.png',out/'04-chromatic-brushwork.png']
full=[Image.open(path).convert('RGB') for path in paths]
page=Image.new('RGB',(1300,854),'#f3f4ef')
draw=ImageDraw.Draw(page)
regular=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',17)
heading=ImageFont.truetype('C:/Windows/Fonts/segoeuib.ttf',29)
dark='#21332e'
draw.text((16,13),'Brushwork color · Phase 07 hybrid composition',font=heading,fill=dark)
for i,(frame,label) in enumerate(zip(full,['Original brushwork','Enhanced chromatic brushwork'])):
    x=17+642*i
    draw.text((x,63),label,font=regular,fill=dark)
    overview=frame.crop((0,184,1620,1088))
    overview.thumbnail((624,350),Image.Resampling.LANCZOS)
    page.paste(overview,(x,91))
    detail=frame.crop((810,480,1305,825)).resize((624,435),Image.Resampling.LANCZOS)
    page.paste(detail,(x,415))
page.save(out/'brushwork-comparison.jpg',quality=95)
a,b=(np.asarray(frame).astype('int16') for frame in full)
assert a.shape==b.shape==(1215,1620,3)
delta=b-a
assert np.count_nonzero(delta)
print('Changed pixels:',np.count_nonzero(np.any(delta!=0,axis=2)), 'Average max color difference:',np.mean(np.max(np.abs(delta),axis=2)[np.any(delta!=0,axis=2)]))
