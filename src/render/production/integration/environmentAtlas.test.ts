/**
 * Focused tests for the optional environment atlas (`place-visual` 5.41).
 *
 * No graphics device, browser, render target or GPU capture is involved. The
 * checked-in atlas is decoded and compared with a fresh deterministic authoring
 * run, the native layout and RGBP encoding are checked, and the attach handle
 * is exercised against a tiny scene double so installation, prior-state restore
 * and every failure fallback are covered without loading PlayCanvas rendering.
 */
import environmentAtlasSource from './environmentAtlas.ts?raw';
import environmentAtlasDataSource from './environmentAtlasData.ts?raw';
import {
  ADDRESS_CLAMP_TO_EDGE,
  FILTER_LINEAR,
  PIXELFORMAT_RGBA8,
  TEXTUREPROJECTION_EQUIRECT,
  TEXTURETYPE_RGBP,
} from 'playcanvas';
import type { GraphicsDevice, Texture } from 'playcanvas';
import { describe, expect, it } from 'vitest';
import {
  ENVIRONMENT_ATLAS_REGIONS,
  ENVIRONMENT_ATLAS_SIZE,
  atlasRegionRect,
  authorEnvironmentAtlas,
  candidateEnvironmentRadiance,
  decodeRgbp,
  encodeRgbp,
  environmentAtlasBytes,
  environmentAtlasChecksum,
  equirectDirection,
  validateEnvironmentAtlasData,
} from './environmentAtlasData';
import type { AtlasRegion, CandidateAtlasLight } from './environmentAtlasData';
import {
  attachCandidateEnvironmentAtlas,
  candidateAtlasBlockReason,
  candidateAtlasTextureOptions,
} from './environmentAtlas';
import type { CandidateAtlasStage } from './environmentAtlas';

const LIGHTS: readonly CandidateAtlasLight[] = ['warm', 'neutral'];
const EXPECTED_CHECKSUMS: Readonly<Record<CandidateAtlasLight, number>> = {
  warm: 0xe294e53f,
  neutral: 0x43df3c4a,
};

type Rgb = readonly [number, number, number];

interface FakeScene {
  envAtlas: Texture | null;
  prefilteredCubemaps: Texture[];
  sky: { skyMesh: unknown | null };
}

type TrackedTexture = Texture & { destroyed: number };

function fakeTexture(name: string): TrackedTexture {
  const texture = {
    name,
    destroyed: 0,
    destroy(): void {
      texture.destroyed += 1;
    },
  };
  return texture as unknown as TrackedTexture;
}

function fakeStage(scene: FakeScene): CandidateAtlasStage {
  return { device: {} as GraphicsDevice, app: { scene } } as unknown as CandidateAtlasStage;
}

function emptyScene(): FakeScene {
  return { envAtlas: null, prefilteredCubemaps: [], sky: { skyMesh: null } };
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function texel(data: Uint8Array, x: number, y: number): Rgb {
  const index = (y * ENVIRONMENT_ATLAS_SIZE + x) * 4;
  return decodeRgbp(data[index] ?? 0, data[index + 1] ?? 0, data[index + 2] ?? 0, data[index + 3] ?? 0);
}

function luminance(color: Rgb): number {
  return 0.3 * color[0] + 0.55 * color[1] + 0.15 * color[2];
}

function regionStats(data: Uint8Array, region: AtlasRegion): { mean: number; std: number } {
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let y = region.y; y < region.y + region.height; y++) {
    for (let x = region.x; x < region.x + region.width; x++) {
      const value = luminance(texel(data, x, y));
      sum += value;
      sumSquares += value * value;
      count++;
    }
  }
  const mean = sum / count;
  return { mean, std: Math.sqrt(Math.max(0, sumSquares / count - mean * mean)) };
}

/** Independent copy of the engine's 512 px rectangle, scaled to the atlas. */
function engineRect(
  kind: 'shiny' | 'roughness' | 'ambient',
  level: number,
): { x: number; y: number; width: number; height: number } {
  if (kind === 'ambient') {
    return { x: 128, y: 384, width: 64, height: 32 };
  }
  const t = 1 / 2 ** level;
  return {
    x: kind === 'shiny' ? (1 - t) * 512 : 0,
    y: (1 - t) * 512,
    width: t * 512,
    height: t * 256,
  };
}

