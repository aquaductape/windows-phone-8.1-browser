import {test,expect,boot,settled} from './phone.js';

test.use({viewport:{width:412,height:860},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'});

const opened=page=>page.locator('.route-session[data-active=true] .native-phone');
async function touch(page,points,wait=14){
 const client=await page.context().newCDPSession(page),at=([x,y])=>[{x,y}];
 await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:at(points[0])});
 for(const point of points.slice(1)){await page.waitForTimeout(wait);await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:at(point)})}
 await page.waitForTimeout(wait);await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
const phoneTile=async page=>{const box=await page.locator('.native-start').getByRole('button',{name:'Phone',exact:true}).boundingBox();return [box.x+box.width/2,box.y+box.height/2]};

test('the first tap after swiping back to Start opens its tile',async({page})=>{
 await boot(page);const list=page.locator('.home-pane-apps');
 await touch(page,[[300,500],[270,500],[235,500],[200,500]]);await expect(list).toHaveAttribute('aria-hidden','false');await page.waitForTimeout(400);
 await touch(page,[[100,500],[130,500],[165,500],[200,500]]);await expect(list).toHaveAttribute('aria-hidden','true');await page.waitForTimeout(500);
 await touch(page,[await phoneTile(page)],35);
 await expect(opened(page)).toBeVisible();
});

// The browser decides when to swallow a click, so remove it here to check exactly which taps are recovered.
test('a swallowed tap is sent once; holds, drags and taps that stop a moving list are not',async({page})=>{
 await boot(page);
 const send=(...steps)=>page.evaluate(async steps=>{
  const button=document.createElement('button');button.id='probe';document.querySelector('.phone').append(button);
  let clicks=0;button.addEventListener('click',()=>clicks++);
  for(const [type,x=0,wait=0] of steps){
   if(wait)await new Promise(done=>setTimeout(done,wait));
   button.dispatchEvent(type==='scroll'?new Event('scroll'):new PointerEvent(type,{bubbles:true,isPrimary:true,pointerType:'touch',clientX:x,clientY:5}));
  }
  await new Promise(done=>setTimeout(done,150));button.remove();return clicks;
 },steps);
 expect(await send(['pointerdown'],['pointerup']),'tap').toBe(1);
 expect(await send(['pointerdown'],['pointerup'],['click']),'tap with its own click').toBe(1);
 expect(await send(['pointerdown'],['pointerup',0,600]),'hold').toBe(0);
 expect(await send(['pointerdown'],['pointerup',30]),'drag').toBe(0);
 expect(await send(['scroll'],['pointerdown'],['pointerup']),'tap that stops a list').toBe(0);
 await settled(page);
});
