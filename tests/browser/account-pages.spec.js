import {test,expect,boot,launch,hardware,settled} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

// Native WVGA emulator captures (Outlook tile, then Kid's Corner tile, dark theme, 480x800).
// Ink boxes below were measured on those screenshots with the same whiteInk() thresholds.
const near=(actual,expected,tolerance,label)=>expect(Math.abs(actual-expected),`${label}: ${actual}, native ${expected}`).toBeLessThanOrEqual(tolerance);
async function display(page,testInfo,name){
 const box=await page.locator('.display').boundingBox();
 return{box,image:readScreenshot(await page.locator('.display').screenshot({path:testInfo.outputPath(name)}))};
}
function inkBox(image,[x,y,right,bottom,threshold=220]){const i=whiteInk(image,{x,y,width:right-x,height:bottom-y},threshold);return[i.left,i.top,i.right,i.bottom]}
// Vertical edges are within 1 px; glyph rasterisation moves left/right edges by up to 3-5 px on a few titles.
function expectInk(image,region,native,horizontal,label){
 const actual=inkBox(image,region);
 near(actual[1],native[1],1,label+' top');near(actual[3],native[3],1,label+' bottom');
 near(actual[0],native[0],horizontal,label+' left');near(actual[2],native[2],horizontal+2,label+' right');
}
const rowTitles=['Microsoft account','Exchange','Yahoo! Mail','Google','iCloud','other account','advanced setup'];
const rowSubtitles=['Outlook.com, Xbox, Skype, and OneDrive','Exchange, Office 365','','','','POP and IMAP',''];

test('the Outlook tile opens the native ADD AN ACCOUNT page, not a sign-in notice',async({page},testInfo)=>{
 await boot(page);await launch(page,'Outlook','.page-mail');
 // The old placeholder raised "Microsoft account" 1050 ms after the splash.
 await page.waitForTimeout(1400);
 await expect(page.getByRole('alertdialog')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'ADD AN ACCOUNT',exact:true})).toBeVisible();
 const rows=page.locator('.page-mail .add-account-list>button');
 await expect(rows).toHaveCount(7);
 expect(await rows.locator('b').allTextContents()).toEqual(rowTitles);
 expect(await rows.evaluateAll(buttons=>buttons.map(button=>button.querySelector('small')?.textContent??''))).toEqual(rowSubtitles);
 const{box,image}=await display(page,testInfo,'add-account.png');
 // Icons are the original 43 px SET.* resources at x=24 on an 87 px pitch (native pixels match exactly).
 const icons=page.locator('.page-mail .add-account-list img');
 for(let i=0;i<7;i++){
  const rect=await icons.nth(i).boundingBox();
  near(rect.x-box.x,24,.5,`icon ${i} x`);near(rect.y-box.y,138+87*i,.5,`icon ${i} y`);near(rect.width,43,.5,`icon ${i} width`);
 }
 expect(await icons.evaluateAll(list=>list.map(img=>img.getAttribute('src').split('/').pop()))).toEqual(['microsoft.svg','exchange.svg','yahoo.svg','mail.svg','mail.svg','mail.svg','advanced.svg']);
 expectInk(image,[0,40,480,90],[25,56,222,72],2,'header');
 expectInk(image,[78,138,480,176],[85,145,368,172],3,'Microsoft account');
 expectInk(image,[78,178,480,208,100],[85,184,445,204],1,'Microsoft subtitle');
 expectInk(image,[78,225,480,270],[85,232,232,268],3,'Exchange');
 expectInk(image,[78,305,480,360],[86,319,272,346],3,'Yahoo! Mail');
 expectInk(image,[78,395,480,445],[85,406,198,442],3,'Google');
 expectInk(image,[78,482,480,530],[85,493,182,520],3,'iCloud');
 expectInk(image,[78,572,480,612],[85,580,305,607],3,'other account');
 expectInk(image,[78,614,480,640,100],[85,619,211,634],1,'POP and IMAP');
 expectInk(image,[78,655,480,712],[85,667,334,702],3,'advanced setup');
 // Icon ink: envelope (x29-61) and gear (x29-61) sit inside their 43 px boxes.
 near(inkBox(image,[0,395,75,445])[0],29,1,'envelope left');near(inkBox(image,[0,655,75,712])[3],696+1,1,'gear bottom');
});

test('account rows tilt under a finger, open a local notice, and Back returns to Start',async({page})=>{
 await boot(page);await launch(page,'Outlook','.page-mail');
 const google=page.locator('.page-mail .add-account-list>button').nth(3),box=await google.boundingBox();
 await page.mouse.move(box.x+box.width-40,box.y+box.height/2);await page.mouse.down();
 await expect(google).toHaveAttribute('data-control-contact','');
 await expect.poll(()=>google.evaluate(el=>getComputedStyle(el).transform)).toMatch(/^matrix3d/);
 // The 12 px pan threshold cancels a tap, as for Settings rows.
 await page.mouse.move(box.x+box.width-40,box.y+box.height/2+30,{steps:4});await page.mouse.up();
 await expect(page.getByRole('alertdialog')).toHaveCount(0);
 await google.click();
 const alert=page.getByRole('alertdialog');
 await expect(alert.getByRole('heading',{name:"Can't connect"})).toBeVisible();
 await hardware(page,'Back').click();
 await expect(alert).toHaveCount(0);
 await expect(page.locator('.page-mail')).toBeVisible();
 await page.locator('.page-mail .add-account-list>button').nth(6).click();
 await expect(alert).toBeVisible();
 await alert.getByRole('button',{name:'close'}).click();
 await hardware(page,'Back').click();
 await expect(page.locator('.page-mail')).toHaveCount(0);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
});

