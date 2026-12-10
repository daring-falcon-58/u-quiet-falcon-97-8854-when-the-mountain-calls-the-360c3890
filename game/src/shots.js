// shots.js — the four screenshot scenes behind ?shot=cover|encounter|return|outcome.
//
// Each scene plays the real rules forward from a fresh world on the scene's fixed seed, steered
// by the autopilot — so every frame is what a real run looks like at that moment, and the same
// seed always stages the same frame. No scene is posed by hand: the pilot walks the pass, the
// encounters happen, and the shot stops when the moment it wants is true.

import { playPilot, pilotTurn } from './pilot.js';
import { visibleEnemies } from './combat.js';
import { regionAt } from './world.js';

/**
 * Stage the named scene on `world` (already created from the scene's seed) and return the
 * screen the renderer should paint over it. Unknown names stage the cover.
 *
 * cover:     mid-climb, a few regions in, an enemy in sight, gear already found.
 * encounter: an ordinary encounter at its decision point — a foe adjacent, telegraph showing,
 *            the player in a corridor where the choice (brace / step back / sidestep) matters.
 * return:    the quest done and the pass changed — sealed corridor behind, storm ahead, the
 *            climber heading home through new wolves.
 * outcome:   the run finished — the victory screen with the full run report.
 */
export function stageShot(name, world) {
  if (name === 'encounter') {
    // Play until a foe stands adjacent with a telegraphed attack, or 400 turns pass.
    playPilot(world, 400, (w) => {
      if (w.outcome) return true;
      return visibleEnemies(w).some((v) => v.dist === 1 && ['lunge', 'slam', 'charge', 'aim', 'shoot', 'chill'].includes(v.intent.move));
    });
    return { screen: 'play', note: 'encounter' };
  }
  if (name === 'return') {
    // Play until the quest is done and the climber has walked back into the middle of the
    // pass — far enough that the changed pass is around them (storm tiles, new wolves, the
    // sealed corridor behind), not just announced in the log.
    let homeTurns = 0;
    playPilot(world, 800, (w) => {
      if (w.outcome) return true;
      if (w.phase === 'home') {
        homeTurns += 1;
        const slot = regionAt(w, w.player.x, w.player.y);
        return homeTurns >= 20 && slot >= 2 && slot <= 6;
      }
      return false;
    });
    return { screen: 'play', note: 'return' };
  }
  if (name === 'outcome') {
    // Play the whole run to its end.
    playPilot(world, 1500, (w) => Boolean(w.outcome));
    return { screen: world.outcome === 'won' ? 'won' : 'dead', note: 'outcome' };
  }
  // cover: a solid stretch of the climb — gear found, a region or two crossed, foes in sight.
  playPilot(world, 90, (w) => Boolean(w.outcome));
  return { screen: 'play', note: 'cover' };
}
