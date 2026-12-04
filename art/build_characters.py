"""Builds the female and male punk characters. Run with:  npm run characters

Sources (all CC0, see CREDITS.md): MakeHuman/MPFB bodies and assets, Quaternius animations.
Punk hair, piercings, tattoos and makeup are made by this script and overlays.py.
"""
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'art'))
import garments  # noqa: E402
import overlays  # noqa: E402
import wear_textures  # noqa: E402

from bl_ext.user_default.mpfb.services.humanservice import HumanService  # noqa: E402
from bl_ext.user_default.mpfb.services.targetservice import TargetService  # noqa: E402
from bl_ext.user_default.mpfb.services.locationservice import LocationService  # noqa: E402

ASSETS = ROOT / 'art-source/mh-assets/x'
OUT = ROOT / 'public/models/characters'
TARGETS = Path(LocationService.get_mpfb_data('targets'))
FPS = 30

GENDERS = {
    'female': dict(gender=0.0, top='female_sportsuit01', shoes='shoes02', cup=0.5, skins={
        'light': 'young_caucasian_female', 'tan': 'young_asian_female', 'deep': 'young_african_female'}),
    'male': dict(gender=1.0, top='male_casualsuit04', shoes='shoes02', cup=0.5, skins={
        'light': 'young_caucasian_male', 'tan': 'young_asian_male', 'deep': 'young_african_male'}),
}

# Face options. Each becomes a blend shape the game can dial up or down. Each body has one build.
VARIANTS = {
    'face_sharp': dict(targets={'cheek/{s}-cheek-bones-incr': 0.9, 'chin/chin-bones-incr': 0.7,
                                'nose/nose-width1-decr': 0.7, 'cheek/{s}-cheek-volume-decr': 0.8}),
    'face_broad': dict(targets={'chin/chin-width-incr': 0.9, 'nose/nose-width2-incr': 0.8,
                                'mouth/mouth-scale-horiz-incr': 0.6, 'head/head-square': 0.6}),
    'face_soft': dict(targets={'head/head-round': 0.7, 'mouth/mouth-lowerlip-volume-incr': 0.9,
                               'mouth/mouth-upperlip-volume-incr': 0.8, 'nose/nose-scale-vert-decr': 0.6}),
}


# ---------------------------------------------------------------- building one body
def target_files(name):
    names = [name.format(s=s) for s in 'lr'] if '{s}' in name else [name]
    return [TARGETS / f'{n}.target.gz' for n in names]


def find_asset(folder, name):
    return str(ASSETS / folder / name / f'{name}.mhclo')


def coords(obj):
    return np.array([v.co for v in obj.data.vertices], np.float64)


def make_human(spec, variant, rig=False):
    macro = TargetService.get_default_macro_info_dict()
    macro.update(gender=spec['gender'], age=0.47, muscle=0.5, weight=0.5, proportions=0.75, cupsize=spec['cup'])
    macro['race'] = dict(asian=0.2, caucasian=0.6, african=0.2)
    macro.update(variant.get('macro', {}))
    body = HumanService.create_human(macro_detail_dict=macro)
    for name, weight in variant.get('targets', {}).items():
        for path in target_files(name):
            if not path.exists():
                raise SystemExit(f'missing face target {path}')
            TargetService.load_target(body, str(path), weight=weight, name=path.stem)
    TargetService.bake_targets(body)
    skeleton = HumanService.add_builtin_rig(body, 'game_engine') if rig else None
    parts = {}
    wanted = [('top', 'clothes', spec['top']), ('shoes', 'clothes', spec['shoes']), ('eyes', 'eyes', 'high-poly'),
              ('brows', 'eyebrows', 'eyebrow001'), ('lashes', 'eyelashes', 'eyelashes01'), ('hair_long', 'hair', 'long01')]
    for key, folder, name in wanted:
        kind = {'clothes': 'Clothes', 'eyes': 'Eyes', 'eyebrows': 'Eyebrows', 'eyelashes': 'Eyelashes', 'hair': 'Hair'}[folder]
        obj = HumanService.add_mhclo_asset(find_asset(folder, name), body, asset_type=kind, subdiv_levels=0,
                                           material_type='NONE', set_up_rigging=rig, interpolate_weights=rig,
                                           import_weights=rig, import_subrig=False)
        if obj is None:  # add_mhclo_asset returns nothing; the new child is the latest object
            obj = [o for o in bpy.data.objects if o.name.startswith(body.name.split('.')[0] + '.' + name)][-1]
        parts[key] = obj
    bpy.context.view_layer.update()
    return body, skeleton, parts


def wipe():
    bpy.ops.wm.read_homefile(use_empty=True)


