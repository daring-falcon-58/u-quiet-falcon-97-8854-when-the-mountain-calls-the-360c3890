// world.js — the seeded mountain pass: nine connected regions, one quest, one true clue,
// gear that gates danger, and a pass that changes on the way home.
//
// The map is a 78x30 grid of rooms in a 3x3 lattice, joined by corridors. The seed decides:
// which region sits in which slot (Trailhead always starts the climb, the quest region always
// sits deep), the quest (relic / curse / beast), where the gear lies, where the hazards fall
// and where the foes wait. The same seed builds the same pass, tile for tile.

import { createRandom } from './rng.js';
import { ENEMY_KINDS, GEAR, CONSUMABLES, PLAYER_BASE, makeEnemy } from './actors.js';

export const MAP_W = 78;
export const MAP_H = 30;

/** Room rectangles: 3 columns x 3 rows of rooms, 24 wide, 8 high. Slot = row * 3 + col. */
const ROOM_X = [2, 27, 52];
const ROOM_Y = [2, 11, 20];
const ROOM_W = 24;
const ROOM_H = 8;

export const REGION_NAMES = {
  trailhead: 'Trailhead',
  pinewood: 'Pinewood',
  scree: 'Scree Slope',
  shrine: 'Old Shrine',
  'goat track': 'Goat Track',
  icefall: 'Icefall',
  hollow: 'Dark Hollow',
  ridge: 'Blizzard Ridge',
  crown: 'The Crown',
};

/** Region templates: terrain, hazards and who lives there. */
const REGION_DEFS = [
  { id: 'trailhead', terrain: 'floor', foes: [], hazards: [] },
  { id: 'pinewood', terrain: 'tree', foes: ['wolf', 'goat'], hazards: [] },
  { id: 'scree', terrain: 'floor', foes: ['goat', 'wolf'], hazards: ['rockfall'] },
  { id: 'shrine', terrain: 'floor', foes: ['bandit', 'goat'], hazards: [] },
  { id: 'goat track', terrain: 'floor', foes: ['goat', 'bandit'], hazards: ['chasm'] },
  { id: 'icefall', terrain: 'ice', foes: ['wraith', 'goat'], hazards: ['ice'] },
  { id: 'hollow', terrain: 'dark', foes: ['bat', 'bat', 'bat'], hazards: ['dark'] },
  { id: 'ridge', terrain: 'blizz', foes: ['wolf', 'wraith'], hazards: ['blizz'] },
  { id: 'crown', terrain: 'high', foes: ['goat', 'bandit'], hazards: [] },
];

export const QUESTS = {
  relic: { verb: 'Recover the relic', site: 'crown', siteName: 'The Crown', action: 'take the Sunken Bell', needs: 'Stand on the bell and press G.' },
  curse: { verb: 'Break the curse', site: 'shrine', siteName: 'Old Shrine', action: 'speak the unbinding words', needs: 'Stand at the shrine and press G.' },
  beast: { verb: 'Drive out the beast', site: 'hollow', siteName: 'Dark Hollow', action: 'slay the beast of the pass', needs: 'Kill the beast (M) in its lair.' },
};

/** Clue wordings, each naming the true region. The cairn never lies; the rumors may. */
const CLUES = {
  relic: 'The bell sleeps where the wind dies — seek THE CROWN, highest of the nine.',
  curse: 'The curse was spoken at the OLD SHRINE, and only there can it be unspoken.',
  beast: 'The beast dens where no light reaches — the DARK HOLLOW, deep in the pass.',
};
const RUMORS = [
  'A traveler swears the prize lies in the Pinewood. (RUMOR — the cairn says otherwise.)',
  'A shepherd claims the Scree Slope hides it. (RUMOR — the cairn says otherwise.)',
  'A peddler insists the Icefall keeps it. (RUMOR — the cairn says otherwise.)',
];

/** Gate terrains and the gear that opens them. */
export const GATES = {
  chasm: { gear: 'rope', glyph: '~', desc: 'chasm — needs rope' },
  ice: { gear: 'crampons', glyph: '=', desc: 'ice — needs crampons, or slide' },
  dark: { gear: 'lantern', glyph: ':', desc: 'dark — needs lantern' },
  blizz: { gear: 'cloak', glyph: '*', desc: 'blizzard — needs cloak, or lose stamina' },
};

/** Neighbours of a slot in the 3x3 lattice (right and down, for the spanning tree). */
function slotNeighbours(slot) {
  const r = Math.floor(slot / 3);
  const c = slot % 3;
  const out = [];
  if (c < 2) out.push(slot + 1);
  if (r < 2) out.push(slot + 3);
  return out;
}