function scaled(rect: { x: number; y: number; width: number; height: number }) {
  const scale = ENVIRONMENT_ATLAS_SIZE / 512;
  return {
    x: Math.round(rect.x * scale),
    y: Math.round(rect.y * scale),
    width: Math.round(rect.width * scale),
    height: Math.round(rect.height * scale),
  };
}

describe('PlayCanvas atlas layout', () => {
  it('uses the engine rectangles scaled to the texture size', () => {
    expect(ENVIRONMENT_ATLAS_SIZE).toBe(256);
    expect(ENVIRONMENT_ATLAS_REGIONS).toHaveLength(14);
    for (const region of ENVIRONMENT_ATLAS_REGIONS) {
      if (region.kind === 'ambient') {
        expect(region.level).toBe(0);
        expect(region).toMatchObject(scaled(engineRect('ambient', 0)));
        continue;
      }
      expect(region).toMatchObject(scaled(engineRect(region.kind, region.level)));
    }
  });

  it('covers the shader regions with no overlap', () => {
    for (const region of ENVIRONMENT_ATLAS_REGIONS) {
      expect(region.width).toBeGreaterThan(0);
      expect(region.height).toBeGreaterThan(0);
      expect(region.x).toBeGreaterThanOrEqual(0);
      expect(region.y).toBeGreaterThanOrEqual(0);
      expect(region.x + region.width).toBeLessThanOrEqual(ENVIRONMENT_ATLAS_SIZE);
      expect(region.y + region.height).toBeLessThanOrEqual(ENVIRONMENT_ATLAS_SIZE);
    }
    for (let a = 0; a < ENVIRONMENT_ATLAS_REGIONS.length; a++) {
      const first = ENVIRONMENT_ATLAS_REGIONS[a]!;
      for (let b = a + 1; b < ENVIRONMENT_ATLAS_REGIONS.length; b++) {
        const second = ENVIRONMENT_ATLAS_REGIONS[b]!;
        const overlaps =
          first.x < second.x + second.width &&
          second.x < first.x + first.width &&
          first.y < second.y + second.height &&
          second.y < first.y + first.height;
        expect(overlaps).toBe(false);
      }
    }
  });

  it('aligns the engine seam inset with the first and last texel centres', () => {
    // `mapUv` insets by 1 / 512 in atlas UV, which is half a texel at 256.
    const seamPixels = ENVIRONMENT_ATLAS_SIZE / 512;
    expect(seamPixels).toBe(0.5);
    for (const region of ENVIRONMENT_ATLAS_REGIONS) {
      expect(region.x + seamPixels).toBe(region.x + 0.5);
      expect(region.x + region.width - seamPixels).toBe(region.x + region.width - 0.5);
    }
  });
});

