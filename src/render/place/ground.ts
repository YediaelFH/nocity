/**
 * Pure `Box[]` builders for the visual-reset ground plan: paving, kerbs and
 * steps, plaza features, the canal banks/bridges, the elevated railway and the
 * street crossings.
 *
 * No PlayCanvas and no DOM: the renderer maps `MaterialId` to materials later.
 * Every builder is deterministic and depends only on its input plan, so the
 * composition tests can assert the built geometry directly.
 */
import type { Box, MaterialId } from '../../core/kit';
import { PLATE } from '../layout';
import type {
  PlaceCanalPlan,
  PlaceFeatureSeed,
  PlaceGroundPlan,
  PlacePoint,
  PlacePavingKind,
  PlaceRailwayPlan,
} from './contract';

/** Water surface description: centreline, per-segment widths, and water level. */
export interface CanalRibbon {
  points: PlacePoint[];
  widths: number[];
  y: number;
}

/** Largest paving stone edge; keeps the paving from reading as one big slab. */
export const MAX_PAVING_TILE = 2.6;
/** Top of a stone paving tile above the plate. */
const PAVING_THICK = 0.07;
/** Ground level of the built block. */
const GROUND = PLATE;
/** Bank coping height above the water, so the canal reads as a retaining wall. */
const BANK_TOP = 0.24;
/** Fixed canal corridor; the railway may not build piers or walls inside it. */
const CANAL_CORRIDOR = { x0: 15.65, x1: 23.35 };
/** Distance from a canal water edge to the promenade edge. */
const PROMENADE_EDGE = 15.65;

const PAVING_TONES: Record<PlacePavingKind, readonly [MaterialId, MaterialId]> = {
  street: ['stone', 'trim'],
  sidewalk: ['trim', 'stone'],
  lane: ['stone', 'wood'],
  plaza: ['stone', 'trim'],
  courtyard: ['stone', 'soil'],
  promenade: ['stone', 'wood'],
  towpath: ['stone', 'trim'],
  crossing: ['wood', 'stone'],
};

function box(x: number, y: number, z: number, w: number, h: number, d: number, material: MaterialId): Box {
  return { x, y, z, w, h, d, material };
}

/** A box from its minimum corner, so callers think in footprints. */
function slab(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, material: MaterialId): Box {
  return box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, material);
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

// ---------------------------------------------------------------------------
// Paving
// ---------------------------------------------------------------------------

