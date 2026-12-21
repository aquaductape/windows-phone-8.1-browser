import {test,expect} from './phone.js';
import {waitForAppRest} from '../replay/setup-rest.js';

test('reconstructed setup waits for the app plane to settle while its loading dots keep running',async({page})=>{
 await page.setContent(`<style>
 body{margin:0}.page{position:absolute;width:100px;height:100px;animation:enter 240ms linear forwards}
 .dot{width:4px;height:4px;animation:loading 1s linear infinite}
 @keyframes enter{from{transform:translateX(0)}to{transform:translateX(80px)}}
 @keyframes loading{from{transform:translateX(0)}to{transform:translateX(20px)}}
 </style><div class="route-session" data-active="true"><section class="page"><i class="dot"></i></section></div>`);
 const rest=await waitForAppRest(page);
 expect((await page.locator('.page').boundingBox()).x).toBe(80);
 expect(rest.ignoredContinuousAnimations).toBe(1);
 expect(await page.locator('.dot').evaluate(el=>el.getAnimations().some(animation=>animation.playState==='running'))).toBe(true);
});