function roomOf(slot) {
  const r = Math.floor(slot / 3);
  const c = slot % 3;
  return { x0: ROOM_X[c], y0: ROOM_Y[r], x1: ROOM_X[c] + ROOM_W - 1, y1: ROOM_Y[r] + ROOM_H - 1 };
}

function roomCentre(slot) {
  const r = roomOf(slot);
  return { x: Math.floor((r.x0 + r.x1) / 2), y: Math.floor((r.y0 + r.y1) / 2) };
}

/** Build a fresh world from a seed. Deterministic: same seed, same world. */
export function createWorld(seed) {
  const rng = createRandom(seed);
  const questType = rng.pick(['relic', 'curse', 'beast']);
  const quest = QUESTS[questType];

  // Assign regions to slots: Trailhead starts the climb (slot 0); the quest region sits deep
  // (slots 6, 7 or 8); the other seven shuffle into what is left.
  const deepSlots = rng.shuffle([6, 7, 8]);
  const questSlot = deepSlots[0];
  const rest = REGION_DEFS.filter((d) => d.id !== 'trailhead' && d.id !== quest.site);
  const shuffled = rng.shuffle(rest);
  const slotRegion = new Array(9).fill(null);
  slotRegion[0] = REGION_DEFS[0];
  slotRegion[questSlot] = REGION_DEFS.find((d) => d.id === quest.site);
  let ri = 0;
  for (let s = 0; s < 9; s += 1) {
    if (slotRegion[s] === null) slotRegion[s] = shuffled[ri++];
  }

  // Grid: walls everywhere, then rooms, then corridors.
  const grid = [];
  const terrain = [];
  const regionOf = [];
  for (let y = 0; y < MAP_H; y += 1) {
    grid.push(new Array(MAP_W).fill('#'));
    terrain.push(new Array(MAP_W).fill('wall'));
    regionOf.push(new Array(MAP_W).fill(-1));
  }
  const carve = (x, y, ch, terr, region) => {
    if (x < 1 || y < 1 || x >= MAP_W - 1 || y >= MAP_H - 1) return;
    grid[y][x] = ch;
    terrain[y][x] = terr;
    regionOf[y][x] = region;
  };
  for (let s = 0; s < 9; s += 1) {
    const r = roomOf(s);
    for (let y = r.y0; y <= r.y1; y += 1) {
      for (let x = r.x0; x <= r.x1; x += 1) carve(x, y, '.', 'floor', s);
    }
  }

  // Corridors: a seeded spanning tree over the lattice, plus two extra links so the pass has
  // loops — a sealed corridor on the way home must never strand the climber.
  const edges = [];
  for (let s = 0; s < 9; s += 1) for (const n of slotNeighbours(s)) edges.push([s, n]);
  const shuffledEdges = rng.shuffle(edges);
  const parent = new Array(9).fill(-1);
  const tree = [];
  const find = (a) => { while (parent[a] >= 0) a = parent[a]; return a; };
  for (const [a, b] of shuffledEdges) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) { parent[ra] = rb; tree.push([a, b]); }
  }
  const extra = shuffledEdges.filter(([a, b]) => !tree.some(([x, y]) => (x === a && y === b) || (x === b && y === a)));
  const links = tree.concat(rng.shuffle(extra).slice(0, 2));

  // Four of the corridors are gated: each gate's gear lies in an early region, so a climber who
  // explores before pushing deep is never hard-stopped — only rerouted.
  const gateKinds = rng.shuffle(['chasm', 'ice', 'dark', 'blizz']);
  const corridorGates = new Map();
  const gatedLinks = rng.shuffle(links).slice(0, 4);
  gatedLinks.forEach(([a, b], i) => {
    corridorGates.set(`${Math.min(a, b)}-${Math.max(a, b)}`, gateKinds[i]);
  });

  const corridors = [];
  for (const [a, b] of links) {
    const ca = roomCentre(a);
    const cb = roomCentre(b);
    const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
    const gate = corridorGates.get(key) || null;
    const tiles = [];
    let x = ca.x;
    let y = ca.y;
    const stepX = cb.x > ca.x ? 1 : -1;
    const stepY = cb.y > ca.y ? 1 : -1;
    while (x !== cb.x) { tiles.push([x, y]); x += stepX; }
    while (y !== cb.y) { tiles.push([x, y]); y += stepY; }
    tiles.push([cb.x, cb.y]);
    // Only the wall tiles between the rooms become corridor: room floors stay rooms (and
    // keep their region), so the Trailhead's heart stays the Trailhead. The gate sits on
    // the middle wall tile — the doorway itself is the danger.
    const wallTiles = tiles.filter(([tx, ty]) => grid[ty][tx] === '#');
    const gateTile = gate && wallTiles.length > 0 ? wallTiles[Math.floor(wallTiles.length / 2)] : null;
    for (const [tx, ty] of wallTiles) {
      if (gateTile && tx === gateTile[0] && ty === gateTile[1]) {
        carve(tx, ty, GATES[gate].glyph, gate, -1);
      } else {
        carve(tx, ty, '.', 'floor', -1);
      }
    }
    corridors.push({ a, b, gate, mid: gateTile || wallTiles[Math.floor(wallTiles.length / 2)] || [ca.x, ca.y] });
  }

  // Region terrain: scatter each region's own ground inside its room.
  for (let s = 0; s < 9; s += 1) {
    const def = slotRegion[s];
    const r = roomOf(s);
    for (let y = r.y0; y <= r.y1; y += 1) {
      for (let x = r.x0; x <= r.x1; x += 1) {
        if (def.terrain === 'tree' && rng.chance(0.14)) carve(x, y, 'T', 'tree', s);
        if (def.terrain === 'ice' && rng.chance(0.35)) carve(x, y, '=', 'ice', s);
        if (def.terrain === 'dark' && rng.chance(0.5)) carve(x, y, ':', 'dark', s);
        if (def.terrain === 'blizz' && rng.chance(0.3)) carve(x, y, '*', 'blizz', s);
        if (def.terrain === 'high' && rng.chance(0.16)) carve(x, y, '^', 'high', s);
      }
    }
    // Rockfall cracks in the scree: telegraphed hazards, not instant damage.
    if (def.hazards.includes('rockfall')) {
      for (let i = 0; i < 3; i += 1) {
        const x = rng.int(r.x0 + 1, r.x1 - 1);
        const y = rng.int(r.y0 + 1, r.y1 - 1);
        carve(x, y, '!', 'crack', s);
      }
    }
  }

  // The cairn with the TRUE clue stands in the Trailhead, where every run begins.
  const start = roomCentre(0);
  const cairn = { x: start.x + 3, y: start.y - 1 };
  carve(cairn.x, cairn.y, '!', 'cairn', 0);

  // The quest site: relic bell, curse shrine or beast lair, in the quest region.
  const qr = roomOf(questSlot);
  const questSite = { x: rng.int(qr.x0 + 2, qr.x1 - 2), y: rng.int(qr.y0 + 1, qr.y1 - 1) };
  const siteGlyph = questType === 'relic' ? '%' : questType === 'curse' ? '%' : 'M';
  carve(questSite.x, questSite.y, siteGlyph, 'site', questSlot);

  // Rumor notes in two mid regions: marked as rumors, and wrong. Trust the cairn.
  const rumorSpots = [];
  const rumorSlots = rng.shuffle([1, 2, 3, 4, 5]).slice(0, 2);
  for (const s of rumorSlots) {
    const r = roomOf(s);
    const spot = { x: rng.int(r.x0 + 1, r.x1 - 1), y: rng.int(r.y0 + 1, r.y1 - 1), text: rng.pick(RUMORS) };
    carve(spot.x, spot.y, '?', 'rumor', s);
    rumorSpots.push(spot);
  }

  // Gear: each gate's key lies on the START side of its gate — in a region reachable from the
  // Trailhead without crossing that gate — so no gate ever hard-stops the climb. The pick
  // goes to an early region. (Placing a key beyond its own gate would strand the climber.)
  const slotAdj = new Map();
  for (const c of corridors) {
    if (!slotAdj.has(c.a)) slotAdj.set(c.a, []);
    if (!slotAdj.has(c.b)) slotAdj.set(c.b, []);
    slotAdj.get(c.a).push({ to: c.b, link: c });
    slotAdj.get(c.b).push({ to: c.a, link: c });
  }
  const startSide = (gateLink) => {
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length > 0) {
      const s = queue.shift();
      for (const { to, link } of slotAdj.get(s) || []) {
        if (link === gateLink || seen.has(to)) continue;
        seen.add(to);
        queue.push(to);
      }
    }
    return [...seen];
  };
  const items = [];
  const gateGear = { chasm: 'rope', ice: 'crampons', dark: 'lantern', blizz: 'cloak' };
  for (const [gateKind, gearKind] of Object.entries(gateGear)) {
    const link = corridors.find((c) => c.gate === gateKind);
    const side = link ? startSide(link) : [0, 1, 2, 3, 4];
    const s = rng.pick(side);
    const r = roomOf(s);
    const spot = freeSpot(rng, grid, r, items);
    items.push({ kind: gearKind, glyph: GEAR[gearKind].glyph, x: spot.x, y: spot.y, region: s });
  }
  {
    const s = rng.pick([0, 1, 2, 3, 4]);
    const r = roomOf(s);
    const spot = freeSpot(rng, grid, r, items);
    items.push({ kind: 'pick', glyph: GEAR.pick.glyph, x: spot.x, y: spot.y, region: s });
  }
  const consumableKinds = ['torch', 'torch', 'bandage', 'bandage', 'ration', 'ration', 'smoke', 'stone', 'stone', 'stone'];
  for (const kind of rng.shuffle(consumableKinds)) {
    const s = rng.int(0, 8);
    const r = roomOf(s);
    const spot = freeSpot(rng, grid, r, items);
    items.push({ kind, glyph: CONSUMABLES[kind].glyph, x: spot.x, y: spot.y, region: s });
  }
  // Two caches: a cache is two consumables at once.
  for (let i = 0; i < 2; i += 1) {
    const s = rng.int(1, 8);
    const r = roomOf(s);
    const spot = freeSpot(rng, grid, r, items);
    items.push({ kind: 'cache', glyph: '$', x: spot.x, y: spot.y, region: s });
  }

  // Foes: each region's own, seeded counts, placed away from the player's start.
  const enemies = [];
  for (let s = 0; s < 9; s += 1) {
    const def = slotRegion[s];
    const r = roomOf(s);
    for (const kind of def.foes) {
      if (s === 0) continue;
      const spot = freeSpot(rng, grid, r, items, enemies);
      enemies.push(makeEnemy(kind, spot.x, spot.y));
    }
  }
  // The beast, when it is the quest, waits at its lair — on the quest tile itself.
  if (questType === 'beast') {
    enemies.push(makeEnemy('beast', questSite.x, questSite.y));
  }

  const world = {
    seed, rng, questType,
    quest: { ...quest, slot: questSlot, x: questSite.x, y: questSite.y, done: false },
    clue: CLUES[questType],
    regions: slotRegion.map((d, i) => ({ slot: i, id: d.id, name: REGION_NAMES[d.id] })),
    grid, terrain, regionOf, corridors,
    items, enemies, rumorSpots, cairn,
    player: {
      ...PLAYER_BASE,
      x: start.x, y: start.y,
      gear: { rope: false, crampons: false, lantern: false, cloak: false, pick: false },
      inv: { torch: 1, bandage: 2, ration: 1, smoke: 1, stone: 3 },
      torchTurns: 0, braced: false, alive: true,
    },
    turn: 0, kills: 0, damageDealt: 0, damageTaken: 0, itemsUsed: 0,
    phase: 'out', // out = climbing to the quest; home = quest done, returning
    changed: false, outcome: null, outcomeText: '',
    log: [],
    seen: new Set(),
    rockfall: [], // telegraphed falling rocks: {x, y, timer}
    smokeTurns: 0,
  };
  world.grid[start.y][start.x] = '@';
  return world;
}

