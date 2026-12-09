"""Ikon PWA Narik Malam: rute hijau berbelok, titik jemput/antar, mobil biru, latar malam."""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "icons")
os.makedirs(OUT, exist_ok=True)

def icon(size, safe=1.0, rounded=True):
    s = 4 * size
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s, s], radius=int(s * 0.22) if rounded else 0, fill=255)
    img.paste(Image.new("RGBA", (s, s), (12, 17, 22, 255)), (0, 0), mask)
    d = ImageDraw.Draw(img)
    k = s * safe
    o = (s - k) / 2
    P = lambda x, y: (o + x * k, o + y * k)
    w = int(k * 0.09)
    d.line([P(0.16, 0.69), P(0.44, 0.69), P(0.44, 0.34), P(0.84, 0.34)], fill=(34, 194, 122, 255), width=w, joint="curve")
    def dot(x, y, r, fill, outline=None):
        cx, cy = P(x, y); r *= k
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill, outline=outline, width=int(k * 0.03) if outline else 0)
    dot(0.16, 0.69, 0.09, (34, 194, 122, 255))
    dot(0.84, 0.34, 0.09, (255, 90, 95, 255))
    dot(0.44, 0.52, 0.1, (90, 169, 255, 255), (255, 255, 255, 255))
    return img.resize((size, size), Image.LANCZOS)

icon(192).save(os.path.join(OUT, "icon-192.png"))
icon(512).save(os.path.join(OUT, "icon-512.png"))
icon(512, safe=0.72, rounded=False).save(os.path.join(OUT, "icon-maskable-512.png"))
icon(180, rounded=False).save(os.path.join(OUT, "apple-touch-icon.png"))
print("ikon dibuat")
