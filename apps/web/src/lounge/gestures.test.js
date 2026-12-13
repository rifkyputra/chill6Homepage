import {expect, test} from 'bun:test';
import {CameraGesture} from './gestures.js';

const point = (id, x, y = 100, pointerType = 'touch') => ({pointerId:id,clientX:x,clientY:y,pointerType});
const camera = () => ({azimuth:0,elevation:.5,zoom:1});

test('finger jitter remains a tap, but dragging never walks on release', () => {
  const gesture = new CameraGesture(), view = camera();
  gesture.start(point(1,100),view);
  expect(gesture.move(point(1,105,104),view)).toBe(false);
  expect(gesture.end(1,view)).toBe('tap');
  gesture.start(point(1,100),view);
  expect(gesture.move(point(1,150,120),view)).toBe(true);
  expect(view.azimuth).toBeCloseTo(-.3);
  expect(view.elevation).toBeCloseTo(.56);
  expect(gesture.end(1,view)).toBe('change');
});

test('pinch zoom does not rotate or become a walk when either finger lifts first', () => {
  for(const first of [1,2]) {
    const gesture = new CameraGesture(), view = camera();
    gesture.start(point(1,100),view);
    gesture.start(point(2,200),view);
    gesture.move(point(2,250),view);
    expect(view).toEqual({azimuth:0,elevation:.5,zoom:1.5});
    expect(gesture.end(first,view)).toBeNull();
    const remaining = first === 1 ? 2 : 1, x = remaining === 2 ? 250 : 100;
    gesture.move(point(remaining,x),view);
    expect(view.azimuth).toBe(0);
    expect(gesture.end(remaining,view)).toBe('change');
    expect(gesture.end(first,view,true)).toBeNull(); // automatic lostpointercapture after release
  }
});

test('adding a finger during rotation rebases the pinch without a camera jump', () => {
  const gesture = new CameraGesture(), view = camera();
  gesture.start(point(1,100),view);
  gesture.move(point(1,150),view);
  gesture.start(point(2,250),view);
  gesture.move(point(2,250),view);
  expect(view).toEqual({azimuth:-.3,elevation:.5,zoom:1});
  gesture.move(point(2,300),view);
  expect(view.zoom).toBe(1.5);
});

test('cancellation, extra fingers and an interrupted gesture never produce a tap', () => {
  const gesture = new CameraGesture(), view = camera();
  gesture.start(point(1,100),view);
  expect(gesture.end(1,view,true)).toBeNull();
  gesture.start(point(1,100),view);
  gesture.start(point(2,200),view);
  gesture.start(point(3,300),view);
  expect(gesture.end(2,view,true)).toBeNull();
  expect(gesture.end(3,view)).toBeNull();
  expect(gesture.end(1,view)).toBeNull();
  gesture.start(point(1,100),view);
  gesture.reset();
  expect(gesture.end(1,view)).toBeNull();
  gesture.start(point(2,200),view);
  expect(gesture.end(2,view)).toBe('tap');
});

test('zoom stays within importable limits even with coincident fingers or huge distances', () => {
  const gesture = new CameraGesture(), view = camera();
  gesture.start(point(1,100),view);
  gesture.start(point(2,100),view);
  gesture.move(point(2,200),view);
  expect(view.zoom).toBe(1);
  gesture.move(point(2,10000),view);
  expect(view.zoom).toBeLessThanOrEqual(2);
  gesture.move(point(2,100),view);
  expect(view.zoom).toBeGreaterThanOrEqual(.7);
  expect(Number.isFinite(view.zoom)).toBe(true);
});

test('the fixed cabin camera ignores gestures without turning a pinch into a tap', () => {
  const gesture = new CameraGesture(), view = camera();
  gesture.start(point(1,100),view);
  gesture.start(point(2,200),view);
  expect(gesture.move(point(2,300),view,false)).toBe(false);
  gesture.end(2,view);
  expect(gesture.end(1,view)).toBeNull();
  expect(view).toEqual(camera());
  gesture.start(point(1,100),view);
  gesture.move(point(1,150),view,false);
  expect(gesture.end(1,view)).toBeNull();
});

test('mouse drag retains rotation and an unknown pointer cannot interrupt it', () => {
  const gesture = new CameraGesture(), view = camera();
  gesture.start(point(1,100,100,'mouse'),view);
  gesture.move(point(1,108,100,'mouse'),view);
  expect(view.azimuth).toBeCloseTo(-.048);
  expect(gesture.end(9,view,true)).toBeNull();
  expect(gesture.end(1,view)).toBe('change');
});
