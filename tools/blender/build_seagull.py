"""M7a 海鷗：建模、綁骨、動作、匯出 assets/models/seagull.glb、預覽 docs/screens/m7a/。

外觀（對應 v1.1 drawSeagullAt＋ART 規格）：白身、灰背翼、黑翼尖、黃喙紅點、橘腳；翼展約 1.0u。
動作：Fly_Flap、Fly_Glide、Land、Perch_Idle、Walk、TakeOff、Dive、Carry、Dead_Fall。
插槽：socket_beak（叼螃蟹／魚／椰子纖維）。
執行：blender -b -P tools/blender/build_seagull.py -- [--no-render]
"""
import math
import os
import sys

sys.dont_write_bytecode = True   # 不在 repo 裡留下 __pycache__
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import animal_kit as K  # noqa: E402
from animal_kit import Pose, keys  # noqa: E402,F401

C = dict(
    white='#f2f0ea', white_shade='#e1e2de', grey='#a3b0bd', grey_dark='#8795a3', black='#25272c',
    beak='#f5c331', red='#d93a2b', leg='#ef8a2e', eye='#1d1d1f',
)

DZ = -0.03   # 上半身整體下移量（縮短可見腿長，站姿較緊湊）


def _u(x, y, z):
    return (x, y, z + DZ)


BONES = [
    ('root', (0, 0, 0), (0, 0.08, 0), None, 0),
    ('body', _u(0, 0.07, 0.17), _u(0, -0.06, 0.195), 'root', 0),
    ('neck', _u(0, -0.07, 0.2), _u(0, -0.115, 0.235), 'body', 0),
    ('head', _u(0, -0.115, 0.235), _u(0, -0.175, 0.255), 'neck', 0),
    ('tail', _u(0, 0.08, 0.17), _u(0, 0.20, 0.163), 'body', 0),
]
for s, sx in (('L', 1), ('R', -1)):
    BONES += [
        (f'wing_upper.{s}', _u(0.04 * sx, 0.0, 0.205), _u(0.15 * sx, 0.012, 0.21), 'body', 0),
        (f'wing_fore.{s}', _u(0.15 * sx, 0.012, 0.21), _u(0.30 * sx, 0.03, 0.212), f'wing_upper.{s}', 0),
        (f'wing_hand.{s}', _u(0.30 * sx, 0.03, 0.212), _u(0.50 * sx, 0.072, 0.207), f'wing_fore.{s}', 0),
        (f'thigh.{s}', _u(0.03 * sx, 0.02, 0.15), _u(0.03 * sx, 0.03, 0.085), 'body', 0),
        (f'shin.{s}', _u(0.03 * sx, 0.03, 0.085), (0.03 * sx, 0.022, 0.012), f'thigh.{s}', 0),
        (f'foot.{s}', (0.03 * sx, 0.022, 0.012), (0.03 * sx, -0.03, 0.006), f'shin.{s}', 0),
    ]
BONE_NAMES = [b[0] for b in BONES]


