import {test,expect,boot,navigationButton} from './phone.js';

const palette=page=>page.getByRole('dialog',{name:'ACCENTS',exact:true});
async function open(page){await page.locator('.setting-choice').nth(1).click();await expect(palette(page)).toBeVisible()}

test('the palette exposes twenty semantic choices while its temporary native bands animate',async({page})=>{
 await page.clock.install();await boot(page,'/?inspect=settings&view=theme');await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));await open(page);
 await expect(palette(page).getByRole('button')).toHaveCount(20);await expect(page.locator('.setting-palette-band')).toHaveCount(6);
 await page.clock.runFor(320);await expect(page.locator('.setting-palette-band')).toHaveCount(0);await expect(palette(page).getByRole('button')).toHaveCount(20);
 await navigationButton(page,'Back').click();await page.clock.runFor(350);
 await expect(palette(page)).toHaveCount(0);await expect(page.locator('.native-setting-theme')).toBeVisible();await expect(page.locator('.phone')).toHaveCSS('--accent','#3e65ff');await expect(page.locator('.setting-palette-band')).toHaveCount(0);
});

test('an accent commits beneath the closing palette before its final native band leaves',async({page})=>{
 await page.clock.install();await boot(page,'/?inspect=settings&view=theme');await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));await open(page);await page.clock.runFor(320);
 await palette(page).getByRole('button',{name:'crimson',exact:true}).click();await expect(page.locator('.phone')).toHaveCSS('--accent','#a20025');await expect(palette(page)).toBeVisible();await expect(page.locator('.setting-palette-band')).toHaveCount(6);
 await page.clock.runFor(150);await expect(palette(page)).toBeVisible();await page.clock.runFor(200);
 await expect(palette(page)).toHaveCount(0);await expect(page.locator('.native-setting-theme')).toBeVisible();await expect(page.locator('.setting-palette-band')).toHaveCount(0);
});

for(const phase of ['entry','closing'])test(`the Start button interrupts palette ${phase} without orphan bands or a later visible reopen`,async({page})=>{
 await page.clock.install();await boot(page,'/?inspect=settings&view=theme');await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));await open(page);
 if(phase==='closing'){await page.clock.runFor(320);await palette(page).getByRole('button',{name:'crimson',exact:true}).click()}
 await page.clock.runFor(80);await expect(page.locator('.setting-palette-band')).toHaveCount(6);await navigationButton(page,'Start').click();await page.clock.runFor(1400);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');await expect(palette(page)).toHaveCount(0);await expect(page.locator('.setting-palette-band')).toHaveCount(0);
 await page.clock.runFor(1000);await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');await expect(palette(page)).toHaveCount(0);await expect(page.locator('.content')).not.toHaveAttribute('inert');
});

test('reduced motion keeps the real palette functional without leaving temporary bands',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await boot(page,'/?inspect=settings&view=theme');await open(page);await expect(page.locator('.setting-palette-band')).toHaveCount(0);await expect(palette(page).getByRole('button')).toHaveCount(20);
 await palette(page).getByRole('button',{name:'crimson',exact:true}).click();await expect(palette(page)).toHaveCount(0);await expect(page.locator('.phone')).toHaveCSS('--accent','#a20025');
});

test('the tab icon tile takes the picked accent',async({page})=>{
 await boot(page,'/?inspect=settings&view=theme');
 const icon=()=>page.evaluate(()=>{const h=document.querySelector('link[rel="icon"]').href;return h.startsWith('data:image/svg+xml,')?decodeURIComponent(h.slice(h.indexOf(',')+1)):null});
 await expect.poll(async()=>(await icon())?.match(/<rect[^>]*fill="([^"]*)"/)?.[1]).toBe('#3e65ff');
 await open(page);await palette(page).getByRole('button',{name:'crimson',exact:true}).click();
 await expect.poll(async()=>(await icon())?.match(/<rect[^>]*fill="([^"]*)"/)?.[1]).toBe('#a20025');
 expect(await icon()).toContain('<path fill="#fff"');
});
