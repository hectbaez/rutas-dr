import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadTerrain } from './terrain.js';
import { buildSmoothMesh } from './smooth.js';
import { buildMarkers, buildLandmarks, buildValleys, POI_TYPES } from './markers.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { computeProfile, drawProfile, gradeAt, fmtTime } from './profile.js';
import { createTour } from './tour.js';
import { createMinimap } from './minimap.js';
import { initMyRoutes } from './myroutes.js';
import { fetchRivers } from './gpx.js';

const $ = (id) => document.getElementById(id);
const DIFF = {
  hiking: 'Senderismo', mountain_hiking: 'Montaña',
  demanding_mountain_hiking: 'Exigente', alpine_hiking: 'Alpino',
};

// ---------- escena ----------
const view = $('view');
const renderer = new THREE.WebGLRenderer({ antialias: !matchMedia('(pointer: coarse)').matches && devicePixelRatio < 1.5 }); // bordes suaves solo si la pantalla es de densidad normal (en pantallas densas no hace falta y cuesta mucho)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
view.appendChild(renderer.domElement);
const labelRenderer = new CSS2DRenderer({ element: $('labels') });
const scene = new THREE.Scene();
const HORIZON = '#d4e6f4';
// cielo: cúpula con degradado, calima en el horizonte y el sol en su sitio (la misma dirección que la luz)
const skyUniforms = { uSun: { value: new THREE.Vector3(-0.55, 0.7, 0.35).normalize() } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize( position ); gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: `
      varying vec3 vDir; uniform vec3 uSun;
      void main() {
        vec3 d = normalize( vDir ); float h = clamp( d.y, 0.0, 1.0 );
        vec3 hor = vec3( 0.831, 0.902, 0.957 ), mid = vec3( 0.55, 0.75, 0.93 ), zen = vec3( 0.20, 0.44, 0.80 );
        vec3 c = mix( hor, mid, smoothstep( 0.0, 0.22, h ) );
        c = mix( c, zen, smoothstep( 0.18, 0.85, h ) );
        float s = max( dot( d, normalize( uSun ) ), 0.0 );
        c += vec3( 1.0, 0.86, 0.62 ) * ( pow( s, 8.0 ) * 0.16 + pow( s, 64.0 ) * 0.28 ) + vec3( 1.0, 0.96, 0.85 ) * smoothstep( 0.9993, 0.9997, s ) * 1.5;
        gl_FragColor = vec4( c, 1.0 );
      }`,
}));
sky.renderOrder = -1; sky.frustumCulled = false; sky.scale.setScalar(500); // se ajusta al tamaño del mapa en fitSun (debe quedar dentro del plano lejano)
scene.add(sky);
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 5000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.49;
controls.screenSpacePanning = false; // el botón derecho desplaza el mapa sobre el suelo
controls.minDistance = 4;
scene.add(new THREE.HemisphereLight('#ffffff', '#6b7a55', 1.5));
const sun = new THREE.DirectionalLight('#fff0d0', 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.15;
scene.add(sun, sun.target);

function fitSun(N) {
  sun.position.set(-N * 0.7, N * 0.9, N * 0.45);
  skyUniforms.uSun.value.copy(sun.position).normalize();
  sky.scale.setScalar(N * 6);
  const s = sun.shadow.camera, r = N * 0.78;
  s.left = -r; s.right = r; s.top = r; s.bottom = -r; s.near = 1; s.far = N * 3;
  s.updateProjectionMatrix();
}

function disposeObject(o) {
  o.traverse((n) => {
    if (n === cursor) return; // el cursor del perfil se reutiliza entre rutas
    if (n.isCSS2DObject) n.element.remove();
    n.geometry?.dispose();
    if (n.material) [].concat(n.material).forEach((m) => m.dispose());
    n.dispose?.();
  });
}

function resize() {
  const { clientWidth: w, clientHeight: h } = view;
  renderer.setSize(w, h, false); // false: el tamaño CSS lo da la hoja de estilos, no el canvas
  labelRenderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(view);

// ---------- calidad (en móvil o equipos modestos arranca en "baja") ----------
const MQ = matchMedia('(max-width: 820px), (max-height: 520px) and (pointer: coarse)'); // mismo criterio que el CSS móvil
const COARSE = matchMedia('(pointer: coarse)').matches;
const QUALITY = {
  low:  { detail: 1, trees: 0.4,  shadow: 1024, dpr: 1,   trail: 2048, cells: 128 },
  mid:  { detail: 2, trees: 0.75, shadow: 2048, dpr: 1.5, trail: 3072, cells: 160 },
  high: { detail: 2, trees: 1,    shadow: 4096, dpr: 2,   trail: 3072, cells: 192 },
};
let qName = localStorage.getItem('quality');
if (!QUALITY[qName]) qName = (MQ.matches || COARSE || (navigator.deviceMemory && navigator.deviceMemory <= 4)) ? 'low' : 'high';
const Q = () => QUALITY[qName];
function applyQuality() {
  const q = Q();
  renderer.setPixelRatio(Math.min(devicePixelRatio, q.dpr));
  sun.shadow.mapSize.set(q.shadow, q.shadow);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } // se recrea con el nuevo tamaño
  resize();
}
$('quality').value = qName;
applyQuality();

// ---------- interfaz móvil: menú lateral, panel plegable, etiquetas ----------
function setDrawer(open) { document.body.classList.toggle('drawer-open', open); }
function setSheet(open) {
  document.body.classList.toggle('sheet-open', open);
  $('sheet-toggle').textContent = open ? '▼' : '▲';
  $('sheet-toggle').setAttribute('aria-expanded', String(open));
}
$('menu-btn').addEventListener('click', () => setDrawer(true));
$('drawer-close').addEventListener('click', () => setDrawer(false));
$('scrim').addEventListener('click', () => setDrawer(false));
$('sheet-toggle').addEventListener('click', () => setSheet(!document.body.classList.contains('sheet-open')));
MQ.addEventListener('change', () => { setDrawer(false); setSheet(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') setDrawer(false); });
function setLabels(on) { document.body.classList.toggle('nolabels', !on); }
$('lbl').checked = !MQ.matches; // en el móvil las etiquetas flotantes empiezan ocultas
setLabels($('lbl').checked);
$('lbl').addEventListener('change', (e) => setLabels(e.target.checked));
$('hint').textContent = COARSE
  ? 'Un dedo: girar · dos dedos: acercar y mover · toca el mini mapa para ir a un punto'
  : 'Mover el mapa: botón derecho + arrastrar, WASD o el mini mapa';
$('empty').textContent = MQ.matches ? 'Toca ☰ para elegir una ruta' : 'Elige una ruta de la lista para cargar su mapa';

// ---------- navegación por el mapa ----------
const keys = new Set();
addEventListener('keydown', (e) => {
  if (tour.active || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, select, textarea')) return;
  const k = e.key.toLowerCase();
  if (('wasd'.includes(k) && k.length === 1) || k.startsWith('arrow')) { keys.add(k); e.preventDefault(); fly = null; }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());

const _f = new THREE.Vector3(), _r = new THREE.Vector3();
/** WASD / flechas: desplaza el punto de mira (y la cámara) sobre el suelo, relativo a hacia dónde miras */
function moveWithKeys(dt) {
  if (!keys.size || !current) return;
  camera.getWorldDirection(_f); _f.y = 0;
  if (_f.lengthSq() < 1e-6) return;
  _f.normalize(); _r.set(-_f.z, 0, _f.x);
  let fx = 0, fr = 0;
  if (keys.has('w') || keys.has('arrowup')) fx += 1;
  if (keys.has('s') || keys.has('arrowdown')) fx -= 1;
  if (keys.has('d') || keys.has('arrowright')) fr += 1;
  if (keys.has('a') || keys.has('arrowleft')) fr -= 1;
  if (!fx && !fr) return;
  const speed = Math.max(8, camera.position.distanceTo(controls.target)) * 0.7 * dt;
  const dx = (_f.x * fx + _r.x * fr) * speed, dz = (_f.z * fx + _r.z * fr) * speed;
  controls.target.x += dx; controls.target.z += dz;
  camera.position.x += dx; camera.position.z += dz;
}

/** mantiene el punto de mira dentro del mapa, a la altura del suelo, y la cámara sobre el terreno */
function followGround(dt) {
  if (!current) return;
  const { built } = current, N = built.N, h = N / 2, off = built.mesh.position, t = controls.target;
  const cx = Math.min(h - 2, Math.max(-h + 2, t.x)), cz = Math.min(h - 2, Math.max(-h + 2, t.z));
  if (cx !== t.x || cz !== t.z) { camera.position.x += cx - t.x; camera.position.z += cz - t.z; t.x = cx; t.z = cz; }
  if (!fly) {
    const dy = (built.hAt(t.x - off.x, t.z - off.z) - t.y) * Math.min(1, dt * 4);
    t.y += dy; camera.position.y += dy;
  }
  const floor = built.hAt(camera.position.x - off.x, camera.position.z - off.z) + 0.8;
  if (camera.position.y < floor) camera.position.y = floor;
}

// ---------- minimapa ----------
const minimap = createMinimap({
  canvas: $('mm-canvas'),
  onPick: (fx, fy, { drag }) => {
    if (!current) return;
    if (tour.active) { tour.seekToCell(fx, fy); return; } // en el recorrido: saltar a ese punto del sendero
    const { built } = current, N = built.N;
    const x = Math.min(N - 2, Math.max(2, fx)), z = Math.min(N - 2, Math.max(2, fy));
    const to = new THREE.Vector3(x - N / 2, built.hAt(x, z), z - N / 2);
    if (drag) { // arrastrando: el punto de mira sigue al cursor
      const d = to.clone().sub(controls.target); fly = null;
      controls.target.add(d); camera.position.add(d);
    } else goTo(new THREE.Vector3(x, built.hAt(x, z), z), { look: false });
  },
});
const _dir = new THREE.Vector3();
function drawMinimap() {
  if (!current) return;
  const off = current.built.mesh.position;
  camera.getWorldDirection(_dir);
  minimap.draw({
    x: camera.position.x - off.x, z: camera.position.z - off.z,
    yaw: Math.atan2(_dir.x, _dir.z),
    hfov: Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect),
    target: tour.active ? null : { x: controls.target.x - off.x, z: controls.target.z - off.z },
  });
}

// ---------- tocar un punto elevado (parada, cumbre o valle): ver de qué se trata ----------
const _ndc = new THREE.Vector3(), _wp = new THREE.Vector3();
/**
 * Devuelve {info, local} del punto elevado más cercano a la pantalla (cx, cy), o null.
 * La selección es por cercanía en pantalla (no por rayo) para que se acierte con cualquier zoom y con el dedo.
 */
function pickAt(cx, cy) {
  if (!current?.pickables?.length) return null;
  const r = renderer.domElement.getBoundingClientRect();
  const maxPx = COARSE ? 40 : 28;
  let best = null, bestD = maxPx;
  for (const m of current.pickables) {
    m.getWorldPosition(_wp);
    for (const oy of m.userData.samples ?? [0]) {
      _ndc.set(_wp.x, _wp.y + oy, _wp.z).project(camera);
      if (_ndc.z > 1 || _ndc.z < -1) continue; // detrás de la cámara o fuera del alcance
      const d = Math.hypot(((_ndc.x + 1) / 2) * r.width + r.left - cx, ((1 - _ndc.y) / 2) * r.height + r.top - cy);
      if (d < bestD) { bestD = d; best = m; }
    }
  }
  if (!best) return null;
  best.getWorldPosition(_wp);
  return { info: best.userData.info, local: _wp.clone().sub(current.built.mesh.position) };
}
/** "Ir a un punto": primera persona, de pie en el sendero junto al punto (local = coordenadas de celda); si queda lejos, vista aérea */
function goTo(local, { look = true, info = null } = {}) {
  if (!current) return;
  hideInfoCard();
  if (!tour.startAt(local.x, local.z, { lookAt: look ? local : null, info })) {
    flyTo(local.clone().add(current.built.mesh.position), current.built.N * 0.18);
  }
}
let cardWorld = null, cardInfo = null;
function showInfoCard(info, world) {
  $('info-ic').textContent = info.icon ?? '📍';
  $('info-name').textContent = info.name;
  $('info-sub').textContent = [info.typeLabel, info.ele ? info.ele + ' m' : null, info.km != null ? 'km ' + f1(info.km) + ' de la ruta' : null].filter(Boolean).join(' · ');
  const note = [info.note, info.derived && !/deriv/i.test(info.note ?? '') ? 'Posición derivada de los tramos de OSM (no hay un punto exacto en el mapa).' : null].filter(Boolean).join(' ');
  $('info-note').textContent = note; $('info-note').hidden = !note;
  $('info-osm').hidden = !info.url; if (info.url) $('info-osm').href = info.url;
  cardWorld = world; cardInfo = info;
  $('info-card').hidden = false;
}
function hideInfoCard() { $('info-card').hidden = true; cardWorld = null; }
$('info-close').addEventListener('click', hideInfoCard);
$('info-go').addEventListener('click', () => { if (cardWorld && current) goTo(cardWorld.clone().sub(current.built.mesh.position), { info: cardInfo }); });
{ // un toque corto (sin arrastrar) sobre un punto abre la ficha; sobre el vacío la cierra
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || tour.active) { down = null; return; }
    const tap = Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 500;
    down = null;
    if (!tap) return;
    const hit = pickAt(e.clientX, e.clientY);
    if (hit) showInfoCard(hit.info, hit.local.clone().add(current.built.mesh.position)); else hideInfoCard();
  });
}

// vuelo suave de la cámara hacia un punto
let fly = null;
function flyTo(worldPos, dist) {
  const dir = camera.position.clone().sub(controls.target).normalize();
  fly = {
    t0: performance.now(), dur: 800,
    fromT: controls.target.clone(), toT: worldPos.clone(),
    fromC: camera.position.clone(), toC: worldPos.clone().addScaledVector(dir, dist),
  };
}
let lastNow = 0, lastMini = 0;
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - lastNow) / 1000);
  lastNow = now;
  current?.built.tick?.(dt);
  if (fly) {
    const k = Math.min(1, (now - fly.t0) / fly.dur), e = k * k * (3 - 2 * k);
    controls.target.lerpVectors(fly.fromT, fly.toT, e);
    camera.position.lerpVectors(fly.fromC, fly.toC, e);
    if (k >= 1) fly = null;
  }
  if (tour.active) tour.update(dt);
  else { moveWithKeys(dt); controls.update(); followGround(dt); }
  if (now - lastMini > 90) { lastMini = now; drawMinimap(); }
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
});
controls.addEventListener('start', () => { fly = null; });

