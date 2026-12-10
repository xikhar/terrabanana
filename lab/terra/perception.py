"""Decoders for Nano Banana 3 dense-perception maps.

Depth follows Google's cookbook (Promptable_visual_perception.ipynb): depth is encoded as a position
w in [0,1] along the RGB-cube path black -> red -> yellow -> green -> cyan -> blue -> magenta -> white
(7 unit edges), and metres = 10 * ((1 - w) ** -0.5 - 1)   (inverse Barron power transform, scale=0.3,
p=-3). So red = 0.80 m, yellow = 1.83 m, green = 3.23 m, cyan = 5.28 m, blue = 8.71 m, white = infinity.
The cookbook rounds the path's corners; this port uses the plain polyline, which differs by well under
a colour step away from the corners.

Normals: on fal's `dense-perception` endpoint, R grows toward image-right, G toward up, B toward the
viewer (verified on a sphere: corr(R, x) = +0.95). Google's own example prompt uses the opposite X
(R = (1 - nx) / 2), so the X sign depends on the prompt that produced the map.
"""
from __future__ import annotations

import numpy as np

_CTRL = np.array([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1], [1, 1, 1]], dtype=np.float32)


def depth_w_from_rgb(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Project RGB (H, W, 3 uint8) onto the 7-edge colour path. Returns (w in [0,1], distance to path)."""
    px = rgb.reshape(-1, 3).astype(np.float32) / 255.0
    best_d = np.full(len(px), np.inf, dtype=np.float32)
    best_w = np.zeros(len(px), dtype=np.float32)
    for k in range(7):
        a, d = _CTRL[k], _CTRL[k + 1] - _CTRL[k]
        t = np.clip((px - a) @ d, 0.0, 1.0)
        dist = np.linalg.norm(px - (a + t[:, None] * d), axis=1)
        m = dist < best_d
        best_d[m] = dist[m]
        best_w[m] = (k + t[m]) / 7.0
    return best_w.reshape(rgb.shape[:2]), best_d.reshape(rgb.shape[:2])


def depth_metres_from_rgb(rgb: np.ndarray, depth_scale: float = 1.0, clip_m: float = 60.0) -> tuple[np.ndarray, np.ndarray]:
    """Metric depth in metres and a validity mask (pixel colour lies close to the colour path)."""
    w, dist = depth_w_from_rgb(rgb)
    z = 10.0 * ((1.0 - np.clip(w, 0.0, 1.0 - 1e-6)) ** -0.5 - 1.0) * depth_scale
    return np.clip(z, 0.0, clip_m).astype(np.float32), dist < 0.12


def normals_from_rgb(rgb: np.ndarray, x_red_is_right: bool = True) -> np.ndarray:
    """Unit normals (x right, y up, z toward viewer)."""
    v = rgb.astype(np.float32) / 127.5 - 1.0
    v /= np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
    if not x_red_is_right:
        v = v * np.array([-1.0, 1.0, 1.0], dtype=np.float32)
    return v


def depth_metres_from_rgb_dimmed(rgb: np.ndarray, depth_scale: float = 1.0, clip_m: float = 60.0) -> tuple[np.ndarray, np.ndarray]:
    """Same decode, tolerant of the documented "drift from the colour legend": a part layer is often drawn
    in a darker shade of the path colour (e.g. (130,190,0) for a yellow-green). Brightness is normalised
    first, so only the hue selects the position on the path. Valid = clearly coloured (not the white
    background, not gray)."""
    c = rgb.astype(np.float32)
    mx, mn = c.max(axis=-1), c.min(axis=-1)
    coloured = (mx - mn) > 30.0
    # strip both shade (darker) and tint (paler): keep only the hue, at full saturation and brightness
    norm = (c - mn[..., None]) * (255.0 / np.maximum(mx - mn, 1.0))[..., None]
    z, ok = depth_metres_from_rgb(np.clip(norm, 0, 255).astype(np.uint8), depth_scale, clip_m)
    return z, ok & coloured
