"""M7a 兔子（休息陪伴白兔；M7b 量子兔共用同一 GLB）：建模、綁骨、動作、匯出 assets/models/rabbit.glb。

外觀（對應 v1.1 drawWhiteRabbitBody）：白色圓滾身體、長耳＋粉色內耳、粉鼻、黑眼；含耳高約 0.45u。
動作：Idle（嗅聞＋耳朵抖動）、Hop、Hop_Long（逃跑長跳）、Sit、Lie（陪伴休息）。
  Hop／Hop_Long 內含跳躍弧線與擠壓拉伸；three.js 端以 v1.1 的 hopT 直接「刷」動作時間，與邏輯位置同步。
材質：單一材質 M_Rabbit＋頂點色；M7b 換成量子材質時只要替換這一個材質。
執行：blender -b -P tools/blender/build_rabbit.py -- [--no-render]
"""
import math
import os
import sys

sys.dont_write_bytecode = True   # 不在 repo 裡留下 __pycache__
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import animal_kit as K  # noqa: E402
from animal_kit import Pose  # noqa: E402

C = dict(fur='#f7f6f2', belly='#f5f3ee', shade='#ebe9e3', foot='#e6e4dd', pink='#f3b6c2', nose='#e8909f',
         eye='#2f2c29', hi='#f3efe6')

BONES = [
    ('root', (0, 0, 0), (0, 0.08, 0), None, 0),
    ('hips', (0, 0.08, 0.10), (0, 0.0, 0.11), 'root', 0),
    ('chest', (0, 0.0, 0.11), (0, -0.06, 0.14), 'hips', 0),
    ('head', (0, -0.06, 0.16), (0, -0.13, 0.2), 'chest', 0),
    ('tail', (0, 0.11, 0.12), (0, 0.15, 0.13), 'hips', 0),
]
for s, sx in (('L', 1), ('R', -1)):
    BONES += [
        (f'ear.{s}', (0.03 * sx, -0.075, 0.25), (0.036 * sx, -0.07, 0.33), 'head', 0),
        (f'ear_tip.{s}', (0.036 * sx, -0.07, 0.33), (0.044 * sx, -0.058, 0.43), f'ear.{s}', 0),
        (f'front.{s}', (0.04 * sx, -0.055, 0.085), (0.042 * sx, -0.074, 0.012), 'chest', 0),
        (f'thigh.{s}', (0.058 * sx, 0.05, 0.1), (0.06 * sx, 0.032, 0.03), 'hips', 0),
        (f'foot.{s}', (0.06 * sx, 0.04, 0.022), (0.056 * sx, -0.05, 0.01), f'thigh.{s}', 0),
    ]
BONE_NAMES = [b[0] for b in BONES]


def build_mesh(arm):
    mb = K.MeshBuilder(BONE_NAMES, ('Fur', 'Eye'))
    body_w = K.chain('y', [(-0.05, 'chest'), (0.03, 'hips')])
    mb.ellipsoid((0, 0.02, 0.112), (0.086, 0.112, 0.1),
                 lambda c, n: C['belly'] if (n.z < -0.2 and c.y < 0.02) else C['fur'], body_w, seg=(18, 12))
    # 頭（略寬的圓）＋臉頰＋眼＋鼻
    mb.ellipsoid((0, -0.088, 0.2), (0.068, 0.066, 0.063), C['fur'], 'head', seg=(16, 10))
    for sx in (1, -1):
        mb.ellipsoid((0.03 * sx, -0.128, 0.182), (0.03, 0.026, 0.024), C['fur'], 'head', seg=(10, 7))
        mb.use('Eye')
        mb.ellipsoid((0.05 * sx, -0.124, 0.214), (0.0115, 0.009, 0.0125), C['eye'], 'head', seg=(8, 6))
        mb.ellipsoid((0.054 * sx, -0.131, 0.219), (0.0035, 0.003, 0.0035), C['hi'], 'head', seg=(6, 4))
        mb.use('Fur')
    mb.ellipsoid((0, -0.152, 0.193), (0.0095, 0.007, 0.0075), C['nose'], 'head', seg=(8, 5))
    # 長耳（兩節；朝前的面＝粉色內耳）
    for s, sx in (('L', 1), ('R', -1)):
        secs = [((0.03 * sx, -0.075, 0.245), 0.017, 0.009),
                ((0.033 * sx, -0.073, 0.30), 0.024, 0.011),
                ((0.038 * sx, -0.067, 0.365), 0.022, 0.01),
                ((0.043 * sx, -0.06, 0.41), 0.013, 0.007),
                ((0.045 * sx, -0.057, 0.432), 0.0, 0.0)]
        mb.loft(secs, lambda c, n: C['pink'] if (n.y < -0.55 and c.z > 0.262) else C['fur'],
                K.chain('z', [(0.30, f'ear.{s}'), (0.345, f'ear_tip.{s}')]),
                U=(1, 0, 0), V=(0, 1, 0), n=10)
        # 前腳、後腿、後足
        mb.cone((0.04 * sx, -0.05, 0.09), (0.042 * sx, -0.07, 0.02), 0.016, 0.014, C['fur'], f'front.{s}', n=8)
        mb.ellipsoid((0.042 * sx, -0.08, 0.012), (0.017, 0.022, 0.012), C['foot'], f'front.{s}', seg=(8, 5))
        mb.ellipsoid((0.058 * sx, 0.05, 0.07), (0.04, 0.058, 0.054), C['fur'], {f'thigh.{s}': 0.8, 'hips': 0.2}, seg=(12, 8))
        mb.ellipsoid((0.057 * sx, -0.005, 0.014), (0.024, 0.058, 0.014), C['foot'], f'foot.{s}', seg=(10, 6))
    mb.ellipsoid((0, 0.132, 0.125), (0.032, 0.03, 0.032), C['belly'], 'tail', seg=(10, 7))
    return mb.to_object('Rabbit_Mesh', arm)


