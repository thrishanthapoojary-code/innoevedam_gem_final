export interface ScatterVector {
  x: number;
  y: number;
  rotate: number;
  scale: number;
  delay: number;
  blur: number;
}

export interface ScrollDispersionFrame {
  tx: number;
  ty: number;
  rotate: number;
  scale: number;
  opacity: number;
  blur: number;
  aligned: boolean;
}

/**
 * Mulberry32 deterministic PRNG used to derive organic, non-repeating scatter
 * vectors from a per-session random seed + element index.
 */
function seededRandom(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates an organic randomized scatter trajectory for a dashboard glass
 * element so opening the workspace brings elements in from unique scattered
 * angles and springs them smoothly into crisp grid alignment.
 */
export function generateScatterVector(
  sessionSeed: number,
  index: number,
  intensity = 1
): ScatterVector {
  const clampedIntensity = Math.max(0.25, Math.min(2.2, intensity));
  const mixedSeed =
    ((sessionSeed * 2654435761) ^ ((index + 1) * 2246822519)) >>> 0;
  const rand = seededRandom(mixedSeed);

  const angle = rand() * Math.PI * 2;
  const radius = (34 + rand() * 58) * clampedIntensity;
  const x = Math.round(Math.cos(angle) * radius * 10) / 10;
  const y = Math.round(Math.sin(angle) * radius * 0.85 * 10) / 10;
  const rotate = Math.round(((rand() - 0.5) * 11 * clampedIntensity) * 10) / 10;
  const scale = Math.round((0.91 + rand() * 0.05) * 1000) / 1000;
  const delay = Math.round((0.03 + (index % 8) * 0.045 + rand() * 0.08) * 1000) / 1000;
  const blur = Math.round((3.5 + rand() * 4.5) * clampedIntensity * 10) / 10;

  return { x, y, rotate, scale, delay, blur };
}

/**
 * Computes compositor-only scroll-reactive alignment & dispersion transforms.
 * - Inside the focal center band (|normalizedOffset| <= 0.36), elements lock
 *   into 100% crisp alignment (tx=0, ty=0, rotate=0, scale=1, opacity=1, blur=0).
 * - Scrolling past the focal band smoothly disperses each element outward along
 *   its unique randomized vector, creating fluid align-and-disperse scroll motion.
 */
export function computeScrollDispersion(
  normalizedOffset: number,
  vector: ScatterVector,
  strength = 1
): ScrollDispersionFrame {
  const clampedStrength = Math.max(0, Math.min(1.6, strength));
  const absOffset = Math.abs(normalizedOffset);
  const alignDeadzone = 0.36;

  if (absOffset <= alignDeadzone || clampedStrength === 0) {
    return {
      tx: 0,
      ty: 0,
      rotate: 0,
      scale: 1,
      opacity: 1,
      blur: 0,
      aligned: true,
    };
  }

  const rawProgress = Math.min(1, (absOffset - alignDeadzone) / 0.82);
  // Smooth cubic ramp so transitions out of alignment feel fluid, never snappy
  const eased = rawProgress * rawProgress * (3 - 2 * rawProgress);
  const directionSign = normalizedOffset >= 0 ? 1 : -1;

  const tx = Math.round(vector.x * 0.62 * eased * clampedStrength * 10) / 10;
  const ty =
    Math.round(
      (Math.abs(vector.y) * 0.42 + 18) * directionSign * eased * clampedStrength * 10
    ) / 10;
  const rotate =
    Math.round(vector.rotate * 0.65 * eased * clampedStrength * 10) / 10;
  const scale =
    Math.round((1 - 0.065 * eased * clampedStrength) * 1000) / 1000;
  const opacity =
    Math.round(Math.max(0.28, 1 - 0.56 * eased * clampedStrength) * 1000) / 1000;
  const blur = Math.round(eased * 3.2 * clampedStrength * 10) / 10;

  return {
    tx,
    ty,
    rotate,
    scale,
    opacity,
    blur,
    aligned: false,
  };
}
