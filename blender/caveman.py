"""
Quantum-Beach caveman: procedural model + rig + animations -> GLB

Builds the chibi caveman from the reference sprite sheet (big head, long dark
hair, full beard, tan skin, green leaf skirt, bare feet, wooden club) entirely
from code, skins it to an armature, bakes five animation clips and exports a
single .glb.

Run with Blender:
    blender -b -P blender/caveman.py -- --out models/caveman.glb
or with the `bpy` wheel (pip install bpy):
    python blender/caveman.py --out models/caveman.glb [--blend out.blend] [--preview DIR]

Conventions (Blender space): Z up, character faces -Y, its left side is +X.
In the exported glTF the character faces +Z, Y is up. 1 unit = 1 m, the
character is ~1 m tall.

Clips (30 fps): Idle (loop), Walk (loop), Run (loop), Attack (one-shot),
Wave (loop). Walk/Run are in place; the ground speeds that match their stride
are stored as extras on the armature node (walk_speed, run_speed, in m/s).
"""
import sys, os, math, random, argparse
import bpy, bmesh
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

FPS = 30
RNG = random.Random(7)


# ----------------------------------------------------------------- utilities
def args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(here, '..', 'models', 'caveman.glb'))
    ap.add_argument('--blend', default=None, help='also save a .blend file')
    ap.add_argument('--preview', default=None, help='render preview PNGs into this folder')
    return ap.parse_args(argv)


def lin(hexstr):
    """sRGB hex -> linear RGBA (Blender colour inputs and glTF factors are linear)."""
    h = hexstr.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def clamp(x, a=0.0, b=1.0):
    return a if x < a else b if x > b else x


def smooth(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0)) if e1 != e0 else float(x >= e0)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def make_mat(name, hexcol, rough=0.8, double=False, spec=0.25):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = lin(hexcol)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = 0.0
    if 'Specular IOR Level' in bsdf.inputs:
        bsdf.inputs['Specular IOR Level'].default_value = spec
    m.diffuse_color = lin(hexcol)
    m.use_backface_culling = not double
    return m


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ------------------------------------------------------------------ skeleton
# name, head, tail, parent   (the .R side is mirrored automatically)
BONE_DEF = [
    ('root',        (0, 0, 0),            (0, 0, 0.12),           None),
    ('hips',        (0, 0, 0.30),         (0, 0, 0.38),           'root'),
    ('spine',       (0, 0, 0.38),         (0, 0, 0.47),           'hips'),
    ('chest',       (0, 0, 0.47),         (0, 0, 0.57),           'spine'),
    ('neck',        (0, 0.01, 0.57),      (0, 0.01, 0.635),       'chest'),
    ('head',        (0, 0.01, 0.635),     (0, 0.01, 0.86),        'neck'),
    ('hair1',       (0, 0.13, 0.74),      (0, 0.165, 0.62),       'head'),
    ('hair2',       (0, 0.165, 0.62),     (0, 0.175, 0.48),       'hair1'),
    ('upper_arm.L', (0.15, 0.0, 0.535),   (0.196, -0.003, 0.428), 'chest'),
    ('forearm.L',   (0.196, -0.003, 0.428), (0.215, -0.012, 0.33), 'upper_arm.L'),
    ('hand.L',      (0.215, -0.012, 0.33), (0.224, -0.018, 0.255), 'forearm.L'),
    ('thigh.L',     (0.075, 0, 0.31),     (0.075, 0, 0.17),       'hips'),
    ('shin.L',      (0.075, 0, 0.17),     (0.075, 0, 0.06),       'thigh.L'),
    ('foot.L',      (0.075, 0, 0.06),     (0.075, -0.075, 0.018), 'shin.L'),
]
GRIP = Vector((-0.222, -0.016, 0.29))                 # right fist centre
CLUB_DIR = Vector((-0.34, -0.16, 0.93)).normalized()  # club axis in rest pose
CLUB_REST_PITCH = math.degrees(math.atan2(CLUB_DIR.z, CLUB_DIR.y))


def mirror_defs():
    out = []
    for n, h, t, p in BONE_DEF:
        out.append((n, h, t, p))
        if n.endswith('.L'):
            mx = lambda v: (-v[0], v[1], v[2])
            out.append((n[:-2] + '.R', mx(h), mx(t), p[:-2] + '.R' if p.endswith('.L') else p))
    out.append(('prop.R', tuple(GRIP), tuple(GRIP + CLUB_DIR * 0.12), 'hand.R'))
    return out


BONES = mirror_defs()
BPOS = {n: (Vector(h), Vector(t)) for n, h, t, _ in BONES}

L_THIGH = (BPOS['thigh.L'][0] - BPOS['thigh.L'][1]).length
L_SHIN = (BPOS['shin.L'][0] - BPOS['shin.L'][1]).length
HIP_Z = BPOS['thigh.L'][0].z
ANKLE_Z = BPOS['shin.L'][1].z
L_TOE = 0.07  # ankle -> ball of foot, pivot for heel raise


def build_armature():
    arm = bpy.data.armatures.new('CavemanRig')
    arm.display_type = 'STICK'
    ob = link(bpy.data.objects.new('Caveman', arm))
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for n, h, t, p in BONES:
        b = arm.edit_bones.new(n)
        b.head, b.tail = h, t
        b.roll = 0
        if p:
            b.parent = eb[p]
            b.use_connect = (Vector(h) - eb[p].tail).length < 1e-6
        b.use_deform = n != 'root'
        eb[n] = b
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


# ------------------------------------------------------------- mesh builder
PARTS = {}  # object name -> (per-vertex part tags, per-face part tags)

# AO occluders per part: limbs only shadow themselves, so raising an arm never
# reveals a dark arm-shaped patch baked from the rest pose
OCCLUDERS = {
    'torso': {'torso', 'head', 'legL', 'legR', 'hair', 'beard', 'skirt', 'nose', 'ear'},
    'armL': {'armL'}, 'armR': {'armR'},
    'legL': {'legL', 'legR', 'torso', 'skirt'}, 'legR': {'legL', 'legR', 'torso', 'skirt'},
    'head': {'head', 'hair', 'beard', 'torso', 'nose', 'ear', 'face'},
    'nose': {'head', 'nose', 'beard', 'hair'}, 'ear': {'head', 'ear', 'hair'},
    'hair': {'hair', 'beard', 'head', 'torso'}, 'beard': {'hair', 'beard', 'head', 'torso', 'nose'},
    'club': {'club'},
}


