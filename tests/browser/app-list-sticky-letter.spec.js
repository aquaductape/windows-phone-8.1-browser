import {test,expect,boot,apps} from './phone.js';

// XDE_MD83FVgg0u, reference-assets/video-analysis/app-list. Source frame, its fitted
// scroll, and the letters' native tops: the pinned one rests at y33 until the next pushes it.
const poses=[
 {frame:133,scroll:38.973,letters:{a:33,b:166.03}},
 {frame:138,scroll:109.98,letters:{a:21.02,b:95.02}},
 {frame:142,scroll:219.021,letters:{b:33,c:133.98}},
 {frame:144,scroll:285.077,letters:{b:-6.08,c:67.92}},
 {frame:158,scroll:476.01,letters:{c:33}},
 {frame:205,scroll:628.975,letters:{c:20.03,d:94.03}}
];

test('the current letter stays pinned over the rows until the next letter pushes it out',async({page},info)=>{
 await boot(page);await apps(page);
 const pane=page.locator('.home-pane-apps'),display=await page.locator('.display').boundingBox();
 for(const {frame,scroll,letters} of poses){
  await pane.evaluate((el,top)=>{el.scrollTop=top},scroll);
  await info.attach(`source-frame-${frame}`,{body:await page.locator('.display').screenshot({path:info.outputPath(`frame-${frame}.png`)}),contentType:'image/png'});
  for(const [letter,top] of Object.entries(letters)){
   const box=await page.locator(`[data-letter="${letter}"]`).boundingBox();
   expect.soft(Math.abs(box.y-display.y-top),`frame ${frame} letter ${letter}`).toBeLessThanOrEqual(1);
  }
 }
 // Frame 158: Camera's icon and label are cut at y106, 73 px below the pinned top.
 await pane.evaluate(el=>{el.scrollTop=476.01});
 const at=(x,y)=>page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.closest('.native-app-item')?.getAttribute('aria-label')??null,[display.x+x,display.y+y]);
 expect(await at(200,105)).toBeNull();
 expect(await at(110,100)).toBeNull();
 expect(await at(200,106)).toBe('Camera');
});

test('a pinned letter opens the alphabet, and a jump aligns the chosen group from either direction',async({page})=>{
 await boot(page);await apps(page);
 const pane=page.locator('.home-pane-apps'),display=await page.locator('.display').boundingBox();
 for(const [from,letter] of [[476,'s'],[1700,'c']]){
  await pane.evaluate((el,top)=>{el.scrollTop=top},from);
  await page.mouse.click(display.x+117,display.y+64);
  await page.getByRole('button',{name:`Letter ${letter}`,exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Jump to letter'})).toHaveCount(0);
  const top=async locator=>(await locator.boundingBox()).y-display.y;
  expect(Math.abs(await top(page.locator(`[data-letter="${letter}"]`))-33)).toBeLessThanOrEqual(1);
  const first=page.locator('.native-app-column').getByRole('button',{name:letter==='s'?'Settings':'Calculator',exact:true});
  expect(Math.abs(await top(first)-107)).toBeLessThanOrEqual(1);
 }
});
