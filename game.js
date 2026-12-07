import * as THREE from 'three';
import { makeLevel, W, H } from './maze.js';

// ---------- map ----------
const LEVEL = makeLevel();
const MAP = LEVEL.map;

const CELL = 2;          // metres per grid cell
const WALL_H = 2.6;
const EYE = 1.55;
const RADIUS = 0.32;     // player collision radius
const WALK = 2.4;        // m/s
const RUN = 4.2;
const TURN_KEYS = 2.2;   // rad/s for arrow keys
const MOUSE = 0.0022;

// sound + monster tuning (dB above the room's quiet level; distances in cells)
const TUNE = {
  TALK: 12,         // the monster can hear you from here
  SHOUT: 30,        // carries much further
  GUESS_SPREAD: 8,  // cells: how rough its guess of where you are is
  GUESS_EVERY: 7,   // seconds between new guesses
  CATCH: 0.85,      // m
  DREAD: 10,        // cells: heartbeat speeds up and the frame darkens from here
  SPAWN_STEPS: 10,  // it starts this many steps from you, so you know it's there
  RESPAWN_STEPS: 12,// after it catches you, it is put back this far from your checkpoint
  LEASH: 14,        // steps: it never wanders further from you than this, so you can't avoid it by luck
};
// the monster changes with the keys found. deaf: dB added to the sound it needs to hear you.
// speeds in m/s (your walk is 2.4, run 4.2). drift: how often it heads toward its rough guess of you.
const PHASES = [
  // backoff: when you're quiet and it's this close (steps), it turns away instead of finding you
  { deaf: 0,  wander: 0.9, hunt: 1.6, rush: 2.0, drift: 0.45, backoff: 4 },  // no keys: slower than your walk
  { deaf: 0,  wander: 1.2, hunt: 2.2, rush: 3.3, drift: 0.35, backoff: 4 },  // 1-2 keys
  { deaf: -8, wander: 1.8, hunt: 3.6, rush: 3.9, drift: 0.6,  backoff: 2 },  // all keys: very sensitive, just under your run
];
const phase = () => PHASES[state.got === 0 ? 0 : state.got < keys.length ? 1 : 2];

// debug menu settings (Esc), kept in this browser
const DBG = { cute: false, scare: true, lamp: false, lit: false, turn: false, sens: 5, look: 'classic' };
try { Object.assign(DBG, JSON.parse(localStorage.getItem('decibel-debug') || '{}')); } catch (_) {}
// sensitivity 1-10: how loud you have to be before the lamp pings and the monster hears (higher = quieter sounds count)
function applySens() {
  TUNE.TALK = 6 + (10 - DBG.sens) * 3;
  TUNE.SHOUT = TUNE.TALK + 18;
}
applySens();
const POOL = DBG.look === 'pool';   // pool look (pool.js); switching reloads the page
const saveDbg = () => { try { localStorage.setItem('decibel-debug', JSON.stringify(DBG)); } catch (_) {} };

const isWall = (gx, gz) => gx < 0 || gz < 0 || gx >= W || gz >= H || MAP[gz][gx] === '#';
const isCubby = (gx, gz) => !isWall(gx, gz) && MAP[gz][gx] === 'c';
const cellCenter = (gx, gz) => new THREE.Vector3((gx + 0.5) * CELL, 0, (gz + 0.5) * CELL);
const cellOf = v => [Math.floor(v.x / CELL), Math.floor(v.z / CELL)];
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function bfs(sx, sz, walkable) {
  const d = new Int16Array(W * H).fill(-1);
  if (!walkable(sx, sz)) return d;
  const q = [sx, sz]; d[sz * W + sx] = 0;
  for (let i = 0; i < q.length; i += 2) {
    const x = q[i], z = q[i + 1];
    for (const [dx, dz] of N4) {
      const nx = x + dx, nz = z + dz;
      if (walkable(nx, nz) && d[nz * W + nx] < 0) { d[nz * W + nx] = d[z * W + x] + 1; q.push(nx, nz); }
    }
  }
  return d;
}
const anyFloor = (x, z) => !isWall(x, z);
const monsterFloor = (x, z) => !isWall(x, z) && !isCubby(x, z);   // it never goes into a dead end

// ---------- renderer ----------
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
const RENDER_SCALE = 0.5; // chunky, low-res look without dithering
renderer.setPixelRatio(RENDER_SCALE);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020203);
scene.fog = new THREE.Fog(0x020203, 1.3, 7.6);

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

