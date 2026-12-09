import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import * as THREE from "three";
import { flowTravelTime } from "../src/lounge/water.js";

const root = new URL("../src/lounge/", import.meta.url);
const map = JSON.parse(readFileSync(new URL("island-map.json", root), "utf8"));
const assets = JSON.parse(readFileSync(new URL("lounge.assets.json", root), "utf8"));
const { grid, outline, water, layout } = map;
const { wind, water: waterMotion, atmosphere: air } = assets.effects;
const prefabs = new THREE.ObjectLoader().parse(assets.scene);
const materials = new Map(assets.scene.materials.map(data => [data.name, new THREE.MaterialLoader().parse(data)]));
const scene = new THREE.Scene();
scene.userData.layout = map.layoutId;
scene.userData.environment = assets.environmentId;
scene.fog = new THREE.Fog(assets.themes.time[assets.settings.time].haze, air.fogNear, air.fogFar);
const island = new THREE.Group(); island.name = "island"; scene.add(island);
const group = (name, parent = island) => { const result = new THREE.Group(); result.name = name; parent.add(result); return result; };
const terrain = group("terrain-grass");
const paths = group("paths"), waters = group("water"), trees = group("trees"), shrubs = group("shrubs");
const rocks = group("garden-rocks"), flowers = group("flowers"), lights = group("lights");
const mesh = (positions, material, name, parent) => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals(); geometry.computeBoundingBox();
  const object = new THREE.Mesh(geometry, materials.get(material));
  object.name = name; object.castShadow = true; object.receiveShadow = true; parent.add(object);
  return object;
};
const triangle = (out, a, b, c) => out.push(...a, ...b, ...c);
// This uses the same diagonal as the terrain triangles, not a separate smooth surface.
function height(x, z) {
  const u = Math.max(0, Math.min(grid.columns - 1.000001, (x - grid.origin[0]) / grid.spacing));
  const v = Math.max(0, Math.min(grid.rows - 1.000001, (z - grid.origin[1]) / grid.spacing));
  const c = Math.floor(u), r = Math.floor(v), a = u - c, b = v - r;
  const h00 = grid.heights[r][c], h10 = grid.heights[r][c + 1], h01 = grid.heights[r + 1][c], h11 = grid.heights[r + 1][c + 1];
  return a + b <= 1 ? h00 * (1 - a - b) + h10 * a + h01 * b : h10 * (1 - b) + h01 * (1 - a) + h11 * (a + b - 1);
}
function clip(vertices) {
  let polygon = vertices;
  for (let i = 0; i < outline.length && polygon.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const distance = p => (b[0] - a[0]) * (p[2] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const result = [];
    for (let j = 0; j < polygon.length; j++) {
      const p = polygon[j], q = polygon[(j + 1) % polygon.length], dp = distance(p), dq = distance(q);
      if (dp >= -1e-8) result.push(p);
      if ((dp < 0) !== (dq < 0)) { const t = dp / (dp - dq); result.push(p.map((value, k) => value + (q[k] - value) * t)); }
    }
    polygon = result;
  }
  return polygon;
}
const patches = new Map();
for (let r = 0; r < grid.rows - 1; r++) for (let c = 0; c < grid.columns - 1; c++) {
  const point = (dc, dr) => [grid.origin[0] + (c + dc) * grid.spacing, grid.heights[r + dr][c + dc], grid.origin[1] + (r + dr) * grid.spacing];
  const key = `${Math.floor(c / 7)}-${Math.floor(r / 7)}`;
  for (const vertices of [[point(0, 0), point(0, 1), point(1, 0)], [point(1, 0), point(0, 1), point(1, 1)]]) {
    const polygon = clip(vertices);
    if (polygon.length < 3) continue;
    if (!patches.has(key)) patches.set(key, []);
    for (let i = 1; i < polygon.length - 1; i++) triangle(patches.get(key), polygon[0], polygon[i], polygon[i + 1]);
  }
}
materials.get("grass").flatShading = true;
for (const [key, positions] of patches) mesh(positions, "grass", `ground-${key}`, terrain);
const edge = [];
for (let i = 0; i < outline.length; i++) {
  const a = outline[i], b = outline[(i + 1) % outline.length], steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / grid.spacing);
  for (let j = 0; j < steps; j++) { const t = j / steps; edge.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
}
for (const [name, top, bottom] of [["grass", 0, -.18], ["soil", -.18, -.52], ["cliff", -.52, null]]) {
  const positions = [];
  for (let i = 0; i < edge.length; i++) {
    const a = edge[i], b = edge[(i + 1) % edge.length], ah = height(...a), bh = height(...b);
    const p = [a[0], ah + top, a[1]], q = [b[0], bh + top, b[1]], s = [a[0] * .93, bottom === null ? -1.15 : ah + bottom, a[1] * .93], t = [b[0] * .93, bottom === null ? -1.15 : bh + bottom, b[1] * .93];
    // Only the rock base tapers; the grass and soil lips meet without gaps.
    if (bottom !== null) { s[0] = a[0]; s[2] = a[1]; t[0] = b[0]; t[2] = b[1]; }
    triangle(positions, p, q, s); triangle(positions, q, t, s);
  }
  mesh(positions, name, `terrain-${name}-edge`, island);
}
function place(name, spec, parent = island) {
  const object = prefabs.getObjectByName(name).clone(true);
  object.position.set(spec.at[0], height(...spec.at) + (spec.offset ?? 0), spec.at[1]);
  object.rotation.y = spec.yaw ?? 0;
  if (Array.isArray(spec.scale)) object.scale.fromArray(spec.scale); else object.scale.setScalar(spec.scale ?? 1);
  object.traverse(node => { if (node.material) node.material = materials.get(node.material.name); });
  parent.add(object); return object;
}
const cabin = place("cabin", layout.cabin);
const foundation = new THREE.Mesh(new THREE.BoxGeometry(2.34, .35, 1.95), materials.get("stone"));
foundation.position.set(0, -.18, .15); foundation.castShadow = true; foundation.receiveShadow = true; cabin.add(foundation);
place("avatar", layout.avatar);
place("swing", layout.swing);
place("bridge", layout.bridge);
for (const bench of layout.benches) place("bench", bench);
for (const [x, z, scale] of layout.trees) {
  const tree = place("tree", { at: [x, z], scale }, trees);
  const canopy = group("canopy", tree);
  canopy.position.y = wind.canopyPivot;
  canopy.userData.wind = { kind: "canopy", amplitude: wind.canopyAngle, phase: x + z };
  // Leave the main trunk and its collision footprint anchored.
  for (const branch of [...tree.children].slice(1, -1)) {
    branch.position.y -= wind.canopyPivot;
    canopy.add(branch);
  }
}
layout.shrubs.forEach((at, i) => {
  const shrub = place("shrub", { at, offset: .18, scale: [.48, .36, .42] }, shrubs);
  shrub.material = materials.get(i % 3 === 0 ? "grass-light" : i % 3 === 1 ? "grass-dark" : "leaf");
  shrub.userData.wind = { kind: "shrub", amplitude: wind.shrubAngle, phase: i };
});
layout.rocks.forEach((at, i) => place("rock", { at, offset: .12, scale: [.36 + i % 3 * .12, .28, .32], yaw: i * .7 }, rocks));
for (const at of layout.lamps) place("garden-lamp", { at, scale: .85 }, lights);
for (const [x, z] of layout.flowers) for (let i = 0; i < 6; i++) {
  const angle = i * 2.4, radius = .18 + i * .04;
  const flower = place("flower", { at: [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius], scale: .8 + (i % 3) * .12 }, flowers);
  flower.userData.wind = { kind: "flower", amplitude: wind.flowerAngle, phase: angle };
}
function ribbon(points, width, material, name, parent, ground = false) {
  const positions = [], coordinates = [], samples = [];
  let elapsed = 0, head = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dx = b[0] - a[0], dz = b[1] - a[1];
    const length = Math.hypot(dx, dz), distance = Math.hypot(length, b[2] - a[2]);
    const steps = Math.ceil(length / .13), drop = Math.max(0, a[2] - b[2]);
    const speed = Math.sqrt(waterMotion.speed ** 2 + 2 * waterMotion.gravity * head);
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      samples.push({ x: a[0] + dx * t, z: a[1] + dz * t, y: a[2] + (b[2] - a[2]) * t,
        nx: -dz / length, nz: dx / length,
        time: ground ? 0 : elapsed + flowTravelTime(distance * t, drop * t, speed, waterMotion.gravity) });
    }
    if (!ground) elapsed += flowTravelTime(distance, drop, speed, waterMotion.gravity);
    head += drop;
  }
  const last = points.at(-1), normal = samples.at(-1);
  samples.push({ x: last[0], z: last[1], y: last[2], nx: normal.nx, nz: normal.nz, time: elapsed });
  const sides = samples.map(p => [-1, 1].map(sign => {
    const x = p.x + p.nx * width / 2 * sign, z = p.z + p.nz * width / 2 * sign;
    return [x, ground ? height(x, z) + .035 : p.y, z];
  }));
  for (let i = 1; i < sides.length; i++) {
    triangle(positions, sides[i - 1][0], sides[i - 1][1], sides[i][0]);
    triangle(positions, sides[i - 1][1], sides[i][1], sides[i][0]);
    if (!ground) {
      const a = samples[i - 1].time, b = samples[i].time;
      triangle(coordinates, [a, -1, 1], [a, 1, 1], [b, -1, 1]);
      triangle(coordinates, [a, 1, 1], [b, 1, 1], [b, -1, 1]);
    }
  }
  const result = mesh(positions, material, name, parent);
  if (!ground) {
    result.geometry.setAttribute("flowCoord", new THREE.Float32BufferAttribute(coordinates, 3));
    result.castShadow = false;
  }
  return result;
}
for (const path of layout.paths) ribbon(path.points.map(([x, z]) => [x, z, height(x, z)]), path.width, "path", path.id, paths, true);
let outletTime = 0;
for (const stream of water.streams) {
  for (let i = 1; i < stream.points.length; i++) if (stream.points[i][2] > stream.points[i - 1][2]) throw new Error(`${stream.id}: water must flow downhill`);
  const streamMesh = ribbon(stream.points, stream.width, "water", "stream", waters);
  const times = streamMesh.geometry.getAttribute("flowCoord");
  outletTime = times.getX(times.count - 1);
}
function pool(spec) {
  const vertices = [];
  const ring = [];
  for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, ripple = 1 + Math.sin(a * 3) * .055; ring.push([spec.center[0] + Math.cos(a) * spec.radius[0] * ripple, spec.level, spec.center[1] + Math.sin(a) * spec.radius[1] * ripple]); }
  const center = [spec.center[0], spec.level, spec.center[1]];
  for (let i = 0; i < ring.length; i++) triangle(vertices, center, ring[(i + 1) % ring.length], ring[i]);
  const surface = mesh(vertices, "water", "pond-surface", waters);
  const coordinates = [];
  for (let i = 0; i < vertices.length; i += 3) coordinates.push(vertices[i] - spec.center[0], vertices[i + 2] - spec.center[1], 0);
  surface.geometry.setAttribute("flowCoord", new THREE.Float32BufferAttribute(coordinates, 3));
  surface.castShadow = false;
  for (let i = 0; i < ring.length; i += 4) { const p = ring[i]; place("rock", { at: [p[0], p[2]], offset: .12, scale: [.2, .15, .18], yaw: i }, waters); }
}
pool(water.spring); pool(water.pond);
const outlet = water.streams.at(-1).points.at(-1), width = water.streams.at(-1).width;
const fallHeight = outlet[2] + 1.65;
const fallBox = new THREE.BoxGeometry(width, fallHeight, .065, 1, 32, 1);
const fallGeometry = new THREE.BufferGeometry().copy(fallBox);
fallBox.dispose();
const fall = new THREE.Mesh(fallGeometry, materials.get("flow"));
const fallPositions = fall.geometry.getAttribute("position"), fallCoordinates = [];
const exitSpeed = Math.sqrt(waterMotion.speed ** 2 + 2 * waterMotion.gravity * (water.streams.at(-1).points[0][2] - outlet[2]));
for (let i = 0; i < fallPositions.count; i++) {
  const drop = Math.max(0, fallHeight / 2 - fallPositions.getY(i));
  fallCoordinates.push(outletTime + flowTravelTime(drop, drop, exitSpeed, waterMotion.gravity), fallPositions.getX(i) * 2 / width, 2);
}
fall.geometry.setAttribute("flowCoord", new THREE.Float32BufferAttribute(fallCoordinates, 3));
fall.name = "waterfall"; fall.position.set(outlet[0], (outlet[2] - 1.65) / 2, outlet[1] + .04); waters.add(fall);
const foamGeometry = new THREE.IcosahedronGeometry(.15, 1);
for (let i = 0; i < 7; i++) {
  const foam = new THREE.Mesh(foamGeometry, materials.get("foam"));
  foam.position.set(outlet[0] + (i - 3) * .13, -1.6, outlet[1] + .12);
  foam.scale.set(1.1, .45, .8); foam.userData = { motion: "mist", phase: i }; waters.add(foam);
}
const atmosphere = group("atmosphere", scene), fireflies = group("fireflies", atmosphere);
for (const [x, y, z, scale] of air.clouds) {
  const cloud = place("cloud", { at: [x, z], scale }, atmosphere);
  cloud.position.y = y;
  cloud.userData.wind = { kind: "cloud", amplitude: wind.cloudDistance, phase: x + z };
  cloud.traverse(part => { part.castShadow = false; part.receiveShadow = false; });
}
const glowGeometry = new THREE.IcosahedronGeometry(air.moteRadius, 0);
const haloGeometry = new THREE.IcosahedronGeometry(air.moteHalo, 1);
// Fireflies spread on a golden-angle spiral inside the shore: every fourth glows at dusk, the rest only at night.
const inland = (x, z) => outline.every((a, i) => { const b = outline[(i + 1) % outline.length]; return ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]) >= .6; });
let flies = 0;
for (let i = 0; i < 72; i++) {
  const r = Math.sqrt((i + .5) / 72), angle = i * 2.39996, x = Math.cos(angle) * r * 9.5, z = Math.sin(angle) * r * 6.5;
  if (!inland(x, z)) continue;
  const glow = new THREE.Mesh(glowGeometry, materials.get("firefly"));
  glow.position.set(x, height(x, z) + .4 + (i % 5) * .15, z);
  glow.userData = { motion: "firefly", phase: i, ...(flies++ % 4 ? { night: true } : {}) };
  glow.add(new THREE.Mesh(haloGeometry, materials.get("mote-halo")));
  fireflies.add(glow);
}
const lighting = new THREE.ObjectLoader().parse({ object: { uuid: "lighting", type: "Scene", children: assets.lighting } });
for (const light of [...lighting.children]) { if (light.shadow?.camera) { light.shadow.camera.left = -15; light.shadow.camera.right = 15; light.shadow.camera.top = 15; light.shadow.camera.bottom = -15; } scene.add(light); }
// Stable IDs keep generated JSON reproducible; cloned prefabs still get distinct object IDs.
const stableId = value => { const h = createHash("sha256").update(value).digest("hex"); return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`; };
const geometries = new Set(), seenMaterials = new Set(); let objects = 0;
scene.traverse(object => {
  object.uuid = stableId(`object-${objects++}`);
  if (object.shadow?.camera) object.shadow.camera.uuid = stableId(`${object.uuid}-shadow-camera`);
  if (object.geometry && !geometries.has(object.geometry)) { object.geometry.uuid = stableId(`geometry-${geometries.size}`); geometries.add(object.geometry); }
  if (object.material && !seenMaterials.has(object.material)) { object.material.uuid = stableId(`material-${object.material.name}`); seenMaterials.add(object.material); }
});
scene.updateMatrixWorld(true);
const config = { format: "chill6.lounge", version: 2, renderer: assets.renderer, camera: assets.camera, movement: assets.movement, effects: assets.effects, settings: assets.settings, themes: assets.themes, scene: scene.toJSON() };
writeFileSync(new URL("lounge.config.json", root), `${JSON.stringify(config)}\n`);

const sx = x => 525 + x * 43, sz = z => 405 + z * 43;
const palette = ["#e7edce", "#dce8b9", "#bbd59d", "#95b77f", "#75936b", "#596f58", "#485b4c", "#394c43"];
const color = h => palette[Math.max(0, Math.min(palette.length - 1, Math.floor(h / .5)))];
const elevation = value => Number(value.toFixed(2)).toLocaleString("id-ID");
const svg = [`<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900" viewBox="0 0 1440 900"><defs><clipPath id="land"><polygon points="${outline.map(p => `${sx(p[0])},${sz(p[1])}`).join(" ")}"/></clipPath></defs><rect width="1440" height="900" fill="#eef0e8"/><g font-family="Arial,sans-serif" fill="#25392e"><text x="65" y="64" font-size="30" font-weight="700">Lounge — elevation map + layout</text><text x="65" y="94" font-size="15">Kontur 0,5 satuan · utara di atas · sumber: island-map.json</text><rect x="55" y="125" width="935" height="650" rx="18" fill="#d5e4e1"/><g clip-path="url(#land)">`];
for (let r = 0; r < grid.rows - 1; r++) for (let c = 0; c < grid.columns - 1; c++) {
  const x = grid.origin[0] + c * grid.spacing, z = grid.origin[1] + r * grid.spacing;
  svg.push(`<rect x="${sx(x)}" y="${sz(z)}" width="${grid.spacing * 43 + .1}" height="${grid.spacing * 43 + .1}" fill="${color(grid.heights[r][c])}"/>`);
}
for (let level = .5; level <= 4; level += .5) for (let r = 0; r < grid.rows - 1; r++) for (let c = 0; c < grid.columns - 1; c++) {
  const x = grid.origin[0] + c * grid.spacing, z = grid.origin[1] + r * grid.spacing, d = grid.spacing;
  const corners = [[x,z,grid.heights[r][c]], [x+d,z,grid.heights[r][c+1]], [x+d,z+d,grid.heights[r+1][c+1]], [x,z+d,grid.heights[r+1][c]]];
  for (const indices of [[0, 3, 1], [1, 3, 2]]) {
    const hits = [];
    for (let i = 0; i < 3; i++) {
      const a = corners[indices[i]], b = corners[indices[(i + 1) % 3]];
      if ((a[2] < level) === (b[2] < level)) continue;
      const t = (level - a[2]) / (b[2] - a[2]);
      hits.push([sx(a[0] + (b[0] - a[0]) * t), sz(a[1] + (b[1] - a[1]) * t)]);
    }
    if (hits.length === 2) svg.push(`<path d="M${hits[0]}L${hits[1]}" fill="none" stroke="#304c3e" stroke-opacity=".55" stroke-width="1.2"/>`);
  }
}
for (const stream of water.streams) svg.push(`<polyline points="${stream.points.map(p => `${sx(p[0])},${sz(p[1])}`).join(" ")}" fill="none" stroke="#58a9be" stroke-width="${stream.width*43}" stroke-linecap="round" stroke-linejoin="round"/>`);
for (const pool of [water.spring, water.pond]) svg.push(`<ellipse cx="${sx(pool.center[0])}" cy="${sz(pool.center[1])}" rx="${pool.radius[0]*43}" ry="${pool.radius[1]*43}" fill="#58a9be"/>`);
for (const path of layout.paths) svg.push(`<polyline points="${path.points.map(p => `${sx(p[0])},${sz(p[1])}`).join(" ")}" fill="none" stroke="#f9edcf" stroke-width="${path.width*43}" stroke-linecap="round" stroke-linejoin="round"/>`);
for (const [x,z,scale] of layout.trees) svg.push(`<circle cx="${sx(x)}" cy="${sz(z)}" r="${scale*30}" fill="#2f614a" fill-opacity=".65" stroke="#eef0e8" stroke-width="2"/>`);
svg.push(`</g><polygon points="${outline.map(p => `${sx(p[0])},${sz(p[1])}`).join(" ")}" fill="none" stroke="#3e5c4b" stroke-width="3"/>`);
const marks = [[`Kabin · dataran ${elevation(height(...layout.cabin.at))}`,layout.cabin.at,"#a26c49"],[`Titik pandang · ${elevation(height(...layout.benches[0].at))}`,layout.benches[0].at,"#7b5444"],["Padang / avatar",layout.avatar.at,"#b8923d"],["Jembatan",layout.bridge.at,"#8b674b"],["Ayunan",layout.swing.at,"#8b674b"],[`Mata air · ${elevation(water.spring.level)}`,water.spring.center,"#25758b"],[`Kolam · ${elevation(water.pond.level)}`,water.pond.center,"#25758b"]];
for (const [label,at,fill] of marks) svg.push(`<circle cx="${sx(at[0])}" cy="${sz(at[1])}" r="6" fill="${fill}"/><text x="${sx(at[0])+10}" y="${sz(at[1])-12}" font-size="15" paint-order="stroke" stroke="#eef0e8" stroke-width="4" stroke-linejoin="round">${label}</text>`);
svg.push(`<text x="1040" y="165" font-size="22" font-weight="700">Medan menentukan layout</text><text x="1040" y="207" font-size="17">Kabin di dataran, bukan di lereng.</text><text x="1040" y="240" font-size="17">Jalur bukit memutar mengikuti kontur.</text><text x="1040" y="273" font-size="17">Vegetasi berkelompok, padang terbuka.</text><text x="1040" y="332" font-size="20" font-weight="700">Satu aliran, selalu turun</text><text x="1040" y="370" font-size="17">Mata air ${elevation(water.spring.level)} → kolam ${elevation(water.pond.level)}</text><text x="1040" y="403" font-size="17">→ outlet ${elevation(outlet[2])} → air terjun.</text><text x="1040" y="462" font-size="20" font-weight="700">Elevasi relatif</text>`);
for (let i = 0; i < palette.length; i++) svg.push(`<rect x="1040" y="${485+i*32}" width="38" height="24" fill="${palette[i]}"/><text x="1092" y="${503+i*32}" font-size="16">${elevation(i*.5)} – ${elevation((i+1)*.5)}</text>`);
svg.push(`<text x="65" y="834" font-size="17">Peta kontur dan pulau 3D dibuat dari heightfield yang sama. Air, jalur, dan posisi objek juga didefinisikan di JSON.</text></g></svg>`);
writeFileSync(new URL("../public/lounge-elevation-map.svg", import.meta.url), svg.join(""));
console.log(`Lounge: ${patches.size} terrain patches, ${objects} objects, ${geometries.size} geometries; elevation map rendered.`);
