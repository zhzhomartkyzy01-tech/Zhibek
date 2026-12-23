import os
OUT = '/home/user/Zhibek/card/variants'

TEXT = '''
<p class="from">Құпия Сантадан</p>
<h1>Құрметті Мадияр мырза!</h1>
<p class="sub">Жаңа жыл мерекесімен шын жүректен құттықтаймын!</p>
{rule}
<p>Сіздің адалдығыңыз бен кішіпейілділігіңіз, жанашыр көңіліңіз бен әр адамға деген құрметіңіз айналаңыздағылардың бәріне үлгі. Сіз сияқты ізгі жанның қасымызда болуы&nbsp;— біз үшін үлкен бақыт әрі мақтаныш.</p>
<p>Келер жылы Сізге зор денсаулық, отбасыңызға амандық, шаңырағыңызға береке мен ырыс тілеймін. Ниетіңіз қабыл, жолыңыз ашық болып, адал еңбегіңіздің жемісін көре беріңіз.</p>
<p>Жаңа жыл Сізге тек жақсылық пен қуаныш, тыныштық пен шуақты күндер сыйласын!</p>
<div class="sign"><em>Ізгі ниетпен,</em><b>Құпия Санта</b></div>
'''

BASE_CSS = '''
@page{size:A4 landscape;margin:0}
*{box-sizing:border-box}
html,body{margin:0;width:297mm;height:210mm;background:#fff;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:500 22.5px/1.42 "Cormorant Garamond",Georgia,serif}
.sheet{position:relative;width:297mm;height:210mm;overflow:hidden}
.deco{position:absolute;inset:0;width:297mm;height:210mm}
.body{position:absolute;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.from{font:500 18px/1 "Cormorant SC",serif;letter-spacing:.06em;margin:0 0 2.5mm}
h1{font:600 54px/1.05 "Cormorant Garamond",serif;margin:0 0 1.5mm}
.sub{font:italic 500 26px/1.3 "Cormorant Garamond",serif;margin:0}
p{margin:0 0 2mm;text-wrap:balance}
.sign{margin-top:2.5mm}
.sign em{display:block;font-size:20px}
.sign b{font:600 29px/1.25 "Cormorant Garamond",serif}
'''

FONTS = '<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Cormorant+SC:wght@500;600&display=swap" rel="stylesheet">'

def page(title, css, deco, body_style, rule, extra_top='', extra_bottom=''):
    return f'''<!DOCTYPE html>
<html lang="kk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>{FONTS}<style>{BASE_CSS}{css}</style></head>
<body><div class="sheet">
{deco}
<div class="body" style="{body_style}">{extra_top}{TEXT.format(rule=rule)}{extra_bottom}</div>
</div></body></html>'''

# ---------- shared ornaments ----------
# ram-horn (қошқар мүйіз) unit drawn in a 40x45 box, base at bottom centre
HORN = ('<path d="M20 44 V27 C20 13 9 7 5 14 C2 19.5 7.5 24.5 11.5 21 C14.3 18.4 11.6 14.6 8.8 16.6"/>'
        '<path d="M20 27 C20 13 31 7 35 14 C38 19.5 32.5 24.5 28.5 21 C25.7 18.4 28.4 14.6 31.2 16.6"/>'
        '<path d="M13 44 Q20 37 27 44"/><path d="M20 6 l-3 4 l3 4 l3 -4z"/>')

