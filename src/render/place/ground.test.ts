/**
 * Ground builder checks: deterministic, finite, material-safe geometry that
 * stays inside the world and actually builds the designed edge (paving pattern,
 * both canal banks, real bridge spans, a railway with piers).
 */
import { describe, expect, it } from 'vitest';
import { MATERIAL_IDS } from '../../core/kit';
import type { Box } from '../../core/kit';
import type { PlaceCanalPlan, PlacePoint } from './contract';
import { buildPlaceComposition } from './composition';
import {
  canalBankBoxes,
  canalBridgeBoxes,
  canalRibbon,
  canalWaterQuads,
  crossingBoxes,
  curbBoxes,
  featureBoxes,
  MAX_PAVING_TILE,
  pavingBoxes,
  railwayBoxes,
} from './ground';

const KNOWN_MATERIALS = new Set<string>(MATERIAL_IDS);

const BOX_BOUNDS = { x0: -45, x1: 45, z0: -35, z1: 50, y0: -1.5, y1: 14 };

const composition = buildPlaceComposition();

function allBoxes(): Box[] {
  const rail = railwayBoxes(composition.railway);
  return [
    ...pavingBoxes(composition.ground),
    ...curbBoxes(composition.ground),
    ...composition.ground.features.flatMap((feature) => featureBoxes(feature)),
    ...canalBankBoxes(composition.canal),
    ...canalBridgeBoxes(composition.canal),
    ...rail.deck,
    ...rail.piers,
    ...rail.wall,
    ...crossingBoxes(composition.ground),
  ];
}

function expectFiniteInBounds(boxes: readonly Box[]): void {
  for (const box of boxes) {
    for (const value of [box.x, box.y, box.z, box.w, box.h, box.d]) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(box.w).toBeGreaterThan(0);
    expect(box.h).toBeGreaterThan(0);
    expect(box.d).toBeGreaterThan(0);
    expect(box.x - box.w / 2).toBeGreaterThanOrEqual(BOX_BOUNDS.x0);
    expect(box.x + box.w / 2).toBeLessThanOrEqual(BOX_BOUNDS.x1);
    expect(box.z - box.d / 2).toBeGreaterThanOrEqual(BOX_BOUNDS.z0);
    expect(box.z + box.d / 2).toBeLessThanOrEqual(BOX_BOUNDS.z1);
    expect(box.y - box.h / 2).toBeGreaterThanOrEqual(BOX_BOUNDS.y0);
    expect(box.y + box.h / 2).toBeLessThanOrEqual(BOX_BOUNDS.y1);
    expect(KNOWN_MATERIALS.has(box.material)).toBe(true);
  }
}

/** Independent centreline interpolation (arc length) for the bridge checks. */
function canalAt(plan: PlaceCanalPlan, at: number): { point: PlacePoint; width: number } {
  const lengths: number[] = [];
  for (let i = 0; i + 1 < plan.points.length; i++) {
    const a = plan.points[i];
    const b = plan.points[i + 1];
    if (a === undefined || b === undefined) continue;
    lengths.push(Math.hypot(b.x - a.x, b.z - a.z));
  }
  const total = lengths.reduce((sum, value) => sum + value, 0);
  let wanted = Math.min(1, Math.max(0, at)) * total;
  let index = 0;
  while (index < lengths.length - 1 && wanted > (lengths[index] ?? 0)) {
    wanted -= lengths[index] ?? 0;
    index++;
  }
  const a = plan.points[index] ?? { x: 0, z: 0 };
  const b = plan.points[index + 1] ?? a;
  const length = lengths[index] ?? 1;
  const local = Math.min(1, Math.max(0, wanted / length));
  return {
    point: { x: a.x + (b.x - a.x) * local, z: a.z + (b.z - a.z) * local },
    width: plan.widths[index] ?? plan.widths[0] ?? 3.4,
  };
}

