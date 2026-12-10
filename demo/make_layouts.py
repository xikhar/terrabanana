"""Author the demo layouts as brushstrokes (organic lines and blotches) and rasterise them.

Writes demo/assets/<id>/strokes.json (what the app replays on the paint canvas) and sketch.png (the
same strokes drawn, which is what gets sent to the image model).

  .venv/bin/python demo/make_layouts.py
"""
import json, math, os, random
from PIL import Image, ImageDraw

S = 1024
C = dict(snow="#F4F7FB", rock="#8D8F94", meadow="#A9B87A", forest="#2F6B3A", grass="#7FB24D", sand="#E2C487",
         canyon="#B5613C", lava="#3B3338", water="#2F78C4", river="#57B4E6")


def wander(rng, x, y, heading, steps, step, wobble, pull=None):
    """A hand-drawn looking line: a heading that drifts smoothly, optionally pulled toward a target."""
    pts, turn = [[x, y]], 0.0
    for i in range(steps):
        turn = 0.82 * turn + rng.uniform(-wobble, wobble)
        heading += turn
        if pull:
            want = math.atan2(pull[1] - y, pull[0] - x)
            d = (want - heading + math.pi) % (2 * math.pi) - math.pi
            heading += d * 0.12
        x += math.cos(heading) * step; y += math.sin(heading) * step
        pts.append([round(min(max(x, -20), S + 20), 1), round(min(max(y, -20), S + 20), 1)])
    return pts


def blotch(rng, cx, cy, r, colour, width, dabs=5):
    """An irregular patch: a few short overlapping scribbles around a centre."""
    out = []
    for _ in range(dabs):
        a = rng.uniform(0, 2 * math.pi); d = rng.uniform(0, r)
        x, y = cx + math.cos(a) * d, cy + math.sin(a) * d
        out.append(dict(colour=colour, width=round(width * rng.uniform(0.7, 1.15)),
                        points=wander(rng, x, y, rng.uniform(0, 6.28), rng.randint(3, 7), width * 0.35, 0.6)))
    return out


def highlands(rng):
    s = []
    ridge = wander(rng, 90, 250, 0.35, 30, 30, 0.16, pull=(930, 430))
    spur = wander(rng, ridge[14][0], ridge[14][1], 1.5, 12, 28, 0.2, pull=(470, 760))
    for pts, w in ((ridge, 210), (spur, 170)):
        s.append(dict(colour=C["meadow"], width=w, points=pts))
    for cx, cy, r in ((250, 560, 60), (700, 180, 70), (880, 640, 55), (140, 820, 70), (560, 900, 60), (360, 110, 50), (930, 260, 40)):
        s += blotch(rng, cx, cy, r, C["forest"], 92, 5)
    s.append(dict(colour=C["rock"], width=118, points=ridge))
    s.append(dict(colour=C["rock"], width=86, points=spur))
    s += blotch(rng, 800, 860, 30, C["rock"], 70, 3)
    for i in range(3, len(ridge) - 2, 3):
        x, y = ridge[i]
        s.append(dict(colour=C["snow"], width=rng.randint(34, 58), points=wander(rng, x, y - 4, rng.uniform(0, 6.28), 3, 12, 0.7)))
    for i in (3, 7):
        x, y = spur[i]
        s.append(dict(colour=C["snow"], width=36, points=wander(rng, x, y, rng.uniform(0, 6.28), 2, 10, 0.7)))
    s += blotch(rng, 690, 700, 44, C["water"], 96, 5)
    river = wander(rng, ridge[20][0] + 10, ridge[20][1] + 70, 1.4, 16, 20, 0.28, pull=(690, 680))
    s.append(dict(colour=C["river"], width=15, points=river))
    out = wander(rng, 740, 760, 0.9, 16, 22, 0.25, pull=(1040, 1010))
    s.append(dict(colour=C["river"], width=15, points=out))
    trib = wander(rng, ridge[8][0], ridge[8][1] + 60, 1.7, 22, 22, 0.3, pull=(300, 1040))
    s.append(dict(colour=C["river"], width=13, points=trib))
    s += blotch(rng, 770, 640, 18, C["sand"], 34, 3)
    return dict(id="highlands", name="Highland valley", base=C["grass"], strokes=s,
                style="green highland valley in summer with a rocky mountain ridge, snow on the summits, forest patches, rolling hills, a lake and winding rivers",
                worldKm=18, reliefM=2200)


def desert(rng):
    s = []
    for cx, cy, r, w in ((230, 240, 120, 150), (640, 170, 90, 130), (860, 420, 110, 150), (300, 700, 130, 160), (700, 820, 100, 140), (520, 480, 50, 90)):
        s += blotch(rng, cx, cy, r, C["canyon"], w, 6)
    rng2 = random.Random(5)
    canyon = wander(rng2, -10, 520, 0.1, 40, 28, 0.3, pull=(1040, 600))
    s.append(dict(colour=C["canyon"], width=96, points=canyon))
    s.append(dict(colour=C["river"], width=15, points=canyon))
    side = wander(rng, canyon[18][0], canyon[18][1], -1.3, 16, 24, 0.3, pull=(620, 40))
    s.append(dict(colour=C["canyon"], width=60, points=side))
    s.append(dict(colour=C["river"], width=10, points=side))
    for cx, cy in ((120, 900), (930, 130), (480, 300)):
        s += blotch(rng, cx, cy, 40, C["rock"], 70, 4)
    for cx, cy in ((900, 880), (110, 480)):
        s += blotch(rng, cx, cy, 30, C["lava"], 46, 3)
    return dict(id="desert", name="Desert canyons", base=C["sand"], strokes=s,
                style="arid desert with red sandstone mesas and buttes, a deep river canyon with side canyons, dry washes, dune fields and dark basalt outcrops",
                worldKm=25, reliefM=1100)


