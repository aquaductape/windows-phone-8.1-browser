import {test,expect,boot,apps,launch,navigationButton} from './phone.js';
import {readScreenshot} from './png-ink.js';

test('ba2368ef Calculator keys keep their contents during the hold and commit on release',async({page})=>{
 await boot(page);await apps(page);await launch(page,'Calculator','.utility-calculator');
 const result=page.locator('.calculator-display'),memory=page.getByLabel('Memory stored'),pending=page.getByLabel('Pending calculation');
 const blue='rgb(62, 101, 255)',white='rgb(255, 255, 255)';
 let last=['0','',''];
 // Original WVGA coordinates and captured results, including the memory flag
 // surviving C and disappearing only on MC.
 for(const [key,x,y,display,expression,flag] of [
  ['4',42,547,'4','',''],['+',420,650,'4','4 +',''],['3',270,646,'3','4 +',''],
  ['=',418,748,'7','',''],['M+',415,270,'7','','M'],['C',43,270,'0','','M'],
  ['MR',290,264,'7','','M'],['MC',165,268,'7','','']
 ]){
  const button=page.locator('.calculator-keys').getByRole('button',{name:key,exact:true});
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+4,y+1);
  await expect(button).toHaveCSS('background-color',key==='='?white:blue);
  await expect(result).toHaveText(last[0]);await expect(pending).toHaveText(last[1]);await expect(memory).toHaveText(last[2]);
  if(key==='+'||key==='='){
   const img=readScreenshot(await page.locator('.display').screenshot());
   const pos=((key==='+'?646:746)*img.width+420)*img.channels;
   expect([...img.pixels.subarray(pos,pos+3)]).toEqual(key==='+'?[255,255,255]:[0,0,0]);
  }
  await page.mouse.up();await expect(result).toHaveText(display);
  await expect(pending).toHaveText(expression);await expect(memory).toHaveText(flag);
  last=[display,expression,flag];
 }
 await navigationButton(page,'Back').click();await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');
});