/** A free floor tile inside a room, not on another item, enemy or the quest site. */
function freeSpot(rng, grid, room, items, enemies = []) {
  for (let tries = 0; tries < 40; tries += 1) {
    const x = rng.int(room.x0 + 1, room.x1 - 1);
    const y = rng.int(room.y0 + 1, room.y1 - 1);
    if (grid[y][x] !== '.') continue;
    if (items.some((i) => i.x === x && i.y === y)) continue;
    if (enemies.some((e) => e.x === x && e.y === y)) continue;
    return { x, y };
  }
  return { x: room.x0 + 1, y: room.y0 + 1 };
}

/** The region slot a tile belongs to, or -1 for a corridor. */
export function regionAt(world, x, y) {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return -1;
  return world.regionOf[y][x];
}

export function regionName(world, slot) {
  return slot >= 0 ? world.regions[slot].name : 'The Pass';
}

/** The tile character at a position. */
export function tileAt(world, x, y) {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return '#';
  return world.grid[y][x];
}

export function terrainAt(world, x, y) {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return 'wall';
  return world.terrain[y][x];
}

/** Is the tile a wall or rubble? */
export function isWall(world, x, y) {
  const t = terrainAt(world, x, y);
  return t === 'wall' || t === 'rubble';
}

/** Can the player stand on this tile right now? Chasm needs rope; everything else passable. */
export function canEnter(world, x, y, who = 'player') {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return false;
  const t = terrainAt(world, x, y);
  if (t === 'wall' || t === 'rubble') return false;
  if (t === 'chasm' && who === 'player' && !world.player.gear.rope) return false;
  if (t === 'chasm' && who !== 'player') return false;
  return true;
}

