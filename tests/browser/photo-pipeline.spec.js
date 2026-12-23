import {test,expect,boot,navigationButton,settled,apps} from './phone.js';

// Chromium supplies a synthetic webcam (a moving green test pattern) and accepts the permission prompt.
test.use({launchOptions:{args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']}});

const box=async locator=>{const b=await locator.boundingBox();return b&&[b.x,b.y,b.width,b.height].map(Math.round)};
const active='.route-session[data-active=true] ';

// Keeps every stream the page opens so a test can tell whether its tracks were stopped.
async function watchStreams(page){
 await page.addInitScript(()=>{
  window.__streams=[];
  const media=navigator.mediaDevices,real=media?.getUserMedia?.bind(media);
  if(real)media.getUserMedia=async constraints=>{const stream=await real(constraints);window.__streams.push(stream);return stream};
 });
}
const liveStreams=page=>page.evaluate(()=>window.__streams.filter(s=>s.getTracks().some(t=>t.readyState==='live')).length);
const openedStreams=page=>page.evaluate(()=>window.__streams.length);

// A deterministic camera: red left half, blue right half, so the mirrored still can be checked.
async function splitCamera(page){
 await page.addInitScript(()=>{
  window.__streams=[];
  navigator.mediaDevices.getUserMedia=async()=>{
   const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const context=canvas.getContext('2d');
   const paint=()=>{context.fillStyle='#f00';context.fillRect(0,0,320,480);context.fillStyle='#00f';context.fillRect(320,0,320,480);requestAnimationFrame(paint)};paint();
   const stream=canvas.captureStream(30);window.__streams.push(stream);return stream;
  };
 });
}
// Dominant colour of the left and right quarter of an <img>, as 'r'/'b'/other.
const sides=(page,selector)=>page.locator(selector).evaluate(async img=>{
 await img.decode();
 const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
 const context=canvas.getContext('2d');context.drawImage(img,0,0);
 const name=x=>{const [r,,b]=context.getImageData(x,canvas.height>>1,1,1).data;return r>200&&b<60?'red':b>200&&r<60?'blue':`${r},${b}`};
 return [name(Math.round(canvas.width*.2)),name(Math.round(canvas.width*.8))];
});

async function openCamera(page){
 await apps(page);
 await page.getByRole('button',{name:'Camera',exact:true}).click();
 await expect(page.locator(active+'video.cam-feed')).toBeVisible();
 await expect.poll(()=>page.locator(active+'video.cam-feed').evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
 // The page's own entry turn must have finished before geometry is read.
 await expect.poll(()=>page.locator(active+'.page').evaluate(el=>el.getAnimations().filter(a=>a.playState==='running').length)).toBe(0);
}

async function dragFiles(page,type,files,target='.display'){
 return page.evaluate(async({type,files,target})=>{
  const transfer=new DataTransfer();
  for(const f of files){
   const blob=f.text!==undefined?new Blob([f.text],{type:f.type}):await new Promise(done=>{
    const canvas=document.createElement('canvas');canvas.width=f.w||120;canvas.height=f.h||80;
    const context=canvas.getContext('2d');context.fillStyle=f.color||'#0a0';context.fillRect(0,0,canvas.width,canvas.height);canvas.toBlob(done,'image/png');
   });
   transfer.items.add(new File([blob],f.name,{type:f.type||'image/png'}));
  }
  const event=new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer});
  document.querySelector(target).dispatchEvent(event);
  return event.defaultPrevented;
 },{type,files,target});
}
const thumbs=page=>page.locator('.route-session[data-active=true] .photo-pane[aria-hidden=false] .photo-thumbs button');

test('Photos keeps its empty library and app bar by default, and no mock pictures are listed there',async({page})=>{
 await boot(page);
 await page.getByRole('button',{name:'Photos',exact:true}).click();await settled(page);
 const hub=page.locator(active+'.photo-hub');
 await expect(hub.locator('.photo-pane[aria-hidden=false]')).toHaveText("Snap some pictures and they'll show up here.");
 await expect(hub.locator('.photo-thumbs')).toHaveCount(0);
 await expect(page.locator('.app-bar')).toHaveCount(0);
 await hub.getByRole('button',{name:'albums',exact:true}).click();
 await expect(hub.locator('.photo-album')).toHaveText(['Camera Roll','OneDrive']);
 expect(await box(hub.getByRole('button',{name:'Camera Roll'}))).toEqual([24,203,210,210]);
});

test('the Camera tile opens the webcam viewfinder at the native geometry, and Back stops every track',async({page})=>{
 await watchStreams(page);await boot(page);await openCamera(page);
 const cam=page.locator(active+'.cam');
 expect(await box(cam.locator('video.cam-feed'))).toEqual([24,82,432,576]);
 expect(await box(cam.getByRole('button',{name:'flash: auto'}))).toEqual([216,24,48,48]);
 expect(await box(cam.getByRole('button',{name:'front camera'}))).toEqual([312,24,48,48]);
 expect(await box(cam.getByRole('button',{name:'take photo'}))).toEqual([290,670,93,93]);
 await expect(cam.getByRole('button',{name:'More options'})).toBeVisible();
 await expect(page.locator('.status-bar')).toHaveCount(0);
 expect(await liveStreams(page)).toBe(1);
 await navigationButton(page,'Back').click();
 await expect(page.locator('video.cam-feed')).toHaveCount(0);
 expect(await liveStreams(page)).toBe(0);
 // Back returned to the app list; opening the camera again starts a new stream.
 await page.getByRole('button',{name:'Camera',exact:true}).click();
 await expect.poll(()=>liveStreams(page)).toBe(1);expect(await openedStreams(page)).toBe(2);
});

test('opening Recents releases the camera and returning to the Camera card starts it again',async({page})=>{
 await watchStreams(page);await boot(page);await openCamera(page);
 expect(await liveStreams(page)).toBe(1);
 const back=await navigationButton(page,'Back').boundingBox();
 await page.mouse.move(back.x+back.width/2,back.y+back.height/2);await page.mouse.down();
 await expect(page.getByRole('region',{name:'Recent apps'})).toBeVisible();await page.mouse.up();
 await expect.poll(()=>liveStreams(page)).toBe(0);
 await page.getByRole('button',{name:'Return to Camera',exact:true}).click();
 await expect(page.getByRole('region',{name:'Recent apps'})).toHaveCount(0);
 await expect.poll(()=>liveStreams(page)).toBe(1);
 await expect(page.getByRole('button',{name:'take photo'})).toBeEnabled();
});

test('the ••• menu opens photos+camera settings, and Back returns to a live viewfinder',async({page})=>{
 await watchStreams(page);await boot(page);await openCamera(page);
 const cam=page.locator(active+'.cam');
 await cam.getByRole('button',{name:'More options'}).click();
 // The first Back closes the menu, the second leaves for Settings only after Settings is chosen.
 await navigationButton(page,'Back').click();await expect(cam.getByRole('button',{name:'settings'})).toHaveCount(0);
 await cam.getByRole('button',{name:'More options'}).click();
 await cam.getByRole('button',{name:'settings'}).click();
 await expect(page.locator('.application-settings')).toBeVisible();
 await expect.poll(()=>liveStreams(page)).toBe(0);
 await navigationButton(page,'Back').click();
 await expect(page.getByRole('button',{name:'take photo'})).toBeEnabled();
 expect(await liveStreams(page)).toBe(1);
});

test('shutter reviews a horizontally mirrored still; retake reopens the camera; accept saves to Camera Roll and returns it',async({page})=>{
 await splitCamera(page);await boot(page);await openCamera(page);
 const cam=page.locator(active+'.cam');
 expect(await sidesOfVideo(page)).toEqual(['red','blue']);
 await cam.getByRole('button',{name:'take photo'}).click();
 const still=cam.locator('img.cam-still');await expect(still).toBeVisible();
 expect(await box(still)).toEqual([24,82,432,576]);
 expect(await sides(page,active+'img.cam-still')).toEqual(['blue','red']);
 expect(await box(cam.getByRole('button',{name:'accept',exact:true}))).toEqual([24,740,204,48]);
 expect(await box(cam.getByRole('button',{name:'retake',exact:true}))).toEqual([252,740,204,48]);
 await expect(cam.getByRole('button',{name:'take photo'})).toBeHidden();
 expect(await liveStreams(page)).toBe(0);
 // Retake returns to a live viewfinder with a new stream.
 await cam.getByRole('button',{name:'retake',exact:true}).click();
 await expect(cam.getByRole('button',{name:'take photo'})).toBeEnabled();
 expect(await openedStreams(page)).toBe(2);expect(await liveStreams(page)).toBe(1);
 // The Back button from the review means retake, and a second Back leaves the camera.
 await cam.getByRole('button',{name:'take photo'}).click();await expect(still).toBeVisible();
 await navigationButton(page,'Back').click();await expect(cam.getByRole('button',{name:'take photo'})).toBeEnabled();
 await cam.getByRole('button',{name:'take photo'}).click();
 await cam.getByRole('button',{name:'accept',exact:true}).click();
 await expect(page.locator('video.cam-feed')).toHaveCount(0);
 expect(await liveStreams(page)).toBe(0);
 // The shot is the first Camera Roll picture, mirrored like the review, and it survives a reload.
 await page.getByRole('button',{name:'Photos',exact:true}).click();await settled(page);
 await expect(thumbs(page)).toHaveCount(1);
 expect(await box(thumbs(page).first())).toEqual([24,203,99,99]);
 expect(await sides(page,active+'.photo-pane[aria-hidden=false] .photo-thumbs img')).toEqual(['blue','red']);
 await expect(page.locator('.app-bar .app-command')).toHaveText(['select']);
 await page.reload();await page.evaluate(()=>document.fonts.ready);
 await page.getByRole('button',{name:'Photos',exact:true}).click();await settled(page);
 await expect(thumbs(page)).toHaveCount(1);
 // Tapping it shows the picture full size.
 await thumbs(page).first().click();
 await expect(page.locator(active+'.photo-view img')).toHaveAttribute('src',/^blob:/);
 await navigationButton(page,'Back').click();await expect(thumbs(page)).toHaveCount(1);
 // It is the Camera Roll cover, and no Uploads album appears for it.
 const albums=page.locator(active+'.photo-hub');
 await albums.getByRole('button',{name:'albums',exact:true}).click();
 await expect(albums.locator('.photo-album')).toHaveText(['Camera Roll','OneDrive']);
 await expect(albums.getByRole('button',{name:'Camera Roll'}).locator('img')).toHaveAttribute('src',/^blob:/);
});
async function sidesOfVideo(page){
 return page.locator(active+'video.cam-feed').evaluate(video=>{
  const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;
  const context=canvas.getContext('2d');context.drawImage(video,0,0);
  const name=x=>{const [r,,b]=context.getImageData(x,canvas.height>>1,1,1).data;return r>200&&b<60?'red':b>200&&r<60?'blue':`${r},${b}`};
  return [name(Math.round(canvas.width*.2)),name(Math.round(canvas.width*.8))];
 });
}

test('the Photos camera command opens the same camera, and accepting returns to Photos with the picture listed first',async({page})=>{
 await boot(page,'/?demo=sample');
 await page.getByRole('button',{name:'Photos',exact:true}).click();await settled(page);
 await page.getByRole('button',{name:'camera',exact:true}).click();
 await expect(page.locator(active+'video.cam-feed')).toBeVisible();
 await expect.poll(()=>page.locator(active+'video.cam-feed').evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
 await page.getByRole('button',{name:'take photo'}).click();await page.getByRole('button',{name:'accept',exact:true}).click();
 await expect(page.locator(active+'.photo-hub')).toBeVisible();
 await expect(thumbs(page)).toHaveCount(1);
 // The existing sample photographs are still listed after it.
 await expect(page.locator(active+'.photo-grid img')).toHaveCount(4);
});

test('camera permission denied shows a notice and a black viewfinder instead of breaking',async({page})=>{
 await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('Permission denied','NotAllowedError'))});
 await boot(page);await apps(page);await page.getByRole('button',{name:'Camera',exact:true}).click();
 const notice=page.getByRole('alertdialog',{name:'Camera unavailable'});
 await expect(notice).toBeVisible();
 await expect(notice).toContainText('Camera access is blocked');
 await expect(page.getByRole('button',{name:'take photo'})).toBeDisabled();
 await expect(page.locator('video.cam-feed')).toBeHidden();
 await navigationButton(page,'Back').click();await expect(notice).toHaveCount(0);
 await expect(page.getByRole('button',{name:'take photo'})).toBeVisible();
 await navigationButton(page,'Back').click();await expect(page.getByRole('button',{name:'take photo'})).toHaveCount(0);
});

