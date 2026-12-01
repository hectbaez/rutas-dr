// Convierte la cuadrícula de elevaciones en una malla de bloques (solo caras expuestas).
import * as THREE from 'three';

const C = (hex) => new THREE.Color(hex);
const COLORS = {
  water: C('#3a6fd8'), sand: C('#e3d49a'), grass: C('#6fae3c'), forest: C('#3f8a2e'),
  pine: C('#2f6b3a'), stone: C('#8a8a8a'), dirt: C('#8b5e34'), path: C('#f0a030'),
};

function hash(i, j, k) {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function topType(elev, slope) {
  if (elev <= 0.5) return 'water';
  if (elev < 6) return 'sand';
  if (slope >= 3) return 'stone';
  if (elev < 900) return 'grass';
  if (elev < 1900) return 'forest';
  return 'pine';
}

/**
 * @param terrain  resultado de loadTerrain
 * @param route    {segments:[[lon,lat],...]}
 * @param exaggeration  cuántas veces se exagera el relieve vertical
 */
export function buildVoxelMesh(terrain, route, exaggeration = 3) {
  const { N, cellM, elev, toCell } = terrain;
  const blockM = cellM / exaggeration;

  const level = new Int32Array(N * N);
  let minL = Infinity, maxL = -Infinity, minE = Infinity, maxE = -Infinity;
  for (let k = 0; k < N * N; k++) {
    level[k] = Math.max(0, Math.round(elev[k] / blockM));
    minL = Math.min(minL, level[k]); maxL = Math.max(maxL, level[k]);
    minE = Math.min(minE, elev[k]); maxE = Math.max(maxE, elev[k]);
  }
  const base = minL - 1;

  // Marcar las celdas del sendero
  const path = new Uint8Array(N * N);
  for (const seg of route.segments) {
    for (let p = 1; p < seg.length; p++) {
      const [ax, ay] = toCell(...seg[p - 1]);
      const [bx, by] = toCell(...seg[p]);
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
      for (let t = 0; t <= steps; t++) {
        const i = Math.floor(ax + ((bx - ax) * t) / steps), j = Math.floor(ay + ((by - ay) * t) / steps);
        if (i >= 0 && j >= 0 && i < N && j < N) path[j * N + i] = 1;
      }
    }
  }

  const at = (i, j) => (i < 0 || j < 0 || i >= N || j >= N ? base : level[j * N + i]);
  const pos = [], nor = [], col = [], idx = [];
  const quad = (v, n, color, shade) => {
    const o = pos.length / 3;
    for (const p of v) pos.push(...p);
    for (let q = 0; q < 4; q++) { nor.push(...n); col.push(color.r * shade, color.g * shade, color.b * shade); }
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };

  const DIRS = [[1, 0, [1, 0, 0]], [-1, 0, [-1, 0, 0]], [0, 1, [0, 0, 1]], [0, -1, [0, 0, -1]]];
  let faces = 0;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const h = level[j * N + i];
      const slope = Math.max(Math.abs(at(i + 1, j) - h), Math.abs(at(i - 1, j) - h), Math.abs(at(i, j + 1) - h), Math.abs(at(i, j - 1) - h));
      const type = topType(elev[j * N + i], slope);
      const isPath = path[j * N + i] && type !== 'water';
      const topColor = isPath ? COLORS.path : COLORS[type];

      // cara superior
      quad([[i, h, j], [i, h, j + 1], [i + 1, h, j + 1], [i + 1, h, j]], [0, 1, 0], topColor, 0.92 + hash(i, j, 0) * 0.16); faces++;

      // caras laterales visibles
      for (const [di, dj, n] of DIRS) {
        const nh = at(i + di, j + dj);
        for (let L = nh; L < h; L++) {
          const depth = h - 1 - L;
          const sideBase = type === 'stone' ? COLORS.stone : type === 'sand' ? COLORS.sand : type === 'water' ? COLORS.water
            : (depth < 3 ? COLORS.dirt : COLORS.stone);
          const shade = (di ? 0.78 : 0.66) * (0.94 + hash(i, j, L * 4 + (di + 2) * 3 + dj) * 0.12);
          let v;
          if (di === 1) v = [[i + 1, L, j], [i + 1, L + 1, j], [i + 1, L + 1, j + 1], [i + 1, L, j + 1]];
          else if (di === -1) v = [[i, L, j + 1], [i, L + 1, j + 1], [i, L + 1, j], [i, L, j]];
          else if (dj === 1) v = [[i + 1, L, j + 1], [i + 1, L + 1, j + 1], [i, L + 1, j + 1], [i, L, j + 1]];
          else v = [[i, L, j], [i, L + 1, j], [i + 1, L + 1, j], [i + 1, L, j]];
          quad(v, n, sideBase, shade); faces++;
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  const hAt = (fx, fy) => at(Math.floor(fx), Math.floor(fy));
  return { mesh, N, minLevel: base, maxLevel: maxL, minElev: minE, maxElev: maxE, blockM, faces, hAt, poleH: 3 };
}
