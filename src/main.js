import * as THREE from 'three';
import { Coverage, polyArea, floorVertex, floorFragment } from './coverage.js';
import { Kelp } from './kelp.js';
import { Sfx } from './audio.js';
import { startLoading, stopLoading, spinOnNavigate, reduced } from './motion.js';
import { currentRoom, currentPlayer, record, renderPicker, renderPlayers } from './missions.js';

const q = new URLSearchParams(location.search);
const SIM = q.has('sim');
const AUTO = q.has('auto');
const GOAL = Number(q.get('goal')) || 0.95;
const CELL = 0.05;

if (q.has('emu')) await import('./emu.js');

const LINES = {
  find: "Hi, I'm Kelp! Looking for your floor...",
  trace: "I can't find your room setup. Hold the left trigger and walk around the edge of the area. Or press X for a 3 by 3 meter square.",
  small: 'That area was too small. Try again, or press X for a square.',
  calib: 'Strap the right controller high on the vacuum handle and rest the vacuum on the floor. Touch the left controller to the joint where the handle meets the head, then pull the left trigger.',
  noRight: "I can't see the right controller. Make sure it's on and in view.",
  go: 'Got it! The tide is rising. Vacuum it away! Press X when you are done.',
  25: 'A quarter clean! Keep pushing!',
  50: 'Halfway! The reef is waking up!',
  75: "Three quarters! You're a tide turner!",
  90: 'Almost there! Hunt down the last glowing bits!',
  lost: "I lost the vacuum! Look toward the handle so the headset can see the controller.",
  idle: 'Still there? The goo is getting comfy.',
};

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.02, 50);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8844ff, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(1, 3, 2); scene.add(sun);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const sfx = new Sfx();
const kelp = new Kelp(sfx); scene.add(kelp.group);

// Ring that shows where the game thinks the vacuum head is. Cyan = on floor, red = lifted.
const marker = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ color: 0x7ff5ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false }));
marker.rotation.x = -Math.PI / 2; marker.visible = false; marker.renderOrder = 3; scene.add(marker);
const traceLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xff66ff })); scene.add(traceLine);

let state = 'idle', stateT = 0;
let floorY = 0, cov = null, floorMesh = null, floorMat = null;
let offset = null, h0 = 0.05, width = 0.28;
let last = null, startT = 0, endT = 0, lostSince = 0, lastLostMsg = -1e9, lastMoveT = 0, lastIdleMsg = 0, lastPopPct = 0;
const milestones = new Set();
let tracePts = [];
const hands = {};
const tmp = new THREE.Vector3();
const glow = (window.glow = { state: () => state, hands, get offset() { return offset; } });

glow.kelp = kelp;
function setState(s) { state = s; stateT = performance.now(); }

function buildFloor(poly, y, holes = []) {
  if (floorMesh) { scene.remove(floorMesh); floorMesh.geometry.dispose(); }
  floorY = y; cov = new Coverage(poly, CELL, holes);
  floorMat = new THREE.ShaderMaterial({
    uniforms: { uMask: { value: cov.texture }, uTime: { value: 0 }, uEnd: { value: 0 } },
    vertexShader: floorVertex, fragmentShader: floorFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  floorMesh = new THREE.Mesh(cov.geometry(), floorMat);
  floorMesh.position.y = y + 0.004; floorMesh.renderOrder = 1; scene.add(floorMesh);
  glow.cov = cov;
}

// ---------- controllers ----------
for (let i = 0; i < 2; i++) {
  const ray = renderer.xr.getController(i), grip = renderer.xr.getControllerGrip(i);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffff66 }));
  ray.add(dot); scene.add(ray, grip);
  ray.addEventListener('connected', (e) => { hands[e.data.handedness] = { ray, grip, source: e.data, down: [], edge: [], axes: [] }; });
  ray.addEventListener('disconnected', () => { for (const k in hands) if (hands[k].ray === ray) delete hands[k]; });
}
function updateButtons() {
  for (const k in hands) {
    const h = hands[k], g = h.source.gamepad; h.edge = [];
    if (!g) continue;
    g.buttons.forEach((b, i) => { h.edge[i] = b.pressed && !h.down[i]; h.down[i] = b.pressed; });
    h.axes = g.axes;
  }
}
const edge = (hand, i) => !!hands[hand]?.edge[i];
const held = (hand, i) => !!hands[hand]?.down[i];
const TRIGGER = 0, SQUEEZE = 1, X = 4, Y = 5;