# ─────────────────────────────────────────────────────────────
# 建模
# ─────────────────────────────────────────────────────────────
def build_mesh(arm):
    mb = K.MeshBuilder(BONE_NAMES, ('Feather', 'Beak', 'Eye'))   # 材質命名：ARCHITECTURE §9.4
    mb.offset = K.Vector((0, 0, DZ))

    def body_col(c, n):
        if n.z > 0.55 and c.y > -0.07:
            return C['grey']          # 灰色背部（mantle）
        return C['white']

    mb.loft([((0, 0.135, 0.166), 0.022, 0.016),
             ((0, 0.08, 0.172), 0.055, 0.048),
             ((0, 0.02, 0.182), 0.07, 0.066),
             ((0, -0.04, 0.19), 0.066, 0.064),
             ((0, -0.085, 0.207), 0.047, 0.05),
             ((0, -0.112, 0.226), 0.033, 0.036)],
            body_col,
            K.chain('y', [(-0.12, 'neck'), (-0.085, 'neck'), (-0.055, 'body'), (0.08, 'body'), (0.13, 'tail')]),
            U=(1, 0, 0), V=(0, 0, 1), n=16)
    # 頭、眼、喙、紅點
    mb.ellipsoid((0, -0.137, 0.256), (0.043, 0.05, 0.043), C['white'], 'head', seg=(16, 10))
    for sx in (1, -1):
        mb.use('Eye').ellipsoid((0.034 * sx, -0.152, 0.268), (0.0085, 0.0085, 0.0085), C['eye'], 'head', seg=(8, 6))
        mb.use('Beak').ellipsoid((0.0055 * sx, -0.213, 0.2415), (0.0045, 0.006, 0.0045), C['red'], 'head', seg=(6, 5))
    mb.use('Beak').loft([((0, -0.168, 0.253), 0.013, 0.012),
             ((0, -0.198, 0.249), 0.0095, 0.0095),
             ((0, -0.222, 0.2445), 0.0062, 0.0072),
             ((0, -0.236, 0.2385), 0.0, 0.0)],
            C['beak'], 'head', U=(1, 0, 0), V=(0, 0, 1), n=8)
    mb.use('Feather')
    # 尾羽（扁平楔形）
    mb.loft([((0, 0.10, 0.171), 0.036, 0.012),
             ((0, 0.165, 0.166), 0.05, 0.008),
             ((0, 0.205, 0.163), 0.044, 0.005)],
            lambda c, n: C['white_shade'] if n.z > 0.4 else C['white'],
            K.chain('y', [(0.10, 'body'), (0.125, 'tail')]),
            U=(1, 0, 0), V=(0, 0, 1), n=10, power=3.0)
    # 翅膀（沿 ±X 放樣；上面灰、下面白、翼尖黑）
    for s, sx in (('L', 1), ('R', -1)):
        secs = [((0.035, 0.0, 0.205), 0.072, 0.018),
                ((0.12, 0.01, 0.21), 0.084, 0.014),
                ((0.22, 0.02, 0.212), 0.08, 0.011),
                ((0.32, 0.035, 0.212), 0.064, 0.009),
                ((0.41, 0.05, 0.21), 0.042, 0.0065),
                ((0.48, 0.065, 0.208), 0.018, 0.004),
                ((0.505, 0.073, 0.207), 0.0, 0.0)]
        secs = [((x * sx, y, z), ru, rv) for (x, y, z), ru, rv in secs]

        def wing_col(c, n):
            if abs(c.x) > 0.385:
                return C['black']
            if n.z > 0.0:
                return C['grey'] if abs(c.x) > 0.07 else C['grey_dark']
            return C['white']

        mb.loft(secs, wing_col,
                K.chain(lambda co: abs(co.x), [(0.0, 'body'), (0.045, f'wing_upper.{s}'), (0.125, f'wing_upper.{s}'),
                                               (0.175, f'wing_fore.{s}'), (0.27, f'wing_fore.{s}'),
                                               (0.33, f'wing_hand.{s}')]),
                U=(0, 1, 0), V=(0, 0, 1), n=10)
        # 腿：羽毛褲、脛、蹼足
        mb.ellipsoid((0.03 * sx, 0.026, 0.128), (0.02, 0.026, 0.03), C['white'], f'thigh.{s}', seg=(10, 6))
        mb.offset = K.Vector()
        mb.use('Beak')   # 腳與喙同屬角質（橘黃），共用 Beak 材質
        mb.cone((0.03 * sx, 0.03, 0.095 + DZ), (0.03 * sx, 0.022, 0.012), 0.0075, 0.0055, C['leg'], f'shin.{s}', n=6)
        mb.ellipsoid((0.03 * sx, -0.006, 0.0065), (0.019, 0.03, 0.0048), C['leg'], f'foot.{s}', seg=(8, 5))
        mb.offset = K.Vector((0, 0, DZ))
        mb.use('Feather')
    return mb.to_object('Seagull_Mesh', arm)


