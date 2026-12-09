import {describe, expect, test} from 'bun:test';
import * as THREE from 'three';
import {AvatarWalker} from './walking.js';

function backwardFrames(walker, frames, avatar = walker.avatar) {
  const before = new THREE.Vector3(), after = new THREE.Vector3();
  let backward = 0, moved = 0;
  for (let i = 0; i < frames; i++) {
    avatar.getWorldPosition(before);
    walker.update(1 / 30, 0);
    avatar.getWorldPosition(after);
    const dx = after.x - before.x, dz = after.z - before.z;
    if (Math.hypot(dx, dz) < 1e-4) continue;
    moved++;
    if (dx * Math.sin(avatar.rotation.y) + dz * Math.cos(avatar.rotation.y) < 0) backward++;
  }
  return {backward, moved};
}

function fixture() {
  const scene = new THREE.Scene();
  const ground = new THREE.Mesh(new THREE.BoxGeometry(8, .2, 8), new THREE.MeshBasicMaterial({name: 'grass'}));
  ground.name = 'terrain-grass';
  ground.position.y = -.1;
  const avatar = new THREE.Group();
  avatar.name = 'avatar';
  for (const sign of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(.1, .3, .1), new THREE.MeshBasicMaterial({name: 'outfit'}));
    sleeve.position.set(sign * .29, .69, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(.1, .4, .1), new THREE.MeshBasicMaterial({name: 'pants'}));
    leg.position.set(sign * .14, .32, 0);
    avatar.add(sleeve, leg);
  }
  scene.add(ground, avatar);
  const settings = {speed: 2, radius: .3, gridSize: .5, maxStep: .3, floorOffset: 0, stride: 1, turnSpeed: 10, gaitAmplitude: .5, bob: .03};
  const walker = new AvatarWalker({scene, avatar, settings, onStop() {}, onReject() {}});
  return {walker, arms: [walker.joints['arm-left'], walker.joints['arm-right']]};
}

describe('AvatarWalker poses', () => {
  test('a pose raises the arms, rest clears it for snapshots, and applyPose restores it', () => {
    const {walker, arms: [left, right]} = fixture();
    expect(walker.pose).toBe('stand');
    walker.setPose('open');
    expect(left.rotation.z).toBeLessThan(-1);
    expect(right.rotation.z).toBeGreaterThan(1);
    walker.restPose();
    expect([left.rotation.z, right.rotation.z]).toEqual([0, 0]);
    walker.applyPose();
    expect(right.rotation.z).toBeGreaterThan(1);
  });

  test('stopping keeps the pose; walking returns to standing', () => {
    const {walker, arms: [, right]} = fixture();
    walker.setPose('wave');
    walker.stop();
    expect(right.rotation.z).toBeGreaterThan(2);
    walker.hold('KeyD', true);
    walker.update(1 / 30, 0);
    expect(walker.pose).toBe('stand');
    expect(right.rotation.z).toBe(0);
    walker.hold('KeyD', false);
    expect(right.rotation.z).toBe(0);
  });

  test('unknown poses are rejected', () => {
    const {walker} = fixture();
    expect(() => walker.setPose('constructor')).toThrow();
    expect(walker.pose).toBe('stand');
  });
});

describe('AvatarWalker direction', () => {
  test('a route behind the avatar turns first instead of walking backward', () => {
    const {walker} = fixture();
    walker.avatar.rotation.y = 0;
    expect(walker.goTo(new THREE.Vector3(.3, 0, -2))).toBe(true);
    const {backward, moved} = backwardFrames(walker, 90);
    expect(moved).toBeGreaterThan(10);
    expect(backward).toBe(0);
    expect(walker.avatar.position.z).toBeCloseTo(-2, 1);
  });

  test('reversing with the keyboard never moves backward', () => {
    const {walker} = fixture();
    walker.hold('KeyS', true);
    expect(backwardFrames(walker, 20).backward).toBe(0);
    walker.hold('KeyS', false);
    walker.hold('KeyW', true);
    const {backward, moved} = backwardFrames(walker, 20);
    expect(moved).toBeGreaterThan(5);
    expect(backward).toBe(0);
  });
});
