import {test,expect,boot,settled} from './phone.js';

const toggle=(page,name)=>page.getByRole('switch',{name,exact:true});
const icon=page=>page.locator('link[rel=icon]').getAttribute('href'),bars=page=>page.locator('meta[name=theme-color]').getAttribute('content');
test('browser is the last system setting and controls fullscreen, the tab icon and the browser bars',async({page})=>{
 await boot(page,'/?inspect=settings&view=settings');
 const row=page.locator('.settings-native-list button').last();
 await expect(row).toHaveText('browsersettings for browser recreation');
 await row.scrollIntoViewIfNeeded();await row.click();await settled(page);
 await expect(page.getByRole('heading',{name:'browser',exact:true})).toBeVisible();

 await expect.poll(()=>icon(page)).toContain(encodeURIComponent('#3e65ff'));
 await toggle(page,'Favicon using accent color').click();
 await expect.poll(()=>icon(page)).toContain('/favicon.svg');
 expect(await bars(page)).toBe('#000000');
 await toggle(page,'Browser UI using accent color').click();
 await expect.poll(()=>bars(page)).toBe('#3e65ff');

 await toggle(page,'Fullscreen').click();
 await expect(toggle(page,'Fullscreen')).toHaveAttribute('aria-checked','true');
 expect(await page.evaluate(()=>document.fullscreenElement===document.documentElement)).toBe(true);
 await toggle(page,'Fullscreen').click();
 await expect(toggle(page,'Fullscreen')).toHaveAttribute('aria-checked','false');

 // Both colour choices outlast a reload.
 await page.reload();
 await expect.poll(()=>bars(page)).toBe('#3e65ff');
 expect(await icon(page)).toContain('/favicon.svg');
});

test('the circular flying-flag favicon recolours with a non-default accent',async({page})=>{
 await boot(page,'/?inspect=settings&view=settings');
 await page.locator('.settings-native-list>button').filter({hasText:'start+theme'}).click();await settled(page);
 await page.locator('.setting-choice').nth(1).click();
 await page.getByRole('dialog',{name:'ACCENTS',exact:true}).getByRole('button',{name:'emerald',exact:true}).click();
 await expect.poll(async()=>decodeURIComponent((await icon(page))||'')).toMatch(/<circle[^>]*fill="#008a00"/);
 const decoded=decodeURIComponent(await icon(page));
 expect(decoded).not.toContain('<rect');
 expect(decoded).toContain('q3.62');
});
