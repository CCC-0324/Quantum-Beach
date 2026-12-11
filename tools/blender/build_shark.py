"""M7a 鯊魚：建模、綁骨、動作、匯出 assets/models/shark.glb、預覽 docs/screens/m7a/。

外觀：灰藍背、白腹（波浪狀反蔭蔽分界）、明顯的三角背鰭、異尾型尾鰭、可開合下顎＋牙齒；全長約 2.2u。
原點 = 身體中軸線（不是腳底）：背鰭尖約在 +0.58u。遊戲中多半讓中軸位於水面下約 0.3u，只露背鰭。
動作：Swim、Dash、Bite、Drag（v1.1 phase：patrol→Swim、charge→Dash、sink→Bite→Drag）。
插槽：socket_jaw（拖人下水時的咬合點）。
執行：blender -b -P tools/blender/build_shark.py -- [--no-render]
"""
import math
import os
import sys

sys.dont_write_bytecode = True   # 不在 repo 裡留下 __pycache__
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import animal_kit as K  # noqa: E402
from animal_kit import Pose  # noqa: E402

C = dict(back='#5c7c97', fin='#4d6c86', belly='#eef3f6', gill='#3e5870', eye='#141619', mouth='#7c2a33',
         tooth='#fbfaf3', tip='#3f5a72')

BONES = [
    ('root', (0, 0, 0), (0, 0.1, 0), None, 0),
    ('spine0', (0, -0.2, 0), (0, -0.6, 0), 'root', 0),
    ('head', (0, -0.6, 0), (0, -1.05, 0), 'spine0', 0),
    ('jaw', (0, -0.66, -0.07), (0, -0.98, -0.095), 'head', 0),
    ('spine1', (0, -0.2, 0), (0, 0.2, 0), 'root', 0),
    ('spine2', (0, 0.2, 0), (0, 0.5, 0), 'spine1', 0),
    ('spine3', (0, 0.5, 0), (0, 0.78, 0.02), 'spine2', 0),
    ('tail', (0, 0.78, 0.02), (0, 1.05, 0.12), 'spine3', 0),
    ('pec.L', (0.15, -0.42, -0.08), (0.5, -0.25, -0.2), 'spine0', 0),
    ('pec.R', (-0.15, -0.42, -0.08), (-0.5, -0.25, -0.2), 'spine0', 0),
]
BONE_NAMES = [b[0] for b in BONES]
SPINE_W = K.chain('y', [(-0.78, 'head'), (-0.55, 'head'), (-0.38, 'spine0'), (-0.18, 'spine0'), (0.02, 'spine1'),
                        (0.14, 'spine1'), (0.3, 'spine2'), (0.44, 'spine2'), (0.58, 'spine3'), (0.72, 'spine3'),
                        (0.82, 'tail')])


def counter_shade(c, n):
    edge = -0.12 + 0.07 * math.sin(c.y * 11.0)
    return C['back'] if n.z > edge else C['belly']


