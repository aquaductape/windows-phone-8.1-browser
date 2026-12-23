import {test,expect,boot,navigationButton,settled} from './phone.js';

const bar=page=>page.locator('.navigation-bar'),glyph=page=>page.locator('.navigation-bar-glyph').first();
const choice=(page,name)=>page.getByRole('radio',{name,exact:true});
async function back(page){await navigationButton(page,'Back').click();await settled(page);await page.waitForTimeout(500)}

test('the navigation bar setting recolours the phone buttons and keeps its choice',async({page},info)=>{
 await boot(page);await page.getByRole('button',{name:'All apps',exact:true}).click();
 await page.locator('.native-app-column').getByRole('button',{name:'Settings',exact:true}).click();await settled(page);await page.waitForTimeout(700);
 const row=page.locator('.settings-native-list button').filter({hasText:'navigation bar'});
 await expect(row).toHaveText('navigation baralways dark');
 await expect(bar(page)).toHaveCSS('background-color','rgb(0, 0, 0)');await expect(bar(page)).toHaveCSS('box-shadow',/rgb\(31, 31, 31\).*inset/);
 await expect(glyph(page)).toHaveCSS('opacity','1');
 await row.scrollIntoViewIfNeeded();await row.click();await settled(page);await page.waitForTimeout(900);
 await expect(choice(page,'always dark')).toHaveAttribute('aria-checked','true');
 // The emulator's page: choices every 72 px with their centres at y 254, 326 and 398.
 const top=(await page.locator('.display').boundingBox()).y,centres=[];
 for(const name of ['always dark','match background','match accent color']){const box=await choice(page,name).boundingBox();centres.push(box.y+box.height/2-top)}
 await page.screenshot({path:info.outputPath('page.png')});
 [254,326,398].forEach((y,i)=>expect(Math.abs(centres[i]-y),`${centres}`).toBeLessThan(1.5));

 // Recording 92610721: a held choice fills its circle with the accent and tilts without being chosen yet; the blank
 // area right of the label does nothing.
 const accentBox=await choice(page,'match accent color').boundingBox();
 await page.mouse.move(accentBox.x+130,accentBox.y+accentBox.height/2);await page.mouse.down();await page.waitForTimeout(250);
 await expect(choice(page,'match accent color').locator('i')).toHaveCSS('background-color','rgb(62, 101, 255)');
 expect(await choice(page,'match accent color').evaluate(el=>getComputedStyle(el).transform)).not.toBe('none');
 await expect(choice(page,'always dark')).toHaveAttribute('aria-checked','true');
 await page.mouse.move(accentBox.x+130,accentBox.y+accentBox.height+60);await page.mouse.up();
 await page.mouse.click(400,accentBox.y+accentBox.height/2);
 await expect(choice(page,'always dark')).toHaveAttribute('aria-checked','true');

 await choice(page,'match accent color').click();
 await expect(choice(page,'match accent color')).toHaveAttribute('aria-checked','true');
 await expect(choice(page,'always dark')).toHaveAttribute('aria-checked','false');
 await expect(bar(page)).toHaveCSS('background-color','rgb(62, 101, 255)');await expect(bar(page)).toHaveCSS('box-shadow','none');
 await page.screenshot({path:info.outputPath('accent.png')});
 await back(page);await expect(row).toHaveText('navigation barmatch accent color');
 await row.click();await settled(page);await page.waitForTimeout(700);
 await expect(choice(page,'match accent color')).toHaveAttribute('aria-checked','true');

 await choice(page,'match background').click();
 await expect(bar(page)).toHaveCSS('background-color','rgb(0, 0, 0)');
 await back(page);await page.getByRole('button',{name:/^start\+theme/}).click();await settled(page);await page.waitForTimeout(700);
 await page.locator('.setting-choice').first().click();await page.getByRole('button',{name:'light',exact:true}).or(page.getByRole('option',{name:'light',exact:true})).click();
 await expect(bar(page)).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(glyph(page)).toHaveCSS('filter','invert(1)');
 await page.waitForTimeout(500);await page.screenshot({path:info.outputPath('light.png')});
});

test('People settings show and move the dot of the chosen order',async({page})=>{
 await boot(page,'/?inspect=settings&view=peoplesettings');
 const group=page.getByRole('radiogroup',{name:'Sort list by'}),dot=name=>group.getByRole('radio',{name,exact:true}).locator('i').evaluate(el=>getComputedStyle(el,'::after').content);
 const chosen=await group.locator('[aria-checked=true]').innerText(),other=chosen==='First name'?'Last name':'First name';
 expect(await dot(chosen)).toBe('""');expect(await dot(other)).toBe('none');
 await group.getByRole('radio',{name:other,exact:true}).click();
 await expect.poll(()=>dot(other)).toBe('""');expect(await dot(chosen)).toBe('none');
});