# ─────────────────────────────────────────────────────────────
# 姿勢參數 → Pose
# ─────────────────────────────────────────────────────────────
BASE = dict(root_x=0.0, root_z=0.0, root_pitch=0.0, root_roll=0.0, root_yaw=0.0,
            body_pitch=0.0, neck_pitch=0.0, neck_yaw=0.0, head_pitch=0.0, head_yaw=0.0, head_roll=0.0,
            tail_pitch=0.0, tail_spread=1.0,
            wu=0.0, wf=0.0, wh=0.0, su=0.0, sf=0.0, sh=0.0, tw=0.0, twh=0.0, wscale=1.0,
            thigh=0.0, shin=0.0, foot=0.0, leg_spread=0.0)
# 收翼（站立）：整隻翅膀往後掃、外緣下垂包住身側，前臂＋手部縮為 0.55 → 黑翼尖交疊並略超出尾端（海鷗典型輪廓）
FOLD = dict(wu=-32.0, wf=-4.0, wh=-2.0, su=82.0, sf=3.0, sh=-1.0, tw=-8.0, twh=0.0, wscale=0.5)
SPREAD = dict(wu=0.0, wf=0.0, wh=0.0, su=0.0, sf=0.0, sh=0.0, tw=0.0, twh=0.0, wscale=1.0)
TUCK = dict(thigh=78.0, shin=12.0, foot=55.0)     # 飛行收腳
STAND = dict(thigh=0.0, shin=0.0, foot=0.0)


def P(*dicts, **kw):
    d = dict(BASE)
    for x in dicts:
        d.update(x)
    d.update(kw)
    return d


def mix(a, b, t):
    out = dict(a)
    for k, v in b.items():
        out[k] = K.lerp(a.get(k, BASE.get(k, 0.0)), v, t)
    return out


def to_pose(d):
    p = Pose()
    p.t('root', x=d['root_x'], z=d['root_z'])
    p.r('root', 'X', d['root_pitch']).r('root', 'Y', d['root_roll']).r('root', 'Z', d['root_yaw'])
    p.r('body', 'X', d['body_pitch'])
    p.r('neck', 'X', d['neck_pitch']).r('neck', 'Z', d['neck_yaw'])
    p.r('head', 'X', d['head_pitch']).r('head', 'Z', d['head_yaw']).r('head', 'Y', d['head_roll'])
    p.r('tail', 'X', d['tail_pitch'])
    if abs(d['tail_spread'] - 1) > 1e-4:
        p.s('tail', d['tail_spread'], 1.0, 1.0)
    for s, sf, ss in (('L', -1, 1), ('R', 1, -1)):   # sf: 抬翼符號；ss: 往後掃符號
        g = lambda k: d.get(f'{k}_{s}', 0.0) + d[k]  # noqa: E731
        p.r(f'wing_upper.{s}', 'Z', ss * g('su')).r(f'wing_upper.{s}', 'Y', sf * g('wu')).r(f'wing_upper.{s}', 'X', g('tw'))
        p.r(f'wing_fore.{s}', 'Z', ss * g('sf')).r(f'wing_fore.{s}', 'Y', sf * g('wf'))
        if abs(d['wscale'] - 1) > 1e-4:
            p.s(f'wing_fore.{s}', d['wscale'], d['wscale'], d['wscale'])
        p.r(f'wing_hand.{s}', 'Z', ss * g('sh')).r(f'wing_hand.{s}', 'Y', sf * g('wh')).r(f'wing_hand.{s}', 'X', g('twh'))
        p.r(f'thigh.{s}', 'X', g('thigh')).r(f'thigh.{s}', 'Y', -sf * g('leg_spread'))
        p.r(f'shin.{s}', 'X', g('shin'))
        p.r(f'foot.{s}', 'X', g('foot'))
    return p


