import {describe, expect, test} from 'bun:test';
import * as THREE from 'three';
import {WindMotion} from './wind.js';

function fixture(settings = {}, kind = 'canopy') {
  const scene = new THREE.Scene();
  const trunk = new THREE.Group();
  const node = new THREE.Group();
  trunk.position.set(2, 0, -3);
  trunk.rotation.y = .7;
  node.position.set(.2, 2, -.1);
  node.rotation.set(.1, .2, -.1);
  node.scale.set(.8, 1.2, .9);
  node.userData.wind = {kind, amplitude: kind === 'cloud' ? 1.2 : .12, phase: .3};
  scene.add(trunk);
  trunk.add(node);
  const motion = new WindMotion(scene, settings);
  return {scene, trunk, node, motion};
}

function transform(node) {
  return [...node.position.toArray(), ...node.quaternion.toArray(), ...node.scale.toArray()];
}

function advance(motion, frames = 180, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) motion.step(dt);
}

describe('WindMotion', () => {
  test('restoration is exact, leaves metadata untouched, and does not restart the response', () => {
    const a = fixture();
    const b = fixture();
    const rest = transform(a.node);
    const metadata = JSON.stringify(a.node.userData);
    const trunk = transform(a.trunk);
    advance(a.motion);
    advance(b.motion);
    expect(transform(a.node)).not.toEqual(rest);
    const time = a.motion.time;
    a.motion.restore();
    expect(transform(a.node)).toEqual(rest);
    expect(a.motion.time).toBe(time);
    expect(JSON.stringify(a.node.userData)).toBe(metadata);
    expect(transform(a.trunk)).toEqual(trunk);
    a.motion.step(1 / 60);
    b.motion.step(1 / 60);
    expect(transform(a.node)).toEqual(transform(b.node));
  });

  test('reset restores the base pose and replays the initial response', () => {
    const a = fixture();
    const b = fixture();
    const rest = transform(a.node);
    advance(a.motion);
    a.motion.reset();
    expect(transform(a.node)).toEqual(rest);
    expect(a.motion.time).toBe(0);
    advance(a.motion, 30);
    advance(b.motion, 30);
    expect(transform(a.node)).toEqual(transform(b.node));
  });

  test('zero force keeps all supported kinds exactly at rest', () => {
    for (const kind of ['canopy', 'flower', 'shrub', 'cloud']) {
      for (const settings of [{strength: 0}, {direction: [0, 0]}]) {
        const {node, motion} = fixture(settings, kind);
        const rest = transform(node);
        advance(motion);
        expect(transform(node)).toEqual(rest);
      }
    }
  });

  test('nearby plants share gusts while distant plants sample a different field', () => {
    const scene = new THREE.Scene();
    const nodes = [0, .001, 20].map(x => {
      const node = new THREE.Group();
      node.position.x = x;
      node.userData.wind = {kind: 'flower', amplitude: .2, phase: 0};
      scene.add(node);
      return node;
    });
    const motion = new WindMotion(scene);
    advance(motion);
    expect(nodes[0].quaternion.angleTo(nodes[1].quaternion)).toBeLessThan(.001);
    expect(nodes[0].quaternion.angleTo(nodes[2].quaternion)).toBeGreaterThan(.001);
  });

  test('plants bend downwind in world space without moving their pivots', () => {
    const {scene, trunk, node, motion} = fixture({direction: [1, 0], gust: 0});
    node.quaternion.identity();
    const pivot = node.position.clone();
    const wind = new WindMotion(scene, motion.settings);
    advance(wind);
    const tip = new THREE.Vector3(0, 1, 0).applyQuaternion(node.quaternion).applyQuaternion(trunk.quaternion);
    expect(tip.x).toBeGreaterThan(0);
    expect(Math.abs(tip.z)).toBeLessThan(1e-10);
    expect(node.position.equals(pivot)).toBe(true);
  });

  test('clouds drift downwind without changing rotation or scale', () => {
    const {node, motion, scene} = fixture({direction: [1, 0], gust: 0}, 'cloud');
    const rotation = node.quaternion.clone();
    const scale = node.scale.clone();
    const start = node.getWorldPosition(new THREE.Vector3());
    advance(motion);
    scene.updateMatrixWorld(true);
    const displacement = node.getWorldPosition(new THREE.Vector3()).sub(start);
    expect(displacement.x).toBeGreaterThan(0);
    expect(Math.abs(displacement.y)).toBeLessThan(1e-10);
    expect(Math.abs(displacement.z)).toBeLessThan(1e-10);
    expect(node.quaternion.equals(rotation)).toBe(true);
    expect(node.scale.equals(scale)).toBe(true);
  });

  test('named clouds also circle the island, keep height and orientation, and restore exactly', () => {
    const {node, motion, scene} = fixture({direction: [1, 0], strength: 0, cloudOrbit: .1}, 'cloud');
    node.name = 'cloud';
    const orbiting = new WindMotion(scene, motion.settings);
    const rotation = node.quaternion.clone();
    const local = node.position.clone();
    const start = node.getWorldPosition(new THREE.Vector3());
    advance(orbiting, 600);
    scene.updateMatrixWorld(true);
    const end = node.getWorldPosition(new THREE.Vector3());
    expect(Math.hypot(end.x, end.z)).toBeCloseTo(Math.hypot(start.x, start.z), 6);
    const turned = Math.atan2(end.x, end.z) - Math.atan2(start.x, start.z);
    expect(Math.atan2(Math.sin(turned), Math.cos(turned))).toBeCloseTo(1, 4);
    expect(end.y).toBeCloseTo(start.y, 10);
    expect(node.quaternion.equals(rotation)).toBe(true);
    orbiting.restore();
    expect(node.position.equals(local)).toBe(true);
  });

  test('frame rates produce comparable poses and long frames stay finite and bounded', () => {
    const slow = fixture();
    const fast = fixture();
    advance(slow.motion, 150, 1 / 30);
    advance(fast.motion, 720, 1 / 144);
    expect(slow.node.quaternion.angleTo(fast.node.quaternion)).toBeLessThan(.002);
    for (const kind of ['canopy', 'flower', 'shrub', 'cloud']) {
      const {node, motion} = fixture({strength: 1e300, stiffness: 1e300, damping: 0, frequency: 1e300}, kind);
      const base = node.quaternion.clone();
      const position = node.position.clone();
      const times = [1 / 240, .04, 10, NaN, Infinity, -1, 0];
      for (let i = 0; i < 700; i++) {
        motion.step(times[i % times.length]);
        expect(transform(node).every(Number.isFinite)).toBe(true);
        expect(node.quaternion.angleTo(base)).toBeLessThanOrEqual(.5);
        expect(node.position.distanceTo(position)).toBeLessThanOrEqual(4.000001);
      }
    }
  });

  test('removing wind lets the damped response settle back to rest', () => {
    const settings = {strength: .8};
    const {node, motion} = fixture(settings);
    const base = node.quaternion.clone();
    advance(motion);
    expect(node.quaternion.angleTo(base)).toBeGreaterThan(.01);
    settings.strength = 0;
    advance(motion, 1800);
    expect(node.quaternion.angleTo(base)).toBeLessThan(1e-6);
  });
});
