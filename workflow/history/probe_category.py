from pathlib import Path
import json, collections, filecmp
d=Path(r'D:\桌面\skills\workflow demo')
i=d/'impressionist paintings dataset'
raw=json.loads((i/'phase03_features/features_raw.json').read_text(encoding='utf8'))['rows']
names={r['id']:r for r in raw}
files=list((i/'fragment_library/by_category').glob('*/*.png'))
print(len(files), len(set(p.stem for p in files)), collections.Counter(p.parent.name for p in files))
print('missing',sorted(set(names)-{p.stem for p in files}))
print('unmatched',[p.stem for p in files if p.stem not in names])
print('different',[p.stem for p in files if p.stem in names and not filecmp.cmp(p,i/names[p.stem]['input_path'],shallow=False)])