# ===================== A. Kazakh ornament =====================
def variant_a():
    s = 0.2  # horn scale -> 8 x 9 mm
    unit = f'<g transform="scale({s})">{HORN}</g>'
    unit_down = f'<g transform="translate(8 9) rotate(180) scale({s})">{HORN}</g>'
    cell = f'{unit}<g transform="translate(8 0)">{unit_down}</g>'
    rosette = ''.join(f'<g transform="rotate({a}) translate(-4 -9.6) scale({s})">{HORN}</g>' for a in (0, 90, 180, 270))
    corners = ''.join(
        f'<g transform="translate({x} {y})"><rect x="-8" y="-8" width="16" height="16" fill="#fff" stroke="#000" stroke-width=".5"/>'
        f'<rect x="-6.6" y="-6.6" width="13.2" height="13.2" fill="none" stroke="#000" stroke-width=".25"/>'
        f'<g transform="scale(.62)">{rosette}</g><circle r=".9" fill="#000"/></g>'
        for x, y in ((18, 18), (279, 18), (18, 192), (279, 192)))
    # big top medallion
    medal = (f'<g transform="translate(148.5 18)"><rect x="-17" y="-8" width="34" height="16" fill="#fff"/>'
             f'<path d="M-17 0 L-9 -8 H9 L17 0 L9 8 H-9Z" fill="#fff" stroke="#000" stroke-width=".5"/>'
             f'<path d="M-14.8 0 L-8.2 -6.6 H8.2 L14.8 0 L8.2 6.6 H-8.2Z" fill="none" stroke="#000" stroke-width=".25"/>'
             f'<g transform="translate(-4 -4.6) scale(.2)">{HORN}</g>'
             f'<g transform="translate(-12.5 0) rotate(-90) translate(-3 -4.5) scale(.15)">{HORN}</g>'
             f'<g transform="translate(12.5 0) rotate(90) translate(-3 -4.5) scale(.15)">{HORN}</g></g>')
    medal_b = medal.replace('translate(148.5 18)', 'translate(148.5 192)')
    deco = f'''<svg class="deco" viewBox="0 0 297 210" fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">
<defs>
 <pattern id="ph" patternUnits="userSpaceOnUse" x="140.5" y="13.5" width="16" height="9"><g stroke-width="1.8">{cell}</g></pattern>
 <pattern id="ph2" patternUnits="userSpaceOnUse" x="140.5" y="187.5" width="16" height="9"><g stroke-width="1.8">{cell}</g></pattern>
 <pattern id="pv" patternUnits="userSpaceOnUse" x="13.5" y="97" width="9" height="16"><g stroke-width="1.8" transform="translate(9 0) rotate(90)">{cell}</g></pattern>
 <pattern id="pv2" patternUnits="userSpaceOnUse" x="274.5" y="97" width="9" height="16"><g stroke-width="1.8" transform="translate(9 0) rotate(90)">{cell}</g></pattern>
</defs>
<rect x="8" y="8" width="281" height="194" stroke-width="1.1"/>
<rect x="10" y="10" width="277" height="190" stroke-width=".3"/>
<rect x="13.5" y="13.5" width="270" height="9" fill="url(#ph)" stroke="none"/>
<rect x="13.5" y="187.5" width="270" height="9" fill="url(#ph2)" stroke="none"/>
<rect x="13.5" y="13.5" width="9" height="183" fill="url(#pv)" stroke="none"/>
<rect x="274.5" y="13.5" width="9" height="183" fill="url(#pv2)" stroke="none"/>
<rect x="13" y="13" width="271" height="184" stroke-width=".5"/>
<rect x="23" y="23" width="251" height="164" stroke-width=".5"/>
<rect x="25" y="25" width="247" height="160" stroke-width=".25"/>
{medal}{medal_b}{corners}
</svg>'''
    rule = ('<svg style="width:60mm;height:7mm;margin:2.5mm 0" viewBox="0 0 120 14" fill="none" stroke="#000" stroke-linecap="round">'
            '<path d="M4 7 H44 M76 7 H116" stroke-width=".8"/>'
            f'<g transform="translate(51 -1) scale(.4)" stroke-width="2.4">{HORN}</g>'
            '<circle cx="47" cy="7" r="1" fill="#000"/><circle cx="73" cy="7" r="1" fill="#000"/></svg>')
    return page('Мадияр мырзаға ашықхат — ою-өрнек', '', deco,
                'inset:27mm 30mm 27mm 30mm', rule)

