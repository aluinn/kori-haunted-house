"""Skin overlays (tattoos, eyeliner, nails, scalp stubble) painted onto the body's UV layout.

All designs are original line art drawn here for this game. Each is projected from 3D, so it
wraps round the body without the stretching you get by drawing straight onto the UV sheet.
"""
import numpy as np

SIZE = 2048


def uv_maps(mesh):
    """For every texture pixel the body uses: its 3D position and surface normal."""
    mesh.calc_loop_triangles()
    uv = mesh.uv_layers.active.data
    pos = np.zeros((SIZE, SIZE, 3), np.float32)
    nor = np.zeros((SIZE, SIZE, 3), np.float32)
    used = np.zeros((SIZE, SIZE), bool)
    co = np.array([v.co for v in mesh.vertices], np.float32)
    vn = np.array([v.normal for v in mesh.vertices], np.float32)
    for tri in mesh.loop_triangles:
        p = np.array([uv[i].uv for i in tri.loops], np.float64) * SIZE
        v = list(tri.vertices)
        x0, y0 = np.floor(p.min(0)).astype(int) - 1
        x1, y1 = np.ceil(p.max(0)).astype(int) + 1
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, SIZE - 1), min(y1, SIZE - 1)
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (p[1, 1] - p[2, 1]) * (p[0, 0] - p[2, 0]) + (p[2, 0] - p[1, 0]) * (p[0, 1] - p[2, 1])
        if abs(d) < 1e-9:
            continue
        a = ((p[1, 1] - p[2, 1]) * (gx - p[2, 0]) + (p[2, 0] - p[1, 0]) * (gy - p[2, 1])) / d
        b = ((p[2, 1] - p[0, 1]) * (gx - p[2, 0]) + (p[0, 0] - p[2, 0]) * (gy - p[2, 1])) / d
        c = 1 - a - b
        inside = (a >= -0.02) & (b >= -0.02) & (c >= -0.02)
        yy, xx = np.nonzero(inside)
        w = np.stack([a[inside], b[inside], c[inside]], 1).astype(np.float32)
        pos[yy + y0, xx + x0] = w @ co[v]
        nor[yy + y0, xx + x0] = w @ vn[v]
        used[yy + y0, xx + x0] = True
    nor /= np.linalg.norm(nor, axis=2, keepdims=True) + 1e-9
    return pos, nor, used


# ---------- 2D line art, evaluated at any (u, v) in metres ----------
def stroke(u, v, points, width):
    """Coverage (0..1) of a polyline with tapering ends."""
    cover = np.zeros_like(u)
    points = np.array(points, np.float32)
    n = len(points) - 1
    for i in range(n):
        a, b = points[i], points[i + 1]
        ab = b - a
        t = np.clip(((u - a[0]) * ab[0] + (v - a[1]) * ab[1]) / (ab @ ab + 1e-12), 0, 1)
        d = np.hypot(u - a[0] - t * ab[0], v - a[1] - t * ab[1])
        along = (i + t) / n
        w = width * (0.45 + 0.55 * np.sin(np.pi * np.clip(along, 0.04, 0.96)))
        cover = np.maximum(cover, np.clip((w - d) / 0.0006 + 0.5, 0, 1))
    return cover


def curve(p0, p1, p2, steps=14):
    t = np.linspace(0, 1, steps)[:, None]
    p = (1 - t) ** 2 * np.array(p0) + 2 * (1 - t) * t * np.array(p1) + t ** 2 * np.array(p2)
    return p.tolist()


def many(u, v, lines):
    cover = np.zeros_like(u)
    for points, width in lines:
        cover = np.maximum(cover, stroke(u, v, points, width))
    return cover


def barbed_wire(length, y):
    lines = []
    xs = np.linspace(-length / 2, length / 2, 40)
    for phase in (0, np.pi):
        lines.append(([[x, y + 0.006 * np.sin(x * 170 + phase)] for x in xs], 0.0017))
    for x in np.arange(-length / 2 + 0.02, length / 2, 0.045):
        lines.append(([[x - 0.01, y - 0.016], [x + 0.01, y + 0.016]], 0.0016))
        lines.append(([[x + 0.01, y - 0.016], [x - 0.01, y + 0.016]], 0.0016))
    return lines