// ---------- estado ----------
let routes = [];
let current = null; // {route, terrain, built}
let loadToken = 0;

const f1 = (n) => n.toFixed(1).replace('.', ',');

function renderPois(items, offset, prof) {
  const ol = $('pois');
  ol.replaceChildren();
  items.forEach(({ poi, position, info }) => {
    const t = POI_TYPES[poi.type];
    const li = document.createElement('li');
    li.style.setProperty('--c', t.color);
    li.innerHTML = `<span class="ic">${t.icon}</span><span class="nm"></span><span class="ty"></span><span class="leg"></span>`;
    li.querySelector('.nm').textContent = poi.name;
    li.querySelector('.ty').textContent = `${t.label}${poi.ele ? ` · ${poi.ele} m` : ''} · km ${f1(poi.km)}`;
    const leg = prof?.legs.find((l) => l.to === poi);
    if (leg) li.querySelector('.leg').textContent = `↳ ${f1(leg.km)} km · ↑${Math.round(leg.up)} m ↓${Math.round(leg.down)} m · ~${fmtTime(leg.hours)}`;
    li.title = poi.note ?? '';
    li.addEventListener('click', () => { if (MQ.matches) setDrawer(false); goTo(position, { info }); });
    ol.appendChild(li);
  });
  $('poi-panel').hidden = !items.length;
}