# ─────────────────────────────────────────────────────────────
# 姿勢（耳朵：繞 X 負值＝往後倒）
# ─────────────────────────────────────────────────────────────
def base(p, ear_l=0.0, ear_r=0.0, ear_tip=0.0, ear_spread=0.0, head=0.0, head_yaw=0.0, head_roll=0.0):
    for s, sx, e in (('L', 1, ear_l), ('R', -1, ear_r)):
        p.r(f'ear.{s}', 'X', e).r(f'ear.{s}', 'Y', -sx * ear_spread)
        p.r(f'ear_tip.{s}', 'X', ear_tip)
    p.r('head', 'X', head).r('head', 'Z', head_yaw).r('head', 'Y', head_roll)


def legs(p, front=0.0, thigh=0.0, foot=0.0, front_l=None, front_r=None):
    for s in ('L', 'R'):
        f = front if (front_l is None) else (front_l if s == 'L' else front_r)
        p.r(f'front.{s}', 'X', f)
        p.r(f'thigh.{s}', 'X', thigh)
        p.r(f'foot.{s}', 'X', foot)


def squash(p, k):
    """k>0：拉長（變高變窄）；k<0：壓扁。"""
    p.s('root', 1 - 0.35 * k, 1 - 0.2 * k, 1 + 0.6 * k)


def a_idle(t):
    p = Pose()
    sniff = 0.0
    for c0 in (0.1, 0.55):
        if c0 <= t < c0 + 0.22:
            sniff = math.sin(2 * math.pi * (t - c0) / 0.22 * 4) * math.sin(math.pi * (t - c0) / 0.22)
    twitch_l = K.keys(t, [(0, 0), (0.34, 0), (0.37, 14), (0.4, 0), (0.43, 10), (0.46, 0), (1, 0)])
    twitch_r = K.keys(t, [(0, 0), (0.74, 0), (0.77, -16), (0.8, 0), (1, 0)])
    yaw = K.keys(t, [(0, 0), (0.3, 0), (0.38, 12), (0.6, 12), (0.68, 0), (1, 0)])
    br = math.sin(2 * math.pi * 3 * t)
    base(p, ear_l=-4 + twitch_l, ear_r=-4 + twitch_r, ear_tip=4 + 3 * br, ear_spread=6, head=6 * sniff - 3,
         head_yaw=yaw)
    p.s('chest', 1 + 0.015 * br, 1.0, 1 + 0.015 * br)
    p.t('root', z=0.0015 * br)
    return p