def island(rng):
    s = []
    cx, cy = 520, 500
    ring = [[round(cx + math.cos(a) * (300 + 60 * math.sin(3 * a + 1) + 40 * math.sin(5 * a)), 1),
             round(cy + math.sin(a) * (250 + 50 * math.sin(2 * a + 2) + 30 * math.sin(7 * a)), 1)] for a in [i * 2 * math.pi / 40 for i in range(41)]]
    s.append(dict(colour=C["sand"], width=120, points=ring))
    s += blotch(rng, cx, cy, 150, C["forest"], 230, 8)
    s += blotch(rng, cx + 20, cy - 10, 80, C["grass"], 120, 5)
    s += blotch(rng, cx + 10, cy - 20, 40, C["rock"], 150, 5)
    s += blotch(rng, cx + 10, cy - 20, 22, C["lava"], 96, 4)
    for target in ((880, 300), (240, 800), (700, 860)):
        flow = wander(rng, cx + 10, cy - 20, math.atan2(target[1] - cy, target[0] - cx), 14, 22, 0.25, pull=target)
        s.append(dict(colour=C["lava"], width=rng.randint(30, 46), points=flow))
    s += blotch(rng, cx + 8, cy - 24, 6, C["water"], 30, 2)
    for cx2, cy2 in ((150, 180), (900, 780)):
        s += blotch(rng, cx2, cy2, 20, C["sand"], 46, 3)
        s += blotch(rng, cx2, cy2, 8, C["forest"], 26, 2)
    river = wander(rng, cx - 60, cy + 40, 2.4, 12, 20, 0.3, pull=(200, 640))
    s.append(dict(colour=C["river"], width=11, points=river))
    return dict(id="island", name="Volcanic island", base=C["water"], strokes=s,
                style="volcanic island in a deep blue ocean: a central volcano with a crater, black lava flows reaching the sea, lush jungle on the lower slopes, white sand beaches and turquoise shallows",
                worldKm=15, reliefM=1800)


def alpine(rng):
    """Traced from the bundled sample's sketch (public/samples/alpine-valley/sketch.png), whose maps already
    exist; the strokes follow that image so the painting matches the terrain."""
    s = []
    ridge = [[round(178 + 720 * t + rng.uniform(-13, 13), 1), round(735 - 580 * t + rng.uniform(-13, 13), 1)] for t in [i / 12 for i in range(13)]]
    s.append(dict(colour=C["forest"], width=268, points=ridge))
    s.append(dict(colour=C["meadow"], width=190, points=ridge))
    s.append(dict(colour=C["rock"], width=134, points=ridge))
    s.append(dict(colour=C["rock"], width=112, points=[[545, 425], [610, 490], [670, 550], [722, 606]]))
    for x, y, r in ((230, 692, 42), (298, 638, 35), (373, 582, 36), (445, 515, 45), (505, 470, 45), (655, 360, 40), (710, 305, 42), (787, 245, 44), (864, 190, 31)):
        s.append(dict(colour=C["snow"], width=2 * r, points=[[x, y]]))
    s.append(dict(colour=C["river"], width=12, points=[[230, 0], [240, 40], [300, 140], [380, 240], [470, 300], [520, 380], [600, 470], [640, 560], [700, 640]]))
    for x, y, r in ((585, 440, 18), (628, 487, 17), (670, 531, 18)):
        s.append(dict(colour=C["snow"], width=2 * r, points=[[x, y]]))
    s.append(dict(colour=C["water"], width=138, points=[[722, 722], [760, 724], [790, 716]]))
    s.append(dict(colour=C["water"], width=112, points=[[765, 678], [805, 676], [845, 680]]))
    s.append(dict(colour=C["river"], width=12, points=[[860, 762], [930, 832], [1024, 926]]))
    s.append(dict(colour=C["sand"], width=140, points=[[900, 900]]))
    s.append(dict(colour=C["sand"], width=140, points=[[950, 982]]))
    return dict(id="alpine", name="Alpine valley", base=C["grass"], strokes=s,
                style="temperate alpine mountains and valleys in summer", worldKm=20, reliefM=2600)


def rasterise(layout):
    im = Image.new("RGB", (S, S), layout["base"])
    d = ImageDraw.Draw(im)
    for st in layout["strokes"]:
        pts = [tuple(p) for p in st["points"]]
        w = st["width"]
        if len(pts) > 1:
            d.line(pts, fill=st["colour"], width=w, joint="curve")
        for x, y in pts:
            d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=st["colour"])
    return im


for seed, make in ((11, highlands), (4, desert), (9, island), (3, alpine)):
    lay = make(random.Random(seed))
    out = f"demo/assets/{lay['id']}"
    os.makedirs(out, exist_ok=True)
    json.dump(dict(size=S, **lay), open(f"{out}/strokes.json", "w"))
    if lay["id"] != "alpine":            # alpine's maps were generated from the sample's own sketch
        rasterise(lay).save(f"{out}/sketch.png")
    else:
        rasterise(lay).save(f"{out}/traced.png")
    print(lay["id"], len(lay["strokes"]), "strokes", sum(len(s["points"]) for s in lay["strokes"]), "points")
