import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Box } from '../core/kit';
import { AO_SAMPLE_OFFSET, Occupancy, cornerAo, type Axis, type Sign } from './bakedAo';

// ---------------------------------------------------------------------------
// Shared helpers and arbitraries (reused by the Property 4 and 5 tests)
// ---------------------------------------------------------------------------

/** One face corner of a box, with the arguments `cornerAo` takes for it. */
interface FaceCorner {
  p: [number, number, number];
  axis: Axis;
  sign: Sign;
  u: Axis;
  cu: Sign;
  v: Axis;
  cv: Sign;
}

const AXES: readonly Axis[] = [0, 1, 2];
const SIGNS: readonly Sign[] = [1, -1];

/** Every face corner of a box: 6 faces × 4 corners. */
function faceCorners(b: Box): FaceCorner[] {
  const center: [number, number, number] = [b.x, b.y, b.z];
  const half: [number, number, number] = [b.w / 2, b.h / 2, b.d / 2];
  const corners: FaceCorner[] = [];
  for (const axis of AXES) {
    const [u, v] = AXES.filter((a) => a !== axis) as [Axis, Axis];
    for (const sign of SIGNS)
      for (const cu of SIGNS)
        for (const cv of SIGNS) {
          const p: [number, number, number] = [...center];
          p[axis] += sign * half[axis];
          p[u] += cu * half[u];
          p[v] += cv * half[v];
          corners.push({ p, axis, sign, u, cu, v, cv });
        }
  }
  return corners;
}

/** AO level of a face corner against an occupancy. */
function levelAt(occ: Occupancy, c: FaceCorner): number {
  return cornerAo(occ, c.p, c.axis, c.sign, c.u, c.cu, c.v, c.cv);
}

/** The two side sample points of a face corner, computed as the design describes them. */
function sidePoints(c: FaceCorner, offset = AO_SAMPLE_OFFSET): [[number, number, number], [number, number, number]] {
  const out = (du: number, dv: number): [number, number, number] => {
    const q: [number, number, number] = [c.p[0], c.p[1], c.p[2]];
    q[c.axis] += c.sign * offset;
    q[c.u] += du * offset;
    q[c.v] += dv * offset;
    return q;
  };
  return [out(c.cu, 0), out(0, c.cv)];
}

/** A ground height, or no ground at all. */
const groundArb = fc.option(fc.double({ min: -5, max: 5, noNaN: true }), { nil: undefined });

/** A box size in world units, from thin trim to a large wall. */
const sizeArb = fc.double({ min: 0.05, max: 12, noNaN: true });

/**
 * One box that does not touch the ground: its bottom lies at least
 * `AO_SAMPLE_OFFSET` (plus a small float margin) above `groundY`, so no
 * corner sample can fall below the ground. With no ground, any height works.
 */
function floatingBoxArb(groundY: number | undefined): fc.Arbitrary<Box> {
  const floor = (groundY ?? -20) + AO_SAMPLE_OFFSET + 0.01;
  return fc
    .record({
      x: fc.double({ min: -50, max: 50, noNaN: true }),
      z: fc.double({ min: -50, max: 50, noNaN: true }),
      lift: fc.double({ min: 0, max: 30, noNaN: true }),
      w: sizeArb,
      h: sizeArb,
      d: sizeArb,
    })
    .map(({ x, z, lift, w, h, d }) => ({ x, y: floor + lift + h / 2, z, w, h, d, material: 'wall' as const }));
}

/** Side of one snap cell for grid-aligned box sets, in world units. */
const SNAP = 0.5;

/**
 * A box snapped to a small grid inside a 3 × 3 × 3 world-unit region, so
 * boxes of a set often touch, stack, and form inside corners.
 */
const snappedBoxArb: fc.Arbitrary<Box> = fc
  .record({
    ix: fc.integer({ min: 0, max: 5 }),
    iy: fc.integer({ min: 0, max: 5 }),
    iz: fc.integer({ min: 0, max: 5 }),
    sw: fc.integer({ min: 1, max: 3 }),
    sh: fc.integer({ min: 1, max: 3 }),
    sd: fc.integer({ min: 1, max: 3 }),
  })
  .map(({ ix, iy, iz, sw, sh, sd }) => ({
    x: (ix + sw / 2) * SNAP,
    y: (iy + sh / 2) * SNAP,
    z: (iz + sd / 2) * SNAP,
    w: sw * SNAP,
    h: sh * SNAP,
    d: sd * SNAP,
    material: 'wall' as const,
  }));

/** A set of snapped boxes with an optional ground at y = 0 (the bottom of the grid). */
const snappedSceneArb = fc.record({
  boxes: fc.array(snappedBoxArb, { minLength: 1, maxLength: 10 }),
  groundY: fc.option(fc.constant(0), { nil: undefined }),
});

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

describe('bakedAo', () => {
  // Feature: render-pipeline, Property 4: Isolated geometry is unoccluded, contact darkens
  // **Validates: Requirements 3.6**
  it('Property 4: isolated boxes are fully lit and corners with both sides occupied are darkest', () => {
    // Half 1: a single box above the ground gets level 3 at every face corner.
    fc.assert(
      fc.property(
        groundArb.chain((groundY) => fc.tuple(fc.constant(groundY), floatingBoxArb(groundY))),
        ([groundY, box]) => {
          const occ = new Occupancy([box], groundY);
          for (const c of faceCorners(box)) expect(levelAt(occ, c)).toBe(3);
        },
      ),
      { numRuns: 200 },
    );

    // Half 2: in any box set, a corner whose two side samples are occupied gets level 0.
    let contacts = 0;
    fc.assert(
      fc.property(snappedSceneArb, ({ boxes, groundY }) => {
        const occ = new Occupancy(boxes, groundY);
        for (const box of boxes)
          for (const c of faceCorners(box)) {
            const [s1, s2] = sidePoints(c);
            if (occ.has(...s1) && occ.has(...s2)) {
              contacts++;
              expect(levelAt(occ, c)).toBe(0);
            }
          }
      }),
      { numRuns: 200 },
    );
    // The snapped generator must actually produce contact corners, or half 2 is vacuous.
    expect(contacts).toBeGreaterThan(0);
  });
});