class Builder:
    """Collects verts/faces/material indices/bone weights, then makes one object."""

    def __init__(self, part=None):
        self.v, self.f, self.fm, self.w, self.col, self.vp, self.fp = [], [], [], [], [], [], []
        self.part = part

    def add(self, verts, faces, mat, wfunc, colfunc=None, part=None):
        part = part or self.part or 'misc'
        o = len(self.v)
        for p in verts:
            p = Vector(p)
            self.v.append(p)
            self.w.append(wfunc(p))
            self.col.append(colfunc(p) if colfunc else 1.0)
            self.vp.append(part)
        self.f += [tuple(i + o for i in fc) for fc in faces]
        self.fm += [mat] * len(faces)
        self.fp += [part] * len(faces)

    def build(self, name, mats, rig):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(p) for p in self.v], [], self.f)
        for m in mats:
            me.materials.append(m)
        me.polygons.foreach_set('material_index', self.fm[:len(me.polygons)])
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        me.update()
        ob = link(bpy.data.objects.new(name, me))
        groups = {}
        per_bone = {}
        for i, wd in enumerate(self.w):
            for b, val in wd.items():
                per_bone.setdefault(b, {}).setdefault(round(val, 4), []).append(i)
        for b, byval in per_bone.items():
            g = ob.vertex_groups.new(name=b)
            for val, idx in byval.items():
                if val > 0:
                    g.add(idx, val, 'REPLACE')
        ob.parent = rig
        mod = ob.modifiers.new('Armature', 'ARMATURE')
        mod.object = rig
        ob['_shade'] = self.col
        PARTS[name] = (self.vp, self.fp)
        return ob


def uv_sphere(center, radii, rot=None, segs=20, rings=12):
    bm = bmesh.new()
    mat = Matrix.Translation(center)
    if rot is not None:
        mat = mat @ rot.to_matrix().to_4x4()
    mat = mat @ Matrix.Diagonal((radii[0], radii[1], radii[2], 1.0))
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0, matrix=mat)
    return bm_data(bm)


def bm_data(bm):
    bm.verts.index_update()
    bm.verts.ensure_lookup_table()
    verts = [v.co.copy() for v in bm.verts]
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    return verts, faces


# ---------------------------------------------------------------- metaballs
K_META = 1 / 0.575   # stiffness 2, threshold 0.6: visible radius = 0.575 * radius


def mb(co, r, size=(1, 1, 1), rot=None, neg=False, kind=None):
    return dict(type=kind or ('BALL' if size == (1, 1, 1) and rot is None else 'ELLIPSOID'),
                co=Vector(co), r=r * K_META, size=size, rot=rot, neg=neg)


def mb_caps(a, b, r):
    a, b = Vector(a), Vector(b)
    d = b - a
    return dict(type='CAPSULE', co=(a + b) / 2, r=r * K_META, size=(d.length / 2, 1, 1),
                rot=Vector((1, 0, 0)).rotation_difference(d.normalized()), neg=False)


_meta_id = [0]


def meta_mesh(elements, res=0.007, keep_faces=6000, displace=None, flatten_z=None):
    """Polygonise metaball elements, decimate, return (verts, faces)."""
    _meta_id[0] += 1
    name = 'MetaTmp%d' % _meta_id[0]          # unique family name per call
    data = bpy.data.metaballs.new(name)
    data.resolution = data.render_resolution = res
    data.threshold = 0.6
    ob = link(bpy.data.objects.new(name, data))
    for e in elements:
        el = data.elements.new(type=e['type'])
        el.co = e['co']
        el.radius = e['r']
        el.stiffness = 2.0
        el.use_negative = e['neg']
        if e['type'] in ('ELLIPSOID', 'CAPSULE'):
            el.size_x, el.size_y, el.size_z = e['size']
        if e['rot'] is not None:
            el.rotation = e['rot']
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    bpy.data.metaballs.remove(data)
    if displace:
        me.update()
        for v in me.vertices:
            v.co += v.normal * displace(v.co, v.normal)
    tmp = link(bpy.data.objects.new(name + 'M', me))
    nf = len(me.polygons)
    if nf > keep_faces:
        dec = tmp.modifiers.new('dec', 'DECIMATE')
        dec.ratio = keep_faces / nf
    dg = bpy.context.evaluated_depsgraph_get()
    me2 = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp)
    bpy.data.meshes.remove(me)
    verts = [v.co.copy() for v in me2.vertices]
    if flatten_z is not None:
        for v in verts:
            if v.z < flatten_z:
                v.z = 0.0
    faces = [list(p.vertices) for p in me2.polygons]
    bpy.data.meshes.remove(me2)
    return verts, faces


# ------------------------------------------------------------ weight helpers
def seg_dist(p, a, b):
    ab = b - a
    t = clamp((p - a).dot(ab) / ab.length_squared)
    return (a + ab * t - p).length


def norm_w(ws, top=4, floor=0.015):
    items = sorted(((k, v) for k, v in ws.items() if v > 0), key=lambda kv: -kv[1])[:top]
    items = [(k, v) for k, v in items if v >= floor] or items[:1]
    s = sum(v for _, v in items)
    return {k: v / s for k, v in items}


def dist_w(p, bones, power=4.0, bias=None):
    return norm_w({b: (bias or {}).get(b, 1.0) / (seg_dist(p, *BPOS[b]) + 0.004) ** power for b in bones})


def torso_w(p):
    z = p.z
    a = smooth(0.35, 0.42, z)      # hips -> spine
    b = smooth(0.45, 0.52, z)      # spine -> chest
    c = smooth(0.565, 0.61, z)     # chest -> neck
    d = smooth(0.625, 0.66, z)     # neck -> head
    w = {'hips': 1 - a, 'spine': a * (1 - b), 'chest': b * (1 - c), 'neck': c * (1 - d), 'head': d}
    side = 'L' if p.x > 0 else 'R'
    sh = BPOS['upper_arm.' + side][0]
    k = clamp(1 - (p - sh).length / 0.075) * 0.55 if z > 0.47 else 0.0
    if k:
        w = {n: v * (1 - k) for n, v in w.items()}
        w['upper_arm.' + side] = k
    if z < 0.31:
        k = smooth(0.31, 0.25, z) * smooth(0.015, 0.07, abs(p.x)) * 0.9
        w = {n: v * (1 - k) for n, v in w.items()}
        w['thigh.' + side] = w.get('thigh.' + side, 0) + k
    return norm_w(w)


