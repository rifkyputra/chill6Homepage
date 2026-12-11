import {describe, expect, test} from 'bun:test';
import * as THREE from 'three';
import {AvatarWalker, DANCES} from './walking.js';
import danceAction from './actions/dance.js';
import poseAction from './actions/pose.js';

const rules = await Bun.file(new URL('../../../../shared/lounge-rules.json', import.meta.url)).json();
const config = await Bun.file(new URL('./lounge.config.json', import.meta.url)).json();
function island() {
  const scene = new THREE.ObjectLoader().parse(structuredClone(config.scene));
  const walker = new AvatarWalker({scene, avatar: scene.getObjectByName('avatar'), settings: config.movement, onStop() {}, onReject() {}});
  return {walker, ctx: {walker, redraw() {}}};
}
const rig = () => Object.fromEntries(['arm-left', 'arm-right', 'leg-left', 'leg-right'].map(name => [name, new THREE.Object3D()]));
const shape = joints => Object.values(joints).flatMap(j => [j.rotation.x, j.rotation.z]).map(v => v.toFixed(3)).join();

describe('Dance', () => {
  test('every move in the registry has an animation, and nothing else', () => {
    expect([...DANCES.keys()].sort()).toEqual(Object.keys(rules.actions.dance.values).sort());
  });

  test('each move animates, and the moves look different from each other', () => {
    const frames = new Set();
    for (const play of DANCES.values()) {
      const a = rig(), b = rig();
      play(a, .1, 1); play(b, .55, 1);
      expect(shape(a)).not.toBe(shape(b));
      frames.add(shape(a));
    }
    expect(frames.size).toBe(DANCES.size);
  });

  test('picking a move dances it, switching moves works, picking it again stops', () => {
    const {walker, ctx} = island();
    danceAction.run(ctx, null, 'disco');
    expect(walker.pose).toBe('disco');
    expect(danceAction.value(ctx)).toBe('disco');
    expect(poseAction.value(ctx)).toBeUndefined();
    expect(walker.update(1 / 30, 0)).toBe(true);
    danceAction.run(ctx, null, 'robot');
    expect(walker.pose).toBe('robot');
    danceAction.run(ctx, null, 'robot');
    expect(walker.pose).toBe('stand');
    expect(danceAction.value(ctx)).toBeUndefined();
    expect(poseAction.value(ctx)).toBe('stand');
  });

  test('walking ends the dance', () => {
    const {walker, ctx} = island();
    danceAction.run(ctx, null, 'cheer');
    walker.keys.add('KeyW');
    for (let i = 0; i < 10; i++) walker.update(1 / 30, 0);
    expect(walker.pose).toBe('stand');
  });

  test('another player dances the move they picked, and stops when their pose changes', () => {
    const puppet = {layers: new Map()};
    danceAction.remote({}, puppet, 'robot');
    const layer = puppet.layers.get('dance'), joints = rig(), expected = rig();
    expect(layer.animated).toBe(true);
    layer(joints, .5); DANCES.get('robot')(expected, .5, 1);
    expect(shape(joints)).toBe(shape(expected));
    danceAction.remote({}, puppet, 'wave');
    expect(puppet.layers.has('dance')).toBe(false);
  });
});
