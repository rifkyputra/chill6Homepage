import {afterEach, beforeEach, describe, expect, test} from 'bun:test';
import {runInNewContext} from 'node:vm';
import {createMoments, momentView} from './moments.js';
import {storyDay, storyCount, nextStoryDay, storyTimeLeft, StoryPlayer} from './story-state.js';
import {json as journalJson} from './net.js';

class Element {
  constructor(tagName) {Object.assign(this,{tagName,children:[],attributes:{},text:'',value:'',disabled:false,style:{},className:'',open:false});}
  set textContent(value) {this.text = value; this.children = [];}
  get textContent() {return this.text + this.children.map(child => child.textContent).join('');}
  append(...children) {this.children.push(...children);}
  setAttribute(name,value) {this.attributes[name] = value;}
  replaceChildren(...children) {if(elements(this).includes(document.activeElement)) document.activeElement = document.body; this.text = ''; this.children = children;}
  querySelector(selector) {return elements(this).find(element => selector.startsWith('#') ? element.id === selector.slice(1) : selector.startsWith('.') ? element.className.split(' ').includes(selector.slice(1)) : element.tagName === selector) ?? null;}
  showModal() {this.open = true;}
  close() {this.open = false; this.onclose?.();}
  click() {if(!this.disabled) return this.onclick?.();}
  setCustomValidity(value) {this.validation = value;}
  reportValidity() {}
  focus() {document.activeElement = this;}
  setSelectionRange(start,end,direction = 'none') {this.selectionStart = start; this.selectionEnd = end; this.selectionDirection = direction;}
}
const elements = root => [root,...root.children.flatMap(elements)];
const deferred = () => Promise.withResolvers();
const BASE = Date.parse('2026-12-13T12:00:00+07:00');
const life = 72 * 3600000;
const story = (id, createdAt = BASE, text = id, extra = {}) => ({id,createdAt,expiresAt:createdAt + life,text,mediaId:null,sticker:null,background:null,...extra});
let previousDocument, fixtures;
beforeEach(() => {previousDocument = globalThis.document; fixtures = []; const body = new Element('body'); globalThis.document = {body,activeElement:body,createElement:tag => new Element(tag)};});
afterEach(() => {for(const ui of fixtures) ui.controller.dispose(); if(previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;});

function clock(time = BASE) {
  let nextId = 0; const jobs = new Map();
  return {
    now:() => time,
    schedule(fn,delay) {const id = ++nextId; jobs.set(id,{fn,at:time+delay}); return id;},
    cancel(id) {jobs.delete(id);},
    async advance(ms) {
      const end = time + ms;
      while(true) {
        const job = [...jobs].sort((a,b) => a[1].at - b[1].at).find(([,value]) => value.at <= end);
        if(!job) break;
        jobs.delete(job[0]); time = job[1].at; await job[1].fn();
      }
      time = end;
    },
  };
}
function sheet(json, timer = clock()) {
  const root = new Element('main'), dialog = new Element('dialog');
  for(const id of ['moments-content','moments-status','moments-login','close-moments']) {const element = new Element('div'); element.id = id; dialog.append(element);}
  const open = new Element('button'); open.id = 'open-moments'; root.append(open,dialog);
  document.querySelector = selector => root.querySelector(selector);
  const controller = createMoments(dialog,{json,...timer}), content = dialog.querySelector('#moments-content');
  const findButton = text => elements(content).find(element => element.tagName === 'button' && (element.textContent === text || element.attributes['aria-label'] === text));
  const ui = {
    controller,dialog,content,timer,findButton,
    open:() => open.click(),
    input:() => content.querySelector('textarea'),
    form:() => content.querySelector('form'),
    save:() => elements(content).find(element => element.type === 'submit'),
    compose() {findButton('+ Buat Story').click();},
    edit(value) {const input = content.querySelector('textarea'); input.value = value; input.oninput();},
    pick(file) {const input = elements(content).find(element => element.type === 'file'); input.files = [file]; input.onchange();},
    watch(group = 'own') {findButton(group === 'own' ? 'Lihat Story kamu' : 'Lihat Story @teman').click();},
    text:() => content.textContent,
    quota:() => content.querySelector('.story-quota').textContent,
    key(key) {dialog.onkeydown({key,preventDefault() {},stopPropagation() {}});},
  };
  fixtures.push(ui); return ui;
}
function store(initial = []) {
  let items = [...initial], sequence = 0; const writes = [];
  return {
    writes, get items() {return items;}, set items(value) {items = value;},
    async json(path, options) {
      if(!options) return {items:path === '/v1/moments' ? items : [story('friend',BASE,'Kalimat pulau teman')]};
      writes.push({path,...options});
      if(options.method === 'DELETE') {items = items.filter(item => `/v1/moments/${item.id}` !== path); return null;}
      if(path === '/v1/moments/media') return {id:`photo-${++sequence}`};
      if(path.endsWith('/content')) return {};
      const created = story(`story-${++sequence}`,BASE,options.body.text,options.body); items.push(created); return created;
    },
  };
}

describe('Story calendar and playback', () => {
  test('six slots use WIB dates, not UTC dates or a rolling-day window', () => {
    const midnight = Date.parse('2026-12-13T00:00:00+07:00');
    const items = [story('previous',midnight-1),story('today',midnight),story('expired',midnight,'expired',{expiresAt:midnight})];
    expect(storyCount(items,midnight)).toBe(1);
    expect(storyDay(midnight)).toBe('2026-12-13');
    expect(nextStoryDay(midnight)).toBe(midnight+86400000);
    expect(storyTimeLeft(midnight+life,midnight)).toBe('72 jam');
    expect(storyTimeLeft(midnight+60000,midnight)).toBe('1 menit');
  });
  test('72 rolling hours can contain stories from four WIB dates with no 18-slide cap', () => {
    const midnight = Date.parse('2026-12-13T00:00:00+07:00'), time = midnight+1;
    const items = Array.from({length:24},(_,index) => story(String(index),midnight-3*86400000+2+Math.floor(index/6)*86400000));
    expect(items.every(item => item.expiresAt > time)).toBe(true);
    expect(storyCount(items,time)).toBe(6);
    const player = new StoryPlayer(); player.open(items);
    for(let index = 0; index < 23; index++) player.move(1);
    expect(player.current.id).toBe('23'); player.move(1); expect(player.current).toBeNull();
  });
  test('progress, auto-next, pause, hold, hidden pages and the final close share one state machine', () => {
    const player = new StoryPlayer(8000); player.open([story('a'),story('b')]);
    player.tick(4000); expect(player.progress).toBe(.5);
    player.paused = true; player.tick(9000); expect(player.current.id).toBe('a'); expect(player.progress).toBe(.5);
    player.paused = false; player.held = true; player.tick(9000); expect(player.progress).toBe(.5);
    player.held = false; player.tick(9000,false); expect(player.progress).toBe(.5);
    expect(player.tick(4000)).toBe(true); expect(player.current.id).toBe('b'); expect(player.progress).toBe(0);
    player.move(-1); expect(player.current.id).toBe('a'); player.move(-1); expect(player.current.id).toBe('a');
    player.tick(8000); player.tick(8000); expect(player.current).toBeNull();
  });
  test('deletion/expiry retains the active identity or selects the next surviving slide', () => {
    const items = [story('a'),story('b'),story('c')], player = new StoryPlayer();
    player.open(items,'b'); player.sync([items[1],items[2]]); expect(player.current.id).toBe('b');
    player.sync([items[2]]); expect(player.current.id).toBe('c'); player.sync([]); expect(player.current).toBeNull();
  });
});

describe('Story DOM privacy and controls', () => {
  test('closed windows expose no guest text or media, even with stale island data', () => {
    const current = story('secret',BASE,'Private sentence',{mediaId:'private'});
    const root = momentView({mode:'viewer',windowOpen:false,own:[],island:[current],current,watching:'island',viewer:'aku',owner:'teman',count:0,now:BASE});
    expect(root.textContent).toContain('Taruh Story dulu'); expect(root.textContent).not.toContain('Private sentence');
    expect(elements(root).some(element => element.tagName === 'img')).toBe(false);
  });
  test('Story text remains text, legacy styles render, and deletion appears only on own stories', () => {
    const item = story('old',BASE,'<img src=x onerror=alert(1)>',{mediaId:'photo'});
    const state = {mode:'viewer',windowOpen:true,own:[item],island:[item],current:item,watching:'own',viewer:'aku',owner:'aku',count:1,now:BASE};
    const root = momentView(state,{mediaUrl:id=>`https://private.invalid/${id}`});
    expect(root.textContent).toContain(item.text);
    expect(elements(root).find(element=>element.className==='story-caption').children[0].innerHTML).toBeUndefined();
    expect(elements(root).find(element=>element.tagName==='img').crossOrigin).toBe('use-credentials');
    expect(root.textContent).toContain('Hapus Story');
    expect(momentView({...state,watching:'island',owner:'teman'}).textContent).not.toContain('Hapus Story');
  });
  test('render, create and save do not call the only permission callback', () => {
    let enabled = 0, saved;
    const enable = () => enabled++;
    const root = momentView({mode:'editor',own:[],island:[],count:0,draft:'Draft',sticker:null,background:'mint'}, {onEnable:enable,onSave:text=>{saved=text;}});
    elements(root).find(element=>element.tagName==='form').onsubmit({preventDefault() {}});
    expect(saved).toBe('Draft'); expect(enabled).toBe(0);
    const triggers = elements(root).filter(element=>element.onclick===enable); expect(triggers).toHaveLength(1);
    expect(triggers[0].textContent).toBe('Nyalakan bunyi'); triggers[0].click(); expect(enabled).toBe(1);
  });
});

describe('Story mutation lifecycle', () => {
  test('six independent creations fill the day; deleting one returns a slot and re-creation never overwrites', async () => {
    const data = store(), ui = sheet(data.json); await ui.controller.load('aku');
    for(let index=0;index<6;index++) {ui.compose(); ui.edit(`Story ${index}`); expect(await ui.form().onsubmit({preventDefault() {}})).toBe(true); ui.key('Escape');}
    expect(ui.quota()).toContain('6/6'); expect(ui.findButton('+ Buat Story').disabled).toBe(true);
    expect(new Set(data.items.map(item=>item.id)).size).toBe(6);
    ui.watch(); await ui.findButton('Hapus Story').click(); expect(ui.quota()).toContain('5/6');
    ui.key('Escape'); ui.compose(); ui.edit('New sixth Story'); await ui.form().onsubmit({preventDefault() {}});
    expect(ui.quota()).toContain('6/6'); expect(data.items.map(item=>item.text)).toEqual(['Story 1','Story 2','Story 3','Story 4','Story 5','New sixth Story']);
    expect(data.writes.filter(write=>write.path==='/v1/moments').every(write=>write.method==='POST')).toBe(true);
  });
  test('deleting an older own Story does not return a today slot', async () => {
    const data = store([story('older',BASE-86400000),...Array.from({length:6},(_,i)=>story(`today-${i}`))]), ui = sheet(data.json);
    await ui.controller.load('aku'); ui.watch(); await ui.findButton('Hapus Story').click();
    expect(ui.quota()).toContain('6/6'); expect(ui.findButton('+ Buat Story').disabled).toBe(true); expect(data.items).toHaveLength(6);
  });
  test('deleting the last own Story immediately closes the guest window before refresh responds', async () => {
    const read = deferred(); let deleted=false, guestReads=0;
    const ui=sheet(async(path,options)=>{
      if(options?.method==='DELETE'){deleted=true;return null;}
      if(path==='/v1/moments') return deleted?read.promise:{items:[story('own')]};
      guestReads++;return {items:[story('guest',BASE,'Private guest sentence',{mediaId:'private-photo'})]};
    });
    await ui.controller.load('aku','teman'); ui.watch(); const pending=ui.findButton('Hapus Story').click(); await Promise.resolve();
    expect(ui.findButton('Lihat Story @teman').disabled).toBe(true); expect(ui.text()).toContain('Taruh Story dulu');
    expect(ui.quota()).toContain('0/6');
    expect(ui.text()).not.toContain('Private guest sentence'); read.resolve({items:[]});await pending;expect(guestReads).toBe(1);
  });
  test('a failed deletion keeps the Story and does not refund quota', async () => {
    const data=store(Array.from({length:6},(_,i)=>story(`item-${i}`)));
    const ui=sheet((path,options)=>options?.method==='DELETE'?Promise.reject(new Error('Offline')):data.json(path,options));
    await ui.controller.load('aku');ui.watch();await ui.findButton('Hapus Story').click();expect(ui.quota()).toContain('6/6');expect(ui.findButton('Hapus Story').disabled).toBe(false);
  });
  test('WIB midnight refreshes quota without clearing an editor draft', async () => {
    const timer=clock(Date.parse('2026-12-13T23:59:59+07:00')), data=store([story('earlier',timer.now())]), ui=sheet(data.json,timer);
    await ui.controller.load('aku');ui.compose();ui.edit('Keep through midnight');await timer.advance(1001);
    expect(ui.quota()).toContain('0/6');expect(ui.input().value).toBe('Keep through midnight');expect(ui.save().disabled).toBe(false);
  });
  test('expiry removes the current Story and closes the guest gate without clearing a draft', async () => {
    const own=story('own',BASE-1000,'Own',{expiresAt:BASE+1000}),data=store([own]),timer=clock(),ui=sheet(data.json,timer);
    await ui.controller.load('aku','teman');ui.compose();ui.edit('Keep through expiry');await timer.advance(1001);
    expect(ui.findButton('Lihat Story @teman').disabled).toBe(true);expect(ui.input().value).toBe('Keep through expiry');
  });
  test.each(['New unsaved draft','Original draft'])('an in-flight creation preserves edits across reopen, including %s',async newer=>{
    const response=deferred(),data=store();let writes=0;
    const ui=sheet(async(path,options)=>{if(path==='/v1/moments'&&options){writes++;await response.promise;}return data.json(path,options);});
    await ui.controller.load('aku');ui.dialog.showModal();ui.compose();ui.edit('Original draft');const pending=ui.form().onsubmit({preventDefault() {}});
    ui.dialog.close();await ui.open();ui.edit('Intermediate edit');ui.edit(newer);const overlapping=ui.form().onsubmit({preventDefault() {}});
    expect(ui.save().disabled).toBe(true);response.resolve();await Promise.all([pending,overlapping]);
    expect(writes).toBe(1);expect(ui.input().value).toBe(newer);expect(ui.save().disabled).toBe(false);
  });
  test('409 full refreshes count and retains text, photo and style draft',async()=>{
    const data=store(Array.from({length:5},(_,i)=>story(`own-${i}`)));
    const ui=sheet(async(path,options)=>{
      if(path==='/v1/moments'&&options){data.items=[...data.items,story('other-tab')];throw Object.assign(new Error('Momen penuh'),{status:409,code:'STORY_LIMIT'});}
      return data.json(path,options);
    });
    await ui.controller.load('aku');ui.compose();ui.edit('Keep this Story');ui.pick(new File(['png'],'photo.png',{type:'image/png'}));
    ui.findButton('Awan').click();ui.findButton('Lilac').click();const preview=ui.content.querySelector('img').src;
    expect(await ui.form().onsubmit({preventDefault() {}})).toBe(false);expect(ui.quota()).toContain('6/6');
    expect(ui.input().value).toBe('Keep this Story');expect(ui.content.querySelector('img').src).toBe(preview);expect(ui.findButton('Awan').attributes['aria-pressed']).toBe('true');
    expect(ui.save().disabled).toBe(true);
  });
  test('photo-only and combined stories upload privately and the next creation has no previous attachment',async()=>{
    const data=store(),ui=sheet(data.json);await ui.controller.load('aku');ui.compose();ui.pick(new File(['png'],'first.png',{type:'image/png'}));
    ui.findButton('Matahari').click();ui.findButton('Senja').click();await ui.form().onsubmit({preventDefault() {}});
    expect(data.items[0]).toMatchObject({text:null,mediaId:'photo-1',sticker:'sun',background:'peach'});
    ui.compose();ui.edit('Text-only next');await ui.form().onsubmit({preventDefault() {}});expect(data.items[1]).toMatchObject({text:'Text-only next',mediaId:null});
    ui.compose();ui.edit('Text and photo');ui.pick(new File(['webp'],'next.webp',{type:'image/webp'}));await ui.form().onsubmit({preventDefault() {}});
    expect(data.items).toHaveLength(3);expect(data.items[2]).toMatchObject({text:'Text and photo',mediaId:'photo-4'});
  });
  test('a pending save refreshes the current island and leaves a newer photo/text draft alone',async()=>{
    const response=deferred(),data=store([story('own')]),reads=[];
    const ui=sheet(async(path,options)=>{if(path==='/v1/moments'&&options)await response.promise;if(!options&&path!=='/v1/moments')reads.push(path);return data.json(path,options);});
    await ui.controller.load('aku','A');ui.compose();ui.edit('Submitted');const pending=ui.form().onsubmit({preventDefault() {}});
    await ui.controller.load('aku','B');ui.compose();ui.edit('Newer draft');ui.pick(new File(['png'],'new.png',{type:'image/png'}));const preview=ui.content.querySelector('img').src;
    response.resolve();await pending;expect(reads.at(-1)).toBe('/v1/lounge/islands/B/moments');expect(ui.input().value).toBe('Newer draft');expect(ui.content.querySelector('img').src).toBe(preview);
  });
  test('stale island responses cannot replace the current navigation target',async()=>{
    const slow=deferred();const ui=sheet(async path=>path==='/v1/moments'?{items:[story('own')]}:path.includes('/A/')?slow.promise:{items:[story('B',BASE,'Island B')]});
    const previous=ui.controller.load('aku','A');await Promise.resolve();await ui.controller.load('aku','B');slow.resolve({items:[story('A',BASE,'Island A')]});await previous;
    ui.findButton('Lihat Story @B').click();expect(ui.text()).toContain('Island B');expect(ui.text()).not.toContain('Island A');
  });
  test('keyboard play/pause and navigation close at the end and do not consume composer keys',async()=>{
    const data=store([story('first'),story('second')]),ui=sheet(data.json);await ui.controller.load('aku');ui.watch();ui.key(' ');
    expect(ui.findButton('Putar Story')).toBeDefined();ui.key('ArrowRight');expect(ui.text()).toContain('2 / 2');ui.key('ArrowRight');expect(ui.text()).toContain('Pulaumu, ceritamu.');
    ui.compose();ui.edit('WASD and arrows stay in editor');ui.key('ArrowLeft');expect(ui.input().value).toBe('WASD and arrows stay in editor');
  });
});

describe('Story phone-ring copy', () => {
  test.each([
    [{title:'Momen pulau',body:'Ada momen baru.'},{title:'Story pulau',body:'Ada Story baru.'}],
    [{title:'Story dari @momen',body:'@momen membagikan Story.'},{title:'Story dari @momen',body:'@momen membagikan Story.'}],
  ])('legacy product copy changes without rewriting account handles: %j', async (payload, expected) => {
    const handlers = {}, shown = [];
    runInNewContext(await Bun.file(new URL('./push-sw.js',import.meta.url)).text(), {self:{
      addEventListener(event,handler) {handlers[event] = handler;},
      registration:{async showNotification(title,{body}) {shown.push({title,body});}},
    }});
    let pending;
    handlers.push({data:{json:() => payload},waitUntil(promise) {pending = promise;}});
    await pending;
    expect(shown).toEqual([expected]);
  });
});

describe('Story editor clock focus', () => {
  test.each(['minute','expiry','midnight'])('%s refresh preserves the active caret/range and editor scroll', async kind => {
    const start = kind === 'midnight' ? Date.parse('2026-12-13T23:59:59+07:00') : BASE+59000;
    const timer = clock(start), own = story('own',start,'Own',kind === 'expiry' ? {expiresAt:start+1000} : {});
    const data = store([own]), ui = sheet(data.json,timer); await ui.controller.load('aku');
    ui.dialog.showModal(); ui.compose(); ui.edit('Original editor text');
    const input = ui.input(); input.focus(); input.setSelectionRange(5,9,'backward'); input.scrollTop = 12;
    await timer.advance(1001);
    expect(document.activeElement).toBe(ui.input());
    expect([ui.input().selectionStart,ui.input().selectionEnd,ui.input().selectionDirection]).toEqual([5,9,'backward']);
    expect(ui.input().scrollTop).toBe(12);
    expect(ui.input().value).toBe('Original editor text');
  });
  test('clock refresh does not steal focus from another control', async () => {
    const timer=clock(BASE+59000),data=store(),ui=sheet(data.json,timer);
    await ui.controller.load('aku');ui.dialog.showModal();ui.compose();ui.edit('Editor draft');
    const other = ui.dialog.querySelector('#close-moments');other.focus();
    await timer.advance(1001);expect(document.activeElement).toBe(other);
  });
});

describe('Story photo expiry retry', () => {
  test.each(['MEDIA_NOT_READY','STORY_LIMIT'])('the shared journal helper preserves server error code %s', async code => {
    const fetch = globalThis.fetch;
    globalThis.fetch = async () => Response.json({error:{code,message:'Conflict'}},{status:409});
    try {await expect(journalJson('/v1/moments',{method:'POST',body:{text:'Draft'}})).rejects.toMatchObject({status:409,code});}
    finally {globalThis.fetch = fetch;}
  });
  test('a quota-retained photo that expires can be re-uploaded from its original file without losing the draft', async () => {
    const timer = clock(), original = new File(['original bytes'],'original.png',{type:'image/png'});
    let attempts=0,reservations=0,items=[];const uploads=[],submitted=[];
    const ui=sheet(async(path,options)=>{
      if(!options)return {items};
      if(path==='/v1/moments/media')return {id:`photo-${++reservations}`};
      if(path.endsWith('/content')){uploads.push(options.body);return {};}
      submitted.push(options.body);attempts++;
      if(attempts===1){items=Array.from({length:6},(_,i)=>story(`other-${i}`));throw Object.assign(new Error('Story limit'),{status:409,code:'STORY_LIMIT'});}
      if(options.body.mediaId==='photo-1')throw Object.assign(new Error('Foto belum siap.'),{status:409,code:'MEDIA_NOT_READY'});
      const created=story('created',timer.now(),options.body.text,options.body);items.push(created);return created;
    },timer);
    await ui.controller.load('aku');ui.compose();ui.edit('Keep original text');ui.pick(original);ui.findButton('Awan').click();ui.findButton('Lilac').click();
    const preview=ui.content.querySelector('img').src;
    expect(await ui.form().onsubmit({preventDefault() {}})).toBe(false);
    expect(ui.quota()).toContain('6/6');
    await timer.advance(life+1);
    expect(ui.quota()).toContain('0/6');
    expect(await ui.form().onsubmit({preventDefault() {}})).toBe(false);
    expect(ui.save().disabled).toBe(false);
    expect(ui.input().value).toBe('Keep original text');
    expect(ui.content.querySelector('img').src).toBe(preview);
    expect(await ui.form().onsubmit({preventDefault() {}})).toBe(true);
    expect(uploads).toEqual([original,original]);
    expect(reservations).toBe(2);
    expect(submitted.map(body=>body.mediaId)).toEqual(['photo-1','photo-1','photo-2']);
    expect(submitted[2]).toEqual({text:'Keep original text',mediaId:'photo-2',sticker:'cloud',background:'lilac'});
  });
});
