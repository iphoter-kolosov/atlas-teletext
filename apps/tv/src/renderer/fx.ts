/**
 * Channel-change noise effect.
 *
 * REQ-FX-001: brief signal-noise effect, ≤ 250 ms.
 * REQ-FX-002: never blocks user input.
 * REQ-FX-003: skipped when prefers-reduced-motion is set.
 */

/** Total duration of the effect in milliseconds. */
const EFFECT_DURATION_MS = 200;

/**
 * Play the channel-change noise effect on a canvas.
 *
 * @param canvas         The canvas to paint the effect on.
 * @param onDone         Called when the effect finishes (or immediately if reduced motion).
 * @param reducedMotion  True to skip the effect (REQ-FX-003).
 */
export function playChannelChange(
  canvas: HTMLCanvasElement,
  onDone: () => void,
  reducedMotion: boolean
): void {
  if (reducedMotion) {
    // Skip effect entirely: call onDone synchronously (REQ-FX-003).
    onDone();
    return;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    onDone();
    return;
  }

  // ctx is narrowed to non-null here. Assign to a const so nested closures
  // below retain the non-null type without needing re-assertion.
  const safeCtx: CanvasRenderingContext2D = ctx;

  const w = canvas.width;
  const h = canvas.height;

  // Phase 1: two frames of random colour noise.
  function noiseFrame(remaining: number, callback: () => void): void {
    const imageData = safeCtx.createImageData(w, h);
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = (Math.random() * 256) | 0;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    safeCtx.putImageData(imageData, 0, 0);

    if (remaining > 1) {
      requestAnimationFrame(() => noiseFrame(remaining - 1, callback));
    } else {
      requestAnimationFrame(callback);
    }
  }

  // Phase 2: fade from black over ~100 ms.
  function fadeFromBlack(startTime: number): void {
    const elapsed = performance.now() - startTime;
    const fadeDuration = EFFECT_DURATION_MS / 2;

    if (elapsed >= fadeDuration) {
      // Effect complete.
      safeCtx.clearRect(0, 0, w, h);
      onDone();
      return;
    }

    const progress = elapsed / fadeDuration;
    const alpha = 1 - progress; // start opaque, fade to transparent

    safeCtx.fillStyle = `rgba(0,0,0,${alpha.toFixed(3)})`;
    safeCtx.fillRect(0, 0, w, h);

    requestAnimationFrame(() => fadeFromBlack(startTime));
  }

  // Start with noise frames, then fade.
  noiseFrame(2, () => {
    const startTime = performance.now();
    fadeFromBlack(startTime);
  });
}

/**
 * Detect whether the user has requested reduced motion.
 * Safe to call in non-browser environments (returns false).
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