// faint blue outlines on the wall edges, lit up by your own sound so you can get your bearings
const outline = (() => {
  const pts = [], e = 0.012, h0 = 0.01, h1 = WALL_H - 0.01;
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
    if (MAP[z][x] !== '#') continue;
    for (const [dx, dz] of N4) {
      if (isWall(x + dx, z + dz)) continue;
      // the face of this wall block that looks onto open floor
      const cx = (x + 0.5 + dx * 0.5) * CELL + dx * e, cz = (z + 0.5 + dz * 0.5) * CELL + dz * e;
      const ax = dz * CELL / 2, az = -dx * CELL / 2;   // half-width along the face
      const a = [cx - ax, cz - az], b = [cx + ax, cz + az];
      pts.push(a[0], h0, a[1], b[0], h0, b[1],  a[0], h1, a[1], b[0], h1, b[1],
               a[0], h0, a[1], a[0], h1, a[1],  b[0], h0, b[1], b[0], h1, b[1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const m = new THREE.LineBasicMaterial({ color: 0x5aa8ff, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const l = new THREE.LineSegments(g, m);
  scene.add(l);
  return { mat: m, glow: 0 };
})();
function updateOutline(dt, lvl) {
  const talk = TUNE.TALK;
  if (lvl >= talk) outline.glow = Math.max(outline.glow, lvl >= TUNE.SHOUT ? 1 : 0.6);
  else outline.glow = Math.max(0, outline.glow - dt / 1.5);       // fades over 1.5 s, like the lamp trail
  outline.mat.opacity = 0.22 * outline.glow;
  outline.mat.visible = outline.glow > 0.01;
}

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
const exitMat = new THREE.MeshStandardMaterial({ color: 0x1a0503, emissive: 0x7a120c, emissiveIntensity: 0.4 });
const startCell = LEVEL.start, exitCell = LEVEL.exit;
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
    mesh.add(new THREE.PointLight(0xffb030, 0.9, 3.2, 2));
    scene.add(mesh);
    keys.push({ mesh, got: false });
  }
}

// cubby lamps: a small warm wall light at the back of every cubby, so a hiding spot reads as one
const cubbyLamps = [];
{
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,200,130,0.9)'); r.addColorStop(0.3, 'rgba(255,160,70,0.35)'); r.addColorStop(1, 'rgba(255,140,50,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const haloMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffc070, fog: false });   // seen from far down a corridor
  const capMat = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.6, metalness: 0.4 });
  const bulbGeo = new THREE.SphereGeometry(0.055, 10, 8);
  const capGeo = new THREE.CylinderGeometry(0.03, 0.09, 0.07, 10, 1, true);
  for (const cb of LEVEL.cubbies) {
    const dx = cb.x - cb.mouth[0], dz = cb.y - cb.mouth[1];
    const p = cellCenter(cb.x, cb.y);
    const at = new THREE.Vector3(p.x + dx * (CELL / 2 - 0.13), 1.95, p.z + dz * (CELL / 2 - 0.13));
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.copy(at);
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.set(at.x, at.y + 0.06, at.z);
    const halo = new THREE.Sprite(haloMat);
    halo.scale.set(0.7, 0.7, 1);
    halo.position.copy(at);
    scene.add(bulb, cap, halo);
    // a second lamp outside, on the corridor wall beside the opening, so it shows from down the corridor
    const px = -dz, pz = dx;  // along the corridor
    const out = new THREE.Vector3(p.x - dx * (CELL / 2 + 0.07) + px * (CELL / 2 + 0.18), 2.05, p.z - dz * (CELL / 2 + 0.07) + pz * (CELL / 2 + 0.18));
    const b2 = new THREE.Mesh(bulbGeo, bulbMat); b2.position.copy(out);
    const c2 = new THREE.Mesh(capGeo, capMat); c2.position.set(out.x, out.y + 0.06, out.z);
    const h2 = new THREE.Sprite(haloMat); h2.scale.set(1.1, 1.1, 1); h2.position.copy(out);
    scene.add(b2, c2, h2);
    cubbyLamps.push({ at, lightAt: new THREE.Vector3(p.x + dx * 0.1, 1.8, p.z + dz * 0.1) });
  }
}
// key rooms: a cold fluorescent-white lamp over the key and one beside each doorway, visible from far off
// (a different colour from the cubbies' amber, so "key here" and "hide here" don't get mixed up)
{
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(225,255,240,0.95)'); r.addColorStop(0.3, 'rgba(170,240,215,0.35)'); r.addColorStop(1, 'rgba(140,220,200,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const haloMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const tubeMat = new THREE.MeshBasicMaterial({ color: 0xe6fff2, fog: false });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.6, metalness: 0.4 });
  const sconce = (at) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), tubeMat); b.position.copy(at);
    const cp = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.1, 0.08, 10, 1, true), capMat); cp.position.set(at.x, at.y + 0.07, at.z);
    const h = new THREE.Sprite(haloMat); h.scale.set(1.2, 1.2, 1); h.position.copy(at);
    scene.add(b, cp, h);
  };
  for (const rm of LEVEL.rooms) {
    // hanging tube light over the key
    const ctr = cellCenter(rm.x + 2, rm.y + 2);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 8), tubeMat);
    tube.rotation.z = Math.PI / 2; tube.position.set(ctr.x, 2.25, ctr.z);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 4), capMat);
    cord.position.set(ctr.x, 2.45, ctr.z);
    const h = new THREE.Sprite(haloMat); h.scale.set(2.2, 2.2, 1); h.position.set(ctr.x, 2.25, ctr.z);
    const light = new THREE.PointLight(0xcfffe8, 40, 12, 0.7); light.position.set(ctr.x, 2.1, ctr.z);
    scene.add(tube, cord, h, light);
    // a lamp outside each doorway, on the corridor wall beside it
    const ring = [];
    for (let i = 0; i < 5; i++) {
      ring.push([rm.x + i, rm.y - 1, 0, -1], [rm.x + i, rm.y + 5, 0, 1], [rm.x - 1, rm.y + i, -1, 0], [rm.x + 5, rm.y + i, 1, 0]);
    }
    for (const [x, z, ox, oz] of ring) {
      if (isWall(x, z)) continue;
      const d = cellCenter(x, z), px = -oz, pz = ox;
      sconce(new THREE.Vector3(d.x + ox * (CELL / 2 + 0.07) + px * (CELL / 2 + 0.18), 2.05, d.z + oz * (CELL / 2 + 0.07) + pz * (CELL / 2 + 0.18)));
    }
  }
}

// real light only for the few cubbies nearest the pilot (lots of lights would slow the game down)
const lampLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffa54a, 0, 5, 1.6); scene.add(l); return l; });
let lampLightT = 0;
function updateCubbyLights(dt, time) {
  lampLightT -= dt;
  if (lampLightT <= 0) {
    lampLightT = 0.25;
    const near = cubbyLamps.map(c => [c, c.at.distanceToSquared(state.pos)]).sort((a, b) => a[1] - b[1]).slice(0, lampLights.length);
    near.forEach(([c], i) => lampLights[i].position.copy(c.lightAt));
  }
  const flick = 0.92 + Math.sin(time * 23) * 0.04 + Math.sin(time * 7.3) * 0.04;
  lampLights.forEach(l => { l.intensity = 1.8 * flick; });
}

// ---------- lights ----------
const ambient = new THREE.AmbientLight(0xfff4e0, 0.03);
scene.add(ambient);
const TORCH = 8.5;
const torch = new THREE.SpotLight(0xfff1d6, TORCH, 6.6, Math.PI / 5, 0.55, 1.6);
camera.add(torch);
camera.add(torch.target);
torch.target.position.set(0, -0.06, -1);
const near = new THREE.PointLight(0xfff1d6, 0.55, 2.0, 2);
camera.add(near);
scene.add(camera);

// pool look: swaps materials and adds panels, water and the camcorder finish (classic look is untouched)
const poolMod = POOL ? await import('./pool.js') : null;
const pool = POOL ? poolMod.setupPool({ scene, renderer, camera, MAP, W, H, CELL, WALL_H, walls, floor, ceil, isWall }) : null;
const FOGB = POOL ? poolMod.POOL_FOG : { near: 1.3, far: 7.6, roomNear: 4, roomFar: 18 };

// ---------- the monster: tall, thin, no face. It is blind and only hears. ----------
// faintly self-lit and outside the fog, so it shows up nearby even in the dark; the glow fades with distance (see glowMonster)
const skin = new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 0.78, metalness: 0.0, emissive: 0xc4bcae, emissiveIntensity: 0, fog: false });
function limb(len, r0, r1) {
  const g = new THREE.CylinderGeometry(r0, r1, len, 7);
  g.translate(0, -len / 2, 0);         // pivot at the top
  return new THREE.Mesh(g, skin);
}
const monster = new THREE.Group();
const upLimb = (len, r0, r1) => { const g = new THREE.CylinderGeometry(r1, r0, len, 7); g.translate(0, len / 2, 0); return new THREE.Mesh(g, skin); };
const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.11, 0.85, 8), skin);
torso.position.y = 1.5;
const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), skin);
pelvis.position.y = 1.07; pelvis.scale.set(1.1, 0.7, 0.8);
const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.46, 4, 8), skin);
shoulders.rotation.z = Math.PI / 2; shoulders.position.y = 1.9;
const neck = upLimb(0.2, 0.05, 0.035); neck.position.set(0, 1.92, 0); neck.rotation.x = 0.45;
const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), skin);
head.scale.set(0.82, 1.3, 1.0);
head.position.set(0, 0.32, 0.03);
neck.add(head);
// pale glowing eyes, unlit and unfogged so they show in the dark before the body does
const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffe6d0, fog: false });
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,235,215,1)'); r.addColorStop(0.25, 'rgba(255,200,170,0.5)'); r.addColorStop(1, 'rgba(255,160,120,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const glowMat = new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true });
for (const sx of [-0.07, 0.07]) {
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), eyeMat);
  eye.position.set(sx, 0.02, 0.13);
  const glow = new THREE.Sprite(glowMat);
  glow.scale.set(0.34, 0.34, 1);
  glow.position.z = 0.02;
  eye.add(glow);
  head.add(eye);
}
const armL = limb(1.28, 0.05, 0.028), armR = limb(1.28, 0.05, 0.028);
armL.position.set(-0.33, 1.9, 0); armR.position.set(0.33, 1.9, 0);
const legL = limb(1.07, 0.07, 0.035), legR = limb(1.07, 0.07, 0.035);
legL.position.set(-0.09, 1.07, 0); legR.position.set(0.09, 1.07, 0);
monster.add(torso, pelvis, shoulders, neck, armL, armR, legL, legR);
scene.add(monster);

