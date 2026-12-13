import {STORY_LIMIT, storyDay, nextStoryDay, storyCount, storyTimeLeft, storyAge, StoryPlayer} from './story-state.js';

const stickers = [['palm','Pulau'],['sun','Matahari'],['cloud','Awan'],[null,'Tanpa stiker']];
const backgrounds = [['mint','Mint'],['peach','Senja'],['lilac','Lilac']];
const node = (tag, className, text) => {
  const element = document.createElement(tag);
  if(className) element.className = className;
  if(text !== undefined) element.textContent = text;
  return element;
};
function button(text, className, onClick, label) {
  const element = node('button', className, text); element.type = 'button'; element.onclick = onClick;
  if(label) element.setAttribute('aria-label', label);
  return element;
}
function art(name, className = 'story-sticker') {
  const element = node('span', className);
  // Only this fixed artwork identifier enters markup; Story text is always textContent.
  if(stickers.some(([id]) => id && id === name)) element.innerHTML = `<svg viewBox="0 0 148 128" aria-hidden="true"><use href="/story-stickers.svg#${name}"/></svg>`;
  return element;
}
function photo(url, alt, className = 'story-photo') {
  const element = node('img', className); element.src = url; element.alt = alt;
  element.crossOrigin = 'use-credentials'; element.referrerPolicy = 'no-referrer';
  return element;
}
function avatar(username) {
  const element = node('span', 'story-avatar', (username || '?').slice(0, 2).toUpperCase());
  element.setAttribute('aria-hidden', 'true'); return element;
}

