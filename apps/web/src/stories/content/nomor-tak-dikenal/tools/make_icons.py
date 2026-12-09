"""Gambar ikon PWA (PNG) dengan Pillow: gelembung chat biru berisi '?' di latar malam."""
from PIL import Image, ImageDraw, ImageFont
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "icons")
os.makedirs(OUT, exist_ok=True)

def font(size):
    for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"]:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

def icon(size, safe=1.0, rounded=True):
    s = 4 * size  # gambar besar lalu diperkecil agar halus
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    bg = Image.new("RGBA", (s, s))
    bd = ImageDraw.Draw(bg)
    for y in range(s):  # gradien malam
        t = y / s
        bd.line([(0, y), (s, y)], fill=(int(11 + 12 * t), int(16 + 11 * t), int(32 + 19 * t), 255))
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s, s], radius=int(s * 0.22) if rounded else 0, fill=255)
    img.paste(bg, (0, 0), mask)
    k = s * safe
    o = (s - k) / 2
    def P(x, y):
        return (o + x * k, o + y * k)
    d.rounded_rectangle([P(0.16, 0.24), P(0.84, 0.70)], radius=int(k * 0.1), fill=(79, 107, 255, 255))
    d.polygon([P(0.28, 0.66), P(0.28, 0.84), P(0.46, 0.68)], fill=(79, 107, 255, 255))
    f = font(int(k * 0.36))
    d.text(P(0.5, 0.47), "?", font=f, fill="white", anchor="mm")
    r = k * 0.075
    cx, cy = P(0.8, 0.24)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 59, 74, 255))
    return img.resize((size, size), Image.LANCZOS)

icon(192).save(os.path.join(OUT, "icon-192.png"))
icon(512).save(os.path.join(OUT, "icon-512.png"))
icon(512, safe=0.72, rounded=False).save(os.path.join(OUT, "icon-maskable-512.png"))
icon(180, rounded=False).save(os.path.join(OUT, "apple-touch-icon.png"))
print("ok")
