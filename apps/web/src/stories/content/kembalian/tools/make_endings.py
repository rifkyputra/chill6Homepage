"""Ilustrasi akhir Kembalian (SVG 400x220) → assets/img/akhir/<id>.svg"""
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "img", "akhir")
os.makedirs(OUT, exist_ok=True)
FONT = 'font-family="ui-monospace,Menlo,monospace"'

def svg(body, bg):
    stops = "".join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in bg)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">{stops}</linearGradient>
<radialGradient id="glow"><stop offset="0" stop-color="#fff3c4" stop-opacity=".9"/><stop offset="1" stop-color="#fff3c4" stop-opacity="0"/></radialGradient></defs>
<rect width="400" height="220" fill="url(#bg)"/>{body}</svg>'''

def receipt(x, y, w, h, rot=0, lines=6, fill="#f4f0e6", ink="#5b5448"):
    teeth = "".join(f"L{x + (i + 0.5) * w / 8:.1f} {y + h + 6} L{x + (i + 1) * w / 8:.1f} {y + h} " for i in range(8))
    rows = "".join(f'<rect x="{x + 12}" y="{y + 16 + i * 14}" width="{w - 24 - (i % 3) * 14}" height="5" rx="2" fill="{ink}" opacity=".55"/>' for i in range(lines))
    return f'<g transform="rotate({rot} {x + w / 2} {y + h / 2})"><path d="M{x} {y} H{x + w} V{y + h} {teeth}Z" fill="{fill}"/>{rows}</g>'

def note(x, y, w, h, color, label, rot=0, value=""):
    return (f'<g transform="rotate({rot} {x + w / 2} {y + h / 2})"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="4" fill="{color}"/>'
            f'<rect x="{x + 6}" y="{y + 6}" width="{w - 12}" height="{h - 12}" rx="3" fill="none" stroke="#fff" stroke-opacity=".35"/>'
            f'<circle cx="{x + w * 0.72}" cy="{y + h / 2}" r="{h * 0.26}" fill="#fff" opacity=".22"/>'
            f'<text x="{x + 12}" y="{y + h - 12}" {FONT} font-weight="700" font-size="15" fill="#fff" opacity=".9">{value}</text></g>')

counter = '<rect x="0" y="0" width="400" height="220" fill="#24272d"/><rect x="0" y="0" width="400" height="220" fill="url(#bg)" opacity=".6"/>'

scenes = {
    "terang": svg(
        '<circle cx="320" cy="40" r="70" fill="url(#glow)" opacity=".5"/>'
        '<rect x="70" y="58" width="260" height="122" fill="#e9e4d8"/><rect x="70" y="58" width="260" height="30" fill="#d8443a"/>'
        f'<text x="200" y="80" text-anchor="middle" {FONT} font-weight="700" font-size="17" fill="#fff">SERBA 24</text>'
        '<rect x="86" y="98" width="228" height="82" fill="#ffe7a6" opacity=".85"/><path d="M200 98 V180" stroke="#c9c2b2" stroke-width="4"/>'
        + "".join(f'<rect x="{96 + i * 22}" y="{110 + (i % 2) * 6}" width="14" height="{40 - (i % 3) * 8}" rx="2" fill="#c98f5a" opacity=".45"/>' for i in range(10)) +
        '<circle cx="200" cy="94" r="5" fill="#fff6cf"/><circle cx="200" cy="94" r="34" fill="url(#glow)"/>'
        '<rect x="0" y="180" width="400" height="40" fill="#3a3550"/>'
        '<g fill="#d8443a"><rect x="112" y="166" width="26" height="4" rx="1"/><rect x="114" y="170" width="3" height="16"/><rect x="133" y="170" width="3" height="16"/><rect x="112" y="150" width="4" height="18"/>'
        '<rect x="262" y="166" width="26" height="4" rx="1"/><rect x="264" y="170" width="3" height="16"/><rect x="283" y="170" width="3" height="16"/><rect x="284" y="150" width="4" height="18"/></g>',
        [(0, "#3d3c8c"), (.55, "#e88b72"), (1, "#ffd08a")]),
    "kembalian": svg(
        counter + receipt(80, 30, 150, 160, rot=-6, lines=9)
        + note(170, 70, 170, 78, "#2f6fb5", "", rot=8, value="50.000")
        + note(190, 110, 150, 70, "#7b4fa0", "", rot=-4, value="10.000")
        + note(150, 140, 140, 64, "#9a6a3a", "", rot=3, value="5.000"),
        [(0, "#14161a"), (1, "#2c3037")]),
    "sp2": svg(
        counter + receipt(40, 40, 120, 140, rot=-10, lines=7)
        + '<g transform="rotate(4 270 110)"><rect x="180" y="28" width="180" height="160" fill="#fbfaf6"/>'
        f'<text x="270" y="60" text-anchor="middle" {FONT} font-weight="700" font-size="14" fill="#23201b">SURAT PERINGATAN</text>'
        f'<text x="270" y="84" text-anchor="middle" {FONT} font-weight="700" font-size="22" fill="#b3261e">II</text>'
        + "".join(f'<rect x="196" y="{100 + i * 13}" width="{148 - (i % 2) * 30}" height="4" rx="2" fill="#8d877b"/>' for i in range(5)) +
        '<path d="M290 176 q10 -14 20 0 t20 0" fill="none" stroke="#2a4ea0" stroke-width="2"/></g>'
        '<g transform="rotate(-24 120 186)"><rect x="70" y="176" width="100" height="22" rx="10" fill="#e9b48a"/><rect x="104" y="178" width="32" height="18" rx="3" fill="#f6d9c0"/></g>',
        [(0, "#14161a"), (1, "#2c3037")]),
    "pas": svg(
        counter + receipt(120, 22, 160, 170, rot=2, lines=0, fill="#eef0ef")
        + f'<g transform="rotate(2 200 107)"><text x="200" y="96" text-anchor="middle" font-family="cursive,serif" font-size="26" fill="#1d2b6b">0812-</text>'
        f'<text x="200" y="128" text-anchor="middle" font-family="cursive,serif" font-size="26" fill="#1d2b6b">7730-91..</text>'
        '<path d="M150 146 q50 10 100 -4" fill="none" stroke="#1d2b6b" stroke-width="2"/></g>'
        '<rect width="400" height="220" fill="#3b6fd1" opacity=".12"/>',
        [(0, "#0e1320"), (1, "#202838")]),
    "biasa": svg(
        '<rect x="0" y="0" width="400" height="220" fill="#1a2330"/>'
        + "".join(f'<rect x="{i * 52 - 10}" y="{120 - (i % 3) * 20}" width="44" height="{100 + (i % 3) * 20}" fill="#121924"/>' for i in range(9)) +
        '<rect x="0" y="0" width="400" height="220" fill="#9fc3e6" opacity=".10"/><path d="M0 40 L400 -10 L400 30 L0 80Z" fill="#fff" opacity=".06"/>'
        '<g transform="rotate(-2 200 110)"><rect x="130" y="24" width="140" height="178" fill="#f7f4ea"/>'
        f'<text x="200" y="54" text-anchor="middle" {FONT} font-weight="700" font-size="22" fill="#b3261e">DICARI</text>'
        '<rect x="152" y="64" width="96" height="84" fill="#d9d4c6"/><circle cx="200" cy="92" r="16" fill="#6b6357"/>'
        '<path d="M168 148 q32 -46 64 0Z" fill="#f2c230"/>'
        + "".join(f'<rect x="148" y="{160 + i * 10}" width="{104 - (i % 2) * 24}" height="4" rx="2" fill="#8d877b"/>' for i in range(3)) +
        '<rect x="186" y="18" width="28" height="12" fill="#e8e3c8" opacity=".8"/></g>',
        [(0, "#0f1520"), (1, "#1a2330")]),
}
for k, v in scenes.items():
    with open(os.path.join(OUT, k + ".svg"), "w") as f:
        f.write(v)
print("ok", sorted(scenes))
