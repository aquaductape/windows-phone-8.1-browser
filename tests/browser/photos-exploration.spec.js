import {test,expect,boot,navigationButton,settled} from './phone.js';

test('Photos keeps an empty library while Start cycles its sample photos; Camera Roll tilts and Back returns to Albums',async({page})=>{
 await boot(page);
 await expect(page.locator('.native-start-photo-scene img').first()).toBeAttached();
 await page.getByRole('button',{name:'Photos',exact:true}).click();await settled(page);
 const hub=page.locator('.route-session[data-active=true] .photo-hub');
 await expect(hub.locator('.photo-pane[aria-hidden=false]')).toHaveText("Snap some pictures and they'll show up here.");
 await expect(page.locator('.splash')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'camera',exact:true})).toHaveCount(0);
 // Native inactive pivots (albums, favorites) peak at #666 on black, like Settings and Phone.
 await expect(hub.locator('.photo-tabs button:not(.selected)').first()).toHaveCSS('color','rgb(102, 102, 102)');
 // bdea7162: pan to Albums, hold near the Camera Roll corner, move seven pixels.
 const c=await page.context().newCDPSession(page);
 const touch=(type,x,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
 await touch('touchStart',412,416);for(let x=392;x>=72;x-=20)await touch('touchMove',x,416);await touch('touchEnd');
 const tile=hub.getByRole('button',{name:'Camera Roll'});
 await expect(tile).toBeVisible();
 await expect.poll(()=>tile.boundingBox().then(b=>b&&[b.x,b.y,b.width,b.height].map(Math.round))).toEqual([24,203,210,210]);
 await touch('touchStart',37,226);await touch('touchMove',44,229);
 await expect(tile).toHaveAttribute('data-control-contact','');await expect(tile).not.toHaveCSS('transform','none');
 await touch('touchEnd');await expect(hub.getByRole('heading',{name:'camera roll'})).toBeVisible();
 await expect(hub.locator('header p')).toBeHidden();
 await navigationButton(page,'Back').click();await expect(tile).toBeVisible();await expect(hub.locator('.photo-tabs button').first()).toHaveText('albums');
 await hub.getByRole('button',{name:'favorites',exact:true}).click();
 await expect(hub.getByRole('button',{name:'learn more'})).toBeVisible();
 await hub.getByRole('button',{name:'learn more'}).click();
 const setup=page.locator('.ie-setup');
 await expect(setup.getByRole('heading',{name:'Use recommended Internet Explorer settings?'})).toBeVisible();
 await setup.getByRole('button',{name:'custom',exact:true}).click();
 await setup.getByRole('button',{name:'Data Sense savings'}).click();
 await expect(setup.getByRole('button',{name:'automatic'})).toHaveAttribute('aria-pressed','true');
 // The native Back button from this expanded picker returns to the first-run question.
 await navigationButton(page,'Back').click();await expect(setup.getByRole('button',{name:'recommended'})).toBeVisible();
});

test('a held Photos swipe moves its current body and title separately, and a second swipe advances the pending destination',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Photos',exact:true}).click();
 const hub=page.locator('.route-session[data-active=true] .photo-hub');
 const pane=tab=>hub.locator('.photo-pane[data-tab="'+tab+'"]');
 await expect(pane('all')).toBeVisible();await settled(page);
 const title=hub.locator('.photo-tabs button').first(),rest=await title.boundingBox();
 await page.mouse.move(410,417);await page.mouse.down();await page.mouse.move(350,417);
 await expect.poll(()=>pane('all').boundingBox().then(r=>r&&Math.round(r.x))).toBe(-60);
 const held=await title.boundingBox();
 expect(Math.round(rest.x-held.x)).toBeCloseTo(8,0);
 await expect(pane('albums')).toBeHidden();
 await page.mouse.up();await expect.poll(()=>pane('all').boundingBox().then(r=>r&&Math.round(r.x))).toBe(0);
 for(let i=0;i<2;i++){
  await page.mouse.move(410,417);await page.mouse.down();await page.mouse.move(70,417,{steps:5});await page.mouse.up();
  if(!i)await page.waitForTimeout(90);
 }
 await expect(title).toHaveText('favorites');await expect(pane('favorites')).toBeVisible();
 await expect(hub.getByRole('button',{name:'learn more'})).toBeVisible();
});

test('OneDrive opens its account prompt from the Photos album and Cancel keeps the OneDrive task',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Photos',exact:true}).click();
 const hub=page.locator('.route-session[data-active=true] .photo-hub');
 await hub.getByRole('button',{name:'albums',exact:true}).click();
 await hub.getByRole('button',{name:'OneDrive',exact:true}).click();
 const prompt=page.getByRole('alertdialog',{name:'Microsoft account required'});
 await expect(prompt).toBeVisible();await prompt.getByRole('button',{name:'cancel',exact:true}).click();
 await expect(page.locator('.route-session[data-active=true] .drive-files')).toBeVisible();
 // e7cfbf38: after a cold launch one more automatic sign-in request follows Cancel.
 await expect(prompt).toBeVisible();await navigationButton(page,'Back').click();
 await expect(page.getByRole('button',{name:/The folder can't be displayed/})).toBeEnabled();
 await navigationButton(page,'Back').click();await expect(hub.locator('.photo-tabs button').first()).toHaveText('albums');
});

test('IE keeps custom first-run choices after reload without changing host browser preferences',async({page})=>{
 await boot(page);
 const launch=()=>page.getByRole('button',{name:'Internet Explorer',exact:true}).click();
 await launch();const setup=page.locator('.ie-setup');
 await setup.getByRole('button',{name:'custom',exact:true}).click();
 await setup.getByRole('checkbox',{name:/Send browsing history/}).click();
 await setup.getByRole('button',{name:'Data Sense savings'}).click();
 await setup.getByRole('button',{name:'high',exact:true}).click();
 await expect(setup.getByText(/heavily compress pictures/)).toBeVisible();
 await expect(setup.getByText(/Tap Override/)).toBeVisible();
 await setup.getByRole('button',{name:'done',exact:true}).click();
 await expect(page.locator('.ie-toolbar')).toBeVisible();
 await page.reload();await launch();
 await expect(page.locator('.ie-toolbar')).toBeVisible();await expect(setup).toHaveCount(0);
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('wp81.browser.preferences')))).toEqual({savings:'high',checks:[false,true,true]});
});