test('a page without mediaDevices (insecure context) or without a camera gets the same native notice',async({page})=>{
 await page.addInitScript(()=>{Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true})});
 await boot(page);await apps(page);await page.getByRole('button',{name:'Camera',exact:true}).click();
 await expect(page.getByRole('alertdialog',{name:'Camera unavailable'})).toContainText('secure connection');
 await expect(page.getByRole('button',{name:'take photo'})).toBeDisabled();
});
test('a host without a notice handler still gets the message inside the viewfinder',async({page})=>{
 await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('Permission denied','NotAllowedError'))});
 await boot(page,'/?inspect=photo-flow&plain');
 await page.getByRole('button',{name:'choose only',exact:true}).click();
 await page.locator('.pf.choose .pf-bar').getByRole('button',{name:'camera'}).click();
 await expect(page.getByRole('alert')).toContainText('Camera access is blocked');
 await expect(page.getByRole('alertdialog')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'take photo'})).toBeDisabled();
});
test('no camera device reports that none was found',async({page})=>{
 await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('none','NotFoundError'))});
 await boot(page);await apps(page);await page.getByRole('button',{name:'Camera',exact:true}).click();
 await expect(page.getByRole('alertdialog',{name:'Camera unavailable'})).toContainText('No camera was found');
});

test('dropping image files anywhere adds them to the Uploads album with a thin outline cue; other files and text fields are left alone',async({page})=>{
 await boot(page);
 const png={name:'a.png',type:'image/png',color:'#c00',w:200,h:100};
 // Over the phone: a subtle accent outline, and the drop is claimed so the tab never navigates away.
 expect(await dragFiles(page,'dragenter',[png])).toBe(false);
 await expect(page.locator('.photo-drop-cue')).toHaveCount(1);
 expect(await dragFiles(page,'dragover',[png])).toBe(true);
 expect(await page.locator('.photo-drop-cue').evaluate(el=>getComputedStyle(el).borderTopWidth)).toBe('2px');
 // Non-image files show no cue and are not stored, but still must not navigate the page.
 await dragFiles(page,'dragleave',[png]);await expect(page.locator('.photo-drop-cue')).toHaveCount(0);
 const text={name:'notes.txt',type:'text/plain',text:'hello'};
 await dragFiles(page,'dragenter',[text]);await expect(page.locator('.photo-drop-cue')).toHaveCount(0);
 expect(await dragFiles(page,'drop',[text])).toBe(true);
 await page.getByRole('button',{name:'Photos',exact:true}).click();await settled(page);
 await expect(page.locator(active+'.photo-pane[aria-hidden=false]')).toHaveText("Snap some pictures and they'll show up here.");
 // Dropping two images while Photos/All is open updates it immediately.
 await dragFiles(page,'dragenter',[png]);
 expect(await dragFiles(page,'drop',[png,{...png,name:'b.png',color:'#06c'}])).toBe(true);
 await expect(page.locator('.photo-drop-cue')).toHaveCount(0);
 await expect(thumbs(page)).toHaveCount(2);
 expect(await box(thumbs(page).first())).toEqual([24,203,99,99]);expect(await box(thumbs(page).nth(1))).toEqual([135,203,99,99]);
 await expect(page.locator('.app-bar .app-command')).toHaveText(['select']);
 // A file dropped onto a text field is the field's business.
 await page.evaluate(()=>{const input=document.createElement('input');input.id='drop-field';input.type='text';document.querySelector('.display').append(input)});
 expect(await dragFiles(page,'dragover',[png],'#drop-field')).toBe(false);
 expect(await dragFiles(page,'drop',[png],'#drop-field')).toBe(false);
 await expect(thumbs(page)).toHaveCount(2);
 // They are listed under All, but their album is Uploads: Camera Roll stays empty and has no cover.
 const hub=page.locator(active+'.photo-hub');
 await hub.getByRole('button',{name:'albums',exact:true}).click();
 await expect(hub.locator('.photo-album')).toHaveText(['Camera Roll','Uploads','OneDrive']);
 expect(await box(hub.getByRole('button',{name:'Uploads'}))).toEqual([246,203,210,210]);
 await expect(hub.getByRole('button',{name:'Camera Roll'}).locator('img')).toHaveCount(0);
 await expect(hub.getByRole('button',{name:'Uploads'}).locator('img')).toHaveAttribute('src',/^blob:/);
 await hub.getByRole('button',{name:'Camera Roll'}).click();await settled(page);
 await expect(page.locator(active+'.photo-pane[aria-hidden=false]')).toHaveText("Snap some pictures and they'll show up here.");
 await expect(thumbs(page)).toHaveCount(0);
 await navigationButton(page,'Back').click();await expect(hub.getByRole('button',{name:'Uploads'})).toBeVisible();
 await hub.getByRole('button',{name:'Uploads'}).click();await settled(page);
 await expect(page.locator(active+'.photo-hub').getByRole('heading',{name:'uploads'})).toBeVisible();
 await expect(thumbs(page)).toHaveCount(2);
 await expect.poll(()=>box(thumbs(page).first())).toEqual([24,203,99,99]);
 await navigationButton(page,'Back').click();await expect(hub.getByRole('button',{name:'Uploads'})).toBeVisible();
});

