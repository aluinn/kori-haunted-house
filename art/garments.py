"""Kori Club garments, shaped from each body so they fit and move with it.

Tops and trousers modelled from the photos in public/assets/products/.

Black Zip Up (public/assets/products/black-zip-up): boxy cropped zip hoodie, dropped shoulders,
ribbed cuffs and hem, split front pocket, silver zip, small left-chest print and large back print.
"""
import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def key_coords(obj):
    """name -> (n, 3) for every shape key."""
    out = {}
    for key in obj.data.shape_keys.key_blocks:
        data = np.empty(len(obj.data.vertices) * 3, np.float32)
        key.data.foreach_get('co', data)
        out[key.name] = data.reshape(-1, 3).astype(np.float64)
    return out


def set_keys(obj, coords):
    for key in obj.data.shape_keys.key_blocks:
        key.data.foreach_set('co', np.ascontiguousarray(coords[key.name], np.float32).ravel())
    obj.data.vertices.foreach_set('co', np.ascontiguousarray(coords['Basis'], np.float32).ravel())
    obj.data.update()


def normals(co, tris):
    n = np.zeros_like(co)
    face = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])
    for i in range(3):
        np.add.at(n, tris[:, i], face)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def triangles(mesh):
    mesh.calc_loop_triangles()
    return np.array([t.vertices for t in mesh.loop_triangles], int)


def smooth(co, edges, boundary, iterations, amount=0.55):
    """Laplacian smoothing; open edges only slide along themselves so hems stay put."""
    a = np.concatenate([edges[:, 0], edges[:, 1]])
    b = np.concatenate([edges[:, 1], edges[:, 0]])
    keep = ~boundary[a] | boundary[b]
    a, b = a[keep], b[keep]
    count = np.bincount(a, minlength=len(co)).astype(float)[:, None]
    for _ in range(iterations):
        total = np.zeros_like(co)
        np.add.at(total, a, co[b])
        co = co + (total / np.maximum(count, 1) - co) * amount * (count > 0)
    return co


def clear_of(co, bvh, gap):
    """Push any point closer than `gap` to the skin back outside it."""
    out = co.copy()
    for i, p in enumerate(co):
        hit, n, _, dist = bvh.find_nearest(Vector(p))
        if hit is None:
            continue
        signed = (Vector(p) - hit).dot(n)
        if signed < gap[i] and dist < 0.08:
            out[i] += np.array(n) * (gap[i] - signed)
    return out


def dominant_groups(obj):
    names = {g.index: g.name for g in obj.vertex_groups}
    bones = ('root', 'pelvis', 'spine', 'clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'neck', 'head',
             'breast', 'index', 'middle', 'ring', 'pinky', 'thumb', 'foot', 'ball')
    out = []
    for v in obj.data.vertices:
        best, weight = '', 0
        for g in v.groups:
            name = names[g.group]
            if name.lower().startswith(bones) and g.weight > weight:
                best, weight = name.lower(), g.weight
        out.append(best)
    return out


def duplicate(obj, name):
    new = obj.copy()
    new.data = obj.data.copy()
    new.name = new.data.name = name
    bpy.context.collection.objects.link(new)
    return new


def delete_faces(obj, keep_face):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep_face(f)], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()


# Where each flat photo shows the garment, in 400ths of the photo (collar and hem rows, body sides,
# and the image-right sleeve from shoulder to cuff with its half widths; the other sleeve mirrors it).
TOP_PHOTO = {
    'kori-distressed-tank': dict(collar=123, hem=394, left=38, right=359, shoulder=(300, 130), cuff=(350, 200), wide=20, narrow=15),
    'kori-henley': dict(collar=83, hem=319, left=116, right=284, shoulder=(272, 120), cuff=(366, 303), wide=21, narrow=12),
    'grey-wash-hoodie': dict(collar=90, hem=309, left=116, right=284, shoulder=(272, 132), cuff=(350, 292), wide=24, narrow=13),
}

TOPS = {
    'black-zip-up': dict(zip=True, hood=True, pocket=True, logos=True),
    'leopard-print-waffle-hoodie': dict(zip=True, hood=True, pocket=False, logos=True, tile=(0.30, 0.19)),
    'grey-wash-hoodie': dict(zip=True, hood=True, pocket=False, logos=False, photo=True),
    'kori-distressed-tank': dict(zip=False, hood=True, pocket=False, logos=False, photo=True, sleeveless=True),
    'kori-henley': dict(zip=False, hood=False, pocket=False, logos=False, photo=True, slim=True),
}