// ---------- perfil de elevación ----------
const profCanvas = $('prof-canvas');
const cursor = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
let profApi = null, profHover = -1;

const tour = createTour({
  camera, controls, scene, canvas: renderer.domElement, cursor, pick: pickAt,
  getCurrent: () => current,
  onCursor: (i) => { if (current?.prof && profApi) profApi = drawProfile(profCanvas, current.prof, i); },
});
$('tour-start').addEventListener('click', () => { setDrawer(false); hideInfoCard(); tour.start(); });
$('export-btn').addEventListener('click', async () => {
  if (!current?.prof) return;
  const b = $('export-btn'), t = b.textContent;
  b.disabled = true; b.textContent = 'Generando imagen…';
  try { const { exportProfileImage } = await import('./export.js'); await exportProfileImage(current.route, current.prof); }
  finally { b.disabled = false; b.textContent = t; }
});

function setupProfile(prof, built) {
  if (cursor.parent) cursor.parent.remove(cursor);
  $('profile').hidden = !prof;
  if (!prof) return;
  built.mesh.add(cursor);
  cursor.visible = false;
  profHover = -1;
  $('prof-tip').textContent = `Perfil · ${COARSE ? "toca y arrastra" : "pasa el cursor"} para ver la altura y la pendiente · ↑${Math.round(prof.up)} m ↓${Math.round(prof.down)} m`;
  requestAnimationFrame(() => { profApi = drawProfile(profCanvas, prof, -1); });
}
const scrub = (e) => {
  const prof = current?.prof;
  if (!prof || !profApi) return;
  const i = profApi.indexAt(e.offsetX);
  if (i === profHover) return;
  profHover = i;
  profApi = drawProfile(profCanvas, prof, i);
  const p = prof.pts[i];
  const g = gradeAt(prof, i);
  $('prof-tip').textContent = `km ${f1(p.km)} · ${Math.round(p.ele)} m · pendiente ${g >= 0 ? '+' : ''}${Math.round(g)} %`;
  cursor.position.set(p.fx, current.built.hAt(p.fx, p.fy) + 0.6, p.fy);
  cursor.visible = true;
};
profCanvas.addEventListener('pointermove', scrub);
profCanvas.addEventListener('pointerdown', scrub);
profCanvas.addEventListener('pointerleave', () => {
  if (!current?.prof) return;
  profHover = -1;
  profApi = drawProfile(profCanvas, current.prof, -1);
  cursor.visible = false;
  const prof = current.prof;
  $('prof-tip').textContent = `Perfil · ${COARSE ? "toca y arrastra" : "pasa el cursor"} para ver la altura y la pendiente · ↑${Math.round(prof.up)} m ↓${Math.round(prof.down)} m`;
});
new ResizeObserver(() => { if (current?.prof) profApi = drawProfile(profCanvas, current.prof, profHover); }).observe(profCanvas);

