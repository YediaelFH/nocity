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
  stripes,
  windowInteriors,
  wood,
} from './pixelTextures';

/** Cozy base colors for walls, indexed by `paletteIndex` (PALETTE_COUNT = 6). */
const PALETTE: readonly Rgb[] = [
  [0.93, 0.86, 0.72], // cream
  [0.8, 0.5, 0.4], // terracotta
  [0.66, 0.74, 0.62], // sage
  [0.6, 0.68, 0.78], // dusty blue
  [0.76, 0.7, 0.66], // warm stone
  [0.9, 0.7, 0.68], // soft pink
];
/** Brick or plaster per palette entry. */
const PALETTE_BRICK: readonly boolean[] = [false, true, false, false, true, false];

/** Accent colors for fabric and the title sign, indexed by `accentIndex` (ACCENT_COUNT = 5). */
const ACCENTS: readonly Rgb[] = [
  [1, 0.5, 0.68], // soft pink
  [0.4, 0.95, 0.78], // mint
  [1, 0.72, 0.32], // amber
  [1, 0.55, 0.45], // coral
  [0.5, 0.82, 1], // sky
];

/** Number of light groups windows are split into. */
export const WINDOW_GROUPS = 5;

/** Mesh options every building uses with this library. */
export const BUILDING_MESH_OPTIONS: Omit<BoxMeshOptions, 'seed'> = {
  faceAtlas: { window: INTERIOR_VARIANTS, glass: SHOP_VARIANTS, sign: 1 },
  groups: { window: WINDOW_GROUPS },
};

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
  metal: Texture;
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
  private readonly lampMaterials: { material: StandardMaterial; day: number; night: number }[] = [];
  private readonly wet: WetMaterial[] = [];
  private readonly signs: SignEntry[] = [];
  private shopGlass: StandardMaterial | undefined;
  private reopen: StandardMaterial | undefined;
  private beacon: StandardMaterial | undefined;
  private puddle: StandardMaterial | undefined;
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
      metal: t(noise(33, [150, 154, 160], 0.1), 'metal'),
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
      const m = this.base({ map: this.textures.interiorDiffuse, gloss: 0.85 });
      m.emissiveMap = this.textures.interiorEmissive;
      m.emissive = new Color(1, 0.86, 0.66);
      m.emissiveIntensity = 0;
      m.update();
      this.windowGroups.push(m);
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

  private material(id: MaterialId, paletteIndex: number, accentIndex: number, group: number | undefined): StandardMaterial {
    const palette = PALETTE[paletteIndex % PALETTE.length] ?? PALETTE[0]!;
    const accent = ACCENTS[accentIndex % ACCENTS.length] ?? ACCENTS[0]!;
    const tx = this.textures;
    switch (id) {
      case 'wall':
        return this.cached(`wall:${paletteIndex}`, () =>
          this.base({ color: palette, map: PALETTE_BRICK[paletteIndex] ? tx.brick : tx.plaster, repeat: 4 }),
        );
      case 'trim':
        return this.cached(`trim:${paletteIndex}`, () =>
          this.base({ color: [palette[0] * 0.62, palette[1] * 0.6, palette[2] * 0.6], map: tx.plaster, repeat: 4 }),
        );
      case 'roof':
        return this.cached('roof', () => this.base({ map: tx.roof, repeat: 2, gloss: 0.35 }));
      case 'window':
        return this.windowGroups[(group ?? 0) % WINDOW_GROUPS]!;
      case 'glass':
        return (this.shopGlass ??= (() => {
          const m = this.base({ map: tx.shopDiffuse, gloss: 0.85 });
          m.emissiveMap = tx.shopEmissive;
          m.emissive = new Color(1, 0.88, 0.7);
          m.update();
          return m;
        })());
      case 'door':
        return this.cached('door', () => this.base({ map: tx.darkWood, repeat: 2 }));
      case 'shutter':
        return this.cached('shutter', () => this.base({ color: [0.72, 0.76, 0.78], map: tx.shutter, repeat: 2, gloss: 0.4 }));
      case 'metal':
        return this.cached('metal', () => this.base({ color: [0.62, 0.64, 0.68], map: tx.metal, repeat: 2, gloss: 0.5, metalness: 0.3 }));
      case 'wood':
        return this.cached('wood', () => this.base({ map: tx.wood, repeat: 2 }));
      case 'fabric':
        return this.cached(`fabric:${accentIndex}`, () => this.base({ map: tx.fabric[accentIndex % tx.fabric.length], repeat: 2 }));
      case 'plant':
        return this.cached('plant', () => this.base({ map: tx.leaves, repeat: 1 }));
      case 'soil':
        return this.cached('soil', () => this.base({ map: tx.soil, repeat: 2 }));
      case 'stone':
        return this.cached('stone', () => this.base({ map: tx.stone, repeat: 2 }));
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

  /** Lookup for one building's palette and accent, with its own sign material. */
  lookup(paletteIndex: number, accentIndex: number, sign?: StandardMaterial): MaterialLookup {
    return (id, group) => (id === 'sign' && sign ? sign : this.material(id, paletteIndex, accentIndex, group));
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
    const spec: Record<GroundKind, { map: Texture; repeat: number; gloss: number; wetGloss: number; darken: number; color: Rgb }> = {
      street: { map: tx.asphalt, repeat: 4, gloss: 0.3, wetGloss: 0.9, darken: 0.75, color: [0.9, 0.9, 0.95] },
      sidewalk: { map: tx.paving, repeat: 4, gloss: 0.25, wetGloss: 0.8, darken: 0.8, color: [0.82, 0.8, 0.8] },
      lane: { map: tx.cobbles, repeat: 4, gloss: 0.3, wetGloss: 0.85, darken: 0.8, color: [0.95, 0.92, 0.9] },
      plaza: { map: tx.paving, repeat: 4, gloss: 0.25, wetGloss: 0.8, darken: 0.65, color: [0.95, 0.92, 0.88] },
      grass: { map: tx.grass, repeat: 2, gloss: 0.15, wetGloss: 0.4, darken: 0.8, color: [1, 1, 1] },
    };
    const s = spec[kind];
    m = this.base({ color: s.color, map: s.map, repeat: s.repeat, gloss: s.gloss });
    this.wet.push({ material: m, dry: toColor(s.color), dryGloss: s.gloss, wetGloss: s.wetGloss, darken: s.darken });
    this.groundCache.set(kind, m);
    return m;
  }

  /** Additive soft glow on wet ground under lamps: a cheap fake reflection. */
  puddleGlow(): StandardMaterial {
    return (this.puddle ??= (() => {
      const m = new StandardMaterial();
      m.useLighting = false;
      m.diffuse = new Color(0, 0, 0);
      m.emissive = new Color(1, 0.72, 0.45);
      m.emissiveMap = this.textures.glow;
      m.emissiveIntensity = 0;
      m.blendType = BLEND_ADDITIVE;
      m.depthWrite = false;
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
      const value = env.windowGlow * on;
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
      this.shopGlass.emissiveIntensity = 0.45 + env.lamps * 1.3;
      this.shopGlass.update();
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
    if (this.puddle) {
      this.puddle.emissiveIntensity = env.wetness * env.lamps * 1.4;
      this.puddle.update();
    }
  }
}

export { PALETTE, ACCENTS, TEXELS_PER_UNIT };