def set_uvs(mesh, face_uv):
    while mesh.uv_layers:
        mesh.uv_layers.remove(mesh.uv_layers[0])
    layer = mesh.uv_layers.new(name='UVMap')
    for poly in mesh.polygons:
        uvs = face_uv(poly)
        for loop, vertex, uv in zip(poly.loop_indices, poly.vertices, uvs):
            layer.data[loop].uv = uv


def atlas(front, x, y):
    """Blender UV for a point (x, y in 400ths) of the front or back photo in a side-by-side atlas."""
    x, y = min(max(x / 400, 0.0), 1.0), min(max(y / 400, 0.0), 1.0)
    return (x * 0.5 + (0 if front else 0.5), 1 - y)


def attach(parts, name, built, mat, shell, shaped, rig, prefix=''):
    """A trim mesh that borrows weights and shape changes from the nearest bit of fabric."""
    co = shaped['Basis']
    data = bpy.data.meshes.new(prefix + name)
    data.from_pydata(built.v, [], built.f)
    layer = data.uv_layers.new(name='UVMap')
    for poly, uvs in zip(data.polygons, built.uv):
        for loop, uv in zip(poly.loop_indices, uvs):
            layer.data[loop].uv = uv
        poly.use_smooth = True
    data.materials.append(mat)
    obj = bpy.data.objects.new(prefix + name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = rig
    obj.modifiers.new('rig', 'ARMATURE').object = rig
    points = np.array([list(v) for v in built.v])
    nearest = np.array([int(((co - p) ** 2).sum(1).argmin()) for p in points])
    names = {g.index: g.name for g in shell.vertex_groups}
    made = {}
    for i, src in enumerate(nearest):
        for g in shell.data.vertices[int(src)].groups:
            if g.weight > 0.001:
                group = made.get(names[g.group]) or obj.vertex_groups.new(name=names[g.group])
                made[names[g.group]] = group
                group.add([i], g.weight, 'REPLACE')
    obj.shape_key_add(name='Basis', from_mix=False)
    for key, value in shaped.items():
        if key == 'Basis':
            continue
        block = obj.shape_key_add(name=key, from_mix=False)
        block.data.foreach_set('co', np.ascontiguousarray(points + (value - co)[nearest], np.float32).ravel())
    parts[name] = obj


def top(style_id, source, rig, joints, material, builder):
    """source: the full body mesh with weights and shape keys. Returns {name: object}."""
    style = TOPS[style_id]
    slim = style.get('slim', False)
    cloth, trim_mat = f'wear_{style_id}', f'trim_{style_id}' 
    J = {k: np.array(v[0], float) for k, v in joints.items()}
    neck, pelvis = J['neck_01'], J['pelvis']
    hem_z = pelvis[2] + (-0.005 if slim else 0.025)
    prefix = f'wear_{style_id}_'
    body_keys = key_coords(source)
    body_tris = triangles(source.data)

    # 1. Cut the torso-and-arms shell out of the body, with clean edges at hem, wrists and neck.
    shell = duplicate(source, prefix + 'body')
    groups = dominant_groups(shell)
    wanted = ('root', 'pelvis', 'spine', 'clavicle', 'upperarm', 'lowerarm', 'hand', 'neck', 'breast', 'thigh')
    if style.get('sleeveless'):
        wanted = tuple(w for w in wanted if w not in ('lowerarm', 'hand'))
    use = [g.startswith(wanted) for g in groups]
    delete_faces(shell, lambda f: all(use[v.index] for v in f.verts))
    bm = bmesh.new()
    bm.from_mesh(shell.data)

    def cut(point, direction, region):
        faces = [f for f in bm.faces if region(f.calc_center_median())]
        geom = set(faces)
        for f in faces:
            geom.update(f.edges)
            geom.update(f.verts)
        bmesh.ops.bisect_plane(bm, geom=list(geom), plane_co=Vector(point), plane_no=Vector(direction).normalized(),
                               clear_outer=True, dist=0.0005)

    sleeveless = style.get('sleeveless', False)
    for side, sx in (('l', 1), ('r', -1)):
        wrist, elbow = J[f'hand_{side}'], J[f'lowerarm_{side}']
        if sleeveless:  # cut across the top of the arm: a dropped, raw-edged armhole
            shoulder = J[f'upperarm_{side}']
            axis = (elbow - shoulder) / np.linalg.norm(elbow - shoulder)
            # Only near the shoulder itself: the same plane would otherwise slice the sides off the body.
            cut(shoulder + axis * 0.045, axis, lambda c, sx=sx, s=shoulder: c.x * sx > abs(s[0]) - 0.03 and c.z > s[2] - 0.22)
            continue
        axis = (wrist - elbow) / np.linalg.norm(wrist - elbow)
        cut(wrist - axis * 0.012, axis, lambda c, sx=sx, e=elbow: c.x * sx > abs(e[0]) - 0.02)
    cut((0, 0, hem_z), (0, 0, -1), lambda c: abs(c.x) < 0.3 and c.z < hem_z + 0.12)
    cut((0, neck[1], neck[2] + 0.012), (0, -0.42, 1), lambda c: abs(c.x) < 0.12 and c.z > neck[2] - 0.09)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=1, use_grid_fill=True)
    bm.to_mesh(shell.data)
    boundary_ids = {v.index for v in bm.verts if v.is_boundary}
    bm.free()

    # 2. Give the shell the cut of the garment, separately for every body shape.
    mesh = shell.data
    tris = triangles(mesh)
    edges = np.array([e.vertices for e in mesh.edges], int)
    n_verts = len(mesh.vertices)
    boundary = np.array([i in boundary_ids for i in range(n_verts)])
    keys = key_coords(shell)
    base = keys['Basis']
    groups = dominant_groups(shell)
    arm = np.array([g.startswith(('upperarm', 'lowerarm', 'hand')) for g in groups])

    # How far along each sleeve (0 = shoulder, 1 = wrist), measured on the average body.
    along = np.zeros(n_verts)
    for side, sx in (('l', 1), ('r', -1)):
        a, b = J[f'upperarm_{side}'], J[f'hand_{side}']
        axis = b - a
        t = np.clip(((base - a) @ axis) / (axis @ axis), 0, 1)
        along = np.where(arm & (base[:, 0] * sx > 0), t, along)
    cuff = arm & (along > 0.9)
    hem_band = ~arm & (base[:, 2] < hem_z + 0.055)
    near_neck = np.clip((base[:, 2] - (neck[2] - 0.05)) / 0.05, 0, 1) * (np.abs(base[:, 0]) < 0.1)

    thick = np.where(arm, np.interp(along, [0, 0.25, 0.6, 0.86, 0.91, 1], [0.03, 0.034, 0.032, 0.036, 0.013, 0.01]), 0.03)
    thick = np.where(hem_band, 0.02, thick)
    thick = thick * (1 - near_neck) + 0.011 * near_neck
    gap = np.where(cuff, 0.007, np.where(near_neck > 0.5, 0.008, 0.014))
    if slim:
        thick = np.where(cuff, 0.006, np.where(arm, 0.01, 0.012)) * (1 - near_neck) + 0.007 * near_neck
        gap = np.where(near_neck > 0.5, 0.006, np.where(arm, 0.007, 0.012))
        low = ~arm & (base[:, 2] < pelvis[2] + 0.12)
        thick, gap = np.where(low, 0.027, thick), np.where(low, 0.025, gap)

    # Fabric folds: bunching above the cuffs and hem, creases inside the elbows.
    elbow_t = 0.52
    folds = np.where(arm, 0.0042 * np.sin(along * 95 + base[:, 1] * 60) *
                     (np.exp(-((along - 0.84) / 0.07) ** 2) + 0.7 * np.exp(-((along - elbow_t) / 0.07) ** 2)),
                     0.0045 * np.sin(base[:, 2] * 120 + base[:, 0] * 34) * np.exp(-((base[:, 2] - hem_z - 0.09) / 0.05) ** 2))
    folds[cuff | hem_band] = 0
    if slim:
        folds *= 0.55

    if sleeveless:  # no sleeves to bulk out: the shoulder lies close over the top of the arm
        thick = np.where(arm, 0.012, thick * 0.8)
        gap = np.where(arm, 0.008, gap)
        folds[arm] = 0

    shaped = {}
    for name, co in keys.items():
        soft = smooth(co, edges, boundary, 22)
        n = normals(soft, tris)
        out = soft + n * thick[:, None]
        # Boxy drape: below the chest the fabric hangs from the widest point above it.
        torso = np.nonzero(~arm)[0]
        centre = np.array([0.0, np.median(out[torso, 1])])
        rel = out[torso, :2] - centre
        radius = np.linalg.norm(rel, axis=1)
        angle = np.arctan2(rel[:, 1], rel[:, 0])
        bins = ((angle + np.pi) / (2 * np.pi) * 40).astype(int) % 40
        height = out[torso, 2]
        for b in range(40):
            near = np.nonzero((bins == b) | (bins == (b + 1) % 40) | (bins == (b - 1) % 40))[0]
            mine = np.nonzero(bins == b)[0]
            for i in mine:
                if height[i] > neck[2] - 0.17:
                    continue
                above = radius[near][(height[near] >= height[i]) & (height[near] < neck[2] - 0.12)]
                if not len(above):
                    continue
                v = torso[i]
                pull = 0.6 if slim else np.clip((base[v, 2] - hem_z - 0.01) / 0.07, 0, 1)  # a rib draws it back in
                target = max(radius[i], above.max() * 0.985)
                new = radius[i] + (target - radius[i]) * pull
                out[v, :2] = centre + rel[i] / max(radius[i], 1e-6) * new
        bvh = BVHTree.FromPolygons([Vector(p) for p in body_keys[name]], body_tris.tolist())
        out = clear_of(out, bvh, gap)
        out = smooth(out, edges, boundary, 5, 0.45)
        out = out + normals(out, tris) * folds[:, None]
        out = clear_of(out, bvh, gap)
        # Heavy fleece spans the chest as one gently curved panel instead of tracing it.
        front = ~arm & (out[:, 1] < np.median(out[:, 1]))
        chest = front & ~boundary & (np.abs(out[:, 0]) < 0.15) & (base[:, 2] > neck[2] - 0.32) & (base[:, 2] < neck[2] - 0.09)
        ids = np.nonzero(chest)[0]
        panel = out[:, 1].copy()
        for i in ids:
            level = ids[np.abs(out[ids, 2] - out[i, 2]) < 0.022]
            deepest = (out[level, 1] - 0.9 * out[level, 0] ** 2).min()  # forwards is -y
            fade = np.clip((0.15 - abs(out[i, 0])) / 0.05, 0, 1)
            panel[i] = out[i, 1] + (min(out[i, 1], deepest + 0.9 * out[i, 0] ** 2) - out[i, 1]) * fade
        out[:, 1] = panel
        for _ in range(30):
            calm = smooth(out, edges, boundary, 2)
            out[chest, 1] = np.minimum(out[chest, 1], calm[chest, 1])
        shaped[name] = out
    set_keys(shell, shaped)
    mesh.materials.clear()
    mesh.materials.append(material(cloth))
    for poly in mesh.polygons:
        poly.use_smooth = True
        poly.material_index = 0

    co = shaped['Basis']
    nrm = normals(co, tris)
    bvh = BVHTree.FromPolygons([Vector(p) for p in co], tris.tolist())
    parts = {'body': shell}

    sx_of = np.where(base[:, 0] > 0, 1.0, -1.0)
    sleeve_t, sleeve_across, sleeve_angle, sleeve_len = (np.zeros(n_verts) for _ in range(4))
    for side, sx in (('l', 1), ('r', -1)):
        a, b = J[f'upperarm_{side}'], J[f'hand_{side}']
        axis = (b - a) / np.linalg.norm(b - a)
        up = np.array([-axis[2] * sx, 0.0, axis[0] * sx])
        up /= np.linalg.norm(up)
        mine = np.nonzero(sx_of == sx)[0]
        t = (base[mine] - a) @ (b - a) / ((b - a) @ (b - a))
        off = base[mine] - a - np.outer(t, b - a)
        sleeve_t[mine] = np.clip(t, 0, 1)
        sleeve_len[mine] = t * np.linalg.norm(b - a)
        sleeve_angle[mine] = np.arctan2(off @ np.cross(axis, up), off @ up) * 0.055
        reach = off @ up
        for i, v in enumerate(mine):
            band = np.abs(t - t[i]) < 0.08
            band &= arm[mine]
            width = np.abs(reach[band]).max() if band.any() else 0.06
            sleeve_across[v] = np.clip(reach[i] / max(width, 0.02), -1, 1)

    torso_ids = np.nonzero(~arm)[0]
    extent = {}

    def torso_extent(v):
        if v not in extent:
            band = torso_ids[np.abs(base[torso_ids, 2] - base[v, 2]) < 0.03]
            xs = base[band, 0] if len(band) else base[torso_ids, 0]
            extent[v] = (xs.min(), xs.max())
        return extent[v]

    def shell_uv(poly):
        ids = list(poly.vertices)
        on_arm = sum(arm[i] for i in ids) * 2 > len(ids)
        front = sum(nrm[i][1] for i in ids) < 0
        if style.get('tile'):
            w, h = style['tile']
            if on_arm:
                return [(sleeve_angle[i] / w, sleeve_len[i] / h) for i in ids]
            mid = np.mean([co[i] for i in ids], axis=0)
            side_on = abs(nrm[ids].mean(0)[0]) > 0.75
            return [((co[i][1] if side_on else co[i][0] * (1 if front else -1)) / w, co[i][2] / h) for i in ids]
        if not style.get('photo'):
            return [(co[i][0] * 6, co[i][2] * 6) for i in ids]
        P = TOP_PHOTO[style_id]
        out = []
        face_sx = 1 if sum(base[i][0] for i in ids) > 0 else -1
        for i in ids:
            if on_arm:
                image_right = (face_sx > 0) == front
                shoulder = np.array(P['shoulder'], float)
                cuff_at = np.array(P['cuff'], float)
                if not image_right:
                    shoulder[0], cuff_at[0] = 400 - shoulder[0], 400 - cuff_at[0]
                d = (cuff_at - shoulder) / np.linalg.norm(cuff_at - shoulder)
                outer = np.array([d[1], -d[0]]) if image_right else np.array([-d[1], d[0]])
                t = sleeve_t[i]
                p = shoulder + (cuff_at - shoulder) * t + outer * sleeve_across[i] * (P['wide'] + (P['narrow'] - P['wide']) * t)
                out.append(atlas(front, *p))
            else:
                lo, hi = torso_extent(i)
                s = (base[i][0] - lo) / max(hi - lo, 1e-4)
                if not front:
                    s = 1 - s
                v = np.clip((neck[2] + 0.012 - base[i][2]) / (neck[2] + 0.012 - hem_z), 0, 1)
                out.append(atlas(front, P['left'] + s * (P['right'] - P['left']), P['collar'] + v * (P['hem'] - P['collar'])))
        return out

    set_uvs(mesh, shell_uv)

    def surface(x, z, front=True, lift=0.004):
        sign = -1 if front else 1
        hit, n, _, _ = bvh.ray_cast(Vector((x, sign * 1.0, z)), Vector((0, -sign, 0)))
        if hit is None:
            hit, n, _, _ = bvh.find_nearest(Vector((x, sign * 0.15, z)))
        return hit + Vector((0, sign * lift, 0))

    def add(name, built, mat):
        attach(parts, name, built, material(mat), shell, shaped, rig, prefix)

    # 3. Zip, seams, rib edges and pocket outlines.
    zip_top = neck[2] - 0.03
    line = [surface(0.0, z, True, 0.0035) for z in np.linspace(hem_z + 0.006, zip_top, 34)]
    metal = builder()
    for sx in (-1, 1):
        metal.tube([p + Vector((sx * 0.0035, 0, 0)) for p in line], [0.0017] * len(line), 5, 0)
    for i in range(len(line) - 1):  # teeth
        for t in (0.25, 0.75):
            p = line[i].lerp(line[i + 1], t)
            metal.tube([p + Vector((-0.0032, -0.0008, 0)), p + Vector((0.0032, -0.0008, 0))], [0.0011] * 2, 4, 0)
    pull = line[-1] + Vector((0, -0.004, -0.004))
    metal.tube([pull, pull + Vector((0, -0.003, -0.034))], [0.0032, 0.0022], 6, 0)
    metal.ball(pull, 0.0052, 0)
    if style['zip']:
        add('zip', metal, 'steel')

    seams = builder()

    def seam(points, radius=0.0018):
        seams.tube(points, [radius] * len(points), 5, 0)

    pocket_top, pocket_bottom = hem_z + 0.205, hem_z + 0.058
    width = float(np.abs(co[~arm & (np.abs(base[:, 2] - pocket_top) < 0.03), 0]).max())
    for sx in (-1, 1) if style['pocket'] else ():
        corners = [(0.013, pocket_bottom), (width * 0.86, pocket_bottom), (width * 0.84, pocket_bottom + 0.055),
                   (width * 0.52, pocket_top), (0.013, pocket_top)]
        path = []
        for (ax, az), (bx, bz) in zip(corners, corners[1:] + corners[:1]):
            path += [surface(sx * (ax + (bx - ax) * t), az + (bz - az) * t, True, 0.0022) for t in np.linspace(0, 1, 9)[:-1]]
        seam(path + path[:1], 0.0017)
    for front in () if style.get('photo') else (True, False):
        xs = np.linspace(-width * 0.93, width * 0.93, 30)
        seam([surface(x, hem_z + 0.052, front, 0.001) for x in xs], 0.0021)
    yoke = neck[2] - 0.15
    if style_id == 'black-zip-up':
        seam([surface(x, yoke, False, 0.0012) for x in np.linspace(-width * 0.9, width * 0.9, 28)])

    # Rolled edges round every opening, following the real outline of the fabric.
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    todo = {e for e in bm.edges if e.is_boundary}
    while todo:
        edge = todo.pop()
        loop = [edge.verts[0], edge.verts[1]]
        while True:
            step = next((e for e in loop[-1].link_edges if e in todo), None)
            if step is None:
                break
            todo.remove(step)
            loop.append(step.other_vert(loop[-1]))
        if len(loop) > 6:
            seam([Vector(co[v.index]) for v in loop], 0.0024 if slim else 0.0038)
    bm.free()
    add('seams', seams, trim_mat)

    # 4. The hood, worn down: it rolls off the neckline and lies on the upper back.
    def make_hood():
        hood = builder()
        columns, rows = 22, 10
        collar = []
        for i in range(columns + 1):
            s = i / columns * 2 - 1  # -1 and 1 are either side of the zip
            a = s * np.pi * 0.86     # 0 is the nape
            x = np.sin(a) * 0.078
            y = neck[1] + np.cos(a) * 0.072
            z = neck[2] + 0.012 + 0.42 * (y - neck[1]) + 0.006
            hit = bvh.find_nearest(Vector((x, y, z)))[0]
            collar.append((s, hit + Vector((0, 0, 0.004))))

        def hood_point(s, start, t, layer):
            nape = max(0.0, 1 - s * s) ** 0.7
            drop = 0.035 + 0.17 * nape
            out = Vector((start.x, start.y - neck[1] + 1e-4, 0)).normalized()
            p = start + out * (0.052 * np.sin(np.pi * min(t * 1.15, 1)) + 0.012 * t)
            p.z += 0.026 * np.sin(np.pi * min(t * 2.2, 1)) - drop * t ** 1.4
            p.x *= 1 - 0.55 * t * t
            hit, n, _, _ = bvh.find_nearest(p)
            want = 0.006 + 0.026 * layer * (0.35 + 0.65 * np.sin(np.pi * min(t, 0.93)))
            signed = (p - hit).dot(n)
            if signed < want:
                p += n * (want - signed)
            return p

        for layer in (1.0, 0.25):
            base_index = len(hood.v)
            for s, start in collar:
                for r in range(rows + 1):
                    hood.v.append(hood_point(s, start, r / rows, layer))
            for i in range(columns):
                for r in range(rows):
                    a = base_index + i * (rows + 1) + r
                    b = a + rows + 1
                    hood.f.append([a, b, b + 1, a + 1] if layer > 0.5 else [a, a + 1, b + 1, b])
                    u0, u1 = i / columns, (i + 1) / columns
                    v0, v1 = r / rows, (r + 1) / rows
                    hood.uv.append([(u0, v0), (u1, v0), (u1, v1), (u0, v1)] if layer > 0.5 else
                                   [(u0, v0), (u0, v1), (u1, v1), (u1, v0)])
        # Close the rim between the two layers with a rolled hem.
        count = (columns + 1) * (rows + 1)
        outline = [i * (rows + 1) + rows for i in range(columns + 1)]
        rim = [hood.v[i].lerp(hood.v[i + count], 0.5) for i in outline]
        hood.tube(rim, [0.007] * len(rim), 6, 0)
        for end in (0, columns):
            side = [hood.v[end * (rows + 1) + r].lerp(hood.v[end * (rows + 1) + r + count], 0.5) for r in range(rows + 1)]
            hood.tube(side, [0.006] * len(side), 6, 0)
        if style.get('photo'):  # a plain patch of the back panel
            P = TOP_PHOTO[style_id]
            mid = (P['left'] + P['right']) / 2
            hood.uv = [[atlas(False, mid - 55 + u * 110, P['hem'] - 105 + v * 80) for u, v in face] for face in hood.uv]
        else:
            scale = (0.55 / style['tile'][0], 0.25 / style['tile'][1]) if style.get('tile') else (6, 3)
            hood.uv = [[(u * scale[0], v * scale[1]) for u, v in face] for face in hood.uv]
        add('hood', hood, cloth)

    if style['hood']:
        make_hood()

    # 5. Prints: your logo laid on the fabric, sized and placed from the product photos.
    aspect = 953 / 1767
    torso_width = float(np.abs(co[~arm & (np.abs(base[:, 2] - (neck[2] - 0.2)) < 0.02), 0]).max()) * 2
    length = neck[2] - hem_z

    def print_on(name, centre_x, centre_z, w, front):
        h = w * aspect
        columns, rows = 28, 16
        decal = builder()
        for r in range(rows + 1):
            for c in range(columns + 1):
                u, v = c / columns, r / rows
                # Seen from the front the wearer's left is on the viewer's right; mirrored for the back.
                x = centre_x + (u - 0.5) * w * (1 if front else -1)
                decal.v.append(surface(x, centre_z + (v - 0.5) * h, front, 0.0032))
        for r in range(rows):
            for c in range(columns):
                a = r * (columns + 1) + c
                quad = [a, a + 1, a + columns + 2, a + columns + 1]
                uvs = [(c / columns, r / rows), ((c + 1) / columns, r / rows),
                       ((c + 1) / columns, (r + 1) / rows), (c / columns, (r + 1) / rows)]
                if not front:
                    quad, uvs = quad, uvs
                decal.f.append(quad)
                decal.uv.append(uvs)
        add(name, decal, 'logo')

    if not style['logos']:
        return {prefix + k: o for k, o in parts.items()}
    print_on('logofront', torso_width * 0.21, neck[2] - 0.03 - length * 0.15, torso_width * 0.22, True)
    print_on('logoback', 0.0, neck[2] - length * 0.42, torso_width * 0.6, False)
    return {prefix + k: o for k, o in parts.items()}


