"""Synthesise the New Year party audio: apps/scene/audio/{party,boom,horn}.mp3.

party.mp3: a 64 s, 120 BPM house loop on "Auld Lang Syne" (traditional melody, public domain), original
arrangement, no samples. boom.mp3: a firework burst. horn.mp3: the boat's two-tone horn.
Run: python3 build_audio.py <out_dir>   (needs numpy and ffmpeg)
"""
import subprocess
import sys

import numpy as np

SR = 44100
BEAT = 0.5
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


def party():
    drums, bass, pads, lead = (np.zeros(N) for _ in range(4))
    t = np.arange(int(0.32 * SR)) / SR
    kick = np.sin(2 * np.pi * (48 * t + 9 * (1 - np.exp(-t * 32)))) * np.exp(-t * 11)
    nh = rng.standard_normal(int(0.07 * SR))
    hat = np.diff(nh, prepend=0) * np.exp(-np.arange(len(nh)) / SR * 70)
    nc = rng.standard_normal(int(0.2 * SR))
    clap = np.diff(nc, prepend=0) * np.exp(-np.arange(len(nc)) / SR * 24)
    for beat in range(BARS * 4):
        bar = beat // 4
        fill = bar % 16 == 15 and beat % 4 >= 2
        if bar >= 2 and not fill:
            add(drums, beat * BEAT, kick, 0.95)
        add(drums, (beat + 0.5) * BEAT, hat, 0.20)
        if bar >= 8:
            add(drums, (beat + 0.25) * BEAT, hat, 0.07)
            add(drums, (beat + 0.75) * BEAT, hat, 0.09)
        if beat % 2 and bar >= 4:
            add(drums, beat * BEAT, clap, 0.20)
        if fill:
            for k in range(4):
                add(drums, (beat + k / 4) * BEAT, clap, 0.09 + 0.03 * k)
        name = CHORDS[bar % 16]
        n = int(0.23 * SR)
        add(bass, (beat + 0.5) * BEAT, saw(hz(BASS[name]), n) * env(n, 0.004, 0.08, 0.5, 0.05), 0.34)
        if bar >= 16:
            add(bass, (beat + 0.25) * BEAT, saw(hz(BASS[name] + 12), n // 2) * env(n // 2, 0.004, 0.05, 0.4, 0.04), 0.14)
    for bar in range(BARS):
        for hit in (0, 0.75, 1.5, 2.5, 3.25):                     # offbeat piano-house stabs
            n = int(0.30 * SR)
            for m in CH[CHORDS[bar % 16]]:
                add(pads, (bar * 4 + hit) * BEAT, (saw(hz(m + 12), n) + saw(hz(m + 12), n, 0.004)) * env(n, 0.003, 0.18, 0.25, 0.08), 0.065)
    for rep in range(2):
        at = rep * 64
        for m, d in MELODY:
            n = int((d * BEAT + 0.10) * SR)
            tt = np.arange(n) / SR
            if rep == 0:                                           # bells first, then the full lead
                sig = (np.sin(2 * np.pi * hz(m + 12) * tt) + 0.4 * np.sin(2 * np.pi * hz(m + 12) * 3.01 * tt) * np.exp(-tt * 9)) * np.exp(-tt * 2.6)
                sig[:60] *= np.linspace(0, 1, 60)
                sig[-400:] *= np.linspace(1, 0, 400)
                add(lead, at * BEAT, sig, 0.30)
            else:
                sig = (saw(hz(m + 12), n, 0.005) + saw(hz(m + 12), n, -0.005) + 0.6 * saw(hz(m), n)) * env(n, 0.01, 0.12, 0.7, 0.10)
                add(lead, at * BEAT, sig, 0.17)
            at += d
    phase = (np.arange(N) / SR % BEAT) / BEAT                       # sidechain pump
    pump = 0.35 + 0.65 * np.clip(phase * 2.2, 0, 1)
    echo = sum(np.roll(lead, int(k * 0.75 * BEAT * SR)) * 0.32 ** k for k in (1, 2, 3))
    mono = drums + (bass + pads) * pump + lead * (0.6 + 0.4 * pump)
    left = mono + echo * 0.8 + np.roll(pads, 500) * 0.25
    right = mono + np.roll(echo, 900) * 0.8 + np.roll(pads, 1100) * 0.25
    return np.stack([left, right], 1)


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
    sig = np.tanh(sig / np.max(np.abs(sig)) * 1.25)
    pcm = (sig / np.max(np.abs(sig)) * peak * 32767).astype("<i2").tobytes()
    ch = 1 if sig.ndim == 1 else 2
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(SR), "-ac", str(ch), "-i", "-",
                    "-b:a", rate, f"{OUT}/{name}.mp3"], input=pcm, check=True)


write("party", party(), 0.85, "128k")
write("boom", boom(), 0.9, "80k")
write("horn", horn(), 0.7, "80k")
