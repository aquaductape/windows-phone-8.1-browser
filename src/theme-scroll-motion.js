import {interpolateSample} from './motion-math.js';

// Shared BA16/17 and6c21 input-to-presentation mapping; no guest cause inferred.
// BA26 then advances~.87px/ms, reaching its boundary near release+178ms.
export const themePanLag=64,themeCoastRate=.45,themeCoastDuration=100/themeCoastRate;

// BA6770–6814: tenths of ms, vertical shrink×100000, viewport-top shift×100.
// Source spacing starts at the last pre-overshoot sample; guest delay is unknown.
const poses=[[0,0,0],[139,552,-435],[278,552,-435],[417,1063,-1083],[556,1383,-1613],[695,1720,-2013],[834,2039,-2242],[972,2231,-2360],[1111,2231,-2160],[1250,1807,-1936],[1389,1487,-1607],[1528,1296,-1289],[1667,1063,-1083],[1806,640,-959],[1945,640,-759],[2084,640,-559],[2223,640,-559],[2361,640,-359],[2500,320,-330],[2639,320,-130],[2778,320,-30],[3056,0,0]];
export const themeOvershootDuration=305.6,themeOvershootLimit=28;
export function themeOvershootPose(ms,strength=1){const[,shrink,shift]=interpolateSample(poses,ms*10);return[1-shrink*.00001*strength,shift*.01*strength]}
