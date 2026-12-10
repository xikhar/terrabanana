"""Build a viewer terrain folder from a generated height source.

  python -m terra.build --id t01-gray --gray gen/t01/height_gray.png [--albedo img] [--size 2048]
  python -m terra.build --id t01-depth --depth gen/t01/sat_depth.png --albedo gen/t01/satellite.png

Height sources:
  --gray   8-bit grayscale heightmap (white = high). De-quantised: smoothed, but never by more than the
           half-level the 8-bit value could be hiding.
  --depth  Nano Banana metric-depth map of a top-down view (colour path); elevation = -depth.
Writes viewer/public/terrain/<id>/{height.bin (uint16), normal.png, albedo.jpg, layers, meta.json}.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

from .fuse import calibrate_transfer, fuse, normal_gradients
from .perception import depth_metres_from_rgb, depth_w_from_rgb

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "viewer" / "public" / "terrain"


def dequantise(h8: np.ndarray, levels: int = 256, iters: int = 40, sigma: float = 1.5) -> np.ndarray:
    """An 8-bit height is only known to +-half a level. Smooth, but keep every pixel inside that interval,
    so no information the image carried is changed; only the staircase between levels is removed."""
    h = h8.astype(np.float32)
    lo, hi = h - 0.5, h + 0.5
    for _ in range(iters):
        h = np.clip(ndimage.gaussian_filter(h, sigma, mode="nearest"), lo, hi)
    return h / (levels - 1)


def height_from_gray(path: Path) -> tuple[np.ndarray, dict]:
    g = np.asarray(Image.open(path).convert("RGB")).astype(np.float32).mean(axis=2)
    g8 = np.round(g)
    return dequantise(g8), {"source": "gray8", "levelsUsed": int(len(np.unique(g8)))}


def height_from_depth(path: Path) -> tuple[np.ndarray, dict]:
    rgb = np.asarray(Image.open(path).convert("RGB"))
    w, dist = depth_w_from_rgb(rgb)
    z, ok = depth_metres_from_rgb(rgb)
    if (~ok).any():                                    # fill off-path pixels from their neighbours
        idx = ndimage.distance_transform_edt(~ok, return_distances=False, return_indices=True)
        z = z[tuple(idx)]
    # The map's own code (position on the colour path) is the neutral variable: 0 = nearest = highest.
    # Its relation to true elevation is calibrated later from the normal map; alone it is used as is.
    w = np.where(ok, w, np.nan)
    if np.isnan(w).any():
        idx2 = ndimage.distance_transform_edt(np.isnan(w), return_distances=False, return_indices=True)
        w = w[tuple(idx2)]
    lo, hi = np.percentile(w, [0.05, 99.95])
    h = 1.0 - np.clip((w - lo) / max(1e-6, hi - lo), 0.0, 1.0)
    # the colour path has ~1785 steps; quantise w to count how many this map really uses
    used = int(len(np.unique(np.round(w[ok] * 1785).astype(np.int32))))
    return h.astype(np.float32), {"source": "depthPath", "pathStepsUsed": used, "offPathPct": round(float((~ok).mean() * 100), 2),
                                  "depthRangeM": [round(float(lo), 2), round(float(hi), 2)]}


def normal_map(h: np.ndarray, world_size_m: float, relief_m: float) -> np.ndarray:
    """Tangent-space normal map (OpenGL convention, +Y up in the image) from the height itself."""
    n = h.shape[0]
    px = world_size_m / n
    z = h * relief_m
    dzdx = ndimage.sobel(z, axis=1, mode="nearest") / (8.0 * px)
    dzdy = ndimage.sobel(z, axis=0, mode="nearest") / (8.0 * px)        # +row = south
    nx, ny, nz = -dzdx, dzdy, np.ones_like(z)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    out = np.stack([nx / ln, ny / ln, nz / ln], axis=-1)
    return np.clip((out * 0.5 + 0.5) * 255.0 + 0.5, 0, 255).astype(np.uint8)


def slope_deg(h: np.ndarray, world_size_m: float, relief_m: float) -> np.ndarray:
    px = world_size_m / h.shape[0]
    gy, gx = np.gradient(h * relief_m, px)
    return np.degrees(np.arctan(np.hypot(gx, gy)))


def build(tid: str, h: np.ndarray, info: dict, albedo: Path | None, size: int, world_km: float, relief_m: float,
          extra_layers: dict[str, np.ndarray] | None = None) -> dict:
    out = OUT / tid
    out.mkdir(parents=True, exist_ok=True)
    world = world_km * 1000.0
    h = (h - h.min()) / max(1e-9, float(h.max() - h.min()))
    # the normal map and data layers are made at the source resolution, the mesh height at `size`
    n_full = normal_map(h, world, relief_m)
    sl = slope_deg(h, world, relief_m)
    if h.shape[0] != size:
        h = np.asarray(Image.fromarray(h, mode="F").resize((size, size), Image.BICUBIC))
    h = (h - h.min()) / max(1e-9, float(h.max() - h.min()))
    (out / "height.bin").write_bytes(np.round(h * 65535).astype("<u2").tobytes())
    Image.fromarray(n_full).save(out / "normal.png")
    layers = {"slope": np.clip(sl / 70.0, 0, 1)}
    layers.update(extra_layers or {})
    meta = {"id": tid, "worldSizeM": world, "heightRangeM": relief_m, "height": {"file": "height.bin", "size": size, "format": "uint16le"},
            "normal": {"file": "normal.png"}, "layers": {}, "info": info,
            "stats": {"slopeMedianDeg": round(float(np.median(sl)), 1), "slopeP95Deg": round(float(np.percentile(sl, 95)), 1)}}
    for k, v in layers.items():
        Image.fromarray(np.clip(v * 255 + 0.5, 0, 255).astype(np.uint8)).save(out / f"{k}.png")
        meta["layers"][k] = {"file": f"{k}.png"}
    if albedo:
        Image.open(albedo).convert("RGB").resize((4096, 4096), Image.LANCZOS).save(out / "albedo.jpg", quality=92)
        meta["albedo"] = {"file": "albedo.jpg"}
    (out / "meta.json").write_text(json.dumps(meta, indent=1))
    idx_p = OUT / "index.json"
    idx = json.loads(idx_p.read_text()) if idx_p.exists() else {"terrains": []}
    idx["terrains"] = [t for t in idx["terrains"] if t["id"] != tid] + [{"id": tid}]
    idx_p.write_text(json.dumps(idx, indent=1))
    return meta


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", required=True)
    ap.add_argument("--gray")
    ap.add_argument("--depth")
    ap.add_argument("--normals", help="Nano Banana normal map of the same top-down view; adds fine relief to --depth")
    ap.add_argument("--sigma", type=float, default=24.0)
    ap.add_argument("--albedo")
    ap.add_argument("--size", type=int, default=2048)
    ap.add_argument("--world-km", type=float, default=20.0)
    ap.add_argument("--relief-m", type=float, default=3000.0)
    a = ap.parse_args()
    h, info = height_from_gray(Path(a.gray)) if a.gray else height_from_depth(Path(a.depth))
    if a.normals:
        nrm = np.asarray(Image.open(a.normals).convert("RGB").resize(h.shape[::-1], Image.BILINEAR))
        h = dequantise(np.round(h * 1784), levels=1785, iters=12, sigma=2.0)
        gp, gq, sinfo = normal_gradients(nrm, h)
        h, tinfo = calibrate_transfer(h, gp, gq)
        h, finfo = fuse(h, nrm, a.sigma)
        info = {**info, "normals": sinfo, "transfer": tinfo, "fusion": finfo}
    meta = build(a.id, h, info, Path(a.albedo) if a.albedo else None, a.size, a.world_km, a.relief_m)
    print(json.dumps({k: meta[k] for k in ("id", "info", "stats")}))


if __name__ == "__main__":
    main()
