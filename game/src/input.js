// input.js — keyboard (and mouse) turns.
//
// One key, one turn: hjkl or arrows to move (bump to attack), . to wait, B to brace, T then
// a direction to throw, U then a digit to use an item, G to interact, ? for help, R for a new
// run on an end screen. Mouse: click an adjacent tile to step or strike there; click a pack
// item in the sidebar to use it. Nothing here advances the world — main.js owns the loop.

import { dirForKey } from './combat.js';

export const ACTION_CONFIRM = 1;
export const ACTION_HELP = 2;
export const ACTION_RESTART = 4;
export const ACTION_RETRY_SEED = 8;

/** The consumable keys, in pack order. */
export const USE_KEYS = ['1', '2', '3', '4', '5'];
export const USE_KINDS = ['torch', 'bandage', 'ration', 'smoke', 'stone'];

export function createInput(canvas, onKey) {
  let throwPending = false;
  let usePending = false;

  function handleKey(event) {
    const key = event.key;
    if (key === '?' || (key === '/' && event.shiftKey)) {
      onKey({ type: 'help' });
      event.preventDefault();
      return;
    }
    if (key === 'r' || key === 'R') {
      onKey({ type: 'restart' });
      event.preventDefault();
      return;
    }
    if (key === 's' || key === 'S') {
      onKey({ type: 'retry' });
      event.preventDefault();
      return;
    }
    if (throwPending) {
      const dir = dirForKey(key);
      throwPending = false;
      if (dir) onKey({ type: 'throw', dx: dir[0], dy: dir[1] });
      else onKey({ type: 'cancel' });
      event.preventDefault();
      return;
    }
    if (usePending) {
      usePending = false;
      const idx = USE_KEYS.indexOf(key);
      if (idx >= 0) onKey({ type: 'use', kind: USE_KINDS[idx] });
      else onKey({ type: 'cancel' });
      event.preventDefault();
      return;
    }
    if (key === 't' || key === 'T') { throwPending = true; onKey({ type: 'aim' }); event.preventDefault(); return; }
    if (key === 'u' || key === 'U') { usePending = true; onKey({ type: 'choose' }); event.preventDefault(); return; }
    if (key === 'g' || key === 'G') { onKey({ type: 'interact' }); event.preventDefault(); return; }
    if (key === 'b' || key === 'B') { onKey({ type: 'brace' }); event.preventDefault(); return; }
    if (key === '.' || key === ' ') { onKey({ type: 'wait' }); event.preventDefault(); return; }
    if (key === 'Enter') { onKey({ type: 'confirm' }); event.preventDefault(); return; }
    const dir = dirForKey(key);
    if (dir) {
      onKey({ type: 'move', dx: dir[0], dy: dir[1] });
      event.preventDefault();
    }
  }

  function handleClick(event) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left - 12) / 11);
    const y = Math.floor((event.clientY - rect.top - 48) / 20);
    onKey({ type: 'click', x, y });
  }

  window.addEventListener('keydown', handleKey);
  canvas.addEventListener('click', handleClick);
}