# ---------------------------------------------------------------- landmarks on the face
def landmarks(body, parts, joints, body_ids):
    co = coords(body)[body_ids]
    mesh = body.data
    bvh_verts = [v.co.copy() for v in mesh.vertices]
    keep = set(body_ids.tolist())
    polys = [list(p.vertices) for p in mesh.polygons if all(i in keep for i in p.vertices)]
    bvh = BVHTree.FromPolygons(bvh_verts, polys)

    eyes = coords(parts['eyes'])
    left, right = eyes[eyes[:, 0] > 0], eyes[eyes[:, 0] < 0]
    eye_l = (left.max(0) + left.min(0)) / 2
    eye_r = (right.max(0) + right.min(0)) / 2
    radius = (left[:, 2].max() - left[:, 2].min()) / 2

    def front(x, z):
        hit = bvh.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)))
        return np.array(hit[0]) if hit[0] else None

    # Nose tip is the most forward midline point below the eyes; the lips follow the profile down.
    zs = np.arange(eye_l[2] - 0.005, eye_l[2] - 0.15, -0.001)
    profile = [(z, front(0.0, z)) for z in zs]
    profile = [(z, h[1]) for z, h in profile if h is not None]
    nose_z, nose_y = min([q for q in profile if q[0] > eye_l[2] - 0.065], key=lambda q: q[1])
    below = [q for q in profile if q[0] < nose_z - 0.016]
    bumps = [below[i] for i in range(2, len(below) - 2)
             if below[i][1] <= min(below[i - 2][1], below[i - 1][1]) and below[i][1] < min(below[i + 1][1], below[i + 2][1])]
    upper_lip = bumps[0]
    lower_lip = next((b for b in bumps[1:] if b[0] < upper_lip[0] - 0.006), (upper_lip[0] - 0.017, upper_lip[1]))
    chin = np.array([0.0, front(0.0, lower_lip[0] - 0.03)[1], lower_lip[0] - 0.035])

    head_z = joints['head'][0][2]
    band = co[(co[:, 2] > eye_l[2] - 0.06) & (co[:, 2] < eye_l[2] + 0.025) & (co[:, 2] > head_z - 0.03)]
    widest = band[:, 0].max()
    ear = band[(band[:, 0] > widest - 0.017)]
    lobe = ear[np.argmin(ear[:, 2])]
    helix = ear[np.argmax(ear[:, 2])]

    top = co[:, 2].max()
    ear_y = lobe[1]
    brow_z = coords(parts['brows'])[:, 2].max()

    def scalp(p):
        """Signed height above the hairline (positive = scalp)."""
        y = np.clip((p[:, 1] - (ear_y - 0.085)) / 0.17, 0, 1)  # 0 at the forehead, 1 at the back
        line = np.interp(y, [0, 0.25, 0.5, 0.72, 1.0],
                         [brow_z + 0.05, brow_z + 0.032, eye_l[2] + 0.028, eye_l[2] - 0.03, eye_l[2] - 0.052])
        return p[:, 2] - line

    return dict(eye_l=eye_l, eye_r=eye_r, eye_radius=radius, nose=np.array([0, nose_y, nose_z]),
                upper_lip=np.array([0, upper_lip[1], upper_lip[0]]), lower_lip=np.array([0, lower_lip[1], lower_lip[0]]),
                chin=chin, lobe=lobe, helix=helix, top=top, brow_z=brow_z, scalp=scalp, bvh=bvh, front=front,
                centre=np.array([0.0, ear_y - 0.005, eye_l[2] + 0.012]))


# ---------------------------------------------------------------- mesh helpers
class Mesh:
    """Collects triangles and remembers which body point each piece is anchored to."""

    def __init__(self):
        self.v, self.f, self.uv, self.anchor = [], [], [], []

    def tube(self, path, radii, sides, anchor, closed=False, jitter=0.0, u_scale=1.0):
        base = len(self.v)
        n = len(path)
        path = [Vector(p) for p in path]
        previous = None
        for i, p in enumerate(path):
            a = path[(i - 1) % n] if (closed or i > 0) else p
            b = path[(i + 1) % n] if (closed or i < n - 1) else p
            t = (b - a).normalized()
            if previous is None:
                previous = t.orthogonal().normalized()
            normal = (previous - t * previous.dot(t)).normalized()
            previous = normal
            binormal = t.cross(normal)
            for s in range(sides + 1):
                a2 = s / sides * math.tau
                r = radii[i] * (1 + (random.uniform(-jitter, jitter) if s < sides else 0))
                self.v.append(p + (normal * math.cos(a2) + binormal * math.sin(a2)) * r)
                self.anchor.append(anchor)
        loops = n if closed else n - 1
        for i in range(loops):
            j = (i + 1) % n
            for s in range(sides):
                q = [base + i * (sides + 1) + s, base + j * (sides + 1) + s,
                     base + j * (sides + 1) + s + 1, base + i * (sides + 1) + s + 1]
                self.f.append(q)
                u0, u1 = s / sides * u_scale, (s + 1) / sides * u_scale
                v0, v1 = i / loops, (i + 1) / loops
                self.uv.append([(u0, v0), (u0, v1), (u1, v1), (u1, v0)])

    def ribbon(self, path, widths, side, anchor, u0, u1):
        base = len(self.v)
        side = Vector(side).normalized()
        for p, w in zip(path, widths):
            self.v += [Vector(p) - side * w, Vector(p) + side * w]
            self.anchor += [anchor, anchor]
        n = len(path)
        for i in range(n - 1):
            self.f.append([base + i * 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2])
            v0, v1 = i / (n - 1), (i + 1) / (n - 1)
            self.uv.append([(u0, v0), (u1, v0), (u1, v1), (u0, v1)])

    def ball(self, centre, radius, anchor):
        path = [Vector(centre) + Vector((0, 0, radius * math.cos(a))) for a in np.linspace(0, math.pi, 7)]
        self.tube(path, [max(radius * math.sin(a), 1e-5) for a in np.linspace(0, math.pi, 7)], 8, anchor)

    def ring(self, centre, axis, radius, thickness, anchor, gap=0.0):
        axis = Vector(axis).normalized()
        a = axis.orthogonal().normalized()
        b = axis.cross(a)
        n = 20
        path = [Vector(centre) + (a * math.cos(t) + b * math.sin(t)) * radius
                for t in (i / n * math.tau for i in range(n))]
        self.tube(path, [thickness] * n, 7, anchor, closed=True)

    def object(self, name, rig, material):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.v, [], self.f)
        layer = mesh.uv_layers.new(name='UVMap')
        for poly, uvs in zip(mesh.polygons, self.uv):
            for loop, uv in zip(poly.loop_indices, uvs):
                layer.data[loop].uv = uv
            poly.use_smooth = True
        mesh.materials.append(material)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = rig
        obj.modifiers.new('rig', 'ARMATURE').object = rig
        obj.vertex_groups.new(name='head').add(range(len(self.v)), 1.0, 'REPLACE')
        return obj


