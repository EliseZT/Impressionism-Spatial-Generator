import csv,json
from pathlib import Path
from collections import Counter
p=Path(r'D:\桌面\skills\workflow demo\Landscape_Audio_Dataset\nature_100_work')
a=list(csv.DictReader((p/'review_voice_clean.csv').open(encoding='utf-8-sig',newline='')))
r=json.loads((p/'voice_screening.json').read_text(encoding='utf8'))
print(r.keys())
for key,value in r.items():
 if key!='results':print(key,str(value)[:900])
s=r['results']
print('screened',len(s),'example fields',next(iter(s.values())).keys())
for status in ('','reject'):
 group=[t for t in a if t['status']==status]
 print(status,len(group),sum(t['id'] in s for t in group))
 print(Counter((k,len(s.get(t['id'],{}).get('top',[]))>0) for t in group for k in [t['category']]))
 print('results with hits',[(t['id'],s[t['id']]['top'][0]) for t in group if s.get(t['id'],{}).get('top')][:6])
print('active music/voice keywords in titles',[(t['id'],t['title']) for t in a if not t['status'] and any(x in t['title'].lower() for x in ['voice','talk','speech','music','singing','human','people','conversation'])])
