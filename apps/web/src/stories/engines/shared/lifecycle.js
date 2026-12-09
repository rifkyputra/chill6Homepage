// A story owns its scheduled work; leaving the route cancels all of it.
export function createScope() {
  const controller = new AbortController();
  const timeouts = new Set();
  const intervals = new Set();
  const frames = new Set();
  const scope = {
    signal: controller.signal,
    setTimeout(fn, delay, ...args) {
      if (controller.signal.aborted) return 0;
      const id = window.setTimeout(() => {
        timeouts.delete(id);
        fn(...args);
      }, delay);
      timeouts.add(id);
      return id;
    },
    clearTimeout(id) {
      window.clearTimeout(id);
      timeouts.delete(id);
    },
    setInterval(fn, delay, ...args) {
      if (controller.signal.aborted) return 0;
      const id = window.setInterval(fn, delay, ...args);
      intervals.add(id);
      return id;
    },
    clearInterval(id) {
      window.clearInterval(id);
      intervals.delete(id);
    },
    requestAnimationFrame(fn) {
      if (controller.signal.aborted) return 0;
      const id = window.requestAnimationFrame((time) => {
        frames.delete(id);
        fn(time);
      });
      frames.add(id);
      return id;
    },
    cancelAnimationFrame(id) {
      window.cancelAnimationFrame(id);
      frames.delete(id);
    },
    dispose() {
      controller.abort();
      for (const id of timeouts) window.clearTimeout(id);
      for (const id of intervals) window.clearInterval(id);
      for (const id of frames) window.cancelAnimationFrame(id);
      timeouts.clear();
      intervals.clear();
      frames.clear();
    },
  };
  return scope;
}