# ---------------------------------------------------------------- punk hair
def scalp_point(marks, direction):
    c = Vector(marks['centre'])
    d = Vector(direction).normalized()
    hit = marks['bvh'].ray_cast(c + d * 0.4, -d)
    return (hit[0] if hit[0] else c + d * 0.1), d


def spike(mesh, marks, anchor_of, root, direction, length, radius, strands, curl):
    """A gelled spike: a tapered core wrapped in fine separate strands."""
    d = Vector(direction).normalized()
    bend = Vector((random.uniform(-1, 1), curl, random.uniform(-0.3, 0.3))) * length * 0.07
    anchor = anchor_of(root)
    steps = 7
    spine = [root - d * 0.006 + d * length * t + bend * t * t for t in np.linspace(0, 1, steps)]
    radii = [radius * (1 - t) ** 0.85 + 0.0004 for t in np.linspace(0, 1, steps)]
    mesh.tube(spine, radii, 9, anchor, jitter=0.16, u_scale=3)
    side = d.orthogonal().normalized()
    for _ in range(strands):
        turn = Matrix.Rotation(random.uniform(0, math.tau), 3, d)
        off = turn @ side
        reach = random.uniform(0.72, 1.1)
        path = [spine[0] + off * radius * 1.45 * random.uniform(0.7, 1.15)]
        for k in (0.35, 0.68, 1.0):
            t = k * reach
            i = min(t, 1.0) * (steps - 1)
            lo = int(i)
            p = spine[lo].lerp(spine[min(lo + 1, steps - 1)], i - lo) + d * max(t - 1, 0) * length
            path.append(p + off * radius * (1 - min(t, 1)) * 1.12 + off * 0.0012)
        w = random.uniform(0.0009, 0.0019)
        u = random.random() * 0.8
        mesh.ribbon(path, [w, w * 0.85, w * 0.55, 0.0001], d.cross(off), anchor, u, u + 0.12)


def liberty(marks, anchor_of):
    mesh = Mesh()
    angles = [-52, -34, -15, 5, 26, 48, 72, 96]  # degrees back from straight up
    for i, deg in enumerate(angles):
        a = math.radians(deg)
        root, d = scalp_point(marks, (0, math.sin(a), math.cos(a)))
        length = 0.15 + 0.045 * math.sin(math.pi * (i + 0.8) / (len(angles) + 0.6))
        spike(mesh, marks, anchor_of, root, d, length, 0.019, 95, 0.5)
    for deg in (-30, 5, 42, 80):
        for side in (-1, 1):
            a = math.radians(deg)
            root, d = scalp_point(marks, (side * 0.75, math.sin(a), math.cos(a)))
            spike(mesh, marks, anchor_of, root, d, 0.125, 0.015, 60, 0.5)
    return mesh


def mohawk(marks, anchor_of):
    mesh = Mesh()
    for i in range(1500):
        t = random.random()
        a = math.radians(-58 + 170 * t)
        x = random.gauss(0, 0.0075)
        root, d = scalp_point(marks, (x * 9, math.sin(a), math.cos(a)))
        height = (0.075 + 0.045 * math.sin(math.pi * min(t * 1.15, 1))) * random.uniform(0.7, 1.12)
        lean = Vector((x * 4 + random.gauss(0, 0.07), 0.18 + random.gauss(0, 0.08), 0))
        direction = (d + lean).normalized()
        path = [root, root + direction * height * 0.4, root + direction * height * 0.74, root + direction * height]
        w = random.uniform(0.0012, 0.0028)
        u = random.random() * 0.8
        mesh.ribbon(path, [w, w * 0.8, w * 0.45, 0.0001], (random.uniform(-1, 1), random.uniform(-0.4, 0.4), 0.05),
                    anchor_of(root), u, u + 0.15)
    return mesh


def crop(marks, anchor_of):
    mesh = Mesh()
    placed = []
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(700):
        z = 1 - (i + 0.5) / 700 * 1.5
        r = math.sqrt(max(0, 1 - z * z))
        root, d = scalp_point(marks, (math.cos(golden * i) * r, math.sin(golden * i) * r, z))
        if marks['scalp'](np.array([root]))[0] < 0.012 or any((root - p).length < 0.014 for p in placed):
            continue
        placed.append(root)
        direction = (d + Vector((random.gauss(0, 0.18), random.gauss(-0.08, 0.18), 0.25))).normalized()
        spike(mesh, marks, anchor_of, root, direction, random.uniform(0.028, 0.048), 0.0058, 9, 0.3)
    return mesh


