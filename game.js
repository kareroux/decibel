import * as THREE from 'three';

// ---------- map ----------
// # wall   . floor   S start   K key   E exit
// 16x16 outer = the panel; the maze itself is the inner 14x14.
const MAP = [
  '################',
  '#S...#.......#K#',
  '#.##.#.#####.#.#',
  '#.#..#.#...#...#',
  '#.#.##.#.#.###.#',
  '#.#....#.#...#.#',
  '#.####.#.###.#.#',
  '#....#...#K#...#',
  '####.#####.#.###',
  '#..........#...#',
  '#.####.#######.#',
  '#.#....#.....#.#',
  '#.#.####.###.#.#',
  '#K#......#...#.#',
  '#.########.###E#',
  '################',
];

const CELL = 2;          // metres per grid cell
const WALL_H = 2.6;
const EYE = 1.55;
const RADIUS = 0.32;     // player collision radius
const WALK = 2.4;        // m/s
const RUN = 4.2;
const TURN_KEYS = 2.2;   // rad/s for arrow keys
const MOUSE = 0.0022;

const H = MAP.length, W = MAP[0].length;
const isWall = (gx, gz) =>
  gx < 0 || gz < 0 || gx >= W || gz >= H || MAP[gz][gx] === '#';
const cellCenter = (gx, gz) => new THREE.Vector3((gx + 0.5) * CELL, 0, (gz + 0.5) * CELL);

// ---------- renderer ----------
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
const RENDER_SCALE = 0.5; // chunky, low-res look without dithering
renderer.setPixelRatio(RENDER_SCALE);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020203);
scene.fog = new THREE.Fog(0x020203, 1.5, 9);

const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 60);
camera.rotation.order = 'YXZ';

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- textures (procedural, no files) ----------
function grainTexture(base, spread, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const n = (Math.random() - 0.5) * spread;
    img.data[i * 4 + 0] = base[0] + n;
    img.data[i * 4 + 1] = base[1] + n;
    img.data[i * 4 + 2] = base[2] + n;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // faint horizontal seams so walls read as panels
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 0; y < size; y += 32) g.fillRect(0, y, size, 1);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const wallTex = grainTexture([118, 112, 100], 26);
const floorTex = grainTexture([52, 48, 44], 30);
floorTex.repeat.set(W, H);
const ceilTex = grainTexture([30, 30, 32], 16);
ceilTex.repeat.set(W, H);

// ---------- level ----------
const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 });
const wallGeo = new THREE.BoxGeometry(CELL, WALL_H, CELL);
let wallCount = 0;
for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (MAP[z][x] === '#') wallCount++;
const walls = new THREE.InstancedMesh(wallGeo, wallMat, wallCount);
{
  const m = new THREE.Matrix4();
  let i = 0;
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
    if (MAP[z][x] !== '#') continue;
    const p = cellCenter(x, z);
    m.makeTranslation(p.x, WALL_H / 2, p.z);
    walls.setMatrixAt(i++, m);
  }
}
scene.add(walls);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(W * CELL, H * CELL),
  new THREE.MeshStandardMaterial({ map: floorTex, roughness: 1 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.set(W * CELL / 2, 0, H * CELL / 2);
scene.add(floor);

const ceil = new THREE.Mesh(
  new THREE.PlaneGeometry(W * CELL, H * CELL),
  new THREE.MeshStandardMaterial({ map: ceilTex, roughness: 1 })
);
ceil.rotation.x = Math.PI / 2;
ceil.position.set(W * CELL / 2, WALL_H, H * CELL / 2);
scene.add(ceil);

// keys
const keyGeo = new THREE.OctahedronGeometry(0.16);
const keyMat = new THREE.MeshStandardMaterial({ color: 0xffc23a, emissive: 0xffa000, emissiveIntensity: 1.4 });
let keys = [];
// exit
const exitMat = new THREE.MeshStandardMaterial({ color: 0x1a0503, emissive: 0x7a120c, emissiveIntensity: 0.4 });
let exitCell = null, startCell = null;

for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
  const ch = MAP[z][x];
  if (ch === 'S') startCell = [x, z];
  if (ch === 'E') exitCell = [x, z];
}
const exitDoor = new THREE.Mesh(new THREE.BoxGeometry(CELL * 0.9, WALL_H * 0.9, 0.1), exitMat);
{
  const p = cellCenter(...exitCell);
  exitDoor.position.set(p.x, WALL_H * 0.45, p.z + CELL / 2 - 0.06);
  scene.add(exitDoor);
}

function placeKeys() {
  keys.forEach(k => scene.remove(k.mesh));
  keys = [];
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
    if (MAP[z][x] !== 'K') continue;
    const mesh = new THREE.Mesh(keyGeo, keyMat);
    const p = cellCenter(x, z);
    mesh.position.set(p.x, 1.0, p.z);
    const glow = new THREE.PointLight(0xffb030, 0.8, 2.2, 2);
    mesh.add(glow);
    scene.add(mesh);
    keys.push({ mesh, got: false });
  }
}

