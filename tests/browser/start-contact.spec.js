import {test, expect, boot} from './phone.js';

async function contentQuad(page, selector) {
  const session = await page.context().newCDPSession(page);
  try {
    const {root} = await session.send('DOM.getDocument');
    const {nodeId} = await session.send('DOM.querySelector', {nodeId: root.nodeId, selector});
    const {quads} = await session.send('DOM.getContentQuads', {nodeId});
    return quads[0];
  } finally { await session.detach(); }
}

// Native 0696c7dd, frames 211, 641 and 3284. Compare the four projected
// corners, including the unpressed corners. A bounding box hides skew.
for (const [name, point, expected] of [
  ['upper-right People', [219, 297], [24,278,231,284,234,488,23,487]],
  ['upper-left People', [35, 311], [32,284,234,278,231,487,25,488]],
  ['right-edge Mail', [339, 229], [247,161,344,163,342,262,246,261]]
]) {
  test(`holding the ${name} tile projects the recorded face`, async ({page}) => {
    const selector = name.endsWith('Mail') ? '.native-start-mail' : '.native-start-people';
    await boot(page);
    // Step 13 follows earlier scroll gestures, with the grid six pixels higher.
    if (name.endsWith('Mail')) await page.locator('.home-pane-start').evaluate(el => { el.scrollTop = 6; });
    await page.mouse.move(...point);
    await page.mouse.down();
    await expect(page.locator(selector)).toHaveAttribute('data-tile-contact', '');
    const quad = await contentQuad(page, selector);
    for (const [i, value] of expected.entries()) expect(Math.abs(quad[i] - value), `coordinate ${i}`).toBeLessThan(2.4);
    await page.mouse.move(point[0] - 15, point[1]);
    const moved = await contentQuad(page, selector);
    expect(moved).not.toEqual(quad);
    await page.mouse.up();
  });
}

test('an edge press follows the contact beyond the tile and settles while still held', async ({page}) => {
  // Store step 10 exits the left edge near +346ms. Recovery is visible
  // before the edit threshold, with the face already flat by +850ms.
  await boot(page);
  const store = page.locator('.native-start-store');
  await page.mouse.move(370,177);
  await page.mouse.down();
  await expect(store).toHaveAttribute('data-tile-contact','');
  await page.mouse.move(349,174);
  const pose = await store.evaluate(el => getComputedStyle(el).transform);
  expect(pose).not.toBe('none');
  await expect(store).toHaveCSS('transform','none',{timeout:750});
  await expect(page.locator('.native-start')).toHaveAttribute('data-editing','false');
  await page.mouse.up();
});

test('the original release just beyond the Store ring still unpins the selected tile', async ({page}) => {
  await boot(page);
  await page.locator('.home-pane-start').evaluate(el => { el.scrollTop = 6; });
  const photo = page.locator('.native-start-photo-scene').first();
  const runningSlide = await photo.evaluateHandle(el => el.getAnimations()[0]);
  await page.mouse.move(370,177);
  await page.mouse.down();
  await page.mouse.move(349,174);
  await expect(page.getByRole('button', {name:'Unpin Store'})).toBeVisible();
  await page.mouse.up();
  await page.waitForTimeout(500);
  await page.mouse.click(455,215);
  await expect(page.locator('[data-tile-id="store"]')).toHaveCount(0);
  await expect(page.locator('.native-start')).toHaveAttribute('data-editing','true');
  expect(await photo.evaluate((el, slide) => el.getAnimations()[0] === slide, runningSlide)).toBe(true);
  await runningSlide.dispose();
});

test('App List diagonal scroll consumes its initial vertical travel', async ({page}) => {
  await boot(page);
  await page.getByRole('button', {name:'All apps',exact:true}).click();
  await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');
  const list = page.locator('.home-pane-apps');
  // Step 31. The initial horizontal drift is part of a vertical list gesture.
  await page.mouse.move(125,318);
  await page.mouse.down();
  const battery = page.locator('.native-app-item[aria-label="Battery Saver"]');
  await expect(battery).toHaveAttribute('data-tile-contact','');
  const icon = await battery.locator('.native-app-tile').boundingBox();
  expect(Math.abs(icon.x - 91)).toBeLessThan(2);
  expect(Math.abs(icon.width - 60)).toBeLessThan(2);
  for (const [x,y] of [[112,318],[100,315],[92,302],[90,297],[55,279]]) await page.mouse.move(x,y);
  await page.waitForTimeout(120);
  await page.mouse.up();
  await expect(list).toHaveJSProperty('scrollTop',18);
  await expect(list).toHaveAttribute('aria-hidden','false');
});

for (const [tile, start, end, duration, queued] of [
  ['People',[40,409],[18,394],991,true],
  ['Phone',[27,203],[15,198],992,false]
]) {
  test(`the original ${duration}ms ${tile} release resolves the edit deadline`, async ({page}) => {
    await page.addInitScript(ms => {
      let down;
      window.addEventListener('pointerdown', e => { down=e.timeStamp; }, true);
      window.addEventListener('pointerup', e => Object.defineProperty(e,'timeStamp',{value:down+ms}), true);
    }, duration);
    await boot(page);
    const root=page.locator('.native-start');
    await page.mouse.move(...start);
    await page.mouse.down();
    await page.mouse.move(...end);
    if (queued) await expect(root).toHaveAttribute('data-editing','true');
    await page.mouse.up();
    await expect(root).toHaveAttribute('data-editing',String(!queued));
    if (!queued) {
      await expect(page.getByRole('button',{name:'Unpin Phone'})).toBeVisible();
      await page.waitForTimeout(600);
      await page.mouse.click(474,195);
      await expect(root).toHaveAttribute('data-editing','false');
    }
  });
}
