"""A quick grey look at the head or a vessel: python look_solids.py out.png name yaw pitch [height]"""
import sys
import numpy as np
from PIL import Image
from solids import SOLIDS
out, name, yaw, pitch = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]); H = int(sys.argv[5]) if len(sys.argv) > 5 else 440; W = int(H * .72)
f, (lo, hi), _ = SOLIDS[name]; lo, hi = np.array(lo), np.array(hi); c = ((lo + hi) / 2).astype(np.float32); size = max(hi[1] - lo[1], (hi[0] - lo[0]) / .72, (hi[2]-lo[2])/.72) * 1.03
a, b = np.radians(yaw), np.radians(pitch)
R = (np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]]) @ np.array([[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]])).astype(np.float32)
s = size / H; x, y = np.meshgrid((np.arange(W) - W / 2) * s, (H / 2 - np.arange(H)) * s)
o = np.stack([x, y, np.full_like(x, size)], -1).reshape(-1, 3).astype(np.float32) @ R.T + c; d = np.array([0, 0, -1], np.float32) @ R.T
t = np.zeros(len(o), np.float32); live = np.ones(len(o), bool); hit = ~live
for _ in range(70):
    i = np.where(live)[0]
    if not len(i): break
    h = f(o[i] + d * t[i, None]); t[i] += h * .8; ok = h < size * 4e-4; hit[i[ok]] = True; live[i[ok]] = False; live[i[t[i] > size * 2]] = False
i = np.where(hit)[0]; P = o[i] + d * t[i, None]; k = np.array([[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1]], np.float32)
N = sum(v * f(P + v * size * 8e-4)[:, None] for v in k); N /= np.linalg.norm(N, axis=1, keepdims=True)
ao = np.ones(len(i))
for r in (.012, .03, .07): r *= size; ao -= np.maximum(r - f(P + N * r), 0) / r * .28
L = np.array([-.45, .62, .65]) @ R.T; L /= np.linalg.norm(L)
v = np.clip(N @ L, 0, 1) * .78 + .16; img = np.full(len(o), .05); img[i] = np.clip(v * np.clip(ao, .08, 1), 0, 1)
Image.fromarray((img.reshape(H, W) ** (1 / 1.8) * 255).astype(np.uint8)).save(out)
