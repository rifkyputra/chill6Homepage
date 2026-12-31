"""Synthesise the New Year party audio: apps/scene/audio/{party,boom,horn}.mp3.

party.mp3: a 107 s, 72 BPM slow-dance loop on "Auld Lang Syne" (traditional melody, public domain), original
arrangement for electric piano, music box and strings, no samples. boom.mp3: a firework burst. horn.mp3: the boat's two-tone horn.
Run: python3 build_audio.py <out_dir>   (needs numpy and ffmpeg)
"""
import subprocess
import sys

import numpy as np

SR = 44100
BEAT = 60 / 72
OUT = sys.argv[1]
rng = np.random.default_rng(2027)
A4 = 69

# (midi, beats); starts on bar 1 (the pickup is the last beat of the loop)
F, G, A, C5, D5, D4, C4 = 65, 67, 69, 72, 74, 62, 60
MELODY = [
    (F, 1.5), (F, .5), (F, 1), (A, 1), (G, 1.5), (F, .5), (G, 1), (A, 1), (F, 1.5), (F, .5), (A, 1), (C5, 1), (D5, 3), (D5, 1),
    (C5, 1.5), (A, .5), (A, 1), (F, 1), (G, 1.5), (F, .5), (G, 1), (A, 1), (F, 1.5), (D4, .5), (D4, 1), (C4, 1), (F, 3), (D5, 1),
    (C5, 1.5), (A, .5), (A, 1), (F, 1), (G, 1.5), (F, .5), (G, 1), (D5, 1), (C5, 1.5), (A, .5), (A, 1), (C5, 1), (D5, 3), (D5, 1),
    (C5, 1.5), (A, .5), (A, 1), (F, 1), (G, 1.5), (F, .5), (G, 1), (A, 1), (F, 1.5), (D4, .5), (D4, 1), (C4, 1), (F, 3), (C4, 1),
]
CH = {"F": (53, 57, 60), "C": (52, 55, 60), "Bb": (53, 58, 62)}
BASS = {"F": 41, "C": 36, "Bb": 34}
CHORDS = ["F", "C", "F", "Bb", "F", "C", "Bb", "F"] * 2  # one per bar
BARS = 32
N = int(BARS * 4 * BEAT * SR)


def hz(m):
    return 440 * 2 ** ((m - A4) / 12)


def saw(f, n, det=0.0):
    t = np.arange(n) / SR
    out = np.zeros(n)
    for k in range(1, 12):
        if f * k < 9000:
            out += np.sin(2 * np.pi * f * (1 + det) * k * t) / k
    return out * 0.6


def env(n, a, d, s, r):
    e = np.full(n, s, float)
    na, nd, nr = int(a * SR), int(d * SR), min(int(r * SR), n)
    e[:na] = np.linspace(0, 1, na, endpoint=False)[:n]
    seg = e[na:na + nd]
    seg[:] = np.linspace(1, s, nd)[:len(seg)]
    e[n - nr:] *= np.linspace(1, 0, nr)
    return e


def add(buf, at, sig, gain=1.0):
    """Mix with wrap-around, so tails cross the loop point."""
    i = int(round(at * SR)) % len(buf)
    k = min(len(sig), len(buf) - i)
    buf[i:i + k] += sig[:k] * gain
    if k < len(sig):
        buf[:len(sig) - k] += sig[k:] * gain