def build_mesh(arm):
    mb = K.MeshBuilder(BONE_NAMES, ('Skin', 'Eye', 'Teeth', 'Mouth'))
    body = [(-1.1, -0.03, 0.0, 0.0), (-1.085, -0.028, 0.035, 0.028), (-1.02, -0.02, 0.085, 0.07),
            (-0.9, -0.01, 0.14, 0.12), (-0.72, 0.0, 0.185, 0.16), (-0.5, 0.01, 0.212, 0.19),
            (-0.25, 0.012, 0.22, 0.198), (0.0, 0.006, 0.2, 0.18), (0.28, 0.0, 0.152, 0.135),
            (0.52, 0.008, 0.095, 0.088), (0.7, 0.018, 0.056, 0.062), (0.83, 0.03, 0.044, 0.058)]
    mb.loft([((0, y, z), rx, rz) for y, z, rx, rz in body], counter_shade, SPINE_W, U=(1, 0, 0), V=(0, 0, 1), n=18)
    # 眼、鰓裂（五道細長橢球貼在體側）
    for sx in (1, -1):
        mb.use('Eye')
        mb.ellipsoid((0.118 * sx, -0.86, 0.035), (0.016, 0.022, 0.02), C['eye'], 'head', seg=(8, 6))
        mb.use('Skin')
        for k in range(5):
            y = -0.66 + k * 0.032
            mb.ellipsoid((0.2 * sx, y, -0.005), (0.006, 0.005, 0.058 - 0.004 * k), C['gill'],
                         K.chain('y', [(-0.6, 'head'), (-0.5, 'spine0')]), rot=(0, 0, 0), seg=(6, 6))
    # 口腔（張口時才看得到）＋上排牙
    mb.use('Mouth')
    mb.ellipsoid((0, -0.82, -0.07), (0.11, 0.15, 0.05), C['mouth'], 'head', seg=(12, 7))
    mb.use('Teeth')
    for k in range(9):
        a = math.radians(-70 + k * 17.5)
        x, y = 0.105 * math.sin(a), -0.80 - 0.15 * math.cos(a)
        mb.cone((x, y, -0.085), (x, y - 0.005, -0.125), 0.011, 0.0, C['tooth'], 'head', n=4)
    # 下顎＋下排牙
    mb.use('Skin')
    mb.loft([((0, -0.68, -0.1), 0.15, 0.055), ((0, -0.82, -0.105), 0.13, 0.045),
             ((0, -0.93, -0.098), 0.08, 0.03), ((0, -0.985, -0.09), 0.0, 0.0)],
            lambda c, n: C['mouth'] if n.z > 0.75 else C['belly'], 'jaw', U=(1, 0, 0), V=(0, 0, 1), n=12)
    mb.use('Teeth')
    for k in range(7):
        a = math.radians(-60 + k * 20)
        x, y = 0.09 * math.sin(a), -0.80 - 0.13 * math.cos(a)
        mb.cone((x, y, -0.07), (x, y - 0.004, -0.04), 0.01, 0.0, C['tooth'], 'jaw', n=4)
    mb.use('Skin')
    # 背鰭（明顯、後掠）
    mb.loft([((0, -0.06, 0.14), 0.2, 0.032), ((0, 0.03, 0.3), 0.125, 0.022), ((0, 0.095, 0.45), 0.066, 0.014),
             ((0, 0.142, 0.555), 0.022, 0.006), ((0, 0.158, 0.585), 0.0, 0.0)],
            lambda c, n: C['fin'], K.chain('y', [(-0.15, 'spine0'), (0.0, 'spine1')]),
            U=(0, 1, 0), V=(1, 0, 0), n=10, smooth=False)
    # 第二背鰭、臀鰭、腹鰭
    mb.loft([((0, 0.56, 0.06), 0.06, 0.012), ((0, 0.62, 0.13), 0.025, 0.006), ((0, 0.645, 0.165), 0.0, 0.0)],
            C['fin'], 'spine3', U=(0, 1, 0), V=(1, 0, 0), n=8, smooth=False)
    mb.loft([((0, 0.56, -0.05), 0.05, 0.01), ((0, 0.61, -0.11), 0.02, 0.005), ((0, 0.63, -0.135), 0.0, 0.0)],
            C['fin'], 'spine3', U=(0, 1, 0), V=(1, 0, 0), n=8, smooth=False)
    for sx in (1, -1):
        mb.loft([((0.06 * sx, 0.25, -0.1), 0.05, 0.01), ((0.14 * sx, 0.31, -0.15), 0.02, 0.006),
                 ((0.17 * sx, 0.34, -0.165), 0.0, 0.0)],
                lambda c, n: C['fin'] if n.z > 0 else C['belly'], 'spine2', U=(0, 1, 0), V=(0, 0, 1), n=8,
                smooth=False)
    # 胸鰭
    for s, sx in (('L', 1), ('R', -1)):
        secs = [((0.14 * sx, -0.43, -0.07), 0.14, 0.026), ((0.33 * sx, -0.34, -0.14), 0.085, 0.017),
                ((0.5 * sx, -0.25, -0.205), 0.03, 0.008), ((0.56 * sx, -0.22, -0.225), 0.0, 0.0)]
        mb.loft(secs, lambda c, n: (C['fin'] if n.z > 0 else C['belly']),
                K.chain(lambda co: abs(co.x), [(0.1, 'spine0'), (0.2, f'pec.{s}')]),
                U=(0, 1, 0), V=(0, 0, 1), n=10, smooth=False)
    # 尾鰭（上葉大、下葉小）
    up_axis = K.Vector((0, 0.3, 0.4)).normalized()
    chord = K.Vector((0, 0.4, -0.3)).normalized()
    mb.loft([((0, 0.8, 0.045), 0.1, 0.03), ((0, 0.9, 0.17), 0.075, 0.02), ((0, 0.99, 0.29), 0.05, 0.013),
             ((0, 1.07, 0.39), 0.02, 0.006), ((0, 1.1, 0.43), 0.0, 0.0)],
            lambda c, n: C['tip'] if c.z > 0.33 else C['fin'], K.chain('y', [(0.78, 'spine3'), (0.84, 'tail')]),
            U=chord, V=(1, 0, 0), n=10, smooth=False)
    mb.loft([((0, 0.8, 0.0), 0.07, 0.024), ((0, 0.88, -0.09), 0.05, 0.015), ((0, 0.95, -0.18), 0.022, 0.007),
             ((0, 0.98, -0.22), 0.0, 0.0)],
            lambda c, n: C['tip'] if c.z < -0.15 else C['fin'], K.chain('y', [(0.78, 'spine3'), (0.84, 'tail')]),
            U=K.Vector((0, 0.5, 0.45)).normalized(), V=(1, 0, 0), n=10, smooth=False)
    _ = up_axis
    return mb.to_object('Shark_Mesh', arm)


