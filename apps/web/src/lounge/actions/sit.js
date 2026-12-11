import {Bench} from '../bench.js';

// Occupy action: walk in front of a free seat, sit until you walk, pose or stand up. A bench seats two (slots in the registry).
// The room grants the seat; when both are taken by others the action is unavailable here.
const mine = (ctx,bench) => Boolean(bench) && ctx.walker.ride?.swing === bench;
const benches = ctx => ctx.targets().map(target => ctx.controller(target,'sit')).filter(Boolean);

export default {
  attach: (ctx,target) => Bench.from(target.object),
  available: (ctx,target) => mine(ctx,ctx.controller(target,'sit')) || !ctx.taken(target),
  unavailable: () => 'penuh',
  label: (ctx,target) => mine(ctx,ctx.controller(target,'sit')) ? ctx.rules.actions.sit.releaseLabel : null,
  run(ctx,target) {
    const bench = ctx.controller(target,'sit'), walker = ctx.walker;
    if(mine(ctx,bench)) {walker.dismount(); ctx.save(); ctx.redraw(); return;}
    const stand = bench.approach(point => Number.isFinite(walker.heightAt(point.x,point.z)),ctx.avatarPosition());
    if(!stand) {ctx.notice('Bangku belum bisa dijangkau.'); return;}
    if(walker.goTo(stand.point,() => {bench.localSeat = stand.side; walker.mount(bench,stand.side); ctx.redraw();})) ctx.redraw();
  },
  /** The target you occupy right now, so the room can be told when it changes. */
  occupying: ctx => ctx.targets().find(target => mine(ctx,ctx.controller(target,'sit'))) ?? null,
  /** The room refused your seat (the bench filled up first). */
  denied(ctx) {ctx.walker.dismount(); ctx.notice('Bangku sudah penuh.'); ctx.redraw();},
  /** Seat another player's avatar on a free seat of the bench, or stand them up. */
  remote(ctx,puppet,target) {
    for(const bench of benches(ctx)) if(bench !== (target && ctx.controller(target,'sit'))) bench.release(puppet);
    const bench = target && ctx.controller(target,'sit');
    if(!bench) {puppet.seated = null; return;}
    const index = bench.claim(puppet,puppet.target);
    puppet.seated = (object,joints,hip) => bench.seat(object,joints,hip,index);
  },
};