describe('checked-in prefiltered data', () => {
  it('is complete, deterministic and independently fingerprinted', () => {
    for (const light of LIGHTS) {
      const data = environmentAtlasBytes(light);
      expect(data).toBeInstanceOf(Uint8Array);
      expect(data).toHaveLength(ENVIRONMENT_ATLAS_SIZE * ENVIRONMENT_ATLAS_SIZE * 4);
      expect(environmentAtlasChecksum(data)).toBe(EXPECTED_CHECKSUMS[light]);
      expect(validateEnvironmentAtlasData(data)).toEqual({ ok: true });
      expect(environmentAtlasBytes(light)).toBe(data);
    }
    expect(environmentAtlasBytes('warm')).not.toEqual(environmentAtlasBytes('neutral'));
  });

  it('reproduces the checked-in bytes from the checked-in authoring model', () => {
    for (const light of LIGHTS) {
      // Same runtime: the authoring function is exactly deterministic.
      expect(authorEnvironmentAtlas(light)).toEqual(authorEnvironmentAtlas(light));

      // Cross-platform CI (Node 24) may differ by a few ULPs in the
      // transcendental functions used to place the lobes. Provenance is
      // asserted with a byte tolerance rather than refusing a 1-byte drift.
      const fresh = authorEnvironmentAtlas(light);
      const stored = environmentAtlasBytes(light);
      expect(fresh).toHaveLength(stored.length);
      let maximumDelta = 0;
      let totalDelta = 0;
      for (let index = 0; index < stored.length; index++) {
        const delta = Math.abs((fresh[index] ?? 0) - (stored[index] ?? 0));
        maximumDelta = Math.max(maximumDelta, delta);
        totalDelta += delta;
      }
      expect(maximumDelta).toBeLessThanOrEqual(2);
      expect(totalDelta / stored.length).toBeLessThan(0.01);
    }
  });

  it('keeps base-level texels consistent with the analytic environment', () => {
    const base = atlasRegionRect('shiny', 0);
    for (const light of LIGHTS) {
      const data = environmentAtlasBytes(light);
      for (const [x, y] of [
        [128, 1],
        [128, 64],
        [64, 120],
        [200, 40],
        [250, 8],
      ] as const) {
        const u = (x + 0.5) / base.width;
        const v = (y + 0.5) / base.height;
        const expected = candidateEnvironmentRadiance(light, equirectDirection(u, v));
        const actual = texel(data, x, y);
        for (let channel = 0; channel < 3; channel++) {
          const tolerance = Math.max(0.01, expected[channel]! * 0.03);
          expect(Math.abs(actual[channel]! - expected[channel]!)).toBeLessThanOrEqual(tolerance);
        }
      }
    }
  });

  it('stores the environment top at row 0 and the ground below the horizon', () => {
    for (const light of LIGHTS) {
      const data = environmentAtlasBytes(light);
      const top = luminance(texel(data, 128, 1));
      const horizon = luminance(texel(data, 128, 64));
      const ground = luminance(texel(data, 128, 120));
      expect(top).toBeLessThan(horizon);
      expect(ground).toBeLessThan(horizon);
    }
  });

  it('keeps prefiltered levels finite and smooths them as the lobe widens', () => {
    for (const light of LIGHTS) {
      const data = environmentAtlasBytes(light);
      const base = regionStats(data, atlasRegionRect('shiny', 0));
      const shiny = regionStats(data, atlasRegionRect('shiny', 6));
      const rough1 = regionStats(data, atlasRegionRect('roughness', 1));
      const rough6 = regionStats(data, atlasRegionRect('roughness', 6));
      const ambient = regionStats(data, atlasRegionRect('ambient', 0));

      // The sharp chain is a downsample of the same environment: energy stays
      // in the same range, while the footprint becomes flatter.
      expect(shiny.mean).toBeGreaterThan(base.mean * 0.8);
      expect(shiny.mean).toBeLessThan(base.mean * 1.2);
      expect(shiny.std).toBeLessThan(base.std);
      // A rough lobe is flatter than the near-sharp level and still preserves
      // usable energy for material response.
      expect(rough6.std).toBeLessThan(rough1.std * 0.75);
      expect(rough6.mean).toBeGreaterThan(base.mean * 0.7);
      expect(rough6.mean).toBeLessThan(base.mean * 1.4);
      // The Lambert block is a real, non-zero convolution, not a copy.
      expect(ambient.mean).toBeGreaterThan(0.005);
      expect(ambient.std).toBeGreaterThan(0.0005);
      for (const value of [base.mean, shiny.mean, rough6.mean, ambient.mean]) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
  });
});

describe('RGBP encoding', () => {
  it('round-trips representative linear radiance within a byte', () => {
    for (const linear of [
      [0, 0, 0],
      [0.01, 0.02, 0.04],
      [0.25, 0.5, 0.75],
      [1, 1, 1],
      [2.5, 0.4, 8],
    ] as Rgb[]) {
      const [r, g, b, a] = encodeRgbp(linear);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(255);
      const decoded = decodeRgbp(r, g, b, a);
      for (let channel = 0; channel < 3; channel++) {
        const tolerance = Math.max(0.005, linear[channel]! * 0.02);
        expect(Math.abs(decoded[channel]! - linear[channel]!)).toBeLessThanOrEqual(tolerance);
      }
    }
  });
});

describe('candidate atlas texture options', () => {
  it('declares a native RGBP equirect texture with no mip or cube map', () => {
    const data = environmentAtlasBytes('neutral');
    const options = candidateAtlasTextureOptions(data, 'neutral');
    expect(options.name).toContain('neutral');
    expect(options.width).toBe(ENVIRONMENT_ATLAS_SIZE);
    expect(options.height).toBe(ENVIRONMENT_ATLAS_SIZE);
    expect(options.format).toBe(PIXELFORMAT_RGBA8);
    expect(options.type).toBe(TEXTURETYPE_RGBP);
    expect(options.projection).toBe(TEXTUREPROJECTION_EQUIRECT);
    expect(options.mipmaps).toBe(false);
    expect(options.addressU).toBe(ADDRESS_CLAMP_TO_EDGE);
    expect(options.addressV).toBe(ADDRESS_CLAMP_TO_EDGE);
    expect(options.minFilter).toBe(FILTER_LINEAR);
    expect(options.magFilter).toBe(FILTER_LINEAR);
    expect(options.levels).toHaveLength(1);
    expect(options.levels[0]).toBe(data);
  });
});

describe('validation', () => {
  it('rejects missing, truncated and empty atlases', () => {
    expect(validateEnvironmentAtlasData(new Uint8Array(0)).ok).toBe(false);
    expect(validateEnvironmentAtlasData(new Uint8Array(16)).ok).toBe(false);
    const empty = new Uint8Array(ENVIRONMENT_ATLAS_SIZE * ENVIRONMENT_ATLAS_SIZE * 4);
    const result = validateEnvironmentAtlasData(empty);
    expect(result.ok).toBe(false);
    expect(result.reason).toBeDefined();
  });

  it('rejects a truncated checked-in atlas without throwing', () => {
    const truncated = environmentAtlasBytes('warm').slice(0, 1234);
    expect(validateEnvironmentAtlasData(truncated).ok).toBe(false);
  });
});

describe('attach lifecycle', () => {
  it('installs, reports ownership and restores the prior null state once', () => {
    const scene = emptyScene();
    const texture = fakeTexture('candidate');
    let seenLight: CandidateAtlasLight | null = null;
    let seenData: Uint8Array | null = null;

    const result = attachCandidateEnvironmentAtlas(fakeStage(scene), 'warm', {
      createTexture: (_device, data, light) => {
        seenData = data;
        seenLight = light;
        return texture;
      },
    });

    expect(result.status).toBe('attached');
    expect(seenLight).toBe('warm');
    expect(seenData).toBe(environmentAtlasBytes('warm'));
    expect(scene.envAtlas).toBe(texture);

    if (result.status !== 'attached') return;
    result.dispose();
    expect(scene.envAtlas).toBeNull();
    expect(texture.destroyed).toBe(1);
    result.dispose();
    expect(texture.destroyed).toBe(1);
  });

  it('restores a prior externally-owned atlas and destroys only its own texture', () => {
    const scene = emptyScene();
    const prior = fakeTexture('prior');
    scene.envAtlas = prior;
    const texture = fakeTexture('candidate');

    const result = attachCandidateEnvironmentAtlas(fakeStage(scene), 'neutral', {
      createTexture: () => texture,
    });
    expect(result.status).toBe('attached');
    expect(scene.envAtlas).toBe(texture);
    if (result.status !== 'attached') return;

    result.dispose();
    expect(scene.envAtlas).toBe(prior);
    expect(texture.destroyed).toBe(1);
    expect(prior.destroyed).toBe(0);
  });

  it('blocks a second attach instead of orphaning the first candidate', () => {
    const scene = emptyScene();
    const first = fakeTexture('first');
    const second = fakeTexture('second');
    const firstResult = attachCandidateEnvironmentAtlas(fakeStage(scene), 'warm', {
      createTexture: () => first,
    });
    expect(firstResult.status).toBe('attached');

    let created = false;
    const secondResult = attachCandidateEnvironmentAtlas(fakeStage(scene), 'neutral', {
      createTexture: () => {
        created = true;
        return second;
      },
    });
    expect(secondResult).toEqual({ status: 'blocked', reason: 'already-attached' });
    expect(created).toBe(false);
    expect(scene.envAtlas).toBe(first);

    if (firstResult.status !== 'attached') return;
    firstResult.dispose();
    expect(scene.envAtlas).toBeNull();
    expect(first.destroyed).toBe(1);
    expect(second.destroyed).toBe(0);
  });

  it('does not clobber a newer scene owner on dispose', () => {
    const scene = emptyScene();
    const texture = fakeTexture('candidate');
    const newer = fakeTexture('newer');
    const result = attachCandidateEnvironmentAtlas(fakeStage(scene), 'warm', {
      createTexture: () => texture,
    });
    expect(result.status).toBe('attached');
    scene.envAtlas = newer;
    if (result.status !== 'attached') return;
    result.dispose();
    expect(scene.envAtlas).toBe(newer);
    expect(texture.destroyed).toBe(1);
    expect(newer.destroyed).toBe(0);
  });

  it('blocks when a prior prefiltered environment owns the scene atlas', () => {
    const scene = emptyScene();
    scene.prefilteredCubemaps = [fakeTexture('prefiltered')];
    let created = false;
    const result = attachCandidateEnvironmentAtlas(fakeStage(scene), 'warm', {
      createTexture: () => {
        created = true;
        return fakeTexture('candidate');
      },
    });
    expect(result).toEqual({ status: 'blocked', reason: 'prior-prefiltered-environment' });
    expect(scene.envAtlas).toBeNull();
    expect(created).toBe(false);
  });

  it('blocks when an engine sky mesh is visible', () => {
    const scene = emptyScene();
    scene.sky.skyMesh = {};
    let created = false;
    const result = attachCandidateEnvironmentAtlas(fakeStage(scene), 'warm', {
      createTexture: () => {
        created = true;
        return fakeTexture('candidate');
      },
    });
    expect(result).toEqual({ status: 'blocked', reason: 'visible-sky-mesh' });
    expect(created).toBe(false);
  });

  it('falls back without an atlas when texture creation throws', () => {
    const scene = emptyScene();
    const result = attachCandidateEnvironmentAtlas(fakeStage(scene), 'warm', {
      createTexture: () => {
        throw new Error('upload failed');
      },
    });
    expect(result.status).toBe('blocked');
    if (result.status !== 'blocked') return;
    expect(result.reason).toContain('texture-unavailable');
    expect(scene.envAtlas).toBeNull();
    expect(scene.sky.skyMesh).toBeNull();
  });

  it('falls back if the scene rejects the atlas and releases its texture', () => {
    const target = emptyScene();
    const scene = new Proxy(target, {
      set(object, property, value) {
        if (property === 'envAtlas') throw new Error('scene is locked');
        return Reflect.set(object, property, value);
      },
    });
    const texture = fakeTexture('candidate');
    const result = attachCandidateEnvironmentAtlas(
      { device: {} as GraphicsDevice, app: { scene } } as unknown as CandidateAtlasStage,
      'warm',
      { createTexture: () => texture },
    );
    expect(result.status).toBe('blocked');
    if (result.status !== 'blocked') return;
    expect(result.reason).toContain('environment-unavailable');
    expect(texture.destroyed).toBe(1);
    expect(target.envAtlas).toBeNull();
  });

  it('writes only envAtlas on the scene', () => {
    const target = emptyScene();
    const writes: string[] = [];
    const scene = new Proxy(target, {
      set(object, property, value) {
        writes.push(String(property));
        return Reflect.set(object, property, value);
      },
    });
    const result = attachCandidateEnvironmentAtlas(
      { device: {} as GraphicsDevice, app: { scene } } as unknown as CandidateAtlasStage,
      'warm',
      { createTexture: () => fakeTexture('candidate') },
    );
    expect(result.status).toBe('attached');
    if (result.status !== 'attached') return;
    result.dispose();
    expect(writes).toEqual(['envAtlas', 'envAtlas']);
  });

  it('exposes the same block policy without a stage', () => {
    expect(candidateAtlasBlockReason(emptyScene())).toBeNull();
    const scene = emptyScene();
    scene.prefilteredCubemaps = [fakeTexture('prefiltered')];
    expect(candidateAtlasBlockReason(scene)).toBe('prior-prefiltered-environment');
  });

  it('rejects an unknown light at runtime', () => {
    const result = attachCandidateEnvironmentAtlas(
      fakeStage(emptyScene()),
      'unknown' as unknown as CandidateAtlasLight,
    );
    expect(result).toEqual({ status: 'blocked', reason: 'unknown-light' });
  });
});

describe('source guardrails', () => {
  it('does not call a runtime render-target or engine atlas prefilter helper', () => {
    const code = stripComments(environmentAtlasSource);
    expect(code).not.toMatch(/\bRenderTarget\b/);
    expect(code).not.toMatch(/\bEnvLighting\b/);
    expect(code).not.toMatch(/generateAtlas\s*\(/);
    expect(code).not.toMatch(/generateLightingSource\s*\(/);
    expect(code).not.toMatch(/reprojectTexture\s*\(/);
  });

  it('keeps the data module independent of the PlayCanvas runtime', () => {
    expect(environmentAtlasDataSource).not.toMatch(/from\s+['"]playcanvas['"]/);
    expect(environmentAtlasDataSource).not.toMatch(/document\./);
    expect(environmentAtlasDataSource).not.toMatch(/Math\.random/);
    expect(environmentAtlasDataSource).not.toMatch(/Date\.now/);
  });
});