def head_w(_p):
    return {'head': 1.0}


def hair_w(p):
    t = smooth(0.71, 0.56, p.z) * smooth(0.0, 0.07, p.y)
    u = smooth(0.62, 0.50, p.z)
    return norm_w({'head': 1 - t, 'hair1': t * (1 - u), 'hair2': t * u})


# ---------------------------------------------------------------- the model
HEAD_C = Vector((0, -0.005, 0.765))
HEAD_R = Vector((0.165, 0.157, 0.165))


def head_dir(u_deg, v_deg):
    u, v = math.radians(u_deg), math.radians(v_deg)
    return Vector((math.sin(u) * math.cos(v), -math.cos(u) * math.cos(v), math.sin(v)))


def head_point(u_deg, v_deg, out=0.0):
    d = head_dir(u_deg, v_deg)
    return HEAD_C + Vector((d.x * HEAD_R.x, d.y * HEAD_R.y, d.z * HEAD_R.z)) + d * out, d


def facing(d):
    """Rotation taking local -Y (the 'front' of a feature) onto direction d."""
    return Vector((0, -1, 0)).rotation_difference(d)


def fib_dirs(n):
    out = []
    ga = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        z = 1 - 2 * (i + 0.5) / n
        r = math.sqrt(1 - z * z)
        out.append(Vector((math.cos(ga * i) * r, math.sin(ga * i) * r, z)))
    return out


def body_parts():
    """Torso, arms and legs as metaball blobs (one blob family each)."""
    torso = [
        mb((0, 0.005, 0.335), 0.13, (1.12, 0.95, 0.85)),       # pelvis
        mb((0, -0.022, 0.42), 0.142, (1.04, 1.0, 1.0)),        # belly
        mb((0, 0.0, 0.505), 0.128, (1.2, 0.9, 0.8)),           # chest
        mb((0.13, 0.008, 0.535), 0.066), mb((-0.13, 0.008, 0.535), 0.066),  # shoulders
        mb((0.055, -0.085, 0.51), 0.05), mb((-0.055, -0.085, 0.51), 0.05),  # pecs
        mb_caps((0, 0.012, 0.55), (0, 0.012, 0.65), 0.062),     # neck
    ]
    arm = lambda s: [
        mb_caps((0.15 * s, 0.004, 0.535), (0.196 * s, -0.003, 0.43), 0.05),
        mb((0.198 * s, -0.004, 0.425), 0.043),
        mb_caps((0.198 * s, -0.004, 0.425), (0.214 * s, -0.012, 0.335), 0.041),
        mb((0.212 * s, -0.016, 0.37), 0.045, (1.0, 1.1, 1.15)),           # forearm bulk
        mb((0.222 * s, -0.016, 0.29), 0.047, (0.85, 1.05, 1.05)),         # fist
        mb((0.208 * s, -0.052, 0.305), 0.02),                             # thumb
    ]
    leg = lambda s: [
        mb_caps((0.075 * s, 0.003, 0.31), (0.077 * s, 0.003, 0.172), 0.06),
        mb((0.077 * s, 0.0, 0.168), 0.049),
        mb_caps((0.077 * s, 0.0, 0.168), (0.076 * s, 0.006, 0.07), 0.046),
        mb((0.076 * s, 0.02, 0.125), 0.046),                              # calf
        mb((0.076 * s, 0.01, 0.045), 0.04),                               # heel
        mb((0.078 * s, -0.035, 0.03), 0.05, (0.92, 1.5, 0.62)),           # foot
        mb((0.08 * s, -0.088, 0.027), 0.031, (1.1, 1.0, 0.85)),           # toes
    ]
    return torso, arm, leg


def hair_parts():
    """Hair shell around the head with an open face, long back hair, side locks."""
    R = HEAD_R.x

    def hairline(u):   # lowest pitch (deg) the hair surface may reach at yaw u
        a = abs(u)
        pts = [(0, 50), (10, 41), (28, 27), (50, 12), (72, -4), (95, -42), (115, -90), (180, -90)]
        for (u0, v0), (u1, v1) in zip(pts, pts[1:]):
            if a <= u1:
                return lerp(v0, v1, (a - u0) / (u1 - u0))
        return -90

    els = []
    for d in fib_dirs(190):
        u = math.degrees(math.atan2(d.x, -d.y))
        v = math.degrees(math.asin(clamp(d.z, -1, 1)))
        r = 0.052 + 0.016 * max(0.0, d.z) + 0.01 * max(0.0, d.y)
        rho = math.degrees(r / (R * 1.0)) * 0.88
        if v < hairline(u) + rho:
            continue
        if v < -62:
            continue
        dist = R * (0.93 + 0.07 * max(0.0, d.z)) + 0.01 * max(0.0, d.y)
        els.append(mb(HEAD_C + d * dist, r * RNG.uniform(0.92, 1.08)))
    # long hair down the back (hangs behind neck and shoulder blades)
    rows = [(0.70, 0.15, 7, 0.058), (0.65, 0.155, 7, 0.056), (0.60, 0.16, 7, 0.054),
            (0.55, 0.165, 7, 0.052), (0.505, 0.168, 6, 0.048)]
    for z, w, n, r in rows:
        for i in range(n):
            x = lerp(-w, w, i / (n - 1))
            y = 0.155 + 0.04 * (1 - (x / w) ** 2) * 0.4 + (0.165 - 0.155) * (0.70 - z) / 0.2
            els.append(mb((x, y, z + RNG.uniform(-0.008, 0.008)), r * RNG.uniform(0.92, 1.06)))
    for i in range(9):   # ragged ends
        x = lerp(-0.15, 0.15, i / 8)
        els.append(mb((x, 0.168, 0.47 - 0.018 * (i % 2) + RNG.uniform(-0.006, 0.006)),
                      0.032 + 0.008 * (i % 2)))
    # side locks framing the face, falling behind the shoulders
    for s in (1, -1):
        for z, r, y in ((0.69, 0.05, 0.03), (0.64, 0.046, 0.045), (0.595, 0.038, 0.06)):
            els.append(mb((0.168 * s, y, z), r))
    # parting groove along the top
    els.append(dict(mb_caps((0, -0.135, 0.905), (0, 0.03, 0.99), 0.017), neg=True))
    return els


