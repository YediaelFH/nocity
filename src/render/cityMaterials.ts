import { BLEND_ADDITIVE, BLEND_NORMAL, Color, StandardMaterial, Vec2 } from 'playcanvas';
import type { GraphicsDevice, Texture } from 'playcanvas';
import type { MaterialId } from '../core/kit';
import type { BoxMeshOptions, MaterialLookup } from './boxMesh';
import type { EnvParams, Rgb } from './environment';
import {
  INTERIOR_VARIANTS,
  SHOP_VARIANTS,
  TEXELS_PER_UNIT,
  asphalt,
  brick,
  canvasTexture,
  cobbles,
  grass,
  lanternPaper,
  leaves,
  noise,
  paving,
  plaster,
  radialGlow,
  roofTiles,
  shopfronts,
  shutterRibs,
  signCanvases,
  slate,
  stoneBlock,
  stripes,
  waterGlow,
  waterRipples,
  windowInteriors,
  wood,
} from './pixelTextures';

/** Cozy base colors for walls, indexed by `paletteIndex` (PALETTE_COUNT = 6). */
const PALETTE: readonly Rgb[] = [
  [0.94, 0.87, 0.73], // 0 warm cream plaster
  [0.72, 0.41, 0.3], // 1 terracotta / brick
  [0.61, 0.69, 0.52], // 2 sage / olive plaster
  [0.47, 0.55, 0.65], // 3 slate blue-grey
  [0.73, 0.69, 0.62], // 4 warm stone
  [0.84, 0.61, 0.6], // 5 dusty rose
];

/** Accent colors for fabric and the title sign, indexed by `accentIndex` (ACCENT_COUNT = 5). */
const ACCENTS: readonly Rgb[] = [
  [0.66, 0.29, 0.27], // 0 dusty red
  [0.19, 0.4, 0.3], // 1 deep green
  [0.9, 0.66, 0.29], // 2 amber
  [0.88, 0.46, 0.37], // 3 coral
  [0.93, 0.88, 0.76], // 4 cream
];

/** Number of light groups windows are split into. */
export const WINDOW_GROUPS = 5;

/** Mesh options every building uses with this library. */
export const BUILDING_MESH_OPTIONS: Omit<BoxMeshOptions, 'seed'> = {
  faceAtlas: { window: INTERIOR_VARIANTS, glass: SHOP_VARIANTS, sign: 1 },
  groups: { window: WINDOW_GROUPS },
};

/** Emissive temperature and intensity per window group: amber, warm white, peach, ochre, soft amber. */
const WINDOW_TINTS: readonly { color: Rgb; mult: number }[] = [
  { color: [1, 0.74, 0.44], mult: 1.06 },
  { color: [1, 0.9, 0.74], mult: 0.9 },
  { color: [1, 0.66, 0.48], mult: 1.12 },
  { color: [1, 0.8, 0.38], mult: 1.18 },
  { color: [1, 0.86, 0.62], mult: 0.82 },
];

const toColor = (c: Rgb, f = 1) => new Color(c[0] * f, c[1] * f, c[2] * f);
const tiling = (worldUnitsPerRepeat: number) => new Vec2(1 / worldUnitsPerRepeat, 1 / worldUnitsPerRepeat);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Textures {
  plaster: Texture;
  brick: Texture;
  roof: Texture;
  paving: Texture;
  cobbles: Texture;
  asphalt: Texture;
  grass: Texture;
  wood: Texture;
  darkWood: Texture;
  scaffold: Texture;
  shutter: Texture;
  leaves: Texture;
  soil: Texture;
  stone: Texture;
  stoneBlock: Texture;
  slate: Texture;
  metal: Texture;
  waterRipples: Texture;
  waterGlow: Texture;
  interiorDiffuse: Texture;
  interiorEmissive: Texture;
  shopDiffuse: Texture;
  shopEmissive: Texture;
  glow: Texture;
  fabric: Texture[];
  lanterns: Texture[];
}

/** Tiling textures a prop may use. */
export type PropTexture = Exclude<keyof Textures, 'fabric' | 'lanterns'>;

/** The distinct surface families the city uses. */
export type SurfaceKind = 'plaster' | 'brick' | 'stone' | 'slate' | 'roof' | 'timber' | 'iron';

