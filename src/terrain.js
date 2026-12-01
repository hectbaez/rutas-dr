// Carga de elevación (AWS Terrain Tiles, formato Terrarium) solo para el área de una ruta.
const TILE = 256;
const rad = Math.PI / 180;
const lonToX = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const latToY = (lat, z) => ((1 - Math.log(Math.tan(lat * rad) + 1 / Math.cos(lat * rad)) / Math.PI) / 2) * 2 ** z;

const MAX_CELLS = 192; // resolución máxima de la cuadrícula (bloques por lado)
const MIN_CELL_M = 30; // tamaño mínimo de bloque en metros

async function fetchTile(z, x, y) {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Tile ${z}/${x}/${y}: ${res.status}`);
  return createImageBitmap(await res.blob());
}

/** Devuelve una cuadrícula cuadrada de elevaciones (m) centrada en el bbox de la ruta. */
export async function loadTerrain(bbox, maxCells = MAX_CELLS) {
  const [w, s, e, n] = bbox;
  const lonC = (w + e) / 2, latC = (s + n) / 2;
  const wM = (e - w) * 111320 * Math.cos(latC * rad);
  const hM = (n - s) * 110574;
  const pad = Math.max(Math.max(wM, hM) * 0.12, 1200);
  const side = Math.max(wM, hM) + 2 * pad;
  const cellM = Math.max(side / maxCells, MIN_CELL_M);
  const N = Math.ceil(side / cellM);

  const mPerPx0 = 156543.03392 * Math.cos(latC * rad) * (256 / TILE); // z=0
  const z = Math.min(12, Math.max(8, Math.ceil(Math.log2(mPerPx0 / cellM))));
  const mPerPx = mPerPx0 / 2 ** z;
  const cellPx = cellM / mPerPx;

  const cx = lonToX(lonC, z) * TILE, cy = latToY(latC, z) * TILE;
  const half = (N * cellPx) / 2;
  const x0 = cx - half, y0 = cy - half;
  const tx0 = Math.floor(x0 / TILE), tx1 = Math.floor((x0 + N * cellPx) / TILE);
  const ty0 = Math.floor(y0 / TILE), ty1 = Math.floor((y0 + N * cellPx) / TILE);

  const canvas = new OffscreenCanvas((tx1 - tx0 + 1) * TILE, (ty1 - ty0 + 1) * TILE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++)
    for (let tx = tx0; tx <= tx1; tx++)
      jobs.push(fetchTile(z, tx, ty).then(img => ctx.drawImage(img, (tx - tx0) * TILE, (ty - ty0) * TILE)));
  await Promise.all(jobs);

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const elev = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.floor(x0 + (i + 0.5) * cellPx - tx0 * TILE)));
      const py = Math.min(canvas.height - 1, Math.max(0, Math.floor(y0 + (j + 0.5) * cellPx - ty0 * TILE)));
      const o = (py * canvas.width + px) * 4;
      elev[j * N + i] = data[o] * 256 + data[o + 1] + data[o + 2] / 256 - 32768;
    }
  }

  return {
    N, cellM, elev,
    /** lon/lat -> coordenadas de celda (flotantes) */
    toCell: (lon, lat) => [(lonToX(lon, z) * TILE - x0) / cellPx, (latToY(lat, z) * TILE - y0) / cellPx],
  };
}
