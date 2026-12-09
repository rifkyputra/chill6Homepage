import {describe, expect, test} from 'bun:test';
import * as THREE from 'three';
import {AvatarWalker} from './walking.js';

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
