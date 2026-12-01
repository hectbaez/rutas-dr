// Senderista de bajo detalle (cajas) con mochila, gorro y bastones. Camina por el sendero como guía
// durante el recorrido en primera persona. El origen está en los pies y mira hacia +z; mide ~1 de alto
// (el que lo usa lo escala). Se anima con pose(fase, movimiento, tiempo).
import * as THREE from 'three';

const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
const M = {
  jacket: mat('#d9463a'), pants: mat('#2d3b57'), skin: mat('#e2b48c'), hat: mat('#2f5d3a'), boot: mat('#3b2a1c'),
  pack: mat('#f0883a'), roll: mat('#3f78b5'), pole: mat('#c9ced6'), strap: mat('#2a2a2a'),
};
const box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; return b; };
const pivot = (x, y, z, parent) => { const p = new THREE.Group(); p.position.set(x, y, z); parent.add(p); return p; };

export function createHiker() {
  const root = new THREE.Group();
  const body = pivot(0, 0, 0, root); // se inclina y rebota al caminar
  const hipY = 0.46;

  // piernas: cadera -> rodilla -> bota
  const leg = (side) => {
    const hip = pivot(side * 0.075, hipY, 0, body);
    hip.add(box(0.105, 0.22, 0.11, M.pants, 0, -0.11, 0));
    const knee = pivot(0, -0.22, 0, hip);
    knee.add(box(0.095, 0.2, 0.1, M.pants, 0, -0.1, 0));
    knee.add(box(0.105, 0.06, 0.17, M.boot, 0, -0.215, 0.03));
    return { hip, knee };
  };
  const L = leg(-1), R = leg(1);

  // torso, mochila (con esterilla) y cabeza con gorro
  const torso = pivot(0, hipY, 0, body);
  torso.add(box(0.3, 0.34, 0.18, M.jacket, 0, 0.17, 0));
  const pack = box(0.25, 0.3, 0.14, M.pack, 0, 0.2, -0.16); torso.add(pack);
  torso.add(box(0.27, 0.08, 0.1, M.roll, 0, 0.4, -0.16));
  torso.add(box(0.04, 0.3, 0.2, M.strap, -0.1, 0.18, -0.02), box(0.04, 0.3, 0.2, M.strap, 0.1, 0.18, -0.02));
  const head = pivot(0, 0.4, 0.01, torso);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), M.skin); skull.position.y = 0.075; skull.castShadow = true; head.add(skull);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.092, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.hat); dome.position.y = 0.1; dome.castShadow = true; head.add(dome);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 14), M.hat); brim.position.set(0, 0.105, 0.02); brim.castShadow = true; head.add(brim);

  // brazos con bastón de trekking
  const arm = (side) => {
    const sh = pivot(side * 0.19, hipY + 0.31, 0, body);
    sh.add(box(0.075, 0.2, 0.075, M.jacket, 0, -0.1, 0));
    const elbow = pivot(0, -0.2, 0, sh);
    elbow.add(box(0.07, 0.17, 0.07, M.jacket, 0, -0.085, 0));
    elbow.add(box(0.06, 0.05, 0.06, M.skin, 0, -0.19, 0));
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.66, 5), M.pole);
    stick.position.set(0, -0.2, 0.06); stick.rotation.x = -0.18; stick.castShadow = true; elbow.add(stick);
    return { sh, elbow };
  };
  const AL = arm(-1), AR = arm(1);

  /**
   * @param phase  ángulo del paso (un ciclo completo = dos pasos)
   * @param move   0 (quieto) … 1 (caminando)
   * @param time   segundos, para la respiración en reposo
   */
  function pose(phase, move, time) {
    const s = Math.sin(phase), c = Math.cos(phase);
    L.hip.rotation.x = -s * 0.7 * move;      R.hip.rotation.x = s * 0.7 * move;
    L.knee.rotation.x = Math.max(0, c) * 0.9 * move; R.knee.rotation.x = Math.max(0, -c) * 0.9 * move;
    AL.sh.rotation.x = s * 0.55 * move;      AR.sh.rotation.x = -s * 0.55 * move;
    AL.elbow.rotation.x = -0.25 - Math.max(0, -s) * 0.3 * move; AR.elbow.rotation.x = -0.25 - Math.max(0, s) * 0.3 * move;
    body.position.y = Math.abs(Math.sin(phase)) * 0.018 * move;
    torso.rotation.x = 0.1 * move + Math.sin(time * 1.6) * 0.012 * (1 - move);
    torso.rotation.y = s * 0.08 * move;
    head.rotation.y = Math.sin(time * 0.7) * 0.25 * (1 - move); // en reposo mira alrededor
  }
  pose(0, 0, 0);
  return { group: root, pose };
}
