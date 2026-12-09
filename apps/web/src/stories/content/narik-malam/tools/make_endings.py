"""Ilustrasi akhir Narik Malam (SVG 400x220) → assets/img/akhir/<id>.svg"""
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "img", "akhir")
os.makedirs(OUT, exist_ok=True)

def svg(body, sky):
    stops = "".join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in sky)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">{stops}</linearGradient>
<radialGradient id="glow"><stop offset="0" stop-color="#fff6d8" stop-opacity=".9"/><stop offset="1" stop-color="#fff6d8" stop-opacity="0"/></radialGradient></defs>
<rect width="400" height="220" fill="url(#sky)"/>{body}</svg>'''

def windows(x, y, cols, rows, w=8, h=7, gx=6, gy=7, lit="#ffe3a3", dark="#2a2f4a", every=3):
    out = []
    for r in range(rows):
        for c in range(cols):
            on = (r * 7 + c * 3) % every != 0
            out.append(f'<rect x="{x + c * (w + gx)}" y="{y + r * (h + gy)}" width="{w}" height="{h}" rx="1" fill="{lit if on else dark}"/>')
    return "".join(out)

def car(x, y, color="#1b2230", lights="#ffd27a"):
    return f'''<g transform="translate({x} {y})"><path d="M0 22 L6 8 Q9 2 16 2 L46 2 Q53 2 57 8 L66 14 Q74 15 76 22 L76 28 L0 28 Z" fill="{color}"/>
