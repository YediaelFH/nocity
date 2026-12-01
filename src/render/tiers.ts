/**
 * Quality_Tier settings for the render pipeline (render-pipeline design,
 * "Tier settings").
 *
 * Pure: no PlayCanvas, no DOM. Tiers differ only in effects and ambient
 * detail. No field here controls a meaning element (floors, reopened floors,
 * beacons, title signs), so both tiers show the same meaning (Requirement 4.4).
 */

export type Quality = 'high' | 'low';

/** Volumetric fog quality on tiers that raymarch fog. */
export interface VolumetricFogSettings {
  /** Fog render target scale relative to the frame. */
  readonly scale: number;
  /** Raymarch steps. */
  readonly steps: number;
  /** Raymarch steps for local light scattering. */
  readonly localSteps: number;
  /** Only spot lights (street lamps, beacon beams) scatter in the fog. */
  readonly spotOnly: boolean;
}

export interface TierSettings {
  /** Real_Light_Budget: pooled omni and spot lights, sun excluded (Requirement 5.1). */
  readonly realLightBudget: number;
  /** Upper bound for the device pixel ratio, never above 2 (Requirement 6.5). */
  readonly pixelRatioCap: number;
  /** Render target scale; below 1 only with TAA upscaling. */
  readonly renderScale: number;
  /** Temporal anti-aliasing with upscaling. */
  readonly taa: boolean;
  /** Post-upscale sharpening, 0 when off. */
  readonly sharpness: number;
  /** Volumetric fog quality, or `null` for linear scene fog only. */
  readonly volumetricFog: VolumetricFogSettings | null;
  /** Real sun shadow map. */
  readonly sunShadows: boolean;
  /** Soft blob shadow decal under each building instead of sun shadows. */
  readonly blobShadows: boolean;
  /** Camera distance from which low-detail blueprints are shown; `Infinity` never. */
  readonly lowDetailFromDistance: number;
  /** Number of rain streaks in the rain mesh. */
  readonly rainStreaks: number;
}

const HIGH: TierSettings = Object.freeze({
  realLightBudget: 16,
  pixelRatioCap: 2,
  renderScale: 0.75,
  taa: true,
  sharpness: 0.5,
  volumetricFog: Object.freeze({ scale: 0.35, steps: 8, localSteps: 6, spotOnly: true }),
  sunShadows: true,
  blobShadows: false,
  lowDetailFromDistance: Infinity,
  rainStreaks: 2200,
});

const LOW: TierSettings = Object.freeze({
  realLightBudget: 6,
  pixelRatioCap: 1,
  renderScale: 1,
  taa: false,
  sharpness: 0,
  volumetricFog: null,
  sunShadows: false,
  blobShadows: true,
  lowDetailFromDistance: 30,
  rainStreaks: 1200,
});

/** The settings of each Quality_Tier. */
export const TIERS: Readonly<Record<Quality, TierSettings>> = Object.freeze({ high: HIGH, low: LOW });
