import {test, expect, boot, launch, drag} from './phone.js';

const translation = locator => locator.evaluate(node =>
  new DOMMatrixReadOnly(getComputedStyle(node).transform).m41);

test('People panes track the drag while the heading takes its own cyclic path', async ({page}) => {
  await boot(page);
  await launch(page, 'People', '.people-hub');
  const track = page.locator('.people-panel-track');
  const title = page.locator('.people-title-motion>h1');
  const active = page.locator('.people-pane[aria-hidden=false]');

  await page.mouse.move(380, 408);
  await page.mouse.down();
  await page.mouse.move(143, 408, {steps: 6});
  expect(await translation(track)).toBeCloseTo(-237, 0);
  // Native recording f8d44232, frames 420 and 492: 17 px title travel for 237 px body travel.
  expect(await translation(title)).toBeCloseTo(-17, 0);
  await page.mouse.up();
  await expect(active).toHaveAttribute('aria-label', 'WHAT’S NEW');
  expect(await translation(title)).toBeCloseTo(-47, 0);

  await drag(page, {x: 414, y: 408}, {x: 85, y: 408});
  await expect(active).toHaveAttribute('aria-label', 'ROOMS');
  // Native recording dc9a3885, frames 288 and 749: Rooms rests 93 px from Contacts.
  expect(await translation(title)).toBeCloseTo(-93, 0);

  await page.mouse.move(414, 408);
  await page.mouse.down();
  await page.mouse.move(85, 408, {steps: 8});
  await page.evaluate(() => {
    const copy = document.querySelector('.people-title-copies>span:last-child');
    window.peopleWrapTrace = [];
    const sample = () => {
      if (!copy.hidden) window.peopleWrapTrace.push(copy.getBoundingClientRect().left);
      if (!copy.closest('.people-hub').querySelector('.people-pane[aria-label="CONTACTS"][aria-hidden=false]')) {
        requestAnimationFrame(sample);
      }
    };
    requestAnimationFrame(sample);
  });
  await page.mouse.up();
  await expect(active).toHaveAttribute('aria-label', 'CONTACTS');
  // The incoming heading crosses the right half of the display during the wrap.
  // The native copy is visible there in frames 864 through 875.
  const wrap = await page.evaluate(() => window.peopleWrapTrace);
  expect(wrap.some(x => x > 240 && x < 470)).toBe(true);
  expect(wrap.some(x => x > 25 && x < 200)).toBe(true);
  expect(await translation(title)).toBe(0);
});

test('Music keeps settling through a tap and carries the next card around the wrap', async ({page}) => {
  await boot(page);
  await launch(page, 'Music', '.native-music');
  const track = page.locator('.music-panels');
  const title = page.locator('.music-title-track');
  await expect.poll(() => translation(track)).toBe(0);

  await page.clock.install({time: new Date('2026-01-01T00:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
  await page.mouse.move(410, 390);
  await page.mouse.down();
  await page.mouse.move(64, 390, {steps: 6});
  // The first 20 native pixels acquire the pan. The collection row presents
  // its held pose later than the input packet (50478565, contact 23).
  expect(await translation(track)).toBe(0);
  await page.clock.runFor(110);
  expect(await translation(track)).toBeCloseTo(-326, 0);
  // XDE_qgqAAKWQOO.mp4 frame 109: card edge x135 and title offset -250 px.
  const card = page.locator('.music-panel').nth(2).locator('.music-howto');
  expect((await card.boundingBox()).x).toBeCloseTo(135, 0);
  expect(await translation(title)).toBeCloseTo(-250, 0);
  await page.mouse.up();
  await page.clock.runFor(100);
  const cardAfterRelease = (await card.boundingBox()).x;
  // The original 30 fps recording reaches approximately 72 px by frame 112.
  expect(cardAfterRelease).toBeGreaterThan(62);
  expect(cardAfterRelease).toBeLessThan(80);

  await page.mouse.click(200, 155);
  await page.clock.runFor(520);
  expect(await translation(track)).toBe(-432);
  expect(await translation(title)).toBe(-331);

  await page.mouse.move(410,390);await page.mouse.down();
  await page.mouse.move(64,390,{steps:6});
  await page.clock.runFor(110);await page.mouse.up();
  await page.clock.runFor(300);
  expect(await page.evaluate(() =>
    Boolean(document.elementFromPoint(473, 330)?.closest('.music-howto')))).toBe(true);
  await page.clock.runFor(320);
  expect(await translation(track)).toBe(0);
  expect(await translation(title)).toBe(0);
});

test('Music snaps back when a short flick is held before release', async ({page}) => {
  await boot(page);
  await launch(page, 'Music', '.native-music');
  const track = page.locator('.music-panels');
  await expect.poll(() => translation(track)).toBe(0);
  await page.mouse.move(360, 390);
  await page.mouse.down();
  await page.mouse.move(302, 390);
  await expect.poll(()=>translation(track)).toBeCloseTo(-38, 0);
  // The 90 ms flick window expires while the pointer holds a short displacement.
  await page.waitForTimeout(120);
  await page.mouse.up();
  await expect.poll(() => translation(track)).toBe(0);
});
