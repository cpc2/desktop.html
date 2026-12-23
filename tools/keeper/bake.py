"""Turns the sculpted hand into skins/desktop-html.keeper/hand.js and hand-fine.js: a mesh and how it moves from open to
closed. The mesh is made once, bent, and then pulled back onto the sculpt for every step of the closing, so knuckles
stay round and pads stay full. Run: python bake.py"""
import base64, json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from skimage.measure import marching_cubes
from hand import FINGERS, NAMES, hand, normals, palm_lines, pose

STEPS = 9
DIGITS = NAMES + ['thumb']
LOW, HIGH = np.array([-7.5, -5.2, -4.5]), np.array([9.5, 21.0, 11.5])
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def slab(args):
    x, y, z, bones = args
    g = np.stack(np.meshgrid(x, y, z, indexing='ij'), -1)
    return hand(g.reshape(-1, 3), bones).reshape(g.shape[:3])


def mesh(size, pool):
    x, y, z = np.arange(-6, 9.2, size), np.arange(-5.0, 20.8, size), np.arange(-2.6, 4.2, size)
    bones = pose(0)
    field = np.concatenate(list(pool.map(slab, [(part, y, z, bones) for part in np.array_split(x, 16)])), 0)
    v, f, _, _ = marching_cubes(field, 0)
    v = v * size + [x[0], y[0], z[0]]
    f = f[(v[f][:, :, 1] > y[0] + 1e-4).any(1)]  # open at the wrist, where the arm goes on
    return v, f[:, ::-1]


def bind(v, bones):
    """which bones each point follows, and how much each digit's bending moves it"""
    near, chain_w = [], []
    for d in DIGITS:
        chain = bones[d]
        reach = np.full(len(v), 1e9)
        for a, R, L in chain:
            q = (v - a) @ R
            reach = np.minimum(reach, np.linalg.norm(q - np.stack([0 * q[:, 0], np.clip(q[:, 1], 0, L), 0 * q[:, 0]], 1), axis=1))
        near.append(reach)
        q0, q1, q2 = ((v - a) @ R for a, R, _ in chain)
        r = 1.0
        w = [smooth(-0.7, 1.3, q0[:, 1]) if d != 'thumb' else smooth(-1.5, 2.2, q0[:, 1]), smooth(-0.75 * r, 0.75 * r, q1[:, 1]), smooth(-0.6 * r, 0.6 * r, q2[:, 1])]
        chain_w.append(w)
    near = np.array(near)
    share = np.exp(-(near - near.min(0)) / 0.16)
    share /= share.sum(0)
    digit = np.exp(-(near - near.min(0)) / 0.55)
    digit /= digit.sum(0)
    return share, chain_w, digit


def bend(v, share, chain_w, a, b):
    out = np.zeros_like(v)
    for i, d in enumerate(DIGITS):
        w0, w1, w2 = chain_w[i]
        moved = [(v - a[d][j][0]) @ a[d][j][1] @ b[d][j][1].T + b[d][j][0] for j in range(3)]
        m = v * (1 - w0)[:, None] + w0[:, None] * (moved[0] * (1 - w1)[:, None] + w1[:, None] * (moved[1] * (1 - w2)[:, None] + w2[:, None] * moved[2]))
        out += share[i][:, None] * m
    return out


def step(args):
    c, v, share, chain_w, own, f = args
    a, b = pose(0), pose(c)
    p = bend(v, share, chain_w, a, b) if c else v.copy()
    n = np.zeros_like(p)
    for part in range(len(DIGITS) + 1):
        i = np.where(own == part)[0]
        name = 'palm' if part == len(DIGITS) else DIGITS[part]
        if not len(i):
            continue
        q = p[i].astype(np.float32)
        for _ in range(4):
            d = hand(q, b, name)
            q = q - np.clip(d, -0.10, 0.10)[:, None] * normals(q, b, name)
        shift = q - p[i]
        far = np.linalg.norm(shift, axis=1, keepdims=True)
        p[i] += shift * np.minimum(1, 0.35 / np.maximum(far, 1e-6))
    # even out what the pull left uneven
    from scipy.sparse import coo_matrix, diags
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    A = coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (len(v), len(v))).tocsr()
    A.data[:] = 1
    A = diags(1 / np.maximum(A.sum(1).A1 if hasattr(A.sum(1), 'A1') else np.asarray(A.sum(1)).ravel(), 1)) @ A
    if c:
        rest = A @ v - v
        for _ in range(2):
            p = p + 0.35 * ((A @ p - p) - rest * 0.6)
    for part in range(len(DIGITS) + 1):
        i = np.where(own == part)[0]
        if len(i):
            n[i] = normals(p[i], b, 'palm' if part == len(DIGITS) else DIGITS[part], 0.035)
    for _ in range(1):
        n = n + 0.5 * (A @ n); n /= np.linalg.norm(n, axis=1, keepdims=True)
    light = np.ones(len(p))
    for r, k in ((0.3, 0.30), (0.8, 0.30), (1.7, 0.26), (3.0, 0.20)):
        light -= np.clip(r - hand(p + n * (r + 0.04), b), 0, r) / r * k
    return p, n, np.clip(light, 0, 1)


