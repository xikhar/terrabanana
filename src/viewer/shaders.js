// Terrain shading: mask-driven material painting, satellite colour as macro tint, ray-marched sun
// shadows on the height field, baked occlusion, aerial haze.

export const LAYERS = [
  { id: 'final', name: 'Final' },
  { id: 'satellite', name: 'Satellite' },
  { id: 'materials', name: 'Materials' },
  { id: 'height', name: 'Height' },
  { id: 'slope', name: 'Slope' },
  { id: 'normals', name: 'Normals' },
  { id: 'flow', name: 'Flow' },
  { id: 'wear', name: 'Wear' },
  { id: 'deposit', name: 'Deposit' },
  { id: 'occlusion', name: 'Occlusion' },
  { id: 'water', name: 'Water' },
];

export const vertexShader = /* glsl */ `
  uniform float uFx, uReveal, uRise;   // reveal effect (off when uFx = 0): the terrain rises behind an expanding ring
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vRise;
  void main() {
    vUv = uv;
    vRise = 1.0;
    vec3 p = position;
    if (uFx > 0.0) {
      float x = clamp((uReveal - length(uv - 0.5) * 1.4142) / 0.42, 0.0, 1.0) - 1.0;
      vRise = uRise * (1.0 + 2.3 * x * x * x + 1.3 * x * x);      // ease out with a little overshoot
      p.y *= vRise;
    }
    vec4 w = modelMatrix * vec4(p, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

export const fragmentShader = /* glsl */ `
  precision highp float;
  precision highp sampler2DArray;

  uniform sampler2D tHeight;      // R   elevation 0..1
  uniform sampler2D tGrad;        // RG  d(elevation)/d(texel) along x and along rows
  uniform sampler2D tMasks;       // R wear, G deposit, B flow, A occlusion
  uniform sampler2D tWater;       // R   water coverage from the layout
  uniform sampler2D tSatellite;
  uniform sampler2D tAiNormal;    // perception normal map, used for relief finer than the height grid
  uniform sampler2D tSketch;      // painted layout, shown ahead of the reveal ring
  uniform sampler2DArray tMatAlbedo;
  uniform sampler2DArray tMatDetail;
  uniform vec3 uMatMean[6];

  uniform float uGridN, uWorld, uRelief, uHeightScale;
  uniform vec2 uAiSign;
  uniform float uAiGain, uAiLod, uDetailNormal;
  uniform bool uHasSatellite, uHasAiNormal, uHasWater;
  uniform int uLayer;
  uniform float uSatMix, uImageGuide, uTexScale;
  uniform float uSnowLine, uSnowSlope, uSnowAmount, uRockSlope, uScree, uTreeLine, uSandLevel;
  uniform vec3 uSunDir, uSunColor, uSkyColor, uGroundColor, uHazeColor;
  uniform float uShadow, uOcclusion, uHaze, uExposure;
  uniform float uFx, uReveal;

  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vRise;

  const float PI = 3.14159265;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  // true slope (rise over run) from the gradient texture, plus finer relief from the perception normals
  vec2 slopeAt(vec2 uv) {
    vec2 g = texture2D(tGrad, uv).rg * (uRelief * uHeightScale * uGridN / uWorld);
    if (uHasAiNormal && uDetailNormal > 0.0) {
      vec3 a = texture2D(tAiNormal, uv).rgb * 2.0 - 1.0;
      vec3 b = textureLod(tAiNormal, uv, uAiLod).rgb * 2.0 - 1.0;
      vec2 d = (a.xy / max(a.z, 0.2) - b.xy / max(b.z, 0.2)) * uAiSign;
      g += d * uAiGain * uHeightScale * uDetailNormal;
    }
    return g;
  }

  // soft shadow: march from the surface toward the sun across the height field
  float sunShadow(vec2 uv, float h) {
    if (uShadow <= 0.0 || uSunDir.y <= 0.0) return 1.0;
    vec2 dir = uSunDir.xz / uWorld;                               // uv per metre
    float rise = uSunDir.y / (uRelief * uHeightScale);            // elevation units per metre
    float lit = 1.0, t = uWorld / uGridN * 1.5;
    for (int i = 0; i < 40; i++) {
      vec2 p = uv + dir * t;
      if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) break;
      float clear = h + rise * t - texture2D(tHeight, p).r;
      lit = min(lit, 14.0 * clear * uRelief * uHeightScale / t + 0.5);
      if (lit <= 0.0) break;
      t *= 1.16;
    }
    return mix(1.0, clamp(lit, 0.0, 1.0), uShadow);
  }

  // one material layer, sampled at two scales so the repeat does not show
  void layer(int i, vec2 st, float w, inout vec3 col, inout vec3 nd, inout float rough) {
    if (w < 0.015) return;
    float f = float(i);
    vec2 st2 = mat2(0.80, -0.60, 0.60, 0.80) * st * 0.23 + 0.37;
    float mixv = smoothstep(0.3, 0.7, noise(st * 0.11 + f));
    vec3 c1 = texture(tMatAlbedo, vec3(st, f)).rgb, c2 = texture(tMatAlbedo, vec3(st2, f)).rgb;
    vec3 d1 = texture(tMatDetail, vec3(st, f)).rgb, d2 = texture(tMatDetail, vec3(st2, f)).rgb;
    col += w * mix(c1, c2, mixv);
    vec3 d = mix(d1, d2, mixv);
    nd.xy += w * (d.xy * 2.0 - 1.0);
    rough += w * d.z;
  }

  void main() {
    vec2 uv = vUv;
    float h = texture2D(tHeight, uv).r;
    vec2 g = slopeAt(uv);
    float slopeDeg = degrees(atan(length(g)));      // materials follow the finished terrain
    g *= vRise;                                     // shading follows the surface as it is drawn
    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    vec4 masks = texture2D(tMasks, uv);
    float water = uHasWater ? smoothstep(0.35, 0.65, texture2D(tWater, uv).r) : 0.0;
    vec3 sat = uHasSatellite ? texture2D(tSatellite, uv).rgb : vec3(0.36, 0.34, 0.30);

    // ---- which material goes where: rules from the terrain's own data ----
    float n1 = fbm(uv * 90.0), n2 = fbm(uv * 330.0 + 7.0);
    float jitter = (n1 - 0.5) * 0.12;
    float rock = smoothstep(uRockSlope - 7.0, uRockSlope + 7.0, slopeDeg + (n2 - 0.5) * 10.0);
    float snow = smoothstep(uSnowLine - 0.05, uSnowLine + 0.05, h + jitter)
               * (1.0 - smoothstep(uSnowSlope - 8.0, uSnowSlope + 8.0, slopeDeg)) * uSnowAmount * 1.6;
    float scree = smoothstep(uRockSlope - 20.0, uRockSlope - 6.0, slopeDeg) * (0.35 + masks.g * 1.4) * uScree;
    float sand = (1.0 - smoothstep(uSandLevel, uSandLevel + 0.04, h + jitter * 0.3)) * (1.0 - smoothstep(6.0, 16.0, slopeDeg));
    float grass = (1.0 - smoothstep(uTreeLine - 0.06, uTreeLine + 0.06, h + jitter)) * (1.0 - smoothstep(24.0, 36.0, slopeDeg));
    float soil = 0.18 + masks.r * 0.9 + smoothstep(0.55, 0.9, masks.b) * 0.5;

    // ---- optional evidence from the satellite colour, so painted regions keep their character ----
    if (uHasSatellite && uImageGuide > 0.0) {
      float l = luma(sat), mx = max(sat.r, max(sat.g, sat.b)), mn = min(sat.r, min(sat.g, sat.b));
      float chroma = mx - mn;
      float green = clamp((sat.g - max(sat.r, sat.b)) * 6.0 + 0.2, 0.0, 1.0);
      float white = smoothstep(0.55, 0.8, l) * (1.0 - smoothstep(0.08, 0.2, chroma));
      float gray = (1.0 - smoothstep(0.05, 0.16, chroma)) * (1.0 - white);
      float warm = clamp((sat.r - sat.b) * 4.0, 0.0, 1.0) * (1.0 - green);
      grass *= mix(1.0, green * 1.6, uImageGuide);
      snow *= mix(1.0, white * 1.8 + 0.05, uImageGuide);
      rock *= mix(1.0, gray * 1.4 + 0.25, uImageGuide);
      scree *= mix(1.0, gray * 1.2 + 0.3, uImageGuide);
      sand *= mix(1.0, warm * smoothstep(0.5, 0.75, l) * 2.0, uImageGuide);
      soil *= mix(1.0, warm * 1.5 + 0.2, uImageGuide);
    }

    // priority blend: snow over rock over scree over the ground cover
    float wSnow = clamp(snow, 0.0, 1.0);
    float wRock = clamp(rock, 0.0, 1.0) * (1.0 - wSnow);
    float wScree = clamp(scree, 0.0, 1.0) * (1.0 - wSnow) * (1.0 - wRock);
    float rest = (1.0 - wSnow) * (1.0 - wRock) * (1.0 - wScree);
    float gSum = max(grass + soil + sand, 1e-3);
    float wGrass = rest * grass / gSum, wSoil = rest * soil / gSum, wSand = rest * sand / gSum;

    vec2 st = vWorld.xz / (38.0 * uTexScale);
    vec3 mCol = vec3(0.0), nd = vec3(0.0); float rough = 0.0;
    layer(0, st, wRock, mCol, nd, rough);
    layer(1, st, wScree, mCol, nd, rough);
    layer(2, st * 1.7, wGrass, mCol, nd, rough);
    layer(3, st * 1.3, wSoil, mCol, nd, rough);
    layer(4, st * 0.6, wSnow, mCol, nd, rough);
    layer(5, st, wSand, mCol, nd, rough);
    vec3 mean = wRock * uMatMean[0] + wScree * uMatMean[1] + wGrass * uMatMean[2] + wSoil * uMatMean[3] + wSnow * uMatMean[4] + wSand * uMatMean[5];

    // close-up detail fades with distance; far away the surface is the macro colour only
    float dist = length(cameraPosition - vWorld);
    float near = 1.0 - smoothstep(uWorld * 0.10, uWorld * 0.55, dist);
    vec3 detail = mix(vec3(1.0), mCol / max(mean, vec3(0.02)), near);
    vec3 fromImage = sat * detail;
    vec3 fromRules = mix(mean, mCol, near);
    vec3 albedo = uHasSatellite ? mix(fromRules, fromImage, uSatMix) : fromRules;
    N = normalize(N + vec3(nd.x, 0.0, -nd.y) * 0.9 * near);
    rough = mix(0.9, clamp(rough, 0.25, 1.0), near);

    if (water > 0.0) {
      vec3 deep = uHasSatellite ? mix(sat, vec3(0.03, 0.12, 0.17), 0.35) : vec3(0.03, 0.14, 0.2);
      albedo = mix(albedo, deep, water);
      vec2 rip = vec2(noise(vWorld.xz * 0.05), noise(vWorld.xz * 0.05 + 9.0)) - 0.5;
      N = normalize(mix(N, vec3(rip.x * 0.06, 1.0, rip.y * 0.06), water));
      rough = mix(rough, 0.08, water);
    }

    // ---- data layers ----
    if (uLayer != 0) {
      vec3 c = albedo;
      if (uLayer == 1) c = sat;
      else if (uLayer == 2) c = fromRules;
      else if (uLayer == 3) c = vec3(h);
      else if (uLayer == 4) c = mix(vec3(0.1, 0.3, 0.15), vec3(0.95, 0.85, 0.3), smoothstep(0.0, 35.0, slopeDeg)) * (0.4 + 0.6 * smoothstep(20.0, 60.0, slopeDeg) + 0.3);
      else if (uLayer == 5) c = N.xzy * 0.5 + 0.5;
      else if (uLayer == 6) c = mix(vec3(0.04, 0.05, 0.1), vec3(0.3, 0.75, 1.0), smoothstep(0.25, 0.9, masks.b));
      else if (uLayer == 7) c = mix(vec3(0.07), vec3(1.0, 0.45, 0.2), masks.r);
      else if (uLayer == 8) c = mix(vec3(0.07), vec3(0.95, 0.85, 0.45), masks.g);
      else if (uLayer == 9) c = vec3(masks.a);
      else if (uLayer == 10) c = mix(vec3(0.1), vec3(0.2, 0.5, 0.9), water);
      if (uLayer >= 3) {
        float shade = 0.55 + 0.45 * clamp(dot(N, uSunDir), 0.0, 1.0);
        gl_FragColor = vec4(c * (uLayer == 5 || uLayer == 9 ? 1.0 : shade), 1.0);
        #include <colorspace_fragment>
        return;
      }
      albedo = c;
    }

    // ---- lighting ----
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 L = normalize(uSunDir);
    float NdotL = max(dot(N, L), 0.0);
    float shadow = mix(1.0, sunShadow(uv, h), clamp(vRise, 0.0, 1.0));
    float ao = mix(1.0, masks.a, uOcclusion);
    vec3 ambient = mix(uGroundColor, uSkyColor, N.y * 0.5 + 0.5) * ao;
    vec3 Hh = normalize(L + V);
    float a = rough * rough, a2 = a * a;
    float NdotH = max(dot(N, Hh), 0.0), NdotV = max(dot(N, V), 1e-3);
    float D = a2 / (PI * pow(NdotH * NdotH * (a2 - 1.0) + 1.0, 2.0));
    float k = (rough + 1.0) * (rough + 1.0) / 8.0;
    float G = (NdotL / (NdotL * (1.0 - k) + k)) * (NdotV / (NdotV * (1.0 - k) + k));
    float F = 0.04 + 0.96 * pow(1.0 - max(dot(Hh, V), 0.0), 5.0);
    float spec = D * G * F / max(4.0 * NdotL * NdotV, 1e-3);
    vec3 color = albedo * (uSunColor * NdotL * shadow + ambient) + uSunColor * spec * NdotL * shadow;
    if (water > 0.0) color += water * uSkyColor * (0.04 + 0.96 * pow(1.0 - NdotV, 5.0)) * 0.6;

    // aerial haze: more with distance, less with altitude
    float fog = 1.0 - exp(-dist * uHaze * 0.55 / uWorld * exp(-max(vWorld.y, 0.0) / (uRelief * 1.5)));
    color = mix(color, uHazeColor, clamp(fog, 0.0, 1.0));

    // ---- reveal: painted layout ahead of the ring, a bright front, a fading grid behind it ----
    if (uFx > 0.0) {
      float e = length(uv - 0.5) * 1.4142 + (fbm(uv * 12.0) - 0.5) * 0.06 - uReveal;   // > 0: not reached yet
      float front = exp(-e * e / 0.00010);
      if (e > 0.0) {
        vec3 sk = texture2D(tSketch, uv).rgb + front * vec3(1.0, 0.9, 0.55);
        gl_FragColor = vec4(sk, 1.0);
        #include <colorspace_fragment>
        return;
      }
      vec2 cell = abs(fract(uv * 40.0) - 0.5);
      float grid = 1.0 - smoothstep(0.0, 0.03, min(cell.x, cell.y));
      float trail = 1.0 - smoothstep(0.0, 0.26, -e);
      color += (front * 14.0 + trail * trail * grid * 2.6) * vec3(1.0, 0.78, 0.25) / max(uExposure, 0.05);
    }

    gl_FragColor = vec4(color * uExposure, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
