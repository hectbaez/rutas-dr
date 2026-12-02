// Terreno "realista": malla suave con colores por altura/pendiente, árboles instanciados y sendero dibujado sobre el relieve.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function hash(i, j, k = 0) {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const col = (hex) => new THREE.Color(hex);

// Rampa de color por elevación (m)
const RAMP = [
  [0, col('#cdbf8a')], [10, col('#628a3a')], [600, col('#587c34')], [1100, col('#4a6c30')],
  [1700, col('#395a2b')], [2300, col('#2d4a2c')], [2850, col('#525c3d')], [3100, col('#76735f')],
];
const ROCK = col('#7b766c');
const PATH = col('#b08d5c');
const MEADOW = col('#93a851');
const LITTER = col('#4b3d28'); // hojarasca y tierra bajo el bosque
const PATH_NATURAL = '#c4a674';
const WATER = col('#3b78c4');
const tmp = new THREE.Color();
function rampColor(e, out) {
  if (e <= RAMP[0][0]) return out.copy(RAMP[0][1]);
  for (let i = 1; i < RAMP.length; i++) {
    if (e <= RAMP[i][0]) {
      const t = (e - RAMP[i - 1][0]) / (RAMP[i][0] - RAMP[i - 1][0]);
      return out.copy(RAMP[i - 1][1]).lerp(RAMP[i][1], t);
    }
  }
  return out.copy(RAMP[RAMP.length - 1][1]);
}

function makeFlowTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 16;
  const g = c.getContext('2d');
  g.fillStyle = '#5ea6df'; g.fillRect(0, 0, 64, 16);
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 7; i++) g.fillRect((i * 29 + (i % 3) * 11) % 60, 3 + ((i * 5) % 10), 8 + (i % 3) * 3, 1.5);
  g.fillStyle = 'rgba(20,70,130,0.35)'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 14, 64, 2); // orillas
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ruido de valor suave (para microrelieve y variación de color)
function vnoise(x, y, seed) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(i, j, seed), b = hash(i + 1, j, seed), c = hash(i, j + 1, seed), d = hash(i + 1, j + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

// interpolación bicúbica (Catmull-Rom) sobre una cuadrícula N×N
const cubic = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
function bicubic(arr, N, gx, gy) {
  const i = Math.floor(gx), j = Math.floor(gy), tx = gx - i, ty = gy - j;
  const at = (ii, jj) => arr[Math.min(N - 1, Math.max(0, jj)) * N + Math.min(N - 1, Math.max(0, ii))];
  const c = [];
  for (let m = -1; m <= 2; m++) c.push(cubic(at(i - 1, j + m), at(i, j + m), at(i + 1, j + m), at(i + 2, j + m), tx));
  return cubic(c[0], c[1], c[2], c[3], ty);
}

// ruido periódico (lattice de P celdas) para una textura de grano que se repite sin costuras
function pnoise(x, y, P, seed) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hash(((a % P) + P) % P, ((b % P) + P) % P, seed);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}
function makeDetailTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4;
    const coarse = 0.6 * pnoise(x / 16, y / 16, 16, 21) + 0.4 * pnoise(x / 6, y / 6, 43, 22);
    const fine = 0.5 * pnoise(x / 3, y / 3, 85, 23) + 0.5 * hash(x, y, 24);
    img.data[o] = coarse * 255; img.data[o + 1] = fine * 255; img.data[o + 2] = 128; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function blur(src, N) {
  const a = new Float32Array(N * N), b = new Float32Array(N * N);
  const at = (arr, i, j) => arr[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) a[j * N + i] = (at(src, i - 1, j) + 2 * at(src, i, j) + at(src, i + 1, j)) / 4;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) b[j * N + i] = (at(a, i, j - 1) + 2 * at(a, i, j) + at(a, i, j + 1)) / 4;
  return b;
}

/** desplaza cada vértice de forma irregular pero determinista (los vértices coincidentes se mueven igual: sin grietas) */
function jitter(g, amp, seed = 1) {
  const p = g.attributes.position, q = (v) => Math.round(v * 400);
  for (let k = 0; k < p.count; k++) {
    const x = p.getX(k), y = p.getY(k), z = p.getZ(k), ix = q(x), iy = q(y), iz = q(z);
    p.setXYZ(k, x + (hash(ix, iy, seed) - 0.5) * 2 * amp, y + (hash(iz, ix, seed + 7) - 0.5) * 2 * amp * 0.7, z + (hash(iy, iz, seed + 13) - 0.5) * 2 * amp);
  }
  g.computeVertexNormals();
  return g;
}

