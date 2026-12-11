"""M7a 螃蟹：建模、綁骨、動作、匯出 assets/models/crab.glb、預覽 docs/screens/m7a/。

外觀：橘紅殼、大小螯（大螯在螃蟹右側＝Blender -X）、八腳、眼柄；寬約 0.35u（含腳）。
動作：Idle、Walk_Side、Burrow_In、Burrow_Out、Pinch、Flee、Dead。
食人蟹變種：同一骨架上的第二個 mesh「Crab_Cannibal_Mesh」（暗紅殼、殼緣／螯／腳帶刺、黃眼）。
  three.js 端只切換兩個 mesh 的 visible，並把根節點等比放大（預設 1.6×）；動作完全共用。
執行：blender -b -P tools/blender/build_crab.py -- [--no-render]
"""
import math
import os
import sys

sys.dont_write_bytecode = True   # 不在 repo 裡留下 __pycache__
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import animal_kit as K  # noqa: E402
from animal_kit import Pose  # noqa: E402

PAL = {
    'normal': dict(top='#e3562b', side='#c9431f', belly='#f3a774', leg='#e06a3a', tip='#5b2114',
                   claw='#e4592c', claw_tip='#4a1a10', stalk='#f2b48a', eye='#1b1716', spike='#e3562b'),
    'cannibal': dict(top='#8c1c12', side='#64130c', belly='#b9573c', leg='#7d1d12', tip='#1c0b08',
                     claw='#8a1a10', claw_tip='#140806', stalk='#a8452c', eye='#ffd23a', spike='#e9d6b8'),
}

LEG_Y = [-0.026, -0.002, 0.022, 0.046]          # 腳的前後附著位置
LEG_SPREAD = [-0.05, -0.015, 0.025, 0.06]     # 腳尖前後偏移（前腳往前、後腳往後）

BONES = [
    ('root', (0, 0, 0), (0, 0.06, 0), None, 0),
    ('body', (0, 0.03, 0.075), (0, -0.04, 0.075), 'root', 0),
]
for s, sx in (('L', 1), ('R', -1)):
    BONES += [(f'eye.{s}', (0.024 * sx, -0.052, 0.092), (0.03 * sx, -0.062, 0.128), 'body', 0)]
    for i in range(4):
        y0 = LEG_Y[i]
        knee = (0.122 * sx, y0 + LEG_SPREAD[i] * 0.55, 0.086)
        tip = (0.158 * sx, y0 + LEG_SPREAD[i], 0.003)
        BONES += [(f'leg{i + 1}a.{s}', (0.07 * sx, y0, 0.064), knee, 'body', 0),
                  (f'leg{i + 1}b.{s}', knee, tip, f'leg{i + 1}a.{s}', 0)]
    BONES += [
        (f'arm.{s}', (0.056 * sx, -0.046, 0.068), (0.088 * sx, -0.094, 0.076), 'body', 0),
        (f'claw.{s}', (0.088 * sx, -0.094, 0.076), (0.104 * sx, -0.17, 0.082), f'arm.{s}', 0),
        (f'finger.{s}', (0.094 * sx, -0.15, 0.096), (0.1 * sx, -0.2, 0.094), f'claw.{s}', 0),
    ]
BONE_NAMES = [b[0] for b in BONES]
BONE_DEF = {b[0]: b for b in BONES}


