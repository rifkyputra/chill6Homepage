import {Vector2, Vector3} from 'three';
import {journalError, journalRequest} from '../lib/journal-api.ts';
import {boothCamera, onMark} from './house.js';
import {savePhotobooth, writableBooks} from './photobooth-save.js';
import './photobooth.css';

function png(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Foto gagal dibuat.')), 'image/png');
  });
}

export function captureCharacter(scene, renderer, redraw) {
  const mark = scene.getObjectByName('booth-mark');
  const position = new Vector3(), outside = [];
  let occupied = false;
  scene.traverseVisible(object => {
    if(object.name !== 'avatar' && object.name !== 'remote-avatar') return;
    if(onMark(object.getWorldPosition(position), mark)) occupied = true;
    else outside.push(object);
  });
  if(!occupied) return null;

  // Snapshot the live rigs, not a clone or the page's DOM name labels. toBlob
  // copies the current frame synchronously, before WebGL clears the buffer.
  const size = renderer.getSize(new Vector2()), ratio = renderer.getPixelRatio();
  try {
    for(const object of outside) object.visible = false;
    renderer.setDrawingBufferSize(1280, 960, 1);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, boothCamera());
    return png(renderer.domElement);
  } finally {
    for(const object of outside) object.visible = true;
    renderer.setDrawingBufferSize(size.x, size.y, ratio);
    redraw();
  }
}

export async function captureCamera(signal, waitForShot, {navigator, document} = globalThis) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: 'user'}}, audio: false});
  } catch(cause) {
    const unavailable = cause.name === 'NotFoundError' || cause.name === 'NotReadableError';
    throw new Error(unavailable ? 'Kamera tidak tersedia.' : 'Kamera tidak diizinkan.', {cause});
  }
  let video;
  function stop() {
    for(const track of stream.getTracks()) track.stop();
    if(video) video.srcObject = null;
  }
  // A permission prompt can outlive both the preview and the entire room.
  if(signal.aborted) {stop(); return;}
  signal.addEventListener('abort', stop, {once: true});
  try {
    video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    if(signal.aborted) return;
    if(!await waitForShot(video) || signal.aborted) return;
    const frame = document.createElement('canvas');
    frame.width = video.videoWidth;
    frame.height = video.videoHeight;
    frame.getContext('2d').drawImage(video, 0, 0);
    return png(frame);
  } finally {
    signal.removeEventListener('abort', stop);
    if(!signal.aborted) stop();
  }
}

function shutter(dialog, video, signal) {
  const stage = dialog.querySelector('.camera-stage');
  const shoot = dialog.querySelector('.camera-shutter');
  const count = stage.querySelector('output');
  const message = dialog.querySelector('[role=status]');
  stage.prepend(video);
  stage.hidden = shoot.hidden = false;
  shoot.disabled = false;
  message.textContent = 'Atur posisi dulu. Foto diambil 3 detik setelah kamu menekan Jepret.';
  shoot.focus();
  return new Promise(resolve => {
    let timer;
    function finish(ready) {
      clearInterval(timer);
      signal.removeEventListener('abort', cancel);
      document.removeEventListener('visibilitychange', cancel);
      video.removeEventListener('ended', cancel);
      video.remove();
      count.textContent = '';
      stage.hidden = shoot.hidden = true;
      shoot.onclick = null;
      resolve(ready);
    }
    const cancel = () => finish(false);
    signal.addEventListener('abort', cancel, {once:true});
    document.addEventListener('visibilitychange', cancel);
    video.addEventListener('ended', cancel);
    shoot.onclick = () => {
      shoot.disabled = true;
      let seconds = 3;
      count.textContent = seconds;
      message.textContent = 'Bersiap…';
      timer = setInterval(() => {
        if(--seconds) count.textContent = seconds;
        else finish(!document.hidden && video.readyState >= 2);
      }, 1000);
    };
  });
}