# ─────────────────────────────────────────────────────────────
# 動作：側向 S 形波（繞 Z），沿脊椎相位遞延
# ─────────────────────────────────────────────────────────────
def swim_wave(p, t, cycles, amp, lag=0.11):
    for i, (b, a) in enumerate((('spine1', 0.45), ('spine2', 0.7), ('spine3', 1.0), ('tail', 1.35))):
        p.r(b, 'Z', amp * 7 * a * math.sin(2 * math.pi * (t * cycles - lag * i)))
    p.r('spine0', 'Z', -amp * 3.5 * math.sin(2 * math.pi * (t * cycles + lag)))


def pecs(p, sweep=0.0, lift=0.0):
    p.r('pec.L', 'Z', sweep).r('pec.L', 'Y', -lift)
    p.r('pec.R', 'Z', -sweep).r('pec.R', 'Y', lift)


def a_swim(t):
    p = Pose()
    swim_wave(p, t, 2, 1.0)
    p.r('root', 'Y', 2.5 * math.sin(2 * math.pi * 2 * t))
    p.t('root', z=0.012 * math.sin(2 * math.pi * t))
    pecs(p, sweep=4 * math.sin(2 * math.pi * t), lift=3 * math.sin(2 * math.pi * 2 * t))
    p.r('jaw', 'X', 3 + 2 * math.sin(2 * math.pi * t))
    return p


def a_dash(t):
    p = Pose()
    swim_wave(p, t, 2, 1.7, lag=0.1)
    p.r('root', 'Y', 4 * math.sin(2 * math.pi * 2 * t))
    pecs(p, sweep=26, lift=-8)
    p.r('jaw', 'X', 8)
    p.r('spine0', 'X', 3)
    return p