def runs(mask_row):
    xs = np.nonzero(mask_row)[0]
    return (xs[0], xs[-1], xs) if len(xs) > 8 else None


def trouser_photo(mask):
    """Reads waist, crotch, hem and leg edges (in pixels) straight from the photo's silhouette."""
    size = mask.shape[0]
    rows = [y for y in range(size) if mask[y].sum() > size * 0.04]
    waist, hem = rows[0], rows[-1] - 12  # above the slanted, uneven bottom edge
    edges, split = {}, []
    for y in range(waist, hem + 1):
        found = runs(mask[y])
        if not found:
            continue
        first, last, xs = found
        span = last - first
        gaps = np.diff(xs)
        central = [i for i in range(len(gaps)) if gaps[i] > 4 and abs(xs[i] - (first + last) / 2) < span * 0.22]
        if central and y > waist + (hem - waist) * 0.2:
            i = max(central, key=lambda i: gaps[i])
            inner = (xs[i], xs[i + 1])
            split.append(y)
        else:
            inner = ((first + last) / 2,) * 2
        edges[y] = (first, inner[0], inner[1], last)
    # The crotch is where the unbroken gap between the legs starts, counting up from the hem
    # (drawstrings and rips higher up are not the crotch).
    crotch = None
    for y in reversed(split):
        if crotch is None or crotch - y <= 4:
            crotch = y
        else:
            break
    return waist, crotch or int(waist + (hem - waist) * 0.35), hem, edges