def build_mesh(arm, variant):
    c = PAL[variant]
    cannibal = variant == 'cannibal'
    mb = K.MeshBuilder(BONE_NAMES, ('Shell', 'Eye'))

    def shell_col(cc, n):
        if n.z < -0.25:
            return c['belly']
        if n.z < 0.35:
            return c['side']
        return c['top']

    # 甲殼（略扁的橢球，前緣稍平）＋腹甲
    mb.ellipsoid((0, 0.004, 0.077), (0.092, 0.068, 0.038), shell_col, 'body', seg=(20, 11))
    mb.ellipsoid((0, 0.012, 0.058), (0.06, 0.045, 0.02), c['belly'], 'body', seg=(12, 6))
    # 眼柄＋眼珠
    for s, sx in (('L', 1), ('R', -1)):
        mb.cone((0.024 * sx, -0.052, 0.088), (0.03 * sx, -0.062, 0.126), 0.0055, 0.0045, c['stalk'], f'eye.{s}', n=6)
        mb.use('Eye')       # 眼珠不畫輪廓（§9.4）
        mb.ellipsoid((0.0305 * sx, -0.063, 0.131), (0.0125, 0.0125, 0.0135), c['eye'], f'eye.{s}', seg=(10, 7))
        if not cannibal:
            mb.ellipsoid((0.034 * sx, -0.073, 0.137), (0.0035, 0.003, 0.0035), '#f3efe6', f'eye.{s}', seg=(6, 4))
        if cannibal:
            mb.ellipsoid((0.0305 * sx, -0.0715, 0.133), (0.004, 0.003, 0.0045), '#1b0a05', f'eye.{s}', seg=(6, 4))
        mb.use('Shell')
    # 八腳（兩節，腳尖深色）
    for s, sx in (('L', 1), ('R', -1)):
        for i in range(4):
            a, b = f'leg{i + 1}a.{s}', f'leg{i + 1}b.{s}'
            _, h, knee, _, _ = BONE_DEF[a]
            tip = BONE_DEF[b][2]
            r = 0.0115 if cannibal else 0.0105
            mb.cone(h, knee, r, r * 0.85, c['leg'], a, n=6, squash=0.75)
            mb.ellipsoid(knee, (r * 0.9, r * 0.9, r * 0.9), c['leg'], {a: 0.5, b: 0.5}, seg=(6, 4))
            mid = tuple(K.lerp(knee[k], tip[k], 0.72) for k in range(3))
            mb.cone(knee, mid, r * 0.85, r * 0.6, c['leg'], b, n=6, squash=0.75)
            mb.cone(mid, tip, r * 0.6, 0.0012, c['tip'], b, n=6)
            if cannibal:
                kn = K.Vector(knee)
                mb.cone(kn + K.Vector((0, 0, 0.004)), kn + K.Vector((0.012 * sx, 0, 0.02)), 0.0045, 0.0, c['spike'], a, n=5)
    # 螯：大螯在螃蟹右側（-X），小螯 0.62 倍
    for s, sx in (('L', 1), ('R', -1)):
        k = 1.0 if s == 'R' else 0.6
        arm_b, claw_b, fin_b = f'arm.{s}', f'claw.{s}', f'finger.{s}'
        mb.cone((0.056 * sx, -0.046, 0.068), (0.088 * sx, -0.094, 0.076), 0.012, 0.012 * (0.8 + 0.25 * k), c['claw'], arm_b, n=7)
        mb.ellipsoid((0.088 * sx, -0.094, 0.076), (0.014, 0.014, 0.014), c['claw'], {arm_b: 0.5, claw_b: 0.5}, seg=(8, 5))
        pc = K.Vector((0.1 * sx, -0.122 - 0.01 * k, 0.082))
        mb.ellipsoid(pc, (0.036 * k + 0.004, 0.044 * k + 0.006, 0.029 * k + 0.003), c['claw'], claw_b, rot=(0, 0, -10 * sx), seg=(14, 9))
        base = K.Vector((0.1 * sx, pc.y - 0.036 * k, 0.076))
        mb.cone(base, base + K.Vector((0.004 * sx, -0.05 * k - 0.006, -0.003)), 0.014 * k, 0.0015, c['claw_tip'], claw_b, n=8, squash=0.65)
        fb = K.Vector((0.1 * sx, pc.y - 0.028 * k, 0.082 + 0.019 * k))
        mb.cone(fb, fb + K.Vector((0.002 * sx, -0.054 * k - 0.006, -0.004)), 0.011 * k, 0.0015, c['claw_tip'], fin_b, n=8, squash=0.65)
        if cannibal:
            for j, (dy, dz) in enumerate(((-0.01, 0.022), (0.015, 0.022), (-0.03, 0.012))):
                p0 = pc + K.Vector((0.006 * sx, dy * k, dz * k))
                mb.cone(p0, p0 + K.Vector((0.008 * sx, 0, 0.02 * k)), 0.006 * k, 0.0, c['spike'], claw_b, n=5)
    # 食人蟹：殼緣尖刺
    if cannibal:
        for j in range(11):
            a = math.radians(-180 + j * 18)        # 前半圈（-Y 側）＋兩側
            nx, ny = math.cos(a), math.sin(a) * 0.95
            p0 = K.Vector((0.078 * nx, 0.06 * ny + 0.004, 0.085))
            p1 = p0 + K.Vector((0.03 * nx, 0.024 * ny, 0.022))
            mb.cone(p0, p1, 0.008, 0.0, c['spike'], 'body', n=5)
        for j, (x, y) in enumerate(((0.0, -0.02), (-0.03, 0.01), (0.03, 0.01), (0.0, 0.03))):
            p0 = K.Vector((x, y, 0.108))
            mb.cone(p0, p0 + K.Vector((0, 0.004, 0.022)), 0.0065, 0.0, c['spike'], 'body', n=5)
    name = 'Crab_Cannibal_Mesh' if cannibal else 'Crab_Mesh'
    # 兩隻 mesh 共用同名材質 Shell / Eye（顏色在頂點色裡，three.js 端只需一份材質）
    return mb.to_object(name, arm)


