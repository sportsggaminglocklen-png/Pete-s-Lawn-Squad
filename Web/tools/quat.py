"""Quaternions as (..., 4) arrays, w first."""
import numpy as np


def mul(a, b):
    aw, ax, ay, az = np.moveaxis(np.asarray(a, float), -1, 0)
    bw, bx, by, bz = np.moveaxis(np.asarray(b, float), -1, 0)
    return np.stack([aw*bw-ax*bx-ay*by-az*bz, aw*bx+ax*bw+ay*bz-az*by, aw*by-ax*bz+ay*bw+az*bx, aw*bz+ax*by-ay*bx+az*bw], -1)


def inv(q):
    return np.asarray(q) * [1, -1, -1, -1]


def norm(q):
    q = np.asarray(q, float)
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def rot(q, v):
    q = np.asarray(q, float)
    u = q[..., 1:]
    t = 2 * np.cross(u, v)
    return v + q[..., :1] * t + np.cross(u, t)


def arc(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    return norm(np.append(1 + a @ b, np.cross(a, b)))


def axis(v, angle):
    v = np.asarray(v, float)
    return np.append(np.cos(angle / 2), np.sin(angle / 2) * v / np.linalg.norm(v))
