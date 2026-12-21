import {readFileSync,writeFileSync} from 'node:fs';

// Build-time source fitting only. No CV or decoding code ships to the browser.
const read=name=>JSON.parse(readFileSync(new URL('../reference-assets/navigation-replay/'+name,import.meta.url)));
const source=read('calculator-entry.json'),shapeSource=read('calculator-launch-shape.json'),clocks=read('calculator-launch-clocks.json');
const round=(value,places)=>Number(value.toFixed(places));
const shape=shapeSource.master.map(([dx,a,c,e,g])=>[dx,round(a,4),round(c,2),round(e,4),round(g,8)]);
shape[0]=[0,1,0,1,0];shape.push([180,-.15,-80,1.04,-.000625]);
const packed=clocks.map(({end,samples})=>{
 let time=0,x=0;
 return[end,samples.map(([t,next])=>{const ms=Math.round(t*10),value=(ms-time)*256+next-x;time=ms;x=next;return value.toString(36)}).join(',')];
});
const frames=new Set([1950,1952,1954,1956,1958,1960,1964,1968,1972,1978,1984]);
const entry=source.rows.filter(row=>frames.has(row.frame)).map(({ms,H})=>[round(ms-source.rows[0].ms,4),1,...H.slice(0,8).map((n,i)=>round(n,[4,4,2,4,4,2,8,8][i]))]);
entry[entry.length-1]=[entry.at(-1)[0],1,1,0,0,0,1,0,0,0];
writeFileSync(new URL('../src/app-launch-data.js',import.meta.url),
 '// Native9656 colored-quad camera fit, exact delta-packed0.1ms clocks; invisible edge-on endpoints inferred.\n'+
 'export const appShape='+JSON.stringify(shape)+';\n'+
 'export const appClocks='+JSON.stringify(packed)+';\n'+
 '// Native1950..1984 SIFT planes; originalPTS relative to first Calculator pixels.\n'+
 'export const calculatorEntry='+JSON.stringify(entry)+';\n');