test('dropped photos stay in Uploads after a reload, and ones stored in the Camera Roll by an earlier visit are moved there',async({page})=>{
 await boot(page);
 // A record in the old layout: a dropped file filed under Camera Roll.
 await page.evaluate(()=>new Promise((done,fail)=>{
  const canvas=document.createElement('canvas');canvas.width=60;canvas.height=40;canvas.getContext('2d').fillStyle='#c60';canvas.getContext('2d').fillRect(0,0,60,40);
  canvas.toBlob(blob=>{
   const open=indexedDB.open('wp81-photos',1);
   open.onupgradeneeded=()=>open.result.createObjectStore('photos',{keyPath:'id'});
   open.onerror=()=>fail(open.error);
   open.onsuccess=()=>{
    const tx=open.result.transaction('photos','readwrite');
    tx.objectStore('photos').put({id:'old-drop',blob,album:'Camera Roll',addedAt:1,kind:'dropped',favorite:false,alt:'old.png'});
    tx.objectStore('photos').put({id:'old-shot',blob,album:'Camera Roll',addedAt:2,kind:'camera',favorite:false,alt:'Photo from the camera'});
    tx.oncomplete=()=>{open.result.close();done()};tx.onerror=()=>fail(tx.error);
   };
  },'image/png');
 }));
 await page.reload();await page.evaluate(()=>document.fonts.ready);
 await page.getByRole('button',{name:'Photos',exact:true}).click();await settled(page);
 await expect(thumbs(page)).toHaveCount(2);
 const hub=page.locator(active+'.photo-hub');
 await hub.getByRole('button',{name:'albums',exact:true}).click();
 await expect(hub.locator('.photo-album')).toHaveText(['Camera Roll','Uploads','OneDrive']);
 await hub.getByRole('button',{name:'Camera Roll'}).click();await settled(page);
 await expect(thumbs(page)).toHaveCount(1);
 await navigationButton(page,'Back').click();
 await hub.getByRole('button',{name:'Uploads'}).click();await settled(page);
 await expect(thumbs(page)).toHaveCount(1);
 // The move was written back: the stored albums are now Uploads for the drop and Camera Roll for the camera shot.
 await expect.poll(()=>page.evaluate(()=>new Promise(done=>{
  const open=indexedDB.open('wp81-photos',1);
  open.onsuccess=()=>{const all=open.result.transaction('photos').objectStore('photos').getAll();all.onsuccess=()=>{open.result.close();done(Object.fromEntries(all.result.map(r=>[r.id,r.album])))}};
 }))).toEqual({'old-drop':'Uploads','old-shot':'Camera Roll'});
});

