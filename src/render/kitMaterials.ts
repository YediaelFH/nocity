import { BLEND_ADDITIVE, Color, StandardMaterial } from 'playcanvas';
import type { MaterialId } from '../core/kit';
import type { MaterialLookup } from './boxMesh';

type Rgb = [number, number, number];

/** Cozy base colors for walls, indexed by `paletteIndex` (PALETTE_COUNT = 6). */
const PALETTE: readonly Rgb[] = [
  [0.86, 0.8, 0.68], // cream
  [0.72, 0.42, 0.32], // terracotta
  [0.55, 0.63, 0.52], // sage
  [0.47, 0.56, 0.66], // dusty blue
  [0.62, 0.58, 0.55], // warm grey
  [0.82, 0.62, 0.6], // soft pink
];

/** Accent colors for fabric and neon, indexed by `accentIndex` (ACCENT_COUNT = 5). */
const ACCENTS: readonly Rgb[] = [
  [1, 0.45, 0.65], // soft pink
  [0.35, 0.95, 0.75], // mint
  [1, 0.7, 0.3], // amber
  [1, 0.5, 0.4], // coral
  [0.45, 0.8, 1], // sky
];

interface Spec {
  diffuse: Rgb;
  emissive?: Rgb;
  emissiveIntensity?: number;
  gloss?: number;
  additive?: boolean;
}

function specFor(id: MaterialId, palette: Rgb, accent: Rgb): Spec {
  const darker = (c: Rgb, f: number): Rgb => [c[0] * f, c[1] * f, c[2] * f];
  switch (id) {
    case 'wall':
      return { diffuse: palette };
    case 'trim':
      return { diffuse: darker(palette, 0.6) };
    case 'roof':
      return { diffuse: [0.32, 0.28, 0.3] };
    case 'window':
      return { diffuse: [0.15, 0.18, 0.24], emissive: [1, 0.75, 0.45], emissiveIntensity: 0.6, gloss: 0.8 };
    case 'glass':
      return { diffuse: [0.3, 0.42, 0.48], emissive: [1, 0.8, 0.55], emissiveIntensity: 0.35, gloss: 0.9 };
    case 'door':
      return { diffuse: [0.42, 0.28, 0.2] };
    case 'shutter':
      return { diffuse: [0.5, 0.52, 0.55], gloss: 0.4 };
    case 'metal':
      return { diffuse: [0.6, 0.62, 0.65], gloss: 0.5 };
    case 'wood':
      return { diffuse: [0.5, 0.34, 0.22] };
    case 'fabric':
      return { diffuse: accent };
    case 'plant':
      return { diffuse: [0.3, 0.55, 0.3] };
    case 'soil':
      return { diffuse: [0.3, 0.2, 0.14] };
    case 'stone':
      return { diffuse: [0.6, 0.58, 0.55] };
    case 'neon':
      return { diffuse: accent, emissive: accent, emissiveIntensity: 2 };
    case 'lamp':
      return { diffuse: [1, 0.85, 0.6], emissive: [1, 0.8, 0.5], emissiveIntensity: 2 };
    case 'scaffold':
      return { diffuse: [0.75, 0.6, 0.35] };
    case 'reopen':
      return { diffuse: [0.6, 0.35, 1], emissive: [0.6, 0.35, 1], emissiveIntensity: 0.8 };
    case 'sign':
      return { diffuse: [0.1, 0.1, 0.12], emissive: accent, emissiveIntensity: 0.5 };
    case 'beacon':
      return { diffuse: [1, 0.92, 0.7], emissive: [1, 0.92, 0.7], emissiveIntensity: 3, additive: true };
  }
}

function build(spec: Spec): StandardMaterial {
  const material = new StandardMaterial();
  material.diffuse = new Color(...spec.diffuse);
  if (spec.emissive) {
    material.emissive = new Color(...spec.emissive);
    material.emissiveIntensity = spec.emissiveIntensity ?? 1;
  }
  material.gloss = spec.gloss ?? 0.2;
  if (spec.additive) {
    material.blendType = BLEND_ADDITIVE;
    material.depthWrite = false;
  }
  material.update();
  return material;
}

const cache = new Map<string, StandardMaterial>();

/**
 * Material lookup for one building's palette and accent. Materials are shared
 * between buildings with the same colors. A placeholder until the visual spike
 * adds textures and time-of-day lighting.
 */
export function kitMaterials(paletteIndex: number, accentIndex: number): MaterialLookup {
  const palette = PALETTE[paletteIndex % PALETTE.length] ?? PALETTE[0]!;
  const accent = ACCENTS[accentIndex % ACCENTS.length] ?? ACCENTS[0]!;
  return (id) => {
    const key = `${id}:${paletteIndex}:${accentIndex}`;
    let material = cache.get(key);
    if (material === undefined) {
      material = build(specFor(id, palette, accent));
      cache.set(key, material);
    }
    return material;
  };
}
