"""Builds the three player bodies: anatomy, uniform, helmet, skin weights.

Output: site/data/player_<build>.bin (+ entries in character.json). Units are metres, Y up, facing +Z, feet at Y = 0.
"""
import json, os, sys
import numpy as np
import makehuman as mh

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'site', 'data')

SIDE = ['clav', 'arm', 'fore', 'hand', 'fing', 'tip', 'thumb', 'thigh', 'shin', 'foot', 'toe']
BONES = ['hips', 'spine', 'chest', 'upper', 'neck', 'head'] + [b + 'L' for b in SIDE] + [b + 'R' for b in SIDE]
B = {n: i for i, n in enumerate(BONES)}
PARENT = {'hips': None, 'spine': 'hips', 'chest': 'spine', 'upper': 'chest', 'neck': 'upper', 'head': 'neck'}
for s in 'LR':
    PARENT.update({'clav' + s: 'upper', 'arm' + s: 'clav' + s, 'fore' + s: 'arm' + s, 'hand' + s: 'fore' + s, 'fing' + s: 'hand' + s,
                   'tip' + s: 'fing' + s, 'thumb' + s: 'hand' + s, 'thigh' + s: 'hips', 'shin' + s: 'thigh' + s, 'foot' + s: 'shin' + s, 'toe' + s: 'foot' + s})
JOINT = {'hips': 'root____head', 'spine': 'spine05____head', 'chest': 'spine03____head', 'upper': 'spine01____head', 'neck': 'neck01____head', 'head': 'head____head'}
for s in 'LR':
    JOINT.update({k + s: v % s for k, v in {
        'clav': 'clavicle.%s____head', 'arm': 'upperarm01.%s____head', 'fore': 'lowerarm01.%s____head', 'hand': 'wrist.%s____head',
        'fing': 'finger3-1.%s____head', 'tip': 'finger3-2.%s____head', 'thumb': 'finger1-1.%s____head', 'thigh': 'upperleg01.%s____head',
        'shin': 'lowerleg01.%s____head', 'foot': 'foot.%s____head', 'toe': 'toe2-1.%s____head'}.items()})

# Surface kinds, read by the player shader.
SKIN, JERSEY, PANTS, SOCK, SHOE, GLOVE, HELMET, LINER, MASK, STRAP, EYE, BELT, HEADSKIN = range(13)


def game_bone(name):
    """MakeHuman bone -> game bone."""
    side = name[-1] if name[-2:] in ('.L', '.R') else ''
    stem = name.split('.')[0]
    table = [('root', 'hips'), ('pelvis', 'hips'), ('spine05', 'spine'), ('spine04', 'spine'), ('spine03', 'chest'), ('spine02', 'chest'),
             ('breast', 'chest'), ('spine01', 'upper'), ('neck', 'neck'), ('clavicle', 'clav'), ('shoulder', 'clav'), ('upperarm', 'arm'),
             ('lowerarm', 'fore'), ('wrist', 'hand'), ('metacarpal', 'hand'), ('finger1', 'thumb'), ('upperleg', 'thigh'),
             ('lowerleg', 'shin'), ('foot', 'foot'), ('toe', 'toe')]
    if stem.startswith('finger') and not stem.startswith('finger1'):
        return ('fing' if stem.endswith('-1') else 'tip') + side
    for prefix, bone in table:
        if stem.startswith(prefix):
            return bone + side if bone + side in B else bone
    return 'head'


def weights():
    w = np.zeros((len(mh.POSITIONS), len(BONES)))
    names = [B[game_bone(b['name'])] for b in mh.META['bones']]
    off, bone, val = mh.BASE['wOff'], mh.BASE['wBone'], mh.BASE['wVal']
    for v in range(len(w)):
        for k in range(off[v], off[v + 1]):
            w[v, names[bone[k]]] += val[k]
    s = w.sum(1, keepdims=True)
    return w / np.where(s == 0, 1, s)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def normals(p, tris):
    n = np.zeros_like(p)
    f = np.cross(p[tris[:, 1]] - p[tris[:, 0]], p[tris[:, 2]] - p[tris[:, 0]])
    for k in range(3):
        np.add.at(n, tris[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def split(quads):
    return np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])


