import {readFileSync} from 'node:fs';
import {test,expect,boot,apps,navigationButton,settled} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

const native=JSON.parse(readFileSync(new URL('../fixtures/native-shell-preferences.json',import.meta.url)));
const near=(actual,expected,label,tolerance=1)=>expect(Math.abs(actual-expected),`${label}: ${actual}, native ${expected}`).toBeLessThanOrEqual(tolerance);
const rgb=(image,x,y)=>[...image.pixels.subarray((y*image.width+x)*image.channels,(y*image.width+x)*image.channels+3)];
async function theme(page){
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();await settled(page);
 await page.locator('.settings-native-list>button').filter({hasText:'start+theme'}).click();await settled(page);
}
test.use({reducedMotion:'reduce'});

test('Light background survives leaving Settings and colors Start, Apps and shell glyphs',async({page})=>{
 await boot(page);await theme(page);
 await page.locator('.setting-choice').first().click();await page.getByRole('dialog',{name:'BACKGROUND',exact:true}).getByRole('button',{name:'light',exact:true}).click();
 await navigationButton(page,'Start').click();await settled(page);
 await expect(page.locator('.phone')).toHaveAttribute('data-theme','light');
 await expect(page.locator('.native-start')).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(page.locator('.native-start-phone')).toHaveCSS('background-color','rgb(62, 101, 255)');
 await expect(page.locator('.navigation-bar')).toHaveCSS('background-color','rgb(0, 0, 0)');
 await expect(page.locator('.display>.status-bar')).toHaveCSS('color','rgb(102, 102, 102)');
 const image=readScreenshot(await page.locator('.display').screenshot());
 expect(rgb(image,240,150)).toEqual(native.lightStart.background);
 await page.locator('.home-pane-start').evaluate(el=>{el.scrollTop=el.scrollHeight});
 await expect(page.locator('.native-all-apps>img')).toHaveCSS('filter','invert(1)');
 await apps(page);await expect(page.locator('.native-apps')).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(page.locator('.native-app-name').first()).toHaveCSS('color','rgb(0, 0, 0)');
 await expect(page.locator('.native-app-search-button>img')).toHaveCSS('filter','invert(1)');
});

test('compact Apps retain native52px icons,64px pitch and32px label ink; Off restores normal metrics',async({page},info)=>{
 await boot(page);await theme(page);await page.getByRole('switch',{name:'Show more Tiles',exact:true}).click();
 await navigationButton(page,'Start').click();await settled(page);await apps(page);
 await expect(page.locator('.native-apps')).toHaveAttribute('data-more-tiles','true');
 const rows=page.locator('.native-app-column button');
 for(let i=0;i<11;i++){
  const row=rows.nth(i),box=await row.boundingBox();near(box.x,native.compactApps.left,`row${i} x`);near(box.y,57+i*64,`row${i} y`);near(box.height,52,`row${i} height`);
  const icon=row.locator('.native-app-tile');if(await icon.count()){const b=await icon.boundingBox();near(b.width,52,`row${i} icon`);near((await row.locator('.native-app-name').boundingBox()).x,154,`row${i} label`)}else near(box.width,52,`row${i} letter`);
 }
 await expect(page.locator('.native-app-item').first()).toHaveCSS('font-size','32px');
 const image=readScreenshot(await page.locator('.display').screenshot()),measurements=[];
 for(const row of native.labelInk){
  const ink=whiteInk(image,{x:150,y:row.top,width:330,height:52},120);measurements.push({name:row.name,actual:ink,native:row.ink});
  for(const key of ['left','top','right','bottom'])near(ink[key],row.ink[key],`${row.name} ${key}`,2);
  const icon=whiteInk(image,{x:87,y:row.top,width:52,height:52},120);
  for(const key of ['left','top','right','bottom'])near(icon[key],row.icon[key],`${row.name} icon ${key}`,2);
 }
 await info.attach('compact-apps-native-ink',{body:JSON.stringify(measurements,null,2),contentType:'application/json'});
 await navigationButton(page,'Start').click();await settled(page);await theme(page);
 await page.getByRole('switch',{name:'Show more Tiles',exact:true}).click();await navigationButton(page,'Start').click();await settled(page);await apps(page);
 await expect(page.locator('.native-apps')).toHaveAttribute('data-more-tiles','false');
 for(let i=0;i<3;i++){const b=await rows.nth(i).boundingBox();near(b.x,86,`normal row${i} x`,.1);near(b.y,57+i*74,`normal row${i} y`,.1);near(b.height,62,`normal row${i} height`,.1)}
 near((await page.locator('.native-app-item .native-app-name').first().boundingBox()).x,165,'normal label x',.1);
});

test('scrolled Start paints behind its transparent tray without moving the native bottom anchors',async({page})=>{
 await boot(page);
 // Reconstruct only the independently visible final6c anchors, not its gestures.
 await page.evaluate(async()=>{
  const {setStartLayout}=await import('/src/start-density.js');
  setStartLayout([
   ['phone',0,0,'medium'],['messages',2,0,'small'],['browser',3,0,'small'],['mail',0,7,'small'],['store',3,1,'small'],['people',0,2,'medium'],['music',2,2,'small'],['games',3,2,'small'],['office',2,3,'small'],['onenote',3,3,'small'],['calendar',0,8,'wide'],['kidcorner',1,4,'small'],['photos',0,5,'wide']
  ].map(([id,column,row,size])=>({id,column,row,size})));
 });
 await page.locator('.home-pane-start').evaluate(el=>{el.scrollTop=448});
 for(const[id,top]of Object.entries(native.scrolledStart.tops))near((await page.locator(`.native-start-${id}`).boundingBox()).y,top,`${id} top`,.1);
 await expect(page.locator('.display>.status-bar')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
 const image=readScreenshot(await page.locator('.display').screenshot());
 expect(rgb(image,250,10)).toEqual([235,60,0]);
 expect(rgb(image,360,10)).toEqual([128,57,123]);
 expect(await page.locator('.home-pane-start').evaluate(el=>el.scrollTop)).toBe(448);
});
