import * as THREE from 'three';

// Kelp: a small glowing axolotl who floats beside you and talks.
export class Kelp {
  constructor(sfx) {
    this.sfx = sfx;
    this.group = new THREE.Group();
    this.inner = new THREE.Group(); this.group.add(this.inner);
    const skin = new THREE.MeshStandardMaterial({ color: 0xffa6c9, emissive: 0xff6fa5, emissiveIntensity: 0.4, roughness: 0.5 });
    const gillMat = new THREE.MeshStandardMaterial({ color: 0xff2f86, emissive: 0xff2f86, emissiveIntensity: 1.2 });
    const dark = new THREE.MeshBasicMaterial({ color: 0x1a1020 });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.09, 8, 16), skin);
    body.rotation.x = Math.PI / 2; this.inner.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 16), skin);
    head.scale.set(1.25, 0.85, 1); head.position.z = 0.075; this.inner.add(head);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), dark); eye.position.set(s * 0.032, 0.014, 0.115); this.inner.add(eye);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.003, 8, 6), white); glint.position.set(s * 0.032 + 0.003, 0.018, 0.123); this.inner.add(glint);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.007, 0.025, 4, 8), skin); leg.position.set(s * 0.038, -0.025, 0.03); leg.rotation.z = s * 0.8; this.inner.add(leg);
      const leg2 = leg.clone(); leg2.position.z = -0.04; this.inner.add(leg2);
    }
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.002, 6, 16, Math.PI), dark);
    smile.position.set(0, -0.006, 0.118); smile.rotation.z = Math.PI; this.inner.add(smile);
    this.gills = [];
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
      const pivot = new THREE.Group(); pivot.position.set(s * 0.05, 0.02 - k * 0.018, 0.07);
      const gill = new THREE.Mesh(new THREE.CapsuleGeometry(0.006, 0.04, 4, 8), gillMat);
      gill.position.y = 0.025; pivot.add(gill);
      pivot.rotation.z = -s * (0.6 + k * 0.45); pivot.userData = { s, base: pivot.rotation.z, k };
      this.inner.add(pivot); this.gills.push(pivot);
    }
    const tail = new THREE.Mesh(new THREE.SphereGeometry(0.04, 16, 8), skin);
    tail.scale.set(0.25, 0.9, 1.6); tail.position.z = -0.12; this.inner.add(tail); this.tail = tail;
    this.inner.scale.setScalar(1.3);

    // Speech bubble with the clean meter.
    this.canvas = document.createElement('canvas'); this.canvas.width = 768; this.canvas.height = 400;
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.bubble = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.23), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true }));
    this.bubble.position.set(0, 0.2, 0); this.bubble.rotation.y = Math.PI; // group faces camera with +z, plane faces +z
    this.bubble.rotation.y = 0;
    this.group.add(this.bubble);
    this.text = ''; this.pct = null; this.draw();
    this.cp = new THREE.Vector3(); this.dir = new THREE.Vector3(); this.target = new THREE.Vector3();
  }
  say(text, speak = true) { if (text === this.text) return; this.text = text; this.draw(); if (speak) this.sfx?.speak(text); }
  setMeter(pct) { const p = pct == null ? null : Math.floor(pct * 100); if (p === this.pct) return; this.pct = p; this.draw(); }
  draw() {
    const c = this.canvas.getContext('2d'), W = c.canvas.width, H = c.canvas.height;
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(20,10,40,0.82)'; c.strokeStyle = '#7ff5ff'; c.lineWidth = 6;
    c.beginPath(); c.roundRect(6, 6, W - 12, H - 12, 36); c.fill(); c.stroke();
    c.fillStyle = '#fff'; c.font = '600 44px system-ui, sans-serif';
    const words = this.text.split(' '); let line = '', y = 70; const maxW = W - 70, lines = [];
    for (const w of words) { const t = line ? line + ' ' + w : w; if (c.measureText(t).width > maxW) { lines.push(line); line = w; } else line = t; }
    if (line) lines.push(line);
    for (const l of lines.slice(0, this.pct == null ? 6 : 5)) { c.fillText(l, 35, y); y += 54; }
    if (this.pct != null) {
      const bx = 35, by = H - 70, bw = W - 70, bh = 40;
      c.fillStyle = '#5b1fb0'; c.beginPath(); c.roundRect(bx, by, bw, bh, 20); c.fill();
      c.fillStyle = '#29e6d6'; c.beginPath(); c.roundRect(bx, by, Math.max(bh, (bw * this.pct) / 100), bh, 20); c.fill();
      c.fillStyle = '#10051f'; c.font = '700 28px system-ui, sans-serif'; c.fillText(`Room ${this.pct}% clean`, bx + 18, by + 29);
    }
    this.tex.needsUpdate = true;
  }
  update(cam, dt, t, fixed) {
    cam.getWorldPosition(this.cp);
    if (!fixed) {
      cam.getWorldDirection(this.dir); this.dir.y = 0;
      if (this.dir.lengthSq() < 1e-4) this.dir.set(0, 0, -1);
      this.dir.normalize();
      this.target.copy(this.cp).addScaledVector(this.dir, 0.75).add(new THREE.Vector3(this.dir.z, 0, -this.dir.x).multiplyScalar(0.33));
      this.target.y = this.cp.y - 0.12;
      if (this.group.position.lengthSq() === 0) this.group.position.copy(this.target);
      this.group.position.lerp(this.target, 1 - Math.exp(-dt * 2.5));
    }
    this.group.lookAt(this.cp);
    this.inner.position.y = Math.sin(t * 2) * 0.012;
    for (const g of this.gills) g.rotation.z = g.userData.base + Math.sin(t * 6 + g.userData.k) * 0.12 * g.userData.s;
    this.tail.rotation.y = Math.sin(t * 3) * 0.4;
  }
}
