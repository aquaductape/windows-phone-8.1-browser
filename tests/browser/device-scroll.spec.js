import {test, expect, boot, topEdgeWheel} from './phone.js';

for (const width of [393, 480, 1280]) {
  test(`desktop spring operates at ${width}px and hardware stays at the viewport bottom`, async ({page}) => {
    await page.setViewportSize({width, height: 884});
    await boot(page);
    const pull = await topEdgeWheel(page);
    expect(pull.prevented).toBe(true);
    expect(Number.parseFloat(pull.translate.split(' ')[1])).toBeGreaterThan(0);
    await expect(page.locator('.home-pane-start>.scroll-surface')).toHaveCSS('translate', 'none');
    const hardware = await page.getByRole('navigation', {name: 'Physical phone buttons'}).boundingBox();
    expect(hardware.y + hardware.height).toBeCloseTo(884, 0);
  });
}

test('short viewports give space back to the display while keeping the hardware buttons tappable',async({page})=>{
  await boot(page);
  const bar=page.getByRole('navigation',{name:'Physical phone buttons'});
  for(const [width,height,row] of [[480,680,84],[480,679,60],[393,640,49.125],[844,390,44],[480,680,84]]){
    await page.setViewportSize({width,height});
    const bounds=await bar.boundingBox();
    expect(bounds.height).toBeCloseTo(row,1);
    expect(bounds.y+bounds.height).toBe(height);
    expect(await page.locator('main > .display').evaluate(el=>el.getBoundingClientRect().bottom)).toBe(bounds.y);
    for(const button of await bar.getByRole('button').all()){
      const target=await button.boundingBox(),icon=await button.locator('img').boundingBox();
      expect(target.height).toBeGreaterThanOrEqual(44);
      expect(icon.width).toBeCloseTo(row*54/84,1);
      expect(icon.y+icon.height/2).toBeCloseTo(target.y+target.height/2,1);
      await expect(button).toBeInViewport({ratio:1});
    }
  }
  await page.setViewportSize({width:844,height:390});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{bottom:20}});
  const back=bar.getByRole('button',{name:'Back',exact:true});
  expect((await bar.boundingBox()).height).toBe(64);
  expect((await back.boundingBox()).height).toBe(44);
  await page.getByRole('button',{name:'Open action center',exact:true}).first().click();
  const panel=page.getByRole('dialog',{name:'Action center',exact:true});
  await expect(panel).toBeVisible();await back.click();await expect(panel).toBeHidden();
});

const devices = [
  ['Android', 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'],
  ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'],
  ['iPadOS desktop UA', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15']
];
for (const [name, userAgent] of devices) {
  test.describe(name, () => {
    test.use({userAgent, viewport: {width: 393, height: 852}, hasTouch: true, isMobile: true});
    test('keeps native edge scrolling instead of the desktop spring', async ({page}) => {
      if (name.startsWith('iPadOS')) await page.addInitScript(() => {
        Object.defineProperty(navigator, 'platform', {get: () => 'MacIntel'});
        Object.defineProperty(navigator, 'maxTouchPoints', {get: () => 5});
      });
      await boot(page);
      expect(await topEdgeWheel(page)).toEqual({prevented: false, translate: ''});
    });
  });
}

test.describe('desktop touchscreen', () => {
  test.use({viewport: {width: 393, height: 852}, hasTouch: true});
  test('is still nonmobile, and reduced motion disables its spring', async ({page}) => {
    await boot(page);
    expect((await topEdgeWheel(page)).prevented).toBe(true);
    await page.emulateMedia({reducedMotion: 'reduce'});
    await expect(page.locator('.home-pane-start>.scroll-surface')).toHaveCSS('translate', 'none');
    expect(await topEdgeWheel(page)).toEqual({prevented: false, translate: ''});
  });
});
