"""The Keeper's hand, sculpted as a distance field. Units are centimetres.

It is a right hand seen by its owner: palm towards +z, fingers towards +y, thumb towards +x, wrist at the origin.
`curl` runs from 0 (flat, bent slightly back) to 1 (a fist).
"""
import numpy as np

FINGERS = {  # knuckle, spread in degrees, phalanx lengths, radii at knuckle / middle joint / end joint / tip
    'index':  ((2.75, 9.1, -0.15), 5.0, (4.5, 2.65, 2.25), (1.08, 0.96, 0.84, 0.70)),
    'middle': ((0.62, 9.5, -0.30), 0.5, (4.95, 3.05, 2.35), (1.12, 1.00, 0.87, 0.72)),
    'ring':   ((-1.42, 9.0, -0.22), -4.5, (4.6, 2.85, 2.35), (1.05, 0.93, 0.81, 0.67)),
    'little': ((-3.20, 8.05, 0.05), -11.5, (3.55, 2.05, 2.05), (0.92, 0.80, 0.70, 0.57)),
}
NAMES = list(FINGERS)
C = [0.0, 0.35, 0.62, 1.0]
FLEX = ([-9, 16, 42, 86], [3, 34, 66, 101], [1, 19, 38, 60])  # knuckle, middle, end
FLEX_GAIN = {'index': 0.94, 'middle': 1.0, 'ring': 1.03, 'little': 1.06}
THUMB = (  # directions of metacarpal, proximal, distal at each C
    [(0.74, 0.64, 0.20), (0.66, 0.66, 0.36), (0.50, 0.68, 0.54), (0.36, 0.66, 0.66)],
    [(0.52, 0.84, 0.14), (0.40, 0.88, 0.26), (0.10, 0.88, 0.46), (-0.42, 0.74, 0.52)],
    [(0.36, 0.93, -0.06), (0.22, 0.95, 0.20), (-0.22, 0.86, 0.46), (-0.92, 0.28, 0.27)])
THUMB_AT, THUMB_LEN, THUMB_R = (2.05, 1.7, 0.45), (4.5, 3.45, 2.95), (1.35, 1.12, 1.02, 0.80)


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def lerp_c(table, c):
    return np.array([np.interp(c, C, [row[i] for row in table]) for i in range(len(table[0]))])


def frame(along, palmar):
    """columns: side (towards the thumb), along the bone, palmar"""
    y = unit(along)
    x = unit(np.cross(y, palmar))
    return np.stack([x, y, np.cross(x, y)], 1)


def pose(curl):
    """curl: one number, or five (index, middle, ring, little, thumb). Returns bones: name -> [(origin, frame, length)]"""
    curls = np.broadcast_to(np.asarray(curl, float), (5,))
    bones = {'palm': [(np.zeros(3), np.eye(3), 1.0)]}
    for i, name in enumerate(NAMES):
        at, spread, lengths, _ = FINGERS[name]
        a = np.radians(spread) * (1 - 0.8 * curls[i])  # fingers close up as they bend
        p, bend, chain = np.array(at, float), 0.0, []
        side, up = np.array([np.cos(a), -np.sin(a), 0]), np.array([np.sin(a), np.cos(a), 0])
        for j, length in enumerate(lengths):
            bend += np.radians(np.interp(curls[i], C, FLEX[j]) * (FLEX_GAIN[name] if curls[i] > 0.05 else 1))
            along = up * np.cos(bend) + np.array([0, 0, 1.0]) * np.sin(bend)
            R = np.stack([side, along, np.cross(side, along)], 1)
            chain.append((p.copy(), R, length))
            p = p + along * length
        bones[name] = chain
    p, chain = np.array(THUMB_AT, float), []
    for j, length in enumerate(THUMB_LEN):
        along = unit(lerp_c(THUMB[j], curls[4]))
        # the thumb's pad faces across the palm, more so as it closes
        palmar = unit(np.array([-0.62, -0.05, 0.78]) * (1 - curls[4]) + np.array([-0.30, -0.75, -0.45]) * curls[4] ** 2 + np.array([-0.5, 0, 0.5]) * curls[4])
        palmar = unit(palmar - along * palmar.dot(along))
        x = np.cross(along, palmar)
        chain.append((p.copy(), np.stack([x, along, palmar], 1), length))
        p = p + along * length
    bones['thumb'] = chain
    return bones


