// Lector mínimo de ZIP en el navegador: lista el índice (al final del archivo) y extrae solo las entradas que pidas.
// Sirve para el export.zip de Apple Salud, que puede pesar cientos de MB: nunca se carga completo en memoria.

const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);
const u64 = (v, o) => Number(v.getBigUint64(o, true));

/** @returns {Promise<{name, method, compSize, size, offset}[]>} */
export async function listZip(file) {
  const tailLen = Math.min(file.size, 66000);
  const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('No parece un archivo ZIP');
  let count = u16(tail, eocd + 10), cdSize = u32(tail, eocd + 12), cdOffset = u32(tail, eocd + 16);

  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) { // ZIP64 (archivos > 4 GB)
    if (eocd < 20 || u32(tail, eocd - 20) !== 0x07064b50) throw new Error('ZIP64 no reconocido');
    const z64 = u64(tail, eocd - 20 + 8);
    const v = new DataView(await file.slice(z64, z64 + 56).arrayBuffer());
    if (u32(v, 0) !== 0x06064b50) throw new Error('ZIP64 no reconocido');
    count = u64(v, 32); cdSize = u64(v, 40); cdOffset = u64(v, 48);
  }

  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (u32(cd, p) !== 0x02014b50) break;
    const method = u16(cd, p + 10), nameLen = u16(cd, p + 28), extraLen = u16(cd, p + 30), commentLen = u16(cd, p + 32);
    let compSize = u32(cd, p + 20), size = u32(cd, p + 24), offset = u32(cd, p + 42);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    // campos ZIP64 en el "extra": solo aparecen los que valen 0xFFFFFFFF, en este orden
    let e = p + 46 + nameLen;
    const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = u16(cd, e), len = u16(cd, e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = u64(cd, q); q += 8; }
        if (compSize === 0xffffffff) { compSize = u64(cd, q); q += 8; }
        if (offset === 0xffffffff) { offset = u64(cd, q); }
      }
      e += 4 + len;
    }
    out.push({ name, method, compSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Extrae una entrada como texto (soporta "almacenada" y "deflate"). */
export async function readEntryText(file, entry) {
  const head = new DataView(await file.slice(entry.offset, entry.offset + 30).arrayBuffer());
  if (u32(head, 0) !== 0x04034b50) throw new Error('Entrada dañada: ' + entry.name);
  const start = entry.offset + 30 + u16(head, 26) + u16(head, 28);
  const blob = file.slice(start, start + entry.compSize);
  if (entry.method === 0) return blob.text();
  if (entry.method === 8) return new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  throw new Error('Método de compresión no soportado (' + entry.method + ')');
}
