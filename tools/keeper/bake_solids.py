"""Makes skins/desktop-html.keeper/sculpture.js: the head as a mesh, and each vessel as a relief seen from its best side
(normals, shade, height), which the press engraves like a coin. Run: python bake_solids.py"""
import base64, io, json, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image
from skimage.measure import marching_cubes
from bake import octahedral, pack
from solids import SOLIDS, head, head_stripe

K = np.array([[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1]], np.float32)
VIEWS = {'chasse': (26, -20), 'chapel': (26, -18), 'barn': (-26, -20), 'dome': (14, -16), 'urn': (0, -16), 'letter': (0, 0), 'locket': (0, 0)}
SIZE = 288


def normal(f, P, e):
    n = sum(v * f(P + v * e)[:, None] for v in K)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def slab(args):
    x, y, z = args
    g = np.stack(np.meshgrid(x, y, z, indexing='ij'), -1)
    return head(g.reshape(-1, 3).astype(np.float32)).reshape(g.shape[:3])


def finish(v):
    v = v.astype(np.float32)
    for _ in range(3):
        v = v - np.clip(head(v), -.1, .1)[:, None] * normal(head, v, .02)
    n = normal(head, v, .03)
    light = np.ones(len(v))
    for r, k in ((.35, .30), (1.0, .32), (2.2, .30), (4.5, .24)):
        light -= np.clip(r - head(v + n * (r + .04)), 0, r) / r * k
    x, y, z = v.T; ax = np.abs(x)
    slot = (np.abs(y + 6.03) < .27) * (ax < 2.5) * (z > 4)
    lash = np.exp(-((np.abs(y + .28 - .05 * (ax - 2.95) ** 2)) / .13) ** 2) * (np.abs(ax - 2.95) < 1.5) * (z > 5.5)
    return v, n, np.clip(light, 0, 1), np.clip(slot + lash, 0, 1)


def relief(name):
    f, (lo, hi), _ = SOLIDS[name]; lo, hi = np.array(lo), np.array(hi); c = ((lo + hi) / 2).astype(np.float32)
    a, b = np.radians(VIEWS[name])
    R = (np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]]) @ np.array([[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]])).astype(np.float32)
    corners = (np.stack(np.meshgrid(*zip(lo, hi)), -1).reshape(-1, 3) - c) @ R
    size = 2.04 * np.abs(corners[:, :2]).max()
    s = size / SIZE; x, y = np.meshgrid((np.arange(SIZE) + .5 - SIZE / 2) * s, (SIZE / 2 - np.arange(SIZE) - .5) * s)
    o = np.stack([x, y, np.full_like(x, size)], -1).reshape(-1, 3).astype(np.float32) @ R.T + c; d = np.array([0, 0, -1], np.float32) @ R.T
    t = np.zeros(len(o), np.float32); live = np.ones(len(o), bool); hit = ~live
    for _ in range(110):
        i = np.where(live)[0]
        if not len(i): break
        h = f(o[i] + d * t[i, None]); t[i] += h * .7; ok = h < size * 3e-4; hit[i[ok]] = True; live[i[ok]] = False; live[i[t[i] > size * 2]] = False
    i = np.where(hit)[0]; P = o[i] + d * t[i, None]
    N = normal(f, P, size * 9e-4)
    ao = np.ones(len(i))
    for r in (.012, .03, .07, .14): r *= size; ao -= np.maximum(r - f(P + N * r), 0) / r * .27
    N = N @ R; z = (P - c) @ R[:, 2]
    A = np.zeros((SIZE * SIZE, 3)); B = np.zeros((SIZE * SIZE, 3)); A[:, :2] = .5
    A[i] = np.c_[N[:, 0] * .5 + .5, N[:, 1] * .5 + .5, np.clip(ao, 0, 1)]
    B[i] = np.c_[np.clip(z / size + .5, 0, 1), np.ones(len(i)), np.zeros(len(i))]
    im = np.concatenate([A.reshape(SIZE, SIZE, 3), B.reshape(SIZE, SIZE, 3)], 1)
    buf = io.BytesIO(); Image.fromarray(np.round(im * 255).astype(np.uint8)).save(buf, 'PNG', optimize=True)
    return name, float(size), 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


def main(out):
    (lo, hi), size = SOLIDS['head'][1], 0.23
    x, y, z = (np.arange(a, b, size, np.float32) for a, b in zip(lo, hi))
    with ProcessPoolExecutor(12) as pool:
        reliefs = [pool.submit(relief, n) for n in VIEWS]
        field = np.concatenate(list(pool.map(slab, [(part, y, z) for part in np.array_split(x, 12)])))
        v, f, _, _ = marching_cubes(field, 0); v = v * size + [x[0], y[0], z[0]]; f = f[:, ::-1]
        v, n, light, ink = (np.concatenate(a) for a in zip(*pool.map(finish, np.array_split(v, 12))))
        lo, hi = v.min(0), v.max(0)
        data = {'head': {'low': lo.tolist(), 'high': hi.tolist(), 'points': len(v), 'faces': len(f), 'index': pack(f.astype(np.uint16 if len(v) < 65536 else np.uint32)),
                         'position': pack(np.c_[np.round((v - lo) / (hi - lo) * 65535), np.zeros(len(v))].astype(np.uint16)),
                         'shade': pack(np.c_[octahedral(n), np.round(light * 255), np.round(ink * 255)].astype(np.uint8)),
                         'stripe': pack(head_stripe(v).astype(np.float32))},
                'reliefs': {r.result()[0]: {'size': round(r.result()[1], 3), 'image': r.result()[2]} for r in reliefs}}
    text = '// The Keeper\'s head and vessels, made by tools/keeper/bake_solids.py. Don\'t edit it here.\nwindow.SCULPTURE = ' + json.dumps(data, separators=(',', ':')) + ';\n'
    Path(out).write_text(text, encoding='utf-8', newline='\n')
    print(out, len(v), 'points', len(text) // 1024, 'KB', {k: len(r['image']) // 1024 for k, r in data['reliefs'].items()})


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[2] / 'skins/desktop-html.keeper/sculpture.js'))
