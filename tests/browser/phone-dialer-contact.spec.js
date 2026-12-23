import {test, expect, boot, navigationButton, launch, settled} from './phone.js';
import {readScreenshot} from './png-ink.js';

async function hold(page, x, y) {
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.waitForTimeout(160);
  await page.mouse.move(x + 6,y + 1);
}

async function cobalt(page, left, top, width, height) {
  const image = readScreenshot(await page.locator('.display').screenshot());
  let count = 0;
  for(let y=top; y<top+height; y++) for(let x=left; x<left+width; x++) {
    const i=(y*image.width+x)*image.channels;
    if(image.pixels[i]===62 && image.pixels[i+1]===101 && image.pixels[i+2]===255) count++;
  }
  return count;
}

test('81b895a9 switches Phone pivots on release, highlights the keypad command and registers dial keys on press',async({page})=>{
  await boot(page);await launch(page,'Phone','.native-phone');
  const heading=page.locator('.native-phone header .selected');
  await hold(page,300,128);await expect(heading).toHaveText('history');
  await page.mouse.up();await expect(heading).toHaveText('speed dial');
  await expect(page.locator('.native-phone-empty')).toHaveText('Looking for quicker calling? Tap the plus sign to add someone to speed dial.');
  await hold(page,188,762);
  // The native command disk has 943 exact cobalt pixels at the moved contact.
  expect(await cobalt(page,168,731,61,64)).toBeGreaterThan(800);
  await page.mouse.up();await expect(page.locator('.native-dialer')).toBeVisible();await settled(page);
  const number=page.getByRole('status',{name:'Phone number'}),call=page.getByRole('button',{name:'call',exact:true});
  await expect(number).toBeEmpty();await expect(call).toBeDisabled();
  const key=page.getByRole('button',{name:'Dial 4',exact:true});
  await expect.poll(async()=>Object.values(await key.boundingBox()).map(Math.round)).toEqual([0,406,156,94]);
  await hold(page,75,438);
  await expect(number).toHaveText('4');await expect(call).toBeEnabled();
  expect(await cobalt(page,0,404,162,99)).toBeGreaterThan(13500);
  await page.mouse.up();await expect(number).toHaveText('4');
  await page.getByRole('button',{name:'Delete number'}).click();await expect(number).toBeEmpty();
  await key.focus();await key.press('Enter');await expect(number).toHaveText('4');
  await navigationButton(page,'Back').click();await expect(heading).toBeVisible();await expect(heading).toHaveText('speed dial');await settled(page);
  const more=page.locator('.native-phone-more');
  await more.click();await expect(more).toHaveAttribute('aria-expanded','true');
  const footer=page.locator('.native-phone footer'), options=page.locator('.phone-options');
  await expect.poll(async()=>Math.round((await footer.boundingBox()).y)).toBe(473);
  await expect(options.getByText('edit',{exact:true})).toBeDisabled();
  // 6e135927 moved the Settings row while the remaining menu stayed stationary.
  const settings=options.getByRole('button',{name:'settings',exact:true});
  await hold(page,32,672);await expect(settings).not.toHaveCSS('transform','none');
  await page.mouse.up();await expect(page.locator('.page-phonesettings')).toBeVisible();
});

test('speed dial uses its saved contact number after an unrelated keypad entry',async({page})=>{
  await boot(page,'/?demo=sample');await launch(page,'Phone','.native-phone');
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('keypad').click();await button('Dial 9').click();
  await navigationButton(page,'Back').click();await button('speed dial').click();await button('add').click();
  await expect(page.getByText('ADD TO SPEED DIAL',{exact:true})).toBeVisible();
  // One saved number is added directly; the row keeps the contact's name and the number's kind.
  await page.getByRole('button',{name:/Alex Morgan/}).click();await expect(page.locator('.native-phone')).toBeVisible();await settled(page);
  await expect(page.locator('.phone-speed')).toHaveText('Alex MorganMobile');
  await page.locator('.phone-speed').click();
  const call=page.locator('.call-screen');
  await expect(call.getByRole('heading')).toHaveText('Alex Morgan');
  await expect(call.locator('.call-number')).toHaveText('Mobile: (206) 555-0142');
});