def web(cx, cy, r, spokes=9, rings=4):
    lines = []
    angles = np.linspace(0, 2 * np.pi, spokes, endpoint=False)
    for a in angles:
        lines.append(([[cx, cy], [cx + r * np.cos(a), cy + r * np.sin(a)]], 0.0011))
    for k in range(1, rings + 1):
        rr = r * k / rings
        for i, a in enumerate(angles):
            b = angles[(i + 1) % spokes] + (2 * np.pi if i == spokes - 1 else 0)
            mid = (a + b) / 2
            lines.append((curve([cx + rr * np.cos(a), cy + rr * np.sin(a)],
                                [cx + rr * 0.72 * np.cos(mid), cy + rr * 0.72 * np.sin(mid)],
                                [cx + rr * np.cos(b), cy + rr * np.sin(b)], 8), 0.0009))
    return lines


def star(cx, cy, r, width):
    pts = []
    for i in range(11):
        a = np.pi / 2 + i * np.pi / 5
        rr = r if i % 2 == 0 else r * 0.42
        pts.append([cx + rr * np.cos(a), cy + rr * np.sin(a)])
    return [([pts[i], pts[i + 1]], width) for i in range(10)]


def dagger(cx, top, length):
    b = top - length
    return [
        ([[cx, top - length * 0.3], [cx + 0.012, top - length * 0.42], [cx, b]], 0.0022),
        ([[cx, top - length * 0.3], [cx - 0.012, top - length * 0.42], [cx, b]], 0.0022),
        ([[cx, top - length * 0.34], [cx, b + length * 0.12]], 0.0009),
        (curve([cx - 0.032, top - length * 0.33], [cx, top - length * 0.26], [cx + 0.032, top - length * 0.33]), 0.0035),
        ([[cx, top - length * 0.28], [cx, top - 0.008]], 0.0042),
        (curve([cx - 0.008, top], [cx, top + 0.012], [cx + 0.008, top]), 0.003),
    ]


def thorns(cx, cy, sx):
    """One wing of curling thorned vines."""
    lines = []
    for i, (dx, dy, lift) in enumerate([(0.12, 0.035, 0.05), (0.105, 0.0, 0.025), (0.075, -0.032, 0.0)]):
        end = [cx + sx * dx, cy + dy]
        path = curve([cx + sx * 0.008, cy - 0.006 * i], [cx + sx * dx * 0.45, cy + lift], end)
        lines.append((path, 0.0042 - i * 0.0006))
        for j in (4, 7, 10):
            p = path[j]
            lines.append(([p, [p[0] + sx * 0.006, p[1] + 0.018]], 0.0017))
        lines.append((curve(end, [end[0] + sx * 0.022, end[1] - 0.004], [end[0] + sx * 0.008, end[1] - 0.024]), 0.0022))
    return lines


def bat(cx, cy, s):
    def side(sx):
        return [
            (curve([cx, cy + 0.1 * s], [cx + sx * 0.5 * s, cy + 0.55 * s], [cx + sx * 1.0 * s, cy + 0.2 * s]), 0.13 * s),
            (curve([cx + sx * 1.0 * s, cy + 0.2 * s], [cx + sx * 0.72 * s, cy + 0.16 * s], [cx + sx * 0.68 * s, cy - 0.16 * s]), 0.07 * s),
            (curve([cx + sx * 0.68 * s, cy - 0.16 * s], [cx + sx * 0.46 * s, cy + 0.08 * s], [cx + sx * 0.3 * s, cy - 0.18 * s]), 0.07 * s),
            (curve([cx + sx * 0.3 * s, cy - 0.18 * s], [cx + sx * 0.16 * s, cy + 0.02 * s], [cx, cy - 0.22 * s]), 0.07 * s),
            ([[cx + sx * 0.05 * s, cy + 0.12 * s], [cx + sx * 0.13 * s, cy + 0.34 * s]], 0.06 * s),
            ([[cx + sx * 0.1 * s, cy + 0.04 * s], [cx + sx * 0.6 * s, cy + 0.1 * s]], 0.17 * s),
        ]
    return side(1) + side(-1) + [([[cx, cy + 0.2 * s], [cx, cy - 0.2 * s]], 0.14 * s)]