describe('ground builders', () => {
  it('are deterministic for the same plan', () => {
    expect(pavingBoxes(composition.ground)).toEqual(pavingBoxes(composition.ground));
    expect(curbBoxes(composition.ground)).toEqual(curbBoxes(composition.ground));
    expect(canalBankBoxes(composition.canal)).toEqual(canalBankBoxes(composition.canal));
    expect(canalBridgeBoxes(composition.canal)).toEqual(canalBridgeBoxes(composition.canal));
    expect(railwayBoxes(composition.railway)).toEqual(railwayBoxes(composition.railway));
    expect(crossingBoxes(composition.ground)).toEqual(crossingBoxes(composition.ground));
    for (const feature of composition.ground.features) {
      expect(featureBoxes(feature)).toEqual(featureBoxes(feature));
      expect(featureBoxes(feature).length).toBeGreaterThan(0);
    }
    expect(canalRibbon(composition.canal)).toEqual(canalRibbon(composition.canal));
  });

  it('builds finite boxes with known materials inside the world', () => {
    const boxes = allBoxes();
    expect(boxes.length).toBeGreaterThan(200);
    expect(boxes.length).toBeLessThan(1500);
    expectFiniteInBounds(boxes);
  });

  it('subdivides paving into a stone pattern, never one giant slab', () => {
    const paving = pavingBoxes(composition.ground);
    expect(paving.length).toBeGreaterThan(200);
    for (const box of paving) {
      expect(box.w).toBeLessThanOrEqual(MAX_PAVING_TILE + 0.02);
      expect(box.d).toBeLessThanOrEqual(MAX_PAVING_TILE + 0.02);
    }
    // Every paving kind uses at least two tones.
    const materials = new Set(paving.map((box) => box.material));
    expect(materials.size).toBeGreaterThanOrEqual(4);
    // A central allée line runs along the lane.
    const laneLine = paving.filter((box) => box.h < 0.06 && Math.abs(box.z - 12.5) < 0.4);
    expect(laneLine.length).toBeGreaterThanOrEqual(10);
  });

  it('returns the water ribbon with the plan centreline and level', () => {
    const ribbon = canalRibbon(composition.canal);
    expect(ribbon.points).toHaveLength(composition.canal.points.length);
    expect(ribbon.widths).toEqual(composition.canal.widths);
    expect(ribbon.y).toBe(composition.canal.waterY);
    const quads = canalWaterQuads(composition.canal);
    expect(quads).toHaveLength(composition.canal.widths.length);
    for (const quad of quads) expect(quad).toHaveLength(4);
  });

  it('builds a retaining bank on both sides over the full run', () => {
    const banks = canalBankBoxes(composition.canal);
    expect(banks.length).toBeGreaterThan(40);
    for (const point of composition.canal.points) {
      const west = banks.filter((box) => box.x < point.x - 1 && Math.abs(box.z - point.z) < 8);
      const east = banks.filter((box) => box.x > point.x + 1 && Math.abs(box.z - point.z) < 8);
      expect(west.length, `west bank at z ${point.z}`).toBeGreaterThan(0);
      expect(east.length, `east bank at z ${point.z}`).toBeGreaterThan(0);
    }
    // Parapet and steps exist, so the edge is designed rather than a green line.
    expect(banks.some((box) => box.material === 'metal' && box.h > 0.7)).toBe(true);
    expect(banks.some((box) => box.h < 0.2 && box.w < 0.6)).toBe(true);
  });

  it('spans the water with real bridge decks', () => {
    const bridges = canalBridgeBoxes(composition.canal);
    expect(bridges.length).toBeGreaterThan(20);
    for (const bridge of composition.canal.bridges) {
      const at = canalAt(composition.canal, bridge.at);
      const near = bridges.filter(
        (box) =>
          Math.abs(box.z - at.point.z) <= bridge.width / 2 + 0.6 && Math.abs(box.y + box.h / 2 - bridge.deckY) < 0.4,
      );
      expect(near.length).toBeGreaterThan(0);
      const spanX0 = Math.min(...near.map((box) => box.x - box.w / 2));
      const spanX1 = Math.max(...near.map((box) => box.x + box.w / 2));
      expect(spanX0).toBeLessThanOrEqual(at.point.x - at.width / 2 + 1e-6);
      expect(spanX1).toBeGreaterThanOrEqual(at.point.x + at.width / 2 - 1e-6);
    }
  });

  it('builds the railway deck, piers and street wall', () => {
    const rail = railwayBoxes(composition.railway);
    expect(rail.deck.length).toBeGreaterThan(10);
    const slabs = rail.deck.filter((box) => Math.abs(box.y + box.h / 2 - composition.railway.deckY) < 0.05);
    expect(slabs.length).toBeGreaterThanOrEqual(10);
    for (const slab of slabs) {
      expect(slab.y + slab.h / 2).toBeCloseTo(composition.railway.deckY, 5);
    }
    expect(rail.piers.length).toBeGreaterThanOrEqual(10);
    expect(rail.wall.length).toBeGreaterThanOrEqual(5);
    for (const wall of rail.wall) {
      expect(wall.y + wall.h / 2).toBeLessThanOrEqual(composition.railway.deckY);
    }
  });

  it('leaves street bridge decks to the canal plan and only under-builds the viaduct', () => {
    const crossings = crossingBoxes(composition.ground);
    const viaduct = composition.ground.crossings.find((crossing) => crossing.kind === 'viaduct');
    expect(viaduct).toBeDefined();
    if (viaduct === undefined) return;
    const inViaduct = (box: Box): boolean =>
      box.z >= viaduct.z0 && box.z <= viaduct.z1 && box.x >= viaduct.x0 && box.x <= viaduct.x1;
    // Bridge decks come from canalBridgeBoxes, the railway deck from railwayBoxes.
    expect(crossings.every(inViaduct)).toBe(true);

    for (const crossing of composition.ground.crossings) {
      const inside = crossings.filter(
        (box) => box.z >= crossing.z0 && box.z <= crossing.z1 && box.x >= crossing.x0 && box.x <= crossing.x1,
      );
      if (crossing.kind === 'bridge') {
        // The north bridge shares its band with the viaduct crossing.
        expect(inside.filter((box) => !inViaduct(box))).toHaveLength(0);
        continue;
      }
      expect(inside.length).toBeGreaterThan(0);
      // Under-structure only: nothing reaches the deck height.
      for (const box of inside) {
        expect(box.y + box.h / 2).toBeLessThanOrEqual(crossing.deckY - 0.2 + 1e-9);
      }
    }
  });

  it('never builds a surface coplanar with a bridge or railway deck', () => {
    const tops = crossingBoxes(composition.ground).map((box) => box.y + box.h / 2);
    expect(tops.some((top) => Math.abs(top - 0.55) < 1e-6)).toBe(false);
    expect(tops.some((top) => Math.abs(top - 3.7) < 1e-6)).toBe(false);
  });

  it('keeps railway piers and retaining wall out of the canal corridor', () => {
    const rail = railwayBoxes(composition.railway);
    const problems: string[] = [];
    for (const box of [...rail.piers, ...rail.wall]) {
      if (box.x > 15.65 && box.x < 23.35) problems.push(`railway box at x ${box.x.toFixed(2)}`);
    }
    expect(problems).toEqual([]);
    // The viaduct still has piers on both banks of the canal.
    expect(rail.piers.some((box) => box.x < 15.65)).toBe(true);
    expect(rail.piers.some((box) => box.x > 23.35)).toBe(true);
  });
});
