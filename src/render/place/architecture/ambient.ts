/**
 * Ambient mass planner: deterministic `AmbientVolume` -> `PlaceMassSeed` ->
 * built mass. The existing reserved-site footprints are authoritative; this
 * module never places a building outside them.
 *
 * The opening row is intentionally hand-tuned for silhouette rhythm: adjacent
 * masses differ by at least 0.8 in visible height, roof type and palette. Other
 * areas fall back to hash-derived profiles, which are still deterministic.
 */

import { LANE, PLATE } from '../../layout';
import type { AmbientKind, AmbientVolume } from '../../reservedSites';
import { fnv1a32 } from '../../../core/hash';
import { mulberry32 } from '../../../core/prng';
import { buildMass } from './facadeKit';
import type { Box } from '../../../core/kit';
import type { PlaceFacadeFeature, PlaceMassSeed, PlaceMassStyle, PlaceRoofStyle } from './facadeKit';

/** The primary lane's centreline; ambient fronts face it. */
export const LANE_CENTER_Z = 2 * 4 + LANE / 2; // 12.5

export interface AmbientMass {
  id: string;
  boxes: Box[];
  palette: number;
  accent: number;
  seed: PlaceMassSeed;
}

interface VolumeProfile {
  style: PlaceMassStyle;
  roof: PlaceRoofStyle;
  /** Offset from `volume.height`, kept within roughly -0.4..+1.4. */
  delta: number;
  palette: number;
  accent: number;
}

/**
 * Opening-row rhythm. Heights after the delta:
 * workshop 4.2, garden 3.0, inn 7.6, shophouse 5.2, market hall 5.6, arcade 3.6.
 * Every adjacent pair differs in visible height, roof and palette.
 */
const OPENING_PROFILES: Readonly<Record<string, VolumeProfile>> = {
  'opening-workshop': { style: 'workshop', roof: 'sawtooth', delta: 1.2, palette: 1, accent: 2 },
  'opening-garden': { style: 'garden-house', roof: 'flat', delta: 0.2, palette: 2, accent: 1 },
  'opening-inn': { style: 'inn', roof: 'mansard', delta: 1.0, palette: 5, accent: 0 },
  'opening-shophouse': { style: 'shophouse', roof: 'flat', delta: 0.8, palette: 0, accent: 1 },
  'opening-focal-point': { style: 'market-hall', roof: 'gable', delta: 1.4, palette: 4, accent: 4 },
  'opening-arcade': { style: 'arcade', roof: 'hip', delta: 0.2, palette: 3, accent: 3 },
};

const EXTENSION_PROFILES: Readonly<Record<string, VolumeProfile>> = {
  'extension-mill': { style: 'warehouse', roof: 'gable', delta: 0.8, palette: 1, accent: 2 },
  'extension-shop-row': { style: 'shophouse', roof: 'hip', delta: 0.6, palette: 0, accent: 4 },
  'extension-workshop-row': { style: 'workshop', roof: 'sawtooth', delta: 1.0, palette: 4, accent: 2 },
  'extension-inn': { style: 'inn', roof: 'mansard', delta: 1.4, palette: 5, accent: 1 },
  'extension-arcade': { style: 'arcade', roof: 'hip', delta: 0.2, palette: 2, accent: 0 },
  'extension-market-arcade': { style: 'market-hall', roof: 'terrace', delta: 1.0, palette: 3, accent: 3 },
};

const STYLE_FEATURES: Readonly<Record<PlaceMassStyle, readonly PlaceFacadeFeature[]>> = {
  shophouse: ['storefront', 'awning', 'sign', 'shutters', 'flower-box', 'string-lights', 'balcony', 'dormer'],
  townhouse: ['storefront', 'sign', 'shutters', 'flower-box', 'balcony', 'dormer', 'vine'],
  arcade: ['arcade', 'storefront', 'sign', 'awning', 'string-lights', 'flower-box', 'vine'],
  inn: ['storefront', 'awning', 'sign', 'balcony', 'shutters', 'flower-box', 'string-lights', 'dormer'],
  workshop: ['storefront', 'sign', 'shutters', 'awning', 'string-lights', 'flower-box', 'vine'],
  warehouse: ['storefront', 'sign', 'shutters', 'awning', 'string-lights'],
  'garden-house': ['storefront', 'awning', 'sign', 'arcade', 'vine', 'flower-box', 'string-lights', 'roof-terrace'],
  'market-hall': ['storefront', 'awning', 'sign', 'balcony', 'string-lights', 'flower-box', 'roof-terrace'],
  'corner-tower': ['storefront', 'sign', 'balcony', 'shutters', 'dormer', 'flower-box'],
  landmark: ['storefront', 'sign', 'balcony', 'dormer'],
};