/** Line of sight between two tiles, blocked by walls and trees. */
export function clearLine(world, x0, y0, x1, y1) {
  let dx = Math.abs(x1 - x0);
  let dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  for (let steps = 0; steps < 200; steps += 1) {
    if (x === x1 && y === y1) return true;
    if ((x !== x0 || y !== y0) && (isWall(world, x, y) || terrainAt(world, x, y) === 'tree')) return false;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
  return false;
}

/**
 * Breadth-first path from (sx, sy) to (tx, ty), honouring gates: a chasm tile is a wall
 * without rope. Returns the list of steps, or null when no route exists.
 */
export function findPath(world, sx, sy, tx, ty) {
  if (sx === tx && sy === ty) return [];
  const key = (x, y) => y * MAP_W + x;
  const prev = new Map();
  const seen = new Set([key(sx, sy)]);
  const queue = [[sx, sy]];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (queue.length > 0) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (!canEnter(world, nx, ny)) continue;
      const k = key(nx, ny);
      if (seen.has(k)) continue;
      seen.add(k);
      prev.set(k, [x, y]);
      if (nx === tx && ny === ty) {
        const path = [];
        let cur = [nx, ny];
        while (!(cur[0] === sx && cur[1] === sy)) {
          path.unshift(cur);
          cur = prev.get(key(cur[0], cur[1]));
        }
        return path;
      }
      queue.push([nx, ny]);
    }
  }
  return null;
}

