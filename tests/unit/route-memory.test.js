import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeKey,retainRoute,createSuspendedApps,taskAppName} from '../../src/route-memory.js';

test('route identity distinguishes contact sessions and preserves a valid zero detail',()=>{
  assert.notEqual(routeKey({name:'thread',detail:'ada'}),routeKey({name:'thread',detail:'grace'}));
  assert.notEqual(routeKey({name:'person',detail:'ada'}),routeKey({name:'thread',detail:'ada'}));
  assert.equal(routeKey({name:'photo',detail:0}),'photo:0');
  assert.equal(routeKey({name:'calculator'}),'calculator:');
});

test('recent-app ownership groups child screens without losing their individual route identity',()=>{
 const expected={compose:'messages',thread:'messages','message-search':'messages',person:'people','contact-search':'people','pick-contact':'people',dialer:'phone',call:'phone',nowplaying:'music',photo:'photos'};
 for(const [name,owner]of Object.entries(expected))assert.equal(taskAppName(name),owner);
 for(const name of ['start','apps','messages','people','phone','music','photos','calculator','games','unknown'])assert.equal(taskAppName(name),name);
 assert.notEqual(routeKey({name:'compose'}),routeKey({name:'thread',detail:'ada'}));
});

test('Start and Apps never create app sessions or disturb retained DOM identities',()=>{
  const sessions=retainRoute([],{name:'office'});
  assert.equal(retainRoute(sessions,{name:'start'}),sessions);
  assert.equal(retainRoute(sessions,{name:'apps'}),sessions);
  assert.equal(sessions.length,1);
});

test('resuming Office reuses the same entry rather than replacing its component identity',()=>{
  let sessions=retainRoute([],{name:'office'});
  const office=sessions[0];
  sessions=retainRoute(sessions,{name:'calculator'});
  const calculator=sessions[1],prior=[...sessions];
  sessions=retainRoute(sessions,{name:'office',scroll:90,pivot:1});
  assert.equal(sessions.at(-1),office);
  assert.equal(sessions[0],calculator);
  assert.deepEqual(prior,[office,calculator]);
  assert.equal(sessions.length,2);
});

test('the session cache evicts the least recently visited entry within its configured bound',()=>{
  let sessions=[];
  for(const name of ['office','calculator','music'])sessions=retainRoute(sessions,{name},3);
  const office=sessions[0],music=sessions[2];
  sessions=retainRoute(sessions,{name:'office'},3);
  sessions=retainRoute(sessions,{name:'calendar'},3);
  assert.deepEqual(sessions.map(s=>s.key),['music:','office:','calendar:']);
  assert.equal(sessions[0],music);assert.equal(sessions[1],office);
  for(let i=0;i<30;i++)sessions=retainRoute(sessions,{name:`app${i}`});
  assert.equal(sessions.length,8);
  assert.equal(new Set(sessions.map(s=>s.key)).size,8);
});

test('session identity stores only its small rendering route, leaving snapshots outside retained props',()=>{
  const route={name:'thread',detail:'ada',draft:'a message',recipient:'Ada',scroll:110,pivot:2};
  const [session]=retainRoute([],route);
  assert.deepEqual(session.route,{name:'thread',detail:'ada'});
  route.name='changed';route.detail='changed';
  assert.equal(session.key,'thread:ada');
  assert.deepEqual(session.route,{name:'thread',detail:'ada'});
});

test('the Start button suspension snapshots the current route and each navigation-history entry',()=>{
  const apps=createSuspendedApps();
  const route={name:'compose',recipient:'Ada',draft:'draft text',scroll:123,pivot:0};
  const history=[{name:'start'},{name:'messages',scroll:40}];
  apps.suspend(route,history);
  route.draft='changed';route.scroll=0;history[1].scroll=999;history.push({name:'thread',detail:'other'});
  const resumed=apps.resume();
  assert.deepEqual(resumed.route,{name:'compose',recipient:'Ada',draft:'draft text',scroll:123,pivot:0});
  assert.deepEqual(resumed.history,[{name:'start'},{name:'messages',scroll:40}]);
  assert.notEqual(resumed.route,route);assert.notEqual(resumed.history,history);
  assert.equal(apps.size,0);assert.equal(apps.resume(),undefined);
});

test('the suspended-app stack resumes in most recent order and revisiting a route replaces its snapshot',()=>{
  const apps=createSuspendedApps();
  apps.suspend({name:'office',scroll:10},[{name:'start'}]);
  apps.suspend({name:'calculator'},[{name:'apps'}]);
  apps.suspend({name:'office',scroll:90},[{name:'start'},{name:'office',scroll:50}]);
  assert.equal(apps.size,2);
  assert.deepEqual(apps.resume(),{route:{name:'office',scroll:90},history:[{name:'start'},{name:'office',scroll:50}]});
  assert.equal(apps.resume().route.name,'calculator');
  assert.equal(apps.resume(),undefined);
});

test('closing one exact session removes only that suspended route and preserves other contact histories',()=>{
  const apps=createSuspendedApps();
  apps.suspend({name:'thread',detail:'ada'},[{name:'messages',scroll:10}]);
  apps.suspend({name:'thread',detail:'grace'},[{name:'messages',scroll:20}]);
  apps.suspend({name:'calculator'},[{name:'start'}]);
  apps.discard({name:'thread',detail:'grace'});
  apps.discard({name:'missing'});
  assert.equal(apps.size,2);
  assert.equal(apps.resume().route.name,'calculator');
  assert.deepEqual(apps.resume(),{route:{name:'thread',detail:'ada'},history:[{name:'messages',scroll:10}]});
});

test('suspended history is bounded independently of how many apps have been opened',()=>{
  const apps=createSuspendedApps(2);
  for(const name of ['office','calculator','music'])apps.suspend({name},[{name:'start'}]);
  assert.equal(apps.size,2);
  assert.equal(apps.resume().route.name,'music');
  assert.equal(apps.resume().route.name,'calculator');
  assert.equal(apps.resume(),undefined);
});

test('closing a recent Messaging card removes every suspended Messaging child and preserves unrelated app histories',()=>{
 const apps=createSuspendedApps();
 apps.suspend({name:'compose',draft:'retained draft'},[{name:'messages'}]);
 apps.suspend({name:'person',detail:'ada'},[{name:'people',scroll:85}]);
 apps.suspend({name:'thread',detail:'ada'},[{name:'messages',scroll:40}]);
 apps.suspend({name:'calculator'},[{name:'apps',scroll:17}]);
 apps.suspend({name:'message-search'},[{name:'messages',scroll:62}]);
 apps.discardApp('messages');apps.discardApp('missing');
 assert.equal(apps.size,2);
 assert.deepEqual(apps.resume(),{route:{name:'calculator'},history:[{name:'apps',scroll:17}]});
 assert.deepEqual(apps.resume(),{route:{name:'person',detail:'ada'},history:[{name:'people',scroll:85}]});
});

test('closing a card by a child-route alias also removes its app root while leaving other media apps alone',()=>{
 const apps=createSuspendedApps();
 for(const name of ['photos','music','photo','nowplaying','dialer'])apps.suspend({name},[{name:'start'}]);
 apps.discardApp('photo');apps.discardApp('call');
 assert.equal(apps.size,2);
 assert.equal(apps.resume().route.name,'nowplaying');
 assert.equal(apps.resume().route.name,'music');
});
