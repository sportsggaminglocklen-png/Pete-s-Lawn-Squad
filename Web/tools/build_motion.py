"""Moves Carnegie Mellon motion capture onto the player skeleton.

Source: the DeepMind-processed CMU set (cmu_2020_dfe3e9e0.h5), 33.3 Hz. CMU allows free use and modification.
Output: site/data/motion.bin, int16 quaternions per bone plus hip height/travel, and motion.json.
"""
import json, os, re, sys
import xml.etree.ElementTree as ET
import h5py
import numpy as np
import quat as Q
from build_character import BONES, B, OUT

ROOT = os.environ.get('GRIDIRON_ASSETS', 'assets')
XML = os.path.join(ROOT, 'dmc/dm_control/locomotion/walkers/assets/humanoid_CMU_V2020.xml')
SOURCE = {'hips': 'root', 'spine': 'lowerback', 'chest': 'upperback', 'upper': 'thorax', 'neck': 'lowerneck', 'head': 'head'}
for s, c in (('L', 'l'), ('R', 'r')):
    SOURCE.update({'clav' + s: c + 'clavicle', 'arm' + s: c + 'humerus', 'fore' + s: c + 'radius', 'hand' + s: c + 'hand',
                   'thigh' + s: c + 'femur', 'shin' + s: c + 'tibia', 'foot' + s: c + 'foot', 'toe' + s: c + 'toes'})
CHILD = {'arm': 'fore', 'fore': 'hand', 'thigh': 'shin', 'shin': 'foot'}


def rest():
    names, parent, pos, rot = [], [], [], []

    def walk(node, up):
        i = len(names); names.append(node.get('name')); parent.append(up)
        p = np.array([float(x) for x in node.get('pos', '0 0 0').split()]); q = Q.norm([float(x) for x in node.get('quat', '1 0 0 0').split()])
        if up < 0 or node.get('name') == 'root':
            p, q = np.zeros(3), np.array([1., 0, 0, 0])
        pos.append(pos[up] + Q.rot(rot[up], p) if up >= 0 else p); rot.append(Q.mul(rot[up], q) if up >= 0 else q)
        for child in node.findall('body'):
            walk(child, i)
    walk(ET.parse(XML).getroot().find('.//body[@name="root"]'), -1)
    return names, np.array(pos), np.array(rot)


NAMES, REST_P, REST_Q = rest()
# MuJoCo is Z up; the players are Y up. This turns world Z into Y.
UP = Q.axis([1, 0, 0], -np.pi / 2)


def correction(joints):
    """Per bone: takes the player's rest orientation to the capture skeleton's rest orientation."""
    out = {}
    for bone in BONES:
        stem, side = bone[:-1], bone[-1]
        align = np.array([1., 0, 0, 0])
        if side in 'LR' and stem in CHILD:
            mine = joints[B[CHILD[stem] + side]] - joints[B[bone]]
            c = NAMES.index(SOURCE[bone]); k = NAMES.index(SOURCE[CHILD[stem] + side] if CHILD[stem] != 'hand' else SOURCE['fore' + side].replace('radius', 'wrist'))
            align = Q.arc(mine, REST_P[k] - REST_P[c])
        out[bone] = align
    for s in 'LR':
        out['hand' + s] = out['fore' + s]
    return out


def row(name):
    """Row of a body in the capture file, which leaves out the root and adds a point on the head."""
    i = NAMES.index(name)
    return max(i - 1, 0) if i <= NAMES.index('head') else i


def retarget(h5, clip, joints, start=0, end=None):
    w = h5['CMU_' + clip]['walkers/walker_0']
    n = w['position'].shape[1]
    q = w['body_quaternions'][:].reshape(31, 4, n).transpose(2, 0, 1)
    p = Q.rot(UP, w['position'][:].T)
    part = slice(int(start / .03), int(end / .03) + 1 if end else None)
    q, p = q[part], p[part]
    fix = correction(joints)
    world = np.zeros((len(q), len(BONES), 4)); world[..., 0] = 1
    for bone in BONES:
        if bone in SOURCE:
            i = NAMES.index(SOURCE[bone])
            world[:, B[bone]] = Q.mul(Q.mul(Q.mul(UP, q[:, row(SOURCE[bone])]), Q.inv(REST_Q[i])), fix[bone])
    for s in 'LR':  # relaxed fingers follow the hand
        for f in ('fing', 'tip', 'thumb'):
            world[:, B[f + s]] = world[:, B['hand' + s]]
    return world, p


def heading(world):
    f = Q.rot(world[:, 0], np.array([0, 0, 1.]))
    return np.arctan2(f[:, 0], f[:, 2])


def fk(world, joints):
    """Joint positions relative to the hips."""
    p = np.zeros((len(world), len(BONES), 3))
    for b in range(1, len(BONES)):
        up = PARENTS[b]
        p[:, b] = p[:, up] + Q.rot(world[:, up], joints[b] - joints[up])
    return p


def nlerp(a, b, t):
    b = np.where((a * b).sum(-1, keepdims=True) < 0, -b, b)
    return Q.norm(a * (1 - t) + b * t)