/** The player is standing on the quest site (or beside the beast). */
export function atQuestSite(world) {
  const p = world.player;
  const q = world.quest;
  if (world.questType === 'beast') return false; // the beast is the quest: kill it
  return p.x === q.x && p.y === q.y;
}

/**
 * THE PASS CHANGES. Called the turn the quest completes: a rockfall seals the corridor the
 * climber came through, a storm rolls new blizzard tiles into the middle regions, a wolf pack
 * moves into the pass, and fog cuts sight by one. The way back is a second tactical problem,
 * not a victory lap.
 */
export function changePass(world) {
  const rng = world.rng;
  world.changed = true;
  world.phase = 'home';
  // Seal one corridor — but only one whose loss leaves the pass connected: the extra loop
  // links exist so a sealed corridor reroutes the climber, never strands them. Prefer a
  // link touching the quest region, so the way back is genuinely different.
  const reachable = (skip) => {
    const adj = new Map();
    for (const c of world.corridors) {
      if (c === skip) continue;
      if (!adj.has(c.a)) adj.set(c.a, []);
      if (!adj.has(c.b)) adj.set(c.b, []);
      adj.get(c.a).push(c.b);
      adj.get(c.b).push(c.a);
    }
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length > 0) {
      const s = queue.shift();
      for (const n of adj.get(s) || []) {
        if (!seen.has(n)) { seen.add(n); queue.push(n); }
      }
    }
    return seen.size;
  };
  const candidates = world.corridors.filter((c) => reachable(c) === 9);
  const link = candidates.find((c) => c.a === world.quest.slot || c.b === world.quest.slot)
    || candidates[0] || null;
  if (link) {
    const mid = link.mid;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = mid[0] + dx;
        const y = mid[1] + dy;
        if (world.grid[y] && world.grid[y][x] === '.') {
          world.grid[y][x] = '#';
          world.terrain[y][x] = 'rubble';
        }
      }
    }
    world.sealedCorridor = link;
  }
  // Storm: new blizzard tiles in the middle regions.
  let placed = 0;
  for (let tries = 0; tries < 200 && placed < 8; tries += 1) {
    const s = rng.int(1, 7);
    const r = roomOf(s);
    const x = rng.int(r.x0 + 1, r.x1 - 1);
    const y = rng.int(r.y0 + 1, r.y1 - 1);
    if (world.grid[y][x] === '.') {
      world.grid[y][x] = '*';
      world.terrain[y][x] = 'blizz';
      placed += 1;
    }
  }
  // A wolf pack moves in.
  for (let i = 0; i < 3; i += 1) {
    const s = rng.int(2, 6);
    const r = roomOf(s);
    const spot = freeSpot(rng, world.grid, r, world.items, world.enemies);
    world.enemies.push(makeEnemy('wolf', spot.x, spot.y));
  }
  world.player.sight = Math.max(4, world.player.sight - 1);
  world.log.push('THE PASS HAS CHANGED: rockfall seals a corridor, a storm rolls in, wolves move in.');
  world.log.push('Fog cuts your sight. Find another way down to the Trailhead.');
}