# ─────────────────────────────────────────────────────────────
# 動作
# ─────────────────────────────────────────────────────────────
def leg(p, i, s, lift=0.0, sweep=0.0, bend=0.0):
    sf, ss = (-1, 1) if s == 'L' else (1, -1)
    p.r(f'leg{i}a.{s}', 'Z', ss * sweep).r(f'leg{i}a.{s}', 'Y', sf * lift)
    p.r(f'leg{i}b.{s}', 'Y', sf * bend)


def claw(p, s, up=0.0, out=0.0, wrist=0.0, open_=0.0, raise_=0.0):
    """up：手臂抬起；out：往外張；wrist：螯旋轉；open_：指節張開；raise_：整支往上舉（繞 X）。"""
    sf, ss = (-1, 1) if s == 'L' else (1, -1)
    p.r(f'arm.{s}', 'X', -raise_).r(f'arm.{s}', 'Z', ss * out).r(f'arm.{s}', 'Y', sf * up)
    p.r(f'claw.{s}', 'X', -wrist)
    p.r(f'finger.{s}', 'X', -open_)


def eyes(p, pitch=0.0, yaw_l=0.0, yaw_r=0.0, scale=1.0):
    for s, yw in (('L', yaw_l), ('R', yaw_r)):
        p.r(f'eye.{s}', 'X', pitch).r(f'eye.{s}', 'Z', yw)
        if abs(scale - 1) > 1e-4:
            p.s(f'eye.{s}', 1.0, scale, 1.0)


def gait(p, t, cycles=1.0, lift=22.0, sweep=8.0, bend=14.0):
    for s in ('L', 'R'):
        for i in range(1, 5):
            ph = ((i % 2) + (1 if s == 'R' else 0)) % 2 * 0.5
            w = math.sin(2 * math.pi * (t * cycles + ph))
            up = max(0.0, w)
            # 側行：左側腳伸出時右側腳收回（伸縮用 bend 表示）
            reach = math.cos(2 * math.pi * (t * cycles + ph)) * (1 if s == 'L' else -1)
            leg(p, i, s, lift=lift * up, sweep=sweep * w * 0.5, bend=bend * reach)


def a_idle(t):
    p = Pose()
    b = math.sin(2 * math.pi * 2 * t)
    p.t('root', z=0.002 * b)
    p.r('body', 'Y', 1.5 * math.sin(2 * math.pi * t))
    look = K.keys(t, [(0, 0), (0.2, 18), (0.45, 18), (0.6, -15), (0.85, -15), (1, 0)])
    eyes(p, pitch=4 * math.sin(2 * math.pi * 3 * t), yaw_l=look + 6 * math.sin(2 * math.pi * 2 * t), yaw_r=look)
    wv = math.sin(2 * math.pi * 2 * t)
    claw(p, 'R', up=6 + 6 * wv, open_=10 + 10 * max(0.0, math.sin(2 * math.pi * 4 * t)), wrist=4 * wv)
    claw(p, 'L', up=4 - 4 * wv, open_=6 + 6 * max(0.0, math.sin(2 * math.pi * 3 * t + 1)))
    for s in ('L', 'R'):
        for i in range(1, 5):
            leg(p, i, s, lift=2 * math.sin(2 * math.pi * (t + i * 0.25)), bend=3 * b)
    return p


