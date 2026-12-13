import '@fontsource-variable/geist';
import * as THREE from 'three';
import {AvatarWalker} from './walking.js';
import {rules,tag,actionsFor} from './interactables.js';
import {plugins} from './actions/index.js';
import {createMultiplayer} from './multiplayer.js';
import {createDoor} from './actions/enter.js';
import {buildRoom,roomSpawn,roomView,themeRoom,standNear,onMark} from './house.js';
import {createPhotobooth} from './photobooth.js';
import {createChat} from './chat.js';
import {createFriends} from './friends.js';
import {WindMotion} from './wind.js';
import {WaterMotion} from './water.js';
import {CameraGesture,clampZoom} from './gestures.js';

const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const host = $('#scene');
const storageKey = 'chill6-lounge-config-v2';
/** Colours of the hair and pants materials before they became choices; used when a saved island has none. */
const WARDROBE_DEFAULTS = {hair:'#483b34',pants:'#62735c'};
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const settingsDialog = $('#settings');
const characterTarget = $('#character-target');
const characterName = $('#character-name');
const actionMenu = $('#action-menu');
// Interactables and their actions come from shared/lounge-rules.json; each action's browser behaviour is a plugin in actions/.
// Plugins may attach a per-object controller (step/restore/apply/reset), such as the swing seat.
const loader = new THREE.ObjectLoader();
const requiredObjects = ['island','terrain-grass','avatar','hat','body-male','body-female','hair-male','hair-female','cabin','water','flowers','lights','fireflies','hemisphere','sun','rim','porch-light'];
const requiredMaterials = ['grass','grass-light','grass-dark','leaf','leaf-light','leaf-dark','outfit','skin','glow'];
let config, defaults, scene, walker, objects = {}, materials = new Map(), animated = [], pickables = [];
let needsRender = true, noticeTimer, wheelTimer;
// The sun never moves, so the shadow map (a second full scene pass) is redrawn only when shadow casters change:
// the avatar or swing, settings, and a few times a second for wind-swayed trees. Camera moves never need it.
let shadowsDirty = true, shadowTick = 0, viewport = '';
let windMotion, waterMotion, motionTime = 0;
let targets = [], targetOf = new Map(), controllers = new Map(), menuTarget = null, dots = [];
let multiplayer = null, homeConfig = null; // homeConfig is your own island, kept aside while you visit a friend's
let islandWalker, roomScene, islandTargets;
const door = createDoor(changePlace);
const activeScene = () => door.inside ? roomScene : scene;
const islandHint = $('.help-text').lastChild.textContent;
const islandLabel = host.getAttribute('aria-label');
const navToggle = $('#nav-toggle');
navToggle.onclick = () => {
  const open = navToggle.getAttribute('aria-expanded') !== 'true';
  navToggle.setAttribute('aria-expanded',String(open));
  if(open) stopWalking();
};
$('#site-nav').addEventListener('click',()=>navToggle.setAttribute('aria-expanded','false'));
document.addEventListener('pointerdown',event=>{
  if(!event.target.closest('.game-top')) navToggle.setAttribute('aria-expanded','false');
});

