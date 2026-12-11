import {DANCES,POSES} from '../walking.js';

// Presence action: the chosen value lives on your own player (walker), and lasts until you walk.
export default {
  // While dancing, the shared `pose` field is reported by the dance action instead.
  value: ctx => DANCES.has(ctx.walker.pose) ? undefined : ctx.walker.pose,
  run(ctx,target,value) {ctx.walker.setPose(value); ctx.redraw();},
  /** Another player's chosen value: hold the pose while their avatar stands still. */
  remote(ctx,puppet,value) {
    const pose = POSES.get(value);
    if(pose && value !== 'stand') puppet.layers.set('pose',joints => {for(const [joint,z] of Object.entries(pose)) joints[joint].rotation.z = z;});
    else puppet.layers.delete('pose');
  },
};
