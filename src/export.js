// Exporta una ruta como infografía de perfil (PNG): título, tabla de distancias, perfil de altura con los puntos de la ruta.
import { POI_TYPES } from './markers.js';
import { fmtTime } from './profile.js';

const W = 1800, FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif', EMOJI = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
const GREEN = '#0e5a30', LIGHT = '#d3e8cd', TREE = '#5c9a58';
const f1 = (n) => n.toFixed(1).replace('.', ',');
const thou = (n) => Math.round(n).toLocaleString('en-US');

const hash = (a, b = 0) => { let h = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

function fit(g, text, maxW) {
  if (g.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 3 && g.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}

/** paradas para el gráfico: las del recorrido y siempre el inicio y el fin */
function stopsFor(route, prof) {
  const stops = prof.stops.map((s) => ({ ...s }));
  const eleAt = (km) => prof.pts[Math.min(prof.pts.length - 1, Math.round(km / 0.05))].ele;
  if (!stops.some((s) => s.km < 0.25)) stops.unshift({ name: 'Inicio', type: 'start', km: 0, ele: Math.round(prof.pts[0].ele) });
  if (!stops.some((s) => s.km > prof.total - 0.25)) stops.push({ name: 'Fin', type: 'end', km: prof.total, ele: Math.round(prof.pts.at(-1).ele) });
  for (const s of stops) if (s.ele == null) s.ele = Math.round(eleAt(s.km));
  return stops.sort((a, b) => a.km - b.km);
}

export function renderProfileImage(route, prof) {
  const stops = stopsFor(route, prof);
  const legs = [];
  for (let i = 1; i < stops.length; i++) legs.push({ from: stops[i - 1], to: stops[i], km: stops[i].km - stops[i - 1].km });
  const showLegs = legs.length <= 9;
  const tableRows = (showLegs ? legs.length : 0) + 1;

  const canvas = document.createElement('canvas');
  const g0 = canvas.getContext('2d');

  // ---- medidas ----
  const bandTop = 270, rowH = 42, tableH = 64 + tableRows * rowH;
  const chartTop = bandTop + Math.max(tableH, 270) + 40, chartH = 820, chartBottom = chartTop + chartH;
  const H = chartBottom + 210;
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  const cx0 = 170, cx1 = W - 100, cw = cx1 - cx0;

  // ---- fondo y título ----
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = '#111'; g.font = `800 64px ${FONT}`;
  g.fillText(fit(g, `Perfil de la ruta ${route.name}`, W - 120), 60, 100);
  g.fillStyle = GREEN; g.fillRect(60, 118, W - 120, 6);
  g.fillStyle = '#222'; g.font = `600 30px ${FONT}`;
  g.fillText('Desplazamiento vertical y horizontal en metros', 60, 175);

  // leyenda (solo los tipos que aparecen)
  const types = [...new Set(stops.map((s) => s.type))];
  g.font = `500 26px ${FONT}`;
  let lx = 60;
  for (const t of types) {
    const d = POI_TYPES[t] ?? POI_TYPES.rest;
    g.font = `28px ${EMOJI}`; g.fillStyle = '#000'; g.fillText(d.icon, lx, 228);
    g.font = `500 26px ${FONT}`; g.fillText(d.label, lx + 42, 227);
    lx += 42 + g.measureText(d.label).width + 40;
  }

  // ---- tabla de distancias ----
  const tx = 60, tw = 820;
  g.fillStyle = '#fbefc4'; g.fillRect(tx, bandTop, tw, tableH);
  g.fillStyle = '#f2d977'; g.fillRect(tx, bandTop, tw, 50);
  g.fillStyle = '#222'; g.font = `800 28px ${FONT}`; g.fillText('Distancias importantes', tx + 20, bandTop + 35);
  let ry = bandTop + 50;
  g.font = `500 25px ${FONT}`;
  const rowLine = (a, b, bold = false) => {
    g.strokeStyle = '#e1cd8a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(tx, ry); g.lineTo(tx + tw, ry); g.stroke();
    g.fillStyle = '#222'; g.font = `${bold ? 800 : 500} 25px ${FONT}`;
    g.textAlign = 'left'; g.fillText(fit(g, a, tw - 190), tx + 20, ry + 29);
    g.textAlign = 'right'; g.fillText(b, tx + tw - 20, ry + 29); g.textAlign = 'left';
    ry += rowH;
  };
  if (showLegs) for (const l of legs) rowLine(`${l.from.name} – ${l.to.name}`, `${f1(l.km)} km`);
  rowLine('Total', `${f1(prof.total)} km`, true);

  // estadísticas
  const sx = tx + tw + 50, sw = W - 60 - sx;
  const stat = [['↑', 'Desnivel de subida', `${thou(prof.up)} m`], ['↓', 'Desnivel de bajada', `${thou(prof.down)} m`], ['▲', 'Altitud máxima', `${thou(prof.maxE)} m.s.n.m`], ['▼', 'Altitud mínima', `${thou(prof.minE)} m.s.n.m`], ['⏱', 'Tiempo estimado', fmtTime(prof.hours)]];
  const cw3 = Math.min(280, (sw - 2 * 20) / 3);
  stat.forEach(([ic, lab, val], i) => {
    const col = i % 3, row = Math.floor(i / 3), x = sx + col * (cw3 + 20), y = bandTop + row * 130;
    g.fillStyle = '#eef6ea'; g.fillRect(x, y, cw3, 112);
    g.fillStyle = GREEN; g.font = `800 24px ${FONT}`; g.fillText(`${ic} ${lab}`.replace(/^(.{0})/, ''), x + 14, y + 36);
    g.fillStyle = '#111'; g.font = `800 34px ${FONT}`; g.fillText(val, x + 14, y + 86);
  });

  // ---- escalas del perfil ----
  const lo = Math.floor((prof.minE - 80) / 100) * 100;
  const span0 = prof.maxE - lo;
  const xk = (km) => cx0 + (km / prof.total) * cw;

  // posiciona las etiquetas de los puntos en niveles para que no se pisen
  const layout = (hr) => {
    const hi = prof.maxE + span0 * hr;
    const yE = (e) => chartBottom - ((e - lo) / (hi - lo)) * chartH;
    const last = [-1e9, -1e9, -1e9, -1e9];
    let top = Infinity;
    const items = stops.map((s) => {
      const i = Math.min(prof.pts.length - 1, Math.round(s.km / 0.05));
      const px = xk(s.km), py = yE(prof.pts[i].ele);
      g0.font = `800 26px ${FONT}`;
      const lw = Math.max(g0.measureText(fit(g0, s.name, 300)).width, 170) + 24, left = Math.min(cx1 - lw, Math.max(cx0 - 20, px - lw / 2)), right = left + lw;
      let lvl = last.findIndex((r) => left > r + 20);
      if (lvl < 0) lvl = last.indexOf(Math.min(...last));
      last[lvl] = right;
      const yb = py - 44 - lvl * 128; // base del bloque (texto de altitud)
      top = Math.min(top, yb - 116);
      return { s, px, py, lw, left, yb, lvl };
    });
    return { hi, yE, items, top };
  };
  let hr = 0.35, L = layout(hr);
  for (let k = 0; k < 6 && L.top < chartTop - 10; k++) { hr += 0.12; L = layout(hr); }
  const { yE, items } = L;

  // ---- área del perfil ----
  const path = new Path2D();
  path.moveTo(xk(0), chartBottom);
  prof.pts.forEach((p) => path.lineTo(xk(p.km), yE(p.ele)));
  path.lineTo(xk(prof.total), chartBottom); path.closePath();
  g.fillStyle = LIGHT; g.fill(path);
  g.save(); g.clip(path);
  // bosque de siluetas bajo la línea
  for (let n = 0; n < 150; n++) {
    const x = cx0 + hash(n, 1) * cw, p = prof.pts[Math.min(prof.pts.length - 1, Math.round(((x - cx0) / cw) * prof.total / 0.05))];
    const ground = yE(p.ele), hgt = 110 + hash(n, 2) * 260, w = hgt * (0.32 + hash(n, 3) * 0.12), y0 = Math.min(chartBottom, ground + hgt * (0.1 + hash(n, 4) * 0.5));
    g.fillStyle = hash(n, 5) > 0.5 ? 'rgba(80,140,76,.30)' : 'rgba(55,110,60,.38)';
    g.beginPath();
    for (let t = 0; t < 4; t++) { const ty = y0 - hgt * (t / 4), tw2 = w * (1 - t * 0.2), top = y0 - hgt * ((t + 1.35) / 4); g.moveTo(x - tw2 / 2, ty); g.lineTo(x, top); g.lineTo(x + tw2 / 2, ty); g.closePath(); }
    g.fill();
  }
  g.restore();

  // ---- ejes ----
  g.strokeStyle = '#111'; g.fillStyle = '#111'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(cx0 - 24, chartBottom + 14); g.lineTo(cx0 - 24, chartTop - 30); g.stroke();
  g.beginPath(); g.moveTo(cx0 - 24, chartTop - 44); g.lineTo(cx0 - 32, chartTop - 28); g.lineTo(cx0 - 16, chartTop - 28); g.fill();
  g.beginPath(); g.moveTo(cx0 - 24, chartBottom + 14); g.lineTo(cx1 + 30, chartBottom + 14); g.stroke();
  g.beginPath(); g.moveTo(cx1 + 44, chartBottom + 14); g.lineTo(cx1 + 28, chartBottom + 6); g.lineTo(cx1 + 28, chartBottom + 22); g.fill();
  g.save(); g.translate(60, (chartTop + chartBottom) / 2); g.rotate(-Math.PI / 2);
  g.textAlign = 'center'; g.font = `500 26px ${FONT}`; g.fillText('Desplazamiento vertical (Altímetro)', 0, 0); g.restore();
  g.textAlign = 'center'; g.font = `500 26px ${FONT}`; g.fillText('Desplazamiento horizontal (Planímetro)', (cx0 + cx1) / 2, chartBottom + 96);
  // marcas de distancia y de altitud
  g.font = `500 22px ${FONT}`; g.fillStyle = '#444';
  const stepK = prof.total > 60 ? 10 : prof.total > 25 ? 5 : prof.total > 10 ? 2 : 1;
  for (let k = 0; k <= prof.total; k += stepK) { g.textAlign = 'center'; g.fillText(`${k} km`, xk(k), chartBottom + 42); g.fillRect(xk(k) - 1, chartBottom + 14, 2, 8); }
  const stepE = (L.hi - lo) > 2000 ? 500 : (L.hi - lo) > 900 ? 200 : 100;
  g.textAlign = 'right';
  for (let e = Math.ceil(lo / stepE) * stepE; e <= prof.maxE + stepE * 0.6; e += stepE) { const y = yE(e); if (y < chartTop - 10 || y > chartBottom) continue; g.fillText(`${thou(e)}`, cx0 - 36, y + 7); g.fillRect(cx0 - 24, y - 1, 8, 2); }

  // ---- línea del perfil ----
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath(); prof.pts.forEach((p, i) => (i ? g.lineTo(xk(p.km), yE(p.ele)) : g.moveTo(xk(p.km), yE(p.ele))));
  g.strokeStyle = '#fff'; g.lineWidth = 14; g.stroke();
  g.strokeStyle = GREEN; g.lineWidth = 8; g.stroke();

  // ---- puntos de la ruta ----
  for (const it of items) {
    const d = POI_TYPES[it.s.type] ?? POI_TYPES.rest;
    g.strokeStyle = 'rgba(14,90,48,.55)'; g.lineWidth = 2; g.setLineDash([6, 6]);
    g.beginPath(); g.moveTo(it.px, it.py - 14); g.lineTo(it.px, it.yb + 10); g.stroke(); g.setLineDash([]);
    // texto: icono, nombre y altitud (con halo blanco para que se lea sobre el bosque)
    const cxm = Math.min(cx1 - it.lw / 2, Math.max(cx0 - 20 + it.lw / 2, it.px));
    g.textAlign = 'center';
    g.font = `800 26px ${FONT}`; g.lineWidth = 7; g.strokeStyle = 'rgba(255,255,255,.95)'; g.fillStyle = '#111';
    const name = fit(g, it.s.name, 300);
    g.strokeText(name, cxm, it.yb - 32); g.fillText(name, cxm, it.yb - 32);
    g.font = `600 24px ${FONT}`; g.fillStyle = '#222';
    const el = `${thou(it.s.ele)} m.s.n.m`;
    g.strokeText(el, cxm, it.yb); g.fillText(el, cxm, it.yb);
    g.beginPath(); g.arc(cxm, it.yb - 84, 25, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 4; g.strokeStyle = d.color; g.stroke();
    g.font = `30px ${EMOJI}`; g.fillStyle = '#000'; g.textBaseline = 'middle'; g.fillText(d.icon, cxm, it.yb - 82); g.textBaseline = 'alphabetic';
    // marcador sobre la línea
    g.fillStyle = '#fff'; g.strokeStyle = GREEN; g.lineWidth = 5;
    g.fillRect(it.px - 12, it.py - 12, 24, 24); g.strokeRect(it.px - 12, it.py - 12, 24, 24);
  }

  // ---- pie ----
  g.textAlign = 'left'; g.fillStyle = '#333'; g.font = `500 21px ${FONT}`;
  g.fillText('Fuente: elevación AWS Terrain Tiles; ruta y puntos © colaboradores de OpenStreetMap (ODbL) o registro del recorrido · Rutas DR', 60, H - 50);
  g.textAlign = 'right'; g.fillText(`${f1(prof.total)} km · ↑${thou(prof.up)} m ↓${thou(prof.down)} m`, W - 60, H - 50);
  return canvas;
}

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ruta';

/** genera la infografía y la descarga como PNG */
export function exportProfileImage(route, prof) {
  const canvas = renderProfileImage(route, prof);
  return new Promise((resolve) => canvas.toBlob((blob) => {
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `perfil-${slug(route.name)}.png`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    resolve(canvas);
  }, 'image/png'));
}
