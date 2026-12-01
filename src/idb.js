// Almacenamiento de "Mis rutas" en IndexedDB: sin el límite de ~5 MB de localStorage.
// Si IndexedDB no está disponible (algunos modos privados), las rutas viven solo en memoria durante la sesión.
const DB = 'rutasdr', STORE = 'routes';
let dbp = null;

function open() {
  dbp ??= new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) return reject(new Error('Sin IndexedDB'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
const tx = (db, mode) => db.transaction(STORE, mode).objectStore(STORE);
const wait = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

/** copia segura para guardar: sin datos temporales (las claves que empiezan por "_", como el terreno cargado) */
export const strip = (route) => Object.fromEntries(Object.entries(route).filter(([k]) => !k.startsWith('_')));

export let lastError = null; // motivo del último fallo, para mostrarlo al usuario
const fail = (e) => { lastError = e?.message || String(e); console.warn('Mis rutas (IndexedDB):', lastError); };

/** pide al navegador que no borre estos datos al liberar espacio; devuelve true si quedó protegido */
export async function persist() { try { return (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false; } catch { return false; } }

export async function getAll() { try { return await wait(tx(await open(), 'readonly').getAll()); } catch (e) { fail(e); return null; } }
export async function put(route) {
  try {
    const db = await open(), r = strip(route);
    await new Promise((resolve, reject) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(r); t.oncomplete = resolve; t.onerror = t.onabort = () => reject(t.error); }); // espera a que se confirme en disco
    return true;
  } catch (e) { fail(e); return false; }
}
export async function remove(id) { try { await wait(tx(await open(), 'readwrite').delete(id)); return true; } catch { return false; } }