// ---------- lights ----------
scene.add(new THREE.AmbientLight(0xffffff, 0.035));
// handheld light: short reach so only the nearby corridor shows
const torch = new THREE.SpotLight(0xfff1d6, 9, 7.5, Math.PI / 5, 0.55, 1.6);
torch.position.set(0, 0, 0);
camera.add(torch);
camera.add(torch.target);
torch.target.position.set(0, -0.15, -1);
const near = new THREE.PointLight(0xfff1d6, 0.6, 2.2, 2);
camera.add(near);
scene.add(camera);

// ---------- state ----------
const state = {
  playing: false,
  yaw: 0,
  pitch: 0,
  pos: new THREE.Vector3(),
  bob: 0,
  t0: 0,
  got: 0,
  won: false,
};

function reset() {
  const p = cellCenter(...startCell);
  state.pos.set(p.x, 0, p.z);
  state.yaw = Math.PI; // face +z (down the map) — first open corridor
  state.pitch = 0;
  state.got = 0;
  state.won = false;
  state.t0 = performance.now();
  placeKeys();
  exitMat.emissiveIntensity = 0.4;
  updateHud();
}

// ---------- input ----------
const down = new Set();
addEventListener('keydown', e => {
  down.add(e.code);
  if (e.code === 'KeyM') mapCanvas.classList.toggle('on');
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => down.delete(e.code));
addEventListener('blur', () => down.clear());

addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas || !state.playing) return;
  state.yaw -= e.movementX * MOUSE;
  state.pitch -= e.movementY * MOUSE;
  state.pitch = Math.max(-1.2, Math.min(1.2, state.pitch));
});

const startEl = document.getElementById('start');
const endEl = document.getElementById('end');

function begin() {
  startEl.hidden = true;
  endEl.hidden = true;
  if (!state.playing && (state.won || state.t0 === 0)) reset();
  state.playing = true;
  try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch (_) {}
}
startEl.addEventListener('click', begin);
endEl.addEventListener('click', () => { state.won = false; state.t0 = 0; begin(); });
addEventListener('keydown', e => {
  if (e.code === 'Enter' && (!startEl.hidden || !endEl.hidden)) {
    if (!endEl.hidden) { state.won = false; state.t0 = 0; }
    begin();
  }
});
document.addEventListener('pointerlockchange', () => {
  // Esc releases the mouse: pause on the start screen
  if (document.pointerLockElement !== canvas && state.playing && !state.won) {
    state.playing = false;
    startEl.hidden = false;
  }
});

// ---------- movement + collision ----------
function blocked(x, z) {
  // circle vs the 3x3 cells around it
  const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const cx = gx + dx, cz = gz + dz;
    if (!isWall(cx, cz)) continue;
    const nx = Math.max(cx * CELL, Math.min(x, (cx + 1) * CELL));
    const nz = Math.max(cz * CELL, Math.min(z, (cz + 1) * CELL));
    if ((x - nx) ** 2 + (z - nz) ** 2 < RADIUS * RADIUS) return true;
  }
  return false;
}

