// Rutas propias: lectura de archivos GPX (Apple Watch / Salud, Strava, Wikiloc, Komoot…) y conversión
// a una ruta de la aplicación. Todo ocurre en el navegador: los archivos no se suben a ningún servidor.

const R = Math.PI / 180;
const hav = (a, b) => { // [lon,lat] -> km
  const dl = (b[1] - a[1]) * R, dn = (b[0] - a[0]) * R;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * R) * Math.cos(b[1] * R) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

/** Lee un GPX y devuelve { name, pts:[{lat,lon,ele,t}] } (junta todos los segmentos de todas las pistas). */
export function parseGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('El archivo no es un GPX válido');
  const name = (doc.querySelector('trk > name') ?? doc.querySelector('metadata > name'))?.textContent?.trim() ?? '';
  const pts = [];
  for (const p of doc.querySelectorAll('trkpt')) {
    const lat = parseFloat(p.getAttribute('lat')), lon = parseFloat(p.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const ele = parseFloat(p.querySelector('ele')?.textContent), t = Date.parse(p.querySelector('time')?.textContent ?? '');
    pts.push({ lat, lon, ele: Number.isFinite(ele) ? ele : null, t: Number.isFinite(t) ? t : null });
  }
  if (pts.length < 2) throw new Error('El GPX no tiene una pista con puntos (trkpt)');
  return { name, pts };
}

/**
 * Lectura rápida (sin DOMParser) para mostrar datos de cada archivo en el selector: fecha, distancia, desnivel,
 * velocidad y si empieza dentro de República Dominicana. Pensada para archivos de varios MB.
 */
export function quickStats(text) {
  const pts = [];
  const re = new RegExp('<trkpt([^>]*)>([^]*?)</trkpt>', 'g');
  let m;
  while ((m = re.exec(text))) {
    const lat = parseFloat(/lat="(-?[\d.]+)"/.exec(m[1])?.[1]), lon = parseFloat(/lon="(-?[\d.]+)"/.exec(m[1])?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const ele = parseFloat(/<ele>([^<]*)</.exec(m[2])?.[1]), t = Date.parse(/<time>([^<]*)</.exec(m[2])?.[1] ?? '');
    // (arriba: elevación y hora del punto, si existen)
    pts.push({ lat, lon, ele: Number.isFinite(ele) ? ele : null, t: Number.isFinite(t) ? t : null });
  }
  if (pts.length < 2) return null;
  const s = analyze(pts), hours = (s.movingS ?? s.durationS ?? 0) / 3600;
  const inDR = pts[0].lat > 17.3 && pts[0].lat < 20.1 && pts[0].lon > -72.1 && pts[0].lon < -68.2;
  return { start: s.start, km: s.km, gain: s.gain, durationS: s.durationS, movingS: s.movingS, kmh: hours > 0 ? s.km / hours : null, inDR, points: pts.length };
}

/** Actividad probable según la velocidad media en movimiento (Apple no indica el tipo en el GPX). */
export function guessActivity(st) {
  if (st.kmh == null) return { icon: '❔', label: 'sin hora' };
  if (st.kmh <= 6.5) return { icon: '🥾', label: 'a pie' };
  if (st.kmh <= 14) return { icon: '🏃', label: 'carrera' };
  return { icon: '🚴', label: 'bici o vehículo' };
}
/** ¿parece una caminata de senderismo? (a pie, ≥ 3 km y con desnivel) */
export const looksLikeHike = (st) => !!st && st.kmh != null && st.kmh <= 6.5 && st.km >= 3 && (st.gain ?? 0) >= 150;

/** Distancia, tiempos y desnivel medidos por el dispositivo. */
export function analyze(pts) {
  let km = 0, moving = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = hav([pts[i - 1].lon, pts[i - 1].lat], [pts[i].lon, pts[i].lat]);
    km += d;
    const a = pts[i - 1].t, b = pts[i].t;
    if (a != null && b != null) { const dt = (b - a) / 1000; if (dt > 0 && dt < 120 && (d * 1000) / dt > 0.35) moving += dt; } // en movimiento: > 1,3 km/h
  }
  const t0 = pts.find((p) => p.t != null)?.t, t1 = [...pts].reverse().find((p) => p.t != null)?.t;
  const durationS = t0 != null && t1 != null ? (t1 - t0) / 1000 : null;

  // desnivel: altura suavizada y umbral de 3 m para no contar el ruido del altímetro
  let gain = null, loss = null, minEle = null, maxEle = null;
  if (pts.some((p) => p.ele != null)) {
    let last = pts.find((p) => p.ele != null).ele;
    const e = pts.map((p) => (p.ele != null ? (last = p.ele) : last));
    const sm = e.map((_, i) => { let s = 0, n = 0; for (let k = Math.max(0, i - 3); k <= Math.min(e.length - 1, i + 3); k++) { s += e[k]; n++; } return s / n; });
    let ref = sm[0]; gain = 0; loss = 0;
    for (const v of sm) { if (v - ref > 3) { gain += v - ref; ref = v; } else if (ref - v > 3) { loss += ref - v; ref = v; } }
    minEle = Math.min(...sm); maxEle = Math.max(...sm);
  }
  return { km, durationS, movingS: t0 != null ? moving : null, gain, loss, minEle, maxEle, start: t0 ?? null };
}