/** encuadre inicial: todo el mapa a la vista, alejando la cámara en pantallas estrechas */
function frameCamera(built) {
  const N = built.N, midY = (built.minLevel + built.maxLevel) / 2;
  controls.target.set(0, midY * 0.8, 0);
  const k = Math.max(1, 0.9 / camera.aspect);
  camera.position.set(N * 0.55 * k, built.maxLevel + N * 0.45 * k, N * 0.75 * k);
  camera.far = N * 8;
  camera.updateProjectionMatrix();
  controls.maxDistance = N * 4;
}

// al girar el dispositivo (vertical <-> horizontal) se vuelve a encuadrar el mapa
let wasPortrait = null;
new ResizeObserver(() => {
  const portrait = view.clientHeight > view.clientWidth;
  if (wasPortrait !== null && portrait !== wasPortrait && current && !tour.active) frameCamera(current.built);
  wasPortrait = portrait;
}).observe(view);

function showRoute(route, terrain, { keepCamera = false } = {}) {
  tour.stop();
  if (current?.built) {
    scene.remove(current.built.mesh);
    disposeObject(current.built.mesh);
  }
  const exag = +$('exag').value;
  const built = buildSmoothMesh(terrain, route, exag, { detail: Q().detail, treeDensity: Q().trees, trailRes: Q().trail });
  const N = built.N;
  fitSun(N);
  // centrar la cuadrícula en el origen
  built.mesh.position.set(-N / 2, 0, -N / 2);
  const markers = buildMarkers(route.pois ?? [], terrain.toCell, built.hAt, built.poleH);
  built.mesh.add(markers.group);
  // cumbres de referencia (y la cumbre de la ruta): balizas visibles a distancia y etiquetas en el recorrido
  const lmList = [...(route.landmarks ?? []), ...(route.pois ?? []).filter((p) => p.type === 'summit')];
  const lms = buildLandmarks(lmList, terrain.toCell, built.hAt, N, terrain.cellM);
  built.mesh.add(lms.group);
  const vl = buildValleys(route.valleys ?? [], terrain.toCell, built.hAt, N, terrain.cellM);
  built.mesh.add(vl.group);
  hideInfoCard();
  built.setPathHighlight?.($('hl').checked);
  scene.add(built.mesh);
  current = { route, terrain, built, markers, landmarks: [...lms.items, ...vl.items], pickables: [...markers.pickables, ...lms.pickables, ...vl.pickables] };
  const prof = (terrain._prof ??= computeProfile(route, terrain));
  current.prof = prof;
  renderPois(markers.items, built.mesh.position, prof);
  setupProfile(prof, built);
  $('minimap').hidden = false;
  minimap.setup({ terrain, route, markers, landmarks: lms.items, valleys: vl.items });

  if (!keepCamera) frameCamera(built);
  scene.fog = new THREE.Fog(HORIZON, N * 1.8, N * 4.5);

  $('hud-name').textContent = route.name;
  $('appbar-route').textContent = route.name;
  $('hud-stats').textContent =
    `${f1(prof.total)} km en el trazado (${f1(prof.total3d)} km con relieve) · ↑${Math.round(prof.up)} m ↓${Math.round(prof.down)} m · ~${fmtTime(prof.hours)} (solo ida, Naismith) · ` +
    `${DIFF[route.difficulty] ?? 'Sin clasificar'} · celda ≈ ${Math.round(terrain.cellM)} m`;
  // la distancia real probablemente cae entre el trazado de OSM (que suele cortar curvas) y la suma de las etiquetas de los tramos
  const nominal = route.nominalKm;
  $('hud-range').textContent = nominal && nominal > prof.total3d * 1.03
    ? `Distancia real: probablemente entre ${f1(prof.total3d)} y ${f1(nominal)} km (trazado de OSM ↔ etiquetas de los tramos). Confírmala con un GPS.`
    : '';
  if (route.stats) { // ruta propia: lo medido por tu dispositivo
    const s = route.stats, hm = (sec) => fmtTime(sec / 3600);
    $('hud-stats').textContent = `${f1(prof.total)} km · ↑${Math.round(prof.up)} m ↓${Math.round(prof.down)} m${route.trackEle ? ' (altura de tu reloj)' : ''} · celda ≈ ${Math.round(terrain.cellM)} m`;
    $('hud-range').textContent = 'Tu registro: ' + f1(s.km) + ' km'
      + (s.durationS ? ` · ${hm(s.durationS)} en total` + (s.movingS ? ` (${hm(s.movingS)} en movimiento, ${f1(s.km / (s.movingS / 3600))} km/h)` : '') : '')
      + (s.gain != null ? ` · ↑${s.gain} m ↓${s.loss} m` : '') + '.';
  }
  $('hud-range').hidden = !$('hud-range').textContent;
  $('hud').hidden = false;
}

