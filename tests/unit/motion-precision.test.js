import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const originals=JSON.parse(readFileSync(new URL('../fixtures/unquantized-motion.json',import.meta.url)));
function point(h,x,y){const w=h[6]*x+h[7]*y+1;return[(h[0]*x+h[1]*y+h[2])/w,(h[3]*x+h[4]*y+h[5])/w]}
function planes(row,schema){
 if(schema==='return'){const[,,a,c,e,g]=row;return[[a,0,c,400*g,e,400*(1-e),g,0]]}
 return schema==='office'?[row.slice(0,8),row.slice(8,16)]:[row.slice(schema==='calendar'?1:2,schema==='calendar'?9:10)];
}
function tables(value,schema,result=[]){
 if(Array.isArray(value)){
  if(value.length&&Array.isArray(value[0])&&value[0].every(n=>typeof n==='number')&&value[0].length===(schema==='office'?20:schema==='return'?6:10))result.push(value);
  else value.forEach(v=>tables(v,schema,result));
 }else if(value&&typeof value==='object')Object.values(value).forEach(v=>tables(v,schema,result));
 return result;
}

for(const source of originals)test(`${source.file} ${source.name} retains subpixel native planes throughout playback`,async t=>{
 const code=readFileSync(new URL('../../src/'+source.file,import.meta.url),'utf8').replaceAll('import.meta.env.DEV','false');
 const current=(await import('data:text/javascript,'+encodeURIComponent(code)))[source.name];
 const before=tables(source.value,source.schema),after=tables(current,source.schema);
 assert.equal(after.length,before.length);
 let worst=0,samples=0;
 for(let table=0;table<before.length;table++){
  const a=before[table],b=after[table];assert.equal(a.length,b.length);
  for(let row=0;row<a.length;row++){
   // Times, opacity, bar translation, and command translation stay exact.
   const preserved=source.schema==='office'?[16,17,18,19]:source.schema==='calendar'?[0,9]:[0,1];
   for(const index of preserved)assert.equal(b[row][index],a[row][index]);
   for(const fraction of [0,.25,.5,.75]){
    const next=Math.min(a.length-1,row+1),mix=rows=>rows[row].map((n,i)=>n+(rows[next][i]-n)*fraction);
    const oldPlanes=planes(mix(a),source.schema),newPlanes=planes(mix(b),source.schema);
    for(let plane=0;plane<oldPlanes.length;plane++)for(let y=0;y<=800;y+=25)for(let x=0;x<=480;x+=15){
     const p=point(oldPlanes[plane],x,y),q=point(newPlanes[plane],x,y);
     const error=Math.hypot(p[0]-q[0],p[1]-q[1]);
     assert.ok(Number.isFinite(error));worst=Math.max(worst,error);samples++;
    }
   }
  }
 }
 assert.ok(samples>1000);assert.ok(worst<.25,`projected error ${worst} native px`);
 t.diagnostic(`${samples} projected points, maximum ${worst.toFixed(6)} native px error`);
});