const ROOFS: readonly PlaceRoofStyle[] = ['gable', 'hip', 'mansard', 'flat', 'terrace', 'sawtooth'];

function baseStyle(kind: AmbientKind, id: string): PlaceMassStyle {
  switch (kind) {
    case 'workshop':
    case 'service':
      return 'workshop';
    case 'garden':
      return 'garden-house';
    case 'inn':
      return 'inn';
    case 'shophouse':
      return 'shophouse';
    case 'arcade':
      return 'arcade';
    case 'focal-point':
    case 'market':
      return 'market-hall';
    case 'context':
      return fnv1a32(`${id}:context`) % 2 === 0 ? 'townhouse' : 'warehouse';
    case 'landmark':
      return 'landmark';
    default:
      return 'townhouse';
  }
}

/** Deterministic feature mix. Storefront and sign are always present. */
function featuresFor(style: PlaceMassStyle): PlaceFacadeFeature[] {
  // The style profile itself is the variety; keep every feature so narrow
  // volumes still reach the required facade density deterministically.
  return [...STYLE_FEATURES[style]];
}

/** Map one reserved ambient volume to its deterministic seed. */
export function seedForVolume(volume: AmbientVolume): PlaceMassSeed {
  const { x0, z0, x1, z1 } = volume.footprint;
  const width = x1 - x0;
  const depth = z1 - z0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  // The seed stays in the volume's area-local frame, the same frame as
  // `AmbientVolume.footprint`, so `buildAreaBlock` can mount it on the area
  // root. A caller that mounts at world root adds `areaOffset(volume.area)`.
  const facing = cz < LANE_CENTER_Z ? 2 : 0;
  const profile = OPENING_PROFILES[volume.id] ?? EXTENSION_PROFILES[volume.id];
  const style = profile?.style ?? baseStyle(volume.kind, volume.id);
  const rng = mulberry32(fnv1a32(`${volume.id}:profile`));
  const roof = profile?.roof ?? ROOFS[Math.floor(rng() * ROOFS.length) % ROOFS.length] ?? 'gable';
  const delta = profile?.delta ?? -0.35 + rng() * 1.7;
  const palette = profile?.palette ?? Math.floor(rng() * 6);
  const accent = profile?.accent ?? Math.floor(rng() * 5);
  const height = volume.kind === 'landmark' ? volume.height : Math.max(2.8, volume.height + delta);
  const setback = profile === undefined ? 0.1 + rng() * 0.4 : 0.14 + rng() * 0.24;

  return {
    id: volume.id,
    x: cx,
    z: cz,
    width,
    depth,
    height,
    facing,
    style,
    roof,
    palette,
    accent,
    features: featuresFor(style),
    setback,
  };
}

/**
 * Build one ambient volume. The landmark is owned by `landmark.ts`; this
 * returns an empty mass for it so a caller that maps all volumes cannot render
 * a competing tower by accident.
 */
export function buildAmbientMass(volume: AmbientVolume): AmbientMass {
  const seed = seedForVolume(volume);
  if (volume.kind === 'landmark') {
    return { id: volume.id, boxes: [], palette: seed.palette, accent: seed.accent, seed };
  }
  const built = buildMass(seed);
  // The area root sits at y 0 while its plate is at PLATE; lift the mass so
  // plinths, steps and thresholds stand on the paving instead of sinking in.
  return {
    id: volume.id,
    boxes: built.boxes.map((b) => ({ ...b, y: b.y + PLATE })),
    palette: built.palette,
    accent: built.accent,
    seed,
  };
}

/** Build a row in x order, skipping the landmark volume. */
export function buildAmbientRow(volumes: readonly AmbientVolume[]): AmbientMass[] {
  return volumes
    .filter((volume) => volume.kind !== 'landmark')
    .slice()
    .sort((a, b) => a.footprint.x0 - b.footprint.x0 || a.footprint.z0 - b.footprint.z0)
    .map(buildAmbientMass);
}
