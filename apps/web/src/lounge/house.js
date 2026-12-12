import * as THREE from 'three';

const DOOR_X = -3.25, MARK_X = .45, MARK_Z = .65, MARK_WIDTH = 3.6, MARK_DEPTH = 1.8;
const TIMBER = 0x806047, OAK = 0xbd9577, CREAM = 0xffedcf, BRASS = 0xe7b658, TEAL = 0x45736e;

export function roomSpawn() {
  return new THREE.Vector3(DOOR_X, 0, -1.7);
}

/** Follow the door's outward normal, not its (very thin) mesh scale. A visible
 * step can still be disconnected from the player on an imported island. */
export function standNear(cabinDoor, walker) {
  const door = cabinDoor.getWorldPosition(new THREE.Vector3());
  const forward = cabinDoor.getWorldDirection(new THREE.Vector3());
  const point = new THREE.Vector3();
  for(const distance of [.6, .8, .4, .9]) {
    point.copy(door).addScaledVector(forward, distance);
    point.y = walker.heightAt(point.x, point.z, 'path');
    if(Number.isFinite(point.y) && walker.routeTo(point, point.y)) return point;
  }
  return null;
}

const bounds = new THREE.Box3();
export function onMark(position, mark) {
  bounds.setFromObject(mark);
  return position.x >= bounds.min.x && position.x <= bounds.max.x &&
    position.z >= bounds.min.z && position.z <= bounds.max.z;
}