# ===================== B. Classic wreath & monogram =====================
def variant_b():
    import math
    R = 15
    LEAF = 'M0 0 C1.7 -1.7 1.7 -4.3 0 -6 C-1.7 -4.3 -1.7 -1.7 0 0Z'
    side = []
    n = 10
    for i in range(n):
        th = math.radians(258 - i * (150 / (n - 1)))
        x, y = R * math.cos(th), -R * math.sin(th)
        d = math.degrees(math.atan2(math.cos(th), math.sin(th))) + 90
        sc = 1 - i * 0.035
        for off in (-38, 38):
            side.append(f'<g transform="translate({x:.2f} {y:.2f}) rotate({d+off:.1f}) scale({sc:.2f})"><path d="{LEAF}" stroke-width=".3"/><path d="M0 -.5 V-5" stroke-width=".15"/></g>')
    t0, t1 = math.radians(258), math.radians(100)
    side.append(f'<path d="M{R*math.cos(t0):.2f} {-R*math.sin(t0):.2f} A{R} {R} 0 0 1 {R*math.cos(t1):.2f} {-R*math.sin(t1):.2f}" stroke-width=".4"/>')
    tip = math.radians(98)
    side.append(f'<g transform="translate({R*math.cos(tip):.2f} {-R*math.sin(tip):.2f}) rotate(80)"><path d="{LEAF}" stroke-width=".3"/></g>')
    half = ''.join(side)
    leaves = [half, f'<g transform="scale(-1 1)">{half}</g>']
    stem = ''
    bow = ('<g transform="translate(0 15.2)" stroke-width=".35"><path d="M0 0 C-3 -3 -6 -2 -5.5 0 C-6 2 -3 3 0 0Z M0 0 C3 -3 6 -2 5.5 0 C6 2 3 3 0 0Z" fill="#fff"/>'
           '<path d="M0 0 C-1 2 -3 4 -4.5 6 M0 0 C1 2 3 4 4.5 6"/><circle r=".9" fill="#000"/></g>')
    wreath = f'<g transform="translate(148.5 36)" fill="none" stroke="#000">{stem}{"".join(leaves)}{bow}</g>'
    mono = '<text x="148.5" y="41.6" text-anchor="middle" style="font:italic 500 19px Cormorant Garamond,serif" fill="#000" stroke="none">М</text>'

    def corner(tr):
        return (f'<g transform="{tr}" fill="none" stroke="#000" stroke-linecap="round">'
                '<path d="M16 50 V30 Q16 16 30 16 H50" stroke-width=".35"/>'
                '<path d="M50 16 C56 16 59 20 57 23.5 C55.5 26 51.5 25 52 22.5" stroke-width=".35"/>'
                '<path d="M16 50 C16 56 20 59 23.5 57 C26 55.5 25 51.5 22.5 52" stroke-width=".35"/>'
                '<path d="M22 22 C27 17 35 18 35 24 C35 28.5 29.5 29 29 25.5" stroke-width=".35"/>'
                '<path d="M22 22 C17 27 18 35 24 35 C28.5 35 29 29.5 25.5 29" stroke-width=".35"/>'
                '<path d="M22 22 L19 19" stroke-width=".35"/><path d="M17.5 17.5 l1.5 -1.5 l1.5 1.5 l-1.5 1.5z" fill="#000" stroke="none"/>'
                '<circle cx="40" cy="12" r=".7" fill="#000" stroke="none"/><circle cx="12" cy="40" r=".7" fill="#000" stroke="none"/>'
                '</g>')
    corners = (corner('translate(0 0)') + corner('translate(297 0) scale(-1 1)') +
               corner('translate(0 210) scale(1 -1)') + corner('translate(297 210) scale(-1 -1)'))
    deco = f'''<svg class="deco" viewBox="0 0 297 210" fill="none" stroke="#000">
<rect x="9" y="9" width="279" height="192" stroke-width="1.2"/>
<rect x="11.2" y="11.2" width="274.6" height="187.6" stroke-width=".3"/>
<path d="M60 16 H125 M172 16 H237 M60 194 H237 M16 60 V150 M281 60 V150" stroke-width=".35"/>
<path d="M125 16 l2 -1.2 l2 1.2 l-2 1.2z M168 16 l2 -1.2 l2 1.2 l-2 1.2z" fill="#000" stroke="none"/>
{corners}{wreath}{mono}
<g transform="translate(148.5 194)" stroke-width=".35"><rect x="-14" y="-3" width="28" height="6" fill="#fff" stroke="none"/>
<path d="M-12 0 C-8 -3 -4 -3 0 0 C4 3 8 3 12 0 M-12 0 C-8 3 -4 3 0 0 C4 -3 8 -3 12 0"/><circle r=".9" fill="#000"/></g>
</svg>'''
    rule = ('<svg style="width:70mm;height:5mm;margin:2.5mm 0" viewBox="0 0 140 10" fill="none" stroke="#000" stroke-linecap="round">'
            '<path d="M6 5 H52 M88 5 H134" stroke-width=".7"/>'
            '<path d="M55 5 C60 1 65 1 70 5 C75 9 80 9 85 5 M55 5 C60 9 65 9 70 5 C75 1 80 1 85 5" stroke-width=".8"/>'
            '<circle cx="70" cy="5" r="1.4" fill="#000"/></svg>')
    css = '.from{margin-top:0}'
    return page('Мадияр мырзаға ашықхат — классика', css, deco, 'inset:56mm 36mm 21mm 36mm', rule)

