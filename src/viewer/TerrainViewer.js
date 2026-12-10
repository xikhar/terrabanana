// The 3D view. Owns the three.js scene; knows nothing about projects or storage.
//   setTerrain(data)   height field + maps (prepare() + use() when several terrains are kept ready)
//   setLook(look, world)   every slider in the inspector
//   screenshot(), dispose()

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { vertexShader, fragmentShader, LAYERS } from './shaders.js';
import { loadMaterials } from './materials.js';

const halfFloats = (src) => {
  const out = new Uint16Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = THREE.DataUtils.toHalfFloat(src[i]);
  return out;
};

function dataTexture(data, n, format, type, mipmaps = false) {
  const t = new THREE.DataTexture(data, n, n, format, type);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.generateMipmaps = mipmaps;
  t.needsUpdate = true;
  return t;
}

async function imageTexture(blob, maxSize, srgb, renderer) {
  const probe = await createImageBitmap(blob);
  const size = Math.min(probe.width, maxSize, renderer.capabilities.maxTextureSize);
  const bmp = size === probe.width ? probe : await createImageBitmap(blob, { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
  if (bmp !== probe) probe.close();
  const t = new THREE.Texture(bmp);
  t.flipY = false;                                  // image row 0 = north = v 0, same as the data textures
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.needsUpdate = true;
  t.userData.size = size;
  return t;
}

export class TerrainViewer {
  constructor(container) {
    this.container = container;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 5, 400000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.497;
    this.sky = new Sky();
    this.sky.scale.setScalar(300000);
    this.scene.add(this.sky);

    const blank = dataTexture(new Uint8Array([0, 0, 0, 255]), 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.blank = blank;
    this.uniforms = {
      tHeight: { value: blank }, tGrad: { value: blank }, tMasks: { value: blank }, tWater: { value: blank },
      tSatellite: { value: blank }, tAiNormal: { value: blank }, tMatAlbedo: { value: null }, tMatDetail: { value: null },
      uMatMean: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0.4, 0.4, 0.4)) },
      uGridN: { value: 1 }, uWorld: { value: 1 }, uRelief: { value: 1 }, uHeightScale: { value: 1 },
      uAiSign: { value: new THREE.Vector2(1, 1) }, uAiGain: { value: 0 }, uAiLod: { value: 1 }, uDetailNormal: { value: 1 },
      uHasSatellite: { value: false }, uHasAiNormal: { value: false }, uHasWater: { value: false },
      uLayer: { value: 0 }, uSatMix: { value: 0.7 }, uImageGuide: { value: 0.6 }, uTexScale: { value: 1 },
      uSnowLine: { value: 0.72 }, uSnowSlope: { value: 48 }, uSnowAmount: { value: 0.6 }, uRockSlope: { value: 36 },
      uScree: { value: 0.6 }, uTreeLine: { value: 0.62 }, uSandLevel: { value: 0.06 },
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5) }, uSunColor: { value: new THREE.Color(1, 1, 1) },
      uSkyColor: { value: new THREE.Color(0.3, 0.45, 0.7) }, uGroundColor: { value: new THREE.Color(0.18, 0.16, 0.13) },
      uHazeColor: { value: new THREE.Color(0.62, 0.72, 0.84) },
      uShadow: { value: 0.85 }, uOcclusion: { value: 0.8 }, uHaze: { value: 0.5 }, uExposure: { value: 1 },
      tSketch: { value: blank }, uFx: { value: 0 }, uReveal: { value: 2 }, uRise: { value: 1 },
    };
    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader, fragmentShader });
    this.mesh = null;
    this.terrain = null;
    this.ready = loadMaterials().then((m) => {
      this.uniforms.tMatAlbedo.value = m.albedo;
      this.uniforms.tMatDetail.value = m.detail;
      this.uniforms.uMatMean.value = m.means;
    });

    this._resize = () => this.resize();
    this.observer = new ResizeObserver(this._resize);
    this.observer.observe(container);
    this.resize();
    this._loop = () => { this.controls.update(); r.render(this.scene, this.camera); };
    r.setAnimationLoop(this._loop);
  }

  /** Stop drawing every frame; the caller places the camera and calls render() itself. */
  setManual(on) {
    this.renderer.setAnimationLoop(on ? null : this._loop);
    this.controls.enabled = !on;
  }
  render() { this.renderer.render(this.scene, this.camera); }

  /** Reveal effect: painted layout ahead of a ring at `reveal` (0 centre .. 1 corners), terrain rising behind it. */
  setFx(fx) {
    const u = this.uniforms;
    u.uFx.value = fx ? 1 : 0;
    if (fx) { u.uReveal.value = fx.reveal; u.uRise.value = fx.rise ?? 1; }
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1, key = `${w}x${h}@${this.renderer.getPixelRatio()}`;
    if (key === this._size) return;
    this._size = key;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Upload everything one terrain needs. The result can be shown with use() as often as wanted.
   * @param {object} t { n, height, grad, masks, water, satellite?: Blob, aiNormal?: Blob, sketch?: Blob,
   *                     worldM, reliefM, detailScale, normalSign, displaySize, meshRes }
   * @param {object} [reuse] a prepared terrain whose image textures can be kept if they are the same images
   */
  async prepare(t, reuse = null) {
    await this.ready;
    const n = t.n, same = reuse && reuse.t.displaySize === t.displaySize;
    const image = (key, blob, srgb) => (!blob ? null : same && reuse.t[key] === blob && reuse[key] ? reuse[key] : imageTexture(blob, t.displaySize, srgb, this.renderer));
    const b = { t };
    b.height = dataTexture(halfFloats(t.height), n, THREE.RedFormat, THREE.HalfFloatType);
    b.grad = dataTexture(halfFloats(t.grad), n, THREE.RGFormat, THREE.HalfFloatType);
    b.masks = dataTexture(t.masks, n, THREE.RGBAFormat, THREE.UnsignedByteType, true);
    b.water = null;
    if (t.water) {
      const w8 = new Uint8Array(n * n);
      for (let i = 0; i < w8.length; i++) w8[i] = Math.min(Math.max(t.water[i], 0), 1) * 255;
      b.water = dataTexture(w8, n, THREE.RedFormat, THREE.UnsignedByteType);
    }
    b.satellite = await image('satellite', t.satellite, true);
    b.aiNormal = await image('aiNormal', t.aiNormal, false);
    b.sketch = t.sketch ? await imageTexture(t.sketch, 1024, true, this.renderer) : null;
    b.geometry = this.buildGeometry(t);
    return b;
  }

  /** Show a prepared terrain. */
  use(b, { keepCamera = false } = {}) {
    const u = this.uniforms, t = b.t, n = t.n;
    u.tHeight.value = b.height; u.tGrad.value = b.grad; u.tMasks.value = b.masks;
    u.tWater.value = b.water || this.blank; u.uHasWater.value = Boolean(b.water);
    u.tSatellite.value = b.satellite || this.blank; u.uHasSatellite.value = Boolean(b.satellite);
    u.tAiNormal.value = b.aiNormal || this.blank; u.uHasAiNormal.value = Boolean(b.aiNormal);
    u.tSketch.value = b.sketch || this.blank;
    u.uGridN.value = n; u.uWorld.value = t.worldM; u.uRelief.value = t.reliefM;
    if (b.aiNormal) {
      u.uAiSign.value.set(t.normalSign?.[0] ?? 1, t.normalSign?.[1] ?? 1);
      u.uAiGain.value = (t.detailScale || 0) * t.reliefM * n / t.worldM;
      u.uAiLod.value = Math.max(0, Math.log2(b.aiNormal.userData.size / n)) + 1;
    }
    if (this.mesh) this.mesh.geometry = b.geometry;
    else {
      this.mesh = new THREE.Mesh(b.geometry, this.material);
      this.mesh.frustumCulled = false;
      this.scene.add(this.mesh);
    }
    this.mesh.scale.y = u.uHeightScale.value;
    const first = !this.terrain;
    this.bundle = b;
    this.terrain = t;
    if (first || !keepCamera) this.frame();
  }

  /** Free a prepared terrain, except textures that `keep` still uses. */
  release(b, keep = null) {
    const kept = new Set(keep ? Object.values(keep) : []);
    for (const key of ['height', 'grad', 'masks', 'water', 'satellite', 'aiNormal', 'sketch']) if (b[key] && !kept.has(b[key])) b[key].dispose();
    b.geometry.dispose();
  }

  async setTerrain(t, opts) {
    const old = this.bundle;
    const b = await this.prepare(t, old);
    this.use(b, opts);
    if (old) this.release(old, b);
  }

  buildGeometry(t) {
    const m = Math.min(t.meshRes, t.n), n = t.n;
    const pos = new Float32Array(m * m * 3), uv = new Float32Array(m * m * 2);
    for (let j = 0; j < m; j++) {
      const v = j / (m - 1), fy = Math.min(Math.max(v * n - 0.5, 0), n - 1), y0 = Math.floor(fy), y1 = Math.min(y0 + 1, n - 1), ty = fy - y0;
      for (let i = 0; i < m; i++) {
        const uu = i / (m - 1), fx = Math.min(Math.max(uu * n - 0.5, 0), n - 1), x0 = Math.floor(fx), x1 = Math.min(x0 + 1, n - 1), tx = fx - x0;
        const h = (t.height[y0 * n + x0] * (1 - tx) + t.height[y0 * n + x1] * tx) * (1 - ty) + (t.height[y1 * n + x0] * (1 - tx) + t.height[y1 * n + x1] * tx) * ty;
        const k = j * m + i;
        pos[k * 3] = (uu - 0.5) * t.worldM; pos[k * 3 + 1] = h * t.reliefM; pos[k * 3 + 2] = (v - 0.5) * t.worldM;
        uv[k * 2] = uu; uv[k * 2 + 1] = v;
      }
    }
    const idx = new Uint32Array((m - 1) * (m - 1) * 6);
    let o = 0;
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) {
      const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
      idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    return geo;
  }

  frame() {
    const t = this.terrain;
    if (!t) return;
    const d = t.worldM;
    this.camera.position.set(-d * 0.62, t.reliefM * 1.6 + d * 0.26, d * 0.72);
    this.controls.target.set(0, t.reliefM * 0.3, 0);
    this.camera.near = d / 4000; this.camera.far = d * 30;
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = d * 4;
    this.controls.update();
  }

  setLook(look) {
    const u = this.uniforms;
    u.uHeightScale.value = look.heightScale;
    if (this.mesh) this.mesh.scale.y = look.heightScale;
    u.uLayer.value = Math.max(0, LAYERS.findIndex((l) => l.id === look.layer));
    u.uSatMix.value = look.satelliteMix; u.uImageGuide.value = look.imageGuide; u.uTexScale.value = look.textureScale;
    u.uDetailNormal.value = look.detailNormal;
    u.uSnowLine.value = look.snowLine; u.uSnowSlope.value = look.snowSlopeDeg; u.uSnowAmount.value = look.snowAmount;
    u.uRockSlope.value = look.rockSlopeDeg; u.uScree.value = look.screeAmount; u.uTreeLine.value = look.treeLine;
    u.uSandLevel.value = look.sandLevel;
    u.uHasWater.value = Boolean(look.water && this.terrain?.water);
    u.uShadow.value = look.shadows; u.uOcclusion.value = look.occlusion; u.uHaze.value = look.haze; u.uExposure.value = look.exposure;
    this.material.wireframe = look.wireframe;

    const el = THREE.MathUtils.degToRad(look.sunElevation), az = THREE.MathUtils.degToRad(look.sunAzimuth);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    u.uSunDir.value.copy(dir);
    const warm = THREE.MathUtils.smoothstep(look.sunElevation, 2, 28);
    u.uSunColor.value.setRGB(4.6, 3.0 + 1.4 * warm, 1.6 + 2.6 * warm);
    u.uSkyColor.value.setRGB(0.36 + 0.1 * (1 - warm), 0.5, 0.78).multiplyScalar(0.7 + 0.6 * warm);
    u.uHazeColor.value.setRGB(0.66 + 0.2 * (1 - warm), 0.74, 0.86 - 0.2 * (1 - warm)).multiplyScalar(0.75 + 0.35 * warm);
    const su = this.sky.material.uniforms;
    su.sunPosition.value.copy(dir);
    su.turbidity.value = 1.2 + look.haze * 3; su.rayleigh.value = 0.9 + (1 - warm) * 1.6;
    su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.8;
    this.renderer.toneMappingExposure = 0.26 * look.exposure;
  }

  screenshot() {
    this.renderer.render(this.scene, this.camera);
    return new Promise((res) => this.renderer.domElement.toBlob(res, 'image/png'));
  }

  clear() {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh = null; }
    if (this.bundle) { this.release(this.bundle); this.bundle = null; }
    this.terrain = null;
  }
}