class Mesh:
    def __init__(self):
        self.p, self.n, self.uv, self.k, self.w, self.t, self.count = [], [], [], [], [], [], 0

    def add(self, p, tris, uv, kind, w, n=None):
        self.p.append(p); self.t.append(tris + self.count); self.uv.append(uv)
        self.n.append(normals(p, tris) if n is None else n)
        self.k.append(np.full(len(p), kind)); self.w.append(w); self.count += len(p)


def piece(faces, face_uv):
    """Compact a set of quads: returns original vertex ids, local tris and UVs (splitting UV seams)."""
    pairs = np.stack([faces.ravel(), face_uv.ravel()], 1)
    unique, inverse = np.unique(pairs, axis=0, return_inverse=True)
    return unique[:, 0], split(inverse.reshape(-1, 4)), mh.UVS[unique[:, 1]]


def relax(p, faces, ids, steps, keep=None, strength=0.5):
    """Smooth the given vertices over the quad mesh. `keep` in 0..1 holds vertices in place."""
    edges = np.unique(np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 3]], faces[:, [3, 0]]]), 1), axis=0)
    deg = np.bincount(edges.ravel(), minlength=len(p)).astype(float)
    free = np.zeros(len(p)); free[ids] = 1
    if keep is not None:
        free = free * (1 - keep)
    q = p.copy()
    for step in range(steps * 2):  # Taubin: alternate shrink and grow so that volume is kept
        s = np.zeros_like(q)
        np.add.at(s, edges[:, 0], q[edges[:, 1]]); np.add.at(s, edges[:, 1], q[edges[:, 0]])
        delta = s / np.maximum(deg, 1)[:, None] - q
        q += delta * (strength if step % 2 == 0 else -strength * 1.04) * (free * (deg > 0))[:, None]
    return q


def tube(points, radius, sides=8):
    """Closed-ended tube through the points."""
    points = np.asarray(points, float)
    tangent = np.gradient(points, axis=0); tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    up = np.array([0, 1, 0.01]); rings = []
    for c, t in zip(points, tangent):
        a = np.cross(up if abs(t @ up) < .9 else [1, 0, 0], t); a /= np.linalg.norm(a); b = np.cross(t, a)
        ang = np.arange(sides) * 2 * np.pi / sides
        rings.append(c + radius * (np.cos(ang)[:, None] * a + np.sin(ang)[:, None] * b))
    p = np.concatenate(rings); quads = []
    for i in range(len(points) - 1):
        for j in range(sides):
            quads.append([i*sides+j, i*sides+(j+1) % sides, (i+1)*sides+(j+1) % sides, (i+1)*sides+j])
    return p, split(np.array(quads))


