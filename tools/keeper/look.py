"""A quick grey look at the sculpt: python look.py out.png curl yaw pitch [height]"""
import sys
import numpy as np
from PIL import Image
from hand import hand, normals, pose

out, curl, yaw, pitch = sys.argv[1], [float(v) for v in sys.argv[2].split(',')], *map(float, sys.argv[3:5])
H = int(sys.argv[5]) if len(sys.argv) > 5 else 460
W = int(H * 0.72)
bones = pose(curl if len(curl) > 1 else curl[0])
a, b = np.radians(yaw), np.radians(pitch)
R = (np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]]) @ np.array([[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]])).astype(np.float32)
s = 26.0 / H
x, y = np.meshgrid((np.arange(W) - W / 2) * s, (H / 2 - np.arange(H)) * s)
o = np.stack([x, y, np.full_like(x, 14)], -1).reshape(-1, 3).astype(np.float32) @ R.T + np.array([0.8, 8.0, 0], np.float32)
d = (np.array([0, 0, -1], np.float32) @ R.T)
t = np.zeros(len(o), np.float32); live = np.ones(len(o), bool); hit = np.zeros(len(o), bool)
for _ in range(48):
    i = np.where(live)[0]
    if not len(i): break
    h = hand(o[i] + d * t[i, None], bones)
    t[i] += h * 0.92
    hit[i[h < 0.012]] = True; live[i[h < 0.012]] = False; live[i[t[i] > 30]] = False
i = np.where(hit)[0]; P = o[i] + d * t[i, None]; N = normals(P, bones)
ao = np.ones(len(i))
for k, r in enumerate((0.25, 0.6, 1.2, 2.0)):
    ao -= np.maximum(r - hand(P + N * r, bones), 0) / r * 0.24
L = np.array([-0.45, 0.62, 0.65]) @ R.T; L /= np.linalg.norm(L)
v = np.clip(N @ L, 0, 1) * 0.75 + 0.18 + 0.12 * np.clip(1 + N @ d, 0, 1) ** 2
img = np.full(len(o), 0.06); img[i] = np.clip(v * np.clip(ao, 0.1, 1), 0, 1)
Image.fromarray((img.reshape(H, W) ** (1 / 1.8) * 255).astype(np.uint8)).save(out)
