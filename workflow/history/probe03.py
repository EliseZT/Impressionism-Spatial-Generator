import json
from pathlib import Path
from PIL import Image
d=Path(r'D:\桌面\skills\workflow demo\impressionist paintings dataset\fragment_library')
m=json.loads((d/'fragments.json').read_text(encoding='utf-8-sig'))
for r in m['fragments'][::31]:
 with Image.open(d/r['fragment_file']) as p, Image.open(d/r['mask_file']) as q: print(r['fragment_id'],p.mode,p.size,q.mode,q.size,r['image_size_wh'])