def helmet(mesh, head_pos):
    """Hard shell, liner, facemask, chin strap, all rigid to the head. head_pos: skin vertices of the head."""
    w = np.zeros(len(BONES)); w[B['head']] = 1
    rigid = lambda n: np.tile(w, (n, 1))
    top, front, back = head_pos[:, 1].max(), None, None
    skull = head_pos[head_pos[:, 1] > top - .11]
    cx, cz = 0.0, (skull[:, 2].min() + skull[:, 2].max()) / 2
    c = np.array([cx, top - .105, cz - .004])
    rx = np.ptp(skull[:, 0]) / 2 + .040; rz = np.ptp(skull[:, 2]) / 2 + .036; ry = .105 + .028

    cols, rows = 72, 26
    th = np.linspace(-np.pi, np.pi, cols + 1)  # 0 is the front
    a = np.abs(th)
    # Bottom edge below the centre, by angle: brow, then down to the jaw flaps, then the nape.
    edge = np.interp(a, [0, .62, .86, 1.02, 1.25, 1.75, 2.2, np.pi], [.030, .022, -.035, -.142, -.158, -.128, -.112, -.106])
    kernel = np.array([1, 2, 1]) / 4
    edge = np.convolve(np.pad(edge, 1, mode='wrap'), kernel, 'valid')

    def shell(scale, extra):
        p = np.zeros((rows + 1, cols + 1, 3))
        for r in range(rows + 1):
            t = r / rows
            phi_end = np.where(edge > 0, np.arccos(np.clip(edge / ry, -1, 1)), np.pi / 2)
            phi = np.minimum(t * 1.0 * (phi_end + np.where(edge < 0, .95, 0)), 10)
            y = np.where(phi <= np.pi / 2, ry * np.cos(phi), 0)
            s = np.where(phi <= np.pi / 2, np.sin(phi) ** .86, 1.0)
            below = np.clip((phi - np.pi / 2) / .95, 0, 1)
            y = np.where(phi > np.pi / 2, edge * below, y)
            tuck = 1 - .17 * below ** 1.7 * np.where(a > 1.6, 1.0, .55)  # the shell curls in under the ears and nape
            p[r] = np.stack([np.sin(th) * rx * s * tuck, y, np.cos(th) * rz * s * tuck], 1)
        # Slight crown ridge and flared back, as on a modern shell.
        ridge = np.exp(-(p[..., 0] / .030) ** 2) * smoothstep(0, .09, p[..., 1]) * .005
        p[..., 1] += ridge
        d = p / np.maximum(np.linalg.norm(p, axis=2, keepdims=True), 1e-9)
        return c + p * scale + d * extra

    grid = lambda r0, r1, flip: np.array([[r*(cols+1)+k, (r+1)*(cols+1)+k, (r+1)*(cols+1)+k+1, r*(cols+1)+k+1][::-1 if flip else 1] for r in range(r0, r1) for k in range(cols)])
    outer, inner = shell(1, 0), shell(1, -.013)
    uv = np.stack(np.meshgrid(np.linspace(0, 1, cols + 1), np.linspace(0, 1, rows + 1)), -1).reshape(-1, 2)

    def weld(p, tris):
        """Normals averaged over the seam at the back and the pole."""
        n = normals(p, tris).reshape(rows + 1, cols + 1, 3)
        n[:, 0] = n[:, -1] = n[:, 0] + n[:, -1]; n[0] = n[1].mean(0)
        return (n / np.linalg.norm(n, axis=2, keepdims=True)).reshape(-1, 3)
    o, i = outer.reshape(-1, 3), inner.reshape(-1, 3)
    mesh.add(o, split(grid(0, rows, False)), uv, HELMET, rigid(len(o)), weld(o, split(grid(0, rows, False))))
    mesh.add(i, split(grid(0, rows, True)), uv, LINER, rigid(len(i)))
    lip = np.concatenate([outer[-1], (outer[-1] + inner[-1]) / 2 + [0, -.003, 0], inner[-1]]); m = cols + 1
    mesh.add(lip, split(np.array([[r*m+k, (r+1)*m+k, (r+1)*m+k+1, r*m+k+1] for r in range(2) for k in range(cols)])), np.zeros((len(lip), 2)), LINER, rigid(len(lip)))

    # Facemask: bars on a cage that bulges in front of the face.
    def cage(theta, y, out=0.0):
        drop = np.clip((.03 - y) / .19, 0, 1)
        r = 1 + .02 * np.sin(np.pi * drop)
        return c + np.array([np.sin(theta) * (rx + .004 + out) * (1 - .16 * drop) * r, y, np.cos(theta) * (rz + .010 + .030 * np.sqrt(drop) + out) * r - .012 * drop])
    span = np.linspace(-1, 1, 21)
    bars = [[cage(u * 1.02, .030 - .030 * u * u) for u in span], [cage(u * 1.06, -.062 - .018 * u * u) for u in span],
            [cage(u * 1.05, -.104 - .012 * u * u) for u in span], [cage(u * .98, -.146 + .012 * u * u) for u in span]]
    for x in (-1, 1):
        bars.append([cage(x * (.40 - .10 * t), -.060 - .088 * t) for t in np.linspace(0, 1, 6)])
        bars.append([cage(x * (.86 + .06 * np.sin(np.pi * t)), .010 - .155 * t) for t in np.linspace(0, 1, 9)])
    bars.append([cage(0, -.062 - .085 * t) for t in np.linspace(0, 1, 5)])
    for b in bars:
        p, t = tube(b, .0043)
        mesh.add(p, t, np.zeros((len(p), 2)), MASK, rigid(len(p)))

    # Chin cup and straps.
    jaw = head_pos[(np.abs(head_pos[:, 0]) < .02) & (head_pos[:, 1] < c[1] - .06)]
    chin = jaw[np.argmax(jaw[:, 2] - .4 * jaw[:, 1])]
    ang = np.linspace(-1, 1, 9); cup = []
    for v in np.linspace(-1, 1, 5):
        for u in ang:
            cup.append(chin + [u * .034, v * .020 - .004, .010 - .022 * u * u - .012 * v * v])
    quads = np.array([[r*9+k, r*9+k+1, (r+1)*9+k+1, (r+1)*9+k] for r in range(4) for k in range(8)])
    mesh.add(np.array(cup), split(quads), np.zeros((45, 2)), STRAP, rigid(45))
    for x in (-1, 1):
        for y in (-.075, -.125):
            end = c + [x * rx * .97, y, .035]
            start = chin + [x * .030, .004 if y > -.1 else -.008, -.008]
            mid = (start + end) / 2 + [x * .014, -.004, .010]
            p, t = tube([start, mid, end], .0045, 6)
            mesh.add(p, t, np.zeros((len(p), 2)), STRAP, rigid(len(p)))
    return {'center': c.tolist(), 'radii': [rx, ry, rz]}


