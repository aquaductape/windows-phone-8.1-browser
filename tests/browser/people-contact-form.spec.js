import {test,expect,boot,navigationButton,launch,settled} from './phone.js';
import {createContact} from './contact-helpers.js';

test('People opens a fresh contact form and shows a saved contact after Back',async({page})=>{
  await boot(page,'/?inspect=people&empty=1');
  const newContact=page.getByRole('button',{name:'new',exact:true});
  await createContact(page,{first:'Sam',last:'Fields',mobile:'555 0123'});
  // Saving shows the new contact's profile; Back returns to the People list, where the contact now appears.
  await navigationButton(page,'Back').click();
  await expect(page.getByRole('button',{name:/Sam Fields/})).toBeVisible();
  await newContact.click();
  await expect(page.locator('.cf-name>span')).toHaveText('');
  await expect(page.locator('.cf-main .cf-bar').getByRole('button',{name:'Save',exact:true})).toBeDisabled();
  await navigationButton(page,'Back').click();
  await expect(page.getByRole('button',{name:/Sam Fields/})).toBeVisible();
});

test('profile calls the selected number and Messaging resolves a saved alternative',async({page})=>{
  await boot(page);await launch(page,'People','.people-hub');
  const button=name=>page.getByRole('button',{name,exact:true});
  await createContact(page,{first:'Abe',last:'Two',mobile:'555-0111',work:'555-0222'});
  for(const [label,number] of [['work','555-0222'],['mobile','555-0111']]){
    await button('call '+label+' '+number).click();
    const call=page.locator('.route-session[data-active="true"] .call-screen');
    await expect(call.getByRole('heading')).toHaveText('Abe Two');
    await expect(call.getByText(number)).toBeVisible();
    await call.getByRole('button',{name:'end call'}).click();
    await expect(page.locator('.contact-profile')).toBeVisible();await settled(page);
  }
  await navigationButton(page,'Start').click();await launch(page,'Messaging','.page-messages');
  await button('new').click();
  await page.getByLabel('Recipient',{exact:true}).fill('(555) 0222');
  await page.getByLabel('type a text message').fill('Alternate number test');
  await button('send').click();
  await expect(page.locator('.thread-header h1')).toHaveText('Abe Two');
  await expect(page.locator('.bubble.sent')).toHaveText(/Alternate number test/);
});

test('an unknown text recipient cannot match a contact with no phone number',async({page})=>{
  await boot(page);await launch(page,'People','.people-hub');
  const button=name=>page.getByRole('button',{name,exact:true});
  await createContact(page,{first:'Email',last:'Only',email:'only@example.org'});
  await navigationButton(page,'Back').click();await expect(page.locator('.people-hub')).toBeVisible();await settled(page);
  await navigationButton(page,'Start').click();await launch(page,'Messaging','.page-messages');
  await button('new').click();
  await page.getByLabel('Recipient',{exact:true}).fill('Unknown Recipient');
  const draft=page.getByLabel('type a text message');await draft.fill('Keep this unsent');
  await button('send').click();
  await expect(page.getByRole('alertdialog',{name:'Check recipient'})).toBeVisible();
  await button('close').click();await expect(draft).toHaveValue('Keep this unsent');
});
