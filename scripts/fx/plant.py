"""Prepares the plant's surfaces from Poly Haven scans (CC0) in private/polyhaven/src. Writes PNGs for scripts/build-plant.mjs, plus a small light probe."""
import numpy as np, os
from PIL import Image, ImageDraw, ImageFont
S, O = 'private/polyhaven/src/', 'private/plant/'; rng = np.random.default_rng(5); os.makedirs(O, exist_ok=True)
def im(n, m, s): return np.asarray(Image.open(f'{S}{n}_{m}_1k.jpg').convert('RGB').resize((s, s), Image.LANCZOS), np.float32) / 255
def save(a, n): Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{O}{n}.png')
def noise(s, n, oct=5, sx=1, sy=1):
    out = np.zeros((s, s), np.float32); amp, tot = 1, 0
    for o in range(oct):
        a = rng.random((max(1, int(n * sy)) * 2 ** o, max(1, int(n * sx)) * 2 ** o)).astype(np.float32); a = np.pad(a, 2, mode='wrap'); k = a.shape[0] - 4, a.shape[1] - 4
        big = np.asarray(Image.fromarray(a).resize((int(s * a.shape[1] / k[1]), int(s * a.shape[0] / k[0])), Image.BICUBIC)); y0, x0 = int(round(s * 2 / k[0])), int(round(s * 2 / k[1])); out += amp * big[y0:y0 + s, x0:x0 + s]; tot += amp; amp *= 0.55
    return out / tot
