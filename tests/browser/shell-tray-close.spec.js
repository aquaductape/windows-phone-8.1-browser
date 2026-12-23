import {readFileSync} from 'node:fs';
import {test, expect, boot, navigationButton, launch} from './phone.js';
import {readScreenshot} from './png-ink.js';

const fixture = name => readScreenshot(readFileSync(new URL(`../fixtures/shell-controls/${name}.png`, import.meta.url)));
const capture = async page => readScreenshot(await page.locator('.display').first().screenshot());

function meanError(actual, reference, regions, origin = [0, 0]) {
  let error = 0, count = 0;
  for (const [left, top, width, height] of regions) {
    for (let y = top; y < top + height; y++) for (let x = left; x < left + width; x++) {
      const i = ((y + origin[1]) * actual.width + x + origin[0]) * actual.channels;
      const j = (y * reference.width + x) * reference.channels;
      for (let channel = 0; channel < 3; channel++) error += Math.abs(actual.pixels[i + channel] - reference.pixels[j + channel]);
      count += 3;
    }
  }
  return error / count;
}

test('signal and battery match the recorded pixels in both trays, including when the time gains a digit', async ({page}) => {
  // Live probe 5b33cc4b, original frame 0. The shell anchors the battery independently of the clock.
  const native = fixture('action-tray'), icons = [[24, 0, 29, 32], [368, 0, 32, 32]];
  for (const hour of [6, 11]) {
    await page.clock.setFixedTime(new Date(2026, 11, 10, hour, 9));
    await boot(page);
    expect(meanError(await capture(page), native, icons)).toBeLessThan(0.1);
    await page.getByRole('button', {name: 'Open action center', exact: true}).click();
    const panel = page.getByRole('dialog', {name: 'Action center'});
    await expect.poll(() => panel.boundingBox().then(box => box?.height)).toBe(800);
    const expanded = await capture(page);
    expect(meanError(expanded, native, icons)).toBeLessThan(0.1);
    // Native text edges are gray; desktop LCD subpixel rendering adds colored fringes.
    for (let y = 32; y < 51; y++) for (let x = 22; x < 200; x++) {
      const i = (y * expanded.width + x) * expanded.channels;
      const [r,g,b] = expanded.pixels.subarray(i, i + 3);
      if (r !== g || g !== b) throw new Error(`Colored carrier text edge at (${x}, ${y}): ${r},${g},${b}`);
    }
    expect(meanError(expanded, native, [[16, 30, 182, 22], [350, 30, 54, 22], [409, 30, 50, 22]])).toBeLessThan(16);
    if (hour === 6) expect(meanError(expanded, native, [[408, 0, 54, 30]])).toBeLessThan(9);
  }
});

test('Recents shows the system tray over a fullscreen app and the native close mark during a held press', async ({page}) => {
  await boot(page);
  await launch(page, 'Music', '.native-music');
  const back = await navigationButton(page, 'Back').boundingBox();
  await page.mouse.move(back.x + back.width / 2, back.y + back.height / 2);
  await page.mouse.down();
  const recents = page.getByRole('region', {name: 'Recent apps'});
  await expect(recents).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => page.locator('.task-stage').evaluate(el => el.getAnimations().length)).toBe(0);
  const close = recents.getByRole('button', {name: 'Close Music', exact: true});
  const box = await close.boundingBox();
  expect([box.x, box.y, box.width, box.height].map(Math.round)).toEqual([320, 191, 43, 43]);
  let image = await capture(page);
  const iconIndex = (20 * image.width + 40) * image.channels;
  [202, 209, 236].forEach((value, channel) => expect(Math.abs(image.pixels[iconIndex + channel] - value)).toBeLessThanOrEqual(1));
  // Native 0b1b7dee frames 2587 and 2588. Four strips inside the disk exclude the underlying task preview.
  // The vector close mark has crisper edges than the native raster (about 4.2 at rest and 3.1 held, against 0.5 and
  // 1.7 for the original PNG), so these limits allow that softness and still catch a moved, missing or recoloured mark.
  const disk = [[6, 9, 31, 25], [10, 5, 22, 4], [14, 1, 15, 4], [14, 38, 15, 4]];
  expect(meanError(image, fixture('close'), disk, [320, 191])).toBeLessThan(4.5);
  await page.mouse.move(342, 212);
  await page.mouse.down();
  await expect.poll(async () => meanError(await capture(page), fixture('close-held'), disk, [320, 191])).toBeLessThan(3.5);
  await expect(close).toBeVisible();
  await page.mouse.up();
  await expect(close).toHaveCount(0);
});
