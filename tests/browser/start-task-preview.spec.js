import {readFileSync} from 'node:fs';
import {test,expect,boot,navigationButton,settled} from './phone.js';
import {readScreenshot} from './png-ink.js';

const native=readScreenshot(readFileSync(new URL('../fixtures/shell-controls/start-photo-card.png',import.meta.url)));
async function longBack(page){
  const box=await navigationButton(page,'Back').boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
  await expect.poll(()=>page.locator('.task-stage').evaluate(el=>el.getAnimations().length)).toBe(0);
  return page.locator('.task-card[data-task="start"]');
}

// Sample the gradient, cell colors and projected faces; a correct asset URL alone
// cannot detect a hidden slide or a reset animation inside the snapshot.
const pose=start=>[...start.querySelectorAll('.native-start-photo-scene,.native-start-photo-scene img,.native-people-mosaic i')].map(el=>{
  const s=getComputedStyle(el);return [s.visibility,s.transform,s.translate,s.backgroundColor];
});
const screenshot=async page=>readScreenshot(await page.locator('main>.display').screenshot());

test('a scrolled WVGA Start card freezes the actual People and Photos faces at their recorded crop',async({page})=>{
  await boot(page);await page.mouse.move(258,412);await page.mouse.wheel(0,161);
  const start=page.locator('.home-pane-start .native-start');await expect.poll(()=>page.locator('.home-pane-start').evaluate(el=>el.scrollTop)).toBe(161);
  // Native 6bff8974 frames 0 and 2310. Seek the matching original photograph;
  // the live OS's independently scheduled People cells need not have our phase.
  await start.evaluate(async el=>{
    const animations=el.getAnimations({subtree:true});
    animations.forEach(a=>a.pause());
    // pause() takes effect on a presentation frame. Seek only once the hold
    // is committed, so both sides of the snapshot see the same People face.
    await Promise.all(animations.map(a=>a.ready));animations.forEach(a=>{a.currentTime=12700});
  });
  const original=await start.evaluate(pose),card=await longBack(page);
  const copy=card.locator('.native-start');expect(await copy.evaluate(pose)).toEqual(original);
  expect(await card.locator('.task-preview').boundingBox()).toMatchObject({x:110,y:184,height:432});
  expect(await card.locator('.home-pane-start').evaluate(el=>el.scrollTop)).toBe(161);
  const actual=await screenshot(page);let error=0;
  for(let y=0;y<native.height;y++)for(let x=0;x<native.width;x++)for(let c=0;c<3;c++)
    error+=Math.abs(actual.pixels[((501+y)*actual.width+238+x)*actual.channels+c]-native.pixels[(y*native.width+x)*native.channels+c]);
  expect(error/(native.width*native.height*3),'photo in the native settled card').toBeLessThan(7);
  await card.getByRole('button',{name:'Return to Start'}).click();
  await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
  expect(await start.evaluate(pose)).toEqual(original);
});

test('a tall themed viewport keeps its palette, live tile phase, and visible app-list arrow in its Start card',async({page})=>{
  await page.setViewportSize({width:480,height:1247});await boot(page);
  await page.getByRole('button',{name:'Open action center'}).click();await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
  await page.locator('.settings-native-list>button').filter({hasText:'start+theme'}).click();
  const field=label=>page.locator('.setting-field').filter({has:page.getByText(label,{exact:true})}).getByRole('button');
  await field('Background').click();await page.getByRole('button',{name:'light',exact:true}).click();
  await field('Accent color').click();await page.getByRole('button',{name:'crimson',exact:true}).click();await expect(page.getByRole('dialog',{name:'ACCENTS'})).toBeHidden();
  await navigationButton(page,'Start').click();await expect(page.locator('.home-session')).toBeVisible();await settled(page);
  const source=page.locator('main > .display > .content .home-pane-start .native-start'),arrow=await source.locator('.native-all-apps').boundingBox();
  const card=await longBack(page),preview=await card.locator('.task-preview').boundingBox(),copy=await card.locator('.native-all-apps').boundingBox();
  const img=await screenshot(page);
  expect([...img.pixels.subarray(40*img.width*img.channels,40*img.width*img.channels+3)]).toEqual([113,0,25]);
  expect(await card.locator('.phone').getAttribute('data-theme')).toBe('light');
  expect(copy.y).toBeCloseTo(preview.y+arrow.y*.54,0);
  expect(copy.y+copy.height).toBeLessThan(preview.y+preview.height);
  const play=()=>source.locator('.native-start-photo-scene').first().evaluate(el=>el.getAnimations()[0].playState);
  await expect.poll(play).toBe('paused');
  await card.getByRole('button',{name:'Return to Start'}).click();
  await expect.poll(play).toBe('running');
});
