import rules from '../../../../shared/lounge-rules.json';

export {rules};

// Scene object name → interactable type, from the shared registry. A scene may also tag objects explicitly.
const byName = new Map();
for(const [type,definition] of Object.entries(rules.interactables)) for(const name of definition.objects ?? []) byName.set(name,type);

export function typeOf(object) {
  const tagged = object.userData?.interactable?.type;
  return Object.hasOwn(rules.interactables,tagged ?? '') ? tagged : byName.get(object.name) ?? null;
}

/** Every interactable object in the scene with its type and network target id (`type:uuid`, identical for everyone sharing the island). */
export function tag(scene) {
  const targets = [];
  scene.traverse(object => {
    // Old snapshots and the default model use an unnamed mesh. Keep its shared UUID.
    if(!object.name && object.isMesh && object.material.name === 'door') {
      for(let parent=object.parent;parent;parent=parent.parent) {
        if(parent.name === 'cabin') {object.name = 'cabin-door'; break;}
      }
    }
    const type = typeOf(object);
    if(type) targets.push({type,id:`${type}:${object.uuid}`,object});
  });
  return targets;
}

/** Action ids a type offers; `self` actions only appear on your own avatar. */
export function actionsFor(type,self) {
  return (rules.interactables[type]?.actions ?? []).filter(id => rules.actions[id] && (self || !rules.actions[id].self));
}
