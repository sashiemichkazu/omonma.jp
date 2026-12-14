// ワールド全体の組み立て:空・光・影・フォグ・コース・景色
import * as THREE from 'three';
import { createSky, createEnvironment, SUN_DIR, HORIZON_COLOR } from './sky.js';
import { createTrackMeshes } from './trackMesh.js';
import {
  createGround, createTrees, createLampPosts, makeDistanceFn,
  createSkyline, createMountains, createGrandstand, createBillboards,
} from './scenery.js';

export function createWorld(renderer, track) {
  const scene = new THREE.Scene();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // 空・フォグ(フォグの色は地平線の色に合わせると遠景が自然にとけ込む)
  const sky = createSky();
  scene.add(sky.mesh);
  scene.fog = new THREE.Fog(HORIZON_COLOR.clone().multiplyScalar(0.96), 220, 1700);

  // 空の映り込み用の環境マップ(車のボディが空を反射する)
  scene.environment = createEnvironment(renderer);
  scene.environmentIntensity = 0.75;

  // 光:夕方の低い太陽(暖色)+空からの青い環境光
  const sun = new THREE.DirectionalLight(0xffc888, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0x9db8ff, 0x7a6244, 0.75);
  scene.add(hemi);

  // 地面・コース・景色
  scene.add(createGround(aniso));
  scene.add(createTrackMeshes(track, aniso));
  const distFn = makeDistanceFn(track);
  scene.add(createTrees(track, distFn));
  scene.add(createLampPosts(track));
  scene.add(createSkyline(track));
  scene.add(createMountains(track));
  scene.add(createGrandstand(track));
  scene.add(createBillboards(track));

  const SUN_DIST = 180;
  return {
    scene, sky, sun, distFn,
    // 毎フレーム:影の範囲を注目している車に追従させる
    update(camera, time, focus) {
      sky.update(camera, time);
      // 影のちらつきを減らすため、位置を少し粗く丸める
      const fx = Math.round(focus.x / 4) * 4, fz = Math.round(focus.z / 4) * 4;
      sun.target.position.set(fx, 0, fz);
      sun.position.set(fx + SUN_DIR.x * SUN_DIST, SUN_DIR.y * SUN_DIST, fz + SUN_DIR.z * SUN_DIST);
      sun.target.updateMatrixWorld();
    },
  };
}