def tone(m, dur, kind):
    """Soft electric piano ("ep"), music box ("box") or string ("str") note."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = hz(m)
    if kind == "ep":
        sig = (np.sin(2 * np.pi * f * t + 1.1 * np.exp(-t * 3.5) * np.sin(2 * np.pi * f * t)) + 0.12 * np.sin(4 * np.pi * f * t) * np.exp(-t * 5)) * np.exp(-t * 1.5)
        a, r = 0.006, 0.25
    elif kind == "box":
        sig = np.sin(2 * np.pi * f * t) * np.exp(-t * 2.4) + 0.25 * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t * 9)
        a, r = 0.002, 0.15
    else:
        vib = 0.0025 * np.sin(2 * np.pi * 5.1 * t) * np.clip(t - 0.4, 0, 1)
        sig = sum(np.sin(2 * np.pi * f * k * (1 + d) * t + k * vib * f) / k ** 1.7 for k in range(1, 7) for d in (-0.0018, 0.0018)) * 0.5
        a, r = min(0.45, dur * 0.3), min(0.7, dur * 0.4)
    na, nr = int(a * SR), int(r * SR)
    sig[:na] *= np.linspace(0, 1, na)
    sig[-nr:] *= np.linspace(1, 0, nr)
    return sig


def party():
    """Two passes of the melody: piano and music box first, then strings join."""
    dry, wet = np.zeros(N), np.zeros(N)
    for bar in range(BARS):
        name, at, full = CHORDS[bar % 16], bar * 4 * BEAT, bar >= 16
        notes = CH[name]
        add(dry, at, tone(BASS[name] + 12, 3.9 * BEAT, "ep"), 0.30)
        for i, k in enumerate((0, 1, 2, 1, 0, 2, 1, 2)):           # broken chords
            add(dry, at + i * BEAT / 2, tone(notes[k], 1.4, "ep"), 0.13 if i % 2 else 0.17)
        for m in notes:
            add(wet, at, tone(m, 4.6 * BEAT, "str"), 0.085 if full else 0.045)
    for rep in range(2):
        at = rep * 64
        for m, d in MELODY:
            add(dry, at * BEAT, tone(m, d * BEAT + 0.9, "ep"), 0.42)
            if rep == 0:
                add(wet, at * BEAT, tone(m + 24, 1.6, "box"), 0.07)
            else:
                add(wet, at * BEAT, tone(m + 12, d * BEAT + 0.45, "str"), 0.13)
            at += d
    n = int(2.6 * SR)                                              # hall reverb, wrapped so the loop is seamless
    env_r = np.exp(-np.arange(n) / SR * 2.4)
    out = []
    for _ in range(2):
        ir = np.zeros(N)
        ir[:n] = np.convolve(rng.standard_normal(n), np.ones(6) / 6, "same") * env_r
        ir /= np.sqrt(np.sum(ir ** 2))
        out.append(dry + 0.8 * wet + 0.42 * np.fft.irfft(np.fft.rfft(dry * 0.7 + wet) * np.fft.rfft(ir), N))
    return np.stack(out, 1)


def boom():
    n = int(2.0 * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    low = np.convolve(noise, np.ones(90) / 90, "same") * 6
    sig = low * np.exp(-t * 4.5) + np.sin(2 * np.pi * (45 * t + 5 * (1 - np.exp(-t * 20)))) * np.exp(-t * 6) * 1.4
    for _ in range(70):                                            # crackle
        i = int(rng.uniform(0.25, 1.5) * SR)
        k = 260
        sig[i:i + k] += rng.standard_normal(k) * np.exp(-np.arange(k) / 50) * rng.uniform(0.1, 0.4)
    sig[-4000:] *= np.linspace(1, 0, 4000)
    return sig


def horn():
    n = int(1.2 * SR)
    sig = sum(saw(f, n) for f in (174.6, 220.0, 261.6)) * env(n, 0.06, 0.1, 0.85, 0.35)
    return np.convolve(sig, np.ones(12) / 12, "same")


def write(name, sig, peak, rate):
    sig = np.tanh(sig / np.max(np.abs(sig)) * 1.1)
    pcm = (sig / np.max(np.abs(sig)) * peak * 32767).astype("<i2").tobytes()
    ch = 1 if sig.ndim == 1 else 2
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(SR), "-ac", str(ch), "-i", "-",
                    "-b:a", rate, f"{OUT}/{name}.mp3"], input=pcm, check=True)


write("party", party(), 0.8, "96k")
write("boom", boom(), 0.9, "80k")
write("horn", horn(), 0.7, "80k")