function step(dt) {
  if (down.has('ArrowLeft') || down.has('KeyQ')) state.yaw += TURN_KEYS * dt;
  if (down.has('ArrowRight') || down.has('KeyE')) state.yaw -= TURN_KEYS * dt;

  let f = 0, s = 0;
  if (down.has('KeyW') || down.has('ArrowUp')) f += 1;
  if (down.has('KeyS') || down.has('ArrowDown')) f -= 1;
  if (down.has('KeyD')) s += 1;
  if (down.has('KeyA')) s -= 1;

  const moving = f !== 0 || s !== 0;
  if (moving) {
    const len = Math.hypot(f, s);
    f /= len; s /= len;
    const speed = (down.has('ShiftLeft') || down.has('ShiftRight')) ? RUN : WALK;
    const sin = Math.sin(state.yaw), cos = Math.cos(state.yaw);
    const dx = (-sin * f + cos * s) * speed * dt;
    const dz = (-cos * f - sin * s) * speed * dt;
    // resolve axes separately so you slide along walls
    if (!blocked(state.pos.x + dx, state.pos.z)) state.pos.x += dx;
    if (!blocked(state.pos.x, state.pos.z + dz)) state.pos.z += dz;
    state.bob += dt * speed * 3.2;
  } else {
    state.bob += (Math.round(state.bob / Math.PI) * Math.PI - state.bob) * Math.min(1, dt * 8);
  }

  camera.position.set(state.pos.x, EYE + Math.sin(state.bob) * 0.035, state.pos.z);
  camera.rotation.set(state.pitch, state.yaw, 0);
}

function checkPickups(time) {
  for (const k of keys) {
    if (k.got) continue;
    k.mesh.rotation.y = time * 1.5;
    k.mesh.position.y = 1.0 + Math.sin(time * 2) * 0.06;
    if (k.mesh.position.distanceTo(new THREE.Vector3(state.pos.x, 1.0, state.pos.z)) < 0.7) {
      k.got = true;
      scene.remove(k.mesh);
      state.got++;
      if (state.got === keys.length) exitMat.emissiveIntensity = 2.2;
      updateHud();
    }
  }
  const e = cellCenter(...exitCell);
  if (state.got === keys.length && Math.hypot(state.pos.x - e.x, state.pos.z - e.z) < 0.8) {
    state.won = true;
    state.playing = false;
    document.exitPointerLock?.();
    document.getElementById('end-title').textContent = 'ESCAPED';
    endEl.hidden = false;
  }
}

// ---------- HUD ----------
const clockEl = document.getElementById('clock');
const keysEl = document.getElementById('keys');
function updateHud() { keysEl.textContent = `KEY ${state.got}/${keys.length}`; }
function fmt(ms) {
  const s = Math.floor(ms / 1000);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

// debug map (M)
const mapCanvas = document.getElementById('map');
const mg = mapCanvas.getContext('2d');
function drawMap() {
  if (!mapCanvas.classList.contains('on')) return;
  const u = mapCanvas.width / W;
  mg.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
    mg.fillStyle = MAP[z][x] === '#' ? '#555' : '#111';
    mg.fillRect(x * u, z * u, u, u);
  }
  mg.fillStyle = '#ffc23a';
  for (const k of keys) if (!k.got) mg.fillRect((k.mesh.position.x / CELL - 0.25) * u, (k.mesh.position.z / CELL - 0.25) * u, u / 2, u / 2);
  mg.fillStyle = '#c0261f';
  mg.fillRect(exitCell[0] * u, exitCell[1] * u, u, u);
  const px = state.pos.x / CELL * u, pz = state.pos.z / CELL * u;
  mg.fillStyle = '#fff';
  mg.beginPath(); mg.arc(px, pz, u * 0.3, 0, Math.PI * 2); mg.fill();
  mg.strokeStyle = '#fff';
  mg.beginPath(); mg.moveTo(px, pz);
  mg.lineTo(px - Math.sin(state.yaw) * u, pz - Math.cos(state.yaw) * u); mg.stroke();
}

// ---------- loop ----------
reset();
state.t0 = 0;
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (state.playing) {
    step(dt);
    checkPickups(now / 1000);
    clockEl.textContent = fmt(now - state.t0);
  } else {
    camera.position.set(state.pos.x, EYE, state.pos.z);
    camera.rotation.set(state.pitch, state.yaw, 0);
  }
  drawMap();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// expose for testing in the console
window.__game = { state, MAP };
