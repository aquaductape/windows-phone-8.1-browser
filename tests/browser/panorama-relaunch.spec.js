import {test,expect,boot,navigationButton,launch,apps,settled,drag} from './phone.js';

// Native WVGA emulator (2026-12-10): leaving People or Office on a later section and reopening it
// from its Start tile or the App list shows the same section with the panorama title back at its
// origin (People title ink at x22, Office logo fully visible), as if that section were the first
// item. Swiping on parallaxes from that new base. Back and Recents resume the exact previous pose,
// and Games keeps its social offset.
const translation=locator=>locator.evaluate(node=>new DOMMatrixReadOnly(getComputedStyle(node).transform).m41);
const peopleTitle=page=>translation(page.locator('.route-session[data-active=true] .people-title-motion>h1'));
const peopleTrack=page=>translation(page.locator('.route-session[data-active=true] .people-panel-track'));
const peoplePane=page=>page.locator('.route-session[data-active=true] .people-pane[aria-hidden=false]');
// The Office header is a repeating 538 px tile, so compare its position modulo the tile.
const officeHeader=page=>page.locator('.route-session[data-active=true] .office-background').evaluate(node=>{
  const x=parseFloat(getComputedStyle(node).backgroundPositionX),wrapped=((x%538)+538)%538;
  return Math.round(wrapped>269?wrapped-538:wrapped);
});
const officePane=page=>page.locator('.route-session[data-active=true] .office-pane[aria-hidden=false]');

async function leaveForStart(page){
  await navigationButton(page,'Start').click();
  await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
  await settled(page);
}
async function recentsCard(page,name){
  const box=await navigationButton(page,'Back').boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
  await expect.poll(()=>page.locator('.task-stage').evaluate(el=>el.getAnimations().length)).toBe(0);
  // Bring the preceding card to the center, as the native carousel does, then return to it.
  await page.mouse.move(157,485);await page.mouse.down();await page.mouse.move(334,479,{steps:12});await page.mouse.up();
  const card=page.getByRole('button',{name:`Return to ${name}`,exact:true});
  await expect.poll(()=>card.boundingBox().then(b=>Math.round(b.x))).toBe(110);
  return card;
}
async function peopleOnRooms(page){
  await launch(page,'People','.people-hub');
  await drag(page,{x:60,y:408},{x:420,y:408});
  await expect(peoplePane(page)).toHaveAttribute('aria-label','ROOMS');
  await expect.poll(()=>peopleTitle(page)).toBeCloseTo(-93,0);
  await expect.poll(()=>peopleTrack(page)).toBe(0);
}

test('People reopened from its Start tile re-bases the title at Rooms and cycles on from there',async({page})=>{
  await boot(page);await peopleOnRooms(page);
  await leaveForStart(page);
  await launch(page,'People','.people-hub');
  // ROOMS returns with the title back at its origin.
  await expect(peoplePane(page)).toHaveAttribute('aria-label','ROOMS');
  expect(await peopleTitle(page)).toBe(0);
  expect(await peopleTrack(page)).toBe(0);
  // Rooms is now the first position: the next sections take the following title slots.
  await drag(page,{x:414,y:408},{x:85,y:408});
  await expect(peoplePane(page)).toHaveAttribute('aria-label','CONTACTS');
  await expect.poll(()=>peopleTitle(page)).toBeCloseTo(-47,0);
  await drag(page,{x:414,y:408},{x:85,y:408});
  await expect(peoplePane(page)).toHaveAttribute('aria-label','WHAT’S NEW');
  await expect.poll(()=>peopleTitle(page)).toBeCloseTo(-93,0);
  await drag(page,{x:414,y:408},{x:85,y:408});
  await expect(peoplePane(page)).toHaveAttribute('aria-label','ROOMS');
  await expect.poll(()=>peopleTitle(page)).toBe(0);
});