# ---------------------------------------------------------------- piercings
def piercings(marks, anchor_of):
    front, bvh = marks['front'], marks['bvh']
    out = {}

    def new(name):
        out[name] = Mesh()
        return out[name]

    def skin(x, z, lift=0.0006):
        p = front(x, z)
        return Vector((p[0], p[1] - lift, p[2]))

    nose = Vector(marks['nose'])
    m = new('septum')
    base = skin(0.0, nose.z - 0.0125)
    centre = base + Vector((0, -0.0004, -0.0042))
    m.ring(centre, (0, 1, 0.12), 0.0064, 0.0008, anchor_of(base))
    for sx in (-1, 1):
        m.ball(centre + Vector((sx * 0.0055, 0, -0.0035)), 0.0017, anchor_of(base))

    m = new('nose')
    p = skin(0.0145, nose.z - 0.003, 0.0008)
    m.ball(p, 0.0022, anchor_of(p))

    m = new('eyebrow')
    eye = Vector(marks['eye_l'])
    low = skin(eye.x + 0.0215, eye.z + 0.012, 0.0012)
    high = skin(eye.x + 0.0235, eye.z + 0.028, 0.0012)
    m.tube([low, low.lerp(high, 0.5) + Vector((0, -0.0022, 0)), high], [0.0008] * 3, 7, anchor_of(low))
    m.ball(low, 0.002, anchor_of(low))
    m.ball(high, 0.002, anchor_of(high))

    m = new('lip')
    lip = Vector(marks['lower_lip'])
    p = skin(0.0125, lip.z - 0.002, -0.0012)
    m.ring(p, (0.92, 0.35, 0), 0.0058, 0.00085, anchor_of(p))
    m.ball(p + Vector((0, -0.0057, -0.001)), 0.0019, anchor_of(p))

    stretch = new('stretchers')
    chains = new('earchains')
    for sx in (-1, 1):
        lobe = Vector(marks['lobe']) * 1.0
        helix = Vector(marks['helix']) * 1.0
        lobe.x *= sx
        helix.x *= sx
        plug = lobe + Vector((sx * 0.0012, -0.001, 0.0085))
        stretch.ring(plug, (1, 0.25 * sx, 0), 0.0078, 0.0023, anchor_of(lobe))
        a = helix + Vector((sx * 0.002, 0.004, -0.008))
        b = lobe + Vector((sx * 0.003, -0.001, 0.004))
        sag = Vector((sx * 0.013, 0.008, -0.028))
        path = [a.lerp(b, t) + sag * math.sin(math.pi * t) for t in np.linspace(0, 1, 17)]
        for i in range(16):
            mid = path[i].lerp(path[i + 1], 0.5)
            along = (path[i + 1] - path[i]).normalized()
            axis = along.orthogonal().normalized()
            if i % 2:
                axis = along.cross(axis)
            chains.ring(mid, axis, max((path[i + 1] - path[i]).length * 0.68, 0.0022), 0.00055, anchor_of(lobe))
        chains.ball(a, 0.0023, anchor_of(a))
        chains.ball(b, 0.0023, anchor_of(b))
    return out


# ---------------------------------------------------------------- textures
def save_image(rgba, path, jpg=False):
    h, w = rgba.shape[:2]
    img = bpy.data.images.new(path.stem, w, h, alpha=not jpg)
    img.pixels.foreach_set(np.ascontiguousarray(rgba, np.float32).ravel())
    scene = bpy.context.scene
    scene.render.image_settings.file_format = 'JPEG' if jpg else 'PNG'
    img.filepath_raw = str(path)
    img.file_format = 'JPEG' if jpg else 'PNG'
    img.save(quality=88) if jpg else img.save()
    bpy.data.images.remove(img)


def load_image(path, size=None):
    img = bpy.data.images.load(str(path))
    if size:
        img.scale(size, size)
    w, h = img.size
    data = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(data)
    bpy.data.images.remove(img)
    return data.reshape(h, w, 4)


def diffuse_of(folder, name):
    """The texture an asset's material file points at."""
    for line in (ASSETS / folder / name / f'{name}.mhmat').read_text(errors='ignore').splitlines():
        if line.startswith('diffuseTexture'):
            return (ASSETS / folder / name / line.split(None, 1)[1].strip()).resolve()
    raise SystemExit(f'no diffuse texture for {name}')


