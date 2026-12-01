// Añade (o refresca) los ríos de OpenStreetMap a las rutas publicadas en data/mine.json.
// Uso: node scripts/add-rivers.mjs   (solo procesa las que aún no tienen waterOk)
import fs from 'node:fs';
import { overpass } from './overpass.mjs';

const FILE = new URL('../data/mine.json', import.meta.url);
const routes = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const pad = 0.04;
let ok = 0, fail = 0;
for (const r of routes) {
  if (r.waterOk) { ok++; continue; }
  const [w, s, e, n] = r.bbox;
  const q = `[out:json][timeout:25];(way["waterway"~"^(river|stream)$"](${s - pad},${w - pad},${n + pad},${e + pad}););out geom tags;`;
  try {
    const d = await overpass(q, 4);
    r.water = d.elements.filter((x) => x.geometry?.length > 1).map((x) => ({ type: x.tags?.waterway, name: x.tags?.name ?? null, line: x.geometry.map((p) => [+p.lon.toFixed(5), +p.lat.toFixed(5)]) }));
    r.waterOk = true; ok++;
    console.log(r.id, r.water.length, 'cauces');
  } catch (err) { fail++; console.log(r.id, 'sin respuesta:', err.message); }
  fs.writeFileSync(FILE, JSON.stringify(routes)); // guarda el avance
}
console.log(`listo: ${ok} con ríos, ${fail} pendientes`);
