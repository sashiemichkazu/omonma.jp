// 昼から夕方に向かう空。シェーダー(GPUの小さなプログラム)で、
// グラデーション・太陽・流れる雲をコードだけで描く。
import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(-0.62, 0.30, 0.55).normalize();
export const HORIZON_COLOR = new THREE.Color(1.0, 0.62, 0.38); // フォグもこの色に合わせる

const vert = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * p;
    gl_Position.z = gl_Position.w; // 常に一番奥に描く
  }
`;

const frag = /* glsl */`
  precision highp float;
  varying vec3 vDir;
  uniform vec3 uSun;
  uniform vec3 uHorizon;
  uniform float uTime;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;

    vec3 zenith = vec3(0.07, 0.24, 0.66);
    vec3 mid    = vec3(0.36, 0.56, 0.95);
    vec3 col = mix(uHorizon, mid, smoothstep(0.0, 0.32, h));
    col = mix(col, zenith, smoothstep(0.22, 0.85, h));

    // 太陽側は夕焼けの暖色に
    float sd = max(dot(d, uSun), 0.0);
    col += vec3(1.0, 0.5, 0.2) * pow(sd, 6.0) * 0.55;
    col += vec3(1.0, 0.75, 0.45) * pow(sd, 40.0) * 0.8;
    col += vec3(1.0, 0.95, 0.8) * pow(sd, 1200.0) * 6.0; // 太陽の円盤

    // 雲
    if (h > 0.01) {
      vec2 uv = d.xz / (h + 0.18) * 0.9 + vec2(uTime * 0.006, uTime * 0.002);
      float n = fbm(uv * 1.3);
      float cover = smoothstep(0.46, 0.78, n);
      float thin = smoothstep(0.30, 0.7, fbm(uv * 3.1 + 4.0)) * 0.25;
      float fade = smoothstep(0.01, 0.16, h);
      // 太陽に近いほど明るく、遠いと紫がかった影の色
      vec3 shade = mix(vec3(0.70, 0.50, 0.62), vec3(1.0, 0.82, 0.66), 0.35 + 0.65 * pow(sd, 1.5));
      vec3 lit = mix(shade, vec3(1.0, 0.9, 0.78), smoothstep(0.55, 0.9, n) * 0.5 + pow(sd, 3.0) * 0.5);
      col = mix(col, lit, clamp(cover + thin, 0.0, 1.0) * fade * 0.92);
    }

    // 地平線の下はフォグ色でなじませる
    col = mix(col, uHorizon * 0.95, smoothstep(0.0, -0.12, h));

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSky() {
  const material = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms: {
      uSun: { value: SUN_DIR.clone() },
      uHorizon: { value: HORIZON_COLOR.clone() },
      uTime: { value: 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 20), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return {
    mesh,
    update(camera, time) {
      mesh.position.copy(camera.position);
      material.uniforms.uTime.value = time;
    },
  };
}

// 空の見た目から「環境マップ」を作る(車のボディに空が映り込む)
export function createEnvironment(renderer) {
  const envScene = new THREE.Scene();
  const sky = createSky();
  envScene.add(sky.mesh);
  // 地面側(下半分)はやや暗い緑〜茶にして、車の下面が真っ黒にならないようにする
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(900, 24),
    new THREE.MeshBasicMaterial({ color: 0x6a5a48, side: THREE.DoubleSide })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -2;
  envScene.add(floor);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  sky.mesh.geometry.dispose();
  return rt.texture;
}
