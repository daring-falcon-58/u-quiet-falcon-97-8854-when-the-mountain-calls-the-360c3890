// rng.js — the one source of randomness in the game.
//
// Every roll the game makes comes from a mulberry32 generator built from the run's seed, so the
// same seed always builds the same pass, the same quest and the same encounters. Nothing in the
// engine calls Math.random: a fresh seed is picked once, at new-game time in main.js, and from
// then on this module is the only dice. That is what makes a run reproducible — and what makes
// the ?shot= scenes stage the same frame every time.

/** A small, fast, seedable generator: mulberry32. Returns a float in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Create the run's dice from a seed. All helpers below close over the same stream. */
export function createRandom(seed) {
  const next = mulberry32(seed);
  return {
    seed,
    /** Float in [0, 1). */
    next,
    /** Integer in [min, max] inclusive. */
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    /** True with probability p (0..1). */
    chance(p) {
      return next() < p;
    },
    /** One element of a non-empty array, uniformly. */
    pick(array) {
      return array[Math.floor(next() * array.length)];
    },
    /** A shuffled copy of an array (Fisher-Yates, on this stream). */
    shuffle(array) {
      const out = array.slice();
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        const tmp = out[i];
        out[i] = out[j];
        out[j] = tmp;
      }
      return out;
    },
  };
}
