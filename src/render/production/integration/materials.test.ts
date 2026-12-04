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
