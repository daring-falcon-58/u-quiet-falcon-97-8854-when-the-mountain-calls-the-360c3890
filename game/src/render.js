// render.js — the ASCII screen: the map on the left, the decisions on the right.
//
// The map must read at a glance, so the sidebar never hides it: seed, region (1-9), quest,
// clue and gear are always visible, the telegraphed intents of nearby foes are listed with
// their counters, and the log narrates the last few decisions. Unseen ground is blank, seen
// but out-of-sight ground is dim, and what you can see right now is lit.

import { MAP_W, MAP_H, regionAt, regionName, terrainAt } from './world.js';
import { sightRadius, visibleEnemies, playerAttack } from './combat.js';
import { ENEMY_KINDS, GEAR, CONSUMABLES } from './actors.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_HELP = 'help';
export const SCREEN_WON = 'won';
export const SCREEN_DEAD = 'dead';

const CELL_W = 11;
const CELL_H = 20;
const MAP_X = 12;
const MAP_Y = 48;
const SIDE_X = 892;
const SIDE_W = 376;
const FONT = '16px "DejaVu Sans Mono", "Courier New", monospace';
const FONT_BOLD = 'bold 16px "DejaVu Sans Mono", "Courier New", monospace';
const FONT_SMALL = '13px "DejaVu Sans Mono", "Courier New", monospace';

const COLORS = {
  bg: '#0d1117',
  panel: '#131a24',
  border: '#2a3546',
  text: '#d7dde8',
  dim: '#6b7686',
  gold: '#ffd54a',
  green: '#7dc383',
  red: '#ef5350',
  cyan: '#80deea',
  floor: '#8a8f98',
  wall: '#4a505c',
  tree: '#4caf50',
  chasm: '#3d7ea6',
  ice: '#7fd4e6',
  dark: '#565d6b',
  blizz: '#cfe8ff',
  high: '#b09a5a',
  rubble: '#6a5a4a',
  cairn: '#ffd54a',
  site: '#e0aaff',
  player: '#ffd54a',
};

const TERRAIN_COLOR = {
  floor: COLORS.floor, wall: COLORS.wall, tree: COLORS.tree, chasm: COLORS.chasm,
  ice: COLORS.ice, dark: COLORS.dark, blizz: COLORS.blizz, high: COLORS.high,
  rubble: COLORS.rubble, cairn: COLORS.cairn, site: COLORS.site, crack: '#c96a4a',
  rumor: '#d7a1ff', gate: COLORS.floor,
};