def a_walk(t):
    p = Pose()
    gait(p, t, cycles=1.0)
    p.t('root', x=0.004 * math.sin(2 * math.pi * 2 * t), z=0.004 * abs(math.sin(2 * math.pi * 2 * t)))
    p.r('body', 'Y', 4 * math.sin(2 * math.pi * 2 * t))
    eyes(p, pitch=-5, yaw_l=6, yaw_r=6)
    claw(p, 'R', up=10, open_=8, wrist=6 * math.sin(2 * math.pi * 2 * t))
    claw(p, 'L', up=8, open_=6)
    return p


def a_flee(t):
    p = Pose()
    gait(p, t, cycles=1.0, lift=34, sweep=12, bend=20)
    p.t('root', z=0.012 + 0.005 * abs(math.sin(2 * math.pi * 2 * t)))
    p.r('body', 'X', -8).r('body', 'Y', 6 * math.sin(2 * math.pi * 2 * t))
    eyes(p, pitch=-25, yaw_l=-10, yaw_r=10)
    claw(p, 'R', up=55, raise_=25, out=10, open_=35)
    claw(p, 'L', up=50, raise_=25, out=10, open_=30)
    return p


def a_pinch(t):
    p = Pose()
    lift = K.keys(t, [(0, 0), (0.18, 1), (0.85, 1), (1, 0)])
    snap = 0.0
    for c0 in (0.25, 0.5, 0.72):
        snap = max(snap, 1 - min(1.0, abs(t - c0) / 0.09))
    open_amt = lift * (1 - snap) * 45
    p.r('body', 'X', -10 * lift).t('root', z=0.006 * lift)
    claw(p, 'R', up=40 * lift, raise_=35 * lift, out=-15 * lift, wrist=20 * lift, open_=open_amt)
    claw(p, 'L', up=20 * lift, raise_=15 * lift, open_=20 * lift * (1 - snap))
    eyes(p, pitch=-15 * lift)
    for s in ('L', 'R'):
        for i in range(1, 5):
            leg(p, i, s, bend=-6 * lift, lift=3 * snap)
    return p


DEPTH = -0.152          # 完全沒入沙中的根節點高度
PEEK = -0.118           # 只露出眼睛


def a_burrow_in(t):
    p = Pose()
    z = K.keys(t, [(0, 0), (0.15, 0.008), (0.85, DEPTH * 0.92), (1, DEPTH)])
    wig = math.sin(2 * math.pi * 5 * t) * (1 - K.smoothstep(0.8, 1, t))
    p.t('root', x=0.004 * wig, z=z)
    p.r('root', 'Y', 10 * wig)
    gait(p, t, cycles=4, lift=26, sweep=6, bend=16)
    fold = K.smoothstep(0.55, 0.95, t)
    eyes(p, pitch=70 * fold)
    claw(p, 'R', up=-10 * fold, open_=10)
    claw(p, 'L', up=-10 * fold, open_=8)
    return p


def a_burrow_out(t):
    # 0–0.12 從深處升到「只露眼」；0.12–0.45 探頭張望（view 端 peeking 會停在 0.3）；0.45–0.9 爬出；1 = Idle 起始
    p = Pose()
    z = K.keys(t, [(0, DEPTH), (0.12, PEEK), (0.45, PEEK), (0.82, 0.012), (0.92, 0.0), (1, 0)])
    p.t('root', z=z)
    climb = K.smoothstep(0.45, 0.9, t)
    look = K.keys(t, [(0, 0), (0.15, 0), (0.22, 25), (0.3, 25), (0.36, -25), (0.42, -25), (0.5, 0), (1, 0)])
    stretch = K.keys(t, [(0, 1.0), (0.1, 1.5), (0.45, 1.5), (0.6, 1.0), (1, 1.0)])
    eyes(p, pitch=K.keys(t, [(0, 60), (0.1, -8), (0.5, -8), (0.7, 0), (1, 0)]), yaw_l=look, yaw_r=look, scale=stretch)
    if 0.45 < t < 0.9:
        gait(p, (t - 0.45) / 0.45, cycles=2, lift=24 * math.sin(math.pi * (t - 0.45) / 0.45), sweep=6, bend=14)
    p.r('root', 'X', -14 * math.sin(math.pi * climb))
    claw(p, 'R', up=30 * math.sin(math.pi * climb), open_=10)
    claw(p, 'L', up=24 * math.sin(math.pi * climb), open_=8)
    return p