test('?demo=photos lists the mock pictures in the Photos hub, albums and favorites; tapping one opens it',async({page})=>{
 await boot(page,'/?demo=photos');
 await page.getByRole('button',{name:'Photos',exact:true}).click();await settled(page);
 const hub=page.locator(active+'.photo-hub');
 await expect(thumbs(page)).toHaveCount(12);
 await hub.getByRole('button',{name:'albums',exact:true}).click();
 await expect(hub.locator('.photo-album')).toHaveText(['Camera Roll','People','Scenery','OneDrive']);
 await hub.getByRole('button',{name:'People',exact:true}).click();
 await expect(hub.getByRole('heading',{name:'people'})).toBeVisible();await expect(thumbs(page)).toHaveCount(6);
 await navigationButton(page,'Back').click();await expect(hub.getByRole('button',{name:'Scenery',exact:true})).toBeVisible();
 await hub.getByRole('button',{name:'favorites',exact:true}).click();await expect(thumbs(page)).toHaveCount(3);
 await hub.getByRole('button',{name:'all',exact:true}).click();
 await thumbs(page).first().click();
 await expect(page.locator(active+'.photo-view img')).toHaveAttribute('src','/media/mock/person-amara.webp');
 await expect(page.locator('.app-bar .app-command')).toHaveCount(0);
 await navigationButton(page,'Back').click();await expect(thumbs(page)).toHaveCount(12);
});

