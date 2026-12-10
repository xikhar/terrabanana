"""Fuse a smooth elevation (from a depth map) with fine relief integrated from a normal map.

A depth map of a top-down view gives the large landform reliably but little small-scale relief; a normal map
of the same view carries the small-scale relief (gullies, ridgelines) but integrating it drifts at large
scale. So: low frequencies from depth, high frequencies from the integrated normals, with the normals' sign
convention and amplitude calibrated against the depth map in the band where both are informative.
"""
from __future__ import annotations

import numpy as np
from scipy import ndimage


def frankot_chellappa(p: np.ndarray, q: np.ndarray) -> np.ndarray:
    """Least-squares surface z with dz/dx = p, dz/dy = q (y = image row, downward). Periodic FFT solve."""
    h, w = p.shape
    wx = np.fft.fftfreq(w) * 2 * np.pi
    wy = np.fft.fftfreq(h) * 2 * np.pi
    u, v = np.meshgrid(wx, wy)
    denom = u * u + v * v
    denom[0, 0] = 1.0
    Z = (-1j * u * np.fft.fft2(p) - 1j * v * np.fft.fft2(q)) / denom
    Z[0, 0] = 0.0
    return np.real(np.fft.ifft2(Z)).astype(np.float32)


def _mirror(a: np.ndarray) -> np.ndarray:
    """Even extension so the periodic solve does not wrap one edge of the map onto the other."""
    return np.block([[a, a[:, ::-1]], [a[::-1, :], a[::-1, ::-1]]])


def fuse(h_depth: np.ndarray, normals_rgb: np.ndarray, sigma_px: float = 24.0, max_slope: float = 4.0) -> tuple[np.ndarray, dict]:
    n = h_depth.shape[0]
    v = normals_rgb.astype(np.float32) / 127.5 - 1.0
    v /= np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
    nz = np.clip(v[..., 2], 0.2, 1.0)
    gx_n, gy_n = v[..., 0] / nz, v[..., 1] / nz            # raw x/y tilt, sign convention not assumed
    # Calibrate the sign of each axis against the depth-derived elevation (smoothed so both see the same scale).
    hs = ndimage.gaussian_filter(h_depth, 6.0)
    dhy, dhx = np.gradient(hs)                              # rows increase downward
    sx_c = float(np.corrcoef(ndimage.gaussian_filter(gx_n, 6.0).ravel()[::17], dhx.ravel()[::17])[0, 1])
    sy_c = float(np.corrcoef(ndimage.gaussian_filter(gy_n, 6.0).ravel()[::17], dhy.ravel()[::17])[0, 1])
    p = np.clip(np.sign(sx_c) * gx_n, -max_slope, max_slope)
    q = np.clip(np.sign(sy_c) * gy_n, -max_slope, max_slope)
    # mirror-extend with the matching odd/even symmetry of a gradient field
    P = np.block([[p, -p[:, ::-1]], [p[::-1, :], -p[::-1, ::-1]]])
    Q = np.block([[q, q[:, ::-1]], [-q[::-1, :], -q[::-1, ::-1]]])
    z = frankot_chellappa(P, Q)[:n, :n]
    # amplitude: regress in a mid band both sources resolve
    def band(a, s0, s1):
        return ndimage.gaussian_filter(a, s0) - ndimage.gaussian_filter(a, s1)
    bz, bh = band(z, sigma_px, 4 * sigma_px), band(h_depth, sigma_px, 4 * sigma_px)
    s = float((bz * bh).sum() / max(1e-12, (bz * bz).sum()))
    r = float(np.corrcoef(bz.ravel()[::13], bh.ravel()[::13])[0, 1])
    hp = z - ndimage.gaussian_filter(z, sigma_px)
    lp = ndimage.gaussian_filter(h_depth, sigma_px)
    out = lp + s * hp
    info = {"normalSignX": int(np.sign(sx_c)), "normalSignY": int(np.sign(sy_c)), "signCorrX": round(sx_c, 3), "signCorrY": round(sy_c, 3),
            "midBandCorr": round(r, 3), "detailScale": round(s, 6), "crossoverSigmaPx": sigma_px,
            "detailStdOverReliefPct": round(float((s * hp).std() / max(1e-9, h_depth.max() - h_depth.min()) * 100), 2)}
    return out.astype(np.float32), info


