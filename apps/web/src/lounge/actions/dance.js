import {DANCES,dance} from '../walking.js';

// Presence action on your own character, sharing the `pose` field: pick a move from the Dance submenu to dance it
// in a loop until you walk, pick a pose, or pick the same move again. Others see it through the same field.
// Read when used, not at import: tests import the registry without a browser.
const reduced = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const current = ctx => DANCES.has(ctx.walker.pose) ? ctx.walker.pose : undefined;

export default {
  value: current,
  run(ctx,target,move) {ctx.walker.setPose(current(ctx) === move ? 'stand' : move); ctx.redraw();},
  /** Another player's `pose` field: dance that move while it names one. */
  remote(ctx,puppet,value) {
    if(!DANCES.has(value)) {puppet.layers.delete('dance'); return;}
    let t = 0;
    const layer = (joints,dt = 0) => {t += dt; dance(joints,t,reduced(),value);};
    layer.animated = true;
    puppet.layers.set('dance',layer);
  },
};