def a_dead(t):
    p = Pose()
    hop = K.keys(t, [(0, 0), (0.25, 0.07), (0.55, 0.13), (0.68, 0.113), (0.78, 0.125), (1, 0.113)])
    roll = K.keys(t, [(0, 0), (0.2, 15), (0.6, 178), (0.7, 170), (0.8, 182), (1, 180)])
    p.t('root', z=hop)
    p.r('root', 'Y', roll)
    curl = K.smoothstep(0.3, 0.8, t)
    tw = math.sin(2 * math.pi * 6 * t) * curl * (1 - K.smoothstep(0.8, 1.0, t))
    for s in ('L', 'R'):
        for i in range(1, 5):
            leg(p, i, s, lift=35 * curl + 8 * tw, bend=-55 * curl, sweep=5 * tw)
    claw(p, 'R', up=-20 * curl, out=25 * curl, open_=35 * curl)
    claw(p, 'L', up=-20 * curl, out=25 * curl, open_=30 * curl)
    eyes(p, pitch=60 * curl)
    return p


ACTIONS = [
    ('Idle', 60, a_idle),
    ('Walk_Side', 18, a_walk),
    ('Burrow_In', 30, a_burrow_in),
    ('Burrow_Out', 42, a_burrow_out),
    ('Pinch', 30, a_pinch),
    ('Flee', 10, a_flee),
    ('Dead', 27, a_dead),
]


def main():
    opts = K.parse_args()
    K.reset_scene()
    arm = K.build_armature('Crab', BONES)
    mesh = build_mesh(arm, 'normal')
    mesh_c = build_mesh(arm, 'cannibal')
    rig = K.Rig(arm)
    for name, n, fn in ACTIONS:
        K.make_action(rig, name, n, fn)
    K.export_glb(os.path.join(opts['out'], 'crab.glb'))
    if not opts['render']:
        return
    K.setup_preview_scene()
    K.preview_materials([mesh, mesh_c])
    N = {'meshes': ['Crab_Mesh']}
    CN = {'meshes': ['Crab_Cannibal_Mesh']}
    entries = [
        ('Idle', a_idle(0.1), N),
        ('Walk_Side', a_walk(0.25), N),
        ('Flee', a_flee(0.25), N),
        ('Pinch', a_pinch(0.4), N),
        ('Burrow_Out (peek)', a_burrow_out(0.3), N),
        ('Burrow_In', a_burrow_in(0.6), N),
        ('Dead', a_dead(1.0), N),
        ('Cannibal Idle', a_idle(0.1), CN),
        ('Cannibal Pinch', a_pinch(0.4), CN),
        ('Cannibal Walk', a_walk(0.25), CN),
    ]
    K.lineup(rig, [mesh, mesh_c], entries, os.path.join(opts['screens'], 'blender_crab_lineup.png'),
             spacing=(0.46, 0.74), cols=5, label_size=0.032, outline=0.0022, label_dy=0.27,
             title='Crab (0.35u) / Cannibal variant: same skeleton, 2nd mesh')
    K.lineup(rig, [mesh, mesh_c], [('', a_pinch(0.4), N), ('', a_pinch(0.4), CN)],
             os.path.join(opts['screens'], 'blender_crab_hero.png'), spacing=(0.42, 0.5), cols=2,
             res=(1400, 800), elev=28, outline=0.002, margin=1.12, yaw=-28)


if __name__ == '__main__':
    main()