def beard_parts():
    R = HEAD_R.x

    def beardline(u):  # highest pitch (deg) the beard surface may reach at yaw u
        a = abs(u)
        pts = [(0, -30), (28, -22), (55, -8), (80, 0), (100, 4), (115, -30)]
        for (u0, v0), (u1, v1) in zip(pts, pts[1:]):
            if a <= u1:
                return lerp(v0, v1, (a - u0) / (u1 - u0))
        return -90

    els = []
    for d in fib_dirs(160):
        u = math.degrees(math.atan2(d.x, -d.y))
        v = math.degrees(math.asin(clamp(d.z, -1, 1)))
        if abs(u) > 112 or v > 10:
            continue
        r = 0.05
        rho = math.degrees(r / R) * 0.85
        if v > beardline(u) - rho:
            continue
        els.append(mb(HEAD_C + d * R * 0.9, r * RNG.uniform(0.9, 1.1)))
    # full beard hanging over the upper chest
    for x, y, z, r in [(-0.09, -0.115, 0.615, 0.056), (-0.035, -0.135, 0.605, 0.06),
                       (0.035, -0.135, 0.605, 0.06), (0.09, -0.115, 0.615, 0.056),
                       (-0.06, -0.13, 0.565, 0.052), (0.0, -0.14, 0.56, 0.058),
                       (0.06, -0.13, 0.565, 0.052), (-0.025, -0.13, 0.525, 0.04),
                       (0.03, -0.128, 0.528, 0.038)]:
        els.append(mb((x, y, z), r * RNG.uniform(0.95, 1.05)))
    # moustache
    for s in (1, -1):
        p, d = head_point(13 * s, -19, 0.008)
        q = facing(d) @ Quaternion((0, 1, 0), math.radians(-14 * s))
        els.append(mb(p, 0.03, (1.5, 0.8, 0.62), q))
        p, d = head_point(30 * s, -27, 0.0)
        els.append(mb(p, 0.026))
    return els


def hair_strands(co, n):
    """Small displacement that suggests strands running down the hair."""
    ang = math.atan2(co.x, co.y)
    return 0.0035 * math.sin(ang * 26 + co.z * 18) + 0.002 * math.sin(ang * 61 - co.z * 9)


def build_character(rig):
    M = {
        'skin': make_mat('Skin', '#E9A070', 0.75),
        'nose': make_mat('SkinNose', '#E08C62', 0.7),
        'hair': make_mat('Hair', '#3B281C', 0.62),
        'beard': make_mat('Beard', '#33221A', 0.66),
        'white': make_mat('EyeWhite', '#FBF6EE', 0.35),
        'iris': make_mat('Iris', '#24150E', 0.3, spec=0.6),
        'mouth': make_mat('Mouth', '#7A2E22', 0.6),
        'leaf': make_mat('Leaf', '#6DB33F', 0.7, double=True),
        'leaf2': make_mat('LeafDark', '#4A9A2C', 0.7, double=True),
        'vine': make_mat('Vine', '#3F6B22', 0.8),
        'wood': make_mat('Wood', '#A8703C', 0.85),
        'knot': make_mat('WoodKnot', '#7A4B24', 0.85),
    }
    torso, arm, leg = body_parts()

    # Body: torso + limbs + head sphere + nose (all skin)
    body = Builder()
    v, f = meta_mesh(torso, keep_faces=5200)
    body.add(v, f, 0, torso_w, part='torso')
    for s, side in ((1, 'L'), (-1, 'R')):
        v, f = meta_mesh(arm(s), keep_faces=2200)
        body.add(v, f, 0, lambda p, sd=side: dist_w(p, ['upper_arm.' + sd, 'forearm.' + sd, 'hand.' + sd]), part='arm' + side)
        v, f = meta_mesh(leg(s), keep_faces=2400, flatten_z=0.006)
        body.add(v, f, 0, lambda p, sd=side: dist_w(p, ['thigh.' + sd, 'shin.' + sd, 'foot.' + sd], bias={'foot.' + sd: 1.4}), part='leg' + side)
    v, f = uv_sphere(HEAD_C, HEAD_R, segs=32, rings=20)
    body.add(v, f, 0, head_w, part='head')
    p, d = head_point(0, -6, 0.006)
    v, f = uv_sphere(p, (0.034, 0.03, 0.03), facing(d), 16, 10)
    body.add(v, f, 1, head_w, part='nose')
    for s in (1, -1):        # ears, mostly hidden by the hair
        v, f = uv_sphere(HEAD_C + Vector((0.158 * s, 0.015, -0.01)), (0.02, 0.032, 0.04), segs=12, rings=8)
        body.add(v, f, 0, head_w, part='ear')
    ob_body = body.build('Body', [M['skin'], M['nose']], rig)

    # Hair + beard
    hair = Builder()
    v, f = meta_mesh(hair_parts(), res=0.0065, keep_faces=9000, displace=lambda co, n: hair_strands(co, n))
    hair.add(v, f, 0, hair_w, part='hair')
    beard_verts, beard_faces = meta_mesh(beard_parts(), res=0.006, keep_faces=5000,
                                         displace=lambda co, n: 0.6 * hair_strands(co, n))
    hair.add(beard_verts, beard_faces, 1, head_w, part='beard')
    ob_hair = hair.build('Hair', [M['hair'], M['beard']], rig)

    # Face details: eyes, brows, mouth (placed on the beard surface)
    face = Builder('face')
    for s in (1, -1):
        p, d = head_point(22 * s, 3, -0.012)
        q = facing(d)
        v, fc = uv_sphere(p, (0.03, 0.016, 0.036), q, 16, 10); face.add(v, fc, 0, head_w)
        p2 = p + d * 0.009 + Vector((-0.004 * s, 0, -0.002))
        v, fc = uv_sphere(p2, (0.021, 0.012, 0.027), q, 16, 10); face.add(v, fc, 1, head_w)
        p3 = p2 + d * 0.01 + Vector((0.006 * s, 0, 0.009))
        v, fc = uv_sphere(p3, (0.0065, 0.004, 0.0075), q, 8, 6); face.add(v, fc, 0, head_w)
        p, d = head_point(23 * s, 16, 0.006)
        q = facing(d) @ Quaternion((0, 1, 0), math.radians(8 * s))
        v, fc = uv_sphere(p, (0.04, 0.018, 0.017), q, 14, 8); face.add(v, fc, 2, head_w)
    bvh = BVHTree.FromPolygons(beard_verts, beard_faces)
    org, d = head_point(0, -27, 0.2)
    hit = bvh.ray_cast(org, -d, 0.4)
    mp = (hit[0] if hit[0] is not None else head_point(0, -27, 0.03)[0]) + d * 0.004
    v, fc = uv_sphere(mp, (0.03, 0.012, 0.012), facing(d), 14, 8); face.add(v, fc, 3, head_w)
    ob_face = face.build('Face', [M['white'], M['iris'], M['hair'], M['mouth']], rig)

    ob_skirt = build_skirt(rig, M)
    ob_club = build_club(rig, M)
    return [ob_body, ob_hair, ob_face, ob_skirt, ob_club]


