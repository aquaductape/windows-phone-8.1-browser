import {test,expect,boot,navigationButton,settled} from './phone.js';

async function applicationList(page){
 await boot(page);await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
 await page.getByRole('button',{name:'applications',exact:true}).click();
 return page.locator('.route-session[data-active=true] .settings-native-list');
}
test('Photos settings, its picture chooser and the live Start tile agree after navigation',async({page})=>{
 const list=await applicationList(page);await list.getByRole('button',{name:'photos+camera'}).click();await settled(page);
 const view=page.locator('.route-session[data-active=true] .application-settings');
 const button=name=>view.getByRole('button',{name,exact:true});
 await button('all photos').click();
 await expect(view.getByRole('option')).toHaveText(['all photos','favorite photos','single photo']);
 await view.getByRole('option',{name:'single photo'}).click();await button('choose photo').click();
 const chooser=page.locator('.app-settings-subpage');
 await expect(chooser.getByText('CHOOSE PICTURE',{exact:true})).toBeVisible();
 await expect(chooser.getByText("Snap some pictures and they'll show up here.")).toBeVisible();
 await expect.poll(()=>chooser.boundingBox().then(r=>Math.round(r.y))).toBe(32);
 await navigationButton(page,'Back').click();await expect(button('single photo')).toBeVisible();
 await button('single photo').click();await view.getByRole('option',{name:'favorite photos'}).click();
 // 292bd0bd: the finger lands on the geographic-tag checkbox and hands its
 // implicit capture to the scroller. The drag must neither stop nor check it.
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:290,y,id:1}]});
 await touch('touchStart',672);for(let i=1;i<=16;i++){await page.waitForTimeout(22);await touch('touchMove',672-370*i/16)}await touch('touchEnd');
 await expect(button('reset camera')).toBeInViewport();
 await expect(view.getByRole('checkbox',{name:'Use location info'})).not.toBeChecked();
 await expect(view.getByRole('button',{name:'OneDrive turned off'})).toBeDisabled();
 await view.getByRole('button',{name:'apps 0 installed'}).click();
 await expect(page.locator('.app-settings-subpage').getByText('AUTO UPLOAD',{exact:true})).toBeVisible();
 await navigationButton(page,'Back').click();await expect(button('favorite photos')).toBeInViewport();
 await navigationButton(page,'Back').click();await expect(list.getByRole('button',{name:'photos+camera'})).toBeVisible();
 await list.getByRole('button',{name:'photos+camera'}).click();await expect(button('favorite photos')).toBeVisible();
 await navigationButton(page,'Start').click();await settled(page);
 const tile=page.locator('.native-start [data-tile-id="photos"]');await tile.scrollIntoViewIfNeeded();
 await expect(tile).toContainText('Photos');await expect(tile.locator('.native-start-photo-scene')).toHaveCount(0);
});
test('Search settings keep SafeSearch local, and Back closes its list before leaving the page',async({page})=>{
 const list=await applicationList(page);await list.getByRole('button',{name:'search',exact:true}).click();
 const view=page.locator('.route-session[data-active=true] .application-settings');
 await view.getByRole('button',{name:'moderate',exact:true}).click();await expect(view.getByRole('option')).toHaveText(['off','moderate','strict']);
 await navigationButton(page,'Back').click();await expect(view.getByRole('listbox')).toHaveCount(0);
 await view.getByRole('button',{name:'moderate',exact:true}).click();await view.getByRole('option',{name:'strict'}).click();
 await navigationButton(page,'Back').click();await list.getByRole('button',{name:'search',exact:true}).click();
 await expect(view.getByRole('button',{name:'strict',exact:true})).toBeVisible();
 await view.getByRole('button',{name:'delete history',exact:true}).click();
 await expect(page.getByRole('alertdialog',{name:'Are you sure?'})).toBeVisible();
 await navigationButton(page,'Back').click();await expect(page.getByRole('alertdialog')).toHaveCount(0);
 await expect(view.getByRole('button',{name:'delete history'})).toBeInViewport();
});
