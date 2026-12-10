// combat.js — one keyboard turn: the player acts, the pass answers.
//
// A turn is a decision, not a dice roll. The player moves, braces, throws, uses or interacts;
// then every enemy acts on the intent it telegraphed; then hazards tick (rockfall, blizzard,
// torch burn). Damage is fixed numbers, never random — the only randomness in a fight is where
// a foe wanders when it cannot see you, and that comes from the seeded stream.

import { CONSUMABLES, intentFor } from './actors.js';
import {
  MAP_W, MAP_H, canEnter, clearLine, findPath, isWall, regionAt, regionName,
  terrainAt, atQuestSite, changePass,
} from './world.js';

const DIRS = {
  h: [-1, 0], j: [0, 1], k: [0, -1], l: [1, 0],
  y: [-1, -1], u: [1, -1], b: [-1, 1], n: [1, 1],
  ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 0],
};

export function dirForKey(key) {
  return DIRS[key] || null;
}

/** Enemy standing at a tile, if any. */
export function enemyAt(world, x, y) {
  return world.enemies.find((e) => e.x === x && e.y === y) || null;
}

/** Item lying at a tile, if any. */
function itemAt(world, x, y) {
  return world.items.find((i) => i.x === x && i.y === y) || null;
}

/** What the player sees: sight radius, cut to 1 in the dark without a lantern, +2 with a torch. */
export function sightRadius(world) {
  const p = world.player;
  let r = p.sight;
  if (p.torchTurns > 0) r += 2;
  if (terrainAt(world, p.x, p.y) === 'dark' && !p.gear.lantern && p.torchTurns === 0) r = 1;
  return r;
}

/** Recompute which tiles the player has seen (for the dimmed explored map). */
export function updateSeen(world) {
  const p = world.player;
  const r = sightRadius(world);
  for (let y = Math.max(0, p.y - r); y <= Math.min(MAP_H - 1, p.y + r); y += 1) {
    for (let x = Math.max(0, p.x - r); x <= Math.min(MAP_W - 1, p.x + r); x += 1) {
      const d = Math.abs(x - p.x) + Math.abs(y - p.y);
      if (d <= r && clearLine(world, p.x, p.y, x, y)) world.seen.add(y * MAP_W + x);
    }
  }
}

function log(world, text) {
  world.log.push(text);
  if (world.log.length > 200) world.log.shift();
}

/** Player attack strength right now: base + pick, +2 from high ground, -2 striking blind. */
export function playerAttack(world) {
  const p = world.player;
  let atk = p.atk + (p.gear.pick ? 2 : 0);
  if (terrainAt(world, p.x, p.y) === 'high') atk += 2;
  if (terrainAt(world, p.x, p.y) === 'dark' && !p.gear.lantern && p.torchTurns === 0) atk = Math.max(1, atk - 2);
  return atk;
}

function hurtEnemy(world, enemy, dmg, cause) {
  enemy.hp -= dmg;
  world.damageDealt += dmg;
  if (enemy.hp <= 0) {
    world.enemies = world.enemies.filter((e) => e !== enemy);
    world.kills += 1;
    log(world, `You kill the ${enemy.name}. (${world.kills} slain)`);
    if (enemy.kind === 'beast' && world.questType === 'beast' && !world.quest.done) {
      completeQuest(world, 'You drive out the beast of the pass. The mountain is quiet.');
    }
    return true;
  }
  log(world, `You hit the ${enemy.name} for ${dmg}. It has ${enemy.hp} HP left.`);
  return false;
}

function hurtPlayer(world, dmg, cause) {
  const p = world.player;
  if (p.braced) {
    dmg = Math.max(0, Math.floor(dmg / 2));
    log(world, `Braced: the ${cause} lands for ${dmg}.`);
  }
  p.hp -= dmg;
  world.damageTaken += dmg;
  if (p.hp <= 0) {
    p.hp = 0;
    p.alive = false;
    world.outcome = 'dead';
    world.outcomeText = `Slain by ${cause} on turn ${world.turn}, in ${regionName(world, regionAt(world, p.x, p.y))}. The mountain keeps its dead.`;
    log(world, world.outcomeText);
  }
  return p.alive;
}

