import {test,expect,boot,navigationButton} from './phone.js';

test('the recorded Phone tap opens the original Sample document and Back returns to the list',async({page})=>{
  await boot(page,'/?inspect=office&view=phone');
  const phone=page.locator('.office-subview[data-view=phone]');
  const rows=phone.locator('.office-document b');
  await expect(rows).toHaveText(['Non-Production Errors','Sample document','Sample presentation','Sample spreadsheet']);
  // Source e613e1a3: this lands on the second document icon on a 480 × 800 display.
  await page.mouse.click(38,303);
  const paper=page.getByRole('article',{name:'Sample document'});
  await expect(paper.getByRole('heading',{level:1,name:'Lorem Ipsum Dolor',exact:true})).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  const firstPhoto=paper.locator('img').first();
  await expect(paper.locator('img')).toHaveCount(3);
  await expect.poll(()=>firstPhoto.evaluate(img=>img.naturalWidth)).toBe(623);
  const photo=await firstPhoto.boundingBox();
  expect(Math.abs(photo.y-572)).toBeLessThanOrEqual(3);
  expect(photo.width).toBeCloseTo(420,0);
  await expect(page.locator('.office-tray')).toHaveCSS('background-color','rgb(44, 88, 154)');
  await expect(page.getByRole('button',{name:'add comment'})).toBeDisabled();
  const outline=page.getByRole('button',{name:'outline',exact:true});
  await outline.click();
  await page.locator('.office-reader-tools').getByRole('button',{name:'Mauris Porttitor Varius Mauris'}).click();
  expect(await paper.evaluate(el=>el.scrollTop)).toBeGreaterThan(600);
  await navigationButton(page,'Back').click();
  await expect(rows).toHaveCount(4);
  await expect(paper).toHaveCount(0);
});
