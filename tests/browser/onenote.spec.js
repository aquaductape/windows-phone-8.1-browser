import {test,expect,boot,launch,navigationButton,settled} from './phone.js';
import {readScreenshot} from './png-ink.js';

// Native WVGA recordings 9e307d97f1454b3aa7b3e7e0305c743d (Welcome scroll, list),
// ca99417279a4438f8a59b0b50ec004d4 (launch, overflow) and 7c98380a05c6469f963621b5b7bf1c4a
// (shopping list, trip plan top). Boxes are dark-ink extents (r+g+b<600) of the
// settled 480x800 frames: [left, top, right, bottom] in display pixels.
// A cold dev server can spend most of the default 30 s compiling the first app load.
test.describe.configure({timeout:60000});
const near=(actual,expected,tolerance,label)=>expect(Math.abs(actual-expected),`${label}: ${actual}, native ${expected}`).toBeLessThanOrEqual(tolerance);
function darkInk({width,channels,pixels},[x0,y0,x1,y1]){
 let left=width,top=1e9,right=0,bottom=0;
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
  const i=(y*width+x)*channels;
  if(pixels[i]+pixels[i+1]+pixels[i+2]>=600)continue;
  left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
 }
 if(!right)throw new Error('No ink in '+JSON.stringify([x0,y0,x1,y1]));
 return[left,top,right,bottom];
}
async function display(page,testInfo,name){
 await page.evaluate(()=>document.fonts.ready);
 return readScreenshot(await page.locator('.display').screenshot({path:testInfo.outputPath(name+'.png'),animations:'disabled'}));
}
// Vertical edges within 1 px; glyph edges move left/right by up to 3 px (hinted native advances).
function expectBoxes(image,boxes,label){
 for(const [name,region,native] of boxes){
  const actual=darkInk(image,region);
  for(const i of [1,3])near(actual[i],native[i],1,`${label} ${name} ${i===1?'top':'bottom'}`);
  for(const i of [0,2])near(actual[i],native[i],3,`${label} ${name} ${i?'right':'left'}`);
 }
}
const open=async(page,title)=>{
 await page.locator('.onenote-list>button',{hasText:title}).click();
 await expect(page.locator('.onenote-note h2')).toHaveText(title);
 await expect(page.locator('.onenote-page')).not.toHaveClass(/forward-out/);
 await page.waitForTimeout(400);
};
// The list and the note page stay mounted; only the shown one is visible.
const quickNotes=async page=>{await expect(page.locator('.onenote-list')).toBeVisible();await expect(page.locator('.onenote-page')).toBeHidden();await page.waitForTimeout(400)};