def build_skirt(rig, M):
    sk = Builder('skirt')
    zt, cy = 0.405, -0.014
    rx, ry = 0.175, 0.168

    def skirt_w(p):
        s = clamp((zt - p.z) / (zt - 0.24))
        side_l = smooth(-0.05, 0.05, p.x)
        front = 0.35 + 0.65 * smooth(0.10, -0.10, p.y)
        k = 0.75 * s * front
        return norm_w({'hips': 1 - k, 'thigh.L': k * side_l, 'thigh.R': k * (1 - side_l)})

    def leaf(theta, half, length, rscale, z0):
        cols, rows = [-1, -0.5, 0, 0.5, 1], [0, 0.22, 0.45, 0.7]
        verts, faces = [], []
        for s in rows:
            wid = 0.8 + 0.5 * math.sin(math.pi * min(s / 0.4, 1) * 0.5) if s < 0.4 else 1.3 * (1 - s) / 0.6
            for t in cols:
                a = theta + t * half * wid
                r = rscale * (1 + 0.2 * s) + 0.006 * (1 - abs(t)) + 0.02 * s * s
                verts.append(Vector((math.sin(a) * rx * r, cy - math.cos(a) * ry * r, z0 - s * length)))
        r = rscale * 1.2 + 0.02
        verts.append(Vector((math.sin(theta) * rx * r, cy - math.cos(theta) * ry * r, z0 - length)))
        n, tip = len(cols), len(verts) - 1
        for j in range(len(rows) - 1):
            for i in range(n - 1):
                faces.append([j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i])
        j = len(rows) - 1
        for i in range(n - 1):
            faces.append([j * n + i, j * n + i + 1, tip])
        return verts, faces

    N = 15
    for layer, (mat, rs, off, base_len) in enumerate(((1, 0.985, 0.5, 0.16), (0, 1.03, 0.0, 0.145))):
        for i in range(N):
            th = 2 * math.pi * (i + off) / N + RNG.uniform(-0.04, 0.04)
            ln = base_len * RNG.uniform(0.86, 1.12)
            v, f = leaf(th, math.pi / N * 1.05, ln, rs, zt + 0.004 * layer)
            sk.add(v, f, mat, skirt_w,
                   lambda p: 0.62 + 0.38 * clamp((zt - p.z) / 0.16))
    # vine belt
    bm = bmesh.new()
    seg, ring, tr = 40, 8, 0.012
    rows = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        c = Vector((math.sin(a) * (rx + 0.008), cy - math.cos(a) * (ry + 0.008), zt + 0.004))
        nrm = Vector((math.sin(a) * ry, -math.cos(a) * rx, 0)).normalized()
        row = []
        for j in range(ring):
            b = 2 * math.pi * j / ring
            twist = 0.002 * math.sin(a * 9 + b)
            row.append(bm.verts.new(c + nrm * math.cos(b) * (tr + twist) + Vector((0, 0, math.sin(b) * (tr + twist)))))
        rows.append(row)
    for i in range(seg):
        for j in range(ring):
            a, b = rows[i], rows[(i + 1) % seg]
            bm.faces.new((a[j], b[j], b[(j + 1) % ring], a[(j + 1) % ring]))
    v, f = bm_data(bm)
    sk.add(v, f, 2, lambda p: norm_w({'hips': 1.0}))
    return sk.build('Skirt', [M['leaf'], M['leaf2'], M['vine']], rig)


def build_club(rig, M):
    cl = Builder('club')
    ax = CLUB_DIR
    side = ax.cross(Vector((0, 0, 1))).normalized()
    up = side.cross(ax).normalized()
    start = GRIP - ax * 0.06
    length = 0.44
    prof = [(0.0, 0.0), (0.0, 0.013), (0.02, 0.017), (0.12, 0.018), (0.2, 0.024), (0.28, 0.038),
            (0.35, 0.05), (0.40, 0.052), (0.425, 0.043), (0.44, 0.022), (0.444, 0.0)]
    bm = bmesh.new()
    seg = 14
    rings = []
    for l, r in prof:
        row = []
        for j in range(seg):
            a = 2 * math.pi * j / seg
            wob = 1 + 0.06 * math.sin(a * 3 + l * 20) * (l / length)
            row.append(bm.verts.new(start + ax * l + (side * math.cos(a) + up * math.sin(a)) * r * wob))
        rings.append(row)
    for i in range(len(rings) - 1):
        for j in range(seg):
            a, b = rings[i], rings[i + 1]
            bm.faces.new((a[j], b[j], b[(j + 1) % seg], a[(j + 1) % seg]))   # outward normals
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    v, f = bm_data(bm)
    w = lambda p: {'prop.R': 1.0}
    cl.add(v, f, 0, w)
    for l, a, r in ((0.31, 0.6, 0.016), (0.37, 2.9, 0.014), (0.25, 4.6, 0.012)):
        rr = dict(prof)[min(dict(prof), key=lambda k: abs(k - l))]
        c = start + ax * l + (side * math.cos(a) + up * math.sin(a)) * (rr * 0.95)
        v, f = uv_sphere(c, (r, r, r * 0.8), Vector((0, 0, 1)).rotation_difference(c - (start + ax * l)), 10, 6)
        cl.add(v, f, 1, w)
    return cl.build('Club', [M['wood'], M['knot']], rig)