// ---------- floor from room setup ----------
const FURNITURE = ['couch', 'bed', 'storage'];
function tryPlanes(frame) {
  const planes = frame.detectedPlanes; if (!planes || planes.size === 0) return false;
  const ref = renderer.xr.getReferenceSpace();
  let best = null; const holes = [];
  for (const p of planes) {
    if (p.orientation !== 'horizontal') continue;
    const pose = frame.getPose(p.planeSpace, ref); if (!pose) continue;
    const m = new THREE.Matrix4().fromArray(pose.transform.matrix);
    const pts = [...p.polygon].map((pt) => new THREE.Vector3(pt.x, pt.y, pt.z).applyMatrix4(m));
    if (pts.length < 3) continue;
    const label = (p.semanticLabel || '').toLowerCase();
    const poly = pts.map((v) => [v.x, v.z]);
    const y = pts.reduce((s, v) => s + v.y, 0) / pts.length;
    if (FURNITURE.includes(label)) { holes.push(poly); continue; }
    const cand = { poly, y, floor: label === 'floor', area: polyArea(poly) };
    if (cand.area < 1 || y > 0.3) continue;
    if (!best || (cand.floor && !best.floor) || (cand.floor === best.floor && y < best.y)) best = cand;
  }
  if (!best) return false;
  buildFloor(best.poly, best.y, holes);
  return true;
}
function squareFloor() {
  const c = new THREE.Vector3(); renderer.xr.getCamera().getWorldPosition(c);
  buildFloor([[c.x - 1.5, c.z - 1.5], [c.x + 1.5, c.z - 1.5], [c.x + 1.5, c.z + 1.5], [c.x - 1.5, c.z + 1.5]], 0);
}
function toCalib() { tracePts = []; traceLine.geometry.setFromPoints([]); setState('calib'); kelp.say(LINES.calib); kelp.setMeter(null); }

function traceStep() {
  const L = hands.left; if (!L) return;
  if (edge('left', X)) { squareFloor(); toCalib(); return; }
  if (held('left', TRIGGER)) {
    tmp.setFromMatrixPosition(L.ray.matrixWorld);
    const lp = tracePts[tracePts.length - 1];
    if (!lp || Math.hypot(tmp.x - lp[0], tmp.z - lp[1]) > 0.12) {
      tracePts.push([tmp.x, tmp.z]);
      traceLine.geometry.setFromPoints([...tracePts, tracePts[0]].map(([x, z]) => new THREE.Vector3(x, 0.02, z)));
    }
  } else if (tracePts.length) {
    if (tracePts.length >= 4 && polyArea(tracePts) > 1) { buildFloor(tracePts, 0); toCalib(); }
    else { tracePts = []; traceLine.geometry.setFromPoints([]); kelp.say(LINES.small); }
  }
}

function calibStep(dt) {
  const L = hands.left; if (!L) return;
  const ax = L.axes?.[2] || 0;
  if (Math.abs(ax) > 0.2) width = THREE.MathUtils.clamp(width + ax * dt * 0.2, 0.15, 0.5);
  tmp.setFromMatrixPosition(L.ray.matrixWorld);
  marker.visible = true; marker.position.set(tmp.x, floorY + 0.01, tmp.z); marker.scale.setScalar(width / 2); marker.material.color.set(0xffff66);
  if (edge('left', TRIGGER)) {
    const R = hands.right;
    if (!R || !R.grip.visible) { kelp.say(LINES.noRight); return; }
    R.grip.updateMatrixWorld(true);
    offset = tmp.clone().applyMatrix4(R.grip.matrixWorld.clone().invert());
    h0 = Math.max(0, tmp.y - floorY);
    startRun();
  }
}

function vacuumHead() {
  const R = hands.right; if (!R || !R.grip.visible || !offset) return null;
  R.grip.updateMatrixWorld(true);
  return offset.clone().applyMatrix4(R.grip.matrixWorld);
}

