import {describe, expect, test} from 'bun:test';
import * as THREE from 'three';
import {Bench} from './bench.js';
import {AvatarWalker} from './walking.js';

const config = await Bun.file(new URL('./lounge.config.json', import.meta.url)).json();

function island() {
  const scene = new THREE.ObjectLoader().parse(structuredClone(config.scene));
  const benches = [];
  scene.traverse(object => {if(object.name === 'bench') benches.push(Bench.from(object));});
  const walker = new AvatarWalker({scene, avatar: scene.getObjectByName('avatar'), settings: config.movement, onStop() {}, onReject() {}});
  return {scene, benches, walker};
}
const hips = walker => walker.joints['leg-left'].getWorldPosition(new THREE.Vector3()).add(walker.joints['leg-right'].getWorldPosition(new THREE.Vector3())).multiplyScalar(.5);
const walkable = walker => p => Number.isFinite(walker.heightAt(p.x, p.z));

describe('Bench', () => {
  test('every island bench is recognised with two seats far enough apart for two avatars', () => {
    const {benches} = island();
    expect(benches.length).toBeGreaterThanOrEqual(2);
    for(const bench of benches) {
      expect(bench).not.toBeNull();
      expect(bench.seats).toHaveLength(2);
      const a = bench.object.localToWorld(bench.seats[0].clone()), b = bench.object.localToWorld(bench.seats[1].clone());
      // Two avatars of movement radius 0.28 each, side by side without overlapping.
      expect(a.distanceTo(b)).toBeGreaterThan(config.movement.radius * 2 + .2);
    }
  });

  test('you walk to a free seat and sit on it, then stand up where you came from', () => {
    const {benches, walker} = island(), bench = benches[0];
    const stand = bench.approach(walkable(walker), walker.avatar.getWorldPosition(new THREE.Vector3()));
    expect(stand).not.toBeNull();
    expect(walker.goTo(stand.point, () => {bench.localSeat = stand.side; walker.mount(bench, stand.side);})).toBe(true);
    for (let i = 0; i < 1200 && !walker.ride; i++) walker.update(1 / 30, 0);
    expect(walker.ride?.swing).toBe(bench);
    const seat = bench.object.localToWorld(bench.seats[stand.side].clone());
    expect(hips(walker).distanceTo(seat)).toBeLessThan(.2);
    expect(bench.free()).toEqual([1 - stand.side]);
    walker.dismount();
    expect(walker.ride).toBeNull();
    expect(bench.free()).toHaveLength(2);
  });

  test('a remote sitter takes the free seat, keeps it, and frees it when gone', () => {
    const {benches} = island(), bench = benches[0];
    bench.rider = true; bench.localSeat = 0;
    const near0 = bench.object.localToWorld(bench.seats[0].clone());
    const puppet = {object: {parent: {}}};
    expect(bench.claim(puppet, near0)).toBe(1);
    expect(bench.claim(puppet, near0)).toBe(1);
    expect(bench.free()).toEqual([]);
    expect(bench.approach(() => true, near0)).toBeNull();
    puppet.object.parent = null;
    expect(bench.free()).toEqual([1]);
  });

  test('a scaled bench does not shrink its sitter', () => {
    const {benches, walker} = island();
    const bench = benches.find(b => b.object.scale.x !== 1) ?? benches[0];
    const avatar = walker.avatar, before = avatar.getWorldScale(new THREE.Vector3());
    bench.seat(avatar, walker.joints, walker.hip, 1);
    avatar.updateWorldMatrix(true, false);
    expect(avatar.getWorldScale(new THREE.Vector3()).distanceTo(before)).toBeLessThan(1e-6);
  });
});
