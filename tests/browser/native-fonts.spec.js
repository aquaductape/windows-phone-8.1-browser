import {test,expect,boot} from './phone.js';

test('all four native Segoe WP faces load from successful local font responses',async({page},testInfo)=>{
 const responses=[];
 page.on('response',response=>{if(/\/fonts\/.*\.woff2(?:\?|$)/.test(response.url()))responses.push({file:response.url().split('/').at(-1),status:response.status()})});
 await boot(page);
 await page.getByRole('button',{name:'Open action center',exact:true}).click();
 await expect(page.getByRole('dialog',{name:'Action center',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
 await expect(page.locator('.native-setting-settings')).toBeVisible();
 await page.locator('.settings-native-list>button').filter({hasText:'start+theme'}).click();
 await expect(page.locator('.native-setting-theme')).toBeVisible();
 await page.locator('.native-setting-theme .setting-start-photo button').click({trial:true});
 await page.evaluate(()=>document.fonts.ready);
 const diagnostics=await page.evaluate(()=>{
  const button=document.querySelector('.native-setting-theme .setting-start-photo button');
  const range=document.createRange();range.selectNodeContents(button);
  const style=getComputedStyle(button),rect=range.getBoundingClientRect();
  return{faces:Array.from(document.fonts,font=>({family:font.family.replace(/["']/g,''),weight:font.weight,status:font.status})),checks:[document.fonts.check('300 37.333px "Segoe WP"'),document.fonts.check('400 24px "Segoe WP"'),document.fonts.check('600 23.04px "Segoe WP"'),document.fonts.check('350 72px "Segoe WP Semilight"')],button:{font:style.font,fontFamily:style.fontFamily,fontWeight:style.fontWeight,fontSize:style.fontSize,textWidth:rect.width}};
 });
 await testInfo.attach('native-font-diagnostics',{body:JSON.stringify({...diagnostics,responses},null,2),contentType:'application/json'});
 const shellFaces=diagnostics.faces.filter(face=>face.family.startsWith('Segoe WP'));
 expect(shellFaces.every(face=>face.status==='loaded')).toBe(true);
 expect(shellFaces.map(face=>`${face.family}:${face.weight}`).sort()).toEqual(['Segoe WP:300','Segoe WP:400','Segoe WP:600 900','Segoe WP Semilight:350'].sort());
 expect(diagnostics.faces.filter(face=>!shellFaces.includes(face)).every(face=>face.status==='unloaded')).toBe(true);
 expect(diagnostics.checks).toEqual([true,true,true,true]);
 expect(responses.map(response=>response.file).sort()).toEqual(['segoe-wp-regular.woff2','segoe-wp-light.woff2','segoe-wp-semibold.woff2','segoe-wp-semilight.woff2'].sort());
 expect(responses.every(response=>response.status===200)).toBe(true);
});
