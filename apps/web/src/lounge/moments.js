// DOM-only view: no session, clock, network, or permission requests during rendering.
export function momentView(state, {onSave, onEnable, onDraft, onPhoto, onRemovePhoto, onDelete, mediaUrl = id => `/v1/moments/media/${encodeURIComponent(id)}/content`} = {}) {
  const root = document.createElement('section');
  const form = document.createElement('form'), label = document.createElement('label');
  const input = document.createElement('textarea'), save = document.createElement('button');
  label.textContent = 'Momen hari ini';
  input.name = 'text'; input.rows = 3;
  input.value = state.draft ?? '';
  input.placeholder = 'Satu kalimat dari harimu…';
  label.append(input);
  save.type = 'submit'; save.className = 'primary'; save.textContent = 'Taruh momen';
  save.disabled = Boolean(state.saving);
  const photoLabel = document.createElement('label'), photo = document.createElement('input');
  photoLabel.textContent = 'Foto (opsional)';
  photo.type = 'file'; photo.accept = 'image/jpeg,image/png,image/webp';
  photo.onchange = () => onPhoto?.(photo.files?.[0]);
  photoLabel.append(photo);
  form.append(label, photoLabel);
  function image(url, alt) {
    const img = document.createElement('img');
    img.crossOrigin = 'use-credentials'; img.src = url; img.alt = alt; img.referrerPolicy = 'no-referrer';
    return img;
  }
  if(state.preview || state.mediaId) {
    form.append(image(state.preview || mediaUrl(state.mediaId), 'Foto momen pilihanmu'));
    const remove = document.createElement('button');
    remove.type = 'button'; remove.textContent = 'Lepas foto'; remove.onclick = onRemovePhoto;
    form.append(remove);
  }
  form.append(save);
  form.onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim();
    if((!text && !state.mediaId && !state.file) || save.disabled) return;
    if(Array.from(text).length > 140) {input.setCustomValidity('Maksimal 140 karakter.'); input.reportValidity(); return;}
    return onSave?.(text);
  };
  input.oninput = () => {input.setCustomValidity(''); onDraft?.(input.value);};
  root.append(form);
  function list(items, title, own = false) {
    const heading = document.createElement('h3'); heading.textContent = title;
    const ul = document.createElement('ul'); ul.className = 'moment-list'; ul.setAttribute('aria-label', title);
    for(const moment of items) {
      const item = document.createElement('li');
      if(moment.mediaId) item.append(image(mediaUrl(moment.mediaId), 'Foto momen'));
      if(moment.text) {const text = document.createElement('p'); text.textContent = moment.text; item.append(text);}
      if(own && moment.id === state.todayId) {
        const remove = document.createElement('button');
        remove.type = 'button'; remove.textContent = 'Hapus momen hari ini'; remove.disabled = Boolean(state.saving);
        remove.onclick = () => onDelete?.(moment.id); item.append(remove);
      }
      ul.append(item);
    }
    root.append(heading, ul);
  }
  if(state.own.length) list(state.own, 'Momenku', true);
  if(!state.windowOpen) {
    const closed = document.createElement('p'); closed.textContent = 'Taruh momen dulu'; root.append(closed);
  } else {
    const ownIds = new Set(state.own.map(moment => moment.id));
    const visiting = state.island.filter(moment => !ownIds.has(moment.id));
    if(visiting.length) list(visiting, 'Momen pulau');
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
export function createMoments(dialog, {json, mediaUrl}) {
  const content = dialog.querySelector('#moments-content'), status = dialog.querySelector('#moments-status');
  const login = dialog.querySelector('#moments-login');
  const supported = 'Notification' in globalThis && 'serviceWorker' in navigator && 'PushManager' in globalThis;
  const state = {windowOpen:false, own:[], island:[], permission:supported ? Notification.permission : 'unsupported', draft:'', saving:false, mediaId:null, file:null, preview:null};
  let viewer = null, owner = null, revision = 0, expiryTimer = 0, draftVersion = 0;
  const day = time => new Date(time + 7 * 3600000).toISOString().slice(0, 10);
  const today = () => state.own.find(moment => day(moment.createdAt) === day(Date.now()));
  function clearFile() {
    if(state.preview) URL.revokeObjectURL(state.preview);
    state.file = null; state.preview = null;
  }
  const living = items => items.filter(moment => moment.expiresAt > Date.now());
  function render() {
    clearTimeout(expiryTimer);
    state.own = living(state.own); state.island = living(state.island);
    state.windowOpen = state.own.length > 0;
    state.todayId = today()?.id;
    content.replaceChildren(momentView(state, {
      onSave, onEnable, onDelete, mediaUrl,
      onDraft(value) {state.draft = value; draftVersion++;},
      onPhoto(file) {
        if(!file) return;
        clearFile(); state.file = file; state.preview = URL.createObjectURL(file); draftVersion++; render();
      },
      onRemovePhoto() {clearFile(); state.mediaId = null; draftVersion++; render();},
    }));
    login.hidden = Boolean(viewer);
    const expires = [...state.own, ...state.island].map(moment => moment.expiresAt);
    if(expires.length) expiryTimer = setTimeout(render, Math.max(1, Math.min(...expires) - Date.now()));
  }
  async function load(username = viewer, islandOwner = username) {
    if(viewer !== username) {
      clearFile(); state.draft = ''; state.mediaId = null; draftVersion++;
    }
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
      state.own = own; state.island = island;
      if(!state.file && !state.draft) state.mediaId = today()?.mediaId ?? null;
      render();
    } catch(error) {if(request === revision) {status.textContent = error.message; render();}}
  }
  async function refreshAfterMutation(username, message) {
    if(viewer !== username) return;
    // Refresh where the user is now, not where a pending mutation began.
    const request = revision + 1;
    await load(viewer, owner);
    if(request === revision) status.textContent = message;
  }
  async function onSave(text) {
    if(state.saving) return false;
    if(!viewer) {status.textContent = 'Masuk di Jurnal dulu.'; return false;}
    // Editing away and back to the same text still creates a newer draft.
    const submittedVersion = draftVersion, file = state.file, username = viewer;
    let mediaId = state.mediaId;
    state.saving = true; render();
    try {
      if(file) {
        const reserved = await json('/v1/moments/media', {method:'POST', body:{}});
        await json(`/v1/moments/media/${reserved.id}/content`, {method:'PUT', body:file});
        mediaId = reserved.id;
      }
      await json('/v1/moments/today', {method:'PUT', body:{text:text || null, mediaId}});
      if(draftVersion === submittedVersion) {state.draft = ''; clearFile(); state.mediaId = mediaId;}
      await refreshAfterMutation(username, 'Momen tersimpan.');
      return true;
    } catch(error) {if(viewer === username) status.textContent = error.message; return false;}
    finally {state.saving = false; render();}
  }
  async function onDelete(id) {
    if(state.saving || !viewer) return;
    const username = viewer, submittedVersion = draftVersion;
    state.saving = true; render();
    try {
      await json(`/v1/moments/${encodeURIComponent(id)}`, {method:'DELETE'});
      if(viewer === username && draftVersion === submittedVersion) {clearFile(); state.mediaId = null;}
      await refreshAfterMutation(username, 'Momen dihapus.');
    } catch(error) {if(viewer === username) status.textContent = error.message;}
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