function treeGeometries() {
  // color por vértice: oscurece hacia abajo/adentro (sombra propia del follaje) y añade manchas de luz y sombra como en un dosel real
  const paint = (g, c, { y0 = 0.2, y1 = 1.2, lo = 0.55, patch = 0.22, seed = 5 } = {}) => {
    const n = g.attributes.position.count, arr = new Float32Array(n * 3), pos = g.attributes.position;
    for (let k = 0; k < n; k++) {
      const y = pos.getY(k), t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
      const ix = Math.round(pos.getX(k) * 300), iz = Math.round(pos.getZ(k) * 300), iy = Math.round(y * 300);
      const f = (lo + (1 - lo) * t) * (1 - patch + 2 * patch * hash(ix, iz, seed + iy));
      arr[k * 3] = c.r * f; arr[k * 3 + 1] = c.g * f; arr[k * 3 + 2] = c.b * f;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  };
  const trunkC = col('#4a3320'), leaf = col('#ffffff');
  const trunk = (h, r0 = 0.03, r1 = 0.055) => paint(new THREE.CylinderGeometry(r0, r1, h, 5, 1, true).translate(0, h / 2, 0), trunkC, { patch: 0.15, lo: 0.8, y1: 1 });
  // conífera: varios pisos de ramas, con ramas irregulares, cada piso girado y más estrecho hacia la copa
  const tier = (r, h, y, rot, seed) => paint(jitter(new THREE.ConeGeometry(r, h, 7, 1, true).rotateY(rot).translate(0, y + h / 2, 0), r * 0.13, seed), leaf, { y0: y, y1: y + h * 0.9, lo: 0.5, patch: 0.2, seed });
  const pine = mergeGeometries([
    trunk(0.34), tier(0.40, 0.42, 0.14, 0.0, 11), tier(0.34, 0.42, 0.34, 0.6, 12), tier(0.28, 0.42, 0.54, 1.1, 13),
    tier(0.21, 0.40, 0.74, 0.3, 14), tier(0.14, 0.38, 0.93, 0.9, 15),
  ].map((g) => g.toNonIndexed()));
  // frondoso: tronco con ramas y copa formada por varios bultos irregulares
  const blob = (r, x, y, z, seed) => paint(jitter(new THREE.IcosahedronGeometry(r, 0).scale(1, 0.82, 1).translate(x, y, z), r * 0.2, seed), leaf, { y0: 0.4, y1: 1.1, lo: 0.5, patch: 0.26, seed });
  const branch = (x, z, tilt) => { const g = new THREE.CylinderGeometry(0.012, 0.022, 0.26, 4).translate(0, 0.13, 0); g.rotateZ(tilt).rotateY(Math.atan2(x, z)); return paint(g.translate(0, 0.38, 0), trunkC, { patch: 0.1, lo: 0.8, y1: 1 }); };
  const broad = mergeGeometries([
    trunk(0.56, 0.028, 0.06), branch(1, 0, 0.9), branch(-0.6, 0.8, 0.9),
    blob(0.3, 0, 0.82, 0, 21), blob(0.25, 0.22, 0.64, 0.08, 22), blob(0.24, -0.2, 0.68, -0.12, 23), blob(0.2, 0.05, 0.62, -0.22, 24), blob(0.19, -0.05, 1.0, 0.1, 25),
  ].map((g) => g.toNonIndexed()));
  return { pine, broad };
}

function understoryGeometries() {
  return {
    // arbusto: bultos pequeños e irregulares, más bajos que anchos
    bush: jitter(new THREE.IcosahedronGeometry(1, 1).scale(1, 0.55, 1).translate(0, 0.2, 0), 0.22, 31),
    rock: jitter(new THREE.DodecahedronGeometry(1, 0).scale(1, 0.7, 0.85), 0.16, 41),
  };
}

/**
 * @param detail  subdivisión del terreno: cada celda del DEM se divide en detail×detail (malla más fina y suave)
 * @returns {{mesh: THREE.Group, N, minLevel, maxLevel, minElev, maxElev, trees, hAt, setPathHighlight, tick}}
 */
export function buildSmoothMesh(terrain, route, exaggeration = 3, { trees = true, detail = 2, treeDensity = 1, trailRes = 3072 } = {}) {
  const { N, cellM, elev, toCell } = terrain;
  const F = detail, M = (N - 1) * F + 1;
  const e = blur(elev, N);
  const yScale = exaggeration / cellM; // metros -> unidades de mundo
  let minE = Infinity, maxE = -Infinity;
  for (let k = 0; k < N * N; k++) { minE = Math.min(minE, elev[k]); maxE = Math.max(maxE, elev[k]); }

  // ---- trazado del sendero en coordenadas de celda (el recorrido continuo; si falta, los tramos) ----
  const trackCells = (route.track?.length ? [route.track] : route.segments).map((l) => l.map((ll) => toCell(...ll)));
  const samplePath = (fn, step = 0.25) => { // recorre la polilínea cada "step" celdas
    for (const cells of trackCells) {
      for (let p = 1; p < cells.length; p++) {
        const [ax, ay] = cells[p - 1], [bx, by] = cells[p];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
        for (let t = 0; t <= n; t++) fn(ax + ((bx - ax) * t) / n, ay + ((by - ay) * t) / n);
      }
    }
  };

  // proximidad al sendero en la malla fina (para suavizar el relieve y teñir el suelo)
  const pathW = new Float32Array(M * M);
  samplePath((fx, fy) => {
    const a0 = Math.floor((fx - 0.5 - 0.6) * F), a1 = Math.ceil((fx - 0.5 + 0.6) * F);
    const b0 = Math.floor((fy - 0.5 - 0.6) * F), b1 = Math.ceil((fy - 0.5 + 0.6) * F);
    for (let b = Math.max(0, b0); b <= Math.min(M - 1, b1); b++) for (let a = Math.max(0, a0); a <= Math.min(M - 1, a1); a++) {
      const d = Math.hypot(0.5 + a / F - fx, 0.5 + b / F - fy);
      const w = 1 - smoothstep(0.15, 0.6, d);
      if (w > pathW[b * M + a]) pathW[b * M + a] = w;
    }
  });

  // ---- alturas y elevaciones en la malla fina ----
  const Z = new Float32Array(M * M), E = new Float32Array(M * M);
  const Yn = new Float32Array(N * N);
  for (let k = 0; k < N * N; k++) Yn[k] = Math.max(0, e[k]) * yScale;
  let minY = Infinity, maxY = -Infinity;
  for (let b = 0; b < M; b++) {
    for (let a = 0; a < M; a++) {
      const k = b * M + a, gx = a / F, gy = b / F;
      let z = Math.max(0, bicubic(Yn, N, gx, gy));
      const el = Math.max(0, bicubic(e, N, gx, gy));
      // microrelieve (atenuado en el sendero y al nivel del mar)
      if (el > 3) {
        const x = 0.5 + gx, y = 0.5 + gy;
        z += ((vnoise(x * 1.7, y * 1.7, 11) - 0.5) * 0.12 + (vnoise(x * 5.1, y * 5.1, 12) - 0.5) * 0.05) * (1 - pathW[k]);
      }
      Z[k] = z; E[k] = el;
      if (z < minY) minY = z;
      if (z > maxY) maxY = z;
    }
  }
  const baseY = minY - 1.5;

  // altura exacta sobre la malla (misma triangulación que el terreno: (a,c,d) y (a,d,b), diagonal a–d)
  const hAt = (fx, fy) => {
    const gx = Math.min(M - 1.001, Math.max(0, (fx - 0.5) * F)), gy = Math.min(M - 1.001, Math.max(0, (fy - 0.5) * F));
    const i = Math.floor(gx), j = Math.floor(gy), tx = gx - i, ty = gy - j;
    const a = Z[j * M + i], b = Z[j * M + i + 1], c = Z[(j + 1) * M + i], d = Z[(j + 1) * M + i + 1];
    return ty >= tx ? a + tx * (d - c) + ty * (c - a) : a + tx * (b - a) + ty * (d - b);
  };

  // ---- máscaras en la cuadrícula del DEM (árboles, arbustos) ----
  const pathMask = new Float32Array(N * N), pathCell = new Uint8Array(N * N), near = new Float32Array(N * N);
  samplePath((fx, fy) => {
    const i = Math.floor(fx), j = Math.floor(fy);
    if (i < 0 || j < 0 || i >= N || j >= N) return;
    pathCell[j * N + i] = 1;
    for (let dj = -5; dj <= 5; dj++) for (let di = -5; di <= 5; di++) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue;
      const k = jj * N + ii, d = Math.hypot(di, dj);
      if (d <= 1.5) pathMask[k] = Math.max(pathMask[k], di || dj ? 0.25 : 0.5);
      near[k] = Math.max(near[k], 1 - d / 6);
    }
  }, 0.5);
  const slope = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const g = (ii, jj) => e[Math.min(N - 1, Math.max(0, jj)) * N + Math.min(N - 1, Math.max(0, ii))];
    slope[j * N + i] = Math.hypot((g(i + 1, j) - g(i - 1, j)) / (2 * cellM), (g(i, j + 1) - g(i, j - 1)) / (2 * cellM));
  }

  // ---- valles: claros sin árboles, con pradera ----
  // peso 1 en el centro, que baja a 0 pasado el radio (con borde suave); el radio es una aproximación visual
  const valleyAt = (x, y) => {
    let w = 0;
    for (const v of route.valleys ?? []) {
      const [vx, vy] = toCell(v.lon, v.lat), r = (v.radiusKm * 1000) / cellM;
      w = Math.max(w, 1 - smoothstep(0.7 * r, 1.15 * r, Math.hypot(x - vx, y - vy)));
    }
    return w;
  };
  const valleyW = new Float32Array(M * M), valleyCell = new Float32Array(N * N);
  if ((route.valleys ?? []).length) {
    for (let b = 0; b < M; b++) for (let a = 0; a < M; a++) valleyW[b * M + a] = valleyAt(0.5 + a / F, 0.5 + b / F);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) valleyCell[j * N + i] = valleyAt(i + 0.5, j + 0.5);
  }

  // ---- malla del terreno ----
  const pos = new Float32Array(M * M * 3), colors = new Float32Array(M * M * 3), uvs = new Float32Array(M * M * 2);
  const stepM = cellM / F; // metros entre vértices
  const DRY = col('#9a9a4e');
  for (let b = 0; b < M; b++) {
    for (let a = 0; a < M; a++) {
      const k = b * M + a, x = 0.5 + a / F, y = 0.5 + b / F;
      pos[k * 3] = x; pos[k * 3 + 1] = Z[k]; pos[k * 3 + 2] = y;
      uvs[k * 2] = x / N; uvs[k * 2 + 1] = y / N;
      const el = E[k];
      if (el <= 0.5) tmp.copy(WATER);
      else {
        const gxm = (E[b * M + Math.min(M - 1, a + 1)] - E[b * M + Math.max(0, a - 1)]) / (2 * stepM);
        const gym = (E[Math.min(M - 1, b + 1) * M + a] - E[Math.max(0, b - 1) * M + a]) / (2 * stepM);
        const sl = Math.hypot(gxm, gym);
        const n1 = vnoise(x * 0.35, y * 0.35, 1), n2 = vnoise(x * 1.3, y * 1.3, 2), n3 = vnoise(x * 4.5, y * 4.5, 3);
        rampColor(el, tmp);
        if (el < 2000) tmp.lerp(DRY, Math.max(0, n1 - 0.55) * 0.9); // parches de pasto seco
        if (el < 2600) tmp.lerp(LITTER, Math.max(0, n3 * 0.6 + n2 * 0.4 - 0.52) * 1.1 * (1 - valleyW[k])); // manchas de hojarasca y tierra
        tmp.lerp(ROCK, Math.min(1, smoothstep(0.5, 1.05, sl) * 0.9 + Math.max(0, n2 - 0.8) * 0.5)); // roca en laderas fuertes
        if (valleyW[k] > 0) tmp.lerp(MEADOW, valleyW[k] * 0.9); // pradera en el claro del valle
        tmp.lerp(PATH, pathW[k] * 0.55);
        tmp.multiplyScalar(0.7 + 0.4 * (0.45 * n1 + 0.3 * n2 + 0.25 * n3));
      }
      colors[k * 3] = tmp.r; colors[k * 3 + 1] = tmp.g; colors[k * 3 + 2] = tmp.b;
    }
  }
  const idx = new Uint32Array((M - 1) * (M - 1) * 6);
  let q = 0;
  for (let b = 0; b < M - 1; b++) for (let a = 0; a < M - 1; a++) {
    const i0 = b * M + a, i1 = i0 + 1, i2 = i0 + M, i3 = i2 + 1;
    idx[q++] = i0; idx[q++] = i2; idx[q++] = i3; idx[q++] = i0; idx[q++] = i3; idx[q++] = i1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();

  // sendero: textura transparente dibujada con el recorrido continuo y mezclada en el propio material del terreno.
  // Usa exactamente los mismos triángulos que el suelo, así que nunca queda enterrado ni se corta.
  const trailTex = makeTrailTexture(trackCells, N, trailRes);
  const hl = { value: 0 };
  const edgeFog = { value: 0 };
  const detailTex = makeDetailTexture();
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, map: trailTex });
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uHL = hl;
    shader.uniforms.uEdge = edgeFog;
    shader.uniforms.uDetail = { value: detailTex };
    shader.uniforms.uTiles = { value: N * 5.0 };
    shader.fragmentShader = 'uniform float uHL;\nuniform float uEdge;\nuniform sampler2D uDetail;\nuniform float uTiles;\n' + shader.fragmentShader
      // en primera persona el borde del mapa se diluye en la niebla del horizonte (sin "vacío" al final del terreno)
      .replace('#include <fog_fragment>', `#include <fog_fragment>
        #ifdef USE_FOG
          vec2 eUv = min( vMapUv, 1.0 - vMapUv );
          float eD = min( eUv.x, eUv.y );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, uEdge * ( 1.0 - smoothstep( 0.0, 0.16, eD ) ) );
        #endif`)
      .replace('#include <map_fragment>', `
        vec4 tr = texture2D( map, vMapUv ); // premultiplicado
        vec3 under = diffuseColor.rgb * ( 1.0 - tr.a );
        diffuseColor.rgb = mix( under + tr.rgb, under + vec3( 1.0, 0.48, 0.08 ) * tr.a, uHL );
        // grano fino repetido: da textura al suelo y al sendero de cerca
        float dn = texture2D( uDetail, vMapUv * uTiles ).r * 0.6 + texture2D( uDetail, vMapUv * uTiles * 4.7 ).g * 0.4;
        diffuseColor.rgb *= 0.7 + 0.55 * dn;`)
      .replace('#include <color_fragment>', `
        #ifdef USE_COLOR
          diffuseColor.rgb *= mix( vColor, vec3( 1.0 ), tr.a );
        #endif`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3( 1.0, 0.34, 0.0 ) * tr.a * uHL * 0.9;');
  };
  const terrainMesh = new THREE.Mesh(geo, terrainMat);
  terrainMesh.castShadow = true;
  terrainMesh.receiveShadow = true;

  // ---- falda (bordes del bloque de terreno) ----
  const sp = [], sc = [], si = [];
  const top = col('#6d5c49'), bottom = col('#2e271f');
  const edge = (pts) => {
    const o = sp.length / 3;
    pts.forEach(([x, y, z]) => {
      sp.push(x, y, z, x, baseY, z);
      sc.push(top.r, top.g, top.b, bottom.r, bottom.g, bottom.b);
    });
    for (let t = 0; t < pts.length - 1; t++) { const a = o + t * 2; si.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  };
  const row = (b) => Array.from({ length: M }, (_, a) => [0.5 + a / F, Z[b * M + a], 0.5 + b / F]);
  const colm = (a) => Array.from({ length: M }, (_, b) => [0.5 + a / F, Z[b * M + a], 0.5 + b / F]);
  edge(row(0)); edge(row(M - 1)); edge(colm(0)); edge(colm(M - 1));
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  sgeo.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
  sgeo.setIndex(si);
  sgeo.computeVertexNormals();
  const skirt = new THREE.Mesh(sgeo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));

  const group = new THREE.Group();
  group.add(terrainMesh, skirt);

  // ---- ríos y arroyos: cintas niveladas con textura de corriente ----
  // Remuestrea una polilínea (en celdas) a pasos uniformes y construye una cinta con UV (u = distancia, v = ancho).
  const makeRibbon = (cells, half, lift) => {
    const STEP = 0.3;
    const pts = [cells[0]];
    let carry = 0;
    for (let p = 1; p < cells.length; p++) {
      const [ax, ay] = cells[p - 1], [bx, by] = cells[p];
      const len = Math.hypot(bx - ax, by - ay);
      if (!len) continue;
      let t = STEP - carry;
      while (t <= len) { pts.push([ax + ((bx - ax) * t) / len, ay + ((by - ay) * t) / len]); t += STEP; }
      carry = len - (t - STEP);
    }
    if (carry > 0.05) pts.push(cells[cells.length - 1]);
    if (pts.length < 2) return null;
    const vp = [], uv = [], vi = [];
    let dist = 0;
    pts.forEach(([x, y], n) => {
      if (n) dist += Math.hypot(x - pts[n - 1][0], y - pts[n - 1][1]);
      const [px, py] = pts[Math.max(0, n - 2)], [qx, qy] = pts[Math.min(pts.length - 1, n + 2)];
      let dx = qx - px, dy = qy - py;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const hc = hAt(x, y) + lift;
      vp.push(x - dy * half, hc, y + dx * half, x + dy * half, hc, y - dx * half);
      uv.push(dist / 2, 0, dist / 2, 1);
      if (n < pts.length - 1) { const a = n * 2; vi.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(vi);
    g.computeVertexNormals();
    const nm = g.attributes.normal; // normales hacia arriba
    for (let k = 0; k < nm.count; k++) if (nm.getY(k) < 0) nm.setXYZ(k, -nm.getX(k), -nm.getY(k), -nm.getZ(k));
    return g;
  };
  const inside = (c) => c[0] > 0.5 && c[1] > 0.5 && c[0] < N - 0.5 && c[1] < N - 0.5;

  const waterCell = new Uint8Array(N * N);
  const flowTex = makeFlowTexture();
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#ffffff', map: flowTex, roughness: 0.25, metalness: 0.05,
    emissive: '#1b4f86', emissiveIntensity: 0.4,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  let waterCount = 0;
  const waterSegs = []; // ax, ay, bx, by, semianchura: para saber si un punto cae sobre el agua
  for (const w of route.water ?? []) {
    const half = w.type === 'river' ? 0.6 : 0.3; // exagerado a propósito, pero sin cubrir el sendero que corre por la orilla
    let run = [];
    const flush = () => {
      const g = run.length > 1 && makeRibbon(run, half, 0.12);
      if (g) { const m = new THREE.Mesh(g, waterMat); m.receiveShadow = true; group.add(m); waterCount++; }
      run = [];
    };
    let prev = null;
    for (const ll of w.line) {
      const c = toCell(...ll);
      if (inside(c)) {
        run.push(c);
        // marcar todas las celdas del tramo (y vecinas si es río) para que no crezca vegetación encima
        const [ax, ay] = prev && inside(prev) ? prev : c;
        if (prev && inside(prev)) waterSegs.push(ax, ay, c[0], c[1], half);
        const steps = Math.max(1, Math.ceil(Math.hypot(c[0] - ax, c[1] - ay) * 2));
        const rad = w.type === 'river' ? 1 : 0;
        for (let t = 0; t <= steps; t++) {
          const i = Math.floor(ax + ((c[0] - ax) * t) / steps), j = Math.floor(ay + ((c[1] - ay) * t) / steps);
          for (let dj = -rad; dj <= rad; dj++) for (let di = -rad; di <= rad; di++) {
            if (i + di >= 0 && j + dj >= 0 && i + di < N && j + dj < N) waterCell[(j + dj) * N + i + di] = 1;
          }
        }
      } else flush();
      prev = c;
    }
    flush();
  }

  // índice espacial de los tramos de agua (casillas de 4 celdas) para consultar rápido
  const BK = 4, buckets = new Map();
  for (let s = 0; s < waterSegs.length; s += 5) {
    const ax = waterSegs[s], ay = waterSegs[s + 1], bx = waterSegs[s + 2], by = waterSegs[s + 3], m = waterSegs[s + 4] + 0.5;
    for (let gx = Math.floor((Math.min(ax, bx) - m) / BK); gx <= Math.floor((Math.max(ax, bx) + m) / BK); gx++) {
      for (let gy = Math.floor((Math.min(ay, by) - m) / BK); gy <= Math.floor((Math.max(ay, by) + m) / BK); gy++) {
        const k = gx * 4096 + gy;
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(s);
      }
    }
  }
  /**
   * Agua más cercana a (fx, fy) —en celdas—: { d: distancia al eje, h: semianchura dibujada, ux, uz: dirección unitaria
   * para alejarse del río }, o null si no hay agua cerca.
   */
  const waterInfo = (fx, fy) => {
    const list = buckets.get(Math.floor(fx / BK) * 4096 + Math.floor(fy / BK));
    if (!list) return null;
    let best = null;
    for (const s of list) {
      const ax = waterSegs[s], ay = waterSegs[s + 1], bx = waterSegs[s + 2], by = waterSegs[s + 3];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((fx - ax) * dx + (fy - ay) * dy) / len2)) : 0;
      const px = fx - (ax + dx * t), pz = fy - (ay + dy * t), d = Math.hypot(px, pz);
      if (!best || d - waterSegs[s + 4] < best.d - best.h) {
        const nl = Math.hypot(dx, dy) || 1;
        best = { d, h: waterSegs[s + 4], ux: d > 1e-4 ? px / d : -dy / nl, uz: d > 1e-4 ? pz / d : dx / nl };
      }
    }
    return best;
  };
  /** true si (fx, fy) queda sobre un río o arroyo (ancho dibujado + un margen para los pies) */
  const isWater = (fx, fy, margin = 0.2) => { const w = waterInfo(fx, fy); return !!w && w.d < w.h + margin; };

  // ---- vegetación ----
  let treeCount = 0;
  const instanced = (geo, list, color, { shadow = true, vertexColors = true } = {}) => {
    if (!list.length) return 0;
    const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors }), list.length);
    const m = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc3 = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    list.forEach(([x, y, z, sx, sy, yaw, r], n) => {
      qt.setFromAxisAngle(up, yaw);
      m.compose(p.set(x, y, z), qt, sc3.set(sx, sy, sx));
      im.setMatrixAt(n, m);
      c.setHSL(color.h + color.hv * r, color.s + color.sv * r, color.l[0] + (color.l[1] - color.l[0]) * r);
      im.setColorAt(n, c);
    });
    im.castShadow = shadow; im.receiveShadow = true;
    group.add(im);
    return list.length;
  };
  if (trees) {
    const { pine, broad } = treeGeometries();
    const { bush, rock } = understoryGeometries();
    const pineList = [], broadList = [], bushList = [], rockList = [];
    for (let j = 1; j < N - 1; j++) {
      for (let i = 1; i < N - 1; i++) {
        const k = j * N + i, el = e[k], sl = slope[k];
        if (el <= 3 || el > 3050 || waterCell[k]) continue;
        const rnd = (t) => hash(i, j, t);
        // sotobosque junto al sendero: arbustos y rocas
        if (near[k] > 0 && !pathCell[k]) {
          const nb = Math.floor(near[k] * 2.6 * Math.min(1, treeDensity + 0.3) * (1 - Math.min(sl, 0.9)) + rnd(70));
          for (let t = 0; t < nb; t++) {
            const fx = i + rnd(71 + t), fy = j + rnd(81 + t), s = 0.1 + 0.2 * rnd(91 + t);
            bushList.push([fx, hAt(fx, fy) - 0.02, fy, s * 0.95, s * 0.85, rnd(101 + t) * 6.28, rnd(111 + t)]);
          }
          if (rnd(121) < 0.18 + sl * 0.5) {
            const fx = i + rnd(122), fy = j + rnd(123), s = 0.06 + 0.16 * rnd(124);
            rockList.push([fx, hAt(fx, fy) + 0.02, fy, s, s, rnd(125) * 6.28, rnd(126)]);
          }
        }
        if (sl > 0.9 || pathMask[k] > 0) continue; // corredor sin árboles a lo largo del sendero
        let dens, pPine;
        if (el > 1700) { dens = 2.6; pPine = 1; }
        else if (el > 1000) { dens = 2.2; pPine = 0.55; }
        else { dens = 1.3; pPine = 0.1; }
        dens *= treeDensity;
        const clump = 0.55 + 0.9 * (0.6 * hash(i >> 3, j >> 3, 7) + 0.4 * hash(i >> 1, j >> 1, 8));
        const n = Math.floor(dens * clump * (1 - sl / 1.0) * (1 - valleyCell[k]) + rnd(9)); // sin árboles dentro del valle
        for (let t = 0; t < n; t++) {
          const fx = i + 0.5 + (rnd(10 + t) - 0.5) * 1.6, fy = j + 0.5 + (rnd(20 + t) - 0.5) * 1.6;
          const s = 0.7 + 0.6 * rnd(30 + t);
          (rnd(40 + t) < pPine ? pineList : broadList).push([fx, hAt(fx, fy) - 0.03, fy, s, s * (0.9 + 0.3 * rnd(60 + t)), rnd(50 + t) * Math.PI * 2, rnd(60 + t)]);
        }
      }
    }
    treeCount += instanced(pine, pineList, { h: 0.37, hv: 0.04, s: 0.42, sv: 0.1, l: [0.17, 0.27] });
    treeCount += instanced(broad, broadList, { h: 0.27, hv: 0.06, s: 0.5, sv: 0.1, l: [0.19, 0.29] });
    instanced(bush, bushList, { h: 0.27, hv: 0.1, s: 0.45, sv: 0.15, l: [0.2, 0.34] }, { shadow: false, vertexColors: false });
    instanced(rock, rockList, { h: 0.08, hv: 0.04, s: 0.06, sv: 0.08, l: [0.3, 0.46] }, { shadow: false, vertexColors: false });
  }

  // resaltar / volver al aspecto natural del sendero
  const setPathHighlight = (on) => { hl.value = on ? 1 : 0; };
  /** primera persona: el borde del terreno se funde con la niebla y se oculta la falda */
  const setEdgeFog = (on) => { edgeFog.value = on ? 1 : 0; skirt.visible = !on; };
  const tick = (dt) => { flowTex.offset.x -= dt * 0.6; };
  return { mesh: group, N, minLevel: baseY, maxLevel: maxY, minElev: minE, maxElev: maxE, trees: treeCount, rivers: waterCount, hAt, isWater, waterInfo, setPathHighlight, setEdgeFog, tick, poleH: 3 };
}

