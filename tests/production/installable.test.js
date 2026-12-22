import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {preview} from 'vite';
import {chromium} from 'playwright';
import {boot} from '../browser/phone.js';

test('the built page is installable, its icons load, and it cancels the browser install banner',async()=>{
  const dist=fileURLToPath(new URL('../../dist/',import.meta.url)),base=process.env.VITE_BASE||'/';
  const server=await preview({configFile:false,logLevel:'silent',base,build:{outDir:dist},preview:{host:'127.0.0.1',port:0,strictPort:true}});
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage(),home=`http://127.0.0.1:${server.httpServer.address().port}${base}`;
    await boot(page,home);
    const client=await page.context().newCDPSession(page);
    const {url,errors,data}=await client.send('Page.getAppManifest');
    assert.equal(url,home+'manifest.webmanifest');assert.deepEqual(errors,[]);
    const {installabilityErrors}=await client.send('Page.getInstallabilityErrors');
    // Playwright's browser contexts count as private windows, where nothing can be installed.
    assert.deepEqual(installabilityErrors.map(e=>e.errorId).filter(id=>id!=='in-incognito'),[]);
    const manifest=JSON.parse(data);
    assert.equal(manifest.display,'standalone','the installed app shows no browser controls');
    assert.equal(new URL(manifest.start_url,url).href,home);assert.equal(new URL(manifest.scope,url).href,home);
    const touch=await page.locator('link[rel=apple-touch-icon]').evaluate(el=>el.href);
    for(const [src,sizes] of [...manifest.icons.map(icon=>[new URL(icon.src,url).href,icon.sizes]),[touch,'180x180']]){
      const size=await page.evaluate(async src=>{const image=new Image();image.src=src;await image.decode();return image.naturalWidth+'x'+image.naturalHeight},src);
      assert.equal(size,sizes,src);
    }
    assert.equal(await page.evaluate(()=>dispatchEvent(new Event('beforeinstallprompt',{cancelable:true}))),false,'the install banner must be cancelled');
  }finally{await browser.close();await server.close()}
});
