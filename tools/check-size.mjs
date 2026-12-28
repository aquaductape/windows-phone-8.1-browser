import {readdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';

// KiB of gzip, per shipped file. Startup and existing routes were raised on
// 2026-12-11, by the user's decision, to the measured size plus a little
// headroom. That made room for the contact form and phone screens, the photo
// picker and camera, the Calendar event editor and looping pickers, and the
// live-tile idle pause. Existing-routes JS was raised again on 2026-12-12, by the
// user's decision, for the measured App list launch/return motion, the Alarms
// page transitions and the Calendar Month/editor motion. Startup and existing JS
// were raised by 0.5 KiB later that day, by the user's decision, for the status
// bar's Battery Status API hookup. On 2026-12-16, by the user's decision, startup
// JS rose to 122 and existing JS to 172.5 for the shared on-screen keyboard of
// the alarm name, voicemail number, Office find bar and edited Office document.
// On 2026-12-22, by the user's decision, startup and existing CSS rose by 0.1 for
// the App list's pinned letter, and startup JS rose to 125.5 and existing JS to
// 176.5 to fit the size the app had already reached. Both rose by another 0.5
// that day, by the user's decision, for the phone buttons' haptics.
// Later that day, by the user's decision, startup and existing JS rose by 1.5 and
// their CSS by 0.3 for lost-tap recovery and the browser and navigation bar settings.
// On 2026-12-26, by the user's decision, startup JS rose by 1 for the Lumia 800 keys, and
// existing JS by 2.5 and CSS by 0.6 for the desktop phone frames, which load on demand.
// The next day existing JS rose by 2 and CSS by 0.2 for the desktop menu's own dropdowns.
// Later that day existing JS rose by 4.5 and CSS by 1.3 for the frames' working side keys, volume and lock screen.
// On 2026-12-28 existing JS rose by 1 for the mobile phone-model settings drawer, Lumia 610/822/900 frames, glass texture and close-to-accent shell paints.
// Named, deferred routes get room of their own:
// the three Settings views, and the OneNote app (also kept by the user's
// decision, 2026-12-11). The all-routes cap is the sum of the three route budgets.
const limits={startup:{js:128.5,css:21.9},existing:{js:188.5,css:38},settings:{js:6,css:2.5},onenote:{js:2,css:1.5},all:{js:196.5,css:42}};
// `shared` names the one hashed, non-entry module a group may also own exclusively.
const allowances={
  settings:{routes:['src/ApplicationSettings.jsx','src/LockSettings.jsx','src/TonePicker.jsx'],shared:'InlineSetting'},
  onenote:{routes:['src/OneNote.jsx']}
};
const kind=name=>/\.(?:c|m)?js$/i.test(name)?'js':/\.css$/i.test(name)?'css':'other';
const bucket=()=>({js:0,css:0,other:0,files:0});
const filesOf=chunk=>[chunk.file,...(chunk.css??[]),...(chunk.assets??[])];

function exclusiveFiles(manifest,startup,{routes,shared}){
  const entries=Object.entries(manifest),keys=new Set(routes.filter(key=>manifest[key]?.isDynamicEntry&&manifest[key].src===key));
  // Vite emits a hashed manifest key for a shared, non-entry module.
  // Check its exact name, manifest key, and real import from one of the group's entries.
  for(const [key,c] of entries){
    if(shared&&c.name===shared&&!c.isEntry&&!c.isDynamicEntry&&new RegExp(`^assets/${shared}-[\\w-]+\\.js$`).test(c.file)&&key==='_'+path.posix.basename(c.file)&&
       routes.some(route=>keys.has(route)&&manifest[route].imports?.includes(key)))keys.add(key);
  }
  const allowed=new Set([...keys].flatMap(key=>filesOf(manifest[key]))),seen=new Set();
  function chargeExisting(key){
    if(seen.has(key))return;seen.add(key);
    const c=manifest[key];if(!c)throw new Error('Missing Vite dependency: '+key);
    for(const file of filesOf(c))allowed.delete(file);
    for(const dependency of c.imports??[])chargeExisting(dependency);
  }
  for(const [key,c] of entries){
    // Vite also catalogs shared CSS as a separate file record. Its actual JS
    // owners (and HTML preloads) account for it; the record isn't another owner.
    const cssRecord=kind(c.file)==='css'&&c.src===key&&key==='_'+path.posix.basename(c.file)&&!c.isEntry&&!c.isDynamicEntry;
    if(!keys.has(key)&&!cssRecord)chargeExisting(key);
  }
  for(const name of startup)allowed.delete(name);
  return allowed;
}

// Vite lists both the app's static dependencies and deferred routes. Traverse
// only static edges for startup; independently walk dist for the all-routes cap.
export async function measureBuild(directory){
  const manifest=JSON.parse(await readFile(path.join(directory,'.vite','manifest.json'),'utf8'));
  const html=await readFile(path.join(directory,'index.html'),'utf8');
  const startup=new Set(),visited=new Set();
  function visit(key){
    if(visited.has(key))return;
    const chunk=manifest[key];
    if(!chunk)throw new Error('Missing Vite dependency: '+key);
    visited.add(key);startup.add(chunk.file);
    for(const file of [...(chunk.css??[]),...(chunk.assets??[])])startup.add(file);
    for(const dependency of chunk.imports??[])visit(dependency);
  }
  if(!manifest['index.html']?.isEntry)throw new Error('Missing index.html entry in Vite manifest');
  visit('index.html');
  // Also count local code explicitly included or preloaded by the HTML,
  // including public files that are not part of the bundler's import graph.
  for(const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)){
    const attributes=Object.fromEntries([...tag.matchAll(/\s([\w-]+)\s*=\s*["']([^"']*)["']/g)].map(m=>[m[1],m[2]]));
    const reference=attributes.src??attributes.href;
    if(!reference||!(/^<script/i.test(tag)||/^(stylesheet|modulepreload|preload)$/i.test(attributes.rel??'')))continue;
    const url=new URL(reference,'https://build.invalid/');
    if(url.origin!=='https://build.invalid'){if(kind(url.pathname)!=='other')throw new Error('External startup code cannot be measured: '+reference);continue}
    const name=decodeURIComponent(url.pathname.slice(1));
    startup.add(name);
    const entry=Object.keys(manifest).find(key=>manifest[key].file===name);
    if(entry)visit(entry);
  }
  const groups=Object.entries(allowances).map(([scope,allowance])=>[scope,exclusiveFiles(manifest,startup,allowance)]);
  const result={startup:bucket(),existing:bucket(),all:bucket(),rawBytes:0},found=new Set();
  for(const [scope] of groups)result[scope]=bucket();
  async function scan(subdir){
    for(const entry of await readdir(path.join(directory,subdir),{withFileTypes:true})){
      const name=path.posix.join(subdir,entry.name);
      if(entry.isDirectory()){await scan(name);continue}
      const bytes=await readFile(path.join(directory,name)),size=gzipSync(bytes).length,type=kind(name);
      found.add(name);result.rawBytes+=bytes.length;
      result.all[type]+=size;result.all.files++;
      const part=result[groups.find(([,files])=>files.has(name))?.[0]??'existing'];part[type]+=size;part.files++;
      if(startup.has(name)){result.startup[type]+=size;result.startup.files++}
    }
  }
  await scan('');
  for(const name of startup)if(!found.has(name))throw new Error('Missing startup asset: '+name);
  for(const [scope,files] of groups)for(const name of files)if(!found.has(name))throw new Error(`Missing ${scope} asset: ${name}`);
  return result;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=await measureBuild(fileURLToPath(new URL('../dist/',import.meta.url))),failures=[];
  for(const [scope,cap] of Object.entries(limits))for(const [type,limit] of Object.entries(cap)){
    const actual=result[scope][type];
    console.log(`${scope} ${type}: ${(actual/1024).toFixed(2)} KiB gzip / ${limit} KiB`);
    if(!actual||actual>limit*1024)failures.push(`${scope} ${type}: ${actual} B, limit ${limit*1024} B`);
  }
  console.log(`${result.all.files} shipped files, ${(result.rawBytes/1024).toFixed(1)} KiB raw; other assets: ${(result.all.other/1024).toFixed(1)} KiB gzip.`);
  if(failures.length)throw new Error(failures.join('; '));
}