# ---------------------------------------------------------------- distance fields
def local(P, bone):
    return (P - bone[0].astype(np.float32)) @ bone[1].astype(np.float32)


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * h * k / 6


def smax(a, b, k):
    return -smin(-a, -b, k)


def cone(q, length, r1, r2):
    """a round cone from the origin along +y"""
    b = (r1 - r2) / length
    a = np.sqrt(1 - b * b)
    x, y = np.hypot(q[:, 0], q[:, 2]), q[:, 1]
    k = -b * x + a * y
    return np.where(k < 0, np.hypot(x, y) - r1, np.where(k > a * length, np.hypot(x, y - length) - r2, x * a + y * b - r1))


def ellipsoid(q, centre, radii):
    p = q - np.asarray(centre, np.float32)
    r = np.asarray(radii, np.float32)
    k0 = np.linalg.norm(p / r, axis=1)
    k1 = np.linalg.norm(p / (r * r), axis=1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def segment(P, a, b, ra, rb):
    a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
    pa, ba = P - a, b - a
    h = np.clip(pa @ ba / (ba @ ba), 0, 1)
    return np.linalg.norm(pa - h[:, None] * ba, axis=1) - (ra + (rb - ra) * h)


def groove(q, y, r, depth, width=0.10, tilt=0.0):
    """a crease across the palm side of a finger"""
    side = np.clip(q[:, 2] / r * 1.3 + 0.25, 0, 1)
    return depth * side * np.exp(-((q[:, 1] - y - tilt * q[:, 0]) / width) ** 2)


def finger(P, chain, radii, thumb=False):
    """returns distances: the first phalanx (which melts into the palm) and the whole finger"""
    parts, cut = [], 0
    for j, bone in enumerate(chain):
        q, L, r1, r2 = local(P, bone), bone[2], radii[j], radii[j + 1]
        near = np.exp(-np.maximum(np.hypot(q[:, 0], q[:, 2]) - r1 * 1.5, 0) * 4)
        if j < 2:
            d = cone(q, L, r1 * 0.95, r2 * 0.95)
            # flesh on the palm side swells between the creases; the back of the finger is leaner
            d = smin(d, ellipsoid(q, (0, L * (0.60 if j == 0 else 0.5), r1 * 0.20), (r1 * 0.95, L * 0.62, r1 * 0.88)), 0.5)
            if j == 1 or thumb:
                d = smin(d, ellipsoid(q, (0, -0.05, -r1 * 0.14), (r1 * 0.98, r1 * 1.15, r1 * 0.95)), 0.45)  # the joint
        else:
            tip = L - r2 * 0.94
            d = cone(q, tip, r1 * 0.95, r2 * 0.98)
            d = smin(d, ellipsoid(q, (0, L * 0.54, r1 * 0.20), (r1 * 0.99, L * 0.50, r1 * 0.86)), 0.4)  # the pad
            d = smin(d, ellipsoid(q, (0, 0.0, -r1 * 0.10), (r1 * 0.95, r1 * 0.95, r1 * 0.92)), 0.4)
            # the nail: a flatter plate set into the back of the tip
            d = smin(d, ellipsoid(q, (0, L * 0.71, -r2 * 0.40), (r2 * 0.84, L * 0.32, r2 * 0.68)), 0.05)
        if j:
            cut = cut + groove(q, 0.0, r1, 0.11) * near + (groove(q, 0.22, r1, 0.05, 0.07) * near if j == 1 else 0)
            back = np.clip(-q[:, 2] / r1 * 1.4 - 0.5, 0, 1) * near  # loose skin over the back of the joint
            for y in ((-0.30, 0.0, 0.30) if j == 1 else (-0.12, 0.14)):
                cut = cut + 0.035 * back * np.exp(-((q[:, 1] - y - 0.12 * q[:, 0] ** 2 * np.sign(y)) / 0.07) ** 2)
        parts.append(d)
    whole = smin(smin(parts[0], parts[1], 0.45), parts[2], 0.40)
    return parts[0], whole + cut


# the lines of the palm: heart, head, life and fate, as points across it
PALM_LINES = [
    ([(-3.9, 7.0), (-2.2, 7.25), (-0.4, 7.7), (0.8, 8.4), (1.45, 9.3)], 0.13, 0.13),
    ([(3.45, 7.3), (1.9, 6.95), (0.2, 6.3), (-1.4, 5.4), (-2.6, 4.7)], 0.12, 0.13),
    ([(3.45, 7.15), (2.2, 6.3), (1.05, 4.9), (0.45, 3.2), (0.35, 1.6)], 0.15, 0.14),
    ([(-0.15, 1.6), (-0.1, 3.6), (0.1, 5.6), (0.25, 7.6)], 0.05, 0.10),
    ([(-2.2, 0.55), (0, 0.35), (2.1, 0.75)], 0.09, 0.10), ([(-2.1, 0.05), (0, -0.15), (2.0, 0.2)], 0.05, 0.08),
]


def _line_map(step=0.04):
    """the creases drawn once on a grid, so that asking for their depth is cheap"""
    from scipy.interpolate import CubicSpline
    x, y = np.arange(-6, 6, step), np.arange(-2, 13, step)
    X, Y = np.meshgrid(x, y)
    out = np.zeros_like(X)
    for points, depth, width in PALM_LINES:
        points = np.asarray(points, float)
        t = np.linspace(0, len(points) - 1, 90)
        fine = CubicSpline(np.arange(len(points)), points)(t)
        for (px, py), at in zip(fine, t / t[-1]):
            taper = 0.35 + 0.65 * np.sin(np.pi * np.clip(at * 0.86 + 0.10, 0, 1)) ** 0.7
            out = np.maximum(out, depth * taper * np.exp(-((X - px) ** 2 + (Y - py) ** 2) / (width * (0.6 + 0.4 * taper)) ** 2))
    return out.astype(np.float32), step


_LINES = None


def palm_lines(P):
    """how deep the creases of the palm are here, 0..~0.15"""
    global _LINES
    from scipy.ndimage import map_coordinates
    _LINES = _LINES or _line_map()
    grid, step = _LINES
    front = np.clip(P[:, 2] * 1.6 + 0.3, 0, 1)
    return front * map_coordinates(grid, [(P[:, 1] + 2) / step, (P[:, 0] + 6) / step], order=1, mode='constant')


def palm(P, bones):
    d = None
    carpus = {'index': (1.05, 1.6, -0.1), 'middle': (0.35, 1.5, -0.25), 'ring': (-0.45, 1.4, -0.2), 'little': (-1.15, 1.3, 0.0)}
    for name in NAMES:
        r = FINGERS[name][3][0]
        bone = segment(P, carpus[name], np.array(FINGERS[name][0]) + [0, 0.3, 0], 1.30, r * 1.0)
        d = bone if d is None else smin(d, bone, 1.5)
    thumb = bones['thumb'][0]
    t0, along = thumb[0], thumb[1][:, 1]
    base = t0 + along * 2.0
    # the mount of the thumb, the heel, and the pads under the fingers
    d = smin(d, segment(P, t0 + np.array([-0.55, 0.1, 0.42]), base + np.array([-0.30, 0.3, 0.32]), 1.50, 1.42), 1.5)
    d = smin(d, segment(P, (-1.75, 1.9, 0.45), (-2.75, 5.4, 0.48), 1.30, 1.18), 2.0)
    for x, y, r in ((1.75, 9.35, 1.1), (-0.40, 9.45, 1.1), (-2.35, 8.75, 1.0)):
        d = smin(d, ellipsoid(P, (x, y, 0.30), (r * 1.15, r * 1.15, 0.92)), 1.1)
    d = smax(d, -ellipsoid(P, (0.05, 5.9, 2.75), (2.0, 3.0, 1.62)), 1.7)
    knuckles = [np.array(FINGERS[n][0]) for n in NAMES]
    for a, b in zip(knuckles, knuckles[1:]):  # webs between the fingers
        m = (a + b) / 2
        d = smin(d, ellipsoid(P, (m[0], m[1] + 1.25, m[2] + 0.26), (1.05, 1.30, 0.66)), 0.7)
    d = smin(d, segment(P, base + along * 1.1 + np.array([-0.45, 0.35, -0.2]), (2.45, 6.6, -0.1), 0.62, 0.80), 1.7)
    for name in NAMES:  # tendons and knuckles on the back
        k = np.array(FINGERS[name][0])
        d = smin(d, segment(P, np.array(carpus[name]) * [0.55, 1, 1] + [0, 0.6, -1.02], k + [0, -0.4, -0.90], 0.17, 0.24), 0.42)
        d = smin(d, ellipsoid(P, k + [0, 0.05, -0.40], (0.76, 0.86, 0.78)), 0.5)
    for a, b in (((-2.3, 3.0, -1.15), (-2.1, 6.4, -1.05)), ((-2.1, 6.4, -1.05), (-0.6, 7.7, -1.12)), ((-2.1, 6.4, -1.05), (-2.5, 7.6, -0.9)), ((1.2, 3.2, -1.2), (1.7, 7.4, -1.05))):
        d = smin(d, segment(P, a, b, 0.10, 0.08), 0.30)  # veins
    # wrist and forearm, wider than deep
    w = P * np.array([1, 1, 1.38], np.float32)
    wrist = segment(w, (0.05, 2.0, -0.1), (0.0, -0.8, -0.1), 2.05, 2.05)
    fore = segment(w, (0.0, -0.8, -0.1), (0.0, -9.0, -0.1), 2.05, 2.85)
    d = smin(d, smin(wrist, fore, 1.6) * 0.8, 2.0)
    for x in (-0.50, 0.12):  # the two cords inside the wrist
        d = smin(d, segment(P, (x, 1.4, 1.02), (x * 0.8, -6.5, 1.42), 0.15, 0.15), 0.55)
    d = smin(d, ellipsoid(P, (-1.55, -1.1, -0.85), (0.72, 0.95, 0.60)), 1.0)  # the bone at the outside of the wrist
    return d + palm_lines(P)


def hand(P, bones, own=None):
    """distance to the hand; `own` limits it to one part, so skin can be followed through a closing fist"""
    P = np.asarray(P, np.float32)
    d_palm = palm(P, bones)
    if own == 'palm':
        d = d_palm
        for name in NAMES:
            d = smin(d, finger(P, bones[name], FINGERS[name][3])[0], 0.55)
        return smin(d, finger(P, bones['thumb'], THUMB_R, True)[0], 0.8)
    out = None
    for name in NAMES + ['thumb']:
        if own and own != name:
            continue
        first, whole = finger(P, bones[name], THUMB_R if name == 'thumb' else FINGERS[name][3], name == 'thumb')
        d = np.minimum(smin(d_palm, first, 0.8 if name == 'thumb' else 0.55), whole)
        out = d if out is None else np.minimum(out, d)
    return out


def normals(P, bones, own=None, e=0.02):
    P = np.asarray(P, np.float32)
    k = np.array([[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1]], np.float32)
    n = sum(v * hand(P + v * e, bones, own)[:, None] for v in k)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
