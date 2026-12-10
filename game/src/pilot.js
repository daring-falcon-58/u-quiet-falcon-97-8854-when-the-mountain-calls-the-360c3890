// pilot.js — the autopilot: a climber that plays the real rules, turn by turn.
//
// It exists so the screenshot scenes are honest — each one is a real run played forward from a
// fresh world, not a staged picture — and so the game can be tested headlessly. It thinks the
// way a careful player does: heal before you die, answer the telegraph, take the gear before
// the gate, fight only when the fight is winnable, slip past when it is not.

import { findPath, canEnter, clearLine, atQuestSite } from './world.js';
import { playerAct, enemyAt, visibleEnemies, playerAttack } from './combat.js';

const GEAR_KINDS = ['rope', 'crampons', 'lantern', 'cloak', 'pick'];

/** Where the pilot wants to be right now: the quest, the gear it still needs, or home. */
export function pilotGoal(world) {
  const p = world.player;
  if (world.phase === 'home') return { x: 13, y: 5, label: 'Trailhead' }; // centre of region 0
  if (world.questType === 'beast' && !world.quest.done) {
    // The beast IS the quest: go to the beast, not its lair tile.
    const beast = world.enemies.find((e) => e.kind === 'beast');
    if (beast) return { x: beast.x, y: beast.y, label: 'the beast' };
  }
  if (world.questType !== 'beast' && atQuestSite(world)) return null; // interact instead
  // A gate on the only route needs its gear first: find the nearest uncollected gear item.
  const path = findPath(world, p.x, p.y, world.quest.x, world.quest.y);
  if (path === null) {
    const gear = world.items.filter((i) => GEAR_KINDS.includes(i.kind));
    if (gear.length > 0) {
      let best = null;
      let bestLen = Infinity;
      for (const g of gear) {
        const gp = findPath(world, p.x, p.y, g.x, g.y);
        if (gp && gp.length < bestLen) { best = g; bestLen = gp.length; }
      }
      if (best) return { x: best.x, y: best.y, label: `gear: ${best.kind}` };
    }
  }
  return { x: world.quest.x, y: world.quest.y, label: 'quest site' };
}

/** One autopilot turn. Returns false when the run has ended. */
export function pilotTurn(world) {
  const p = world.player;
  if (!p.alive || world.outcome) return false;
  const turnBefore = world.turn;
  pilotAct(world);
  // A turn must always pass: if the chosen action spent nothing (a failed brace, a blocked
  // step), wait the turn out instead of spinning in place forever.
  if (world.turn === turnBefore && p.alive && !world.outcome) {
    playerAct(world, { type: 'wait' });
  }
  return true;
}

