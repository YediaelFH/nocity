/**
 * Legacy `place` plan, loaded only for `?city2&source=place` (the before-state).
 *
 * This is the proven place composition mapped into the production contract. It
 * is dynamically imported by `scene.ts`, so the production path never executes
 * the place composition or its architecture/ambient modules.
 */
import type { AreaAddress, AreaComposition } from '../../reservedSites';
import { areaOffset, compositionForArea } from '../../reservedSites';
import { floorPlan } from '../../place/architecture/facadeKit';
import { seedForVolume } from '../../place/architecture/ambient';
import { buildPlaceComposition } from '../../place/composition';
import type { PlaceComposition } from '../../place/contract';
import { GAMEPLAY, TOPDOWN, anchorFromPose } from '../contract';
import type {
  AccentIndex,
  AnchorMap,
  BuildingSpec,
  BuildingStyle,
  PaletteIndex,
  PlacePlan,
  PublicSpaceKind,
  StreetKind,
} from '../contract';
import type { ResolvedPlan } from './plan';

const OPENING: AreaAddress = [0, 0];
const MARGIN = 4;

const clampIndex = (value: number, length: number): number =>
  Math.max(0, Math.min(length - 1, Math.round(value) || 0));
const paletteIndex = (value: number): PaletteIndex => clampIndex(value, 6) as PaletteIndex;
const accentIndex = (value: number): AccentIndex => clampIndex(value, 5) as AccentIndex;

function volumeToSpec(volume: AreaComposition['ambient'][number], offset: { x: number; z: number }): BuildingSpec {
  const seed = seedForVolume(volume);
  const width = seed.width;
  const depth = seed.depth;
  const ridgeExtra = Math.max(0.6, Math.min(2.4, Math.min(width, depth) * 0.2));
  return {
    id: seed.id,
    x: seed.x + offset.x,
    z: seed.z + offset.z,
    width,
    depth,
    height: seed.height,
    ridge: seed.height + ridgeExtra,
    floors: floorPlan(seed.height).uppers + 1,
    facing: seed.facing,
    style: seed.style as BuildingStyle,
    roof: seed.roof,
    palette: paletteIndex(seed.palette),
    accent: accentIndex(seed.accent),
    features: [...seed.features],
    setback: seed.setback,
  };
}

const ROUTE_KINDS: Record<AreaComposition['routes'][number]['kind'], StreetKind> = {
  primary: 'lane',
  street: 'street',
  crossing: 'court',
};

const ROOM_KINDS: Record<string, PublicSpaceKind> = {
  'pocket-park': 'pocket',
  'market-terrace': 'terrace',
  'fountain-plaza': 'plaza',
  'canal-promenade': 'court',
};

/** The proven place composition expressed as a production plan. */
export function resolvePlacePlan(): ResolvedPlan {
  const composition: PlaceComposition = buildPlaceComposition();
  const area = compositionForArea(OPENING);
  const offset = areaOffset(OPENING);

  const buildings = area.ambient.map((volume) => volumeToSpec(volume, offset));
  const sites = area.sites.map((site) => ({
    key: site.key,
    x0: site.envelope.footprint.x0 + offset.x,
    z0: site.envelope.footprint.z0 + offset.z,
    x1: site.envelope.footprint.x1 + offset.x,
    z1: site.envelope.footprint.z1 + offset.z,
    facing: site.facing === 'north' ? (0 as const) : (2 as const),
    note: true,
  }));

  const streets = area.routes.map((route) => ({
    id: route.id,
    kind: ROUTE_KINDS[route.kind],
    x0: route.rect.x0 + offset.x,
    z0: route.rect.z0 + offset.z,
    x1: route.rect.x1 + offset.x,
    z1: route.rect.z1 + offset.z,
  }));

  const publicSpaces = area.publicRooms.map((room) => {
    const x0 = room.rect.x0 + offset.x;
    const z0 = room.rect.z0 + offset.z;
    const x1 = room.rect.x1 + offset.x;
    const z1 = room.rect.z1 + offset.z;
    const feature = composition.ground.features.find(
      (candidate) =>
        candidate.x >= room.rect.x0 &&
        candidate.x <= room.rect.x1 &&
        candidate.z >= room.rect.z0 &&
        candidate.z <= room.rect.z1,
    );
    return {
      id: room.id,
      kind: ROOM_KINDS[room.id] ?? 'plaza',
      x0,
      z0,
      x1,
      z1,
      ...(feature
        ? { focus: { x: feature.x + offset.x, z: feature.z + offset.z, radius: feature.radius } }
        : {}),
    };
  });

  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  const grow = (a0: number, b0: number, a1: number, b1: number): void => {
    if (![a0, b0, a1, b1].every(Number.isFinite)) return;
    x0 = Math.min(x0, a0);
    z0 = Math.min(z0, b0);
    x1 = Math.max(x1, a1);
    z1 = Math.max(z1, b1);
  };
  for (const spec of buildings) {
    grow(spec.x - spec.width / 2, spec.z - spec.depth / 2, spec.x + spec.width / 2, spec.z + spec.depth / 2);
  }
  for (const patch of composition.ground.patches) grow(patch.x0, patch.z0, patch.x1, patch.z1);
  for (const prop of composition.props) grow(prop.x, prop.z, prop.x, prop.z);
  const bounds =
    Number.isFinite(x0) && Number.isFinite(z0) && Number.isFinite(x1) && Number.isFinite(z1)
      ? { x0: x0 - MARGIN, z0: z0 - MARGIN, x1: x1 + MARGIN, z1: z1 + MARGIN }
      : { x0: -24, z0: -14, x1: 20, z1: 12 };

  const anchors: AnchorMap = {
    ...composition.anchors,
    gameplay: anchorFromPose(GAMEPLAY),
    topdown: anchorFromPose(TOPDOWN),
  };

  const plan: PlacePlan = {
    id: 'opening',
    bounds,
    buildings,
    background: [],
    streets,
    publicSpaces,
    sites,
    ground: composition.ground,
    canal: composition.canal,
    railway: composition.railway,
    props: composition.props.map((prop) => ({ ...prop })),
    vegetation: composition.vegetation.map((seed) => ({ ...seed })),
    anchors,
  };
  return { source: 'place', plan, legacy: composition };
}
