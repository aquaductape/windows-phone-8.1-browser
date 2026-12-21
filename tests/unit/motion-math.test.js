import {test} from 'node:test';
import assert from 'node:assert/strict';
import {interpolateSample,localMatrix} from '../../src/motion-math.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} differs from ${b}`);
const matrix=text=>text.slice(9,-1).split(',').map(Number);
function cssPoint(m,x,y){const w=m[3]*x+m[7]*y+m[15];return [(m[0]*x+m[4]*y+m[12])/w,(m[1]*x+m[5]*y+m[13])/w];}

test('nonuniform source times interpolate their projective coefficients at subframe times',()=>{
  const rows=[[100,0,1,0,0,0,1,0,0,0],[125,1,.7,0,-40,.04,1,-2,-.0004,0],[200,1,1,0,0,0,1,0,0,0]];
  assert.equal(interpolateSample(rows,0),rows[0]);
  assert.equal(interpolateSample(rows,250),rows[2]);
  assert.deepEqual(interpolateSample(rows,112.5),[112.5,.5,.85,0,-20,.02,1,-1,-.0002,0]);
  for(const row of rows)assert.deepEqual(interpolateSample(rows,row[0]),row);
});

test('responsive conjugation keeps all native screen points on the same projected plane',()=>{
  const row=[362,1,.52,.003,-60,.06,.91,30,-.00031,.000002];
  for(const scale of [393/480,1,1.5]){
    const screen={left:122,top:7},box={left:122+24*scale,top:7+56*scale};
    const m=matrix(localMatrix(row,box,screen,scale));
    for(const [u,v]of [[0,0],[210,0],[210,210],[0,210],[73,41]]){
      const [x,y]=[24+u,56+v],[,,a,b,c,d,e,f,g,h]=row,w=g*x+h*y+1;
      const [tx,ty]=cssPoint(m,u*scale,v*scale);
      near(box.left+tx,screen.left+(a*x+b*y+c)/w*scale);
      near(box.top+ty,screen.top+(d*x+e*y+f)/w*scale);
    }
  }
});

test('transient local-source assets do not acquire the ordinary element source offset',()=>{
  const row=[0,1,1,0,80,0,1,120,0,0],screen={left:30,top:20},box={left:50,top:60};
  const m=matrix(localMatrix(row,box,screen,1,true));
  const [x,y]=cssPoint(m,0,0);
  near(box.left+x,110);near(box.top+y,140);
});