lum = lambda a: a @ np.array([0.3, 0.59, 0.11], np.float32)
sm = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
# floor: worn concrete with oil and tyre marks baked in at tile scale
c = im('concrete_floor_worn_001', 'diff', 1024); st = noise(1024, 3)[..., None]; c = c * 1.22 * (0.72 + 0.56 * st) * np.array([1.04, 1.0, 0.94], np.float32); save(c, 'floor_c')
n = im('concrete_floor_worn_001', 'nor_gl', 1024); n[..., :2] = (n[..., :2] - 0.5) * 1.8 + 0.5; save(n, 'floor_n')
a = im('concrete_floor_worn_001', 'arm', 512); r = a[..., 1] * (0.75 + 0.5 * noise(512, 4)); save(np.dstack([a[..., 0], np.clip(r, 0.28, 1), a[..., 2] * 0]), 'floor_r')
# wall: corrugated sheet, painted once, rusting from the fixings down
c = im('corrugated_iron_02', 'diff', 1024); rust = sm(noise(1024, 6, 5, 5, 0.6) * 0.65 + noise(1024, 10) * 0.35, 0.53, 0.7)[..., None]; rc = np.stack([0.36 + 0.2 * noise(1024, 40, 3), 0.17 + 0.1 * noise(1024, 40, 3), 0.09 + 0 * c[..., 0]], -1); c = c * 1.15 * (0.7 + 0.6 * noise(1024, 4)[..., None]); c = c * (1 - rust * 0.8) + rc * rust * 0.8 * (0.5 + lum(c)[..., None]); save(c, 'wall_c'); save(im('corrugated_iron_02', 'nor_gl', 1024), 'wall_n')
# tread plate: less green, more polished on the raised bars
c = im('metal_plate', 'diff', 1024); l = lum(c)[..., None]; a = im('metal_plate', 'arm', 1024); c = (l * 0.75 + c * 0.25) * np.array([1.0, 0.95, 0.9], np.float32) * 1.7; c = c + a[..., 2:3] * 0.16; save(c, 'tread_c'); save(im('metal_plate', 'nor_gl', 1024), 'tread_n'); save(np.dstack([a[..., 0], np.clip(a[..., 1] * 0.95, 0.3, 1), a[..., 2] * 0.9]), 'tread_r')
# paint: red = brightness detail for whatever colour is underneath, green = rust, blue = roughness
g = im('green_metal_rust', 'diff', 1024); l = lum(g); base = np.median(l); warm = np.clip((g[..., 0] - g[..., 1]) * 6 + 0.1, 0, 1); chips = sm(noise(1024, 7, 6) * 0.6 + noise(1024, 40, 3) * 0.4, 0.60, 0.66); run = sm(noise(1024, 9, 4, 6, 0.5), 0.6, 0.8) * 0.4
mask = np.clip(np.maximum(np.maximum(warm, chips), run), 0, 1); det = np.clip(0.5 * (l / base) * (0.74 + 0.52 * noise(1024, 3)), 0, 1); ro = np.clip(im('green_metal_rust', 'arm', 1024)[..., 1] * 1.02 + mask * 0.35, 0.3, 1); save(np.dstack([det, mask, ro]), 'paint_m')
n = im('green_metal_rust', 'nor_gl', 1024); gy, gx = np.gradient(chips); n[..., 0] += gx * 1.1; n[..., 1] -= gy * 1.1; save(n, 'paint_n')
# wood: left half bare planks, right half the stencilled panel
w = im('wood_planks_dirt', 'diff', 1024) * 1.08; W = np.zeros((512, 1024, 3), np.float32); half = np.asarray(Image.fromarray((np.clip(w, 0, 1) * 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS), np.float32) / 255; W[:, :512] = half; pan = np.rot90(half).copy()
t = Image.new('L', (512, 512), 0); d = ImageDraw.Draw(t); f = ImageFont.truetype('C:/Windows/Fonts/bahnschrift.ttf', 92); f.set_variation_by_name('Bold SemiCondensed') if hasattr(f, 'set_variation_by_name') else None
for s, y in (('THIS END', 200), ('PROBABLY', 306)): d.text((256, y), s, font=f, fill=255, anchor='mm')
d.polygon([(256, 62), (300, 118), (272, 118), (272, 150), (240, 150), (240, 118), (212, 118)], fill=255); t = np.asarray(t.rotate(4, Image.BICUBIC), np.float32) / 255 * (sm(noise(512, 30, 4), 0.3, 0.46) * 0.85); W[:, 512:] = pan * (1 - t[..., None]) + np.array([0.05, 0.035, 0.03]) * t[..., None]; save(W, 'wood_c')
n = im('wood_planks_dirt', 'nor_gl', 512); q = np.rot90(n).copy(); q[..., 0], q[..., 1] = 1 - np.rot90(n)[..., 1], np.rot90(n)[..., 0]; save(np.hstack([n, q]), 'wood_n')
# light probe: 256 x 128 Radiance file
b = open(f'{S}f.hdr', 'rb').read(); i = b.index(b'\n\n') + 2; j = b.index(b'\n', i); h, wd = int(b[i:j].split()[1]), int(b[i:j].split()[3]); p = j + 1; out = np.zeros((h, wd, 4), np.uint8); D = np.frombuffer(b, np.uint8)
for y in range(h):
    p += 4
    for ch in range(4):
        x = 0
        while x < wd:
            k = int(D[p]); p += 1
            if k > 128: out[y, x:x + k - 128, ch] = D[p]; p += 1; x += k - 128
            else: out[y, x:x + k, ch] = D[p:p + k]; p += k; x += k
f = out[..., :3].astype(np.float32) * np.exp2(out[..., 3:].astype(np.float32) - 136); f = np.minimum(f, 40).reshape(128, h // 128, 256, wd // 256, 3).mean((1, 3)); g = lum(f)[..., None] * np.array([1.0, 0.93, 0.84], np.float32) * 0.8; k = sm(np.arange(128, dtype=np.float32), 66, 74)[:, None, None]; f = f * (1 - k) + g * k  # the real floor there is bright green
print('probe mean', f.mean((0, 1)), 'max', f.max())
m = f.max(-1); e = np.ceil(np.log2(np.maximum(m, 1e-9))); rgbe = np.dstack([np.clip(f / np.exp2(e)[..., None] * 256, 0, 255), e + 128]).astype(np.uint8); open('public/assets/plant/probe.hdr', 'wb').write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 128 +X 256\n' + rgbe.tobytes())