# ─────────────────────────────────────────────────────────────
# 動作
# ─────────────────────────────────────────────────────────────
def flap_params(t, amp=30.0, bias=6.0, lag=0.07):
    c = math.cos(2 * math.pi * t)
    return dict(
        wu=bias + amp * c,
        wf=0.55 * amp * math.cos(2 * math.pi * (t - lag)),
        wh=0.7 * amp * math.cos(2 * math.pi * (t - 2 * lag)),
        sh=10 * max(0.0, math.sin(2 * math.pi * t)),          # 上拍時翼尖往後收
        sf=-4 * max(0.0, math.sin(2 * math.pi * t)),
        tw=8 * math.sin(2 * math.pi * t),
        root_z=-0.012 * c,
    )


def a_fly_flap(t):
    d = P(TUCK, flap_params(t))
    d['neck_pitch'] = 3 * math.cos(2 * math.pi * t)
    d['tail_pitch'] = -3 * math.cos(2 * math.pi * t)
    return to_pose(d)


def a_fly_glide(t):
    w = math.sin(2 * math.pi * t)
    d = P(TUCK, wu=7 + 3 * w, wf=-3 - 1.5 * w, wh=5 + 2 * w, root_roll=5 * w, root_z=0.008 * w,
          neck_yaw=-4 * w, tail_spread=1.15, tail_pitch=2 * math.cos(2 * math.pi * t), tw=-2)
    return to_pose(d)


def a_perch(t):
    yaw = K.keys(t, [(0, 0), (0.12, 26), (0.38, 26), (0.5, -22), (0.72, -22), (0.86, 0), (1, 0)])
    tilt = K.keys(t, [(0, 0), (0.15, 8), (0.36, 8), (0.5, 0), (1, 0)])
    flick = K.keys(t, [(0, 0), (0.62, 0), (0.66, -10), (0.70, 4), (0.74, 0), (1, 0)])
    breath = math.sin(2 * math.pi * 3 * t)
    d = P(FOLD, STAND, neck_yaw=yaw * 0.4, head_yaw=yaw * 0.6, head_roll=tilt, tail_pitch=flick,
          body_pitch=1.2 * breath, root_z=0.002 * breath, neck_pitch=-1.5 * breath)
    return to_pose(d)


def a_walk(t):
    s = math.sin(2 * math.pi * t)
    lift_l = max(0.0, math.sin(2 * math.pi * t))
    lift_r = max(0.0, -math.sin(2 * math.pi * t))
    d = P(FOLD, root_roll=-6 * s, root_z=0.006 * abs(math.cos(2 * math.pi * t)) - 0.004,
          root_yaw=4 * s, body_pitch=3,
          neck_pitch=-6 * math.cos(4 * math.pi * t) - 4, head_pitch=6 * math.cos(4 * math.pi * t) + 4)
    d['thigh_L'] = -24 * s - 10 * lift_l
    d['thigh_R'] = 24 * s - 10 * lift_r
    d['shin_L'] = 30 * lift_l
    d['shin_R'] = 30 * lift_r
    d['foot_L'] = 25 * lift_l
    d['foot_R'] = 25 * lift_r
    return to_pose(d)


