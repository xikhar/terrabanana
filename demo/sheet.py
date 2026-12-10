"""Contact sheet of stills: .venv/bin/python demo/sheet.py out.jpg still1.jpg still2.jpg ..."""
import sys
from PIL import Image
out, files = sys.argv[1], sys.argv[2:]
cols = 2 if len(files) <= 4 else 3
w, h = (960, 540) if cols == 2 else (640, 360)
rows = (len(files) + cols - 1) // cols
sheet = Image.new('RGB', (cols * w, rows * h))
for i, f in enumerate(files):
    sheet.paste(Image.open(f).resize((w, h), Image.LANCZOS), ((i % cols) * w, (i // cols) * h))
sheet.save(out, quality=88)
