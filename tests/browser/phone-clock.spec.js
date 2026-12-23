import {test,expect,boot,apps,navigationButton,launch,settled} from './phone.js';

test.use({timezoneId:'America/Los_Angeles',reducedMotion:'reduce'});
const tray=page=>page.locator('.display>.status-bar time');

test('all native app trays show the same local system time across navigation',async({page})=>{
 await page.clock.install({time:new Date('2026-12-10T14:07:05-08:00')});
 await boot(page);await expect(tray(page)).toHaveText('2:07');
 await apps(page);await expect(tray(page)).toHaveText('2:07');
 await page.getByRole('button',{name:'Jump to A',exact:true}).click();
 await expect(page.locator('.native-jump-time time')).toHaveText('2:07');
 await navigationButton(page,'Back').click();await navigationButton(page,'Start').click();await settled(page);
 await launch(page,'Office','.native-office');await expect(page.locator('.office-time time')).toHaveText('2:07');
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await expect(page.locator('.ac-tray time')).toHaveText('2:07');
 await navigationButton(page,'Back').click();await navigationButton(page,'Start').click();await settled(page);
 await launch(page,'Music','.native-music');await page.getByRole('button',{name:'songs',exact:true}).click();
 await expect(page.locator('.music-detail-tray time')).toHaveText('2:07');
 await navigationButton(page,'Start').click();await settled(page);
 await launch(page,'Games','.native-games');await expect(page.locator('.games-tray time')).toHaveText('2:07');
});

test('minute rollover updates both the live tray and an already-open alphabet overlay',async({page})=>{
 await page.clock.install({time:new Date('2026-12-10T12:59:10-08:00')});
 await boot(page);await apps(page);
 await page.getByRole('button',{name:'Jump to A',exact:true}).click();
 await expect(tray(page)).toHaveText('12:59');await expect(page.locator('.native-jump-time time')).toHaveText('12:59');
 await page.clock.fastForward(await page.evaluate(()=>60000-Date.now()%60000)+1);
 await expect(tray(page)).toHaveText('1:00');await expect(page.locator('.native-jump-time time')).toHaveText('1:00');
 await navigationButton(page,'Back').click();await navigationButton(page,'Start').click();await settled(page);
 await launch(page,'Calendar','.native-calendar');await expect(tray(page)).toHaveText('1:00');
 await page.getByRole('button',{name:'Open action center',exact:true}).click();await expect(page.locator('.ac-tray time')).toHaveText('1:00');
});

test('explicit development inspection scenes keep their captured reference clocks',async({page})=>{
 await page.clock.install({time:new Date('2026-12-10T14:07:05-08:00')});
 await boot(page,'/?inspect=apps&frame=320');await expect(tray(page)).toHaveText('5:06');
 await expect(page.locator('.native-jump-time time')).toHaveText('5:06');
 await boot(page,'/?inspect=calendar&frame=930');await expect(tray(page)).toHaveText('5:03');
 await boot(page,'/?inspect=office&frame=180');await expect(page.locator('.office-time time')).toHaveText('5:04');
});