function completeQuest(world, text) {
  world.quest.done = true;
  log(world, text);
  log(world, 'QUEST COMPLETE — now get home to the Trailhead, alive.');
  changePass(world);
}

/** Pick up whatever lies under the player's feet. */
function collect(world) {
  const p = world.player;
  const item = itemAt(world, p.x, p.y);
  if (!item) return;
  world.items = world.items.filter((i) => i !== item);
  if (item.kind === 'cache') {
    const kinds = ['torch', 'bandage', 'ration', 'smoke', 'stone'];
    const a = world.rng.pick(kinds);
    const b = world.rng.pick(kinds);
    p.inv[a] = (p.inv[a] || 0) + 1;
    p.inv[b] = (p.inv[b] || 0) + 1;
    log(world, `Cache opened: +1 ${CONSUMABLES[a].name}, +1 ${CONSUMABLES[b].name}.`);
    return;
  }
  if (item.kind in p.gear) {
    p.gear[item.kind] = true;
    const names = { rope: 'climbing rope', crampons: 'crampons', lantern: 'storm lantern', cloak: 'wool cloak', pick: 'climbing pick' };
    log(world, `Picked up: ${names[item.kind]}. ${item.kind === 'pick' ? 'Attack +2.' : item.kind === 'rope' ? 'Chasms are open to you now.' : item.kind === 'crampons' ? 'Ice will not slide you now.' : item.kind === 'lantern' ? 'The dark hollow is lit now.' : 'Blizzards will not bite now.'}`);
    return;
  }
  p.inv[item.kind] = (p.inv[item.kind] || 0) + 1;
  log(world, `Picked up: ${CONSUMABLES[item.kind].name}.`);
}

/** The cairn's true clue, or a rumor note, when the player stands on one. */
function readMarkers(world) {
  const p = world.player;
  if (p.x === world.cairn.x && p.y === world.cairn.y) {
    log(world, `CARVED CAIRN (true clue): "${world.clue}"`);
  }
  const rumor = world.rumorSpots.find((s) => s.x === p.x && s.y === p.y);
  if (rumor) log(world, rumor.text);
}

/**
 * The player's action. Returns true when the action spent the turn (enemies then act).
 * `action` is { type: 'move', dx, dy } | { type: 'wait' } | { type: 'brace' } |
 * { type: 'throw', dx, dy } | { type: 'use', kind } | { type: 'interact' }.
 */
