"""Make readable contact sheets from actual native/browser replay captures.

Usage: python tools/review-native-replay.py <run-directory> [checkpoint-stage]
These diagnostic images do not establish pixel parity or exact frame timing.
"""
import json
import sys
from pathlib import Path
from PIL import Image, ImageDraw

run = Path(sys.argv[1]).resolve()
stage = sys.argv[2] if len(sys.argv) > 2 else 'post_input_observation'
output = run / 'review' / stage
output.mkdir(parents=True, exist_ok=True)
for report_path in sorted(run.glob('*/report.json')):
    report = json.loads(report_path.read_text(encoding='utf-8'))
    checkpoints = [cp for cp in report['checkpoints'] if cp['stage'] == stage]
    for start in range(0, len(checkpoints), 6):
        batch = checkpoints[start:start + 6]
        sheet = Image.new('RGB', (1200, 760), '#252525')
        draw = ImageDraw.Draw(sheet)
        for slot, cp in enumerate(batch):
            x, y = slot % 3 * 400, slot // 3 * 380
            draw.text((x + 4, y + 4), f"{cp['stepId']} native f{cp['frameIndex']} | browser", fill='white')
            for column, field in enumerate(('nativeImage', 'browserImage')):
                image = Image.open(report_path.parent / cp[field]).convert('RGB')
                image.thumbnail((200, 334))
                sheet.paste(image, (x + column * 200, y + 25))
            before = cp['requestedAtMs'] - cp['videoTimeMs']
            after = cp['screenshotResponseAtMs'] - cp['videoTimeMs']
            draw.text((x + 4, y + 361), f'Capture bracket {before:+.1f}..{after:+.1f}ms', fill='#bbbbbb')
        target = output / f"{report['recordingId']}-{start // 6 + 1:02}.png"
        sheet.save(target)
        print(target)
