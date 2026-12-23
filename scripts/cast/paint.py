"""Recolours the Rocketbox textures (MIT) for the Dume cast and packs accessories into one sheet per body.
Reads private/rocketbox/src, writes private/rocketbox/out. No photographs of real players are used anywhere here."""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC, OUT = 'private/rocketbox/src', 'private/rocketbox/out'
CAST = json.load(open('scripts/cast/cast.json'))
HOME = {'f101': 'Construction_Female_01', 'm004': 'Male_Adult_03', 'm111': 'Construction_Male_01', 'm112': 'Delivery_Male_01', 'm019': 'Male_Adult_16', 'f018': 'Female_Adult_15', 'f012': 'Female_Adult_12', 'm020': 'Male_Adult_20'}
os.makedirs(OUT, exist_ok=True)

def load(tex, kind, size=1024):
    p = f'{SRC}/{HOME[tex.split("_")[0]]}/{tex}_{kind}.png'
    im = Image.open(p) if os.path.exists(p) else Image.new('RGB', (size, size), (128, 128, 255) if kind == 'normal' else (60, 60, 60))
    im = im.convert('RGBA' if kind == 'color' and 'opacity' in tex else 'RGB')
    return np.asarray(im.resize((size, size), Image.LANCZOS), np.float32) / 255
def save(a, name): Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{OUT}/{name}.png')
def poly(pts, blur, size=1024):
    """Polygon in 0..680 grid units, feathered."""
    im = Image.new('L', (size, size), 0); d = ImageDraw.Draw(im)
    for p in (pts if isinstance(pts[0][0], (tuple, list)) else [pts]): d.polygon([(x * size / 680, y * size / 680) for x, y in p], fill=255)
    return np.asarray(im.filter(ImageFilter.GaussianBlur(blur)), np.float32) / 255
def lum(a): return a[..., :3] @ np.array([0.3, 0.59, 0.11], np.float32)
def mix(a, b, m): return a + (b - a) * m[..., None]
def rgb(h): return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)
def tint(a, colour, gain, gamma=1.0):
    """Keep the photographed detail, replace the colour."""
    l = np.clip(lum(a) * gain, 0, 1.6) ** gamma; return np.clip(l[..., None] * rgb(colour) * 1.0, 0, 1)
