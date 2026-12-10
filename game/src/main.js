// main.js — boot and the one loop.
//
// ?seed=N fixes the run. ?shot=cover|encounter|return|outcome (with &seed=N) stages that scene
// instead of running the loop, paints it and sets window.__shotReady for a screenshot — the
// scene is a real run played forward by the autopilot, never a posed picture. Otherwise the
// game runs on keyboard turns: title, play, help, and the run's end, won or dead.
//
// The engine (rng, world, actors, combat, pilot) never touches the DOM, so it can be driven
// headlessly; only this file and render.js know about the browser.

import { createWorld } from './world.js';
import { createRandom } from './rng.js';
import { playerAct, enemyAt, updateSeen } from './combat.js';
import { createRenderer, SCREEN_TITLE, SCREEN_PLAY, SCREEN_HELP, SCREEN_WON, SCREEN_DEAD } from './render.js';
import { createInput } from './input.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(seed);
const renderer = createRenderer(canvas);
updateSeen(world);
world.log.push(`Seed ${seed}. Quest: ${world.quest.verb} — ${world.quest.siteName}.`);
world.log.push('Read the cairn in the Trailhead. It tells the truth.');

function announce(message) {
  status.textContent = message;
}

/** Stage a screenshot scene: play it forward, paint once, signal readiness. */
function runShot(name) {
  const scene = stageShot(name, world);
  updateSeen(world);
  renderer.draw(world, scene.screen === 'won' ? SCREEN_WON : scene.screen === 'dead' ? SCREEN_DEAD : SCREEN_PLAY);
  window.__shotReady = true;
}

function runGame() {
  let screen = SCREEN_TITLE;
  announce('When the Mountain Calls. Press Space or Enter to climb.');

  function startGame() {
    screen = SCREEN_PLAY;
    announce(`Playing. Seed ${world.seed}. ${world.quest.verb} — ${world.quest.siteName}.`);
  }

  function endGame() {
    screen = world.outcome === 'won' ? SCREEN_WON : SCREEN_DEAD;
    announce(world.outcomeText);
  }

  function newRun(newSeed) {
    const s = newSeed ? Math.floor(Math.random() * 4294967296) : seed;
    const fresh = createWorld(s);
    // Swap the world's contents in place so the renderer keeps its reference.
    for (const key of Object.keys(world)) delete world[key];
    Object.assign(world, fresh);
    updateSeen(world);
    world.log.push(`Seed ${s}. Quest: ${world.quest.verb} — ${world.quest.siteName}.`);
    screen = SCREEN_PLAY;
    announce(`A new run. Seed ${s}. ${world.quest.verb}.`);
  }

  function doAction(action) {
    if (screen === SCREEN_HELP) {
      if (action.type !== 'help') screen = SCREEN_PLAY;
      return;
    }
    if (screen === SCREEN_TITLE) {
      if (action.type === 'confirm' || action.type === 'move' || action.type === 'wait') startGame();
      else if (action.type === 'help') screen = SCREEN_HELP;
      return;
    }
    if (screen === SCREEN_WON || screen === SCREEN_DEAD) {
      if (action.type === 'restart') newRun(true);
      else if (action.type === 'retry') newRun(false);
      return;
    }
    // SCREEN_PLAY
    if (action.type === 'help') { screen = SCREEN_HELP; return; }
    if (action.type === 'restart') { newRun(true); return; }
    if (action.type === 'aim') {
      announce('Throw: pick a direction (hjkl / arrows).');
      return;
    }
    if (action.type === 'choose') {
      announce('Use: 1 torch · 2 bandage · 3 ration · 4 smoke · 5 stone.');
      return;
    }
    if (action.type === 'cancel') return;
    if (action.type === 'click') {
      const dx = action.x - world.player.x;
      const dy = action.y - world.player.y;
      if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && (dx !== 0 || dy !== 0)) {
        playerAct(world, { type: 'move', dx, dy });
      }
      return;
    }
    if (['move', 'wait', 'brace', 'throw', 'use', 'interact'].includes(action.type)) {
      playerAct(world, action);
    }
    if (world.outcome) endGame();
  }

  createInput(canvas, doAction);

  function frame() {
    requestAnimationFrame(frame);
    renderer.draw(world, screen);
  }

  // Leaving the tab does nothing to a turn-based game — the mountain waits.
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
