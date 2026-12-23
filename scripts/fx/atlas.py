"""Draws the effects sheet: 4 blood splats, a pool, a drag smear, a wall run and a smoke puff. Red/green hold the surface normal, blue holds thickness."""
import numpy as np
from PIL import Image
C, S = 256, 2; N = C * S; rng = np.random.default_rng(11)
yy, xx = np.mgrid[-1:1:N * 1j, -1:1:N * 1j].astype(np.float32); th = np.arctan2(yy, xx); rr = np.hypot(xx, yy)
def noise(n, oct=4, sx=1, sy=1):
    out = np.zeros((N, N), np.float32); amp = 1; tot = 0
    for o in range(oct):
        k = n * 2 ** o; a = rng.random((max(2, int(k * sy)), max(2, int(k * sx)))).astype(np.float32); out += amp * np.asarray(Image.fromarray(a).resize((N, N), Image.BICUBIC)); tot += amp; amp *= 0.55
    return out / tot
def ang(n, amp, sharp=1):
    """Periodic noise around the circle."""
    r = sum(rng.normal() / (k ** 0.9) * np.sin(k * th + rng.random() * 7) for k in range(2, n)); r = r / (np.abs(r).max() + 1e-6); return amp * np.sign(r) * np.abs(r) ** sharp
def cap(h, x0, y0, x1, y1, r0, r1):
    dx, dy = x1 - x0, y1 - y0; t = np.clip(((xx - x0) * dx + (yy - y0) * dy) / (dx * dx + dy * dy + 1e-9), 0, 1); d = np.hypot(xx - x0 - dx * t, yy - y0 - dy * t); r = r0 + (r1 - r0) * t; return np.maximum(h, np.clip((r - d) / 0.05 + 0.0, 0, 1) * np.clip(r / 0.06, 0.45, 1))
def splat(fingers, core, spread, sats):
    edge = core + ang(14, core * 0.22) + 0.02 * noise(20, 3); h = np.clip((edge - rr) / 0.09, 0, 1)
    for _ in range(fingers):
        a = rng.random() * 7; L = core + spread * rng.random() ** 1.6; w = 0.012 + rng.random() * 0.03; wob = rng.normal() * 0.05
        h = cap(h, np.cos(a) * core * 0.7, np.sin(a) * core * 0.7, np.cos(a + wob) * L, np.sin(a + wob) * L, w * 1.5, w * 0.35)
        if rng.random() < 0.6: h = cap(h, np.cos(a + wob) * L, np.sin(a + wob) * L, np.cos(a + wob) * (L + 0.02), np.sin(a + wob) * (L + 0.02), w * 1.1, w * 0.9)
    for _ in range(sats):
        a = rng.random() * 7; L = min(0.93, core + 0.04 + (0.95 - core) * rng.random() ** 1.3); r = 0.007 + rng.random() ** 3 * 0.035; e = r * (1 + rng.random() * 3 * L); h = cap(h, np.cos(a) * L, np.sin(a) * L, np.cos(a) * min(0.95, L + e), np.sin(a) * min(0.95, L + e), r, r * 0.45)
    return h * (0.72 + 0.28 * np.clip(noise(5, 3) * 2 - 0.5, 0, 1))
def pool():
    edge = 0.72 + ang(9, 0.16) + 0.05 * (noise(9, 3) - 0.5); return np.clip((edge - rr) / 0.12, 0, 1)
def smear():
    st = noise(3, 5, 14, 0.7); m = np.clip(1.05 - np.abs(xx) / (0.62 + 0.18 * noise(2, 2, 0.5, 3)), 0, 1) ** 0.6 * np.clip((1 - np.abs(yy)) / 0.35, 0, 1) ** 0.7; return np.clip((st * 1.5 - 0.62) * 2.4, 0, 1) * np.clip(m * 1.4, 0, 1)
def run():
    h = splat(9, 0.26, 0.2, 26)
    for _ in range(9):
        x = rng.normal() * 0.17; L = 0.25 + rng.random() * 0.65; w = 0.01 + rng.random() * 0.018; h = cap(h, x, 0, x + rng.normal() * 0.015, L, w * 0.8, w); h = cap(h, x, L, x, L + 0.012, w * 1.5, w * 1.5)
    return h
def smoke(): return np.clip(1 - rr, 0, 1) ** 1.3 * np.clip(noise(4, 5) * 1.7 - 0.35, 0, 1)
cells = [splat(26, 0.36, 0.5, 60), splat(16, 0.27, 0.55, 90), splat(34, 0.45, 0.34, 46), splat(8, 0.2, 0.3, 130), pool(), smear(), run(), smoke()]
out = np.zeros((2 * C, 4 * C, 3), np.float32)
for i, h in enumerate(cells):
    h = np.asarray(Image.fromarray(h.astype(np.float32)).resize((C, C), Image.BOX)); f = (h + np.roll(h, 1, 0) + np.roll(h, -1, 0) + np.roll(h, 1, 1) + np.roll(h, -1, 1)) / 5; gy, gx = np.gradient(f); nx, ny = -gx * 3.2, gy * 3.2; l = np.sqrt(nx * nx + ny * ny + 1); y, x = i // 4 * C, i % 4 * C
    out[y:y + C, x:x + C] = np.dstack([nx / l * 0.5 + 0.5, ny / l * 0.5 + 0.5, h])
im = Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)); im.save('public/assets/fx/fx.webp', quality=88, method=6); im.save('private/fx.png'); import os; print(os.path.getsize('public/assets/fx/fx.webp') // 1024, 'KB')
