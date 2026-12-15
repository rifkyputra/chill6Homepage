"""Colour helpers shared by the Lounge builders (plain Python, no bpy).

worldkit renders through a post-processing ACES filmic tone map (three.js ACESFilmicToneMapping,
exposure 1). Unlit toon colours would come out pale and desaturated, so baked colours are
pre-compensated: palette (sRGB, what we want on screen) -> linear -> inverse ACES -> linear value to store.
"""

IN_MAT = ((0.59719, 0.35458, 0.04823), (0.07600, 0.90834, 0.01566), (0.02840, 0.13383, 0.83777))
OUT_MAT = ((1.60475, -0.53108, -0.07367), (-0.10208, 1.10813, -0.00605), (-0.00327, -0.07276, 1.07602))


def _mul(m, v):
    return tuple(sum(m[r][c] * v[c] for c in range(3)) for r in range(3))


def _inv(m):
    a, b, c = m[0]
    d, e, f = m[1]
    g, h, i = m[2]
    det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
    return (((e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det),
            ((f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det),
            ((d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det))


IN_INV, OUT_INV = _inv(IN_MAT), _inv(OUT_MAT)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_to_srgb(c):
    c = max(0.0, c)
    return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def _rrt_inv(y):
    # y = (v(v + 0.0245786) - 0.000090537) / (v(0.983729 v + 0.4329510) + 0.238081)
    y = min(max(y, 0.0), 0.985)
    a2 = y * 0.983729 - 1.0
    a1 = y * 0.4329510 - 0.0245786
    a0 = y * 0.238081 + 0.000090537
    disc = a1 * a1 - 4 * a2 * a0
    return (-a1 - disc ** 0.5) / (2 * a2)


def aces(lin):
    v = _mul(IN_MAT, tuple(x / 0.6 for x in lin))
    v = tuple((x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081) for x in v)
    return tuple(min(1.0, max(0.0, x)) for x in _mul(OUT_MAT, v))


def screen(srgb):
    """Linear value to store so that worldkit's ACES output shows `srgb` (clamped where unreachable)."""
    target = tuple(srgb_to_linear(c) for c in srgb)
    u = _mul(OUT_INV, target)
    v = tuple(_rrt_inv(x) for x in u)
    x = _mul(IN_INV, v)
    return tuple(max(0.0, c * 0.6) for c in x)


# glTF COLOR_0 is exported as normalized ushort (max 1.0), but ACES needs linear values above 1 for
# bright, saturated colours. Stored colours are divided by HEADROOM and the scene script multiplies
# every Toon/Glow/Outline material colour by HEADROOM on the client (apps/scene/script.js).
HEADROOM = 2.0


def stored(srgb):
    return tuple(min(1.0, c / HEADROOM) for c in screen(srgb))
