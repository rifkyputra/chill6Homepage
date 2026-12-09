import {describe, expect, test} from 'bun:test';
import * as THREE from 'three';
import {Swing} from './swing.js';
import {AvatarWalker} from './walking.js';

const config = await Bun.file(new URL('./lounge.config.json', import.meta.url)).json();

function island() {
  const scene = new THREE.ObjectLoader().parse(structuredClone(config.scene));
  const swing = Swing.find(scene);
  const walker = new AvatarWalker({scene, avatar: scene.getObjectByName('avatar'), settings: config.movement, onStop() {}, onReject() {}});
  return {scene, swing, walker};
}

function rideSwing({swing, walker}) {
  const stand = swing.approach(p => Number.isFinite(walker.heightAt(p.x, p.z)), walker.avatar.getWorldPosition(new THREE.Vector3()));
  expect(stand).not.toBeNull();
  const side = stand.side;
  expect(walker.goTo(stand.point, () => walker.mount(swing, side))).toBe(true);
  for (let i = 0; i < 900 && !walker.ride; i++) walker.update(1 / 30, 0);
  return side;
}

const hips = walker => walker.joints['leg-left'].getWorldPosition(new THREE.Vector3()).add(walker.joints['leg-right'].getWorldPosition(new THREE.Vector3())).multiplyScalar(.5);

describe('Swing', () => {
  test('the default island swing gets a seat pivot on its top bar', () => {
    const {swing} = island();
    expect(swing).not.toBeNull();
    expect(swing.pivot.children).toHaveLength(3);
    expect(swing.seatTop).toBeCloseTo(-1.465, 2);
  });

  test('riding seats the avatar, swings with it, and snapshots stand it beside the swing', () => {
    const world = island(), {swing, walker} = world;
    rideSwing(world);
    expect(walker.ride).not.toBeNull();
    expect(swing.rider).toBe(true);
    const seat = new THREE.Vector3().setFromMatrixPosition(swing.seatMatrix(walker.ride.side, new THREE.Matrix4()));
    expect(hips(walker).distanceTo(seat)).toBeLessThan(.08);

    const seen = new Set();
    for (let i = 0; i < 150; i++) {swing.step(1 / 30); walker.update(1 / 30, 0); seen.add(Math.round(swing.angle * 20));}
    expect(swing.amplitude).toBeGreaterThan(.2);
    expect(seen.size).toBeGreaterThan(8);
    seat.setFromMatrixPosition(swing.seatMatrix(walker.ride.side, new THREE.Matrix4()));
    expect(hips(walker).distanceTo(seat)).toBeLessThan(.08);

    swing.restore(); walker.restPose();
    expect(walker.avatar.position.distanceTo(walker.ride.stand)).toBeLessThan(1e-9);
    expect([walker.avatar.rotation.x, walker.avatar.rotation.z]).toEqual([0, 0]);
    expect(swing.pivot.rotation.x).toBe(0);
  });

  test('walking gets off, and the empty swing settles to rest', () => {
    const world = island(), {swing, walker} = world;
    rideSwing(world);
    for (let i = 0; i < 90; i++) swing.step(1 / 30);
    const stand = walker.ride.stand.clone();
    walker.hold('KeyW', true);
    expect(walker.ride).toBeNull();
    expect(swing.rider).toBe(false);
    expect(walker.avatar.position.distanceTo(stand)).toBeLessThan(1e-9);
    walker.hold('KeyW', false);
    for (let i = 0; i < 300; i++) swing.step(1 / 30);
    expect(swing.amplitude).toBe(0);
    expect(swing.pivot.rotation.x).toBe(0);
  });
});
