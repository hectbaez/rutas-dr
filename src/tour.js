// Recorrido guiado en primera persona a lo largo de la ruta completa.
import * as THREE from 'three';
import { gradeAt } from './profile.js';
import { POI_TYPES } from './markers.js';
import { createHiker } from './hiker.js';

const $ = (id) => document.getElementById(id);
const f1 = (n) => n.toFixed(1).replace('.', ',');

const EYE = 0.42;       // altura de los ojos sobre el terreno (unidades de mundo; 1 unidad = 1 celda)
const LOOK = 3.5;       // distancia de la mirada por delante (celdas)
const LABEL_RANGE = 26; // las etiquetas de puntos solo se ven si están cerca
const FOV = 68;

const MOBILE = matchMedia('(max-width: 820px), (max-height: 520px) and (pointer: coarse)'); // mismo criterio que el CSS móvil

const lerpAngle = (a, b, t) => {
  let d = ((b - a + Math.PI) % (2 * Math.PI)) - Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};

export function createTour({ camera, controls, scene, canvas, cursor, getCurrent, onCursor, pick }) {
  const st = {
    active: false, playing: false, u: 0, speed: 0.12, // speed en km/s simulados
    curve: null, total: 1, prof: null, cur: null, off: new THREE.Vector3(),
    yaw: 0, pitch: 0, yawOff: 0, pitchOff: 0, zoom: 1, dragging: false, haveDir: false, phase: 0, fog: null, lms: [], lock: null,
    free: null, keys: new Set(),
    refsOn: (() => { const v = localStorage.getItem('rutasdr.refs'); return v == null ? !MOBILE.matches : v === '1'; })(), // cumbres/valles en pantalla: apagado por defecto en móvil
    hiker: null, hikerOn: localStorage.getItem('rutasdr.hiker') !== '0', hikerPhase: 0, hikerMove: 0, hikerYaw: null,
    lastStop: -1, bannerT: 0, frame: 0, saved: null,
  };

  function buildCurve(cur) {
    const { prof, built } = cur, off = cur.built.mesh.position;
    // altura del terreno bajo cada muestra (cada 50 m), suavizada para que la cámara no tiemble
    const raw = prof.pts.map((p) => built.hAt(p.fx, p.fy));
    const ys = raw.map((_, i) => {
      let s = 0, n = 0;
      for (let k = Math.max(0, i - 3); k <= Math.min(raw.length - 1, i + 3); k++) { s += raw[k]; n++; }
      return s / n;
    });
    // nunca por debajo del terreno real (el suavizado puede "hundir" la cámara en las crestas)
    const pts = prof.pts.map((p, i) => new THREE.Vector3(p.fx + off.x, Math.max(ys[i], raw[i]) + EYE, p.fy + off.z));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    curve.arcLengthDivisions = Math.max(200, pts.length * 4);
    curve.updateArcLengths();
    return curve;
  }

  /** aviso con los datos de un punto, cumbre o valle (al tocarlo) */
  function showInfo(info) {
    const sub = [info.typeLabel, info.km != null ? `km ${f1(info.km)} de la ruta` : null, info.derived ? 'posición derivada' : null].filter(Boolean).join(' · ');
    showBanner(`<span class="ic">${info.icon ?? '📍'}</span> <b>${info.name}</b>${info.ele ? ` · ${info.ele} m` : ''}<br><span>${sub}${info.note ? ` · ${info.note}` : ''}</span>`);
  }

  function setPlayIcon() { $('tour-play').textContent = st.playing ? '⏸' : '▶'; }

  function showBanner(html) {
    const b = $('tour-banner');
    b.innerHTML = html;
    b.classList.add('show');
    st.bannerT = MOBILE.matches ? 3.2 : 4.5;
  }

  // ---- cumbres de referencia: etiqueta en pantalla que se ve aunque el relieve o los árboles las tapen ----
  function createLandmarkLabels() {
    st.lms = (st.cur.landmarks ?? []).map((lm) => {
      const el = document.createElement('div');
      el.className = 'lm ' + (lm.kind === 'valley' ? 'valley' : 'peak');
      el.innerHTML = '<span class="arr">▲</span><span class="t"></span>';
      el.title = 'Clic para mirar hacia aquí';
      el.addEventListener('click', () => { st.lock = { pos: lm.position.clone(), t: 9 }; showInfo(lm.info ?? lm); });
      $('lm-layer').appendChild(el);
      return { lm, el, t: el.querySelector('.t'), arr: el.querySelector('.arr') };
    });
  }

  const _v = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
  function updateLandmarkLabels() {
    if (!st.refsOn) { for (const L of st.lms) L.el.style.display = 'none'; return; }
    const W = canvas.clientWidth, H = canvas.clientHeight, MARGIN = 38;
    const cr = canvas.getBoundingClientRect();
    const top = Math.max(MARGIN, Math.max($('tour-bar').getBoundingClientRect().bottom, $('tour-banner').classList.contains('show') ? $('tour-banner').getBoundingClientRect().bottom : 0) - cr.top + 16);
    const { cellM } = st.cur.terrain, hAt = st.cur.built.hAt;
    const aspect = camera.aspect, f = 1 / Math.tan((camera.fov * Math.PI) / 360);
    camera.updateMatrixWorld();
    const inv = camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    const camLocal = _d.copy(camera.position).sub(st.off);
    // posición en pantalla del senderista (para no poner etiquetas encima de él)
    let hk = null;
    if (st.hikerOn && !st.free && st.hiker?.group.visible) {
      _v.copy(st.hiker.group.position); _v.y += 0.28; _c.copy(_v).applyMatrix4(inv);
      if (_c.z < -0.1) hk = { x: ((_c.x / -_c.z) * f / aspect * 0.5 + 0.5) * W, y: (1 - ((_c.y / -_c.z) * f * 0.5 + 0.5)) * H };
    }
    for (const L of st.lms) {
      const p = L.lm.position; // local
      L.el.style.display = ''; // visible para poder medirla; abajo se decide si se muestra
      _v.copy(p).add(st.off); _v.y += 1.0;
      _c.copy(_v).applyMatrix4(inv); // espacio de la cámara: x derecha, y arriba, -z adelante
      const front = _c.z < -0.1;
      let sx = 0, sy = 0, onScreen = false, hidden = false;
      if (front) {
        sx = ((_c.x / -_c.z) * f / aspect * 0.5 + 0.5) * W;
        sy = (1 - ((_c.y / -_c.z) * f * 0.5 + 0.5)) * H;
        onScreen = sx > MARGIN && sx < W - MARGIN && sy > MARGIN && sy < H - MARGIN;
        if (onScreen && sy < top) { sy = top; hidden = true; } // la cumbre queda tras la barra: etiqueta debajo, flecha arriba
      }
      let ang = 0;
      if (!onScreen) { // flecha en el borde, hacia donde está la cumbre
        let dx = _c.x, dy = -_c.y;
        if (!front && Math.abs(dx) < 1e-3) dx = 1; // justo detrás: a la derecha
        if (!front) dx = dx || 1;
        const cy = (top + H - MARGIN) / 2, hy = (H - MARGIN - top) / 2;
        const k = Math.min((W / 2 - MARGIN) / Math.abs(dx || 1e-6), hy / Math.abs(dy || 1e-6));
        sx = W / 2 + dx * k; sy = cy + dy * k;
        ang = Math.atan2(dy, dx);
      }
      // ¿la tapa el relieve? se muestrea la línea de visión sobre el terreno
      let occ = false;
      const ty = p.y + 0.6;
      for (let i = 1; i < 30; i++) {
        const u = i / 30;
        if (hAt(camLocal.x + (p.x - camLocal.x) * u, camLocal.z + (p.z - camLocal.z) * u) > camLocal.y + (ty - camLocal.y) * u + 0.05) { occ = true; break; }
      }
      const km = Math.hypot(p.x - camLocal.x, p.z - camLocal.z) * cellM / 1000;
      L.t.textContent = `${L.lm.kind === 'valley' ? '🏞️' : '⛰️'} ${L.lm.name ?? 'Cumbre'}${L.lm.ele ? ` · ${L.lm.ele} m` : ''} · ${f1(km)} km${occ ? (MOBILE.matches ? ' · tapada' : ' · tras el relieve') : ''}`;
      if (hidden) ang = -Math.PI / 2;
      L.arr.style.display = onScreen && !hidden ? 'none' : '';
      L.arr.style.transform = `rotate(${ang + Math.PI / 2}rad)`;
      L.el.classList.toggle('occ', occ);
      L.sx = sx; L.sy = sy; L.w = L.el.offsetWidth; L.km = km; L.onScreen = onScreen && !hidden;
    }
    // qué etiquetas se muestran: máximo 3 (2 en móvil), las más cercanas, y en móvil solo las que están a la vista;
    // en todos los casos se descartan las que taparían al senderista
    for (const L of st.lms) {
      L.show = true;
      if (MOBILE.matches && !L.onScreen) L.show = false;
      if (hk && Math.abs(L.sx - hk.x) < 50 + L.w / 2 && Math.abs(L.sy - hk.y) < 88) L.show = false;
    }
    st.lms.filter((l) => l.show).sort((a, b) => a.km - b.km).slice(MOBILE.matches ? 2 : 3).forEach((l) => { l.show = false; }); // máximo 3 (2 en móvil), las más cercanas
    for (const L of st.lms) if (!L.show) L.el.style.display = 'none';
    // separar etiquetas que se pisan (de arriba abajo) y mantenerlas dentro de la pantalla
    const sorted = st.lms.filter((l) => l.show).sort((a, b) => a.sy - b.sy);
    let lastY = -Infinity;
    for (const L of sorted) {
      L.sy = Math.max(L.sy, lastY + 27); lastY = L.sy;
      L.sx = Math.min(W - L.w / 2 - 6, Math.max(L.w / 2 + 6, L.sx));
      L.el.style.transform = `translate(${L.sx.toFixed(1)}px, ${Math.min(L.sy, H - 20).toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  // ---- senderista guía: camina por delante de ti, y se queda quieto cuando te detienes ----
  const AHEAD = 2.6; // celdas por delante de la cámara
  function setupHiker() {
    if (!st.hiker) { st.hiker = createHiker(); st.hiker.group.scale.setScalar(0.5); }
    st.hikerYaw = null; st.hikerMove = 0; st.hikerPhase = 0; st.hikerU = null; st.hikerP = null;
    scene.add(st.hiker.group);
    $('tour-hiker').classList.toggle('off', !st.hikerOn);
    $('tour-hiker').setAttribute('aria-pressed', String(st.hikerOn));
    $('tour-refs').classList.toggle('off', !st.refsOn);
    $('tour-refs').setAttribute('aria-pressed', String(st.refsOn));
    $('tour-bar').classList.remove('expanded');
  }
  function removeHiker() { if (st.hiker) scene.remove(st.hiker.group); }
  const EXTRA = 1.8;     // al final, el senderista se detiene tantas celdas más allá del último punto: nunca queda dentro de la cámara
  const MIN_GAP = 1.2;   // distancia mínima a la cámara (celdas)
  /** posición del senderista para el parámetro uh de la curva; pasado el final sigue en línea recta hasta EXTRA */
  function posAt(uh, L) {
    if (uh < 1 - 1e-6) { const p = st.curve.getPointAt(Math.max(0, uh)); return { x: p.x, y: p.y - EYE, z: p.z, over: 0, uh }; }
    const end = st.curve.getPointAt(1), prev = st.curve.getPointAt(Math.max(0, 1 - 0.6 / L));
    let tx = end.x - prev.x, tz = end.z - prev.z;
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const over = Math.min(EXTRA, Math.max(0, (uh - 1) * L));
    const x = end.x + tx * over, z = end.z + tz * over;
    return { x, y: over > 0 ? st.cur.built.hAt(x - st.off.x, z - st.off.z) : end.y - EYE, z, over, tx, tz, uh };
  }
  const MARGIN = 0.45; // margen de seguridad respecto al ancho dibujado del agua (celdas)
  const isWet = (p) => !!st.cur.built.isWater?.(p.x - st.off.x, p.z - st.off.z, MARGIN);
  /** p si está en seco; si no, p apartado del río (perpendicular) hasta la orilla; null si no se logra */
  function dryPoint(p) {
    if (!isWet(p)) return p;
    const w = st.cur.built.waterInfo?.(p.x - st.off.x, p.z - st.off.z);
    if (!w) return p;
    const need = w.h + MARGIN - w.d + 0.05; // lo justo para salir del agua
    if (need > 2.6) return null;            // demasiado lejos del sendero: se busca otro punto
    const x = p.x + w.ux * need, z = p.z + w.uz * need, q = { ...p, x, z, y: st.cur.built.hAt(x - st.off.x, z - st.off.z) };
    return isWet(q) ? null : q;
  }
  /** busca un punto SECO cerca de uh0: lo aparta del agua o, si es un cruce, prueba hacia delante y luego hacia atrás */
  function pickDry(uh0, L, camPos) {
    const c = posAt(uh0, L), d0 = dryPoint(c);
    if (d0) return d0;
    const step = 0.25 / L;
    for (let k = 1; k <= 160; k++) {
      const f = dryPoint(posAt(uh0 + k * step, L));
      if (f) return f;
      const b = dryPoint(posAt(uh0 - k * step, L));
      if (b && Math.hypot(b.x - camPos.x, b.z - camPos.z) >= MIN_GAP) return b;
    }
    return c; // tramo mojado demasiado largo: se deja donde estaba
  }
  /** una vez por fotograma: dónde debe estar el senderista (siempre en seco), con un desplazamiento suave */
  function stepHiker(dt, camPos) {
    if (!st.hiker || !st.hikerOn || st.free) { st.hikerP = null; return; }
    const L = st.curve.getLength(), want = pickDry(st.u + AHEAD / L, L, camPos);
    if (st.hikerU == null || !dt || Math.abs(want.uh - st.hikerU) * L > 20) st.hikerU = want.uh; // al saltar de punto, sin deslizarse
    else {
      // más rápido que la cámara, para cruzar un arroyo de un salto en vez de quedarse sobre el agua
      const rate = (st.speed * 1000) / st.cur.terrain.cellM + 10, maxStep = (rate * dt) / L, d = want.uh - st.hikerU;
      st.hikerU += Math.max(-maxStep, Math.min(maxStep, d));
    }
    st.hikerU = Math.max(st.hikerU, st.u + MIN_GAP / L); // nunca dentro de la cámara
    let base = posAt(st.hikerU, L), dp = dryPoint(base); // en seco (apartado de la orilla si el sendero va por el agua)
    if (!dp) { // a mitad de un cruce: salta directamente a la orilla seca en vez de caminar sobre el agua
      st.hikerU = Math.max(want.uh, st.u + MIN_GAP / L);
      base = posAt(st.hikerU, L); dp = dryPoint(base);
    }
    st.hikerP = dp ?? want;
  }
  function updateHiker(dt) {
    const g = st.hiker?.group;
    if (!g) return;
    const t = st.hikerP;
    g.visible = st.hikerOn && !st.free && !!t;
    if (!g.visible) return;
    const L = st.curve.getLength();
    g.position.set(t.x, t.y, t.z); // la curva va a la altura de los ojos: se baja al suelo
    const capped = t.over >= EXTRA - 1e-6;
    let dx, dz;
    if (t.over > 0) { dx = t.tx; dz = t.tz; }
    else {
      const q = st.curve.getPointAt(Math.min(1, t.uh + 0.6 / L)), r = st.curve.getPointAt(Math.max(0, t.uh - 0.6 / L));
      dx = q.x - r.x; dz = q.z - r.z;
    }
    if (capped || dx * dx + dz * dz < 1e-8) { dx = camera.position.x - t.x; dz = camera.position.z - t.z; } // al final te espera mirándote
    const yaw = Math.atan2(dx, dz);
    st.hikerYaw = st.hikerYaw == null ? yaw : lerpAngle(st.hikerYaw, yaw, dt ? 1 - Math.exp(-dt * 8) : 1);
    g.rotation.y = st.hikerYaw;
    st.hikerMove += ((st.playing && !capped ? 1 : 0) - st.hikerMove) * (dt ? 1 - Math.exp(-dt * 6) : 1);
    st.hikerPhase += dt * Math.min(1.5, 0.9 * (0.65 + st.speed * 2)) * Math.PI * 2 * st.hikerMove;
    st.hiker.pose(st.hikerPhase, st.hikerMove, performance.now() / 1000);
  }
  $('tour-refs').addEventListener('click', () => {
    st.refsOn = !st.refsOn;
    localStorage.setItem('rutasdr.refs', st.refsOn ? '1' : '0');
    $('tour-refs').classList.toggle('off', !st.refsOn);
    $('tour-refs').setAttribute('aria-pressed', String(st.refsOn));
  });
  $('tour-more').addEventListener('click', () => $('tour-bar').classList.toggle('expanded'));
  $('tour-hiker').addEventListener('click', () => {
    st.hikerOn = !st.hikerOn;
    localStorage.setItem('rutasdr.hiker', st.hikerOn ? '1' : '0');
    $('tour-hiker').classList.toggle('off', !st.hikerOn);
    $('tour-hiker').setAttribute('aria-pressed', String(st.hikerOn));
  });

  /**
   * "Ir a un punto": te pone de pie, en primera persona, en el punto del sendero más cercano (pausado, para mirar
   * alrededor). Si el objetivo (cumbre, valle) no está en el sendero, la vista se orienta hacia él, inclinada hacia arriba.
   * Devuelve false si el punto queda lejos del sendero (entonces quien llama usa la vista aérea).
   */
  /** de pie en un punto fuera del sendero, mirando hacia el camino y un poco hacia arriba */
  function standFree(cur, fx, fy, near, info) {
    const N = cur.built.N, x = Math.min(N - 1, Math.max(1, fx)), z = Math.min(N - 1, Math.max(1, fy));
    if (!st.active) start({ paused: true, u: near.km / cur.prof.total });
    else { st.playing = false; setPlayIcon(); }
    st.u = near.km / st.total;
    st.free = { fx: x, fz: z, y: null, yaw: Math.atan2(near.fx - x, near.fy - z) }; // de cara al sendero
    st.lock = null; st.yawOff = 0; st.pitchOff = 0.14; st.keys.clear();
    if (info) showInfo(info);
    else showBanner('<span class="ic">📍</span> <b>Fuera del sendero</b><br><span>Arrastra para mirar · WASD para caminar · ▶ para volver al camino</span>');
    update(0);
    return true;
  }

  /** caminar (WASD) y seguir el suelo cuando se está fuera del sendero */
  function moveFree(dt) {
    const f = st.free, N = st.cur.built.N;
    if (st.keys.size && dt) {
      const yaw = st.yaw + st.yawOff;
      let fw = 0, rt = 0;
      for (const k of st.keys) { if (k === 'w' || k === 'arrowup') fw++; else if (k === 's' || k === 'arrowdown') fw--; else if (k === 'd' || k === 'arrowright') rt++; else if (k === 'a' || k === 'arrowleft') rt--; }
      const sp = 2.2 * dt; // celdas por segundo
      f.fx = Math.min(N - 1, Math.max(1, f.fx + (Math.sin(yaw) * fw - Math.cos(yaw) * rt) * sp));
      f.fz = Math.min(N - 1, Math.max(1, f.fz + (Math.cos(yaw) * fw + Math.sin(yaw) * rt) * sp));
    }
    const ty = st.cur.built.hAt(f.fx, f.fz) + EYE;
    f.y = f.y == null || !dt ? ty : f.y + (ty - f.y) * (1 - Math.exp(-dt * 10));
  }
  addEventListener('keydown', (e) => {
    if (!st.active || !st.free || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    if (('wasd'.includes(k) && k.length === 1) || k.startsWith('arrow')) { st.keys.add(k); e.preventDefault(); }
  });
  addEventListener('keyup', (e) => st.keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => st.keys.clear());

  function startAt(fx, fy, { lookAt = null, maxCells = 14, info = null } = {}) {
    const cur = getCurrent();
    if (!cur?.prof) return false;
    let bi = 0, bd = Infinity;
    cur.prof.pts.forEach((p, i) => { const d = Math.hypot(p.fx - fx, p.fy - fy); if (d < bd) { bd = d; bi = i; } });
    if (bd > maxCells) return standFree(cur, fx, fy, cur.prof.pts[bi], info);
    const p = cur.prof.pts[bi];
    if (!st.active) start({ paused: true, u: p.km / cur.prof.total });
    else { st.u = p.km / st.total; st.playing = false; setPlayIcon(); }
    st.lastStop = -1; st.haveDir = false; st.yawOff = 0; st.lock = null;
    st.pitchOff = 0.14; // un poco hacia arriba: se ve el cielo y las cumbres, no solo la ladera
    if (lookAt && Math.hypot(lookAt.x - p.fx, lookAt.z - p.fy) > 1.5) st.lock = { pos: lookAt.clone(), t: 9 };
    update(0);
    if (info) showInfo(info);
    return true;
  }

  /** salta al punto del sendero más cercano a una celda del mapa (desde el minimapa) */
  function seekToCell(fx, fy) {
    if (!st.active) return;
    let bi = 0, bd = Infinity;
    st.prof.pts.forEach((p, i) => { const d = (p.fx - fx) ** 2 + (p.fy - fy) ** 2; if (d < bd) { bd = d; bi = i; } });
    st.u = st.prof.pts[bi].km / st.total;
    st.free = null;
    st.lastStop = -1; st.haveDir = false;
    if (!st.playing) update(0);
  }

  function start(opts = {}) {
    const cur = getCurrent();
    if (!cur?.prof || st.active) return;
    st.cur = cur; st.prof = cur.prof; st.off.copy(cur.built.mesh.position);
    st.curve = buildCurve(cur);
    st.total = cur.prof.total;
    st.saved = { pos: camera.position.clone(), tgt: controls.target.clone(), near: camera.near, fov: camera.fov };
    // atmósfera: la niebla cercana desvanece las montañas lejanas
    st.fog = scene.fog;
    scene.fog = new THREE.Fog(st.fog.color.clone(), 12, cur.built.N * 0.8);
    cur.built.setEdgeFog?.(true);
    st.active = true; st.playing = !opts.paused; st.u = opts.u ?? 0; st.haveDir = false; st.lastStop = -1;
    st.yawOff = st.pitchOff = 0; st.zoom = 1;
    controls.enabled = false;
    camera.near = 0.05; camera.fov = FOV; camera.updateProjectionMatrix();
    cursor.visible = false;
    $('hud').hidden = true;
    createLandmarkLabels();
    setupHiker();
    for (const m of cur.markers?.group.children ?? []) m.scale.setScalar(0.5); // paradas más pequeñas al pasar junto a ellas
    document.body.classList.add('touring');
    $('tour').hidden = false;
    $('tour-seek').value = Math.round(st.u * 1000);
    $('tour-banner').classList.remove('show');
    setPlayIcon();
    update(0);
    if (!opts.paused) showBanner(`<span class="ic">🥾</span> <b>${cur.route.name}</b><br><span>${f1(st.total)} km · arrastra para mirar alrededor · espacio = pausa</span>`);
  }

  function stop() {
    if (!st.active) return;
    st.active = false; st.playing = false;
    const s = st.saved;
    camera.position.copy(s.pos); controls.target.copy(s.tgt);
    camera.near = s.near; camera.fov = s.fov; camera.updateProjectionMatrix();
    if (st.fog) scene.fog = st.fog;
    st.cur.built.setEdgeFog?.(false);
    controls.enabled = true; controls.update();
    for (const it of st.cur.markers?.items ?? []) it.label.style.opacity = '';
    for (const l of st.lms) l.el.remove();
    st.lms = [];
    for (const m of st.cur.markers?.group.children ?? []) m.scale.setScalar(1);
    removeHiker();
    st.free = null; st.keys.clear();
    ring.visible = false;
    $('tour').hidden = true;
    document.body.classList.remove('touring');
    $('hud').hidden = false;
    onCursor(-1);
  }

  function update(dt) {
    if (!st.active) return;
    if (st.playing) {
      st.u += (st.speed * dt) / st.total;
      if (st.u >= 1) {
        st.u = 1; st.playing = false; setPlayIcon();
        const last = st.prof.stops.at(-1);
        showBanner(`<span class="ic">🏁</span> <b>Fin del recorrido</b><br><span>${f1(st.total)} km · ↑${Math.round(st.prof.up)} m ↓${Math.round(st.prof.down)} m${last ? ` · ${last.name}` : ''}</span>`);
      }
    }
    const u = st.u, L = st.curve.getLength();
    const free = st.free;
    let pos, dir;
    if (free) { // de pie fuera del sendero: la posición la fija el punto elegido (y WASD)
      moveFree(dt);
      pos = new THREE.Vector3(free.fx + st.off.x, free.y, free.fz + st.off.z);
      dir = new THREE.Vector3();
      st.yaw = free.yaw; st.pitch = 0; st.haveDir = true;
    } else {
      pos = st.curve.getPointAt(u);
      dir = st.curve.getPointAt(Math.min(1, u + LOOK / L)).sub(pos);
    }
    stepHiker(dt, pos); // posición del senderista (siempre en seco) para este fotograma
    let hikerFrame = null;
    if (!free && st.hiker && st.hikerOn && st.hikerP) {
      const hp = st.hikerP;
      const dy = hp.y + 0.28 - pos.y, dh = Math.hypot(hp.x - pos.x, hp.z - pos.z);
      hikerFrame = Math.max(-0.5, Math.min(0.8, Math.atan2(dy, dh) + 0.2)); // ~11° por encima de él: queda abajo, lejos de la barra y los avisos
    }
    if (dir.lengthSq() > 1e-6) {
      const yawT = Math.atan2(dir.x, dir.z);
      let pitchT = Math.max(-0.5, Math.min(0.5, Math.asin(dir.y / dir.length()))) * 0.45 + 0.1;
      if (hikerFrame != null) pitchT = hikerFrame;
      // // sigue la pendiente solo en parte, con un poco de inclinación hacia arriba (se ve el cielo)
      if (!st.haveDir) { st.yaw = yawT; st.pitch = pitchT; st.haveDir = true; }
      else {
        const k = 1 - Math.exp(-dt * 3.2);
        st.yaw = lerpAngle(st.yaw, yawT, dt ? k : 1); st.pitch += (pitchT - st.pitch) * (dt ? k : 1);
      }
    }
    if (st.lock && !st.dragging) {
      // mirar hacia la cumbre elegida (se mantiene unos segundos y luego la vista vuelve al frente)
      st.lock.t -= dt;
      const dx = st.lock.pos.x + st.off.x - pos.x, dz = st.lock.pos.z + st.off.z - pos.z, dy = st.lock.pos.y + 6 - pos.y;
      const wantYaw = Math.atan2(dx, dz), wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
      const k = 1 - Math.exp(-dt * 4);
      const dyaw = ((wantYaw - st.yaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      st.yawOff += (dyaw - st.yawOff) * (dt ? k : 1);
      st.pitchOff += ((wantPitch - st.pitch) - st.pitchOff) * (dt ? k : 1);
      if (st.lock.t <= 0) st.lock = null;
    } else if (!st.dragging && st.playing) { const d = Math.exp(-dt * 0.7); st.yawOff *= d; st.pitchOff *= d; } // la vista vuelve sola al frente
    const yaw = st.yaw + st.yawOff, pitch = Math.max(-1.45, Math.min(1.45, st.pitch + st.pitchOff));
    const fov = FOV / st.zoom; // acercar (solo detenido); al seguir vuelve solo a la vista normal
    if (st.playing && st.zoom > 1) st.zoom = Math.max(1, st.zoom * Math.exp(-dt * 4));
    if (Math.abs(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (st.playing) st.phase += dt * 1.9;
    camera.position.copy(pos);
    camera.position.y += Math.sin(st.phase * Math.PI * 2) * 0.012; // balanceo al caminar
    camera.lookAt(pos.x + Math.sin(yaw) * Math.cos(pitch), pos.y + Math.sin(pitch), pos.z + Math.cos(yaw) * Math.cos(pitch));

    camera.rotateZ(Math.sin(st.phase * Math.PI) * 0.004);
    updateLandmarkLabels();
    updateHiker(dt);

    // datos en pantalla
    const km = u * st.total, idx = Math.min(st.prof.pts.length - 1, Math.round(km / 0.05));
    const p = st.prof.pts[idx], g = gradeAt(st.prof, idx);
    if (free) {
      let bd = Infinity;
      for (const q of st.prof.pts) { const d = (q.fx - free.fx) ** 2 + (q.fy - free.fz) ** 2; if (d < bd) bd = d; }
      $('tour-info').textContent = `Fuera del sendero · a ${f1((Math.sqrt(bd) * st.cur.terrain.cellM) / 1000)} km del camino`;
    } else $('tour-info').textContent = `km ${f1(km)} / ${f1(st.total)} · ${Math.round(p.ele)} m · ${g >= 0 ? '+' : ''}${Math.round(g)} %`;
    if (document.activeElement !== $('tour-seek')) $('tour-seek').value = Math.round(u * 1000);
    if ((st.frame++ & 3) === 0) onCursor(idx);

    // aviso al pasar por un punto
    const stops = st.prof.stops;
    let passed = -1;
    for (let i = 0; i < stops.length; i++) if (stops[i].km <= km + 0.02) passed = i;
    if (!free && passed !== st.lastStop) {
      if (passed >= 0 && st.lastStop !== passed && (passed > st.lastStop || !st.playing)) {
        const s = stops[passed], t = POI_TYPES[s.type];
        const leg = st.prof.legs.find((l) => l.to === s);
        showBanner(`<span class="ic">${t.icon}</span> <b>${s.name}</b>${s.ele ? ` · ${s.ele} m` : ''}<br><span>${t.label} · km ${f1(s.km)}${leg ? ` · tramo anterior ${f1(leg.km)} km, ↑${Math.round(leg.up)} m` : ''}</span>`);
      }
      st.lastStop = passed;
    }
    if (st.bannerT > 0 && (st.bannerT -= dt) <= 0) $('tour-banner').classList.remove('show');

    // etiquetas: solo los puntos cercanos
    for (const it of st.cur.markers?.items ?? []) {
      const d = pos.distanceTo(it.position.clone().add(st.off));
      it.label.style.opacity = d < LABEL_RANGE ? '' : '0';
    }
  }

  // ---- controles ----
  $('tour-play').addEventListener('click', () => {
    if (st.free) { // estabas fuera del sendero: vuelve al punto más cercano del camino y echa a andar
      st.free = null; st.haveDir = false; st.playing = true; setPlayIcon(); st.lastStop = -1;
      showBanner('<span class="ic">🥾</span> <b>De vuelta en el sendero</b>');
      return;
    }
    if (st.u >= 1) st.u = 0;
    st.playing = !st.playing; setPlayIcon();
    if (st.playing) { st.zoom = 1; $('tour-banner').classList.remove('show'); st.bannerT = 0; }
    else showLookHint();
  });
  // detenerse a mirar alrededor: la vista se queda fija en este punto del camino hasta que sigas
  function showLookHint() {
    showBanner(`<span class="ic">🔭</span> <b>Detenido: mira alrededor</b><br><span>${MOBILE.matches ? 'Arrastra para girar en 360°' : 'Arrastra o usa las flechas para girar en 360° · rueda para acercar'} · ▶ para seguir</span>`);
    st.bannerT = Infinity; // el aviso se queda mientras estés detenido
  }
  canvas.addEventListener('wheel', (e) => {
    if (!st.active || st.playing) return;
    e.preventDefault();
    st.zoom = Math.max(1, Math.min(3.2, st.zoom * Math.exp(-e.deltaY * 0.0015)));
  }, { passive: false });
  addEventListener('keydown', (e) => { // detenido sobre el camino: las flechas giran la vista
    if (!st.active || st.playing || st.free || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, select, textarea')) return;
    const k = e.key;
    if (k === 'ArrowLeft') st.yawOff += 0.12; else if (k === 'ArrowRight') st.yawOff -= 0.12;
    else if (k === 'ArrowUp') st.pitchOff += 0.08; else if (k === 'ArrowDown') st.pitchOff -= 0.08;
    else return;
    e.preventDefault(); update(0);
  });
  $('tour-speed').addEventListener('change', (e) => { st.speed = +e.target.value; });
  $('tour-seek').addEventListener('input', (e) => { st.free = null; st.u = +e.target.value / 1000; st.lastStop = -1; if (!st.playing) update(0); });
  $('tour-exit').addEventListener('click', stop);
  addEventListener('keydown', (e) => {
    if (!st.active) return;
    if (e.key === 'Escape') stop();
    else if (e.key === ' ' && e.target === document.body) { e.preventDefault(); $('tour-play').click(); }
  });
  canvas.addEventListener('pointerdown', (e) => { if (st.active) { st.lock = null; st.dragging = true; st.lx = e.clientX; st.ly = e.clientY; st.px = e.clientX; st.py = e.clientY; st.pt = performance.now(); canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener('pointermove', (e) => {
    if (!st.active || !st.dragging) return;
    const dx = e.clientX - st.lx, dy = e.clientY - st.ly;
    st.lx = e.clientX; st.ly = e.clientY;
    st.yawOff -= dx * 0.005;
    st.pitchOff -= dy * 0.004;
  });
  const endDrag = () => { st.dragging = false; };

  /** punto del terreno (en celdas) que queda bajo el cursor: se avanza por el rayo hasta cruzar la superficie */
  const _o = new THREE.Vector3(), _dv = new THREE.Vector3();
  function terrainAt(cx, cy) {
    const built = st.cur?.built;
    if (!built) return null;
    const r = canvas.getBoundingClientRect(), N = built.N;
    _o.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1, 0.5).unproject(camera);
    _dv.copy(_o).sub(camera.position).normalize();
    const ox = camera.position.x - st.off.x, oz = camera.position.z - st.off.z, oy = camera.position.y - st.off.y;
    const inside = (x, z) => x > 1 && z > 1 && x < N - 2 && z < N - 2;
    let prev = 0, step = 0.15;
    for (let t = 0.15; t < N * 1.2; t += step) {
      const x = ox + _dv.x * t, z = oz + _dv.z * t;
      if (!inside(x, z)) { if (t > 1) return null; continue; }
      if (oy + _dv.y * t <= built.hAt(x, z)) {
        let a = prev, b = t; // afina el cruce
        for (let k = 0; k < 8; k++) { const m = (a + b) / 2; (oy + _dv.y * m <= built.hAt(ox + _dv.x * m, oz + _dv.z * m)) ? (b = m) : (a = m); }
        return { fx: ox + _dv.x * b, fz: oz + _dv.z * b };
      }
      prev = t; step = Math.min(0.6, step * 1.04); // pasos más largos a distancia
    }
    return null;
  }

  /** como en Street View: te pone de pie en el punto elegido, conservando hacia dónde mirabas */
  function walkTo(fx, fz) {
    const built = st.cur.built, N = built.N;
    const w = built.waterInfo?.(fx, fz);
    if (w && w.d < w.h + 0.45) { fx += w.ux * (w.h + 0.6 - w.d); fz += w.uz * (w.h + 0.6 - w.d); } // nunca dentro del agua
    fx = Math.min(N - 2, Math.max(2, fx)); fz = Math.min(N - 2, Math.max(2, fz));
    let bi = 0, bd = Infinity;
    st.prof.pts.forEach((p, i) => { const d = (p.fx - fx) ** 2 + (p.fy - fz) ** 2; if (d < bd) { bd = d; bi = i; } });
    st.playing = false; setPlayIcon();
    st.u = st.prof.pts[bi].km / st.total;
    st.free = { fx, fz, y: null, yaw: st.yaw + st.yawOff };
    st.yawOff = 0; st.pitchOff = Math.max(-0.1, Math.min(0.2, st.pitchOff)); st.zoom = 1;
    st.lock = null; st.keys.clear(); st.lastStop = -1;
    showBanner('<span class="ic">📍</span> <b>Estás aquí</b><br><span>Arrastra para mirar · clic en otro punto para ir · WASD para caminar · ▶ vuelve al camino</span>');
    update(0);
  }

  // aro que marca a dónde irías al hacer clic (solo con ratón)
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.24, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthTest: false }));
  ring.renderOrder = 10; ring.visible = false; scene.add(ring);
  canvas.addEventListener('pointermove', (e) => {
    if (!st.active || st.dragging || e.pointerType === 'touch') { ring.visible = false; return; }
    const hit = pick?.(e.clientX, e.clientY) ? null : terrainAt(e.clientX, e.clientY);
    ring.visible = !!hit;
    if (hit) ring.position.set(hit.fx + st.off.x, st.cur.built.hAt(hit.fx, hit.fz) + st.off.y + 0.04, hit.fz + st.off.z);
  });
  canvas.addEventListener('pointerleave', () => { ring.visible = false; });

  canvas.addEventListener('pointerup', (e) => {
    // toque corto (sin arrastrar): sobre un punto elevado, mirar hacia él; sobre el suelo, ir hasta allí
    const tap = st.active && st.dragging && Math.hypot(e.clientX - st.px, e.clientY - st.py) < 6 && performance.now() - st.pt < 500;
    endDrag();
    if (!tap) return;
    const hit = pick?.(e.clientX, e.clientY);
    if (hit) { st.lock = { pos: hit.local.clone(), t: 9 }; showInfo(hit.info); return; }
    const g = terrainAt(e.clientX, e.clientY);
    if (g) { ring.visible = false; walkTo(g.fx, g.fz); }
  });
  canvas.addEventListener('pointercancel', endDrag);

  /** diagnóstico: ¿la posición natural del senderista (sin validar) y la final caen sobre el agua? */
  function debugHiker() {
    if (!st.active || !st.hikerP) return null;
    const nat = posAt(st.u + AHEAD / st.curve.getLength(), st.curve.getLength());
    const L = st.curve.getLength(), w = st.cur.built.waterInfo?.(st.hikerP.x - st.off.x, st.hikerP.z - st.off.z);
    return { natural: isWet(nat), final: isWet(st.hikerP), u: st.u, uh: st.hikerU, camDist: (st.hikerU - st.u) * L, w, over: st.hikerP.over, L };
  }
  return { start, startAt, stop, update, seekToCell, debugHiker, get active() { return st.active; } };
}