def segment_frame(p, a, b, front):
    """Cylindrical coordinates round the limb a->b: (angle from front, distance along)."""
    axis = (b - a) / np.linalg.norm(b - a)
    rel = p - a
    along = rel @ axis
    radial = rel - along[..., None] * axis
    f = front - (front @ axis) * axis
    f /= np.linalg.norm(f)
    side = np.cross(axis, f)
    angle = np.arctan2(radial @ side, radial @ f)
    return angle, along, np.linalg.norm(radial, axis=-1), np.linalg.norm(b - a)


def paint(maps, joints, marks):
    """joints: bone name -> (head, tail) positions. marks: face landmarks. Returns name -> alpha mask."""
    pos, nor, used = maps
    out = {}
    FRONT = np.array([0, -1, 0], np.float32)
    p = pos[used]
    n = nor[used]

    def image(values):
        img = np.zeros((SIZE, SIZE), np.float32)
        img[used] = values
        return img

    # Arms: wire bands, a dagger on each forearm, a web at one elbow, stars on the shoulders.
    arms = np.zeros(len(p), np.float32)
    for side, sx in (('l', 1), ('r', -1)):
        for bone, child in (('upperarm', 'lowerarm'), ('lowerarm', 'hand')):
            a, b = joints[f'{bone}_{side}'][0], joints[f'{child}_{side}'][0]
            angle, along, radius, length = segment_frame(p, a, b, FRONT)
            near = (along > -0.01) & (along < length + 0.01) & (radius < 0.085) & (p[:, 0] * sx > 0.14)
            u = angle[near] * 0.042
            v = length - along[near]  # up the arm is positive
            lines = []
            if bone == 'upperarm':
                lines += barbed_wire(0.3, length * 0.28)
                for k, h in enumerate((0.84, 0.7, 0.76)):
                    lines += star(0.05 * sx - k * 0.045 * sx, length * h, 0.022 - k * 0.003, 0.0018)
                if side == 'r':
                    lines += web(0.0, 0.0, 0.085)
            else:
                if side == 'l':
                    lines += dagger(0.0, length * 0.86, length * 0.66)
                    lines += barbed_wire(0.3, length * 0.1)
                else:
                    lines += bat(0.0, length * 0.55, 0.055) + barbed_wire(0.3, length * 0.2)
                    lines += star(-0.05, length * 0.8, 0.02, 0.0018)
                    lines += web(0.0, length, 0.085)
            arms[near] = np.maximum(arms[near], many(u, v, lines))
    out['arms'] = image(arms)

    # Neck: a bat across the throat and a short wire to each side.
    base, top = joints['neck_01'][0], joints['head'][0]
    angle, along, radius, length = segment_frame(p, base, top, FRONT)
    near = (along > -0.01) & (along < length + 0.03) & (radius < 0.1) & (p[:, 2] > base[2] - 0.01) & (p[:, 2] < marks['chin'][2])
    u, v = angle[near] * 0.06, along[near]
    lines = bat(0.0, length * 0.38, 0.036)
    for sx in (-1, 1):
        lines += star(sx * 0.07, length * 0.55, 0.014, 0.0014)
        lines.append((curve([sx * 0.052, length * 0.12], [sx * 0.085, length * 0.3], [sx * 0.11, length * 0.2]), 0.002))
    neck = np.zeros(len(p), np.float32)
    neck[near] = many(u, v, lines)
    out['neck'] = image(neck)

    # Chest: thorn wings across the collarbones with a star between them.
    cy = joints['neck_01'][0][2] - 0.075
    near = (p[:, 1] < joints['spine_03'][0][1]) & (n[:, 1] < -0.15) & (np.abs(p[:, 0]) < 0.17) & (np.abs(p[:, 2] - cy) < 0.11)
    u, v = p[near, 0], p[near, 2]
    lines = thorns(0.0, cy, 1) + thorns(0.0, cy, -1) + star(0.0, cy - 0.008, 0.021, 0.0022) + dagger(0.0, cy - 0.03, 0.065)
    chest = np.zeros(len(p), np.float32)
    chest[near] = many(u, v, lines)
    out['chest'] = image(chest)

    # Hands (webs and knuckle marks) and black nails.
    hands = np.zeros(len(p), np.float32)
    nails = np.zeros(len(p), np.float32)
    for side, sx in (('l', 1), ('r', -1)):
        wrist = joints[f'hand_{side}'][0]
        middle = joints[f'middle_01_{side}'][0]
        across = joints[f'index_01_{side}'][0] - joints[f'pinky_01_{side}'][0]
        forward = (middle - wrist) / np.linalg.norm(middle - wrist)
        across = across - (across @ forward) * forward
        across /= np.linalg.norm(across)
        back = np.cross(forward, across)
        if back[0] * sx < 0:
            back = -back  # the back of the hand faces away from the body
        rel = p - wrist
        near = (np.linalg.norm(p - middle, axis=1) < 0.11) & (n @ back > 0.2) & (p[:, 0] * sx > 0)
        u, v = rel[near] @ across, rel[near] @ forward
        knuckle = np.linalg.norm(middle - wrist)
        lines = web(0.0, knuckle * 0.5, 0.03, 8, 3)
        for k in (-1.5, -0.5, 0.5, 1.5):
            x = k * 0.017
            lines += [([[x, knuckle + 0.013], [x, knuckle + 0.027]], 0.0019),
                      ([[x - 0.005, knuckle + 0.02], [x + 0.005, knuckle + 0.02]], 0.0016)]
        hands[near] = np.maximum(hands[near], many(u, v, lines))
        for finger in ('thumb', 'index', 'middle', 'ring', 'pinky'):
            a = joints[f'{finger}_03_{side}'][0]
            b = joints[f'{finger}_03_{side}'][1]
            d = b - a
            length = np.linalg.norm(d)
            d = d / length
            along = (p - a) @ d
            radial = np.linalg.norm((p - a) - along[:, None] * d, axis=1)
            facing = back if finger != 'thumb' else (back + across) / np.linalg.norm(back + across)
            sel = (along > length * 0.28) & (along < length * 1.5) & (radial < 0.012) & (n @ facing > 0.42)
            nails[sel] = 1
    out['hands'] = image(hands)
    out['nails'] = image(nails)

    # Face: a small cross under one eye, a star by the other, dots along a cheekbone.
    face = np.zeros(len(p), np.float32)
    eye_l, eye_r = marks['eye_l'], marks['eye_r']
    near = (p[:, 1] < eye_l[1] + 0.045) & (np.abs(p[:, 2] - eye_l[2] + 0.02) < 0.08) & (n[:, 1] < 0.1)
    u, v = p[near, 0], p[near, 2]
    x, z = eye_r[0] - 0.004, eye_r[2] - 0.03
    lines = [([[x, z + 0.011], [x, z - 0.012]], 0.0014), ([[x - 0.0065, z + 0.003], [x + 0.0065, z + 0.003]], 0.0013)]
    lines += star(eye_l[0] + 0.031, eye_l[2] - 0.012, 0.0085, 0.001)
    for k in range(3):
        c = [eye_l[0] + 0.006 + k * 0.01, eye_l[2] - 0.031 - k * 0.001]
        lines.append(([c, [c[0] + 0.0004, c[1]]], 0.0019))
    face[near] = many(u, v, lines)
    out['face'] = image(face)

    # Eyeliner: the lid margins, found as skin lying right on the front of each eyeball.
    liner = np.zeros(len(p), np.float32)
    for eye, sx in ((eye_l, 1), (eye_r, -1)):
        d = np.linalg.norm(p - eye, axis=1)
        r = marks['eye_radius']
        front = p[:, 1] < eye[1] - r * 0.55
        # Upper lid only: skin under the eye hugs the eyeball and reads as dark bags if inked.
        upper = p[:, 2] > eye[2] + r * 0.12
        liner = np.maximum(liner, np.clip((r + 0.0026 - d) / 0.0008, 0, 1) * front * upper)
        wing = many(p[:, 0], p[:, 2], [([[eye[0] + sx * 0.012, eye[2]], [eye[0] + sx * 0.024, eye[2] + 0.006]], 0.0017)])
        liner = np.maximum(liner, wing * front)
    out['eyeliner'] = image(liner)

    # Shaved scalp stubble.
    out['scalp'] = image(np.clip(marks['scalp'](p) / 0.012, 0, 1))

    # Grow every mask a couple of pixels past the UV seams so no skin shows through.
    for name, img in out.items():
        for _ in range(3):
            grown = img.copy()
            for shift, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
                grown = np.maximum(grown, np.roll(img, shift, axis))
            img = np.where(used, img, grown)
        out[name] = img
    return out
