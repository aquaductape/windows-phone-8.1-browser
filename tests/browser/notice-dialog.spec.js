import {test,expect,boot,navigationButton} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

// Native generic notice (the system message box). Ink boxes are whiteInk(220) results measured on:
//  - the running WVGA emulator, Settings > email+accounts > add an account > more ("Can't get all accounts", 4 lines);
//  - recording f46b7fb81cc644cea812adb9af8cfbc1 frame 954 ("Microsoft account required", 4 lines, 2 buttons);
//  - recording 5de81e3482074d668dcd98eae980fed2 frame 1098 ("Are you sure?", 3 lines, 2 buttons);
//  - recording f46b7fb81cc644cea812adb9af8cfbc1 frames 192 and 1254 (2 lines; the Store's own dialog ends at y273, generic at y280).
// Every dialog: 24 px inset, 32 px semibold title on a 40 px line, 22.67 px body on 27 px lines wrapped at 432 px,
// 204x48 buttons at x24 and x252, card (#1f1f1f from y0, the tray included) ending 25 px under the buttons.
const near=(actual,expected,tolerance,label)=>expect(Math.abs(actual-expected),`${label}: ${actual}, native ${expected}`).toBeLessThanOrEqual(tolerance);
const ink=(image,[x,y,right,bottom])=>{const i=whiteInk(image,{x,y,width:right-x,height:bottom-y},220);return[i.left,i.top,i.right,i.bottom]};
// Vertical edges within 1 px; glyph rasterisation moves left/right edges by a few px.
function expectInk(image,region,native,label){
 const actual=ink(image,region);
 near(actual[1],native[1],1,label+' top');near(actual[3],native[3],1,label+' bottom');
 near(actual[0],native[0],2,label+' left');near(actual[2],native[2],4,label+' right');
}
async function display(page){return readScreenshot(await page.locator('.display').screenshot())}
const pixel=(image,x,y)=>Array.from(image.pixels.subarray((y*image.width+x)*image.channels,(y*image.width+x)*image.channels+3));
function cardBottom(image){let y=0;while(y<image.height&&pixel(image,3,y).join()==='31,31,31')y++;return y}
// LCD text fringes: the rest of the app renders grayscale, so the card must not add coloured text pixels.
function chromaticPixels(image,[x,y,right,bottom]){
 let count=0;
 for(let row=y;row<bottom;row++)for(let col=x;col<right;col++){
  const[r,g,b]=pixel(image,col,row);if(Math.max(r,g,b)-Math.min(r,g,b)>12)count++;
 }
 return count;
}
async function metrics(page){
 return page.getByRole('alertdialog').evaluate(card=>{
  const px=value=>Math.round(parseFloat(value)*1000)/1000,box=element=>{const r=element.getBoundingClientRect();return[r.x,r.y,r.width,r.height].map(Math.round)};
  const title=card.querySelector('h2'),body=card.querySelector('p'),style=getComputedStyle,origin=document.querySelector('.display').getBoundingClientRect();
  const shift=([x,y,w,h])=>[x-Math.round(origin.x),y-Math.round(origin.y),w,h];
  return{
   title:{size:px(style(title).fontSize),line:px(style(title).lineHeight),weight:style(title).fontWeight,box:shift(box(title))},
   body:{size:px(style(body).fontSize),line:px(style(body).lineHeight),box:shift(box(body)),lines:Math.round(body.getBoundingClientRect().height/parseFloat(style(body).lineHeight))},
   buttons:Array.from(card.querySelectorAll('button'),button=>shift(box(button))),
   bottom:Math.round(card.getBoundingClientRect().bottom-origin.y),
   tray:getComputedStyle(document.querySelector('.display>.status-bar')).backgroundColor,
   scrim:getComputedStyle(card.parentElement).backgroundColor
  };
 });
}
async function openAddAccountMore(page){
 await boot(page);await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
 await page.getByRole('button',{name:/^email\+accounts/}).click();
 await page.getByRole('button',{name:/^add an account/}).click();
 await page.locator('.add-account-more').click();
 await expect(page.getByRole('alertdialog',{name:"Can't get all accounts"})).toBeVisible();
 await page.waitForTimeout(300);
}