// ---------- the run ----------
function startRun() {
  cov.reset(); floorMat.uniforms.uEnd.value = 0; milestones.clear();
  last = null; startT = 0; endT = 0; lastPopPct = 0; lastMoveT = performance.now();
  setState('play'); kelp.say(LINES.go); kelp.setMeter(0);
}
function fmt(ms) { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function endRun() {
  endT = performance.now(); setState('done');
  const blobs = cov.missed(); floorMat.uniforms.uEnd.value = 1;
  const pct = Math.floor(cov.pct * 100), stars = cov.pct >= GOAL ? 3 : cov.pct >= 0.8 ? 2 : cov.pct >= 0.5 ? 1 : 0;
  sfx.fanfare();
  const room = currentRoom(), secs = Math.round((startT ? endT - startT : 0) / 1000);
  const who = currentPlayer(), isBest = record(room.id, { stars, pct, secs });
  refreshStart();
  kelp.say(`${!who ? '' : isBest ? `New ${room.name} best for ${who.name}! ` : `${who.name}'s ${room.name} run: `}${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} ${pct}% clean in ${fmt(startT ? endT - startT : 0)}. ` +
    (blobs.length ? `${blobs.length} glowing spot${blobs.length > 1 ? 's' : ''} left. Go get them, or press Y to start over.` : 'Not a speck left! Press Y to play again.'));
  glow.result = { pct, stars, missed: blobs.length, time: fmt(startT ? endT - startT : 0), room: room.id, player: who?.id || null, best: isBest };
}

function applyHead(p, now) {
  if (!p) {
    marker.visible = false; last = null;
    if (!lostSince) lostSince = now;
    if (state === 'play' && now - lostSince > 800 && now - lastLostMsg > 10000) { kelp.say(LINES.lost); lastLostMsg = now; }
    return;
  }
  lostSince = 0;
  const down = p.y - floorY < h0 + 0.05;
  marker.visible = true; marker.position.set(p.x, floorY + 0.01, p.z); marker.scale.setScalar(width / 2);
  marker.material.color.set(down ? 0x7ff5ff : 0xff5577);
  if (down && last && Math.hypot(p.x - last.x, p.z - last.z) < 0.5) {
    if (cov.paint(last.x, last.z, p.x, p.z, width / 2)) { if (!startT) startT = now; lastMoveT = now; }
  }
  last = down ? p.clone() : null;
  const pct = cov.pct; kelp.setMeter(pct);
  if (pct - lastPopPct >= 0.01) { sfx.pop(); lastPopPct = pct; }
  if (state !== 'play') return;
  for (const m of [25, 50, 75, 90]) if (pct * 100 >= m && !milestones.has(m)) { milestones.add(m); kelp.say(LINES[m]); sfx.chime(); }
  if (pct >= GOAL) endRun();
  else if (startT && now - lastMoveT > 25000 && now - lastIdleMsg > 25000) { kelp.say(LINES.idle); lastIdleMsg = now; }
}

function xrStep(frame, now, dt) {
  if (state === 'find' || state === 'trace') {
    if (tryPlanes(frame)) { toCalib(); return; }
    if (state === 'find' && now - stateT > 4000) { setState('trace'); kelp.say(LINES.trace); }
    if (state === 'trace') traceStep();
  } else if (state === 'calib') calibStep(dt);
  else if (state === 'play' || state === 'done') {
    if (edge('left', SQUEEZE)) { toCalib(); return; }
    if (edge('left', Y)) { startRun(); return; }
    if (state === 'play' && edge('left', X)) { endRun(); return; }
    applyHead(vacuumHead(), now);
  }
}

// ---------- desktop preview (no headset) ----------
let tapPulse = 0; // floor tap: the vacuum ring pops so every press shows at once
let simDown = false, simPath = null, simIdx = 0;
const simHead = new THREE.Vector3(0, 0, 0);
function initSim() {
  document.getElementById('overlay').classList.add('hidden');
  // Readable caption and buttons: Kelp's bubble is tiny on a flat screen and phones have no X/Y keys.
  const hud = document.getElementById('simhud'), say = hud.querySelector('.say'), bar = hud.querySelector('.bar i');
  hud.hidden = false;
  hud.addEventListener('pointerdown', (e) => e.stopPropagation());
  hud.querySelector('[data-sim="end"]').onclick = () => { if (state === 'play') endRun(); };
  hud.querySelector('[data-sim="restart"]').onclick = () => startRun();
  const simText = (t) => t.replace('Press X when you are done.', 'Press Finish when you are done.')
    .replace('or press Y to start over', 'or press Restart').replace('Press Y to play again', 'Press Restart to play again');
  const kSay = kelp.say.bind(kelp), kMeter = kelp.setMeter.bind(kelp);
  kelp.say = (t, sp) => { t = simText(t); say.replaceChildren(...t.split(/([★☆])/).filter(Boolean).map((c) => {
    if (c !== '★' && c !== '☆') return c;
    const s = document.createElement('span'); s.className = c === '★' ? 'on' : 'off'; s.textContent = '★'; return s;
  })); kSay(t, sp); };
  kelp.setMeter = (p) => { bar.style.width = `${Math.floor((p || 0) * 100)}%`; kMeter(p); };
  scene.background = new THREE.Color(0x2b2b2b); // stands in for grayscale passthrough
  const grid = new THREE.GridHelper(8, 16, 0x555555, 0x3a3a3a); grid.position.y = -0.002; scene.add(grid);
  // Pull the camera back on tall screens (phones) so the whole floor fits.
  const frame = () => { const k = THREE.MathUtils.clamp(0.8 / camera.aspect, 1, 1.7); camera.position.set(0, 3.4 * k, 3.9 * k); camera.lookAt(0, 0, 0.3); };
  frame(); addEventListener('resize', frame);
  buildFloor([[-2, -1.5], [2, -1.5], [2, 0.5], [0.6, 0.5], [0.6, 1.5], [-2, 1.5]], 0);
  kelp.group.position.set(1.45, 1.15, 1.6);
  offset = new THREE.Vector3(); h0 = 0;
  startRun();
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ndc = new THREE.Vector2();
  const move = (e) => { ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); ray.ray.intersectPlane(plane, simHead); };
  addEventListener('pointermove', move);
  addEventListener('pointerdown', (e) => { sfx.start(); move(e); simDown = true; tapPulse = 1; });
  addEventListener('pointerup', () => { simDown = false; });
  addEventListener('keydown', (e) => { if (e.key === 'x' && state === 'play') endRun(); if (e.key === 'y') startRun(); });
  if (AUTO) { // lawnmower path that skips one patch, to show missed spots
    simPath = [];
    for (let z = -1.4, dir = 1; z <= 1.45; z += 0.22, dir = -dir)
      for (let k = 0; k <= 50; k++) { const x = dir > 0 ? -1.95 + k * 0.078 : 1.95 - k * 0.078; simPath.push([x, z]); }
  }
}
const simFinish = document.querySelector('[data-sim="end"]');
function simStep(now) {
  simFinish.hidden = state !== 'play';
  if (simPath) {
    for (let s = 0; s < 8 && simIdx < simPath.length; s++, simIdx++) {
      const [x, z] = simPath[simIdx]; const skip = x > -1.3 && x < -0.7 && z > 0.5 && z < 1.2;
      simHead.set(x, 0, z); simDown = !skip; if (state !== 'idle') applyHead(simDown ? simHead : simHead.clone().setY(1), now);
    }
    if (simIdx >= simPath.length && state === 'play') { endRun(); simPath = null; }
    return;
  }
  if (state === 'play' || state === 'done') applyHead(simDown ? simHead : simHead.clone().setY(1), now);
  if (tapPulse > 0) { marker.visible = true; marker.scale.multiplyScalar(1 + (reduced() ? 0.18 : 0.45) * tapPulse); tapPulse = Math.max(0, tapPulse - (reduced() ? 0.12 : 0.07)); }
}

