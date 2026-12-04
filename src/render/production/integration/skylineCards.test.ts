/**
 * Deterministic-geometry and pixel checks for the distant skyline cards.
 *
 * These cover the contract the integrator relies on: byte-identical strips for
 * the same inputs, an alpha channel that is strictly a silhouette mask, a north
 * city top below the tower guard, and every quad inside the active sky
 * enclosure. No PlayCanvas device, browser or screenshot is involved; visual
 * acceptance still comes from the integrated gameplay camera.
 */
import { describe, expect, it } from 'vitest';
import { builtMeshProblems } from '../contract';
import type { BuiltMesh } from '../contract';
import { SKY_ENCLOSURE } from './sky';
import {
  SKYLINE_CARD_BOTTOM,
  SKYLINE_CARD_HEIGHT,
  SKYLINE_CARD_INSET,
  SKYLINE_CARD_TOPS,
  SKYLINE_CARD_WIDTH,
  buildSkylineCardMeshes,
  skylineCardPixels,
} from './skylineCards';
import type { SkylineCardLayer } from './skylineCards';

const WARM_HAZE = [132, 118, 142] as const;
const NEUTRAL_HAZE = [176, 168, 172] as const;
const LAYERS: readonly SkylineCardLayer[] = ['city', 'hills'];
const LIGHTS = ['warm', 'neutral'] as const;

function verts(mesh: BuiltMesh): Array<{ x: number; y: number; z: number }> {
  const out: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    out.push({ x: mesh.positions[i]!, y: mesh.positions[i + 1]!, z: mesh.positions[i + 2]! });
  }
  return out;
}

function northVertexYs(meshes: readonly BuiltMesh[]): number[] {
  const ys: number[] = [];
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const normalZ = mesh.normals?.[i + 2] ?? 0;
      if (normalZ > 0.9) ys.push(mesh.positions[i + 1]!);
    }
  }
  return ys;
}

describe('skylineCardPixels', () => {
  it('produces byte-identical strips for the same layer, light and haze', () => {
    for (const layer of LAYERS) {
      for (const light of LIGHTS) {
        const haze = light === 'warm' ? WARM_HAZE : NEUTRAL_HAZE;
        const first = skylineCardPixels(layer, light, haze);
        const second = skylineCardPixels(layer, light, haze);
        expect(first.length).toBe(SKYLINE_CARD_WIDTH * SKYLINE_CARD_HEIGHT * 4);
        expect(second).toEqual(first);
      }
    }
  });

  it('writes only alpha 0 or 255, with both present in every strip', () => {
    for (const layer of LAYERS) {
      for (const light of LIGHTS) {
        const pixels = skylineCardPixels(layer, light, WARM_HAZE);
        let transparent = 0;
        let opaque = 0;
        let invalid = 0;
        for (let i = 3; i < pixels.length; i += 4) {
          const alpha = pixels[i]!;
          if (alpha === 0) transparent += 1;
          else if (alpha === 255) opaque += 1;
          else invalid += 1;
        }
        expect(invalid).toBe(0);
        expect(transparent).toBeGreaterThan(0);
        expect(opaque).toBeGreaterThan(0);
      }
    }
  });
});

describe('buildSkylineCardMeshes', () => {
  const { city, hills } = buildSkylineCardMeshes();

  it('keeps the city north top below 16.4 while the hills rise behind it', () => {
    const cityTop = Math.max(...northVertexYs(city));
    expect(cityTop).toBeLessThan(16.4);
    expect(cityTop).toBeCloseTo(SKYLINE_CARD_TOPS.city.north, 6);

    const hillTop = Math.max(...northVertexYs(hills));
    expect(hillTop).toBeCloseTo(SKYLINE_CARD_TOPS.hills.north, 6);
    expect(hillTop).toBeGreaterThan(cityTop);
  });

  it('keeps every quad inside SKY_ENCLOSURE and every layer at one mesh', () => {
    for (const [layer, meshes] of [
      ['city', city],
      ['hills', hills],
    ] as const) {
      expect(meshes).toHaveLength(1);
      const mesh = meshes[0]!;
      expect(builtMeshProblems(mesh)).toEqual([]);
      // Four quads, eight triangles.
      expect(mesh.indices.length / 3).toBe(8);
      const expectedInset = SKYLINE_CARD_INSET[layer];
      for (const vertex of verts(mesh)) {
        expect(vertex.x).toBeGreaterThanOrEqual(SKY_ENCLOSURE.x0);
        expect(vertex.x).toBeLessThanOrEqual(SKY_ENCLOSURE.x1);
        expect(vertex.y).toBeGreaterThanOrEqual(SKY_ENCLOSURE.y0);
        expect(vertex.y).toBeLessThanOrEqual(SKY_ENCLOSURE.y1);
        expect(vertex.z).toBeGreaterThanOrEqual(SKY_ENCLOSURE.z0);
        expect(vertex.z).toBeLessThanOrEqual(SKY_ENCLOSURE.z1);
        // Each plane is exactly its inset inside the matching wall.
        const onNorth = Math.abs(vertex.z - (SKY_ENCLOSURE.z0 + expectedInset)) < 1e-9;
        const onSouth = Math.abs(vertex.z - (SKY_ENCLOSURE.z1 - expectedInset)) < 1e-9;
        const onWest = Math.abs(vertex.x - (SKY_ENCLOSURE.x0 + expectedInset)) < 1e-9;
        const onEast = Math.abs(vertex.x - (SKY_ENCLOSURE.x1 - expectedInset)) < 1e-9;
        expect(onNorth || onSouth || onWest || onEast).toBe(true);
        expect(vertex.y).toBeGreaterThanOrEqual(SKYLINE_CARD_BOTTOM);
      }
    }
  });
});