function drawPhoto(canvas, image, style) {
  const width = image.naturalWidth, height = image.naturalHeight;
  const pad = style === 'plain' ? 0 : Math.round(Math.min(width,height) * .06);
  canvas.width = width + 2 * pad;
  canvas.height = height + (style === 'instant' ? 4 : 2) * pad;
  const ctx = canvas.getContext('2d');
  if(pad) {
    ctx.fillStyle = style === 'instant' ? '#fff5dd' : '#202322';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    if(style === 'film') {
      ctx.fillStyle = '#e8d9b8';
      const holes = Math.max(1,Math.round(width / (pad * 1.5)));
      for(let i=0;i<holes;i++) {
        const x = pad + (i+.5)*width/holes - pad*.35;
        for(const y of [pad*.3,canvas.height-pad*.7]) ctx.fillRect(x,y,pad*.7,pad*.4);
      }
    }
  }
  ctx.drawImage(image,pad,pad);
}

// Keep only this dialog's takes. Choosing one stops editing before any journal request.
async function cameraSession(signal, dialog) {
  const panel = document.createElement('div');
  panel.innerHTML = `
    <div class="camera-stage" hidden><output aria-live="assertive"></output></div>
    <button class="primary camera-shutter" hidden>Jepret · 3 detik</button>
    <div class="camera-review" hidden>
      <canvas aria-label="Pratinjau hasil foto"></canvas>
      <div class="camera-takes" role="group" aria-label="Pilih hasil foto"></div>
      <label>Bingkai<select><option value="plain">Tanpa bingkai</option><option value="instant">Instan · krem</option><option value="film">Film · hitam</option></select></label>
      <div class="photo-actions"><button class="secondary">Foto lagi</button><button class="primary">Pakai foto</button></div>
    </div>`;
  dialog.querySelector('img').before(panel);
  const message = dialog.querySelector('[role=status]');
  const review = panel.querySelector('.camera-review'), strip = review.querySelector('.camera-takes');
  const canvas = review.querySelector('canvas'), frame = review.querySelector('select');
  const again = review.querySelector('.secondary'), use = review.querySelector('.primary');
  const takes = [];
  let selected;
  function select(take) {
    selected = take;
    for(const item of takes) item.button.setAttribute('aria-pressed', String(item === take));
    drawPhoto(canvas,take.image,frame.value);
  }
  frame.onchange = () => select(selected);
  try {
    while(!signal.aborted) {
      review.hidden = true;
      message.textContent = 'Menunggu kamera…';
      let blob;
      try {
        blob = await captureCamera(signal, video => shutter(dialog,video,signal));
      } catch(error) {
        if(!selected) throw error;
        message.textContent = error.message;
      }
      if(signal.aborted) return;
      if(blob) {
        const button = document.createElement('button'), image = new Image();
        const take = {blob,button,image};
        takes.push(take);
        image.alt = `Foto ${takes.length}`;
        image.src = URL.createObjectURL(blob);
        await image.decode();
        if(signal.aborted) return;
        button.append(image);
        button.onclick = () => select(take);
        strip.append(button);
        select(take);
        message.textContent = 'Pilih foto dan bingkai. Hanya hasil pilihanmu yang akan digunakan.';
      } else if(!selected) {
        throw new Error('Pemotretan dibatalkan.');
      }
      review.hidden = false;
      again.hidden = takes.length >= 4;
      const accepted = await new Promise(resolve => {
        function finish(accept) {
          signal.removeEventListener('abort', cancel);
          resolve(accept);
        }
        const cancel = () => finish(false);
        again.onclick = cancel;
        use.onclick = () => finish(true);
        signal.addEventListener('abort', cancel, {once:true});
      });
      if(accepted) return frame.value === 'plain' ? selected.blob : png(canvas);
    }
  } finally {
    for(const take of takes) URL.revokeObjectURL(take.image.src);
    panel.remove();
  }
}

