// Genera data/routes.json a partir de scripts/routes.config.mjs.
// Para cada ruta: descarga (y cachea en data/cache/) tramos, puntos de interés y ríos de OpenStreetMap,
// ordena los tramos en un recorrido continuo y calcula la distancia de cada punto a lo largo de la ruta.
// Uso: node scripts/build-routes.mjs [--refresh]
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { overpass } from './overpass.mjs';
import { ROUTES } from './routes.config.mjs';

const refresh = process.argv.includes('--refresh');
const keepWater = process.argv.includes('--keep-water'); // conserva los ríos ya guardados en routes.json (sin consultar Overpass)
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7); // regenerar solo una ruta (las demás se conservan)
mkdirSync('data/cache', { recursive: true });

const R = Math.PI / 180;
const hav = (a, b) => { // a,b = [lon,lat] -> km
  const dl = (b[1] - a[1]) * R, dn = (b[0] - a[0]) * R;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * R) * Math.cos(b[1] * R) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const lineKm = (pts) => pts.reduce((s, p, i) => (i ? s + hav(pts[i - 1], p) : 0), 0);
const geom = (w) => w.geometry.map(p => [p.lon, p.lat]);

const byId = (a, b) => { const m = new Map(a.map(e => [e.id, e])); for (const e of b) m.set(e.id, e); return [...m.values()]; };

async function loadSource(cfg) {
  const own = await loadOwnSource(cfg);
  let ways = own.ways, nodes = own.nodes;
  for (const id of cfg.reuse ?? []) { // datos ya descargados para otras rutas
    const o = JSON.parse(readFileSync(`data/cache/${id}.json`, 'utf8'));
    ways = byId(ways, o.ways); nodes = byId(nodes, o.nodes);
  }
  return { ways, nodes };
}

