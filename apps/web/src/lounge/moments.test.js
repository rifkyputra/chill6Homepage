import {afterEach, beforeEach, describe, expect, test} from 'bun:test';
import {momentView} from './moments.js';

// Only the element tree is needed; no browser, session, or network in view tests.
class Element {
  constructor(tagName) {this.tagName = tagName; this.children = []; this.attributes = {}; this.text = '';}
  set textContent(value) {this.text = value; this.children = [];}
  get textContent() {return this.text + this.children.map(child => child.textContent).join('');}
  append(...children) {this.children.push(...children);}
  setAttribute(name, value) {this.attributes[name] = value;}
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
