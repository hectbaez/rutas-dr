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
  const items = [];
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
    m.add(pole, head, label);
    group.add(m);
    items.push({ poi, position: new THREE.Vector3(fx, y, fy), label: el });
  }
  return { group, items };
}

/**
 * Balizas luminosas para cumbres de referencia: un haz y una esfera que no se desvanecen con la niebla,
 * para poder ubicar una cima lejana. Omite las que quedan fuera del terreno cargado.
 * @returns {{group, items:[{name, ele, position}]}} posiciones en coordenadas locales del mapa
 */
export function buildLandmarks(list, toCell, heightAt, N) {
  const group = new THREE.Group(), items = [];
  const H = 16;
  const beamGeo = new THREE.CylinderGeometry(0.25, 0.9, 1, 10, 1, true).translate(0, 0.5, 0);
  const beamMat = new THREE.MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0.55, depthWrite: false, fog: false });
  const capGeo = new THREE.SphereGeometry(1.3, 12, 8);
  const capMat = new THREE.MeshBasicMaterial({ color: '#fff2b0', fog: false });
  for (const l of list) {
    const [fx, fy] = toCell(l.lon, l.lat);
    if (fx < 0.5 || fy < 0.5 || fx > N - 0.5 || fy > N - 0.5) continue; // fuera del terreno cargado
    const y = heightAt(fx, fy);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.scale.y = H; beam.position.set(fx, y, fy);
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.set(fx, y + H + 0.6, fy);
    group.add(beam, cap);
    items.push({ name: l.name, ele: l.ele, position: new THREE.Vector3(fx, y, fy) });
  }
  return { group, items };
}
