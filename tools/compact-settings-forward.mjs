import {readFile,writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';

// Decimal coefficients are selected by projected native-pixel error, never by
// a blanket precision or a new production decoder. The original table is the
// committed source fixture; rerunning this tool cannot compound quantization.
const source=new URL('../src/settings-forward-exit-data.js',import.meta.url);
const original=JSON.parse(await readFile(new URL('../tests/fixtures/unquantized-settings-forward-exit.json',import.meta.url),'utf8'));
const prefix=(await readFile(source,'utf8')).split('export default ')[0];
const encode=data=>prefix+'export default '+JSON.stringify(data)+';\n';
const baseline=encode(original),points=[];
for(let y=0;y<=800;y+=25)for(let x=0;x<=480;x+=15)points.push([x,y]);
const project=(h,x,y)=>{const w=h[6]*x+h[7]*y+1;return[(h[0]*x+h[1]*y+h[2])/w,(h[3]*x+h[4]*y+h[5])/w]};
function compact(pose,order,limit,grid=points){
 const before=grid.map(([x,y])=>project(pose,x,y)),current=[...pose];
 for(const index of order){
  const values=[...new Set(Array.from({length:10},(_,digits)=>Number(pose[index].toFixed(digits))))].sort((a,b)=>String(a).length-String(b).length);
  const saved=current[index];
  for(const value of values){
   if(String(value).length>=String(saved).length)continue;
   current[index]=value;let maximum=0;
   for(let i=0;i<grid.length;i++){
    const p=project(current,...grid[i]),q=before[i];maximum=Math.max(maximum,Math.hypot(p[0]-q[0],p[1]-q[1]));
    if(!Number.isFinite(maximum)||maximum>limit)break;
   }
   if(maximum<=limit)break;
   current[index]=saved;
  }
 }
 return current;
}
const orders=[[0,1,2,3,4,5,6,7],[1,3,0,4,2,5,6,7],[6,7,0,1,3,4,2,5],[2,5,0,1,3,4,6,7]];
let best;
for(const order of orders){
 const current=structuredClone(original),cache=new Map();
 for(const rows of [current.header,...current.rows])for(const row of rows){
  const key=JSON.stringify(row.slice(2));
  if(!cache.has(key))cache.set(key,compact(row.slice(2),order,.045));
  row.splice(2,8,...cache.get(key));
 }
 // Vertical anchor conjugation reaches above the display for the lowest row.
 // Retain a tighter press budget over that entire inverse-mapped input range.
 const pressGrid=[];
 for(let y=-550;y<=800;y+=25)for(let x=0;x<=480;x+=15)pressGrid.push([x,y]);
 current.press.pose=compact(original.press.pose,order,.02,pressGrid);
 const text=encode(current),gzip=gzipSync(text,{level:9}).length;
 if(!best||gzip<best.gzip)best={text,gzip};
}
await writeFile(source,best.text);
console.log(JSON.stringify({before:{bytes:Buffer.byteLength(baseline),gzip:gzipSync(baseline,{level:9}).length},after:{bytes:Buffer.byteLength(best.text),gzip:best.gzip}},null,2));
