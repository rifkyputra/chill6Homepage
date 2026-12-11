import {describe, expect, test} from 'bun:test';
import * as THREE from 'three';
import {rules, tag, actionsFor, typeOf} from './interactables.js';
import {plugins} from './actions/index.js';

const effects = new Set(['local', 'presence', 'emote', 'occupy', 'state']);
const config = await Bun.file(new URL('./lounge.config.json', import.meta.url)).json();

describe('lounge rules registry', () => {
  test('every interactable action is declared with a known effect and its required fields', () => {
    for (const [type, definition] of Object.entries(rules.interactables)) {
      expect(['living', 'passive']).toContain(definition.category);
      for (const id of definition.actions) expect(rules.actions[id], `${type} → ${id}`).toBeDefined();
      if (definition.actions.some(id => rules.actions[id].effect === 'occupy')) expect(definition.slots).toBeGreaterThan(0);
    }
    for (const [id, action] of Object.entries(rules.actions)) {
      expect(effects.has(action.effect), id).toBe(true);
      expect(typeof action.label).toBe('string');
      if (action.effect === 'presence') expect(Object.keys(action.values ?? {}).length, id).toBeGreaterThan(0);
      if (action.effect === 'state') expect(typeof action.field, id).toBe('string');
    }
  });

  test('every action has a browser plugin', () => {
    for (const id of Object.keys(rules.actions)) expect(plugins[id], id).toBeDefined();
  });

  test('the default island tags the avatar as a person and the swing, with ids shared by everyone', () => {
    const scene = new THREE.ObjectLoader().parse(config.scene);
    const targets = tag(scene);
    const avatar = targets.find(t => t.object.name === 'avatar'), swing = targets.find(t => t.type === 'swing');
    expect(avatar.type).toBe('person');
    expect(avatar.id).toBe(`person:${avatar.object.uuid}`);
    expect(swing.id.startsWith('swing:')).toBe(true);
    expect(new Set(targets.map(t => t.id)).size).toBe(targets.length);
  });

  test('self actions appear only on your own avatar; tags beat names', () => {
    expect(actionsFor('person', true)).toEqual(['journal', 'pose', 'dance']);
    expect(actionsFor('person', false)).toEqual([]);
    expect(actionsFor('swing', false)).toEqual(['ride']);
    const object = new THREE.Group();
    object.name = 'swing';
    object.userData.interactable = {type: 'bench'};
    expect(typeOf(object)).toBe('bench');
    object.userData.interactable = {type: 'constructor'};
    expect(typeOf(object)).toBe('swing');
  });
});
