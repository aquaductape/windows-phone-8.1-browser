import {test,expect,boot,navigationButton,settled} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';

async function enter(page){
 await boot(page);await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
 await page.getByRole('button',{name:/^lock screen/}).click();await settled(page);
 return page.locator('.route-session[data-active=true] .native-setting-lock');
}
test('Lock detailed status expands inline under the same heading, survives Back, and remembers a selection',async({page})=>{
 const lock=await enter(page),back=navigationButton(page,'Back'),c=await page.context().newCDPSession(page);
 const press=(type,x,y)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
 // 8684c6c1: a 540 ms press with 5 px of drift.
 await press('touchStart',64,568);await page.waitForTimeout(340);await press('touchMove',69,568);
 const choice=lock.getByRole('button',{name:'Calendar',exact:true});
 await expect(choice).toHaveAttribute('data-contact-inside','');await expect(choice).toHaveCSS('background-color','rgb(255, 255, 255)');
 await page.waitForTimeout(200);await press('touchEnd');const list=lock.getByRole('listbox');
 await expect(list.getByRole('option')).toHaveText(['none','Calendar','Messaging','Phone']);
 await expect.poll(async()=>Math.round((await list.boundingBox()).y)).toBe(533);
 await expect(lock.getByRole('heading',{name:'lock screen'})).toBeVisible();
 await back.click();await expect(choice).toBeVisible();await choice.click();
 await list.getByRole('option',{name:'Messaging'}).click();await back.click();
 await page.getByRole('button',{name:/^lock screen/}).click();await settled(page);
 await expect(lock.locator('.setting-inline-choice .setting-choice')).toHaveText('Messaging');
 // 2c9c426b: Background leads to a different, full-screen selector.
 await lock.getByRole('button',{name:'choose background'}).click();
 await expect(lock.getByRole('dialog',{name:'CHOOSE BACKGROUND'}).getByRole('button')).toHaveText(['photo','Bing']);
});

test('a Lock screen flick reaches the timeout and password controls, and Back first dismisses the keypad',async({page})=>{
 const lock=await enter(page),back=navigationButton(page,'Back'),scroller=lock.locator('.native-settings-scroll');
 // Native 0a0422a0: 16 move samples from (369,653) to (367,268) in 450 ms.
 const path=Array.from({length:17},(_,i)=>[i*450/16,Math.round(369-2*i/16),Math.round(653-385*i/16)]);
 await replayPointerPath(page,[...path,[450,367,268]]);
 await expect.poll(()=>scroller.evaluate(el=>el.scrollTop)).toBe(424);
 const timeout=lock.getByRole('button',{name:'never',exact:true});
 await expect.poll(async()=>Math.round((await timeout.boundingBox()).y)).toBe(441);
 await timeout.click();const list=lock.getByRole('dialog',{name:'CHOOSE AN ITEM'});
 await expect(list.getByRole('button')).toHaveText(['30 seconds','1 minute','3 minutes','5 minutes','15 minutes','30 minutes','never']);
 await list.getByRole('button',{name:'5 minutes',exact:true}).click();
 const sw=lock.getByRole('switch',{name:'Password',exact:true});await sw.click();
 const form=lock.getByRole('dialog',{name:'Create a password'}),pad=form.getByRole('group',{name:'Numeric keypad'});
 await expect(pad).toBeVisible();await expect(form.getByRole('button',{name:'done',exact:true})).toBeDisabled();
 await pad.getByRole('button',{name:'5',exact:true}).click();await expect(form.getByLabel('New password',{exact:true})).toHaveValue('5');
 await back.click();await expect(pad).toHaveCount(0);await expect(form.getByLabel('Confirm password',{exact:true})).toBeVisible();
 await form.getByRole('button',{name:'cancel',exact:true}).click();await expect(sw).not.toBeChecked();
 await expect(lock.getByRole('button',{name:'5 minutes',exact:true})).toBeVisible();
 await back.click();await expect(page.getByRole('button',{name:/lock screen.*5 minutes/i})).toBeVisible();
});