async function selectRoute(route, li) {
  const token = ++loadToken;
  document.querySelectorAll('#routes li.active, #mine-list li.active').forEach((e) => e.classList.remove('active'));
  li.classList.add('active');
  $('empty').hidden = true;
  $('loading').hidden = false;
  try {
    if (MQ.matches) { setDrawer(false); setSheet(false); }
    const cells = Q().cells, terrains = (route._terrains ??= {});
    // rutas propias: ríos de OSM; se piden hasta que una respuesta llegue bien (waterOk), también en las ya guardadas
    const wantRivers = route.userRoute && !route.waterOk;
    const riversP = wantRivers ? fetchRivers(route.bbox) : null;
    const onRivers = (rivers) => { if (rivers) { route.water = rivers; route.waterOk = true; myRoutes?.save(route); } else route.water ??= []; return !!rivers; };
    const [terrain, rivers] = await Promise.all([
      terrains[cells] ?? loadTerrain(route.mapBbox ?? route.bbox, cells).then((t) => (terrains[cells] = t)),
      riversP && Promise.race([riversP, new Promise((r) => setTimeout(r, 20000, 'tarde'))]), // no se espera más de 20 s por los ríos
    ]);
    const late = rivers === 'tarde';
    if (wantRivers && !late) onRivers(rivers);
    else if (late) route.water ??= [];
    if (token !== loadToken) return; // se eligió otra ruta mientras cargaba
    showRoute(route, terrain);
    if (late) riversP.then((r) => { // llegaron después: se guardan y se redibuja la ruta si sigue abierta y no estás en el recorrido
      if (onRivers(r) && current?.route === route && token === loadToken && !document.body.classList.contains('touring')) showRoute(route, terrain, { keepCamera: true });
    });
  } catch (err) {
    console.error(err);
    $('loading').textContent = 'Error cargando terreno: ' + err.message;
    setTimeout(() => { $('loading').hidden = true; $('loading').textContent = 'Cargando terreno…'; }, 3000);
    return;
  }
  $('loading').hidden = true;
}

