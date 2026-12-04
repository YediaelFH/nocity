/**
 * Approach A materials: smooth StandardMaterials with seeded, code-drawn
 * texture maps. The forms carry the silhouette; the maps add plaster grain,
 * roof tiles, paving joints, wood, leaves and the café lettering. All maps are
 * uploaded with linear magnification and mipmaps, so nothing reads as pixel art.
 */
import { BLEND_ADDITIVE, BLEND_NORMAL, CULLFACE_NONE, Color, StandardMaterial, Vec2 } from 'playcanvas';
import type { GraphicsDevice, Texture } from 'playcanvas';
import {
  asphalt,
  canvasTexture,
  leaves,
  paving,
  plaster,
  radialGlow,
  roofTiles,
  stoneBlock,
  wood,
} from '../pixelTextures';

export type SliceMaterialKey =
  | 'plaster'
  | 'trim'
  | 'woodDark'
  | 'woodWarm'
  | 'metal'
  | 'brass'
  | 'glass'
  | 'upperGlass'
  | 'interior'
  | 'cloth'
  | 'awning'
  | 'sign'
  | 'roof'
  | 'paving'
  | 'stone'
  | 'street'
  | 'soil'
  | 'trunk'
  | 'leafDeep'
  | 'leafMid'
  | 'leafLight'
  | 'flower'
  | 'lampGlow'
  | 'terracotta'
  | 'background'
  | 'backgroundWindow'
  | 'glow'
  | 'sky0'
  | 'sky1'
  | 'sky2'
  | 'sky3'
  | 'sky4'
  | 'sky5'
  | 'sky6'
  | 'sky7'
  | 'sky8'
  | 'sky9'
  | 'sky10'
  | 'sky11';

type Rgb = readonly [number, number, number];

interface MaterialSpec {
  color: Rgb;
  gloss?: number;
  metalness?: number;
  unlit?: boolean;
  emissive?: Rgb;
  emissiveIntensity?: number;
  opacity?: number;
  doubleSided?: boolean;
  fog?: boolean;
  map?: Texture;
  emissiveMap?: Texture;
  tiling?: number;
  additive?: boolean;
  cullNone?: boolean;
}

function material(spec: MaterialSpec): StandardMaterial {
  const m = new StandardMaterial();
  m.useMetalness = true;
  m.diffuse = new Color(spec.color[0], spec.color[1], spec.color[2]);
  m.gloss = spec.gloss ?? 0.2;
  m.metalness = spec.metalness ?? 0;
  if (spec.doubleSided || spec.cullNone) {
    m.cull = CULLFACE_NONE;
    if (spec.doubleSided) m.twoSidedLighting = true;
  }
  const tiling = spec.tiling ?? 1;
  if (spec.unlit) {
    m.useLighting = false;
    m.useSkybox = false;
    m.useFog = false;
    m.diffuse = new Color(0, 0, 0);
    m.emissive = new Color(spec.color[0], spec.color[1], spec.color[2]);
    m.emissiveIntensity = spec.emissiveIntensity ?? 1;
    if (spec.map) {
      m.emissiveMap = spec.map;
      m.emissiveMapTiling = new Vec2(tiling, tiling);
    }
    if (spec.emissiveMap) m.emissiveMap = spec.emissiveMap;
  } else {
    if (spec.map) {
      m.diffuseMap = spec.map;
      m.diffuseMapTiling = new Vec2(tiling, tiling);
    }
    if (spec.emissive) {
      m.emissive = new Color(spec.emissive[0], spec.emissive[1], spec.emissive[2]);
      m.emissiveIntensity = spec.emissiveIntensity ?? 1;
    }
    if (spec.emissiveMap) {
      m.emissiveMap = spec.emissiveMap;
      m.emissiveMapTiling = new Vec2(tiling, tiling);
    }
  }
  if (spec.opacity !== undefined) {
    m.opacity = spec.opacity;
    m.blendType = BLEND_NORMAL;
    m.depthWrite = false;
  }
  if (spec.additive) {
    m.blendType = BLEND_ADDITIVE;
    m.depthWrite = false;
  }
  if (spec.fog === false) m.useFog = false;
  m.update();
  return m;
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function makeCanvas(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is unavailable');
  draw(ctx);
  return canvas;
}

/** Deep burgundy board with warm cream serif lettering. */
function signCanvas(): HTMLCanvasElement {
  return makeCanvas(2048, 128, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 128);
    gradient.addColorStop(0, '#5f1a1c');
    gradient.addColorStop(0.5, '#451012');
    gradient.addColorStop(1, '#380b0d');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 2048, 128);
    ctx.globalAlpha = 0.07;
    ctx.strokeStyle = '#f6e3c4';
    for (let x = 0; x < 2048; x += 9) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#d9b98a';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 10, 2024, 108);
    ctx.fillStyle = '#f6e6c8';
    ctx.font = '600 67px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N O C I T Y   C A F É', 1024, 68);
  });
}

