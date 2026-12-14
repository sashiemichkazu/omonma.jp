import * as THREE from 'three';
import { createVehicle, stepVehicle } from './sim/vehicle.js';
import { createCarModel } from './render/carModel.js';
import { CameraRig } from './render/cameraRig.js';
import { initInput, readDriveInput, endFrameInput } from './input.js';

const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf0b890);
scene.fog = new THREE.Fog(0xf0b890, 150, 1500);
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 6000);

const sun = new THREE.DirectionalLight(0xffc890, 3);
sun.position.set(-80, 60, 40);
scene.add(sun, new THREE.HemisphereLight(0xaac4ff, 0x806040, 1.1));

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(4000, 4000),
  new THREE.MeshStandardMaterial({ color: 0x4f7a3a, roughness: 1 })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground, new THREE.GridHelper(400, 80, 0x335522, 0x3a6a2c));

const player = createVehicle(0, 0, 0);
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
let acc = 0, last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  acc += dt;
  while (acc >= STEP) { stepVehicle(player, readDriveInput(), STEP); acc -= STEP; }
  model.update(player);
  rig.update(player, dt);
  renderer.render(scene, camera);
  endFrameInput();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__game = { player, camera, scene, renderer };