/** Paradas largas (≥ 4 min dentro de 30 m): útiles como "puntos de descanso" de tu propia ruta. */
export function findStops(pts, minMinutes = 4, radiusKm = 0.03) {
  const out = [];
  let i = 0;
  while (i < pts.length - 1) {
    if (pts[i].t == null) { i++; continue; }
    const a = [pts[i].lon, pts[i].lat];
    let j = i + 1;
    while (j < pts.length && hav(a, [pts[j].lon, pts[j].lat]) < radiusKm) j++;
    const last = pts[j - 1];
    if (last.t != null && (last.t - pts[i].t) / 60000 >= minMinutes) {
      out.push({ idx: Math.floor((i + j - 1) / 2), minutes: Math.round((last.t - pts[i].t) / 60000) });
      i = j;
    } else i++;
  }
  return out;
}

/** Douglas-Peucker (iterativo) en metros locales; devuelve los índices que se conservan. */
function simplify(pts, tolM) {
  const lat0 = pts[0].lat, kx = 111320 * Math.cos(lat0 * R), ky = 110574;
  const X = pts.map((p) => (p.lon - pts[0].lon) * kx), Y = pts.map((p) => (p.lat - lat0) * ky);
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let dmax = 0, idx = -1;
    const dx = X[b] - X[a], dy = Y[b] - Y[a], L = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * X[i] - dx * Y[i] + X[b] * Y[a] - Y[b] * X[a]) / L;
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax > tolM && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return [...keep].flatMap((k, i) => (k ? [i] : []));
}

const fmtDate = (t) => new Date(t).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtHour = (t) => new Date(t).toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' });

