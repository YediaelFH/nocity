/**
 * Plan resolution for the production scene.
 *
 * `production` and `auto` resolve the static production plan directly in
 * `scene.ts` (`buildPlacePlan()`); this module only keeps the shared
 * `ResolvedPlan` type and the last-resort C2 plan. The legacy `place`
 * composition lives in `legacyPlace.ts` and is loaded dynamically, so the
 * production path never executes it.
 *
 * Pure: no PlayCanvas, no DOM, no production scene modules.
 */
import { floorPlan } from '../../place/architecture/facadeKit';
import { LAYOUT } from '../../slice/c2/contract';
import { GAMEPLAY, TOPDOWN, anchorFromPose } from '../contract';
import type {
  AccentIndex,
  BuildingSpec,
  BuildingStyle,
  PaletteIndex,
  PlacePlan,
} from '../contract';

/** A resolved plan plus the legacy place composition when that source was used. */
export interface ResolvedPlan {
  source: 'production' | 'place' | 'c2';
  plan: PlacePlan;
  legacy: unknown | null;
}

const clampIndex = (value: number, length: number): number =>
  Math.max(0, Math.min(length - 1, Math.round(value) || 0));

const paletteIndex = (value: number): PaletteIndex => clampIndex(value, 6) as PaletteIndex;
const accentIndex = (value: number): AccentIndex => clampIndex(value, 5) as AccentIndex;

function specFromBounds(
  id: string,
  bounds: { x0: number; x1: number; z0: number; z1: number; eave: number; ridge: number },
  style: BuildingStyle,
  palette: PaletteIndex,
  accent: AccentIndex,
  features: BuildingSpec['features'],
): BuildingSpec {
  return {
    id,
    x: (bounds.x0 + bounds.x1) / 2,
    z: (bounds.z0 + bounds.z1) / 2,
    width: bounds.x1 - bounds.x0,
    depth: bounds.z1 - bounds.z0,
    height: bounds.eave,
    ridge: bounds.ridge,
    floors: floorPlan(bounds.eave).uppers + 1,
    facing: 2,
    style,
    roof: 'gable',
    palette,
    accent,
    features,
    setback: 0.2,
  };
}

/** Last resort: the C2 micro-slice layout as a production plan. */
export function resolveC2Plan(): ResolvedPlan {
  const buildings: BuildingSpec[] = [
    specFromBounds('c2-cafe', LAYOUT.cafe, 'cafe', 0, 0, ['storefront', 'sign', 'awning', 'shutters']),
    specFromBounds('c2-left', LAYOUT.left, 'apartment', 4, 3, ['storefront', 'sign', 'shutters', 'balcony']),
    specFromBounds('c2-right', LAYOUT.right, 'townhouse', 2, 4, ['storefront', 'sign', 'awning']),
  ];
  const background = LAYOUT.background.map((mass, index) =>
    specFromBounds(
      `c2-background-${index}`,
      mass,
      'townhouse',
      paletteIndex([1, 3, 5][index] ?? 1),
      accentIndex([1, 2, 0][index] ?? 0),
      ['storefront', 'sign'],
    ),
  );
  const plan: PlacePlan = {
    id: 'c2',
    bounds: { x0: -24, z0: -14, x1: 20, z1: 12 },
    buildings,
    background,
    streets: [],
    publicSpaces: [],
    sites: [],
    ground: { patches: [], features: [], crossings: [] },
    canal: {
      points: [],
      widths: [],
      waterY: -0.35,
      bankWidth: 0,
      promenadeWidth: 0,
      bridges: [],
      steppedBanks: [],
      moorings: [],
    },
    railway: { points: [], width: 0, deckY: 0, pierEvery: 0, wallHeight: 0, trainAt: 0 },
    props: [],
    vegetation: [],
    anchors: {
      gameplay: anchorFromPose(GAMEPLAY),
      topdown: anchorFromPose(TOPDOWN),
    },
  };
  return { source: 'c2', plan, legacy: null };
}
