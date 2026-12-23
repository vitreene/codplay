/** FNV-1a 32-bit hash of the joined parts: one stable seed for one authored identity. */
export function seedFrom(...parts: readonly (string | number)[]): number {
  const text = parts.join('|')
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash >>> 0
}

/** Mulberry32: a small deterministic generator returning values in [0, 1). */
export function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = state
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Gaussian-like random value between `start` and `end` with skew, as in
 * TalkingHead `gaussianRandom` (l. 2371-2375) with an injected generator.
 */
export function gaussianRandom(
  rng: () => number,
  start: number,
  end: number,
  skew = 1,
  samples = 5,
): number {
  let sum = 0
  for (let index = 0; index < samples; index += 1) sum += rng()
  return start + Math.pow(sum / samples, skew) * (end - start)
}
