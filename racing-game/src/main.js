import * as THREE from 'three';
import { buildTrack } from './sim/track.js';
import { Race, TOTAL_LAPS } from './sim/race.js';
import { Driver, buildSpeedProfile } from './sim/ai.js';
import { createCarModel } from './render/carModel.js';
import { CameraRig } from './render/cameraRig.js';
import { createWorld } from './render/world.js';
import { initInput, readDriveInput, endFrameInput, wasPressed } from './input.js';
import { UI, fmt } from './ui.js';
import { loadBest, saveBest } from './storage.js';
import { GameAudio } from './audio.js';
import { SmokeSystem, SkidMarks } from './render/effects.js';

const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.domElement.id = 'gl';
app.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 1, 5000);
const track = buildTrack();
const world = createWorld(renderer, track);
const scene = world.scene;

// ---- 参加車 ----
const profile = buildSpeedProfile(track);
const ENTRIES = [
  { id: 'you', name: 'YOU', color: 0xd01822, accent: 0xffffff, isPlayer: true, driver: null },
  { id: 'a', name: 'BLUE', color: 0x1f5fd6, accent: 0xffffff, driver: new Driver(track, profile, { skill: 0.95, lane: -3.5, phase: 1.0 }) },
  { id: 'b', name: 'YELLOW', color: 0xf0b400, accent: 0x111111, driver: new Driver(track, profile, { skill: 0.91, lane: 3.5, phase: 2.1 }) },
  { id: 'c', name: 'GREEN', color: 0x18a35a, accent: 0xffffff, driver: new Driver(track, profile, { skill: 0.87, lane: 0, phase: 4.0 }) },
];
const race = new Race(track, ENTRIES);
const models = new Map();
for (const c of race.cars) {
  const m = createCarModel(c.color, c.accent);
  scene.add(m.group);
  models.set(c.id, m);
}
const player = race.player;
const audio = new GameAudio();
const smoke = new SmokeSystem(scene);
const skid = new SkidMarks(scene);
const rig = new CameraRig(camera);
rig.snap(player.v);
initInput();

// ---- ゲーム進行 ----
const best = loadBest();
const ui = new UI(track, race.cars);
ui.showTitle(best);

let state = 'title';      // title → countdown → racing → finished
let stateT = 0;           // 今の状態になってからの秒数
let cdShown = -1;         // カウントダウンで何番まで表示したか
let newRecord = { total: false, lap: false };
let resultShown = false;
let titleSpin = 0;

function beginCountdown() {
  audio.init(race.cars.length - 1);
  skid.clear();
  race.reset();
  rig.snap(player.v);
  rig.startIntro(3.4);
  state = 'countdown';
  stateT = 0;
  cdShown = -1;
  newRecord = { total: false, lap: false };
  resultShown = false;
  ui.hideResult();
  ui.hideTitle();
  ui.showHud(true);
}

race.on('lap', (c, n, lapTime, isBest) => {
  if (!c.isPlayer) return;
  audio.lapBeep();
  if (best.lap == null || lapTime < best.lap) {
    best.lap = lapTime; newRecord.lap = true; saveBest(best);
  }
  if (n < TOTAL_LAPS) {
    const label = n === TOTAL_LAPS - 1 ? 'FINAL LAP!' : `LAP ${n + 1}`;
    ui.toast(label, `${fmt(lapTime)}${isBest ? '  ★ベストラップ' : ''}`);
  }
});
race.on('finish', (c) => {
  if (!c.isPlayer) return;
  state = 'finished';
  stateT = 0;
  if (best.total == null || c.finishTime < best.total) {
    best.total = c.finishTime; newRecord.total = true;
  }
  saveBest(best);
  ui.toast('FINISH!', fmt(c.finishTime));
  audio.finishFanfare();
});
race.on('impact', (c, strength) => {
  if (!c.isPlayer) return;
  rig.bump(Math.min(1, strength / 25));
  audio.impact(strength);
  if (strength > 12) ui.flashRed();
});

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});
renderer.domElement.addEventListener('pointerdown', () => { if (state === 'title') beginCountdown(); });
document.getElementById('title').addEventListener('pointerdown', () => { if (state === 'title') beginCountdown(); });

// 重い環境では解像度を自動で下げて 60fps を保つ
let slowMs = 0, perfTimer = 0, pixelRatio = Math.min(window.devicePixelRatio, 2);
function watchPerformance(dt) {
  slowMs += dt; perfTimer += 1;
  if (slowMs >= 2) {
    const avg = slowMs / perfTimer;
    if (avg > 1 / 48 && pixelRatio > 0.7) {
      pixelRatio = Math.max(0.7, pixelRatio - 0.25);
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(window.innerWidth, window.innerHeight);
    }
    slowMs = 0; perfTimer = 0;
  }
}

const sizeVec = new THREE.Vector2();
const STEP = 1 / 120;
let acc = 0, last = performance.now(), time = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now; time += dt; stateT += dt;
  watchPerformance(dt);

  // --- キー操作 ---
  if (state === 'title') {
    if (wasPressed('Enter') || wasPressed('Space') || wasPressed('KeyR')) beginCountdown();
  } else {
    if (wasPressed('KeyR') || (state === 'finished' && resultShown && wasPressed('Enter'))) beginCountdown();
  }

  if (wasPressed('KeyM')) ui.muteTag(audio.toggleMute());

  // --- 状態ごとの進行 ---
  if (state === 'countdown') {
    const T = [1.2, 2.2, 3.2, 4.2]; // 3, 2, 1, GO
    for (let k = cdShown + 1; k < T.length; k++) {
      if (stateT >= T[k]) {
        cdShown = k;
        if (k < 3) { ui.countdown(String(3 - k)); audio.countBeep(); }
        else { ui.countdown('GO!', true); audio.goBeep(); race.start(); state = 'racing'; stateT = 0; }
      }
    }
  }
  if (state === 'finished' && !resultShown && stateT > 1.8) {
    resultShown = true;
    ui.showResult(race, best, newRecord);
  }
  if (state === 'finished' && resultShown && Math.floor(stateT * 4) !== Math.floor((stateT - dt) * 4)) {
    ui.updateResult(race, best, newRecord);
  }

  // --- 物理(固定の細かい時間刻みで計算) ---
  acc += dt;
  const input = (state === 'racing' || state === 'finished') ? readDriveInput() : { throttle: 0, brake: 0, steer: 0, handbrake: false };
  while (acc >= STEP) { race.step(STEP, input); acc -= STEP; }

  // --- 描画 ---
  for (const c of race.cars) models.get(c.id).update(c.v);
  if (state === 'title') {
    titleSpin += dt * 0.28;
    rig.orbit(player.v, titleSpin);
  } else {
    rig.update(player.v, dt);
  }
  world.update(camera, time, player.v);
  for (const c of race.cars) { smoke.emitForCar(c, dt); skid.updateForCar(c); }
  smoke.update(dt, renderer.getDrawingBufferSize(sizeVec).y);
  skid.flush();
  if (state !== 'title') { ui.update(race, best, dt); audio.update(race, camera, dt); }
  renderer.render(scene, camera);
  endFrameInput();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__game = { Driver, profile, race, camera, scene, renderer, track, rig, ui, best, get state() { return state; }, beginCountdown,
  // 開発用:カウントダウンを飛ばして即スタート(テスト用)
  debugStart() { if (state === 'title') beginCountdown(); cdShown = 3; race.start(); state = 'racing'; stateT = 0; } };
