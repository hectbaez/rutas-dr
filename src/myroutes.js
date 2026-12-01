// "Mis rutas": cargar GPX (o el ZIP de Apple Salud), guardarlas en este navegador y listarlas.
// Los archivos se leen en el navegador y no se suben a ningún servidor.
import { parseGpx, buildRoute } from './gpx.js';
import { listZip, readEntryText } from './zip.js';

const KEY = 'rutasdr.mine.v1';
const $ = (id) => document.getElementById(id);
const f1 = (n) => n.toFixed(1).replace('.', ',');

export function initMyRoutes({ onSelect }) {
  let mine = [];
  try { mine = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { mine = []; }
  const list = $('mine-list');

  const status = (msg) => { $('mine-status').textContent = msg; $('mine-status').hidden = !msg; };
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(mine)); return true; }
    catch { status('No hay espacio para guardar más rutas en este navegador. Borra alguna.'); return false; }
  }

  function render() {
    list.replaceChildren();
    for (const r of mine) {
      const li = document.createElement('li');
      li.dataset.id = r.id;
      li.innerHTML = '<div class="n"></div><div class="m"><span></span><span class="badge mine">⌚ mi ruta</span><button class="del" title="Borrar esta ruta de este navegador" aria-label="Borrar">🗑</button></div>';
      li.querySelector('.n').textContent = r.name;
      li.querySelector('.m span').textContent = `${f1(r.stats?.km ?? r.km)} km`;
      li.addEventListener('click', () => onSelect(r, li));
      li.querySelector('.del').addEventListener('click', (e) => {
        e.stopPropagation();
        if (!confirm(`¿Borrar "${r.name}" de este navegador?`)) return;
        mine = mine.filter((x) => x.id !== r.id);
        persist(); render();
      });
      list.appendChild(li);
    }
    $('mine-empty').hidden = mine.length > 0;
  }

  /** guarda una ruta (si ya existía, la reemplaza) */
  function add(route) {
    mine = [route, ...mine.filter((x) => x.id !== route.id)];
    persist(); render();
    return list.querySelector(`[data-id="${CSS.escape(route.id)}"]`);
  }

  function addGpxText(text, fileName) {
    const route = buildRoute(parseGpx(text), fileName);
    route.water = null; // los ríos se buscan la primera vez que se abre la ruta
    return { route, li: add(route) };
  }

  // ---- selector de rutas dentro de un ZIP ----
  function pickEntries(entries, zipName) {
    return new Promise((resolve) => {
      const dlg = $('zip-dialog'), ul = $('zip-list');
      const sorted = [...entries].sort((a, b) => b.name.localeCompare(a.name));
      ul.replaceChildren();
      sorted.forEach((e, i) => {
        const base = e.name.split('/').pop().replace(/\.gpx$/i, '').replace(/^route_/i, '').replace(/_/g, ' · ');
        const li = document.createElement('li');
        li.innerHTML = '<label><input type="checkbox"><span class="nm"></span><span class="sz"></span></label>';
        li.querySelector('input').dataset.i = i;
        li.querySelector('.nm').textContent = base;
        li.querySelector('.sz').textContent = `${Math.max(1, Math.round(e.size / 1024))} KB`;
        ul.appendChild(li);
      });
      const boxes = () => [...ul.querySelectorAll('input')];
      const refresh = () => { const n = boxes().filter((b) => b.checked).length; $('zip-count').textContent = `${zipName}: ${entries.length} ruta(s). Marcadas: ${n}.`; $('zip-ok').disabled = !n; };
      ul.onchange = refresh;
      $('zip-all').onclick = () => { boxes().forEach((b) => (b.checked = true)); refresh(); };
      $('zip-none').onclick = () => { boxes().forEach((b) => (b.checked = false)); refresh(); };
      const done = (value) => { dlg.hidden = true; resolve(value); };
      $('zip-ok').onclick = () => done(boxes().filter((b) => b.checked).map((b) => sorted[+b.dataset.i]));
      $('zip-cancel').onclick = () => done([]);
      refresh();
      dlg.hidden = false;
    });
  }

  async function importZip(file) {
    status(`Leyendo ${file.name}…`);
    const entries = (await listZip(file)).filter((e) => /\.gpx$/i.test(e.name) && !/__MACOSX|\/\._/.test(e.name));
    if (!entries.length) { status(`${file.name}: no contiene archivos GPX. En el export de Apple Salud las rutas están en la carpeta workout-routes.`); return []; }
    const chosen = entries.length === 1 ? entries : await pickEntries(entries, file.name);
    const added = [];
    for (let i = 0; i < chosen.length; i++) {
      status(`Importando ${i + 1} de ${chosen.length}…`);
      try { added.push(addGpxText(await readEntryText(file, chosen[i]), chosen[i].name.split('/').pop())); }
      catch (e) { status(`${chosen[i].name}: ${e.message}`); }
    }
    return added;
  }

  async function importFiles(fileList) {
    const files = [...fileList];
    if (!files.length) return;
    status('');
    const added = [];
    let ignored = 0;
    for (const f of files) {
      try {
        if (/\.gpx$/i.test(f.name)) added.push(addGpxText(await f.text(), f.name));
        else if (/\.zip$/i.test(f.name)) added.push(...(await importZip(f)));
        else ignored++;
      } catch (e) { status(`${f.name}: ${e.message}`); }
    }
    if (ignored) status(`Se ignoraron ${ignored} archivo(s) que no son GPX ni ZIP.`);
    else if (added.length) status(added.length === 1 ? 'Ruta cargada.' : `${added.length} rutas cargadas.`);
    if (added.length) { $('mine').scrollIntoView?.({ block: 'nearest' }); onSelect(added[0].route, added[0].li); }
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
  return { persist, importFiles, get routes() { return mine; } };
}
