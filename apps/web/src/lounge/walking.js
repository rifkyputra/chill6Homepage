import * as THREE from 'three';

const KEY_AXES = {KeyW:[0,-1],ArrowUp:[0,-1],KeyS:[0,1],ArrowDown:[0,1],KeyA:[-1,0],ArrowLeft:[-1,0],KeyD:[1,0],ArrowRight:[1,0]};
const visible = object => {for(let node=object;node;node=node.parent)if(!node.visible)return false;return true;};
const parentNamed = (object,name) => {for(let node=object;node;node=node.parent)if(node.name===name)return true;return false;};
// Arm pivots hang from the shoulders: +z lifts the right arm outward, -z the left.
export const POSES = new Map([
  ['stand',{}],
  ['wave',{'arm-right':2.4}],
  ['open',{'arm-left':-1.4,'arm-right':1.4}],
]);

function prepareRig(avatar) {
  const joints = {};
  for(const [side,sign] of [['left',-1],['right',1]])for(const limb of ['leg','arm']) {
    const name=`walk-${limb}-${side}`;
    let pivot=avatar.getObjectByName(name);
    if(!pivot) {
      const parts=avatar.children.filter(object=>object.isMesh&&Math.sign(object.position.x)===sign&&(limb==='leg'
        ? ['pants','shoes'].includes(object.material.name)
        : object.material.name==='outfit'||(object.material.name==='skin'&&object.position.y<.6)));
      pivot=new THREE.Group();pivot.name=name;pivot.position.set(sign*(limb==='leg'?.145:.25),limb==='leg'?.51:.86,0);
      avatar.add(pivot);avatar.updateWorldMatrix(true,true);
      for(const part of parts)pivot.attach(part);
    }
    pivot.rotation.set(0,0,0);joints[`${limb}-${side}`]=pivot;
  }
  return joints;
}