<rect x="12" y="6" width="18" height="9" rx="2" fill="#3c4a63"/><rect x="34" y="6" width="17" height="9" rx="2" fill="#3c4a63"/>
<circle cx="16" cy="29" r="6" fill="#0b0e14"/><circle cx="60" cy="29" r="6" fill="#0b0e14"/><rect x="71" y="18" width="5" height="4" rx="1" fill="{lights}"/></g>'''

scenes = {
    "subuh": svg(
        '<circle cx="300" cy="168" r="46" fill="#ffd36b" opacity=".85"/><circle cx="300" cy="168" r="80" fill="url(#glow)" opacity=".5"/>'
        '<path d="M0 170 L40 150 L70 160 L110 140 L150 160 L400 150 L400 220 L0 220Z" fill="#4b3a5e" opacity=".6"/>'
        '<rect x="120" y="70" width="130" height="110" fill="#2b2440"/><rect x="170" y="48" width="30" height="24" fill="#2b2440"/>'
        '<rect x="181" y="53" width="8" height="18" fill="#ff5a5f"/><rect x="176" y="58" width="18" height="8" fill="#ff5a5f"/>'
        + windows(130, 82, 8, 6, every=4) +
        '<rect x="168" y="150" width="34" height="30" fill="#ffe3a3" opacity=".8"/>'
        '<rect x="0" y="180" width="400" height="40" fill="#1d1a2a"/>' + car(214, 158, "#2c3546"),
        [(0, "#3d3c8c"), (.55, "#f08a6c"), (1, "#ffd08a")]),
    "tepat": svg(
        '<rect x="0" y="150" width="400" height="70" fill="#0d2a2a"/>'
        '<rect x="230" y="40" width="140" height="40" rx="6" fill="#0c3b2c" stroke="#22c27a" stroke-width="2"/>'
        '<text x="300" y="66" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="15" fill="#5fffb0">RUANG OPERASI</text>'
        '<circle cx="300" cy="60" r="90" fill="#22c27a" opacity=".08"/>'
        '<circle cx="120" cy="100" r="62" fill="#f3f1e8" stroke="#1c2b2b" stroke-width="6"/>'
        + "".join(f'<rect x="118" y="44" width="4" height="10" fill="#1c2b2b" transform="rotate({i*30} 120 100)"/>' for i in range(12)) +
        '<rect x="117" y="66" width="6" height="36" rx="3" fill="#1c2b2b" transform="rotate(57 120 100)"/>'
        '<rect x="118" y="52" width="4" height="50" rx="2" fill="#1c2b2b" transform="rotate(-30 120 100)"/>'
        '<rect x="118.5" y="46" width="3" height="56" rx="1" fill="#e04a4a" transform="rotate(330 120 100)"/><circle cx="120" cy="100" r="5" fill="#1c2b2b"/>'
        '<rect x="250" y="120" width="100" height="60" fill="#123c33"/><rect x="292" y="130" width="16" height="50" fill="#22c27a" opacity=".5"/>',
        [(0, "#0b1f24"), (1, "#123238")]),
    "kurang": svg(
        '<path d="M0 160 L400 140 L400 220 L0 220Z" fill="#2b3040"/><rect x="0" y="176" width="400" height="44" fill="#1c2030"/>'
        + car(50, 148, "#2a3242") +
        '<rect x="226" y="30" width="120" height="170" rx="16" fill="#121a21" stroke="#3b4a57" stroke-width="3"/>'
        '<rect x="236" y="46" width="80" height="22" rx="8" fill="#1c3b2d"/><rect x="246" y="76" width="90" height="22" rx="8" fill="#1c3b2d"/>'
        '<rect x="236" y="106" width="70" height="22" rx="8" fill="#1c3b2d"/><rect x="256" y="136" width="80" height="22" rx="8" fill="#22c27a"/>'
        '<text x="296" y="152" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="11" fill="#04150c">bro</text>',
        [(0, "#55607e"), (.6, "#a3a7bd"), (1, "#c9b9a6")]),
    "aman": svg(
        '<path d="M200 96 L160 220 L240 220Z" fill="#3a3a52"/><path d="M200 96 L198 220 L202 220Z" fill="#d9d2a8" opacity=".6"/>'
        '<path d="M0 110 L200 96 L400 110 L400 220 L0 220Z" fill="#2a2b3d" opacity=".7"/>'
        '<path d="M0 150 Q200 120 400 150 L400 220 L0 220Z" fill="#141824"/>'
        '<rect x="140" y="150" width="120" height="58" rx="4" fill="#e8dcc0" transform="rotate(-6 200 180)"/>'
        '<path d="M140 150 L200 182 L260 150" fill="none" stroke="#c5b48f" stroke-width="3" transform="rotate(-6 200 180)"/>'
        '<text x="200" y="196" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="16" fill="#4a3d22" transform="rotate(-6 200 180)">Rp 250.000</text>',
        [(0, "#2b2c55"), (.6, "#6e5a8a"), (1, "#b48a8a")]),
    "biasa": svg(
        '<path d="M200 100 L60 220 L340 220Z" fill="#161a22"/><path d="M200 100 L196 220 L204 220Z" fill="#3a3f4a"/>'
        + "".join(f'<g><rect x="{200 + d * (20 + i * 46)}" y="{100 - i * 20}" width="{2 + i}" height="{30 + i * 26}" fill="#2a2f3a"/>'
                  f'<path d="M{200 + d * (20 + i * 46)} {100 - i * 20} l{-d * (30 + i * 16)} {80 + i * 30} l{d * (60 + i * 30)} 0Z" fill="#ffd27a" opacity=".07"/>'
                  f'<circle cx="{200 + d * (20 + i * 46)}" cy="{100 - i * 20}" r="{3 + i}" fill="#ffd27a"/></g>' for i in range(4) for d in (-1, 1)) +
        '<rect x="188" y="150" width="6" height="3" fill="#ff3b3b"/><rect x="206" y="150" width="6" height="3" fill="#ff3b3b"/>'
        '<circle cx="200" cy="152" r="18" fill="#ff3b3b" opacity=".08"/>',
        [(0, "#05070c"), (1, "#111521")]),
}
for k, v in scenes.items():
    open(os.path.join(OUT, k + ".svg"), "w").write(v)
print("ok:", ", ".join(scenes))