# --------------------------------------------------------- vertex shading
def bake_vertex_colors(objs):
    """Ambient occlusion (ray traced against the whole character) into COLOR_0."""
    geo = []   # (part, verts, face) for every face of the character
    for ob in objs:
        vs = [v.co.copy() for v in ob.data.vertices]
        geo += [(PARTS[ob.name][1][k], vs, p.vertices) for k, p in enumerate(ob.data.polygons)]
    cache = {}

    def bvh_for(occ):
        key = frozenset(occ)
        if key not in cache:
            allv, allf = [], []
            for part, vs, fv in geo:
                if part in key:
                    o = len(allv)
                    allv += [vs[i] for i in fv]
                    allf.append(list(range(o, o + len(fv))))
            cache[key] = BVHTree.FromPolygons(allv, allf)
        return cache[key]

    dirs = [d for d in fib_dirs(40) if d.z > 0.08][:16]
    for ob in objs:
        me = ob.data
        shade = list(ob['_shade'])
        vparts = PARTS[ob.name][0]
        cols = []
        for i, v in enumerate(me.vertices):
            n = v.normal
            ao = 1.0
            occ = OCCLUDERS.get(vparts[i])
            if occ:
                bvh = bvh_for(occ)
                q = Vector((0, 0, 1)).rotation_difference(n)
                hits = 0
                for d in dirs:
                    dd = q @ d
                    if bvh.ray_cast(v.co + n * 0.0025, dd, 0.09)[0] is not None:
                        hits += 1
                ao = 1 - 0.7 * hits / len(dirs)
                ao *= 0.9 + 0.1 * (n.z * 0.5 + 0.5)
            c = clamp(ao * shade[i], 0.25, 1.0)
            cols += [c, c, c, 1.0]
        attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        attr.data.foreach_set('color', cols)
        me.color_attributes.active_color = attr
        me.color_attributes.render_color_index = me.color_attributes.find('Col')
        del ob['_shade']


# --------------------------------------------------------------- animation
def rot_arm(rx=0.0, ry=0.0, rz=0.0):
    """Rotation given in armature axes (degrees), applied X then Y then Z."""
    q = Quaternion((0, 0, 1), math.radians(rz)) @ Quaternion((0, 1, 0), math.radians(ry)) @ \
        Quaternion((1, 0, 0), math.radians(rx))
    return q


def leg_ik(hip, ankle):
    """Planar 2-bone IK in the Y/Z plane. Returns (thigh, knee) pitch in degrees."""
    dy, dz = ankle[0] - hip[0], ankle[1] - hip[1]
    d = clamp(math.hypot(dy, dz), abs(L_THIGH - L_SHIN) + 1e-4, (L_THIGH + L_SHIN) * 0.9995)
    aD = math.atan2(dy, -dz)
    a = math.acos(clamp((L_THIGH ** 2 + d * d - L_SHIN ** 2) / (2 * L_THIGH * d), -1, 1))
    c = math.acos(clamp((L_THIGH ** 2 + L_SHIN ** 2 - d * d) / (2 * L_THIGH * L_SHIN), -1, 1))
    return math.degrees(aD - a), math.degrees(math.pi - c)


class Pose(dict):
    """bone -> [rx, ry, rz] in armature axes; plus hips offset and club pitch."""

    def __init__(self):
        super().__init__()
        self.hips = Vector((0, 0, 0))
        self.club = CLUB_REST_PITCH   # absolute pitch of the club axis

    def r(self, bone, x=0.0, y=0.0, z=0.0):
        v = self.setdefault(bone, [0.0, 0.0, 0.0])
        v[0] += x; v[1] += y; v[2] += z
        return self

    def x(self, bone):
        return self.get(bone, [0, 0, 0])[0]


def apply_legs(P, feet):
    """feet: {'L': (y, z_ankle, foot_pitch), 'R': ...}; solves IK from hips offset."""
    for s, sgn in (('L', 1), ('R', -1)):
        fy, fz, fp = feet[s]
        yaw = math.radians(P.get('hips', [0, 0, 0])[2])
        hip_y = P.hips.y + math.sin(yaw) * 0.075 * sgn
        th, kn = leg_ik((hip_y, HIP_Z + P.hips.z), (fy, fz))
        P.r('thigh.' + s, th).r('shin.' + s, kn).r('foot.' + s, fp - th - kn)


def finish_club(P, pitch):
    chain = P.x('spine') + P.x('chest') + P.x('upper_arm.R') + P.x('forearm.R') + P.x('hand.R')
    P.club = pitch
    P.r('prop.R', pitch - CLUB_REST_PITCH - chain)


def gait_feet(p, S, beta, lift, front_bias=0.0, kick=0.0):
    """Ankle target for one leg at cycle phase p (0 = heel strike)."""
    yf, yb = -S / 2 + front_bias, S / 2 + front_bias
    if p < beta:
        u = p / beta
        y = lerp(yf, yb, u)
        pitch = -12 * (1 - smooth(0, 0.18, u)) + 24 * smooth(0.68, 1.0, u)
        z = ANKLE_Z + L_TOE * math.sin(math.radians(max(pitch, 0)))
        return y, z, pitch, True
    u = (p - beta) / (1 - beta)
    y = lerp(yb, yf, u * u * (3 - 2 * u)) + kick * math.sin(math.pi * u) * (1 - u)
    pitch = 24 * (1 - u) ** 2 - 12 * u * u
    z = (ANKLE_Z + L_TOE * math.sin(math.radians(24)) * (1 - u) ** 2
         + lift * math.sin(math.pi * u) ** 0.8 + kick * 0.7 * math.sin(math.pi * u) * (1 - u))
    return y, z, pitch, False


def clamp_hips(P, feet_info):
    """Lower the hips just enough that every planted foot stays reachable."""
    reach = (L_THIGH + L_SHIN) * 0.993
    for s, (y, z, _, planted) in feet_info.items():
        if planted:
            dy = y - P.hips.y
            P.hips.z = min(P.hips.z, z + math.sqrt(max(reach ** 2 - dy * dy, 0)) - HIP_Z)


def pose_rest_legs(P):
    apply_legs(P, {'L': (0.0, ANKLE_Z, 0.0), 'R': (0.0, ANKLE_Z, 0.0)})


def anim_idle(f, n):
    p = f / n
    b, h = 2 * math.pi * 2 * p, 2 * math.pi * p          # two breaths, one look-around
    P = Pose()
    P.hips.z = -0.006 - 0.003 * (1 - math.cos(b)) / 2
    P.r('spine', 2 - 1.2 * math.sin(b)).r('chest', -1.5 * math.sin(b), 0, 0)
    P.r('neck', 1.0 * math.sin(b)).r('head', 2 * math.sin(2 * h + 0.6), 3 * math.sin(h + 1.2), 9 * math.sin(h))
    for s, sg in (('L', -1), ('R', 1)):
        P.r('upper_arm.' + s, 2 * math.sin(b - 0.5), sg * (3 + 2.2 * math.sin(b - 0.4)))
        P.r('forearm.' + s, -8 - 3 * math.sin(b - 0.8))
    P.r('hair1', 3 + 2.5 * math.sin(b - 0.9)).r('hair2', 2 + 2.5 * math.sin(b - 1.6))
    pose_rest_legs(P)
    finish_club(P, CLUB_REST_PITCH + 3 * math.sin(b - 1.0))
    return P


