/**
 * Growth-envelope property for live note placements.
 *
 * The site rect is the authored growth envelope, not a comment: for every
 * generated thread list the real `assignNoteSites` + `noteBuildingSpec` output
 * must stay inside its site, the café must stay clear of the side lane and the
 * right neighbour, and the entrance must keep its anchor. Apartments may change
 * height only. Built AABBs come from the real production builder, not the plan
 * rects.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildBuilding } from '../buildings';
import { entranceWorld } from '../buildings/contract';
import { FLOOR_HEIGHT } from '../contract';
import type { BuildingSpec, BuiltBuilding, PlacePlan, SiteSpec } from '../contract';
import { NOTE_SITE_ORDER, buildIntegratedPlacePlan } from './district';
import { APARTMENT_STOREY_CAP, CAFE_BAY_CAP, assignNoteSites, noteBuildingSpec } from './noteSites';
import type { NotePlacement } from './noteSites';

const EPS = 1e-6;
/** Minimum clear width the envelope keeps between built east edge and the lane. */
const LANE_CLEARANCE = 0.25;
/** Pinned landmark crown; apartment growth may not plan a taller ridge. */
const LANDMARK_CROWN = 17;
/**
 * Measured builder overshoot above the planned apartment ridge (~1.04 m on the
 * mansard). The built top is real geometry, so it is bounded at the crown plus
 * this stated allowance instead of being reported as the planned 17 m.
 */
const APARTMENT_TOP_OVERSHOOT = 1.1;

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

interface Aabb {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
}

function footprintRect(spec: BuildingSpec): Rect {
  return {
    x0: spec.x - spec.width / 2,
    z0: spec.z - spec.depth / 2,
    x1: spec.x + spec.width / 2,
    z1: spec.z + spec.depth / 2,
  };
}

/** World AABB of the real built geometry. */
function builtAabb(built: BuiltBuilding): Aabb {
  const aabb: Aabb = {
    x0: Number.POSITIVE_INFINITY,
    y0: Number.POSITIVE_INFINITY,
    z0: Number.POSITIVE_INFINITY,
    x1: Number.NEGATIVE_INFINITY,
    y1: Number.NEGATIVE_INFINITY,
    z1: Number.NEGATIVE_INFINITY,
  };
  for (const mesh of built.meshes ?? []) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const x = mesh.positions[i]!;
      const y = mesh.positions[i + 1]!;
      const z = mesh.positions[i + 2]!;
      aabb.x0 = Math.min(aabb.x0, x);
      aabb.y0 = Math.min(aabb.y0, y);
      aabb.z0 = Math.min(aabb.z0, z);
      aabb.x1 = Math.max(aabb.x1, x);
      aabb.y1 = Math.max(aabb.y1, y);
      aabb.z1 = Math.max(aabb.z1, z);
    }
  }
  return aabb;
}

/** Plan-view gap between two rects; 0 when they touch or overlap. */
function rectGap(a: Rect, b: Rect): number {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0);
  const dz = Math.max(a.z0 - b.z1, b.z0 - a.z1, 0);
  return Math.hypot(dx, dz);
}

/** True when the anchor lies inside the built AABB in plan and height. */
function pointInAabb(aabb: Aabb, point: { x: number; z: number }): boolean {
  return point.x >= aabb.x0 - EPS && point.x <= aabb.x1 + EPS && point.z >= aabb.z0 - EPS && point.z <= aabb.z1 + EPS;
}

/** The real composed plan and its static built geometry, measured once. */
const PLAN: PlacePlan = buildIntegratedPlacePlan();
const MASSES: readonly BuildingSpec[] = [...PLAN.buildings, ...PLAN.background];
const STATIC_BUILT = new Map<string, Aabb>(MASSES.map((mass) => [mass.id, builtAabb(buildBuilding(mass))]));
const MASSES_BY_ID = new Map(MASSES.map((mass) => [mass.id, mass]));
const LANE_WEST = PLAN.ground.patches.find((patch) => patch.id === 'side-lane')!.x0;
const TOWER = PLAN.background.find((mass) => mass.id === 'nocity-tower')!;

function siteOf(key: string): SiteSpec {
  const site = PLAN.sites.find((candidate) => candidate.key === key);
  if (site === undefined) throw new Error(`test: no site ${key}`);
  return site;
}

function stageSpec(placement: NotePlacement, stage: number): BuildingSpec {
  const stagePlacement =
    placement.kind === 'apartment'
      ? { ...placement, bays: 0, storeys: stage }
      : { ...placement, bays: stage, storeys: 0 };
  return noteBuildingSpec(PLAN, stagePlacement);
}

