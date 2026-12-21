import test from 'node:test';
import assert from 'node:assert/strict';
import {createTransitionScope} from '../../src/transition-scope.js';

function fakeClock() {
  let next = 0;
  const timers = new Map(), frames = new Map(), canceled = [];
  return {
    timers, frames, canceled,
    setTimeout(fn, ms) {const id = ++next; timers.set(id, {fn, ms}); return id;},
    clearTimeout(id) {canceled.push(['timer', id]); timers.delete(id);},
    requestAnimationFrame(fn) {const id = ++next; frames.set(id, fn); return id;},
    cancelAnimationFrame(id) {canceled.push(['frame', id]); frames.delete(id);},
    fireTimer(id) {const {fn} = timers.get(id); timers.delete(id); fn();},
    fireFrame(id, time) {const fn = frames.get(id); frames.delete(id); fn(time);}
  };
}

test('replacement cancels every timer and animation frame, not just the latest handle', () => {
  const clock = fakeClock(), scope = createTransitionScope(clock), first = scope.begin();
  const timers = [first.delay(() => assert.fail('old timer fired'), 10), first.delay(() => assert.fail('old timer fired'), 20)];
  const frames = [first.frame(() => assert.fail('old frame fired')), first.frame(() => assert.fail('old frame fired'))];
  const second = scope.begin();
  assert.equal(first.active(), false);
  assert.equal(second.active(), true);
  assert.equal(clock.timers.size, 0);
  assert.equal(clock.frames.size, 0);
  assert.deepEqual(clock.canceled, [...timers.map(id => ['timer', id]), ...frames.map(id => ['frame', id])]);
});

test('already-dispatched stale work cannot commit after a new navigation', () => {
  const clock = fakeClock(), scope = createTransitionScope(clock), commits = [];
  const first = scope.begin();
  const timeout = first.delay(() => commits.push('old route'), 250);
  const animation = first.frame(() => commits.push('old frame'));
  const dispatchedTimeout = clock.timers.get(timeout).fn;
  const dispatchedFrame = clock.frames.get(animation);
  const second = scope.begin();
  dispatchedTimeout(); dispatchedFrame(16);
  assert.deepEqual(commits, []);
  const current = second.delay(() => commits.push('current route'), 20);
  clock.fireTimer(current);
  assert.deepEqual(commits, ['current route']);
});

test('a canceled transaction cannot enqueue more work', () => {
  const clock = fakeClock(), scope = createTransitionScope(clock), first = scope.begin();
  scope.cancel();
  assert.equal(first.delay(() => assert.fail(), 0), undefined);
  assert.equal(first.frame(() => assert.fail()), undefined);
  assert.equal(clock.timers.size + clock.frames.size, 0);
  scope.cancel(); scope.dispose();
});

test('completed callbacks are removed and receive the real compositor timestamp', () => {
  const clock = fakeClock(), scope = createTransitionScope(clock), navigation = scope.begin();
  let received;
  const timeout = navigation.delay(() => {}, 25);
  const animation = navigation.frame(time => {received = time;});
  assert.equal(clock.timers.get(timeout).ms, 25);
  clock.fireTimer(timeout); clock.fireFrame(animation, 123.5);
  scope.dispose();
  assert.equal(received, 123.5);
  assert.deepEqual(clock.canceled, []);
});

test('nested splash/account timers belong to the same navigation and are canceled on Back', () => {
  const clock = fakeClock(), scope = createTransitionScope(clock), changes = [];
  const opening = scope.begin();
  const route = opening.delay(() => {
    changes.push('route');
    opening.frame(() => changes.push('paint'));
    opening.delay(() => {
      changes.push('splash done');
      opening.delay(() => changes.push('account dialog'), 1050);
    }, 480);
  }, 250);
  clock.fireTimer(route);
  const splash = [...clock.timers.keys()][0];
  clock.fireTimer(splash);
  const staleDialog = [...clock.timers.values()][0].fn;
  scope.begin();
  staleDialog();
  assert.deepEqual(changes, ['route', 'splash done']);
  assert.equal(clock.timers.size + clock.frames.size, 0);
});

test('a callback may begin its replacement without canceling the replacement queue', () => {
  const clock = fakeClock(), scope = createTransitionScope(clock), changes = [];
  const first = scope.begin();
  const timeout = first.delay(() => {
    const next = scope.begin();
    next.delay(() => changes.push('new work'), 20);
    assert.equal(first.delay(() => changes.push('orphaned'), 5), undefined);
  }, 10);
  clock.fireTimer(timeout);
  assert.equal(clock.timers.size, 1);
  clock.fireTimer([...clock.timers.keys()][0]);
  assert.deepEqual(changes, ['new work']);
});