test("the Kid's Corner tile opens the native intro page with its bottom next button",async({page},testInfo)=>{
 await boot(page);await launch(page,"Kid's Corner",'.page-kidcorner');
 await expect(page.locator('.page-kidcorner .app-header')).toHaveCount(0);
 await expect(page.locator('.page-kidcorner')).not.toContainText(/KID.S CORNER/);
 await expect(page.getByRole('heading',{name:"Kid's Corner",exact:true})).toBeVisible();
 const paragraphs=page.locator('.page-kidcorner .kids-intro p');
 expect(await paragraphs.evaluateAll(list=>list.map(p=>p.innerText))).toEqual([
  "Kid's Corner is a place on your phone\nwhere you can share apps, videos, games,\nand music with your child. They'll have a\nStart screen of their own and easy access\nto the items you add there.",
  "Your child can open Kid's Corner by\nswiping left from the lock screen."]);
 await page.waitForTimeout(300);
 const{box,image}=await display(page,testInfo,'kids-corner.png');
 // kids.png: title x24-241 y91-123, paragraph lines every 27 px from y165, Learn more y432-448 with a
 // 1 px underline at y450, bar #1f1f1f from y728, next button x24-227 y740-787 (3 px border).
 expectInk(image,[0,60,480,150],[25,92,241,123],1,'title');
 expectInk(image,[0,150,480,320],[24,166,438,295],1,'first paragraph');
 expectInk(image,[0,320,480,410],[24,335,379,384],1,'second paragraph');
 expectInk(image,[0,420,480,449],[24,433,136,448],2,'Learn more');
 const underline=inkBox(image,[0,449,300,456]);
 near(underline[1],450,0,'underline y');near(underline[3]-underline[1],1,0,'underline thickness');near(underline[0],24,1,'underline left');
 const px=(x,y)=>Array.from(image.pixels.subarray((y*image.width+x)*image.channels,(y*image.width+x)*image.channels+3));
 expect(px(5,727)).toEqual([0,0,0]);expect(px(5,728)).toEqual([31,31,31]);expect(px(5,798)).toEqual([31,31,31]);
 // Not native: every app bar ends in a line that sets it apart from the phone buttons.
 expect(px(5,799)).toEqual([61,61,61]);
 const next=await page.getByRole('button',{name:'next',exact:true}).boundingBox();
 near(next.x-box.x,24,.5,'next x');near(next.y-box.y,740,.5,'next y');near(next.width,204,.5,'next width');near(next.height,48,.5,'next height');
 expectInk(image,[40,750,215,780],[104,757,146,772],1,'next label');
});

test("Kid's Corner next and Learn more raise local notices and Back leaves the page",async({page})=>{
 await boot(page);await launch(page,"Kid's Corner",'.page-kidcorner');
 const alert=page.getByRole('alertdialog');
 await page.getByRole('button',{name:'next',exact:true}).click();
 await expect(alert.getByRole('heading',{name:'Kid’s Corner'})).toBeVisible();
 await alert.getByRole('button',{name:'close'}).click();
 await page.getByRole('button',{name:'Learn more',exact:true}).click();
 await expect(alert.getByRole('heading',{name:"Can't connect"})).toBeVisible();
 await hardware(page,'Back').click();
 await expect(alert).toHaveCount(0);
 await hardware(page,'Back').click();
 await expect(page.locator('.page-kidcorner')).toHaveCount(0);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
});

test('Settings > email+accounts > add an account opens the same page with a trailing more link',async({page},testInfo)=>{
 await boot(page,'/?inspect=settings&view=accounts');
 await page.getByRole('button',{name:/^add an account/}).click();
 const settingsPage=page.locator('.page-add-account');
 await expect(settingsPage.getByRole('heading',{name:'ADD AN ACCOUNT',exact:true})).toBeVisible();
 await settled(page);
 expect(await settingsPage.locator('.add-account-list>button>b').allTextContents()).toEqual(rowTitles);
 // Wait out the forward page transition before measuring ink.
 await page.waitForFunction(()=>document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).every(a=>a.playState!=='running'));
 let previous;
 await expect.poll(async()=>{const shot=(await page.locator('.display').screenshot()).toString('base64'),same=shot===previous;previous=shot;return same},{intervals:[250]}).toBe(true);
 // Native settings-add-account.png: only this entry ends with "more", whiteInk box [24,744,92,759] (32 px Semilight).
 const {image}=await display(page,testInfo,'settings-add-account.png');
 expectInk(image,[10,725,130,790],[24,744,92,759],2,'more');
 await settingsPage.getByRole('button',{name:'more',exact:true}).click();
 await expect(page.getByRole('alertdialog')).toContainText("Can't get all accounts");
 await expect(page.getByRole('alertdialog')).toContainText("We can't get a full list of accounts right now.");
});
