import {test,expect,boot,apps,settled} from './phone.js';

// A Galaxy-sized page below Chrome's address bar. Every focused field must sit whole between the
// status bar and the on-screen keyboard.
test.use({viewport:{width:412,height:705},hasTouch:true,isMobile:true});

async function visible(page,field){
 await expect(field).toBeFocused();
 const keyboard=page.locator('.soft-keyboard');await expect(keyboard).toBeVisible();
 await page.waitForTimeout(500);
 const f=await field.boundingBox(),k=await keyboard.boundingBox(),tray=await page.locator('.display>.status-bar').boundingBox();
 const label=await field.getAttribute('aria-label')||await field.getAttribute('placeholder')||'field';
 expect.soft(f.y,`${label} is below the status bar`).toBeGreaterThanOrEqual(tray.y+tray.height-.5);
 expect.soft(f.y+f.height,`${label} is above the keyboard`).toBeLessThanOrEqual(k.y+.5);
}
const launchApp=async(page,name)=>{
 await boot(page);await apps(page);await settled(page);
 await page.locator('.native-app-column').getByRole('button',{name,exact:true}).tap();await settled(page);
};

test('Calendar event fields stay in view for today and for another day',async({page})=>{
 await launchApp(page,'Calendar');
 await page.getByRole('button',{name:'New event',exact:true}).tap();
 const subject=page.getByLabel('Subject'),location=page.getByLabel('Location');
 await expect(subject).toBeVisible();await page.waitForTimeout(500);
 for(const day of ['today','another day']){
  if(day!=='today'){
   await page.getByRole('button',{name:'Back',exact:true}).last().tap();
   await page.getByRole('button',{name:'Date',exact:true}).tap();
   await page.getByRole('button',{name:'Day',exact:true}).focus();await page.keyboard.press('ArrowDown');
   await page.getByRole('button',{name:'done',exact:true}).tap();
  }
  await subject.tap();await visible(page,subject);
  await location.tap();await visible(page,location);
 }
 await page.getByRole('button',{name:'Back',exact:true}).last().tap();
 await page.getByRole('button',{name:'more details',exact:true}).tap();
 const description=page.locator('.calendar-description');
 await description.scrollIntoViewIfNeeded();await description.tap();await visible(page,description);
});

test('alarm name and voicemail number stay in view',async({page})=>{
 await launchApp(page,'Alarms');
 await page.getByRole('button',{name:'add',exact:true}).tap();
 await expect(page.locator('.native-alarms')).not.toHaveAttribute('data-motion');
 const name=page.locator('.alarm-form input');await name.tap();await visible(page,name);
 await boot(page,'/?inspect=settings&view=phonesettings');await settled(page);
 await page.getByRole('switch',{name:'Use default voicemail number'}).tap();
 const number=page.getByRole('textbox',{name:'Voicemail number'});
 await number.tap();await visible(page,number);
});

test('contact form fields and the message field stay in view',async({page})=>{
 await launchApp(page,'People');
 await page.getByRole('button',{name:'new',exact:true}).tap();
 await expect(page.locator('.cf-main')).toBeVisible();await settled(page);await page.waitForTimeout(500);
 const mobile=page.getByLabel('Mobile phone');
 await mobile.tap();await visible(page,mobile);
 await page.getByRole('button',{name:'Back',exact:true}).last().tap();
 await page.getByRole('button',{name:'Name',exact:true}).tap();
 const page2=page.locator('.cf-page:not([inert]) input');
 await expect(page.getByLabel('First name')).toBeVisible();await page.waitForTimeout(500);
 for(let i=0,count=await page2.count();i<count;i++){
  const field=page2.nth(i);await field.focus();await visible(page,field);
 }
 await launchApp(page,'Messaging');
 await page.getByRole('button',{name:'new',exact:true}).tap();await settled(page);
 for(const label of ['type a text message','Recipient']){
  const field=page.getByLabel(label,{exact:true});await field.tap();await visible(page,field);
 }
});