def hop_pose(t, height, stretch, ear_back):
    p = Pose()
    air = math.sin(math.pi * K.smoothstep(0.08, 0.92, t))
    crouch = K.keys(t, [(0, 0.0), (0.06, 1.0), (0.18, 0.0), (0.82, 0.0), (0.92, 1.0), (1, 0.0)])
    launch = K.keys(t, [(0, 0), (0.12, 0), (0.25, 1), (0.5, 0.2), (0.75, -0.3), (0.9, 0), (1, 0)])
    p.t('root', z=height * air)
    squash(p, stretch * air * 0.6 - 0.45 * crouch)
    p.r('hips', 'X', -12 * launch + 8 * crouch)
    legs(p, front=-55 * air * (1 - K.smoothstep(0.6, 0.9, t)) + 20 * crouch,
         thigh=K.keys(t, [(0, 0), (0.06, -10), (0.25, 55), (0.55, 20), (0.85, -15), (1, 0)]),
         foot=K.keys(t, [(0, 0), (0.25, 50), (0.55, 10), (0.85, -10), (1, 0)]))
    base(p, ear_l=-ear_back * air - 4, ear_r=-ear_back * air - 4, ear_tip=-14 * air, ear_spread=6,
         head=-6 * launch + 4 * crouch)
    p.r('tail', 'X', -25 * air)
    return p


def a_hop(t):
    return hop_pose(t, 0.17, 0.35, 32.0)


def a_hop_long(t):
    return hop_pose(t, 0.3, 0.6, 62.0)


SIT_RISE = 34.0


def a_sit(t):
    p = Pose()
    br = math.sin(2 * math.pi * 2 * t)
    sniff = math.sin(2 * math.pi * 8 * t) * K.keys(t, [(0, 0), (0.4, 0), (0.48, 1), (0.66, 1), (0.74, 0), (1, 0)])
    p.r('hips', 'X', -SIT_RISE + 1.2 * br)
    p.t('root', z=0.012)
    p.r('chest', 'X', -8)
    legs(p, front=-60, thigh=SIT_RISE, foot=-SIT_RISE * 0.3)
    for s in ('L', 'R'):
        p.r(f'front.{s}', 'X', 15)                 # 前爪縮在胸前
    look = K.keys(t, [(0, 0), (0.15, -18), (0.4, -18), (0.55, 14), (0.8, 14), (1, 0)])
    base(p, ear_l=-10, ear_r=-6 + 6 * math.sin(2 * math.pi * t), ear_tip=-4, ear_spread=3, head=SIT_RISE * 0.75 + 3 * sniff,
         head_yaw=look)
    return p


def a_lie(t):
    p = Pose()
    br = math.sin(2 * math.pi * 2 * t)
    twitch = K.keys(t, [(0, 0), (0.6, 0), (0.63, -10), (0.66, 0), (1, 0)])
    p.t('root', z=-0.036 + 0.002 * br)
    squash(p, -0.18)
    p.s('chest', 1 + 0.02 * br, 1, 1 + 0.02 * br)
    legs(p, front=-82, thigh=-25, foot=8)
    base(p, ear_l=-80, ear_r=-74 + twitch, ear_tip=-8, ear_spread=-10, head=10, head_roll=4)
    return p


ACTIONS = [
    ('Idle', 90, a_idle),
    ('Hop', 12, a_hop),
    ('Hop_Long', 18, a_hop_long),
    ('Sit', 60, a_sit),
    ('Lie', 90, a_lie),
]


def main():
    opts = K.parse_args()
    K.reset_scene()
    arm = K.build_armature('Rabbit', BONES)
    mesh = build_mesh(arm)
    rig = K.Rig(arm)
    for name, n, fn in ACTIONS:
        K.make_action(rig, name, n, fn)
    K.export_glb(os.path.join(opts['out'], 'rabbit.glb'))
    if not opts['render']:
        return
    K.setup_preview_scene(ground_color='#b9d58c')
    K.preview_materials([mesh])
    entries = [
        ('Idle', a_idle(0.15), {}),
        ('Hop (launch)', a_hop(0.22), {}),
        ('Hop (apex)', a_hop(0.5), {}),
        ('Hop_Long', a_hop_long(0.45), {}),
        ('Sit', a_sit(0.2), {}),
        ('Lie', a_lie(0.0), {}),
    ]
    K.lineup(rig, [mesh], entries, os.path.join(opts['screens'], 'blender_rabbit_lineup.png'),
             spacing=(0.42, 0.5), cols=6, label_size=0.035, outline=0.0028, label_dy=0.17,
             title='Rabbit (0.45u, shared with M7b quantum rabbit)')
    K.lineup(rig, [mesh], [('', a_idle(0.15), {}), ('', a_sit(0.2), {'yaw': -60}), ('', a_lie(0.0), {'yaw': -20})],
             os.path.join(opts['screens'], 'blender_rabbit_hero.png'), spacing=(0.36, 0.5), cols=3,
             res=(1400, 800), elev=24, outline=0.0025, margin=1.1)


if __name__ == '__main__':
    main()