const mon = {
  c: [0, 0], n: null, prev: null, t: 0, mode: 'wander', target: null,
  pause: 0, linger: 0, rush: false, yaw: 0, gait: 0, look: 0, stepAt: 0,
  pos: new THREE.Vector3(),
};
// a corridor cell a given walk away from a cell
function spawnNear(from, steps) {
  const d = bfs(from[0], from[1], monsterFloor);
  let best = null, bestGap = 1e9;
  for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
    if (MAP[z][x] !== '.' || d[z * W + x] < 0) continue;
    const gap = Math.abs(d[z * W + x] - steps) * 100 - Math.hypot(x - from[0], z - from[1]);  // prefer far as the crow flies
    if (gap < bestGap) { bestGap = gap; best = [x, z]; }
  }
  return best || [W - 2, 1];
}
const MSTART = spawnNear(startCell, TUNE.SPAWN_STEPS);

// it never knows exactly where you are, but it drifts toward a rough guess, refreshed every few seconds
let guess = null, guessDist = null, guessT = 0;
function setGuess(cell) {
  guess = cell;
  guessDist = bfs(cell[0], cell[1], monsterFloor);
}
function roughGuess() {
  const [px, pz] = cellOf(state.pos), R = TUNE.GUESS_SPREAD;
  for (let tries = 0; tries < 40; tries++) {
    const x = px + Math.round((Math.random() * 2 - 1) * R), z = pz + Math.round((Math.random() * 2 - 1) * R);
    if (monsterFloor(x, z)) return [x, z];
  }
  return soundCell();
}
function updateGuess(dt) {
  guessT -= dt;
  const there = guess && mon.c[0] === guess[0] && mon.c[1] === guess[1];
  if (guessT <= 0 || there) { guessT = TUNE.GUESS_EVERY * (0.7 + Math.random() * 0.6); setGuess(roughGuess()); }
}

function resetMonster(at = MSTART) {
  guess = null; guessT = 3;
  Object.assign(mon, { c: [...at], n: null, prev: null, t: 0, mode: 'wander', target: null, pause: 3, linger: 0, rush: false });
  mon.pos.copy(cellCenter(...at));
  neck.rotation.set(0.45, 0, 0);
}

function chooseNext() {
  const [x, z] = mon.c;
  if (mon.mode === 'hunt') {
    const d = bfs(mon.target[0], mon.target[1], monsterFloor);
    let best = d[z * W + x], out = null;
    for (const [dx, dz] of N4) {
      const v = d[(z + dz) * W + x + dx];
      if (monsterFloor(x + dx, z + dz) && v >= 0 && (best < 0 || v < best)) { best = v; out = [x + dx, z + dz]; }
    }
    return out;
  }
  const opts = N4.map(([dx, dz]) => [x + dx, z + dz]).filter(([a, b]) => monsterFloor(a, b));
  const fwd = opts.filter(([a, b]) => !(mon.prev && a === mon.prev[0] && b === mon.prev[1]));
  const pool = fwd.length ? fwd : opts;
  // quiet and close: back off. Quiet and too far: come back toward you.
  const pd = state.pd, here = pd ? pd[z * W + x] : -1;
  if (pd && here >= 0) {
    const away = pool.filter(([a, b]) => pd[b * W + a] > here), toward = opts.filter(([a, b]) => pd[b * W + a] >= 0 && pd[b * W + a] < here);
    if (here <= phase().backoff && away.length) return away[Math.floor(Math.random() * away.length)];
    if (here >= TUNE.LEASH && toward.length && Math.random() < 0.85) return toward[Math.floor(Math.random() * toward.length)];
  }
  if (guess && guessDist && Math.random() < phase().drift) {
    const closer = pool.filter(([a, b]) => guessDist[b * W + a] >= 0 && guessDist[b * W + a] < guessDist[z * W + x]);
    if (closer.length) return closer[Math.floor(Math.random() * closer.length)];
  }
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}

function arrive() {
  if (mon.mode === 'hunt' && mon.c[0] === mon.target[0] && mon.c[1] === mon.target[1]) {
    mon.mode = 'search'; mon.linger = 2.5; mon.target = null; return false;
  }
  if (mon.mode === 'wander' && Math.random() < 0.1) { mon.pause = 0.8 + Math.random() * 1.6; return false; }
  return true;
}

// where it goes when it hears you: your cell, or the mouth of the cubby you are in
function soundCell() {
  const [x, z] = cellOf(state.pos);
  if (!isCubby(x, z)) return [x, z];
  for (const [dx, dz] of N4) if (monsterFloor(x + dx, z + dz)) return [x + dx, z + dz];
  return [x, z];
}

let lastHeard = 0;
function hear(level, time) {
  if (time - lastHeard < 0.3) return;
  if (level < TUNE.TALK + phase().deaf) return;
  // it hears every sound loud enough to ping the lamp, from anywhere. Only staying under that loses it.
  const shout = level >= TUNE.SHOUT;
  lastHeard = time;
  // noise from inside a cubby while it stands at the mouth: it reaches in
  const [px, pz] = cellOf(state.pos), mouth = soundCell();
  if (isCubby(px, pz) && mon.c[0] === mouth[0] && mon.c[1] === mouth[1] && !mon.n) {
    caught(); return;
  }
  mon.target = mouth;
  mon.mode = 'hunt';
  mon.rush = shout;
  mon.pause = 0;
}

function stepMonster(dt, time) {
  const moving = mon.pause <= 0 && mon.mode !== 'search';
  if (mon.pause > 0) mon.pause -= dt;
  if (mon.mode === 'search') { mon.linger -= dt; if (mon.linger <= 0) mon.mode = 'wander'; }

  if (moving) {
    if (!mon.n) mon.n = chooseNext();
    const P = phase(), speed = mon.mode === 'hunt' ? (mon.rush ? P.rush : P.hunt) : P.wander;
    if (mon.n) {
      mon.t += speed * dt / CELL;
      while (mon.t >= 1 && mon.n) {
        mon.t -= 1;
        mon.prev = mon.c; mon.c = mon.n; mon.n = null;
        if (arrive()) mon.n = chooseNext();
        if (!mon.n) mon.t = 0;
      }
    }
    mon.gait += dt * speed * 2.6;
    if (time > mon.stepAt) { footstep(mon.mode === 'hunt' ? 0.9 : 0.5); mon.stepAt = time + CELL / speed / 2; }
  }

  const a = cellCenter(...mon.c);
  const b = mon.n ? cellCenter(...mon.n) : a;
  mon.pos.lerpVectors(a, b, mon.t);
  if (mon.n) {
    const want = Math.atan2(b.x - a.x, b.z - a.z);
    let d = want - mon.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    mon.yaw += d * Math.min(1, dt * 6);
  }

  // body: slow uneven gait; when still, the head turns, listening
  const sw = moving && mon.n ? Math.sin(mon.gait) : 0;
  legL.rotation.x = sw * 0.45; legR.rotation.x = -sw * 0.45;
  armL.rotation.x = -sw * 0.25; armR.rotation.x = sw * 0.25;
  armL.rotation.z = -0.13; armR.rotation.z = 0.13;
  mon.look += dt * (moving ? 0 : 1.3);
  neck.rotation.y = moving ? neck.rotation.y * 0.9 : Math.sin(mon.look) * 0.9;
  neck.rotation.z = moving ? 0 : Math.sin(mon.look * 0.7) * 0.35;
  monster.position.set(mon.pos.x, Math.abs(sw) * 0.04, mon.pos.z);
  monster.rotation.y = mon.yaw;
  glowMonster();
}