def export_textures(sex, spec):
    tex = OUT / sex
    tex.mkdir(parents=True, exist_ok=True)
    for tone, skin in spec['skins'].items():
        lines = (ASSETS / 'skins' / skin / f'{skin}.mhmat').read_text(errors='ignore').splitlines()
        file = next(l.split(None, 1)[1].strip() for l in lines if l.startswith('diffuseTexture'))
        save_image(load_image(ASSETS / 'skins' / skin / file, 2048), tex / f'skin_{tone}.jpg', jpg=True)
    for key, folder, name in (('top', 'clothes', spec['top']), ('shoes', 'clothes', spec['shoes'])):
        rgba = load_image(diffuse_of(folder, name), 1024)
        if key == 'top':  # placeholder clothes: washed black, so no stock logo shows
            grey = rgba[..., :3] @ np.array([0.3, 0.59, 0.11], np.float32)
            rgba[..., :3] = (0.05 + grey * 0.05)[..., None]
        else:
            rgba[..., :3] *= 0.7
        save_image(rgba, tex / f'{key}.jpg', jpg=True)
        normal = ASSETS / folder / name / f'{name}_normal.png'
        if normal.exists():
            save_image(load_image(normal, 1024), tex / f'{key}_normal.jpg', jpg=True)
    # Hair, brows and lashes are made grey so the game can dye them any colour.
    for name, path, size in (('hair_long', diffuse_of('hair', 'long01'), 1024),
                             ('brows', diffuse_of('eyebrows', 'eyebrow001'), None),
                             ('lashes', diffuse_of('eyelashes', 'eyelashes01'), None)):
        rgba = load_image(path, size)
        grey = rgba[..., :3] @ np.array([0.3, 0.59, 0.11], np.float32)
        grey /= max(np.percentile(grey[rgba[..., 3] > 0.5], 96), 1e-3)
        rgba[..., :3] = np.clip(grey, 0, 1)[..., None]
        save_image(rgba, tex / f'{name}.png')
    eyes = OUT / 'eyes'
    eyes.mkdir(parents=True, exist_ok=True)
    for colour in ('brown', 'green', 'blue', 'grey', 'ice'):
        save_image(load_image(ASSETS / 'eyes/materials' / f'{colour}_eye.png', 512), eyes / f'{colour}.png')


# ---------------------------------------------------------------- animation
SOURCE_BONES = {
    'pelvis': 'DEF-hips', 'spine_01': 'DEF-spine.001', 'spine_02': 'DEF-spine.002', 'spine_03': 'DEF-spine.003',
    'neck_01': 'DEF-neck', 'head': 'DEF-head',
}
for s, S in (('l', 'L'), ('r', 'R')):
    SOURCE_BONES.update({
        f'clavicle_{s}': f'DEF-shoulder.{S}', f'upperarm_{s}': f'DEF-upper_arm.{S}', f'lowerarm_{s}': f'DEF-forearm.{S}',
        f'hand_{s}': f'DEF-hand.{S}', f'thigh_{s}': f'DEF-thigh.{S}', f'calf_{s}': f'DEF-shin.{S}',
        f'foot_{s}': f'DEF-foot.{S}', f'ball_{s}': f'DEF-toe.{S}',
    })
    for finger, src in (('thumb', 'thumb'), ('index', 'f_index'), ('middle', 'f_middle'), ('ring', 'f_ring'), ('pinky', 'f_pinky')):
        for i in (1, 2, 3):
            SOURCE_BONES[f'{finger}_0{i}_{s}'] = f'DEF-{src}.0{i}.{S}'

# Bone -> the joint it points at, for lining up the two rest poses.
CHILD = {}
for s in 'lr':
    CHILD.update({f'upperarm_{s}': f'lowerarm_{s}', f'lowerarm_{s}': f'hand_{s}', f'hand_{s}': f'middle_01_{s}',
                  f'thigh_{s}': f'calf_{s}', f'calf_{s}': f'foot_{s}', f'foot_{s}': f'ball_{s}'})
    for finger in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        CHILD[f'{finger}_01_{s}'] = f'{finger}_02_{s}'
        CHILD[f'{finger}_02_{s}'] = f'{finger}_03_{s}'

# Game name -> source motion, from the two Universal Animation Library packs (both CC0).
CLIPS = {'idle': 'Idle_Loop', 'walk': 'Walk_Loop', 'run': 'Sprint_Loop', 'attack': 'Punch_Jab',
         'torch': 'Idle_Torch_Loop', 'ready': 'Pistol_Idle_Loop', 'aim': 'Pistol_Aim_Neutral', 'shoot': 'Pistol_Shoot',
         'reload': 'Pistol_Reload', 'swing': 'Sword_Attack', 'hurt': 'Hit_Chest', 'die': 'Death01'}
CLIPS_2 = {'z_idle': 'Zombie_Idle_Loop', 'z_walk': 'Zombie_Walk_Fwd_Loop', 'z_attack': 'Zombie_Scratch', 'z_rise': 'LayToIdle'}
GRIPPING = {'attack', 'torch', 'ready', 'aim', 'shoot', 'reload', 'swing'}  # fingers fully closed
# The second pack already uses these skeleton names.
BONES_2 = {k: ('Head' if k == 'head' else k) for k in SOURCE_BONES}
LIBRARIES = (('anim1/x/AnimationLibrary_Godot_Standard.glb', CLIPS, SOURCE_BONES),
             ('anim2/x/UAL2_Standard.glb', CLIPS_2, BONES_2))


def retarget(rig):
    made = []
    for library, clips, bones in LIBRARIES:
        made += retarget_from(rig, library, clips, bones)
    rig.animation_data.action = None
    # each action becomes one clip in the GLB, named after the game name
    for action, name in zip(made, [*CLIPS, *CLIPS_2]):
        action.name = name
        action.use_fake_user = True


