import {test, expect, boot, launch, navigationButton, settled} from './phone.js';

// Simulate a realistic 60Hz macOS trackpad gesture: brief ramp -> peak -> long inertia decay.
async function trackpadFling(page, x, y, dxPeak, dyPeak, tailFrames = 45) {
  await page.evaluate(async ({x, y, dxPeak, dyPeak, tailFrames}) => {
    const target = document.elementFromPoint(x, y);
    if (!target) throw new Error(`No element at ${x},${y}`);
    const send = (dx, dy) => target.dispatchEvent(new WheelEvent('wheel', {
      clientX: x, clientY: y, deltaX: dx, deltaY: dy, deltaMode: 0, bubbles: true, cancelable: true
    }));
    const wait = () => new Promise(r => setTimeout(r, 16));
    for (const f of [0.35, 0.7, 1.0]) {
      send(Math.round(dxPeak * f), Math.round(dyPeak * f));
      await wait();
    }
    let scale = 0.92;
    for (let i = 0; i < tailFrames; i++) {
      const dx = dxPeak ? Math.sign(dxPeak) * Math.max(1, Math.round(Math.abs(dxPeak) * scale)) : 0;
      const dy = dyPeak ? Math.sign(dyPeak) * Math.max(1, Math.round(Math.abs(dyPeak) * scale)) : 0;
      send(dx, dy);
      scale *= 0.89;
      await wait();
    }
  }, {x, y, dxPeak, dyPeak, tailFrames});
}

test('Start vertical trackpad fling bounces back cleanly instead of sticking down during inertia', async ({page}) => {
  await boot(page);
  const surface = page.locator('.home-pane-start > .scroll-surface');
  // Fling down at top edge (deltaY < 0 pulls Start down) with a 1-second inertia tail.
  await page.evaluate(async () => {
    const pane = document.querySelector('.home-pane-start');
    const surfaceEl = pane.firstElementChild;
    const send = dy => pane.dispatchEvent(new WheelEvent('wheel', {
      clientX: 240, clientY: 360, deltaX: 0, deltaY: dy, deltaMode: 0, bubbles: true, cancelable: true
    }));
    const wait = () => new Promise(r => setTimeout(r, 16));
    let pulled = false;
    window.__bounceSamples = [];
    for (const dy of [-20, -50, -75]) {
      send(dy);
      if (parseFloat(surfaceEl.style.translate.split(' ')[1] || '0') > 10) pulled = true;
      await wait();
    }
    window.__pulled = pulled;
    let mag = 68;
    for (let i = 0; i < 45; i++) {
      send(-Math.max(1, Math.round(mag)));
      window.__bounceSamples.push(parseFloat(surfaceEl.style.translate.split(' ')[1] || '0'));
      mag *= 0.9;
      await wait();
    }
  });
  const result = await page.evaluate(() => ({pulled: window.__pulled, samples: window.__bounceSamples}));
  expect(result.pulled).toBe(true);
  // Before the 45-frame (~720ms) inertia tail even finishes, Start must already have returned to 0!
  expect(result.samples.at(-1)).toBe(0);
  await expect(surface).toHaveCSS('translate', 'none');
});

test('App List vertical trackpad fling bounces back cleanly during inertia', async ({page}) => {
  await boot(page);
  await page.getByRole('button', {name: 'All apps', exact: true}).click();
  await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden', 'false');
  await trackpadFling(page, 240, 400, 0, -70, 35);
  await expect(page.locator('.native-app-column')).toHaveCSS('transform', 'none');
});

