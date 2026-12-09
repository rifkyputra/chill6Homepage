import * as THREE from 'three';

const AMPLITUDE = .38, GRAVITY = 9.81, STAND = .9, REACH = 2.5;

/** The swing seat and ropes hang from a pivot on the top bar and swing like a pendulum while ridden. Transient: restore() before snapshots. */
export class Swing {
  static find(scene) {
    const object = scene.getObjectByName('swing');
    return object ? Swing.from(object) : null;
  }
  /** The controller for one swing object, or null when its parts are not recognised (for example a custom imported scene). */
  static from(object) {
    let pivot = object.getObjectByName('swing-seat');
    if(!pivot) {
      const parts = object.children.filter(child=>child.isMesh&&(child.material.name==='rope'||child.geometry.type==='BoxGeometry'));
      const bar = object.children.find(child=>child.isMesh&&child.material.name==='wood'&&child.geometry.type==='CylinderGeometry');
      if(!bar || parts.length !== 3) return null;
      pivot = new THREE.Group(); pivot.name = 'swing-seat'; pivot.position.set(bar.position.x,bar.position.y,bar.position.z);
      object.add(pivot); object.updateWorldMatrix(true,true);
      for(const part of parts) pivot.attach(part);
    }
    const seat = pivot.children.find(child=>child.geometry?.type==='BoxGeometry');
    return seat ? new Swing(object,pivot,seat) : null;
  }
  constructor(object,pivot,seat) {
    this.object = object; this.pivot = pivot; pivot.rotation.set(0,0,0);
    seat.geometry.computeBoundingBox();
    this.seatTop = seat.geometry.boundingBox.clone().applyMatrix4(seat.matrix).max.y;
    this.omega = Math.sqrt(GRAVITY/Math.max(.2,Math.abs(this.seatTop)));
    this.rider = false; this.amplitude = 0; this.phase = 0; this.angle = 0;
    this.offset = new THREE.Matrix4(); this.matrix = new THREE.Matrix4(); this.scaleOut = new THREE.Vector3();
  }
  /** Eases toward a steady swing while ridden and settles back to rest without a rider. */
  step(dt) {
    this.amplitude += ((this.rider?AMPLITUDE:0)-this.amplitude)*Math.min(1,dt*(this.rider?.45:.8));
    if(!this.rider && this.amplitude < .002) this.amplitude = 0;
    this.phase = (this.phase+this.omega*dt)%(Math.PI*2);
    this.angle = this.amplitude*Math.sin(this.phase);
    this.apply();
    return this.amplitude > 0;
  }
  apply() { this.pivot.rotation.x = this.angle; }
  restore() { this.pivot.rotation.x = 0; }
  reset() { this.amplitude = 0; this.angle = 0; this.phase = 0; this.restore(); }
  /** Nearest walkable point around the swing, searching outward in 12 directions; side (1 or -1) is the way the rider faces. */
  approach(walkable,from) {
    let best = null;
    for(let i=0;i<12;i++) {
      const x = Math.sin(i*Math.PI/6), z = Math.cos(i*Math.PI/6);
      for(let distance=STAND;distance<=REACH;distance+=.1) {
        const point = this.object.localToWorld(new THREE.Vector3(x*distance,0,z*distance));
        if(!walkable(point)) continue;
        const far = point.distanceToSquared(from);
        if(!best || far < best.far) best = {side:z < -.01 ? -1 : 1,point,far};
        break;
      }
    }
    return best;
  }
  /** Places a rider (avatar object and its rig, hips at `hip`) on the seat facing out on `side`: legs forward, hands on the ropes. */
  seat(object,joints,hip,side) {
    this.seatMatrix(side,this.matrix).multiply(this.offset.makeScale(object.scale.x,object.scale.y,object.scale.z)).multiply(this.offset.makeTranslation(0,-hip,0));
    this.matrix.premultiply(this.offset.copy(object.parent.matrixWorld).invert()).decompose(object.position,object.quaternion,this.scaleOut);
    joints['leg-left'].rotation.x = joints['leg-right'].rotation.x = -1.45;
    joints['arm-left'].rotation.x = joints['arm-right'].rotation.x = -2.7;
  }
  /** Which side (1 or -1) a rider standing at `point` faces once seated. */
  sideOf(point) { return this.object.worldToLocal(point.clone()).z < 0 ? -1 : 1; }
  /** World matrix of the seat's top surface, facing out on `side`; the rider's hips go at its origin. */
  seatMatrix(side,target) {
    this.pivot.updateMatrix(); this.object.updateWorldMatrix(true,false);
    target.copy(this.object.matrixWorld).multiply(this.pivot.matrix);
    target.multiply(this.offset.makeTranslation(0,this.seatTop,0));
    return target.multiply(this.offset.makeRotationY(side > 0 ? 0 : Math.PI));
  }
}
