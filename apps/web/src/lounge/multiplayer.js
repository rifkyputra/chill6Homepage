import * as THREE from 'three';
import {rules} from './interactables.js';
import {plugins} from './actions/index.js';
import {Players} from './players.js';
import {Room,api,json,apiBase} from './net.js';
import {showBubble} from './bubble.js';
import {createMoments} from './moments.js';

// Actions grouped by network effect, straight from the registry: no action names appear below.
const byEffect = effect => Object.entries(rules.actions).filter(([,action]) => action.effect === effect).map(([id]) => id);
const presenceActions = byEffect('presence'), occupyActions = byEffect('occupy');
const isDoor = id => id?.startsWith('door:');

/**
 * Multiplayer coordinator. `host` is the scene's narrow interface:
 * ctx (plugin context), scene(), avatar(), walker(), look(), snapshotJson(), visit(value, owner), home(), overlay, notice(text), redraw().
 */
export function createMultiplayer(host,{friends,chat}) {
  const ctx = host.ctx;
  const moments = createMoments(document.querySelector('#moments-sheet'), {
    json, mediaUrl: id => `${apiBase}/v1/moments/media/${encodeURIComponent(id)}/content`,
  });
  let me = null, room = null, you = null, visiting = null, players = null, uploadTimer = 0;
  // A player holds at most one slot. A door release must drain its acknowledgement before re-entry.
  let slot = null, releasingDoor = null;
  const roster = new Map(), objects = new Map(), sent = new Map();
  const world = new THREE.Vector3();

  const occupiersOf = target => objects.get(target.id)?.occupants ?? [];
  function applyPlayerState(puppet,state = {}) {
    for(const id of presenceActions) {
      const field = rules.actions[id].field;
      if(field in state) plugins[id].remote?.(ctx,puppet,state[field]);
    }
  }
  function applyObject(id,occupants = [],state = {},snapshot = false) {
    const previous = objects.get(id);
    objects.set(id,{occupants,state});
    // Door membership moves a player even when our island layout lacks that particular mesh.
    const door = isDoor(id);
    const target = door ? {id,type:'door'} : ctx.targetById(id);
    if(!target) return;
    if(door && !snapshot) {
      const mine = occupants.includes(you);
      if(releasingDoor === id && !mine && previous?.occupants.includes(you)) releasingDoor = null;
      if(slot === id && ctx.door.target?.id === id && mine !== ctx.inside()) {
        room.resetPresence();
        if(mine) ctx.grant(id);
        else {slot = null; ctx.cancelDoor();}
      }
    }
    for(const action of rules.interactables[target.type].actions.filter(a => occupyActions.includes(a))) {
      plugins[action].occupants?.(ctx,target,occupants.filter(player => player !== you));
      for(const [player,puppet] of players?.list ?? []) {
        const occupied = occupants.includes(player);
        if(!occupied && puppet.occupying !== id) continue;
        const indoors = puppet.indoors;
        puppet.occupying = occupied ? id : null;
        plugins[action].remote?.(ctx,puppet,occupied ? target : null);
        // Welcome/rebuild already includes the matching presence. Live changes need a new one.
        if(!snapshot && puppet.indoors !== indoors) {
          puppet.resetPresence();
          roster.get(player).presence = null;
        }
      }
    }
    for(const action of rules.interactables[target.type].actions) if(rules.actions[action]?.effect === 'state') plugins[action].state?.(ctx,target,state);
    host.redraw();
  }
  function addPlayer(player) {
    roster.set(player.id,player);
    if(player.id === you || !players) return;
    applyPlayerState(players.add(player),player.state);
  }
  function rebuildPlayers() {
    players?.dispose();
    players = new Players(host.scene(),host.avatar(),host.overlay);
    for(const player of roster.values()) addPlayer(player);
    for(const [id,{occupants,state}] of objects) applyObject(id,occupants,state,true);
    room?.resetPresence();
  }

  function onMessage(message) {
    switch(message.t) {
      case 'welcome':
        you = message.you; roster.clear(); objects.clear(); sent.clear(); players?.clear();
        for(const player of message.players ?? []) addPlayer(player);
        for(const [id,object] of Object.entries(message.objects ?? {})) applyObject(id,object.occupants,object.state,true);
        chat.history(message.chat ?? [],you);
        friends.render({roster:[...roster.values()]});
        break;
      case 'join': addPlayer(message.player); friends.render({roster:[...roster.values()]}); break;
      case 'leave': roster.delete(message.id); players?.remove(message.id); friends.render({roster:[...roster.values()]}); host.redraw(); break;
      case 'presence': {
        const player = roster.get(message.id); if(player) player.presence = message;
        players?.get(message.id)?.presence(message);
        break;
      }
      case 'player': {
        const player = roster.get(message.id); if(player) player.state = message.state;
        const puppet = players?.get(message.id);
        if(puppet) {applyPlayerState(puppet,message.state); host.redraw();}
        break;
      }
      case 'objects': applyObject(message.target,message.occupants,message.state); break;
      case 'emote': plugins[message.action]?.emote?.(ctx,players?.get(message.id),message.target && ctx.targetById(message.target)); break;
      case 'chat':
        chat.add(message,message.id === you);
        showBubble(message.id === you ? document.querySelector('#character-name') : players?.get(message.id)?.label,message.text);
        break;
      case 'denied':
        if(isDoor(message.target)) {
          if(releasingDoor === message.target) {releasingDoor = null; break;}
          if(slot !== message.target) break;
          slot = null;
          if(ctx.door.target?.id !== message.target) break;
        }
        if(plugins[message.action]?.denied) plugins[message.action].denied(ctx,message);
        else host.notice('Aksi itu belum bisa dilakukan.');
        break;
      case 'bye': {
        you = null;
        ctx.cancelDoor();
        const text = {removed:'Kamu tidak lagi diundang ke pulau ini.',full:`Pulau sedang penuh (maksimal ${rules.limits.players} orang termasuk pemilik).`,replaced:'Pulau ini dibuka di tab lain.',forbidden:'Kamu belum diundang ke pulau ini.'}[message.reason];
        if(text) host.notice(text);
        if(visiting && ['removed','full','forbidden'].includes(message.reason)) goHome();
        break;
      }
    }
  }
  function onStatus(status,reason) {
    chat.enabled(status === 'open');
    if(status !== 'open') {
      you = slot = releasingDoor = null;
      ctx.cancelDoor();
      for(const [id,{state}] of objects) applyObject(id,[],state);
      objects.clear(); roster.clear(); players?.clear();
      host.redraw();
    }
    friends.render({status});
    if(reason === 'unreachable' && visiting) {host.notice('Pulau ini tidak bisa dimasuki. Periksa login atau undanganmu.'); goHome();}
  }
  function connect(owner) {
    room?.close(); chat.clear();
    room = new Room(owner,{onMessage,onStatus});
    room.connect({t:'hello',look:host.look()});
  }
  function syncSlot() {
    let action, target = null;
    for(const id of occupyActions) {
      target = plugins[id].occupying?.(ctx)?.id ?? null;
      if(target) {action = id; break;}
    }
    if(slot === target) return;
    if(slot) {
      if(!room.send({t:'release'})) return;
      if(isDoor(slot)) {releasingDoor = slot; room.resetPresence();}
      slot = null;
    }
    if(target && target !== releasingDoor && room.send({t:'act',action,target})) slot = target;
  }

  async function upload() {
    if(!me || visiting) return;
    try {
      const gzip = await new Response(new Blob([host.snapshotJson()]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
      await api('/v1/lounge/island',{method:'PUT',body:gzip});
    } catch(error) {friends.render({error:`Pulau belum terkirim: ${error.message}`});}
  }
  async function visit(owner) {
    try {
      const response = await api(`/v1/lounge/islands/${encodeURIComponent(owner)}`);
      const text = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text();
      host.visit(JSON.parse(text),owner);
      visiting = owner; connect(owner); friends.render({visiting});
      moments.load(me?.username,visiting);
    } catch(error) {host.notice(error.status === 404 ? `@${owner} belum membagikan pulaunya. Minta dia membuka Lounge sekali.` : `Tidak dapat berkunjung: ${error.message.replace(/\.$/,'')}.`);}
  }
  function goHome() {
    visiting = null; host.home(); friends.render({visiting:null});
    moments.load(me?.username);
    if(me) connect(me.username);
  }

  chat.onSend(text => room?.send({t:'chat',text}));
  friends.on({
    visit, home: goHome,
    async refresh() {
      if(!me) return;
      try {
        const [guests,visits] = await Promise.all([json('/v1/lounge/guests'),json('/v1/lounge/visits')]);
        friends.render({guests:guests.items,visits:visits.items,error:null});
      } catch(error) {friends.render({error:error.message});}
    },
    async add(username) {await json('/v1/lounge/guests',{method:'POST',body:{username}});},
    async remove(username) {await api(`/v1/lounge/guests/${encodeURIComponent(username)}`,{method:'DELETE'});},
  });

  return {
    async start() {
      // get-session answers 200 with null when logged out, so visitors without an account see no failed request.
      try {const session = await json('/api/auth/get-session'); me = session?.user?.username ? {username: session.user.username} : null;} catch {me = null;}
      friends.render({me,visiting:null});
      moments.load(me?.username);
      if(!me) return;
      connect(me.username); upload();
    },
    /** After any island is (re)built: remote avatars move into the new scene. */
    islandReady: rebuildPlayers,
    /** Your island's look or layout changed: share it with guests a few seconds later. */
    islandChanged() {clearTimeout(uploadTimer); if(me && !visiting) uploadTimer = setTimeout(upload,3000);},
    visiting: () => visiting,
    online: () => me ? you !== null : null,
    taken: target => {
      const others = occupiersOf(target).filter(player => player !== you);
      return others.length >= (rules.interactables[target.type].slots ?? 1);
    },
    /** Snapshots must never contain other players. Returns a function that puts them back. */
    detach() {
      const group = players?.group, parent = group?.parent;
      group?.removeFromParent();
      return () => {if(group && parent) parent.add(group);};
    },
    place: (camera,width,height) => players?.place(camera,width,height),
    /** Per frame: send your presence and any changed action state; move remote avatars. Returns true when something moved. */
    step(dt) {
      const inside = ctx.inside(), scene = inside ? ctx.roomScene() : host.scene();
      if(players && players.group.parent !== scene) scene.add(players.group);
      if(!you) return false;
      syncSlot();
      // The server may already have granted a pending request. Never follow it with porch coordinates.
      if(inside || !isDoor(slot)) {
        const walker = host.walker(), avatar = host.avatar();
        // While seated, report the spot you stood on, so others seat you facing the same way.
        if(walker.ride) avatar.parent.localToWorld(world.copy(walker.ride.stand)); else avatar.getWorldPosition(world);
        room.presence(world.toArray(),walker.ride ? walker.ride.yaw : avatar.rotation.y,walker.moving,rules.limits.presencePerSecond);
      }
      for(const id of presenceActions) {
        // Keyed by field: actions sharing one (pose and dance) see each other's last value, so switching back is sent.
        const value = plugins[id].value?.(ctx), key = `field:${rules.actions[id].field}`;
        if(value !== undefined && sent.get(key) !== value && room.send({t:'act',action:id,value})) sent.set(key,value);
      }
      return players?.step(dt,inside) ?? false;
    },
  };
}