const SKIN = new THREE.Color(0x9a948a);
function glowMonster() {
  const d = Math.hypot(mon.pos.x - state.pos.x, mon.pos.z - state.pos.z);
  const near = Math.max(0, Math.min(1, (16 - d) / 10));     // full within 6 m, gone by 16 m
  skin.emissiveIntensity = 0.42 * near;
  skin.color.copy(SKIN).multiplyScalar(Math.max(0.02, near));   // no fog on it, so fade it out by hand at a distance
}

// ---------- audio: microphone in, heartbeat and footsteps out ----------
const audio = { ctx: null, master: null, an: null, buf: null, floor: 0, cal: [], calStart: 0, mic: 'off', level: 0, nextBeat: 0 };

async function initAudio() {
  if (audio.ctx) { audio.ctx.resume(); return; }
  const ctx = audio.ctx = new AudioContext();
  audio.master = ctx.createGain();
  audio.master.connect(ctx.destination);
  audio.panner = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'exponential', refDistance: 2, rolloffFactor: 1.6, maxDistance: 40 });
  audio.panner.connect(audio.master);
  const len = Math.floor(ctx.sampleRate * 0.2);
  audio.noise = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = audio.noise.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  try {
    // echo cancellation keeps the game's own heartbeat out of the mic
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
    const src = ctx.createMediaStreamSource(stream);
    audio.an = ctx.createAnalyser();
    audio.an.fftSize = 1024;
    audio.buf = new Float32Array(audio.an.fftSize);
    src.connect(audio.an);
    audio.mic = 'cal'; audio.cal = []; audio.calStart = performance.now();
  } catch (e) {
    audio.mic = 'none';
  }
}

function readMic(dt) {
  let lvl = 0;
  if (audio.an) {
    audio.an.getFloatTimeDomainData(audio.buf);
    let sum = 0;
    for (const v of audio.buf) sum += v * v;
    const db = 20 * Math.log10(Math.sqrt(sum / audio.buf.length) + 1e-7);
    if (audio.mic === 'cal') {
      audio.cal.push(db);
      if (performance.now() - audio.calStart > 1500) {
        audio.cal.sort((a, b) => a - b);
        audio.floor = audio.cal[Math.floor(audio.cal.length / 2)];
        audio.mic = 'on';
      }
    } else {
      const raw = db - audio.floor;
      if (raw < 0) audio.floor += raw * Math.min(1, dt * 0.3); // room got quieter: follow it down
      lvl = Math.max(0, raw);
    }
  }
  if (down.has('KeyT')) lvl = Math.max(lvl, TUNE.TALK + 4);   // keyboard stand-ins for testing without a mic
  if (down.has('KeyY')) lvl = Math.max(lvl, TUNE.SHOUT + 4);
  audio.level = lvl > audio.level ? lvl : audio.level + (lvl - audio.level) * Math.min(1, dt / 0.25);
  return lvl;
}

// cat mode: a meow-ish sweep through a vowel filter
function meow(t, vol, len, base, dest) {
  const ctx = audio.ctx;
  const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(base, t);
  o.frequency.linearRampToValueAtTime(base * 1.45, t + len * 0.35);
  o.frequency.linearRampToValueAtTime(base * 1.05, t + len);
  f.type = 'bandpass'; f.Q.value = 3;
  f.frequency.setValueAtTime(800, t);
  f.frequency.linearRampToValueAtTime(1700, t + len * 0.35);
  f.frequency.linearRampToValueAtTime(1000, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.04);
  g.gain.setValueAtTime(vol, t + len * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(f).connect(g).connect(dest || audio.master);
  o.start(t); o.stop(t + len + 0.05);
}
function boop(t, f, vol) {
  const ctx = audio.ctx;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.08);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol * 0.5, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  o.connect(g).connect(audio.master);
  o.start(t); o.stop(t + 0.15);
}

// cat heartbeat: a little purr pulse
function purr(t, vol) {
  const ctx = audio.ctx;
  const o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = 'sawtooth'; o.frequency.value = 120;
  lfo.frequency.value = 26; lg.gain.value = 0.5;          // the rattle
  f.type = 'lowpass'; f.frequency.value = 700;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.04);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
  const am = ctx.createGain(); am.gain.value = 0.5;
  lfo.connect(lg).connect(am.gain);
  o.connect(f).connect(am).connect(g).connect(audio.master);
  o.start(t); lfo.start(t); o.stop(t + 0.3); lfo.stop(t + 0.3);
}

function thump(t, f, vol) {
  if (DBG.cute) { purr(t, vol * 1.4); return; }
  const ctx = audio.ctx;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.14);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
  o.connect(g).connect(audio.master);
  o.start(t); o.stop(t + 0.3);
}

function heartbeat(dread) {
  const ctx = audio.ctx;
  if (!ctx) return;
  // always beating: a slow quiet pulse that speeds up and gets louder as it gets close
  // calm 52 bpm when it's far, about 75 when it's nearby, racing up close
  const bpm = 52 + 28 * dread + 75 * dread ** 3, vol = 0.035 + 0.11 * dread + 0.45 * dread ** 3;
  if (audio.nextBeat < ctx.currentTime - 0.1) audio.nextBeat = ctx.currentTime + 0.05;
  if (ctx.currentTime > audio.nextBeat - 0.05) {
    const t = audio.nextBeat;
    thump(t, 62, vol);
    thump(t + Math.min(0.22, 0.32 * 60 / bpm), 52, vol * 0.7);
    audio.nextBeat = t + 60 / bpm;
  }
}