async function loadOwnSource(cfg) {
  const file = `data/cache/${cfg.id}.json`;
  if (!refresh && existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const [s, w, n, e] = cfg.bbox;
  const bb = `${s},${w},${n},${e}`;
  console.log('descargando', cfg.id);
  const ways = await overpass(`[out:json][timeout:60];(way["highway"~"^(path|track|footway)$"](${bb}););out geom tags;`);
  const nodes = await overpass(`[out:json][timeout:60];(node["place"](${bb});node["natural"~"peak|spring|waterfall|saddle|cave_entrance"](${bb});node["tourism"~"camp_site|alpine_hut|wilderness_hut|picnic_site|viewpoint|attraction"](${bb});node["amenity"~"shelter|drinking_water|toilets|ranger_station"](${bb}););out body;`);
  const src = { ways: ways.elements, nodes: nodes.elements };
  writeFileSync(file, JSON.stringify(src));
  return src;
}

/** Une los tramos en una sola polilínea de inicio a fin (voraz, por cercanía de extremos). */
function chain(segs, start) {
  const left = segs.map(s => s.slice());
  let bestI = 0, bestRev = false, best = Infinity;
  left.forEach((s, i) => {
    for (const rev of [false, true]) {
      const d = hav(start, rev ? s.at(-1) : s[0]);
      if (d < best) { best = d; bestI = i; bestRev = rev; }
    }
  });
  let cur = left.splice(bestI, 1)[0];
  if (bestRev) cur.reverse();
  const track = cur.slice();
  const gaps = [];
  while (left.length) {
    const end = track.at(-1);
    let bi = -1, brev = false, bd = Infinity;
    left.forEach((s, i) => {
      for (const rev of [false, true]) {
        const d = hav(end, rev ? s.at(-1) : s[0]);
        if (d < bd) { bd = d; bi = i; brev = rev; }
      }
    });
    if (bd > 0.35) break; // el resto no conecta
    const s = left.splice(bi, 1)[0];
    if (brev) s.reverse();
    if (bd > 0.02) gaps.push(+(bd * 1000).toFixed(0));
    track.push(...s);
  }
  return { track, unused: left.length, gaps };
}

async function loadWater(cfg, bbox) {
  const file = `data/cache/${cfg.id}.water.json`;
  if (!refresh && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  if (cfg.waterFromReuseOnly) { // la zona ya está cubierta por los ríos de otras rutas
    let all = [];
    for (const id of cfg.reuse ?? []) all = byId(all, JSON.parse(readFileSync(`data/cache/${id}.water.json`, 'utf8')));
    return all;
  }
  const pad = 0.09; // ≈ mitad del lado del terreno que carga el cliente
  const [w, s, e, n] = bbox;
  console.log("descargando ríos", cfg.id);
  // en cuadrantes de ≤0.12° para que Overpass no se quede sin tiempo
  const S = s - pad, Wb = w - pad, Nb = n + pad, Eb = e + pad, T = 0.12;
  let all = [], failed = 0;
  for (let la = S; la < Nb; la += T) for (let lo = Wb; lo < Eb; lo += T) {
    const q = `${la},${lo},${Math.min(la + T, Nb)},${Math.min(lo + T, Eb)}`;
    try {
      const d = await overpass(`[out:json][timeout:60];(way["waterway"~"^(river|stream)$"](${q}););out geom tags;`, 3);
      all = byId(all, d.elements);
    } catch { failed++; console.warn('  ⚠ sin respuesta para el cuadrante', q); }
  }
  for (const id of cfg.reuse ?? []) { // ríos ya descargados para otras rutas
    const f = `data/cache/${id}.water.json`;
    if (existsSync(f)) all = byId(all, JSON.parse(readFileSync(f, 'utf8')));
  }
  // solo se cachea si se descargó todo; si no, la próxima corrida lo reintenta
  if (!failed) writeFileSync(file, JSON.stringify(all));
  else console.warn(`  ⚠ ríos incompletos en ${cfg.id} (${failed} cuadrantes); no se guarda en caché`);
  return all;
}

const prevRoutes = new Map((existsSync('data/routes.json') ? JSON.parse(readFileSync('data/routes.json', 'utf8')).routes : []).map(r => [r.id, r]));
const labelKm = (name) => { const m = /\(([\d.,]+)\s*km\)/i.exec(name ?? ''); return m ? parseFloat(m[1].replace(',', '.')) : null; };

const out = [];
for (const cfg of ROUTES) {
  if (only && cfg.id !== only) continue;
  const src = await loadSource(cfg);
  const ways = src.ways.filter(w => w.geometry?.length > 2 && cfg.pickWay(w));
  if (!ways.length) throw new Error(`${cfg.id}: ningún tramo coincide`);

  const pois = cfg.pois.map((p) => {
    if (!Array.isArray(p)) return { name: p.name, type: p.type, note: p.note, ele: p.ele ?? null, lon: p.lon, lat: p.lat, source: "derived", leg: p.leg };
    const [id, type, note, opts = {}] = p;
    const n = src.nodes.find(p => p.id === id);
    if (!n) throw new Error(`${cfg.id}: POI ${id} no está en la caché (usa --refresh o revisa el id)`);
    return { name: opts.name ?? n.tags.name ?? note, type, note, ele: n.tags.ele ? +n.tags.ele : null, lon: n.lon, lat: n.lat, source: 'node/' + id, leg: opts.leg };
  });

  // etapas: cada una se encadena por separado (permite pasar dos veces por un punto, p. ej. un ramal a la cumbre)
  const legsCfg = cfg.legs ?? [{ pick: () => true, from: [pois[0].lon, pois[0].lat] }];
  const track = [], legRanges = [], gaps = [];
  let unused = 0, nominal = 0, nominalLabeled = 0;
  for (const lg of legsCfg) {
    const lw = ways.filter(lg.pick);
    if (!lw.length) throw new Error(`${cfg.id}: una etapa no tiene tramos`);
    for (const nm of new Set(lw.map(w => w.tags.name ?? ''))) {
      const group = lw.filter(w => (w.tags.name ?? '') === nm), l = labelKm(nm);
      if (l != null) { nominal += l; nominalLabeled += group.reduce((s, w) => s + lineKm(geom(w)), 0); }
      else nominal += group.reduce((s, w) => s + lineKm(geom(w)), 0);
    }
    const r = chain(lw.map(geom), lg.from);
    if (track.length) { const g = hav(track.at(-1), r.track[0]); if (g > 0.02) gaps.push(+(g * 1000).toFixed(0)); }
    legRanges.push([track.length, track.length + r.track.length]);
    track.push(...r.track);
    unused += r.unused; gaps.push(...r.gaps);
  }
  // distancia acumulada y posición de cada POI sobre el recorrido
  const cum = [0];
  for (let i = 1; i < track.length; i++) cum.push(cum[i - 1] + hav(track[i - 1], track[i]));
  const offTrack = [];
  for (const p of pois) {
    let bi = 0, bd = Infinity;
    const [i0, i1] = p.leg != null ? legRanges[p.leg] : [0, track.length];
    for (let i = i0; i < i1; i++) { const d = hav(track[i], [p.lon, p.lat]); if (d < bd) { bd = d; bi = i; } }
    p.km = +cum[bi].toFixed(2);
    delete p.leg;
    if (bd > 0.3) offTrack.push(`${p.name} (${(bd * 1000).toFixed(0)} m)`);
  }

  const all = ways.flatMap(geom);
  const lons = all.map(p => p[0]), lats = all.map(p => p[1]);

  // valles (zonas con nombre): nodo de OSM o posición derivada; el radio es solo visual
  const valleys = (cfg.valleys ?? []).map((v) => {
    if (!Array.isArray(v)) return { name: v.name, ele: v.ele ?? null, lon: v.lon, lat: v.lat, radiusKm: v.radiusKm ?? 0.8, note: v.note ?? null, source: 'derived' };
    const [id, o = {}] = v, n = src.nodes.find(p => p.id === id);
    if (!n) throw new Error(`${cfg.id}: valle ${id} no está en la caché`);
    return { name: n.tags.name, ele: n.tags.ele ? +n.tags.ele : null, lon: n.lon, lat: n.lat, radiusKm: o.radiusKm ?? 0.8, note: o.note ?? null, source: 'node/' + id };
  });

  // cumbres de referencia (no son paradas de la ruta; sirven para orientarse). Se omiten las que ya son parada.
  const stopIds = new Set(pois.map(p => p.source));
  const landmarks = (cfg.landmarks ?? []).map((l) => {
    const [id, opts = {}] = Array.isArray(l) ? l : [l];
    const n = src.nodes.find(p => p.id === id);
    if (!n) throw new Error(`${cfg.id}: cumbre ${id} no está en la caché`);
    return { name: n.tags.name, type: 'peak', ele: n.tags.ele ? +n.tags.ele : null, lon: n.lon, lat: n.lat, source: 'node/' + id, inMap: !!opts.inMap };
  }).filter(l => !stopIds.has(l.source));
  // el terreno que se carga debe incluir las cumbres marcadas inMap
  const mb = [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
  for (const l of landmarks.filter(l => l.inMap)) { mb[0] = Math.min(mb[0], l.lon); mb[1] = Math.min(mb[1], l.lat); mb[2] = Math.max(mb[2], l.lon); mb[3] = Math.max(mb[3], l.lat); }
  const prevWater = prevRoutes.get(cfg.id)?.water;
  const waterSrc = keepWater && prevWater ? [] : await loadWater(cfg, [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)]);
  const water = keepWater && prevWater ? prevWater : waterSrc.filter(w => w.geometry?.length > 1).map(w => ({
    type: w.tags.waterway, name: w.tags.name ?? null,
    line: w.geometry.map(p => [+p.lon.toFixed(5), +p.lat.toFixed(5)]),
  }));

  out.push({
    id: cfg.id, name: cfg.name, difficulty: cfg.difficulty ?? null, description: cfg.description ?? null,
    km: +ways.reduce((s, w) => s + lineKm(geom(w)), 0).toFixed(1),
    bbox: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
    segments: ways.map(w => geom(w).map(p => [+p[0].toFixed(5), +p[1].toFixed(5)])),
    track: track.map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]),
    trackKm: +cum.at(-1).toFixed(2),
    mapBbox: mb,
    pois, landmarks, valleys, water,
    nominalKm: +nominal.toFixed(1),
    nominalLabeledShare: +(nominalLabeled / Math.max(1e-9, ways.reduce((s, w) => s + lineKm(geom(w)), 0))).toFixed(2),
    sources: ways.map(w => 'way/' + w.id),
  });
  console.log(`${cfg.id}: ${ways.length} tramos, ${out.at(-1).km} km (recorrido ${cum.at(-1).toFixed(1)} km, sin usar ${unused}, huecos m: [${gaps}]), ${water.length} ríos/arroyos` +
    (offTrack.length ? `\n  ⚠ POIs lejos del recorrido: ${offTrack.join(', ')}` : ''));
}

// con --only se conservan las demás rutas del archivo actual, en el orden de la configuración
let routes = out;
if (only) {
  const prev = existsSync('data/routes.json') ? JSON.parse(readFileSync('data/routes.json', 'utf8')).routes : [];
  const map = new Map(prev.map(r => [r.id, r]));
  for (const r of out) map.set(r.id, r);
  routes = ROUTES.map(c => map.get(c.id)).filter(Boolean);
}
writeFileSync('data/routes.json', JSON.stringify({
  generated: new Date().toISOString(),
  attribution: '© OpenStreetMap contributors (ODbL)',
  routes,
}));