def trousers(style_id, source, rig, joints, material, builder, waist_z, masks):
    J = {k: np.array(v[0], float) for k, v in joints.items()}
    pelvis = J['pelvis']
    cloth, trim_mat = f'wear_{style_id}', f'trim_{style_id}'
    prefix = f'wear_{style_id}_'
    hem_z = 0.05
    crotch_z = float(J['thigh_l'][2]) - 0.075
    knee = J['calf_l'][2]
    body_keys = key_coords(source)
    body_tris = triangles(source.data)

    shell = duplicate(source, prefix + 'body')
    groups = dominant_groups(shell)
    use = [g.startswith(('root', 'pelvis', 'spine', 'thigh', 'calf', 'foot')) for g in groups]
    delete_faces(shell, lambda f: all(use[v.index] for v in f.verts))
    bm = bmesh.new()
    bm.from_mesh(shell.data)
    for z, direction in ((waist_z, 1), (hem_z, -1)):
        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector((0, 0, z)), plane_no=Vector((0, 0, direction)),
                               clear_outer=True, dist=0.0005)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    boundary_ids = {v.index for v in bm.verts if v.is_boundary}
    bm.to_mesh(shell.data)
    bm.free()

    mesh = shell.data
    tris = triangles(mesh)
    edges = np.array([e.vertices for e in mesh.edges], int)
    n = len(mesh.vertices)
    boundary = np.array([i in boundary_ids for i in range(n)])
    keys = key_coords(shell)
    base = keys['Basis']
    side = np.where(base[:, 0] > 0, 1.0, -1.0)
    leg = base[:, 2] < crotch_z

    shaped = {}
    for name, co in keys.items():
        soft = smooth(co, edges, boundary, 8)
        nrm = normals(soft, tris)
        out = soft + nrm * np.where(base[:, 2] > waist_z - 0.07, 0.008, 0.014)[:, None]
        # Wide straight legs: hang round each leg's own line, opening towards the hem.
        for sx in (-1, 1):
            ids = np.nonzero(side == sx)[0]
            levels = np.linspace(hem_z, crotch_z + 0.02, 16)
            centre = np.array([co[ids[np.abs(base[ids, 2] - z) < 0.045]][:, :2].mean(0) for z in levels])
            for i in ids:
                z = base[i, 2]
                if z > crotch_z + 0.02:
                    continue
                c = np.array([np.interp(z, levels, centre[:, 0]), np.interp(z, levels, centre[:, 1])])
                rel = out[i, :2] - c
                r = np.linalg.norm(rel)
                widths = [0.15, 0.072, 0.095] if style_id == 'kori-flared-sweatpants' else [0.108, 0.097, 0.1]
                want = np.interp(z, [hem_z, knee, crotch_z], widths)
                blend = np.clip((crotch_z + 0.02 - z) / 0.12, 0, 1)
                out[i, :2] = c + rel / max(r, 1e-5) * (r + (max(r, want) - r) * blend)
                out[i, 0] = sx * max(out[i, 0] * sx, 0.005)  # the legs never cross over
        out[boundary & (base[:, 2] < hem_z + 0.01), 2] = hem_z
        bvh = BVHTree.FromPolygons([Vector(p) for p in body_keys[name]], body_tris.tolist())
        gap = np.where(base[:, 2] > waist_z - 0.07, 0.007, 0.012)
        out = clear_of(out, bvh, gap)
        out = smooth(out, edges, boundary, 3, 0.4)
        # Fabric stacking at the ankles and creasing behind the knees.
        fold = 0.004 * np.sin(base[:, 2] * 140 + base[:, 0] * 55) * (
            np.exp(-((base[:, 2] - hem_z - 0.1) / 0.06) ** 2) + 0.5 * np.exp(-((base[:, 2] - knee) / 0.06) ** 2))
        shaped[name] = out + normals(out, tris) * fold[:, None]
    set_keys(shell, shaped)
    mesh.materials.clear()
    mesh.materials.append(material(cloth))
    for poly in mesh.polygons:
        poly.use_smooth = True
        poly.material_index = 0

    co = shaped['Basis']
    nrm = normals(co, tris)
    photos = [trouser_photo(m) for m in masks]
    cache = {}

    def extent(z, sx):
        key = (round(z, 2), sx)
        if key not in cache:
            band = np.abs(base[:, 2] - z) < 0.03
            if sx:
                band &= side == sx
            xs = co[band, 0]
            cache[key] = (xs.min(), xs.max()) if len(xs) else (-0.2, 0.2)
        return cache[key]

    def trouser_uv(poly):
        ids = list(poly.vertices)
        front = sum(nrm[i][1] for i in ids) < 0
        waist, crotch, hem, rows = photos[0 if front else 1]
        known = np.array(sorted(rows))
        size = masks[0].shape[0]
        face_side = 1 if sum(base[i][0] for i in ids) > 0 else -1
        below = sum(base[i][2] for i in ids) / len(ids) < crotch_z
        out = []
        for i in ids:
            z, x = base[i][2], co[i][0]
            image_right = (face_side > 0) == front
            # Each leg of a flat photo can end at a slightly different height.
            half = slice(size // 2, None) if image_right else slice(None, size // 2)
            leg_hem = np.nonzero(masks[0 if front else 1][:, half].sum(axis=1) > size * 0.05)[0][-1] - 12
            y = waist + 2 + np.clip((waist_z - z) / (waist_z - hem_z), 0, 1) * (leg_hem - waist - 2)
            a, b, c, d = rows[int(known[np.abs(known - y).argmin()])]
            lo, hi = extent(z, face_side if below else 0)
            s = np.clip((x - lo) / max(hi - lo, 1e-4), 0, 1)
            if not front:
                s = 1 - s
            left, right = ((c, d) if image_right else (a, b)) if below else (a, d)
            px = left + s * (right - left)
            out.append(atlas(front, px / size * 400, y / size * 400))
        return out

    set_uvs(mesh, trouser_uv)
    parts = {'body': shell}

    # Rolled waistband and hems.
    trim = builder()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    todo = {e for e in bm.edges if e.is_boundary}
    while todo:
        edge = todo.pop()
        loop = [edge.verts[0], edge.verts[1]]
        while True:
            step = next((e for e in loop[-1].link_edges if e in todo), None)
            if step is None:
                break
            todo.remove(step)
            loop.append(step.other_vert(loop[-1]))
        if len(loop) > 6:
            points = [Vector(co[v.index]) for v in loop]
            radius = 0.0045 if points[0].z > crotch_z else 0.0022
            trim.tube(points, [radius] * len(points), 5, 0)
    bm.free()
    attach(parts, prefix + 'trim', trim, material(trim_mat), shell, shaped, rig)
    parts = {k.replace(prefix, ''): v for k, v in parts.items()}
    return {prefix + k: o for k, o in parts.items()}