async function chooser(page,mode='choose and crop'){
 await boot(page,'/?inspect=photo-flow');
 await page.getByRole('button',{name:mode,exact:true}).click();
 const hub=page.locator('.pf.choose .photo-hub');await expect(hub).toBeVisible();return hub;
}
const lastTitle=page=>page.locator('.pf.choose .photo-hub header p');

test('CHOOSE PICTURE lists all, albums and favorites like the native chooser and offers the mock people and scenery',async({page})=>{
 const hub=await chooser(page);
 await expect(lastTitle(page)).toHaveText('CHOOSE PICTURE');
 await expect(hub.locator('.photo-tabs button')).toHaveText(['all','albums','favorites']);
 const first=hub.locator('.photo-pane[aria-hidden=false] .photo-thumbs button');
 await expect(first).toHaveCount(12);
 expect(await box(first.first())).toEqual([24,203,99,99]);expect(await box(first.nth(4))).toEqual([24,314,99,99]);
 // Bar: camera command centred, overflow dots at the right.
 const bar=page.locator('.pf.choose .pf-bar');expect(await box(bar)).toEqual([0,728,480,72]);
 expect(await box(bar.getByRole('button',{name:'camera'}))).toEqual([216,739,48,48]);
 await hub.getByRole('button',{name:'albums',exact:true}).click();
 await expect(hub.locator('.photo-album')).toHaveText(['Camera Roll','People','Scenery']);
 expect(await box(hub.getByRole('button',{name:'People'}))).toEqual([246,203,210,210]);
 expect(await box(hub.getByRole('button',{name:'Scenery'}))).toEqual([24,425,210,210]);
 await hub.getByRole('button',{name:'Scenery'}).click();
 await expect(hub.getByRole('heading',{name:'scenery'})).toBeVisible();
 await expect(hub.locator('.photo-pane[aria-hidden=false] .photo-thumbs button')).toHaveCount(6);
 // Back inside the picker leaves the album, then the picker itself.
 await navigationButton(page,'Back').click();await expect(hub.getByRole('button',{name:'Scenery'})).toBeVisible();
 await hub.getByRole('button',{name:'favorites',exact:true}).click();
 await expect(hub.locator('.photo-pane[aria-hidden=false] .photo-thumbs button')).toHaveCount(3);
 await navigationButton(page,'Back').click();await expect(page.locator('.pf.choose')).toHaveCount(0);
 await expect(page.getByTestId('result')).toHaveCount(0);
});