let stepPhase = 0;
// a foot going into ankle-deep water: a bright slosh and a low plop
function splash(ctx, run) {
  const t = ctx.currentTime;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = audio.noise;
  s.playbackRate.value = 0.9 + Math.random() * 0.3;
  f.type = 'bandpass'; f.frequency.value = 1600 + Math.random() * 900; f.Q.value = 0.9;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(run ? 0.42 : 0.26, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, t + (run ? 0.32 : 0.26));
  s.connect(f).connect(g).connect(audio.master); s.start(t); s.stop(t + 0.4);
  const o = ctx.createOscillator(), og = ctx.createGain();
  o.frequency.setValueAtTime(190 + Math.random() * 40, t + 0.03); o.frequency.exponentialRampToValueAtTime(80, t + 0.14);
  og.gain.setValueAtTime(0, t + 0.03); og.gain.linearRampToValueAtTime(run ? 0.16 : 0.1, t + 0.045); og.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
  o.connect(og).connect(audio.master); o.start(t + 0.03); o.stop(t + 0.2);
}
function playerStep(run) {
  const ctx = audio.ctx;
  if (!ctx) return;
  stepPhase ^= 1;
  if (DBG.cute && POOL) { meow(ctx.currentTime, run ? 0.16 : 0.09, 0.07, (run ? 1500 : 1350) + stepPhase * 120); return; }   // quick chirpy mrrps
  if (DBG.cute) { meow(ctx.currentTime, run ? 0.18 : 0.1, 0.11, (run ? 1100 : 950) + stepPhase * 90); return; }   // tiny high mews
  if (POOL) { splash(ctx, run); return; }
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = audio.noise;
  s.playbackRate.value = (run ? 1.25 : 1.05) + stepPhase * 0.08 + Math.random() * 0.06;
  f.type = 'lowpass'; f.frequency.value = run ? 1300 : 900;
  g.gain.value = run ? 0.32 : 0.18;
  s.connect(f).connect(g).connect(audio.master);
  s.start();
}

function footstep(vol) {
  const ctx = audio.ctx;
  if (!ctx) return;
  if (DBG.cute) { meow(ctx.currentTime, vol * 0.5, 0.2, 700 + Math.random() * 150, audio.panner); return; }
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = audio.noise;
  s.playbackRate.value = 0.6 + Math.random() * 0.2;
  f.type = 'lowpass'; f.frequency.value = 260;
  g.gain.value = vol;
  s.connect(f).connect(g).connect(audio.panner);
  s.start();
}

function clunk() {
  const ctx = audio.ctx;
  if (!ctx) return;
  if (DBG.cute) { meow(ctx.currentTime, 0.7, 0.8, 330); return; }   // a long low mrrrow
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = audio.noise; s.playbackRate.value = 0.35;
  f.type = 'lowpass'; f.frequency.value = 220;
  g.gain.value = 1.4;
  s.connect(f).connect(g).connect(audio.master);
  s.start();
}

function sting() {
  const ctx = audio.ctx;
  if (!ctx) return;
  if (DBG.cute) { meow(ctx.currentTime, 0.8, 0.9, 420); return; }
  // low growl under the noise burst
  const o = ctx.createOscillator(), og = ctx.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(90, ctx.currentTime);
  o.frequency.exponentialRampToValueAtTime(38, ctx.currentTime + 1.0);
  og.gain.setValueAtTime(0.7, ctx.currentTime);
  og.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.1);
  o.connect(og).connect(audio.master);
  o.start(); o.stop(ctx.currentTime + 1.2);
  const s = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = audio.noise; s.playbackRate.value = 0.25;
  g.gain.value = 1.2;
  s.connect(g).connect(audio.master);
  s.start();
}

function placeListener() {
  const ctx = audio.ctx;
  if (!ctx) return;
  const L = ctx.listener, f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const t = ctx.currentTime;
  if (L.positionX) {
    L.positionX.setValueAtTime(camera.position.x, t); L.positionY.setValueAtTime(camera.position.y, t); L.positionZ.setValueAtTime(camera.position.z, t);
    L.forwardX.setValueAtTime(f.x, t); L.forwardY.setValueAtTime(f.y, t); L.forwardZ.setValueAtTime(f.z, t);
    L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t);
  } else {
    L.setPosition(camera.position.x, camera.position.y, camera.position.z);
    L.setOrientation(f.x, f.y, f.z, 0, 1, 0);
  }
  audio.panner.positionX.setValueAtTime(mon.pos.x, t);
  audio.panner.positionY.setValueAtTime(1.0, t);
  audio.panner.positionZ.setValueAtTime(mon.pos.z, t);
}

// ---------- state ----------
const state = {
  playing: false, yaw: 0, pitch: 0, pos: new THREE.Vector3(), bob: 0,
  t0: 0, got: 0, over: false, dread: 0, distT: 0, path: 99, scare: 0, caught: false, bq: 0, grace: 0, check: null, lights: 0,
};

function reset() {
  const p = cellCenter(...startCell);
  state.pos.set(p.x, 0, p.z);
  state.yaw = isWall(startCell[0] + 1, startCell[1]) ? Math.PI : -Math.PI / 2;  // face the open corridor
  state.pitch = 0;
  state.got = 0;
  state.over = false;
  state.dread = 0;
  state.scare = 0;
  state.caught = false; state.bq = 0; state.grace = 0; state.lights = 0;
  state.check = [...startCell];
  if (typeof ambient !== 'undefined') ambient.intensity = 0.03;
  lampReset();
  state.t0 = performance.now();
  placeKeys();
  resetMonster();
  exitMat.emissiveIntensity = 0.4;
  updateHud();
}

// ---------- input ----------
const down = new Set();
addEventListener('keydown', e => {
  down.add(e.code);
  if (e.code === 'KeyM') { mapCanvas.classList.toggle('on'); mapBox.checked = mapCanvas.classList.contains('on'); }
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
  initAudio();
  startEl.hidden = true;
  endEl.hidden = true;
  menuEl.hidden = true;
  if (!state.playing && (state.over || state.t0 === 0)) reset();
  state.playing = true;
  try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch (_) {}
}
startEl.addEventListener('click', begin);
endEl.addEventListener('click', () => { state.over = false; state.t0 = 0; begin(); });
addEventListener('keydown', e => {
  if (e.code === 'Enter' && (!startEl.hidden || !endEl.hidden)) {
    if (!endEl.hidden) { state.over = false; state.t0 = 0; }
    begin();
  }
});
// Esc: pause and open the debug menu
const menuEl = document.getElementById('menu');
let pausedAt = 0;
function pause() {
  if (!state.playing || state.over) return;
  state.playing = false;
  menuEl.hidden = false;
  pausedAt = performance.now();
}
function resume() {
  menuEl.hidden = true;
  state.playing = true;
  try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch (_) {}
}
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas) pause();
});
addEventListener('keydown', e => {
  // the same Esc press that releases the mouse must not also close the menu again
  if (e.code === 'Escape') { if (!menuEl.hidden) { if (performance.now() - pausedAt > 300) resume(); } else pause(); }
  if (e.code === 'Enter' && !menuEl.hidden) resume();
});
canvas.addEventListener('click', () => {
  if (state.playing && document.pointerLockElement !== canvas) {
    try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch (_) {}
  }
});
for (const k of ['cute', 'scare', 'lamp', 'lit', 'turn']) {
  const el = document.getElementById('dbg-' + k);
  el.checked = DBG[k];
  el.onchange = () => { DBG[k] = el.checked; saveDbg(); applyDbg(); };
}
{ const el = document.getElementById('dbg-pool');
  el.checked = POOL;
  el.onchange = () => { DBG.look = el.checked ? 'pool' : 'classic'; saveDbg(); location.reload(); }; }
