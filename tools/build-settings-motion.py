"""Pack independently fitted native planes without changing their source PTS."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = root / 'reference-assets/navigation-replay/settings-forward-entry-fit.json'
fits = json.loads(source.read_text())
recording = next((root / 'reference-assets/emulator-recordings').glob('*ba3f24e38cee4f8ea1fbb983f4a9a233'))
index = {row['frameIndex']: row for row in map(json.loads, (recording / 'frame-index.jsonl').read_text().splitlines())}
cut = index[1039]['videoTimeMs'] - 6647.6622
rows = []
for sample in fits:
    if sample['frame'] > 1075:
        continue
    coefficients = [round(value, 4 if key in (2, 5) else 9 if key in (6, 7) else 6)
                    for key, value in enumerate(sample['H'][:8])]
    rows.append([round(sample['afterUpMs'] - cut, 4), 1, *coefficients])
rows.insert(0, [0, 0, *rows[0][2:]])
rows[-1] = [rows[-1][0], 1, 1, 0, 0, 0, 1, 0, 0, 0]
evidence = {'recording': 'ba3f24e38cee4f8ea1fbb983f4a9a233', 'nativeTapReleaseMs': 6647.6622,
            'lastBlackFrame': 1039, 'cutAfterUpMs': cut, 'settledFrame': 1075,
            'entries': rows, 'sourceFits': str(source.relative_to(root)).replace('\\', '/')}
(root / 'reference-assets/navigation-replay/settings-forward-entry.json').write_text(json.dumps(evidence, indent=2) + '\n')
(root / 'src/settings-entry-data.js').write_text('// Native BA Theme forward swivel, source1040–1075; original millisecond PTS.\nexport default '
                                               + json.dumps([0, rows[-1][0], {'page': rows}, 1000], separators=(',', ':')) + ';\n')
print(f'Packed {len(rows)} source poses, {rows[-1][0]:.4f}ms entry after {cut:.4f}ms cut')
