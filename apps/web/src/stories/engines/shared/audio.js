// Suara cerita, disintesis dengan Web Audio (tanpa file).
// Setiap cerita memilih satu tema (story.audio.theme): ambience + musik latar generatif per mood
// (night / warm / danger / dawn). Nanti bisa diganti rekaman asli: struktur layer per mood tetap sama.
import { createScope } from "./lifecycle.js";

const hz = (m) => 440 * 2 ** ((m - 69) / 12);

// Tema suara. ambience(L, h): isi layer mood L.night/warm/danger/dawn.
// music(mood, i, t, s, N): jadwalkan nada untuk langkah ke-i (seperdelapan, panjang s detik) pada waktu t.
const THEME = {
  // Kamar tengah malam (chat): dengung kamar, kotak musik minor yang jarang-jarang, bergema.
  kamar: {
    bpm: 52,
    echo: [0.42, 0.35, 0.3],
    volume: 2,
    ambience(L, { loop, drone }) {
      loop("lowpass", 380, 0.35, L.night);
      drone("sine", 60, 0.012, L.night);
      loop("lowpass", 380, 0.2, L.warm);
      loop("lowpass", 160, 0.5, L.danger);
      loop("bandpass", 650, 0.25, L.dawn);
    },
    music(mood, i, t, s, N) {
      const bar = Math.floor(i / 8), b = i % 8;
      const bell = (m, v) => { N(hz(m), t, 2.8, v, "sine", 0, 0.02); N(hz(m) * 2.76, t, 0.5, v * 0.18, "sine", 0, 0.02); };
      if (mood === "night" || mood === "warm") {
        const mel = [81, 76, 84, 79, 76, 74, 76, 72];
        if (bar % 4 !== 3 && (b === 0 || b === 5)) bell(mel[(bar * 2 + (b ? 1 : 0)) % mel.length], 0.022);
        if (mood === "warm" && b === 0 && bar % 2 === 0) {
          const pad = [[57, 60, 64], [53, 57, 60], [48, 55, 64], [55, 59, 62]][(bar / 2) % 4];
          pad.forEach((m) => N(hz(m), t, s * 16, 0.008, "triangle", 0, 1.2));
        }
      } else if (mood === "danger") {
        if (b === 0) N(hz(33), t, s * 6, 0.04, "sine", hz(31), 0.4);
        if (i % 32 === 21) bell(82, 0.014);
      } else if (mood === "dawn") {
        const arp = [72, 76, 79, 84];
        if (b === 0 || b === 4) bell(arp[(i / 4) % arp.length | 0], 0.016);
      }
    }
  },

  // Di dalam mobil (driver): mesin bergemuruh, mobil lewat; electric piano pelan seperti radio mobil larut malam.
  jalan: {
    bpm: 58,
    echo: [0.36, 0.25, 0.18],
    volume: 1.8,
    ambience(L, { loop, drone, c, A, setInterval }) {
      loop("lowpass", 110, 0.55, L.night);
      drone("sawtooth", 41, 0.01, L.night, 120);
      loop("lowpass", 110, 0.35, L.warm);
      drone("sawtooth", 41, 0.006, L.warm, 120);
      loop("lowpass", 140, 0.6, L.danger);
      loop("bandpass", 650, 0.2, L.dawn);
      loop("lowpass", 110, 0.2, L.dawn);
      // Mobil lewat sesekali: desis yang naik lalu turun.
      setInterval(() => {
        if (!["night", "warm"].includes(A.mood) || c.state !== "running" || Math.random() < 0.4) return;
        const t = c.currentTime, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
        src.buffer = A.noise;
        f.type = "bandpass";
        f.frequency.setValueAtTime(300, t);
        f.frequency.linearRampToValueAtTime(900, t + 1.4);
        f.frequency.linearRampToValueAtTime(250, t + 3);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 1.4);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
        src.connect(f).connect(g).connect(L[A.mood]);
        src.start(t);
        src.stop(t + 3.1);
      }, 6000);
    },
    music(mood, i, t, s, N) {
      const bar = Math.floor(i / 8) % 4, b = i % 8;
      const ep = (m, d, v, att) => { N(hz(m), t, d, v, "sine", 0, att); N(hz(m) * 2, t, d * 0.4, v * 0.12, "sine", 0, att); };
      if (mood === "night" || mood === "warm") {
        const ch = [[50, 53, 57, 60, 64], [43, 53, 59, 62, 64], [48, 52, 55, 59, 62], [45, 52, 55, 60, 64]][bar];
        if (b === 0) {
          ch.slice(1).forEach((m) => ep(m, s * 9, 0.008, 0.35));
          N(hz(ch[0] - 12), t, s * 7, 0.04, "sine", 0, 0.2);
        }
        if (mood === "warm" && b === 4 && bar % 2 === 1) ep([74, 77, 79, 81][(i / 8) % 4 | 0], s * 5, 0.011, 0.08);
      } else if (mood === "danger") {
        if (b % 4 === 0) N(hz(38), t, s * 3.5, 0.03, "sine", 0, 0.1);
        if (b === 0 && bar % 2 === 0) [46, 50, 53].forEach((m) => N(hz(m), t, s * 12, 0.006, "triangle", 0, 1.5));
      } else if (mood === "dawn") {
        const ch = [[53, 57, 60, 64, 67], [52, 55, 60, 64, 67], [50, 57, 60, 65, 69], [43, 55, 59, 62, 65]][bar];
        if (b === 0) ch.forEach((m) => ep(m + 12, s * 9, 0.006, 0.6));
      }
    }
  },

  // Minimarket (kasir): lampu neon berdengung, kulkas; radio toko larut malam memutar lagu pelan dari speaker kecil.
  toko: {
    bpm: 66,
    filter: [["highpass", 350], ["lowpass", 2400]],
    echo: [0.2, 0.2, 0.12],
    volume: 2.6,
    ambience(L, { loop, drone }) {
      for (const [k, v] of [["night", 1], ["warm", 0.7], ["danger", 1], ["dawn", 0.4]]) {
        drone("square", 120, 0.005 * v, L[k], 1400);
        drone("sine", 240, 0.004 * v, L[k]);
      }
      loop("lowpass", 200, 0.28, L.night);
      loop("lowpass", 200, 0.2, L.warm);
      loop("lowpass", 150, 0.5, L.danger);
      loop("bandpass", 650, 0.18, L.dawn);
    },
    music(mood, i, t, s, N) {
      const bar = Math.floor(i / 8) % 4, b = i % 8;
      const ch = [[58, 62, 65, 69], [55, 58, 62, 65], [60, 63, 67, 70], [53, 57, 60, 63]][bar];
      if (mood === "night" || mood === "warm" || mood === "dawn") {
        const up = mood === "dawn" ? 12 : 0;
        if (b === 0) {
          ch.forEach((m) => N(hz(m + up), t, s * 8.5, 0.009, "triangle", 0, 0.5));
          N(hz(ch[0] - 24), t, s * 6, 0.05, "sine", 0, 0.15);
        }
        const vib = [77, 81, 79, 74];
        if (mood === "warm" && b === 4 && bar % 2 === 0) N(hz(vib[(i / 16) % vib.length | 0]), t, s * 4, 0.014, "sine", 0, 0.03);
      } else if (mood === "danger") {
        if (b === 0 && bar % 2 === 0) {
          N(hz(34), t, s * 12, 0.04, "sine", 0, 0.5);
          [58, 61, 65].forEach((m) => N(hz(m), t, s * 14, 0.004, "triangle", 0, 2));
        }
      }
    }
  }
};
export const THEMES = Object.keys(THEME);

