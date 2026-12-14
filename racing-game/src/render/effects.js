// 演出:タイヤの煙・芝生の土煙・路面のスキッドマーク
import * as THREE from 'three';

// ---------- 煙(粒の集まり) ----------
const MAX_SMOKE = 220;

export class SmokeSystem {
  constructor(scene) {
    this.i = 0;
    this.pos = new Float32Array(MAX_SMOKE * 3);
    this.size = new Float32Array(MAX_SMOKE);
    this.alpha = new Float32Array(MAX_SMOKE);
    this.color = new Float32Array(MAX_SMOKE * 3);
    this.vel = new Float32Array(MAX_SMOKE * 3);
    this.age = new Float32Array(MAX_SMOKE).fill(99);
    this.life = new Float32Array(MAX_SMOKE).fill(1);
    this.size0 = new Float32Array(MAX_SMOKE);
    this.maxAlpha = new Float32Array(MAX_SMOKE);
    for (let k = 0; k < MAX_SMOKE; k++) this.pos[k * 3 + 1] = -100;

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */`
        attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
        varying float vA; varying vec3 vC;
        uniform float uScale;
        void main() {
          vA = aAlpha; vC = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / max(-mv.z, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying float vA; varying vec3 vC;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d) * 2.0;
          float a = smoothstep(1.0, 0.2, r) * vA;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vC, a);
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.uScale = mat.uniforms.uScale;
  }

  emit(x, y, z, vx, vy, vz, size, life, r, g, b, alpha) {
    const k = this.i; this.i = (this.i + 1) % MAX_SMOKE;
    this.pos[k * 3] = x; this.pos[k * 3 + 1] = y; this.pos[k * 3 + 2] = z;
    this.vel[k * 3] = vx; this.vel[k * 3 + 1] = vy; this.vel[k * 3 + 2] = vz;
    this.size0[k] = size; this.size[k] = size;
    this.age[k] = 0; this.life[k] = life;
    this.color[k * 3] = r; this.color[k * 3 + 1] = g; this.color[k * 3 + 2] = b;
    this.alpha[k] = alpha;
    this.maxAlpha[k] = alpha;
  }

  update(dt, viewHeight) {
    this.uScale.value = viewHeight * 0.9;
    for (let k = 0; k < MAX_SMOKE; k++) {
      if (this.age[k] > this.life[k]) { this.alpha[k] = 0; continue; }
      this.age[k] += dt;
      const f = this.age[k] / this.life[k];
      this.pos[k * 3] += this.vel[k * 3] * dt;
      this.pos[k * 3 + 1] += this.vel[k * 3 + 1] * dt;
      this.pos[k * 3 + 2] += this.vel[k * 3 + 2] * dt;
      this.vel[k * 3] *= 1 - 1.6 * dt; this.vel[k * 3 + 2] *= 1 - 1.6 * dt;
      this.size[k] = this.size0[k] * (1 + f * 2.6);
      this.alpha[k] = this.maxAlpha[k] * (f < 0.15 ? f / 0.15 : 1 - (f - 0.15) / 0.85);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
  }

  // 1台ぶんの煙を出す(毎フレーム呼ぶ)
  emitForCar(c, dt) {
    const v = c.v;
    const sinH = Math.sin(v.h), cosH = Math.cos(v.h);
    const slideAmt = Math.abs(v.vl);
    const hard = v.braking && v.speed > 30 ? 0.25 : 0;
    let rate = 0; // 1秒あたりの粒の数
    let grass = false;
    if (v.onGrass) { if (v.speed > 8) { rate = 22 * Math.min(1, v.speed / 35); grass = true; } }
    else if (slideAmt > 3.5 || hard > 0) rate = Math.min(1, (slideAmt - 3.5) / 8 + hard) * 55;
    if (rate <= 0) return;
    c._smokeAcc = (c._smokeAcc || 0) + rate * dt;
    while (c._smokeAcc >= 1) {
      c._smokeAcc -= 1;
      const side = Math.random() < 0.5 ? -1 : 1;
      // 後輪の位置
      const lx = cosH * side * 0.95, lz = -sinH * side * 0.95;
      const x = v.x - sinH * 1.4 + lx + (Math.random() - 0.5) * 0.4;
      const z = v.z - cosH * 1.4 + lz + (Math.random() - 0.5) * 0.4;
      const sz = grass ? 1.8 + Math.random() * 1.4 : 2.0 + Math.random() * 1.6;
      const col = grass ? [0.45, 0.36, 0.24] : [0.88, 0.86, 0.84];
      this.emit(x, 0.25, z,
        v.vx * 0.25 + (Math.random() - 0.5) * 1.6, 0.9 + Math.random() * 0.9, v.vz * 0.25 + (Math.random() - 0.5) * 1.6,
        sz, grass ? 0.9 : 1.2, col[0], col[1], col[2], grass ? 0.32 : 0.4);
    }
  }
}

// ---------- スキッドマーク ----------
const MAX_MARKS = 900;

export class SkidMarks {
  constructor(scene) {
    const geo = new THREE.PlaneGeometry(0.34, 1.1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0a0a0a, transparent: true, opacity: 0.5, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_MARKS);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_MARKS; i++) this.mesh.setMatrixAt(i, zero);
    scene.add(this.mesh);
    this.i = 0;
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.p = new THREE.Vector3();
    this.s = new THREE.Vector3(1, 1, 1);
    this.up = new THREE.Vector3(0, 1, 0);
    this.dirty = false;
  }

  clear() {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_MARKS; i++) this.mesh.setMatrixAt(i, zero);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  add(x, z, angle) {
    this.q.setFromAxisAngle(this.up, angle);
    this.p.set(x, 0.045, z);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(this.i, this.m);
    this.i = (this.i + 1) % MAX_MARKS;
    this.dirty = true;
  }

  // 1台ぶん:横滑り中・強いブレーキ中に、後輪の位置に跡を残す
  updateForCar(c) {
    const v = c.v;
    const slide = Math.abs(v.vl) > 4.2 && v.speed > 10;
    const lock = v.braking && v.speed > 32;
    if (v.onGrass || !(slide || lock)) { c._lastMark = null; return; }
    const sinH = Math.sin(v.h), cosH = Math.cos(v.h);
    const px = v.x - sinH * 1.4, pz = v.z - cosH * 1.4;
    if (c._lastMark) {
      const d = Math.hypot(px - c._lastMark[0], pz - c._lastMark[1]);
      if (d < 0.9) return;
    }
    c._lastMark = [px, pz];
    const ang = Math.atan2(v.vx, v.vz); // 進んでいる向きに沿って跡を付ける
    for (const side of [-1, 1]) {
      const lx = cosH * side * 0.98, lz = -sinH * side * 0.98;
      this.add(px + lx, pz + lz, ang);
    }
  }

  flush() {
    if (this.dirty) { this.mesh.instanceMatrix.needsUpdate = true; this.dirty = false; }
  }
}
