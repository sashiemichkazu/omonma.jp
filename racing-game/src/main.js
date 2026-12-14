import * as THREE from 'three';
import { buildTrack } from './sim/track.js';
import { Race } from './sim/race.js';
import { Driver, buildSpeedProfile } from './sim/ai.js';
import { createCarModel } from './render/carModel.js';
import { CameraRig } from './render/cameraRig.js';
import { createWorld } from './render/world.js';
import { initInput, readDriveInput, endFrameInput } from './input.js';

const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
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
const rig = new CameraRig(camera);
rig.snap(player.v);
initInput();
race.on('impact', (c, strength) => { if (c.isPlayer) rig.bump(Math.min(1, strength / 25)); });

// いまは自動でスタート(カウントダウンは段階⑥で追加)
race.start();

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

const STEP = 1 / 120;
let acc = 0, last = performance.now(), time = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now; time += dt;
  acc += dt;
  while (acc >= STEP) { race.step(STEP, readDriveInput()); acc -= STEP; }
  for (const c of race.cars) models.get(c.id).update(c.v);
  rig.update(player.v, dt);
  world.update(camera, time, player.v);
  renderer.render(scene, camera);
  endFrameInput();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__game = { race, camera, scene, renderer, track, rig };
