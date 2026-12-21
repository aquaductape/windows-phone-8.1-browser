import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import {measureBuild} from '../../tools/check-size.mjs';

test('startup follows static imports and HTML preloads; all routes count every emitted or public script',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'phone-dist-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await Promise.all(['.vite','public'].map(dir=>mkdir(path.join(root,dir))));
  const files=['main.js','shared.mjs','shell.css','fonts.css','lazy.js','lazy.css','public/more.cjs'];
  await Promise.all(files.map(name=>writeFile(path.join(root,name),name)));
  await writeFile(path.join(root,'index.html'),'<link href="/fonts.css" rel="preload" as="style">');
  await writeFile(path.join(root,'.vite/manifest.json'),JSON.stringify({
    'index.html':{file:'main.js',isEntry:true,css:['shell.css'],imports:['shared'],dynamicImports:['lazy']},
    shared:{file:'shared.mjs'},lazy:{file:'lazy.js',css:['lazy.css'],imports:['shared']}
  }));
  const report=await measureBuild(root),sum=(names)=>names.reduce((n,s)=>n+gzipSync(s).length,0);
  assert.equal(report.startup.js,sum(files.slice(0,2)));
  assert.equal(report.startup.css,sum(['shell.css','fonts.css']));
  assert.equal(report.all.js,sum(['main.js','shared.mjs','lazy.js','public/more.cjs']));
  assert.equal(report.all.css,sum(['shell.css','fonts.css','lazy.css']));
});

test('Settings budget counts only named dynamic entries and their exclusive inline control; unknown, shared and preloaded files stay in the original budget',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'phone-settings-dist-'));
  t.after(()=>rm(root,{recursive:true,force:true}));await Promise.all(['.vite','assets'].map(dir=>mkdir(path.join(root,dir))));
  const key='src/LockSettings.jsx',shared='_InlineSetting-123.js';
  const manifest={
    'index.html':{file:'main.js',isEntry:true,dynamicImports:[key,'src/Unrelated.jsx']},
    [key]:{file:'lock.js',src:key,isDynamicEntry:true,imports:[shared,'_impostor.js','unknown'],css:['lock.css','from-html.css','both.css']},
    [shared]:{file:'assets/InlineSetting-123.js',name:'InlineSetting',css:['InlineSetting-123.css']},
    '_InlineSetting-123.css':{file:'InlineSetting-123.css',src:'_InlineSetting-123.css'},
    '_impostor.js':{file:'assets/impostor.js',name:'InlineSetting'},
    unknown:{file:'other-helper.js',name:'LockSettingsHelper'},
    'src/Unrelated.jsx':{file:'other.js',name:'LockSettings',isDynamicEntry:true,css:['both.css']}
  };
  const html='<link href="/from-html.css" rel="preload" as="style">';
  const names=['main.js','lock.js','lock.css','from-html.css','both.css','assets/InlineSetting-123.js','assets/impostor.js','InlineSetting-123.css','other-helper.js','other.js','uncatalogued.js'];
  await Promise.all([...names.map(s=>writeFile(path.join(root,s),s)),writeFile(path.join(root,'index.html'),html)]);
  const sum=(...xs)=>xs.reduce((n,x)=>n+gzipSync(x).length,0);
  async function measure(){await writeFile(path.join(root,'.vite/manifest.json'),JSON.stringify(manifest));return measureBuild(root)}
  const r=await measure();
  assert.equal(r.settings.js,sum('lock.js','assets/InlineSetting-123.js'));assert.equal(r.settings.css,sum('lock.css','InlineSetting-123.css'));
  assert.equal(r.existing.js,sum('main.js','other.js','assets/impostor.js','other-helper.js','uncatalogued.js'));assert.equal(r.existing.css,sum('both.css','from-html.css'));
  for(const k of ['js','css','other','files'])assert.equal(r.existing[k]+r.settings[k],r.all[k]);
  manifest['src/Unrelated.jsx'].imports=[shared];
  const sharedByAnotherApp=await measure();assert.equal(sharedByAnotherApp.settings.js,sum('lock.js'));assert.equal(sharedByAnotherApp.settings.css,sum('lock.css'));
  manifest['index.html'].imports=[key];
  const onStartup=await measure();assert.equal(onStartup.settings.js,0);assert.equal(onStartup.settings.css,0);
});

test('OneNote budget counts only its own dynamic entry; files it shares with the shell stay in the original budget',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'phone-onenote-dist-'));
  t.after(()=>rm(root,{recursive:true,force:true}));await mkdir(path.join(root,'.vite'));
  const key='src/OneNote.jsx';
  const manifest={
    'index.html':{file:'main.js',isEntry:true,dynamicImports:[key,'src/LockSettings.jsx']},
    [key]:{file:'onenote.js',src:key,isDynamicEntry:true,imports:['index.html','_helper.js'],css:['onenote.css']},
    '_helper.js':{file:'helper.js'},
    'src/LockSettings.jsx':{file:'lock.js',src:'src/LockSettings.jsx',isDynamicEntry:true,imports:['_helper.js']}
  };
  const names=['main.js','onenote.js','onenote.css','helper.js','lock.js'];
  await Promise.all([...names.map(s=>writeFile(path.join(root,s),s)),writeFile(path.join(root,'index.html'),''),writeFile(path.join(root,'.vite/manifest.json'),JSON.stringify(manifest))]);
  const sum=(...xs)=>xs.reduce((n,x)=>n+gzipSync(x).length,0),r=await measureBuild(root);
  assert.equal(r.onenote.js,sum('onenote.js'));assert.equal(r.onenote.css,sum('onenote.css'));
  assert.equal(r.settings.js,sum('lock.js'));
  assert.equal(r.existing.js,sum('main.js','helper.js'));
  for(const k of ['js','css','other','files'])assert.equal(r.existing[k]+r.settings[k]+r.onenote[k],r.all[k]);
});