/** A warm room glimpsed through the storefront: counter, shelves, pendants. */
function interiorCanvas(): HTMLCanvasElement {
  return makeCanvas(512, 320, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 320);
    gradient.addColorStop(0, '#8d4d27');
    gradient.addColorStop(0.45, '#c47b3e');
    gradient.addColorStop(1, '#5b2c18');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 512, 320);
    // Back shelves with bottles.
    ctx.fillStyle = '#3c2113';
    ctx.fillRect(40, 42, 432, 16);
    ctx.fillRect(40, 96, 432, 16);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 3 === 0 ? '#e8b06c' : '#2c1a10';
      ctx.fillRect(54 + i * 29, 62 + (i % 2) * 4, 12, 26);
    }
    // Counter silhouette across the lower third.
    ctx.fillStyle = '#2a160d';
    ctx.fillRect(26, 214, 460, 72);
    ctx.fillStyle = '#d9a45f';
    ctx.fillRect(26, 206, 460, 10);
    // Pendant pools.
    for (const x of [120, 256, 392]) {
      const glow = ctx.createRadialGradient(x, 44, 3, x, 44, 58);
      glow.addColorStop(0, 'rgba(255,226,166,0.98)');
      glow.addColorStop(0.4, 'rgba(255,186,104,0.5)');
      glow.addColorStop(1, 'rgba(255,150,70,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 60, 0, 120, 120);
      ctx.fillStyle = '#2c1a10';
      ctx.fillRect(x - 2, 0, 4, 34);
      ctx.fillStyle = '#f2c887';
      ctx.beginPath();
      ctx.arc(x, 40, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    // Counter items.
    ctx.fillStyle = '#191412';
    ctx.fillRect(300, 178, 66, 36);
    ctx.fillStyle = '#c9a06a';
    for (const x of [150, 184, 218]) {
      ctx.beginPath();
      ctx.arc(x, 196, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** A window with a curtain edge and a small warm lamp behind it. */
function windowCanvas(warm: boolean): HTMLCanvasElement {
  return makeCanvas(128, 192, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 192);
    gradient.addColorStop(0, warm ? '#241a2c' : '#1a222c');
    gradient.addColorStop(0.55, warm ? '#8a4a2b' : '#394552');
    gradient.addColorStop(1, warm ? '#d99a58' : '#6b7884');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 192);
    if (warm) {
      const glow = ctx.createRadialGradient(70, 108, 4, 70, 108, 52);
      glow.addColorStop(0, 'rgba(255,214,150,0.9)');
      glow.addColorStop(1, 'rgba(255,170,90,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(16, 50, 108, 120);
    }
    ctx.fillStyle = warm ? 'rgba(38,22,18,0.65)' : 'rgba(22,28,32,0.6)';
    ctx.fillRect(0, 0, 30, 192);
    ctx.fillRect(98, 0, 30, 192);
    ctx.fillRect(0, 0, 128, 14);
  });
}

export function createSliceMaterials(
  device: GraphicsDevice,
  light: 'neutral' | 'warm',
): Record<SliceMaterialKey, StandardMaterial> {
  const warm = light === 'warm';
  const tex = (canvas: HTMLCanvasElement, name: string): Texture =>
    canvasTexture(device, canvas, name, { smooth: true });
  const plasterMap = tex(plaster(61), 'a-plaster');
  const woodWarmMap = tex(wood(62, [150, 108, 72]), 'a-wood-warm');
  const woodDarkMap = tex(wood(63, [78, 52, 36]), 'a-wood-dark');
  const roofMap = tex(roofTiles(64), 'a-roof');
  const pavingMap = tex(paving(65), 'a-paving');
  const stoneMap = tex(stoneBlock(66), 'a-stone');
  const streetMap = tex(asphalt(67), 'a-asphalt');
  const leafMap = tex(leaves(68), 'a-leaves');
  const signMap = tex(signCanvas(), 'a-sign');
  const interiorMap = tex(interiorCanvas(), 'a-interior');
  const windowMap = tex(windowCanvas(warm), 'a-window');
  const glowMap = tex(radialGlow(64), 'a-glow');

  const zenith: Rgb = warm ? [0.12, 0.1, 0.24] : [0.32, 0.5, 0.74];
  const middle: Rgb = warm ? [0.53, 0.28, 0.4] : [0.62, 0.75, 0.86];
  const horizon: Rgb = warm ? [1, 0.56, 0.3] : [0.9, 0.9, 0.84];
  const skyBands: StandardMaterial[] = [];
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const color = t < 0.55 ? mix(zenith, middle, t / 0.55) : mix(middle, horizon, (t - 0.55) / 0.45);
    skyBands.push(material({ color, unlit: true, emissiveIntensity: 1, fog: false }));
  }

  return {
    plaster: material({ color: [0.8, 0.71, 0.58], gloss: 0.16, map: plasterMap, tiling: 1 / 2.6 }),
    trim: material({ color: [0.93, 0.89, 0.8], gloss: 0.3, map: stoneMap, tiling: 1 / 1.8 }),
    woodDark: material({ color: [0.26, 0.18, 0.13], gloss: 0.32, map: woodDarkMap, tiling: 1 / 1.1 }),
    woodWarm: material({ color: [0.52, 0.35, 0.22], gloss: 0.3, map: woodWarmMap, tiling: 1 / 1.2 }),
    metal: material({ color: [0.09, 0.09, 0.1], gloss: 0.62, metalness: 0.7, map: stoneMap, tiling: 1 / 1.1 }),
    brass: material({ color: [0.65, 0.47, 0.2], gloss: 0.75, metalness: 0.85 }),
    glass: material({
      color: [0.34, 0.43, 0.44],
      gloss: 0.95,
      metalness: 0.15,
      opacity: 0.3,
      emissive: [0.03, 0.03, 0.035],
    }),
    upperGlass: warm
      ? material({
          color: [0.95, 0.66, 0.36],
          unlit: true,
          map: windowMap,
          emissiveIntensity: 1.15,
        })
      : material({
          color: [0.28, 0.37, 0.43],
          gloss: 0.92,
          metalness: 0.45,
          map: windowMap,
          emissive: [0.08, 0.09, 0.11],
          emissiveIntensity: 0.25,
        }),
    interior: warm
      ? material({ color: [0.9, 0.62, 0.34], unlit: true, map: interiorMap, emissiveIntensity: 0.62 })
      : material({ color: [0.6, 0.45, 0.3], unlit: true, map: interiorMap, emissiveIntensity: 0.42 }),
    cloth: material({ color: [0.46, 0.12, 0.16], gloss: 0.08, doubleSided: true }),
    awning: material({ color: [0.46, 0.12, 0.16], gloss: 0.08, doubleSided: true }),
    sign: material({
      color: [1, 1, 1],
      gloss: 0.38,
      map: signMap,
      emissive: [1, 0.88, 0.7],
      emissiveMap: signMap,
      emissiveIntensity: warm ? 0.55 : 0.06,
    }),
    roof: material({ color: [0.42, 0.21, 0.15], gloss: 0.24, map: roofMap, tiling: 1 / 1.6 }),
    paving: material({ color: [0.64, 0.61, 0.55], gloss: 0.3, map: pavingMap, tiling: 1 / 2.4 }),
    stone: material({ color: [0.7, 0.67, 0.6], gloss: 0.26, map: stoneMap, tiling: 1 / 1.5 }),
    street: material({ color: [0.22, 0.23, 0.26], gloss: 0.62, metalness: 0.08, map: streetMap, tiling: 1 / 3.2 }),
    soil: material({ color: [0.3, 0.22, 0.14], gloss: 0.08, map: woodDarkMap, tiling: 1 / 0.8 }),
    trunk: material({ color: [0.38, 0.26, 0.16], gloss: 0.12, map: woodDarkMap, tiling: 1 / 0.9 }),
    leafDeep: material({ color: [0.16, 0.26, 0.1], gloss: 0.1, map: leafMap, tiling: 1 / 0.8 }),
    leafMid: material({ color: [0.27, 0.4, 0.14], gloss: 0.12, map: leafMap, tiling: 1 / 0.8 }),
    leafLight: material({ color: [0.44, 0.54, 0.21], gloss: 0.14, map: leafMap, tiling: 1 / 0.7 }),
    flower: material({ color: [0.9, 0.42, 0.54], gloss: 0.18 }),
    lampGlow: material({
      color: [1, 0.72, 0.38],
      unlit: true,
      emissiveIntensity: 3.2,
    }),
    terracotta: material({ color: [0.62, 0.32, 0.19], gloss: 0.2, map: stoneMap, tiling: 1 / 0.7 }),
    background: material({ color: [0.29, 0.27, 0.32], gloss: 0.12, map: plasterMap, tiling: 1 / 3 }),
    backgroundWindow: warm
      ? material({ color: [0.85, 0.54, 0.28], unlit: true, emissiveIntensity: 0.32 })
      : material({ color: [0.14, 0.17, 0.2], gloss: 0.6, emissive: [0.6, 0.4, 0.2], emissiveIntensity: 0.04 }),
    glow: material({
      color: [1, 0.6, 0.3],
      unlit: true,
      map: glowMap,
      emissiveIntensity: warm ? 0.3 : 0.04,
      additive: true,
      cullNone: true,
    }),
    sky0: skyBands[0]!,
    sky1: skyBands[1]!,
    sky2: skyBands[2]!,
    sky3: skyBands[3]!,
    sky4: skyBands[4]!,
    sky5: skyBands[5]!,
    sky6: skyBands[6]!,
    sky7: skyBands[7]!,
    sky8: skyBands[8]!,
    sky9: skyBands[9]!,
    sky10: skyBands[10]!,
    sky11: skyBands[11]!,
  };
}