test('CHOOSE PICTURE lists dropped photos in an Uploads album with a cover, and the Camera Roll cover stays empty',async({page})=>{
 await boot(page,'/?inspect=photo-flow');
 await dragFiles(page,'drop',[{name:'a.png',type:'image/png',color:'#c00',w:200,h:100}]);
 const hub=await chooser(page,'choose only');
 await expect(hub.locator('.photo-pane[aria-hidden=false] .photo-thumbs button')).toHaveCount(13);
 await hub.getByRole('button',{name:'albums',exact:true}).click();
 await expect(hub.locator('.photo-album')).toHaveText(['Camera Roll','Uploads','People','Scenery']);
 expect(await box(hub.getByRole('button',{name:'Camera Roll'}))).toEqual([24,203,210,210]);
 expect(await box(hub.getByRole('button',{name:'Uploads'}))).toEqual([246,203,210,210]);
 await expect(hub.getByRole('button',{name:'Camera Roll'}).locator('img')).toHaveCount(0);
 await expect(hub.getByRole('button',{name:'Uploads'}).locator('img')).toHaveAttribute('src',/^blob:/);
 await hub.getByRole('button',{name:'Uploads'}).click();
 await expect(hub.getByRole('heading',{name:'uploads'})).toBeVisible();
 const items=hub.locator('.photo-pane[aria-hidden=false] .photo-thumbs button');
 await expect(items).toHaveCount(1);expect(await box(items.first())).toEqual([24,203,99,99]);
 await navigationButton(page,'Back').click();await expect(hub.getByRole('button',{name:'Uploads'})).toBeVisible();
 await hub.getByRole('button',{name:'Camera Roll'}).click();
 await expect(hub.getByRole('heading',{name:'camera roll'})).toBeVisible();
 await expect(hub.locator('.photo-pane[aria-hidden=false] .photo-thumbs')).toHaveCount(0);
 await navigationButton(page,'Back').click();await hub.getByRole('button',{name:'Uploads'}).click();
 await items.first().click();await expect(page.getByTestId('result')).toHaveAttribute('src',/^blob:/);
});