export function createAudio(settings, theme = "kamar") {
  const A = { ctx: null, master: null, layers: {}, mood: "night", noise: null };
  const scope = createScope();
  const { setInterval } = scope;
  const muted = () => !settings.sound;

  A.init = function () {
    if (scope.signal.aborted) return;
    if (A.ctx) {
      // Autoplay restrictions or disposal can reject a pending resume.
      if (A.ctx.state === "suspended" && !muted()) void A.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const c = new AC();
      A.ctx = c;
      A.master = c.createGain();
      A.master.gain.value = muted() ? 0 : 0.9;
      A.master.connect(c.destination);

      // Brown noise 3 detik, dipakai berulang oleh semua layer
      const len = c.sampleRate * 3;
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        d[i] = last * 3.5;
      }
      A.noise = buf;

      // Setiap mood punya layer ambience sendiri; setMood() melakukan crossfade antar layer.
      const layer = () => {
        const g = c.createGain();
        g.gain.value = 0;
        g.connect(A.master);
        return g;
      };
      const loop = (type, freq, vol, out) => {
        const s = c.createBufferSource();
        s.buffer = buf;
        s.loop = true;
        const f = c.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        const g = c.createGain();
        g.gain.value = vol * 0.7; // ambience sedikit di bawah musik
        s.connect(f).connect(g).connect(out);
        s.start();
      };
      // Nada tetap (dengung listrik, mesin), lewat lowpass supaya lembut.
      const drone = (type, freq, vol, out, lp = 900) => {
        const o = c.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        const f = c.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = lp;
        const g = c.createGain();
        g.gain.value = vol;
        o.connect(f).connect(g).connect(out);
        o.start();
      };
      A.layers = { night: layer(), warm: layer(), danger: layer(), dawn: layer() };
      const T = THEME[theme] || THEME.kamar;
      T.ambience(A.layers, { loop, drone, c, A, setInterval });

      // Musik latar: bus sendiri (filter + gema per tema), dijadwalkan per ketukan sesuai mood.
      const bus = c.createGain();
      let tail = bus;
      for (const [type, freq] of T.filter || []) {
        const f = c.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        tail.connect(f);
        tail = f;
      }
      const out = c.createGain();
      out.gain.value = T.volume ?? 1;
      tail.connect(out).connect(A.master);
      if (T.echo) {
        const dl = c.createDelay(2);
        dl.delayTime.value = T.echo[0];
        const fb = c.createGain();
        fb.gain.value = T.echo[1];
        const wet = c.createGain();
        wet.gain.value = T.echo[2];
        tail.connect(dl).connect(fb).connect(dl);
        dl.connect(wet).connect(A.master);
      }
      // N(frekuensi, waktu, durasi, volume, bentuk, frekuensi akhir?, attack detik)
      const N = (f, t, d, v, type = "sine", f2, att = 0.06) => {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f, t);
        if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(v, t + Math.min(att, d * 0.5));
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g).connect(bus);
        o.start(t);
        o.stop(t + d + 0.05);
      };
      const stepLen = 60 / T.bpm / 2; // satu langkah = seperdelapan
      let next = c.currentTime + 0.2, i = 0;
      A.music = { step: stepLen };
      setInterval(() => {
        if (c.state !== "running") return;
        if (muted()) { next = c.currentTime + 0.2; return; }
        if (next < c.currentTime) next = c.currentTime + 0.05;
        // Jadwalkan 1,2 detik ke depan: tetap mulus walau timer tab latar diperlambat.
        while (next < c.currentTime + 1.2) {
          T.music(A.mood, i, next, stepLen, N);
          next += stepLen;
          i++;
        }
      }, 250);

      setInterval(() => {
        if (A.mood === "dawn" && A.ctx.state === "running" && Math.random() < 0.6) {
          const base = 2400 + Math.random() * 900;
          A.tone(base, 0, 0.07, 0.025, "sine", base * 1.35);
          A.tone(base * 1.1, 0.12, 0.06, 0.02, "sine", base * 1.5);
        }
      }, 1800);
      setInterval(() => {
        if (A.mood === "danger" && A.ctx.state === "running") {
          A.thump(0);
          A.thump(0.22);
        }
      }, 950);
      A.setMood(A.mood);
    } catch (e) {
      // A partially initialized graph still owns its context and timers.
      A.dispose();
    }
  };

  A.volume = function () {
    if (!A.ctx) return;
    A.master.gain.setTargetAtTime(muted() ? 0 : 0.9, A.ctx.currentTime, 0.1);
    if (!muted() && A.ctx.state === "suspended") void A.ctx.resume().catch(() => {});
  };

  // Crossfade antar suasana
  A.setMood = function (m) {
    A.mood = m;
    if (!A.ctx) return;
    const t = A.ctx.currentTime;
    for (const k in A.layers) A.layers[k].gain.setTargetAtTime(k === m ? 1 : 0, t, 0.9);
  };

  A.tone = function (f, at, d, v, type, f2) {
    const c = A.ctx;
    if (!c) return;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || "sine";
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(A.master);
    o.start(t);
    o.stop(t + d + 0.05);
  };

  A.thump = (at) => A.tone(70, at, 0.2, 0.5, "sine", 40);

  A.sfx = function (type) {
    if (!A.ctx || muted()) return;
    if (type === "recv") {
      A.tone(1046, 0, 0.12, 0.06);
      A.tone(1568, 0.06, 0.14, 0.04);
    } else if (type === "notif") {
      A.tone(660, 0, 0.25, 0.08);
      A.tone(990, 0.12, 0.35, 0.07);
    } else if (type === "deleted") {
      A.tone(600, 0, 0.3, 0.05, "sine", 200);
    } else if (type === "scan") {
      // Bunyi pemindai kasir: bip pendek dan tinggi
      A.tone(1760, 0, 0.09, 0.05, "square");
    } else if (type === "door") {
      // Bel pintu otomatis minimarket: dua nada turun
      A.tone(1318.5, 0, 0.6, 0.05, "sine");
      A.tone(1046.5, 0.32, 0.8, 0.05, "sine");
    } else if (type === "drawer") {
      // Laci kas terbuka: denting + hentakan kecil
      A.tone(2093, 0, 0.35, 0.04, "triangle");
      A.tone(2637, 0.05, 0.3, 0.03, "triangle");
      A.thump(0.02);
    } else if (type === "thump") {
      A.thump(0);
      A.thump(0.2);
    } else if (type === "end-good") {
      // Akhir baik: arpeggio mayor naik, lembut
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => A.tone(f, i * 0.16, 1.4 - i * 0.15, 0.05, "triangle"));
    } else if (type === "end-neutral") {
      // Akhir netral: kuint terbuka yang menggantung
      A.tone(392, 0, 1.6, 0.05, "sine");
      A.tone(587.33, 0.22, 1.5, 0.04, "sine");
    } else if (type === "end-bad") {
      // Akhir buruk: minor turun + dentum rendah
      [440, 415.3, 349.23].forEach((f, i) => A.tone(f, i * 0.28, 1.2, 0.045, "triangle", f * 0.97));
      A.thump(0.9);
    } else if (type === "send") {
      const c = A.ctx;
      const t = c.currentTime;
      const s = c.createBufferSource();
      const f = c.createBiquadFilter();
      const g = c.createGain();
      s.buffer = A.noise;
      f.type = "highpass";
      f.frequency.value = 1800;
      g.gain.setValueAtTime(0.15, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      s.connect(f).connect(g).connect(A.master);
      s.start(t);
      s.stop(t + 0.15);
    }
  };

  // Bisikan: noise yang dibentuk jadi "suku kata"
  A.voice = function (dur) {
    if (!A.ctx || muted()) return;
    const c = A.ctx;
    const t = c.currentTime;
    const s = c.createBufferSource();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    s.buffer = A.noise;
    s.loop = true;
    f.type = "bandpass";
    f.frequency.value = 1100;
    f.Q.value = 0.9;
    g.gain.value = 0;
    s.connect(f).connect(g).connect(A.master);
    for (let x = 0; x < dur; x += 0.14) {
      g.gain.setTargetAtTime(Math.random() < 0.7 ? 0.5 + Math.random() * 0.6 : 0.03, t + x, 0.03);
    }
    g.gain.setTargetAtTime(0, t + dur, 0.05);
    s.start(t);
    s.stop(t + dur + 0.4);
  };

  document.addEventListener("visibilitychange", () => {
    if (!A.ctx) return;
    if (document.hidden) void A.ctx.suspend().catch(() => {});
    else if (!muted()) void A.ctx.resume().catch(() => {});
  }, { signal: scope.signal });

  A.dispose = function () {
    if (scope.signal.aborted) return;
    scope.dispose();
    const c = A.ctx;
    // Silence immediately while close() releases the browser's audio resources.
    A.master?.disconnect();
    A.ctx = null;
    A.master = null;
    A.layers = {};
    A.noise = null;
    A.music = null;
    if (c && c.state !== "closed") void c.close().catch((error) => {
      console.warn("Could not close story audio", error);
    });
  };

  return A;
}
