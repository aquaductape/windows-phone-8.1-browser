import {test, expect, boot, settled, navigationButton, launch, apps, drag} from './phone.js';
import {readScreenshot} from './png-ink.js';

test('Back dismisses the soft keyboard before leaving a composer, and preserves its draft', async ({page}) => {
  await boot(page);
  await launch(page, 'Messaging', '.page-messages');
  await page.getByRole('button', {name: 'new', exact: true}).click();
  await expect(page.locator('.page-compose')).toBeVisible();
  await page.getByRole('textbox', {name: 'Recipient', exact: true}).fill('Alex Johnson');
  const draft = page.getByRole('textbox', {name: 'type a text message', exact: true});
  await draft.fill('This draft must survive Back');
  await expect(page.getByRole('region', {name: 'On-screen keyboard'})).toBeVisible();
  await navigationButton(page, 'Back').click();
  await expect(page.getByRole('region', {name: 'On-screen keyboard'})).toHaveCount(0);
  await expect(draft).toHaveValue('This draft must survive Back');
  await page.getByRole('button', {name: 'Choose recipient', exact: true}).click();
  await expect(page.locator('.page-pick-contact')).toBeVisible();
  await navigationButton(page, 'Back').click();
  await expect(page.locator('.page-compose')).toBeVisible();
  await expect(draft).toHaveValue('This draft must survive Back');
  await expect(page.getByRole('textbox', {name: 'Recipient', exact: true})).toHaveValue('Alex Johnson');
});

test('Start supersedes an app launch and no stale route or account alert returns', async ({page}) => {
  await boot(page);
  await page.getByRole('button', {name: 'Store', exact: true}).click();
  await navigationButton(page, 'Start').click();
  await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden', 'false');
  // Negative assertion spans the superseded exit, splash, and account-alert deadlines.
  await page.waitForTimeout(2200);
  await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.locator('.page-store,.splash')).toHaveCount(0);
});

test('Back closes a network alert before the app, then returns to Start', async ({page}) => {
  await boot(page);
  await page.getByRole('button', {name: 'Store', exact: true}).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await navigationButton(page, 'Back').click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.locator('.page-store')).toBeVisible();
  await navigationButton(page, 'Back').click();
  await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden', 'false');
});

test('alphabet jump keeps Search fixed, aligns S at native y33, and Start removes the portal', async ({page}) => {
  await boot(page);
  await apps(page);
  await page.getByRole('button', {name: 'Jump to C', exact: true}).click();
  const grid = page.getByRole('dialog', {name: 'Jump to letter'});
  await expect(grid).toBeVisible();
  await expect(page.getByRole('button', {name: 'Letter k', exact: true})).toBeDisabled();
  await page.getByRole('button', {name: 'Letter s', exact: true}).click();
  await expect(grid).toHaveCount(0);
  const marker = await page.getByRole('button', {name: 'Jump to S', exact: true}).boundingBox();
  const search = await page.getByRole('button', {name: 'Search apps', exact: true}).boundingBox();
  expect(marker.y).toBeCloseTo(33, 0);
  expect(search.y).toBeCloseTo(56, 0);
  await page.getByRole('button', {name: 'Jump to S', exact: true}).click();
  await navigationButton(page, 'Start').click();
  await expect(grid).toHaveCount(0);
  await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden', 'false');
  await page.waitForTimeout(800);
  await expect(grid).toHaveCount(0);
});

test('an enabled alphabet tile tilts toward the held corner and a disabled letter stays still',async({page})=>{
  await boot(page);await apps(page);
  await page.getByRole('button',{name:'Jump to C',exact:true}).click();
  const m=page.getByRole('button',{name:'Letter m',exact:true});
  const j=page.getByRole('button',{name:'Letter j',exact:true});
  await expect.poll(()=>m.evaluate(el=>el.getAnimations().length)).toBe(0);
  await page.mouse.move(257,334);await page.mouse.down();await page.mouse.move(265,335);
  await expect(j).toHaveCSS('transform','none');await page.mouse.up();
  await page.mouse.move(142,364);await page.mouse.down();await page.mouse.move(149,365);
  // The upper and lower edges of M in c7e438b9 lean by different amounts.
  const {width,channels,pixels}=readScreenshot(await page.locator('.display').screenshot());
  for(const [y,left,right] of [[355,138,233],[446,136,232]]){
    const ink=[];
    for(let x=132;x<237;x++){
      const i=(y*width+x)*channels;
      if(pixels[i]<90&&pixels[i+2]>210)ink.push(x);
    }
    expect(Math.abs(ink[0]-left)).toBeLessThanOrEqual(1);
    expect(Math.abs(ink.at(-1)-right)).toBeLessThanOrEqual(1);
  }
  await page.mouse.up();
  await expect(page.getByRole('dialog',{name:'Jump to letter'})).toHaveCount(0);
  await expect.poll(()=>page.getByRole('button',{name:'Jump to M',exact:true}).evaluate(el=>Math.round(el.getBoundingClientRect().top))).toBe(33);
});

test('horizontal dragging follows the pointer, suppresses tile clicks, and selects no UI text', async ({page}) => {
  await boot(page);
  const phone = await page.locator('.phone').boundingBox();
  await page.mouse.move(phone.x + 390, 390);
  await page.mouse.down();
  await page.mouse.move(phone.x + 150, 390, {steps: 10});
  const partial = await page.locator('.home-track').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m41);
  // The original diagonal paths constrain acquisition to37–40px; the shared
  // controller consumes40px, leaving200px of this240px movement visible.
  expect(partial).toBeCloseTo(-200, 0);
  expect(await page.evaluate(() => window.getSelection().toString())).toBe('');
  await page.mouse.move(phone.x + 50, 390, {steps: 5});
  await page.mouse.up();
  await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('.page-people,.page-calendar,.page-office')).toHaveCount(0);
  await drag(page, {x: phone.x + 200, y: 520}, {x: phone.x + 200, y: 280});
  expect(await page.evaluate(() => window.getSelection().toString())).toBe('');
  await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden', 'false');
});

test('soft keys edit an app search, fields remain selectable, and Emoji is inert', async ({page}) => {
  await boot(page);
  await apps(page);
  await page.getByRole('button', {name: 'Search apps', exact: true}).click();
  await page.getByRole('button', {name: 'Q', exact: true}).click();
  const field = page.getByRole('textbox', {name: 'search apps', exact: true});
  await expect(field).toHaveValue('Q');
  await expect(page.getByRole('button', {name: 'Emoji', exact: true})).toBeDisabled();
  await expect(field).toHaveCSS('user-select', 'text');
  await navigationButton(page, 'Back').click();
  await expect(page.getByRole('region', {name: 'On-screen keyboard'})).toHaveCount(0);
  await expect(field).toHaveValue('Q');
  await navigationButton(page, 'Back').click();
  await expect(field).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Search apps', exact: true})).toBeVisible();
});