/** Textura transparente (premultiplicada) con el sendero: borde oscuro, camino de tierra y huella central. */
function makeTrailTexture(lines, N, S = 3072) {
  const sc = S / N;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.lineJoin = 'round'; g.lineCap = 'round';
  const stroke = (style, wCells) => {
    g.strokeStyle = style; g.lineWidth = wCells * sc;
    for (const cells of lines) { g.beginPath(); cells.forEach(([x, y], i) => (i ? g.lineTo(x * sc, y * sc) : g.moveTo(x * sc, y * sc))); g.stroke(); }
  };
  stroke('rgba(92,68,40,0.28)', 1.15);   // tierra removida alrededor
  stroke('rgba(150,118,76,0.80)', 0.78);  // borde del camino
  stroke('rgb(192,162,112)', 0.52);       // camino
  stroke('rgba(214,190,144,0.85)', 0.2);  // huella central más clara
  // granulado: piedritas y manchas, solo sobre lo ya dibujado
  g.globalCompositeOperation = 'source-atop';
  for (const cells of lines) {
    for (let p = 1; p < cells.length; p++) {
      const [ax, ay] = cells[p - 1], [bx, by] = cells[p];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * sc / 5));
      for (let t = 0; t < n; t++) {
        for (let k = 0; k < 3; k++) {
          const u = t / n, x = (ax + (bx - ax) * u) * sc + (Math.random() - 0.5) * 0.6 * sc, y = (ay + (by - ay) * u) * sc + (Math.random() - 0.5) * 0.6 * sc;
          const dark = Math.random() < 0.55, a = 0.25 + Math.random() * 0.4, v = dark ? 70 + Math.random() * 40 : 215 + Math.random() * 30;
          g.fillStyle = `rgba(${v},${v * 0.85},${v * 0.65},${a})`;
          g.fillRect(x, y, 1 + Math.random() * 2.2, 1 + Math.random() * 1.6);
        }
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.premultiplyAlpha = true;
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
