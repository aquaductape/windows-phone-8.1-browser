import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gamesBackTiming,gamesExitTracks} from '../../src/games-exit-data.js';
import back from '../../src/start-return-data.js';
import {interpolateSample} from '../../src/motion-math.js';

const source=JSON.parse(readFileSync(new URL('../fixtures/native-games-exit.json',import.meta.url)));
const project=(row,[x,y])=>{const[,,a,b,c,d,e,f,g,h]=row,den=g*x+h*y+1;return[(a*x+b*y+c)/den,(d*x+e*y+f)/den]};
test('Games outgoing header fit predicts independent native body/avatar points',()=>{
 for(const sample of source.body){
  const row=interpolateSample(gamesExitTracks.page,sample.afterUpMs);
  for(const point of sample.points){const actual=project(row,point.source);assert.ok(Math.hypot(...actual.map((v,i)=>v-point.native[i]))<1.1,`native${sample.frame} body point`)}
 }
});
test('the positive global plane agrees with independently measured gray-page bottom corners',()=>{
 for(const sample of source.grayPage){
  const row=interpolateSample(gamesExitTracks.page,sample.afterUpMs),left=Math.min(...sample.opaquePolygon.map(p=>p[0])),right=Math.max(...sample.opaquePolygon.map(p=>p[0]));
  for(const[x,sourceX]of [[left,0],[right,480]]){
   const y=Math.max(...sample.opaquePolygon.filter(p=>p[0]===x).map(p=>p[1])),actual=project(row,[sourceX,800]);
   assert.ok(Math.hypot(actual[0]-x-.5,actual[1]-y-.5)<2.2,`native${sample.frame} gray bottom${sourceX}`);
  }
  assert.ok(row[8]>0);
 }
});
test('Games preserves the measured initial hold, separate footer departure and empty interval',()=>{
 assert.deepEqual(interpolateSample(gamesExitTracks.page,77.0375).slice(2),[1,0,0,0,1,0,0,0]);
 assert.ok(interpolateSample(gamesExitTracks.page,83.9812)[4]>.8);
 for(const[time,top]of source.footer){const row=interpolateSample(gamesExitTracks.bar,time);if(top===null)assert.equal(row[1],0);else assert.equal(770+row[7],top)}
 assert.equal(interpolateSample(gamesExitTracks.page,202.0699)[1],1);assert.equal(interpolateSample(gamesExitTracks.page,gamesBackTiming.cut)[1],0);
 assert.equal(gamesBackTiming.reveal,source.firstVisibleMs);assert.ok(gamesBackTiming.reveal>source.lastEmptyMs);
});
test('one Games Back entry epoch fits three OneNote poses and independent Kids Corner poses',()=>{
 const reference=(357*22+389*25)/111;
 for(const sample of source.entry){
  const[x,y,w,h]=sample.sourceBox,delay=reference-(x*22+y*25)/111;
  const[,opacity,a,c,e,g]=interpolateSample(back,sample.afterUpMs-gamesBackTiming.entry-delay);
  assert.ok(opacity>0);
  const row=[0,1,a,0,c,400*g,e,400*(1-e),g,0],quad=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]].map(p=>project(row,p));
  for(let i=0;i<4;i++)for(let axis=0;axis<2;axis++)assert.ok(Math.abs(quad[i][axis]-sample.quad[i][axis])<2.2,`${sample.tile} native${sample.frame} corner${i}.${axis}`);
 }
});
