"""Ikon PWA Kembalian: struk kasir dengan garis merah pemindai, latar malam."""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "icons")
os.makedirs(OUT, exist_ok=True)

def icon(size, safe=1.0, rounded=True):
    s = 4 * size
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, s, s], radius=int(s * 0.22) if rounded else 0, fill=255)
    img.paste(Image.new("RGBA", (s, s), (14, 16, 19, 255)), (0, 0), mask)
    d = ImageDraw.Draw(img)
    k = s * safe
    o = (s - k) / 2
    P = lambda x, y: (o + x * k, o + y * k)
    # Struk dengan tepi bergerigi di bawah
    x0, x1, y0, y1 = 0.27, 0.73, 0.16, 0.80
    d.rectangle([P(x0, y0), P(x1, y1)], fill=(244, 240, 230, 255))
    n = 6
    w = (x1 - x0) / n
    for i in range(n):
        d.polygon([P(x0 + i * w, y1), P(x0 + (i + 0.5) * w, y1 + 0.05), P(x0 + (i + 1) * w, y1)], fill=(244, 240, 230, 255))
    for j, ln in enumerate([0.30, 0.40, 0.50]):
        d.rounded_rectangle([P(0.34, ln), P(0.66 - 0.08 * (j % 2), ln + 0.035)], radius=int(k * 0.01), fill=(60, 54, 46, 255))
    d.rounded_rectangle([P(0.34, 0.63), P(0.66, 0.68)], radius=int(k * 0.01), fill=(35, 32, 27, 255))
    # Garis pemindai merah
    d.rounded_rectangle([P(0.12, 0.555), P(0.88, 0.585)], radius=int(k * 0.015), fill=(255, 91, 79, 255))
    return img.resize((size, size), Image.LANCZOS)

icon(192).save(os.path.join(OUT, "icon-192.png"))
icon(512).save(os.path.join(OUT, "icon-512.png"))
icon(512, safe=0.72, rounded=False).save(os.path.join(OUT, "icon-maskable-512.png"))
icon(180, rounded=False).save(os.path.join(OUT, "apple-touch-icon.png"))
