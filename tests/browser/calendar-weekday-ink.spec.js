import {test,expect,boot,launch} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

const weekday=async(page,frame)=>{
 const image=readScreenshot(await page.screenshot());
 // Independent native DA2608/3262/3542 all give this Sun ink rectangle.
 const ink=whiteInk(image,{x:0,y:160,width:65,height:36},120);
 for(const[key,value]of Object.entries({left:5,top:173,right:34,bottom:186}))expect(Math.abs(ink[key]-value),`native frame${frame} Sun ${key}`).toBeLessThanOrEqual(1);
};

const currentBorder=async(page,region,expected,frame)=>{
 const {width,channels,pixels}=readScreenshot(await page.screenshot());
 let left=width,top=800,right=0,bottom=0,count=0;
 for(let y=region.y;y<region.y+region.height;y++)for(let x=region.x;x<region.x+region.width;x++){
  const i=(y*width+x)*channels;
  if(pixels[i]>=120||pixels[i+1]>=160||pixels[i+2]<=170)continue;
  left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);count++;
 }
 expect(count).toBeGreaterThan(40);
 for(const[i,value]of[left,top,right,bottom].entries())expect(Math.abs(value-expected[i]),`native frame${frame} current border edge${i}`).toBeLessThanOrEqual(1);
};

test('native Month weekdays align before and after the recorded Year drilldown and inline selection',async({page})=>{
 await page.clock.setFixedTime(new Date(2026,11,10));await page.emulateMedia({reducedMotion:'reduce'});
 await boot(page);await launch(page,'Calendar','.native-calendar');
 const view=async name=>{await page.getByRole('button',{name:'Choose calendar view'}).click();await page.getByRole('button',{name,exact:true}).click()};
 await view('month');await weekday(page,2608);
 expect((await page.locator('.calendar-month-row').evaluateAll(rows=>rows.map(row=>row.getBoundingClientRect().top)))).toEqual([198,267,336,405,474]);
 await view('year');await currentBorder(page,{x:400,y:620,width:50,height:50},[412,630,430,647],3064);
 await page.locator('.calendar-year-grid .calendar-mini-caption').filter({hasText:'November'}).click();await weekday(page,3262);
 await page.locator('.calendar-month-row').nth(2).locator('button').nth(4).click();await weekday(page,3542);
 expect((await page.locator('.calendar-month-row').evaluateAll(rows=>rows.map(row=>row.getBoundingClientRect().top)))).toEqual([129,198,267,590,659]);
 await page.locator('.calendar-month-row').nth(2).locator('button').nth(4).click();
 await page.locator('.calendar-month-row').nth(0).locator('button').nth(4).click();await view('week');
 await currentBorder(page,{x:350,y:700,width:90,height:28},[381,708,404,724],4863);
});
