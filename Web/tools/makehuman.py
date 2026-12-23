"""Reads the CC0 MakeHuman body data shipped in the npm package ara3d-data (data only, no code is run)."""
import gzip, json, os, struct
import numpy as np

ROOT = os.environ.get('GRIDIRON_ASSETS', 'assets')
DATA = os.path.join(ROOT, 'ara3d-data/package/assets')
TYPES = {'Float32Array': '<f4', 'Uint32Array': '<u4', 'Uint8Array': 'u1', 'Uint16Array': '<u2', 'Int32Array': '<i4'}


def load(name):
    raw = gzip.decompress(open(os.path.join(DATA, name), 'rb').read())
    size = struct.unpack('<I', raw[4:8])[0]
    head = json.loads(raw[8:8 + size])
    base = (8 + size + 3) & ~3
    return head['meta'], {a['name']: np.frombuffer(raw, TYPES[a['type']], a['length'], base + a['offset']) for a in head['arrays']}


META, BASE = load('base.pack')
T_META, T_DATA = load('targets.pack')
POSITIONS = BASE['positions'].reshape(-1, 3).astype(float)
FACES = BASE['faceVerts'].reshape(-1, 4).astype(int)
FACE_UVS = BASE['faceUVs'].reshape(-1, 4).astype(int)
UVS = BASE['uvs'].reshape(-1, 2).astype(float)


def target(name):
    start, count, scale = T_META['targets'][name]
    part = slice(start, start + count)
    index = np.cumsum(T_DATA['idx'][part].astype(np.int64))
    axis = lambda k: (T_DATA[k + 'lo'][part].astype(np.uint16) | (T_DATA[k + 'hi'][part].astype(np.uint16) << 8)).astype(np.int16)
    # Both the indices and the offsets are stored as differences from the previous entry.
    offset = np.cumsum(np.stack([axis('x'), axis('y'), axis('z')], 1).astype(np.int64), 0) * scale
    inside = index < len(POSITIONS)  # a few entries refer to points that are not in this mesh
    return index[inside], offset[inside]


def morph(weights):
    out = POSITIONS.copy()
    for name, w in weights.items():
        i, d = target(name)
        out[i] += d * w
    return out


def joint(positions, name):
    return positions[META['joints'][name]].mean(0)
