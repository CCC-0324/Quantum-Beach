"""
Quantum-Beach 卡通椰子樹 — Blender 程序化建模腳本，輸出 GLB。

用法（任選一種）：
  blender --background --python models/palm_tree.py -- --out models/palm_tree.glb
  python models/palm_tree.py --out models/palm_tree.glb        # 需先 pip install bpy

可選參數：
  --seed 7            隨機種子（葉片角度、樹幹節的微小變化）
  --blend path.blend  另存 .blend 檔方便手動修改
  --render path.png   用 Cycles 算一張預覽圖

模型規格：
  單位為公尺，原點在樹幹底部中心，總高約 3.3 m。
  節點：PalmTree（根）→ Trunk、Coconuts、Fronds。
  Coconuts 與 Fronds 的原點在樹冠中心，方便在遊戲裡做搖晃動畫。
  顏色寫在頂點色 COLOR_0（線性色彩），材質底色為白色；葉片材質為雙面。
"""

import argparse
import math
import os
import random
import sys

import bpy
from mathutils import Vector


# ----------------------------------------------------------------- 參數

def parse_args():
    if "--" in sys.argv:
        argv = sys.argv[sys.argv.index("--") + 1:]
    elif sys.argv and sys.argv[0].endswith(".py"):
        argv = sys.argv[1:]
    else:
        argv = []
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser(description="Build a cartoon palm tree and export GLB")
    ap.add_argument("--out", default=os.path.join(here, "palm_tree.glb"))
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--blend", default=None)
    ap.add_argument("--render", default=None)
    return ap.parse_args(argv)


# ----------------------------------------------------------------- 色彩

def hex_lin(h):
    """sRGB hex -> 線性 RGB（glTF 頂點色是線性空間）。"""
    h = h.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


# 樹幹
C_UNDER = hex_lin("#4a2a12")   # 節下緣陰影
C_LIP = hex_lin("#c98a4e")     # 節的凸緣（受光）
C_HI = hex_lin("#dba066")      # 高光
C_MID = hex_lin("#ad6c37")     # 節身
C_TOP = hex_lin("#77461f")     # 被上一節遮住的頂部
C_ROOT = hex_lin("#8c5427")
# 椰子
C_NUT_DARK = hex_lin("#3f230d")
C_NUT = hex_lin("#7a4a1f")
C_NUT_LIGHT = hex_lin("#b0743a")
# 葉子
C_RIB = hex_lin("#c2ea78")     # 葉脈
C_RIB2 = hex_lin("#93d451")
C_LEAF = hex_lin("#5cb33a")
C_EDGE = hex_lin("#2c7a2a")    # 葉緣
C_CROWN = hex_lin("#3f6f22")


# ----------------------------------------------------------------- 工具

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, roughness, double_sided):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None) or nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.25
    bsdf.inputs["Metallic"].default_value = 0.0
    mat.use_backface_culling = not double_sided   # glTF doubleSided = not culling
    return mat


class MeshBuf:
    """累積頂點／面／頂點色，最後一次建成 Blender 物件。"""

    def __init__(self):
        self.v, self.f, self.c = [], [], []

    def add(self, p, col):
        self.v.append(Vector(p))
        self.c.append(col)
        return len(self.v) - 1

    def face(self, *idx):
        self.f.append(tuple(idx))

    def build(self, name, material, origin=Vector((0, 0, 0)), smooth=True, parent=None):
        me = bpy.data.meshes.new(name)
        me.from_pydata([p - origin for p in self.v], [], self.f)
        me.validate(clean_customdata=False)
        me.update()
        attr = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        for i, col in enumerate(self.c):
            attr.data[i].color = (col[0], col[1], col[2], 1.0)
        me.color_attributes.active_color = attr
        try:
            me.color_attributes.render_color_index = me.color_attributes.active_color_index
        except Exception:
            pass
        me.materials.append(material)
        for poly in me.polygons:
            poly.use_smooth = smooth
        ob = bpy.data.objects.new(name, me)
        ob.location = origin
        bpy.context.scene.collection.objects.link(ob)
        if parent is not None:
            ob.parent = parent
        return ob


# ----------------------------------------------------------------- 樹幹

TRUNK_H = 2.45
SEGMENTS = 8
RING = 16


def spine(t):
    """樹幹中心線：微微向 -X 彎，帶一點 S 形。"""
    x = -0.22 * max(t, 0.0) ** 1.7 + 0.03 * math.sin(t * math.pi * 2.0)
    y = 0.035 * math.sin(t * math.pi)
    return Vector((x, y, TRUNK_H * t))


