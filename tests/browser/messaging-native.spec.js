import {test,expect,boot,launch,navigationButton,settled} from './phone.js';
import {readScreenshot} from './png-ink.js';
import {replayPointerPath} from './replay-pointer-path.js';

async function messaging(page){await boot(page);await launch(page,'Messaging','.page-messages');}
const back=page=>navigationButton(page,'Back').click();
const btn=(page,name)=>page.getByRole('button',{name,exact:true});
const path=(x,y,dx=4)=>[[0,x,y],[160,x,y],[235,x+dx,y+1],[440,x+dx,y+1],[490,x,y],[560,x,y],[561,x,y]];

test('empty Threads ignores Select, shows only settings and drafts, and opens a two-stage Search',async({page})=>{
 await messaging(page);await expect(page.getByText('No messages',{exact:true})).toBeVisible();
 await expect(btn(page,'select')).toBeDisabled();
 await replayPointerPath(page,path(241,761));await expect(page.locator('.message-menu')).toHaveCount(0);
 await replayPointerPath(page,path(443,747));await expect(page.locator('.message-menu button')).toHaveText(['settings','drafts']);
 await expect.poll(()=>page.evaluate(()=>document.elementFromPoint(44,672)?.closest('button')?.textContent)).toBe('drafts');
 await replayPointerPath(page,path(44,672));await expect(page.getByText('No drafts',{exact:true})).toBeVisible();
 await back(page);await settled(page);await btn(page,'More options').click();await btn(page,'settings').click();
 await expect(page.getByRole('switch',{name:'Text message backup'})).not.toBeChecked();
 await expect(btn(page,'the last month')).toBeDisabled();
 const swipe=[[0,256,665],...Array.from({length:17},(_,i)=>[Math.round((i+1)*450/17),256,Math.round(665-337*(i+1)/17)]),[451,256,328]];
 await settled(page);await replayPointerPath(page,swipe);
 const center=btn(page,'4259999999');
 // c150ec90: the flick reaches the SMS center number, border top y566;
 // the old mouse path stopped with it at y734 and clipped the caption.
 await expect.poll(async()=>Math.abs((await center.boundingBox()).y-566)).toBeLessThan(4);
 await back(page);await settled(page);await page.mouse.move(324,765);await page.mouse.down();await page.waitForTimeout(165);
 await page.mouse.move(328,766);await page.waitForTimeout(100);
 const im=readScreenshot(await page.locator('.display').screenshot());let blue=0;
 for(let y=736;y<786;y++)for(let x=300;x<349;x++){
  const i=(y*im.width+x)*im.channels;if(im.pixels[i]===62&&im.pixels[i+1]===101&&im.pixels[i+2]===255)blue++;
 }
 expect(blue).toBeGreaterThan(850);await expect(page.locator('.page-message-search')).toHaveCount(0);
 await page.mouse.up();await expect(page.getByRole('textbox',{name:'search messages'})).toBeFocused();
 await expect(page.locator('.soft-keyboard[data-mode=message-search]')).toBeVisible();
 await back(page);await expect(page.locator('.soft-keyboard')).toHaveCount(0);
 await expect(page.getByRole('textbox',{name:'search messages'})).toBeVisible();await back(page);
 await expect(page.getByText('No messages',{exact:true})).toBeVisible();
});

test('composer attachment and contact controls retain the recorded hit regions and return routes',async({page})=>{
 await messaging(page);await replayPointerPath(page,path(155,765));
 const field=page.getByRole('textbox',{name:'type a text message',exact:true});
 await expect.poll(async()=>Math.round((await field.boundingBox())?.y??0)).toBe(317);
 await expect(btn(page,'send')).toBeDisabled();
 await replayPointerPath(page,path(156,765));await expect(field).toBeVisible();
 await replayPointerPath(page,path(240,765));await expect(page.locator('.message-attach button')).toHaveText(['picture','video','my location','voice note','contact']);
 await settled(page);
 // 72dad737, picture row. A touch on a nested/enlarged target must keep the
 // row tilted in place and open the picker only on release.
 const client=await page.context().newCDPSession(page);
 const touch=(type,points)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:points});
 await touch('touchStart',[{x:28,y:146}]);await page.waitForTimeout(160);await touch('touchMove',[{x:36,y:147}]);
 const target=btn(page,'picture');await expect(target).toHaveAttribute('data-control-contact','');
 expect(await target.evaluate(el=>getComputedStyle(el).transform)).not.toBe('none');
 await touch('touchEnd',[]);await expect(page.getByText('CHOOSE PICTURE',{exact:true})).toBeVisible();
 await back(page);await expect(page.getByRole('textbox',{name:'Recipient',exact:true})).toBeFocused();
 await replayPointerPath(page,path(240,765));await expect(btn(page,'video')).toBeVisible();
 await settled(page);await replayPointerPath(page,path(31,233,6));await expect(page.getByText('CHOOSE VIDEO',{exact:true})).toBeVisible();
 await expect(page.locator('.route-session[data-active=true] .message-picture nav button')).toHaveText(['all']);
 await expect(btn(page,'camera')).toHaveCount(0);
 await back(page);await expect(page.getByRole('textbox',{name:'Recipient',exact:true})).toBeFocused();
 await expect.poll(()=>page.evaluate(()=>document.elementFromPoint(443,77)?.closest('button')?.ariaLabel)).toBe('Choose recipient');
 await replayPointerPath(page,path(443,77));await expect(page.getByText('CHOOSE A CONTACT',{exact:true})).toBeVisible();
 await expect(page.getByText("We couldn't find any contacts for that.")).toBeVisible();await expect(btn(page,'search')).toBeVisible();
 await back(page);await expect(field).toBeVisible();await expect(page.locator('.soft-keyboard[data-mode=recipient]')).toBeVisible();
});

