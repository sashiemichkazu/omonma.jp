// 車の3Dモデル(基本形状の組み合わせだけで作る)
import * as THREE from 'three';

// 車体の横から見た輪郭(z=前後, y=高さ)を押し出して流線形の車体にする
function bodyGeometry() {
  const s = new THREE.Shape();
  // 前(+z)から時計回りに輪郭をたどる。単位はメートル
  s.moveTo(2.2, 0.38);
  s.lineTo(2.22, 0.62);
  s.quadraticCurveTo(2.0, 0.78, 1.3, 0.86);   // ボンネット先端→上面
  s.lineTo(0.55, 0.95);
  s.lineTo(-1.2, 0.98);                        // ルーフ下の肩
  s.quadraticCurveTo(-1.95, 0.99, -2.15, 0.92); // 後ろへなだらかに
  s.lineTo(-2.25, 0.62);
  s.lineTo(-2.2, 0.38);
  s.lineTo(1.9, 0.3);
  s.lineTo(2.2, 0.38);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 1.5, bevelEnabled: true, bevelThickness: 0.13, bevelSize: 0.13,
    bevelSegments: 4, curveSegments: 14,
  });
  // 押し出しは z 方向に伸びるので、向きを入れ替えて (x=横, y=高さ, z=前後) にする
  g.rotateY(-Math.PI / 2);
  g.translate(0.75, 0, 0);
  g.computeVertexNormals();
  return g;
}

function cabinGeometry() {
  const s = new THREE.Shape();
  s.moveTo(1.15, 0.95);
  s.lineTo(0.35, 1.5);
  s.quadraticCurveTo(0.0, 1.58, -0.6, 1.56);
  s.lineTo(-1.35, 1.38);
  s.lineTo(-1.65, 0.95);
  s.lineTo(1.15, 0.95);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 1.18, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.1,
    bevelSegments: 3, curveSegments: 10,
  });
  g.rotateY(-Math.PI / 2);
  g.translate(0.59, -0.02, 0);
  g.computeVertexNormals();
  return g;
}

let wheelGeo = null, rimGeo = null, discGeo = null;
function makeWheel(rimMat, tireMat) {
  if (!wheelGeo) {
    wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 28);
    wheelGeo.rotateZ(Math.PI / 2);
    rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.32, 5);
    rimGeo.rotateZ(Math.PI / 2);
    discGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.34, 12);
    discGeo.rotateZ(Math.PI / 2);
  }
  const spin = new THREE.Group();
  const tire = new THREE.Mesh(wheelGeo, tireMat);
  tire.castShadow = true;
  const rim = new THREE.Mesh(rimGeo, rimMat);
  spin.add(tire, rim);
  return spin;
}

const sharedMats = {};
function shared() {
  if (sharedMats.tire) return sharedMats;
  sharedMats.tire = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
  sharedMats.rim = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, roughness: 0.25, metalness: 0.9 });
  sharedMats.glass = new THREE.MeshPhysicalMaterial({
    color: 0x0a1119, roughness: 0.05, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.03,
  });
  sharedMats.dark = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.6, metalness: 0.3 });
  sharedMats.head = new THREE.MeshStandardMaterial({
    color: 0xfff6dd, emissive: 0xfff0c0, emissiveIntensity: 1.6, roughness: 0.3,
  });
  sharedMats.chrome = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.15, metalness: 1 });
  return sharedMats;
}

/**
 * 車を作る。向きは +z が前。
 * 返り値: { group, body(傾ける部分), wheels[], frontPivots[], tailMat, update(vehicle) }
 */
export function createCarModel(color = 0xd01822, accent = 0xffffff) {
  const m = shared();
  const group = new THREE.Group();
  const body = new THREE.Group(); // 傾き(ロール/ピッチ)をかける
  group.add(body);

  const paint = new THREE.MeshPhysicalMaterial({
    color, roughness: 0.32, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4, metalness: 0.3 });

  const main = new THREE.Mesh(bodyGeometry(), paint);
  main.castShadow = true; main.receiveShadow = true;
  body.add(main);

  const cabin = new THREE.Mesh(cabinGeometry(), m.glass);
  cabin.castShadow = true;
  body.add(cabin);
  // ルーフ(塗装色)
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.95), paint);
  roof.position.set(0, 1.545, -0.28);
  roof.rotation.x = -0.03;
  body.add(roof);

  // レーシングストライプ
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.012, 3.0), accentMat);
  stripe.position.set(0, 1.0, 0.0);
  stripe.rotation.x = -0.01;
  body.add(stripe);

  // 下回り・スプリッター
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.07, 0.5), m.dark);
  splitter.position.set(0, 0.26, 2.2);
  body.add(splitter);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 0.4), m.dark);
  diffuser.position.set(0, 0.3, -2.25);
  body.add(diffuser);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.1, 4.2), m.dark);
  floor.position.set(0, 0.3, 0);
  body.add(floor);

  // リアウイング
  const wingMain = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.07, 0.5), paint);
  wingMain.position.set(0, 1.28, -2.05);
  wingMain.rotation.x = 0.1;
  wingMain.castShadow = true;
  body.add(wingMain);
  for (const sx of [-0.75, 0.75]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.38, 0.14), m.dark);
    post.position.set(sx, 1.1, -2.05);
    body.add(post);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.6), accentMat);
    plate.position.set(sx * 1.25, 1.28, -2.05);
    body.add(plate);
  }

  // ヘッドライト・テールライト
  for (const sx of [-0.62, 0.62]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.12), m.head);
    head.position.set(sx, 0.7, 2.28);
    head.rotation.x = -0.3;
    body.add(head);
  }
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x550000, emissive: 0xff1010, emissiveIntensity: 0.7, roughness: 0.4,
  });
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.1, 0.1), tailMat);
  tail.position.set(0, 0.78, -2.33);
  body.add(tail);

  // サイドミラー
  for (const sx of [-0.98, 0.98]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.12), paint);
    mirror.position.set(sx, 1.14, 0.62);
    body.add(mirror);
  }
  // マフラー
  for (const sx of [-0.4, 0.4]) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 10), m.chrome);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(sx, 0.42, -2.35);
    body.add(ex);
  }
  // フェンダー(タイヤの上の膨らみ)
  for (const sz of [1.4, -1.4]) {
    for (const sx of [-0.98, 0.98]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 1.05), paint);
      f.position.set(sx, 0.72, sz);
      f.castShadow = true;
      body.add(f);
    }
  }

  // タイヤ(前輪は舵角用のピボットに入れる)
  const wheels = [];
  const frontPivots = [];
  const wheelPos = [
    [-0.98, 0.36, 1.4, true], [0.98, 0.36, 1.4, true],
    [-1.0, 0.37, -1.4, false], [1.0, 0.37, -1.4, false],
  ];
  for (const [x, y, z, front] of wheelPos) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const spin = makeWheel(m.rim, m.tire);
    pivot.add(spin);
    group.add(pivot);
    wheels.push(spin);
    if (front) frontPivots.push(pivot);
  }

  const brakeBase = tailMat.emissiveIntensity;
  return {
    group, body, wheels, frontPivots, tailMat,
    // 毎フレーム呼ぶ:シミュレーションの状態を見た目に反映
    update(v) {
      group.position.set(v.x, 0, v.z);
      group.rotation.y = v.h;
      body.rotation.z = v.roll;
      body.rotation.x = v.pitch;
      for (const w of wheels) w.rotation.x = v.wheelAngle;
      for (const p of frontPivots) p.rotation.y = v.steerAngle;
      tailMat.emissiveIntensity = v.braking ? 3.2 : brakeBase;
    },
  };
}