// Pure DOM renderer. Session, time, requests, playback and draft ownership live below.
export function momentView(state, actions = {}) {
  const {onSave, onEnable, onDraft, onPhoto, onRemovePhoto, onDelete, onStyle, onCreate, onWatch, onBack, onNext, onPrevious, onToggle, onHold, mediaUrl = id => `/v1/moments/media/${encodeURIComponent(id)}/content`} = actions;
  const root = node('section', 'story-shell');
  const mode = state.mode ?? 'hub', now = state.now ?? 0, count = state.count ?? 0;
  const stage = node('div', `story-stage story-tone-${state.background || 'mint'}`);
  const own = state.own ?? [], island = state.windowOpen ? state.island ?? [] : [];
  if(mode === 'editor') {
    stage.className += ' story-editor';
    if(state.preview || state.mediaId) stage.append(photo(state.preview || mediaUrl(state.mediaId), 'Foto Story pilihanmu'));
    const top = node('div', 'story-top');
    top.append(button('‹','story-circle',onBack,'Kembali ke pulau Story'), node('h3','','Buat Story'), node('small','story-pill',`Sisa ${Math.max(0, STORY_LIMIT - count)} Story`));
    const form = node('form', 'story-form'), middle = node('div', 'story-middle');
    middle.append(art(state.sticker));
    const input = node('textarea'); input.name = 'text'; input.rows = 3; input.value = state.draft ?? '';
    input.placeholder = 'Hari ini rasanya…'; input.setAttribute('aria-label','Teks Story');
    const characters = node('small','story-characters',`${Array.from(input.value).length}/140`);
    const save = node('button','story-cta',state.saving ? 'Mengirim Story…' : 'Bagikan Story →'); save.type = 'submit';
    const update = () => {characters.textContent = `${Array.from(input.value).length}/140`; save.disabled = Boolean(state.saving || state.loading || count >= STORY_LIMIT || (!input.value.trim() && !state.file && !state.mediaId));};
    input.oninput = () => {input.setCustomValidity(''); onDraft?.(input.value); update();};
    const choices = node('div','story-stickers'); choices.setAttribute('aria-label','Stiker Story');
    for(const [id, label] of stickers) {
      const choice = button(id ? '' : '×','story-choice',() => onStyle?.('sticker',id),label);
      if(id) choice.append(art(id)); choice.setAttribute('aria-pressed',String(state.sticker === id)); choices.append(choice);
    }
    middle.append(input,characters,choices);
    const tools = node('div','story-tools'), file = node('input'); file.type = 'file'; file.accept = 'image/jpeg,image/png,image/webp'; file.hidden = true;
    file.onchange = () => {onPhoto?.(file.files?.[0]); file.value = '';};
    const pickPhoto = button('','story-choice story-pick-photo',() => file.click());
    const gallery = node('span','story-photo-icon');
    gallery.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/></svg>';
    pickPhoto.append(gallery,node('span','','Pilih foto'));
    tools.append(pickPhoto,file);
    if(state.file || state.mediaId) tools.append(button('Lepas foto','story-choice',onRemovePhoto));
    const tones = node('div','story-tones'); tones.setAttribute('aria-label','Warna Story');
    for(const [id,label] of backgrounds) {
      const tone = button(label,`story-choice story-tone-${id}`,() => onStyle?.('background',id));
      tone.setAttribute('aria-pressed',String(state.background === id)); tones.append(tone);
    }
    const bottom = node('div','story-compose-bottom');
    bottom.append(tools,tones,node('p','story-reminder','Story hilang otomatis setelah 72 jam.'),save);
    if(count >= STORY_LIMIT) bottom.append(node('p','story-note','Kuota hari ini penuh. Hapus Story hari ini atau tunggu 00.00 WIB.'));
    form.append(middle,bottom);
    form.onsubmit = event => {
      event.preventDefault(); update(); if(save.disabled) return false;
      if(Array.from(input.value.trim()).length > 140) {input.setCustomValidity('Maksimal 140 karakter untuk Story.'); input.reportValidity(); return false;}
      return onSave?.(input.value.trim());
    };
    update(); stage.append(top,form);
  } else if(mode === 'viewer' && state.current && (state.watching === 'own' || state.windowOpen)) {
    const item = state.current, items = state.watching === 'own' ? own : island;
    const index = items.findIndex(entry => entry.id === item.id), name = state.watching === 'own' ? 'Story kamu' : `@${state.owner}`;
    stage.className = `story-stage story-viewer story-tone-${item.background || 'mint'}${item.mediaId ? ' story-with-photo' : ''}`;
    if(item.mediaId) stage.append(photo(mediaUrl(item.mediaId),'Foto Story'));
    const hit = node('div','story-hit'); hit.setAttribute('aria-hidden','true');
    let pressed = null;
    hit.onpointerdown = event => {if(event.button > 0) return; pressed = event.timeStamp; hit.setPointerCapture?.(event.pointerId); onHold?.(true);};
    hit.onpointerup = event => {
      if(pressed === null) return;
      const tap = event.timeStamp - pressed < 240; pressed = null; onHold?.(false);
      if(tap) {const box = hit.getBoundingClientRect(); (event.clientX < box.x + box.width / 2 ? onPrevious : onNext)?.();}
    };
    hit.onpointercancel = hit.onlostpointercapture = () => {pressed = null; onHold?.(false);};
    const bars = node('div','story-progress'); bars.setAttribute('aria-label',`Story ${index + 1} dari ${items.length}`);
    items.forEach((entry, position) => {
      const track = node('span','story-progress-track'), fill = node('i',position === index ? 'story-progress-current' : '');
      fill.style.width = `${position < index ? 100 : position === index ? (state.progress ?? 0) * 100 : 0}%`;
      track.append(fill); bars.append(track);
    });
    const top = node('div','story-top'), who = node('div','story-who');
    who.append(node('strong','',name),node('small','',storyAge(item.createdAt,now)));
    top.append(avatar(state.watching === 'own' ? state.viewer : state.owner),who,button(state.paused ? '▶' : 'Ⅱ','story-circle',onToggle,state.paused ? 'Putar Story' : 'Jeda Story'),button('×','story-circle',onBack,'Tutup Story'));
    const copy = node('div','story-caption'), words = node('span','',item.text ?? ''); copy.append(words); copy.hidden = !item.text;
    if((item.text?.length ?? 0) > 70) copy.className += ' story-long-copy';
    const bottom = node('div','story-bottom');
    bottom.append(node('span','story-pill',`◷ Hilang dalam ${storyTimeLeft(item.expiresAt,now)}`),node('span','story-pill story-number',`${index + 1} / ${items.length}`));
    const held = node('span','story-held','Dijeda'); held.hidden = !(state.paused || state.held);
    stage.append(hit,bars,top,art(item.sticker),copy,bottom,held);
    if(state.watching === 'own') {
      const remove = button('Hapus Story','story-delete',() => onDelete?.(item.id)); remove.disabled = Boolean(state.saving); stage.append(remove);
    }
    const navigation = node('div','story-access');
    navigation.append(button('‹','story-circle',onPrevious,'Story sebelumnya'),button('›','story-circle',onNext,'Story berikutnya')); stage.append(navigation);
  } else {
    stage.className += ' story-hub';
    stage.append(node('span','story-brand','chill6.'),art('palm','story-mascot'),node('h3','',state.owner && state.owner !== state.viewer ? `Pulau @${state.owner}` : 'Pulaumu, ceritamu.'),node('p','story-pill','Setiap Story cuma bertahan 72 jam.'));
    if(!state.windowOpen) stage.append(node('p','story-gate','Taruh Story dulu untuk melihat Story pulau teman.'));
    const target = state.owner !== state.viewer ? 'island' : 'own', items = target === 'island' ? island : own;
    const watch = button(items.length ? 'Lihat Story →' : 'Belum ada Story','story-cta',() => onWatch?.(target)); watch.disabled = !items.length; stage.append(watch);
  }
  root.append(stage);
  const nav = node('nav','story-nav'); nav.setAttribute('aria-label','Story pulau');
  const mine = button('','story-person',() => onWatch?.('own'),'Lihat Story kamu'); mine.append(avatar(state.viewer),node('span','','Story kamu'));
  mine.setAttribute('data-ring',String(own.length > 0)); mine.disabled = !own.length; mine.setAttribute('aria-current',String(mode === 'viewer' && state.watching === 'own')); nav.append(mine);
  if(state.owner && state.owner !== state.viewer) {
    const friend = button('','story-person',() => onWatch?.('island'),`Lihat Story @${state.owner}`); friend.append(avatar(state.owner),node('span','',`@${state.owner}`)); friend.disabled = !island.length;
    friend.setAttribute('data-ring',String(island.length > 0)); friend.setAttribute('aria-current',String(mode === 'viewer' && state.watching === 'island')); nav.append(friend);
  }
  const create = node('div','story-create'), compose = button('+ Buat Story','story-cta',onCreate);
  compose.disabled = Boolean(state.loading || count >= STORY_LIMIT || mode === 'editor');
  const quota = node('div','story-quota'), dots = node('span','story-dots'); dots.setAttribute('aria-hidden','true');
  for(let index = 0; index < STORY_LIMIT; index++) dots.append(node('i',index < count ? 'is-used' : ''));
  quota.append(dots,node('span','',state.loading && !state.loaded ? 'Memuat Story…' : `${count}/6 hari ini`)); create.append(compose,quota); nav.append(create); root.append(nav);
  const permission = node('div','story-permission'), enable = button('Nyalakan bunyi','story-sound',onEnable);
  enable.disabled = ['denied','unsupported','enabled'].includes(state.permission);
  const text = {denied:'Bunyi Story diblokir. Ubah izin di pengaturan browser.',unsupported:'Browser ini belum mendukung bunyi Story.',enabled:'Bunyi Story menyala.'}[state.permission] ?? 'Bunyi Story hanya jika kamu memilihnya.';
  permission.append(enable,node('small','',text)); root.append(permission);
  return root;
}

