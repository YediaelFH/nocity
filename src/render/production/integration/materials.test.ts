/**
 * Paved-surface material contract: reduced ground tints, fine slab/sett scale,
 * and shared-key reuse. Pure PlayCanvas material objects (no device, no DOM).
 */
import { Color, StandardMaterial } from 'playcanvas';
import { describe, expect, it } from 'vitest';
import type { MaterialKey, SliceMaterials } from '../../slice/cAssets';
import { PALETTE_TINTS } from '../contract';
import { designSurface, groundSurfaceFor } from './materials';

const KEYS: readonly MaterialKey[] = [
  'plaster',
  'stone',
  'paving',
  'asphalt',
  'tactile',
  'paintedWood',
  'timber',
  'roof',
  'metal',
  'chairMetal',
  'cloth',
  'glass',
  'interior',
  'windowGlow',
  'bulb',
  'sign',
  'bark',
  'canopy',
  'canopyLight',
  'canopyDeep',
  'blossom',
  'flowerWhite',
  'soil',
  'water',
  'backdrop',
];

function neutralMaterials(): SliceMaterials {
  const materials = Object.fromEntries(KEYS.map((key) => [key, new StandardMaterial()])) as SliceMaterials;
  // Mirror the neutral lighting pass: the clones override this source tint.
  materials.paving.diffuse = new Color(0.6, 0.58, 0.55);
  return materials;
}

