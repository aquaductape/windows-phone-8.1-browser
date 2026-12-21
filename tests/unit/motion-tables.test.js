import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {parseAst} from 'vite';
import {motionTables} from '../../tools/motion-tables.mjs';

test('production packing reproduces every motion table export, including signs and floating precision',async()=>{
  const src=new URL('../../src/',import.meta.url), decoder=new URL('motion-rows.js',src).href;
  const plugin=motionTables();
  const evaluate=async code=>import('data:text/javascript;base64,'+Buffer.from(code.replaceAll('import.meta.env.DEV','false')).toString('base64'));
  let packedCount=0;
  for(const name of (await readdir(src)).filter(n=>n.endsWith('-data.js'))){
    const file=new URL(name,src);
    const original=await readFile(file,'utf8');
    const packed=plugin.transform.call({parse:parseAst},original,file.pathname);
    if(!packed)continue;
    packedCount++;
    const before=await evaluate(original);
    const after=await evaluate(packed.replace("'./motion-rows.js'",JSON.stringify(decoder)));
    assert.deepEqual({...after},{...before},name);
  }
  assert.ok(packedCount>0,'Expected production tables to exercise the decoder');
});

test('module-level packing preserves negative zero, sampled slopes and computed cells',async()=>{
  const table=Array.from({length:96},(_,i)=>`[${i * 1.25},${i * i / 4},${i%5===0?'-0':'0'}]`).join(',');
  const code=`export const rows=[${table}]; export const computed=[[Date.now(),1],[2,3],[3,4]];`;
  const plugin=motionTables(), packed=plugin.transform.call({parse:parseAst},code,'/src/component.jsx');
  assert.match(packed,/decodeMotionRows\(96,/);
  assert.ok(packed.includes('[[Date.now(),1],[2,3],[3,4]]'));
  const decoder=new URL('../../src/motion-rows.js',import.meta.url).href;
  const after=await import('data:text/javascript;base64,'+Buffer.from(packed.replace("'./motion-rows.js'",JSON.stringify(decoder))).toString('base64'));
  for(let i=0;i<96;i++)assert.deepEqual(after.rows[i],[i*1.25,i*i/4,i%5===0?-0:0]);
});
