import {test,expect,boot,launch,drag,navigationButton,settled} from './phone.js';

test('suspending People during its panorama settle preserves a finite canonical pane and heading',async({page})=>{
 await boot(page);
 await launch(page,'People','.people-hub');
 const original=await page.locator('.people-hub').elementHandle();
 await drag(page,{x:400,y:410},{x:110,y:410});
 // Navigation bar input intentionally interrupts the app's800ms internal settle.
 await navigationButton(page,'Start').click();
 await expect(page.locator('.home-session')).toBeVisible();
 await settled(page);
 await expect(page.locator('.people-hub')).toBeHidden();
 await navigationButton(page,'Back').click();
 await expect(page.locator('.people-hub')).toBeVisible();
 await settled(page);
 expect(await page.locator('.people-hub').evaluate((node,old)=>node===old,original)).toBe(true);
 await expect.poll(()=>page.locator('.people-pane').evaluateAll(nodes=>nodes.find(node=>node.style.getPropertyValue('--people-slot')==='0')?.getAttribute('aria-label'))).toBe('WHAT’S NEW');
 await expect.poll(()=>page.locator('.people-title-motion>h1').evaluate(node=>new DOMMatrixReadOnly(getComputedStyle(node).transform).m41)).toBeCloseTo(-47,1);
 const invalid=await page.locator('.people-hub [style]').evaluateAll(nodes=>nodes.some(node=>/NaN|Infinity/.test(node.getAttribute('style')||'')));
 expect(invalid).toBe(false);
});

test('Music initializes after its splash rather than spending the entrance inside a hidden session',async({page})=>{
 await boot(page);
 await page.getByRole('button',{name:'Music',exact:true}).click();
 await expect(page.locator('.native-music-splash')).toBeVisible();
 expect(await page.locator('.route-session[data-route="music:"] .native-music').count()).toBe(0);
 await expect(page.locator('.native-music-splash')).toBeHidden();
 await expect(page.locator('.native-music')).toBeVisible();
 await settled(page);
});
