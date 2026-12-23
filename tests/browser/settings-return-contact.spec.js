import {test,expect,boot,navigationButton,settled} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

test('the first touch after flinging Applications opens photos+camera exactly once',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Open action center'}).click();
 await page.getByRole('button',{name:'ALL SETTINGS'}).click();await settled(page);
 const root=page.locator('.route-session[data-active=true] .native-setting-settings');
 await root.getByRole('button',{name:'applications',exact:true}).click();
 const photos=root.getByRole('button',{name:'photos+camera',exact:true});
 await photos.waitFor();await page.waitForTimeout(600);
 const cdp=await page.context().newCDPSession(page),touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
 // 6764deb6, steps 4/5. The compositor cancels the swiping pointer but
 // delivers a complete fresh touch on the now-stationary Photos label.
 const start=performance.now();
 for(const [at,y] of [[0,676],[43,651],[49,625],[74,600],[97,575],[122,549],[146,524],[170,499],[196,474],[220,448],[243,423],[268,398],[293,372],[317,347],[341,322],[366,296],[390,271]]){
  await page.waitForTimeout(Math.max(0,start+at-performance.now()));await touch(at?'touchMove':'touchStart',270,y);
 }
 await touch('touchEnd');await page.waitForTimeout(1131);
 expect(await page.evaluate(()=>document.elementFromPoint(85,397)?.closest('button')?.textContent)).toBe('photos+camera');
 await touch('touchStart',85,397);await page.waitForTimeout(90);await touch('touchEnd');
 await expect(page.locator('.route-session[data-active=true] .native-setting-photo-settings')).toBeVisible();
 await settled(page);await navigationButton(page,'Back').click();
 await expect(photos).toBeVisible();await expect(root.getByRole('button',{name:'system',exact:true})).toBeVisible();
});

for(const height of [884,1254])test(`Settings rows still tilt after two Back returns at viewport height ${height}`,async({page},info)=>{
 await page.setViewportSize({width:480,height});
 await boot(page);await page.getByRole('button',{name:'Open action center'}).click();
 await page.getByRole('button',{name:'ALL SETTINGS'}).click();
 const system=page.locator('.route-session[data-active="true"] .native-setting-settings');
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
 // 1094f659: three original paths after consecutive Back presses.
 const paths=[['theme',32,214,38,216,498,240,35],['theme',31,214,36,215,460,230,35],['ringtones',40,301,46,301,410,270,34]];
 for(const [i,[route,x,y,mx,my,moveAt,afterMove,nativeLeft]] of paths.entries()){
  await expect(system).toBeVisible();await settled(page);
  // The column return can still be painting when the root becomes visible.
  await expect.poll(()=>system.locator('button[data-list-item]').first().evaluate(e=>Math.round(e.getBoundingClientRect().left))).toBe(22);
  await page.waitForTimeout(450);
  const region={x:16,y:y-20,width:340,height:46};
  const ink=async(label)=>whiteInk(readScreenshot(await page.screenshot({path:info.outputPath(i+'-'+label+'.png')})),region);
  const rest=await ink('rest');
  const row=system.getByRole('button',{name:route==='ringtones'?/ringtones\+sounds/:/start\+theme/});
  await row.evaluate(row=>row.addEventListener('pointerdown',()=>{window.rowAtDown=getComputedStyle(row).transform},{once:true}));
  if(i===1)await touch('touchStart',x,y);
  else{await page.mouse.move(x,y);await page.mouse.down()}
  expect(await page.evaluate(()=>window.rowAtDown)).toBe('none');
  await page.waitForTimeout(moveAt);
  if(i===1)await touch('touchMove',mx,my);else await page.mouse.move(mx,my);
  const movedAt=Date.now();await page.waitForTimeout(95);
  const held=await ink('held');
  expect(Math.abs(rest.left-24)).toBeLessThanOrEqual(2);
  expect(Math.abs(held.left-nativeLeft),`visit ${i+1}: compare the actual label to its held native frame`).toBeLessThanOrEqual(2);
  // At +40 ms in 1094f659 the label is still in the position of the actual
  // finger. A canned short-tap animation used to flatten Ringtones on release.
  await row.evaluate(row=>{
   const label=row.querySelector('b'),held=label.getBoundingClientRect().left;
   row.addEventListener('click',()=>{const start=performance.now();const offsets=[];
    window.releasedRowTrace=new Promise(resolve=>{
     function frame(){const elapsed=performance.now()-start;
      if(elapsed<68)offsets.push(Math.abs(label.getBoundingClientRect().left-held));
      if(elapsed<68)requestAnimationFrame(frame);else resolve(offsets)}
     requestAnimationFrame(frame);
    });
   },{once:true});
  });
  await page.waitForTimeout(Math.max(0,afterMove-(Date.now()-movedAt)));
  if(i===1)await touch('touchEnd');else await page.mouse.up();
  const offsets=await page.evaluate(()=>window.releasedRowTrace);
  expect(offsets?.length).toBeGreaterThan(0);expect(Math.max(...offsets)).toBeLessThan(1);
  await expect(page.locator('.route-session[data-active="true"] .native-setting-'+route)).toBeVisible();
  await settled(page);await navigationButton(page,'Back').click();
 }
});
