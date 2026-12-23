import {test,expect,boot,launch,navigationButton,settled} from './phone.js';

async function compose(page,suffix='/') {
 await boot(page,suffix);
 await launch(page,'Messaging','.page-messages');
 await page.getByRole('button',{name:'new',exact:true}).click();
 const draft=page.getByRole('textbox',{name:'type a text message',exact:true});
 await expect(draft).toBeVisible();
 return draft;
}

async function trackComposer(page) {
 await page.evaluate(()=>{
  const field=document.querySelector('.message-compose textarea');
  window.composerFrames=new Promise(resolve=>{
   const frames=[],start=performance.now();
   function frame(now){
    const keyboard=document.querySelector('.soft-keyboard');
    frames.push([field.getBoundingClientRect().top,keyboard?.getBoundingClientRect().top??null]);
    if(now-start<410)requestAnimationFrame(frame);
    else resolve(frames);
   }
   requestAnimationFrame(frame);
  });
 });
}

test('the composer field and text keyboard travel together in both directions',async({page})=>{
 const draft=await compose(page);
 await draft.fill('Fidelity test');
 const top=async()=>Math.round((await draft.boundingBox()).y);
 await expect.poll(top).toBe(248);

 // Native text-keyboard recording 9f90b881 spans intermediate positions
 // between y248 and y656 on both Back and refocus, with a steady gap.
 await trackComposer(page);
 await page.keyboard.press('Escape');
 const closing=await page.evaluate(()=>window.composerFrames);
 expect(closing.at(-1)[0]).toBeCloseTo(656,0);
 expect(closing.filter(([field])=>field>260&&field<640).length).toBeGreaterThan(2);
 await expect(draft).toHaveCSS('background-color','rgb(191, 191, 191)');
 await expect(page.getByRole('region',{name:'On-screen keyboard'})).toHaveCount(0);

 await trackComposer(page);
 await draft.click();
 const opening=await page.evaluate(()=>window.composerFrames);
 expect(opening.at(-1)[0]).toBeCloseTo(248,0);
 expect(opening.filter(([field])=>field>260&&field<640).length).toBeGreaterThan(2);
 for(const [field,keyboard] of [...closing,...opening])if(keyboard!==null){
  expect(keyboard-field).toBeCloseTo(72,0);
 }
 await expect(draft).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(draft).toHaveValue('Fidelity test');
});

test('Back closes an untouched composer after its keyboard while Start and Back preserve an intentionally dismissed keyboard',async({page})=>{
 const draft=await compose(page,'/?demo=sample');
 await expect(page.getByRole('textbox',{name:'Recipient',exact:true})).toBeFocused();
 // 88d3d46a: the first Back only closes the keyboard, the second leaves.
 const keyboard=page.getByRole('region',{name:'On-screen keyboard'});
 await expect(keyboard).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(keyboard).toHaveCount(0);await settled(page);await page.waitForTimeout(500);
 await expect(page.locator('.page-compose')).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(page.locator('.page-messages')).toBeVisible();
 await page.getByRole('button',{name:'new',exact:true}).click();
 await draft.fill('Keep this draft');
 await navigationButton(page,'Back').click();
 await expect(keyboard).toHaveCount(0);
 await navigationButton(page,'Start').click();
 await expect(page.locator('.home-session')).toBeVisible();
 await navigationButton(page,'Back').click();
 await expect(draft).toHaveValue('Keep this draft');
 await settled(page);
 await expect(keyboard).toHaveCount(0);

 await page.getByRole('button',{name:'Choose recipient'}).click();
 await page.getByRole('button',{name:'Alex Morgan'}).click();
 await expect(draft).toBeFocused();
 await expect(draft).toHaveValue('Keep this draft');
 await expect(page.getByRole('textbox',{name:'Recipient',exact:true})).toHaveValue('Alex Morgan');
});