WALK = dict(frames=20, S=0.17, beta=0.6, lift=0.045)
RUN = dict(frames=16, S=0.25, beta=0.36, lift=0.065)


def anim_walk(f, n):
    p = f / n
    c = math.cos(2 * math.pi * p)
    P = Pose()
    P.hips.z = -0.018 + 0.008 * math.cos(4 * math.pi * (p - WALK['beta'] / 2))
    P.r('hips', 0, 0, -6 * c)
    feet = {'L': gait_feet(p, WALK['S'], WALK['beta'], WALK['lift']),
            'R': gait_feet((p + 0.5) % 1, WALK['S'], WALK['beta'], WALK['lift'])}
    clamp_hips(P, feet)
    apply_legs(P, {k: v[:3] for k, v in feet.items()})
    P.r('spine', 3, 0, 4.5 * c).r('chest', 2, 2.5 * c, 4.5 * c)
    P.r('neck', 0, 0, -1.5 * c).r('head', -1.5 * math.cos(4 * math.pi * (p - 0.3)), -2.5 * c, -1.5 * c)
    P.r('upper_arm.L', 20 * c, -3).r('upper_arm.R', -20 * c, 3)
    P.r('forearm.L', -(14 + 14 * max(0.0, -c))).r('forearm.R', -(14 + 14 * max(0.0, c)))
    P.r('hand.L', -6 * max(0.0, -c)).r('hand.R', -6 * max(0.0, c))
    P.r('hair1', 7 + 3 * math.sin(4 * math.pi * p - 1.2)).r('hair2', 4 + 3 * math.sin(4 * math.pi * p - 2.0))
    finish_club(P, CLUB_REST_PITCH + 6 * math.sin(2 * math.pi * p - 0.6))
    return P


def anim_run(f, n):
    p = f / n
    c = math.cos(2 * math.pi * p)
    P = Pose()
    P.hips.z = -0.028 - 0.012 * math.cos(4 * math.pi * (p - RUN['beta'] / 2))
    P.r('hips', 0, 0, -8 * c)
    feet = {'L': gait_feet(p, RUN['S'], RUN['beta'], RUN['lift'], 0.02, 0.07),
            'R': gait_feet((p + 0.5) % 1, RUN['S'], RUN['beta'], RUN['lift'], 0.02, 0.07)}
    clamp_hips(P, feet)
    apply_legs(P, {k: v[:3] for k, v in feet.items()})
    P.r('spine', 9, 0, 6 * c).r('chest', 5, 3 * c, 6 * c)
    P.r('neck', -5, 0, -2 * c).r('head', -6 - 2 * math.cos(4 * math.pi * p), -3 * c, -2 * c)
    P.r('upper_arm.L', 34 * c - 8, -6).r('upper_arm.R', -34 * c - 8, 6)
    P.r('forearm.L', -(70 + 15 * c)).r('forearm.R', -(70 - 15 * c))
    P.r('hair1', 16 + 4 * math.sin(4 * math.pi * p - 1.0)).r('hair2', 10 + 5 * math.sin(4 * math.pi * p - 1.8))
    finish_club(P, CLUB_REST_PITCH + 22 + 8 * math.sin(2 * math.pi * p))
    return P


def anim_wave(f, n):
    p = f / n
    w = math.sin(2 * math.pi * 2 * p)
    P = Pose()
    P.hips.z = -0.008 - 0.006 * (1 - math.cos(4 * math.pi * p)) / 2
    P.r('spine', 1, -2).r('chest', -2, -3 * w * 0.3)
    P.r('head', -3, 7, 4 + 2 * w)
    P.r('upper_arm.L', -22, -100 - 4 * w)
    P.r('forearm.L', 0, -50 + 20 * w)
    P.r('hand.L', 0, -6 + 14 * math.sin(2 * math.pi * 2 * p - 0.9))
    P.r('upper_arm.R', 3, 4).r('forearm.R', -12)
    P.r('hair1', 3 + 2 * math.sin(4 * math.pi * p - 0.8)).r('hair2', 2 + 2 * math.sin(4 * math.pi * p - 1.5))
    pose_rest_legs(P)
    finish_club(P, CLUB_REST_PITCH + 4 * w)
    return P


ATTACK_KEYS = [
    # frame, ease-into-this-key, channels
    (0, 'io', {}),
    (9, 'io', {'spine': (-7, 0, -10), 'chest': (-6, 0, -16), 'head': (-6, 0, 10), 'neck': (-2, 0, 4),
               'upper_arm.R': (-160, 34, 0), 'forearm.R': (-50, 0, 0), 'hand.R': (-10, 0, 0),
               'upper_arm.L': (-28, -12, 0), 'forearm.L': (-35, 0, 0),
               'hair1': (-4, 0, 0), 'hair2': (-2, 0, 0), 'hipsz': -0.006, 'club': -25}),
    (13, 'in', {'spine': (12, 0, 10), 'chest': (10, 0, 14), 'head': (4, 0, -6), 'neck': (2, 0, -3),
                'upper_arm.R': (-58, 8, 0), 'forearm.R': (-8, 0, 0), 'hand.R': (8, 0, 0),
                'upper_arm.L': (28, -6, 0), 'forearm.L': (-20, 0, 0),
                'hair1': (18, 0, 0), 'hair2': (12, 0, 0), 'hipsz': -0.03, 'club': 222}),
    (17, 'out', {'spine': (13, 0, 10), 'chest': (10, 0, 13), 'head': (6, 0, -6), 'neck': (2, 0, -3),
                 'upper_arm.R': (-50, 8, 0), 'forearm.R': (-10, 0, 0), 'hand.R': (8, 0, 0),
                 'upper_arm.L': (24, -6, 0), 'forearm.L': (-22, 0, 0),
                 'hair1': (8, 0, 0), 'hair2': (6, 0, 0), 'hipsz': -0.03, 'club': 226}),
    (30, 'io', {}),
]