test('Start <-> App List lets you peek and cancel, commits past halfway or brisk flick, and allows immediate vertical then horizontal scroll during deceleration', async ({page}) => {
  await boot(page);
  const startPane = page.locator('.home-pane-start');
  const appsPane = page.locator('.home-pane-apps');
  const trackOffset = () => page.locator('.home-track').evaluate(el => -new DOMMatrix(getComputedStyle(el).transform).m41);
  await expect(startPane).toHaveAttribute('aria-hidden', 'false');

  // 1. Slow 120px horizontal peek moves live ~120px, then snaps back to Start on release (matches click-drag peek!).
  await page.evaluate(async () => {
    const target = document.elementFromPoint(240, 400);
    for (let i = 0; i < 12; i++) {
      target.dispatchEvent(new WheelEvent('wheel', {clientX: 240, clientY: 400, deltaX: 10, deltaY: 0, bubbles: true, cancelable: true}));
      await new Promise(r => setTimeout(r, 24));
    }
  });
  expect(await trackOffset()).toBeGreaterThan(80);
  expect(await trackOffset()).toBeLessThan(160);
  await page.waitForTimeout(350);
  await expect(startPane).toHaveAttribute('aria-hidden', 'false');
  await expect.poll(trackOffset).toBeLessThan(1);

  // 2. Slow drag past halfway (240px) commits cleanly to App List.
  await page.evaluate(async () => {
    const target = document.elementFromPoint(240, 400);
    for (let i = 0; i < 24; i++) {
      target.dispatchEvent(new WheelEvent('wheel', {clientX: 240, clientY: 400, deltaX: 10, deltaY: 0, bubbles: true, cancelable: true}));
      await new Promise(r => setTimeout(r, 16));
    }
  });
  await expect(appsPane).toHaveAttribute('aria-hidden', 'false');

  // 3. Brisk flick right via real compositor wheel returns to Start.
  await page.mouse.move(240, 400);
  for (const [dx, dy] of [[-12, 0], [-28, -1], [-48, 0], [-40, 0], [-32, 0], [-22, 0], [-14, 0], [-7, 0], [-2, 0]]) {
    await page.mouse.wheel(dx, dy);
  }
  await expect(startPane).toHaveAttribute('aria-hidden', 'false');

  // 4. Flick left into App List, immediately scroll vertically while horizontal deceleration is STILL active,
  //    then immediately swipe horizontally back without waiting for horizontal deceleration to finish!
  await page.evaluate(async () => {
    const target = document.elementFromPoint(240, 400);
    for (const dx of [18, 36, 52, 42, 32, 24, 16, 10]) {
      target.dispatchEvent(new WheelEvent('wheel', {clientX: 240, clientY: 400, deltaX: dx, deltaY: 0, bubbles: true, cancelable: true}));
      await new Promise(r => setTimeout(r, 16));
    }
  });
  // Horizontal settle (~800ms) is still actively decelerating right now!
  const midSettle = await trackOffset();
  expect(midSettle).toBeGreaterThan(200);
  expect(midSettle).toBeLessThan(479);
  // Immediately scroll vertically via real compositor wheel over the incoming App List pane:
  await page.mouse.move(360, 400);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(30);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(30);
  expect(await appsPane.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  // Immediately swipe horizontally right while deceleration is still active -> returns smoothly to Start!
  await page.evaluate(async () => {
    const target = document.elementFromPoint(360, 400);
    for (const dx of [-20, -40, -56, -44, -32, -22, -14, -8]) {
      target.dispatchEvent(new WheelEvent('wheel', {clientX: 360, clientY: 400, deltaX: dx, deltaY: 0, bubbles: true, cancelable: true}));
      await new Promise(r => setTimeout(r, 16));
    }
  });
  await expect(startPane).toHaveAttribute('aria-hidden', 'false');
});

test('Action Center opens on status-bar pull-down and closes on upward swipe without affecting Start scroll', async ({page}) => {
  await boot(page);
  const panel = page.getByRole('dialog', {name: 'Action center', exact: true});
  await expect(panel).toBeHidden();

  // Scrolling Start below status bar does not open Action Center.
  await trackpadFling(page, 240, 300, 0, -60, 15);
  await expect(panel).toBeHidden();

  // Pulling down over the status bar (y <= 32) opens Action Center.
  await trackpadFling(page, 240, 16, 0, -55, 15);
  await expect(panel).toBeVisible();

  // Swiping up on open Action Center closes it.
  await trackpadFling(page, 240, 300, 0, 55, 15);
  await expect(panel).toBeHidden();
});

test('Task Switcher pans horizontally and dismisses a card on downward trackpad swipe', async ({page}) => {
  await boot(page);
  await launch(page, 'People', '.people-hub');
  await navigationButton(page, 'Start').click();
  await settled(page);
  await launch(page, 'Phone', '.native-phone');
  const back = await navigationButton(page, 'Back').boundingBox();
  await page.mouse.move(back.x + back.width / 2, back.y + back.height / 2);
  await page.mouse.down();
  await expect(page.getByRole('region', {name: 'Recent apps'})).toBeVisible();
  await page.mouse.up();

  // Currently centered on Phone; swipe right (deltaX < 0) moves to People card.
  await expect(page.locator('.task-card[data-task="phone"]')).toHaveAttribute('data-centered', '');
  await trackpadFling(page, 240, 400, -42, 0, 18);
  const peopleCard = page.locator('.task-card[data-task="people"]');
  await expect(peopleCard).toHaveAttribute('data-centered', '');
  await expect.poll(async () => {
    const box = await peopleCard.boundingBox();
    return box ? Math.abs(box.x + box.width / 2 - 240) : 999;
  }).toBeLessThan(15);

  // Downward trackpad swipe on centered People card closes it.
  await trackpadFling(page, 240, 400, 0, -55, 18);
  await expect(peopleCard).toHaveCount(0);
});

test('People, Music, Office, Calendar, Photos, Games, Settings and Phone navigate via horizontal trackpad swipe', async ({page}) => {
  test.setTimeout(60000);
  await boot(page);

  // People: CONTACTS -> WHAT'S NEW (single flip despite inertia tail).
  await launch(page, 'People', '.people-hub');
  await expect(page.locator('.people-pane[aria-hidden="false"]')).toHaveAttribute('aria-label', 'CONTACTS');
  await trackpadFling(page, 240, 400, 45, 0, 22);
  await expect(page.locator('.people-pane[aria-hidden="false"]')).toHaveAttribute('aria-label', 'WHAT’S NEW');
  await navigationButton(page, 'Start').click();
  await settled(page);

  // Music: collection -> get music.
  await launch(page, 'Music', '.native-music');
  await expect.poll(() => page.locator('.music-panels').evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41)).toBe(0);
  await trackpadFling(page, 240, 400, 45, 0, 22);
  await expect.poll(() => page.locator('.music-panels').evaluate(el => Math.round(new DOMMatrixReadOnly(getComputedStyle(el).transform).m41))).toBe(-432);
  await navigationButton(page, 'Start').click();
  await settled(page);

  // Office: recent -> places.
  await launch(page, 'Office', '.native-office');
  await expect(page.locator('.office-pane[aria-hidden="false"]')).toHaveAttribute('aria-label', 'recent');
  await trackpadFling(page, 240, 400, 45, 0, 22);
  await expect(page.locator('.office-pane[aria-hidden="false"]')).toHaveAttribute('aria-label', 'places');
  await navigationButton(page, 'Start').click();
  await settled(page);

  // Calendar: week advances forward on swipe left.
  await launch(page, 'Calendar', '.native-calendar');
  const beforeCal = await page.locator('.calendar-heading-item.selected').textContent();
  await trackpadFling(page, 240, 400, 45, 0, 20);
  await expect(page.locator('.calendar-heading-item.selected')).not.toHaveText(beforeCal);
  await navigationButton(page, 'Start').click();
  await settled(page);

  // Photos: all -> albums.
  await launch(page, 'Photos', '.photo-hub');
  await expect(page.locator('.photo-pane[aria-hidden="false"]')).toHaveAttribute('data-tab', 'all');
  await trackpadFling(page, 240, 400, 45, 0, 20);
  await expect(page.locator('.photo-pane[aria-hidden="false"]')).toHaveAttribute('data-tab', 'albums');
  await navigationButton(page, 'Start').click();
  await settled(page);

  // Games: SOCIAL <-> COLLECTION.
  await launch(page, 'Games', '.native-games');
  await expect(page.locator('.native-games')).toHaveAttribute('data-social', 'false');
  await trackpadFling(page, 240, 400, 45, 0, 20);
  await expect(page.locator('.native-games')).toHaveAttribute('data-social', 'true');
  await navigationButton(page, 'Start').click();
  await settled(page);

  // Phone: history -> speed dial.
  await launch(page, 'Phone', '.native-phone');
  await expect(page.locator('.native-phone header button.selected')).toHaveText('history');
  await trackpadFling(page, 240, 400, 45, 0, 20);
  await expect(page.locator('.native-phone header button.selected')).toHaveText('speed dial');
  await navigationButton(page, 'Start').click();
  await settled(page);

  // Settings: system -> applications.
  await page.getByRole('button', {name: 'Open action center', exact: true}).click();
  await page.getByRole('button', {name: 'ALL SETTINGS', exact: true}).click();
  await expect(page.locator('.settings-native-pivots > h1')).toContainText('system');
  await settled(page);
  await trackpadFling(page, 240, 400, 45, 0, 20);
  await expect(page.locator('.settings-native-pivots > h1')).toContainText('applications');
});

