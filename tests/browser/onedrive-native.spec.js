import {test,expect,boot,navigationButton} from './phone.js';
import {replayPointerPath} from './replay-pointer-path.js';

// Original dispatch offsets/positions: e7cfbf38 request-21 and 4112ff68 request-7.
const swipe=[[0,401],[28,382],[56,362],[84,343],[113,323],[141,304],[169,285],[197,265],[226,246],[254,226],[284,207],[312,187],[338,168],[368,149],[396,129],[423,110],[456,90],[482,71],[489,71]].map(([ms,x])=>[ms,x,505]);
const hold=[[0,240],[157,240],[233,242],[438,242],[488,240],[558,240],[559,240]].map(([ms,x])=>[ms,x,521]);
test('OneDrive pivots under held contact, retries from blank space on release, and Back retains the pane',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Photos',exact:true}).click();
 const photos=page.locator('.photo-hub'),drive=page.locator('.route-session[data-active=true] .drive-files');
 await photos.getByRole('button',{name:'albums',exact:true}).click();
 await photos.getByRole('button',{name:'OneDrive',exact:true}).click();
 await expect(page.locator('.drive-splash')).toHaveText('OneDrive');
 const prompt=page.getByRole('alertdialog',{name:'Microsoft account required'}),back=navigationButton(page,'Back');
 await prompt.getByRole('button',{name:'cancel',exact:true}).click();await expect(prompt).toBeVisible();await back.click();
 await expect(drive).not.toHaveAttribute('data-returning','true');await expect(drive).toHaveAttribute('data-pane','files');
 // Sample the two transforms within the original contact, not just the final label.
 await drive.evaluate(el=>el.addEventListener('pointerdown',()=>{
  let poses=[];el._held=poses;
  let active=true;el.addEventListener('pointerup',()=>active=false,{once:true});
  function read(){if(!active)return;const rect=s=>el.querySelector(s).getBoundingClientRect().left;
   poses.push([rect('header')-22,rect('.drive-error')-36]);requestAnimationFrame(read)}read();
 },{once:true}));
 await replayPointerPath(page,swipe);
 const held=await drive.evaluate(el=>el._held);
 expect(held.some(([head,body])=>Math.abs(body+116)<13&&Math.abs(head+28)<5)).toBe(true);
 await expect(drive).toHaveAttribute('data-pane','recent');await expect(prompt).toBeVisible();await back.click();
 await expect(drive).not.toHaveAttribute('data-returning','true');
 const hit=await page.evaluate(()=>document.elementFromPoint(240,521)?.closest('button')?.className);expect(hit).toBe('drive-retry');
 // The contact is steady in the source; its tiny drift does not tilt the body.
 await drive.evaluate(el=>el.addEventListener('pointerup',()=>{
  el._released=[el.dataset.pane,!!document.querySelector('[role=alertdialog]'),el.querySelector('.drive-error').getBoundingClientRect().x];
 },{once:true}));
 await replayPointerPath(page,hold);expect(await drive.evaluate(el=>el._released)).toEqual(['recent',false,36]);
 await expect(prompt).toBeVisible();await expect(page.locator('.status-bar')).toHaveCSS('background-color','rgb(31, 31, 31)');
 await back.click();await expect(drive).toHaveAttribute('data-pane','recent');await expect(drive).not.toHaveAttribute('data-returning','true');
 await back.click();await expect(photos.locator('.photo-tabs button').first()).toHaveText('albums');
 // 1abe6d3b: with OneDrive already warm, Cancel alone leaves a settled Files pane.
 await photos.getByRole('button',{name:'OneDrive',exact:true}).click();await prompt.getByRole('button',{name:'cancel',exact:true}).click();
 await expect(drive).not.toHaveAttribute('data-returning','true');await expect(drive).toHaveAttribute('data-pane','files');
 await expect(drive.locator('.drive-retry')).toBeEnabled();
});