/** Splits every patch into a running-bond stone pattern with two tones per kind. */
export function pavingBoxes(plan: PlaceGroundPlan): Box[] {
  const out: Box[] = [];
  for (const patch of plan.patches) {
    const width = patch.x1 - patch.x0;
    const depth = patch.z1 - patch.z0;
    if (!(width > 0) || !(depth > 0)) continue;
    const cols = Math.max(1, Math.ceil(width / MAX_PAVING_TILE));
    const rows = Math.max(1, Math.ceil(depth / MAX_PAVING_TILE));
    const tileW = width / cols;
    const tileD = depth / rows;
    const tones = PAVING_TONES[patch.kind];
    const lift = patch.lift ?? 0;
    for (let row = 0; row < rows; row++) {
      const offset = row % 2 === 1 && cols > 1 ? tileW / 2 : 0;
      for (let col = 0; col < cols; col++) {
        let x0 = patch.x0 + col * tileW + offset;
        if (x0 + tileW > patch.x1) x0 = Math.max(patch.x0, patch.x1 - tileW);
        const tone = tones[(row + col) % 2] ?? tones[0];
        out.push(
          box(
            x0 + tileW / 2,
            GROUND + lift + PAVING_THICK / 2,
            patch.z0 + row * tileD + tileD / 2,
            tileW + 0.01,
            PAVING_THICK,
            tileD + 0.01,
            tone,
          ),
        );
      }
    }
    // A central allée/drainage line keeps the lane from reading as a paved field.
    if (patch.kind === 'lane' || patch.kind === 'promenade') {
      const lineZ = (patch.z0 + patch.z1) / 2;
      const segments = Math.max(1, Math.ceil(width / 2.5));
      const segW = width / segments;
      for (let i = 0; i < segments; i++) {
        out.push(
          box(
            patch.x0 + i * segW + segW / 2,
            GROUND + lift + 0.05,
            lineZ,
            segW + 0.01,
            0.04,
            0.34,
            i % 2 === 0 ? 'metal' : 'trim',
          ),
        );
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Kerbs and steps
// ---------------------------------------------------------------------------

export function curbBoxes(plan: PlaceGroundPlan): Box[] {
  const out: Box[] = [];
  const streetX0 = Math.min(...plan.patches.map((p) => p.x0), -16);
  const streetX1 = Math.max(...plan.patches.map((p) => p.x1), 32);

  // Kerb lines between the carriageway bands and the sidewalks.
  for (const z of [-1.2, 9.2, 15.8, 26.2]) {
    out.push(slab(streetX0, GROUND, z - 0.09, streetX1, GROUND + 0.15, z + 0.09, 'trim'));
  }

  // Three step runs at the public-room edges, so the rooms sit slightly raised.
  for (const [sx0, sz0, sx1, sz1] of [
    [0.6, 16.9, 7.4, 17.12],
    [8.6, 7.88, 15.4, 8.1],
    [0.6, 7.88, 7.4, 8.1],
  ] as const) {
    for (let step = 0; step < 3; step++) {
      const lift = (step + 1) * 0.05;
      out.push(slab(sx0, GROUND, sz0, sx1, GROUND + lift, sz1, step % 2 === 0 ? 'stone' : 'trim'));
    }
  }

  // Short kerbs framing the canal promenade entries.
  for (const z of [7.2, 17.6, 24.4, 32.6]) {
    out.push(slab(PROMENADE_EDGE, GROUND, z - 0.35, PROMENADE_EDGE + 2, GROUND + 0.1, z, 'stone'));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Plaza features
// ---------------------------------------------------------------------------

export function featureBoxes(feature: PlaceFeatureSeed): Box[] {
  const out: Box[] = [];
  const { x, z, radius } = feature;
  const yaw = (feature.yaw * Math.PI) / 180;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + lx * cos - lz * sin, z + lx * sin + lz * cos];

  switch (feature.kind) {
    case 'fountain': {
      const ring = 8;
      for (let i = 0; i < ring; i++) {
        const angle = (i / ring) * Math.PI * 2;
        const [bx, bz] = at(Math.cos(angle) * radius, Math.sin(angle) * radius);
        out.push(box(bx, GROUND + 0.22, bz, 0.42, 0.44, 0.42, i % 2 === 0 ? 'stone' : 'trim'));
      }
      out.push(box(x, GROUND + 0.16, z, radius * 1.7, 0.12, radius * 1.7, 'glass'));
      out.push(box(x, GROUND + 0.7, z, 0.16, 1.1, 0.16, 'glass'));
      out.push(box(x, GROUND + 1.25, z, 0.06, 0.5, 0.06, 'lamp'));
      out.push(box(x, GROUND + 0.34, z, radius * 1.9, 0.08, radius * 1.9, 'trim'));
      break;
    }
    case 'well': {
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const [bx, bz] = at(Math.cos(angle) * radius, Math.sin(angle) * radius);
        out.push(box(bx, GROUND + 0.28, bz, 0.3, 0.56, 0.3, 'stone'));
      }
      out.push(box(x, GROUND + 0.5, z, radius * 1.4, 0.08, radius * 1.4, 'wood'));
      out.push(box(x - radius, GROUND + 1.0, z, 0.08, 1.0, 0.08, 'wood'));
      out.push(box(x + radius, GROUND + 1.0, z, 0.08, 1.0, 0.08, 'wood'));
      out.push(box(x, GROUND + 1.5, z, radius * 2.1, 0.1, radius * 1.1, 'roof'));
      break;
    }
    case 'kiosk': {
      const w = radius * 1.7;
      const d = radius * 1.5;
      out.push(box(x, GROUND + 0.55, z, w, 0.9, d, 'wood'));
      out.push(box(x, GROUND + 1.15, z, w + 0.2, 0.1, d + 0.2, 'trim'));
      out.push(box(x, GROUND + 1.45, z, w + 0.5, 0.12, d + 0.5, 'fabric'));
      for (const [ox, oz] of [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [-w / 2, d / 2],
        [w / 2, d / 2],
      ] as const) {
        out.push(box(x + ox, GROUND + 1.35, z + oz, 0.08, 2.0, 0.08, 'wood'));
      }
      out.push(box(x, GROUND + 0.9, z + d / 2 + 0.12, w * 0.8, 0.06, 0.3, 'wood'));
      break;
    }
    case 'stage': {
      out.push(box(x, GROUND + 0.2, z, radius * 2, 0.4, radius * 1.6, 'wood'));
      out.push(box(x, GROUND + 0.42, z - radius * 0.75, radius * 2, 0.05, 0.1, 'trim'));
      for (const ox of [-radius * 0.9, radius * 0.9]) {
        for (const oz of [-radius * 0.7, radius * 0.7]) {
          out.push(box(x + ox, GROUND + 1.6, z + oz, 0.09, 2.4, 0.09, 'metal'));
        }
      }
      out.push(box(x, GROUND + 2.85, z, radius * 2.1, 0.12, radius * 1.7, 'fabric'));
      break;
    }
    case 'monument': {
      out.push(box(x, GROUND + 0.16, z, radius * 2.2, 0.32, radius * 2.2, 'stone'));
      out.push(box(x, GROUND + 0.62, z, radius * 1.5, 0.6, radius * 1.5, 'trim'));
      out.push(box(x, GROUND + 1.55, z, radius * 0.9, 1.4, radius * 0.9, 'stone'));
      out.push(box(x, GROUND + 2.35, z, radius * 1.15, 0.2, radius * 1.15, 'trim'));
      out.push(box(x, GROUND + 2.55, z, radius * 0.35, 0.4, radius * 0.35, 'stone'));
      break;
    }
    case 'market-stall': {
      const w = radius * 1.9;
      const d = radius * 1.4;
      out.push(box(x, GROUND + 0.45, z, w, 0.8, d * 0.6, 'wood'));
      out.push(box(x, GROUND + 0.88, z - d * 0.1, w + 0.1, 0.07, d * 0.75, 'trim'));
      for (const ox of [-w / 2, w / 2]) {
        for (const oz of [-d / 2, d / 2]) {
          out.push(box(x + ox, GROUND + 1.3, z + oz, 0.07, 1.9, 0.07, 'wood'));
        }
      }
      out.push(box(x, GROUND + 2.35, z, w + 0.5, 0.1, d + 0.4, 'fabric'));
      out.push(box(x, GROUND + 2.2, z + d / 2 + 0.05, w + 0.5, 0.3, 0.05, 'fabric'));
      break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Canal
// ---------------------------------------------------------------------------

interface CanalSegment {
  a: PlacePoint;
  b: PlacePoint;
  width: number;
  /** Unit normal pointing west (left of north-to-south travel). */
  nx: number;
  nz: number;
  length: number;
}

function canalSegments(plan: PlaceCanalPlan): CanalSegment[] {
  const out: CanalSegment[] = [];
  for (let i = 0; i + 1 < plan.points.length; i++) {
    const a = plan.points[i];
    const b = plan.points[i + 1];
    const width = plan.widths[i];
    if (a === undefined || b === undefined || width === undefined) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    if (!(length > 0)) continue;
    out.push({ a, b, width, nx: -dz / length, nz: dx / length, length });
  }
  return out;
}

/** Water surface as a set of convex quads, one per centreline segment. */
export function canalWaterQuads(plan: PlaceCanalPlan): PlacePoint[][] {
  return canalSegments(plan).map((segment) => {
    const half = segment.width / 2;
    const { a, b, nx, nz } = segment;
    return [
      { x: a.x + nx * half, z: a.z + nz * half },
      { x: b.x + nx * half, z: b.z + nz * half },
      { x: b.x - nx * half, z: b.z - nz * half },
      { x: a.x - nx * half, z: a.z - nz * half },
    ];
  });
}

/** Water-ribbon description for the surface renderer; water only, no mesh. */
export function canalRibbon(plan: PlaceCanalPlan): CanalRibbon {
  return { points: plan.points.map((p) => ({ x: p.x, z: p.z })), widths: [...plan.widths], y: plan.waterY };
}

/** Point on the centreline at `at` in 0..1, plus the local water width. */
function canalAt(plan: PlaceCanalPlan, at: number): { point: PlacePoint; width: number; nx: number; nz: number } {
  const segments = canalSegments(plan);
  const total = segments.reduce((sum, s) => sum + s.length, 0);
  const wanted = clamp(at, 0, 1) * total;
  let walked = 0;
  for (const segment of segments) {
    if (walked + segment.length >= wanted || segment === segments[segments.length - 1]) {
      const local = segment.length > 0 ? clamp((wanted - walked) / segment.length, 0, 1) : 0;
      return {
        point: {
          x: segment.a.x + (segment.b.x - segment.a.x) * local,
          z: segment.a.z + (segment.b.z - segment.a.z) * local,
        },
        width: segment.width,
        nx: segment.nx,
        nz: segment.nz,
      };
    }
    walked += segment.length;
  }
  const fallback = plan.points[0] ?? { x: 0, z: 0 };
  return { point: { x: fallback.x, z: fallback.z }, width: plan.widths[0] ?? 3.4, nx: -1, nz: 0 };
}

export function canalBankBoxes(plan: PlaceCanalPlan): Box[] {
  const out: Box[] = [];
  const segments = canalSegments(plan);
  const waterY = plan.waterY;
  const stepped = new Set(plan.steppedBanks);
  const moorings = new Set(plan.moorings);

  segments.forEach((segment, index) => {
    const middle = { x: (segment.a.x + segment.b.x) / 2, z: (segment.a.z + segment.b.z) / 2 };
    const half = segment.width / 2;
    const westX = middle.x + segment.nx * (half + plan.bankWidth / 2);
    const westZ = middle.z + segment.nz * (half + plan.bankWidth / 2);
    const eastX = middle.x - segment.nx * (half + plan.bankWidth / 2);
    const eastZ = middle.z - segment.nz * (half + plan.bankWidth / 2);
    const wallH = BANK_TOP - waterY;

    if (stepped.has(index)) {
      for (let step = 0; step < 4; step++) {
        const t = step / 3;
        const y0 = waterY + 0.05 + (BANK_TOP - waterY - 0.05) * t;
        const offset = half + plan.bankWidth * (1 - t * 0.4);
        out.push(
          box(
            middle.x + segment.nx * offset,
            (y0 + BANK_TOP) / 2 + 0.02,
            middle.z + segment.nz * offset,
            plan.bankWidth * 0.5,
            Math.max(0.12, BANK_TOP - y0),
            segment.length / 4,
            step % 2 === 0 ? 'stone' : 'trim',
          ),
        );
      }
    } else {
      out.push(box(westX, waterY + wallH / 2, westZ, plan.bankWidth, wallH, segment.length + 0.05, 'stone'));
      out.push(box(westX, BANK_TOP + 0.05, westZ, plan.bankWidth + 0.06, 0.1, segment.length + 0.06, 'trim'));
    }
    out.push(box(eastX, waterY + wallH / 2, eastZ, plan.bankWidth, wallH, segment.length + 0.05, 'stone'));
    out.push(box(eastX, BANK_TOP + 0.05, eastZ, plan.bankWidth + 0.06, 0.1, segment.length + 0.06, 'trim'));

    // West promenade paving, from the block edge to the bank wall.
    const bankWest = middle.x + segment.nx * (half + plan.bankWidth);
    const promenade = clamp(bankWest - PROMENADE_EDGE, 1.2, 2.4);
    const tiles = Math.max(1, Math.ceil(segment.length / MAX_PAVING_TILE));
    const tileD = segment.length / tiles;
    for (let i = 0; i < tiles; i++) {
      const t = (i + 0.5) / tiles;
      const px = segment.a.x + (segment.b.x - segment.a.x) * t;
      const pz = segment.a.z + (segment.b.z - segment.a.z) * t;
      out.push(
        box(px - promenade / 2, GROUND + 0.02, pz, promenade, 0.05, tileD + 0.01, i % 2 === 0 ? 'stone' : 'wood'),
      );
    }

    // Parapet railing along the west promenade.
    const posts = Math.max(1, Math.round(segment.length / 2.5));
    for (let i = 0; i < posts; i++) {
      const t = (i + 0.5) / posts;
      const px = segment.a.x + (segment.b.x - segment.a.x) * t + segment.nx * (half + 0.12);
      const pz = segment.a.z + (segment.b.z - segment.a.z) * t + segment.nz * (half + 0.12);
      out.push(box(px, BANK_TOP + 0.45, pz, 0.07, 0.9, 0.07, 'metal'));
    }
    out.push(
      box(
        middle.x + segment.nx * (half + 0.12),
        BANK_TOP + 0.85,
        middle.z + segment.nz * (half + 0.12),
        0.05,
        0.05,
        segment.length,
        'metal',
      ),
    );

    if (moorings.has(index)) {
      for (const side of [1, -1]) {
        out.push(
          box(
            middle.x + segment.nx * side * (half + 0.18),
            BANK_TOP + 0.14,
            middle.z + segment.nz * side * (half + 0.18),
            0.16,
            0.28,
            0.16,
            'metal',
          ),
        );
      }
      out.push(box(middle.x, waterY + 0.16, middle.z, 0.9, 0.32, 2.4, 'wood'));
      out.push(box(middle.x, waterY + 0.34, middle.z, 0.7, 0.06, 1.8, 'trim'));
    }
  });
  return out;
}

export function canalBridgeBoxes(plan: PlaceCanalPlan): Box[] {
  const out: Box[] = [];
  for (const bridge of plan.bridges) {
    const { point, width, nx } = canalAt(plan, bridge.at);
    const span = width / 2 + plan.bankWidth + 0.35;
    const x0 = point.x + nx * span;
    const x1 = point.x - nx * span;
    const z0 = point.z - bridge.width / 2;
    const z1 = point.z + bridge.width / 2;
    const deckTop = bridge.deckY;
    const deckBottom = deckTop - 0.24;

    // Deck split into cross planks, so it never reads as one plain slab.
    const planks = 5;
    for (let i = 0; i < planks; i++) {
      const px0 = x0 + ((x1 - x0) * i) / planks;
      const px1 = x0 + ((x1 - x0) * (i + 1)) / planks;
      out.push(slab(px0, deckBottom, z0, px1, deckTop, z1, i % 2 === 0 ? 'stone' : 'trim'));
    }

    if (bridge.kind === 'stone-arch') {
      // Shallow arch ring on both faces plus abutments, so the deck has a shape.
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        const ax = x0 + (x1 - x0) * t;
        const drop = Math.sin(t * Math.PI) * 0.45;
        out.push(box(ax, deckBottom - 0.5 + drop, z0 - 0.06, (x1 - x0) / 6 + 0.02, 0.8, 0.16, 'stone'));
        out.push(box(ax, deckBottom - 0.5 + drop, z1 + 0.06, (x1 - x0) / 6 + 0.02, 0.8, 0.16, 'stone'));
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const ax = x0 + ((x1 - x0) * (i + 1)) / 6;
        out.push(box(ax, deckBottom - 0.2, z0, 0.12, 0.4, 0.3, 'metal'));
        out.push(box(ax, deckBottom - 0.2, z1, 0.12, 0.4, 0.3, 'metal'));
      }
    }

    for (const edgeZ of [z0 + 0.08, z1 - 0.08]) {
      for (let i = 0; i <= 4; i++) {
        const px = x0 + ((x1 - x0) * i) / 4;
        out.push(box(px, deckTop + 0.5, edgeZ, 0.09, 1.0, 0.09, 'metal'));
      }
      out.push(box((x0 + x1) / 2, deckTop + 0.92, edgeZ, x1 - x0, 0.07, 0.06, 'metal'));
    }

    const abutmentBase = plan.waterY;
    const abutmentTop = deckBottom;
    for (const ax of [x0 + 0.3, x1 - 0.3]) {
      out.push(
        box(ax, (abutmentBase + abutmentTop) / 2, point.z, 0.6, abutmentTop - abutmentBase, bridge.width, 'stone'),
      );
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Railway and crossings
// ---------------------------------------------------------------------------

function polylineLength(points: PlacePoint[]): number {
  let total = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a === undefined || b === undefined) continue;
    total += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return total;
}

function alongPolyline(points: PlacePoint[], distance: number): { point: PlacePoint; dx: number; dz: number } {
  let walked = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a === undefined || b === undefined) continue;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length <= 0) continue;
    if (walked + length >= distance || i === points.length - 2) {
      const t = clamp((distance - walked) / length, 0, 1);
      return {
        point: { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t },
        dx: (b.x - a.x) / length,
        dz: (b.z - a.z) / length,
      };
    }
    walked += length;
  }
  const first = points[0] ?? { x: 0, z: 0 };
  return { point: { x: first.x, z: first.z }, dx: 1, dz: 0 };
}

export function railwayBoxes(plan: PlaceRailwayPlan): { deck: Box[]; piers: Box[]; wall: Box[] } {
  const deck: Box[] = [];
  const piers: Box[] = [];
  const wall: Box[] = [];
  const total = polylineLength(plan.points);
  if (!(total > 0) || plan.points.length < 2) return { deck, piers, wall };

  const deckThick = 0.36;
  const spans = Math.max(1, Math.round(total / 4));
  const spanLength = total / spans;
  for (let i = 0; i < spans; i++) {
    const centre = alongPolyline(plan.points, (i + 0.5) * spanLength);
    deck.push(
      box(
        centre.point.x,
        plan.deckY - deckThick / 2,
        centre.point.z,
        spanLength + 0.02,
        deckThick,
        plan.width,
        i % 2 === 0 ? 'stone' : 'trim',
      ),
    );
    // Low parapet on both deck edges.
    const half = plan.width / 2 - 0.1;
    deck.push(box(centre.point.x, plan.deckY + 0.18, centre.point.z + half, spanLength, 0.36, 0.12, 'trim'));
    deck.push(box(centre.point.x, plan.deckY + 0.18, centre.point.z - half, spanLength, 0.36, 0.12, 'trim'));
  }

  const pierCount = Math.max(1, Math.floor(total / plan.pierEvery));
  for (let i = 1; i <= pierCount; i++) {
    const centre = alongPolyline(plan.points, (i * total) / (pierCount + 1));
    // The viaduct spans the canal between piers: nothing may stand in the water.
    if (centre.point.x > CANAL_CORRIDOR.x0 && centre.point.x < CANAL_CORRIDOR.x1) continue;
    const top = plan.deckY - deckThick;
    piers.push(box(centre.point.x, top / 2, centre.point.z, 0.9, top, plan.width + 0.5, 'stone'));
    piers.push(box(centre.point.x, top - 0.18, centre.point.z, 1.2, 0.36, plan.width + 0.9, 'trim'));
  }

  if (plan.wallHeight > 0) {
    const wallSpans = Math.max(1, Math.round(total / 8));
    const wallLength = total / wallSpans;
    for (let i = 0; i < wallSpans; i++) {
      const centre = alongPolyline(plan.points, (i + 0.5) * wallLength);
      // The retaining wall stops at the canal banks instead of damming the water.
      if (centre.point.x > CANAL_CORRIDOR.x0 && centre.point.x < CANAL_CORRIDOR.x1) continue;
      wall.push(
        box(
          centre.point.x,
          GROUND + plan.wallHeight / 2,
          centre.point.z + plan.width / 2 + 0.22,
          wallLength,
          plan.wallHeight,
          0.3,
          'stone',
        ),
      );
    }
  }
  return { deck, piers, wall };
}

/**
 * Street bridges get their decks from `canalBridgeBoxes` and the railway deck
 * from `railwayBoxes`, so this builder only adds the viaduct under-structure:
 * two abutment walls at the canal banks plus a shallow arch ring beneath the
 * railway deck. Nothing here sits at a deck height, so no surface is coplanar.
 */
export function crossingBoxes(plan: PlaceGroundPlan): Box[] {
  const out: Box[] = [];
  for (const crossing of plan.crossings) {
    if (crossing.kind !== 'viaduct') continue;
    const waterY = -0.35;
    const deckUnderside = crossing.deckY - 0.2;
    const centreZ = (crossing.z0 + crossing.z1) / 2;
    const depth = crossing.z1 - crossing.z0 - 0.4;
    const westX = crossing.x0 + 0.5;
    const eastX = crossing.x1 - 0.5;

    // Abutments on the banks (the canal corridor is x 15.65..23.35).
    for (const x of [westX, eastX]) {
      out.push(box(x, (waterY + deckUnderside) / 2, centreZ, 0.5, deckUnderside - waterY, depth, 'stone'));
    }

    // Shallow arch ring under the deck, springing off both abutments.
    const steps = 6;
    const stepWidth = (eastX - westX) / steps;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const x = westX + (eastX - westX) * t;
      const drop = Math.sin(t * Math.PI) * 0.5;
      out.push(box(x, deckUnderside - drop - 0.25, centreZ, stepWidth + 0.02, 0.5, depth, 'stone'));
    }
  }
  return out;
}

/** Bank top height above the plate; kept for callers that stack props on the bank. */
export const CANAL_BANK_TOP = BANK_TOP;
