"""Measure independent Settings System→Theme planes from recording ba3f24…"""
import json
from pathlib import Path

import cv2
import numpy as np

recording = Path('reference-assets/emulator-recordings/2026-12-10T09-24-42-431Z-OS-navigation-2026-12-10T09-24-42-421Z-ba3f24e38cee4f8ea1fbb983f4a9a233')
output = Path('reference-assets/navigation-settings-forward-audit')
output.mkdir(exist_ok=True)
index = [json.loads(line) for line in (recording / 'frame-index.jsonl').read_text().splitlines()]
reference = cv2.imread(str(recording / 'frames/00000940.png'), 0)
sift, matcher = cv2.SIFT_create(5000), cv2.BFMatcher()
references = {}
for name, top, bottom in [('header', 40, 175)] + [(f'row{i}', 193+i*88, min(800, 193+(i+1)*88)) for i in range(7)]:
    mask = np.zeros_like(reference)
    mask[top:bottom, :475] = 255
    variants=[]
    for scale in [1,.75,.5,.25]:
        shape=(round(480*scale),800)
        image=cv2.resize(reference,shape)
        small_mask=cv2.resize(mask,shape,interpolation=cv2.INTER_NEAREST)
        points, descriptors = sift.detectAndCompute(image, small_mask)
        variants.append((points,descriptors,scale))
    references[name] = variants, top, bottom

results = []
for number in sorted(set(range(948, 1097, 4))|{v['frameIndex'] for v in index[940:1041] if not v['samePixelsAsPrevious']}|{985,986,987,1021,1022,1023,1037,1038,1039}):
    filename = recording / 'frames' / f'{number:08}.png'
    if not filename.exists():
        filename=output/f'extra-{number}.png'
    if not filename.exists():
        continue
    image = cv2.imread(str(filename), 0)
    mask = np.zeros_like(image)
    mask[0:800] = 255
    points, descriptors = sift.detectAndCompute(image, mask)
    row = {'frame': number, 'ms': round(index[number]['videoTimeMs']-6647.6622, 4), 'planes': {}}
    for name, (variants, top, bottom) in references.items():
        candidates=[]
        for source_points,source_descriptors,scale in variants:
            if source_descriptors is None or descriptors is None:
                continue
            matches = [pair[0] for pair in matcher.knnMatch(source_descriptors, descriptors, k=2) if len(pair)==2 and pair[0].distance < .8*pair[1].distance]
            if len(matches)<10:
                continue
            source=np.float32([(source_points[m.queryIdx].pt[0]/scale,source_points[m.queryIdx].pt[1]) for m in matches])
            target=np.float32([points[m.trainIdx].pt for m in matches])
            matrix,inliers=cv2.findHomography(source,target,cv2.RANSAC,1.5)
            if matrix is not None and inliers.sum()>=6:
                candidates.append((int(inliers.sum()),matrix,inliers,source,target,len(matches),scale))
        if not candidates:
            continue
        _,matrix,inliers,source,target,match_count,scale=max(candidates,key=lambda v:v[0])
        keep = inliers.ravel().astype(bool)
        source, target = source[keep], target[keep]
        equations, values = [], []
        for (x, y), (u, v) in zip(source, target):
            equations.extend([[x, 1, 0, 0, 0, -x*u], [0, 0, x, y, 1, -x*v]])
            values.extend([u, v])
        a, c, d, e, f, g = np.linalg.lstsq(np.asarray(equations), np.asarray(values), rcond=None)[0]
        constrained = np.array([[a, 0, c], [d, e, f], [g, 0, 1]])
        projected = cv2.perspectiveTransform(source[:, None], constrained).reshape(-1, 2)
        error = np.linalg.norm(projected-target, axis=1)
        chosen=sorted(set([int(np.argmin(source[:,0])),int(np.argmax(source[:,0])),int(np.argmin(source[:,1])),int(np.argmax(source[:,1])),len(source)//3,len(source)*2//3]))
        row['planes'][name] = {'inliers': int(keep.sum()), 'matches': match_count, 'sourceScaleX':scale,
            'medianResidual': float(np.median(error)), 'H': matrix.tolist(),
            'constrainedH': constrained.tolist(), 'bounds': [0, top, 480, bottom],
            'verificationPoints':[[float(x),float(y),float(u),float(v)] for (x,y),(u,v) in zip(source[chosen],target[chosen])],
            'maxResidual':float(error.max())}
    results.append(row)
(output / 'forward-exit-homographies.json').write_text(json.dumps(results, indent=2)+'\n')
for row in results:
    print(row['frame'], round(row['ms'], 1), ' '.join(f'{name}:{fit["inliers"]}/{fit["medianResidual"]:.2f}/c{fit["constrainedH"][0][2]:.1f}' for name, fit in row['planes'].items() if fit['inliers'] >= 10))
