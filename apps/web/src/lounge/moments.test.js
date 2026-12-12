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
    controller, open, dialog,
    input: () => content.querySelector('textarea'),
    form: () => content.querySelector('form'),
    save: () => elements(content).find(element => element.type === 'submit'),
    edit(value) {const input = content.querySelector('textarea'); input.value = value; input.oninput();},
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
});
