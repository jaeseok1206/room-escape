"""room-escape-list.md 표 → data/seed.json (1회성 변환)"""
import json, sys, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
src = root / 'room-escape-list.md'
out = root / 'data' / 'seed.json'

keys = ['seq', 'theme', 'wide', 'area', 'chain', 'branch', 'score', 'visited', 'result', 'review']
rows = []
for line in src.read_text(encoding='utf-8').splitlines():
    if not line.startswith('| ') or line.startswith('| 순번'):
        continue
    cells = [c.strip() for c in line.strip().strip('|').split('|')]
    if len(cells) != len(keys) or not cells[0].isdigit():
        continue
    r = dict(zip(keys, cells))
    r['seq'] = int(r['seq'])
    r['score'] = float(r['score'])
    r['id'] = f"s{r['seq']}"
    r['revisit'] = False
    r['createdAt'] = 0
    rows.append(r)

out.write_text(json.dumps(rows, ensure_ascii=False, indent=0), encoding='utf-8')
print(len(rows), 'rows, last seq', rows[-1]['seq'], file=sys.stderr)
