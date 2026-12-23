import {test as base, expect} from '@playwright/test';

export {expect};
export const test = base.extend({
  pageErrors: [async ({page}, use) => {
    const errors = new Set();
    page.on('pageerror', error => errors.add(error.message));
    page.on('console', message => {
      if (message.type() === 'error' || message.type() === 'warning' && /\[[A-Z][A-Z0-9_]+\]/.test(message.text())) errors.add(message.text().split('\n')[0]);
    });
    await use(errors);
    expect([...errors], 'The interaction must not raise browser or Solid lifecycle errors').toEqual([]);
  }, {auto: true}]
});

export async function boot(page, suffix = '/') {
  await page.goto(suffix);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole('main', {name: 'Windows Phone 8.1 demo'})).toBeVisible();
}

export async function settled(page) {
  await page.waitForFunction(() => {
    const content = document.querySelector('.content');
    return content && !content.inert;
  });
}

export function navigationButton(page, name) {
  return page.getByRole('navigation', {name: 'Navigation bar'}).getByRole('button', {name, exact: true});
}

export async function launch(page, name, selector) {
  await page.getByRole('button', {name, exact: true}).click();
  await expect(page.locator(selector)).toBeVisible();
  await settled(page);
}

export async function apps(page) {
  await page.getByRole('button', {name: 'All apps', exact: true}).click();
  await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden', 'false');
}

export async function drag(page, from, to, steps = 12) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, {steps});
  await page.mouse.up();
}

export async function topEdgeWheel(page) {
  return page.locator('.home-pane-start').evaluate(scroller => {
    scroller.scrollTop = 0;
    const surface = scroller.firstElementChild;
    const wheel = new WheelEvent('wheel', {deltaY: -600, bubbles: true, cancelable: true});
    scroller.dispatchEvent(wheel);
    return {prevented: wheel.defaultPrevented, translate: surface.style.translate};
  });
}