def hsv(a):
    mx, mn = a.max(-1), a.min(-1); d = mx - mn + 1e-6; r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h = np.where(mx == r, (g - b) / d % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    return h, d / (mx + 1e-6), mx
def soft(m, blur=1.2): return np.asarray(Image.fromarray((np.clip(m, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(blur)), np.float32) / 255
def grime(size, seed, amount):
    rng = np.random.default_rng(seed); out = np.zeros((size, size), np.float32)
    for o, w in ((8, .5), (32, .3), (128, .2)): out += w * np.asarray(Image.fromarray((rng.random((o, o)) * 255).astype(np.uint8)).resize((size, size), Image.BICUBIC), np.float32) / 255
    return 1 - amount * np.clip((out - 0.45) * 3, 0, 1)

HAIR_F = [[(0, 0), (308, 0), (300, 60), (245, 105), (212, 205), (165, 200), (138, 220), (140, 262), (0, 290)], [(340, 0), (680, 0), (680, 290), (548, 262), (545, 215), (510, 200), (478, 190), (425, 110), (372, 85), (340, 60)], [(400, 440), (680, 440), (680, 680), (400, 680)]]
HAIR_M = [[(0, 0), (340, 0), (340, 85), (290, 100), (252, 140), (240, 185), (186, 200), (140, 215), (140, 250), (0, 270)], [(340, 0), (680, 0), (680, 270), (540, 250), (540, 215), (495, 200), (445, 185), (430, 140), (395, 100), (340, 85)]]
BEARD = [(190, 215), (205, 255), (262, 262), (290, 247), (340, 242), (390, 247), (420, 262), (478, 255), (495, 215), (500, 290), (470, 350), (400, 385), (340, 392), (280, 385), (215, 350), (185, 290)]
TASH = [(282, 268), (300, 250), (325, 244), (342, 247), (360, 244), (384, 250), (402, 268), (396, 274), (378, 266), (342, 260), (306, 266), (288, 274)]
LIPS = [(302, 268), (342, 262), (380, 268), (372, 284), (342, 290), (310, 284)]

def beard_from(base, colour, gain, area, lo=0.30, hi=0.12, strength=1.0):
    d = load('m112_head', 'color'); l = lum(d); m = np.clip((lo - l) / (lo - hi), 0, 1) * poly(area, 6) * strength; m = soft(m, 0.7)
    return mix(base, tint(d, colour, gain, 0.8), m)

def mara():
    b = load('f101_body', 'color'); h, s, v = hsv(b)
    b = mix(b, tint(b, '#ff6a1c', 1.12, 1.1), soft((abs(h - 0.155) < 0.045) & (s > 0.5)))
    b = mix(b, tint(b, '#4a525e', 2.6, 0.9), soft((h > 0.52) & (h < 0.68) & (s > 0.35))); b *= grime(1024, 1, 0.22)[..., None]
    H = load('f101_head', 'color'); H = mix(H, H * np.array([0.90, 0.80, 0.74], np.float32), 1 - poly([(0, 400), (240, 560), (240, 680), (0, 680)], 3)); H = mix(H, tint(H, '#4a2f20', 1.15, 1.7), poly(HAIR_F, 5)); return b, H
def vic():
    b = load('m004_body', 'color'); h, s, v = hsv(b); suit = poly([(200, 0), (480, 0), (480, 680), (0, 680), (0, 300), (200, 300)], 1); y = np.linspace(0, 680, 1024)[:, None]
    area = np.zeros((1024, 1024), np.float32); area[:625 * 1024 // 680, :] = 1; area[565 * 1024 // 680:, :205 * 1024 // 680] = 0; area[565 * 1024 // 680:, 475 * 1024 // 680:] = 0; area[:290 * 1024 // 680, :205 * 1024 // 680] = 0; area[:290 * 1024 // 680, 470 * 1024 // 680:] = 0; cloth = area * (s < 0.42)
    b = mix(b, tint(b, '#7a1530', 2.7, 1.05), soft(cloth)); b = mix(b, tint(b, '#d8cfc4', 3.0, 0.7), soft((s > 0.5) & (v < 0.62) & ((h > 0.92) | (h < 0.02)))); b *= 0.95
    H = load('m004_head', 'color'); H = mix(H, tint(H, '#b9b6b4', 1.7, 1.5), poly(HAIR_M, 6)); H = mix(H, H * np.array([1.0, 0.93, 0.86], np.float32), np.ones((1024, 1024), np.float32)); H = beard_from(H, '#8d8781', 4.2, TASH, 0.42, 0.2); return b, H
def len_():
    b = load('m111_body', 'color'); h, s, v = hsv(b); b[...] = b * np.array([0.86, 0.86, 0.9], np.float32); b *= grime(1024, 3, 0.3)[..., None]; return b, load('m111_head', 'color')
def boone():
    b = load('m112_body', 'color'); h, s, v = hsv(b); b = mix(b, tint(b, '#2c4778', 2.3, 0.95), soft(((h > 0.93) | (h < 0.04)) & (s > 0.55))); b *= grime(1024, 4, 0.2)[..., None]; H = load('m112_head', 'color'); return b, H
def dusty():
    b = load('m019_body', 'color'); h, s, v = hsv(b); y, x = np.mgrid[0:680:1024j, 0:680:1024j]; shirt = (((x > 212) & (x < 468)) | ((y > 290) & (y < 405))) & (y < 600)
    b = mix(b, tint(b, '#4a4d54', 1.25, 1.35), soft(shirt & (h > 0.5) & (h < 0.7))); b = mix(b, tint(b, '#34363c', 1.5, 1.2), soft(~shirt & (y < 300) & (s > 0.02)))
    H = load('m019_head', 'color'); H = mix(H, tint(H, '#7a5433', 1.25, 1.5), poly(HAIR_M, 6)); H = beard_from(H, '#b06a38', 5.0, BEARD, 0.34, 0.1, 0.85); return b, H
def roz():
    b = load('f012_body', 'color'); h, s, v = hsv(b); b = mix(b, tint(b, '#e0892c', 1.5), soft((h > 0.25) & (h < 0.45) & (s > 0.45) & (v > 0.25))); b = mix(b, tint(b, '#d9541e', 2.2), soft((h > 0.72) & (h < 0.9) & (s > 0.45)))
    H = load('f012_head', 'color'); l = lum(H); hair = np.clip((0.34 - l) / 0.14, 0, 1) * poly([[(0, 0), (680, 0), (680, 340), (500, 330), (430, 360), (478, 230), (440, 200), (240, 200), (205, 230), (250, 360), (180, 330), (0, 340)], [(330, 455), (680, 455), (680, 680), (330, 680)]], 4); H = mix(H, tint(H, '#c2622c', 3.6, 0.85), soft(hair, 1)); return b, H
PAINT = {'mara': mara, 'vic': vic, 'len': len_, 'boone': boone, 'dusty': dusty, 'roz': roz}
SWATCH = {'dusty': ['#8f1c52', '#8a164c', '#15151a', '#202024'], 'roz': ['#0d0d10', '#2a2a30', '#d9541e', '#93360f']}

def rough(tex, size=512):
    s = lum(load(tex, 'specular', size)); return np.clip(0.93 - 0.85 * s, 0.25, 0.95)
for fid in ([x for x in sys.argv[1:] if x != 'dog'] if sys.argv[1:] else PAINT):
    c = CAST[fid]; body, head = PAINT[fid](); tiles = c.get('tiles', []); H = 1536 if tiles else 1024
    col, nor, ro = np.zeros((H, 1024, 3), np.float32), np.zeros((H, 1024, 3), np.float32), np.full((H // 2, 512), 0.8, np.float32); nor[...] = (0.5, 0.5, 1)
    col[:1024], nor[:1024], ro[:512] = body, load(c['body'], 'normal'), rough(c['body'])
    for i, t in enumerate(tiles):
        X = slice(i * 512, i * 512 + 512); Y = slice(1024, 1536)
        if t['mat'] == 'swatch':
            for q, hx in enumerate(SWATCH[fid]): col[1024 + q // 4 * 128:1152 + q // 4 * 128, i * 512 + q % 4 * 128:i * 512 + q % 4 * 128 + 128] = rgb(hx)
            ro[512:, i * 256:i * 256 + 256] = 0.55; continue
        a = load(t['tex'], 'color', 512)
        if fid == 'len' and t['mat'] == 'helmet': a = mix(a, tint(a, '#f0b51e', 1.05), soft(lum(a) > 0.42)) * grime(512, 9, 0.4)[..., None]
        if fid == 'mara' and t['mat'] == 'helmet': a = a * grime(512, 7, 0.25)[..., None]
        if t['mat'] == 'mane': a = tint(a, '#96683c', 2.3, 1.05)
        col[Y, X], nor[Y, X] = a, load(t['tex'], 'normal', 512); ro[512:, i * 256:i * 256 + 256] = rough(t['tex'], 256)
    save(col, f'{fid}_body_color'); save(nor, f'{fid}_body_normal'); save(ro, f'{fid}_body_rough')
    r = np.clip(0.68 - 0.9 * lum(load(c['head'], 'specular', 512)), 0.26, 0.9); eye = np.asarray(Image.fromarray((poly([(140, 570), (240, 570), (240, 680), (140, 680)], 2, 512) * 255).astype(np.uint8)), np.float32) / 255; r = r * (1 - eye) + 0.1 * eye
    save(head, f'{fid}_head_color'); save(load(c['head'], 'normal'), f'{fid}_head_normal'); save(r, f'{fid}_head_rough')
    if c.get('hair'):
        a = load(c['hair'], 'color', 512); t = {'vic': ('#b9b6b4', 1.7, 1.2), 'dusty': ('#94663c', 2.0, 1.0), 'roz': ('#c2622c', 3.4, 0.85)}[fid]; rg = tint(a, *t); al = a[..., 3]
        # Bleed colour under the transparent texels so the edges don't go black when the picture is shrunk.
        k = al[..., None]; acc, w = rg * k, k.copy()
        for rad in (2, 6, 18): acc += 0.01 * np.stack([np.asarray(Image.fromarray(((rg * k)[..., q] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(rad)), np.float32) / 255 for q in range(3)], -1); w += 0.01 * (np.asarray(Image.fromarray((al * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(rad)), np.float32) / 255)[..., None]
        base = rgb(t[0]) * 0.5; rg = np.where(w > 1e-3, acc / np.maximum(w, 1e-3), base); save(np.dstack([rg, al]), f'{fid}_hair_color')
    print(fid, 'painted', flush=True)
if not sys.argv[1:] or 'dog' in sys.argv:
    d = f'{SRC}/Dog_GermanShepard_01/shepherd_dog'; a = np.asarray(Image.open(f'{d}_color.png').convert('RGB').resize((1024, 1024), Image.LANCZOS), np.float32) / 255; b = lum(np.asarray(Image.open(f'{d}_bump.png').convert('RGB').resize((1024, 1024), Image.LANCZOS), np.float32) / 255)
    gy, gx = np.gradient(b); n = np.dstack([-gx * 5, gy * 5, np.ones_like(b)]); n /= np.linalg.norm(n, axis=-1, keepdims=True); save(a * 0.92, 'dog_color'); save(n * 0.5 + 0.5, 'dog_normal')
