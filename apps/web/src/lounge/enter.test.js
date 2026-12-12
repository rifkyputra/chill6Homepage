import {expect,test} from 'bun:test';
import * as THREE from 'three';
import enter,{createDoor} from './actions/enter.js';
import {tag,rules} from './interactables.js';

const target = {id:'door:porch'};
function fixture(online) {
  const changes = [], notices = [];
  const door = createDoor(inside => changes.push(inside));
  const ctx = {
    door,rules,changes,notices,online:()=>online,inside:()=>door.inside,cancelDoor:()=>door.leave(),
    approach:()=>new THREE.Vector3(),notice:text=>notices.push(text),redraw() {},
    walker:{goTo(point,arrive) {this.arrive = arrive; return true;},stop() {}},
  };
  enter.run(ctx,target);
  expect(enter.occupying(ctx)).toBeNull();
  ctx.walker.arrive();
  return ctx;
}

test('arrival requests the shared door; stale grants after denial or exit cannot reopen it',()=>{
  const ctx = fixture(true);
  expect(enter.occupying(ctx)).toBe(target);
  expect(ctx.inside()).toBe(false);
  enter.denied(ctx,{reason:'full'});
  ctx.door.grant(target.id);
  expect(ctx.notices).toEqual(['Rumah sedang penuh.']);
  expect(ctx.changes).toEqual([]);
  ctx.door.request(target,true);
  ctx.door.grant('door:other');
  expect(ctx.inside()).toBe(false);
  ctx.door.grant(target.id);
  expect(enter.label(ctx)).toBe('Keluar');
  enter.run(ctx,{id:'door:inner'});
  ctx.door.grant(target.id);
  expect(enter.occupying(ctx)).toBeNull();
  expect(ctx.changes).toEqual([true,false]);
});

test('local arrival enters immediately, disconnected multiplayer does not',()=>{
  expect(fixture(null).inside()).toBe(true);
  const ctx = fixture(false);
  expect(ctx.inside()).toBe(false);
  expect(enter.occupying(ctx)).toBeNull();
  ctx.approach = () => null;
  enter.run(ctx,target);
  expect(ctx.notices.at(-1)).toBe('Pintu belum bisa dijangkau.');
});

test('only the unnamed door under the saved cabin gets a stable network identity',()=>{
  const scene = new THREE.Scene(), cabin = new THREE.Group(), porch = new THREE.Group();
  cabin.name = 'cabin';
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({name:'door'}));
  scene.add(cabin,mesh.clone()); cabin.add(porch); porch.add(mesh);
  const saved = scene.toJSON();
  for(let i=0;i<2;i++) {
    const targets = tag(new THREE.ObjectLoader().parse(saved));
    expect(targets.map(t=>t.id)).toEqual([`door:${mesh.uuid}`]);
  }
});
