import * as THREE from 'three';
import { createVehicle, stepVehicle } from './sim/vehicle.js';
import { buildTrack, gridSlot } from './sim/track.js';
import { createTrackState, updateTrackState, collideWalls } from './sim/world.js';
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

const slot = gridSlot(track, 0, 0);
const player = createVehicle(slot.x, slot.z, slot.h);
const playerSt = createTrackState();
const model = createCarModel(0xd01822);
scene.add(model.group);
const rig = new CameraRig(camera);
rig.snap(player);
initInput();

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
  while (acc >= STEP) {
    updateTrackState(track, player, playerSt);
    stepVehicle(player, readDriveInput(), STEP);
    const hit = collideWalls(track, player, playerSt);
    if (hit > 4) rig.bump(Math.min(1, hit / 25));
    acc -= STEP;
  }
  model.update(player);
  rig.update(player, dt);
  world.update(camera, time, player);
  renderer.render(scene, camera);
  endFrameInput();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__game = { player, camera, scene, renderer, track };
