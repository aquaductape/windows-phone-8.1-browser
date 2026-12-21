import {readFileSync} from 'node:fs';
import {test,expect,boot,launch} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';
const native=JSON.parse(readFileSync(new URL('../fixtures/native-games-exit.json',import.meta.url)));
async function games(page){
 await boot(page);await launch(page,'Games','.native-games');
 // f46b7fb8 opens Collection first. The older exit fixture starts on Social.
 await page.mouse.move(408,455);await page.mouse.down();await page.mouse.move(52,455,{steps:18});await page.mouse.up();
 const avatars=page.locator('.games-avatars');await expect.poll(async()=>(await avatars.boundingBox()).x).toBe(139);
 await avatars.evaluate(image=>image.decode());
}
async function freeze(page,frame){await page.evaluate(async frame=>{window.gamesExitProbe?.();const{playGamesExit}=await import('/src/games-exit-motion.js');window.gamesExitProbe=playGamesExit(document.querySelector('.route-session[data-active="true"]'),{frame})},frame)}
async function point(page,selector,sourcePoint){return page.locator(selector).evaluate((el,[x,y])=>{
 const value=el.style.transform;el.style.transform='none';const base=el.getBoundingClientRect();el.style.transform=value;const q=new DOMPoint(x-base.x,y-base.y).matrixTransform(new DOMMatrix(value));return[base.x+q.x/q.w,base.y+q.y/q.w];
},sourcePoint)}

test('Games rest footer preserves the native black tint over the gradient',async({page},info)=>{
 await games(page);const image=readScreenshot(await page.locator('.display').screenshot()),samples=[];
 for(const sample of native.footerRest){
  const offset=(sample.y*image.width+sample.x)*image.channels,rgb=[...image.pixels.subarray(offset,offset+3)];
  for(let channel=0;channel<3;channel++)expect(Math.abs(rgb[channel]-sample.rgb[channel]),`native2919 footer(${sample.x},${sample.y}) channel${channel}`).toBeLessThanOrEqual(1);
  samples.push({...sample,actualRgb:rgb});
 }
 await info.attach('native-Games-rest-footer',{body:JSON.stringify({source:native.baseline,samples}),contentType:'application/json'});
});

test('Games uses the independently measured positive page/body plane and a separate footer below a fixed OS tray',async({page},info)=>{
 await games(page);
 for(const sample of native.grayPage){
  await freeze(page,sample.afterUpMs);const xs=sample.opaquePolygon.map(p=>p[0]);
  for(const[x,sourceX]of [[Math.min(...xs),0],[Math.max(...xs),480]]){
   const y=Math.max(...sample.opaquePolygon.filter(p=>p[0]===x).map(p=>p[1]));
   const actual=await point(page,'[data-games-exit-background]',[sourceX,800]);
   expect(Math.hypot(actual[0]-x-.5,actual[1]-y-.5),`native${sample.frame} gray-page corner`).toBeLessThan(2.2);
  }
  const body=native.body.find(s=>s.frame===sample.frame);
  if(body)for(const pair of body.points){const actual=await point(page,'.games-avatars',pair.source);expect(Math.hypot(...actual.map((v,i)=>v-pair.native[i])),`native${sample.frame} avatar point`).toBeLessThan(1.1)}
  const image=readScreenshot(await page.locator('.display').screenshot());
  const signal=whiteInk(image,{x:0,y:0,width:80,height:33},190);expect([signal.left,signal.top,signal.right,signal.bottom]).toEqual([24,7,53,26]);
 }
 for(const sample of native.battery.filter(s=>[2919,2931,2933,2949].includes(s.frame))){
  await freeze(page,Math.max(0,sample.afterUpMs));const image=readScreenshot(await page.locator('.display').screenshot()),ink=whiteInk(image,{x:350,y:0,width:60,height:33},190);
  const actual=[ink.left,ink.top,ink.right,ink.bottom];for(let i=0;i<4;i++)expect(Math.abs(actual[i]-sample.bounds[i]),`native${sample.frame} OS battery${i}`).toBeLessThanOrEqual(1);
 }
 for(const[time,top]of native.footer){await freeze(page,time);if(top!==null)expect((await page.locator('.native-games>footer').boundingBox()).y).toBeCloseTo(top,0);else await expect(page.locator('.native-games>footer')).toHaveCSS('opacity','0')}
 await page.evaluate(()=>window.gamesExitProbe());
 await info.attach('native-Games-actor',{body:JSON.stringify({graySamples:native.grayPage.map(s=>s.frame),bodySamples:native.body.map(s=>s.frame),source:native.recordingId}),contentType:'application/json'});
});

test('Games empty interval is literally black below the fixed tray even over the legacy green page backing',async({page})=>{
 await games(page);await page.locator('.page-games').evaluate(el=>{el.style.background='#008a00'});
 for(const frame of [208.9963,299.3115,320.1377]){
  await freeze(page,frame);const image=readScreenshot(await page.locator('.display').screenshot());let nonblack=0;
  for(let y=33;y<800;y++)for(let x=0;x<480;x++){const at=(y*image.width+x)*image.channels;if(image.pixels[at]||image.pixels[at+1]||image.pixels[at+2])nonblack++}
  expect(nonblack,`native black interval at${frame}ms`).toBe(0);
 }
 await page.evaluate(()=>window.gamesExitProbe());expect(await page.locator('.page-games').evaluate(el=>el.style.background)).toBe('rgb(0, 138, 0)');
});

test('cancel and reduced motion preserve the terminal hold until caller cleanup, then restore cached Games',async({page})=>{
 await games(page);const before=await page.locator('.native-games').evaluate(el=>({background:el.style.background,inert:el.inert,aria:el.getAttribute('aria-hidden'),tray:el.querySelector('.games-tray').style.visibility,footer:el.querySelector('footer').style.background,page:el.closest('.page').style.background}));
 await freeze(page,174.2701);await page.evaluate(()=>window.gamesExitProbe());
 const snapshot=()=>page.locator('.native-games').evaluate(el=>({background:el.style.background,inert:el.inert,aria:el.getAttribute('aria-hidden'),tray:el.querySelector('.games-tray').style.visibility,footer:el.querySelector('footer').style.background,page:el.closest('.page').style.background}));
 expect(await snapshot()).toEqual(before);expect(await page.locator('[data-games-exit-background],[data-games-exit-tray]').count()).toBe(0);
 await page.emulateMedia({reducedMotion:'reduce'});await page.evaluate(async()=>{const{playGamesExit}=await import('/src/games-exit-motion.js');window.gamesExitProbe=playGamesExit(document.querySelector('.route-session[data-active="true"]'))});
 expect(await page.evaluate(()=>window.gamesExitProbe.duration)).toBe(0);await page.evaluate(()=>window.gamesExitProbe.finished);
 await expect(page.locator('.native-games>h1')).toHaveCSS('opacity','0');expect(await page.locator('[data-games-exit-tray]').count()).toBe(1);
 await page.evaluate(()=>window.gamesExitProbe());expect(await snapshot()).toEqual(before);expect(await page.locator('[data-games-exit-background],[data-games-exit-tray]').count()).toBe(0);
 expect(await page.locator('.native-games>h1,.games-avatars,.native-games>footer').evaluateAll(es=>es.every(el=>!el.style.transform&&!el.style.opacity))).toBe(true);
});
