// actors.js — who lives in the pass: the adventurer, the six ordinary foes and the quest beast.
//
// The whole point of this file is the telegraph. Every enemy declares its next move one turn
// ahead — CHARGE, LUNGE, AIM, CHILL, SLAM, SWARM — and every telegraph has a named counter:
// sidestep a charge, brace or step back from a lunge, break line of sight on an aim, light a
// torch against a chill. An ordinary encounter is a decision because the enemy tells you what
// it is about to do and the pass gives you somewhere to stand while it does it.

/** The adventurer's starting shape. Gear and consumables are added by the world. */
export const PLAYER_BASE = {
  glyph: '@',
  hp: 24,
  maxHp: 24,
  sta: 10,
  maxSta: 10,
  atk: 4,
  sight: 8,
};

/** Enemy kinds. `counter` is the move the game teaches against the telegraph. */
export const ENEMY_KINDS = {
  goat: {
    glyph: 'g', name: 'mountain goat', hp: 6, atk: 2, color: '#d7ccc8',
    telegraph: 'CHARGE', counter: 'sidestep — it charges straight, stumbles',
    desc: 'Lowers its head and charges two tiles in a straight line. Step aside and it stumbles, losing a turn.',
  },
  wolf: {
    glyph: 'w', name: 'grey wolf', hp: 6, atk: 3, color: '#ff8a65',
    telegraph: 'LUNGE', counter: 'brace (B) or step back — a lunge whiffs',
    desc: 'Circles one turn, then lunges. A braced adventurer takes half; a moved one takes nothing.',
  },
  bat: {
    glyph: 'b', name: 'cave bat', hp: 2, atk: 1, color: '#b39ddb',
    telegraph: 'SWARM', counter: 'torchlight scares them off',
    desc: 'Weak alone, dangerous in a dark swarm. Torchlight keeps them two tiles away.',
  },
  bandit: {
    glyph: 'B', name: 'pass bandit', hp: 6, atk: 2, color: '#ef5350',
    telegraph: 'AIM', counter: 'cover (tree/rock) stops the shot',
    desc: 'Aims one turn, shoots the next (range 2-5). Cover or closing to melee ruins the shot.',
  },
  wraith: {
    glyph: 'W', name: 'ice wraith', hp: 8, atk: 2, color: '#80deea',
    telegraph: 'CHILL', counter: 'torchlight takes 1 off the chill',
    desc: 'Its chill bites through a brace and drains stamina. Torchlight is the answer.',
  },
  beast: {
    glyph: 'M', name: 'the beast of the pass', hp: 14, atk: 3, color: '#ff5252',
    telegraph: 'SLAM', counter: 'brace (B) halves it; high ground +2',
    desc: 'The quest beast. Its slam is telegraphed a full turn ahead — never a surprise.',
  },
};

/** The gear that gates the pass. Each one opens a terrain and each one has a trade-off. */
export const GEAR = {
  rope: { name: 'climbing rope', glyph: 'r', desc: 'Cross a chasm (~). Without it the chasm is a wall — find another way round.' },
  crampons: { name: 'crampons', glyph: 'c', desc: 'Walk ice (=) without sliding. Without them you slide two tiles and cannot brace.' },
  lantern: { name: 'storm lantern', glyph: 'l', desc: 'Light the dark hollow (:). Without it you see one tile and strike at -2.' },
  cloak: { name: 'wool cloak', glyph: 'k', desc: 'Stand in a blizzard (*) without losing stamina. Without it every turn in the wind costs 1.' },
  pick: { name: 'climbing pick', glyph: 'p', desc: 'Weapon: +2 attack. From high ground (^) you strike for +2 more.' },
};

/** Consumables. Every one is a decision about timing: now, or saved for worse. */
export const CONSUMABLES = {
  torch: { name: 'torch', glyph: 't', desc: 'Light: +2 sight, bats keep their distance, -1 to a wraith chill. Burns 20 turns.' },
  bandage: { name: 'bandage', glyph: '+', desc: 'Heal 8 HP. Spend it now, or bleed and save it for the way home.' },
  ration: { name: 'ration', glyph: '%', desc: 'Restore 5 stamina. Stamina is your brace and your blizzard fund.' },
  smoke: { name: 'smoke bomb', glyph: 'o', desc: 'Enemies within 3 tiles lose you for 3 turns — slip past instead of fighting.' },
  stone: { name: 'throwing stone', glyph: '*', desc: 'Throw for 1 damage. Breaks a bandit aim, spoils a goat charge.' },
};

/**
 * The intent an enemy shows this turn. `move` is what it will do when its turn comes; the
 * player has exactly one action to answer it before it lands. `clearLine` is passed in by
 * the caller (combat.js) so this file stays free of the world module's imports.
 */
export function intentFor(enemy, world, clearLine) {
  const p = world.player;
  const d = Math.abs(enemy.x - p.x) + Math.abs(enemy.y - p.y);
  switch (enemy.kind) {
    case 'goat': {
      const lined = (enemy.x === p.x || enemy.y === p.y) && d <= 4 && clearLine(enemy.x, enemy.y, p.x, p.y);
      return lined ? { move: 'charge', text: 'CHARGE →', detail: 'charges 2 tiles straight at you' } : { move: 'approach', text: 'snorts', detail: 'paws the ground, looking for a line' };
    }
    case 'wolf': {
      if (enemy.cool > 0) return { move: 'lunge', text: 'LUNGE!', detail: 'lunges at you next turn' };
      return { move: 'circle', text: 'circles…', detail: 'circles — it lunges next turn' };
    }
    case 'bat': {
      return { move: 'swarm', text: 'SWARM', detail: 'they close in from all sides' };
    }
    case 'bandit': {
      if (d >= 2 && d <= 5 && clearLine(enemy.x, enemy.y, p.x, p.y)) {
        if (enemy.cool > 0) return { move: 'shoot', text: 'SHOOTS!', detail: 'fires — break line of sight or close in' };
        return { move: 'aim', text: 'AIM…', detail: 'aims — it shoots next turn' };
      }
      return { move: 'approach', text: 'closes in', detail: 'closes to melee range' };
    }
    case 'wraith': {
      if (d <= 2) return { move: 'chill', text: 'CHILL!', detail: 'a cold wave hits you next turn' };
      return { move: 'approach', text: 'drifts closer', detail: 'drifts closer, cold gathering' };
    }
    case 'beast': {
      // The beast only rears when it can reach you; from farther off it closes in.
      if (d > 1) return { move: 'approach', text: 'stalks closer', detail: 'stalks closer — meet it or make it come to you' };
      if (enemy.cool > 0) return { move: 'slam', text: 'SLAM!', detail: 'a crushing blow lands next turn' };
      return { move: 'rear', text: 'rears up…', detail: 'rears up — it slams next turn' };
    }
    default:
      return { move: 'approach', text: '…', detail: '' };
  }
}

/** Make an enemy of a kind at a tile, with its own telegraph clock. */
export function makeEnemy(kind, x, y) {
  const def = ENEMY_KINDS[kind];
  return { kind, glyph: def.glyph, name: def.name, x, y, hp: def.hp, maxHp: def.hp, atk: def.atk, cool: 0, state: 'unaware', smoky: 0, stumbled: 0 };
}
