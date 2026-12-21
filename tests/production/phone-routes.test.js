import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {preview} from 'vite';
import {chromium} from 'playwright';
import {boot,expect,launch,settled} from '../browser/phone.js';

// The phone book/chooser and the call screen are deferred route chunks: Start and Phone itself never fetch them.
test('Phone downloads its phone book and call screen only when they are opened',async()=>{
  const dist=fileURLToPath(new URL('../../dist/',import.meta.url));
  const manifest=JSON.parse(await readFile(new URL('../../dist/.vite/manifest.json',import.meta.url),'utf8'));
  const files=name=>{const chunk=manifest['src/'+name+'.jsx'];return [chunk.file,...(chunk.css??[])].map(s=>'/'+s)};
  const browser=await chromium.launch();
  const server=await preview({configFile:false,logLevel:'silent',build:{outDir:dist},preview:{host:'127.0.0.1',port:0,strictPort:true}});
  try{
    const page=await browser.newPage({baseURL:'http://127.0.0.1:'+server.httpServer.address().port,viewport:{width:480,height:884}});
    const requests=[],errors=[];
    page.on('request',r=>requests.push(new URL(r.url()).pathname));
    page.on('pageerror',e=>errors.push(e.message));
    const count=(name,expected)=>{for(const f of files(name))assert.equal(requests.filter(s=>s===f).length,expected,name+' requests: '+f)};
    await boot(page,'/?demo=sample');await page.waitForLoadState('networkidle');
    count('PhonePick',0);count('CallScreen',0);
    await launch(page,'Phone','.native-phone');
    count('PhonePick',0);count('CallScreen',0);
    await page.getByRole('button',{name:'contacts',exact:true}).click();
    await expect(page.locator('.phone-pick .people-contact').first()).toBeVisible();await settled(page);
    count('PhonePick',1);count('CallScreen',0);
    await page.getByRole('button',{name:/Alex Morgan/}).click();
    await expect(page.locator('.call-screen .call-state')).toHaveText('DIALING...');
    count('CallScreen',1);count('PhonePick',1);
    await page.getByRole('button',{name:'end call',exact:true}).click();
    await expect(page.locator('.native-phone')).toBeVisible();
    await expect(page.locator('.phone-call small')).toHaveText(/^Outgoing, Mobile, /);
    count('CallScreen',1);count('PhonePick',1);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await server.close()}
});
