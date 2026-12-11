"""animal_kit — 部件 M7a（骨架動物）共用的 Blender 建模／綁骨／動作／預覽工具。

用法（兩種皆可）：
    blender -b -P tools/blender/build_seagull.py -- [--no-render] [--out DIR] [--screens DIR]
    python  tools/blender/build_seagull.py [--no-render] ...   # 需 `pip install bpy`（Blender 5.0 as module）

設計原則（與 docs/modules/m7a-rigged-animals.md 一致）：
  * 座標：Blender Z-up、動物面向 -Y；glTF 匯出後即 three.js 的 Y-up、面向 +Z。1 Blender unit = 1 遊戲格 (u)。
  * 網格：由「部件」（橢球、放樣 loft、錐體）組成單一 mesh；顏色寫在 CORNER 域的 byte 顏色屬性 "Color"
    （glTF COLOR_0）。材質只依 ARCHITECTURE §9.4 命名約定分成少數幾個槽（例如 Feather / Beak / Eye），
    three.js 端 materials.fromGLTF() 依名稱換成 toon（Eye / Teeth / Mouth 不畫輪廓）；細部顏色全在頂點色。
  * 權重：每個部件以「剛性」或「沿軸線性混合」指定骨骼權重，不依賴 heat weighting（穩定、可重現）。
  * 動作：每個 action 是一個 pose 函式 fn(t)（t∈[0,1]），逐格取樣成關鍵影格；循環動作首尾相同。
    pose 以「骨骼靜止姿勢下的骨架空間軸」描述旋轉（例如 ('Y', 30) = 繞前後軸轉 30°），由 Rig 轉成 bone-local。
  * 預覽：匯出 GLB 後才加入 toon 材質（Shader to RGB 三階）＋反殼描邊，EEVEE 算圖 → docs/screens/m7a/。

※ 原規劃沿用 M3 的 Blender 工具庫；本分支建立時 repo 中尚無 M3 產出，因此先以本檔提供 M7a 所需的最小集合，
  介面刻意保持小而獨立，日後 M3 工具庫進來時可直接替換內部實作。
"""
import math
import os
import sys

import bpy  # noqa: I001  (bpy 必須先於 bmesh/mathutils 載入：pip bpy 模組的限制)
import bmesh
from mathutils import Matrix, Quaternion, Vector

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
FPS = 30
AXES = {'X': Vector((1, 0, 0)), 'Y': Vector((0, 1, 0)), 'Z': Vector((0, 0, 1))}


# ─────────────────────────────────────────────────────────────
# 參數／場景
# ─────────────────────────────────────────────────────────────
def parse_args():
    argv = sys.argv
    argv = argv[argv.index('--') + 1:] if '--' in argv else argv[1:]
    opts = {
        'render': True,
        'out': os.path.join(REPO, 'assets', 'models'),
        'screens': os.path.join(REPO, 'docs', 'screens', 'm7a'),
    }
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == '--no-render':
            opts['render'] = False
        elif a == '--out':
            i += 1
            opts['out'] = os.path.abspath(argv[i])
        elif a == '--screens':
            i += 1
            opts['screens'] = os.path.abspath(argv[i])
        i += 1
    os.makedirs(opts['out'], exist_ok=True)
    os.makedirs(opts['screens'], exist_ok=True)
    return opts


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.frame_start = 0
    sc.frame_end = 60
    return sc


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def wave(t, cycles=1.0, phase=0.0):
    """sin 波；t∈[0,1] 內走 cycles 個完整週期（整數 → 循環無縫）。"""
    return math.sin(2 * math.pi * (t * cycles + phase))


def keys(t, pts):
    """分段 smoothstep 關鍵值：pts=[(t0,v0),(t1,v1),...]（t 遞增）。"""
    if t <= pts[0][0]:
        return pts[0][1]
    for (t0, v0), (t1, v1) in zip(pts, pts[1:]):
        if t <= t1:
            u = (t - t0) / max(1e-9, t1 - t0)
            u = u * u * (3 - 2 * u)
            return v0 + (v1 - v0) * u
    return pts[-1][1]