test('a re-based People title takes the previous section to the left and animates both swipes without a jump',async({page})=>{
  await boot(page);await peopleOnRooms(page);
  await leaveForStart(page);await launch(page,'People','.people-hub');
  const title=page.locator('.route-session[data-active=true] .people-title-motion>h1');
  // Held drag to the right: the previous section (WHAT'S NEW) peeks in from the left and the
  // title parallaxes at the same 7.2 percent ratio from its new origin.
  await page.mouse.move(60,408);await page.mouse.down();await page.mouse.move(237,408,{steps:6});
  await expect.poll(()=>peopleTrack(page)).toBeCloseTo(177,0);
  expect(await translation(title)).toBeCloseTo(.072*177,0);
  await expect(page.locator('.route-session[data-active=true] .people-pane[aria-label="WHAT’S NEW"]')).toHaveCSS('--people-slot','-1');
  await page.evaluate(()=>{
    const node=document.querySelector('.route-session[data-active=true] .people-title-motion>h1');
    window.titleTrace=[];const sample=()=>{window.titleTrace.push(new DOMMatrixReadOnly(getComputedStyle(node).transform).m41);window.titleFrame=requestAnimationFrame(sample)};sample();
  });
  await page.mouse.up();
  await expect(peoplePane(page)).toHaveAttribute('aria-label','WHAT’S NEW');
  await expect.poll(()=>peopleTrack(page)).toBe(0);
  const trace=await page.evaluate(()=>{cancelAnimationFrame(window.titleFrame);return window.titleTrace});
  // The title keeps moving right to its settled copy, one 728 px cycle away; it never reverses or
  // leaps. The final frame swaps the off-screen copy for the main title, which is the same pixels.
  const cyclic=(a,b)=>((a-b+364)%728+728)%728-364;
  expect(Math.max(...trace)).toBeGreaterThan(300);
  expect(trace[0]).toBeCloseTo(.072*177,0);
  for(let i=1;i<trace.length;i++){
    const step=cyclic(trace[i],trace[i-1]);
    expect(step,`frame ${i} of ${trace.length}`).toBeGreaterThanOrEqual(-3);
    expect(step,`frame ${i} of ${trace.length}`).toBeLessThan(250);
  }
  expect(await translation(title)).toBeCloseTo(-93,0);
  // From the re-based cycle the other direction continues too: WHAT'S NEW -> Contacts.
  await drag(page,{x:60,y:408},{x:420,y:408});
  await expect(peoplePane(page)).toHaveAttribute('aria-label','CONTACTS');
  await expect.poll(()=>peopleTitle(page)).toBeCloseTo(-47,0);
});

test('People launched from the App list also starts its title cycle over',async({page})=>{
  await boot(page);await peopleOnRooms(page);
  await leaveForStart(page);
  await apps(page);
  await launch(page,'People','.people-hub');
  await expect(peoplePane(page)).toHaveAttribute('aria-label','ROOMS');
  expect(await peopleTitle(page)).toBe(0);
});

test('the Back button and Recents resume People with the exact previous title offset',async({page})=>{
  await boot(page);await peopleOnRooms(page);
  await leaveForStart(page);
  await navigationButton(page,'Back').click();
  await expect(page.locator('.route-session[data-active=true] .people-hub')).toBeVisible();await settled(page);
  await expect(peoplePane(page)).toHaveAttribute('aria-label','ROOMS');
  expect(await peopleTitle(page)).toBeCloseTo(-93,0);
  await leaveForStart(page);
  const card=await recentsCard(page,'People');
  await card.click();
  await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
  await expect(page.locator('.route-session[data-active=true] .people-hub')).toBeVisible();await settled(page);
  await expect(peoplePane(page)).toHaveAttribute('aria-label','ROOMS');
  expect(await peopleTitle(page)).toBeCloseTo(-93,0);
});

test('Office reopened from its Start tile shows the same page with the header at its origin',async({page})=>{
  await boot(page);await launch(page,'Office','.native-office');
  await expect(page.locator('.native-office')).not.toHaveClass(/office-entering/);
  await drag(page,{x:420,y:500},{x:60,y:500});
  await expect(officePane(page)).toHaveAttribute('aria-label','places');
  await expect.poll(()=>officeHeader(page)).toBe(-75);
  await leaveForStart(page);
  await launch(page,'Office','.native-office');
  await expect(officePane(page)).toHaveAttribute('aria-label','places');
  expect(await officeHeader(page)).toBe(0);
  // Places is the first position; Recent becomes the second, 75 px along the cycle.
  await drag(page,{x:420,y:500},{x:60,y:500});
  await expect(officePane(page)).toHaveAttribute('aria-label','recent');
  await expect.poll(()=>officeHeader(page)).toBe(-75);
  // And the reopened Recent is again the origin (native office-recent-after-relaunch).
  await leaveForStart(page);
  await launch(page,'Office','.native-office');
  await expect(officePane(page)).toHaveAttribute('aria-label','recent');
  expect(await officeHeader(page)).toBe(0);
});

