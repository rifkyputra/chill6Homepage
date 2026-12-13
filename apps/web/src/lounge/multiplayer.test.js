import {afterEach, describe, expect, test} from 'bun:test';
import * as THREE from 'three';
import {createMultiplayer} from './multiplayer.js';
import {createDoor} from './actions/enter.js';

const door = {type:'door',id:'door:7a995a63-c352-4134-bd84-058efe6981e4'};
const enter = {t:'act',action:'enter',target:door.id};
const presence = (x,yaw=0) => ({p:[x,0,0],yaw,moving:false});
const restore = [];
function replaceGlobal(key,value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,value});
  restore.push(() => descriptor ? Object.defineProperty(globalThis,key,descriptor) : delete globalThis[key]);
}
afterEach(() => {while(restore.length) restore.pop()();});

// Drive the real coordinator and Room through the browser boundary, one frame at a time.
async function lounge({loggedIn=true,localEntry=false}={}) {
  const sent = [], labels = new Map(), uploaded = Promise.withResolvers();
  let socket, now = 0;
  replaceGlobal('performance',{now:() => now});
  const element = () => ({
    style:{}, setAttribute() {}, append() {}, replaceChildren() {},
    querySelector() {return null;},
    remove() {labels.delete(this.textContent);},
  });
  const nodes = Object.fromEntries(['#moments-content','#moments-status','#moments-login','#close-moments','#open-moments'].map(id => [id,element()]));
  const dialog = {querySelector:id => nodes[id]};
  replaceGlobal('document',{
    createElement:element,
    querySelector:id => id === '#moments-sheet' ? dialog : nodes[id],
  });
  replaceGlobal('fetch',async url => {
    if(url.endsWith('/api/auth/get-session')) return Response.json(loggedIn ? {user:{username:'me'}} : null);
    if(url.endsWith('/v1/moments')) return Response.json({items:[]});
    uploaded.resolve();
    return new Response(null,{status:204});
  });
  replaceGlobal('WebSocket',class {
    static OPEN = 1;
    constructor() {socket = this;}
    send(text) {sent.push(JSON.parse(text));}
    open() {this.readyState = 1; this.onopen();}
    receive(message) {this.onmessage({data:JSON.stringify(message)});}
    close() {this.readyState = 3; this.onclose();}
  });
  const island = new THREE.Scene(), house = new THREE.Scene();
  const porch = new THREE.Group(), guest = new THREE.Group();
  island.add(porch); house.add(guest);
  let activeAvatar = porch;
  const place = createDoor(inside => {activeAvatar = inside ? guest : porch;});
  const camera = new THREE.OrthographicCamera(-50,50,50,-50,.1,100);
  camera.position.z = 40; camera.updateMatrixWorld();
  const ctx = {
    walker:{pose:'stand',moving:false}, door:place,
    targets:() => [door], targetById:id => id === door.id ? door : null, controller() {},
    inside:() => place.inside, roomScene:() => {expect(place.inside).toBe(true); return house;},
    grant:id => place.grant(id), cancelDoor:() => place.leave(),
    notice() {}, redraw() {},
  };
  const multiplayer = createMultiplayer({
    ctx, scene:() => island, avatar:() => activeAvatar, walker:() => ctx.walker,
    overlay:{append(label) {labels.set(label.textContent,label);}},
    look:() => ({}), snapshotJson:() => '{}', redraw() {}, notice() {},
  },{
    friends:{on() {},render({error}) {if(error) uploaded.reject(new Error(error));}},
    chat:{onSend() {},enabled() {},clear() {},history() {}},
  });
  multiplayer.islandReady();
  if(localEntry) place.request(door,multiplayer.online());
  await multiplayer.start();
  if(loggedIn) {await uploaded.promise; socket.open();}
  function frame() {
    now += 100;
    multiplayer.step(1/60);
    multiplayer.place(camera,800,600);
    return sent.splice(0);
  }
  const receive = message => socket.receive(message);
  const welcome = (players=[],objects={}) => receive({t:'welcome',you:'me',players,objects});
  const occupants = (...ids) => receive({t:'objects',target:door.id,occupants:ids});
  function request() {place.request(door,multiplayer.online()); return frame();}
  return {multiplayer,ctx,island,house,porch,guest,labels,socket,frame,receive,welcome,occupants,request};
}

