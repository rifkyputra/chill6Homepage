import {expect, test} from 'bun:test';
import * as THREE from 'three';
import {boothCamera, buildRoom, onMark, roomSpawn, roomView, standNear} from './house.js';
import {AvatarWalker} from './walking.js';

const config = await Bun.file(new URL('./lounge.config.json', import.meta.url)).json();

function walking(scene, avatar) {
  return new AvatarWalker({scene, avatar, settings: config.movement, onStop() {}, onReject(message) { throw new Error(message); }});
}

function walkTo(walker, point) {
  let arrived = false;
  expect(walker.goTo(point, () => { arrived = true; })).toBe(true);
  for(let i = 0; i < 600 && !arrived; i++) walker.update(1 / 30, 0);
  expect(arrived).toBe(true);
}

test('the island spawn can actually walk to the cabin steps, not just nearby grass', () => {
  const scene = new THREE.ObjectLoader().parse(structuredClone(config.scene));
  const walker = walking(scene, scene.getObjectByName('avatar'));
  const cabin = scene.getObjectByName('cabin');
  const door = cabin.children.find(part => part.material?.name === 'door');
  const point = standNear(door, walker);
  expect(point).not.toBeNull();
  walkTo(walker, point);
  const feet = walker.avatar.getWorldPosition(new THREE.Vector3());
  const down = new THREE.Raycaster(feet, new THREE.Vector3(0, -1, 0));
  expect(down.intersectObject(cabin)[0].object.material.name).toBe('path');
  expect(door.worldToLocal(feet).z).toBeGreaterThan(0);
});

test('an isolated but walkable porch is not offered as a reachable door', () => {
  const scene = new THREE.Scene(), cabin = new THREE.Group(), avatar = new THREE.Group();
  cabin.name = 'cabin';
  const ground = new THREE.Mesh(new THREE.BoxGeometry(6, .2, 8), new THREE.MeshBasicMaterial({name: 'grass'}));
  ground.name = 'terrain-grass';
  ground.position.y = -.1;
  const path = new THREE.Mesh(new THREE.BoxGeometry(2, .1, 1), new THREE.MeshBasicMaterial({name: 'path'}));
  path.position.z = .65;
  const barrier = new THREE.Mesh(new THREE.BoxGeometry(6, 1, .25), new THREE.MeshBasicMaterial({name: 'wall'}));
  barrier.position.z = 2;
  const door = new THREE.Object3D();
  cabin.add(door, path, barrier);
  avatar.position.z = 3;
  scene.add(ground, cabin, avatar);
  const walker = walking(scene, avatar);
  expect(standNear(door, walker)).toBeNull();
  barrier.visible = false;
  walker.rebuild();
  expect(standNear(door, walker)).not.toBeNull();
  barrier.visible = true;
  walker.rebuild();
  expect(standNear(door, walker)).toBeNull();
});

test('the door spawn is off the mark, the rug is walkable, and the camera is solid', () => {
  const room = buildRoom(), avatar = new THREE.Group();
  avatar.position.copy(roomSpawn());
  room.add(avatar);
  const walker = walking(room, avatar), mark = room.getObjectByName('booth-mark');
  expect(onMark(avatar.position, mark)).toBe(false);
  const booth = room.getObjectByName('booth').getWorldPosition(new THREE.Vector3());
  expect(walker.heightAt(booth.x, booth.z)).toBeNaN();
  walkTo(walker, mark.getWorldPosition(new THREE.Vector3()));
  expect(onMark(avatar.position, mark)).toBe(true);
  walkTo(walker, roomSpawn());
  expect(onMark(avatar.position, mark)).toBe(false);
});

function expectInFrame(object, camera) {
  const box = new THREE.Box3().setFromObject(object, true);
  for(const x of [box.min.x, box.max.x]) for(const y of [box.min.y, box.max.y]) for(const z of [box.min.z, box.max.z]) {
    const p = new THREE.Vector3(x, y, z).project(camera);
    expect(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))).toBeLessThan(1);
  }
}

test('portrait and landscape views keep the whole room in frame and leave the mark clickable', () => {
  const room = buildRoom(), camera = new THREE.OrthographicCamera();
  const mark = room.getObjectByName('booth-mark');
  for(const [width, height] of [[360, 800], [1440, 900]]) {
    roomView(camera, width, height);
    expectInFrame(room, camera);
    const center = mark.getWorldPosition(new THREE.Vector3()).project(camera);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(center, camera);
    const hit = ray.intersectObject(room)[0];
    expect(onMark(hit.point, mark)).toBe(true);
  }
});

test('the physical rug edges frame even an outstretched pose, independent of bob height', () => {
  const room = buildRoom(), mark = room.getObjectByName('booth-mark');
  const avatar = new THREE.ObjectLoader().parse(structuredClone(config.scene)).getObjectByName('avatar');
  avatar.position.copy(roomSpawn());
  avatar.rotation.set(0, 0, 0);
  room.add(avatar);
  const walker = walking(room, avatar), camera = boothCamera();
  walker.setPose('open');
  const rug = new THREE.Box3().setFromObject(mark);
  for(const x of [rug.min.x, rug.max.x]) for(const z of [rug.min.z, rug.max.z]) {
    avatar.position.set(x, rug.max.y + config.movement.floorOffset + config.movement.bob, z);
    expect(onMark(avatar.position, mark)).toBe(true);
    expectInFrame(avatar, camera);
    avatar.position.x += x === rug.min.x ? -.01 : .01;
    expect(onMark(avatar.position, mark)).toBe(false);
  }
});
