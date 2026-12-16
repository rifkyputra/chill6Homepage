"""Colour helpers shared by the Lounge builders (plain Python, no bpy).

The Lounge world sets worldkit's `toneMapping` to `none`, so what is stored is what shows: a palette
colour (sRGB) is stored as its linear value and the renderer encodes it back to the same sRGB.
(Before worldkit had that setting, colours were pre-distorted with inverse ACES and divided by a
headroom of 2; that is gone.)
"""


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_to_srgb(c):
    c = max(0.0, c)
    return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def screen(srgb):
    """Linear value to store so that the screen shows `srgb` (toneMapping none)."""
    return tuple(srgb_to_linear(min(1.0, max(0.0, c))) for c in srgb)
