import {test,expect,boot,navigationButton,settled} from './phone.js';

async function openSettings(page){
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
 await expect(page.locator('.native-setting-settings')).toBeVisible();
 await settled(page);
}

test('Settings picker Back leaves the parent form open, then Back returns to the list',async({page})=>{
 await boot(page);await openSettings(page);
 await page.locator('.settings-native-list>button').filter({hasText:'start+theme'}).click();
 await expect(page.locator('.native-setting-theme')).toBeVisible();
 await page.locator('.setting-field').filter({has:page.getByText('Background',{exact:true})}).getByRole('button').click();
 await expect(page.getByRole('dialog',{name:'BACKGROUND',exact:true})).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(page.getByRole('dialog',{name:'BACKGROUND',exact:true})).toHaveCount(0);
 await expect(page.locator('.native-setting-theme')).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(page.locator('.native-setting-settings')).toBeVisible();
});

test('global Wi-Fi preference survives form navigation and updates the Settings caption',async({page})=>{
 await boot(page);await openSettings(page);
 await page.locator('.settings-native-list>button').filter({hasText:/^Wi-Fi/}).click();
 await expect(page.locator('.native-setting-wifi-settings')).toBeVisible();
 const toggle=page.getByRole('switch',{name:'Wi-Fi networking',exact:true});
 await expect(toggle).toHaveAttribute('aria-checked','false');
 await toggle.click();await expect(toggle).toHaveAttribute('aria-checked','true');
 await navigationButton(page,'Back').click();
 await expect(page.locator('.native-setting-settings')).toBeVisible();
 await expect(page.locator('.settings-native-list>button').filter({hasText:/^Wi-Fi/})).toContainText('on');
 await page.locator('.settings-native-list>button').filter({hasText:/^Wi-Fi/}).click();
 await expect(toggle).toHaveAttribute('aria-checked','true');
});