# ===================== C. Engraved fir garland =====================
def variant_c():
    import math, random
    random.seed(7)
    # garland: sagging curve across top, needles drawn along it
    def y_at(x):
        return 30 + 9 * math.sin(math.pi * (x - 14) / 269 * 3) ** 2 * 0 + 10 * (1 - ((x - 148.5) / 134.5) ** 2) * 0.0
    parts = []
    # three swags between hanging points
    pts = [14, 103.7, 193.3, 283]
    def swag(x0, x1, top=19, sag=13):
        out = []
        n = int((x1 - x0) / 1.6)
        for i in range(n + 1):
            u = i / n
            x = x0 + (x1 - x0) * u
            y = top + sag * 4 * u * (1 - u)
            out.append((x, y))
        return out
    curve_pts = []
    for a, b in zip(pts, pts[1:]):
        curve_pts += swag(a, b)
    d = 'M' + ' L'.join(f'{x:.2f} {y:.2f}' for x, y in curve_pts)
    parts.append(f'<path d="{d}" stroke-width=".5"/>')
    needles = []
    for i, (x, y) in enumerate(curve_pts):
        if i % 1: continue
        for k in range(3):
            a = random.uniform(0, 2 * math.pi)
            L = random.uniform(2.6, 4.6)
            needles.append(f'M{x:.2f} {y:.2f} l{L*math.cos(a):.2f} {L*math.sin(a)*0.8:.2f}')
    parts.append(f'<path d="{" ".join(needles)}" stroke-width=".22"/>')
    # hanging ornaments
    def bauble(x, y0, length, r, kind):
        y = y0 + length
        g = [f'<path d="M{x} {y0} V{y - r - 1.6}" stroke-width=".22"/>',
             f'<rect x="{x-1.4}" y="{y-r-1.8}" width="2.8" height="1.8" stroke-width=".3" fill="#fff"/>',
             f'<circle cx="{x}" cy="{y}" r="{r}" stroke-width=".4" fill="#fff"/>']
        if kind == 0:  # stripes
            for k in (-0.45, 0, 0.45):
                g.append(f'<path d="M{x - r*math.sqrt(1-k*k):.2f} {y + k*r:.2f} H{x + r*math.sqrt(1-k*k):.2f}" stroke-width=".25"/>')
        elif kind == 1:  # meridians
            g.append(f'<ellipse cx="{x}" cy="{y}" rx="{r*0.45:.2f}" ry="{r}" stroke-width=".25"/><path d="M{x} {y-r} V{y+r}" stroke-width=".25"/>')
        else:  # star
            pts_s = []
            for j in range(10):
                rr = r * (0.55 if j % 2 == 0 else 0.24)
                a = -math.pi / 2 + j * math.pi / 5
                pts_s.append(f'{x + rr*math.cos(a):.2f},{y + rr*math.sin(a):.2f}')
            g.append(f'<polygon points="{" ".join(pts_s)}" fill="#000" stroke="none"/>')
        # highlight hatch
        g.append(f'<path d="M{x + r*0.35:.2f} {y - r*0.75:.2f} A{r*0.8:.2f} {r*0.8:.2f} 0 0 1 {x + r*0.78:.2f} {y - r*0.1:.2f}" stroke-width=".2"/>')
        return ''.join(g)
    hangs = [(40, 14, 4.6, 0), (68, 22, 3.6, 1), (124, 10, 4.2, 2), (148.5, 14, 5.2, 0), (173, 10, 4.2, 2), (229, 22, 3.6, 1), (257, 14, 4.6, 0)]
    for x, L, r, k in hangs:
        # find y on curve
        y0 = min(curve_pts, key=lambda p: abs(p[0] - x))[1]
        parts.append(bauble(x, y0, L, r, k))
    # bows at hanging points
    for x in pts[1:-1]:
        parts.append(f'<g transform="translate({x} 19)" stroke-width=".35" fill="#fff"><path d="M0 0 C-3 -3 -6 -2 -5.5 0 C-6 2 -3 3 0 0Z M0 0 C3 -3 6 -2 5.5 0 C6 2 3 3 0 0Z"/>'
                     f'<path d="M0 0 C-1 2.5 -2.5 5 -4 7 M0 0 C1 2.5 2.5 5 4 7" fill="none"/><circle r="1" fill="#000"/></g>')
    # stars / snow dots scattered in the bottom
    snow = []
    for x, y, r in [(30, 180, 1.4), (52, 170, .9), (75, 186, 1.1), (222, 184, 1.1), (245, 171, .9), (268, 181, 1.4)]:
        snow.append(f'<g transform="translate({x} {y}) scale({r})" stroke-width="{.35/r:.2f}"><path d="M0 -3 V3 M-2.6 -1.5 L2.6 1.5 M2.6 -1.5 L-2.6 1.5"/></g>')
    deco = f'''<svg class="deco" viewBox="0 0 297 210" fill="none" stroke="#000" stroke-linecap="round">
<rect x="8" y="8" width="281" height="194" stroke-width=".9"/>
<rect x="10" y="10" width="277" height="190" stroke-width=".25"/>
{"".join(parts)}{"".join(snow)}
<g transform="translate(148.5 192)" stroke-width=".35"><path d="M-40 0 H-8 M8 0 H40"/><path d="M-5 0 l5 -2.5 l5 2.5 l-5 2.5z" fill="#000" stroke="none"/></g>
</svg>'''
    rule = ('<svg style="width:56mm;height:5mm;margin:2.5mm 0" viewBox="0 0 112 10" fill="none" stroke="#000" stroke-linecap="round">'
            '<path d="M4 5 H46 M66 5 H108" stroke-width=".7"/>'
            '<g transform="translate(56 5)" stroke-width=".8"><path d="M0 -4.5 V4.5 M-3.9 -2.25 L3.9 2.25 M3.9 -2.25 L-3.9 2.25"/></g></svg>')
    return page('Мадияр мырзаға ашықхат — шырша моншағы', '', deco, 'inset:50mm 34mm 18mm 34mm', rule)

