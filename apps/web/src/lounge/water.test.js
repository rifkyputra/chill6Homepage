import {expect, test} from 'bun:test';
import {BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, Scene} from 'three';
import {flowTravelTime, WaterMotion} from './water.js';

test('zero-length segments take no time, including water at rest', () => {
  expect(flowTravelTime(0, 0, 0, 0)).toBe(0);
  expect(flowTravelTime(0, 4, 2, 1)).toBe(0);
});

test('flat and zero-gravity flow retain their inlet speed', () => {
  expect(flowTravelTime(6, 0, 2, 9.81)).toBe(3);
  expect(flowTravelTime(6, 4, 2, 0)).toBe(3);
  expect(flowTravelTime(6, 0, 0, 1)).toBe(Infinity);
});

test('gravity accelerates a falling parcel, including release from rest', () => {
  // A 4-unit fall at g=2 from rest lasts 2 seconds; at speed 3 it lasts 1.
  expect(flowTravelTime(4, 4, 0, 2)).toBeCloseTo(2, 12);
  expect(flowTravelTime(4, 4, 3, 2)).toBeCloseTo(1, 12);
  expect(flowTravelTime(4, 4, 3, 2)).toBeLessThan(flowTravelTime(4, 0, 3, 2));
});

test('splitting a constant slope preserves travel time with the gained inlet speed', () => {
  // Speed 1 becomes 3 after dropping 4 units at g=1, then 5 after 8 more.
  const first = flowTravelTime(8, 4, 1, 1);
  const second = flowTravelTime(16, 8, 3, 1);
  expect(first).toBeCloseTo(4, 12);
  expect(second).toBeCloseTo(4, 12);
  expect(first + second).toBeCloseTo(flowTravelTime(24, 12, 1, 1), 12);
});

test('nearly level segments do not lose precision to subtracting equal speeds', () => {
  expect(flowTravelTime(6, 1e-18, 2, 1)).toBeCloseTo(3, 12);
});

test('water clock resets without changing exported assets and disposal restores material hooks', () => {
  const scene = new Scene();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 0, 1], 3));
  geometry.setAttribute('flowCoord', new Float32BufferAttribute([0, -1, 1, 2, -1, 1, 0, 1, 1], 3));
  const material = new MeshStandardMaterial({color: '#55aabb', roughness: .2});
  material.name = 'water';
  scene.add(new Mesh(geometry, material), new Mesh(geometry, material));
  const originalCompile = material.onBeforeCompile;
  const originalCacheKey = material.customProgramCacheKey;
  const serialized = JSON.stringify(scene.toJSON());
  const motion = new WaterMotion(scene);

  motion.step(.25);
  motion.step(.75);
  motion.step(0);
  motion.step(-1);
  motion.step(NaN);
  expect(motion.uniforms.loungeWaterTime.value).toBe(1);
  expect(JSON.stringify(scene.toJSON())).toBe(serialized);
  motion.reset();
  expect(motion.uniforms.loungeWaterTime.value).toBe(0);
  motion.dispose();
  motion.dispose();
  motion.step(1);
  expect(motion.uniforms.loungeWaterTime.value).toBe(0);
  expect(material.onBeforeCompile).toBe(originalCompile);
  expect(material.customProgramCacheKey).toBe(originalCacheKey);
  expect(JSON.stringify(scene.toJSON())).toBe(serialized);
  geometry.dispose();
  material.dispose();
});
