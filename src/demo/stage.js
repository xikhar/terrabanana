// Studio look for the demo film: a dark backdrop instead of the sky, and side walls under each terrain's
// edge so it reads as a solid block.

import * as THREE from 'three';

export function backdrop() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 576;
  const g = c.getContext('2d'), grad = g.createRadialGradient(512, 250, 20, 512, 290, 640);
  grad.addColorStop(0, '#465066'); grad.addColorStop(0.45, '#232832'); grad.addColorStop(1, '#090a0d');
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 576);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Walls from the terrain's edge down to a flat base. update(scale, rise) follows exaggeration and the reveal. */
export function makeSlab(t, geometry, depth = 0.03) {
  const top = geometry.getAttribute('position').array, m = Math.round(Math.sqrt(top.length / 3));
  const ring = [];
  for (let i = 0; i < m; i++) ring.push(i);                                   // north edge, west to east
  for (let j = 1; j < m; j++) ring.push(j * m + m - 1);                        // east edge
  for (let i = m - 2; i >= 0; i--) ring.push((m - 1) * m + i);                 // south edge
  for (let j = m - 2; j >= 1; j--) ring.push(j * m);                           // west edge
  const count = ring.length, base = -t.worldM * depth;
  const pos = new Float32Array(count * 6), col = new Float32Array(count * 6), dist = new Float32Array(count);
  ring.forEach((k, r) => {
    const x = top[k * 3], z = top[k * 3 + 2];
    pos.set([x, top[k * 3 + 1], z, x, base, z], r * 6);
    col.set([0.075, 0.082, 0.1, 0.014, 0.015, 0.019], r * 6);
    dist[r] = Math.hypot(x, z) / t.worldM * 1.4142;
  });
  const idx = new Uint32Array(count * 6);
  for (let r = 0; r < count; r++) {
    const a = r * 2, b = ((r + 1) % count) * 2;
    idx.set([a, a + 1, b, b, a + 1, b + 1], r * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }));
  mesh.frustumCulled = false;
  mesh.update = (scale, fx) => {
    for (let r = 0; r < count; r++) {
      let k = 1;
      if (fx) { const x = Math.min(Math.max((fx.reveal - dist[r]) / 0.42, 0), 1) - 1; k = (fx.rise ?? 1) * (1 + 2.3 * x * x * x + 1.3 * x * x); }
      pos[r * 6 + 1] = top[ring[r] * 3 + 1] * scale * k;
    }
    geo.getAttribute('position').needsUpdate = true;
  };
  return mesh;
}
