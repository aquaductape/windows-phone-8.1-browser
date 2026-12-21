import {readFileSync} from 'node:fs';
import {test,expect,boot,launch,drag} from './phone.js';

const translationX = locator => locator.evaluate(element => new DOMMatrixReadOnly(getComputedStyle(element).transform).m41);

test('Calendar tracks the body independently of its heading and returns a short held drag', async ({page}) => {
  await boot(page);
  await launch(page,'Calendar','.native-calendar');
  await expect(page.locator('.calendar-projection')).toHaveCSS('transform','none');
  const heading = page.locator('.calendar-heading-item.selected');
  const body = page.locator('.calendar-body');
  const start = (await heading.boundingBox()).x;

  await page.mouse.move(323,365);
  await page.mouse.down();
  await page.mouse.move(263,365,{steps:2});
  // Source105–125 shows the full input displacement on the body and half on the title.
  expect(await translationX(body)).toBeCloseTo(-60,0);
  expect((await heading.boundingBox()).x - start).toBeCloseTo(-30,0);
  await page.waitForTimeout(130);
  await page.mouse.up();
  await expect.poll(() => translationX(body)).toBe(0);
  await expect(heading).toHaveText('this week');

  await drag(page,{x:400,y:360},{x:100,y:360});
  await expect(heading).toHaveText('next week');
  await expect.poll(() => translationX(body)).toBe(0);
  await page.getByRole('button',{name:'Today',exact:true}).click();
  await expect(heading).toHaveText('this week');
  await expect(page.locator('.calendar-expanded-events')).toBeVisible();
});

test('a drag cannot strand Calendar in the outgoing view and the date grid remains swipeable', async ({page}) => {
  await boot(page);
  await launch(page,'Calendar','.native-calendar');
  await page.getByRole('button',{name:'Choose calendar view'}).click();
  await page.getByRole('button',{name:'year',exact:true}).click();
  await drag(page,{x:380,y:350},{x:120,y:350},4);
  const title = page.locator('.calendar-heading-item.selected');
  await expect(page.locator('.calendar-retiring')).toHaveCount(0);
  await expect(page.locator('.calendar-projection')).toHaveCSS('transform','none');
  await expect(title).toHaveText('2026');

  await drag(page,{x:394,y:370},{x:100,y:370});
  await expect(title).toHaveText('2027');
  await expect.poll(() => translationX(page.locator('.calendar-body'))).toBe(0);
});

test('Calendar shows the view picker in its first partially visible source frame', async ({page}) => {
  const menuTop = JSON.parse(readFileSync(new URL('../fixtures/measurements/video-analysis/calendar/menu-top.json',import.meta.url),'utf8'));
  for (const [frame, y] of menuTop.slice(0,3)) {
    await boot(page,`/?inspect=calendar&frame=${frame}`);
    const menu = page.getByRole('dialog',{name:'Calendar view'});
    await expect(menu).toBeVisible();
    await expect.poll(async () => (await menu.boundingBox()).y).toBeCloseTo(y,0);
  }
});

test('Calendar inspection can compare subframes before and across the outgoing page cut', async ({page}) => {
  const body = page.locator('.calendar-body');
  for (const [frame, x] of [[112.5,-87.5],[131.5,-480],[132,368]]) {
    await boot(page,`/?inspect=calendar&frame=${frame}`);
    await expect.poll(() => translationX(body)).toBeCloseTo(x,1);
  }
});

test('Calendar switches to Day without animation on reduced motion and opens the selected time', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await boot(page);
  await launch(page,'Calendar','.native-calendar');
  await page.getByRole('button',{name:'Choose calendar view'}).click();
  await page.getByRole('button',{name:'day',exact:true}).click();
  await expect(page.locator('.calendar-retiring')).toHaveCount(0);
  await expect(page.locator('.calendar-projection')).toHaveCSS('transform','none');
  // Native 95bcbd07 contacts 21-31: a tapped hour opens an inline subject box; the pencil continues in the full form at that time.
  await page.getByRole('button',{name:'2 PM',exact:true}).click();
  await expect(page.locator('.calendar-quick')).toBeVisible();await expect(page.locator('.calendar-body-day')).toBeVisible();
  await page.getByRole('button',{name:'More details'}).click();
  await expect(page.locator('.calendar-body-day')).toBeHidden();
  await expect(page.getByRole('button',{name:'Time',exact:true})).toHaveText('2:00 PM');
  await page.getByRole('button',{name:'Cancel event'}).click();
  await expect(page.locator('.calendar-body-day')).toBeVisible();
});

test('Office keeps the panorama release moving through a tap and preserves recent scroll after a cycle', async ({page}) => {
  await boot(page);
  await launch(page,'Office','.native-office');
  await expect(page.locator('.native-office')).not.toHaveClass(/office-entering/);
  const track = page.locator('.office-track');
  const recent = page.locator('.office-pane[data-slot="0"]');
  const places = page.locator('.office-pane[data-slot="1"]');

  await page.mouse.move(230,480);
  await page.mouse.wheel(0,190);
  await expect.poll(() => recent.evaluate(element => element.scrollTop)).toBeGreaterThan(100);
  const scroll = await recent.evaluate(element => element.scrollTop);

  await page.mouse.move(410,390);
  await page.mouse.down();
  await page.mouse.move(140,390,{steps:5});
  expect(await translationX(track)).toBeCloseTo(-270,0);
  await page.mouse.up();
  await page.mouse.click(230,150);
  await expect(places).toHaveAttribute('aria-hidden','false');
  await expect.poll(() => translationX(track)).toBe(-432);

  await drag(page,{x:410,y:380},{x:130,y:380});
  await expect(recent).toHaveAttribute('aria-hidden','false');
  await expect.poll(() => translationX(track)).toBe(0);
  expect(await recent.evaluate(element => element.scrollTop)).toBe(scroll);
});

test('Office regrabs the nearest repeated pane after crossing the wrap midpoint', async ({page}) => {
  await boot(page);
  await launch(page,'Office','.native-office');
  await expect(page.locator('.native-office')).not.toHaveClass(/office-entering/);
  const track = page.locator('.office-track');
  await drag(page,{x:410,y:380},{x:130,y:380});
  await expect.poll(() => translationX(track)).toBe(-432);

  await drag(page,{x:410,y:380},{x:130,y:380},5);
  // The previous Places pane supplies an anchor only up to the nearest Recent copy.
  await page.mouse.move(410,380);
  await page.mouse.down();
  await page.mouse.move(130,380,{steps:5});
  const wrapped = await translationX(track);
  expect(wrapped).toBeGreaterThanOrEqual(-280);
  expect(wrapped).toBeLessThan(-120);
  await page.mouse.up();
  await expect.poll(() => translationX(track)).toBe(-432);
});