def a_bite(t):
    p = Pose()
    rise = K.keys(t, [(0, 0), (0.3, 1), (0.42, 0.6), (1, 0.3)])
    jaw = K.keys(t, [(0, 4), (0.3, 42), (0.38, 42), (0.45, -2), (1, -1)])
    shake = math.sin(2 * math.pi * 3 * max(0.0, t - 0.45) / 0.55) * (1 - K.smoothstep(0.45, 1.0, t)) if t > 0.45 else 0
    p.r('spine0', 'X', -18 * rise).r('spine0', 'Z', 14 * shake)
    p.r('head', 'X', -8 * rise)
    p.r('jaw', 'X', jaw)
    p.r('spine1', 'X', 6 * rise)
    swim_wave(p, t, 1, 0.6 + 0.8 * K.smoothstep(0.4, 0.6, t))
    pecs(p, sweep=-10 * rise, lift=12 * rise)
    p.t('root', z=0.04 * rise)
    return p


def a_drag(t):
    p = Pose()
    roll = 38 * math.sin(2 * math.pi * t)
    p.r('root', 'Y', roll).r('root', 'X', 14)          # 頭朝下往深處拖
    swim_wave(p, t, 3, 1.9, lag=0.12)
    p.r('spine0', 'Z', 10 * math.sin(2 * math.pi * 2 * t))
    p.r('jaw', 'X', -2)
    pecs(p, sweep=18, lift=10 * math.sin(2 * math.pi * 3 * t))
    return p


SWIM_DEPTH = 0.36     # 體軸在水線下的深度（2.2u 鯊魚 → 背鰭頂約露出 0.22u）

ACTIONS = [
    ('Swim', 60, a_swim),
    ('Dash', 18, a_dash),
    ('Bite', 24, a_bite),
    ('Drag', 36, a_drag),
]


def main():
    opts = K.parse_args()
    K.reset_scene()
    arm = K.build_armature('Shark', BONES)
    mesh = build_mesh(arm)
    K.add_socket('socket_jaw', arm, 'head', (0, -0.95, -0.08))
    rig = K.Rig(arm)
    for name, n, fn in ACTIONS:
        K.make_action(rig, name, n, fn)
    # GLB 原點＝水線（ARCHITECTURE：鯊魚以水線為原點，darkAnchor 也據此取樣）：
    # 匯出時把整副骨架下沉 SWIM_DEPTH，平常巡游只有背鰭露出水面；預覽圖仍以體軸為原點。
    arm.location.z = -SWIM_DEPTH
    K.export_glb(os.path.join(opts['out'], 'shark.glb'))
    arm.location.z = 0.0
    if not opts['render']:
        return
    K.setup_preview_scene(ground_color='#d6c79c', ground_z=-0.45)
    K.preview_materials([mesh])
    entries = [
        ('Swim', a_swim(0.12), {}),
        ('Dash', a_dash(0.2), {}),
        ('Bite (open)', a_bite(0.32), {}),
        ('Bite (shake)', a_bite(0.62), {}),
        ('Drag', a_drag(0.25), {}),
    ]
    K.lineup(rig, [mesh], entries, os.path.join(opts['screens'], 'blender_shark_lineup.png'),
             spacing=(2.3, 2.6), cols=3, label_size=0.17, outline=0.012, label_dy=1.05, yaw=-60,
             title='Shark (2.2u)  — origin on body axis', elev=38)
    # 水面版：右邊那隻在半透明水面下，只露背鰭（遊戲常態）
    import bpy
    sp = 3.0
    bpy.ops.mesh.primitive_plane_add(size=1, location=(sp / 2, 0.15, 0.0))
    water = bpy.context.active_object
    water.scale = (2.9, 3.4, 1)
    water.data.materials.append(K.flat_material('M_Water', '#3d8fb5', emission=False, alpha=0.62))
    water.visible_shadow = False
    K.lineup(rig, [mesh], [('', a_swim(0.12), {'yaw': -55}), ('', a_swim(0.12), {'yaw': -55, 'z': -0.3})],
             os.path.join(opts['screens'], 'blender_shark_hero.png'), spacing=(sp, 1.0), cols=2,
             res=(1400, 800), elev=40, outline=0.01, margin=1.1)


if __name__ == '__main__':
    main()