/** Fixed front cutaway: +Z is down the screen, as in the walker's zero-azimuth controls. */
export function roomView(camera, width, height) {
  // Leave the roof below the settings row and the floor above the walking hint.
  const scale = Math.max(11.1 / width, 7.8 / Math.max(height * .52, height - 298));
  camera.left = -width * scale / 2; camera.right = -camera.left;
  camera.top = height * scale / 2; camera.bottom = -camera.top;
  camera.near = .1; camera.far = 60;
  camera.position.set(0, 15, 20);
  camera.lookAt(0, 1.65, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

/** The full rug plus room for outstretched arms on either edge. */
export function boothCamera() {
  const camera = new THREE.OrthographicCamera(-2.8, 2.8, 2.1, -2.1, .1, 20);
  camera.position.set(MARK_X, 2.8, 10);
  camera.lookAt(MARK_X, 1.4, MARK_Z);
  camera.updateMatrixWorld();
  return camera;
}

function group(parent, name, x, y, z) {
  const object = new THREE.Group();
  object.name = name;
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}

const material = (color, name = '') => new THREE.MeshStandardMaterial({color, name, roughness: .86});

/** The same low-poly timber, painted wood and warm glass as the island cabin.
 * Each room owns its handful of reusable geometries and finishes. */
function pieces() {
  const paints = new Map();
  const shape = geometry => (parent, paint, x, y, z, w, h, d) => {
    if(!paint.isMaterial && !paints.has(paint)) paints.set(paint, material(paint));
    const mesh = new THREE.Mesh(geometry, paint.isMaterial ? paint : paints.get(paint));
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const glow = material(0xffe3a0);
  glow.emissive.setHex(0xffca77);
  return {
    box: shape(new THREE.BoxGeometry()),
    disc: shape(new THREE.CylinderGeometry(.5, .5, 1, 24).rotateX(Math.PI / 2)),
    bead: shape(new THREE.IcosahedronGeometry(.5, 1)),
    glow,
  };
}

function shell(house, {box}) {
  // One continuous collision surface under the staggered planks.
  box(house, material(0x815940, 'path'), 0, -.15, 0, 10, .3, 6.6).name = 'house-floor';
  box(house, TIMBER, 0, -.36, 0, 10.25, .16, 6.8);
  box(house, BRASS, 0, -.23, 0, 10.1, .055, 6.68);
  const grain = [0xd4a37c, 0xc79771, 0xd9ac84, 0xcca17d];
  for(let row = 0; row < 12; row++) {
    const z = -3.025 + row * .55, joint = (row % 3 - 1) * 1.7;
    box(house, grain[row % 4], (joint - 5) / 2, 0, z, 4.98 + joint, .02, .53);
    box(house, grain[(row + 1) % 4], (joint + 5) / 2, 0, z, 4.98 - joint, .02, .53);
  }
  const wall = material(0xf2e1c8, 'wall');
  box(house, wall, 0, 1.9, -3.2, 10.1, 3.8, .2);
  box(house, OAK, 0, .46, -3.07, 10, .92, .08);
  for(const y of [.12, .93, 3.79]) box(house, TIMBER, 0, y, -3.1, 10.24, .15, .42);
  box(house, OAK, 0, 3.91, -3.12, 10.42, .12, .52);
  for(const side of [-1, 1]) {
    const x = side * 4.96;
    box(house, wall, x, .18, 0, .2, .36, 6.6);
    box(house, TIMBER, x, .39, 0, .26, .1, 6.68);
    box(house, TIMBER, x, 1.9, -3, .25, 3.8, .54);
    box(house, OAK, x, 1.84, -2.72, .15, 3.68, .06);
  }
}

function exit(house, {box, disc, bead, glow}) {
  const door = group(house, 'room-door', DOOR_X, 0, -2.94);
  box(door, TIMBER, 0, 1.46, 0, 1.86, 2.92, .25);
  box(door, TEAL, 0, 1.4, .13, 1.56, 2.77, .1);
  for(const side of [-1, 1]) {
    box(door, OAK, side * .85, 1.42, .14, .11, 2.84, .13);
    box(door, 0x799e91, side * .33, .69, .19, .54, .97, .06);
  }
  box(door, OAK, 0, 2.94, .05, 2.05, .16, .4);
  box(door, BRASS, 0, 2.82, .16, 1.82, .05, .1);
  disc(door, BRASS, 0, 2, .22, 1, 1, .13);
  disc(door, glow, 0, 2, .3, .83, .83, .05).name = 'door-glass';
  box(door, TIMBER, 0, 2, .34, .86, .06, .06);
  box(door, TIMBER, 0, 2, .34, .06, .86, .06);
  box(door, TIMBER, .59, 1.36, .21, .16, .34, .08);
  bead(door, BRASS, .59, 1.36, .31, .23, .23, .23);
}

function backdrop(house, {box, disc, bead, glow}) {
  const stage = group(house, 'backdrop', MARK_X, 0, -2.9);
  // Layered paper hills behind the curtains. The unlit sky takes the island haze.
  box(stage, new THREE.MeshBasicMaterial({color: 0xffd4b5}), 0, 1.85, 0, 4.94, 3.6, .08).name = 'studio-sky';
  disc(stage, glow, 1.24, 2.52, .08, .91, .91, .055);
  function ridge(paint, z, heights) {
    const outline = new THREE.Shape();
    outline.moveTo(-2.47, .04);
    heights.forEach((y, i) => outline.lineTo(-2.47 + i * 4.94 / (heights.length - 1), y));
    outline.lineTo(2.47, .04);
    const hills = new THREE.Mesh(new THREE.ShapeGeometry(outline), material(paint));
    hills.position.z = z;
    stage.add(hills);
  }
  ridge(0xb88f97, .14, [1.4, 1.85, 2.35, 1.65, 2, 1.37, 1.52, 2, 1.6]);
  ridge(0x72928e, .16, [1.7, 1.48, 1.02, 1.36, 1.62, 1.28, 1.85]);
  ridge(0x436966, .18, [1.16, 1, .65, .75, 1.02, 1.27]);
  for(const side of [-1, 1]) {
    for(let i = 0; i < 3; i++) {
      const x = side * (2.14 + i * .21), z = .29 + (i % 2) * .08;
      const paint = i === 1 ? 0xc55e57 : 0x9b4749;
      box(stage, paint, x, 1.83, z, .24, 3.56, .22);
      box(stage, BRASS, x, 1.35, z + .11, .25, .14, .06);
    }
  }
  box(stage, TIMBER, 0, 3.6, .33, 5.42, .13, .28);
  for(let i = -5; i <= 5; i++) {
    const y = 3 + i * i * .018;
    box(stage, TIMBER, i * .39, (3.6 + y) / 2, .33, .018, 3.6 - y, .018);
    bead(stage, glow, i * .39, y, .33, .14, .18, .14);
  }
}

function booth(house, {box, disc, bead, glow}) {
  // A freestanding instant camera, separate from the walkable rug. Its plinth
  // blocks movement across the full footprint, including the projecting lens.
  const camera = group(house, 'booth', 4.04, 0, -.78);
  box(camera, material(TEAL, 'wall'), 0, .1, .12, 1.56, .2, 1.27);
  box(camera, 0x799e91, 0, .79, 0, 1.25, 1.25, .92);
  box(camera, TIMBER, 0, .83, .47, .93, .16, .06);
  const print = group(camera, 'print', 0, .8, .5);
  print.rotation.x = -.54;
  box(print, CREAM, 0, -.28, 0, .51, .57, .025);
  box(print, 0xc77965, 0, -.24, .02, .42, .4, .02);
  disc(print, BRASS, .07, -.19, .04, .16, .16, .02);
  box(camera, BRASS, 0, 1.37, 0, 1.48, .13, 1.12);
  box(camera, CREAM, 0, 1.96, 0, 1.52, 1.08, 1.06);
  box(camera, 0xba5449, 0, 1.86, .01, 1.54, .45, 1.09);
  disc(camera, TIMBER, 0, 1.96, .6, .85, .85, .2);
  disc(camera, BRASS, 0, 1.96, .72, .71, .71, .09);
  disc(camera, 0x243645, 0, 1.96, .79, .58, .58, .11);
  bead(camera, 0xaad7e0, -.1, 2.05, .85, .14, .14, .04);
  box(camera, TIMBER, -.4, 2.6, 0, .56, .3, .49);
  box(camera, glow, -.4, 2.6, .25, .42, .19, .05);
  box(camera, 0xc55e57, .47, 2.55, 0, .31, .15, .35);
}

function rug(house, {box, bead}) {
  const rug = group(house, 'rug', MARK_X, 0, MARK_Z);
  box(rug, material(TEAL, 'path'), 0, .025, 0, MARK_WIDTH, .04, MARK_DEPTH).name = 'booth-mark';
  for(const side of [-1, 1]) {
    // Viewfinder corners and two little footprints, pointing towards the lens.
    for(const end of [-1, 1]) {
      box(rug, CREAM, side * 1.42, .05, end * .74, .54, .012, .09);
      box(rug, CREAM, side * 1.64, .05, end * .53, .1, .012, .43);
    }
    bead(rug, BRASS, side * .19, .05, .12, .24, .025, .44).rotation.y = side * .18;
    bead(rug, BRASS, side * .13, .05, -.24, .2, .025, .2);
  }
}

export function buildRoom() {
  const scene = new THREE.Scene();
  const house = group(scene, 'house', 0, 0, 0), kit = pieces();
  shell(house, kit);
  exit(house, kit);
  backdrop(house, kit);
  booth(house, kit);
  rug(house, kit);

  const sky = new THREE.HemisphereLight(0xfff0e0, 0xac8874, 2.5);
  sky.name = 'hemisphere';
  const sun = new THREE.DirectionalLight(0xffd4b5, 2.6);
  sun.name = 'sun';
  sun.position.set(-4, 8, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {left: -6.5, right: 6.5, top: 6.5, bottom: -6.5, far: 24});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = .025;
  const light = new THREE.PointLight(0xffbd79, 5, 9);
  light.name = 'studio-light';
  light.position.set(MARK_X, 3.6, 2.5);
  scene.add(sky, sun, light);
  scene.fog = new THREE.Fog(0xe3d9df, 22, 50);
  scene.updateMatrixWorld();
  return scene;
}

export function themeRoom(scene, theme) {
  const sun = scene.getObjectByName('sun');
  sun.color.set(theme.sun);
  sun.intensity = theme.sunIntensity;
  scene.getObjectByName('hemisphere').intensity = theme.hemiIntensity;
  scene.getObjectByName('studio-light').intensity = theme.rimIntensity * 3;
  scene.getObjectByName('door-glass').material.emissiveIntensity = theme.glow;
  scene.fog.color.set(theme.haze ?? theme.sun);
  scene.getObjectByName('studio-sky').material.color.copy(scene.fog.color).lerp(sun.color, .15);
}
