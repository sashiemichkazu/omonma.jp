// キーボード入力(矢印キー / WASD / スペース)
const keys = new Set();
const pressedOnce = new Set();

export function initInput() {
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat) pressedOnce.add(e.code);
    keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
}

// そのフレームで「押された瞬間」だけ true(R, Enter, M など)
export function wasPressed(code) {
  return pressedOnce.has(code);
}
export function endFrameInput() {
  pressedOnce.clear();
}

export function readDriveInput() {
  const up = keys.has('ArrowUp') || keys.has('KeyW');
  const down = keys.has('ArrowDown') || keys.has('KeyS');
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  return {
    throttle: up ? 1 : 0,
    brake: down ? 1 : 0,
    steer: (left ? 1 : 0) - (right ? 1 : 0), // 左が +
    handbrake: keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight'),
  };
}