function luma(color: { r: number; g: number; b: number }): number {
  return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

describe('production ground materials', () => {
  it('reduces the paved tints below every façade palette tint', () => {
    const materials = neutralMaterials();
    const ground = groundSurfaceFor(materials);

    expect(luma(ground('stone').diffuse)).toBeLessThan(luma(ground('paving').diffuse));

    const paved = [
      ground('stone').diffuse,
      ground('paving').diffuse,
      designSurface('room', materials).diffuse,
      designSurface('warmJoints', materials).diffuse,
      designSurface('coolJoints', materials).diffuse,
      designSurface('apron', materials).diffuse,
    ];
    const brightestPaved = Math.max(...paved.map((color) => luma(color)));
    const darkestFacade = Math.min(...PALETTE_TINTS.map((tint) => luma({ r: tint[0], g: tint[1], b: tint[2] })));
    expect(brightestPaved).toBeLessThan(darkestFacade);
  });

  it('tints each paved role and keeps the shared-key resolution', () => {
    const materials = neutralMaterials();
    const ground = groundSurfaceFor(materials);

    expect([ground('stone').diffuse.r, ground('stone').diffuse.g, ground('stone').diffuse.b]).toEqual([
      0.3, 0.29, 0.27,
    ]);
    expect([ground('paving').diffuse.r, ground('paving').diffuse.g, ground('paving').diffuse.b]).toEqual([
      0.48, 0.462, 0.432,
    ]);
    expect(ground('paving')).not.toBe(materials.paving);
    expect(ground('metal')).toBe(materials.metal);

    const room = designSurface('room', materials);
    expect([room.diffuse.r, room.diffuse.g, room.diffuse.b]).toEqual([0.444, 0.408, 0.36]);
    const warm = designSurface('warmJoints', materials);
    expect([warm.diffuse.r, warm.diffuse.g, warm.diffuse.b]).toEqual([0.468, 0.42, 0.36]);
    const cool = designSurface('coolJoints', materials);
    expect([cool.diffuse.r, cool.diffuse.g, cool.diffuse.b]).toEqual([0.372, 0.384, 0.372]);

    // One clone per role: repeated lookups reuse the same material instance.
    expect(groundSurfaceFor(materials)('paving')).toBe(ground('paving'));
    expect(designSurface('room', materials)).toBe(room);
  });

  it('reads footway slabs at 0.5 m and carriageway setts at 0.19 m', () => {
    const materials = neutralMaterials();
    const ground = groundSurfaceFor(materials);

    // Four slabs per texture repeat: repeat x tiling = one repeat.
    expect(ground('paving').diffuseMapTiling.x).toBeCloseTo(1 / 2.0, 6);
    expect(ground('stone').diffuseMapTiling.x).toBeCloseTo(1 / 0.76, 6);
    expect(designSurface('room', materials).diffuseMapTiling.x).toBeCloseTo(1 / 2.0, 6);
    expect(designSurface('warmJoints', materials).diffuseMapTiling.x).toBeCloseTo(1 / 1.4, 6);
  });
});

describe('candidate paving response', () => {
  const nearest = (value: number): number => Math.round(value * 1e6) / 1e6;
  const tintOf = (material: StandardMaterial): readonly [number, number, number] => [
    nearest(material.diffuse.r),
    nearest(material.diffuse.g),
    nearest(material.diffuse.b),
  ];

  it('is opt-in only and preserves the omitted-setting values and instances', () => {
    const materials = neutralMaterials();
    const shipped = groundSurfaceFor(materials);
    const candidate = groundSurfaceFor(materials, { response: 'candidate' });

    // Omitted options are the shipped response, not a URL or preset lookup.
    expect(groundSurfaceFor(materials, {})).toBe(shipped);
    expect(groundSurfaceFor(materials, { response: 'shipped' })).toBe(shipped);
    expect(tintOf(shipped('stone'))).toEqual([0.3, 0.29, 0.27]);
    expect(tintOf(shipped('paving'))).toEqual([0.48, 0.462, 0.432]);
    expect(tintOf(designSurface('room', materials))).toEqual([0.444, 0.408, 0.36]);

    // The candidate is a distinct clone, cached per response, and does not
    // replace the shipped resolver or the design-surface clones.
    expect(candidate).not.toBe(shipped);
    expect(candidate('paving')).not.toBe(shipped('paving'));
    expect(groundSurfaceFor(materials, { response: 'candidate' })).toBe(candidate);
    expect(groundSurfaceFor(materials)).toBe(shipped);
    expect(tintOf(shipped('paving'))).toEqual([0.48, 0.462, 0.432]);
    expect(designSurface('room', materials, {})).toBe(designSurface('room', materials));
    expect(tintOf(designSurface('room', materials))).toEqual([0.444, 0.408, 0.36]);
  });

  it('separates street, sidewalk and plaza roles without a global grade', () => {
    const materials = neutralMaterials();
    const shipped = groundSurfaceFor(materials);
    const candidate = groundSurfaceFor(materials, { response: 'candidate' });

    // 5.49 sets the candidate carriageway to the approved mid-tone road value.
    // The footway stays the brightest paved role and the plaza rooms sit
    // between the apron and the footway.
    expect(tintOf(candidate('stone'))).toEqual([0.36, 0.36, 0.37]);
    expect(luma({ r: 0.36, g: 0.36, b: 0.37 })).toBeLessThan(luma(candidate('paving').diffuse));

    const designKinds = ['apron', 'coolJoints', 'room', 'warmJoints'] as const;
    const shippedTints = designKinds.map((kind) => tintOf(designSurface(kind, materials)));
    const candidateTints = designKinds.map((kind) => tintOf(designSurface(kind, materials, { response: 'candidate' })));

    const lumas = candidateTints.map((tint) => luma({ r: tint[0], g: tint[1], b: tint[2] }));
    expect(lumas[0]).toBeLessThan(lumas[1]!);
    expect(lumas[1]).toBeLessThan(lumas[2]!);
    expect(lumas[2]).toBeLessThan(lumas[3]!);
    expect(lumas[3]).toBeLessThan(
      Math.min(...PALETTE_TINTS.map((tint) => luma({ r: tint[0], g: tint[1], b: tint[2] }))),
    );

    // Modest, per-role deltas for the design surfaces: no channel moves more
    // than 0.02 and the street cools while the plaza warms, so this is not one
    // global grade. The candidate street sett is deliberately the larger,
    // approved road-value change and is checked above.
    candidateTints.forEach((tint, index) => {
      const before = shippedTints[index]!;
      tint.forEach((channel, c) => {
        expect(Number.isFinite(channel)).toBe(true);
        expect(channel).toBeGreaterThanOrEqual(0.25);
        expect(channel).toBeLessThanOrEqual(0.55);
        expect(Math.abs(channel - (before[c] ?? 0))).toBeLessThanOrEqual(0.0201);
      });
    });
    const cooledStreet = candidate('stone').diffuse.b > shipped('stone').diffuse.b;
    const warmedPlaza =
      (candidateTints[3]![0] ?? 0) > (shippedTints[3]![0] ?? 0) &&
      (candidateTints[3]![2] ?? 0) < (shippedTints[3]![2] ?? 0);
    expect(cooledStreet).toBe(true);
    expect(warmedPlaza).toBe(true);

    // Every design kind is defined for the candidate, not just the four sampled.
    for (const kind of designKinds) {
      expect(designSurface(kind, materials, { response: 'candidate' })).not.toBe(designSurface(kind, materials));
    }
    expect(shipped('stone')).not.toBe(candidate('stone'));
  });

  it('maps candidate drains to a matte non-metal sett clone created once per scene', () => {
    const materials = neutralMaterials();
    const shipped = groundSurfaceFor(materials);
    const candidate = groundSurfaceFor(materials, { response: 'candidate' });
    const drain = candidate('metal');

    // The shipped response keeps the shared C2 metal byte-for-byte.
    expect(shipped('metal')).toBe(materials.metal);
    // The candidate replaces the near-black metal with a sett clone.
    expect(drain).not.toBe(materials.metal);
    expect(candidate('metal')).toBe(drain);
    expect([drain.diffuse.r, drain.diffuse.g, drain.diffuse.b]).toEqual([0.22, 0.22, 0.23]);
    expect(drain.metalness).toBe(0);
    expect(drain.gloss).toBeCloseTo(0.1, 6);
    expect(drain.diffuseMap).toBe(materials.paving.diffuseMap);
    expect(drain.diffuseMapTiling.x).toBeCloseTo(candidate('stone').diffuseMapTiling.x, 6);
    // A fresh resolver for the same base reuses the same scene-owned clone.
    expect(groundSurfaceFor(materials, { response: 'candidate' })('metal')).toBe(drain);
  });

  it('keeps the paving family, texture and shared-key resolution unchanged', () => {
    const materials = neutralMaterials();
    const shipped = groundSurfaceFor(materials);
    const candidate = groundSurfaceFor(materials, { response: 'candidate' });

    expect(candidate('paving').diffuseMap).toBe(materials.paving.diffuseMap);
    expect(candidate('stone').diffuseMap).toBe(materials.paving.diffuseMap);
    // The candidate drain keeps the sett texture family but is its own clone.
    expect(candidate('metal')).not.toBe(materials.metal);
    expect(shipped('metal')).toBe(materials.metal);
    expect(candidate('metal').diffuseMap).toBe(materials.paving.diffuseMap);
    expect(candidate('plaster')).toBe(materials.plaster);
    expect(candidate('paving').diffuseMapTiling.x).toBeCloseTo(shipped('paving').diffuseMapTiling.x, 6);
    expect(candidate('stone').diffuseMapTiling.x).toBeCloseTo(shipped('stone').diffuseMapTiling.x, 6);
    expect(candidate('paving').gloss).toBeCloseTo(shipped('paving').gloss, 6);
    expect(designSurface('room', materials, { response: 'candidate' }).gloss).toBeCloseTo(
      designSurface('room', materials).gloss,
      6,
    );
  });
});
