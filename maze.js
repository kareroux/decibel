// Level generator. Fixed seed, so the map is the same every time until we swap in a designed one.
//   #  wall     .  corridor     r  key room floor     c  cubby (1x1 dead end, the monster never enters)
//   S  start    E  exit         K  key (centre of a room)
export const W = 41, H = 41;

export function makeLevel(seed = 20261207) {
  let s = seed;
  const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const g = Array.from({ length: H }, () => Array(W).fill('#'));
  const k = (x, y) => y * W + x;

  // three key rooms, 5x5 cells inside, with several doorways each
  const rooms = [{ x: 29, y: 5, doors: 3 }, { x: 5, y: 29, doors: 3 }, { x: 17, y: 17, doors: 4 }];
  const inRoom = (x, y, m = 0) => rooms.some(r => x >= r.x - m && x < r.x + 5 + m && y >= r.y - m && y < r.y + 5 + m);
  const START = [1, 1], EXIT = [W - 2, H - 2];

  // cells kept solid so a cubby can be cut into the wall in front of them
  const anchors = [];
  const reserved = new Set();
  for (let tries = 0; anchors.length < 18 && tries < 2000; tries++) {
    const x = 1 + 2 * Math.floor(rnd() * (W - 1) / 2), y = 1 + 2 * Math.floor(rnd() * (H - 1) / 2);
    if (inRoom(x, y, 2)) continue;
    if (Math.hypot(x - START[0], y - START[1]) < 5 || Math.hypot(x - EXIT[0], y - EXIT[1]) < 5) continue;
    if (anchors.some(([ax, ay]) => Math.abs(ax - x) + Math.abs(ay - y) < 7)) continue;
    anchors.push([x, y]); reserved.add(k(x, y));
  }
  const isCell = (x, y) => x > 0 && y > 0 && x < W - 1 && y < H - 1 && x % 2 && y % 2 && !inRoom(x, y) && !reserved.has(k(x, y));
  const D = [[2, 0], [-2, 0], [0, 2], [0, -2]];

  // corridors: depth-first maze
  const st = [START]; g[1][1] = '.';
  while (st.length) {
    const [x, y] = st[st.length - 1];
    const nb = D.filter(([dx, dy]) => isCell(x + dx, y + dy) && g[y + dy][x + dx] === '#');
    if (!nb.length) { st.pop(); continue; }
    const [dx, dy] = pick(nb);
    g[y + dy / 2][x + dx / 2] = '.'; g[y + dy][x + dx] = '.'; st.push([x + dx, y + dy]);
  }

  // rooms and their doorways
  for (const r of rooms) {
    for (let y = r.y; y < r.y + 5; y++) for (let x = r.x; x < r.x + 5; x++) g[y][x] = 'r';
    const sides = [
      [r.x + 2, r.y - 1, r.x + 2, r.y - 2], [r.x + 2, r.y + 5, r.x + 2, r.y + 6],
      [r.x - 1, r.y + 2, r.x - 2, r.y + 2], [r.x + 5, r.y + 2, r.x + 6, r.y + 2],
    ].filter(([, , bx, by]) => g[by]?.[bx] === '.');
    for (let i = sides.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [sides[i], sides[j]] = [sides[j], sides[i]]; }
    for (const [dx, dy] of sides.slice(0, r.doors)) g[dy][dx] = 'r';
  }

  // no dead ends in the corridors, plus a few extra loops
  const open = (x, y) => g[y]?.[x] !== undefined && g[y][x] !== '#';
  const deg = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => open(x + dx, y + dy)).length;
  for (let y = 1; y < H; y += 2) for (let x = 1; x < W; x += 2) {
    if (!isCell(x, y)) continue;
    if (deg(x, y) >= 2 && rnd() > 0.06) continue;
    const opts = D.filter(([dx, dy]) => isCell(x + dx, y + dy) && g[y + dy / 2][x + dx / 2] === '#');
    if (opts.length) { const [dx, dy] = pick(opts); g[y + dy / 2][x + dx / 2] = '.'; }
  }

  // cubbies: one cell cut into the side of a corridor, solid on the other three sides
  const cubbies = [];
  for (const [x, y] of anchors) {
    const opts = D.filter(([dx, dy]) => isCell(x + dx, y + dy) && g[y + dy][x + dx] === '.');
    if (!opts.length) continue;
    const [dx, dy] = pick(opts);
    const cx = x + dx / 2, cy = y + dy / 2;
    g[cy][cx] = 'c';
    cubbies.push({ x: cx, y: cy, mouth: [x + dx, y + dy] });
  }

  g[START[1]][START[0]] = 'S';
  g[EXIT[1]][EXIT[0]] = 'E';
  for (const r of rooms) g[r.y + 2][r.x + 2] = 'K';

  return { map: g.map(r => r.join('')), rooms, cubbies, start: START, exit: EXIT };
}
