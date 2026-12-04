/**
 * C2 performance estimate for the acceptance device.
 *
 * The number is an estimate from the merged-mesh totals, not a measurement: the
 * slice caps itself at a draw call / triangle budget so the real product stays
 * viable on integrated graphics. The capture writes it to `canvas.dataset.c2Stats`
 * and the wave report quotes it.
 */

export const HD520_BUDGET = {
  drawCalls: 120,
  triangles: 450_000,
  realLights: 6,
  shadowResolution: 1024,
  targetFps: 45,
} as const;

export type PerfVerdict = 'ok' | 'tight' | 'over';

export interface PerfEstimate {
  drawCalls: number;
  triangles: number;
  lights: number;
  verdict: PerfVerdict;
  budget: typeof HD520_BUDGET;
}

/** Ratios at which a healthy scene starts to look risky on the target device. */
const TIGHT_FRACTION = 0.85;

/**
 * Classifies the built slice against the budget.
 *
 * `over` means the frame is outside the budget and must be reduced; `tight`
 * means it is inside but close enough that new detail will not fit for free.
 */
export function estimatePerf(
  built: { drawCalls: number; triangles: number },
  lights: number,
): PerfEstimate {
  const { drawCalls, triangles } = built;
  const pressure = Math.max(
    drawCalls / HD520_BUDGET.drawCalls,
    triangles / HD520_BUDGET.triangles,
    lights / HD520_BUDGET.realLights,
  );
  const verdict: PerfVerdict = pressure > 1 ? 'over' : pressure >= TIGHT_FRACTION ? 'tight' : 'ok';
  return { drawCalls, triangles, lights, verdict, budget: HD520_BUDGET };
}

/**
 * The device and quality assumptions behind the budget. Kept in code because the
 * slice review folder is the only place this ships with the slice.
 *
 * Prop cost of the shared CC0 set, counted per instance: tree ~6.3k triangles
 * (x3), street lamp 426 (x2), round table 744 (x2), chair 216 (x4).
 */
export const PERF_NOTE =
  'Intel HD 520 · 1366x768 · WebGL2 · High tier (TAA upscale 0.75, SSAO 0.5, ' +
  'bloom, volumetric fog) · <=6 dynamic point lights · 1024-2048 shadow map · ' +
  'budget <=120 draw calls / <=450k triangles · includes CC0 props: 3 trees ' +
  '(~18.9k tris), 2 lamps (852), 2 tables (1.5k), 4 chairs (864) · target ~45 fps';
