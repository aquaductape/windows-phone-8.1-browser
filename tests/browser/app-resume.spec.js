import {test,expect,boot,navigationButton,launch,apps,settled} from './phone.js';

test('the Start button suspends a composer and Back resumes its draft before normal app Back',async({page})=>{
 await boot(page);await launch(page,'Messaging','.page-messages');
 await page.getByRole('button',{name:'new',exact:true}).click();
 await expect(page.locator('.page-compose')).toBeVisible();
 const recipient=page.getByRole('textbox',{name:'Recipient',exact:true});
 const draft=page.getByRole('textbox',{name:'type a text message',exact:true});
 await recipient.fill('Alex Johnson');await draft.fill('Suspended draft');
 await navigationButton(page,'Start').click();
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 await settled(page);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.page-compose')).toBeVisible();
 await expect(draft).toHaveValue('Suspended draft');
 await expect(recipient).toHaveValue('Alex Johnson');
 // Native18312b20… functional frames show the focused composer resumes with
 // its keyboard. The capture is not used as a precise timing reference.
 await expect(page.getByRole('region',{name:'On-screen keyboard'})).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(page.getByRole('region',{name:'On-screen keyboard'})).toHaveCount(0);
 await expect(page.locator('.page-compose')).toBeVisible();
 await expect(draft).toHaveValue('Suspended draft');
 await navigationButton(page,'Back').click();
 await expect(page.locator('.page-messages')).toBeVisible();
});

test('calculator state is retained when the Start button and Back switch its live session',async({page})=>{
 await boot(page);await apps(page);
 await launch(page,'Calculator','.page-calculator');
 for(const name of ['7','×','6','='])await page.locator('.calculator-keys').getByRole('button',{name,exact:true}).click();
 await expect(page.locator('.calculator-display')).toHaveText('42');
 await navigationButton(page,'Start').click();
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 await settled(page);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.page-calculator')).toBeVisible();
 await expect(page.locator('.calculator-display')).toHaveText('42');
});

test('Start scroll position survives launching an app and returning with the Start button',async({page})=>{
 await boot(page);
 await page.mouse.move(200,450);await page.mouse.wheel(0,180);
 const pane=page.locator('.home-pane-start');
 await expect.poll(()=>pane.evaluate(el=>el.scrollTop)).toBeGreaterThan(100);
 const position=await pane.evaluate(el=>el.scrollTop);
 await launch(page,'Calendar','.native-calendar');
 await navigationButton(page,'Start').click();
 await expect(pane).toHaveAttribute('aria-hidden','false');
 await expect(pane).toBeVisible();
 await settled(page);
 expect(await pane.evaluate(el=>el.scrollTop)).toBeCloseTo(position,0);
});

test('app-list scroll and pane selection survive opening Settings and returning with Back',async({page})=>{
 await boot(page);await apps(page);
 await page.getByRole('button',{name:'Jump to C',exact:true}).click();
 await page.getByRole('button',{name:'Letter s',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Jump to letter'})).toHaveCount(0);
 const pane=page.locator('.home-pane-apps'),position=await pane.evaluate(el=>el.scrollTop);
 expect(position).toBeGreaterThan(2000);
 await launch(page,'Settings','.native-setting-settings');
 await navigationButton(page,'Back').click();
 await expect(pane).toHaveAttribute('aria-hidden','false');
 await expect(pane).toBeVisible();
 await settled(page);
 expect(await pane.evaluate(el=>el.scrollTop)).toBeCloseTo(position,0);
});
