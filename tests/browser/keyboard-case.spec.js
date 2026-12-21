import {test, expect, boot, apps} from './phone.js';

test('capitalization, manual shift and Caps Lock update without an effect relay or stale-case frame', async ({page}) => {
  await boot(page);
  await apps(page);
  await page.getByRole('button',{name:'Search apps',exact:true}).click();
  const input = page.getByRole('textbox',{name:'search apps',exact:true});
  const shift = page.getByRole('button',{name:'Shift',exact:true});
  await expect(shift).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Q',exact:true}).click();
  await expect(input).toHaveValue('Q');
  await expect(shift).toHaveAttribute('aria-pressed','false');
  await expect(page.getByRole('button',{name:'q',exact:true})).toBeVisible();

  await input.fill('hello. ');
  await expect(shift).toHaveAttribute('aria-pressed','true');
  await shift.click();
  await input.fill('hello.   ');
  await expect(shift).toHaveAttribute('aria-pressed','false');
  await input.fill('hello.   x');
  await input.fill('hello.   x. ');
  await expect(shift).toHaveAttribute('aria-pressed','true');
  // Begin a separate double-tap group after the native380ms caps threshold.
  await page.waitForTimeout(400);
  await shift.click(); await shift.click();
  await expect(shift).toHaveAttribute('data-caps','');
  await input.fill('caps stays on');
  await expect(shift).toHaveAttribute('data-caps','');
  await input.fill('');
  await expect(shift).toHaveAttribute('data-caps','');
  await shift.click();
  await expect(shift).not.toHaveAttribute('data-caps','');
});