def retarget_from(rig, library, clips, bones):
    scene = bpy.context.scene
    scene.render.fps = FPS
    before = set(bpy.data.objects)
    existing = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=str(ROOT / 'art-source' / library))
    imported = [o for o in bpy.data.objects if o not in before]
    source = next(o for o in imported if o.type == 'ARMATURE')
    actions = {a.name.split('|')[-1]: a for a in bpy.data.actions if a not in existing}

    def src_rest(name):
        return source.matrix_world @ source.data.bones[bones[name]].matrix_local

    rest = {b.name: b.matrix_local.copy() for b in rig.data.bones}
    key = {n: ('head' if n.lower() == 'head' else n) for n in rest}
    names = [b.name for b in rig.data.bones]  # parents come before children
    mapped = {n: key[n] for n in names if key[n] in bones and bones[key[n]] in source.data.bones}
    by_key = {v: k for k, v in mapped.items()}

    def basis(forward, across):
        f = forward.normalized()
        a = (across - f * across.dot(f)).normalized()
        return Matrix((f, a, f.cross(a))).transposed()

    align = {}
    for name, k in mapped.items():
        if k in CHILD and CHILD[k] in by_key:
            t = rest[by_key[CHILD[k]]].translation - rest[name].translation
            s = src_rest(CHILD[k]).translation - src_rest(k).translation
            if k.startswith('hand_'):  # also match the roll of the palm
                side = k[-1]
                ta = rest[by_key[f'index_01_{side}']].translation - rest[by_key[f'pinky_01_{side}']].translation
                sa = src_rest(f'index_01_{side}').translation - src_rest(f'pinky_01_{side}').translation
                align[name] = (basis(s, sa) @ basis(t, ta).transposed()).to_quaternion()
            else:
                align[name] = t.rotation_difference(s)
    for name, k in mapped.items():  # finger tips and toes follow their parent
        if name not in align:
            parent = rig.data.bones[name].parent
            follows = k.startswith(('thumb', 'index', 'middle', 'ring', 'pinky', 'ball'))
            align[name] = align.get(parent.name) if follows and parent and parent.name in align else None

    hip = by_key['pelvis']
    ratio = rest[hip].translation.z / src_rest('pelvis').translation.z
    made = []

    def damping(clip, k):
        """How much of the source motion to take: less gives relaxed hands and a natural stance."""
        if k.startswith(('index', 'middle', 'ring', 'pinky', 'thumb')):
            return 1.0 if clip in GRIPPING else 0.3
        if clip == 'idle' and k.startswith(('thigh', 'calf', 'foot', 'ball')):
            return 0.35
        return 1.0

    for out_name, src_name in clips.items():
        action = actions[src_name]
        source.animation_data.action = action
        if hasattr(source.animation_data, 'action_slot') and action.slots:
            source.animation_data.action_slot = action.slots[0]
        start, end = (int(round(v)) for v in action.frame_range)
        frames = []
        for frame in range(start, end + 1):
            scene.frame_set(frame)
            frames.append({n: source.matrix_world @ source.pose.bones[bones[k]].matrix for n, k in mapped.items()})

        new = bpy.data.actions.new(out_name)
        rig.animation_data_create()
        rig.animation_data.action = new
        previous = {}
        for i, pose in enumerate(frames):
            world = {}
            for name in names:
                bone = rig.data.bones[name]
                parent = bone.parent
                local_rest = (rest[parent.name].inverted() @ rest[name]) if parent else rest[name]
                inherited = (world[parent.name] @ local_rest) if parent else local_rest
                if name in mapped:
                    k = mapped[name]
                    delta = pose[name].to_quaternion() @ src_rest(k).to_quaternion().inverted()
                    q = rest[name].to_quaternion()
                    if align[name] is not None:
                        q = align[name] @ q
                    q = delta @ q
                    amount = damping(out_name, k)
                    if amount < 1:  # blend towards the bone's own relaxed position
                        q = inherited.to_quaternion().slerp(q, amount)
                    location = inherited.translation
                    if k == 'pelvis':
                        location = rest[name].translation + (pose[name].translation - src_rest(k).translation) * ratio
                    world[name] = Matrix.LocRotScale(location, q, None)
                else:
                    world[name] = inherited
                pb = rig.pose.bones[name]
                m = inherited.inverted() @ world[name]
                pb.rotation_mode = 'QUATERNION'
                q = m.to_quaternion()
                if name in previous:
                    q.make_compatible(previous[name])
                previous[name] = q
                if name in mapped:
                    pb.rotation_quaternion = q
                    pb.keyframe_insert('rotation_quaternion', frame=i)
                    if mapped[name] == 'pelvis':
                        pb.location = m.translation
                        pb.keyframe_insert('location', frame=i)
        # Straight lines between frames: curved ones overshoot and flick limbs for a frame.
        for curve in new.fcurves:
            for key_point in curve.keyframe_points:
                key_point.interpolation = 'LINEAR'
        made.append(new)
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    for o in imported:
        bpy.data.objects.remove(o)
    # Drop the library's own actions, keeping ours (and those made from the other library).
    for a in list(bpy.data.actions):
        if a not in existing and a not in made:
            bpy.data.actions.remove(a)
    return made


# ---------------------------------------------------------------- assembling
def material(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def group_ids(obj, test):
    names = {g.index: g.name for g in obj.vertex_groups}
    return np.array([v.index for v in obj.data.vertices
                     if any(test(names[g.group]) and g.weight > 0.5 for g in v.groups)], int)


def remove_vertices(obj, ids):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in ids], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()