for name, fn in (('a-oyu', variant_a), ('b-klassika', variant_b), ('c-girlyanda', variant_c)):
    open(os.path.join(OUT, name + '.html'), 'w').write(fn())
print('ok')

# ===================== D. Classic + garland =====================
def variant_d():
    import math
    html = variant_b()
    def swag(x0, y0, x1, y1, sag, n=70):
        return [(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + sag * 4 * u * (1 - u)) for u in (i / n for i in range(n + 1))]
    out = []
    for (x0, y0, x1, y1) in ((38, 21, 131, 33), (166, 33, 259, 21)):
        pts = swag(x0, y0, x1, y1, 11)
        out.append('<path d="M' + ' L'.join(f'{x:.2f} {y:.2f}' for x, y in pts) + '" stroke-width=".45"/>')
        nd = []
        for i in range(1, len(pts) - 1):
            (ax, ay), (bx, by) = pts[i - 1], pts[i + 1]
            t = math.atan2(by - ay, bx - ax)
            x, y = pts[i]
            if i % 2: continue
            for k, sgn in enumerate((1, -1)):
                L = 4.2 if (i // 2 + k) % 2 else 3.4
                a = t + sgn * math.radians(42)
                nd.append(f'M{x:.2f} {y:.2f} q{L*0.55*math.cos(a-sgn*0.2):.2f} {L*0.55*math.sin(a-sgn*0.2):.2f} {L*math.cos(a):.2f} {L*math.sin(a):.2f}')
        out.append(f'<path d="{" ".join(nd)}" stroke-width=".24"/>')
        # baubles at 1/3 and 2/3
        for u, L, r, kind in ((0.36, 7, 3.0, 0), (0.68, 11, 3.6, 1)) if x0 < 148 else ((0.32, 11, 3.6, 1), (0.64, 7, 3.0, 0)):
            x, y = pts[int(u * (len(pts) - 1))]
            cy = y + L
            out.append(f'<path d="M{x:.2f} {y:.2f} V{cy - r - 1.3:.2f}" stroke-width=".2"/>')
            out.append(f'<rect x="{x-1.1:.2f}" y="{cy-r-1.4:.2f}" width="2.2" height="1.4" stroke-width=".25" fill="#fff"/>')
            out.append(f'<circle cx="{x:.2f}" cy="{cy:.2f}" r="{r}" stroke-width=".35" fill="#fff"/>')
            if kind == 0:
                for k in (-0.45, 0, 0.45):
                    w = r * math.sqrt(1 - k * k)
                    out.append(f'<path d="M{x-w:.2f} {cy+k*r:.2f} H{x+w:.2f}" stroke-width=".2"/>')
            else:
                out.append(f'<ellipse cx="{x:.2f}" cy="{cy:.2f}" rx="{r*0.45:.2f}" ry="{r}" stroke-width=".2"/>')
            out.append(f'<path d="M{x+r*0.3:.2f} {cy-r*0.72:.2f} A{r*0.8:.2f} {r*0.8:.2f} 0 0 1 {x+r*0.76:.2f} {cy-r*0.1:.2f}" stroke-width=".18"/>')
    garland = '<g fill="none" stroke="#000" stroke-linecap="round">' + ''.join(out) + '</g>'
    html = html.replace('</svg>', garland + '</svg>', 1)
    # remove the plain top lines + diamonds (garland replaces them)
    html = html.replace('M60 16 H125 M172 16 H237 M60 194', 'M60 194')
    html = html.replace('<path d="M125 16 l2 -1.2 l2 1.2 l-2 1.2z M168 16 l2 -1.2 l2 1.2 l-2 1.2z" fill="#000" stroke="none"/>', '')
    html = html.replace('классика</title>', 'классика мен шырша</title>')
    return html

open(os.path.join(OUT, 'd-klassika-girlyanda.html'), 'w').write(variant_d())
print('d ok')