$('quality').addEventListener('change', async (e) => {
  qName = e.target.value;
  localStorage.setItem('quality', qName);
  applyQuality();
  if (!current) return;
  const route = current.route, cells = Q().cells;
  $('loading').hidden = false;
  try {
    const terrains = (route._terrains ??= {});
    const terrain = terrains[cells] ?? (terrains[cells] = await loadTerrain(route.mapBbox ?? route.bbox, cells));
    showRoute(route, terrain, { keepCamera: terrain === current.terrain });
  } catch (err) { console.error(err); } finally { $('loading').hidden = true; }
});
$('hl').addEventListener('change', (e) => current?.built.setPathHighlight?.(e.target.checked));
$('exag').addEventListener('input', (e) => {
  $('exag-v').textContent = e.target.value + '×';
  if (current) showRoute(current.route, current.terrain, { keepCamera: true });
});

// ---------- lista de rutas ----------
const res = await fetch('data/routes.json');
({ routes } = await res.json());
const ul = $('routes');
for (const r of routes) {
  const li = document.createElement('li');
  li.innerHTML = `<div class="n"></div><div class="m"><span title="Trazado de OSM${r.nominalKm ? ' – suma de las etiquetas de los tramos' : ''}">${f1(r.trackKm ?? r.km)}${r.nominalKm && r.nominalKm > (r.trackKm ?? r.km) * 1.05 ? '–' + f1(r.nominalKm) : ''} km</span><span class="badge ${r.difficulty ?? ''}">${DIFF[r.difficulty] ?? 'Sin clasificar'}</span></div>`;
  li.querySelector('.n').textContent = r.name;
  li.addEventListener('click', () => selectRoute(r, li));
  ul.appendChild(li);
}
const myRoutes = await initMyRoutes({ onSelect: (r, li) => selectRoute(r, li) });
if (MQ.matches) setDrawer(true); // en móvil se empieza eligiendo ruta
