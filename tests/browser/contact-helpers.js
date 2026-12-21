import {expect,settled} from './phone.js';

const button=(page,name)=>page.getByRole('button',{name,exact:true});

// Creates a contact through the People hub's "new" command: EDIT NAME for the name, then the phone and email fields.
// Saving opens the new contact's profile, which is where the page is left.
export async function createContact(page,{first='',last='',mobile='',work='',email=''}){
  await button(page,'new').click();
  await expect(page.locator('.cf-main')).toBeVisible();await settled(page);
  if(first||last){
    await button(page,'Name').click();
    await page.getByLabel('First name').click();await page.keyboard.type(first);
    await page.getByLabel('Last name').click();await page.keyboard.type(last);
    await page.locator('.cf-page:not([inert]) .cf-bar').getByRole('button',{name:'Done',exact:true}).click();
  }
  if(mobile){await page.getByLabel('Mobile phone').click();await page.keyboard.type(mobile)}
  if(work){
    await page.locator('.cf-main').getByRole('button',{name:'phone',exact:true}).click();
    await button(page,'work').click();await page.keyboard.type(work);
  }
  if(email){await page.getByLabel('Personal email').click();await page.keyboard.type(email)}
  await page.locator('.cf-main .cf-bar').getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.locator('.page-person')).toBeVisible();await settled(page);
}
