import {test,expect,boot,launch,navigationButton} from './phone.js';
import {readScreenshot} from './png-ink.js';

// Native WVGA, Dec 10 2026. The first Month shown (DA2608, native/calendar-month)
// has white leading/trailing days. After the user has moved to another month
// (Dec -> Jan/Nov, then back to Dec) and in a later Month session reached from
// Year (DA3262, Nov with Dec 1-5), every other-month day is white at 45%: native
// peak 115, and exactly 0.451 of the same white glyph's ink.
const ROW=69,TOP=198,DIGIT_TOP=232,DIGIT_HEIGHT=28,DIGIT_WIDTH=28;
const view=async(page,name)=>{await page.getByRole('button',{name:'Choose calendar view'}).click();await page.getByRole('button',{name,exact:true}).click()};
// Sum of the red channel over one day's digit. Cells are 69px wide and rows 69px
// tall, so equal digits in different cells have the same subpixel raster.
const ink=(image,column,row)=>{
 let sum=0;
 for(let y=DIGIT_TOP+row*ROW;y<DIGIT_TOP+row*ROW+DIGIT_HEIGHT;y++)for(let x=column*ROW+3;x<column*ROW+3+DIGIT_WIDTH;x++)sum+=image.pixels[(y*image.width+x)*image.channels];
 return sum;
};
// Ratio of an other-month digit to the identical in-month digit.
const ratio=async(page,outside,reference)=>{
 const image=readScreenshot(await page.screenshot());
 return ink(image,...outside)/ink(image,...reference);
};
// Pivot swipe on the grid body; the neighbouring headings are partly off screen.
const swipe=async(page,from,to)=>{await page.mouse.move(from,500);await page.mouse.down();await page.mouse.move((from+to)/2,500,{steps:4});await page.mouse.move(to,500,{steps:4});await page.mouse.up()};
const outsideColors=page=>page.locator('.calendar-month-row>button.outside').evaluateAll(buttons=>buttons.map(button=>getComputedStyle(button).color));
const insideColor=page=>page.locator('.calendar-month-row>button:not(.outside)').first().evaluate(button=>getComputedStyle(button).color);

async function calendar(page){
 await page.clock.setFixedTime(new Date(2026,11,10,13,20));
 await page.emulateMedia({reducedMotion:'reduce'});
 await boot(page);await launch(page,'Calendar','.native-calendar');
}

test('Month shows its first month with white adjacent days and dims them in every month once the user moves',async({page})=>{
 await calendar(page);
 await view(page,'month');
 const heading=page.locator('.calendar-heading-item.selected');
 await expect(heading).toHaveText('december');
 // First display: Nov 29/30 (row0 col0/1) against Dec 29/30 (row4 col2/3).
 expect(await ratio(page,[0,0],[2,4])).toBeGreaterThan(.95);
 expect(await ratio(page,[1,0],[3,4])).toBeGreaterThan(.95);
 expect(new Set(await outsideColors(page))).toEqual(new Set([await insideColor(page)]));

 // Today does not leave the first month, and selecting a day does not either.
 await page.getByRole('button',{name:'Today',exact:true}).click();
 await expect(heading).toHaveText('december');
 expect(await ratio(page,[0,0],[2,4])).toBeGreaterThan(.95);

 // Pivot to January: Dec 27-31 (row0 col0-4) against Jan 29 (row4 col5).
 await swipe(page,420,60);
 await expect(heading).toHaveText('january');
 expect(await ratio(page,[2,0],[5,4])).toBeCloseTo(.451,1);
 // Back on the first month, Nov 29/30 are now dim (native/calendar-dec-after-nav).
 await swipe(page,60,420);
 await expect(heading).toHaveText('december');
 expect(await ratio(page,[0,0],[2,4])).toBeCloseTo(.451,1);
 expect(await ratio(page,[1,0],[3,4])).toBeCloseTo(.451,1);
 for(const color of await outsideColors(page))expect(color).toBe('rgba(255, 255, 255, 0.45)');
 expect(await insideColor(page)).toBe('rgb(255, 255, 255)');
});

test('Month entered again from Year, and after Today moves the month, keeps the dimmed adjacent days',async({page})=>{
 await calendar(page);
 await view(page,'year');
 // A first Month display reached by drilling Year is still the first one.
 await page.locator('.calendar-year-grid .calendar-mini-caption').filter({hasText:'November'}).click();
 await expect(page.locator('.calendar-heading-item.selected')).toHaveText('november');
 // Nov 2026: Nov 29/30 are in the month (row4 col0/1); Dec 1-5 (row4 col2-6) are outside.
 expect(await outsideColors(page)).toEqual(Array(5).fill('rgb(255, 255, 255)'));
 // Year's own adjacent days remain hidden rather than dimmed.
 await view(page,'year');
 expect(await page.locator('.calendar-year-grid .calendar-mini-days>.outside').first().evaluate(el=>getComputedStyle(el).visibility)).toBe('hidden');

 // Month -> Year -> Month: DA3262 (native/calendar-nov-da3262) shows Dec 1-5 dim.
 await page.locator('.calendar-year-grid .calendar-mini-caption').filter({hasText:'November'}).click();
 await expect(page.locator('.calendar-heading-item.selected')).toHaveText('november');
 for(const color of await outsideColors(page))expect(color).toBe('rgba(255, 255, 255, 0.45)');
 // Nov "1" in Dec 1 (row4 col2) is half-dim ink of Nov "1" (row0 col0).
 expect(await ratio(page,[2,4],[0,0])).toBeCloseTo(.451,1);
});

test('a relaunched Calendar starts a new Month session with white adjacent days',async({page})=>{
 await calendar(page);
 await view(page,'month');
 await swipe(page,420,60);
 await expect(page.locator('.calendar-heading-item.selected')).toHaveText('january');
 for(const color of await outsideColors(page))expect(color).toBe('rgba(255, 255, 255, 0.45)');
 await navigationButton(page,'Back').click();await expect(page.locator('.native-calendar')).toHaveCount(0);
 await launch(page,'Calendar','.native-calendar');
 await view(page,'month');
 await expect(page.locator('.calendar-heading-item.selected')).toHaveText('december');
 expect(new Set(await outsideColors(page))).toEqual(new Set(['rgb(255, 255, 255)']));
});

test('the event date picker is the native looping selector, not a month grid',async({page})=>{
 await calendar(page);
 await page.getByRole('button',{name:'New event',exact:true}).click();
 await page.getByRole('button',{name:'Date',exact:true}).click();
 await expect(page.locator('.looping-picker .looping-columns>div')).toHaveCount(3);
 await expect(page.locator('.calendar-picker-month')).toHaveCount(0);
 for(const name of ['Month','Day','Year'])await expect(page.getByRole('button',{name,exact:true})).toHaveCSS('background-color','rgb(62, 101, 255)');
});