/** Convierte lo leído en una ruta con la misma forma que las del catálogo. */
export function buildRoute({ name, pts }, fileName = '') {
  const stats = analyze(pts);
  const idx = simplify(pts, 5); // 5 m: invisible a esta escala y el trazado ocupa mucho menos al guardarlo
  const sp = idx.map((i) => pts[i]);
  const track = sp.map((p) => [+p.lon.toFixed(5), +p.lat.toFixed(5)]);
  const hasEle = sp.some((p) => p.ele != null);
  let lastEle = sp.find((p) => p.ele != null)?.ele ?? 0;
  const trackEle = hasEle ? sp.map((p) => Math.round(p.ele != null ? (lastEle = p.ele) : lastEle)) : null;

  const cum = [0];
  for (let i = 1; i < track.length; i++) cum.push(cum[i - 1] + hav(track[i - 1], track[i]));
  const lons = track.map((p) => p[0]), lats = track.map((p) => p[1]);
  const bbox = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];

  const km = (i) => +cum[i].toFixed(2);
  const nearest = (lon, lat) => { let bi = 0, bd = Infinity; track.forEach((t, i) => { const d = hav(t, [lon, lat]); if (d < bd) { bd = d; bi = i; } }); return bi; };
  const poi = (type, label, lon, lat, i, ele, note) => ({ name: label, type, note, ele: ele != null ? Math.round(ele) : null, lon, lat, km: km(i), source: 'gps' });

  const pois = [poi('start', 'Inicio', track[0][0], track[0][1], 0, trackEle?.[0], 'Inicio de tu registro')];
  for (const s of findStops(pts).slice(0, 8)) {
    const p = pts[s.idx], i = nearest(p.lon, p.lat);
    if (i > 0 && i < track.length - 1) pois.push(poi('rest', `Parada de ${s.minutes} min`, p.lon, p.lat, i, p.ele, 'Detectada con la hora de tu registro'));
  }
  if (trackEle) {
    const hi = trackEle.indexOf(Math.max(...trackEle));
    if (hi > 3 && hi < track.length - 4) pois.push(poi('summit', 'Punto más alto', track[hi][0], track[hi][1], hi, trackEle[hi], 'Altura medida por tu dispositivo'));
  }
  pois.push(poi('end', 'Final', track.at(-1)[0], track.at(-1)[1], track.length - 1, trackEle?.at(-1), 'Final de tu registro'));
  pois.sort((a, b) => a.km - b.km);

  const base = (fileName || '').replace(/\.gpx$/i, '').replace(/_/g, ' ');
  const title = stats.start ? `Mi ruta · ${fmtDate(stats.start)}, ${fmtHour(stats.start)}` : (name || base || 'Mi ruta');
  const trackKm = +cum.at(-1).toFixed(2);
  return {
    id: 'mine-' + (stats.start ?? Date.now()) + '-' + Math.round(stats.km * 1000),
    userRoute: true,
    name: title,
    sourceFile: fileName || null,
    difficulty: null,
    description: name || null,
    km: +stats.km.toFixed(1), trackKm,
    bbox, mapBbox: bbox,
    segments: [track], track, trackEle,
    pois, landmarks: [], valleys: [], water: [],
    stats: { start: stats.start, km: +stats.km.toFixed(2), durationS: stats.durationS, movingS: stats.movingS, gain: stats.gain != null ? Math.round(stats.gain) : null, loss: stats.loss != null ? Math.round(stats.loss) : null, maxEle: stats.maxEle != null ? Math.round(stats.maxEle) : null, minEle: stats.minEle != null ? Math.round(stats.minEle) : null, points: pts.length },
    importedAt: Date.now(),
  };
}

/** Ríos y arroyos de OpenStreetMap alrededor de la ruta (mejor esfuerzo: si Overpass no responde, sin ríos). */
export async function fetchRivers(bbox) {
  const pad = 0.04, [w, s, e, n] = bbox;
  const q = `[out:json][timeout:25];(way["waterway"~"^(river|stream)$"](${s - pad},${w - pad},${n + pad},${e + pad}););out geom tags;`;
  // 2 vueltas por los espejos; devuelve null si ninguno responde (así se vuelve a intentar al abrir la ruta)
  for (let round = 0; round < 2; round++) {
    for (const url of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
      try {
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(25000) });
        if (!res.ok) continue;
        const d = await res.json();
        return d.elements.filter((x) => x.geometry?.length > 1).map((x) => ({ type: x.tags?.waterway, name: x.tags?.name ?? null, line: x.geometry.map((p) => [+p.lon.toFixed(5), +p.lat.toFixed(5)]) }));
      } catch { /* se intenta el siguiente espejo */ }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}

