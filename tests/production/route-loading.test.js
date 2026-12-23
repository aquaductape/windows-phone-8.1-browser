import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {preview} from 'vite';
import {chromium} from 'playwright';
import {boot,expect,launch,navigationButton,settled} from '../browser/phone.js';

test('cold Start defers app and Settings code and styles; opening each route fetches its own files',async()=>{
  const dist=fileURLToPath(new URL('../../dist/',import.meta.url));
  const manifest=JSON.parse(await readFile(new URL('../../dist/.vite/manifest.json',import.meta.url),'utf8'));
  const routes=[['Office','.native-office'],['OneNote','.native-onenote'],['Calendar','.native-calendar'],['Photos','.photo-hub']];
  const files=name=>{const chunk=manifest['src/'+name+'.jsx'];return [chunk.file,...chunk.css].map(s=>'/'+s)};
  const browser=await chromium.launch();
  const server=await preview({configFile:false,logLevel:'silent',build:{outDir:dist},preview:{host:'127.0.0.1',port:0,strictPort:true}});
  try{
    const page=await browser.newPage({baseURL:'http://127.0.0.1:'+server.httpServer.address().port,viewport:{width:480,height:884}});
    const requests=[],errors=[];
    page.on('request',r=>requests.push(new URL(r.url()).pathname));
    page.on('pageerror',e=>errors.push(e.message));
    await boot(page);await page.waitForLoadState('networkidle');
    const settings=['LockSettings','TonePicker','ApplicationSettings'];
    const checkRequests=(name,count)=>{for(const f of files(name))assert.equal(requests.filter(s=>s===f).length,count,name+' requests: '+f)};
    for(const name of [...routes.map(([name])=>name),...settings])checkRequests(name,0);
    for(const [name,scene] of routes){
      await launch(page,name,scene);
      for(const f of files(name))assert.equal(requests.filter(s=>s===f).length,1,'first app request: '+f);
      if(name!=='Photos'){await navigationButton(page,'Start').click();await settled(page)}
    }
    const box=await navigationButton(page,'Back').boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
    await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
    await expect(page.locator('.task-card[data-task="photos"] .photo-hub')).toHaveCSS('position','relative');
    await page.getByRole('button',{name:'Return to Photos',exact:true}).click();
    await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
    await expect(page.locator('.photo-hub')).toBeVisible();
    for(const f of files('Photos'))assert.equal(requests.filter(s=>s===f).length,1,'resume must reuse '+f);
    await navigationButton(page,'Start').click();await settled(page);
    await page.getByRole('button',{name:'Open action center',exact:true}).click();
    await page.getByRole('button',{name:'ALL SETTINGS',exact:true}).click();
    const lock=page.getByRole('button',{name:/^lock screen/});await expect(lock).toBeVisible();
    for(const name of settings)checkRequests(name,0);
    await lock.click();await expect(page.locator('.lock-fields')).toHaveCSS('display','contents');
    checkRequests('LockSettings',1);checkRequests('TonePicker',0);checkRequests('ApplicationSettings',0);
    await navigationButton(page,'Back').click();await page.getByRole('button',{name:/^ringtones\+sounds/}).click();
    await page.getByRole('button',{name:'Pure',exact:true}).click();
    await expect(page.locator('.tone-picker')).toBeVisible();checkRequests('TonePicker',1);
    await navigationButton(page,'Back').click();await expect(page.locator('.tone-picker')).toHaveCount(0);
    await navigationButton(page,'Back').click();await page.getByRole('button',{name:'applications',exact:true}).click();
    await page.getByRole('button',{name:'photos+camera',exact:true}).click();
    await expect(page.locator('.application-settings')).toBeVisible();checkRequests('ApplicationSettings',1);
    for(const name of settings)checkRequests(name,1);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await server.close()}
});