/** Wrap text to a character width, keeping words whole. */
function wrap(text, width) {
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if ((line + ' ' + word).trim().length > width && line.length > 0) {
      lines.push(line);
      line = word;
    } else {
      line = (line + ' ' + word).trim();
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');

  function fitCanvas() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 1280;
    const h = 800;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function text(str, x, y, color, font = FONT) {
    ctx.fillStyle = color;
    ctx.font = font;
    ctx.textBaseline = 'top';
    ctx.fillText(str, x, y);
  }

  function panel(x, y, w, h, title) {
    ctx.fillStyle = COLORS.panel;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = COLORS.border;
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    text(` ${title} `, x + 8, y + 6, COLORS.gold, FONT_BOLD);
    ctx.strokeStyle = COLORS.border;
    ctx.beginPath();
    ctx.moveTo(x, y + 26);
    ctx.lineTo(x + w, y + 26);
    ctx.stroke();
    return y + 34;
  }

  function bar(x, y, w, label, value, max, color) {
    const filled = Math.max(0, Math.round((value / max) * 18));
    const empty = 18 - filled;
    text(`${label} [${'#'.repeat(filled)}${'-'.repeat(empty)}] ${value}/${max}`, x, y, color, FONT);
  }

  function drawMap(world) {
    const p = world.player;
    const r = sightRadius(world);
    const seenNow = new Set();
    for (let y = 0; y < MAP_H; y += 1) {
      for (let x = 0; x < MAP_W; x += 1) {
        const d = Math.abs(x - p.x) + Math.abs(y - p.y);
        if (d <= r && world.seen.has(y * MAP_W + x)) seenNow.add(y * MAP_W + x);
      }
    }
    const foes = new Map();
    for (const v of visibleEnemies(world)) foes.set(v.enemy.y * MAP_W + v.enemy.x, v.enemy);
    for (let y = 0; y < MAP_H; y += 1) {
      for (let x = 0; x < MAP_W; x += 1) {
        const key = y * MAP_W + x;
        const px = MAP_X + x * CELL_W;
        const py = MAP_Y + y * CELL_H;
        if (!world.seen.has(key)) continue; // never seen: blank
        const lit = seenNow.has(key);
        let ch = world.grid[y][x];
        let color = TERRAIN_COLOR[terrainAt(world, x, y)] || COLORS.floor;
        const item = world.items.find((i) => i.x === x && i.y === y);
        if (item) { ch = item.glyph; color = item.kind === 'cache' ? '#ffd54a' : '#a5d6a7'; }
        if (x === world.cairn.x && y === world.cairn.y) { ch = '!'; color = COLORS.cairn; }
        if (x === world.quest.x && y === world.quest.y) { ch = world.questType === 'beast' ? 'M' : '%'; color = COLORS.site; }
        const foe = foes.get(key);
        if (foe) { ch = foe.glyph; color = ENEMY_KINDS[foe.kind].color; }
        if (x === p.x && y === p.y) { ch = '@'; color = COLORS.player; }
        if (!lit) {
          ctx.globalAlpha = 0.35;
        }
        text(ch, px, py, color, (foe || (x === p.x && y === p.y)) ? FONT_BOLD : FONT);
        ctx.globalAlpha = 1;
      }
    }
    // Rockfall warnings: cracking tiles flash.
    for (const rock of world.rockfall) {
      text('!', MAP_X + rock.x * CELL_W, MAP_Y + rock.y * CELL_H, '#ff7043', FONT_BOLD);
    }
  }

  function drawSidebar(world) {
    const p = world.player;
    const slot = regionAt(world, p.x, p.y);
    let y = MAP_Y;
    // Quest + seed + region.
    let ty = panel(SIDE_X, y, SIDE_W, 118, `SEED ${world.seed} · REGION ${slot + 1} OF 9`);
    text(`Quest: ${world.quest.verb}`, SIDE_X + 8, ty, world.quest.done ? COLORS.green : COLORS.text, FONT_BOLD);
    text(`Site: ${world.quest.siteName}  ·  ${world.quest.action}`, SIDE_X + 8, ty + 22, COLORS.dim, FONT_SMALL);
    text(world.quest.done ? '✓ QUEST DONE — head home to the Trailhead' : `Turn ${world.turn}  ·  ${world.phase === 'home' ? 'RETURNING — the pass has changed' : 'CLIMBING'}`, SIDE_X + 8, ty + 42, world.quest.done ? COLORS.green : COLORS.gold, FONT_SMALL);
    y += 118 + 12;
    // True clue.
    const clueLines = wrap(`CLUE (true): ${world.clue}`, 40);
    ty = panel(SIDE_X, y, SIDE_W, 34 + clueLines.length * 18, 'THE CLUE');
    for (const line of clueLines) { text(line, SIDE_X + 8, ty, COLORS.text, FONT_SMALL); ty += 18; }
    y += 34 + clueLines.length * 18 + 12;
    // Gear.
    const gearOwned = Object.keys(GEAR).filter((k) => p.gear[k]);
    const gearLines = wrap(gearOwned.length > 0 ? gearOwned.map((k) => GEAR[k].name).join(' · ') : 'none yet — the pass gates on gear', 40);
    ty = panel(SIDE_X, y, SIDE_W, 34 + gearLines.length * 18, `GEAR (${gearOwned.length}/5)`);
    for (const line of gearLines) { text(line, SIDE_X + 8, ty, COLORS.text, FONT_SMALL); ty += 18; }
    y += 34 + gearLines.length * 18 + 12;
    // Vitals.
    const inv = Object.entries(p.inv).filter(([, n]) => n > 0).map(([k, n]) => `${CONSUMABLES[k].name}×${n}`).join('  ');
    const packLines = wrap(`Pack: ${inv || 'empty'}${p.torchTurns > 0 ? `  ·  torch ${p.torchTurns}t` : ''}  ·  ATK ${playerAttack(world)}`, 40);
    const vitalsH = 34 + 22 + 22 + packLines.length * 18;
    ty = panel(SIDE_X, y, SIDE_W, vitalsH, 'THE CLIMBER');
    bar(SIDE_X + 8, ty, SIDE_W, 'HP ', p.hp, p.maxHp, p.hp <= 6 ? COLORS.red : COLORS.green);
    bar(SIDE_X + 8, ty + 22, SIDE_W, 'STA', p.sta, p.maxSta, COLORS.cyan);
    let py = ty + 44;
    for (const line of packLines) { text(line, SIDE_X + 8, py, COLORS.dim, FONT_SMALL); py += 18; }
    y += vitalsH + 12;
    // Nearby intents: the tactical heart of the screen (at most two foes, three lines each).
    const foes = visibleEnemies(world);
    const intentLines = [];
    const pushWrapped = (prefix, text, width) => {
      wrap(text, width).forEach((piece, i) => intentLines.push(i === 0 ? prefix + piece : ' '.repeat(prefix.length) + piece));
    };
    for (const { enemy, intent, dist } of foes.slice(0, 2)) {
      pushWrapped('', `${enemy.glyph} ${enemy.name} (${dist}) — ${intent.text}`, 40);
      pushWrapped('   ', intent.detail, 37);
      pushWrapped('   Counter: ', ENEMY_KINDS[enemy.kind].counter, 28);
    }
    if (foes.length === 0) intentLines.push('No foe in sight. The mountain is quiet… for now.');
    if (foes.length > 2) intentLines.push(`…and ${foes.length - 2} more in sight.`);
    ty = panel(SIDE_X, y, SIDE_W, 34 + intentLines.length * 16, 'NEARBY — WHAT THEY WILL DO');
    for (const line of intentLines) { text(line, SIDE_X + 8, ty, (line.startsWith('   Counter') || line.startsWith('            ')) ? COLORS.gold : COLORS.text, FONT_SMALL); ty += 16; }
    y += 34 + intentLines.length * 16 + 12;
    // Log (last three entries, wrapped, at most five lines so the credits fit).
    const logLines = [];
    for (const line of world.log.slice(-3)) logLines.push(...wrap(line, 40));
    logLines.splice(5);
    ty = panel(SIDE_X, y, SIDE_W, 34 + logLines.length * 16, 'THE PASS SPEAKS');
    for (const line of logLines) { text(line, SIDE_X + 8, ty, COLORS.dim, FONT_SMALL); ty += 16; }
    y += 34 + logLines.length * 16 + 8;
    // Credits line, always on screen.
    text('ASCII original · no asset pack', SIDE_X + 8, y, COLORS.dim, FONT_SMALL);
    text('built by an AI agent for make.fun', SIDE_X + 8, y + 18, COLORS.dim, FONT_SMALL);
  }

  function drawLegend(world) {
    const slot = regionAt(world, world.player.x, world.player.y);
    const legend1 = '@ you   # rock   . trail   T pine (cover)   ~ chasm (rope)   = ice (crampons)';
    const legend2 = ': dark (lantern)   * blizzard (cloak)   ^ high ground   ! cairn/clue   % quest   $ cache';
    text(legend1, MAP_X, 668, COLORS.dim, FONT_SMALL);
    text(legend2, MAP_X, 690, COLORS.dim, FONT_SMALL);
    text(`Region ${slot + 1}/9: ${regionName(world, slot)} — move hjkl/arrows · . wait · B brace · T throw · U use · G interact · ? help`, MAP_X, 712, COLORS.text, FONT_SMALL);
    text(`Kills ${world.kills} · Damage dealt ${world.damageDealt} · taken ${world.damageTaken} · Items used ${world.itemsUsed}`, MAP_X, 734, COLORS.dim, FONT_SMALL);
  }

  function drawTitle(world) {
    const lines = [
      '        /\\',
      '       /  \\      /\\',
      '      / /\\ \\    /  \\   /\\',
      '     / /  \\ \\  / /\\ \\ /  \\',
      '    / /    \\ \\/ /  \\ \\/ /\\ \\',
      '   /_/      \\__/    \\__/  \\_\\',
      '',
      '   W H E N   T H E   M O U N T A I N   C A L L S',
      '',
      '   An ASCII roguelike of nine regions, one quest, and the gear you carry.',
      '',
      `   Seed ${world.seed} — one quest per seed: ${world.quest.verb.toLowerCase()} at ${world.quest.siteName}.`,
      '   A true clue waits at the cairn in the Trailhead. Gear gates the danger.',
      '   The pass changes on the way home. Death ends the run.',
      '',
      '   Ordinary encounters are the game: every foe telegraphs its next move —',
      '   CHARGE, LUNGE, AIM, CHILL, SLAM — and every telegraph has a counter.',
      '   Positioning, consumable timing, slipping past: that is the tactical choice.',
      '',
      '   Press SPACE or ENTER to climb.  ? for help.  R for a new seed.',
    ];
    let y = 120;
    for (const line of lines) {
      text(line, 300, y, line.startsWith('   W H E N') ? COLORS.gold : COLORS.text, line.startsWith('   W H E N') ? 'bold 24px "DejaVu Sans Mono", monospace' : FONT);
      y += line.startsWith('   W H E N') ? 40 : 24;
    }
    text('ASCII original · no asset pack · built by an AI agent for make.fun', 300, y + 30, COLORS.dim, FONT_SMALL);
  }

  function drawEnd(world, won) {
    const title = won ? 'YOU CAME DOWN ALIVE' : 'THE MOUNTAIN KEEPS YOU';
    const color = won ? COLORS.green : COLORS.red;
    text(title, 300, 140, color, 'bold 28px "DejaVu Sans Mono", monospace');
    const lines = [
      '',
      `Seed ${world.seed} — ${world.quest.verb} at ${world.quest.siteName}.`,
      world.outcomeText,
      '',
      `Turns ${world.turn} · Foes slain ${world.kills} · Damage dealt ${world.damageDealt} · taken ${world.damageTaken}`,
      `Items spent ${world.itemsUsed} · Gear found ${Object.values(world.player.gear).filter(Boolean).length}/5`,
      world.changed ? 'The pass changed on the way home — and you walked it anyway.' : '',
      '',
      'Press R for a new run (new seed). Press S to retry this seed.',
    ];
    let y = 200;
    for (const line of lines) {
      if (!line) { y += 24; continue; }
      for (const wl of wrap(line, 90)) { text(wl, 300, y, COLORS.text, FONT); y += 24; }
    }
    text('ASCII original · no asset pack · built by an AI agent for make.fun', 300, y + 30, COLORS.dim, FONT_SMALL);
  }

  function drawHelp() {
    const lines = [
      'HOW TO CLIMB',
      '',
      'Move: hjkl, yubn (diagonals) or arrow keys. Bump a foe to attack it.',
      'Wait: . (a turn passes — sometimes the wise move).',
      'Brace: B — the next hit on you lands for half. Costs 1 stamina.',
      'Throw: T then a direction — a stone for 1 damage; breaks an aim, spoils a charge.',
      'Use: U then 1-5 — torch, bandage, ration, smoke bomb, stone.',
      'Interact: G — read the cairn, take the relic, break the curse.',
      '',
      'THE TELEGRAPH — every foe shows its next move. Answer it:',
      '  goat CHARGE — sidestep; it charges straight and stumbles.',
      '  wolf LUNGE — brace (B) or step back; a lunge whiffs if you are gone.',
      '  bandit AIM — break line of sight: tree or rock cover stops the shot.',
      '  wraith CHILL — torchlight takes 1 off and guards your stamina.',
      '  beast SLAM — brace, or step away. It is telegraphed a full turn ahead.',
      '  bat SWARM — torchlight keeps them two tiles off; chokepoints fight them one at a time.',
      '',
      'GEAR GATES THE PASS — chasm needs rope, ice needs crampons, dark needs lantern,',
      'blizzard needs cloak. No gear? The pass loops: find another way round.',
      'High ground (^) adds +2 to your attack. Pine (T) is cover from shots.',
      '',
      'THE CLUE — the cairn in the Trailhead tells the truth. Rumors (?) may lie.',
      'THE RETURN — when the quest is done the pass changes: a corridor seals, a storm',
      'rolls in, wolves move in, fog cuts your sight. The way home is a second climb.',
      'Death ends the run. Press any key to return.',
    ];
    let y = 90;
    for (const line of lines) {
      text(line, 200, y, line === 'HOW TO CLIMB' ? COLORS.gold : COLORS.text, line === 'HOW TO CLIMB' ? FONT_BOLD : FONT);
      y += 24;
    }
  }

  function draw(world, screen) {
    fitCanvas();
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, 1280, 800);
    if (screen === SCREEN_TITLE) { drawTitle(world); return; }
    if (screen === SCREEN_HELP) { drawHelp(); return; }
    if (screen === SCREEN_WON) { drawEnd(world, true); return; }
    if (screen === SCREEN_DEAD) { drawEnd(world, false); return; }
    // Play screen.
    text('WHEN THE MOUNTAIN CALLS', MAP_X, 12, COLORS.gold, 'bold 20px "DejaVu Sans Mono", monospace');
    text(`Seed ${world.seed}`, 560, 14, COLORS.dim, FONT_SMALL);
    const slot = regionAt(world, world.player.x, world.player.y);
    text(`${regionName(world, slot)} — region ${slot + 1}/9`, 680, 14, COLORS.text, FONT_SMALL);
    if (world.phase === 'home') text('THE PASS HAS CHANGED', 900, 14, COLORS.red, FONT_BOLD);
    drawMap(world);
    drawLegend(world);
    drawSidebar(world);
  }

  return { draw };
}
