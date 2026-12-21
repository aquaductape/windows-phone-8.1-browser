"""Native Week row separators and event-label template, from exact cached PNGs.

No browser/runtime values participate in this measurement. Original PTS and
duplicate-frame hashes come from the lossless recording's frame index.
"""
import json
from pathlib import Path
import cv2
import numpy as np

recording = next(Path('reference-assets/emulator-recordings').glob('*-da739b92dd4a4c32a5be912b23740f7d'))
index = [json.loads(line) for line in (recording/'frame-index.jsonl').read_text().splitlines()]
profiles = [('open',34164.5852,4914,5015),('move',36851.8726,5301,5402),('close',41917.5101,6027,6129)]
cache = {}
def image(number):
    if number not in cache:
        path=recording/'frames'/f'{number:08d}.png'
        cache[number] = cv2.imread(str(path)) if path.exists() else None
    return cache[number]
template = cv2.cvtColor(image(5022)[353:380,25:116],cv2.COLOR_BGR2GRAY)
closedmini=cv2.cvtColor(image(4894)[604:728,250:470],cv2.COLOR_BGR2GRAY)
def inkalpha(patch,reference):
    mask=reference>60
    return round(float(np.median(patch[mask]/reference[mask])),4)
def lines(im,x):
    column=im[198:728,x].min(axis=1)
    ys=np.flatnonzero(column>80)+198
    result=[]
    for group in np.split(ys,np.flatnonzero(np.diff(ys)>1)+1):
        if len(group):result.append(round(float(np.average(group,weights=column[group-198])),3))
    return result
result={'recordingId':'da739b92dd4a4c32a5be912b23740f7d','method':{'rowProbeXs':[120,470],'rowProbeY':[198,728],'minRGBThreshold':80,'eventTemplateFrame':5022,'eventTemplateROI':[25,353,116,380]},'profiles':{}}
for name,up,lo,hi in profiles:
    rows=[];previous=None
    for n in range(lo,hi+1):
        metadata=index[n]
        if metadata['pixelSha256']==previous:continue
        previous=metadata['pixelSha256']
        # Exact PNG exports are used; if a duplicate range begins before the
        # first export, locate any same-hash cached frame instead.
        im=image(n)
        if im is None:
            same=next((i for i in range(n,-1,-1) if index[i]['pixelSha256']==previous and (recording/'frames'/f'{i:08d}.png').exists()),None)
            if same is None:raise RuntimeError(f'Missing native frame {n}')
            im=image(same)
        gray=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY)
        score=cv2.matchTemplate(gray[250:705,25:116],template,cv2.TM_CCOEFF_NORMED)
        _,correlation,_,location=cv2.minMaxLoc(score)
        top=location[1]+250
        patch=gray[top:top+27,25:116]
        alpha=float((patch.astype(float)*template).sum()/np.square(template.astype(float)).sum())
        fixedtops={'open':[353],'move':[286,487],'close':[420]}[name]
        row={'frame':n,'ms':round(metadata['videoTimeMs']-up,4),'pixelSha256':metadata['pixelSha256'],'leftLines':lines(im,120),'rightLines':lines(im,470),'event':{'templateTop':top,'score':round(correlation,4),'alpha':round(alpha,4),'fixedAlpha':{str(y):inkalpha(gray[y:y+27,25:116],template) for y in fixedtops}},'miniAlpha':inkalpha(gray[604:728,250:470],closedmini)}
        rows.append(row)
    result['profiles'][name]=rows
output=Path('reference-assets/navigation-calendar-audit/week-source-lines.json')
output.write_text(json.dumps(result,indent=2)+'\n')
for name,rows in result['profiles'].items():
    print(name)
    for row in rows:print(row['frame'],row['ms'],row['event']['fixedAlpha'],row['miniAlpha'])

# A least-squares scalar describes all four independent row anchors; preserve
# the literal source lines above so regressions cannot bless their own output.
profile_rows={}
for name,rows in result['profiles'].items():
    origins={'open':[198,330.5,463,595.5],'move':[198,527.5,595,662.5],'close':[198,265.5,333,662.5]}[name]
    targets={'open':[198,265.5,595,662.5],'move':[198,265.5,333,400.5],'close':[198,330.5,463,595.5]}[name]
    delta=np.array(targets)-origins
    first=next(row for row in rows if row['leftLines']!=rows[0]['leftLines'])
    hold=index[first['frame']-1]['videoTimeMs']-{'open':34164.5852,'move':36851.8726,'close':41917.5101}[name]
    samples=[[0,0],[round(hold,4),0]]
    for row in rows:
        if row['ms']<first['ms']:continue
        observed=([198]+row['rightLines'][1:4]) if name=='move' else row['leftLines']
        p=float(np.dot(np.array(observed)-origins,delta)/np.dot(delta,delta))
        if max(abs(np.array(observed)-targets))<=.5:p=1
        samples.append([row['ms'],round(max(0,min(1,p)),6)])
    profile_rows[name]=samples
Path('src/calendar-week-data.js').write_text('// Original DA23/26/31 row separators; PTS are milliseconds after release.\n// Independent literal lines and PNG hashes: navigation-calendar-audit/week-source-lines.json.\nexport default '+json.dumps(profile_rows,separators=(',',':'))+';\n')
