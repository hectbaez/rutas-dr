// Perfil de elevación de una ruta: cálculo (desde el DEM cargado) y dibujo en canvas.
import { POI_TYPES } from './markers.js';

const R = Math.PI / 180;
const hav = (a, b) => {
  const dl = (b[1] - a[1]) * R, dn = (b[0] - a[0]) * R;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * R) * Math.cos(b[1] * R) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

// elevación bilineal sobre la cuadrícula del terreno (el vértice (i,j) está en el centro de la celda i+.5, j+.5)
function elevAt({ N, elev }, fx, fy) {
  const gx = Math.min(N - 1.001, Math.max(0, fx - 0.5)), gy = Math.min(N - 1.001, Math.max(0, fy - 0.5));
  const i = Math.floor(gx), j = Math.floor(gy), tx = gx - i, ty = gy - j;
  const a = elev[j * N + i], b = elev[j * N + i + 1], c = elev[(j + 1) * N + i], d = elev[(j + 1) * N + i + 1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

const STEP_KM = 0.05;
const NAISMITH = { kmh: 5, upMh: 600 }; // 1 h por 5 km + 1 h por 600 m de subida

export function fmtTime(h) {
  const m = Math.round(h * 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

/** @returns perfil con muestras cada 50 m, totales y tramos entre puntos de la ruta */
export function computeProfile(route, terrain) {
  const track = route.track;
  if (!track?.length) return null;
  // remuestrear a pasos regulares de distancia
  const raw = [];
  let acc = 0, next = 0;
  raw.push({ km: 0, ll: track[0] });
  for (let i = 1; i < track.length; i++) {
    const d = hav(track[i - 1], track[i]);
    while (acc + d >= next + STEP_KM) {
      next += STEP_KM;
      const t = (next - acc) / d;
      raw.push({ km: next, ll: [track[i - 1][0] + (track[i][0] - track[i - 1][0]) * t, track[i - 1][1] + (track[i][1] - track[i - 1][1]) * t] });
    }
    acc += d;
  }
  raw.push({ km: acc, ll: track.at(-1) });

  // rutas propias: altura medida por el dispositivo (altímetro), interpolada a lo largo del recorrido
  let eleAt = null;
  if (route.trackEle?.length === track.length) {
    const cumT = [0];
    for (let i = 1; i < track.length; i++) cumT.push(cumT[i - 1] + hav(track[i - 1], track[i]));
    let k = 0;
    eleAt = (km) => {
      while (k < cumT.length - 2 && cumT[k + 1] < km) k++;
      const a = cumT[k], b = cumT[k + 1], t = b > a ? Math.min(1, Math.max(0, (km - a) / (b - a))) : 0;
      return route.trackEle[k] + (route.trackEle[k + 1] - route.trackEle[k]) * t;
    };
  }
  const pts = raw.map((p) => {
    const [fx, fy] = terrain.toCell(...p.ll);
    return { km: p.km, fx, fy, ele: eleAt ? eleAt(p.km) : elevAt(terrain, fx, fy) };
  });
  // suavizar (ventana de ±3 muestras ≈ ±150 m) para quitar ruido del DEM
  const sm = pts.map((p, i) => {
    let s = 0, n = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(pts.length - 1, i + 3); k++) { s += pts[k].ele; n++; }
    return { ...p, ele: s / n };
  });

  const span = (k0, k1) => {
    let up = 0, down = 0;
    for (let i = 1; i < sm.length; i++) {
      if (sm[i].km <= k0 || sm[i - 1].km >= k1) continue;
      const d = sm[i].ele - sm[i - 1].ele;
      if (d > 0) up += d; else down -= d;
    }
    const km = k1 - k0;
    return { km, up, down, hours: km / NAISMITH.kmh + up / NAISMITH.upMh };
  };

  const total = sm.at(-1).km;
  const stops = [...route.pois].sort((a, b) => a.km - b.km);
  const legs = [];
  for (let i = 1; i < stops.length; i++) legs.push({ from: stops[i - 1], to: stops[i], ...span(stops[i - 1].km, stops[i].km) });

  const eles = sm.map((p) => p.ele);
  let total3d = 0; // longitud real sobre el terreno (hipotenusa entre muestras)
  for (let i = 1; i < sm.length; i++) total3d += Math.hypot(sm[i].km - sm[i - 1].km, (sm[i].ele - sm[i - 1].ele) / 1000);
  return {
    pts: sm, total, total3d, minE: Math.min(...eles), maxE: Math.max(...eles),
    ...span(0, total), legs, stops,
  };
}

/** Dibuja el perfil. hover = índice de muestra resaltada (o -1). */
export function drawProfile(canvas, prof, hover = -1) {
  const dpr = devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (canvas.width !== W * dpr || canvas.height !== H * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);

  const m = { l: 40, r: 10, t: 22, b: 20 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const lo = Math.floor((prof.minE - 60) / 100) * 100, hi = Math.ceil((prof.maxE + 60) / 100) * 100;
  const x = (km) => m.l + (km / prof.total) * pw;
  const y = (e) => m.t + (1 - (e - lo) / (hi - lo)) * ph;

  // rejilla
  g.font = '10px "Courier New", monospace';
  g.textBaseline = 'middle'; g.textAlign = 'right';
  const stepE = hi - lo > 1500 ? 500 : 200;
  for (let e = Math.ceil(lo / stepE) * stepE; e <= hi; e += stepE) {
    g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(m.l, y(e)); g.lineTo(W - m.r, y(e)); g.stroke();
    g.fillStyle = '#aaa'; g.fillText(e + ' m', m.l - 4, y(e));
  }
  g.textAlign = 'center'; g.textBaseline = 'top';
  const stepK = prof.total > 40 ? 10 : prof.total > 14 ? 5 : 2;
  for (let k = 0; k <= prof.total; k += stepK) { g.fillStyle = '#aaa'; g.fillText(k + ' km', x(k), H - m.b + 4); }

  // área + línea
  const grad = g.createLinearGradient(0, m.t, 0, m.t + ph);
  grad.addColorStop(0, 'rgba(110,160,70,.85)'); grad.addColorStop(1, 'rgba(70,95,50,.35)');
  g.beginPath(); g.moveTo(x(0), y(lo));
  prof.pts.forEach((p) => g.lineTo(x(p.km), y(p.ele)));
  g.lineTo(x(prof.total), y(lo)); g.closePath(); g.fillStyle = grad; g.fill();
  g.beginPath(); prof.pts.forEach((p, i) => (i ? g.lineTo(x(p.km), y(p.ele)) : g.moveTo(x(p.km), y(p.ele))));
  g.strokeStyle = '#d6f0b0'; g.lineWidth = 1.6; g.stroke();

  // puntos de la ruta
  for (const s of prof.stops) {
    const t = POI_TYPES[s.type], i = Math.min(prof.pts.length - 1, Math.round(s.km / STEP_KM));
    const px = x(s.km), py = y(prof.pts[i].ele);
    g.strokeStyle = 'rgba(255,255,255,.25)'; g.setLineDash([2, 3]);
    g.beginPath(); g.moveTo(px, py); g.lineTo(px, m.t + ph); g.stroke(); g.setLineDash([]);
    g.fillStyle = t.color; g.strokeStyle = '#111'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(px, py, 4.5, 0, Math.PI * 2); g.fill(); g.stroke();
  }

  // cursor
  if (hover >= 0) {
    const p = prof.pts[hover];
    g.strokeStyle = '#fff'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x(p.km), m.t); g.lineTo(x(p.km), m.t + ph); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x(p.km), y(p.ele), 4, 0, Math.PI * 2); g.fill();
  }
  return { indexAt: (px) => Math.max(0, Math.min(prof.pts.length - 1, Math.round(((px - m.l) / pw) * prof.total / STEP_KM))) };
}

/** pendiente (%) alrededor de una muestra */
export function gradeAt(prof, i) {
  const a = prof.pts[Math.max(0, i - 4)], b = prof.pts[Math.min(prof.pts.length - 1, i + 4)];
  return ((b.ele - a.ele) / ((b.km - a.km) * 1000)) * 100;
}
