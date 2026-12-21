import {interpolateSample} from './motion-math.js';

// Native f2a98168… capture, rational compositor PTS, not frameIndex /144.
// Release: source180 (h596) through216(h800),250.016ms.
const opening=[[0,1],[27.7856,.955882],[55.5519,.882353],[83.3806,.828431],[111.1152,.656863],[138.9036,.387255],[166.6815,.196078],[194.4564,.088235],[222.2335,.02451],[250.0161,0]];
// Back: source348(h800) through380(closed),222.235ms.
const closing=[[0,1],[27.7659,.95625],[55.5645,.87875],[76.3885,.82125],[83.3319,.745],[111.1192,.51125],[138.9061,.26875],[166.6759,.18875],[173.6085,.13],[194.4478,.085],[222.235,0]];
const opacity=[[0,1],[57,1],[100,.8],[199,.533333],[249,.396078],[497,.243137],[596,.109804],[800,0]];
const backgroundScale=[[0,1],[57,1],[100,.985316],[199,.966647],[249,.956346],[400,.95],[800,.95]];
const closingBody=[[0,0],[27.7659,-12.305118],[55.5645,-34.457908],[76.3885,-50.789034],[83.3319,-72.177591],[111.1192,-137.21289],[138.9061,-201],[222.235,-284]];
const closingOpacity=[[0,0],[27.7659,.21],[55.5645,.328],[76.3885,.388],[83.3319,.433],[111.1192,.552],[138.9061,.657],[166.6759,.716],[173.6085,.761],[194.4478,.821],[222.235,.94],[250,1]];
const closingEmpty=[[0,1,1],[27.7659,.823529,1],[55.5645,.261438,.14],[76.3885,0,0]];
export const actionCenterDuration=opening=>opening?250.0161:222.235;
export const actionCenterTail=(elapsed,open)=>interpolateSample(open?opening:closing,elapsed)[1];
export const actionCenterBodyOffset=height=>Math.min(0,height-284);
export const actionCenterBackgroundOpacity=height=>interpolateSample(opacity,height)[1];
export const actionCenterBackgroundScale=height=>interpolateSample(backgroundScale,height)[1];
export const actionCenterClosingBodyOffset=elapsed=>interpolateSample(closingBody,elapsed)[1];
export const actionCenterClosingOpacity=elapsed=>interpolateSample(closingOpacity,elapsed)[1];
export const actionCenterClosingEmpty=elapsed=>interpolateSample(closingEmpty,elapsed).slice(1);