def a_takeoff(t):
    fold_open = K.smoothstep(0.08, 0.42, t)
    crouch = K.keys(t, [(0, 0), (0.22, 1), (0.34, 0), (1, 0)])
    spring = K.keys(t, [(0, 0), (0.22, 0), (0.36, 1), (0.6, 0.3), (1, 0)])
    d = mix(P(FOLD, STAND), SPREAD, fold_open)
    fl = flap_params(((t - 0.36) / 0.64) * 2.0, amp=38.0) if t > 0.36 else flap_params(0.0, amp=38.0)
    w = K.smoothstep(0.30, 0.45, t)
    for k in ('wu', 'wf', 'wh', 'sh', 'sf', 'tw'):
        d[k] = K.lerp(d[k] + (35 * fold_open if k == 'wu' else 0), fl[k], w)
    tuck = K.smoothstep(0.4, 0.85, t)
    d.update(thigh=K.lerp(-18 * crouch, TUCK['thigh'], tuck), shin=K.lerp(40 * crouch, TUCK['shin'], tuck),
             foot=K.lerp(-30 * crouch, TUCK['foot'], tuck))
    d['root_z'] = -0.035 * crouch + 0.07 * spring + (fl['root_z'] * w if t > 0.36 else 0)
    d['body_pitch'] = 16 * crouch - 18 * spring
    d['neck_pitch'] = -10 * spring + 8 * crouch
    d['tail_spread'] = 1 + 0.2 * w
    return to_pose(d)


def a_land(t):
    # 0–0.55：張翼減速（兩次逆拍）＋抬頭、腳往前伸；0.55–0.75：觸地蹲；0.75–1：收翼 → 站立（＝Perch_Idle 起始）
    flare = K.keys(t, [(0, 0.3), (0.2, 1), (0.55, 1), (0.72, 0.4), (1, 0)])
    back = math.cos(2 * math.pi * min(t / 0.55, 1.0) * 2) if t < 0.55 else 1.0
    fold = K.smoothstep(0.62, 1.0, t)
    legs = K.smoothstep(0.05, 0.4, t)
    dip = K.keys(t, [(0, 0), (0.55, 0), (0.68, 1), (0.85, 0), (1, 0)])
    d = mix(P(SPREAD), FOLD, fold)
    d['wu'] += (1 - fold) * (25 + 18 * back)
    d['wf'] += (1 - fold) * (8 * back)
    d['wh'] += (1 - fold) * (10 * back)
    d['su'] += (1 - fold) * (-14 * flare)
    d['tw'] += (1 - fold) * (-22 * flare)
    d.update(thigh=K.lerp(TUCK['thigh'], -28, legs) * (1 - dip) + 22 * dip,
             shin=K.lerp(TUCK['shin'], -12, legs) * (1 - dip) + 34 * dip,
             foot=K.lerp(TUCK['foot'], -10, legs) * (1 - fold))
    d['thigh'] *= (1 - fold * (1 - dip))
    d['shin'] *= (1 - fold * (1 - dip))
    d['body_pitch'] = -26 * flare * (1 - fold) + 10 * dip
    d['neck_pitch'] = 14 * flare * (1 - fold)
    d['root_z'] = -0.03 * dip
    d['tail_spread'] = 1 + 0.35 * flare * (1 - fold)
    d['tail_pitch'] = 12 * flare * (1 - fold)
    return to_pose(d)


def a_dive(t):
    j = math.sin(2 * math.pi * 2 * t)
    d = P(TUCK, wu=14 + 2 * j, wf=-10, wh=-6 + 2 * j, su=52, sf=-6, sh=26, tw=-8,
          body_pitch=32, neck_pitch=-8, head_pitch=-14, tail_spread=0.8, tail_pitch=-6)
    d['root_z'] = 0.004 * j
    return to_pose(d)


def a_carry(t):
    d = P(TUCK, flap_params(t, amp=34.0, bias=10.0))
    d['root_z'] *= 1.5
    d['neck_pitch'] = 18 + 3 * math.cos(2 * math.pi * t)
    d['head_pitch'] = -20
    d['body_pitch'] = -6
    d['tail_spread'] = 1.15
    return to_pose(d)


