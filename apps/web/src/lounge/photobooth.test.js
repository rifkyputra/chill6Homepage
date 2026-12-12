import {expect, test} from 'bun:test';
import * as THREE from 'three';
import {captureCamera, captureCharacter} from './photobooth.js';

function room() {
  const scene = new THREE.Scene(), group = new THREE.Group();
  const mark = new THREE.Mesh(new THREE.BoxGeometry(2, .01, 2));
  mark.name = 'booth-mark';
  mark.position.x = group.position.x = 6;
  scene.add(mark, group);
  const local = new THREE.Group(), remote = new THREE.Group(), away = new THREE.Group();
  local.name = 'avatar';
  remote.name = away.name = 'remote-avatar';
  local.position.x = 6;
  away.position.x = 5;
  scene.add(local);
  group.add(remote, away);
  return {scene, group, local, remote, away};
}

const still = new Blob(['still'], {type: 'image/png'});
function display(render) {
  return {
    render, shadowMap: {}, domElement: {toBlob: done => done(still)},
    getSize: size => size.set(320, 640), getPixelRatio: () => 2,
    setDrawingBufferSize(...size) {this.size = size;},
  };
}

test('camera denial leaves a character shot available, including visible guests by world position', async () => {
  const mediaDevices = {async getUserMedia() {throw new DOMException('Denied', 'NotAllowedError');}};
  await expect(captureCamera(new AbortController().signal, {navigator: {mediaDevices}})).rejects.toThrow('Kamera tidak diizinkan.');
  const {scene, local, remote, away} = room();
  const subjects = [];
  const renderer = display(frame => frame.traverseVisible(object => {
    if(object.name.endsWith('avatar')) subjects.push(object);
  }));
  await captureCharacter(scene, renderer, () => {});
  expect(subjects).toEqual([remote, local]);
  expect(away.visible).toBe(true);
  expect(renderer.size).toEqual([320, 640, 2]);
});

test('hidden guests and an off-mark local leave the mark empty', () => {
  const {scene, group, local} = room();
  group.visible = false;
  local.position.x = 0;
  expect(captureCharacter(scene)).toBeNull();
});

test('a renderer error cannot leave the room cropped or other players hidden', () => {
  const {scene, away} = room();
  const renderer = display(() => {throw new Error('Render failed');});
  expect(() => captureCharacter(scene, renderer, () => {})).toThrow('Render failed');
  expect(away.visible).toBe(true);
  expect(renderer.size).toEqual([320, 640, 2]);
});

function camera(play) {
  const stopped = [];
  const tracks = [0, 1].map(index => ({stop: () => stopped.push(index)}));
  const stream = {getTracks: () => tracks};
  const navigator = {mediaDevices: {getUserMedia: async () => stream}};
  const video = {play, videoWidth: 640, videoHeight: 480};
  const canvas = {getContext: () => ({drawImage: (...args) => {canvas.drawn = args;}}), toBlob: done => done(still)};
  const document = {createElement: name => ({video, canvas})[name]};
  return {navigator, document, stopped, video, canvas};
}

test('a grant after leaving the room stops all tracks without drawing a frame', async () => {
  const controller = new AbortController(), source = camera();
  const capture = captureCamera(controller.signal, source);
  controller.abort();
  await capture;
  expect(source.stopped).toEqual([0, 1]);
  expect(source.canvas.drawn).toBeUndefined();
});

test('cancellation during video startup stops the camera immediately', async () => {
  const controller = new AbortController();
  let resume;
  const source = camera(() => new Promise(resolve => {resume = resolve;}));
  const capture = captureCamera(controller.signal, source);
  await Promise.resolve();
  controller.abort();
  expect(source.stopped).toEqual([0, 1]);
  resume();
  await capture;
  expect(source.canvas.drawn).toBeUndefined();
});

test('one full video frame is drawn locally and tracks stop even if playback fails', async () => {
  const source = camera(async () => {});
  expect(await captureCamera(new AbortController().signal, source)).toBe(still);
  expect(source.canvas.drawn).toEqual([source.video, 0, 0]);
  expect([source.canvas.width, source.canvas.height]).toEqual([640, 480]);
  expect(source.stopped).toEqual([0, 1]);
  const failed = camera(async () => {throw new Error('Interrupted');});
  await expect(captureCamera(new AbortController().signal, failed)).rejects.toThrow('Interrupted');
  expect(failed.stopped).toEqual([0, 1]);
});
