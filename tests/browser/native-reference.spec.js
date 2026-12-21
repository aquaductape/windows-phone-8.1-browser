import {readFileSync} from 'node:fs';
import {test, expect, boot} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

const native = JSON.parse(readFileSync(new URL('../fixtures/native-geometry.json', import.meta.url)));
const near = (actual, expected, tolerance = 1) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
function projectedBounds(H, box) {
  const [a,b,c,d,e,f,g,h] = H;
  const corners = [[box.x,box.y],[box.x+box.width,box.y],[box.x+box.width,box.y+box.height],[box.x,box.y+box.height]].map(([x,y]) => {
    const denominator = g*x+h*y+1;
    return [(a*x+b*y+c)/denominator,(d*x+e*y+f)/denominator];
  });
  const xs = corners.map(p=>p[0]), ys = corners.map(p=>p[1]);
  return {x:Math.min(...xs),y:Math.min(...ys),right:Math.max(...xs),bottom:Math.max(...ys)};
}
async function freezeStart(page, frame) {
  await boot(page, `/?inspect=start-back&frame=${frame}`);
  await expect(page.locator('.native-start-phone')).not.toHaveCSS('transform', 'none');
}

test('Start layout matches native tile edges, rather than a screenshot of this implementation', async ({page}) => {
  await boot(page);
  for (const name of ['phone','messages','browser']) {
    const box = await page.locator(`.native-start-${name}`).boundingBox();
    for (const key of ['x','y','width','height']) near(box[key], native.start[name][key], .1);
  }
  expect(await page.locator('canvas').count()).toBe(0);
});

test('the small Games controller keeps its measured ink bounds and edge sharpness', async ({page}) => {
  await boot(page);
  const target = native.smallGamesGlyph;
  const tile = page.locator('.native-start-games');
  await expect(tile).toBeVisible();
  const box = await tile.boundingBox();
  for (const key of ['x','y','width','height']) near(box[key], target.tile[key], .1);
  await tile.locator('img').evaluate(image => image.decode());
  const image = readScreenshot(await tile.screenshot());
  const ink = whiteInk(image, {x:0,y:0,width:image.width,height:image.height}, 136);
  for (const key of ['left','top','right','bottom']) near(ink[key], target.inkBoundsAtRed136[key], 1);
  // Count the transition between the green field (red=16) and the white glyph.
  // A blurred glyph can retain its silhouette while doubling this fringe.
  let edgePixels = 0;
  for (let offset=0; offset<image.pixels.length; offset+=image.channels) {
    const red = image.pixels[offset];
    if (red >= 31 && red <= 240) edgePixels++;
  }
  near(edgePixels, target.edgePixelsAtRed31To240, 40);
});

test('recorded return frame362 preserves the independently measured tile edges', async ({page}) => {
  await freezeStart(page, 362);
  const phone = await page.locator('.native-start-phone').boundingBox();
  const messages = await page.locator('.native-start-messages').boundingBox();
  const browser = await page.locator('.native-start-browser').boundingBox();
  near(phone.x + phone.width, native.return.frame362_edges.phone_right);
  near(messages.x, native.return.frame362_edges.messages_left);
  near(browser.x, native.return.frame362_edges.browser_left);
});

test('subframe tile poses interpolate the projective plane continuously at 120Hz', async ({page}) => {
  let previousRight;
  // Each quarter of a30Hz source sample is an8.33ms compositor pose. Interpolate
  // the measured homography, not decomposed CSS3D matrices or held video frames.
  for (const fraction of [0,.25,.5,.75,1]) {
    await freezeStart(page, 362 + fraction);
    const box = await page.locator('.native-start-phone').boundingBox();
    const coefficients = native.return.frame362.map((value,i) => value + (native.return.frame363[i]-value)*fraction);
    const expected = projectedBounds(coefficients, native.return.box);
    near(box.x, expected.x, .5);
    near(box.y, expected.y, .5);
    near(box.x+box.width, expected.right, .5);
    near(box.y+box.height, expected.bottom, .5);
    if (previousRight !== undefined) expect(box.x+box.width-previousRight).toBeGreaterThan(1);
    previousRight = box.x+box.width;
  }
});

test('Calendar editor controls retain their native coordinates', async ({page}) => {
  await boot(page, '/?inspect=calendar&frame=930');
  const subject = page.getByRole('textbox', {name:'Subject',exact:true});
  await expect(subject).toBeVisible();
  // Frozen inspection is applied on the next compositor frame after mount.
  await expect.poll(async () => (await subject.boundingBox()).y).toBeCloseTo(native.calendar_editor.subject.y, 0);
  const box = await subject.boundingBox();
  for (const key of ['x','y','width','height']) near(box[key], native.calendar_editor.subject[key], 1);
  near((await page.getByRole('textbox',{name:'Location',exact:true}).boundingBox()).y, native.calendar_editor.location_top);
  // The selectors are labelled by their field (Date/Time) and show today / all day.
  near((await page.getByRole('button',{name:'Date',exact:true}).boundingBox()).y, native.calendar_editor.date_top);
  near((await page.getByRole('button',{name:'Time',exact:true}).boundingBox()).y, native.calendar_editor.time_top);
  near((await page.getByRole('button',{name:'more details',exact:true}).boundingBox()).y, native.calendar_editor.more_top);
});

for (const [frame, expanded] of [[180,false],[397,true]]) {
  test(`Office ${expanded?'expanded':'normal'} command bar matches the recording`, async ({page}) => {
    await boot(page, `/?inspect=office&frame=${frame}`);
    const bar = page.locator('.office-bar');
    await expect(bar).toBeVisible();
    const prefix = expanded ? 'expanded' : 'normal';
    await expect.poll(async () => (await bar.boundingBox()).y).toBeCloseTo(native.office_bar[`${prefix}_top`], 0);
    const box = await bar.boundingBox();
    near(box.height, native.office_bar[`${prefix}_height`]);
  });
}