def build(name, shape, scale):
    pos = mh.morph(shape)
    body = np.arange(len(pos)) < 13380
    feet = pos[body][:, 1].min()
    pos = (pos - [0, feet, 0]) * .1 * scale
    w = weights()
    joints = {b: mh.joint(pos, JOINT[b]) for b in BONES}
    # MakeHuman's root is behind and below the hip joints; centre the pelvis on them instead.
    joints['hips'] = (joints['thighL'] + joints['thighR']) / 2 + [0, .04, 0]

    faces = mh.FACES[(mh.FACES < 13380).all(1)]; fuv = mh.FACE_UVS[(mh.FACES < 13380).all(1)]
    nrm = normals(pos, split(faces))
    dom = w.argmax(1)
    is_bone = lambda *names: np.isin(dom, [B[n] for n in names])

    def along(a, b):
        d = joints[b] - joints[a]
        return ((pos - joints[a]) @ d) / (d @ d)
    arm = np.where(pos[:, 0] > 0, along('armL', 'foreL'), along('armR', 'foreR'))
    shin = np.where(pos[:, 0] > 0, along('shinL', 'footL'), along('shinR', 'footR'))
    fore = np.where(pos[:, 0] > 0, along('foreL', 'handL'), along('foreR', 'handR'))
    limb = is_bone('armL', 'armR', 'foreL', 'foreR', 'handL', 'handR', 'fingL', 'fingR', 'tipL', 'tipR', 'thumbL', 'thumbR')
    leg = is_bone('thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR')
    waist = joints['hips'][1] + .105
    neck_y = joints['neck'][1]

    kind = np.full(len(pos), -1)
    kind[body] = SKIN
    kind[is_bone('head') & body] = HEADSKIN
    kind[is_bone('neck') & body] = HEADSKIN
    torso = body & ~limb & ~leg & ~is_bone('head', 'neck')
    kind[torso & (pos[:, 1] > waist)] = JERSEY
    kind[torso & (pos[:, 1] <= waist)] = PANTS
    kind[body & limb & (arm < .66)] = JERSEY
    kind[body & leg & (shin < .13)] = PANTS
    kind[body & leg & (shin >= .13)] = SOCK
    kind[body & is_bone('footL', 'footR', 'toeL', 'toeR')] = SHOE
    kind[body & leg & (shin > .90)] = SHOE
    kind[body & limb & (fore > .90)] = GLOVE

    # A face belongs to the garment its vertices reach into; skin fills what is left.
    def faces_of(k, need):
        return (kind[faces] == k).sum(1) >= need

    cloth = pos.copy()
    # Shoulder pads: a broad arch from the neck over the deltoids, with chest and back plates.
    sh = {s: joints['arm' + s] for s in 'LR'}
    top = sh['L'][1]
    ax = np.abs(pos[:, 0])
    jersey = kind == JERSEY
    height = smoothstep(top - .24, top - .02, pos[:, 1])
    cap = height * smoothstep(.05, .15, ax)
    loose = np.exp(-((pos[:, 1] - waist - .09) / .11) ** 2)  # the shirt hangs straight from the pads to the belt
    cloth += nrm * (.012 + .020 * loose + .022 * height * (np.abs(nrm[:, 2]) > .35))[:, None] * jersey[:, None]
    cloth[:, 1] += jersey * cap * .026 * smoothstep(-.3, .5, nrm[:, 1])
    out = jersey * cap * smoothstep(-.4, .6, np.abs(nrm[:, 0])) * smoothstep(top - .16, top + .01, pos[:, 1])
    cloth[:, 0] += np.sign(pos[:, 0]) * out * .020
    cloth[:, 2] += jersey * cap * np.sign(nrm[:, 2]) * .020 * smoothstep(.1, .7, np.abs(nrm[:, 2]))
    # Sleeves hang a little looser than the arm.
    sleeve = jersey & limb
    cloth += nrm * (sleeve * smoothstep(.2, .66, arm) * .008)[:, None]
    jf = faces[faces_of(JERSEY, 1)]
    ring = np.unique(jf)
    cloth = relax(cloth, jf, ring, 60, strength=.6)
    cloth[jersey] += (nrm * .004)[jersey]

    # Straight hems: slide the ragged mesh border onto one line around the limb.
    def hem(surface, quads, t, a, b, level, where):
        e = np.sort(np.concatenate([quads[:, [0, 1]], quads[:, [1, 2]], quads[:, [2, 3]], quads[:, [3, 0]]]), 1)
        u, n = np.unique(e, axis=0, return_counts=True)
        border = np.zeros(len(surface), bool); border[np.unique(u[n == 1])] = True
        for s in 'LR':
            v = border & where & ((pos[:, 0] > 0) == (s == 'L'))
            d = joints[b + s] - joints[a + s]
            now = ((surface[v] - joints[a + s]) @ d) / (d @ d)
            surface[v] += (level - now)[:, None] * d
    hem(cloth, jf, arm, 'arm', 'fore', .72, limb)

    pants = kind == PANTS
    pad = np.zeros(len(pos))
    for s in 'LR':
        t = joints['thigh' + s] * .52 + joints['shin' + s] * .48 + [0, 0, .06]
        pad += .011 * np.exp(-(((pos - t) / [.055, .085, .06]) ** 2).sum(1))
        k = joints['shin' + s] + [0, -.005, .05]
        pad += .010 * np.exp(-(((pos - k) / [.045, .050, .05]) ** 2).sum(1))
    lower = pos + nrm * (.007 + pad)[:, None]
    pf = faces[faces_of(PANTS, 1)]
    lower = relax(lower, pf, np.unique(pf), 16, strength=.6)
    lower += nrm * .003
    hem(lower, pf, shin, 'shin', 'foot', .17, leg & (shin > .02))

    sock = pos + nrm * .0035
    shoe = pos + nrm * .008
    sf = faces[faces_of(SHOE, 1)]
    shoe = relax(shoe, sf, np.unique(sf), 26, strength=.6)
    # Toe box: fill between the toes by pulling the front of the foot onto one smooth last.
    for s in 'LR':
        side = (np.sign(pos[:, 0]) == (1 if s == 'L' else -1)) & (kind == SHOE)
        ball = joints['toe' + s]
        toes = side & (pos[:, 2] > ball[2] - .01)
        if toes.any():
            q = shoe[toes]; mid = q.mean(0)
            half = np.array([np.ptp(q[:, 0]) / 2 + .004, .030, q[:, 2].max() + .006 - (ball[2] - .02)])
            o = np.array([mid[0], .028, ball[2] - .02]); d = (q - o) / half
            r = np.linalg.norm(d, axis=1, keepdims=True)
            blend = smoothstep(ball[2] - .01, ball[2] + .025, pos[toes][:, 2])[:, None] * .85
            shoe[toes] = q * (1 - blend) + (o + d / np.maximum(r, .35) * half) * blend
    shoe[:, 1] = np.where(kind == SHOE, np.maximum(shoe[:, 1], -.004), shoe[:, 1])
    glove = pos + nrm * .0022

    # Pads ride on the chest instead of folding with the arm.
    jw = w.copy()
    k = (cap * smoothstep(-.1, .45, 1 - arm.clip(0, 1) * 1.7) * .62 * jersey)[:, None]
    chest = np.zeros(len(BONES)); chest[B['upper']] = 1
    jw = jw * (1 - k) + chest * k

    mesh = Mesh()
    base = {JERSEY: (cloth, jw), PANTS: (lower, w), SOCK: (sock, w), SHOE: (shoe, w), GLOVE: (glove, w)}
    for kk, (surface, ww) in base.items():
        sel = faces_of(kk, 1 if kk in (JERSEY, PANTS, SHOE) else 2)
        ids, tris, uv = piece(faces[sel], fuv[sel])
        n = normals(surface, split(faces[sel]))[ids]
        mesh.add(surface[ids], tris, uv, kk, ww[ids], n)
    # Belt: a band just outside the waistband of the pants.
    belt = waist - .022
    around = lower[(kind == PANTS) & ~leg]
    around = around[np.abs(around[:, 1] - belt) < .03]
    cz = (around[:, 2].min() + around[:, 2].max()) / 2
    ang = np.arctan2(around[:, 0], around[:, 2] - cz); rad = np.hypot(around[:, 0], around[:, 2] - cz)
    steps = np.linspace(-np.pi, np.pi, 41)
    reach = np.array([rad[np.abs((ang - a + np.pi) % (2 * np.pi) - np.pi) < .22].max(initial=.1) for a in steps])
    reach[-1] = reach[0]
    band = []
    for dy, dr in ((-.022, -.004), (-.020, .005), (.020, .005), (.022, -.004)):
        band.append(np.stack([np.sin(steps) * (reach + dr), np.full(41, belt + dy), cz + np.cos(steps) * (reach + dr)], 1))
    quads = np.array([[i*41+j, i*41+j+1, (i+1)*41+j+1, (i+1)*41+j] for i in range(3) for j in range(40)])
    bw = np.zeros((164, len(BONES))); bw[:, B['hips']] = .55; bw[:, B['spine']] = .45
    mesh.add(np.concatenate(band), split(quads), np.zeros((164, 2)), BELT, bw)
    # Skin just under a garment edge is kept so no gap opens when a limb bends.
    bare = (kind[faces] == SKIN).any(1)
    ids, tris, uv = piece(faces[bare], fuv[bare]); mesh.add(pos[ids], tris, uv, SKIN, w[ids], nrm[ids])
    headf = (kind[faces] == HEADSKIN).any(1)
    # Under the shell only the face, jaw and neck can be seen.
    hid = headf.copy()
    top_head = pos[kind == HEADSKIN][:, 1].max()
    centre = pos[faces].mean(1)
    head_vertices = pos[is_bone('head') & body]
    ids, tris, uv = piece(faces[hid], fuv[hid]); mesh.add(pos[ids], tris, uv, HEADSKIN, w[ids], nrm[ids])
    head_range = [mesh.count]

    # Eyes, from the body's own eye helpers.
    em, ea = mh.load('proxies/eyes_low-poly.pack')
    refs, ew, eo = ea['refs'].reshape(-1, 3), ea['weights'].reshape(-1, 3), ea['offsets'].reshape(-1, 3)
    sizes = np.array([abs(pos[int(i0), k] - pos[int(i1), k]) / d for k, (i0, i1, d) in enumerate(em['scale'])]) if em.get('scale') else 1
    ep = (pos[refs] * ew[..., None]).sum(1) + eo * sizes
    ef, eu = ea['faceVerts'].reshape(-1, 4).astype(int), ea['faceUVs'].reshape(-1, 4).astype(int)
    pairs, inverse = np.unique(np.stack([ef.ravel(), eu.ravel()], 1), axis=0, return_inverse=True)
    rigid = np.zeros((len(pairs), len(BONES))); rigid[:, B['head']] = 1
    mesh.add(ep[pairs[:, 0]], split(inverse.reshape(-1, 4)), ea['uvs'].reshape(-1, 2)[pairs[:, 1]], EYE, rigid)
    helmet_start = sum(len(t) for t in mesh.t) * 3
    info = helmet(mesh, head_vertices)

    p, n, uv, kinds = map(np.concatenate, (mesh.p, mesh.n, mesh.uv, mesh.k))
    ww, tris = np.concatenate(mesh.w), np.concatenate(mesh.t)
    order = np.argsort(-ww, 1)[:, :4]
    top4 = np.take_along_axis(ww, order, 1); top4 /= top4.sum(1, keepdims=True)
    q = np.round(top4 * 255).astype(int); q[:, 0] += 255 - q.sum(1)

    blobs = [p.astype('<f4').tobytes(), np.round(n * 32767).clip(-32767, 32767).astype('<i2').tobytes(), uv.astype('<f4').tobytes(),
             order.astype('u1').tobytes(), q.astype('u1').tobytes(), kinds.astype('u1').tobytes(), b'\0' * (-len(kinds) % 4), tris.astype('<u4').tobytes()]
    # int16 normals leave the stream 2-byte aligned: pad to 4.
    blobs[1] += b'\0' * (-len(blobs[1]) % 4)
    with open(os.path.join(OUT, f'player_{name}.bin'), 'wb') as f:
        f.write(b''.join(blobs))
    print(name, 'verts', len(p), 'tris', len(tris), 'height %.2f' % p[kinds == HEADSKIN][:, 1].max(), 'shoulders %.2f' % np.ptp(p[kinds == JERSEY][:, 0]))
    return {'verts': len(p), 'tris': len(tris), 'helmetStart': helmet_start, 'helmet': info, 'height': float(p[kinds == HEADSKIN][:, 1].max()),
            'joints': [joints[b].round(5).tolist() for b in BONES], 'waist': waist, 'shoulder': float(top),
            'knee': float(joints['shinL'][1]), 'ankle': float(joints['footL'][1]), 'elbowX': float(joints['foreL'][0])}