/**
 * One material response, as pure data so tests can assert that surfaces differ.
 * `gloss` is the PlayCanvas specular value (0 matte, 1 mirror); `roughness` is
 * its complement, reported for readability.
 */
export interface SurfaceSpec {
  texture: PropTexture;
  /** World units per texture repeat. */
  repeat: number;
  gloss: number;
  roughness: number;
  metalness: number;
  tint: Rgb;
}

/**
 * Material responses, fixed by the shared contract: plaster is fine-grained
 * and matte, brick is rougher, stone is cool coursed blocks with a little
 * sheen, slate is dark and low sheen, roof tile ribs stay dull, timber is
 * medium, iron is semi-gloss metal.
 */
export const SURFACE_SPECS: Readonly<Record<SurfaceKind, SurfaceSpec>> = {
  plaster: { texture: 'plaster', repeat: 8, gloss: 0.12, roughness: 0.88, metalness: 0, tint: [1, 1, 1] },
  brick: { texture: 'brick', repeat: 8, gloss: 0.06, roughness: 0.94, metalness: 0, tint: [1, 1, 1] },
  stone: { texture: 'stoneBlock', repeat: 16, gloss: 0.19, roughness: 0.81, metalness: 0, tint: [0.98, 0.92, 0.83] },
  slate: { texture: 'slate', repeat: 8, gloss: 0.2, roughness: 0.8, metalness: 0.03, tint: [0.94, 0.98, 1] },
  roof: { texture: 'roof', repeat: 8, gloss: 0.16, roughness: 0.84, metalness: 0, tint: [1, 0.97, 0.93] },
  timber: { texture: 'wood', repeat: 8, gloss: 0.24, roughness: 0.76, metalness: 0, tint: [1, 1, 1] },
  iron: { texture: 'metal', repeat: 2, gloss: 0.55, roughness: 0.45, metalness: 0.6, tint: [0.9, 0.93, 0.97] },
};

/** Surface family per palette index: 0 cream plaster, 1 brick, 2 sage plaster, 3 slate, 4 stone, 5 rose plaster. */
export const WALL_SURFACES: readonly SurfaceKind[] = ['plaster', 'brick', 'plaster', 'slate', 'stone', 'plaster'];

/** Bounded per-building tonal steps; the middle one is the unseeded default. */
const TONES: readonly number[] = [0.92, 1, 1.06];

/** Mild wet response for palette-4 stone walls, which also carry the composed paving. */
const WARM_STONE_WET_DARKEN = 0.9;
const WARM_STONE_WET_GLOSS = 0.25;

