/** Own the delayed work of one navigation; replaced navigations cannot commit. */
export function createTransitionScope(clock = globalThis) {
  let current;
  function cancel() {
    if (!current) return;
    const previous = current;
    current = undefined;
    for (const id of previous.timers) clock.clearTimeout(id);
    for (const id of previous.frames) clock.cancelAnimationFrame(id);
    previous.timers.clear();
    previous.frames.clear();
  }
  function begin() {
    cancel();
    const owner = {timers: new Set(), frames: new Set()};
    const {timers, frames} = owner;
    const active = () => current === owner;
    function delay(fn, milliseconds) {
      if (!active()) return;
      const id = clock.setTimeout(() => {
        timers.delete(id);
        if (active()) fn();
      }, milliseconds);
      timers.add(id);
      return id;
    }
    function frame(fn) {
      if (!active()) return;
      const id = clock.requestAnimationFrame(time => {
        frames.delete(id);
        if (active()) fn(time);
      });
      frames.add(id);
      return id;
    }
    current = owner;
    return {active, delay, frame};
  }
  return {begin, cancel, dispose: cancel};
}
