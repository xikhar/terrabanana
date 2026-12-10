"""Second cut of the demo film, joined from frames that are already recorded (no re-render).

Needs demo/out/frames (main film) and demo/out/frames-paint-<id> (the per-terrain clips).
  .venv/bin/python demo/join_cut.py        -> demo/out/terrabanana-demo-v2.mp4
"""
import os, shutil, subprocess

OUT = "demo/out"
MAIN, ISLAND, DESERT = f"{OUT}/frames", f"{OUT}/frames-paint-island", f"{OUT}/frames-paint-desert"
r = lambda a, b: list(range(a, b + 1))

# main film frames: 180-221 highland painting (strokes land on 185..208, flash 219-221), 222-299 its rise (formed at 276)
# clip frames:      0-41 painting (strokes land on 5..28, flash 39-41), 42-119 rise (formed at 96)
cut = (
    [(MAIN, i) for i in [188, 192, 196, 200, 204, 209] + r(219, 221) + r(222, 276 + 9)]      # highland valley: drawn in 0.2 s, to 3D, held 0.3 s
    + [(DESERT, i) for i in [8, 12, 16, 20, 24, 29] + r(39, 41) + r(42, 96 + 9)]             # desert, same
    + [(MAIN, i) for i in r(300, 371)]          # highland close-up: into the mountains
    + [(MAIN, i) for i in r(1020, 1064)]        # desert close-up
    + [(ISLAND, i) for i in r(30, 35) + r(39, 41) + r(42, 119)]      # island: finished page 0.2 s, then 3D
    + [(MAIN, i) for i in r(450, 974)]          # sliders and data layers
    + [(MAIN, i) for i in r(372, 449)]          # highlands: lake, hills
    + [(MAIN, i) for i in r(1065, 1109)]        # island close-up
    + [(MAIN, i) for i in r(68, 104)]           # alpine, wide
    + [(MAIN, i) for i in r(975, 1019)]         # alpine close-up
    + [(MAIN, i) for i in r(1110, 1199)]        # end card
)

tmp = f"{OUT}/frames-v2"
shutil.rmtree(tmp, ignore_errors=True)
os.makedirs(tmp)
for n, (d, i) in enumerate(cut):
    os.symlink(os.path.abspath(f"{d}/f_{i:05d}.jpg"), f"{tmp}/f_{n:05d}.jpg")
secs = len(cut) / 30
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", f"{tmp}/f_%05d.jpg", "-i", "demo/audio/music.mp3",
                "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                "-c:a", "aac", "-b:a", "256k", "-af", f"afade=t=in:d=0.05,afade=t=out:st={secs - 1.2}:d=1.2", "-t", str(secs),
                f"{OUT}/terrabanana-demo-v2.mp4"], check=True)
print(len(cut), "frames", round(secs, 2), "s")
