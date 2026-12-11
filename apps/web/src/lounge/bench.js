import * as THREE from 'three';

const STAND = .55, REACH = 2, FRONT = .04;

/** A two-seat bench: seats left and right on the seat slats, facing away from the backrest. Has no motion of its own. */
export class Bench {
  /** The controller for one bench object, or null when its seat slats are not recognised (for example a custom imported scene). */
  static from(object) {
    const slats = object.children.filter(child=>child.isMesh&&child.geometry?.type==='BoxGeometry'&&child.scale.x>.5);
    if(slats.length < 2) return null;
    const boxes = slats.map(slat=>{slat.geometry.computeBoundingBox(); return slat.geometry.boundingBox.clone().applyMatrix4(slat.matrix);});
    const low = Math.min(...boxes.map(box=>box.min.y));
    const seat = new THREE.Box3(), back = new THREE.Box3();
    for(const box of boxes) (box.min.y - low < .05 ? seat : back).union(box);
    if(seat.isEmpty() || back.isEmpty()) return null;
    return new Bench(object,seat,back);
  }
  constructor(object,seat,back) {
    this.object = object;
    this.face = seat.getCenter(new THREE.Vector3()).z >= back.getCenter(new THREE.Vector3()).z ? 1 : -1;
    const quarter = (seat.max.x - seat.min.x)/4, x = (seat.max.x + seat.min.x)/2;
    // Hips a little in front of the seat's middle line, so sitters lean on the backrest side.
    this.seats = [x - quarter,x + quarter].map(sx=>new THREE.Vector3(sx,seat.max.y,(seat.max.z + seat.min.z)/2 + this.face*FRONT));
    this.rider = false; this.localSeat = null; this.amplitude = 0;
    this.claims = new Map();
    this.matrix = new THREE.Matrix4(); this.offset = new THREE.Matrix4(); this.quaternion = new THREE.Quaternion(); this.turn = new THREE.Quaternion();
    this.point = new THREE.Vector3(); this.scaleOut = new THREE.Vector3();
  }
  step() { return false; }
  /** Seat indexes nobody else is on: not claimed by a remote sitter and not your own. */
  free() {
    // A sitter who left the island was disposed without standing up: their avatar is no longer in the scene.
    for(const key of this.claims.keys()) if(key.object && !key.object.parent) this.claims.delete(key);
    const used = new Set(this.claims.values());
    if(this.rider && this.localSeat !== null) used.add(this.localSeat);
    return this.seats.map((_,index)=>index).filter(index=>!used.has(index));
  }
  /** Nearest walkable point in front of one of `seats`, searching outward; side is the seat index. */
  approach(walkable,from,seats = this.free()) {
    let best = null;
    for(const index of seats) {
      const seat = this.seats[index];
      for(let distance=STAND;distance<=REACH;distance+=.1) {
        const point = this.object.localToWorld(new THREE.Vector3(seat.x,0,seat.z + this.face*distance));
        if(!walkable(point)) continue;
        const far = point.distanceToSquared(from);
        if(!best || far < best.far) best = {side:index,point,far};
        break;
      }
    }
    return best;
  }
  /** Seats a sitter (avatar object and its rig, hips at `hip`) on seat `index`: facing forward, thighs level, arms resting. */
  seat(object,joints,hip,index) {
    const seat = this.seats[index] ?? this.seats[0];
    this.object.updateWorldMatrix(true,false);
    this.point.copy(seat).applyMatrix4(this.object.matrixWorld);
    this.object.getWorldQuaternion(this.quaternion).multiply(this.turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP,this.face > 0 ? 0 : Math.PI));
    // The bench's own scale is left out: a sitter keeps their size on a scaled bench.
    this.matrix.compose(this.point,this.quaternion,object.scale).multiply(this.offset.makeTranslation(0,-hip,0));
    this.matrix.premultiply(this.offset.copy(object.parent.matrixWorld).invert()).decompose(object.position,object.quaternion,this.scaleOut);
    joints['leg-left'].rotation.x = joints['leg-right'].rotation.x = -1.45;
    joints['arm-left'].rotation.x = joints['arm-right'].rotation.x = -.35;
  }
  /** Which seat a sitter at `point` is on: the nearer one. */
  sideOf(point) {
    const local = this.object.worldToLocal(point.clone());
    return Math.abs(local.x - this.seats[0].x) <= Math.abs(local.x - this.seats[1].x) ? 0 : 1;
  }
  /** Gives a remote sitter a seat: theirs if already given, else the free seat nearest to where they are. */
  claim(key,point) {
    if(this.claims.has(key)) return this.claims.get(key);
    const free = this.free(), near = this.sideOf(point);
    const index = free.includes(near) ? near : free[0] ?? near;
    this.claims.set(key,index); return index;
  }
  release(key) { this.claims.delete(key); }
}
