import {test,expect,boot,navigationButton,launch,settled} from './phone.js';

test('5ae268da Calendar keeps a short stationary drag and exposes the app bar during a held drag',async({page})=>{
 await page.clock.setFixedTime(new Date(2026,11,10,17));
 await boot(page);await launch(page,'Calendar','.native-calendar');
 const display=await page.locator('.display').boundingBox();
 const point=(x,y)=>page.mouse.move(display.x+x,display.y+y);
 const heading=page.locator('.native-calendar > .calendar-projection .calendar-heading-item.selected'),bar=page.locator('.calendar-footer');
 const top=async()=>Math.round((await bar.boundingBox()).y-display.y);
 await page.mouse.click(display.x+268,display.y+627);
 await expect(heading).toHaveText('this week');
 // Step 10 stops at 239 of the 480 native pixels before releasing.
 await point(369,180);await page.mouse.down();await point(130,185);
 await page.waitForTimeout(270);await page.mouse.up();
 await expect(heading).toHaveText('this week');
 await point(153,756);await page.mouse.down();
 const today=page.getByRole('button',{name:'Today',exact:true});
 await expect(today).toHaveAttribute('data-contact','true');
 await point(229,706);await expect(today).not.toHaveAttribute('data-contact','true');
 await point(153,756);await expect(today).toHaveAttribute('data-contact','true');
 await point(229,706);await page.mouse.up();
 await point(437,745);await page.mouse.down();
 // 0979a346: the bar starts from the sample that passes the slop, so 745 to 720 to 637 lifts it by 83.
 await point(437,720);await point(430,637);await expect.poll(top).toBe(645);
 await point(396,375);await expect.poll(top).toBe(473);
 await page.mouse.up();await expect.poll(top).toBe(473);
 await expect(bar.getByText('tasks',{exact:true})).toBeVisible();
 await point(323,510);await page.mouse.down();await point(209,631);await page.mouse.up();
 await expect(page.getByRole('dialog',{name:'Calendar view'})).toHaveCount(0);
 await page.getByRole('button',{name:'Choose calendar view'}).click();
 const menu=page.getByRole('dialog',{name:'Calendar view'});
 await expect(menu).toBeVisible();await expect.poll(()=>menu.boundingBox().then(box=>Math.round(box.y-display.y))).toBe(478);
 await point(216,681);await page.mouse.down();await point(295,721);await page.mouse.up();await expect(menu).toBeVisible();
 await menu.getByRole('button',{name:'month'}).click();await expect(heading).toHaveText('december');
});

test('5ae268da dragging a recent app downward moves the card with its caption and closes it on release',async({page})=>{
 await boot(page);await launch(page,'Calendar','.native-calendar');
 await navigationButton(page,'Start').click();await settled(page);
 await launch(page,'Calendar','.native-calendar');
 const back=await navigationButton(page,'Back').boundingBox();
 await page.mouse.move(back.x+back.width/2,back.y+back.height/2);await page.mouse.down();
 const recents=page.getByRole('region',{name:'Recent apps'});await expect(recents).toBeVisible();await page.mouse.up();
 await expect(recents.getByRole('button',{name:'Return to Start'})).toHaveCount(0);
 await expect.poll(()=>page.locator('.task-stage').evaluate(el=>el.getAnimations().length)).toBe(0);
 const card=recents.locator('.task-card[data-task="calendar"]'),before=await card.boundingBox();
 const x=before.x+166,y=before.y+257;
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-20,y+200);
 await expect.poll(()=>card.boundingBox().then(box=>Math.round(box.y-before.y))).toBe(142);
 await page.mouse.move(x-43,y+420);
 await expect.poll(()=>card.boundingBox().then(box=>Math.round(box.y-before.y))).toBe(301);
 await expect(card).toHaveCSS('opacity','0.4');await page.mouse.up();
 await expect(card).toHaveCount(0);await expect(page.locator('.native-calendar')).toHaveCount(0);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
});