def add_shapes(obj, base, variants):
    obj.shape_key_add(name='Basis', from_mix=False)
    for name, co in variants.items():
        key = obj.shape_key_add(name=name, from_mix=False)
        key.data.foreach_set('co', np.ascontiguousarray(base + (co - base), np.float32).ravel())


def islands(obj):
    parent = list(range(len(obj.data.vertices)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for e in obj.data.edges:
        parent[find(e.vertices[0])] = find(e.vertices[1])
    out = {}
    for i in range(len(parent)):
        out.setdefault(find(i), []).append(i)
    return list(out.values())


def build(sex, spec):
    random.seed(7)
    wipe()
    export_textures(sex, spec)

    shapes = {}
    for name, variant in VARIANTS.items():
        wipe()
        body, _, parts = make_human(spec, variant)
        shapes[name] = {'body': coords(body), **{k: coords(o) for k, o in parts.items()}}

    wipe()
    body, rig, parts = make_human(spec, {}, rig=True)
    rig.name = 'rig'
    base = {'body': coords(body), **{k: coords(o) for k, o in parts.items()}}
    for k, o in list(parts.items()) + [('body', body)]:
        o.parent = rig
        o.matrix_world = Matrix.Identity(4)
        for mod in list(o.modifiers):
            if mod.type != 'ARMATURE':
                o.modifiers.remove(mod)
        if not any(m.type == 'ARMATURE' for m in o.modifiers):
            o.modifiers.new('rig', 'ARMATURE').object = rig

    joints = {}
    for b in rig.data.bones:
        n = 'head' if b.name.lower() == 'head' else b.name
        joints[n] = (np.array(b.head_local, np.float32), np.array(b.tail_local, np.float32))
    for b in rig.data.bones:  # glTF and the animation code expect the lower-case name
        if b.name == 'Head':
            b.name = 'head'

    body_ids = group_ids(body, lambda n: n == 'body')
    deleted = set(group_ids(body, lambda n: n.startswith('Delete.')).tolist())
    marks = landmarks(body, parts, joints, body_ids)

    # Anchor extra pieces to the nearest skin point so they follow face changes.
    skin_co = base['body'][body_ids]

    def anchor_of(point):
        return int(body_ids[np.argmin(((skin_co - np.array(point)) ** 2).sum(1))])

    extras = {'hair_liberty': liberty(marks, anchor_of), 'hair_mohawk': mohawk(marks, anchor_of),
              'hair_crop': crop(marks, anchor_of)}
    for name, mesh in piercings(marks, anchor_of).items():
        extras['pierce_' + name] = mesh
    marks_co = base['body']

    for name, mesh in extras.items():
        obj = mesh.object(name, rig, material('hair' if name.startswith('hair') else 'steel'))
        co = coords(obj)
        add_shapes(obj, co, {v: co + (shapes[v]['body'][mesh.anchor] - marks_co[mesh.anchor]) for v in VARIANTS})

    # Skin overlays, painted from the body before any of it is cut away.
    copy = body.copy()
    copy.data = body.data.copy()
    bpy.context.collection.objects.link(copy)
    remove_vertices(copy, [i for i in range(len(copy.data.vertices)) if i not in set(body_ids.tolist())])
    maps = overlays.uv_maps(copy.data)
    bpy.data.objects.remove(copy)
    for name, mask in overlays.paint(maps, joints, marks).items():
        rgba = np.zeros(mask.shape + (4,), np.float32)
        rgba[..., :3] = mask[..., None]
        rgba[..., 3] = 1
        small = rgba[::2, ::2] if name == 'scalp' else rgba
        save_image(small, OUT / sex / f'mask_{name}.png')

    for k, o in list(parts.items()) + [('body', body)]:
        add_shapes(o, base[k], {v: shapes[v][k] for v in VARIANTS})

    # Kori garments are shaped from the whole body, before anything is trimmed from it.
    whole = garments.duplicate(body, 'whole')
    keep_ids = set(body_ids.tolist())
    garments.delete_faces(whole, lambda f: all(v.index in keep_ids for v in f.verts))
    wardrobe = {}
    for style in garments.TOPS:
        wardrobe.update(garments.top(style, whole, rig, joints, material, Mesh))
    masks = wear_textures.build(ROOT, OUT / 'wear')
    split = joints['spine_01'][0][2] + 0.06
    legwear = [i for part in islands(parts['top']) if base['top'][part, 2].mean() <= split for i in part]
    waist = min(float(base['top'][legwear, 2].max()), joints['pelvis'][0][2] + 0.09)
    for style in ('kori-music-jeans', 'fleece-drawstring-straight-leg-sweatpants', 'grey-wash-sweatpants', 'kori-flared-sweatpants'):
        wardrobe.update(garments.trousers(style, whole, rig, joints, material, Mesh, waist, masks[style]))
    bpy.data.objects.remove(whole)

    # Split the outfit at the waist so the top can be hidden to show a chest tattoo.
    top = parts['top']
    waist = joints['spine_01'][0][2] + 0.06
    upper = [i for part in islands(top) if base['top'][part, 2].mean() > waist for i in part]
    lower = [i for i in range(len(top.data.vertices)) if i not in set(upper)]
    bottom = top.copy()
    bottom.data = top.data.copy()
    bpy.context.collection.objects.link(bottom)
    remove_vertices(top, lower)
    remove_vertices(bottom, upper)

    # Body: drop helper geometry and skin hidden by shoes and trousers; skin under the top is kept apart.
    keep = set(body_ids.tolist())
    covered = deleted & keep
    if sex == 'female':
        neck_z, back_y = joints['neck_01'][0][2], joints['spine_03'][0][1]
        covered -= {i for i in covered
                    if abs(base['body'][i, 0]) < 0.12 and base['body'][i, 2] > neck_z - 0.17 and base['body'][i, 1] < back_y}
    # Reach down past the waistband, so a bare chest has no gap above the trousers.
    under = {i for i in covered if base['body'][i, 2] > joints['pelvis'][0][2]}
    under_obj = body.copy()
    under_obj.data = body.data.copy()
    bpy.context.collection.objects.link(under_obj)
    under_faces = {p.index for p in body.data.polygons if all(i in keep for i in p.vertices)
                   and any(i in under for i in p.vertices)}
    bm = bmesh.new()
    bm.from_mesh(under_obj.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in under_faces], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(under_obj.data)
    bm.free()
    body_source = garments.duplicate(body, 'body_source')
    # Skin normally hidden under sleeves, kept apart so a sleeveless top can show bare arms.
    arm_ids = {i for i, g in enumerate(garments.dominant_groups(body)) if g.startswith(('upperarm', 'lowerarm', 'clavicle', 'spine_02', 'spine_03', 'breast'))}
    arms = garments.duplicate(body, 'body_arms')
    arm_faces = {p.index for p in body.data.polygons if all(i in keep for i in p.vertices)
                 and any(i in covered for i in p.vertices) and any(i in arm_ids for i in p.vertices)}
    bm = bmesh.new()
    bm.from_mesh(arms.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in arm_faces], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(arms.data)
    bm.free()
    remove_vertices(body, [i for i in range(len(body.data.vertices)) if i not in keep or i in covered])

    for garment, lift in ((top, 0.003), (bottom, 0.0045)):
        normals = [v.normal.copy() for v in garment.data.vertices]
        for key in garment.data.shape_keys.key_blocks:
            for point, n in zip(key.data, normals):
                point.co += n * lift
        for v, n in zip(garment.data.vertices, normals):
            v.co += n * lift

    if sex == 'female':
        # No bare-chest view for the female body: keep only the skin that shows inside a collar.
        bpy.data.objects.remove(under_obj)
        under_obj = None
        low = joints['neck_01'][0][2] - 0.1
        ring = {i for i in covered | deleted if i in keep and base['body'][i, 2] > low and abs(base['body'][i, 0]) < 0.12}
        collar = garments.duplicate(body_source, 'body_collar')
        garments.delete_faces(collar, lambda f: all(v.index in keep for v in f.verts) and any(v.index in ring for v in f.verts))
        collar.data.materials.clear()
        collar.data.materials.append(material('skin'))
        pos, _, used = overlays.uv_maps(top.data)
        line = joints['neck_01'][0][2] - 0.135 + (pos[..., 0] / 0.095) ** 2 * 0.115
        cut = used & (pos[..., 1] < joints['spine_03'][0][1]) & (pos[..., 2] > line) & (np.abs(pos[..., 0]) < 0.095)
        rgba = np.ones(cut.shape + (4,), np.float32)
        rgba[..., :3] = np.where(cut, 0.0, 1.0)[..., None]
        save_image(rgba[::2, ::2], OUT / sex / 'top_alpha.png')

    names = {'body': body, 'body_arms': arms, 'body_under': under_obj, 'top': top, 'bottom': bottom}
    names.update({k: parts[k] for k in ('shoes', 'eyes', 'brows', 'lashes', 'hair_long')})
    mats = {'body': 'skin', 'body_arms': 'skin', 'body_under': 'skin', 'top': 'top', 'bottom': 'top', 'shoes': 'shoes', 'eyes': 'eyes',
            'brows': 'brows', 'lashes': 'lashes', 'hair_long': 'hairlong'}
    names = {k: o for k, o in names.items() if o is not None}
    for name, o in names.items():
        o.name = name
        o.data.name = name
        o.data.materials.clear()
        o.data.materials.append(material(mats[name]))
        for poly in o.data.polygons:
            poly.use_smooth = True
            poly.material_index = 0

    bpy.data.objects.remove(body_source)
    for o in wardrobe.values():
        if o.parent != rig:
            o.parent = rig

    retarget(rig)

    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f'{sex}.glb'), export_format='GLB', export_animations=True,
        export_animation_mode='ACTIONS', export_skins=True, export_morph=True, export_morph_normal=False,
        export_apply=False, export_materials='EXPORT', export_image_format='NONE', export_yup=True,
        export_force_sampling=False, export_optimize_animation_size=True)
    print(f'BUILT {sex}: ' + ', '.join(f'{o.name}={len(o.data.vertices)}' for o in bpy.data.objects if o.type == 'MESH'))


for sex, spec in GENDERS.items():
    if '--' in sys.argv and sex not in sys.argv[sys.argv.index('--') + 1:]:
        continue
    build(sex, spec)
print('DONE')
