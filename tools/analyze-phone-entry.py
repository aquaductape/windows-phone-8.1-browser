"""Fit native Phone body planes and independently measure footer translations."""
from pathlib import Path
import json
import cv2
import numpy as np

recording=Path('reference-assets/emulator-recordings/2026-12-10T09-06-11-513Z-OS-navigation-2026-12-10T09-06-11-510Z-8283a130f9c24e7586a80da69c706a0e')
index=[json.loads(line) for line in (recording/'frame-index.jsonl').read_text().splitlines()]
reference=cv2.imread(str(recording/'frames/00001507.png'),0)
sift,matcher=cv2.SIFT_create(4000),cv2.BFMatcher()
sources={}
for name,(top,bottom) in {'page':(32,728),'header':(32,180),'body':(180,700)}.items():
    mask=np.zeros_like(reference)
    mask[top:bottom]=255
    sources[name]=sift.detectAndCompute(reference,mask)
frames=[1211,1222,1224,1226,1228,1230,1232,1235,1237,1239,1240,1241,1243,1245,1248,1250,1252,1254,1256,1258,1260,1263,1265,1267,1269,1271,1273,1276,1278]
results=[]
for number in frames:
    image=cv2.imread(str(recording/'frames'/f'{number:08}.png'))
    gray=cv2.cvtColor(image,cv2.COLOR_BGR2GRAY)
    points,descriptors=sift.detectAndCompute(gray,None)
    row={'frame':number,'msAfterUp':round(index[number]['videoTimeMs']-7868.0292,4),
         'msAfterFirst':round(index[number]['videoTimeMs']-index[1222]['videoTimeMs'],4),'fits':{}}
    mask=np.all(image==31,2).astype('uint8')
    _,_,stats,_=cv2.connectedComponentsWithStats(mask)
    bars=[s for s in stats[1:] if s[2]>=450 and s[4]>500]
    row['barTop']=int(max(bars,key=lambda v:v[4])[1]) if bars else 800
    white=np.min(image[680:800,50:130],2)>220
    yy,xx=np.where(white)
    row['voicemailInk']=None if not len(xx) else [int(xx.min()+50),int(yy.min()+680),int(xx.max()+51),int(yy.max()+681)]
    for name,(source_points,source_descriptors) in sources.items():
        if descriptors is None:
            continue
        matches=[pair[0] for pair in matcher.knnMatch(source_descriptors,descriptors,k=2)
                 if len(pair)==2 and pair[0].distance<.72*pair[1].distance]
        if len(matches)<10:
            continue
        source=np.float32([source_points[m.queryIdx].pt for m in matches])
        target=np.float32([points[m.trainIdx].pt for m in matches])
        matrix,inliers=cv2.findHomography(source,target,cv2.RANSAC,1.5)
        if matrix is None or inliers.sum()<8:
            continue
        keep=inliers.ravel().astype(bool)
        source,target=source[keep],target[keep]
        chosen=sorted(set([int(np.argmin(source[:,0])),int(np.argmax(source[:,0])),
                          int(np.argmin(source[:,1])),int(np.argmax(source[:,1])),len(source)//3,len(source)*2//3]))
        row['fits'][name]={'inliers':int(inliers.sum()),'H':matrix.tolist(),
            'points':[[float(x),float(y),float(u),float(v)] for (x,y),(u,v) in zip(source[chosen],target[chosen])]}
    results.append(row)
    print(number,row['msAfterUp'],'bar',row['barTop'],'ink',row['voicemailInk'],
          ' '.join(f'{name}:{fit["inliers"]}a{fit["H"][0][0]:.3f}c{fit["H"][0][2]:.2f}' for name,fit in row['fits'].items()))
output=Path('reference-assets/navigation-phone-audit')
output.mkdir(exist_ok=True)
(output/'entry-fits.json').write_text(json.dumps(results,separators=(',',':'))+'\n')