// ---------- start ----------
const enterBtn = document.getElementById('enter'), msg = document.getElementById('msg');
let xrOk = false;
function refreshStart() {
  renderPlayers(document.getElementById('players'), refreshStart);
  renderPicker(document.getElementById('rooms'));
  if (!xrOk) return;
  const who = currentPlayer();
  enterBtn.disabled = !who; enterBtn.textContent = who ? `Start as ${who.name}` : 'Add a player to start';
}
refreshStart();
async function enterXR() {
  sfx.start(); startLoading(enterBtn); msg.textContent = '';
  try {
    const session = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['local-floor'], optionalFeatures: ['plane-detection'] });
    await renderer.xr.setSession(session);
    document.getElementById('overlay').classList.add('hidden');
    setState('find'); kelp.group.position.set(0, 0, 0); kelp.say(`${currentPlayer() ? currentPlayer().name + "'s " : ''}${currentRoom().name} mission! ${LINES.find}`);
    session.addEventListener('end', () => { document.getElementById('overlay').classList.remove('hidden'); setState('idle'); stopLoading(enterBtn); });
  } catch (err) { stopLoading(enterBtn); msg.textContent = 'Could not start: ' + err.message; }
}
if (SIM) initSim();
else if (navigator.xr) {
  navigator.xr.isSessionSupported('immersive-ar').then((ok) => {
    xrOk = ok; enterBtn.textContent = 'Open this page on the Quest'; stopLoading(enterBtn);
    if (ok) { enterBtn.onclick = enterXR; refreshStart(); }
  });
} else { enterBtn.textContent = 'Open this page on the Quest'; stopLoading(enterBtn); }
document.querySelectorAll('a.btn').forEach(spinOnNavigate);

let prevT = 0;
renderer.setAnimationLoop((t, frame) => {
  const dt = Math.min(0.05, (t - prevT) / 1000 || 0); prevT = t;
  const now = performance.now();
  if (frame) updateButtons();
  if (floorMat) floorMat.uniforms.uTime.value = t / 1000;
  if (SIM) simStep(now); else if (frame) xrStep(frame, now, dt);
  kelp.update(renderer.xr.isPresenting ? renderer.xr.getCamera() : camera, dt, t / 1000, SIM || !renderer.xr.isPresenting);
  renderer.render(scene, camera);
});