export function createMoments(dialog, {json, mediaUrl, now = Date.now, schedule = setTimeout, cancel = clearTimeout} = {}) {
  const content = dialog.querySelector('#moments-content'), status = dialog.querySelector('#moments-status'), login = dialog.querySelector('#moments-login');
  const supported = 'Notification' in globalThis && 'serviceWorker' in navigator && 'PushManager' in globalThis;
  const state = {windowOpen:false, own:[], island:[], permission:supported ? Notification.permission : 'unsupported', draft:'', saving:false, loading:false, loaded:false, mediaId:null, file:null, preview:null, sticker:'palm', background:'mint', mode:'hub', watching:'own', viewer:null, owner:null};
  const player = new StoryPlayer();
  let revision = 0, draftVersion = 0, interaction = 0, timer = 0, playbackTimer = 0, lastTick = now(), currentDay = storyDay(now()), disposed = false;
  const living = items => items.filter(item => item.expiresAt > now());
  const message = error => (error.message || 'Story belum terkirim. Coba lagi.').replace(/(^|\s)momen\b/gi,'$1Story');
  function clearFile() {if(state.preview) URL.revokeObjectURL(state.preview); state.file = null; state.preview = null; state.mediaId = null;}
  function clearDraft() {clearFile(); state.draft = ''; state.sticker = 'palm'; state.background = 'mint'; draftVersion++;}
  function selected() {return state.watching === 'own' ? state.own : state.windowOpen ? state.island : [];}
  function reconcile() {
    state.own = living(state.own); state.windowOpen = state.own.length > 0;
    state.island = state.windowOpen ? living(state.island) : [];
    state.count = storyCount(state.own,now()); state.now = now();
    player.sync(selected());
    if(state.mode === 'viewer' && !player.current) state.mode = 'hub';
    state.current = player.current; state.progress = player.progress; state.paused = player.paused; state.held = player.held;
  }
  function tick() {
    playbackTimer = 0; if(disposed || !dialog.open || state.mode !== 'viewer') return;
    const time = now(), moved = player.tick(time - lastTick, !document.hidden); lastTick = time;
    if(moved) render();
    else {const fill = content.querySelector('.story-progress-current'); if(fill) fill.style.width = `${player.progress * 100}%`; startPlayback();}
  }
  function startPlayback() {
    cancel(playbackTimer); playbackTimer = 0;
    if(dialog.open && state.mode === 'viewer' && !player.paused && !player.held) playbackTimer = schedule(tick,100);
  }
  function scheduleClock() {
    cancel(timer);
    const time = now(), expires = [...state.own,...state.island].map(item => item.expiresAt);
    const next = Math.min(nextStoryDay(time),...(expires.length ? expires : [Infinity]), dialog.open ? time + 60000 - time % 60000 : Infinity);
    timer = schedule(() => {
      const changedDay = storyDay(now()) !== currentDay; currentDay = storyDay(now());
      render(); if(changedDay && state.viewer) return load(state.viewer,state.owner);
    },Math.max(1,next - time));
    timer?.unref?.();
  }
  function render() {
    if(disposed) return;
    const input = content.querySelector('textarea');
    const selection = input && document.activeElement === input ? {
      start:input.selectionStart, end:input.selectionEnd, direction:input.selectionDirection,
      scrollTop:input.scrollTop, formScroll:content.querySelector('.story-form')?.scrollTop,
    } : null;
    reconcile(); dialog.setAttribute?.('data-mode',state.mode);
    content.replaceChildren(momentView(state, {
      mediaUrl, onSave, onEnable, onDelete,
      onDraft(value) {state.draft = value; draftVersion++;},
      onPhoto(file) {
        if(!file) return;
        if(!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {status.textContent = 'Pilih foto JPEG, PNG, atau WebP, maksimal 10 MB.'; return;}
        clearFile(); state.file = file; state.preview = URL.createObjectURL(file); draftVersion++; render();
      },
      onRemovePhoto() {clearFile(); draftVersion++; render();},
      onStyle(field,value) {state[field] = value; draftVersion++; render();},
      onCreate() {interaction++; state.mode = 'editor'; player.close(); render();},
      onWatch(group) {if(group === 'island' && !state.windowOpen) return; interaction++; state.watching = group; player.open(group === 'own' ? state.own : state.island); state.mode = player.current ? 'viewer' : 'hub'; lastTick = now(); render();},
      onBack: back,
      onNext() {player.move(1); lastTick = now(); render();},
      onPrevious() {player.move(-1); lastTick = now(); render();},
      onToggle() {player.paused = !player.paused; lastTick = now(); render();},
      onHold(value) {player.held = value; lastTick = now(); const held = content.querySelector('.story-held'); if(held) held.hidden = !(value || player.paused); startPlayback();},
    }));
    if(selection) {
      const editor = content.querySelector('textarea');
      if(editor) {
        editor.focus({preventScroll:true});
        editor.setSelectionRange(selection.start,selection.end,selection.direction);
        editor.scrollTop = selection.scrollTop;
        content.querySelector('.story-form').scrollTop = selection.formScroll;
      }
    }
    login.hidden = Boolean(state.viewer); scheduleClock(); lastTick = now(); startPlayback();
  }
  function back() {interaction++; state.mode = 'hub'; player.close(); render();}
  async function load(username = state.viewer, islandOwner = username) {
    if(disposed) return;
    if(state.viewer !== username) {clearDraft(); state.own = []; state.island = []; state.loaded = false;}
    if(state.viewer !== username || state.owner !== islandOwner) {interaction++; state.mode = 'hub'; player.close(); state.island = [];}
    state.viewer = username; state.owner = islandOwner;
    const request = ++revision;
    state.loading = Boolean(username); status.textContent = ''; render();
    if(!username) {state.loading = false; return;}
    try {
      const own = living((await json('/v1/moments')).items);
      if(request !== revision || disposed) return;
      state.own = own; state.loaded = true; if(!own.length) state.island = []; render();
      const island = own.length && islandOwner !== username ? (await json(`/v1/lounge/islands/${encodeURIComponent(islandOwner)}/moments`)).items : own;
      if(request !== revision || disposed) return;
      state.island = island; state.loading = false; render();
    } catch(error) {if(request === revision && !disposed) {state.island = []; state.loading = false; status.textContent = message(error); render();}}
  }
  async function refresh(username, text) {
    if(state.viewer !== username) return;
    const request = revision + 1; await load(state.viewer,state.owner);
    if(request === revision) status.textContent = text;
  }
  async function onSave(text) {
    if(state.saving || state.loading) return false;
    if(!state.viewer) {status.textContent = 'Masuk di Jurnal dulu untuk membagikan Story.'; return false;}
    reconcile(); if(state.count >= STORY_LIMIT) {status.textContent = 'Kuota Story hari ini penuh. Hapus Story hari ini atau tunggu 00.00 WIB.'; render(); return false;}
    if((!text && !state.file && !state.mediaId) || Array.from(text).length > 140) return false;
    const version = draftVersion, file = state.file, username = state.viewer, ui = interaction;
    const style = {sticker:state.sticker, background:state.background}; let mediaId = state.mediaId;
    state.saving = true; render();
    try {
      if(file && !mediaId) {
        const reserved = await json('/v1/moments/media',{method:'POST',body:{}});
        await json(`/v1/moments/media/${reserved.id}/content`,{method:'PUT',body:file}); mediaId = reserved.id;
        if(version === draftVersion && username === state.viewer) state.mediaId = mediaId;
      }
      const created = await json('/v1/moments',{method:'POST',body:{text:text || null, mediaId, ...style}});
      if(state.viewer !== username) return true;
      state.own = [...state.own.filter(item => item.id !== created.id),created];
      if(state.owner === username) state.island = state.own;
      if(version === draftVersion) {
        clearDraft();
        if(ui === interaction && dialog.open && state.mode === 'editor') {state.watching = 'own'; player.open(state.own,created.id); state.mode = 'viewer';}
      }
      render(); await refresh(username,'Story dibagikan. Hilang otomatis setelah 72 jam.'); return true;
    } catch(error) {
      if(state.viewer === username) {
        if(error.code === 'MEDIA_NOT_READY') {
          if(state.file === file && state.mediaId === mediaId) state.mediaId = null;
          status.textContent = 'Foto Story belum siap atau sudah kedaluwarsa. Draft tetap di tab ini; bagikan lagi untuk mengunggah ulang foto asli.';
        } else if(error.code === 'STORY_LIMIT') {
          const request = revision + 1; await load(state.viewer,state.owner);
          if(state.viewer === username && request === revision) status.textContent = state.count >= STORY_LIMIT ? 'Kuota Story hari ini penuh. Draft tetap di tab ini. Hapus Story hari ini atau tunggu 00.00 WIB.' : message(error);
        }
        else status.textContent = message(error);
      }
      return false;
    } finally {state.saving = false; render();}
  }
  async function onDelete(id) {
    if(state.saving || !state.viewer || !state.own.some(item => item.id === id)) return;
    const username = state.viewer;
    state.saving = true; render();
    try {
      await json(`/v1/moments/${encodeURIComponent(id)}`,{method:'DELETE'});
      if(state.viewer !== username) return;
      state.own = state.own.filter(item => item.id !== id); state.island = state.island.filter(item => item.id !== id);
      // Invalidate cached guest sentences immediately when the last own Story is gone.
      render(); await refresh(username,'Story dihapus. Slot hari ini kembali jika Story dibuat hari ini.');
    } catch(error) {if(state.viewer === username) status.textContent = message(error);}
    finally {state.saving = false; render();}
  }
  async function onEnable() {
    if(!state.viewer) {status.textContent = 'Masuk di Jurnal dulu untuk menyalakan bunyi Story.'; return;}
    try {
      state.permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission; render();
      if(state.permission !== 'granted') return;
      const registration = await navigator.serviceWorker.getRegistration();
      if(!registration) throw new Error('Layanan bunyi Story belum siap. Muat ulang Lounge.');
      await navigator.serviceWorker.ready;
      const {publicKey} = await json('/v1/push/key'), encoded = publicKey.replace(/-/g,'+').replace(/_/g,'/');
      const key = Uint8Array.from(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4,'=')),character => character.charCodeAt(0));
      const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      const {endpoint,keys} = subscription.toJSON();
      await json('/v1/push/subscriptions',{method:'PUT',body:{endpoint,p256dh:keys.p256dh,auth:keys.auth}});
      state.permission = 'enabled'; status.textContent = ''; render();
    } catch(error) {status.textContent = message(error);}
  }
  document.querySelector('#open-moments').onclick = () => {dialog.showModal(); return load(state.viewer,state.owner);};
  dialog.querySelector('#close-moments').onclick = () => {if(state.mode === 'hub') dialog.close(); else back();};
  dialog.onclose = () => {cancel(playbackTimer); player.held = false; document.querySelector('#open-moments').focus?.();};
  dialog.oncancel = event => {if(state.mode !== 'hub') {event.preventDefault(); back();}};
  dialog.onkeydown = event => {
    event.stopPropagation();
    if(state.mode !== 'viewer') return;
    if(event.key === 'ArrowLeft' || event.key === 'ArrowRight') {event.preventDefault(); player.move(event.key === 'ArrowLeft' ? -1 : 1); render();}
    else if(event.key === ' ' || event.key === 'k') {event.preventDefault(); player.paused = !player.paused; render();}
    else if(event.key === 'Escape') {event.preventDefault(); back();}
  };
  const visibility = () => {lastTick = now();}; document.addEventListener?.('visibilitychange',visibility);
  render();
  return {load, dispose() {disposed = true; revision++; cancel(timer); cancel(playbackTimer); clearFile(); document.removeEventListener?.('visibilitychange',visibility);}};
}