test('choosing a picture opens the crop page (frame 384 at x48, photo scaled to width 384) and returns a square image',async({page})=>{
 const hub=await chooser(page);
 await hub.locator('.photo-pane[aria-hidden=false] .photo-thumbs button').first().click();
 const crop=page.locator('.pf.crop');await expect(crop).toBeVisible();
 expect(await box(crop.locator('.crop-frame'))).toEqual([48,172,384,384]);
 expect(await box(crop.locator('.crop-frame img'))).toEqual([48,108,384,512]);
 expect(await box(crop.getByRole('button',{name:'accept'}))).toEqual([216,739,48,48]);
 // The white 1px frame and the dimming outside it.
 const frame=await crop.locator('.crop-frame').evaluate(el=>{const s=getComputedStyle(el,'::after');return [s.borderTopWidth,s.borderTopColor,s.boxShadow]});
 expect(frame[0]).toBe('1px');expect(frame[1]).toBe('rgb(255, 255, 255)');expect(frame[2]).toContain('rgba(0, 0, 0, 0.63)');
 // Dragging moves the photo, limited to the 128 px of photo outside the frame (64 px each way).
 await page.mouse.move(240,360);await page.mouse.down();await page.mouse.move(240,200,{steps:6});
 expect(await box(crop.locator('.crop-frame img'))).toEqual([48,44,384,512]);
 await page.mouse.move(300,520,{steps:6});expect(await box(crop.locator('.crop-frame img'))).toEqual([48,172,384,512]);
 await page.mouse.up();
 // Back returns to the picker, a second pick crops again.
 await navigationButton(page,'Back').click();await expect(hub).toBeVisible();await expect(crop).toHaveCount(0);
 await hub.locator('.photo-pane[aria-hidden=false] .photo-thumbs button').first().click();
 // A finger drags the photo too (touch pointer capture), 60 px up from the centred start.
 const cdp=await page.context().newCDPSession(page);
 const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
 await touch('touchStart',240,360);for(let y=350;y>=300;y-=10)await touch('touchMove',240,y);await touch('touchEnd');
 await expect.poll(()=>box(crop.locator('.crop-frame img'))).toEqual([48,48,384,512]);
 await crop.getByRole('button',{name:'accept'}).click();
 await expect(crop.locator('.crop-stage')).toHaveAttribute('data-saving','');
 await expect(crop.getByRole('button',{name:'accept'})).toBeDisabled();
 const result=page.getByTestId('result');await expect(result).toBeVisible();
 await expect(page.locator('.pf')).toHaveCount(0);
 const info=await result.evaluate(async img=>{await img.decode();return [img.src.slice(0,23),img.naturalWidth,img.naturalHeight]});
 expect(info).toEqual(['data:image/jpeg;base64,',480,480]);
});