def anim_attack(f, n):
    keys = ATTACK_KEYS
    for (f0, _, a), (f1, ease, b) in zip(keys, keys[1:]):
        if f0 <= f <= f1:
            break
    t = (f - f0) / (f1 - f0)
    t = {'io': t * t * (3 - 2 * t), 'in': t ** 2.2, 'out': 1 - (1 - t) ** 2}[ease]
    base = anim_idle(0, 90)
    P = Pose()
    P.hips.z = base.hips.z + lerp(a.get('hipsz', 0), b.get('hipsz', 0), t)
    bones = set(k for k in list(a) + list(b) if k not in ('hipsz', 'club'))
    for bn in set(base) | bones:
        if bn in ('thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R', 'prop.R'):
            continue
        va, vb = a.get(bn, (0, 0, 0)), b.get(bn, (0, 0, 0))
        bb = base.get(bn, [0, 0, 0])
        P.r(bn, *[bb[i] + lerp(va[i], vb[i], t) for i in range(3)])
    apply_legs(P, {'L': (-0.03, ANKLE_Z, 0.0), 'R': (0.035, ANKLE_Z, 0.0)})
    finish_club(P, lerp(a.get('club', CLUB_REST_PITCH), b.get('club', CLUB_REST_PITCH), t))
    return P


CLIPS = [  # name, generator, frames, loop
    ('Idle', anim_idle, 90, True),
    ('Walk', anim_walk, WALK['frames'], True),
    ('Run', anim_run, RUN['frames'], True),
    ('Attack', anim_attack, 30, False),
    ('Wave', anim_wave, 48, True),
]


def bake_clips(rig):
    pbs = rig.pose.bones
    rest3 = {b.name: b.matrix_local.to_3x3() for b in rig.data.bones}
    for pb in pbs:
        pb.rotation_mode = 'QUATERNION'
    rig.animation_data_create()
    made = []
    for name, gen, frames, loop in CLIPS:
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        rig.animation_data.action = act
        prev = {}
        for fr in range(frames + 1):
            P = gen(0 if (loop and fr == frames) else fr, frames)
            for pb in pbs:
                if pb.name == 'root':
                    continue
                M = rest3[pb.name]
                rx, ry, rz = P.get(pb.name, [0, 0, 0])
                q = (M.inverted() @ rot_arm(rx, ry, rz).to_matrix() @ M).to_quaternion()
                if pb.name in prev:
                    q.make_compatible(prev[pb.name])
                prev[pb.name] = q
                pb.rotation_quaternion = q
                pb.keyframe_insert('rotation_quaternion', frame=fr + 1, group=pb.name)
                if pb.name == 'hips':
                    pb.location = M.inverted() @ P.hips
                    pb.keyframe_insert('location', frame=fr + 1, group=pb.name)
        act.frame_range = (1, frames + 1)
        act.use_frame_range = True
        act.use_cyclic = loop
        made.append(act)
        # park the clip on its own muted NLA track so every exporter mode sees it
        tr = rig.animation_data.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 1, act)
        tr.mute = True
        rig.animation_data.action = None
    for pb in pbs:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    return made


# ------------------------------------------------------------------ preview
def render_previews(rig, objs, folder):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 24
    sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = 360, 420
    sc.render.film_transparent = True
    world = bpy.data.worlds.new('W'); sc.world = world
    world.color = (0.55, 0.6, 0.7)
    sun = link(bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN')))
    sun.data.energy = 3.2
    sun.rotation_euler = (math.radians(40), math.radians(10), math.radians(-35))
    camd = bpy.data.cameras.new('Cam'); camd.type = 'ORTHO'; camd.ortho_scale = 1.25
    cam = link(bpy.data.objects.new('Cam', camd)); sc.camera = cam
    target = Vector((0, 0, 0.5))

    def shoot(path, yaw, pitch=8, dist=4):
        d = Vector((math.sin(math.radians(yaw)) * math.cos(math.radians(pitch)),
                    -math.cos(math.radians(yaw)) * math.cos(math.radians(pitch)),
                    math.sin(math.radians(pitch))))
        cam.location = target + d * dist
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)

    for yaw in (0, 40, 90, 180):
        shoot(os.path.join(folder, 'rest_%03d.png' % yaw), yaw)
    shots = [('Walk', 1), ('Walk', 6), ('Run', 5), ('Attack', 10), ('Attack', 14), ('Wave', 7)]
    for i, (clip, fr) in enumerate(shots):
        rig.animation_data.action = bpy.data.actions[clip]
        sc.frame_set(fr)
        shoot(os.path.join(folder, 'pose_%d_%s_%d.png' % (i, clip, fr)), 60, 12)
    rig.animation_data.action = None
    sc.frame_set(1)


# ----------------------------------------------------------------- main
def main():
    a = args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = FPS
    rig = build_armature()
    objs = build_character(rig)
    bake_vertex_colors(objs)
    clips = bake_clips(rig)

    walk_speed = WALK['S'] / (WALK['beta'] * WALK['frames'] / FPS)
    run_speed = RUN['S'] / (RUN['beta'] * RUN['frames'] / FPS)
    rig['walk_speed'] = round(walk_speed, 4)
    rig['run_speed'] = round(run_speed, 4)
    rig['attack_hit_time'] = round(13 / FPS, 4)
    rig['height'] = round(max((ob.matrix_world @ Vector(c)).z for ob in objs for c in ob.bound_box), 4)
    sc.frame_start, sc.frame_end = 1, 91

    out = os.path.abspath(a.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    for ob in bpy.context.scene.objects:
        ob.select_set(ob == rig or ob in objs)
    bpy.ops.export_scene.gltf(
        filepath=out, export_format='GLB', use_selection=True,
        export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
        export_skins=True, export_def_bones=False, export_extras=True,
        export_vertex_color='ACTIVE', export_all_vertex_colors=False,
        export_yup=True, export_apply=False, export_tangents=False,
        export_optimize_animation_size=True, export_anim_slide_to_zero=True,
    )
    for ob in objs:
        ob.data.calc_loop_triangles()
    tris = sum(len(ob.data.loop_triangles) for ob in objs)
    print('[caveman] exported %s  (%.0f KB)' % (out, os.path.getsize(out) / 1024))
    print('[caveman] meshes: %s  triangles: %d  bones: %d' % (
        ', '.join('%s:%d' % (o.name, len(o.data.vertices)) for o in objs), tris, len(rig.data.bones)))
    print('[caveman] clips: %s' % ', '.join('%s %d-%d' % (c.name, *c.frame_range) for c in clips))
    print('[caveman] walk %.3f m/s, run %.3f m/s, height %.3f m' % (walk_speed, run_speed, rig['height']))
    if a.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(a.blend))
    if a.preview:
        render_previews(rig, objs, a.preview)


if __name__ == '__main__':
    main()
