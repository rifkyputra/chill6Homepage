"""Potret tokoh (SVG, gaya flat yang seragam). Jalankan: python3 scripts/make_portraits.py"""
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "assets", "img", "tokoh")
os.makedirs(OUT, exist_ok=True)

def svg(name, label, body, bg1, bg2):
    s = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" role="img" aria-label="{label}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{bg1}"/><stop offset="1" stop-color="{bg2}"/></linearGradient></defs>
<rect width="120" height="120" fill="url(#bg)"/>
{body}
</svg>'''
    open(os.path.join(OUT, name + ".svg"), "w").write(s)

def face(skin, shade, eyes="open", brows="#2a1a12", mouth="neutral", y=0, ears=True):
    ey = 56 + y
    if eyes == "open":
        e = f'<ellipse cx="51" cy="{ey}" rx="2.6" ry="3.1" fill="#1d1410"/><ellipse cx="69" cy="{ey}" rx="2.6" ry="3.1" fill="#1d1410"/><circle cx="52" cy="{ey-1}" r=".8" fill="#fff"/><circle cx="70" cy="{ey-1}" r=".8" fill="#fff"/>'
    elif eyes == "tired":
        e = f'<ellipse cx="51" cy="{ey}" rx="2.6" ry="2.4" fill="#1d1410"/><ellipse cx="69" cy="{ey}" rx="2.6" ry="2.4" fill="#1d1410"/><path d="M47 {ey+4} q4 2 8 0 M65 {ey+4} q4 2 8 0" stroke="{shade}" stroke-width="1.2" fill="none"/>'
    else:  # narrow / smiling-eyes
        e = f'<path d="M47 {ey} q4 -3 8 0 M65 {ey} q4 -3 8 0" stroke="#1d1410" stroke-width="2" fill="none" stroke-linecap="round"/>'
    m = {
        "neutral": f'<path d="M55 {73+y} q5 2 10 0" stroke="#7a3b2e" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
        "worried": f'<path d="M55 {74+y} q5 -2 10 0" stroke="#7a3b2e" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
        "smile": f'<path d="M53 {72+y} q7 5 14 0" stroke="#7a3b2e" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
        "smirk": f'<path d="M54 {73+y} q6 3 12 -2" stroke="#6a2f25" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
    }[mouth]
    ear = f'<ellipse cx="40.5" cy="{58+y}" rx="3.5" ry="5" fill="{skin}"/><ellipse cx="79.5" cy="{58+y}" rx="3.5" ry="5" fill="{skin}"/>' if ears else ""
    return f'''<rect x="52" y="{72+y}" width="16" height="18" fill="{shade}"/>
<ellipse cx="60" cy="{56+y}" rx="20" ry="23" fill="{skin}"/>
{ear}
{e}
<path d="M46 {50+y} q5 -3 10 -1 M64 {49+y} q5 -2 10 1" stroke="{brows}" stroke-width="2.2" fill="none" stroke-linecap="round"/>
<path d="M60 {59+y} q-2 6 1 7" stroke="{shade}" stroke-width="1.4" fill="none" stroke-linecap="round"/>
{m}
<ellipse cx="48" cy="{66+y}" rx="4" ry="2.2" fill="#e07a6a" fill-opacity=".18"/><ellipse cx="72" cy="{66+y}" rx="4" ry="2.2" fill="#e07a6a" fill-opacity=".18"/>'''

def shirt(color, collar="#ffffff", y=0):
    return f'''<path d="M14 120 C16 98 34 88 60 88 C86 88 104 98 106 120 Z" fill="{color}"/>
