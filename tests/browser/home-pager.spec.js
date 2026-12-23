import {test, expect, boot, navigationButton} from './phone.js';

const pane = (page, name) => page.locator(`.home-pane-${name}`);
const offset = page => page.locator('.home-track').evaluate(element => -new DOMMatrix(getComputedStyle(element).transform).m41);

async function dragTowardApps(page) {
  await page.mouse.move(400, 450);
  await page.mouse.down();
  await page.mouse.move(70, 450, {steps: 10});
}

test('the pager follows the drag and decays through the measured release tail', async ({page}) => {
  await page.clock.install();
  await boot(page);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await dragTowardApps(page);
  expect(await offset(page)).toBeCloseTo(290, 0);
  await page.clock.runFor(105);
  expect(await offset(page)).toBeCloseTo(290, 0);
  await page.mouse.up();

  // At 100 ms the video retains about half of the190px release distance.
  await page.clock.runFor(105);
  const midpoint = await offset(page);
  expect(midpoint).toBeGreaterThan(374);
  expect(midpoint).toBeLessThan(397);
  await page.clock.runFor(740);
  expect(await offset(page)).toBeCloseTo(480, 0);
  await expect(pane(page, 'apps')).toHaveAttribute('aria-hidden', 'false');
});

test('a second drag starts from the visible pose as soon as it claims the pager', async ({page}) => {
  await page.clock.install();
  await boot(page);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await dragTowardApps(page);
  await page.mouse.up();
  await page.clock.runFor(105);
  const settlingOffset = await offset(page);

  await page.mouse.move(120, 450);
  await page.mouse.down();
  await page.mouse.move(200, 450);
  expect(await offset(page)).toBeCloseTo(settlingOffset - 40, 0);
  await page.mouse.up();
});

test('the native hold drift stays still and claiming the pager has no jump', async ({page}) => {
  await boot(page);
  await page.mouse.move(261, 450);
  await page.mouse.down();
  await page.mouse.move(237, 441, {steps: 8});
  expect(await offset(page)).toBeCloseTo(0, 4);
  await expect(page.locator('.home-pager')).not.toHaveClass(/home-dragging/);
  await page.mouse.move(221, 441);
  expect(await offset(page)).toBeCloseTo(0, 4);
  await page.mouse.move(220, 441);
  expect(await offset(page)).toBeCloseTo(1, 0);
  await page.mouse.up();
  await expect(pane(page, 'start')).toHaveAttribute('aria-hidden', 'false');
});

for (const interruption of ['resize', 'reduced motion']) {
  test(`${interruption} during page settle preserves the selected page and Back`, async ({page}) => {
    await boot(page);
    await dragTowardApps(page);
    await page.mouse.up();
    if (interruption === 'resize') await page.setViewportSize({width: 420, height: 853});
    else await page.emulateMedia({reducedMotion: 'reduce'});

    await expect(pane(page, 'apps')).toHaveAttribute('aria-hidden', 'false');
    await navigationButton(page, 'Back').click();
    await expect(pane(page, 'start')).toHaveAttribute('aria-hidden', 'false');
  });
}

test('the Start button interrupts a page change before it commits', async ({page}) => {
  await page.clock.install();
  await boot(page);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await dragTowardApps(page);
  await page.mouse.up();
  await page.clock.runFor(100);
  await navigationButton(page, 'Start').click();
  await page.clock.runFor(850);
  expect(await offset(page)).toBeCloseTo(0, 0);
  await expect(pane(page, 'start')).toHaveAttribute('aria-hidden', 'false');
});

test.describe('direct touch', () => {
  test.use({hasTouch: true});

  test('a horizontal touch starting on a tile tracks through pointer capture and cancels in place', async ({page}) => {
    await boot(page);
    const client = await page.context().newCDPSession(page);
    const touch = (type, x) => client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{x, y: 450}]
    });
    await touch('touchStart', 400);
    await touch('touchMove', 348);
    await touch('touchMove', 240);
    await touch('touchMove', 70);
    expect(await offset(page)).toBeCloseTo(290, 0);
    await touch('touchCancel');
    await expect(pane(page, 'start')).toHaveAttribute('aria-hidden', 'false');
    expect(await offset(page)).toBeCloseTo(0, 0);
    await expect(page.locator('.route-session[data-active="true"]')).toHaveCount(0);
  });
});
