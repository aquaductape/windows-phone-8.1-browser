import {readFileSync} from 'node:fs';
import {test,expect,boot,navigationButton} from './phone.js';
const source=JSON.parse(readFileSync(new URL('../fixtures/native-start-return.json',import.meta.url)));

test('production incoming feather retains independent native colored corners in both return directions',async({page},info)=>{
 await boot(page);const results=[];
 for(const sample of source.samples){
  await page.evaluate(async({kind,time})=>{window.returnProbe?.();const{playStartFeather}=await import('/src/start-feather.js');window.returnProbe=playStartFeather(kind,{time})},{kind:sample.kind,time:sample.timeMs});
  const quad=await page.locator(`.native-start-${sample.tile}`).evaluate(tile=>{
   const box=tile.parentElement.getBoundingClientRect(),m=new DOMMatrix(getComputedStyle(tile).transform);
   return[[0,0],[tile.offsetWidth,0],[tile.offsetWidth,tile.offsetHeight],[0,tile.offsetHeight]].map(([x,y])=>{const p=new DOMPoint(x,y).matrixTransform(m);return[box.x+p.x/p.w,box.y+p.y/p.w]});
  });
  for(let p=0;p<4;p++)for(let axis=0;axis<2;axis++)expect(Math.abs(quad[p][axis]-sample.quad[p][axis]),`${sample.kind} native${sample.frame}/${sample.tile}.${p}.${axis}`).toBeLessThanOrEqual(sample.tolerance);
  results.push({kind:sample.kind,frame:sample.frame,tile:sample.tile,actual:quad,native:sample.quad});
 }
 await page.evaluate(()=>window.returnProbe?.());
 await info.attach('original-native-incoming-corners',{body:JSON.stringify(results,null,2),contentType:'application/json'});
});

for(const light of [false,true])test(`physical Start from ${light?'Light':'Dark'} Theme reaches the original native late tile bounds`,async({page})=>{
 await page.clock.install();await boot(page,'/?inspect=settings&view=theme');await page.clock.runFor(1300);
 if(light)await page.evaluate(async()=>{const{setBackground}=await import('/src/phone-preferences.js');setBackground('light')});
 await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 await navigationButton(page,'Start').dispatchEvent('click');await page.clock.runFor(light?745.0647:744.0638);
 const expected={phone:light?[26,56,210,211]:[25,56,211,211],browser:[357,56,99,99]};
 for(const[name,bounds]of Object.entries(expected)){
  const box=await page.locator(`.native-start-${name}`).boundingBox();for(const[i,key]of ['x','y','width','height'].entries())expect(Math.abs(box[key]-bounds[i]),`${name} ${key} at native~744ms`).toBeLessThanOrEqual(2);
 }
 await page.clock.runFor(160);await expect(page.locator('.native-start-phone')).toHaveCSS('transform','none');
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
});