/** Chooses one of the fixed tone variants from an optional building seed. */
function toneFor(seed: number | undefined): { variant: number; mul: number } {
  if (seed === undefined || !Number.isFinite(seed)) return { variant: 1, mul: TONES[1]! };
  const h = Math.imul((Math.trunc(seed) >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const variant = (h >>> 24) % TONES.length;
  return { variant, mul: TONES[variant]! };
}

/** Multiplies a palette color by a surface tint and a tone. */
function toned(palette: Rgb, tint: Rgb, mul: number): Rgb {
  return [palette[0] * tint[0] * mul, palette[1] * tint[1] * mul, palette[2] * tint[2] * mul];
}

/** Ground surfaces that get wet in the rain. */
export type GroundKind = 'street' | 'sidewalk' | 'lane' | 'grass' | 'plaza';

interface WetMaterial {
  material: StandardMaterial;
  dry: Color;
  dryGloss: number;
  wetGloss: number;
  darken: number;
}

interface SignEntry {
  material: StandardMaterial;
  phase: number;
}

/**
 * Every material of the city, shared between buildings, plus the time-of-day
 * response: lit window groups, lamps, neon pulse, and wet ground.
 */
export class CityMaterials {
  readonly textures: Textures;
  private readonly cache = new Map<string, StandardMaterial>();
  private readonly windowGroups: StandardMaterial[] = [];
  private readonly windowMults: number[] = [];
  private readonly lampMaterials: { material: StandardMaterial; day: number; night: number }[] = [];
  private readonly wet: WetMaterial[] = [];
  private readonly signs: SignEntry[] = [];
  private shopGlass: StandardMaterial | undefined;
  private waterMaterial: StandardMaterial | undefined;
  private reopen: StandardMaterial | undefined;
  private beacon: StandardMaterial | undefined;
  private readonly groundCache = new Map<GroundKind, StandardMaterial>();

  constructor(private readonly device: GraphicsDevice) {
    const t = (canvas: HTMLCanvasElement, name: string, repeat = true, smooth = false) =>
      canvasTexture(device, canvas, name, { repeat, smooth });
    const interiors = windowInteriors();
    const shops = shopfronts();
    this.textures = {
      plaster: t(plaster(), 'plaster'),
      brick: t(brick(), 'brick'),
      roof: t(roofTiles(), 'roof-tiles'),
      paving: t(paving(), 'paving'),
      cobbles: t(cobbles(), 'cobbles'),
      asphalt: t(asphalt(), 'asphalt'),
      grass: t(grass(), 'grass'),
      wood: t(wood(8), 'wood'),
      darkWood: t(wood(18, [92, 62, 48]), 'dark-wood'),
      scaffold: t(wood(28, [196, 160, 96]), 'scaffold'),
      shutter: t(shutterRibs(), 'shutter'),
      leaves: t(leaves(), 'leaves'),
      soil: t(noise(31, [96, 66, 48], 0.3), 'soil'),
      stone: t(noise(32, [168, 162, 154], 0.18), 'stone'),
      stoneBlock: t(stoneBlock(), 'stone-block'),
      slate: t(slate(), 'slate'),
      metal: t(noise(33, [150, 154, 160], 0.1), 'metal'),
      waterRipples: t(waterRipples(), 'water-ripples'),
      waterGlow: t(waterGlow(), 'water-glow'),
      interiorDiffuse: t(interiors.diffuse, 'interior-diffuse', false),
      interiorEmissive: t(interiors.emissive, 'interior-emissive', false),
      shopDiffuse: t(shops.diffuse, 'shop-diffuse', false),
      shopEmissive: t(shops.emissive, 'shop-emissive', false),
      glow: t(radialGlow(), 'glow', false, true),
      fabric: ACCENTS.map((a, i) => t(stripes([a[0] * 255, a[1] * 255, a[2] * 255]), `fabric-${i}`)),
      lanterns: [
        [230, 80, 60],
        [250, 170, 70],
        [250, 226, 180],
      ].map((c, i) => t(lanternPaper(c as [number, number, number]), `lantern-${i}`)),
    };
    for (let g = 0; g < WINDOW_GROUPS; g++) {
      const tint = WINDOW_TINTS[g] ?? WINDOW_TINTS[0]!;
      const m = this.base({ map: this.textures.interiorDiffuse, gloss: 0.82 });
      m.emissiveMap = this.textures.interiorEmissive;
      m.emissive = toColor(tint.color);
      m.emissiveIntensity = 0;
      m.update();
      this.windowGroups.push(m);
      this.windowMults.push(tint.mult);
    }
  }

  /** A lit StandardMaterial with the shared defaults. */
  private base(o: {
    color?: Rgb;
    map?: Texture;
    repeat?: number;
    gloss?: number;
    metalness?: number;
  }): StandardMaterial {
    const m = new StandardMaterial();
    m.useMetalness = true;
    m.metalness = o.metalness ?? 0;
    m.gloss = o.gloss ?? 0.25;
    m.diffuse = o.color ? toColor(o.color) : new Color(1, 1, 1);
    if (o.map) {
      m.diffuseMap = o.map;
      if (o.repeat) m.diffuseMapTiling = tiling(o.repeat);
    }
    m.update();
    return m;
  }

  private cached(key: string, make: () => StandardMaterial): StandardMaterial {
    let m = this.cache.get(key);
    if (!m) {
      m = make();
      this.cache.set(key, m);
    }
    return m;
  }

  private lamp(key: string, color: Rgb, day: number, night: number, map?: Texture): StandardMaterial {
    return this.cached(key, () => {
      const m = this.base({ color, map });
      m.emissive = toColor(color);
      if (map) m.emissiveMap = map;
      m.emissiveIntensity = night;
      m.update();
      this.lampMaterials.push({ material: m, day, night });
      return m;
    });
  }

  private material(
    id: MaterialId,
    paletteIndex: number,
    accentIndex: number,
    group: number | undefined,
    seed?: number,
  ): StandardMaterial {
    const pIndex = paletteIndex % PALETTE.length;
    const palette = PALETTE[pIndex] ?? PALETTE[0]!;
    const accent = ACCENTS[accentIndex % ACCENTS.length] ?? ACCENTS[0]!;
    const tone = toneFor(seed);
    const wallSurface = WALL_SURFACES[pIndex] ?? 'plaster';
    const wallSpec = SURFACE_SPECS[wallSurface];
    const tx = this.textures;
    switch (id) {
      case 'wall': {
        const color = toned(palette, wallSpec.tint, tone.mul);
        return this.cached(`wall:${pIndex}:${tone.variant}`, () => {
          const m = this.base({
            color,
            map: tx[wallSpec.texture],
            repeat: wallSpec.repeat,
            gloss: wallSpec.gloss,
            metalness: wallSpec.metalness,
          });
          // The composition grounds the opening with palette-4 wall boxes, so
          // give this material a mild damp response: paving darkens and gains
          // broad specular without making stone facades look soaked.
          if (pIndex === 4) {
            this.wet.push({
              material: m,
              dry: toColor(color),
              dryGloss: wallSpec.gloss,
              wetGloss: wallSpec.gloss + WARM_STONE_WET_GLOSS,
              darken: WARM_STONE_WET_DARKEN,
            });
          }
          return m;
        });
      }
      case 'trim': {
        // A darker stone plinth under every wall, so facades sit on the ground.
        const trim = SURFACE_SPECS.stone;
        return this.cached(`trim:${pIndex}:${tone.variant}`, () =>
          this.base({
            color: toned(palette, trim.tint, tone.mul * 0.6),
            map: tx.stoneBlock,
            repeat: trim.repeat,
            gloss: trim.gloss * 0.85,
            metalness: 0,
          }),
        );
      }
      case 'roof': {
        const roof = SURFACE_SPECS.roof;
        return this.cached('roof', () =>
          this.base({
            color: roof.tint,
            map: tx.roof,
            repeat: roof.repeat,
            gloss: roof.gloss,
            metalness: roof.metalness,
          }),
        );
      }
      case 'window':
        return this.windowGroups[(group ?? 0) % WINDOW_GROUPS]!;
      case 'glass':
        return (this.shopGlass ??= (() => {
          const m = this.base({ map: tx.shopDiffuse, gloss: 0.9 });
          m.emissiveMap = tx.shopEmissive;
          m.emissive = new Color(1, 0.84, 0.62);
          m.emissiveIntensity = 1;
          m.update();
          return m;
        })());
      case 'door':
        return this.cached('door', () => this.base({ map: tx.darkWood, repeat: 8, gloss: 0.2 }));
      case 'shutter':
        return this.cached('shutter', () =>
          this.base({ color: [0.66, 0.7, 0.72], map: tx.shutter, repeat: 2, gloss: 0.35 }),
        );
      case 'metal': {
        const iron = SURFACE_SPECS.iron;
        return this.cached('metal', () =>
          this.base({
            color: toned([0.52, 0.55, 0.6], iron.tint, 1),
            map: tx.metal,
            repeat: iron.repeat,
            gloss: iron.gloss,
            metalness: iron.metalness,
          }),
        );
      }
      case 'wood': {
        const timber = SURFACE_SPECS.timber;
        return this.cached('wood', () =>
          this.base({ map: tx.wood, repeat: timber.repeat, gloss: timber.gloss, metalness: timber.metalness }),
        );
      }
      case 'fabric':
        return this.cached(`fabric:${accentIndex}`, () =>
          this.base({ map: tx.fabric[accentIndex % tx.fabric.length], repeat: 2, gloss: 0.07 }),
        );
      case 'plant':
        return this.cached('plant', () => this.base({ map: tx.leaves, repeat: 1, gloss: 0.12 }));
      case 'soil':
        return this.cached('soil', () => this.base({ map: tx.soil, repeat: 2, gloss: 0.06 }));
      case 'stone': {
        const stone = SURFACE_SPECS.stone;
        return this.cached('stone', () =>
          this.base({
            color: stone.tint,
            map: tx.stoneBlock,
            repeat: stone.repeat,
            gloss: stone.gloss,
            metalness: stone.metalness,
          }),
        );
      }
      case 'neon':
        // Decorative neon is not used (decision #32); kept for the contract.
        return this.cached(`neon:${accentIndex}`, () => {
          const m = this.base({ color: accent });
          m.emissive = toColor(accent);
          m.emissiveIntensity = 1.5;
          m.update();
          return m;
        });
      case 'lamp':
        return this.lamp('lamp', [1, 0.84, 0.58], 0.3, 4);
      case 'scaffold':
        return this.cached('scaffold', () => this.base({ map: tx.scaffold, repeat: 2 }));
      case 'reopen':
        return (this.reopen ??= (() => {
          const m = this.base({ color: [0.62, 0.38, 1] });
          m.emissive = new Color(0.62, 0.38, 1);
          m.emissiveIntensity = 1;
          m.update();
          return m;
        })());
      case 'sign':
        // Per-building signs come from `signMaterial`; this is a blank fallback.
        return this.cached('sign-blank', () => this.base({ color: [0.11, 0.1, 0.16] }));
      case 'beacon':
        return (this.beacon ??= (() => {
          const m = this.base({ color: [1, 0.93, 0.72] });
          m.emissive = new Color(1, 0.92, 0.66);
          m.emissiveIntensity = 6;
          m.blendType = BLEND_ADDITIVE;
          m.depthWrite = false;
          m.useLighting = false;
          m.update();
          return m;
        })());
    }
  }

  /** The material of a title sign showing `title`, sized to the sign box. */
  signMaterial(title: string, accentIndex: number, width: number, height: number, phase: number): StandardMaterial {
    const accent = ACCENTS[accentIndex % ACCENTS.length] ?? ACCENTS[0]!;
    const canvases = signCanvases(title, width, height);
    const m = new StandardMaterial();
    m.useMetalness = true;
    m.metalness = 0;
    m.gloss = 0.5;
    m.diffuseMap = canvasTexture(this.device, canvases.diffuse, `sign:${title}`, { repeat: false });
    m.diffuse = toColor(accent, 0.6);
    m.emissiveMap = canvasTexture(this.device, canvases.emissive, `sign-glow:${title}`, { repeat: false });
    m.emissive = toColor(accent);
    m.emissiveIntensity = 1;
    m.update();
    this.signs.push({ material: m, phase });
    return m;
  }

  /**
   * Lookup for one building's palette and accent, with its own sign material.
   * The optional `seed` adds a bounded per-building tone variation to walls and
   * trim (0.92, 1.0, or 1.06 brightness); three wall variants per palette.
   */
  lookup(paletteIndex: number, accentIndex: number, sign?: StandardMaterial, seed?: number): MaterialLookup {
    return (id, group) => (id === 'sign' && sign ? sign : this.material(id, paletteIndex, accentIndex, group, seed));
  }

  /** Striped fabric in one accent color. */
  fabric(accentIndex: number): StandardMaterial {
    return this.material('fabric', 0, accentIndex, undefined);
  }

  /** Paper lantern material, one of three colors. */
  lantern(index: number): StandardMaterial {
    const i = index % this.textures.lanterns.length;
    const colors: Rgb[] = [
      [1, 0.4, 0.3],
      [1, 0.7, 0.32],
      [1, 0.9, 0.72],
    ];
    return this.lamp(`lantern:${i}`, colors[i]!, 0.15, 2.6, this.textures.lanterns[i]);
  }

  /** Warm bulb material for street lamps and string lights. */
  bulb(): StandardMaterial {
    return this.lamp('bulb', [1, 0.86, 0.6], 0.2, 5);
  }

  /** Plain lit material for props. */
  prop(key: string, color: Rgb, map?: PropTexture, repeat = 2): StandardMaterial {
    return this.cached(`prop:${key}`, () => this.base({ color, map: map ? this.textures[map] : undefined, repeat }));
  }

  ground(kind: GroundKind): StandardMaterial {
    let m = this.groundCache.get(kind);
    if (m) return m;
    const tx = this.textures;
    const spec: Record<
      GroundKind,
      { map: Texture; repeat: number; gloss: number; wetGloss: number; darken: number; color: Rgb }
    > = {
      // Wet streets: broader specular and a stronger darkening than dry stone.
      street: { map: tx.asphalt, repeat: 16, gloss: 0.34, wetGloss: 0.96, darken: 0.68, color: [0.9, 0.92, 0.98] },
      sidewalk: { map: tx.paving, repeat: 16, gloss: 0.28, wetGloss: 0.95, darken: 0.72, color: [0.86, 0.83, 0.8] },
      lane: { map: tx.cobbles, repeat: 16, gloss: 0.3, wetGloss: 0.95, darken: 0.7, color: [0.92, 0.9, 0.88] },
      plaza: { map: tx.paving, repeat: 16, gloss: 0.28, wetGloss: 0.95, darken: 0.68, color: [0.95, 0.91, 0.86] },
      grass: { map: tx.grass, repeat: 2, gloss: 0.15, wetGloss: 0.4, darken: 0.82, color: [1, 1, 1] },
    };
    const s = spec[kind];
    m = this.base({ color: s.color, map: s.map, repeat: s.repeat, gloss: s.gloss });
    this.wet.push({ material: m, dry: toColor(s.color), dryGloss: s.gloss, wetGloss: s.wetGloss, darken: s.darken });
    this.groundCache.set(kind, m);
    return m;
  }

  /**
   * Dark teal canal water: ripple relief, a high gloss, and a warm emissive
   * map of lamp reflections that strengthens as the lamps come on.
   */
  water(): StandardMaterial {
    return (this.waterMaterial ??= (() => {
      const m = this.base({
        color: [0.16, 0.4, 0.44],
        map: this.textures.waterRipples,
        repeat: 10,
        gloss: 0.97,
        metalness: 0.4,
      });
      m.emissiveMap = this.textures.waterGlow;
      m.emissive = new Color(1, 0.66, 0.38);
      m.emissiveIntensity = 0.3;
      m.update();
      return m;
    })());
  }

  /** Soft dark blob under a building on the Low tier, in place of sun shadows. */
  fakeShadow(): StandardMaterial {
    return this.cached('fake-shadow', () => {
      const m = new StandardMaterial();
      m.useLighting = false;
      m.diffuse = new Color(0, 0, 0);
      m.emissive = new Color(0, 0, 0);
      m.opacityMap = this.textures.glow;
      m.opacity = 0.55;
      m.blendType = BLEND_NORMAL;
      m.depthWrite = false;
      m.update();
      return m;
    });
  }

  /** Applies the environment. `time` is seconds since start, for slow ambient motion. */
  apply(env: EnvParams, time: number, envChanged: boolean): void {
    // Window groups: each switches on at its own share of lit windows, and the
    // thresholds drift slowly so windows turn on and off over time.
    for (let g = 0; g < WINDOW_GROUPS; g++) {
      const threshold = (g + 0.5) / WINDOW_GROUPS + 0.07 * Math.sin(time * 0.045 + g * 2.1);
      const on = smoothstep(threshold - 0.05, threshold + 0.05, env.litWindows);
      const m = this.windowGroups[g]!;
      const value = env.windowGlow * on * (this.windowMults[g] ?? 1);
      if (Math.abs(m.emissiveIntensity - value) > 1e-3) {
        m.emissiveIntensity = value;
        m.update();
      }
    }
    for (const { material, phase } of this.signs) {
      material.emissiveIntensity = env.neon * (0.88 + 0.12 * Math.sin(time * 1.1 + phase));
      material.update();
    }
    if (!envChanged) return;
    if (this.shopGlass) {
      this.shopGlass.emissiveIntensity = 0.55 + env.lamps * 1.55;
      this.shopGlass.update();
    }
    if (this.waterMaterial) {
      this.waterMaterial.emissiveIntensity = 0.3 + env.lamps * 1.4;
      this.waterMaterial.update();
    }
    for (const { material, day, night } of this.lampMaterials) {
      material.emissiveIntensity = day + (night - day) * env.lamps;
      material.update();
    }
    if (this.reopen) {
      this.reopen.emissiveIntensity = 0.7 + 0.8 * env.lamps;
      this.reopen.update();
    }
    if (this.beacon) {
      // Brighter by day, when bloom is weaker and the background is bright.
      this.beacon.emissiveIntensity = 4 + 4 * (1 - env.lamps);
      this.beacon.update();
    }
    for (const w of this.wet) {
      const f = 1 - (1 - w.darken) * env.wetness;
      w.material.diffuse = new Color(w.dry.r * f, w.dry.g * f, w.dry.b * f);
      w.material.gloss = w.dryGloss + (w.wetGloss - w.dryGloss) * env.wetness;
      w.material.update();
    }
  }
}

export { PALETTE, ACCENTS, TEXELS_PER_UNIT };