export function playerAct(world, action) {
  const p = world.player;
  if (!p.alive || world.outcome) return false;
  p.braced = false;

  if (action.type === 'wait') {
    // Waiting catches your breath: +1 stamina. Sometimes the wise move is to stand still.
    if (p.sta < p.maxSta) p.sta += 1;
    log(world, 'You wait, listening to the mountain.');
  } else if (action.type === 'brace') {
    if (p.sta < 1) { log(world, 'Too winded to brace — eat a ration.'); return false; }
    p.sta -= 1;
    p.braced = true;
    log(world, 'You brace: the next hit lands for half.');
  } else if (action.type === 'move') {
    const nx = p.x + action.dx;
    const ny = p.y + action.dy;
    const foe = enemyAt(world, nx, ny);
    if (foe) {
      // Bump to attack.
      hurtEnemy(world, foe, playerAttack(world), 'you');
    } else if (!canEnter(world, nx, ny)) {
      const t = terrainAt(world, nx, ny);
      if (t === 'chasm') log(world, 'A chasm. Without a rope it is a wall — find another way round.');
      else if (t === 'wall' || t === 'rubble') log(world, 'Rock. No way through there.');
      else log(world, 'Blocked.');
      return false;
    } else {
      // Ice without crampons slides you one extra tile in the same direction.
      p.x = nx;
      p.y = ny;
      if (terrainAt(world, nx, ny) === 'ice' && !p.gear.crampons) {
        const sx = nx + action.dx;
        const sy = ny + action.dy;
        if (canEnter(world, sx, sy) && !enemyAt(world, sx, sy)) {
          p.x = sx;
          p.y = sy;
          log(world, 'Ice! You slide an extra tile and cannot brace here.');
        }
      }
      collect(world);
      readMarkers(world);
    }
  } else if (action.type === 'throw') {
    if ((p.inv.stone || 0) < 1) { log(world, 'No stones left to throw.'); return false; }
    p.inv.stone -= 1;
    world.itemsUsed += 1;
    let x = p.x;
    let y = p.y;
    let hit = null;
    for (let step = 0; step < 4; step += 1) {
      x += action.dx;
      y += action.dy;
      if (isWall(world, x, y)) break;
      const foe = enemyAt(world, x, y);
      if (foe) { hit = foe; break; }
    }
    if (hit) {
      hit.cool = 0; // a thrown stone breaks an aim and spoils a charge
      hurtEnemy(world, hit, 1, 'a thrown stone');
      log(world, `The stone strikes the ${hit.name} — its plan is spoiled.`);
    } else {
      log(world, 'The stone clatters away into the dark.');
    }
  } else if (action.type === 'use') {
    const kind = action.kind;
    if ((p.inv[kind] || 0) < 1) { log(world, `No ${CONSUMABLES[kind].name} left.`); return false; }
    p.inv[kind] -= 1;
    world.itemsUsed += 1;
    if (kind === 'torch') {
      p.torchTurns = 20;
      log(world, 'Torch lit: +2 sight for 20 turns, bats keep their distance.');
    } else if (kind === 'bandage') {
      p.hp = Math.min(p.maxHp, p.hp + 8);
      log(world, `Bandage: +8 HP (now ${p.hp}/${p.maxHp}).`);
    } else if (kind === 'ration') {
      p.sta = Math.min(p.maxSta, p.sta + 5);
      log(world, `Ration eaten: +5 stamina (now ${p.sta}/${p.maxSta}).`);
    } else if (kind === 'smoke') {
      world.smokeTurns = 3;
      for (const e of world.enemies) {
        if (Math.abs(e.x - p.x) + Math.abs(e.y - p.y) <= 3) { e.state = 'unaware'; e.smoky = 3; }
      }
      log(world, 'Smoke! Nearby foes lose you for 3 turns — slip past while you can.');
    }
  } else if (action.type === 'interact') {
    if (world.quest.done) { log(world, 'The quest is done. Home, to the Trailhead.'); return false; }
    if (world.questType !== 'beast' && atQuestSite(world)) {
      if (world.questType === 'relic') completeQuest(world, 'You lift the Sunken Bell from its cairn. It is warm, impossibly warm.');
      else completeQuest(world, 'You speak the unbinding words. The shrine sighs, and the curse lets go.');
      return true;
    }
    if (p.x === world.cairn.x && p.y === world.cairn.y) {
      log(world, `CARVED CAIRN (true clue): "${world.clue}"`);
      return false;
    }
    log(world, 'Nothing to do here.');
    return false;
  }

  // The turn passes: enemies act, hazards tick.
  world.turn += 1;
  enemiesAct(world);
  hazardsTick(world);
  if (p.torchTurns > 0) p.torchTurns -= 1;
  if (world.smokeTurns > 0) world.smokeTurns -= 1;
  updateSeen(world);
  checkVictory(world);
  return true;
}