function notice(message) {
  clearTimeout(noticeTimer);
  $('#notice').textContent = message;
  $('#notice').hidden = false;
  noticeTimer = setTimeout(() => { $('#notice').hidden = true; }, 5000);
}
function validateConfig(value) {
  const fail = message => { throw new Error(message); };
  const number = (n,min,max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
  const hex = n => typeof n === 'string' && /^#[0-9a-f]{6}$/i.test(n);
  if(value?.format !== 'chill6.lounge' || value.version !== 2) fail('Gunakan JSON konfigurasi Lounge versi 2.');
  if(!value.scene?.object || value.scene.object.type !== 'Scene') fail('Scene 3D tidak ditemukan.');
  if(value.scene.images?.length || value.scene.textures?.length) fail('Konfigurasi ini hanya menerima aset 3D lokal tanpa tekstur eksternal.');
  const camera = value.camera, settings = value.settings;
  if(!camera || !Array.isArray(camera.target) || camera.target.length !== 3 || !camera.target.every(n=>number(n,-100,100)) || !number(camera.azimuth,-100,100) || !number(camera.elevation,.2,1.2) || !number(camera.zoom,.6,2) || !number(camera.frameHeight,6,60) || !number(camera.frameWidth,8,60) || !number(camera.near,.01,5) || !number(camera.far,20,500)) fail('Konfigurasi kamera tidak valid.');
  if(!number(value.renderer?.exposure,.2,3) || !number(value.renderer?.maxPixelRatio,.5,2)) fail('Konfigurasi renderer tidak valid.');
  if(!['day','dusk','night'].includes(settings?.time) || !['moss','bloom'].includes(settings?.biome) || typeof settings.motion !== 'boolean') fail('Konfigurasi suasana tidak valid.');
  if(!['male','female'].includes(settings.avatar?.gender) || !hex(settings.avatar.outfit) || !hex(settings.avatar.skin) || typeof settings.avatar.hat !== 'boolean' || ['hair','pants'].some(k=>settings.avatar[k] !== undefined && !hex(settings.avatar[k]))) fail('Konfigurasi karakter tidak valid.');
  if(!['cabin','water','flowers','lights'].every(k=>typeof settings.decor?.[k] === 'boolean')) fail('Konfigurasi dekorasi tidak lengkap.');
  if(value.movement && !Object.entries({speed:[.2,6],radius:[.15,.6],gridSize:[.15,.5],maxStep:[.1,.6],floorOffset:[0,.1],stride:[.5,3],turnSpeed:[2,30],gaitAmplitude:[0,.8],bob:[0,.1]}).every(([key,[min,max]])=>number(value.movement[key],min,max))) fail('Konfigurasi gerakan tidak valid.');
  if(value.effects) {
    const {wind,water,atmosphere} = value.effects;
    if(!wind || !Array.isArray(wind.direction) || wind.direction.length !== 2 || !wind.direction.every(n=>number(n,-10,10)) || !Object.entries({strength:[0,4],gust:[0,1],frequency:[0,8],stiffness:[.1,100],damping:[0,50]}).every(([key,[min,max]])=>number(wind[key],min,max)) || (wind.cloudOrbit !== undefined && !number(wind.cloudOrbit,0,.5))) fail('Konfigurasi angin tidak valid.');
    if(!water || !hex(water.foam) || !Object.entries({speed:[.05,6],gravity:[0,20],frequency:[.1,8],rippleScale:[1,30],contrast:[0,1]}).every(([key,[min,max]])=>number(water[key],min,max))) fail('Konfigurasi arus air tidak valid.');
    if(!atmosphere || !number(atmosphere.fogNear,0,100) || !number(atmosphere.fogFar,1,200) || atmosphere.fogFar <= atmosphere.fogNear) fail('Konfigurasi kabut tidak valid.');
  }
  // Siang was retired: older files may still carry it, and adopt() moves them to Senja.
  for(const key of ['dusk','night']) {
    const theme = value.themes?.time?.[key];
    if(!theme || typeof theme.name !== 'string' || !hex(theme.sun) || typeof theme.background !== 'string' || theme.background.length > 300 || !/^radial-gradient\([#a-z0-9%,.()\s-]+\)$/i.test(theme.background) || !['sunIntensity','hemiIntensity','rimIntensity','glow'].every(k=>number(theme[k],0,10))) fail('Preset pencahayaan tidak valid.');
    if(value.effects && !hex(theme.haze)) fail('Warna kabut tidak valid.');
  }
  for(const key of ['moss','bloom']) if(!['grass','grass-light','grass-dark','leaf','leaf-light','leaf-dark'].every(k=>hex(value.themes?.biome?.[key]?.[k]))) fail('Preset warna tidak lengkap.');
  const allowedGeometry = new Set(['BoxGeometry','BufferGeometry','CylinderGeometry','IcosahedronGeometry','RingGeometry','TubeGeometry','ExtrudeGeometry']);
  if(!Array.isArray(value.scene.geometries) || value.scene.geometries.length > 300 || !Array.isArray(value.scene.materials) || value.scene.materials.length > 200 || (value.scene.shapes?.length ?? 0) > 100) fail('Jumlah aset 3D tidak didukung.');
  for(const geometry of value.scene.geometries) {
    if(!allowedGeometry.has(geometry.type)) fail('Jenis geometri tidak didukung.');
    if(geometry.detail !== undefined && !number(geometry.detail,0,3)) fail('Detail geometri terlalu tinggi.');
    for(const key of ['widthSegments','heightSegments','depthSegments','radialSegments','tubularSegments','thetaSegments']) if(geometry[key] !== undefined && !number(geometry[key],1,128)) fail('Geometri terlalu kompleks.');
    if(geometry.type === 'ExtrudeGeometry' && (geometry.options?.extrudePath || (geometry.options?.steps ?? 1) > 32 || (geometry.options?.curveSegments ?? 12) > 64 || (geometry.options?.bevelSegments ?? 3) > 16)) fail('Geometri ekstrusi tidak didukung.');
  }
  if(!value.scene.materials.every(m=>['MeshStandardMaterial','MeshBasicMaterial'].includes(m.type))) fail('Jenis material tidak didukung.');
  const types = new Set(['Scene','Group','Mesh','HemisphereLight','DirectionalLight','PointLight']);
  const names = new Set(), ids = new Set(); let count = 0;
  function walk(node,depth=0) {
    if(++count > 3000 || depth > 20 || !types.has(node.type) || typeof node.uuid !== 'string' || ids.has(node.uuid)) fail('Struktur scene tidak valid.');
    ids.add(node.uuid); names.add(node.name);
    if(node.shadow?.mapSize?.some(n=>!number(n,1,2048))) fail('Resolusi bayangan terlalu tinggi.');
    if(node.matrix && (node.matrix.length !== 16 || !node.matrix.every(n=>number(n,-1000,1000)))) fail('Posisi objek tidak valid.');
    const wind = node.userData?.wind;
    if(wind && (!['canopy','flower','shrub','cloud'].includes(wind.kind) || !number(wind.amplitude,0,4) || !number(wind.phase,-1000,1000))) fail('Respons objek terhadap angin tidak valid.');
    for(const child of node.children ?? []) walk(child,depth+1);
  }
  walk(value.scene.object);
  if(!requiredObjects.every(name=>names.has(name)) || !requiredMaterials.every(name=>value.scene.materials.some(m=>m.name===name))) fail('Objek atau material wajib Lounge tidak lengkap.');
  return value;
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});
} catch(error) {
  $('#scene-status').textContent = '3D tidak tersedia. Gunakan browser yang mendukung WebGL.';
  throw error;
}
renderer.setClearColor(0x000000,0);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
host.appendChild(renderer.domElement);
const camera = new THREE.OrthographicCamera(-10,10,6,-6,.1,150);
const target = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const projectedTop = new THREE.Vector3(), projectedFoot = new THREE.Vector3(), worldPosition = new THREE.Vector3();

function disposeScene(oldScene) {
  if(!oldScene) return;
  const geometries = new Set(), mats = new Set();
  oldScene.traverse(object => {
    if(object.geometry) geometries.add(object.geometry);
    if(object.material) for(const m of Array.isArray(object.material) ? object.material : [object.material]) mats.add(m);
    if(object.shadow?.map) object.shadow.map.dispose();
  });
  for(const geometry of geometries) geometry.dispose();
  for(const mat of mats) mat.dispose();
}
function restoreMotion() {
  windMotion?.restore(); for(const controller of controllers.values()) controller.restore?.();
  for(const entry of animated) entry.object.position.y = entry.y;
}
function snapshot() {
  restoreMotion();
  islandWalker.restPose();
  const reattach = multiplayer?.detach() ?? (() => {});
  scene.updateMatrixWorld(true);
  config.scene = scene.toJSON();
  reattach();
  for(const controller of controllers.values()) controller.apply?.();
  islandWalker.applyPose();
  needsRender = true;
  return JSON.stringify(config);
}
function save() {
  const json = snapshot();
  if(multiplayer?.visiting()) return json; // a friend's island is never written to your browser storage
  $('#config-size').textContent = `${Math.round(new Blob([json]).size/1024)} KB · scene lengkap · versi 2`;
  try {
    localStorage.setItem(storageKey,json);
    $('#save-state').textContent = 'JSON tersimpan di browser';
  } catch {
    $('#save-state').textContent = 'Belum tersimpan — unduh JSON';
    notice('Browser tidak dapat menyimpan konfigurasi. Gunakan Unduh konfigurasi JSON.');
  }
  return json;
}
function effectiveVisible(object) {
  for(let current=object;current;current=current.parent) if(!current.visible) return false;
  return true;
}
function syncUI() {
  const values = {time:config.settings.time,biome:config.settings.biome,...config.settings.avatar};
  $('#island-update').hidden = config.scene.object.userData?.layout === defaults.scene.object.userData?.layout && config.scene.object.userData?.environment === defaults.scene.object.userData?.environment;
  for(const key of ['time','biome','gender','outfit','skin','hair','pants']) for(const button of all(`button[data-${key}]`)) button.setAttribute('aria-pressed',String(button.dataset[key] === (values[key] ?? WARDROBE_DEFAULTS[key])));
  for(const key of ['cabin','water','flowers','lights']) $('#'+key).checked = config.settings.decor[key];
  $('#hat').checked = config.settings.avatar.hat;
  $('#motion').checked = config.settings.motion && !reducedMotion.matches;
  $('#motion').disabled = reducedMotion.matches;
  $('#motion').title = reducedMotion.matches ? 'Mengikuti pengaturan kurangi gerakan perangkat.' : '';
  $('#zoom-value').textContent = `${Math.round(config.camera.zoom*100)}%`;
}
function apply() {
  const settings = config.settings, theme = config.themes.time[settings.time];
  $('#lounge').dataset.time = settings.time;
  $('#lounge').style.background = theme.background;
  const owner = document.body.dataset.visiting;
  $('#world-name').textContent = door.inside ? 'Photobooth' : owner ? `Pulau @${owner}` : settings.biome === 'bloom' ? theme.name.replace('Taman','Kebun sakura') : theme.name;
  objects.sun.color.set(theme.sun); objects.sun.intensity = theme.sunIntensity;
  objects.hemisphere.intensity = theme.hemiIntensity; objects.rim.intensity = theme.rimIntensity;
  if(config.effects) {
    const air = config.effects.atmosphere;
    scene.fog ??= new THREE.Fog(theme.haze,air.fogNear,air.fogFar);
    scene.fog.color.set(theme.haze); scene.fog.near = air.fogNear; scene.fog.far = air.fogFar;
  }
  materials.get('glow').emissiveIntensity = theme.glow;
  objects['porch-light'].intensity = settings.time === 'night' ? 2.5 : .8;
  for(const name of ['grass','grass-light','grass-dark','leaf','leaf-light','leaf-dark']) materials.get(name).color.set(config.themes.biome[settings.biome][name]);
  materials.get('outfit').color.set(settings.avatar.outfit); materials.get('skin').color.set(settings.avatar.skin);
  // Hair and pants are optional: islands saved before the wider wardrobe use the original colours.
  for(const key of ['hair','pants']) materials.get(key)?.color.set(settings.avatar[key] ?? WARDROBE_DEFAULTS[key]);
  objects.hat.visible = settings.avatar.hat;
  for(const gender of ['male','female']) for(const part of ['body','hair']) objects[`${part}-${gender}`].visible = settings.avatar.gender === gender;
  for(const [name,visible] of Object.entries(settings.decor)) objects[name].visible = visible;
  if(door.inside) {
    themeRoom(roomScene,theme);
    // Clone shares the wardrobe materials, but not visibility flags.
    for(const name of ['hat','body-male','body-female','hair-male','hair-female']) walker.avatar.getObjectByName(name).visible = objects[name].visible;
  }
  if(!settings.motion || reducedMotion.matches) {
    windMotion?.reset(); waterMotion?.reset(); for(const controller of controllers.values()) controller.reset?.(); motionTime = 0; restoreMotion();
  }
  renderer.toneMappingExposure = config.renderer.exposure;
  renderer.setPixelRatio(Math.min(devicePixelRatio,config.renderer.maxPixelRatio));
  pickables = [];
  activeScene().traverse(object => {
    if(!object.isMesh || !effectiveVisible(object)) return;
    for(let parent=object.parent;parent;parent=parent.parent) if(['atmosphere','fireflies','remote-players'].includes(parent.name)) return;
    pickables.push(object);
  });
  syncUI(); needsRender = shadowsDirty = true;
}
function size() {
  if(!config) return;
  const width = host.clientWidth, height = host.clientHeight, aspect = width/height, c = config.camera;
  if(door.inside) roomView(camera,width,height);
  else islandView(c,aspect);
  // Resizing the canvas reallocates its drawing buffer: only do it when the viewport really changes.
  if(viewport !== `${width}x${height}`) {renderer.setSize(width,height); viewport = `${width}x${height}`;}
  syncUI(); needsRender = true;
}
function islandView(c,aspect) {
  const frameHeight = Math.max(c.frameHeight,c.frameWidth/aspect) / c.zoom;
  camera.left = -frameHeight*aspect/2; camera.right = -camera.left;
  camera.top = frameHeight/2; camera.bottom = -camera.top;
  camera.near = c.near; camera.far = c.far;
  target.fromArray(c.target);
  const distance = 30;
  camera.position.set(Math.sin(c.azimuth)*Math.cos(c.elevation),Math.sin(c.elevation),Math.cos(c.azimuth)*Math.cos(c.elevation)).multiplyScalar(distance).add(target);
  camera.lookAt(target); camera.updateProjectionMatrix();
}
function changePlace(inside) {
  closeMenu(false);
  gesture.reset();
  if(inside) {
    roomScene ??= buildRoom();
    const avatar = objects.avatar.clone();
    avatar.position.copy(roomSpawn());
    avatar.rotation.set(0,0,0);
    roomScene.add(avatar);
    const mark = roomScene.getObjectByName('booth-mark');
    walker = new AvatarWalker({scene:roomScene,avatar,settings:config.movement,onReject:notice,onStop() {
      if(onMark(avatar.position,mark)) avatar.rotation.y = 0;
    }});
    targets = tag(roomScene);
  } else {
    photobooth.close();
    walker.dispose();
    walker.avatar.removeFromParent();
    walker = islandWalker;
    targets = islandTargets;
  }
  targetOf = new Map(targets.map(target=>[target.object,target]));
  $('.help-text').lastChild.textContent = inside ? 'Berdiri di tanda · klik kamera untuk foto · pintu untuk keluar' : islandHint;
  host.setAttribute('aria-label',inside ? 'Photobooth. Klik lantai atau gunakan WASD dan panah untuk berjalan. Klik pintu untuk keluar.' : islandLabel);
  for(const control of all('.camera-tools > :not(#fullscreen),.gesture')) control.hidden = inside;
  buildDots(); apply(); size();
  if(!settingsDialog.open) host.focus({preventScroll:true});
}
function adopt(value) {
  validateConfig(value);
  if(value.settings.time === 'day') value.settings.time = 'dusk';
  const nextScene = loader.parse(value.scene);
  const nextObjects = Object.fromEntries(requiredObjects.map(name=>[name,nextScene.getObjectByName(name)]));
  const nextMaterials = new Map();
  nextScene.traverse(object => {if(object.material) for(const m of Array.isArray(object.material)?object.material:[object.material]) nextMaterials.set(m.name,m);});
  if(!requiredObjects.every(name=>nextObjects[name]) || !requiredMaterials.every(name=>nextMaterials.has(name))) {disposeScene(nextScene);throw new Error('Scene tidak dapat dimuat lengkap.');}
  const movement = value.movement ?? structuredClone(defaults.movement);
  for(const [name,visible] of Object.entries(value.settings.decor)) nextObjects[name].visible = visible;
  let nextWalker, nextWind, nextWater;
  try {
    nextWalker = new AvatarWalker({scene:nextScene,avatar:nextObjects.avatar,settings:movement,onStop:save,onReject:notice});
    if(value.effects) {
      nextWind = new WindMotion(nextScene,value.effects.wind);
      nextWater = new WaterMotion(nextScene,value.effects.water);
    }
  } catch(error) {nextWalker?.dispose();nextWater?.dispose();disposeScene(nextScene);throw error;}
  door.leave();
  closeMenu(false);
  walker?.dispose();waterMotion?.dispose();disposeScene(scene);
  scene = nextScene; config = value; config.movement = movement; objects = nextObjects; materials = nextMaterials; walker = nextWalker;
  windMotion = nextWind; waterMotion = nextWater; motionTime = 0;
  islandWalker = walker;
  // Imported islands cannot offer camera actions or substitute the local exit.
  islandTargets = targets = tag(scene).filter(t => t.type !== 'booth' && (t.type !== 'door' || t.object.name === 'cabin-door'));
  targetOf = new Map(targets.map(target=>[target.object,target])); controllers = new Map();
  for(const target of targets) for(const id of actionsFor(target.type,true)) {
    const controller = plugins[id]?.attach?.(ctx,target);
    if(controller) controllers.set(`${target.id}/${id}`,controller);
  }
  animated = [];
  scene.traverse(object=>{if(object.userData.motion) animated.push({object,y:object.position.y,phase:object.userData.phase ?? 0,type:object.userData.motion});});
  buildDots();
  if(reducedMotion.matches) config.settings.motion = false;
  apply(); size();
  multiplayer?.islandReady();
}
// Shared context for action plugins.
const photobooth = createPhotobooth({renderer,notice,redraw:()=>{needsRender=shadowsDirty=true;}});
const ctx = {
  rules,
  door, photobooth,
  inside: () => door.inside,
  roomScene: () => roomScene,
  online: () => multiplayer.online(),
  grant: id => door.grant(id),
  cancelDoor: () => door.leave(),
  approach: target => standNear(target.object,islandWalker),
  get walker() {return walker;},
  controller: (target,action) => controllers.get(`${target.id}/${action}`),
  avatarPosition: () => walker.avatar.getWorldPosition(new THREE.Vector3()),
  notice, save: () => save(),
  redraw() {needsRender = shadowsDirty = true;},
  targets: () => islandTargets,
  targetById: id => islandTargets.find(target => target.id === id) ?? null,
  taken: target => multiplayer?.taken(target) ?? false,
};
const isSelf = target => target.object === walker.avatar;
/** Actions a target offers: in the registry, with a plugin, and its controller attached when the plugin needs one. */
const offers = target => actionsFor(target.type,isSelf(target)).filter(id => plugins[id] && (!plugins[id].attach || controllers.has(`${target.id}/${id}`)));
/** Whether an offered action can be used right now; otherwise the plugin's reason, such as someone else on the swing. */
const blocked = (target,id) => plugins[id].available?.(ctx,target) === false ? (plugins[id].unavailable?.(ctx,target) ?? 'tidak tersedia') : null;
// Small dots mark the other interactables that have actions; they are also their keyboard targets.
const dotBox = new THREE.Box3();
function buildDots() {
  for(const dot of dots) dot.button.remove();
  dots = [];
  activeScene().updateMatrixWorld(true);
  for(const target of targets) {
    if(isSelf(target) || !offers(target).length) continue;
    const button = document.createElement('button');
    button.className = 'object-dot'; button.hidden = true;
    button.setAttribute('aria-label',`${rules.interactables[target.type].label}: buka aksi`); button.setAttribute('aria-haspopup','menu'); button.setAttribute('aria-controls','action-list'); button.setAttribute('aria-expanded','false');
    button.addEventListener('click',()=>openMenu(target));
    // At the top corner rather than the middle, so a name label never covers it.
    dotBox.setFromObject(target.object);
    dots.push({target,object:target.object,button,anchor:new THREE.Vector3(dotBox.max.x,dotBox.max.y+.2,(dotBox.min.z+dotBox.max.z)/2),x:0,y:0});
  }
  characterName.after(...dots.map(dot=>dot.button));
}
function placeMenu(x,top,width,height,w,h) {
  // Beside the target so the character or object stays visible; below or above it on narrow screens.
  const mw=actionMenu.offsetWidth,mh=actionMenu.offsetHeight;
  let left=[x+width/2+12,x-width/2-12-mw].find(l=>l>=8&&l+mw<=w-8),menuTop=top;
  if(left===undefined) {left=x-mw/2;menuTop=top+height+12+mh<=h-8?top+height+12:top-40-mh;}
  actionMenu.style.left=`${THREE.MathUtils.clamp(left,8,Math.max(8,w-mw-8))}px`;
  actionMenu.style.top=`${THREE.MathUtils.clamp(menuTop,8,Math.max(8,h-mh-8))}px`;
}
function placeOverlays() {
  walker.avatar.getWorldPosition(worldPosition);
  const scale = walker.avatar.scale.y;
  projectedFoot.copy(worldPosition).project(camera);
  projectedTop.copy(worldPosition); projectedTop.y += 1.7*scale; projectedTop.project(camera);
  const w=host.clientWidth,h=host.clientHeight;
  const x=(projectedTop.x*.5+.5)*w, top=(-projectedTop.y*.5+.5)*h, bottom=(-projectedFoot.y*.5+.5)*h;
  const height=Math.max(44,bottom-top),width=Math.max(40,height*.56);
  characterTarget.style.left=`${x-width/2}px`; characterTarget.style.top=`${top}px`; characterTarget.style.width=`${width}px`; characterTarget.style.height=`${height}px`;
  characterName.style.left=`${x}px`; characterName.style.top=`${top-12}px`;
  const offscreen = x < 0 || x > w || bottom < 0 || top > h;
  characterTarget.hidden=offscreen; characterName.hidden=offscreen;
  for(const dot of dots) {
    projectedTop.copy(dot.anchor).project(camera);
    dot.x=(projectedTop.x*.5+.5)*w; dot.y=(-projectedTop.y*.5+.5)*h;
    dot.button.style.left=`${dot.x}px`; dot.button.style.top=`${dot.y}px`;
    dot.button.hidden=!effectiveVisible(dot.object)||dot.x<0||dot.x>w||dot.y<0||dot.y>h;
  }
  multiplayer?.place(camera,w,h);
  if(!actionMenu.hidden) {
    const dot=dots.find(d=>d.target===menuTarget);
    if(dot) placeMenu(dot.x,dot.y-16,32,32,w,h); else placeMenu(x,top,width,height,w,h);
  }
  const marker = $('#walk-target');
  marker.hidden = !walker.goal;
  if(walker.goal) {
    projectedFoot.copy(walker.goal);projectedFoot.y += .06;projectedFoot.project(camera);
    marker.style.left = `${(projectedFoot.x*.5+.5)*w}px`;marker.style.top = `${(-projectedFoot.y*.5+.5)*h}px`;
  }
}
function render() { const view=activeScene(); view.updateMatrixWorld(); renderer.shadowMap.needsUpdate = shadowsDirty; renderer.render(view,camera); placeOverlays(); needsRender = shadowsDirty = false; }
function sceneHit(event) {
  const rect=host.getBoundingClientRect();
  pointer.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);
  raycaster.setFromCamera(pointer,camera);
  return raycaster.intersectObjects(pickables,false)[0];
}
function interactableAt(event) {
  for(let node=sceneHit(event)?.object;node;node=node.parent) {
    const target=targetOf.get(node);
    if(target&&offers(target).length) return target;
  }
  return null;
}
let menuOpener=null;
const menuItems=()=>all('#action-menu [role^="menuitem"]').filter(item=>!item.closest('[hidden]'));
const svgNS='http://www.w3.org/2000/svg';
function icon(name,className) {
  const svg=document.createElementNS(svgNS,'svg'),use=document.createElementNS(svgNS,'use');
  use.setAttribute('href',`#i-${name}`);svg.append(use);if(className)svg.setAttribute('class',className);
  return svg;
}
// The menu is built from the registry each time it opens: one item per available action,
// and a radio submenu for actions with `values` (such as Pose).
function buildMenu(target) {
  const list=$('#action-list');list.replaceChildren();
  for(const id of offers(target)) {
    const action=rules.actions[id],plugin=plugins[id],reason=blocked(target,id),label=plugin.label?.(ctx,target) ?? action.label;
    const item=document.createElement(plugin.href?'a':'button');
    item.setAttribute('role','menuitem');item.dataset.action=id;item.id=`action-${id}`;
    if(plugin.href) item.href=plugin.href;
    const text=document.createElement('span');text.textContent=reason?`${label} · ${reason}`:label;
    if(reason) {item.setAttribute('aria-disabled','true');item.append(icon(action.icon),text);list.append(item);continue;}
    item.append(icon(action.icon),text);list.append(item);
    if(action.values) {
      const group=document.createElement('div');
      group.id=`${id}-options`;group.setAttribute('role','group');group.setAttribute('aria-label',`Pilih ${label.toLowerCase()}`);group.hidden=true;
      item.setAttribute('aria-haspopup','menu');item.setAttribute('aria-expanded','false');item.setAttribute('aria-controls',group.id);item.append(icon('chevron','chevron'));
      const sync=()=>{for(const option of group.children)option.setAttribute('aria-checked',String(option.dataset.value===plugin.value?.(ctx,target)));};
      for(const [value,valueLabel] of Object.entries(action.values)) {
        const option=document.createElement('button');
        option.setAttribute('role','menuitemradio');option.dataset.value=value;option.textContent=valueLabel;option.append(icon('check'));
        option.addEventListener('click',()=>{plugin.run(ctx,target,value);sync();});
        group.append(option);
      }
      item.addEventListener('click',()=>{
        group.hidden=!group.hidden;item.setAttribute('aria-expanded',String(!group.hidden));sync();placeOverlays();
        if(!group.hidden) group.querySelector('[aria-checked="true"]')?.focus();
      });
      list.append(group);
    } else if(!plugin.href) item.addEventListener('click',()=>{closeMenu();plugin.run(ctx,target);});
  }
}
function setExpanded(target) {
  characterTarget.setAttribute('aria-expanded',String(Boolean(target&&isSelf(target))));
  for(const dot of dots) dot.button.setAttribute('aria-expanded',String(target===dot.target));
}
function openMenu(target) {
  cancelPendingDoor();
  stopWalking();
  menuOpener=document.activeElement;menuTarget=target;
  $('#action-title').textContent=rules.interactables[target.type].label;
  buildMenu(target);
  actionMenu.hidden=false;setExpanded(target);placeOverlays();
  menuItems()[0]?.focus({preventScroll:true});
}
function closeMenu(restoreFocus=true) {
  if(actionMenu.hidden) return;
  actionMenu.hidden=true;menuTarget=null;setExpanded(null);
  if(restoreFocus) menuOpener?.focus({preventScroll:true});
}
characterTarget.addEventListener('click',()=>{if(actionMenu.hidden)openMenu(targetOf.get(walker.avatar));else closeMenu();});
actionMenu.addEventListener('keydown',event=>{
  const items=menuItems(),i=items.indexOf(document.activeElement);
  if(event.key==='Tab') {setTimeout(()=>closeMenu(false));return;}
  const next={ArrowDown:items[(i+1)%items.length],ArrowUp:items.at(i-1),Home:items[0],End:items.at(-1)}[event.key];
  if(!next) return;
  event.preventDefault();next.focus();
});
document.addEventListener('pointerdown',event=>{if(!actionMenu.hidden&&!actionMenu.contains(event.target))closeMenu(false);});
const gesture = new CameraGesture();
let dismissing = false;
function cancelPendingDoor() {if(!door.inside) door.leave();}
host.addEventListener('pointerdown',event=>{
  if(event.button!==0 || !scene) return;
  cancelPendingDoor();
  host.focus({preventScroll:true});
  if(!gesture.pointers.size) dismissing = !actionMenu.hidden || navToggle.getAttribute('aria-expanded') === 'true';
  gesture.start(event,config.camera);
  host.setPointerCapture(event.pointerId);
});
host.addEventListener('pointermove',event=>{
  if(!scene) return;
  if(gesture.pointers.has(event.pointerId)) {
    if(gesture.move(event,config.camera,!door.inside)) size();
  } else if(event.pointerType === 'mouse' && !gesture.pointers.size) {
    const target=interactableAt(event);host.style.cursor=target?'pointer':'grab';characterName.dataset.hover=String(Boolean(target&&isSelf(target)));
  }
});
host.addEventListener('pointerleave',()=>{characterName.dataset.hover='false';});
host.addEventListener('pointerup',event=>{
  const result = gesture.end(event.pointerId,config.camera);
  if(result === 'change') save();
  else if(result === 'tap' && !dismissing) {
    const target=interactableAt(event);
    if(target) openMenu(target);
    else {const hit=sceneHit(event);if(hit&&walker.goTo(hit.point)){clearTimeout(noticeTimer);$('#notice').hidden=true;}needsRender=true;}
  }
});
for(const name of ['pointercancel','lostpointercapture']) host.addEventListener(name,event=>{
  if(gesture.end(event.pointerId,config.camera,true) === 'change') save();
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&navToggle.getAttribute('aria-expanded')==='true') {
    event.preventDefault();navToggle.setAttribute('aria-expanded','false');navToggle.focus();return;
  }
  if(event.key==='Escape'&&!actionMenu.hidden) {event.preventDefault();closeMenu();return;}
  if(!walker || $('dialog[open]') || event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input,textarea,select,[contenteditable="true"],#action-menu')) return;
  if(walker.hold(event.code,true)){cancelPendingDoor();event.preventDefault();}
});
document.addEventListener('keyup',event=>{if(walker?.hold(event.code,false))event.preventDefault();});
function stopWalking(){
  if(gesture.changed) save();
  gesture.reset();
  walker?.stop();needsRender=shadowsDirty=true;
}
window.addEventListener('blur',stopWalking);
window.addEventListener('pagehide',()=>{stopWalking();photobooth.close();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopWalking();});
function zoomBy(delta,commit=true) {config.camera.zoom=clampZoom(config.camera.zoom+delta);size();if(commit)save();}
host.addEventListener('wheel',event=>{if(!config||door.inside)return;event.preventDefault();zoomBy(event.deltaY>0?-.05:.05,false);clearTimeout(wheelTimer);wheelTimer=setTimeout(save,200);},{passive:false});
$('#turn').onclick=()=>{config.camera.azimuth+=Math.PI/4;size();save();};
$('#zoom-in').onclick=()=>zoomBy(.1);$('#zoom-out').onclick=()=>zoomBy(-.1);
$('#home-view').onclick=()=>{config.camera=structuredClone(defaults.camera);size();save();};
$('#fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $('#lounge').requestFullscreen();}catch{notice('Layar penuh tidak tersedia di browser ini.');}};
$('#open-settings').onclick=()=>{stopWalking();if(multiplayer?.visiting())selectTab($('#tab-friends'));settingsDialog.showModal();};
$('#tab-friends').addEventListener('click',()=>multiplayer&&friends.refresh());
$('#close-settings').onclick=()=>settingsDialog.close();
settingsDialog.addEventListener('close',()=>$('#open-settings').focus());
settingsDialog.addEventListener('click',event=>{if(event.target===settingsDialog){const rect=settingsDialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)settingsDialog.close();}});
const tabs=all('[role="tab"]');
function selectTab(tab){for(const t of tabs){const active=t===tab;t.setAttribute('aria-selected',String(active));t.tabIndex=active?0:-1;$('#'+t.getAttribute('aria-controls')).hidden=!active;}}
for(const tab of tabs){tab.onclick=()=>selectTab(tab);tab.onkeydown=event=>{let i=tabs.indexOf(tab);if(event.key==='ArrowRight')i=(i+1)%tabs.length;else if(event.key==='ArrowLeft')i=(i+tabs.length-1)%tabs.length;else if(event.key==='Home')i=0;else if(event.key==='End')i=tabs.length-1;else return;event.preventDefault();selectTab(tabs[i]);tabs[i].focus();};}
for(const key of ['time','biome','gender','outfit','skin','hair','pants'])for(const button of all(`button[data-${key}]`))button.onclick=()=>{
  if(['time','biome'].includes(key))config.settings[key]=button.dataset[key];else config.settings.avatar[key]=button.dataset[key];
  apply();save();multiplayer?.islandChanged();
};
for(const key of ['cabin','water','flowers','lights','hat','motion'])$('#'+key).onchange=event=>{
  if(key==='hat')config.settings.avatar.hat=event.target.checked;else if(key==='motion')config.settings.motion=event.target.checked;else config.settings.decor[key]=event.target.checked;
  if(key==='cabin'&&!event.target.checked) door.leave();
  apply();if(['cabin','water','lights'].includes(key))islandWalker.rebuild();save();multiplayer?.islandChanged();
};
$('#reset').onclick=()=>{adopt(structuredClone(defaults));save();multiplayer?.islandChanged();notice('Pulau kembali ke konfigurasi awal.');};
$('#update-island').onclick=()=>{
  const next=structuredClone(defaults);
  next.settings=structuredClone(config.settings);
  adopt(next);save();multiplayer?.islandChanged();notice('Layout baru diterapkan. Pilihan karakter dan suasana tetap.');
};
$('#export-json').onclick=()=>{
  const json=save(),url=URL.createObjectURL(new Blob([json],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='lounge.config.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);$('#import-result').textContent='JSON lengkap diunduh. File ini bisa dimuat kembali lewat Muat file JSON.';
};
$('#import-json').onclick=()=>$('#json-file').click();
$('#json-file').onchange=async event=>{
  const file=event.target.files[0];if(!file)return;
  try {
    if(file.size>4*1024*1024)throw new Error('File JSON maksimal 4 MB.');
    const value=JSON.parse(await file.text());adopt(value);save();multiplayer?.islandChanged();
    $('#import-result').textContent='Konfigurasi dimuat. Scene, karakter, dan kamera mengikuti file JSON.';
    notice('Konfigurasi JSON berhasil dimuat.');
  } catch(error) {$('#import-result').textContent=`Tidak dapat memuat: ${error.message.replace(/\.$/,'')}. Konfigurasi sebelumnya tetap digunakan.`;}
  finally {event.target.value='';}
};
reducedMotion.addEventListener('change',()=>{if(!config)return;if(reducedMotion.matches)config.settings.motion=false;apply();save();});
new ResizeObserver(size).observe(host);
let previous=0;
function animate(time) {
  requestAnimationFrame(animate);
  if(!scene||document.hidden||time-previous<33)return;
  const elapsed=Math.min((time-previous)*.001,.25),dt=Math.min(elapsed,.05);previous=time;
  const motion=!door.inside&&config.settings.motion&&!reducedMotion.matches;
  if(motion) for(const controller of controllers.values()) controller.step?.(elapsed); // before the walker, so a rider follows this frame's seat
  if(walker.update(dt,door.inside?0:config.camera.azimuth,reducedMotion.matches))needsRender=shadowsDirty=true;
  if(multiplayer?.step(dt))needsRender=shadowsDirty=true;
  if(motion) {
    motionTime += elapsed;
    windMotion?.step(elapsed); waterMotion?.step(elapsed);
    for(const entry of animated){if(entry.type==='firefly')entry.object.position.y=entry.y+Math.sin(motionTime*.45+entry.phase)*.13;else if(entry.type==='mist')entry.object.position.y=entry.y+Math.sin(motionTime*1.3+entry.phase)*.045;}
    needsRender=true;
    if(++shadowTick%5===0) shadowsDirty=true; // swaying canopy shadows at ~6 Hz
  }
  if(needsRender)render();
}
// Multiplayer: the coordinator sees the scene only through this interface.
const chat=createChat({button:$('#open-chat'),panel:$('#chat'),log:$('#chat-log'),form:$('#chat-form'),input:$('#chat-input'),badge:$('#chat-count'),close:$('#close-chat')});
const friends=createFriends($('#panel-friends'));
const multiplayerHost={
  ctx,overlay:$('#lounge'),notice,
  scene:()=>scene,avatar:()=>walker.avatar,walker:()=>walker,
  look:()=>structuredClone(config.settings.avatar),
  snapshotJson:()=>snapshot(),
  redraw:()=>{needsRender=shadowsDirty=true;},
  visit(value,owner) {
    // Keep your own island aside; on the friend's island you keep your own look and motion preference.
    homeConfig??=JSON.parse(save());
    validateConfig(value);
    value.settings.avatar=structuredClone(homeConfig.settings.avatar);value.settings.motion=homeConfig.settings.motion;
    adopt(value);
    document.body.dataset.visiting=owner;$('#world-name').textContent=`Pulau @${owner}`;$('.private-label').textContent='Berkunjung';$('#island-update').hidden=true;
  },
  home() {
    const own=homeConfig;homeConfig=null;delete document.body.dataset.visiting;$('.private-label').textContent='Personal island';
    if(own)adopt(own);
    save();
  },
};
async function start() {
try {
  const response=await fetch(new URL('./lounge.config.json',import.meta.url));if(!response.ok)throw new Error(`Konfigurasi tidak tersedia (${response.status}).`);
  defaults=validateConfig(await response.json());
  let initial=structuredClone(defaults);
  try{const saved=localStorage.getItem(storageKey);if(saved)initial=validateConfig(JSON.parse(saved));}catch{notice('JSON tersimpan tidak dapat dibaca; konfigurasi awal ditampilkan.');}
  adopt(initial);save();render();
  $('#scene-status').hidden=true;host.dataset.ready='true';requestAnimationFrame(animate);
  multiplayer=createMultiplayer(multiplayerHost,{friends,chat});multiplayer.islandReady();void multiplayer.start();
  if(!$('#island-update').hidden)notice('Layout pulau baru tersedia. Buka Pengaturan → Gunakan layout terbaru.');
} catch(error) {
  $('#scene-status').replaceChildren();const text=document.createElement('span');text.textContent=`Pulau belum dapat ditampilkan: ${error.message}`;$('#scene-status').append(text);
  const retry=document.createElement('button');retry.textContent='Muat ulang';retry.className='secondary';retry.onclick=()=>location.reload();$('#scene-status').append(retry);
  console.error(error);
}

}
void start();
