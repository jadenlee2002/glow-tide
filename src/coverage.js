import * as THREE from 'three';

function inPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function polyArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return Math.abs(a / 2);
}

// Floor split into square cells. Texture: R = clean, G = part of floor.
export class Coverage {
  constructor(poly, cell = 0.05, holes = []) {
    this.poly = poly; this.cell = cell;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const [x, z] of poly) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    this.minX = minX - cell; this.minZ = minZ - cell;
    this.cols = Math.ceil((maxX - minX) / cell) + 2;
    this.rows = Math.ceil((maxZ - minZ) / cell) + 2;
    const n = this.cols * this.rows;
    this.inside = new Uint8Array(n);
    this.data = new Uint8Array(n * 4);
    this.total = 0;
    for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.cols; c++) {
      const x = this.minX + (c + 0.5) * cell, z = this.minZ + (r + 0.5) * cell;
      if (inPoly(x, z, poly) && !holes.some((h) => inPoly(x, z, h))) {
        const i = r * this.cols + c; this.inside[i] = 1; this.data[i * 4 + 1] = 255; this.total++;
      }
    }
    this.clean = 0;
    this.texture = new THREE.DataTexture(this.data, this.cols, this.rows, THREE.RGBAFormat);
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }
  get pct() { return this.total ? this.clean / this.total : 0; }
  get areaM2() { return this.total * this.cell * this.cell; }

  stamp(x, z, rad) {
    const { cell, cols, rows } = this;
    const c0 = Math.max(0, Math.floor((x - rad - this.minX) / cell)), c1 = Math.min(cols - 1, Math.floor((x + rad - this.minX) / cell));
    const r0 = Math.max(0, Math.floor((z - rad - this.minZ) / cell)), r1 = Math.min(rows - 1, Math.floor((z + rad - this.minZ) / cell));
    let gained = 0;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const i = r * cols + c;
      if (!this.inside[i] || this.data[i * 4]) continue;
      const cx = this.minX + (c + 0.5) * cell - x, cz = this.minZ + (r + 0.5) * cell - z;
      if (cx * cx + cz * cz > rad * rad) continue;
      this.data[i * 4] = 255; this.clean++; gained++;
    }
    return gained;
  }
  // Paint along the segment the vacuum head moved this frame.
  paint(ax, az, bx, bz, rad) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (this.cell * 0.5)));
    let gained = 0;
    for (let k = 1; k <= n; k++) gained += this.stamp(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, rad);
    if (gained) this.texture.needsUpdate = true;
    return gained;
  }
  reset() {
    for (let i = 0; i < this.inside.length; i++) this.data[i * 4] = 0;
    this.clean = 0; this.texture.needsUpdate = true;
  }
  // Dirty patches of at least minCells cells, biggest first.
  missed(minCells = 8) {
    const { cols, rows } = this, seen = new Uint8Array(cols * rows), blobs = [];
    for (let s = 0; s < seen.length; s++) {
      if (seen[s] || !this.inside[s] || this.data[s * 4]) continue;
      const stack = [s]; seen[s] = 1; let count = 0, sx = 0, sz = 0;
      while (stack.length) {
        const i = stack.pop(), r = Math.floor(i / cols), c = i % cols;
        count++; sx += this.minX + (c + 0.5) * this.cell; sz += this.minZ + (r + 0.5) * this.cell;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
          const j = rr * cols + cc;
          if (!seen[j] && this.inside[j] && !this.data[j * 4]) { seen[j] = 1; stack.push(j); }
        }
      }
      if (count >= minCells) blobs.push({ cells: count, x: sx / count, z: sz / count });
    }
    return blobs.sort((a, b) => b.cells - a.cells);
  }
  geometry() {
    const shape = new THREE.Shape(this.poly.map(([x, z]) => new THREE.Vector2(x, z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(Math.PI / 2); // shape (x, y) -> floor (x, 0, z=y)
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) - this.minX) / (this.cols * this.cell), (pos.getZ(i) - this.minZ) / (this.rows * this.cell));
    }
    uv.needsUpdate = true;
    return g;
  }
}

export const floorVertex = /* glsl */ `
varying vec2 vUv; varying vec2 vP;
void main() { vUv = uv; vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const floorFragment = /* glsl */ `
uniform sampler2D uMask; uniform float uTime; uniform float uEnd;
varying vec2 vUv; varying vec2 vP;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec4 m = texture2D(uMask, vUv);
  if (m.g < 0.2) discard;
  float c = smoothstep(0.25, 0.75, m.r);
  float n = noise(vP * 4.0 + vec2(uTime * 0.25, uTime * 0.17)) * 0.6 + noise(vP * 11.0 - uTime * 0.4) * 0.4;
  vec3 goo = mix(vec3(0.35, 0.05, 0.85), vec3(0.95, 0.3, 1.0), n);
  goo += smoothstep(0.88, 0.97, noise(vP * 18.0 + uTime * 0.6)) * 0.7;
  float pulse = uEnd * (0.5 + 0.5 * sin(uTime * 5.0));
  goo = mix(goo, vec3(1.0, 0.55, 1.0), pulse * 0.55);
  float gooA = 0.8 + pulse * 0.2;
  float rip = 0.5 + 0.5 * sin(length(vP * 9.0) + n * 6.0 - uTime * 2.0);
  vec3 water = mix(vec3(0.05, 0.75, 0.8), vec3(0.6, 1.0, 1.0), rip * 0.5);
  float waterA = 0.16 + rip * 0.12;
  float rim = smoothstep(0.2, 1.0, 1.0 - abs(m.r - 0.5) * 2.0);
  vec3 col = mix(goo, water, c) + rim * vec3(0.7, 1.0, 1.0);
  gl_FragColor = vec4(col, clamp(mix(gooA, waterA, c) + rim * 0.4, 0.0, 1.0));
}`;
