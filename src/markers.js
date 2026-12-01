// Marcadores 3D (poste + esfera) con etiqueta HTML para los puntos de la ruta.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

export const POI_TYPES = {
  start: { label: 'Inicio', icon: '🚩', color: '#3fbf5a' },
  end: { label: 'Fin', icon: '🏁', color: '#3fbf5a' },
  control: { label: 'Control', icon: '🛂', color: '#8d8d8d' },
  rest: { label: 'Descanso', icon: '🪨', color: '#e0b030' },
  water: { label: 'Agua', icon: '💧', color: '#3aa0e8' },
  junction: { label: 'Cruce', icon: '🔀', color: '#b07ad8' },
  camp: { label: 'Acampada', icon: '⛺', color: '#f0883a' },
  summit: { label: 'Cumbre', icon: '⛰️', color: '#e8453c' },
};

// zonas de clic invisibles (más grandes que lo que se ve, para que sea fácil acertar, también con el dedo)
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const hitSphere = new THREE.SphereGeometry(2.1, 8, 6);
const osmUrl = (source) => (source?.startsWith('node/') ? 'https://www.openstreetmap.org/' + source : null);

const poleGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 6).translate(0, 0.5, 0);
const headGeo = new THREE.SphereGeometry(0.42, 12, 8);

/**
 * @param pois  [{name,type,ele,lon,lat}]
 * @param toCell  (lon,lat)->[fx,fy]
 * @param heightAt  (fx,fy)->y del terreno
 * @returns {{group, items:[{poi, position:Vector3}]}} posiciones en coordenadas locales del mapa
 */
export function buildMarkers(pois, toCell, heightAt, poleH = 3) {
  const group = new THREE.Group();
  const items = [], pickables = [];
  for (const poi of pois) {
    const t = POI_TYPES[poi.type] ?? POI_TYPES.rest;
    const [fx, fy] = toCell(poi.lon, poi.lat);
    const y = heightAt(fx, fy);
    const c = new THREE.Color(t.color);

    const pole = new THREE.Mesh(poleGeo, new THREE.MeshLambertMaterial({ color: '#eeeeee' }));
    pole.scale.y = poleH;
    const head = new THREE.Mesh(headGeo, new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.35 }));
    head.position.y = poleH + 0.2;
    head.castShadow = true;

    const el = document.createElement('div');
    el.className = 'poi-label';
    el.style.setProperty('--c', t.color);
    el.innerHTML = `<span class="ic">${t.icon}</span><span class="tx"></span>`;
    el.querySelector('.tx').textContent = poi.name + (poi.ele ? ` · ${poi.ele} m` : '');
    const label = new CSS2DObject(el);
    label.position.set(0, poleH + 1.1, 0);

    const m = new THREE.Group();
    m.position.set(fx, y, fy);
    const info = { kind: 'poi', icon: t.icon, name: poi.name, typeLabel: t.label, ele: poi.ele, km: poi.km, note: poi.note, derived: poi.source === 'derived', url: osmUrl(poi.source) };
    const hit = new THREE.Mesh(hitSphere, hitMat);
    hit.position.y = poleH * 0.7;
    hit.userData.info = info;
    hit.userData.samples = [-poleH * 0.7, 0, poleH * 0.3 + 0.4, poleH * 0.3 + 1.1]; // base, poste, cabeza y etiqueta
    pickables.push(hit);
    m.add(pole, head, label, hit);
    group.add(m);
    items.push({ poi, position: new THREE.Vector3(fx, y, fy), label: el, info });
  }
  return { group, items, pickables };
}

/**
 * Balizas luminosas para cumbres de referencia: un haz y una esfera que no se desvanecen con la niebla,
 * para poder ubicar una cima lejana. Omite las que quedan fuera del terreno cargado.
 * @returns {{group, items:[{name, ele, position}]}} posiciones en coordenadas locales del mapa
 */