test('a four-line notice uses the native inset, type metrics, wrap width and button box',async({page},testInfo)=>{
 await openAddAccountMore(page);
 const m=await metrics(page);
 expect(m.title).toMatchObject({size:32,line:40,weight:'600'});
 expect(m.title.box.slice(1,4)).toEqual([43,434,40]);
 near(m.body.size,22.667,.01,'body font-size');expect(m.body.line).toBe(27);
 expect(m.body.box).toEqual([24,110,432,108]);expect(m.body.lines).toBe(4);
 expect(m.buttons).toEqual([[24,262,204,48]]);
 expect(m.bottom).toBe(334);
 expect(m.tray).toBe('rgb(31, 31, 31)');expect(m.scrim).toBe('rgba(0, 0, 0, 0.667)');
 const image=await display(page);
 expect(cardBottom(image)).toBe(334);
 expect(pixel(image,100,32)).toEqual([31,31,31]);expect(pixel(image,100,335)).not.toEqual([31,31,31]);
 // Native: title y53-84 x24-333, body ink starts every 27 px from y116 at x24-25, button x24-228 y262-310 (3 px border).
 expectInk(image,[0,44,480,100],[24,53,333,84],'title');
 for(const [index,[top,bottom],native] of [[0,[108,138],[25,116,413,138]],[1,[138,165],[24,143,439,165]],[2,[165,192],[24,170,403,192]],[3,[192,222],[25,197,276,219]]]){
  expectInk(image,[0,top,480,bottom],native,'body line '+(index+1));
 }
 expectInk(image,[0,250,480,320],[24,262,228,310],'button');
 // Native has no coloured subpixel fringes anywhere in the card.
 expect(chromaticPixels(image,[0,40,480,330]),'card text must be grayscale-antialiased').toBe(0);
 await page.screenshot({path:testInfo.outputPath('notice-four-lines.png'),clip:{x:0,y:0,width:480,height:800}});
});

test('a two-button three-line notice shares the row with a 24 px gap and the native card height',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
 await page.getByRole('button',{name:'applications',exact:true}).click();
 await page.locator('.route-session[data-active=true] .settings-native-list').getByRole('button',{name:'search',exact:true}).click();
 await page.locator('.route-session[data-active=true] .application-settings').getByRole('button',{name:'delete history',exact:true}).click();
 await expect(page.getByRole('alertdialog',{name:'Are you sure?'})).toBeVisible();await page.waitForTimeout(300);
 const m=await metrics(page);
 expect(m.body.lines).toBe(3);expect(m.body.box).toEqual([24,110,432,81]);
 expect(m.buttons).toEqual([[24,235,204,48],[252,235,204,48]]);
 expect(m.bottom).toBe(307);
 const image=await display(page);
 expect(cardBottom(image)).toBe(307);
 // 5de81e34 frame 1098: title y54-84 x25-220, body y116-138 / 143-162 / 170-192, buttons x24-456 y235-283.
 expectInk(image,[0,44,480,100],[25,54,220,84],'title');
 expectInk(image,[0,108,480,138],[25,116,443,138],'body line 1');
 expectInk(image,[0,138,480,165],[24,143,422,162],'body line 2');
 expectInk(image,[0,165,480,200],[24,170,287,192],'body line 3');
 expectInk(image,[0,225,480,300],[24,235,456,283],'buttons');
});

test('the Store Can’t connect notice keeps its own 7 px shorter body gap from the same native inset',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Store',exact:true}).click();
 const dialog=page.getByRole('alertdialog',{name:"Can't connect"});await expect(dialog).toBeVisible();await page.waitForTimeout(300);
 const m=await metrics(page);
 expect(m.body.lines).toBe(2);expect(m.title.box.slice(1,4)).toEqual([43,434,40]);expect(m.body.box.slice(0,3)).toEqual([24,110,432]);
 // store.png / f46b7fb8 frame 192: title y53-75, body y115-136 / 142-163, button x24-227 y201-248, card ends y273.
 expect(m.buttons).toEqual([[24,201,204,48]]);expect(m.bottom).toBe(273);
 const image=await display(page);
 expectInk(image,[0,44,480,100],[24,53,220,75],'title');
 expectInk(image,[0,108,480,138],[25,115,415,137],'body line 1');
 expectInk(image,[0,138,480,170],[24,142,434,164],'body line 2');
 expectInk(image,[0,190,480,260],[24,201,228,249],'button');
});

test('a generic two-line notice follows the 27 px line model that ends the card at y280',async({page})=>{
 await boot(page);await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
 await page.getByRole('button',{name:/^ringtones\+sounds/}).click();
 await page.getByRole('button',{name:'Learn how to add more',exact:true}).click();
 await expect(page.getByRole('alertdialog',{name:'Can’t connect'})).toBeVisible();await page.waitForTimeout(300);
 // f46b7fb8 frame 1254 (Can't set up your account, 2 lines): buttons y208-255, card ends y280.
 const m=await metrics(page);
 expect(m.body.lines).toBe(2);expect(m.buttons).toEqual([[24,208,204,48]]);expect(m.bottom).toBe(280);
 await navigationButton(page,'Back').click();await expect(page.getByRole('alertdialog')).toHaveCount(0);
});
