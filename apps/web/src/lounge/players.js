import * as THREE from 'three';
import {prepareRig} from './walking.js';

const SMOOTH = 12; // per second: how quickly a remote avatar closes the gap to its latest reported position

/** Another player's avatar: a clone of the island avatar with its own materials, rig, look and name label. */
export class Puppet {
  constructor(template,player,parent) {
    this.object = template.clone(true);
    this.object.name = 'remote-avatar'; this.object.userData = {remote: player.id};
    const materials = new Map();
    this.object.traverse(node => {
      if(!node.isMesh) return;
      if(node.material.name === 'character-ring') node.visible = false; // the ring marks only your own avatar
      if(!materials.has(node.material)) materials.set(node.material,node.material.clone());
      node.material = materials.get(node.material);
    });
    this.materials = [...materials.values()];
    this.joints = prepareRig(this.object);
    this.hip = this.joints['leg-left'].position.y;
    // Plugins shape a remote avatar: `layers` adjust joints while standing (pose); `seated` places it on an occupied object.
    this.target = new THREE.Vector3(); this.yaw = 0; this.moving = false; this.phase = 0; this.layers = new Map(); this.seated = null;
    this.label = document.createElement('div');
    this.label.className = 'player-name'; this.label.setAttribute('aria-hidden','true');
    this.label.textContent = player.username;
    this.look(player.look);
    this.indoors = false;
    this.resetPresence();
    if(player.presence) this.presence(player.presence);
    parent.add(this.object);
  }
  look(look = {}) {
    for(const material of this.materials) {
      if(material.name === 'outfit' && /^#[0-9a-f]{6}$/i.test(look.outfit ?? '')) material.color.set(look.outfit);
      if(material.name === 'skin' && /^#[0-9a-f]{6}$/i.test(look.skin ?? '')) material.color.set(look.skin);
      // Optional since the wider wardrobe; older players keep the original hair and pants colours.
      if((material.name === 'hair' || material.name === 'pants') && /^#[0-9a-f]{6}$/i.test(look[material.name] ?? '')) material.color.set(look[material.name]);
    }
    for(const gender of ['male','female']) for(const part of ['body','hair']) {
      const node = this.object.getObjectByName(`${part}-${gender}`);
      if(node) node.visible = (look.gender ?? 'male') === gender;
    }
    const hat = this.object.getObjectByName('hat');
    if(hat) hat.visible = look.hat !== false;
  }
  resetPresence() {
    this.positioned = false;
    this.object.visible = false;
    this.label.hidden = true;
  }
  presence({p,yaw,moving}) {
    if(!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) return;
    this.target.fromArray(p); this.yaw = Number.isFinite(yaw) ? yaw : this.yaw; this.moving = Boolean(moving);
    this.positioned = true;
  }
  rest() {for(const joint of Object.values(this.joints)) joint.rotation.set(0,0,0);}
  /** Moves toward the latest report; returns true while anything visibly changed. */
  step(dt,indoors,goal) {
    const object = this.object;
    if(!this.positioned || this.indoors !== indoors) {
      if(!object.visible) return false;
      object.visible = false;
      this.label.hidden = true;
      return true;
    }
    const snap = !object.visible;
    object.visible = true;
    this.rest();
    if(this.seated) {
      // Seat transform comes from the occupied object's controller (for example the swing seat).
      this.seated(object,this.joints,this.hip);
      return true;
    }
    object.parent.worldToLocal(goal.copy(this.target));
    const amount = Math.min(1,dt*SMOOTH);
    const travelled = snap ? 0 : object.position.distanceTo(goal)*amount;
    if(snap) {object.position.copy(goal); object.rotation.set(0,this.yaw,0);}
    else {
      object.position.lerp(goal,amount);
      object.rotation.set(0,object.rotation.y+Math.atan2(Math.sin(this.yaw-object.rotation.y),Math.cos(this.yaw-object.rotation.y))*amount,0);
    }
    if(this.moving || travelled > .002) {
      this.phase += travelled*Math.PI*2/1.25;
      const swing = Math.sin(this.phase)*.48;
      this.joints['leg-left'].rotation.x = swing; this.joints['leg-right'].rotation.x = -swing;
      this.joints['arm-left'].rotation.x = -swing*.7; this.joints['arm-right'].rotation.x = swing*.7;
    } else {
      for(const layer of this.layers.values()) layer(this.joints,dt);
      // An animated layer (such as dance) needs a new frame even while the avatar stands still.
      if([...this.layers.values()].some(layer => layer.animated)) return true;
    }
    return snap || travelled > .0005 || this.moving;
  }
  dispose() {
    this.object.removeFromParent(); this.label.remove();
    for(const material of this.materials) material.dispose();
  }
}

/** All remote avatars on the current island. They live in one group that snapshots leave out. */
export class Players {
  constructor(scene,template,overlay) {
    this.group = new THREE.Group(); this.group.name = 'remote-players';
    scene.add(this.group);
    this.template = template; this.overlay = overlay; this.list = new Map();
    this.goal = new THREE.Vector3(); this.projected = new THREE.Vector3();
  }
  add(player) {
    this.remove(player.id);
    const puppet = new Puppet(this.template,player,this.group);
    this.overlay.append(puppet.label); this.list.set(player.id,puppet);
    return puppet;
  }
  get(id) {return this.list.get(id);}
  remove(id) {this.list.get(id)?.dispose(); this.list.delete(id);}
  clear() {for(const id of [...this.list.keys()]) this.remove(id);}
  step(dt,indoors) {
    let changed = false;
    for(const puppet of this.list.values()) changed = puppet.step(dt,indoors,this.goal) || changed;
    return changed;
  }
  /** Name labels above each remote avatar, in viewport pixels. */
  place(camera,width,height) {
    for(const puppet of this.list.values()) {
      if(!puppet.object.visible) continue;
      puppet.object.getWorldPosition(this.projected); this.projected.y += 1.7*puppet.object.scale.y; this.projected.project(camera);
      const x = (this.projected.x*.5+.5)*width, y = (-this.projected.y*.5+.5)*height;
      puppet.label.style.left = `${x}px`; puppet.label.style.top = `${y-12}px`;
      puppet.label.hidden = x < 0 || x > width || y < 0 || y > height;
    }
  }
  dispose() {this.clear(); this.group.removeFromParent();}
}
