"""Ilustrasi akhir Nomor Tak Dikenal (SVG 400x220) → assets/img/akhir/<id>.svg"""
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "img", "akhir")
os.makedirs(OUT, exist_ok=True)
FONT = 'font-family="system-ui,sans-serif"'

def svg(body, sky):
    stops = "".join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in sky)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">{stops}</linearGradient>
<radialGradient id="glow"><stop offset="0" stop-color="#fff3c4" stop-opacity=".95"/><stop offset="1" stop-color="#fff3c4" stop-opacity="0"/></radialGradient></defs>
<rect width="400" height="220" fill="url(#bg)"/>{body}</svg>'''

def flask(x, y, color):
    return (f'<g transform="translate({x} {y})"><rect x="8" y="0" width="10" height="16" fill="#cfd6e6"/>'
            f'<path d="M8 16 L0 40 Q0 44 4 44 L22 44 Q26 44 26 40 L18 16Z" fill="#cfd6e6"/><path d="M3 32 L23 32 L26 40 Q26 44 22 44 L4 44 Q0 44 0 40Z" fill="{color}"/></g>')

def locker(x, y, num=None, lock=False, tint="#2b3350"):
    g = f'<g transform="translate({x} {y})"><rect width="44" height="120" rx="3" fill="{tint}" stroke="#151a2c" stroke-width="2"/>'
    g += "".join(f'<rect x="10" y="{10 + i * 6}" width="24" height="2" fill="#151a2c"/>' for i in range(4))
    if num: g += f'<text x="22" y="50" text-anchor="middle" {FONT} font-size="11" font-weight="700" fill="#ffd479">{num}</text>'
    if lock: g += '<rect x="28" y="62" width="12" height="11" rx="2" fill="#c9a24a"/><path d="M30 62 v-4 a4 4 0 0 1 8 0 v4" fill="none" stroke="#c9a24a" stroke-width="2"/>'
    return g + "</g>"

scenes = {
    "terang": svg(
        '<rect x="230" y="20" width="140" height="110" fill="#fff1c9"/><circle cx="300" cy="80" r="110" fill="url(#glow)"/>'
        '<path d="M230 75 H370 M300 20 V130" stroke="#d8c48e" stroke-width="5"/>'
        '<rect x="30" y="40" width="70" height="140" fill="#ffe6a8" opacity=".9"/><path d="M100 40 L140 52 L140 168 L100 180Z" fill="#c79b4e"/>'
        '<rect x="0" y="150" width="400" height="70" fill="#d8c6a0"/><rect x="150" y="140" width="230" height="14" fill="#7a5c36"/>'
        + flask(180, 96, "#58d39a") + flask(220, 96, "#6cb6ff") + flask(300, 96, "#ffb35c") +
        f'<text x="65" y="118" text-anchor="middle" {FONT} font-size="10" font-weight="700" fill="#7a5c36">LAB KIMIA 3</text>',
        [(0, "#ffe9b8"), (1, "#f2d49a")]),
    "setengah": svg(
        '<rect x="0" y="0" width="200" height="220" fill="#3a4a7a" opacity=".55"/><path d="M200 0 L400 0 L400 220 L200 220Z" fill="#0b0f1c"/>'
        '<path d="M60 0 L140 0 L180 220 L20 220Z" fill="#ffe7a8" opacity=".18"/>'
        '<rect x="160" y="40" width="80" height="140" fill="#20283f" stroke="#0b0f1c" stroke-width="3"/>'
        f'<text x="200" y="70" text-anchor="middle" {FONT} font-size="10" font-weight="700" fill="#9aa6c8">LAB KIMIA 3</text>'
        '<rect x="220" y="104" width="16" height="14" rx="2" fill="#c9a24a"/><path d="M223 104 v-5 a5 5 0 0 1 10 0 v5" fill="none" stroke="#c9a24a" stroke-width="2.5"/>'
        '<rect x="0" y="180" width="400" height="40" fill="#151a2c"/><circle cx="330" cy="40" r="16" fill="#e8ecff" opacity=".8"/>',
        [(0, "#1b2140"), (1, "#0e1222")]),
    "bungkam": svg(
        "".join(locker(20 + i * 52, 50, tint="#1f2438") for i in range(7) if i != 3) + locker(176, 50, "117", True, "#3a2030") +
        '<rect x="0" y="170" width="400" height="50" fill="#0b0c14"/><rect x="0" y="0" width="400" height="220" fill="#ff3b5c" opacity=".06"/>'
        '<circle cx="198" cy="118" r="40" fill="#ff3b5c" opacity=".08"/>',
        [(0, "#11121e"), (1, "#1a1424")]),
    "viral": svg(
        '<rect x="140" y="14" width="120" height="200" rx="18" fill="#0b1020" stroke="#4f6bff" stroke-width="3"/>'
        + "".join(f'<g transform="translate(150 {30 + i * 34})"><rect width="100" height="28" rx="8" fill="#1d2550" opacity="{1 - i * 0.12}"/>'
                  f'<circle cx="14" cy="14" r="8" fill="#4f6bff"/><rect x="28" y="8" width="{50 - i * 4}" height="4" rx="2" fill="#aab6ff"/><rect x="28" y="16" width="{60 - i * 6}" height="3" rx="1.5" fill="#6f7bb8"/></g>' for i in range(6)) +
        f'<circle cx="262" cy="20" r="16" fill="#ff3b4a"/><text x="262" y="25" text-anchor="middle" {FONT} font-size="12" font-weight="800" fill="#fff">99+</text>'
        + "".join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="#4f6bff" opacity=".35"/>' for x, y, r in [(70, 60, 10), (90, 150, 6), (320, 90, 12), (340, 170, 7), (50, 190, 5), (360, 40, 4)]),
        [(0, "#151a3a"), (1, "#0b1020")]),
}
for k, v in scenes.items():
    open(os.path.join(OUT, k + ".svg"), "w").write(v)
print("ok:", ", ".join(scenes))
