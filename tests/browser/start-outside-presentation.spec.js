import {readFileSync} from 'node:fs';
import {test,expect,boot,navigationButton} from './phone.js';

const source=JSON.parse(readFileSync(new URL('../fixtures/measurements/start-customization/outside-dismiss-profile.json',import.meta.url)));
async function editor(page){
 await page.addInitScript(()=>{for(const type of ['pointerdown','pointermove','pointerup','click'])window.addEventListener(type,event=>Object.defineProperty(event,'timeStamp',{value:performance.now()}),true)});
 await page.clock.install();await boot(page);await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));
 const box=await page.locator('.native-start-phone').boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.clock.runFor(1600);await page.mouse.up();await page.clock.runFor(150);
 // The recognized hold's release-click suppression lasts400ms, independently
 // of the native outside tap being tested here.
 await page.clock.runFor(300);
 await expect(page.locator('.native-start')).toHaveAttribute('data-presented','true');
}
async function blank(page){await page.mouse.click(470,500)}
async function noOutsideOwner(page){
 expect(await page.locator('.native-start-grid').evaluate((grid,duration)=>grid.getAnimations({subtree:true}).some(a=>Math.abs(a.effect.getTiming().duration-duration)<.01),source.durationAfterCutMs)).toBe(false);
}

test('outside controls persist through the last native old frame and disappear at the first new frame',async({page},info)=>{
 await editor(page);await blank(page);
 await page.clock.runFor(source.presentationCutBoundsAfterReleaseMs[0]);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','true');
 await expect(page.getByRole('button',{name:'Unpin Phone',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Resize Phone',exact:true})).toBeVisible();
 await page.clock.runFor(source.presentationCutBoundsAfterReleaseMs[1]-source.presentationCutBoundsAfterReleaseMs[0]);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');await expect(page.locator('.native-start')).toHaveAttribute('data-presented','false');
 await expect(page.locator('.native-start-edit-control')).toHaveCount(0);await expect(page.locator('.page-phone')).toHaveCount(0);
 await info.attach('independent-native-outside-cut',{body:JSON.stringify({frames:[source.controlsEvidence.lastOldFrame,source.controlsEvidence.firstNewFrame],observedBounds:source.presentationCutBoundsAfterReleaseMs,cut:source.presentationCutMs,oldPixels:source.controlsEvidence.oldBrightPixels,newPixels:source.controlsEvidence.newBrightPixels}),contentType:'application/json'});
});

for(const mode of ['Back','navigation','density'])test(`${mode} cancels a pending outside cut without a stale outside exit`,async({page})=>{
 await editor(page);await blank(page);await page.clock.runFor(20);
 if(mode==='Back')await page.keyboard.press('Escape');
 if(mode==='navigation')await navigationButton(page,'Search').dispatchEvent('click');
 if(mode==='density')await page.evaluate(async()=>{const{setMoreTiles}=await import('/src/start-density.js');setMoreTiles(true)});
 await page.clock.runFor(900);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');await expect(page.locator('.native-start')).toHaveAttribute('data-presented','false');
 await expect(page.locator('.native-start-edit-control')).toHaveCount(0);await noOutsideOwner(page);
 if(mode==='navigation')await expect(page.locator('.home-session')).toBeHidden();
 await page.clock.runFor(400);await expect(page.locator('.native-start-edit-control')).toHaveCount(0);await noOutsideOwner(page);
});

test('a new tile contact during the outside lead cancels dismissal and keeps editing the new tile',async({page})=>{
 await editor(page);await blank(page);await page.clock.runFor(20);
 const tile=page.locator('.native-start-messages'),box=await tile.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.clock.runFor(100);await page.mouse.up();await page.clock.runFor(80);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','true');await expect(page.locator('.native-start')).toHaveAttribute('data-presented','true');
 await expect(tile).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('button',{name:'Resize Messaging',exact:true})).toBeVisible();await noOutsideOwner(page);
 await expect(page.locator('.page-messages')).toHaveCount(0);
});