async function offerSave(dialog, blob, signal) {
  const message = dialog.querySelector('[role=status]');
  let me;
  try {
    me = await journalRequest('/v1/me', {signal});
  } catch(error) {
    if(!signal.aborted && error.status !== 401) message.textContent = 'Jurnal tidak bisa dihubungi. Foto tetap bisa diunduh.';
    return;
  }
  if(signal.aborted) return;
  const choose = document.createElement('button');
  choose.className = 'primary';
  choose.textContent = 'Simpan ke jurnal';
  dialog.querySelector('.photo-actions').append(choose);
  choose.onclick = async () => {
    choose.disabled = true;
    message.textContent = 'Membuka rak buku…';
    let books;
    try {
      books = await writableBooks(journalRequest, signal);
    } catch(error) {
      if(signal.aborted) return;
      if(error.status === 401) choose.remove();
      else choose.disabled = false;
      message.textContent = journalError(error);
      return;
    }
    if(signal.aborted) return;
    choose.remove();
    if(!books.length) {
      message.textContent = 'Belum ada buku yang bisa kamu tulis.';
      return;
    }
    const form = document.createElement('form');
    form.innerHTML = `
      <label>Buku tujuan<select required><option value="" disabled selected>Pilih buku</option></select></label>
      <button class="primary" disabled>Simpan draf</button>`;
    const select = form.querySelector('select'), save = form.querySelector('button');
    for(const book of books) {
      const kind = book.kind === 'shared' ? 'bersama' : 'pribadi';
      select.add(new Option(`${book.title} · ${kind}`, book.id));
    }
    message.textContent = 'Hanya kamu yang bisa melihat draf, termasuk di buku bersama.';
    message.before(form);
    select.focus();
    select.onchange = () => {save.disabled = false;};
    form.onsubmit = async event => {
      event.preventDefault();
      if(save.disabled) return;
      const destination = select.selectedOptions[0].text;
      const dismiss = dialog.querySelector('.icon-button');
      save.disabled = select.disabled = dismiss.disabled = true;
      message.textContent = 'Menyimpan draf…';
      try {
        await savePhotobooth(journalRequest, blob, select.value, new Date(), {userId: me.user.id, signal});
        message.textContent = `Draf Photobooth tersimpan di ${destination}.`;
      } catch(error) {
        message.textContent = journalError(error);
      } finally {
        form.remove();
        dismiss.disabled = false;
        if(!signal.aborted) dismiss.focus();
      }
    };
  };
}

export function createPhotobooth({renderer, notice, redraw}) {
  let active;
  function close() {
    if(!active) return;
    active.controller.abort();
    active.dialog.close();
    active.dialog.remove();
    if(active.url) URL.revokeObjectURL(active.url);
    active = null;
  }

  async function take(kind, capture) {
    if(active) return;
    const controller = new AbortController(), {signal} = controller;
    const dialog = document.createElement('dialog');
    dialog.className = 'photobooth';
    dialog.setAttribute('aria-labelledby', 'photo-title');
    dialog.innerHTML = `
      <div class="photo-heading">
        <div><span class="eyebrow">Photobooth · Pribadi</span><h2 id="photo-title"></h2></div>
        <button class="icon-button" aria-label="Tutup foto"><svg><use href="#i-x"/></svg></button>
      </div>
      <img hidden>
      <div class="photo-actions" hidden><a class="secondary"><svg><use href="#i-save"/></svg>Unduh</a></div>
      <p role="status"></p>`;
    const image = dialog.querySelector('img'), message = dialog.querySelector('[role=status]');
    const dismiss = dialog.querySelector('button'), download = dialog.querySelector('a');
    dialog.querySelector('h2').textContent = image.alt = `Foto ${kind}`;
    message.textContent = kind === 'kamera' ? 'Menunggu kamera…' : 'Menyiapkan foto…';
    dismiss.onclick = close;
    dialog.oncancel = event => {event.preventDefault(); if(!dismiss.disabled) close();};
    dialog.onkeydown = event => event.stopPropagation();
    active = {controller, dialog};
    try {
      const frame = capture(signal,dialog);
      if(!frame) {close(); notice('Berdiri di tanda dulu.'); return;}
      document.querySelector('#lounge').append(dialog);
      dialog.showModal();
      const blob = await frame;
      if(signal.aborted) return;
      active.url = URL.createObjectURL(blob);
      image.src = download.href = active.url;
      download.download = `photobooth-${kind}.png`;
      image.hidden = download.parentElement.hidden = false;
      message.textContent = 'Foto ini hanya terlihat olehmu.';
      void offerSave(dialog, blob, signal);
    } catch(error) {
      if(signal.aborted) return;
      close();
      notice(kind === 'kamera' && error.cause ? error.message : 'Foto gagal diambil.');
    }
  }
  return {
    character: scene => take('karakter', () => captureCharacter(scene, renderer, redraw)),
    camera: () => take('kamera', cameraSession),
    close,
  };
}