test('a re-based Office header animates both swipes continuously and Back or Recents keep its offset',async({page})=>{
  await boot(page);await launch(page,'Office','.native-office');
  await expect(page.locator('.native-office')).not.toHaveClass(/office-entering/);
  await drag(page,{x:420,y:500},{x:60,y:500});
  await expect.poll(()=>officeHeader(page)).toBe(-75);
  await leaveForStart(page);await launch(page,'Office','.native-office');
  expect(await officeHeader(page)).toBe(0);
  const track=page.locator('.route-session[data-active=true] .office-track');
  const trace=async action=>{
    await page.evaluate(()=>{
      const node=document.querySelector('.route-session[data-active=true] .office-background');
      window.headerTrace=[];const sample=()=>{window.headerTrace.push(parseFloat(getComputedStyle(node).backgroundPositionX));window.headerFrame=requestAnimationFrame(sample)};sample();
    });
    await action();
    await page.waitForTimeout(900);
    return page.evaluate(()=>{cancelAnimationFrame(window.headerFrame);return window.headerTrace});
  };
  // Places is the first item, so a swipe to the right takes the header around to the previous
  // Recent copy: it only ever moves right, ending one 538 px tile minus 75 px along.
  const right=await trace(()=>drag(page,{x:60,y:500},{x:420,y:500}));
  expect(await translation(track)).toBe(0);
  expect(await officeHeader(page)).toBe(-75);
  for(let i=1;i<right.length;i++){
    expect(right[i]-right[i-1],`right frame ${i} of ${right.length}`).toBeGreaterThanOrEqual(-1);
    expect(right[i]-right[i-1],`right frame ${i} of ${right.length}`).toBeLessThan(200);
  }
  expect(right.at(-1)).toBeCloseTo(463,0);
  // ...and the left swipe returns to Places directly, only ever moving left, onto the origin.
  const left=await trace(()=>drag(page,{x:420,y:500},{x:60,y:500}));
  expect(await officeHeader(page)).toBe(0);
  for(let i=1;i<left.length;i++){
    expect(left[i]-left[i-1],`left frame ${i} of ${left.length}`).toBeLessThanOrEqual(1);
    expect(left[i]-left[i-1],`left frame ${i} of ${left.length}`).toBeGreaterThan(-200);
  }
  expect(left.at(-1)).toBeCloseTo(0,0);
  await drag(page,{x:420,y:500},{x:60,y:500});
  await expect.poll(()=>officeHeader(page)).toBe(-75);
  await leaveForStart(page);
  await navigationButton(page,'Back').click();
  await expect(page.locator('.route-session[data-active=true] .native-office')).toBeVisible();await settled(page);
  expect(await officeHeader(page)).toBe(-75);
  await leaveForStart(page);
  const card=await recentsCard(page,'Office');
  await card.click();
  await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
  await expect(page.locator('.route-session[data-active=true] .native-office')).toBeVisible();await settled(page);
  expect(await officeHeader(page)).toBe(-75);
});

test('Games keeps its social offset when it is reopened from its Start tile',async({page})=>{
  await boot(page);await launch(page,'Games','.native-games');
  await drag(page,{x:420,y:500},{x:60,y:500});
  const pose=()=>page.locator('.native-games').evaluate(node=>[node.style.getPropertyValue('--social'),node.style.getPropertyValue('--collection')]);
  await expect.poll(pose).toEqual(['0cqw','90cqw']);
  await leaveForStart(page);
  await launch(page,'Games','.native-games');
  expect(await pose()).toEqual(['0cqw','90cqw']);
  await expect(page.locator('.native-games')).toHaveAttribute('data-social','true');
});