const sensEl = document.getElementById('dbg-sens'), sensOut = document.getElementById('dbg-sens-v');
sensEl.value = DBG.sens; sensOut.textContent = DBG.sens;
sensEl.oninput = () => { DBG.sens = +sensEl.value; sensOut.textContent = DBG.sens; applySens(); saveDbg(); };
const mapBox = document.getElementById('dbg-map');
mapBox.onchange = () => mapCanvas.classList.toggle('on', mapBox.checked);
document.getElementById('dbg-resume').onclick = resume;
document.getElementById('dbg-restart').onclick = () => { reset(); resume(); };
// skip ahead: start over, then pick up the first n keys as if you'd walked to them (you stand at the last one)
function skipTo(n) {
  reset();
  for (let i = 0; i < n; i++) {
    const k = keys[i];
    k.got = true;
    scene.remove(k.mesh);
    state.got++;
    state.check = cellOf(k.mesh.position);
  }
  if (n) {
    const p = cellCenter(...state.check);
    state.pos.set(p.x, 0, p.z);
    resetMonster(spawnNear(state.check, TUNE.RESPAWN_STEPS));
  }
  if (state.got === keys.length) { exitMat.emissiveIntensity = 2.2; clunk(); }
  updateHud();
  resume();
}
for (const n of [1, 2, 3]) document.getElementById('dbg-skip' + n).onclick = () => skipTo(n);
document.getElementById('dbg-test').onclick = () => {
  initAudio();
  const t = audio.ctx.currentTime + 0.1;
  for (let i = 0; i < 3; i++) { thump(t + i * 0.5, 62, 0.6); thump(t + i * 0.5 + 0.2, 52, 0.4); }
  setTimeout(() => footstep(0.9), 1700);
  setTimeout(() => footstep(0.9), 2100);
  setTimeout(sting, 2700);
};
function applyDbg() {
  lampEl.classList.toggle('on', DBG.lamp);
}

// caught: jumpscare (if on) with BE QUIET, then back to the last key you picked up (or the start)
const bqEl = document.getElementById('bequiet');
function caught() {
  if (state.caught || state.over || state.grace > 0) return;
  state.caught = true;
  state.playing = false;
  sting();
  bqEl.hidden = false;
  if (DBG.scare) state.scare = 1.15; else state.bq = 1.3;
}
function respawn() {
  const p = cellCenter(...state.check);
  state.pos.set(p.x, 0, p.z);
  resetMonster(spawnNear(state.check, TUNE.RESPAWN_STEPS));
  state.caught = false; state.scare = 0; state.bq = 0; state.grace = 2.5;
  state.dread = 0; lampReset();
  state.playing = true;
  setTimeout(() => { bqEl.hidden = true; }, 700);
}
function jumpscare(dt) {
  state.scare -= dt;
  const k = Math.max(0, state.scare / 1.15);            // 1 -> 0
  const d = 0.32 + 1.6 * Math.pow(Math.max(0, k - 0.75) * 4, 2);  // lunges in over the first 0.3 s, then stays in your face
  const f = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
  monster.position.set(state.pos.x + f.x * d, EYE - 2.2, state.pos.z + f.z * d);
  monster.rotation.y = state.yaw;
  neck.rotation.set(0.25, 0, Math.sin(state.scare * 40) * 0.08);
  const shake = 0.05 * k;
  camera.position.set(state.pos.x + (Math.random() - 0.5) * shake, EYE + (Math.random() - 0.5) * shake, state.pos.z);
  camera.rotation.set(0.05 + (Math.random() - 0.5) * shake, state.yaw, (Math.random() - 0.5) * shake);
  darkEl.style.opacity = '0';
  torch.intensity = TORCH * (Math.random() < 0.3 ? 0.2 : 1.2);
  near.intensity = 0.8;
  if (state.scare <= 0) respawn();
}

function finish(title) {
  state.over = true;
  state.playing = false;
  document.exitPointerLock?.();
  document.getElementById('end-title').textContent = title;
  endEl.hidden = false;
}

// ---------- movement + collision ----------
function blocked(x, z) {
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

  if (f !== 0 || s !== 0) {
    const len = Math.hypot(f, s);
    f /= len; s /= len;
    const speed = (down.has('ShiftLeft') || down.has('ShiftRight')) ? RUN : WALK;
    const sin = Math.sin(state.yaw), cos = Math.cos(state.yaw);
    const dx = (-sin * f + cos * s) * speed * dt;
    const dz = (-cos * f - sin * s) * speed * dt;
    if (!blocked(state.pos.x + dx, state.pos.z)) state.pos.x += dx;
    if (!blocked(state.pos.x, state.pos.z + dz)) state.pos.z += dz;
    state.bob += dt * speed * 3.2;
    state.stride = (state.stride || 0) + Math.hypot(dx, dz);
    if (state.stride > (speed === RUN ? 1.05 : 0.8)) { state.stride = 0; playerStep(speed === RUN); }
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
    if (Math.hypot(k.mesh.position.x - state.pos.x, k.mesh.position.z - state.pos.z) < 0.7) {
      k.got = true;
      scene.remove(k.mesh);
      state.got++;
      state.check = cellOf(k.mesh.position);     // you come back here if it catches you
      if (state.got === keys.length) { exitMat.emissiveIntensity = 2.2; clunk(); }
      updateHud();
    }
  }
  const e = cellCenter(...exitCell);
  if (state.got === keys.length && Math.hypot(state.pos.x - e.x, state.pos.z - e.z) < 0.8) finish('ESCAPED');
}

// how close it is, by walking distance: heartbeat, darkness, torch
const darkEl = document.getElementById('dark');
function dread(dt) {
  state.distT -= dt;
  if (state.distT <= 0) {
    state.distT = 0.2;
    const [px, pz] = cellOf(state.pos);
    state.pd = bfs(px, pz, anyFloor);            // walking distance from you to every cell (the monster uses it too)
    const d = state.pd[mon.c[1] * W + mon.c[0]];
    state.path = d < 0 ? 99 : d;
  }
  const want = Math.max(0, Math.min(1, (TUNE.DREAD - state.path) / (TUNE.DREAD - 1)));
  state.dread += (want - state.dread) * Math.min(1, dt * 2);
  const k = state.dread;
  darkEl.style.opacity = (k * 0.9).toFixed(3);
  let flick = 1;
  if (k > 0.7 && Math.random() < (k - 0.7) * 0.5) flick = 0.25 + Math.random() * 0.5;
  torch.intensity = TORCH * (1 - 0.3 * k) * flick;
  near.intensity = 0.55 * (1 - 0.6 * k) * flick;
  heartbeat(k);
}

// ---------- lamp view: what the 16x16 panel would show (same rules as the lamp prototype) ----------
const lampEl = document.getElementById('lamp');
const lg = lampEl.getContext('2d');
const LN = 16, VIEW = 15, LCX = 7, LCY = 8, REACH = 11, TRAIL = 1.5, PING_SPEED = 14;
const LP = {
  path: [45, 0, 80],
  wall: [[0, 34, 56], [0, 100, 150], [70, 200, 255]], pilot: [255, 255, 255], nose: [80, 80, 80], mon: [255, 0, 0], monFaint: [50, 0, 0],
  key: [255, 180, 0], keyFaint: [60, 40, 0], exit: [255, 0, 255], exitFaint: [60, 0, 60], open: [0, 255, 60],
  ping: [0, 26, 30], gauge: [60, 60, 60], orange: [255, 80, 0], red: [255, 0, 0], darkRed: [120, 0, 0],
};
const lamp = { hit: new Float32Array(W * H), fade: new Float32Array(W * H), pings: [], last: -9, ghost: null };
function lampReset() { lamp.far = null; lamp.hit.fill(-99); lamp.fade.fill(TRAIL); lamp.pings = []; lamp.last = -9; lamp.ghost = null; }
lampReset();

