import csv,json
from pathlib import Path
from collections import Counter
p=Path(r'D:\桌面\skills\workflow demo\Landscape_Audio_Dataset\nature_100_work')
a=list(csv.DictReader((p/'review_voice_clean.csv').open(encoding='utf-8-sig',newline='')))
s=json.loads((p/'voice_screening.json').read_text(encoding='utf8'))['results']
for t in a:
 if t['status']:continue
 x=s[t['id']]
 top=[(z['kind'],z['label'],z['confidence'],z['dominant']) for z in x['top'] if z['confidence']>=.15]
 if top or x['flags'] or x['speech_spans'] or x['sha256']!=t['original_sha256']:print(t['id'],t['category'], 'match',x['sha256']==t['original_sha256'],'flags',str(x['flags'])[:180],'spans',str(x['speech_spans'])[:120],top[:7])