def spine_frame(t):
    e = 1e-3
    T = (spine(t + e) - spine(t - e)).normalized()
    ref = Vector((0.0, 1.0, 0.0))
    N = (ref - T * ref.dot(T)).normalized()
    B = T.cross(N)
    return T, N, B


def trunk_radius(t):
    return 0.205 * (1.0 - 0.40 * t)


# 每一節的剖面：(沿節高度比例 u, 半徑倍率, 顏色)
PROFILE = [
    (0.03, 0.80, C_UNDER),
    (0.00, 0.99, C_LIP),
    (0.07, 1.06, C_HI),
    (0.20, 1.045, C_LIP),
    (0.48, 0.975, C_MID),
    (0.85, 0.90, C_TOP),
    (1.10, 0.84, C_UNDER),   # 伸進上一節裡面，被遮住
]
BASE_PROFILE = [
    (0.00, 1.30, C_ROOT),
    (0.06, 1.20, C_MID),
    (0.20, 1.06, C_LIP),
    (0.48, 0.98, C_MID),
    (0.85, 0.90, C_TOP),
    (1.10, 0.84, C_UNDER),
]
TOP_PROFILE = PROFILE[:-2] + [(0.85, 0.92, C_MID), (1.0, 0.86, C_TOP)]


def build_trunk(rng, mat, parent):
    buf = MeshBuf()
    weights = [1.22, 1.06, 1.0, 0.98, 0.96, 0.94, 0.92, 0.92][:SEGMENTS]
    total = sum(weights)
    bounds = [0.0]
    for w in weights:
        bounds.append(bounds[-1] + w / total)

    for si in range(SEGMENTS):
        t0, t1 = bounds[si], bounds[si + 1]
        prof = BASE_PROFILE if si == 0 else (TOP_PROFILE if si == SEGMENTS - 1 else PROFILE)
        r_seg = trunk_radius(0.5 * (t0 + t1)) * rng.uniform(0.97, 1.03)
        rot = rng.uniform(0, math.tau)
        bumps = [1.0 + rng.uniform(-0.03, 0.03) for _ in range(RING)]
        rings = []
        for (u, m, col) in prof:
            t = t0 + u * (t1 - t0)
            if si == 0 and u == 0.0:
                t = 0.0
            c = spine(t)
            _, N, B = spine_frame(min(max(t, 0.0), 1.0))
            ring = []
            for k in range(RING):
                a = rot + math.tau * k / RING
                off = (N * math.cos(a) + B * math.sin(a)) * (r_seg * m * bumps[k])
                p = c + off
                if si == 0 and u == 0.0:
                    p.z = 0.0
                # 側面受光：朝 -X+Y 的那側稍亮一點
                lit = 0.5 + 0.5 * math.cos(a - 2.3)
                ring.append(buf.add(p, mix(col, mix(col, C_HI, 0.35), lit * 0.5)))
            rings.append(ring)
        for j in range(len(rings) - 1):
            r0, r1 = rings[j], rings[j + 1]
            for k in range(RING):
                k1 = (k + 1) % RING
                buf.face(r0[k], r0[k1], r1[k1], r1[k])
        # 底部封口（朝下）
        if si == 0:
            ctr = buf.add((0.0, 0.0, 0.0), C_UNDER)
            r0 = rings[0]
            for k in range(RING):
                buf.face(ctr, r0[(k + 1) % RING], r0[k])
        # 頂部封口（朝上，被樹冠蓋住）
        if si == SEGMENTS - 1:
            top = spine(t1) + spine_frame(1.0)[0] * 0.04
            ctr = buf.add(top, C_TOP)
            rl = rings[-1]
            for k in range(RING):
                buf.face(rl[k], rl[(k + 1) % RING], ctr)

    return buf.build("Trunk", mat, parent=parent)


# ----------------------------------------------------------------- 球體（椰子、樹冠）

def add_sphere(buf, center, radius, scale, colfn, seg=14, rings=9, tilt=None):
    """在 buf 中加入一顆經緯球。colfn(nz) 依法線 z 回傳顏色。"""
    sx, sy, sz = scale
    idx = []
    top = None
    for i in range(rings + 1):
        th = math.pi * i / rings
        row = []
        for k in range(seg if 0 < i < rings else 1):
            ph = math.tau * k / seg
            n = Vector((math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph), math.cos(th)))
            p = Vector((n.x * sx, n.y * sy, n.z * sz)) * radius
            if tilt is not None:
                p = tilt @ p
            row.append(buf.add(center + p, colfn(n.z)))
        idx.append(row)
    for i in range(rings):
        a, b = idx[i], idx[i + 1]
        for k in range(seg):
            k1 = (k + 1) % seg
            if len(a) == 1:
                buf.face(a[0], b[k], b[k1])
            elif len(b) == 1:
                buf.face(a[k], b[0], a[k1])
            else:
                buf.face(a[k], b[k], b[k1], a[k1])


