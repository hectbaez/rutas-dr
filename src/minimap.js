// Minimapa: vista cenital del terreno con relieve sombreado, ríos, ruta, puntos y la cámara.
// Clic o arrastre sobre el minimapa para navegar (en el recorrido guiado salta a ese punto del sendero).
import { POI_TYPES } from './markers.js';

const RAMP = [
  [0, [216, 201, 143]], [10, [126, 165, 70]], [600, [111, 154, 61]], [1100, [85, 132, 58]],
  [1700, [61, 108, 49]], [2300, [46, 90, 51]], [2850, [86, 106, 67]], [3100, [125, 122, 98]],
];
function ramp(e) {
  if (e <= RAMP[0][0]) return RAMP[0][1];
  for (let i = 1; i < RAMP.length; i++) {
    if (e <= RAMP[i][0]) {
      const t = (e - RAMP[i - 1][0]) / (RAMP[i][0] - RAMP[i - 1][0]), a = RAMP[i - 1][1], b = RAMP[i][1];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
  }
  return RAMP.at(-1)[1];
}

export function createMinimap({ canvas, onPick }) {
  const ctx = canvas.getContext('2d');
  let m = null, dragging = false;

  /** Prepara la imagen base (relieve sombreado + ríos) y las capas de la ruta. */
  function setup({ terrain, route, markers, landmarks, valleys = [] }) {
    const { N, cellM, elev, toCell } = terrain;
    const base = document.createElement('canvas'); base.width = base.height = N;
    const g = base.getContext('2d'), img = g.createImageData(N, N);
    const at = (i, j) => elev[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const e = at(i, j), o = (j * N + i) * 4;
        // sombreado con luz desde el noroeste
        const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * cellM), dy = (at(i, j + 1) - at(i, j - 1)) / (2 * cellM);
        const shade = Math.min(1.35, Math.max(0.35, 0.78 + 1.1 * ((dx + dy) / Math.SQRT2)));
        const c = e <= 0.5 ? [58, 120, 196] : ramp(e);
        img.data[o] = Math.min(255, c[0] * shade); img.data[o + 1] = Math.min(255, c[1] * shade); img.data[o + 2] = Math.min(255, c[2] * shade); img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    // ríos
    g.strokeStyle = 'rgba(80,160,235,0.95)'; g.lineJoin = 'round';
    for (const w of route.water ?? []) {
      g.lineWidth = w.type === 'river' ? 1.6 : 0.8;
      g.beginPath();
      w.line.forEach((ll, k) => { const [x, y] = toCell(...ll); k ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke();
    }
    m = {
      N, base,
      track: (route.track?.length ? route.track : route.segments.flat()).map((ll) => toCell(...ll)),
      pois: markers.items.map((it) => ({ x: it.position.x, y: it.position.z, color: POI_TYPES[it.poi.type]?.color ?? '#fff' })),
      zones: valleys.map((v) => ({ x: v.position.x, y: v.position.z, r: v.radiusCells })),
      peaks: landmarks.map((l) => ({ x: l.position.x, y: l.position.z })),
    };
    const dpr = devicePixelRatio || 1;
    const size = Math.round(canvas.clientWidth * dpr) || 200;
    if (canvas.width !== size) { canvas.width = canvas.height = size; }
  }

  /** view: { x, z } posición de la cámara en celdas; yaw (rad, 0 = hacia +z); hfov (rad); target: {x,z}|null */
  function draw(view) {
    if (!m) return;
    const W = canvas.width, s = W / m.N;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(m.base, 0, 0, W, W);

    // valles: disco amarillo-verdoso con borde punteado
    for (const z of m.zones) {
      ctx.fillStyle = 'rgba(222,244,120,.30)'; ctx.strokeStyle = 'rgba(244,255,160,.95)'; ctx.lineWidth = 1.4 * (W / 200); ctx.setLineDash([3 * (W / 200), 2.5 * (W / 200)]);
      ctx.beginPath(); ctx.arc(z.x * s, z.y * s, Math.max(3, z.r * s), 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
    }
    // ruta
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(20,12,4,.7)'; ctx.lineWidth = 4.2 * (W / 200);
    ctx.beginPath(); m.track.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s))); ctx.stroke();
    ctx.strokeStyle = '#ff9a2e'; ctx.lineWidth = 2.4 * (W / 200);
    ctx.beginPath(); m.track.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s))); ctx.stroke();

    // cumbres (triángulos) y puntos de la ruta
    const k = W / 200;
    for (const p of m.peaks) {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#7a1c14'; ctx.lineWidth = 1.5 * k;
      ctx.beginPath(); ctx.moveTo(p.x * s, p.y * s - 6 * k); ctx.lineTo(p.x * s + 5 * k, p.y * s + 4 * k); ctx.lineTo(p.x * s - 5 * k, p.y * s + 4 * k); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    for (const p of m.pois) {
      ctx.fillStyle = p.color; ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5 * k;
      ctx.beginPath(); ctx.arc(p.x * s, p.y * s, 3.4 * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // punto de mira de la órbita
    if (view.target) {
      const tx = view.target.x * s, ty = view.target.z * s;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * k;
      ctx.beginPath(); ctx.moveTo(tx - 5 * k, ty); ctx.lineTo(tx + 5 * k, ty); ctx.moveTo(tx, ty - 5 * k); ctx.lineTo(tx, ty + 5 * k); ctx.stroke();
    }
    // cámara: cuña de visión + punto
    const cx = view.x * s, cy = view.z * s, L = 34 * k;
    ctx.fillStyle = 'rgba(255,255,255,.32)'; ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1 * k;
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, L, Math.atan2(Math.cos(view.yaw), Math.sin(view.yaw)) - view.hfov, Math.atan2(Math.cos(view.yaw), Math.sin(view.yaw)) + view.hfov);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = 2 * k;
    ctx.beginPath(); ctx.arc(cx, cy, 4 * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  const cell = (e) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * m.N, ((e.clientY - r.top) / r.height) * m.N];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!m) return;
    dragging = true; canvas.setPointerCapture(e.pointerId);
    onPick(...cell(e), { drag: false });
  });
  canvas.addEventListener('pointermove', (e) => { if (dragging && m) onPick(...cell(e), { drag: true }); });
  const end = () => { dragging = false; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  return { setup, draw };
}