describe('shared house',() => {
  test('a logged-out visit stays local',async () => {
    const {multiplayer,ctx} = await lounge({loggedIn:false,localEntry:true});
    expect(multiplayer.online()).toBeNull();
    expect(ctx.inside()).toBe(true);
  });

  test('only the matching grant enters; moving and posing keep the slot; release precedes fresh outdoor coordinates',async () => {
    const {multiplayer,ctx,porch,guest,frame,welcome,receive,occupants,request} = await lounge({localEntry:true});
    expect(ctx.inside()).toBe(false);
    expect(multiplayer.online()).toBe(false);
    expect(frame().map(message => message.t)).toEqual(['hello']);
    welcome(); frame();
    expect(multiplayer.online()).toBe(true);
    porch.position.x = 4;
    expect(request()).toEqual([enter]);
    occupants('other');
    receive({t:'objects',target:'door:other',occupants:[]});
    expect(ctx.inside()).toBe(false);
    expect(ctx.door.target).toBe(door);
    occupants('other','me');
    expect(ctx.inside()).toBe(true);
    // Same position as our last outdoor report, but now in the room's coordinate system.
    expect(frame()).toEqual([{t:'presence',...presence(0)}]);
    ctx.walker.moving = true; guest.position.x = 4;
    expect(frame()).toEqual([{t:'presence',...presence(4),moving:true}]);
    ctx.walker.moving = false; ctx.walker.pose = 'disco';
    expect(frame()).toEqual([{t:'presence',...presence(4)},{t:'act',action:'dance',value:'disco'}]);
    ctx.walker.pose = 'wave';
    expect(frame()).toEqual([{t:'act',action:'pose',value:'wave'}]);
    ctx.cancelDoor();
    expect(frame()).toEqual([{t:'release'},{t:'presence',...presence(4)}]);
  });

  test('denial, cancellation with a late grant, revocation and disconnect cannot leave a local occupant',async () => {
    const {multiplayer,ctx,socket,frame,welcome,receive,occupants,request} = await lounge();
    welcome(); frame(); request();
    receive({...enter,t:'denied',reason:'invalid'});
    expect(ctx.door.target).toBeNull();
    request(); ctx.cancelDoor();
    expect(frame()[0]).toEqual({t:'release'});
    request(); // retry while the first grant and release are still in flight
    occupants('me');
    expect(ctx.inside()).toBe(false);
    occupants();
    expect(frame()).toEqual([enter]);
    occupants('me');
    expect(ctx.inside()).toBe(true);
    occupants('other');
    expect(ctx.inside()).toBe(false);
    expect(ctx.door.target).toBeNull();
    request(); occupants('me'); frame();
    receive({t:'bye',reason:'replaced'}); socket.close();
    expect(ctx.inside()).toBe(false);
    expect(multiplayer.online()).toBe(false);
    receive({t:'objects',target:door.id,occupants:['me']});
    expect(ctx.inside()).toBe(false);
  });

  test('late join uses the room snapshot; live crossings hide body and label until a fresh position snaps into place',async () => {
    const {multiplayer,ctx,island,house,labels,frame,welcome,receive,occupants,request} = await lounge();
    welcome([
      {id:'a',username:'Ada',presence:presence(-20)},
      {id:'b',username:'Bea',presence:presence(2),occupying:door.id,state:{pose:'wave'}},
    ],{[door.id]:{occupants:['b']}});
    frame();
    const group = island.getObjectByName('remote-players');
    const [a,b] = group.children;
    const visible = (avatar,name) => [avatar.visible,!labels.get(name).hidden];
    expect(visible(a,'Ada')).toEqual([true,true]);
    expect(visible(b,'Bea')).toEqual([false,false]);
    request(); occupants('me','b'); frame();
    expect(group.parent).toBe(house);
    expect(visible(a,'Ada')).toEqual([false,false]);
    expect(visible(b,'Bea')).toEqual([true,true]);
    expect(b.position.x).toBe(2);
    expect(b.getObjectByName('walk-arm-right').rotation.z).toBe(2.4);
    occupants('me','a','b'); frame();
    expect(visible(a,'Ada')).toEqual([false,false]);
    receive({t:'presence',id:'a',...presence(3,1)}); frame();
    expect(visible(a,'Ada')).toEqual([true,true]);
    expect([a.position.x,a.rotation.y]).toEqual([3,1]);
    occupants('me','b'); frame();
    expect(visible(a,'Ada')).toEqual([false,false]);
    ctx.cancelDoor(); frame();
    expect(group.parent).toBe(island);
    expect(visible(b,'Bea')).toEqual([false,false]);
    expect(visible(a,'Ada')).toEqual([false,false]);
    receive({t:'presence',id:'a',...presence(-17,-1)}); frame();
    expect(visible(a,'Ada')).toEqual([true,true]);
    expect([a.position.x,a.rotation.y]).toEqual([-17,-1]);
    multiplayer.islandReady(); frame();
    expect(island.getObjectByName('remote-avatar').position.x).toBe(-17);
  });
});