def build_coconuts(rng, mat, crown, parent):
    buf = MeshBuf()

    def col(nz):
        if nz > 0:
            return mix(C_NUT, C_NUT_LIGHT, nz ** 0.8)
        return mix(C_NUT, C_NUT_DARK, (-nz) ** 0.9)

    base_az = rng.uniform(0, math.tau)
    for i, (daz, dz, r) in enumerate([(0.0, -0.21, 0.150), (1.75, -0.17, 0.144),
                                      (3.3, -0.22, 0.152), (4.7, -0.13, 0.138)]):
        az = base_az + daz + rng.uniform(-0.2, 0.2)
        d = 0.165
        c = crown + Vector((math.cos(az) * d, math.sin(az) * d, dz))
        add_sphere(buf, c, r, (1.0, 1.0, 1.12), col, seg=14, rings=9)
    return buf.build("Coconuts", mat, origin=crown, parent=parent)


# ----------------------------------------------------------------- 葉子

def frond_path(origin, az, pitch0, droop, length, steps=160):
    """沿 s∈[0,1] 積分出葉脈曲線，回傳函式 pos(s)、dir(s)。"""
    pts = [origin.copy()]
    dirs = []

    def d_at(s):
        p = pitch0 - droop * s ** 1.5
        return Vector((math.cos(az) * math.cos(p), math.sin(az) * math.cos(p), math.sin(p)))

    for i in range(steps):
        s = (i + 0.5) / steps
        dirs.append(d_at(s))
        pts.append(pts[-1] + dirs[-1] * (length / steps))

    def pos(s):
        x = min(max(s, 0.0), 1.0) * steps
        i = min(int(x), steps - 1)
        f = x - i
        return pts[i].lerp(pts[i + 1], f)

    return pos, d_at


def leaf_width(s, wmax):
    s = min(max(s, 0.0), 1.0)
    w = wmax * math.sin(math.pi * s ** 0.62) ** 0.65
    return max(w, 0.035 * (1.0 - s) + 0.004)


# 葉片橫剖面：(寬度比例, 下垂比例, 顏色) — 中間葉脈最高，往葉緣下彎
ROWS = [(0.0, 0.0, C_RIB), (0.06, -0.01, C_RIB2), (0.5, -0.09, C_LEAF), (1.0, -0.26, C_EDGE)]


def edge_samples(rng, n_leaflets, phase):
    """回傳 [(s, 寬度係數)]：鋸齒狀葉緣（凹口 → 小葉尖）。"""
    out = [(0.0, 0.5), (0.05, 0.55), (0.11, 0.62)]
    s0, s1 = 0.15, 0.97
    sp = (s1 - s0) / n_leaflets
    for k in range(n_leaflets):
        a = s0 + (k + phase) * sp
        if a >= s1:
            break
        out.append((a, rng.uniform(0.42, 0.56)))                 # 凹口
        tip = a + 0.80 * sp
        if tip < 0.995:
            out.append((tip, rng.uniform(0.95, 1.06)))          # 小葉尖
    out.append((1.0, 1.0))
    out.sort(key=lambda e: e[0])
    return out


def build_frond(buf, rng, origin, az, pitch0, droop, length, wmax, twist):
    pos, d_at = frond_path(origin, az, pitch0, droop, length)
    side0 = Vector((-math.sin(az), math.cos(az), 0.0))
    n_leaflets = 7 if length > 1.3 else 5

    for sign, phase in ((1.0, 0.0), (-1.0, 0.38)):
        samples = edge_samples(rng, n_leaflets, phase)
        grid = []
        for (s, f) in samples:
            m = pos(s)
            d = d_at(s)
            ang = twist * s
            # 繞葉脈方向扭轉
            side = side0 * math.cos(ang) + d.cross(side0) * math.sin(ang)
            up = d.cross(side).normalized()
            w_edge = leaf_width(s, wmax) * f
            row = []
            for (wf, drop, col) in ROWS:
                if wf == 0.0:
                    w = 0.0
                elif wf < 1.0:
                    w = min(leaf_width(s, wmax) * wf, w_edge * 0.9) if wf > 0.1 else w_edge * wf
                else:
                    w = w_edge
                p = m + side * (sign * w) + up * (drop * max(w_edge, 0.05))
                row.append(buf.add(p, col))
            grid.append(row)
        for i in range(len(grid) - 1):
            for j in range(len(ROWS) - 1):
                a, b = grid[i][j], grid[i + 1][j]
                c, d = grid[i + 1][j + 1], grid[i][j + 1]
                if sign > 0:
                    buf.face(a, b, c, d)
                else:
                    buf.face(a, d, c, b)


