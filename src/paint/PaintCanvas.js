// The layout painter: flat colours from the legend, round brush, fill, undo. Output is a square PNG.

const SIZE = 1024;
const UNDO_LIMIT = 24;

export class PaintCanvas {
  constructor(host, { onChange } = {}) {
    this.onChange = onChange;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = SIZE;
    this.canvas.className = 'paint-canvas';
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.cursor = document.createElement('div');
    this.cursor.className = 'paint-cursor';
    host.append(this.canvas, this.cursor);
    this.colour = '#7FB24D';
    this.size = 60;
    this.tool = 'brush';
    this.undoStack = [];
    this.redoStack = [];
    this.fill(this.colour, false);
    this.bind();
  }

  bind() {
    const c = this.canvas;
    let last = null;
    const at = (e) => {
      const r = c.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE, r];
    };
    const moveCursor = (e) => {
      const r = c.getBoundingClientRect(), d = (this.size / SIZE) * r.width;
      Object.assign(this.cursor.style, { width: `${d}px`, height: `${d}px`, left: `${e.clientX - r.left + c.offsetLeft - d / 2}px`, top: `${e.clientY - r.top + c.offsetTop - d / 2}px`, opacity: this.tool === 'fill' ? 0 : 1 });
    };
    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      c.setPointerCapture(e.pointerId);
      this.snapshot();
      const [x, y] = at(e);
      if (this.tool === 'fill') { this.floodFill(Math.floor(x), Math.floor(y)); this.onChange?.(); return; }
      last = [x, y];
      this.stroke(x, y, x, y);
    });
    c.addEventListener('pointermove', (e) => {
      moveCursor(e);
      if (!last) return;
      const [x, y] = at(e);
      this.stroke(last[0], last[1], x, y);
      last = [x, y];
    });
    const end = () => { if (last) { last = null; this.onChange?.(); } };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => (this.cursor.style.opacity = 0));
  }

  stroke(x0, y0, x1, y1) {
    const ctx = this.ctx;
    ctx.strokeStyle = this.colour; ctx.lineWidth = this.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 + 0.01, y1 + 0.01); ctx.stroke();
  }

  fill(colour, record = true) {
    if (record) this.snapshot();
    this.ctx.fillStyle = colour;
    this.ctx.fillRect(0, 0, SIZE, SIZE);
    if (record) this.onChange?.();
  }

  floodFill(sx, sy) {
    const img = this.ctx.getImageData(0, 0, SIZE, SIZE), d = img.data;
    const o = (sy * SIZE + sx) * 4, target = [d[o], d[o + 1], d[o + 2]];
    const rgb = [1, 3, 5].map((i) => parseInt(this.colour.slice(i, i + 2), 16));
    const close = (i) => Math.abs(d[i] - target[0]) + Math.abs(d[i + 1] - target[1]) + Math.abs(d[i + 2] - target[2]) < 48;
    if (Math.abs(rgb[0] - target[0]) + Math.abs(rgb[1] - target[1]) + Math.abs(rgb[2] - target[2]) < 6) return;
    const stack = [sx, sy], seen = new Uint8Array(SIZE * SIZE);
    while (stack.length) {
      const y = stack.pop(), x = stack.pop();
      if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue;
      const k = y * SIZE + x;
      if (seen[k] || !close(k * 4)) continue;
      seen[k] = 1;
      d[k * 4] = rgb[0]; d[k * 4 + 1] = rgb[1]; d[k * 4 + 2] = rgb[2]; d[k * 4 + 3] = 255;
      stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
    }
    this.ctx.putImageData(img, 0, 0);
  }

  /**
   * Redraw a recorded layout ({ base, strokes: [{ colour, width, points }] }) up to `progress` (0..1) of
   * its points. Returns where the brush is, so a caller can show it.
   */
  replay(layout, progress = 1) {
    const ctx = this.ctx, k = SIZE / (layout.size || SIZE);
    ctx.fillStyle = layout.base;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.lineCap = ctx.lineJoin = 'round';
    let left = Math.round(layout.strokes.reduce((s, st) => s + st.points.length, 0) * progress), tip = null;
    for (const st of layout.strokes) {
      if (left <= 0) break;
      const m = Math.min(left, st.points.length);
      ctx.strokeStyle = st.colour; ctx.lineWidth = st.width * k;
      ctx.beginPath();
      ctx.moveTo(st.points[0][0] * k, st.points[0][1] * k);
      for (let i = 1; i < m; i++) ctx.lineTo(st.points[i][0] * k, st.points[i][1] * k);
      if (m === 1) ctx.lineTo(st.points[0][0] * k + 0.01, st.points[0][1] * k + 0.01);
      ctx.stroke();
      tip = { x: st.points[m - 1][0] * k, y: st.points[m - 1][1] * k, colour: st.colour, width: st.width * k };
      left -= m;
    }
    return tip;
  }

  snapshot() {
    this.undoStack.push(this.ctx.getImageData(0, 0, SIZE, SIZE));
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  undo() { this.swap(this.undoStack, this.redoStack); }
  redo() { this.swap(this.redoStack, this.undoStack); }
  swap(from, to) {
    if (!from.length) return;
    to.push(this.ctx.getImageData(0, 0, SIZE, SIZE));
    this.ctx.putImageData(from.pop(), 0, 0);
    this.onChange?.();
  }

  async load(blob) {
    const bmp = await createImageBitmap(blob);
    this.ctx.drawImage(bmp, 0, 0, SIZE, SIZE);
    bmp.close();
    this.undoStack.length = this.redoStack.length = 0;
  }
  toBlob() { return new Promise((res) => this.canvas.toBlob(res, 'image/png')); }
}
