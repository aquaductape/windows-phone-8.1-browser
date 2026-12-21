import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

// Build-time only. Preserve source timing/opacity and adapt precision per plane;
// every native viewport grid point stays within an eighth of one native pixel.
const fixture=new URL('../tests/fixtures/unquantized-motion.json',import.meta.url);
// The fixture holds independent, unrounded inputs. Sampling the generated app
// tables here would silently make the precision test compare a table to itself.
const source=JSON.parse(readFileSync(fixture,'utf8'));
function project(h,x,y){const[a,b,c,d,e,f,g,k]=h,w=g*x+k*y+1;return[(a*x+b*y+c)/w,(d*x+e*y+f)/w]}
function error(a,b){
 let max=0;
 for(let y=0;y<=800;y+=50)for(let x=0;x<=480;x+=30){
  const p=project(a,x,y),q=project(b,x,y),delta=Math.hypot(p[0]-q[0],p[1]-q[1]);
  if(!Number.isFinite(delta))return Infinity;
  max=Math.max(max,delta);
 }
 return max;
}
function plane(h){
 for(let extra=0;extra<7;extra++){
  const q=h.map((n,i)=>Number(n.toFixed([4,4,2,4,4,2,8,8][i]+extra)));
  if(error(h,q)<.125)return q;
 }
 return h;
}
function quantize(value,schema){
 if(Array.isArray(value)){
  if(schema==='return'&&value.length===6&&value.every(n=>typeof n==='number')){
   const[t,opacity,a,c,e,g]=value,original=[a,0,c,400*g,e,400*(1-e),g,0];
   for(let extra=0;extra<7;extra++){
    const q=[Number(a.toFixed(4+extra)),Number(c.toFixed(2+extra)),Number(e.toFixed(4+extra)),Number(g.toFixed(8+extra))];
    if(error(original,[q[0],0,q[1],400*q[3],q[2],400*(1-q[2]),q[3],0])<.125)return[t,opacity,...q];
   }
   return value;
  }
  if(value.length===10&&value.every(n=>typeof n==='number')){
   const offset=schema==='calendar'?1:2;
   return [...value.slice(0,offset),...plane(value.slice(offset,offset+8)),...value.slice(offset+8)];
  }
  if(schema==='office'&&value.length===20&&value.every(n=>typeof n==='number'))return[...plane(value.slice(0,8)),...plane(value.slice(8,16)),...value.slice(16)];
  return value.map(v=>quantize(v,schema));
 }
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,quantize(v,schema)]));
 return value;
}
for(const{file,name,schema,value}of source){
 const path=new URL('../src/'+file,import.meta.url),text=readFileSync(path,'utf8');
 const prefix=name==='default'?'export default ':`export const ${name}=`;
 const replacement=prefix+JSON.stringify(quantize(value,schema))+';';
 const lines=text.split('\n');
 const index=lines.findIndex(line=>line.startsWith(prefix));
 if(index<0)throw new Error(`Cannot find ${name} in ${fileURLToPath(path)}`);
 lines[index]=replacement;writeFileSync(path,lines.join('\n'));
}