export class AvatarWalker {
  constructor({scene,avatar,settings,onStop,onReject}) {
    this.scene=scene;this.avatar=avatar;this.settings=settings;this.onStop=onStop;this.onReject=onReject;
    this.joints=prepareRig(avatar);this.keys=new Set();this.route=[];this.moving=false;this.phase=0;this.pose='stand';
    this.baseY=avatar.position.y;this.surfaces=[];this.obstacles=[];this.water=[];this.bridges=[];
    this.ray=new THREE.Raycaster();this.ray.ray.direction.set(0,-1,0);
    this.position=new THREE.Vector3();this.candidate=new THREE.Vector3();this.local=new THREE.Vector3();
    this.box=new THREE.Box3();this.goal=null;this.rebuild();
  }
  restPose() {
    for(const joint of Object.values(this.joints))joint.rotation.set(0,0,0);
    this.avatar.position.y=this.baseY;
  }
  // The chosen pose is transient: snapshots use restPose, and it lasts until the avatar walks.
  applyPose() {
    this.restPose();
    for(const [joint,z] of Object.entries(POSES.get(this.pose)))this.joints[joint].rotation.z=z;
  }
  setPose(name) {
    if(!POSES.has(name))throw new Error(`Pose tidak dikenal: ${name}`);
    this.pose=name;this.applyPose();
  }
  stop(save=true) {
    const changed=this.moving;
    this.keys.clear();this.route=[];this.goal=null;this.moving=false;this.applyPose();
    if(changed&&save)this.onStop();
  }
  dispose() {this.stop(false);}
  hold(code,pressed) {
    if(!KEY_AXES[code])return false;
    if(pressed){this.keys.add(code);this.route=[];this.goal=null;}
    else {this.keys.delete(code);if(!this.keys.size)this.stop();}
    return true;
  }
  rebuild() {
    this.stop(false);this.scene.updateMatrixWorld(true);
    this.surfaces=[];this.obstacles=[];this.water=[];this.bridges=[];
    const radius=this.settings.radius;
    const ground=this.scene.getObjectByName('terrain-grass');
    this.boundary=ground;
    this.bounds=new THREE.Box3().setFromObject(ground);
    const addObstacle=object=>{
      if(!visible(object))return;
      const bounds=new THREE.Box3().setFromObject(object).expandByScalar(radius);
      this.obstacles.push(bounds);
    };
    this.scene.traverse(object=>{
      if(!visible(object))return;
      if(object.isMesh) {
        const material=object.material.name;
        if((object.parent?.name==='island'&&['grass','grass-light','grass-dark'].includes(material))||parentNamed(object,'terrain-grass')||parentNamed(object,'paths')||(parentNamed(object,'cabin')&&material==='path')) {
          object.geometry.computeBoundingBox();
          this.surfaces.push(object);
        }
        if(parentNamed(object,'cabin')&&material==='wall')addObstacle(object);
        if(object.name==='pond-surface'||object.name==='stream')this.water.push(object);
        if(object.parent?.name==='shrubs'||object.parent?.name==='garden-rocks')addObstacle(object);
      }
      if(object.name==='tree') {
        const trunk=object.children.find(child=>child.material?.name==='trunk');if(trunk)addObstacle(trunk);
      }
      if(['bench','swing','garden-lamp'].includes(object.name))addObstacle(object);
      if(object.name==='bridge') {
        const deck=new THREE.Box3();
        for(const plank of object.children.filter(child=>child.material?.name==='wood'&&child.geometry?.type==='BoxGeometry')) {
          plank.geometry.computeBoundingBox();const b=plank.geometry.boundingBox.clone().applyMatrix4(plank.matrix);deck.union(b);
          this.surfaces.push(plank);
        }
        this.bridges.push({object,inverse:object.matrixWorld.clone().invert(),bounds:deck});
      }
    });
    const cell=this.settings.gridSize;
    this.minX=this.bounds.min.x;this.minZ=this.bounds.min.z;
    this.cols=Math.ceil((this.bounds.max.x-this.minX)/cell)+1;
    this.rows=Math.ceil((this.bounds.max.z-this.minZ)/cell)+1;
    this.heights=new Float32Array(this.cols*this.rows);this.heights.fill(NaN);
    for(let row=0;row<this.rows;row++)for(let col=0;col<this.cols;col++) {
      this.heights[row*this.cols+col]=this.heightAt(this.minX+col*cell,this.minZ+row*cell);
    }
    this.avatar.getWorldPosition(this.position);
    let height=this.heightAt(this.position.x,this.position.z);
    if(!Number.isFinite(height)) {
      const index=this.nearest(this.position.x,this.position.z,Infinity);
      if(index<0)throw new Error('Pulau tidak memiliki permukaan yang dapat dijalani.');
      const point=this.point(index);this.position.copy(point);height=point.y;
    }
    this.position.y=height+this.settings.floorOffset;
    this.avatar.position.copy(this.avatar.parent.worldToLocal(this.position));this.baseY=this.avatar.position.y;
  }
  heightAt(x,z) {
    const radius=this.settings.radius;
    if(x<this.bounds.min.x+radius||x>this.bounds.max.x-radius||z<this.bounds.min.z+radius||z>this.bounds.max.z-radius)return NaN;
    for(const b of this.obstacles)if(x>b.min.x&&x<b.max.x&&z>b.min.z&&z<b.max.z)return NaN;
    // Four footprint probes prevent the body from crossing the actual irregular cliff edge.
    for(const [dx,dz] of [[radius,0],[-radius,0],[0,radius],[0,-radius]]) {
      this.ray.ray.origin.set(x+dx,10,z+dz);
      if(!this.ray.intersectObject(this.boundary,true).length)return NaN;
    }
    this.ray.ray.origin.set(x,10,z);
    const floor=this.ray.intersectObjects(this.surfaces,false).find(hit=>hit.face.normal.y>.45);
    if(!floor)return NaN;
    let height=floor.point.y,bridged=false;
    for(const bridge of this.bridges) {
      this.local.set(x,height,z).applyMatrix4(bridge.inverse);const b=bridge.bounds;
      if(this.local.x>=b.min.x&&this.local.x<=b.max.x&&this.local.z>=b.min.z+radius*.45&&this.local.z<=b.max.z-radius*.45) {
        this.local.y=b.max.y;this.local.applyMatrix4(bridge.object.matrixWorld);height=Math.max(height,this.local.y);bridged=true;
      }
    }
    if(!bridged&&this.ray.intersectObjects(this.water,false).some(hit=>hit.point.y>=height-.04))return NaN;
    return height;
  }
  point(index) {return new THREE.Vector3(this.minX+(index%this.cols)*this.settings.gridSize,this.heights[index],this.minZ+Math.floor(index/this.cols)*this.settings.gridSize);}
  nearest(x,z,limit=.55,connect=false) {
    let best=-1,distance=limit*limit;
    for(let i=0;i<this.heights.length;i++)if(Number.isFinite(this.heights[i])) {
      const dx=this.minX+(i%this.cols)*this.settings.gridSize-x,dz=this.minZ+Math.floor(i/this.cols)*this.settings.gridSize-z,d=dx*dx+dz*dz;
      if(d<distance&&(!connect||this.segmentClear(x,z,x+dx,z+dz))){distance=d;best=i;}
    }
    return best;
  }
  segmentClear(x,z,toX,toZ) {
    let previous=this.heightAt(x,z);
    if(!Number.isFinite(previous))return false;
    const steps=Math.max(1,Math.ceil(Math.hypot(toX-x,toZ-z)/.05));
    for(let i=1;i<=steps;i++) {
      const height=this.heightAt(x+(toX-x)*i/steps,z+(toZ-z)*i/steps);
      if(!Number.isFinite(height)||Math.abs(height-previous)>this.settings.maxStep)return false;
      previous=height;
    }
    return true;
  }
  connected(a,b) {
    if(b<0||b>=this.heights.length||!Number.isFinite(this.heights[b])||Math.abs(this.heights[a]-this.heights[b])>this.settings.maxStep)return false;
    const from=this.point(a),to=this.point(b);
    return this.segmentClear(from.x,from.z,to.x,to.z);
  }
  goTo(point) {
    const height=this.heightAt(point.x,point.z);
    if(!Number.isFinite(height)){this.onReject('Pilih tanah kosong untuk berjalan.');return false;}
    this.avatar.getWorldPosition(this.position);
    const start=this.nearest(this.position.x,this.position.z,.55,true),end=this.nearest(point.x,point.z,.55,true);
    if(start<0||end<0)return false;
    // This island has only a few thousand cells; a small A* open set needs no dependency.
    const open=new Set([start]),closed=new Set(),came=new Map(),cost=new Map([[start,0]]);
    const heuristic=i=>Math.hypot(i%this.cols-end%this.cols,Math.floor(i/this.cols)-Math.floor(end/this.cols));
    let reached=false;
    while(open.size) {
      let current=-1,score=Infinity;
      for(const i of open){const f=cost.get(i)+heuristic(i);if(f<score){score=f;current=i;}}
      if(current===end){reached=true;break;}
      open.delete(current);closed.add(current);
      const x=current%this.cols,z=Math.floor(current/this.cols);
      for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++) {
        if((!dx&&!dz)||x+dx<0||x+dx>=this.cols||z+dz<0||z+dz>=this.rows)continue;
        const next=(z+dz)*this.cols+x+dx;
        if(closed.has(next)||!this.connected(current,next))continue;
        if(dx&&dz&&(!this.connected(current,current+dx)||!this.connected(current,current+dz*this.cols)))continue;
        const nextCost=cost.get(current)+Math.hypot(dx,dz);
        if(nextCost<(cost.get(next)??Infinity)){came.set(next,current);cost.set(next,nextCost);open.add(next);}
      }
    }
    if(!reached){this.onReject('Belum ada jalur aman ke titik itu.');return false;}
    const route=[];for(let i=end;i!==start;i=came.get(i))route.unshift(this.point(i));
    route.unshift(this.point(start));
    route.push(new THREE.Vector3(point.x,height,point.z));
    this.keys.clear();this.route=route;this.goal=route[route.length-1].clone();this.moving=true;
    return true;
  }
  move(dx,dz,dt) {
    if(Math.abs(dx)+Math.abs(dz)<.000001)return false;
    this.pose='stand';this.restPose();this.avatar.getWorldPosition(this.position);
    const x=this.position.x+dx,z=this.position.z+dz,height=this.heightAt(x,z);
    if(!Number.isFinite(height)||Math.abs(height+this.settings.floorOffset-this.position.y)>this.settings.maxStep)return false;
    this.candidate.set(x,height+this.settings.floorOffset,z);
    this.avatar.position.copy(this.avatar.parent.worldToLocal(this.candidate));this.baseY=this.avatar.position.y;
    const heading=Math.atan2(dx,dz),delta=Math.atan2(Math.sin(heading-this.avatar.rotation.y),Math.cos(heading-this.avatar.rotation.y));
    this.avatar.rotation.y+=delta*Math.min(1,dt*this.settings.turnSpeed);
    this.phase+=Math.hypot(dx,dz)*Math.PI*2/this.settings.stride;
    return true;
  }
  update(dt,azimuth,reducedMotion=false) {
    const wasMoving=this.moving;let moved=false;
    if(this.keys.size) {
      let x=0,z=0;for(const key of this.keys){x+=KEY_AXES[key][0];z+=KEY_AXES[key][1];}
      const length=Math.hypot(x,z);
      if(length) {
        const step=this.settings.speed*dt/length,dx=(x*Math.cos(azimuth)+z*Math.sin(azimuth))*step,dz=(-x*Math.sin(azimuth)+z*Math.cos(azimuth))*step;
        moved=this.move(dx,dz,dt)||this.move(dx,0,dt)||this.move(0,dz,dt);
      }
    } else if(this.route.length) {
      let remaining=this.settings.speed*dt;
      while(remaining>.0001&&this.route.length) {
        this.restPose();this.avatar.getWorldPosition(this.position);const next=this.route[0],dx=next.x-this.position.x,dz=next.z-this.position.z,distance=Math.hypot(dx,dz);
        if(distance<.025){this.route.shift();continue;}
        const step=Math.min(distance,remaining);
        if(!this.move(dx/distance*step,dz/distance*step,dt)){this.route=[];this.goal=null;break;}
        moved=true;remaining-=step;if(step===distance)this.route.shift();
      }
    }
    if(moved) {
      this.moving=true;
      const swing=Math.sin(this.phase)*(reducedMotion?.15:this.settings.gaitAmplitude);
      this.joints['leg-left'].rotation.x=swing;this.joints['leg-right'].rotation.x=-swing;
      this.joints['arm-left'].rotation.x=-swing*.7;this.joints['arm-right'].rotation.x=swing*.7;
      if(!reducedMotion)this.avatar.position.y=this.baseY+Math.abs(Math.sin(this.phase))*this.settings.bob;
    } else if(wasMoving) {this.moving=false;this.goal=null;this.applyPose();this.onStop();}
    return moved||wasMoving;
  }
}