/** Pick and play one action. */
function pilotAct(world) {
  const p = world.player;

  // 0. The rocks are coming down on this tile — move. Now.
  const rock = world.rockfall.find((r) => r.x === p.x && r.y === p.y);
  if (rock) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      const nx = p.x + dx;
      const ny = p.y + dy;
      if (canEnter(world, nx, ny) && !enemyAt(world, nx, ny) && !world.rockfall.some((r) => r.x === nx && r.y === ny)) {
        playerAct(world, { type: 'move', dx, dy });
        return;
      }
    }
  }
  // 1. Heal before you die.
  if (p.hp <= 8 && (p.inv.bandage || 0) > 0) {
    playerAct(world, { type: 'use', kind: 'bandage' });
    return;
  }
  if (p.sta <= 1 && (p.inv.ration || 0) > 0) {
    playerAct(world, { type: 'use', kind: 'ration' });
    return;
  }
  // 2. Light a torch in the dark or against wraiths.
  const nearWraith = world.enemies.some((e) => e.kind === 'wraith' && Math.abs(e.x - p.x) + Math.abs(e.y - p.y) <= 3);
  const inDark = world.terrain[p.y][p.x] === 'dark';
  if (p.torchTurns === 0 && (p.inv.torch || 0) > 0 && (nearWraith || inDark)) {
    playerAct(world, { type: 'use', kind: 'torch' });
    return;
  }
  // 3. Interact on the quest site.
  if (world.questType !== 'beast' && atQuestSite(world) && !world.quest.done) {
    playerAct(world, { type: 'interact' });
    return;
  }
  // 3b. Answer telegraphs at range, before they land: a goat lined up to charge, a bandit
  // aiming down the corridor. A telegraph you ignore is damage you chose.
  const seen = visibleEnemies(world);
  const ranged = seen.filter((v) => v.dist > 1 && (v.intent.move === 'charge' || v.intent.move === 'aim' || v.intent.move === 'shoot'));
  for (const { enemy, intent } of ranged) {
    if (intent.move === 'charge') {
      const dx = Math.sign(enemy.x - p.x);
      const dy = Math.sign(enemy.y - p.y);
      const sidesteps = dx !== 0 ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]];
      for (const [sx, sy] of sidesteps) {
        if (canEnter(world, p.x + sx, p.y + sy) && !enemyAt(world, p.x + sx, p.y + sy)) {
          playerAct(world, { type: 'move', dx: sx, dy: sy });
          return;
        }
      }
      break; // no sidestep: let the adjacent logic meet it
    }
    // Bandit aiming or shooting: spoil it with a stone — but only when the bandit sits on
    // the throw line (same row, column or exact diagonal); a stone thrown off-line is wasted.
    const dx = enemy.x - p.x;
    const dy = enemy.y - p.y;
    const aligned = dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy);
    if (aligned && (p.inv.stone || 0) > 0) {
      playerAct(world, { type: 'throw', dx: Math.sign(dx), dy: Math.sign(dy) });
      return;
    }
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) {
      const nx = p.x + dx;
      const ny = p.y + dy;
      if (!canEnter(world, nx, ny) || enemyAt(world, nx, ny)) continue;
      // Behind cover: step to a tile the bandit has no line to (a wall or tree between us).
      if (!clearLine(world, enemy.x, enemy.y, nx, ny)) {
        playerAct(world, { type: 'move', dx, dy });
        return;
      }
    }
    // No cover in reach: close the distance instead.
    playerAct(world, { type: 'move', dx: Math.sign(enemy.x - p.x), dy: Math.sign(enemy.y - p.y) });
    return;
  }
  // 3c. A foe blocking the next step of the route is a fight, not a detour — that is
  // section 5's job. A foe merely nearby is left alone: chasing it is how a climber
  // dances in place while the mountain waits. (Adjacent foes are answered in section 4.)
  // 4. Answer the telegraph of anything adjacent. Outnumbered and hurt: slip past, don't brawl.
  const adjacent = seen.filter((v) => v.dist === 1);
  if (adjacent.length >= 2 && p.hp <= 10) {
    if ((p.inv.smoke || 0) > 0 && world.smokeTurns === 0) {
      playerAct(world, { type: 'use', kind: 'smoke' });
      return;
    }
    // Retreat: the tile farthest from every adjacent foe.
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let best = null;
    let bestScore = -1;
    for (const [dx, dy] of dirs) {
      const nx = p.x + dx;
      const ny = p.y + dy;
      if (!canEnter(world, nx, ny) || enemyAt(world, nx, ny)) continue;
      const score = adjacent.reduce((s, v) => s + Math.abs(v.enemy.x - nx) + Math.abs(v.enemy.y - ny), 0);
      if (score > bestScore) { bestScore = score; best = [dx, dy]; }
    }
    if (best) {
      playerAct(world, { type: 'move', dx: best[0], dy: best[1] });
      return;
    }
  }
  // Fight the weakest adjacent foe first.
  adjacent.sort((a, b) => a.enemy.hp - b.enemy.hp);
  for (const { enemy, intent } of adjacent) {
    const dmg = playerAttack(world);
    if (enemy.hp <= dmg) {
      playerAct(world, { type: 'move', dx: enemy.x - p.x, dy: enemy.y - p.y });
      return;
    }
    if (intent.move === 'lunge' || intent.move === 'slam') {
      // Hold your ground when you can afford it: brace and answer next turn. Step back
      // only when hurt — retreating every time is how a climber dances in place forever.
      if (p.sta >= 1 && p.hp > 8) {
        playerAct(world, { type: 'brace' });
        return;
      }
      const dx = Math.sign(p.x - enemy.x);
      const dy = Math.sign(p.y - enemy.y);
      const bx = p.x + dx;
      const by = p.y + dy;
      if (canEnter(world, bx, by) && !enemyAt(world, bx, by)) {
        playerAct(world, { type: 'move', dx, dy });
      } else if (p.sta >= 1) {
        playerAct(world, { type: 'brace' });
      } else {
        playerAct(world, { type: 'move', dx: enemy.x - p.x, dy: enemy.y - p.y });
      }
      return;
    }
    if (intent.move === 'charge') {
      // A charge from two or more tiles away: sidestep — it charges past and stumbles.
      // A charge already on top of you (adjacent): there is nothing to sidestep from —
      // meet it head-on. Sidestepping an adjacent goat is how a climber dances in place.
      const dist = Math.abs(enemy.x - p.x) + Math.abs(enemy.y - p.y);
      if (dist > 1) {
        const dx = Math.sign(enemy.x - p.x);
        const dy = Math.sign(enemy.y - p.y);
        const sidesteps = dx !== 0 ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]];
        let stepped = false;
        for (const [sx, sy] of sidesteps) {
          if (canEnter(world, p.x + sx, p.y + sy) && !enemyAt(world, p.x + sx, p.y + sy)) {
            playerAct(world, { type: 'move', dx: sx, dy: sy });
            stepped = true;
            break;
          }
        }
        if (stepped) return;
      }
      playerAct(world, { type: 'move', dx: enemy.x - p.x, dy: enemy.y - p.y });
      return;
    }
    if (intent.move === 'aim' || intent.move === 'shoot') {
      // Close the distance fast, or break the line with a stone.
      if ((p.inv.stone || 0) > 0) {
        playerAct(world, { type: 'throw', dx: Math.sign(enemy.x - p.x), dy: Math.sign(enemy.y - p.y) });
        return;
      }
      playerAct(world, { type: 'move', dx: Math.sign(enemy.x - p.x), dy: Math.sign(enemy.y - p.y) });
      return;
    }
    if (intent.move === 'chill' && p.torchTurns === 0 && (p.inv.torch || 0) > 0) {
      playerAct(world, { type: 'use', kind: 'torch' });
      return;
    }
    // Otherwise fight it: an ordinary encounter is a fight you chose.
    playerAct(world, { type: 'move', dx: enemy.x - p.x, dy: enemy.y - p.y });
    return;
  }
  // 5. Walk the route. A foe standing on the next step is a fight, not a detour.
  const goal = pilotGoal(world);
  if (!goal) return;
  const path = findPath(world, p.x, p.y, goal.x, goal.y);
  if (path && path.length > 0) {
    const [nx, ny] = path[0];
    const foe = enemyAt(world, nx, ny);
    if (foe) {
      playerAct(world, { type: 'move', dx: nx - p.x, dy: ny - p.y });
      return;
    }
    // Smoke to slip past a crowd the pilot cannot fight through.
    const crowd = seen.filter((v) => v.dist <= 3).length;
    if (crowd >= 3 && (p.inv.smoke || 0) > 0 && world.smokeTurns === 0) {
      playerAct(world, { type: 'use', kind: 'smoke' });
      return;
    }
    playerAct(world, { type: 'move', dx: nx - p.x, dy: ny - p.y });
    return;
  }
  // No route: wait for the pass to change, or the pilot is stuck.
  playerAct(world, { type: 'wait' });
}

/** Play the pilot forward until `stop` says so, or the run ends, or the turn cap hits. */
export function playPilot(world, maxTurns, stop) {
  for (let i = 0; i < maxTurns; i += 1) {
    if (world.outcome) break;
    if (stop && stop(world)) break;
    pilotTurn(world);
  }
  return world;
}