export function buildLandmarks(list, toCell, heightAt, N, cellM = 90) {
  const group = new THREE.Group(), items = [], pickables = [];
  const beamGeo = new THREE.CylinderGeometry(0.25, 0.9, 1, 10, 1, true).translate(0, 0.5, 0);
  const capGeo = new THREE.SphereGeometry(1.3, 12, 8);
  const hitCol = new THREE.CylinderGeometry(1.5, 1.5, 1, 8).translate(0, 0.5, 0);
  // la cumbre de la ruta (naranja, más alta) se distingue de las cumbres de referencia (azul claro, más baja)
  const styles = {
    summit: { H: 20, beam: new THREE.MeshBasicMaterial({ color: '#ff9a7a', transparent: true, opacity: 0.6, depthWrite: false, fog: false }), cap: new THREE.MeshBasicMaterial({ color: '#ffd2c2', fog: false }) },
    peak: { H: 12, beam: new THREE.MeshBasicMaterial({ color: '#bfe6ff', transparent: true, opacity: 0.5, depthWrite: false, fog: false }), cap: new THREE.MeshBasicMaterial({ color: '#e8f6ff', fog: false }) },
  };
  for (const l of list) {
    const [fx, fy] = toCell(l.lon, l.lat);
    if (fx < 0.5 || fy < 0.5 || fx > N - 0.5 || fy > N - 0.5) continue; // fuera del terreno cargado
    const y = heightAt(fx, fy), isSummit = l.type === 'summit', st = styles[isSummit ? 'summit' : 'peak'], H = st.H;
    const beam = new THREE.Mesh(beamGeo, st.beam);
    beam.scale.y = H; beam.position.set(fx, y, fy);
    const cap = new THREE.Mesh(capGeo, st.cap);
    cap.position.set(fx, y + H + 0.6, fy);
    const info = { kind: 'peak', icon: '⛰️', name: l.name, typeLabel: isSummit ? 'Cumbre de la ruta' : 'Cumbre de referencia', ele: l.ele, url: osmUrl(l.source) };
    const hit = new THREE.Mesh(hitCol, hitMat);
    hit.scale.y = H + 4; hit.position.set(fx, y, fy);
    hit.userData.info = info;
    hit.userData.samples = [0, H * 0.35, H * 0.7, H + 0.6]; // base, haz y esfera superior
    group.add(beam, cap, hit);
    if (!isSummit) { // la cumbre de la ruta ya tiene su etiqueta en la parada; las de referencia llevan su propio nombre
      const el = document.createElement('div');
      el.className = 'poi-label peak';
      el.innerHTML = '<span class="ic">⛰️</span><span class="tx"></span>';
      el.querySelector('.tx').textContent = l.name + (l.ele ? ` · ${l.ele} m` : '');
      const label = new CSS2DObject(el);
      label.position.set(fx, y + H + 2.4, fy);
      group.add(label);
      hit.userData.samples.push(H + 2.4);
    }
    pickables.push(hit);
    items.push({ name: l.name, ele: l.ele, kind: 'peak', position: new THREE.Vector3(fx, y, fy), info });
  }
  // ubicación respecto al Pico Duarte (si está en el mapa): evita confundir cumbres vecinas
  const ref = items.find((i) => i.name === 'Pico Duarte');
  if (ref) {
    const dirs = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'];
    for (const it of items) {
      if (it === ref) continue;
      const east = ((it.position.x - ref.position.x) * cellM) / 1000, north = (-(it.position.z - ref.position.z) * cellM) / 1000;
      const ang = (Math.atan2(east, north) * 180) / Math.PI;
      it.info.note = `A ${Math.hypot(east, north).toFixed(1).replace('.', ',')} km al ${dirs[((Math.round(ang / 45) % 8) + 8) % 8]} del Pico Duarte`;
    }
  }
  return { group, items, pickables };
}

/**
 * Valles: etiqueta flotante y zona clicable. La zona pintada en el suelo la dibuja smooth.js a partir de route.valleys.
 * @returns {{group, items:[{name, ele, kind, position, radiusCells, info}], pickables}}
 */
export function buildValleys(list, toCell, heightAt, N, cellM) {
  const group = new THREE.Group(), items = [], pickables = [];
  for (const v of list) {
    const [fx, fy] = toCell(v.lon, v.lat);
    if (fx < 0.5 || fy < 0.5 || fx > N - 0.5 || fy > N - 0.5) continue; // fuera del terreno cargado
    const y = heightAt(fx, fy), radiusCells = (v.radiusKm * 1000) / cellM;
    const el = document.createElement('div');
    el.className = 'poi-label valley';
    el.innerHTML = '<span class="ic">🏞️</span><span class="tx"></span>';
    el.querySelector('.tx').textContent = v.name + (v.ele ? ` · ${v.ele} m` : '');
    const label = new CSS2DObject(el);
    label.position.set(fx, y + 2.2, fy);
    const info = { kind: 'valley', icon: '🏞️', name: v.name, typeLabel: 'Valle', ele: v.ele, note: v.note ?? 'Zona aproximada', derived: v.source === 'derived', url: osmUrl(v.source) };
    const hit = new THREE.Mesh(hitSphere, hitMat);
    hit.scale.setScalar(Math.max(1, radiusCells * 0.5)); hit.position.set(fx, y + 1, fy);
    hit.userData.info = info;
    hit.userData.samples = [0, 1.2]; // centro de la zona y etiqueta
    group.add(label, hit);
    pickables.push(hit);
    items.push({ name: v.name, ele: v.ele, kind: 'valley', position: new THREE.Vector3(fx, y, fy), radiusCells, info });
  }
  return { group, items, pickables };
}