function stagesFor(placement: NotePlacement): number {
  if (placement.kind === 'cafe') return CAFE_BAY_CAP;
  if (placement.kind === 'apartment') return APARTMENT_STOREY_CAP;
  return 0;
}

describe('growth envelope', () => {
  // Feature: place-visual, Property 8: Growth stages stay inside their site envelope and clear of neighbours, routes and entrances
  it('keeps every grown stage inside its site, route and neighbour envelopes', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            threadId: fc.string({ minLength: 1, maxLength: 24 }),
            title: fc.string({ maxLength: 40 }),
            floors: fc.integer({ min: 0, max: 12 }),
          }),
          { minLength: 1, maxLength: NOTE_SITE_ORDER.length },
        ),
        (threads) => {
          const { placements } = assignNoteSites(threads);

          placements.forEach((placement) => {
            const site = siteOf(placement.siteKey);
            const baseSpec = stageSpec(placement, 0);
            const baseFootprint = footprintRect(baseSpec);
            const baseBuilt = builtAabb(buildBuilding(baseSpec));
            const baseEntrance = entranceWorld(baseSpec);

            // The assigned site must geometrically contain the mass it claims,
            // and the café's reserved terrace must lie east of its base built
            // mass. Unlike an index equality, these fail when a site or mass
            // mapping is wrong.
            expect(baseFootprint.x0).toBeGreaterThanOrEqual(site.x0 - EPS);
            expect(baseFootprint.z0).toBeGreaterThanOrEqual(site.z0 - EPS);
            expect(baseFootprint.x1).toBeLessThanOrEqual(site.x1 + EPS);
            expect(baseFootprint.z1).toBeLessThanOrEqual(site.z1 + EPS);
            if (placement.kind === 'cafe') {
              expect(baseSpec.grow).toBe('east');
              expect(site.x1).toBeGreaterThan(baseBuilt.x1 + EPS);
            }

            for (let stage = 0; stage <= stagesFor(placement); stage++) {
              const spec = stage === 0 ? baseSpec : stageSpec(placement, stage);
              const built = stage === 0 ? baseBuilt : builtAabb(buildBuilding(spec));

              // The authored site rect is the hard envelope for the footprint,
              // including the café's reserved terrace strip.
              const footprint = footprintRect(spec);
              expect(footprint.x0).toBeGreaterThanOrEqual(site.x0 - EPS);
              expect(footprint.z0).toBeGreaterThanOrEqual(site.z0 - EPS);
              expect(footprint.x1).toBeLessThanOrEqual(site.x1 + EPS);
              expect(footprint.z1).toBeLessThanOrEqual(site.z1 + EPS);

              // The pinned edges never move; growth only adds toward `grow`.
              expect(footprint.x0).toBeCloseTo(baseFootprint.x0, 6);
              expect(footprint.z0).toBeCloseTo(baseFootprint.z0, 6);
              expect(footprint.z1).toBeCloseTo(baseFootprint.z1, 6);

              // Neighbour clearance: growth must never create a new built
              // collision. Pairs already touching/overlapping in the base
              // stage are pre-existing built overhang contact, not growth.
              for (const other of MASSES) {
                if (other.id === placement.massId) continue;
                const otherBuilt = STATIC_BUILT.get(other.id)!;
                if (rectGap(baseBuilt, otherBuilt) <= EPS) continue;
                expect(
                  rectGap(built, otherBuilt),
                  `${placement.massId} vs ${other.id} at stage ${stage}`,
                ).toBeGreaterThan(0);
              }

              // The entrance anchor is stable through growth and is never newly
              // covered by geometry the stage adds. The café's explicit anchor
              // stays proud of the whole built mass.
              const entrance = entranceWorld(spec);
              expect(entrance.x).toBeCloseTo(baseEntrance.x, 6);
              expect(entrance.z).toBeCloseTo(baseEntrance.z, 6);
              expect(pointInAabb(built, entrance)).toBe(pointInAabb(baseBuilt, entrance));
              // Buildings now stand on their footprints (front plane on the
              // front edge), so the café anchor sits in its doorway threshold
              // under the awning rather than proud of the whole mass.

              if (placement.kind === 'cafe') {
                // One whole bay fills the reserved terrace and stops at the site
                // edge; real built overhang still keeps the lane clear.
                expect(built.x1).toBeLessThanOrEqual(LANE_WEST - LANE_CLEARANCE + EPS);
                if (stage > 0) expect(footprint.x1).toBeCloseTo(site.x1, 6);
                else expect(footprint.x1).toBeCloseTo(baseFootprint.x1, 6);
                expect(built.x0).toBeCloseTo(baseBuilt.x0, 6);
                expect(built.z0).toBeCloseTo(baseBuilt.z0, 6);
                expect(built.z1).toBeCloseTo(baseBuilt.z1, 6);
                expect(rectGap(built, STATIC_BUILT.get('right-neighbour')!)).toBeGreaterThan(0);
              }

              if (placement.kind === 'apartment') {
                // Storeys change height only: plan footprint and built plan
                // extents are pinned.
                expect(footprint.x0).toBeCloseTo(baseFootprint.x0, 6);
                expect(footprint.x1).toBeCloseTo(baseFootprint.x1, 6);
                expect(footprint.z0).toBeCloseTo(baseFootprint.z0, 6);
                expect(footprint.z1).toBeCloseTo(baseFootprint.z1, 6);
                expect(built.x0).toBeCloseTo(baseBuilt.x0, 6);
                expect(built.x1).toBeCloseTo(baseBuilt.x1, 6);
                expect(built.z0).toBeCloseTo(baseBuilt.z0, 6);
                expect(built.z1).toBeCloseTo(baseBuilt.z1, 6);

                // Two truths, stated separately: the planned ridge reaches the
                // documented landmark crown only at the final stage, while the
                // measured built top overshoots the ridge by the builder's real
                // mansard allowance.
                expect(spec.ridge).toBeLessThanOrEqual(LANDMARK_CROWN + EPS);
                expect(spec.ridge).toBeLessThanOrEqual(TOWER.ridge + EPS);
                if (stage === APARTMENT_STOREY_CAP) {
                  expect(spec.ridge).toBeCloseTo(LANDMARK_CROWN, 6);
                }
                expect(spec.height).toBeCloseTo(baseSpec.height + stage * FLOOR_HEIGHT, 6);
                expect(spec.ridge).toBeCloseTo(baseSpec.ridge + stage * FLOOR_HEIGHT, 6);
                expect(spec.floors).toBe(baseSpec.floors + stage);
                expect(built.y1).toBeGreaterThanOrEqual(spec.ridge - EPS);
                expect(built.y1).toBeLessThanOrEqual(LANDMARK_CROWN + APARTMENT_TOP_OVERSHOOT + EPS);
                if (stage > 0) expect(built.y1).toBeGreaterThan(baseBuilt.y1 + EPS);

                // The recessed apartment entrance legitimately sits inside the
                // built plan AABB, so its world anchor and covered state must
                // stay identical rather than merely matching the base state.
                expect(entrance).toEqual(baseEntrance);
                expect(pointInAabb(baseBuilt, baseEntrance)).toBe(true);
                expect(pointInAabb(built, entrance)).toBe(true);
              }
            }
          });
        },
      ),
      { numRuns: 120 },
    );
  }, 30_000);

  it('pins the reviewed growth caps and the two apartment height truths', () => {
    // If a cap moves, this test fails and forces the documented envelope (and
    // the derived stage counts above) to be updated deliberately.
    expect(CAFE_BAY_CAP).toBe(1);
    expect(APARTMENT_STOREY_CAP).toBe(2);

    const apartment = MASSES_BY_ID.get('apartment-west')!;
    expect(apartment.ridge + APARTMENT_STOREY_CAP * FLOOR_HEIGHT).toBeCloseTo(LANDMARK_CROWN, 6);
    expect(TOWER.ridge).toBeCloseTo(LANDMARK_CROWN, 6);

    const placement = assignNoteSites([
      { threadId: 'cap-cafe', title: 'Cap café', floors: 2 },
      { threadId: 'cap-apartment', title: 'Cap apartment', floors: 12 },
    ]).placements[1]!;
    expect(placement.kind).toBe('apartment');
    const built = builtAabb(buildBuilding(stageSpec(placement, APARTMENT_STOREY_CAP)));
    // Planned ridge at 17 m, measured built top above it but inside the stated
    // overshoot bound; the built top is not the planned ridge.
    expect(built.y1).toBeGreaterThan(LANDMARK_CROWN);
    expect(built.y1).toBeLessThanOrEqual(LANDMARK_CROWN + APARTMENT_TOP_OVERSHOOT + EPS);
  });
});