test('composer caret gripper is the native 21px white disc with a 2px accent ring on the underline, and To: sits on the native rows',async({page})=>{
 await messaging(page);await replayPointerPath(page,path(155,765));
 await expect(page.getByRole('textbox',{name:'Recipient',exact:true})).toBeFocused();
 await settled(page);
 // The blinking text caret is real Chromium chrome, not part of the gripper.
 await page.addStyleTag({content:'input{caret-color:transparent!important}'});
 const sample=async()=>{
  const im=readScreenshot(await page.screenshot({clip:{x:0,y:0,width:480,height:800}}));
  const at=(x,y)=>{const i=(y*im.width+x)*im.channels;return[im.pixels[i],im.pixels[i+1],im.pixels[i+2]]};
  // Region x54..75,y84..110 holds only the disc and the underline row 96.
  let ring=0,rl=99,rr=0,rt=999,rb=0,dl=99,dr=0,dt=999,db=0;
  for(let y=84;y<110;y++)for(let x=50;x<82;x++){
   const[r,g,b]=at(x,y);
   if(r<130&&b>240){ring++;rl=Math.min(rl,x);rr=Math.max(rr,x);rt=Math.min(rt,y);rb=Math.max(rb,y)}
   if(y!==96&&x>=53&&Math.max(r,g,b)>40){dl=Math.min(dl,x);dr=Math.max(dr,x);dt=Math.min(dt,y);db=Math.max(db,y)}
  }
  let sum=0,weighted=0;
  for(let y=58;y<84;y++)for(let x=15;x<60;x++){const v=at(x,y)[0];sum+=v;weighted+=v*y}
  return{at,ring,ringBox:[rl,rt,rr,rb],discBox:[dl,dt,dr,db],labelY:weighted/sum};
 };
 // Native compose.png (WVGA): 84 ring pixels, ring x56..71,y88..103, disc x53..74,y86..105,
 // centre (64,96); the previous 20px disc with a grey halo had 22 ring pixels in x59..68.
 // Wait for the entry transition: three identical consecutive frames.
 let frames=[];
 await expect.poll(async()=>{const s=await sample();frames=[...frames.slice(-2),JSON.stringify([s.ring,s.ringBox,s.discBox,Math.round(s.labelY*100)])];return frames.length===3&&frames.every(f=>f===frames[0])},{timeout:10000,intervals:[200]}).toBe(true);
 const g=await sample();
 expect(g.ring).toBeGreaterThan(70);expect(g.ring).toBeLessThan(100);
 g.ringBox.forEach((v,i)=>expect(Math.abs(v-[56,88,71,103][i])).toBeLessThanOrEqual(1));
 g.discBox.forEach((v,i)=>expect(Math.abs(v-[53,86,74,105][i])).toBeLessThanOrEqual(1));
 // White fill and a white band outside the ring, accent in it, no grey halo: native column x=64.
 for(const y of [86,87,90,95,97,101,104,105])expect(g.at(64,y).every(v=>v>=235),`white at 64,${y}`).toBe(true);
 for(const y of [88,103])expect(g.at(64,y)[0],`accent ring at 64,${y}`).toBeLessThan(90);
 for(const y of [84,85,107,108])expect(Math.max(...g.at(64,y)),`no halo at 64,${y}`).toBeLessThan(25);
 // "To:" ink centroid: native 71.65 (the browser's label sat 1.9px low).
 expect(Math.abs(g.labelY-71.65)).toBeLessThan(.8);
});
