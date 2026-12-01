// Cliente Overpass con reintentos y espejos. Uso: import { overpass } from './overpass.mjs'
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
export async function overpass(query, tries = 6) {
  for (let i = 0; i < tries; i++) {
    const url = ENDPOINTS[i % ENDPOINTS.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'dr-hiking-minecraft-map/0.1', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(70000),
      });
      if (res.ok) return await res.json();
      console.warn(url, res.status);
    } catch (e) { console.warn(url, e.message); }
    await new Promise(r => setTimeout(r, 3000));
  }
  throw new Error('Overpass no respondió');
}
