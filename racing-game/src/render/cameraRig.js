// 追従カメラ:車の後ろからついてくる。速度が出ると視野(FOV)が広がる。
import * as THREE from 'three';
import { wrapAngle } from '../sim/vehicle.js';

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0;          // カメラが向いている方向(なめらかに追従)
    this.fov = 62;
    this.shake = 0;        // 衝突などで揺らす量
    this.intro = 0;        // スタート前の回り込み演出(秒)
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this._first = true;
    this.time = 0;
  }

  // 車に合わせて即座に位置を合わせる(リスタート時)
  snap(v) {
    this.yaw = v.h;
    this.fov = 62;
    this._first = true;
  }

  startIntro(seconds = 3.2) { this.intro = seconds; this.introTotal = seconds; }

  // タイトル画面用:車のまわりをゆっくり回る
  orbit(v, angle) {
    const a = v.h + 0.6 + angle;
    this.pos.set(v.x + Math.sin(a) * 9.5, 2.6 + Math.sin(angle * 0.7) * 0.5, v.z + Math.cos(a) * 9.5);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(v.x, 1.0, v.z);
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this._first = true;
  }

  bump(amount) { this.shake = Math.min(1, this.shake + amount); }

  update(v, dt, maxSpeed = 72) {
    this.time += dt;
    const speedRatio = Math.min(1, v.speed / maxSpeed);

    // 向き:車の向きと進行方向を混ぜる(ドリフトで車の横が見える)
    let target = v.h;
    if (v.speed > 6 && v.vf > 0) {
      const velDir = Math.atan2(v.vx, v.vz);
      target = v.h + wrapAngle(velDir - v.h) * 0.45;
    }
    const k = this._first ? 1 : 1 - Math.exp(-5.5 * dt);
    this.yaw += wrapAngle(target - this.yaw) * k;

    // 距離と高さ:速いほど少し引く
    const dist = 8.2 + speedRatio * 2.2;
    const height = 3.5 + speedRatio * 0.5;
    let yawUse = this.yaw;
    let distUse = dist, heightUse = height;

    if (this.intro > 0) {
      // スタート前:車の前〜横から回り込んで背後に落ち着く
      this.intro = Math.max(0, this.intro - dt);
      const p = 1 - this.intro / this.introTotal; // 0→1
      const e = p * p * (3 - 2 * p);
      yawUse += (1 - e) * 2.4;
      distUse = dist + (1 - e) * 2.5;
      heightUse = height + (1 - e) * 0.8;
    }

    const cx = v.x - Math.sin(yawUse) * distUse;
    const cz = v.z - Math.cos(yawUse) * distUse;
    this.pos.set(cx, heightUse, cz);
    this.look.set(v.x + Math.sin(this.yaw) * 6, 1.3, v.z + Math.cos(this.yaw) * 6);

    // 揺れ(速度による細かい振動+衝突)
    const s = this.shake + (v.onGrass ? 0.12 * speedRatio : 0) + speedRatio * speedRatio * 0.02;
    if (s > 0.001) {
      const t = this.time;
      this.pos.x += Math.sin(t * 47.0) * s * 0.18;
      this.pos.y += Math.sin(t * 53.0 + 1) * s * 0.14;
      this.pos.z += Math.cos(t * 41.0) * s * 0.18;
    }
    this.shake *= Math.exp(-6 * dt);

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);

    // 視野:速度で広がる
    const fovTarget = 60 + speedRatio * 24 + (v.braking ? -2 : 0);
    this.fov += (fovTarget - this.fov) * (this._first ? 1 : 1 - Math.exp(-3 * dt));
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this._first = false;
  }
}