# ─────────────────────────────────────────────────────────────
# 網格建構
# ─────────────────────────────────────────────────────────────
class MeshBuilder:
    """把多個部件組進同一個 bmesh；顏色（CORNER byte color）與骨骼權重逐部件指定。"""

    def __init__(self, bones, materials=('Main',)):
        # materials：材質名稱（依 ARCHITECTURE §9.4 命名約定，例如 ('Feather', 'Beak', 'Eye')）；
        # use(name) 之後建立的部件都屬於該材質（glTF 中每個材質一個 primitive）。
        self.materials = list(materials)
        self.slot = 0
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new('Color')
        self.dl = self.bm.verts.layers.deform.verify()
        self.bones = list(bones)
        self.bidx = {b: i for i, b in enumerate(self.bones)}
        self.offset = Vector()   # 之後建立的部件整體位移（方便整段上下調整）

    # 內部：上色、平滑、權重
    def _finish(self, verts, faces, color, weights, smooth, recalc=True):
        faces = list(faces)
        if recalc:
            bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        for f in faces:
            f.smooth = smooth
            f.material_index = self.slot
            c = color(f.calc_center_median(), f.normal) if callable(color) else color
            rgba = (*hex_rgb(c), 1.0) if isinstance(c, str) else (c[0], c[1], c[2], 1.0)
            for loop in f.loops:
                loop[self.col] = rgba
        for v in verts:
            w = weights(v.co) if callable(weights) else weights
            if isinstance(w, str):
                w = {w: 1.0}
            tot = sum(w.values()) or 1.0
            for b, wt in w.items():
                if wt > 1e-4:
                    v[self.dl][self.bidx[b]] = wt / tot
        return faces

    def use(self, material_name):
        """切換之後部件所屬的材質（名稱必須在建構時的 materials 清單內）。"""
        self.slot = self.materials.index(material_name)
        return self

    def ellipsoid(self, center, radii, color, weights, rot=(0, 0, 0), seg=(14, 9), smooth=True):
        m = (Matrix.Translation(Vector(center) + self.offset)
             @ _euler_deg(rot).to_matrix().to_4x4()
             @ Matrix.Diagonal((*radii, 1.0)))
        ret = bmesh.ops.create_uvsphere(self.bm, u_segments=seg[0], v_segments=seg[1], radius=1.0, matrix=m)
        verts = ret['verts']
        faces = {f for v in verts for f in v.link_faces}
        return self._finish(verts, faces, color, weights, smooth)

    def loft(self, sections, color, weights, U=(1, 0, 0), V=(0, 0, 1), n=12, smooth=True,
             cap0=True, cap1=True, power=2.0, phase=0.0):
        """沿一串截面放樣。sections: [(center, ru, rv), ...]；截面在 U/V 平面上，
        ru/rv 為兩軸半徑（為 0 → 收成尖點）。power>2 → 較方的超橢圓截面。"""
        U, V = Vector(U).normalized(), Vector(V).normalized()
        rings = []
        verts_all = []
        for (c, ru, rv) in sections:
            c = Vector(c) + self.offset
            if ru <= 1e-6 and rv <= 1e-6:
                v = self.bm.verts.new(c)
                rings.append([v])
                verts_all.append(v)
                continue
            ring = []
            for k in range(n):
                a = 2 * math.pi * (k / n + phase)
                ca, sa = math.cos(a), math.sin(a)
                e = 2.0 / power
                x = math.copysign(abs(ca) ** e, ca) * ru
                y = math.copysign(abs(sa) ** e, sa) * rv
                v = self.bm.verts.new(c + U * x + V * y)
                ring.append(v)
            rings.append(ring)
            verts_all += ring
        faces = []
        for r0, r1 in zip(rings, rings[1:]):
            if len(r0) == 1 and len(r1) == 1:
                continue
            for k in range(n):
                k2 = (k + 1) % n
                if len(r0) == 1:
                    faces.append(self.bm.faces.new((r0[0], r1[k], r1[k2])))
                elif len(r1) == 1:
                    faces.append(self.bm.faces.new((r0[k], r1[0], r0[k2])))
                else:
                    faces.append(self.bm.faces.new((r0[k], r1[k], r1[k2], r0[k2])))
        for ring, cap in ((rings[0], cap0), (rings[-1], cap1)):
            if cap and len(ring) > 1:
                cen = self.bm.verts.new(sum((v.co for v in ring), Vector()) / len(ring))
                verts_all.append(cen)
                for k in range(n):
                    faces.append(self.bm.faces.new((ring[k], ring[(k + 1) % n], cen)))
        return self._finish(verts_all, faces, color, weights, smooth)

    def cone(self, p0, p1, r0, r1, color, weights, n=8, smooth=True, squash=1.0, up=(0, 0, 1)):
        """p0→p1 的錐／圓柱（r1=0 → 尖錐）。squash 壓扁 V 方向。"""
        p0, p1 = Vector(p0), Vector(p1)
        axis = (p1 - p0).normalized()
        upv = Vector(up)
        if abs(axis.dot(upv)) > 0.95:
            upv = Vector((1, 0, 0))
        U = axis.cross(upv).normalized()
        V = U.cross(axis).normalized()
        return self.loft([(p0, r0, r0 * squash), (p1, r1, r1 * squash)], color, weights,
                         U=U, V=V, n=n, smooth=smooth)

    def to_object(self, name, arm_obj, material=None):
        """material 省略時依 self.materials 建立（或沿用同名的）匯出材質。"""
        me = bpy.data.meshes.new(name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        obj = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(obj)
        for b in self.bones:
            obj.vertex_groups.new(name=b)
        attr = me.color_attributes.get('Color')
        if attr is not None:
            me.color_attributes.active_color = attr
            try:
                me.color_attributes.render_color_index = me.color_attributes.active_color_index
            except Exception:
                pass
        if material is not None:
            me.materials.append(material)
        else:
            for mname in self.materials:
                me.materials.append(bpy.data.materials.get(mname) or export_material(mname))
        obj.parent = arm_obj
        mod = obj.modifiers.new('Armature', 'ARMATURE')
        mod.object = arm_obj
        return obj


def _euler_deg(rot):
    from mathutils import Euler
    return Euler(tuple(math.radians(r) for r in rot), 'XYZ')


def chain(key, pts):
    """沿某座標分段線性混合權重。key: 'x'|'y'|'z'|callable(co)->float；pts: [(座標, 骨骼), ...] 遞增。"""
    if isinstance(key, str):
        idx = 'xyz'.index(key)
        getc = lambda co: co[idx]  # noqa: E731
    else:
        getc = key

    def f(co):
        c = getc(co)
        if c <= pts[0][0]:
            return {pts[0][1]: 1.0}
        for (c0, b0), (c1, b1) in zip(pts, pts[1:]):
            if c <= c1:
                if b0 == b1:
                    return {b0: 1.0}
                t = (c - c0) / max(1e-9, c1 - c0)
                return {b0: 1.0 - t, b1: t}
        return {pts[-1][1]: 1.0}
    return f


def export_material(name):
    """匯出用材質：Principled（Base Color ← 頂點色）。名稱依 ARCHITECTURE §9.4 命名約定
    （Feather / Shell / Fur / Skin / Beak / Eye / Teeth / Mouth…），three.js 端 materials.fromGLTF()
    依名稱換成 toon（Eye / Teeth / Mouth 不畫輪廓）。"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True     # 部件都是封閉網格 → glTF doubleSided=false（toon 單面＋描邊正確）
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Color'
    nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 1.0
    if 'Specular IOR Level' in bsdf.inputs:
        bsdf.inputs['Specular IOR Level'].default_value = 0.0
    return mat


# ─────────────────────────────────────────────────────────────
# 骨架與動作
# ─────────────────────────────────────────────────────────────
def build_armature(name, bones):
    """bones: [(name, head, tail, parent|None, roll_deg), ...]"""
    arm = bpy.data.armatures.new(name + '_Rig')
    obj = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for (n, h, t, p, roll) in bones:
        eb = arm.edit_bones.new(n)
        eb.head, eb.tail = Vector(h), Vector(t)
        eb.roll = math.radians(roll)
        if p:
            eb.parent = arm.edit_bones[p]
        eb.use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    arm.display_type = 'STICK'
    return obj


def add_socket(name, arm_obj, bone, world_pos):
    """在骨骼上掛一個空物件（glTF 節點，three.js 以 getObjectByName 取得）。"""
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = 'SPHERE'
    emp.empty_display_size = 0.02
    bpy.context.scene.collection.objects.link(emp)
    emp.parent = arm_obj
    emp.parent_type = 'BONE'
    emp.parent_bone = bone
    bpy.context.view_layer.update()
    emp.matrix_world = Matrix.Translation(Vector(world_pos))
    return emp


class Pose:
    """pose 描述：rot[bone] = [(axis, deg), ...]（骨架空間軸，依序套用），loc[bone] = 骨架空間位移，
    scale[bone] = bone-local 縮放（Y 為骨骼長軸）。"""

    def __init__(self):
        self.rot, self.loc, self.scale = {}, {}, {}

    def r(self, bone, axis, deg):
        if abs(deg) > 1e-6:
            self.rot.setdefault(bone, []).append((axis, deg))
        return self

    def t(self, bone, x=0.0, y=0.0, z=0.0):
        cur = self.loc.get(bone, Vector())
        self.loc[bone] = cur + Vector((x, y, z))
        return self

    def s(self, bone, sx=1.0, sy=1.0, sz=1.0):
        self.scale[bone] = (sx, sy, sz)
        return self


class Rig:
    def __init__(self, obj):
        self.obj = obj
        self.R = {b.name: b.matrix_local.to_quaternion() for b in obj.data.bones}
        self.M = {b.name: b.matrix_local.to_3x3() for b in obj.data.bones}

    def local_q(self, bone, rots):
        q = Quaternion()
        for axis, deg in rots:
            ax = AXES[axis] if isinstance(axis, str) else Vector(axis).normalized()
            q = Quaternion(ax, math.radians(deg)) @ q
        R = self.R[bone]
        return R.inverted() @ q @ R

    def apply(self, pose, obj=None):
        obj = obj or self.obj
        for pb in obj.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
            pb.scale = (1, 1, 1)
        for bone, rots in pose.rot.items():
            obj.pose.bones[bone].rotation_quaternion = self.local_q(bone, rots)
        for bone, off in pose.loc.items():
            obj.pose.bones[bone].location = self.M[bone].inverted() @ Vector(off)
        for bone, s in pose.scale.items():
            obj.pose.bones[bone].scale = s


def make_action(rig, name, nframes, fn):
    """以 pose 函式 fn(t) 逐格取樣（frame 0..nframes，t=f/nframes）。循環動作請讓 fn(0)==fn(1)。
    旋轉每根骨骼都打 key；位移／縮放只在該 action 真的用到的骨骼上打 key（減少 GLB 大小，
    three.js 的 AnimationMixer 對沒有軌道的屬性會回到靜止姿勢，交叉淡入時也會平滑混合）。"""
    obj = rig.obj
    poses = [fn(f / nframes) for f in range(nframes + 1)]
    loc_bones = {b for p in poses for b, v in p.loc.items() if Vector(v).length > 1e-6}
    scl_bones = {b for p in poses for b, v in p.scale.items() if max(abs(x - 1) for x in v) > 1e-6}
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    obj.animation_data_create()
    obj.animation_data.action = act
    prev = {}
    for f, pose in enumerate(poses):
        rig.apply(pose)
        for pb in obj.pose.bones:
            q = pb.rotation_quaternion.copy()
            if pb.name in prev and prev[pb.name].dot(q) < 0:
                q.negate()
                pb.rotation_quaternion = q
            prev[pb.name] = q
            pb.keyframe_insert('rotation_quaternion', frame=f, group=pb.name)
            if pb.name in loc_bones:
                pb.keyframe_insert('location', frame=f, group=pb.name)
            if pb.name in scl_bones:
                pb.keyframe_insert('scale', frame=f, group=pb.name)
    act.use_frame_range = True
    act.frame_start = 0
    act.frame_end = nframes
    obj.animation_data.action = None
    rig.apply(Pose())
    return act


def export_glb(path):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        export_animation_mode='ACTIONS',
        export_vertex_color='ACTIVE',
        export_all_vertex_colors=False,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_def_bones=False,
        export_leaf_bone=False,
        export_force_sampling=True,
        export_frame_step=1,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
        export_reset_pose_bones=True,
        export_rest_position_armature=True,
        export_anim_slide_to_zero=True,
        export_materials='EXPORT',
        export_extras=False,
        export_morph=False,
        export_texcoords=False,
        export_cameras=False,
        export_lights=False,
    )
    size = os.path.getsize(path)
    print(f'[animal_kit] exported {os.path.relpath(path, REPO)}  {size / 1024:.1f} KB')
    return size


# ─────────────────────────────────────────────────────────────
# 預覽算圖（toon + 反殼描邊 + EEVEE）
# ─────────────────────────────────────────────────────────────
TOON_BANDS = ((0.0, 0.60), (0.30, 0.82), (0.62, 1.0))   # 與 three.js gradientMap 同三階
SHADOW_TINT = (0.80, 0.84, 1.0)                          # 暗部略偏冷
OUTLINE_COLOR = '#2b2420'


def toon_material(name='M_ToonPreview'):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True     # 部件都是封閉網格 → glTF doubleSided=false（toon 單面＋描邊正確）
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    diff = nt.nodes.new('ShaderNodeBsdfDiffuse')
    diff.inputs['Color'].default_value = (1, 1, 1, 1)
    s2r = nt.nodes.new('ShaderNodeShaderToRGB')
    bw = nt.nodes.new('ShaderNodeRGBToBW')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.interpolation = 'CONSTANT'
    els = ramp.color_ramp.elements
    while len(els) > 1:
        els.remove(els[-1])
    for i, (pos, val) in enumerate(TOON_BANDS):
        e = els[0] if i == 0 else els.new(pos)
        e.position = pos
        tint = [lerp(SHADOW_TINT[k], 1.0, (val - TOON_BANDS[0][1]) / (1 - TOON_BANDS[0][1])) for k in range(3)]
        e.color = (val * tint[0], val * tint[1], val * tint[2], 1)
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Color'
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 1.0
    emis = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(diff.outputs['BSDF'], s2r.inputs['Shader'])
    nt.links.new(s2r.outputs['Color'], bw.inputs['Color'])
    nt.links.new(bw.outputs['Val'], ramp.inputs['Fac'])
    nt.links.new(vc.outputs['Color'], mix.inputs['A'])
    nt.links.new(ramp.outputs['Color'], mix.inputs['B'])
    nt.links.new(mix.outputs['Result'], emis.inputs['Color'])
    nt.links.new(emis.outputs['Emission'], out.inputs['Surface'])
    return mat


def flat_material(name, color, emission=True, alpha=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True     # 部件都是封閉網格 → glTF doubleSided=false（toon 單面＋描邊正確）
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    rgb = hex_rgb(color) if isinstance(color, str) else color
    if emission:
        for n in list(nt.nodes):
            if n.type != 'OUTPUT_MATERIAL':
                nt.nodes.remove(n)
        em = nt.nodes.new('ShaderNodeEmission')
        em.inputs['Color'].default_value = (*_srgb_to_lin(rgb), 1)
        nt.links.new(em.outputs['Emission'], nt.nodes['Material Output'].inputs['Surface'])
    else:
        bsdf.inputs['Base Color'].default_value = (*_srgb_to_lin(rgb), 1)
        bsdf.inputs['Roughness'].default_value = 1.0
        if 'Specular IOR Level' in bsdf.inputs:
            bsdf.inputs['Specular IOR Level'].default_value = 0.0
        if alpha < 1.0:
            bsdf.inputs['Alpha'].default_value = alpha
            try:
                mat.surface_render_method = 'BLENDED'
            except Exception:
                pass
    return mat


def _srgb_to_lin(c):
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)


def make_outline(mesh_obj, arm_obj, width):
    """反殼描邊：複製網格、翻轉法線、沿法線外推（位移在骨架變形之後），背面剔除。"""
    me = mesh_obj.data.copy()
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ol = bpy.data.objects.new(mesh_obj.name + '_Outline', me)
    bpy.context.scene.collection.objects.link(ol)
    for vg in mesh_obj.vertex_groups:
        ol.vertex_groups.new(name=vg.name)
    mat = bpy.data.materials.get('M_Outline') or flat_material('M_Outline', OUTLINE_COLOR)
    mat.use_backface_culling = True
    me.materials.clear()
    me.materials.append(mat)
    ol.parent = arm_obj
    m1 = ol.modifiers.new('Armature', 'ARMATURE')
    m1.object = arm_obj
    m2 = ol.modifiers.new('Push', 'DISPLACE')
    m2.direction = 'NORMAL'
    m2.strength = -width   # 法線已翻轉 → 負值＝往外推
    m2.mid_level = 0.0
    ol.hide_render = mesh_obj.hide_render
    return ol


def setup_preview_scene(ground_color='#ead9ab', ground_z=0.0, world='#dcebf3', sun_rot=(50, 0, 35)):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    try:
        sc.eevee.taa_render_samples = 24
    except Exception:
        pass
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.render.film_transparent = False
    w = bpy.data.worlds.new('PreviewWorld')
    w.use_nodes = True
    bg = w.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = (*_srgb_to_lin(hex_rgb(world)), 1)
    bg.inputs['Strength'].default_value = 0.35
    sc.world = w
    sun_data = bpy.data.lights.new('Sun', 'SUN')
    sun_data.energy = 3.2
    sun_data.angle = math.radians(6)
    sun = bpy.data.objects.new('Sun', sun_data)
    sun.rotation_euler = _euler_deg(sun_rot)
    sc.collection.objects.link(sun)
    if ground_color:
        bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, ground_z))
        g = bpy.context.active_object
        g.name = 'PreviewGround'
        g.data.materials.append(flat_material('M_Ground', ground_color, emission=False))
    return sc


def preview_materials(mesh_objs):
    tm = bpy.data.materials.get('M_ToonPreview') or toon_material()
    for o in mesh_objs:
        n = max(1, len(o.data.materials))
        o.data.materials.clear()
        for _ in range(n):          # 每個材質槽都換成預覽材質（保留 face 的 material_index）
            o.data.materials.append(tm)


def _text(label, size, mat):
    cu = bpy.data.curves.new('Label_' + label, 'FONT')
    cu.body = label
    cu.size = size
    cu.align_x = 'CENTER'
    cu.align_y = 'TOP'
    ob = bpy.data.objects.new('Label_' + label, cu)
    bpy.context.scene.collection.objects.link(ob)
    ob.data.materials.append(mat)
    ob.visible_shadow = False
    return ob


def lineup(rig, mesh_objs, entries, out_path, spacing=(1.0, 1.0), cols=None, label_size=0.08,
           res=(1600, 900), elev=32.0, az=0.0, outline=0.006, title=None, margin=1.12,
           yaw=-38.0, label_dy=0.2):
    """把同一隻動物的多個 pose 排成網格一次算圖。entries: [(label, Pose, {'z':..}), ...]"""
    sc = bpy.context.scene
    n = len(entries)
    cols = cols or n
    rows = math.ceil(n / cols)
    label_mat = bpy.data.materials.get('M_Label') or flat_material('M_Label', '#3b3530')
    cam_rot = _euler_deg((90 - elev, 0, az))
    created = []
    for i, (label, pose, extra) in enumerate(entries):
        r, c = divmod(i, cols)
        cnt = min(cols, n - r * cols)
        x = (c - (cnt - 1) / 2) * spacing[0]
        y = r * spacing[1]
        arm = rig.obj.copy()
        arm.animation_data_clear()
        sc.collection.objects.link(arm)
        arm.location = (x, y, extra.get('z', 0.0))
        arm.rotation_euler = _euler_deg((0, 0, extra.get('yaw', yaw)))
        rig.apply(pose, obj=arm)
        created.append(arm)
        visible = extra.get('meshes')
        for mo in mesh_objs:
            if visible is not None and mo.name not in visible:
                continue
            m2 = mo.copy()
            sc.collection.objects.link(m2)
            m2.parent = arm
            m2.matrix_parent_inverse = Matrix.Identity(4)
            m2.modifiers['Armature'].object = arm
            m2.hide_render = False
            created.append(m2)
            if outline > 0:
                created.append(make_outline(m2, arm, outline))
        if label:
            lab = _text(label, label_size, label_mat)
            lab.rotation_euler = cam_rot
            lab.location = (x, y - label_dy, label_size * 1.05)
            created.append(lab)
    for mo in mesh_objs:
        mo.hide_render = True
    if title:
        tl = _text(title, label_size * 1.4, label_mat)
        tl.rotation_euler = cam_rot
        created.append(tl)
    # 相機（正交，依實際變形後網格取景）
    cam_data = bpy.data.cameras.new('LineupCam')
    cam_data.type = 'ORTHO'
    cam = bpy.data.objects.new('LineupCam', cam_data)
    sc.collection.objects.link(cam)
    cam.rotation_euler = cam_rot
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = res
    bpy.context.view_layer.update()
    R = cam_rot.to_matrix()
    Rinv = R.inverted()
    pts = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in created:
        if o.type not in ('MESH', 'FONT') or o.name.endswith('_Outline'):
            continue
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        mw = ev.matrix_world
        pts += [Rinv @ (mw @ v.co) for v in me.vertices]
        ev.to_mesh_clear()
    if title:
        xs0 = [p.x for p in pts]
        ys0 = [p.y for p in pts]
        tl.location = R @ Vector(((min(xs0) + max(xs0)) / 2, max(ys0) + label_size * 2.2, 0))
        bpy.context.view_layer.update()
        ev = tl.evaluated_get(dg)
        me = ev.to_mesh()
        pts += [Rinv @ (ev.matrix_world @ v.co) for v in me.vertices]
        ev.to_mesh_clear()
    xs = [p.x for p in pts]
    ys = [p.y for p in pts]
    zs = [p.z for p in pts]
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    aspect = res[0] / res[1]
    cam_data.ortho_scale = max(w, h * aspect) * margin
    center_cam = Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, max(zs) + 20))
    cam.location = R @ center_cam
    cam_data.clip_end = 200
    sc.render.filepath = out_path
    sc.render.image_settings.file_format = 'PNG'
    bpy.ops.render.render(write_still=True)
    print(f'[animal_kit] rendered {os.path.relpath(out_path, REPO)}')
    for o in created + [cam]:
        bpy.data.objects.remove(o, do_unlink=True)
    for mo in mesh_objs:
        mo.hide_render = False
