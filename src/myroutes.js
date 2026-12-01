// "Mis rutas": cargar GPX (o el ZIP de Apple Salud), guardarlas en este navegador (IndexedDB) y listarlas.
// Los archivos se leen en el navegador y no se suben a ningún servidor.
import { parseGpx, buildRoute, quickStats, guessActivity, looksLikeHike } from './gpx.js';
import { listZip, readEntryText } from './zip.js';
import { getAll, put, remove, persist, lastError } from './idb.js';

const LEGACY_KEY = 'rutasdr.mine.v1'; // versión anterior: localStorage (límite de ~5 MB)
const $ = (id) => document.getElementById(id);
const f1 = (n) => n.toFixed(1).replace('.', ',');
const tick = () => new Promise((r) => setTimeout(r)); // cede el hilo para que la pantalla respire

export async function initMyRoutes({ onSelect }) {
  const first = await getAll();
  let mine = first ?? [];
  const protectedData = await persist();
  const storageOk = first !== null;
  try { // migrar lo guardado con la versión anterior
    const old = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? 'null');
    if (Array.isArray(old) && old.length) { for (const r of old) await put(r); mine = (await getAll()) ?? old; }
    localStorage.removeItem(LEGACY_KEY);
  } catch { /* nada que migrar */ }
  // rutas publicadas con la página (data/mine.json): las ven todos los dispositivos; las cargadas en este navegador tienen prioridad
  try {
    const res = await fetch('data/mine.json');
    if (res.ok) {
      const have = new Set(mine.map((r) => r.id));
      for (const r of await res.json()) if (!have.has(r.id)) mine.push({ ...r, shared: true });
    }
  } catch { /* sin rutas publicadas */ }
  const list = $('mine-list');

  const status = (msg) => { $('mine-status').textContent = msg; $('mine-status').hidden = !msg; };
  // fecha de la ruta: la del primer punto; en rutas guardadas antes, se recupera del id ("mine-<inicio>-<metros>")
  const when = (r) => r.stats?.start ?? (Number(r.id?.split('-')[1]) || r.importedAt || 0);

  function render() {
    mine.sort((a, b) => when(b) - when(a));
    list.replaceChildren();
    for (const r of mine) {
      const li = document.createElement('li');
      li.dataset.id = r.id;
      li.innerHTML = '<div class="n"></div><div class="m"><span></span><span class="badge mine">⌚ mi ruta</span><button class="del" title="Borrar esta ruta de este navegador" aria-label="Borrar">🗑</button></div>';
      li.querySelector('.n').textContent = r.name;
      li.querySelector('.m span').textContent = `${f1(r.stats?.km ?? r.km)} km` + (r.stats?.gain != null ? ` · ↑${r.stats.gain} m` : '');
      li.addEventListener('click', () => onSelect(r, li));
      if (r.shared) { li.querySelector('.del').remove(); li.querySelector('.badge').textContent = '⌚ publicada'; }
      else li.querySelector('.del').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm(`¿Borrar "${r.name}" de este navegador?`)) return;
        mine = mine.filter((x) => x.id !== r.id);
        await remove(r.id); render();
      });
      list.appendChild(li);
    }
    $('mine-empty').hidden = mine.length > 0;
    $('mine-count').textContent = mine.length ? `(${mine.length})` : '';
  }

  /** guarda una ruta nueva (si ya existía, la reemplaza) */
  async function addRoute(route) {
    mine = [route, ...mine.filter((x) => x.id !== route.id)];
    if (!(await put(route))) status(`No se pudo guardar en este navegador (${lastError ?? 'sin detalle'}): la ruta solo durará esta sesión. ¿Estás en una ventana privada?`);
    return route;
  }
  const save = (route) => (route.shared ? true : put(route)); // las publicadas no se guardan en el navegador // p. ej. al guardar los ríos recién descargados

  async function buildFrom(row) {
    const route = buildRoute(parseGpx(await row.getText()), row.name);
    route.water = null; // los ríos se buscan la primera vez que se abre la ruta
    return route;
  }

  // ---- selector de rutas: con datos de cada archivo y filtro de senderismo ----
  function pickRows(rows, source) {
    return new Promise((resolve) => {
      const dlg = $('zip-dialog'), ul = $('zip-list');
      let cancelled = false, analyzed = 0;
      const sorted = [...rows].sort((a, b) => b.name.localeCompare(a.name)); // las de nombre más reciente primero
      ul.replaceChildren();
      const items = sorted.map((row) => {
        const li = document.createElement('li');
        li.innerHTML = '<label><input type="checkbox"><span class="nm"></span><span class="meta">…</span></label>';
        li.querySelector('.nm').textContent = row.name.replace(/\.gpx$/i, '').replace(/^route_/i, '').replace(/_/g, ' · ');
        ul.appendChild(li);
        return { row, li, box: li.querySelector('input'), meta: li.querySelector('.meta') };
      });
      const hikes = () => items.filter((i) => looksLikeHike(i.row.st)).length;
      const refresh = () => {
        const n = items.filter((i) => i.box.checked).length;
        $('zip-count').textContent = `${source}: ${rows.length} ruta(s). Analizadas ${analyzed}/${rows.length}` + (analyzed ? ` · senderismo probable: ${hikes()}` : '') + `. Marcadas: ${n}.`;
        $('zip-ok').disabled = !n;
      };
      ul.onchange = refresh;
      $('zip-all').onclick = () => { items.forEach((i) => (i.box.checked = true)); refresh(); };
      $('zip-none').onclick = () => { items.forEach((i) => (i.box.checked = false)); refresh(); };
      $('zip-hike').onclick = () => { items.forEach((i) => (i.box.checked = looksLikeHike(i.row.st))); refresh(); };
      const done = (value) => { cancelled = true; dlg.hidden = true; resolve(value); };
      $('zip-ok').onclick = () => done(items.filter((i) => i.box.checked).map((i) => i.row));
      $('zip-cancel').onclick = () => done([]);
      refresh();
      dlg.hidden = false;

      // análisis en segundo plano (fecha, distancia, desnivel, velocidad): se puede importar sin esperar
      (async () => {
        for (const it of items) {
          if (cancelled) return;
          try {
            const st = quickStats(await it.row.getText());
            it.row.st = st;
            if (!st) it.meta.textContent = 'sin puntos de ruta';
            else {
              const a = guessActivity(st);
              it.meta.textContent = `${a.icon} ${f1(st.km)} km · ↑${Math.round(st.gain ?? 0)} m` + (st.kmh != null ? ` · ${f1(st.kmh)} km/h` : '') + (st.inDR ? '' : ' · 📍 fuera de RD');
              it.li.classList.toggle('hike', looksLikeHike(st));
            }
          } catch { it.meta.textContent = 'no se pudo leer'; }
          analyzed++; refresh();
          await tick();
        }
      })();
    });
  }

  async function importRows(rows) {
    const added = [];
    for (let i = 0; i < rows.length; i++) {
      status(`Importando ${i + 1} de ${rows.length}…`);
      try { added.push(await addRoute(await buildFrom(rows[i]))); }
      catch (e) { status(`${rows[i].name}: ${e.message}`); }
      await tick();
    }
    render();
    return added;
  }

  const fileRow = (f) => ({ name: f.name, size: f.size, getText: () => f.text() });

  async function rowsFromZip(file) {
    status(`Leyendo ${file.name}…`);
    const entries = (await listZip(file)).filter((e) => /\.gpx$/i.test(e.name) && !/__MACOSX|\/\._/.test(e.name));
    if (!entries.length) { status(`${file.name}: no contiene archivos GPX. En el export de Apple Salud las rutas están en la carpeta workout-routes.`); return []; }
    return entries.map((e) => ({ name: e.name.split('/').pop(), size: e.size, getText: () => readEntryText(file, e) }));
  }

  async function importFiles(fileList) {
    const files = [...fileList];
    if (!files.length) return;
    status('');
    let rows = [], source = '', ignored = 0;
    for (const f of files) {
      try {
        if (/\.gpx$/i.test(f.name)) rows.push(fileRow(f));
        else if (/\.zip$/i.test(f.name)) { rows.push(...(await rowsFromZip(f))); source = f.name; }
        else ignored++;
      } catch (e) { status(`${f.name}: ${e.message}`); }
    }
    if (!source) source = rows.length === 1 ? rows[0].name : `${rows.length} archivos`;
    // con varias rutas se muestra el selector (con datos); con una o dos, se cargan directamente
    const chosen = rows.length > 2 ? await pickRows(rows, source) : rows;
    const added = chosen.length ? await importRows(chosen) : [];
    if (ignored) status(`Se ignoraron ${ignored} archivo(s) que no son GPX ni ZIP.`);
    else if (added.length) status(added.length === 1 ? 'Ruta cargada.' : `${added.length} rutas cargadas.`);
    else if (!chosen.length && rows.length) status('');
    if (added.length) {
      const first = added.sort((a, b) => when(b) - when(a))[0];
      $('mine').scrollIntoView?.({ block: 'nearest' });
      onSelect(first, list.querySelector(`[data-id="${CSS.escape(first.id)}"]`));
    }
  }

  $('gpx-btn').addEventListener('click', () => $('gpx-file').click());
  $('gpx-file').addEventListener('change', (e) => { importFiles(e.target.files).finally(() => { e.target.value = ''; }); });

  // arrastrar y soltar sobre toda la página
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; $('drop-overlay').hidden = false; } });
  addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; $('drop-overlay').hidden = true; } });
  addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; $('drop-overlay').hidden = true; importFiles(e.dataTransfer.files); });

  render();
  if (!storageOk) status(`Este navegador no permite guardar tus rutas (${lastError ?? 'IndexedDB no disponible'}). Se verán solo hasta cerrar la página; prueba fuera de una ventana privada.`);
  else if (!protectedData && mine.length) console.info('Mis rutas: el navegador no confirmó almacenamiento persistente; podría borrarlo si le falta espacio.');
  return { save, importFiles, get routes() { return mine; } };
}