def normal_gradients(normals_rgb: np.ndarray, ref: np.ndarray, max_slope: float = 4.0) -> tuple[np.ndarray, np.ndarray, dict]:
    """(dz/dx, dz/drow) from a normal map, each axis's sign calibrated against a reference elevation."""
    v = normals_rgb.astype(np.float32) / 127.5 - 1.0
    v /= np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
    nz = np.clip(v[..., 2], 0.2, 1.0)
    gx, gy = v[..., 0] / nz, v[..., 1] / nz
    rs = ndimage.gaussian_filter(ref, 6.0)
    ry, rx = np.gradient(rs)
    cx = float(np.corrcoef(ndimage.gaussian_filter(gx, 6.0).ravel()[::17], rx.ravel()[::17])[0, 1])
    cy = float(np.corrcoef(ndimage.gaussian_filter(gy, 6.0).ravel()[::17], ry.ravel()[::17])[0, 1])
    return (np.clip(np.sign(cx) * gx, -max_slope, max_slope), np.clip(np.sign(cy) * gy, -max_slope, max_slope),
            {"normalSignX": int(np.sign(cx)), "normalSignY": int(np.sign(cy)), "signCorrX": round(cx, 3), "signCorrY": round(cy, 3)})


def calibrate_transfer(u: np.ndarray, p: np.ndarray, q: np.ndarray, bins: int = 48, sigma: float = 10.0) -> tuple[np.ndarray, dict]:
    """The depth map orders the terrain correctly but its values are on an unknown, stretched scale.
    Find the monotone curve e = f(u) (u = the map's own code, 0..1 increasing with elevation) whose slopes
    match the normal map's: for pixels in each band of u, f'(u) = <grad_n . grad_u> / <|grad_u|^2>.
    Returns e in 0..1."""
    us = ndimage.gaussian_filter(u, sigma)
    uy, ux = np.gradient(us)
    ps, qs = ndimage.gaussian_filter(p, sigma), ndimage.gaussian_filter(q, sigma)
    num = ps * ux + qs * uy
    den = ux * ux + uy * uy
    edges = np.quantile(us, np.linspace(0, 1, bins + 1))
    idx = np.clip(np.searchsorted(edges, us, side="right") - 1, 0, bins - 1)
    fn = np.bincount(idx.ravel(), weights=num.ravel(), minlength=bins)
    fd = np.bincount(idx.ravel(), weights=den.ravel(), minlength=bins)
    fp = fn / np.maximum(fd, 1e-12)
    pos = float((fp > 0).mean())
    fp = np.maximum(fp, 0.05 * float(np.median(fp[fp > 0])) if (fp > 0).any() else 1.0)   # keep it increasing
    fp = ndimage.gaussian_filter1d(fp, 1.0, mode="nearest")
    centers = 0.5 * (edges[:-1] + edges[1:])
    widths = np.diff(edges)
    f_edges = np.concatenate([[0.0], np.cumsum(fp * widths)])
    f_edges /= f_edges[-1]
    e = np.interp(u, edges, f_edges).astype(np.float32)
    return e, {"transferBins": bins, "binsWithPositiveSlope": round(pos, 3),
               "curveAtQuartiles": [round(float(np.interp(x, edges, f_edges)), 3) for x in np.quantile(u, [0.25, 0.5, 0.75])],
               "slopeGainLowVsHigh": round(float(fp[: bins // 4].mean() / max(1e-9, fp[-bins // 4:].mean())), 2)}