<path d="M50 88 L60 100 L70 88 L66 86 L60 94 L54 86 Z" fill="{collar}"/>'''

# ---- Nayla: hijab lilac, seragam putih, mata lelah tapi tegas ----
skin, shade = "#c98a5c", "#a96d45"
nayla = f'''<path d="M14 120 C16 98 34 88 60 88 C86 88 104 98 106 120 Z" fill="#f3f4f8"/>
<path d="M28 120 C26 96 30 70 34 52 C38 30 50 24 60 24 C70 24 82 30 86 52 C90 70 94 96 92 120 Z" fill="#8f86d6"/>
<path d="M60 24 C50 24 38 30 34 52 L36 60 C40 40 50 34 60 34 C70 34 80 40 84 60 L86 52 C82 30 70 24 60 24 Z" fill="#a39be2"/>
{face(skin, shade, eyes="tired", mouth="worried", ears=False).replace('<rect x="52" y="72" width="16" height="18" fill="#a96d45"/>','')}
<path d="M38 50 C40 36 50 32 60 32 C70 32 80 36 82 50 C76 42 68 40 60 40 C52 40 44 42 38 50 Z" fill="#8f86d6"/>
<path d="M40 70 C44 86 52 92 60 92 C68 92 76 86 80 70 L84 84 C78 96 70 100 60 100 C50 100 42 96 36 84 Z" fill="#8f86d6"/>
<circle cx="83" cy="84" r="2.2" fill="#ffd479"/>'''
svg("nayla", "Nayla", nayla, "#1c2340", "#2c2a52")

# ---- Raka: rambut rapi belah samping, kemeja putih, dasi abu, pin OSIS ----
skin, shade = "#c08055", "#9f6340"
raka = f'''{shirt("#f3f4f8", "#e6e8ef")}
<path d="M57 90 L63 90 L65 118 L60 120 L55 118 Z" fill="#6f7891"/>
<circle cx="84" cy="104" r="3.4" fill="#2f5fd0"/><circle cx="84" cy="104" r="1.4" fill="#ffd479"/>
{face(skin, shade, eyes="open", mouth="neutral")}
<path d="M39 52 C38 34 48 26 61 26 C74 26 83 34 81 52 C79 44 76 40 72 38 C64 42 52 42 44 38 C41 42 40 46 39 52 Z" fill="#17110e"/>
<path d="M44 38 C52 33 66 32 74 37 C68 35 58 36 50 40 Z" fill="#2c211b"/>'''
svg("raka", "Raka", raka, "#14254a", "#1e3a6e")

# ---- Bu Rina: hijab marun, kacamata bulat, blazer batik ----
skin, shade = "#d9a273", "#b88458"
batik = "".join(f'<circle cx="{x}" cy="{y}" r="2.2" fill="none" stroke="#e8c27a" stroke-width="1"/>' for x in range(22, 100, 12) for y in (106, 116) if 18 < x < 102)
rina = f'''<path d="M14 120 C16 98 34 88 60 88 C86 88 104 98 106 120 Z" fill="#6b3e1f"/>{batik}
<path d="M28 120 C26 96 30 70 34 52 C38 30 50 24 60 24 C70 24 82 30 86 52 C90 70 94 96 92 120 L80 120 C78 104 70 98 60 98 C50 98 42 104 40 120 Z" fill="#7a2639"/>
{face(skin, shade, eyes="open", mouth="neutral", ears=False).replace('<rect x="52" y="72" width="16" height="18" fill="#b88458"/>','')}
<path d="M38 50 C40 36 50 32 60 32 C70 32 80 36 82 50 C76 42 68 40 60 40 C52 40 44 42 38 50 Z" fill="#7a2639"/>
<path d="M40 70 C44 86 52 92 60 92 C68 92 76 86 80 70 L84 84 C78 96 70 100 60 100 C50 100 42 96 36 84 Z" fill="#7a2639"/>
<circle cx="51" cy="56" r="6.5" fill="none" stroke="#2b2320" stroke-width="1.8"/><circle cx="69" cy="56" r="6.5" fill="none" stroke="#2b2320" stroke-width="1.8"/>
<path d="M57.5 56 h5" stroke="#2b2320" stroke-width="1.8"/>'''
svg("rina", "Bu Rina", rina, "#2a1630", "#46203a")

# ---- Kak Dimas: rambut berantakan, hoodie zaitun, jambang tipis, mata lelah ----
skin, shade = "#a86a43", "#87502f"
stubble = "".join(f'<circle cx="{x}" cy="{y}" r=".55" fill="#3a2418" fill-opacity=".55"/>' for x, y in [(50,70),(53,73),(56,75),(60,76),(64,75),(67,73),(70,70),(52,68),(68,68),(58,78),(62,78),(55,77),(65,77)])
dimas = f'''<path d="M12 120 C14 96 32 86 60 86 C88 86 106 96 108 120 Z" fill="#4b5636"/>
<path d="M34 92 C40 84 50 82 60 82 C70 82 80 84 86 92 C80 98 70 100 60 100 C50 100 40 98 34 92 Z" fill="#3d4630"/>
<path d="M55 100 L54 116 M65 100 L66 116" stroke="#cfd5bd" stroke-width="1.6"/>
{face(skin, shade, eyes="tired", mouth="neutral")}
{stubble}
<path d="M38 54 C34 36 46 24 60 25 C76 25 86 36 82 54 C80 46 78 42 75 40 L72 46 L68 39 L63 44 L58 38 L53 44 L48 39 L44 46 C41 48 39 50 38 54 Z" fill="#1c1410"/>
<path d="M58 25 L54 18 L62 23 L66 17 L66 25 Z" fill="#1c1410"/>'''
svg("dimas", "Kak Dimas", dimas, "#2a2414", "#463a1c")

# ---- Pak Hendra: jas lab putih, kemeja biru, kacamata kotak, kumis, senyum tipis ----
skin, shade = "#c48b60", "#a06b44"
hendra = f'''<path d="M12 120 C14 96 32 86 60 86 C88 86 106 96 108 120 Z" fill="#eef0f3"/>
<path d="M48 88 L60 104 L72 88 L68 86 L60 96 L52 86 Z" fill="#5f86b8"/>
<path d="M48 88 L40 120 M72 88 L80 120" stroke="#c9ced8" stroke-width="2"/>
<path d="M58 98 L62 98 L63 118 L57 118 Z" fill="#7a1f2b"/>
<rect x="82" y="100" width="12" height="3" rx="1" fill="#3a6ea5"/>
{face(skin, shade, eyes="narrow", mouth="smirk")}
<path d="M51 68 q9 -4 18 0 q-3 3 -9 2 q-6 1 -9 -2 Z" fill="#2a2420"/>
<rect x="43.5" y="50.5" width="14" height="10" rx="2" fill="#bcd6ff" fill-opacity=".12" stroke="#111" stroke-width="1.8"/>
<rect x="62.5" y="50.5" width="14" height="10" rx="2" fill="#bcd6ff" fill-opacity=".12" stroke="#111" stroke-width="1.8"/>
<path d="M57.5 55 h5" stroke="#111" stroke-width="1.8"/>
<path d="M40 50 C38 38 44 32 50 31 C46 36 44 42 44 48 Z M80 50 C82 38 76 32 70 31 C74 36 76 42 76 48 Z" fill="#4a4440"/>
<path d="M44 36 C50 30 70 30 76 36 C70 33 50 33 44 36 Z" fill="#6a625c" fill-opacity=".7"/>'''
svg("hendra", "Pak Hendra", hendra, "#2a1418", "#40161e")

# ---- Nomor tidak dikenal: siluet + tanda tanya ----
unknown = '''<defs><radialGradient id="glow" cx=".5" cy=".45" r=".5"><stop offset="0" stop-color="#4f6bff" stop-opacity=".45"/><stop offset="1" stop-color="#4f6bff" stop-opacity="0"/></radialGradient></defs>
<circle cx="60" cy="54" r="40" fill="url(#glow)"/>
<path d="M14 120 C16 98 34 88 60 88 C86 88 104 98 106 120 Z" fill="#0d1120"/>
<ellipse cx="60" cy="54" rx="22" ry="26" fill="#0d1120"/>
<text x="60" y="65" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="700" fill="#8fa2ff">?</text>'''
svg("unknown", "Nomor tidak dikenal", unknown, "#0b1020", "#1a2142")
print("ok:", sorted(os.listdir(OUT)))
