import {test,expect,boot,apps,navigationButton} from './phone.js';

async function holdApp(page,name){
 const row=page.locator('.native-app-column').getByRole('button',{name,exact:true});
 const box=await row.boundingBox();
 await page.mouse.move(box.x+100,box.y+box.height/2);await page.mouse.down();
 await expect(page.getByRole('dialog',{name:`${name} options`,exact:true})).toBeVisible({timeout:1500});
 await page.mouse.up();
}

test('holding an app opens its context menu and Back dismisses it before the app list',async({page})=>{
 await boot(page);await apps(page);
 await holdApp(page,'Calendar');
 await expect(page.getByRole('menuitem',{name:'pin to start',exact:true})).toBeDisabled();
 await navigationButton(page,'Back').click();
 await expect(page.getByRole('dialog',{name:'Calendar options',exact:true})).toHaveCount(0);
 await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');
 await expect(page.locator('.home-pane-apps')).toHaveJSProperty('inert',false);
 await page.locator('.native-app-column').getByRole('button',{name:'Calculator',exact:true}).click({button:'right'});
 await expect(page.getByRole('dialog',{name:'Calculator options',exact:true})).toBeVisible();
 await navigationButton(page,'Start').click();
 await expect(page.locator('.native-app-context')).toHaveCount(0);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
});

test('pin to start creates one usable medium tile and removes the context overlay',async({page})=>{
 await boot(page);await apps(page);
 await holdApp(page,'Calculator');
 await page.getByRole('menuitem',{name:'pin to start',exact:true}).click();
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 await expect(page.locator('.native-app-context')).toHaveCount(0);
 const tile=page.locator('.native-start-calculator');
 await expect(tile).toHaveCount(1);
 await expect(tile).toHaveAccessibleName('Calculator');
 await expect.poll(async()=> (await tile.boundingBox())?.width||0).toBeCloseTo(210,0);
 await tile.click();
 await expect(page.locator('.page-calculator')).toBeVisible();
});

for (const name of ['Alarms', 'Data Sense']) {
  test(`pinning ${name} displays its app-list icon on Start`, async ({page}) => {
    await boot(page);
    await apps(page);
    const row = page.locator('.native-app-column').getByRole('button', {name, exact: true});
    const expectedIcon = await row.locator('img').getAttribute('src');
    await row.click({button: 'right'});
    await page.getByRole('menuitem', {name: 'pin to start', exact: true}).click();
    const icon = page.locator('.home-pane-start').getByRole('button', {name, exact: true}).locator('img');
    await expect(icon).toBeVisible();
    await expect(icon).toHaveAttribute('src', expectedIcon);
    await expect.poll(() => icon.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  });
}

test('scrolling before the app hold threshold cancels the context menu',async({page})=>{
 await boot(page);await apps(page);
 const box=await page.locator('.native-app-column').getByRole('button',{name:'Calculator',exact:true}).boundingBox();
 const x=box.x+100,y=box.y+box.height/2;
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y-60,{steps:8});
 await page.waitForTimeout(850);
 await expect(page.locator('.native-app-context')).toHaveCount(0);
 await page.mouse.up();
 await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');
 await expect(page.locator('.page-calculator')).toHaveCount(0);
});
