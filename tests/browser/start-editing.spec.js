import {test,expect,boot,navigationButton,settled} from './phone.js';

async function hold(page,name='Phone'){
 const tile=page.locator('.native-start-grid').getByRole('button',{name,exact:true});
 const box=await tile.boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await page.mouse.down();
 // Native stationary touch enters edit after1000ms (first visible sample1056ms).
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','true',{timeout:1800});
 await page.mouse.up();
 return tile;
}
async function noOverlaps(page){
 const boxes=await page.locator('.native-start-tile').evaluateAll(tiles=>tiles.map(tile=>{
  const r=tile.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};
 }));
 for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
  const a=boxes[i],b=boxes[j];
  expect(a.x+a.width<=b.x+.5||b.x+b.width<=a.x+.5||a.y+a.height<=b.y+.5||b.y+b.height<=a.y+.5,`tiles${i}/${j} overlap`).toBe(true);
 }
}

test('holding a tile edits Start; resize persists through Back and an app round trip',async({page})=>{
 await boot(page);
 await hold(page);
 await expect(page.locator('.page-phone')).toHaveCount(0);
 await page.getByRole('button',{name:'Resize Phone',exact:true}).click();
 await expect(page.locator('.native-start-phone')).toHaveClass(/native-start-size-small/);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
 await expect.poll(async()=> (await page.locator('.native-start-phone').boundingBox()).width).toBeCloseTo(99,0);
 await noOverlaps(page);
 await page.getByRole('button',{name:'Phone',exact:true}).click();
 await expect(page.locator('.page-phone')).toBeVisible();
 await settled(page);
 await navigationButton(page,'Start').click();
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 await settled(page);
 await expect.poll(async()=> (await page.locator('.native-start-phone').boundingBox()).width).toBeCloseTo(99,0);
});

test('growing to a wide tile reflows collisions without overlaps, and unpin removes only that tile',async({page})=>{
 await boot(page);
 await hold(page);
 const resize=page.getByRole('button',{name:'Resize Phone',exact:true});
 await resize.click();await resize.click();
 await expect(page.locator('.native-start-phone')).toHaveClass(/native-start-size-wide/);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
 await expect.poll(async()=> (await page.locator('.native-start-phone').boundingBox()).width).toBeCloseTo(432,0);
 await noOverlaps(page);
 await hold(page);
 await page.getByRole('button',{name:'Unpin Phone',exact:true}).click();
 await expect(page.locator('.native-start-phone')).toHaveCount(0);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','true');
 await expect(page.getByRole('button',{name:/^Unpin /})).toHaveCount(0);
 const messaging=page.locator('.native-start-messages'),box=await messaging.boundingBox();
 // Native edit mode deliberately wobbles the button; a physical click uses its
 // current centre rather than waiting for an intentionally moving target.
 await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
 await expect(messaging).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('.page-messages')).toHaveCount(0);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
 await expect(page.locator('.native-start-tile')).toHaveCount(12);
 await expect(page.locator('.native-start-messages')).toHaveCount(1);
});

test('moving before the hold deadline cancels edit and suppresses the release click',async({page})=>{
 await boot(page);
 const box=await page.locator('.native-start-phone').boundingBox();
 const x=box.x+box.width/2,y=box.y+box.height/2;
 await page.mouse.move(x,y);await page.mouse.down();
 await page.mouse.move(x,y+60,{steps:8});
 await page.waitForTimeout(1100);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
 await page.mouse.up();
 await expect(page.locator('.page-phone')).toHaveCount(0);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
});

test('Back while a tile is still held releases pointer capture before normal navigation',async({page})=>{
 await boot(page);
 const box=await page.locator('.native-start-phone').boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','true',{timeout:1800});
 await page.keyboard.press('Escape');
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
 await page.mouse.up();
 await page.mouse.move(400,400);
 await expect(page.locator('.home-pager')).not.toHaveClass(/home-dragging/);
 await expect(page.locator('.page-phone')).toHaveCount(0);
 await page.getByRole('button',{name:'All apps',exact:true}).click();
 await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');
});

test('a source-duration hold released before its delayed timer still enters edit and suppresses the click',async({page})=>{
 await page.addInitScript(()=>{
  const native=window.setTimeout.bind(window);
  window.setTimeout=(fn,delay,...args)=>native(fn,delay>900&&delay<=1000?delay+2000:delay,...args);
  window.__holdEvents=[];
  for(const type of ['pointerdown','pointerup'])window.addEventListener(type,event=>window.__holdEvents.push({type,stamp:event.timeStamp,id:event.pointerId}),true);
 });
 await boot(page);
 const box=await page.locator('.native-start-phone').boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
 const input=await page.context().newCDPSession(page),timestamp=await page.evaluate(()=>Date.now()/1000);
 await input.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,button:'none',buttons:0});
 await input.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1,timestamp});
 await page.waitForTimeout(1010);
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
 await input.send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1,timestamp:timestamp+1.003});
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','true');
 await expect(page.locator('.native-start-phone')).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('.page-phone')).toHaveCount(0);
 const events=await page.evaluate(()=>window.__holdEvents);
 expect(Math.abs(events[1].stamp-events[0].stamp-1003)).toBeLessThanOrEqual(.2);
 expect(await page.locator('.native-start-grid').evaluate((grid,id)=>grid.hasPointerCapture(id),events[0].id)).toBe(false);
 await input.detach();await navigationButton(page,'Back').click();
 await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
});

test('edge scrolling keeps the lifted tile under the pointer and uses the scrolled drop target',async({page})=>{
 await boot(page);
 const surface=page.locator('.home-pane-start');
 await surface.evaluate(element=>{element.scrollTop=element.scrollHeight});
 const initialScroll=await surface.evaluate(element=>element.scrollTop);
 const tile=await hold(page,'Calendar');
 await expect.poll(async()=> (await tile.boundingBox()).width).toBeCloseTo(210,0);
 const box=await tile.boundingBox(),x=box.x+box.width/2;
 await page.mouse.move(x,box.y+box.height/2);await page.mouse.down();
 await page.mouse.move(x,55);
 await expect.poll(()=>surface.evaluate(element=>element.scrollTop)).toBeLessThan(initialScroll-120);
 const lifted=await tile.boundingBox();
 expect(lifted.y+lifted.height/2).toBeCloseTo(55,-1);
 await page.mouse.up();
 await expect(page.locator('[data-tile-id="calendar"]')).toHaveCSS('top','0px');
 await expect(page.locator('.native-start')).toHaveAttribute('data-dragging','false');
});
