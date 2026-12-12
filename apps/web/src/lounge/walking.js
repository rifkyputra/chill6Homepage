import * as THREE from 'three';

const KEY_AXES = {KeyW:[0,-1],ArrowUp:[0,-1],KeyS:[0,1],ArrowDown:[0,1],KeyA:[-1,0],ArrowLeft:[-1,0],KeyD:[1,0],ArrowRight:[1,0]};
const visible = object => {for(let node=object;node;node=node.parent)if(!node.visible)return false;return true;};
const turn = (from,to) => Math.atan2(Math.sin(to-from),Math.cos(to-from));
const parentNamed = (object,name) => {for(let node=object;node;node=node.parent)if(node.name===name)return true;return false;};
// Arm pivots hang from the shoulders: +z lifts the right arm outward, -z the left.
export const POSES = new Map([
  ['stand',{}],
  ['wave',{'arm-right':2.4}],
  ['open',{'arm-left':-1.4,'arm-right':1.4}],
  ...['groove','disco','robot','cheer'].map(name=>[name,{}]),
]);

// Dance moves, joints only so remote avatars can play them too. Each gets t (seconds) and a scale (smaller for reduced motion).
const BEAT=Math.PI*2*1.6;
const ROBOT=[[-1.57,0,0,0],[0,0,-1.57,0],[0,-1.57,0,0],[0,0,0,1.57]];
export const DANCES = new Map([
  ['groove',(j,t,k)=>{const b=Math.sin(t*BEAT),c=Math.cos(t*BEAT);
    j['arm-left'].rotation.z=-(1.5+.9*b)*k;j['arm-right'].rotation.z=(1.5-.9*b)*k;
    j['arm-left'].rotation.x=j['arm-right'].rotation.x=-.3*c*k;
    j['leg-left'].rotation.x=.28*b*k;j['leg-right'].rotation.x=-.28*b*k;}],
  // Disco: right arm sweeps from low across to high, left hand on the hip, a toe tap on each high point.
  ['disco',(j,t,k)=>{const b=Math.sin(t*BEAT*.75);
    j['arm-right'].rotation.z=(1.55+1.05*b)*k;j['arm-right'].rotation.x=-.35*k;
    j['arm-left'].rotation.z=-.45*k;j['arm-left'].rotation.x=.5*k;
    j['leg-right'].rotation.x=-.3*Math.max(0,b)*k;j['leg-left'].rotation.x=.12*Math.max(0,-b)*k;}],
  // Robot: snaps between stiff arm positions on the beat, with a small step.
  ['robot',(j,t,k)=>{const n=Math.floor(t*2.4)%ROBOT.length,[lx,lz,rx,rz]=ROBOT[n];
    j['arm-left'].rotation.x=lx*k;j['arm-left'].rotation.z=lz*k;j['arm-right'].rotation.x=rx*k;j['arm-right'].rotation.z=rz*k;
    j['leg-left'].rotation.x=(n%2?.15:0)*k;j['leg-right'].rotation.x=(n%2?0:.15)*k;}],
  // Hore: both arms up, pumping together, knees bouncing in time.
  ['cheer',(j,t,k)=>{const b=Math.abs(Math.sin(t*BEAT*.6));
    j['arm-left'].rotation.z=-(2.25+.4*b)*k;j['arm-right'].rotation.z=(2.25+.4*b)*k;
    j['leg-left'].rotation.x=j['leg-right'].rotation.x=-.15*b*k;}],
]);

/** Plays dance `move` at time `t` (seconds) on a rig; reduced motion keeps it small. */
export function dance(joints,t,reducedMotion=false,move='groove') {
  (DANCES.get(move)??DANCES.get('groove'))(joints,t,reducedMotion?.35:1);
}