def stripes(v, bones):
    """the coordinate the engraved lines follow: along each finger, turning over the mount of the thumb"""
    a, R, _ = bones['thumb'][0]
    mid = bones['thumb'][1]
    along = (v - a) @ R[:, 1]
    out = (v - mid[0]) @ mid[1][:, 1] + bones['thumb'][0][2]
    t = along * (1 - smooth(3.4, 5.6, along)) + out * smooth(3.4, 5.6, along)
    side = (v - a) @ np.array([0.80, -0.60, 0])
    w = smooth(-1.2, 1.9, side) * smooth(0.0, 3.0, along)
    return v[:, 1] * (1 - w) + (t + 2.2) * w + 0.28 * v[:, 2]


def ink(v, bones):
    """what is cut deep enough to stay black: creases, and the edge of the nails"""
    out = palm_lines(v.astype(np.float32)) * 7.5
    for d in DIGITS:
        for j, bone in enumerate(bones[d]):
            q, L = (v - bone[0]) @ bone[1], bone[2]
            near = np.hypot(q[:, 0], q[:, 2]) < 1.35
            if j:
                front = np.clip(q[:, 2] * 1.6 + 0.35, 0, 1)
                out = np.maximum(out, near * front * 0.95 * np.exp(-(q[:, 1] / 0.10) ** 2))
                back = np.clip(-q[:, 2] * 1.8 - 0.4, 0, 1)
                for y in ((-0.30, 0, 0.30) if j == 1 else (-0.12, 0.14)):
                    out = np.maximum(out, near * back * 0.55 * np.exp(-((q[:, 1] - y - 0.12 * q[:, 0] ** 2 * np.sign(y)) / 0.06) ** 2))
            if j == 2:
                r = 0.60 if d != 'little' else 0.48
                e = np.sqrt((q[:, 0] / r) ** 2 + ((q[:, 1] - L * 0.70) / (L * 0.29)) ** 2)
                out = np.maximum(out, near * (q[:, 2] < -0.12) * np.exp(-((e - 1) / 0.13) ** 2))
    return np.clip(out, 0, 1)


def octahedral(n):
    n = n / np.abs(n).sum(1, keepdims=True)
    xy = np.where(n[:, 2:] < 0, (1 - np.abs(n[:, 1::-1])) * np.where(n[:, :2] >= 0, 1, -1), n[:, :2])
    return np.clip(np.round((xy * 0.5 + 0.5) * 255), 0, 255).astype(np.uint8)


def pack(a):
    return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()


def main():
    folder = Path(__file__).resolve().parents[2] / 'skins/desktop-html.keeper'
    bones = pose(0)
    with ProcessPoolExecutor(12) as pool:
        for size, file, name in ((0.27, 'hand.js', 'HAND'), (0.16, 'hand-fine.js', 'HAND_FINE')):
            v, f = mesh(size, pool)
            share, chain_w, digit = bind(v, bones)
            first = [w[0] for w in chain_w]
            owner = share.argmax(0)
            own = np.where(np.choose(owner, first) < 0.75, len(DIGITS), owner)
            frames = list(pool.map(step, [(i / (STEPS - 1), v, share, chain_w, own, f) for i in range(STEPS)]))
            pos = np.concatenate([p for p, _, _ in frames])
            q = np.clip(np.round((pos - LOW) / (HIGH - LOW) * 65535), 0, 65535).astype(np.uint16)
            shade = np.concatenate([np.c_[octahedral(n), np.round(l * 255).astype(np.uint8)] for _, n, l in frames])
            s = stripes(v, bones)
            result = {
                'steps': STEPS, 'low': LOW.tolist(), 'high': HIGH.tolist(),
                'points': len(v), 'faces': len(f),
                'index': pack(f.astype(np.uint16 if len(v) < 65536 else np.uint32)),
                'position': pack(np.c_[q, np.zeros(len(q), np.uint16)][:, :3]), 'shade': pack(shade),
                'stripe': pack(np.round((s + 8) / 40 * 65535).astype(np.uint16)),
                'digit': pack(np.round(digit[:4].T * 255).astype(np.uint8)), 'ink': pack(np.round(ink(v, bones) * 255).astype(np.uint8)),
            }
            text = f'// The Keeper\'s hand, made by tools/keeper/bake.py. Don\'t edit it here.\nwindow.{name} = ' + json.dumps(result, separators=(',', ':')) + ';\n'
            (folder / file).write_text(text, encoding='utf-8', newline='\n')
            print(f'{file}: {len(v)} points, {len(f)} faces, {len(text) // 1024} KB')


if __name__ == '__main__':
    main()