test('LoopingPicker smoothly advances by proportional rows on pixel trackpad scroll', async ({page}) => {
  await boot(page);
  await page.getByRole('button', {name: 'All apps', exact: true}).click();
  await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden', 'false');
  await page.getByRole('button', {name: 'Alarms', exact: true}).click();
  await expect(page.locator('.native-alarms')).toBeVisible();
  await settled(page);
  await page.getByRole('button', {name: 'add', exact: true}).click();
  await page.getByRole('button', {name: /^Time/}).click();
  const hourBtn = page.getByRole('button', {name: 'Hour', exact: true});
  await expect(hourBtn).toBeVisible();
  const before = Number((await hourBtn.locator('strong').textContent()).trim());
  // Send 12 small 10px pixel wheel events (~120px ≈ 1 row of 136px).
  await page.evaluate(async () => {
    const col = document.querySelector('.looping-columns > div');
    for (let i = 0; i < 12; i++) {
      col.dispatchEvent(new WheelEvent('wheel', {deltaY: 10, deltaMode: 0, bubbles: true, cancelable: true}));
      await new Promise(r => setTimeout(r, 12));
    }
  });
  await page.waitForTimeout(250);
  const after = Number((await hourBtn.locator('strong').textContent()).trim());
  expect(after).toBe((before % 12) + 1);
});