def a_dead(t):
    roll = K.keys(t, [(0, 0), (0.25, 20), (0.6, 92), (0.75, 84), (1, 88)])
    hop = K.keys(t, [(0, 0), (0.2, 0.05), (0.55, 0.02), (0.7, 0.06), (1, 0.065)])
    d = mix(P(FOLD, STAND), SPREAD, K.smoothstep(0.05, 0.35, t))
    flail = math.sin(2 * math.pi * 2.5 * t) * (1 - K.smoothstep(0.4, 0.8, t))
    limp = K.smoothstep(0.4, 1, t)               # 最後兩翼攤平在地上（身體已側躺）
    d['wu_L'] = 30 * flail - 72 * limp
    d['wu_R'] = -25 * flail + 82 * limp
    d['su_L'] = 25 * K.smoothstep(0.3, 1, t)
    d['su_R'] = 50 * K.smoothstep(0.3, 1, t)
    d['sf_R'] = -60 * K.smoothstep(0.3, 1, t)
    d['wh_L'] = -25 * K.smoothstep(0.4, 1, t)
    d.update(root_roll=roll, root_z=hop, root_x=-0.11 * K.smoothstep(0.25, 0.7, t),
             body_pitch=-8, neck_pitch=55 * K.smoothstep(0.2, 0.8, t), head_roll=-30 * K.smoothstep(0.3, 0.9, t),
             thigh=-35 * K.smoothstep(0.2, 0.7, t), leg_spread=12 * K.smoothstep(0.2, 0.7, t),
             foot=-20 * K.smoothstep(0.3, 0.8, t), tail_spread=1.2)
    return to_pose(d)


ACTIONS = [
    ('Fly_Flap', 20, a_fly_flap),
    ('Fly_Glide', 60, a_fly_glide),
    ('Land', 36, a_land),
    ('Perch_Idle', 90, a_perch),
    ('Walk', 24, a_walk),
    ('TakeOff', 30, a_takeoff),
    ('Dive', 24, a_dive),
    ('Carry', 24, a_carry),
    ('Dead_Fall', 30, a_dead),
]


def main():
    opts = K.parse_args()
    K.reset_scene()
    arm = K.build_armature('Seagull', BONES)
    mesh = build_mesh(arm)
    K.add_socket('socket_beak', arm, 'head', _u(0, -0.228, 0.236))
    rig = K.Rig(arm)
    for name, n, fn in ACTIONS:
        K.make_action(rig, name, n, fn)
    K.export_glb(os.path.join(opts['out'], 'seagull.glb'))
    if not opts['render']:
        return
    K.setup_preview_scene()
    K.preview_materials([mesh])
    fly_z = 0.32
    entries = [
        ('Perch_Idle', a_perch(0.2), {}),
        ('Walk', a_walk(0.25), {}),
        ('Land', a_land(0.3), {'z': 0.12}),
        ('TakeOff', a_takeoff(0.3), {}),
        ('Dead_Fall', a_dead(1.0), {}),
        ('Fly_Flap', a_fly_flap(0.0), {'z': fly_z}),
        ('Fly_Flap (down)', a_fly_flap(0.5), {'z': fly_z}),
        ('Fly_Glide', a_fly_glide(0.25), {'z': fly_z}),
        ('Dive', a_dive(0.0), {'z': fly_z, 'yaw': 0}),
        ('Carry', a_carry(0.3), {'z': fly_z}),
    ]
    K.lineup(rig, [mesh], entries, os.path.join(opts['screens'], 'blender_seagull_lineup.png'),
             spacing=(0.95, 1.8), cols=5, label_size=0.075, outline=0.0045, label_dy=0.3,
             title='Seagull  (wingspan 1.0u)')
    K.lineup(rig, [mesh], [('', a_perch(0.2), {'yaw': 0}), ('', a_fly_glide(0.25), {'z': 0.25, 'yaw': 0})],
             os.path.join(opts['screens'], 'blender_seagull_hero.png'), spacing=(1.05, 1.0), cols=2,
             res=(1400, 800), elev=26, az=-34, outline=0.004, margin=1.08)


if __name__ == '__main__':
    main()
