import {test,expect,boot,launch} from './phone.js';
import {readScreenshot,whiteInk} from './png-ink.js';

test('the Messaging compose microphone glyph keeps the native 14x23 ink inside its ring',async({page},testInfo)=>{
 await boot(page);await launch(page,'Messaging','.page-messages');
 await page.getByRole('button',{name:'new',exact:true}).click();
 await expect(page.getByRole('button',{name:'speak',exact:true})).toBeVisible();
 await page.waitForTimeout(500);
 const image=readScreenshot(await page.locator('.display').screenshot({path:testInfo.outputPath('compose-commands.png')}));
 // Native emulator, New message: the microphone is x317-330, y753-775 (14x23 px) in a ring
 // centred at 323,765, with the ring and neighbouring attach clip already matching. The
 // 32 px Cortana mask at full 6.67cqw drew it 20x29 (x314-333, y751-779). The box below
 // stays inside the ring's inner edge, so only the glyph is measured.
 const ink=whiteInk(image,{x:311,y:750,width:26,height:30});
 const near=(actual,expected,label)=>expect(Math.abs(actual-expected),`${label}: ${actual}, native ${expected}`).toBeLessThanOrEqual(1);
 near(ink.left,317,'mic left');near(ink.right,331,'mic right');near(ink.top,753,'mic top');near(ink.bottom,776,'mic bottom');
 await testInfo.attach('microphone-ink',{body:JSON.stringify(ink),contentType:'application/json'});
});
