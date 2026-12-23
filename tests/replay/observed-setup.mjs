// Optional reconstructed preconditions. The first frame cannot reveal the
// suspended stack; these apps are established by the later visible Back/card
// checkpoints, not by the recorder's heuristic page suggestions.
import {apps,navigationButton,launch,settled} from '../browser/phone.js';
import {waitForAppRest} from './setup-rest.js';

export async function setup(page,fixture){
 const prepared=[],entryRest=[];
 const suspend=async(name,selector,fromApps=false)=>{
  if(fromApps)await apps(page);
  await launch(page,name,selector);entryRest.push({app:name,...await waitForAppRest(page)});await navigationButton(page,'Start').click();
  await page.locator('.home-pane-start[aria-hidden="false"]').waitFor();await settled(page);prepared.push(name);
 };
 if(fixture.recordingId==='965606fc73ca4d449df4eac86314efbb')await suspend('Games','.native-games');
 if(fixture.recordingId==='0b1b7deef408472f93a8861d2c32649b'){
  await suspend('Battery Saver','.utility-battery',true);
  await suspend('Calendar','.native-calendar');
 }
 return {kind:'reconstructed_precondition',prepared,entryRest,
  evidence:fixture.recordingId==='965606fc73ca4d449df4eac86314efbb'?'Later Back exposes preexisting Games at native frame2779. Phone is created by the recorded trace itself.':fixture.recordingId==='0b1b7deef408472f93a8861d2c32649b'?'Native recent-app cards visibly contain Calendar and Battery Saver at frames2000/2402/2708.':'No additional hidden state reconstructed.',
  limitation:'These setup gestures were not recorded at the beginning of this source clip.'};
}