/** Every enemy acts on the intent it showed last turn. */
function enemiesAct(world) {
  const p = world.player;
  for (const e of [...world.enemies]) {
    if (!p.alive) break;
    if (e.stumbled > 0) { e.stumbled -= 1; continue; }
    if (e.smoky > 0) { e.smoky -= 1; wander(world, e); continue; }
    const d = Math.abs(e.x - p.x) + Math.abs(e.y - p.y);
    const sees = d <= 6 && clearLine(world, e.x, e.y, p.x, p.y);
    if (e.state === 'unaware') {
      if (sees) {
        e.state = 'alert';
        if (d <= 6) log(world, `A ${e.name} spots you!`);
      } else {
        wander(world, e);
        continue;
      }
    } else if (d > 8 || !clearLine(world, e.x, e.y, p.x, p.y)) {
      // Lost the trail: the hunt ends. Cover and distance break a pursuit.
      e.state = 'unaware';
      wander(world, e);
      continue;
    }
    // Bats will not close on torchlight.
    if (e.kind === 'bat' && p.torchTurns > 0 && d <= 2) {
      stepAway(world, e);
      continue;
    }
    const intent = intentFor(e, world, (x0, y0, x1, y1) => clearLine(world, x0, y0, x1, y1));
    if (intent.move === 'charge') {
      // Two tiles straight at the player; a sidestep leaves it stumbling past. It stops
      // at the player, never through them — reaching the player is a gore, not a pass.
      const dx = Math.sign(p.x - e.x);
      const dy = Math.sign(p.y - e.y);
      let moved = 0;
      let gored = false;
      for (let step = 0; step < 2; step += 1) {
        const nx = e.x + dx;
        const ny = e.y + dy;
        if (nx === p.x && ny === p.y) { gored = true; break; }
        if (!canEnter(world, nx, ny, 'enemy') || enemyAt(world, nx, ny)) break;
        e.x = nx;
        e.y = ny;
        moved += 1;
      }
      if (gored) {
        hurtPlayer(world, e.atk, `goat's charge`);
      } else if (moved > 0 && Math.abs(e.x - p.x) + Math.abs(e.y - p.y) === 1) {
        hurtPlayer(world, e.atk, `goat's charge`);
      } else if (moved === 2 || (e.x !== p.x && e.y !== p.y)) {
        e.stumbled = 1;
        log(world, 'The goat charges past you and stumbles — it loses its next turn.');
      }
      continue;
    }
    if (intent.move === 'lunge') {
      e.cool = 0;
      if (d === 1) hurtPlayer(world, e.atk, `wolf's lunge`);
      else log(world, 'The wolf lunges at empty air — you stepped away in time.');
      continue;
    }
    if (intent.move === 'circle') {
      e.cool = 1; // next turn it lunges
      stepToward(world, e, p.x, p.y, true);
      continue;
    }
    if (intent.move === 'shoot') {
      e.cool = 0;
      if (d >= 2 && d <= 5 && clearLine(world, e.x, e.y, p.x, p.y)) hurtPlayer(world, e.atk, `bandit's shot`);
      else log(world, 'The bandit fires — the shot dies against rock or distance.');
      continue;
    }
    if (intent.move === 'aim') {
      e.cool = 1; // next turn it shoots
      continue;
    }
    if (intent.move === 'chill') {
      let dmg = e.atk;
      if (p.torchTurns > 0) dmg -= 1;
      hurtPlayer(world, Math.max(1, dmg), `wraith's chill`);
      if (p.alive && p.torchTurns === 0) {
        p.sta = Math.max(0, p.sta - 1);
        log(world, 'The chill drains 1 stamina.');
      }
      continue;
    }
    if (intent.move === 'slam') {
      e.cool = 0;
      if (d === 1) hurtPlayer(world, e.atk, `beast's slam`);
      else log(world, 'The beast slams the ground where you stood — you are not there.');
      continue;
    }
    if (intent.move === 'rear') {
      e.cool = 1; // next turn it slams
      continue;
    }
    if (intent.move === 'swarm') {
      if (d === 1) hurtPlayer(world, e.atk, `bat's bite`);
      else stepToward(world, e, p.x, p.y, false);
      continue;
    }
    // approach: close the distance.
    if (d === 1) hurtPlayer(world, e.atk, `${e.name}'s attack`);
    else stepToward(world, e, p.x, p.y, false);
  }
}

function wander(world, e) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const [dx, dy] = world.rng.pick(dirs);
  const nx = e.x + dx;
  const ny = e.y + dy;
  if (canEnter(world, nx, ny, 'enemy') && !enemyAt(world, nx, ny) && !(nx === world.player.x && ny === world.player.y)) {
    e.x = nx;
    e.y = ny;
  }
}

function stepAway(world, e) {
  const p = world.player;
  const dx = Math.sign(e.x - p.x);
  const dy = Math.sign(e.y - p.y);
  const nx = e.x + dx;
  const ny = e.y + dy;
  if (canEnter(world, nx, ny, 'enemy') && !enemyAt(world, nx, ny)) {
    e.x = nx;
    e.y = ny;
  }
}

