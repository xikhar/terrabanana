"""Turn full-size generated maps into the lighter sets bundled with the site (public/samples/<id>/).

Satellite stays 4K as JPEG; depth and normals go to 2K PNG, which is the grid the app solves height on.
Depth is resized without blending because its colours are a code, not a picture. The water mask is copied as is.

  .venv/bin/python lab/make_samples.py
"""
import os, shutil
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
SOURCES = {"desert-canyons": "demo/assets/desert", "volcanic-island": "demo/assets/island", "highland-valley": "demo/assets/highlands"}

for name, src in SOURCES.items():
    out = f"public/samples/{name}"
    os.makedirs(out, exist_ok=True)
    sat = Image.open(f"{src}/satellite.jpg").convert("RGB")
    sat.save(f"{out}/satellite.jpg", quality=86, optimize=True, progressive=True)
    Image.open(f"{src}/depth.png").convert("RGB").resize((2048, 2048), Image.NEAREST).save(f"{out}/depth.png", optimize=True)
    Image.open(f"{src}/normals.png").convert("RGB").resize((2048, 2048), Image.LANCZOS).save(f"{out}/normals.png", optimize=True)
    shutil.copy(f"{src}/sketch.png", f"{out}/sketch.png")
    shutil.copy(f"{src}/water.png", f"{out}/water.png")          # water segmentation of the satellite image, 2K
    sat.resize((320, 320), Image.LANCZOS).save(f"{out}/thumb.jpg", quality=84)
    print(name, {f: f"{os.path.getsize(f'{out}/{f}') / 1e6:.1f} MB" for f in sorted(os.listdir(out))})

a = "public/samples/alpine-valley"
Image.open(f"{a}/satellite.jpg").convert("RGB").resize((320, 320), Image.LANCZOS).save(f"{a}/thumb.jpg", quality=84)