test('cropping a landscape picture scales it to the frame height; the cropped pixels follow the drag',async({page})=>{
 const hub=await chooser(page);
 await hub.getByRole('button',{name:'albums',exact:true}).click();await hub.getByRole('button',{name:'Scenery'}).click();
 await hub.locator('.photo-pane[aria-hidden=false] .photo-thumbs button').first().click();
 const crop=page.locator('.pf.crop');
 expect(await box(crop.locator('.crop-frame img'))).toEqual([-16,172,512,384]);
 // Mountains at sunrise: dragging right shows the left of the picture. Compare the two crops' left-most column.
 const cropped=async()=>{
  const img=page.getByTestId('result'),before=await img.count()?await img.getAttribute('src'):null;
  await crop.getByRole('button',{name:'accept'}).click();
  if(before)await expect(img).not.toHaveAttribute('src',before);else await expect(img).toBeVisible();
  return img.evaluate(async i=>{await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const x=c.getContext('2d');x.drawImage(i,0,0);return [i.naturalWidth,i.naturalHeight,...x.getImageData(5,c.height-5,1,1).data]})};
 const centred=await cropped();
 expect(centred.slice(0,2)).toEqual([480,480]);
 await page.getByRole('button',{name:'choose and crop'}).click();
 await page.getByRole('button',{name:'albums',exact:true}).click();await page.getByRole('button',{name:'Scenery'}).click();
 await page.locator('.pf.choose .photo-pane[aria-hidden=false] .photo-thumbs button').first().click();
 await page.mouse.move(100,360);await page.mouse.down();await page.mouse.move(400,360,{steps:6});
 expect(await box(crop.locator('.crop-frame img'))).toEqual([48,172,512,384]);await page.mouse.up();
 const dragged=await cropped();
 expect(dragged.slice(0,2)).toEqual([480,480]);
 expect(dragged.slice(2,5)).not.toEqual(centred.slice(2,5));
});

test('the camera command inside CHOOSE PICTURE photographs, reviews, saves to Camera Roll and goes on to the crop page',async({page})=>{
 await watchStreams(page);
 const hub=await chooser(page);
 await page.locator('.pf.choose .pf-bar').getByRole('button',{name:'camera'}).click();
 const cam=page.locator('.pf.cam');await expect(cam.locator('video.cam-feed')).toBeVisible();
 await expect.poll(()=>cam.locator('video.cam-feed').evaluate(v=>v.videoWidth)).toBeGreaterThan(0);
 // The camera covers the status tray, like the native viewfinder.
 expect(await box(cam)).toEqual([0,0,480,800]);
 // Back from the viewfinder returns to the picker and stops the camera.
 await navigationButton(page,'Back').click();await expect(hub).toBeVisible();expect(await liveStreams(page)).toBe(0);
 await page.locator('.pf.choose .pf-bar').getByRole('button',{name:'camera'}).click();
 await expect(cam.getByRole('button',{name:'take photo'})).toBeEnabled();
 await cam.getByRole('button',{name:'take photo'}).click();await cam.getByRole('button',{name:'accept',exact:true}).click();
 const crop=page.locator('.pf.crop');await expect(crop).toBeVisible();
 // The 3:4 portrait still is scaled to width 384 like any portrait photo.
 await expect(crop.locator('.crop-frame img')).toBeVisible();
 expect(await box(crop.locator('.crop-frame img'))).toEqual([48,108,384,512]);
 await crop.getByRole('button',{name:'accept'}).click();
 await expect(page.getByTestId('result')).toBeVisible();expect(await liveStreams(page)).toBe(0);
 // The camera shot now leads the chooser, ahead of the mock pictures.
 await page.getByRole('button',{name:'choose only',exact:true}).click();
 const items=page.locator('.pf.choose .photo-pane[aria-hidden=false] .photo-thumbs img');
 await expect(items).toHaveCount(13);await expect(items.first()).toHaveAttribute('src',/^blob:/);
 await expect(items.nth(1)).toHaveAttribute('src','/media/mock/person-amara.webp');
 await items.first().click();
 await expect(page.getByTestId('result')).toHaveAttribute('src',/^blob:/);
});
