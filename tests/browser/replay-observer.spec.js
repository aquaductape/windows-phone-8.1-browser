import {test,expect,navigationButton} from './phone.js';
import {replayRecording} from '../replay/runner.js';

test('the replay observer sees an actual Action Center release and excludes documented setup contacts',async({page},info)=>{
 const fixture={schemaVersion:1,recordingId:'observer-order-regression',sourceDirectory:'synthetic-test',sourceSha256:'synthetic-test',
  nativeViewport:{width:480,height:800},quality:{},initial:{startScrollTop:0,caveat:'Synthetic observer regression; no native reference or fidelity assertion.'},
  steps:[{id:'actual-pull',startMs:200,endMs:600,button:'left',mapping:{space:'native_display_pixels'},
   points:[[240,1,0],[240,100,80],[240,300,250],[240,460,400]],checkpoints:[]}]};
 const report=await replayRecording(page,fixture,{outputDir:info.outputPath('observer-report'),nativeDir:info.outputPath('unused-native'),
  async setup(page){
   await page.getByRole('button',{name:'Open action center',exact:true}).click();
   await expect(page.getByRole('dialog',{name:'Action center',exact:true})).toBeVisible();
   await navigationButton(page,'Back').click();
   await expect(page.getByRole('dialog',{name:'Action center',exact:true})).toBeHidden();
   return{description:'Open and close Action Center with real setup clicks, then discard their observed contacts.'};
  }});
 expect(report.inputObserver).toMatchObject({installation:'page-init-before-application',capture:true,passive:true});
 expect(report.inputObserver.setupEventsDiscarded).toBeGreaterThanOrEqual(4);
 const contacts=report.receivedEvents.filter(event=>event.type==='pointerdown'||event.type==='pointerup');
 expect(contacts.map(({type,x,y})=>({type,x,y}))).toEqual([
  {type:'pointerdown',x:240,y:1},{type:'pointerup',x:240,y:460}
 ]);
 expect(report.contactTiming.missingDowns).toBe(0);expect(report.contactTiming.missingUps).toBe(0);
 expect(Math.abs(report.contactTiming.contacts[0].eventSpanMs-400)).toBeLessThan(.2);
 expect(report.dispatches).toHaveLength(4);expect(report.errors).toEqual([]);
 await expect(page.getByRole('dialog',{name:'Action center',exact:true})).toBeVisible();
 await info.attach('early-passive-observer',{body:JSON.stringify({inputObserver:report.inputObserver,receivedContacts:contacts,contactTiming:report.contactTiming}),contentType:'application/json'});
});

test('a dispatched contact missing from the browser observer makes the replay incomplete',async({page},info)=>{
 await page.route('**/',route=>route.fulfill({contentType:'text/html',body:`<!doctype html>
  <style>body{margin:0}.display{width:480px;height:800px}iframe{width:200px;height:200px;border:0}</style>
  <main class="native-start-phone"><div class="home-pane-start"><div class="display">
    <iframe srcdoc="<button>Child document</button>"></iframe>
  </div></div></main>`}));
 const fixture={recordingId:'unobserved-frame-input',nativeViewport:{width:480,height:800},initial:{startScrollTop:0},
  steps:[{id:'iframe-contact',startMs:200,endMs:300,button:'left',points:[[50,50,0],[50,50,100]],checkpoints:[]}]};
 const report=await replayRecording(page,fixture,{outputDir:info.outputPath('iframe-report'),nativeDir:info.outputPath('unused-native')});
 expect(report.dispatches).toHaveLength(2);
 expect(report.errors).toEqual([]);
 expect(report.contactTiming).toMatchObject({missingDowns:1,missingUps:1});
 expect(report.captureComplete).toBe(false);
});
