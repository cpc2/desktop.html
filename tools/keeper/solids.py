"""Everything of the Keeper's that isn't a hand: its head, and the vessels its hands hold. Same units and helpers as
hand.py; y is up and z towards you. Each entry: (distance function, box, grid size)."""
import numpy as np
from hand import cone, ellipsoid, segment, smax, smin


def box(P, c, h, r=0.0):
    q = np.abs(P - np.asarray(c, np.float32)) - (np.asarray(h, np.float32) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - r


def both(P):
    Q = P.copy(); Q[:, 0] = np.abs(Q[:, 0]); return Q


# ---------------------------------------------------------------- the head: 26 tall, looking towards +z
EYE = np.array([2.95, 0.35, 7.45], np.float32)


def head(P):
    P = np.asarray(P, np.float32); Q = both(P)
    d = ellipsoid(P, (0, 4.4, -1.9), (7.0, 7.8, 8.9))                                    # cranium
    d = smin(d, ellipsoid(P, (0, 4.6, 3.4), (5.7, 5.4, 4.9)), 3.0)                        # forehead
    d = smin(d, ellipsoid(P, (0, -3.0, 2.4), (4.7, 7.6, 5.7)), 3.4)                       # the mask of the face
    d = smin(d, segment(Q, (4.9, -3.4, -0.9), (4.3, -6.6, 0.8), 1.2, 1.1), 2.6)           # corner of the jaw
    d = smin(d, segment(Q, (4.3, -6.6, 0.8), (1.5, -9.6, 5.7), 1.0, 1.1), 2.8)
    d = smin(d, ellipsoid(P, (0, -9.7, 6.3), (1.7, 1.35, 1.45)), 2.0)                     # chin
    d = smin(d, ellipsoid(Q, (3.7, -1.9, 5.0), (1.75, 1.25, 1.7)), 2.4)                   # cheekbones
    d = smin(d, segment(Q, (4.2, -1.6, 4.4), (6.0, -0.7, 0.4), 0.8, 0.6), 2.4)
    d = smin(d, segment(Q, (1.0, 2.3, 7.9), (3.9, 2.75, 6.5), 0.62, 0.50), 2.3)           # brow
    d = smax(d, -ellipsoid(Q, (2.75, 0.75, 9.3), (2.1, 1.35, 2.0)), 2.2)                  # sockets
    d = smin(d, ellipsoid(Q, (2.95, 0.35, 5.95), (1.75, 1.45, 1.75)), 0.7)                # closed lids
    lash = np.abs(Q[:, 1] + 0.28 - 0.05 * (Q[:, 0] - 2.95) ** 2)
    d = d + 0.10 * np.exp(-(lash / 0.10) ** 2) * (np.abs(Q[:, 0] - 2.95) < 1.45) * (P[:, 2] > 5.5)
    # the nose: long, with a slight hook
    d = smin(d, segment(P, (0, 2.2, 7.7), (0, 0.2, 8.9), 0.52, 0.62), 1.7)
    d = smin(d, segment(P, (0, 0.2, 8.9), (0, -2.6, 10.0), 0.62, 0.72), 1.3)
    d = smin(d, ellipsoid(P, (0, -2.95, 9.95), (0.86, 0.70, 0.86)), 0.9)
    d = smin(d, ellipsoid(Q, (0.98, -3.05, 8.75), (0.60, 0.58, 0.95)), 0.8)
    d = smax(d, -ellipsoid(Q, (0.52, -3.68, 9.15), (0.30, 0.36, 0.60)), 0.3)
    # lips around a slot, parted the width of a paper roll
    d = smin(d, ellipsoid(P, (0, -6.1, 6.7), (2.8, 2.5, 1.9)), 2.2)
    x2 = P[:, 0] ** 2; zero = np.zeros(len(P))
    bow = 0.20 * np.exp(-(P[:, 0] / 0.42) ** 2)
    U = P + np.c_[zero, bow + 0.035 * x2, 0.13 * x2].astype(np.float32)
    d = smin(d, segment(U, (-1.9, -5.35, 8.35), (1.9, -5.35, 8.35), 0.40, 0.40), 0.75)
    V = P + np.c_[zero, -0.06 * x2, 0.14 * x2].astype(np.float32)
    d = smin(d, segment(V, (-1.5, -6.75, 8.15), (1.5, -6.75, 8.15), 0.52, 0.52), 0.8)
    d = smax(d, -segment(P, (0, -3.9, 9.35), (0, -4.8, 9.25), 0.24, 0.30), 0.6)           # the groove under the nose
    d = smax(d, -ellipsoid(P, (0, -8.05, 8.6), (1.5, 0.45, 0.9)), 0.9)                    # above the chin
    d = smax(d, -box(P, (0, -6.03, 8.0), (2.45, 0.20, 3.2), 0.1), 0.22)                   # the slot
    # ears
    q = Q @ np.array([[0.94, 0, 0.34], [0, 1, 0], [-0.34, 0, 0.94]], np.float32)
    c = np.array([6.5, -0.4, -1.6]) @ np.array([[0.94, 0, 0.34], [0, 1, 0], [-0.34, 0, 0.94]])
    e = ellipsoid(q, c, (0.55, 2.5, 1.55))
    e = smax(e, -ellipsoid(q, c + [0.62, 0.35, 0.15], (0.62, 1.75, 0.95)), 0.35)
    e = smin(e, ellipsoid(q, c + [0.15, 0.1, -0.1], (0.35, 1.0, 0.45)), 0.4)
    d = smin(d, e, 0.6)
    # neck: long, leaning forward
    d = smin(d, segment(P, (0, -4.0, -2.6), (0, -19, -4.4), 4.2, 4.5), 3.2)
    d = smin(d, segment(Q, (5.0, -3.4, -2.6), (1.3, -17.6, 0.6), 0.70, 0.85), 2.0)
    d = smin(d, ellipsoid(P, (0, -12.6, 0.7), (0.9, 1.5, 0.9)), 2.6)
    return d


def head_stripe(v):
    """like a fingerprint with two whorls: rings around each eye that join up and run around the skull"""
    a = np.linalg.norm((v - EYE * [1, 1, 1]) * [1, 1.12, 0.9], axis=1)
    b = np.linalg.norm((v - EYE * [-1, 1, 1]) * [1, 1.12, 0.9], axis=1)
    s = smin(a, b, 5.0)
    m = np.linalg.norm((v - [0, -6.0, 8.9]) * [0.62, 1.25, 0.8], axis=1)                  # a third, long one around the mouth
    s = smin(s, m + 0.4, 2.4)
    down = np.clip((-9.5 - v[:, 1]) / 5, 0, 1); down = down * down * (3 - 2 * down)
    return s * (1 - down) + (-v[:, 1] + 3.0) * down


# ---------------------------------------------------------------- vessels, each about 9 across, for a palm
def ring(P, c, R, r, axis=2):
    q = P - np.asarray(c, np.float32); o = [i for i in range(3) if i != axis]
    return np.hypot(np.hypot(q[:, o[0]], q[:, o[1]]) - R, q[:, axis]) - r


def arch(x, y, w, h):
    """2D: an opening with a round top, w half width, h height from y = 0 to the spring of the arch"""
    return np.where(y > h, np.hypot(x, y - h) - w, np.maximum(np.abs(x) - w, -y))


def casket(P, arches=3, tower=False, steep=1.25):
    """a reliquary the shape of a small house, the way bones of saints were kept"""
    P = np.asarray(P, np.float32); Q = both(P); x, y, z = P.T
    d = box(P, (0, -1.5, 0), (4.0, 1.75, 2.0), 0.06)
    d = np.minimum(d, box(P, (0, -3.42, 0), (4.4, 0.30, 2.4), 0.12))
    d = np.minimum(d, box(P, (0, 0.30, 0), (4.35, 0.16, 2.35), 0.08))
    for sx in (3.7,):
        for sz in (1.75, -1.75):
            d = np.minimum(d, ellipsoid(Q, (sx, -3.95, sz), (0.48, 0.48, 0.48)))
    c = 1 / np.hypot(1, steep)
    roof = np.maximum.reduce([(np.abs(z) * steep + y - (0.35 + 2.25 * steep)) * c, np.abs(x) - 4.1, 0.35 - y])
    d = np.minimum(d, roof)
    top = 0.35 + 2.25 * steep
    d = np.minimum(d, segment(P, (-4.15, top, 0), (4.15, top, 0), 0.17, 0.17))
    for i in range(7):                                                                     # the crest
        d = np.minimum(d, ellipsoid(P, (-3.6 + i * 1.2, top + 0.38, 0), (0.20, 0.30, 0.20)))
    for s in (4.15,):
        d = np.minimum(d, ellipsoid(Q, (s, top + 0.42, 0), (0.36, 0.42, 0.36)))
    # the arcade, a small standing figure in each arch
    w = 3.7 / arches
    k = np.clip(np.round(x / (2 * w) - (0 if arches % 2 else 0.5)) + (0 if arches % 2 else 0.5), -(arches - 1) / 2, (arches - 1) / 2) * 2 * w
    u = x - k
    a = arch(u, y + 2.95, w * 0.70, 1.55)
    d = smax(d, -np.maximum(a, 1.45 - z), 0.06)
    body = np.minimum(np.hypot(np.hypot(u, y + 0.93), z - 1.62) - 0.33, np.maximum(np.abs(u) * 2.4 + (y + 1.05) * 0.62 - 0.28, np.maximum(-2.95 - y, np.abs(z - 1.6) - 0.26)) * 0.4)
    d = np.minimum(d, body)
    for r0, r1 in ((0.14, 0.14),):                                                         # columns
        m = np.abs(np.abs(u) - w)
        d = np.minimum(d, np.maximum(np.hypot(np.minimum(m, 9), z - 2.05) - r0, np.maximum(y - 0.25, -3.2 - y)))
    # scales on the roof
    row = (y - 0.5) / 0.52; off = np.floor(row) % 2 * 0.34
    tile = np.hypot((x + off + 100) % 0.68 - 0.34, (row % 1) * 0.52 - 0.40) - 0.34
    d = d + 0.055 * np.exp(-(tile / 0.07) ** 2) * (y > 0.5) * (y < top - 0.2) * (np.abs(x) < 3.95)
    if tower:
        t = P * [1, 1, 1]
        d = np.minimum(d, box(P, (0, top + 0.5, 0), (0.95, 1.0, 0.95), 0.05))
        q = np.maximum(np.abs(x), np.abs(z))
        d = np.minimum(d, np.maximum((q * 1.9 + (y - top - 3.6)) / 2.15, top + 1.4 - y))
        d = np.minimum(d, ellipsoid(P, (0, top + 3.6, 0), (0.25, 0.30, 0.25)))
        d = smax(d, -np.maximum(arch(x, y - top - 0.25, 0.42, 0.45), 0.6 - z), 0.05)
    return d


def dome(P):
    """a tower with a dome and lantern, for the biggest folders"""
    P = np.asarray(P, np.float32); x, y, z = P.T
    r = np.hypot(x, z); a = np.arctan2(x, z)
    d = np.maximum(r - 3.0, np.abs(y + 1.5) - 2.0)
    d = np.minimum(d, np.maximum(r - 3.7, np.abs(y + 3.55) - 0.32)); d = np.minimum(d, np.maximum(r - 3.45, np.abs(y - 0.55) - 0.17))
    n = 10; k = np.round(a / (2 * np.pi / n)) * 2 * np.pi / n; u = r * np.sin(a - k)
    d = smax(d, -np.maximum(arch(u, y + 3.1, 0.62, 1.9), 2.35 - r), 0.05)
    k2 = (np.floor(a / (2 * np.pi / n)) + 0.5) * 2 * np.pi / n
    d = np.minimum(d, np.maximum(np.hypot(r * np.sin(a - k2), r * np.cos(a - k2) - 3.05) - 0.17, np.maximum(-3.3 - y, y - 0.4)))
    big = np.maximum(ellipsoid(P, (0, 0.6, 0), (2.95, 3.1, 2.95)), 0.6 - y) + 0.07 * np.exp(-((((a / (2 * np.pi) * 14) % 1) - 0.5) / 0.09) ** 2) * (r > 0.4)
    d = np.minimum(d, big)
    d = np.minimum(d, np.maximum(r - 0.75, np.abs(y - 4.1) - 0.6)); d = np.minimum(d, np.maximum((r * 1.6 + y - 6.2) / 1.9, 4.7 - y))
    return np.minimum(d, ellipsoid(P, (0, 6.2, 0), (0.25, 0.30, 0.25)))


def urn(P):
    """what was thrown away goes into the urn"""
    P = np.asarray(P, np.float32); x, y, z = P.T; r = np.hypot(x, z); a = np.arctan2(x, z)
    ys = np.array([-4.4, -4.0, -3.7, -3.1, -2.2, -0.6, 1.0, 2.0, 2.6, 3.1, 3.4]); rs = np.array([1.9, 1.85, 1.0, 0.75, 1.7, 2.95, 3.25, 2.5, 1.75, 1.8, 2.3])
    from scipy.interpolate import PchipInterpolator
    f = PchipInterpolator(ys, rs); yy = np.clip(y, ys[0], ys[-1]); R = f(yy)
    flute = 0.10 * np.abs(np.sin(a * 9)) * np.clip((0.2 - y) * 0.8, 0, 1) * np.clip((y + 2.9) * 1.5, 0, 1)
    d = np.maximum((r - R - flute) * 0.72, np.maximum(y - 3.4, -4.4 - y))
    d = smax(d, -np.maximum(r - 1.40, 2.5 - y), 0.08)
    Q = both(P)
    d = np.minimum(d, smax(ring(Q, (2.65, 1.45, 0), 1.25, 0.24), -(Q[:, 0] - 1.6), 0.1))
    for yb in (0.55, 1.35):
        d = np.minimum(d, np.hypot(r - f(np.array([yb]))[0] - 0.02, y - yb) - 0.10)
    n = 16; u = ((a / (2 * np.pi) * n) % 1 - 0.5)
    return np.minimum(d, np.sqrt((u * 2 * np.pi * 3.2 / n) ** 2 + (y - 0.95) ** 2 + (r - 3.22) ** 2) - 0.2)


def letter(P):
    """a folded letter under a seal"""
    P = np.asarray(P, np.float32).copy(); x, y, z = P.T
    z = z - 0.10 * np.sin(x * 0.9 + 0.5) - 0.05 * np.sin(y * 1.7)
    P[:, 2] = z
    d = box(P, (0, 0, 0), (4.1, 2.9, 0.26), 0.08)
    ax = np.abs(x)
    flap = np.maximum.reduce([(2.9 - y) * -1 , (-(y - 2.9) + 0) - 3.55 + ax * 0.86, np.abs(z - 0.32) - 0.16])
    ends = np.maximum(ax - 4.1, np.abs(y) - 2.9)
    d = np.minimum(d, np.maximum(flap * 0.75, ends))
    side = np.maximum.reduce([np.abs(z - 0.27) - 0.10, (y + 2.9) + ax * -0.78 + 0.1 - 0.0, -(y + 2.88)])
    d = np.minimum(d, np.maximum(side * 0.75, ends))
    r = np.hypot(x, y + 0.45); a = np.arctan2(x, y + 0.45)
    seal = np.maximum(r - 1.28 - 0.09 * np.sin(a * 5 + 1) - 0.05 * np.sin(a * 11), np.abs(z - 0.55) - 0.22)
    d = smin(d, seal, 0.08)
    d = smax(d, -np.maximum(np.abs(r - 0.93) - 0.06, 0.68 - z), 0.04)
    return smax(d, -np.maximum(r - 0.80, 0.70 - z), 0.05)


def locket(P):
    """an oval frame with beads; the picture goes inside"""
    P = np.asarray(P, np.float32); x, y, z = P.T
    k = np.sqrt((x / 3.75) ** 2 + (y / 4.35) ** 2); d2 = (k - 1) * 3.95
    d = np.maximum(d2, np.abs(z) - 0.28) * 0.9
    d = np.minimum(d, np.hypot(d2, z - 0.12) - 0.40)
    d = np.minimum(d, np.hypot(d2 + 0.62, z - 0.2) - 0.16)
    a = np.arctan2(x / 3.75, y / 4.35); n = 34; u = ((a / (2 * np.pi) * n) % 1 - 0.5) * 2 * np.pi * 4.05 / n
    d = np.minimum(d, np.sqrt(u ** 2 + (d2 - 0.05) ** 2 + (z - 0.42) ** 2) - 0.24)
    d = np.minimum(d, ring(P, (0, 5.15, 0), 0.55, 0.15)); return np.minimum(d, ellipsoid(P, (0, 4.72, 0), (0.42, 0.32, 0.32)))


SOLIDS = {
    'head': (head, ((-8.2, -17.6, -11.4), (8.2, 12.4, 11.6)), 0.26),
    'chasse': (lambda P: casket(P, 3), ((-4.8, -4.7, -2.7), (4.8, 4.3, 2.7)), 0.115),
    'chapel': (lambda P: casket(P, 4, True), ((-4.8, -4.7, -2.7), (4.8, 7.5, 2.7)), 0.115),
    'barn': (lambda P: casket(P, 5, False, 1.75), ((-4.8, -4.7, -2.7), (4.8, 5.4, 2.7)), 0.115),
    'dome': (dome, ((-4.0, -4.1, -4.0), (4.0, 6.7, 4.0)), 0.13),
    'urn': (urn, ((-4.4, -4.6, -3.6), (4.4, 3.7, 3.6)), 0.13),
    'letter': (letter, ((-4.4, -3.2, -0.8), (4.4, 3.2, 1.1)), 0.105),
    'locket': (locket, ((-4.6, -5.1, -0.7), (4.6, 6.1, 1.0)), 0.115),
}
