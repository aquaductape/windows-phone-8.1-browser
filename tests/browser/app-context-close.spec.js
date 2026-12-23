import {test,expect,boot,apps,navigationButton} from './phone.js';

async function partialContext(page){
 await page.locator('.native-app-column').getByRole('button',{name:'Calculator',exact:true}).click({button:'right'});
 const dialog=page.getByRole('dialog',{name:'Calculator options',exact:true});await expect(dialog).toBeVisible();
 // Freeze an actual intermediate compositor pose, so this interruption test
 // does not depend on machine load or an arbitrary sleep.
 return page.evaluate(()=>{
  const surface=document.querySelector('.home-pane-apps'),menu=document.querySelector('.native-app-context-menu');
  for(const element of[surface,menu])for(const animation of element.getAnimations()){animation.pause();animation.currentTime=200}
  const style=getComputedStyle(surface);return{opacity:Number(style.opacity),scale:new DOMMatrixReadOnly(style.transform).a};
 });
}

test('Back during context entry hides the menu and continuously restores the same list',async({page})=>{
 await boot(page);await apps(page);const before=await partialContext(page);
 expect(before.opacity).toBeGreaterThan(.6);expect(before.opacity).toBeLessThan(1);
 await navigationButton(page,'Back').click();
 const dialog=page.getByRole('dialog',{name:'Calculator options',exact:true});
 await expect(dialog).toHaveAttribute('data-closing','true');await expect(page.getByRole('menu')).toBeHidden();
 const closing=await page.locator('.home-pane-apps').evaluate(element=>({opacity:Number(getComputedStyle(element).opacity),scale:new DOMMatrixReadOnly(getComputedStyle(element).transform).a}));
 expect(closing.opacity).toBeGreaterThanOrEqual(before.opacity-.001);expect(closing.opacity).toBeLessThan(1);
 expect(closing.scale).toBeGreaterThanOrEqual(before.scale-.001);
 await navigationButton(page,'Back').click();
 await expect(page.locator('.home-pane-apps')).toHaveAttribute('aria-hidden','false');
 await expect(dialog).toHaveCount(0);
 await expect(page.locator('.native-apps')).toHaveJSProperty('inert',false);
 const restored=await page.locator('.home-pane-apps').evaluate(element=>({transform:element.style.transform,opacity:element.style.opacity,origin:element.style.transformOrigin}));
 expect(restored).toEqual({transform:'',opacity:'',origin:''});
 await expect(page.locator('.native-app-column').getByRole('button',{name:'Calculator',exact:true})).toBeVisible();
});

test('outside dismissal animates, while the Start button immediately cancels the closing owner',async({page})=>{
 await boot(page);await apps(page);await partialContext(page);
 await page.locator('.native-app-context').click({position:{x:470,y:40}});
 await expect(page.locator('.native-app-context')).toHaveAttribute('data-closing','true');
 await navigationButton(page,'Start').click();
 await expect(page.locator('.native-app-context')).toHaveCount(0);
 await expect(page.locator('.home-pane-start')).toHaveAttribute('aria-hidden','false');
 const restored=await page.locator('.home-pane-apps').evaluate(element=>({transform:element.style.transform,opacity:element.style.opacity}));
 expect(restored).toEqual({transform:'',opacity:''});
 // Returning can create a new modal; the canceled owner's completion must not
 // remove it or leave the retained pane inaccessible.
 await apps(page);await page.locator('.native-app-column').getByRole('button',{name:'Calendar',exact:true}).click({button:'right'});
 await expect(page.getByRole('dialog',{name:'Calendar options',exact:true})).toBeVisible();
 await navigationButton(page,'Back').click();await expect(page.locator('.native-app-context')).toHaveCount(0);
 await expect(page.locator('.home-pane-apps')).toHaveJSProperty('inert',false);
});
