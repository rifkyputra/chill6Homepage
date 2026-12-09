import {Swing} from '../swing.js';

// Occupy action: walk to the nearest reachable spot around the swing, sit, and swing until you walk, pose or get off.
// The room grants the seat: another player's occupancy makes it unavailable here and seats their avatar.
const mine = (ctx,swing) => Boolean(swing) && ctx.walker.ride?.swing === swing;

export default {
  attach: (ctx,target) => Swing.from(target.object),
  available: (ctx,target) => mine(ctx,ctx.controller(target,'ride')) || !ctx.taken(target),
  unavailable: () => 'sedang dipakai',
  label: (ctx,target) => mine(ctx,ctx.controller(target,'ride')) ? ctx.rules.actions.ride.releaseLabel : null,
  run(ctx,target) {
    const swing = ctx.controller(target,'ride'), walker = ctx.walker;
    if(mine(ctx,swing)) {walker.dismount(); ctx.save(); ctx.redraw(); return;}
    const stand = swing.approach(point => Number.isFinite(walker.heightAt(point.x,point.z)),ctx.avatarPosition());
    if(!stand) {ctx.notice('Ayunan belum bisa dijangkau.'); return;}
    if(walker.goTo(stand.point,() => {walker.mount(swing,stand.side); ctx.redraw();})) ctx.redraw();
  },
  /** The target you occupy right now, so the room can be told when it changes. */
  occupying: ctx => ctx.targets().find(target => mine(ctx,ctx.controller(target,'ride'))) ?? null,
  /** The room refused your seat (someone else got it first). */
  denied(ctx) {ctx.walker.dismount(); ctx.notice('Ayunan sedang dipakai.'); ctx.redraw();},
  /** Seat or unseat another player's avatar, and swing the seat while anyone rides. */
  remote(ctx,puppet,target) {
    const swing = target && ctx.controller(target,'ride');
    if(!swing) {puppet.seated = null; return;}
    const side = swing.sideOf(puppet.target);
    puppet.seated = (object,joints,hip) => swing.seat(object,joints,hip,side);
  },
  occupants(ctx,target,ids) {
    const swing = ctx.controller(target,'ride');
    if(swing && !mine(ctx,swing)) swing.rider = ids.length > 0;
  },
};
