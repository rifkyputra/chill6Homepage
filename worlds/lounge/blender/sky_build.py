"""Anime sky backgrounds (equirectangular PNG) for the Lounge scene app (PERS-39).

day:   deep blue zenith -> pale blue -> warm peach horizon, soft cel clouds (2 tones).
night: navy zenith -> violet horizon, stars.
Colours are pre-compensated for worldkit's ACES tone map (lounge_colors.screen) and stored sRGB.
Run: blender -b --factory-startup -P sky_build.py -- <out_dir>
"""
import os
import sys
import numpy as np
import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lounge_colors import screen, linear_to_srgb  # noqa: E402

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/tmp"
W, H = 2048, 1024
rng = np.random.default_rng(6)


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def encode(rgb):
    lin = screen(rgb)
    return tuple(min(1.0, linear_to_srgb(min(1.0, c))) for c in lin)


def gradient(stops):
    """stops: [(elevation -1..1, '#hex')]; returns per-row colour (H,3) already encoded."""
    elev = 1 - 2 * (np.arange(H) + 0.5) / H  # +1 top, -1 bottom
    keys = [s[0] for s in stops]
    cols = np.array([hexrgb(s[1]) for s in stops])
    rows = np.stack([np.interp(elev, keys[::-1], cols[::-1, k]) for k in range(3)], axis=1)
    return rows


def value_noise(shape, scale, octaves=4):
    out = np.zeros(shape)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        gh, gw = max(2, int(shape[0] / scale * 2 ** o)), max(2, int(shape[1] / scale * 2 ** o))
        grid = rng.random((gh + 1, gw + 1))
        grid[:, -1] = grid[:, 0]  # wrap horizontally (equirect seam)
        ys = np.linspace(0, gh, shape[0], endpoint=False)
        xs = np.linspace(0, gw, shape[1], endpoint=False)
        y0, x0 = ys.astype(int), xs.astype(int)
        fy, fx = ys - y0, xs - x0
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        a = grid[y0][:, x0]
        b = grid[y0][:, x0 + 1]
        c = grid[y0 + 1][:, x0]
        d = grid[y0 + 1][:, x0 + 1]
        top = a + (b - a) * fx[None, :]
        bot = c + (d - c) * fx[None, :]
        out += amp * (top + (bot - top) * fy[:, None])
        total += amp
        amp *= 0.5
    return out / total


def encode_image(rgb):
    """rgb: (H,W,3) desired screen sRGB -> encoded via a 3D LUT-free per-unique-colour cache."""
    q = np.clip(np.round(rgb * 63), 0, 63).astype(np.int32)
    keys = q[..., 0] * 4096 + q[..., 1] * 64 + q[..., 2]
    uniq, inv = np.unique(keys, return_inverse=True)
    lut = np.array([encode(((k // 4096) / 63, ((k // 64) % 64) / 63, (k % 64) / 63)) for k in uniq])
    return lut[inv].reshape(rgb.shape)


def save(rgb, name):
    img = bpy.data.images.new(name, W, H, alpha=False)
    px = np.concatenate([rgb[::-1], np.ones((H, W, 1))], axis=2).astype(np.float32)  # Blender rows go bottom-up
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = os.path.join(OUT, f"{name}.png")
    img.file_format = "PNG"
    img.save()
    print("WROTE", img.filepath_raw)


def day():
    rows = gradient([(1.0, "#2f7fe0"), (0.45, "#6fb3f5"), (0.12, "#b9defc"), (0.02, "#ffe2c6"), (-0.05, "#cfe9ff"), (-1.0, "#9fd0f5")])
    rgb = np.repeat(rows[:, None, :], W, axis=1)
    elev = (1 - 2 * (np.arange(H) + 0.5) / H)[:, None]
    n = value_noise((H, W), 180, 5)
    band = np.exp(-((elev - 0.16) / 0.10) ** 2)  # clouds concentrate a bit above the horizon
    m = n * band
    lit = (m > 0.58).astype(float)
    shade = ((m > 0.54) & (m <= 0.58)).astype(float)
    white, grey = np.array(hexrgb("#ffffff")), np.array(hexrgb("#d9e4f7"))
    rgb = rgb * (1 - lit - shade)[..., None] + white * lit[..., None] + grey * shade[..., None]
    save(encode_image(rgb), "sky_day")


def night():
    rows = gradient([(1.0, "#0c1433"), (0.4, "#1b2a5c"), (0.08, "#3b3f7a"), (0.0, "#6a5a8e"), (-0.05, "#2a3366"), (-1.0, "#141c40")])
    rgb = np.repeat(rows[:, None, :], W, axis=1)
    elev = (1 - 2 * (np.arange(H) + 0.5) / H)[:, None]
    stars = (rng.random((H, W)) > 0.9985) & (elev > 0.08)
    big = (rng.random((H, W)) > 0.99975) & (elev > 0.1)
    rgb[stars] = hexrgb("#e9eeff")
    rgb[big] = hexrgb("#fff4c8")
    save(encode_image(rgb), "sky_night")


day()
night()