ATHLETE = {'macrodetails/caucasian-male-young': .5, 'macrodetails/african-male-young': .5}
U = 'macrodetails/universal-male-young-'
PR = 'macrodetails/proportions/male-young-'
BUILDS = {
    # Receivers, backs, corners, safeties.
    'skill': ({**ATHLETE, U + 'maxmuscle-averageweight': .55, U + 'averagemuscle-averageweight': .45, PR + 'maxmuscle-averageweight-idealproportions': .5}, 1.0),
    # Quarterback, linebackers, tight ends.
    'power': ({**ATHLETE, U + 'maxmuscle-averageweight': .9, U + 'maxmuscle-maxweight': .1, PR + 'maxmuscle-averageweight-idealproportions': .55}, 1.0),
    # Linemen.
    'line': ({**ATHLETE, U + 'maxmuscle-maxweight': .8, U + 'averagemuscle-maxweight': .2, PR + 'maxmuscle-maxweight-idealproportions': .3}, 1.0),
}
HEIGHTS = {'skill': 1.84, 'power': 1.90, 'line': 1.94}

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    out = {'bones': BONES, 'parents': [B[PARENT[b]] if PARENT[b] else -1 for b in BONES], 'builds': {}}
    for name, (shape, _) in BUILDS.items():
        p = mh.morph(shape)[:13380]
        out['builds'][name] = build(name, shape, HEIGHTS[name] / (np.ptp(p[:, 1]) * .1))
    json.dump(out, open(os.path.join(OUT, 'character.json'), 'w'))