test('the OneNote tile opens Quick Notes instead of the old account notice',async({page},testInfo)=>{
 await boot(page);await launch(page,'OneNote','.native-onenote');
 // The placeholder raised "Microsoft account required" 1050 ms after launch.
 await page.waitForTimeout(1400);
 await expect(page.getByRole('alertdialog')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Quick Notes',exact:true})).toBeVisible();
 expect(await page.locator('.onenote-list>button').allTextContents()).toEqual(['Welcome to OneNote','Sample trip plan','Sample shopping list']);
 await expect(page.locator('.display>.status-bar')).toHaveCSS('background-color','rgb(128, 57, 123)');
 await expect(page.locator('.onenote-bar')).toHaveCSS('background-color','rgb(221, 221, 221)');
 expectBoxes(await display(page,testInfo,'list'),[
  ['header',[0,40,480,90],[24,55,128,72]],['title',[0,85,480,170],[24,93,397,154]],['page icon',[0,200,75,262],[32,216,59,253]],
  ['Welcome',[75,200,480,262],[85,219,435,248]],['trip',[75,285,480,345],[85,302,342,339]],['shopping',[75,368,480,430],[85,385,415,422]],
  // The app bar's own line on its last row is not part of the commands.
  ['commands',[150,728,330,798],[175,741,305,787]]],'list');
 // The overflow raises the bar to 192 px with labels and the one menu item.
 await page.getByRole('button',{name:'More options'}).click();
 const bar=await page.locator('.onenote-bar').boundingBox(),box=await page.locator('.display').boundingBox();
 near(bar.y-box.y,608,1,'expanded bar top');
 expectBoxes(await display(page,testInfo,'expanded'),[['commands',[150,600,330,672],[174,620,306,668]],['select pages',[0,715,480,775],[25,727,192,759]]],'expanded');
 await navigationButton(page,'Back').click();
 await expect(page.getByRole('button',{name:'select pages'})).toHaveCount(0);
 await expect(page.locator('.native-onenote')).toBeVisible();
});

const pictures=page=>expect.poll(()=>page.locator('.onenote-note img').evaluateAll(list=>list.every(img=>img.complete&&img.naturalWidth))).toBe(true);
const toEnd=page=>page.locator('.onenote-note').evaluate(el=>{el.scrollTop=el.scrollHeight});
// Each note: native top, native rest state at its end (after release, not the held squeeze), then Back.
const notes={
 'Welcome to OneNote':async(page,testInfo)=>{
  await pictures(page);
  expectBoxes(await display(page,testInfo,'welcome-top'),[['crumb',[0,40,480,90],[25,55,191,74]],['title',[0,90,480,135],[21,100,364,126]],['first line',[0,160,480,190],[21,167,451,187]],
   ['Capture',[0,270,480,300],[20,277,102,297]],['capture picture',[0,420,480,545],[44,432,388,531]],['Go',[0,555,480,586],[20,564,49,580]]],'Welcome');
  await toEnd(page);
  expectBoxes(await display(page,testInfo,'welcome-end'),[['Access',[0,425,480,456],[20,432,363,452]],['last line',[0,560,480,595],[20,568,213,588]]],'Welcome end');
 },
 'Sample trip plan':async(page,testInfo)=>{
  await pictures(page);
  expectBoxes(await display(page,testInfo,'trip-top'),[['title',[0,90,480,138],[21,100,276,133]],['flight',[0,160,480,195],[21,170,257,191]],
   ['Places',[0,285,480,315],[21,293,163,310]],['Statue',[75,315,480,350],[82,324,251,345]],['checked box',[30,315,70,350],[38,320,61,344]]],'trip');
  await expect(page.locator('.onenote-note input:checked')).toHaveCount(2);
  await toEnd(page);
  // The notebook stores the map at 434x430 (its bitmap is 480x475).
  expectBoxes(await display(page,testInfo,'trip-end'),[['map',[0,100,480,728],[20,130,454,560]]],'trip end');
 },
 'Sample shopping list':async(page,testInfo)=>{
  expectBoxes(await display(page,testInfo,'shopping'),[['Groceries',[0,160,480,192],[20,170,119,187]],['Party supplies',[0,370,480,405],[21,379,166,400]],
   ['Banner',[75,462,480,500],[83,472,155,488]]],'shopping');
  expect(await page.locator('.onenote-note label').evaluateAll(rows=>rows.map(row=>(row.querySelector('input').checked?'x ':'- ')+row.textContent)))
   .toEqual(['x Milk','x Bread','- Red apples','- Chocolate ice cream','x Tomato soup','- Paper plates and napkins','x Balloons','- Banner']);
 }
};
for(const [title,check] of Object.entries(notes))test(`"${title}" matches the native note and Back returns to Quick Notes, then Start`,async({page},testInfo)=>{
 await boot(page);await launch(page,'OneNote','.native-onenote');await quickNotes(page);
 await open(page,title);await check(page,testInfo);
 await navigationButton(page,'Back').click();await quickNotes(page);
 await navigationButton(page,'Back').click();await settled(page);
 await expect(page.locator('.native-onenote')).toHaveCount(0);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
});

test('notes open with the shell turnstile and always start at the top',async({page})=>{
 await boot(page);await launch(page,'OneNote','.native-onenote');await quickNotes(page);
 await page.locator('.onenote-list>button',{hasText:'Welcome to OneNote'}).click();
 // The list leaves first (250 ms), then the page turns in.
 await expect(page.locator('.onenote-list')).toHaveClass(/forward-out/);
 await expect(page.locator('.onenote-page')).toHaveClass(/\bforward\b/);
 await page.locator('.onenote-note').evaluate(el=>{el.scrollTop=400});
 // The breadcrumb returns like Back.
 await page.locator('.onenote-crumb').click();
 await expect(page.locator('.onenote-page')).toHaveClass(/backward-out/);
 await expect(page.locator('.onenote-list')).toHaveClass(/\bbackward\b/);
 await open(page,'Welcome to OneNote');
 expect(await page.locator('.onenote-note').evaluate(el=>el.scrollTop)).toBe(0);
});