/** One step toward a target, preferring the axis that closes the gap, never into a wall or a foe. */
function stepToward(world, e, tx, ty, allowDiagonal) {
  const options = [];
  const dx = Math.sign(tx - e.x);
  const dy = Math.sign(ty - e.y);
  if (dx !== 0) options.push([dx, 0]);
  if (dy !== 0) options.push([0, dy]);
  if (allowDiagonal && dx !== 0 && dy !== 0) options.push([dx, dy]);
  options.push(...world.rng.shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]]));
  for (const [ox, oy] of options) {
    const nx = e.x + ox;
    const ny = e.y + oy;
    if (!canEnter(world, nx, ny, 'enemy')) continue;
    if (enemyAt(world, nx, ny)) continue;
    if (nx === world.player.x && ny === world.player.y) continue;
    e.x = nx;
    e.y = ny;
    return;
  }
}

/** Hazards after the enemies: rockfall telegraphs, then falls; blizzard drains stamina. */
function hazardsTick(world) {
  const p = world.player;
  // Rockfall: cracks in the scree warn one turn, then fall for 3.
  const scree = world.regions.find((r) => r.id === 'scree');
  if (scree && regionAt(world, p.x, p.y) === scree.slot) {
    if (world.rockfall.length === 0 && world.rng.chance(0.25)) {
      const x = p.x + world.rng.int(-2, 2);
      const y = p.y + world.rng.int(-2, 2);
      if (canEnter(world, x, y)) {
        world.rockfall.push({ x, y, timer: 1 });
        log(world, 'A crack runs through the scree above you — MOVE. The rocks fall next turn.');
      }
    }
  }
  for (const rock of [...world.rockfall]) {
    rock.timer -= 1;
    if (rock.timer <= 0) {
      world.rockfall = world.rockfall.filter((r) => r !== rock);
      if (p.x === rock.x && p.y === rock.y) {
        log(world, 'Rocks fall on you for 3!');
        hurtPlayer(world, 3, 'falling rocks');
      } else {
        log(world, 'Rocks crash down where you were standing.');
      }
    }
  }
  // Blizzard: standing in the wind without a cloak costs stamina; at 0 it costs health.
  if (terrainAt(world, p.x, p.y) === 'blizz' && !p.gear.cloak) {
    p.sta -= 1;
    log(world, 'The blizzard bites: -1 stamina.');
    if (p.sta <= 0) {
      p.sta = 0;
      p.hp -= 1;
      log(world, 'Winded and freezing: -1 HP.');
      if (p.hp <= 0) {
        p.hp = 0;
        p.alive = false;
        world.outcome = 'dead';
        world.outcomeText = `Frozen in the blizzard on turn ${world.turn}. The mountain keeps its dead.`;
      }
    }
  }
  if (p.sta < p.maxSta && world.turn % 4 === 0 && terrainAt(world, p.x, p.y) !== 'blizz') p.sta += 1; // slow catch of breath
}

function checkVictory(world) {
  const p = world.player;
  if (!p.alive || world.outcome) return;
  if (world.quest.done && world.phase === 'home' && regionAt(world, p.x, p.y) === 0) {
    world.outcome = 'won';
    world.outcomeText = `You come down out of the pass alive, ${world.quest.verb.toLowerCase()} done. ${world.turn} turns, ${world.kills} foes slain, ${world.itemsUsed} items spent. The mountain called — and you answered.`;
    log(world, world.outcomeText);
  }
}

/** The enemies the player can see right now, with their telegraphed intent. */
export function visibleEnemies(world) {
  const p = world.player;
  const r = sightRadius(world);
  return world.enemies
    .filter((e) => {
      const d = Math.abs(e.x - p.x) + Math.abs(e.y - p.y);
      return d <= r && clearLine(world, p.x, p.y, e.x, e.y);
    })
    .map((e) => ({ enemy: e, intent: intentFor(e, world, (x0, y0, x1, y1) => clearLine(world, x0, y0, x1, y1)), dist: Math.abs(e.x - p.x) + Math.abs(e.y - p.y) }));
}
