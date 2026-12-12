// DOM-only view: no session, clock, network, or permission requests during rendering.
export function momentView(state, {onSave, onEnable, onDraft} = {}) {
  const root = document.createElement('section');
  const form = document.createElement('form'), label = document.createElement('label');
  const input = document.createElement('textarea'), save = document.createElement('button');
  label.textContent = 'Momen hari ini';
  input.name = 'text'; input.rows = 3; input.required = true;
  input.value = state.draft ?? '';
  input.placeholder = 'Satu kalimat dari harimu…';
  label.append(input);
  save.type = 'submit'; save.className = 'primary'; save.textContent = 'Taruh momen';
  save.disabled = Boolean(state.saving);
  form.append(label, save);
  form.onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim();
    if(!text || save.disabled) return;
    if(Array.from(text).length > 140) {input.setCustomValidity('Maksimal 140 karakter.'); input.reportValidity(); return;}
    return onSave?.(text);
  };
  input.oninput = () => {input.setCustomValidity(''); onDraft?.(input.value);};
  root.append(form);
  if(!state.windowOpen) {
    const closed = document.createElement('p'); closed.textContent = 'Taruh momen dulu'; root.append(closed);
  } else {
    const list = document.createElement('ul'); list.className = 'moment-list';
    list.setAttribute('aria-label', 'Momen pulau');
    for(const moment of state.island) {
      if(!moment.text) continue;
      const item = document.createElement('li'); item.textContent = moment.text; list.append(item);
    }
    root.append(list);
  }
  const enable = document.createElement('button');
  enable.type = 'button'; enable.className = 'secondary'; enable.textContent = 'Nyalakan bunyi';
  enable.onclick = onEnable;
  enable.disabled = ['denied', 'unsupported', 'enabled'].includes(state.permission);
  const permission = document.createElement('p'); permission.className = 'settings-note';
  permission.textContent = {denied:'Bunyi diblokir. Ubah izin di pengaturan browser.', unsupported:'Browser ini belum mendukung bunyi.', enabled:'Bunyi menyala.'}[state.permission] ?? 'Bunyi hanya dinyalakan kalau kamu memilihnya.';
  root.append(enable, permission);
  return root;
}

// The coordinator supplies the existing journal JSON helper; the view above stays session-free.
export function createMoments(dialog, {json}) {
  const content = dialog.querySelector('#moments-content'), status = dialog.querySelector('#moments-status');
  const login = dialog.querySelector('#moments-login');
  const supported = 'Notification' in globalThis && 'serviceWorker' in navigator && 'PushManager' in globalThis;
  const state = {windowOpen:false, own:[], island:[], permission:supported ? Notification.permission : 'unsupported', draft:'', saving:false};
  let viewer = null, owner = null, revision = 0, expiryTimer = 0, draftVersion = 0;
  const living = items => items.filter(moment => moment.expiresAt > Date.now());
  function render() {
    clearTimeout(expiryTimer);
    state.own = living(state.own); state.island = living(state.island);
    state.windowOpen = state.own.length > 0;
    content.replaceChildren(momentView(state, {onSave, onEnable, onDraft(value) {state.draft = value; draftVersion++;}}));
    login.hidden = Boolean(viewer);
    const expires = [...state.own, ...state.island].map(moment => moment.expiresAt);
    if(expires.length) expiryTimer = setTimeout(render, Math.max(1, Math.min(...expires) - Date.now()));
  }
  async function load(username = viewer, islandOwner = username) {
    viewer = username; owner = islandOwner;
    const request = ++revision;
    state.own = []; state.island = []; status.textContent = ''; render();
    if(!viewer) return;
    try {
      const own = living((await json('/v1/moments')).items);
      // No island request (or cached sentences) until an own moment opens the window.
      const island = own.length && islandOwner !== username
        ? (await json(`/v1/lounge/islands/${encodeURIComponent(islandOwner)}/moments`)).items : own;
      if(request !== revision) return;
      state.own = own; state.island = island; render();
    } catch(error) {if(request === revision) {status.textContent = error.message; render();}}
  }
  async function onSave(text) {
    if(state.saving) return false;
    if(!viewer) {status.textContent = 'Masuk di Jurnal dulu.'; return false;}
    // Editing away and back to the same text still creates a newer draft.
    const submittedVersion = draftVersion;
    state.saving = true; render();
    try {
      await json('/v1/moments/today', {method:'PUT', body:{text}});
      if(draftVersion === submittedVersion) state.draft = '';
      await load(viewer, owner); status.textContent = 'Momen tersimpan.';
      return true;
    } catch(error) {status.textContent = error.message; return false;}
    finally {state.saving = false; render();}
  }
  async function onEnable() {
    if(!viewer) {status.textContent = 'Masuk di Jurnal dulu.'; return;}
    try {
      // Keep the browser prompt directly in this user gesture, never in load/render/start.
      state.permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
      render();
      if(state.permission !== 'granted') return;
      const registration = await navigator.serviceWorker.getRegistration();
      if(!registration) throw new Error('Layanan bunyi belum siap. Muat ulang Lounge.');
      await navigator.serviceWorker.ready;
      const {publicKey} = await json('/v1/push/key');
      const encoded = publicKey.replace(/-/g, '+').replace(/_/g, '/');
      const key = Uint8Array.from(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=')), character => character.charCodeAt(0));
      const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:key});
      const {endpoint, keys} = subscription.toJSON();
      await json('/v1/push/subscriptions', {method:'PUT', body:{endpoint, p256dh:keys.p256dh, auth:keys.auth}});
      state.permission = 'enabled'; status.textContent = ''; render();
    } catch(error) {status.textContent = error.message;}
  }
  document.querySelector('#open-moments').onclick = () => {dialog.showModal(); load(viewer, owner);};
  dialog.querySelector('#close-moments').onclick = () => dialog.close();
  render();
  return {load};
}