function lampTick(dt, time, lvl) {
  const heard = lvl >= TUNE.TALK;
  if (heard && time - lamp.last > 1.2) {
    lamp.last = time;
    const [x, z] = cellOf(state.pos);
    const k = lvl >= TUNE.SHOUT ? 1.8 : 1;
    lamp.pings.push({ x, z, r: 0, k });
    lamp.far = { x: mon.c[0], z: mon.c[1], t: time, f: TRAIL * k };   // every ping also gives the monster's direction
  }
  if (!heard) lamp.last = -9;
  for (const P of lamp.pings) {
    const r0 = P.r; P.r += dt * PING_SPEED;
    for (let z = P.z - REACH; z <= P.z + REACH; z++) for (let x = P.x - REACH; x <= P.x + REACH; x++) {
      if (x < 0 || z < 0 || x >= W || z >= H) continue;
      const d = Math.hypot(x - P.x, z - P.z);
      if (d > REACH || !((d > r0 && d <= P.r) || (r0 === 0 && d === 0))) continue;
      lamp.hit[z * W + x] = time; lamp.fade[z * W + x] = TRAIL * P.k;
      if (x === mon.c[0] && z === mon.c[1]) lamp.ghost = { x, z, t: time, f: TRAIL * P.k };
    }
  }
  lamp.pings = lamp.pings.filter(P => P.r < REACH);
}

const LAMP_GLITCH = 7, LAMP_FLASH = 4.5, LAMP_RED = 2.5;   // cells, straight line
function drawLamp(time) {
  if (!DBG.lamp) return;
  const F = new Array(LN * LN).fill(null);
  const [pcx, pcz] = cellOf(state.pos);
  const stage = i => { if (DBG.lit) return 2; const a = time - lamp.hit[i], f = lamp.fade[i]; return a < 0.25 ? 3 : a < f * 0.3 ? 2 : a < f ? 1 : 0; };
  const at = (x, z) => { const px = x - pcx + LCX, py = z - pcz + LCY; return (px < 0 || px >= VIEW || py < 1 || py > VIEW) ? -1 : py * LN + px; };
  for (let py = 1; py <= VIEW; py++) for (let px = 0; px < VIEW; px++) {
    const x = pcx + px - LCX, z = pcz + py - LCY;
    if (x < 0 || z < 0 || x >= W || z >= H) continue;
    if (isWall(x, z)) { const s = stage(z * W + x); if (s) F[py * LN + px] = LP.wall[s - 1]; continue; }
    for (const P of lamp.pings) { const d = Math.hypot(x - P.x, z - P.z); if (d <= P.r && d > P.r - 1.1 && d <= REACH) F[py * LN + px] = LP.ping; }
  }
  // after the last key: the shortest way to the exit, in faint purple where a ping has lit it
  if (state.got === keys.length) {
    if (!lamp.toExit || time - lamp.toExitT > 0.3) {
      lamp.toExitT = time;
      const d = bfs(exitCell[0], exitCell[1], anyFloor), path = new Set();
      let [x, z] = [pcx, pcz];
      for (let i = 0; i < 400 && d[z * W + x] > 0; i++) {
        path.add(z * W + x);
        let nx = x, nz = z;
        for (const [ax, az] of N4) { const v = d[(z + az) * W + x + ax]; if (v >= 0 && v < d[nz * W + nx]) { nx = x + ax; nz = z + az; } }
        if (nx === x && nz === z) break;
        x = nx; z = nz;
      }
      lamp.toExit = path;
    }
    for (const i of lamp.toExit) {
      const j = at(i % W, Math.floor(i / W));
      if (j >= 0 && stage(i) && !(i % W === pcx && Math.floor(i / W) === pcz)) F[j] = LP.path;
    }
  }
  keys.forEach(k => {
    if (k.got) return;
    const kx = Math.floor(k.mesh.position.x / CELL), kz = Math.floor(k.mesh.position.z / CELL), j = at(kx, kz), s = stage(kz * W + kx);
    if (j >= 0 && s) F[j] = s >= 2 ? LP.key : LP.keyFaint;
  });
  { const j = at(...exitCell), s = stage(exitCell[1] * W + exitCell[0]);
    if (j >= 0 && s) F[j] = state.got === keys.length ? LP.open : s >= 2 ? LP.exit : LP.exitFaint; }
  // the monster itself is never drawn; the panel only feels it (red walls, right column)
  // off the panel: keys sit on the edge, in their direction
  const edge = (x, z) => {
    const dx = x - pcx, dz = z - pcz;
    if (at(x, z) >= 0) return -1;
    const t = Math.min(dx ? 7 / Math.abs(dx) : Infinity, dz ? 7 / Math.abs(dz) : Infinity);
    const px = Math.max(0, Math.min(14, LCX + Math.round(dx * t))), py = Math.max(1, Math.min(15, LCY + Math.round(dz * t)));
    return py * LN + px;
  };
  keys.forEach(k => {
    if (k.got) return;
    const j = edge(Math.floor(k.mesh.position.x / CELL), Math.floor(k.mesh.position.z / CELL));
    if (j >= 0) F[j] = LP.keyFaint;
  });
  // monster close (straight line, walls don't matter): every wall in the window turns red and blinks
  const md = Math.hypot(mon.pos.x - state.pos.x, mon.pos.z - state.pos.z) / CELL;
  if (md <= LAMP_GLITCH) {
    const on = Math.floor(time * 6) % 2 === 0;
    for (let py = 1; py <= VIEW; py++) for (let px = 0; px < VIEW; px++) {
      const x = pcx + px - LCX, z = pcz + py - LCY;
      if (x >= 0 && z >= 0 && x < W && z < H && isWall(x, z)) F[py * LN + px] = on ? LP.red : LP.darkRed;
      else if (Math.random() < 0.04) F[py * LN + px] = LP.darkRed;    // stray static
    }
  }
  F[LCY * LN + LCX] = LP.pilot;
  // which way you face. Fixed map: a dim pixel in front of you (8 directions).
  // Turning map: the window turns in 90° steps so the way you face is always up, and the dim pixel sits above you.
  const fx = -Math.sin(state.yaw), fz = -Math.cos(state.yaw);
  if (DBG.turn) {
    const c = Math.abs(fx) > Math.abs(fz) ? [Math.sign(fx), 0] : [0, Math.sign(fz)];   // nearest of N/E/S/W
    const a = -c[1], b = c[0], cc = -c[0], d = -c[1];                                  // rotation: facing -> up
    const src = F.slice();
    for (let py = 1; py <= VIEW; py++) for (let px = 0; px < VIEW; px++) {
      const ox = px - LCX, oy = py - LCY;
      const sx = LCX + a * ox + cc * oy, sy = LCY + b * ox + d * oy;
      F[py * LN + px] = (sx >= 0 && sx < VIEW && sy >= 1 && sy <= VIEW) ? src[sy * LN + sx] : null;
    }
    F[(LCY - 1) * LN + LCX] = LP.nose;
  } else {
    F[(LCY + Math.round(fz)) * LN + LCX + Math.round(fx)] = LP.nose;
  }
  // too close: the whole maze area flashes red; right on top of you it stays solid red
  const flash = md <= LAMP_FLASH && Math.floor(time * 5) % 2 === 0;
  if (md <= LAMP_RED || flash) for (let py = 1; py <= VIEW; py++) for (let px = 0; px < VIEW; px++) F[py * LN + px] = LP.red;
  // top row: noise; right column: how close the monster is (straight line, through walls)
  const n = Math.round(Math.min(16, audio.level / 50 * 16));
  for (let x = 0; x < n; x++) { const db = (x + 1) / 16 * 50; F[x] = db > TUNE.SHOUT ? LP.red : db > TUNE.TALK ? LP.orange : LP.gauge; }
  const c = Math.max(0, Math.min(15, Math.round(16 - md)));
  for (let k = 0; k < c; k++) F[(15 - k) * LN + 15] = k >= 10 ? LP.red : LP.darkRed;

  const u = lampEl.width / LN;
  lg.fillStyle = '#050505'; lg.fillRect(0, 0, lampEl.width, lampEl.height);
  for (let y = 0; y < LN; y++) for (let x = 0; x < LN; x++) {
    const c = F[y * LN + x], cx = x * u + u / 2, cy = y * u + u / 2;
    if (!c) { lg.fillStyle = '#161616'; lg.beginPath(); lg.arc(cx, cy, u * 0.16, 0, 7); lg.fill(); continue; }
    const lift = v => Math.round(255 * Math.pow(v / 255, 0.6));   // dim LEDs still read in a dark room
    lg.fillStyle = `rgb(${lift(c[0])},${lift(c[1])},${lift(c[2])})`;
    lg.fillRect(cx - u * 0.36, cy - u * 0.36, u * 0.72, u * 0.72);
  }
}

