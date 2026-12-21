import {readFile,mkdir,readdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compileScenario,recordingIds} from '../tests/replay/plan.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const recordings=path.join(root,'reference-assets/emulator-recordings');
const output=path.join(root,'tests/replay/fixtures');
await mkdir(output,{recursive:true});
for(const id of recordingIds){
 const directory=(await readdir(recordings)).find(name=>name.endsWith(id));
 if(!directory)throw new Error(`Native recording absent: ${id}`);
 const manifest=JSON.parse(await readFile(path.join(recordings,directory,'manifest.json'),'utf8'));
 if(manifest.recordingId!==id||manifest.state!=='completed')throw new Error(`Native recording not finalized: ${id}`);
 const source=await readFile(path.join(recordings,directory,'scenario.json'));
 const quality=JSON.parse(await readFile(path.join(recordings,directory,'quality.json'),'utf8'));
 const fixture=compileScenario(JSON.parse(source),{quality,sourceDirectory:directory,
  sourceSha256:createHash('sha256').update(source).digest('hex')});
 // Compact only the representation: every point, duplicate and source time is
 // retained. Large native pixels/video and machine-local paths stay outside git.
 await writeFile(path.join(output,`${id}.json`),JSON.stringify(fixture)+'\n');
 console.log(`${id}: ${fixture.steps.length} contacts, ${fixture.steps.reduce((sum,s)=>sum+s.points.length,0)} points`);
}
