import {afterEach, beforeEach, describe, expect, test} from 'bun:test';
import {createMoments, momentView} from './moments.js';

// Minimal DOM for the view tree and controller lifecycle; no browser/session dependencies.
class Element {
  constructor(tagName) {this.tagName = tagName; this.children = []; this.attributes = {}; this.text = ''; this.value = ''; this.disabled = false;}
  set textContent(value) {this.text = value; this.children = [];}
  get textContent() {return this.text + this.children.map(child => child.textContent).join('');}
  append(...children) {this.children.push(...children);}
  setAttribute(name, value) {this.attributes[name] = value;}
  replaceChildren(...children) {this.text = ''; this.children = children;}
  querySelector(selector) {return elements(this).find(element => selector.startsWith('#') ? element.id === selector.slice(1) : element.tagName === selector) ?? null;}
  showModal() {this.open = true;}
  close() {this.open = false;}
  setCustomValidity() {}
}
const elements = root => [root, ...root.children.flatMap(elements)];
let previousDocument;
beforeEach(() => {
  previousDocument = globalThis.document;
  globalThis.document = {createElement: tagName => new Element(tagName)};
});
afterEach(() => {
  if(previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
});

const sentence = 'Hari ini lautnya tenang.';
const island = [{id:'friend-moment', text:sentence, expiresAt:2000}];

describe('momentView', () => {
  test('a closed window keeps the composer and invitation, but hides island sentences', () => {
    const root = momentView({windowOpen:false, own:[], island, permission:'default'});
    expect(elements(root).some(element => element.tagName === 'textarea')).toBe(true);
    expect(elements(root).some(element => element.tagName === 'form')).toBe(true);
    expect(root.textContent).toContain('Taruh momen dulu');
    expect(root.textContent).not.toContain(sentence);
    expect(elements(root).some(element => element.tagName === 'button' && element.textContent === 'Nyalakan bunyi')).toBe(true);
  });

  test('an open window shows island sentences as text', () => {
    const root = momentView({windowOpen:true, own:[{text:'Momenku', expiresAt:2000}], island, permission:'granted'});
    expect(root.textContent).toContain(sentence);
    expect(root.textContent).not.toContain('Taruh momen dulu');
  });

  test('photo-only island moments and own moments render together with owner-only deletion', () => {
    let removed;
    const root = momentView({
      windowOpen:true, permission:'default', todayId:'mine', own:[{id:'mine', text:'Own sentence', mediaId:'own-photo'}],
      island:[{id:'friend', text:null, mediaId:'friend-photo'}],
    }, {onDelete:id => {removed = id;}, mediaUrl:id => `https://media.invalid/${id}`});
    const images = elements(root).filter(element => element.tagName === 'img');
    expect(images.map(element => element.src)).toEqual(['https://media.invalid/own-photo','https://media.invalid/friend-photo']);
    expect(images.every(element => element.crossOrigin === 'use-credentials')).toBe(true);
    expect(root.textContent).toContain('Own sentence');
    const deletes = elements(root).filter(element => element.textContent === 'Hapus momen hari ini');
    expect(deletes).toHaveLength(1);
    deletes[0].onclick();
    expect(removed).toBe('mine');
  });

  test('only the Nyalakan bunyi button invokes onEnable, never rendering or saving', () => {
    let enabled = 0, saved;
    const onEnable = () => enabled++;
    const root = momentView({windowOpen:false, own:[], island, permission:'default'}, {
      onEnable, onSave: text => {saved = text;},
    });
    expect(enabled).toBe(0);
    const controls = elements(root);
    const triggers = controls.filter(element => element.onclick === onEnable);
    expect(triggers).toHaveLength(1);
    expect(triggers[0].tagName).toBe('button');
    expect(triggers[0].textContent).toBe('Nyalakan bunyi');
    const input = controls.find(element => element.tagName === 'textarea');
    input.value = '  Momen hari ini  ';
    controls.find(element => element.tagName === 'form').onsubmit({preventDefault() {}});
    expect(saved).toBe('Momen hari ini');
    expect(enabled).toBe(0);
    triggers[0].onclick();
    expect(enabled).toBe(1);
  });
});

function deferred() {
  let resolve;
  const promise = new Promise(done => {resolve = done;});
  return {promise, resolve};
}

function sheet(json) {
  const root = new Element('main'), dialog = new Element('dialog');
  for(const id of ['moments-content', 'moments-status', 'moments-login', 'close-moments']) {
    const element = new Element('div'); element.id = id; dialog.append(element);
  }
  const open = new Element('button'); open.id = 'open-moments'; root.append(open, dialog);
  document.querySelector = selector => root.querySelector(selector);
  const controller = createMoments(dialog, {json}), content = dialog.querySelector('#moments-content');
  return {
    controller, open, dialog, content,
    input: () => content.querySelector('textarea'),
    form: () => content.querySelector('form'),
    save: () => elements(content).find(element => element.type === 'submit'),
    edit(value) {const input = content.querySelector('textarea'); input.value = value; input.oninput();},
    pick(file) {const input = elements(content).find(element => element.type === 'file'); input.files = [file]; input.onchange();},
  };
}

describe('moment sheet save lifecycle', () => {
  test.each(['New unsaved draft', 'Original moment'])('reopening preserves a newer draft (%s) and blocks overlapping saves', async newerDraft => {
    const response = deferred(), reopened = deferred();
    let writes = 0, reads = 0;
    const ui = sheet((path, options) => {
      if(options?.method === 'PUT') {writes++; return response.promise;}
      return ++reads === 2 ? reopened.promise : Promise.resolve({items:[]});
    });
    await ui.controller.load('aku');
    ui.edit('Original moment');
    const saving = ui.form().onsubmit({preventDefault() {}});
    ui.dialog.querySelector('#close-moments').onclick();
    ui.open.onclick();
    reopened.resolve({items:[]}); await reopened.promise;
    const disabledAfterReopen = ui.save().disabled;
    const editableAfterReopen = !ui.input().disabled;
    ui.edit('Intermediate edit');
    ui.edit(newerDraft);
    const overlapping = ui.form().onsubmit({preventDefault() {}});
    const writesWhilePending = writes;
    response.resolve({});
    await Promise.all([saving, overlapping]);
    expect({
      disabledAfterReopen, editableAfterReopen, writesWhilePending, writes,
      draftAfterFirstSave:ui.input().value, disabledAfterSave:ui.save().disabled,
    }).toEqual({
      disabledAfterReopen:true, editableAfterReopen:true, writesWhilePending:1, writes:1,
      draftAfterFirstSave:newerDraft, disabledAfterSave:false,
    });
    expect(ui.dialog.open).toBe(true);
  });

  test('a successful save clears only the untouched submitted draft', async () => {
    const response = deferred();
    const ui = sheet((_path, options) => options?.method === 'PUT' ? response.promise : Promise.resolve({items:[]}));
    await ui.controller.load('aku');
    ui.edit('Original moment');
    const saving = ui.form().onsubmit({preventDefault() {}});
    response.resolve({}); await saving;
    expect(ui.input().value).toBe('');
    expect(ui.save().disabled).toBe(false);
  });

  test.each(['save','delete'])('pending %s refreshes the current island without losing a newer text/photo draft', async action => {
    const response = deferred(), reads = [];
    const now = Date.now();
    let own = [
      {id:'older',createdAt:now-86400000,expiresAt:now+60000,text:'Older'},
      {id:'today',createdAt:now,expiresAt:now+60000,text:'Today'},
    ];
    const ui = sheet(async (path, options) => {
      if(options) {
        await response.promise;
        if(action === 'delete') own = own.filter(moment => moment.id !== 'today');
        return {};
      }
      if(path === '/v1/moments') return {items:own};
      reads.push(path);
      return {items:[{id:path,text:path.endsWith('/A/moments') ? 'Island A' : 'Island B',expiresAt:now+60000}]};
    });
    await ui.controller.load('aku','A');
    ui.edit('Submitted draft');
    const pending = action === 'save'
      ? ui.form().onsubmit({preventDefault() {}})
      : elements(ui.content).find(element => element.textContent === 'Hapus momen hari ini').onclick();
    ui.dialog.querySelector('#close-moments').onclick();
    await ui.controller.load('aku','B');
    ui.open.onclick();
    await ui.controller.load('aku','B');
    ui.edit('Newer unsaved draft');
    ui.pick(new File(['synthetic'], 'new.png', {type:'image/png'}));
    const preview = elements(ui.content).find(element => element.tagName === 'img').src;
    response.resolve({});
    await pending;
    expect(ui.dialog.open).toBe(true);
    expect(reads.at(-1)).toBe('/v1/lounge/islands/B/moments');
    expect(ui.content.textContent).toContain('Island B');
    expect(ui.content.textContent).not.toContain('Island A');
    expect(ui.input().value).toBe('Newer unsaved draft');
    expect(elements(ui.content).find(element => element.tagName === 'img').src).toBe(preview);
    expect(ui.save().disabled).toBe(false);
    if(action === 'delete') expect(ui.content.textContent).not.toContain('Today');
  });

  test('photo-only saves upload through moment routes, preserve attachments on text edits, and replace photos', async () => {
    const writes = [];
    let own = [], media = 0;
    const ui = sheet(async (path, options) => {
      if(!options) return {items:own};
      writes.push({path, options});
      if(path === '/v1/moments/media') return {id:`photo-${++media}`};
      if(path.endsWith('/content')) return {};
      own = [{id:'mine', createdAt:Date.now(), expiresAt:Date.now()+60000, ...options.body}];
      return own[0];
    });
    await ui.controller.load('aku');
    const first = new File(['synthetic'], 'first.png', {type:'image/png'});
    ui.pick(first);
    expect(await ui.form().onsubmit({preventDefault() {}})).toBe(true);
    expect(writes.map(write => write.path)).toEqual(['/v1/moments/media','/v1/moments/media/photo-1/content','/v1/moments/today']);
    expect(writes[1].options.body).toBe(first);
    expect(writes[2].options.body).toEqual({text:null, mediaId:'photo-1'});
    expect(elements(ui.content).some(element => element.tagName === 'img' && element.src.endsWith('/photo-1/content'))).toBe(true);
    ui.edit('Added sentence');
    await ui.form().onsubmit({preventDefault() {}});
    expect(writes.at(-1).options.body).toEqual({text:'Added sentence',mediaId:'photo-1'});
    const second = new File(['synthetic'], 'second.webp', {type:'image/webp'});
    ui.pick(second); ui.edit('Replacement');
    await ui.form().onsubmit({preventDefault() {}});
    expect(writes.at(-1).options.body).toEqual({text:'Replacement',mediaId:'photo-2'});
    elements(ui.content).find(element => element.textContent === 'Lepas foto').onclick();
    ui.edit('Text only');
    await ui.form().onsubmit({preventDefault() {}});
    expect(writes.at(-1).options.body).toEqual({text:'Text only',mediaId:null});
  });

  test.each([false, true])('deleting today refreshes the visited window (older own moment: %s)', async keepOlder => {
    const now = Date.now(), today = {id:'today', createdAt:now, expiresAt:now+60000, text:'Today'};
    const older = {id:'older', createdAt:now-86400000, expiresAt:now+60000, text:'Yesterday'};
    let own = keepOlder ? [older,today] : [today], deletes = 0, islandReads = 0;
    const ui = sheet(async (path, options) => {
      if(options?.method === 'DELETE') {expect(path).toBe('/v1/moments/today'); deletes++; own = own.filter(item => item.id !== 'today'); return null;}
      if(path === '/v1/moments') return {items:own};
      islandReads++; return {items:[{id:'friend',text:'Visited island',expiresAt:now+60000}]};
    });
    await ui.controller.load('aku','teman');
    expect(ui.content.textContent).toContain('Today');
    expect(ui.content.textContent).toContain('Visited island');
    await elements(ui.content).find(element => element.textContent === 'Hapus momen hari ini').onclick();
    expect(deletes).toBe(1);
    expect(ui.content.textContent).not.toContain('Today');
    expect(ui.content.textContent.includes('Visited island')).toBe(keepOlder);
    expect(ui.content.textContent.includes('Taruh momen dulu')).toBe(!keepOlder);
    expect(islandReads).toBe(keepOlder ? 2 : 1);
  });
});