// ---------- HUD ----------
const clockEl = document.getElementById('clock');
const keysEl = document.getElementById('keys');
const meterEl = document.getElementById('meter');
const micEl = document.getElementById('mic');
const SEGS = 14;
for (let i = 0; i < SEGS; i++) meterEl.appendChild(document.createElement('i'));
const segs = [...meterEl.children];
function updateHud() {
  const left = keys.length - state.got;
  keysEl.textContent = left ? `${left} KEY${left > 1 ? 'S' : ''} LEFT` : 'EXIT OPEN';
}
function drawMeter() {
  micEl.textContent = { off: 'MIC', cal: 'CAL', on: 'MIC', none: 'NO MIC' }[audio.mic];
  const n = Math.round(Math.min(SEGS, audio.level / 50 * SEGS));
  segs.forEach((s, i) => {
    const db = (i + 1) / SEGS * 50;
    s.className = i < n ? (db > TUNE.SHOUT ? 'hi' : db > TUNE.TALK ? 'mid' : 'lo') : '';
  });
}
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
    const ch = MAP[z][x];
    mg.fillStyle = ch === '#' ? '#555' : ch === 'c' ? '#2f6f5a' : ch === 'r' || ch === 'K' ? '#2a2418' : '#111';
    mg.fillRect(x * u, z * u, u, u);
  }
  mg.fillStyle = '#ffc23a';
  for (const k of keys) if (!k.got) mg.fillRect((k.mesh.position.x / CELL - 0.4) * u, (k.mesh.position.z / CELL - 0.4) * u, u * 0.8, u * 0.8);
  mg.fillStyle = '#c0261f';
  mg.fillRect(exitCell[0] * u, exitCell[1] * u, u, u);
  mg.fillStyle = { wander: '#a33', hunt: '#f22', search: '#f80' }[mon.mode];
  mg.beginPath(); mg.arc(mon.pos.x / CELL * u, mon.pos.z / CELL * u, u * 0.45, 0, Math.PI * 2); mg.fill();
  const px = state.pos.x / CELL * u, pz = state.pos.z / CELL * u;
  mg.fillStyle = '#fff';
  mg.beginPath(); mg.arc(px, pz, u * 0.4, 0, Math.PI * 2); mg.fill();
  mg.strokeStyle = '#fff';
  mg.beginPath(); mg.moveTo(px, pz);
  mg.lineTo(px - Math.sin(state.yaw) * u * 1.5, pz - Math.cos(state.yaw) * u * 1.5); mg.stroke();
}

// ---------- loop ----------
reset();
state.t0 = 0;
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const time = now / 1000;
  const lvl = readMic(dt);
  if (state.scare > 0) {
    jumpscare(dt);
  } else if (state.bq > 0) {
    state.bq -= dt;
    if (state.bq <= 0) respawn();
  } else if (state.playing) {
    step(dt);
    if (audio.mic !== 'cal') hear(lvl, time);
    stepMonster(dt, time);
    checkPickups(time);
    updateCubbyLights(dt, time);
    dread(dt);
    lampTick(dt, time, lvl);
    updateOutline(dt, lvl);
    // inside a lit key room the fog lifts so the whole room is visible
    // and it starts lifting a few metres before the doorway, so the room reads as lit from outside
    { let dm = Infinity;
      for (const rm of LEVEL.rooms) {
        const dx = Math.max(rm.x * CELL - state.pos.x, 0, state.pos.x - (rm.x + 5) * CELL);
        const dz = Math.max(rm.y * CELL - state.pos.z, 0, state.pos.z - (rm.y + 5) * CELL);
        dm = Math.min(dm, Math.hypot(dx, dz));
      }
      const lit = Math.max(0, Math.min(1, 1 - dm / 6));
      const k = Math.min(1, dt * 2.5);
      const on = state.lights;           // after the last key the lights come on everywhere
      const bn = FOGB.near + (4 - FOGB.near) * on, bf = FOGB.far + 8 * on;
      scene.fog.near += ((bn + (Math.max(FOGB.roomNear, bn) - bn) * lit) - scene.fog.near) * k;
      scene.fog.far += ((bf + (Math.max(FOGB.roomFar, bf) - bf) * lit) - scene.fog.far) * k; }
    if (state.got === keys.length && state.lights < 1) {
      state.lights = Math.min(1, state.lights + dt / 1.6);
      const flicker = state.lights < 1 && Math.random() < 0.5 ? 0.2 : 1;   // they stutter on
      ambient.intensity = (0.03 + 0.5 * state.lights) * flicker;
    }
    if (state.grace > 0) state.grace -= dt;
    updateGuess(dt);
    if (Math.hypot(mon.pos.x - state.pos.x, mon.pos.z - state.pos.z) < TUNE.CATCH) caught();
    clockEl.textContent = fmt(now - state.t0);
  } else if (!state.over) {
    camera.position.set(state.pos.x, EYE, state.pos.z);
    camera.rotation.set(state.pitch, state.yaw, 0);
  }
  camera.updateMatrixWorld();
  placeListener();
  drawMeter();
  drawMap();
  drawLamp(time);
  if (pool) { pool.update(dt, time, state.pos); pool.render(); } else renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// for testing in the console
applyDbg();
window.__game = { pool, scene, state, mon, MAP, LEVEL, TUNE, audio, down, DBG, lamp, get guess() { return guess; }, get guessT() { return guessT; }, _sim: dt => { updateGuess(dt); stepMonster(dt, 0); } };