def sample(world, hips, at):
    i = np.clip(np.floor(at).astype(int), 0, len(world) - 2); f = (at - i)[:, None]
    return nlerp(world[i], world[i + 1], f[..., None]), hips[i] * (1 - f) + hips[i + 1] * f


def upright(world, hips, turn=True):
    """Face +Z for the whole clip, or just at its first frame."""
    h = np.unwrap(heading(world))
    h = np.convolve(np.pad(h, 8, mode='edge'), np.ones(17) / 17, 'valid') if turn else np.full(len(h), h[0])
    y = np.stack([np.cos(h / 2), 0 * h, -np.sin(h / 2), 0 * h], 1)
    return Q.mul(y[:, None], world), hips


def cycle(world, hips, joints, frames=32):
    """One full stride (two steps), starting with the left foot furthest forward, made seamless."""
    p = fk(world, joints)
    feet = p[:, [B['footL'], B['footR'], B['handL'], B['handR'], B['shinL'], B['shinR']]].reshape(len(p), -1)
    speed = np.linalg.norm(np.gradient(hips[:, [0, 2]], axis=0), axis=1).mean() / .03
    move = np.gradient(feet, axis=0) / .03
    best = None
    for a in range(0, len(p) - 14):
        for b in range(a + 14, min(a + 44, len(p))):
            cost = np.linalg.norm(feet[a] - feet[b]) + .02 * np.linalg.norm(move[a] - move[b])
            # Half way round, the feet must have swapped: rules out matching a standing pose with itself.
            m = (a + b) // 2
            cost += .5 * abs((feet[a][2] - feet[a][5]) + (feet[m][2] - feet[m][5]))
            if best is None or cost < best[0]:
                best = (cost, a, b)
    cost, a, b = best
    q, h = sample(world, hips, np.linspace(a, b, frames + 1))
    t = np.linspace(0, 1, frames + 1)
    # Spread the mismatch between the ends over the whole loop.
    err = Q.mul(q[0], Q.inv(q[-1])); one = np.zeros_like(err); one[..., 0] = 1
    q = np.stack([Q.mul(nlerp(one, err, t[i]), q[i]) for i in range(frames + 1)])
    y = h[:, 1] + (h[0, 1] - h[-1, 1]) * t
    q, y = q[:-1], y[:-1]
    f = fk(q, joints); lead = np.argmax(f[:, B['footL'], 2] - f[:, B['footR'], 2])
    return np.roll(q, -lead, 0), np.roll(y, -lead), {'seconds': (b - a) * .03, 'speed': speed, 'loop': True}, cost


PARENTS = []
CYCLES = {'walk': '016_15', 'jog': '016_35', 'run': '035_20', 'sprint': '127_08'}
SHOTS = {  # name: clip, start, end, keep turning
    'idle': ('143_42', 0, 1.0, False), 'ready': ('127_31', 1.75, 2.7, True), 'point': ('127_38', .39, .51, True),
    'tumble': ('128_09', .62, 1.32, False), 'flip': ('128_10', .55, 1.55, False), 'getup': ('139_16', .3, 3.6, True),
    'leap': ('127_21', .25, 1.25, True), 'jumpcatch': ('124_05', 2.55, 4.1, True), 'hop': ('143_05', 1.0, 2.1, True)}


def main():
    info = json.load(open(os.path.join(OUT, 'character.json'))); PARENTS[:] = info['parents']
    joints = np.array(info['builds']['power']['joints'])
    h5 = h5py.File(os.path.join(ROOT, 'cmu.h5'), 'r')
    clips, quats, heights, at = {}, [], [], 0
    ankle = joints[B['footL']][1]

    def put(name, q, y, extra):
        nonlocal at
        f = fk(q, joints); low = np.minimum(f[:, B['footL'], 1], f[:, B['footR'], 1])
        # Set the clip on the turf using its own lowest foot.
        y = y * (joints[0][1] / 1.06)
        y = y - (y + low).min() + ankle * .92
        local = q.copy()
        for b in range(1, len(BONES)):
            local[:, b] = Q.mul(Q.inv(q[:, PARENTS[b]]), q[:, b])
        clips[name] = {'start': at, 'frames': len(q), **extra}; at += len(q)
        quats.append(local); heights.append(y / joints[0][1])
    for name, clip in CYCLES.items():
        q, p = retarget(h5, clip, joints); q, p = upright(q, p)
        q, y, extra, cost = cycle(q, p, joints); put(name, q, y, extra)
        print(name, clip, {k: round(v, 2) for k, v in extra.items()}, 'seam %.3f' % cost)
    for name, (clip, a, b, turn) in SHOTS.items():
        q, p = retarget(h5, clip, joints, a, b); q, p = upright(q, p, turn)
        put(name, q, p[:, 1], {'seconds': (len(q) - 1) * .03})
        print(name, clip, len(q), 'hips %.2f..%.2f' % (heights[-1].min(), heights[-1].max()))
    with open(os.path.join(OUT, 'motion.bin'), 'wb') as f:
        f.write(np.concatenate(heights).astype('<f4').tobytes()); f.write(np.round(np.concatenate(quats)[..., [1, 2, 3, 0]] * 32767).astype('<i2').tobytes())
    json.dump({'frames': at, 'clips': clips}, open(os.path.join(OUT, 'motion.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