def build_fronds(rng, mat, crown, parent):
    buf = MeshBuf()
    # 樹冠小球（葉柄匯集處）
    add_sphere(buf, crown + Vector((0, 0, 0.02)), 0.15, (1.0, 1.0, 0.75),
               lambda nz: mix(C_CROWN, C_LEAF, max(nz, 0) * 0.6), seg=12, rings=7)

    d2r = math.radians
    a0 = rng.uniform(0, 360)
    specs = []
    # 下層：6 片，往外下垂
    for i in range(6):
        specs.append((a0 + i * 60 + rng.uniform(-8, 8), 24 + rng.uniform(-4, 4),
                      100 + rng.uniform(-8, 8), 1.58 + rng.uniform(-0.08, 0.08), 0.50, rng.uniform(-0.35, 0.35)))
    # 上層：4 片，較挺
    for i in range(4):
        specs.append((a0 + 30 + i * 90 + rng.uniform(-12, 12), 50 + rng.uniform(-5, 5),
                      82 + rng.uniform(-8, 8), 1.42 + rng.uniform(-0.06, 0.06), 0.46, rng.uniform(-0.3, 0.3)))
    # 頂芽：2 片，幾乎朝上
    for i in range(2):
        specs.append((a0 + 120 + i * 170 + rng.uniform(-15, 15), 70 + rng.uniform(-4, 4),
                      62 + rng.uniform(-6, 6), 1.10 + rng.uniform(-0.05, 0.05), 0.38, rng.uniform(-0.2, 0.2)))

    for (az, p0, dr, L, w, tw) in specs:
        a = d2r(az)
        start = crown + Vector((math.cos(a) * 0.06, math.sin(a) * 0.06, 0.04))
        build_frond(buf, rng, start, a, d2r(p0), d2r(dr), L, w, tw)

    return buf.build("Fronds", mat, origin=crown, parent=parent)


# ----------------------------------------------------------------- 預覽渲染

def render_preview(path):
    scn = bpy.context.scene
    scn.render.engine = "CYCLES"
    scn.cycles.samples = 48
    scn.cycles.device = "CPU"
    scn.render.resolution_x = 640
    scn.render.resolution_y = 720
    scn.render.film_transparent = False
    world = bpy.data.worlds.new("World")
    if world.node_tree is None:
        world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.85, 0.9, 1.0, 1.0)
    bg.inputs["Strength"].default_value = 0.9
    scn.world = world
    sun_data = bpy.data.lights.new("Sun", "SUN")
    sun_data.energy = 3.5
    sun = bpy.data.objects.new("Sun", sun_data)
    sun.rotation_euler = (math.radians(40), math.radians(10), math.radians(-35))
    scn.collection.objects.link(sun)
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 4.0
    cam = bpy.data.objects.new("Cam", cam_data)
    cam.location = (0.0, -9.0, 2.0)
    cam.rotation_euler = (math.radians(88), 0, 0)
    scn.collection.objects.link(cam)
    scn.camera = cam
    scn.render.filepath = path
    bpy.ops.render.render(write_still=True)


# ----------------------------------------------------------------- 主程式

def main():
    args = parse_args()
    rng = random.Random(args.seed)
    reset_scene()

    m_trunk = make_material("PalmTrunk", 0.85, double_sided=False)
    m_nut = make_material("Coconut", 0.6, double_sided=False)
    m_leaf = make_material("PalmLeaf", 0.7, double_sided=True)

    root = bpy.data.objects.new("PalmTree", None)
    root.empty_display_type = "PLAIN_AXES"
    bpy.context.scene.collection.objects.link(root)

    trunk = build_trunk(rng, m_trunk, root)
    crown = spine(1.0) + spine_frame(1.0)[0] * 0.03
    nuts = build_coconuts(rng, m_nut, crown, root)
    fronds = build_fronds(rng, m_leaf, crown, root)

    tris = sum(len(p.vertices) - 2 for o in (trunk, nuts, fronds) for p in o.data.polygons)
    verts = sum(len(o.data.vertices) for o in (trunk, nuts, fronds))
    print(f"[palm] verts={verts} tris={tris} crown={tuple(round(c, 3) for c in crown)}")

    out = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_vertex_color="ACTIVE",
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
    )
    print(f"[palm] exported {out} ({os.path.getsize(out)} bytes)")

    if args.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))
    if args.render:
        render_preview(os.path.abspath(args.render))
        print(f"[palm] preview {args.render}")


if __name__ == "__main__":
    main()