export function prepareRig(avatar) {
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
    this.ride=null;this.arrive=null;this.hip=this.joints['leg-left'].position.y;
    this.baseY=avatar.position.y;this.surfaces=[];this.obstacles=[];this.water=[];this.bridges=[];
    this.ray=new THREE.Raycaster();this.ray.ray.direction.set(0,-1,0);
    this.position=new THREE.Vector3();this.candidate=new THREE.Vector3();this.local=new THREE.Vector3();
    this.box=new THREE.Box3();this.goal=null;this.rebuild();
  }
  restPose() {
    // While riding, the rest pose is standing beside the swing: snapshots never store the avatar in the air.
    if(this.ride){this.avatar.position.copy(this.ride.stand);this.avatar.rotation.set(0,this.ride.yaw,0);}
    for(const joint of Object.values(this.joints))joint.rotation.set(0,0,0);
    this.avatar.position.y=this.baseY;
  }
  // The chosen pose is transient: snapshots use restPose, and it lasts until the avatar walks.
  applyPose() {
    this.restPose();
    if(this.ride){this.ride.swing.seat(this.avatar,this.joints,this.hip,this.ride.side);return;}
    for(const [joint,z] of Object.entries(POSES.get(this.pose)))this.joints[joint].rotation.z=z;
  }
  setPose(name) {
    if(!POSES.has(name))throw new Error(`Pose tidak dikenal: ${name}`);
    this.dismount();this.pose=name;this.applyPose();
  }
  /** Sit on the swing after walking to its stand point; the rider faces away from the swing. */
  mount(swing,side) {
    this.keys.clear();this.route=[];this.goal=null;this.arrive=null;
    this.avatar.getWorldPosition(this.position);
    const center=swing.object.getWorldPosition(new THREE.Vector3());
    this.ride={swing,side,stand:this.avatar.position.clone(),yaw:Math.atan2(this.position.x-center.x,this.position.z-center.z)};
    this.baseY=this.avatar.position.y;swing.rider=true;this.pose='stand';this.applyPose();
  }
  dismount() {
    if(!this.ride)return;
    this.ride.swing.rider=false;this.restPose();this.ride=null;this.applyPose();
  }
  stop(save=true) {
    const changed=this.moving;
    this.keys.clear();this.route=[];this.goal=null;this.arrive=null;this.moving=false;this.applyPose();
    if(changed&&save)this.onStop();
  }
  dispose() {this.stop(false);}
  hold(code,pressed) {
    if(!KEY_AXES[code])return false;
    if(pressed){this.dismount();this.keys.add(code);this.route=[];this.goal=null;this.arrive=null;}
    else {this.keys.delete(code);if(!this.keys.size)this.stop();}
    return true;
  }
  rebuild() {
    this.dismount();this.stop(false);this.scene.updateMatrixWorld(true);
    this.surfaces=[];this.obstacles=[];this.water=[];this.bridges=[];this.edges=new Map();
    const radius=this.settings.radius;
    this.planned=null;
    this.boundary=this.scene.getObjectByName('terrain-grass');
    // A rectangular room needs only the bounds check, not the island's cliff probes.
    this.bounds=new THREE.Box3().setFromObject(this.boundary ?? this.scene.getObjectByName('house-floor'));
    const addObstacle=object=>{
      if(!visible(object))return;
      const bounds=new THREE.Box3().setFromObject(object).expandByScalar(radius);
      this.obstacles.push(bounds);
    };
    this.scene.traverse(object=>{
      if(!visible(object))return;
      if(object.isMesh) {
        const material=object.material.name;
        const building=parentNamed(object,'cabin')||parentNamed(object,'house');
        if((object.parent?.name==='island'&&['grass','grass-light','grass-dark'].includes(material))||parentNamed(object,'terrain-grass')||parentNamed(object,'paths')||(building&&material==='path')) {
          object.geometry.computeBoundingBox();
          this.surfaces.push(object);
        }
        if(building&&material==='wall')addObstacle(object);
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
  heightAt(x,z,material) {
    const radius=this.settings.radius;
    if(x<this.bounds.min.x+radius||x>this.bounds.max.x-radius||z<this.bounds.min.z+radius||z>this.bounds.max.z-radius)return NaN;
    for(const b of this.obstacles)if(x>b.min.x&&x<b.max.x&&z>b.min.z&&z<b.max.z)return NaN;
    // Four footprint probes prevent the body from crossing the actual irregular cliff edge.
    if(this.boundary)for(const [dx,dz] of [[radius,0],[-radius,0],[0,radius],[0,-radius]]) {
      this.ray.ray.origin.set(x+dx,10,z+dz);
      if(!this.ray.intersectObject(this.boundary,true).length)return NaN;
    }
    this.ray.ray.origin.set(x,10,z);
    const floor=this.ray.intersectObjects(this.surfaces,false).find(hit=>hit.face.normal.y>.45);
    if(!floor||(material&&floor.object.material.name!==material))return NaN;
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
  // Cheap grid test for the search: both cells walkable, an allowed height step, and not an edge already found blocked.
  step(a,b) {
    return b>=0&&b<this.heights.length&&Number.isFinite(this.heights[b])&&Math.abs(this.heights[a]-this.heights[b])<=this.settings.maxStep&&this.edges.get(a<b?a*this.heights.length+b:b*this.heights.length+a)!==false;
  }
  // Exact test: samples the segment every 5 cm, so it only runs on edges of a found route, cached per edge.
  connected(a,b) {
    const key=a<b?a*this.heights.length+b:b*this.heights.length+a;
    if(!this.edges.has(key)) {
      const from=this.point(a),to=this.point(b);
      this.edges.set(key,Number.isFinite(this.heights[b])&&Math.abs(this.heights[a]-this.heights[b])<=this.settings.maxStep&&this.segmentClear(from.x,from.z,to.x,to.z));
    }
    return this.edges.get(key);
  }
  search(start,end) {
    // This island has only a few thousand cells; a small A* open set needs no dependency.
    const open=new Set([start]),closed=new Set(),came=new Map(),cost=new Map([[start,0]]);
    const heuristic=i=>Math.hypot(i%this.cols-end%this.cols,Math.floor(i/this.cols)-Math.floor(end/this.cols));
    while(open.size) {
      let current=-1,score=Infinity;
      for(const i of open){const f=cost.get(i)+heuristic(i);if(f<score){score=f;current=i;}}
      if(current===end) {const cells=[end];while(cells[0]!==start)cells.unshift(came.get(cells[0]));return cells;}
      open.delete(current);closed.add(current);
      const x=current%this.cols,z=Math.floor(current/this.cols);
      for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++) {
        if((!dx&&!dz)||x+dx<0||x+dx>=this.cols||z+dz<0||z+dz>=this.rows)continue;
        const next=(z+dz)*this.cols+x+dx;
        if(closed.has(next)||!this.step(current,next))continue;
        if(dx&&dz&&(!this.step(current,current+dx)||!this.step(current,current+dz*this.cols)))continue;
        const nextCost=cost.get(current)+Math.hypot(dx,dz);
        if(nextCost<(cost.get(next)??Infinity)){came.set(next,current);cost.set(next,nextCost);open.add(next);}
      }
    }
    return null;
  }
  // Preview an approach without starting a walk or getting up from a seat. Reuse
  // the checked route in goTo only while both endpoints and the grid are unchanged.
  routeTo(point,height) {
    if(this.ride)this.avatar.parent.localToWorld(this.position.copy(this.ride.stand));
    else this.avatar.getWorldPosition(this.position);
    const {x,z}=this.position,plan=this.planned;
    if(plan&&plan.x===x&&plan.z===z&&plan.goal.x===point.x&&plan.goal.z===point.z)return plan.route;
    const start=this.nearest(this.position.x,this.position.z,.55,true),end=this.nearest(point.x,point.z,.55,true);
    if(start<0||end<0)return null;
    // Search the cheap grid, then check only the found route exactly. Blocked edges are remembered and the search repeats,
    // so a click costs a few dozen segment checks instead of one per explored edge.
    let cells=this.search(start,end);
    for(let attempt=0;cells&&attempt<60;attempt++) {
      let clear=true;
      for(let i=1;i<cells.length;i++)if(!this.connected(cells[i-1],cells[i]))clear=false;
      if(clear)break;
      cells=attempt<59?this.search(start,end):null;
    }
    if(!cells)return null;
    const route=cells.map(i=>this.point(i));
    route.push(new THREE.Vector3(point.x,height,point.z));
    // Skip the snapped grid cells at either end when the straight line is clear: they can lie behind the avatar or past the goal.
    if(route.length>1&&this.segmentClear(this.position.x,this.position.z,route[1].x,route[1].z))route.shift();
    const last=route.length-1;
    if(last>1&&this.segmentClear(route[last-2].x,route[last-2].z,route[last].x,route[last].z))route.splice(last-1,1);
    this.planned={x,z,route,goal:route[route.length-1]};
    return route;
  }
  goTo(point,then=null) {
    const height=this.heightAt(point.x,point.z);
    if(!Number.isFinite(height)){this.onReject('Pilih tanah kosong untuk berjalan.');return false;}
    this.dismount();
    const route=this.routeTo(point,height);
    if(!route){this.onReject('Belum ada jalur aman ke titik itu.');return false;}
    this.planned=null;
    this.keys.clear();this.route=route;this.goal=route[route.length-1].clone();this.moving=true;this.arrive=then;
    return true;
  }
  move(dx,dz,dt) {
    if(Math.abs(dx)+Math.abs(dz)<.000001)return false;
    this.pose='stand';this.restPose();this.avatar.getWorldPosition(this.position);
    // Turn in place while the new direction is more than 60° off, so the avatar never slides backward.
    const heading=Math.atan2(dx,dz),yaw=this.avatar.rotation.y+turn(this.avatar.rotation.y,heading)*Math.min(1,dt*this.settings.turnSpeed);
    this.turning=Math.abs(turn(yaw,heading))>Math.PI/3;
    if(this.turning){this.avatar.rotation.y=yaw;return true;}
    const x=this.position.x+dx,z=this.position.z+dz,height=this.heightAt(x,z);
    if(!Number.isFinite(height)||Math.abs(height+this.settings.floorOffset-this.position.y)>this.settings.maxStep)return false;
    this.candidate.set(x,height+this.settings.floorOffset,z);
    this.avatar.position.copy(this.avatar.parent.worldToLocal(this.candidate));this.baseY=this.avatar.position.y;
    this.avatar.rotation.y=yaw;
    this.phase+=Math.hypot(dx,dz)*Math.PI*2/this.settings.stride;
    return true;
  }
  update(dt,azimuth,reducedMotion=false) {
    const wasMoving=this.moving;let moved=false,arrived=false;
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
        if(!this.move(dx/distance*step,dz/distance*step,dt)){this.route=[];this.goal=null;this.arrive=null;break;}
        moved=true;if(this.turning)break;
        remaining-=step;if(step===distance)this.route.shift();
      }
      arrived=!this.route.length&&Boolean(this.arrive);
    }
    if(moved) {
      this.moving=true;
      const swing=Math.sin(this.phase)*(reducedMotion?.15:this.settings.gaitAmplitude);
      this.joints['leg-left'].rotation.x=swing;this.joints['leg-right'].rotation.x=-swing;
      this.joints['arm-left'].rotation.x=-swing*.7;this.joints['arm-right'].rotation.x=swing*.7;
      if(!reducedMotion)this.avatar.position.y=this.baseY+Math.abs(Math.sin(this.phase))*this.settings.bob;
    } else if(wasMoving) {this.moving=false;this.goal=null;this.applyPose();this.onStop();}
    if(arrived){const then=this.arrive;this.arrive=null;then();}
    if(this.ride){this.applyPose();return moved||wasMoving||this.ride.swing.amplitude>0;}
    // Dancing keeps animating while standing still; walking ends it (move() resets the pose).
    if(DANCES.has(this.pose)&&!this.moving){this.danceTime=(this.danceTime??0)+dt;this.restPose();dance(this.joints,this.danceTime,reducedMotion,this.pose);return true;}
    return moved||wasMoving;
  }
}
