import hashlib,json
from pathlib import Path
from PIL import Image
d=Path('outputs/inhabiting-perception-phase-07')
m=json.loads((d/'experiment-parameters.json').read_text(encoding='utf8'))
assert len(m['screenshots'])==10
for row in m['screenshots']:
    p=d/row['path']
    assert hashlib.sha256(p.read_bytes()).hexdigest()==row['sha256']
    with Image.open(p) as im: assert im.size==(1080,810)
assert len({tuple(x['fragment'] for x in v['transforms']) for v in m['models']})==1
assert hashlib.sha256((d/'source-collage.png').read_bytes()).hexdigest()==m['source_preview_sha256']
assert hashlib.sha256((d/'source-collage.json').read_bytes()).hexdigest()==m['source_collage_sha256']
print('Verified ten screenshot hashes and dimensions, collage records, and common fragment ordering.')
