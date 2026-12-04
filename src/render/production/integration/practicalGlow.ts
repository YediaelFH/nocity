/**
 * Localized practical light pools for the warm integrated district.
 *
 * The blue-hour scene has one hero light around the café. This module adds the
 * missing *practical* light read with one additive overlay: a soft warm pool
 * under every street lamp, a strip in front of every south-facing storefront,
 * and a short vertical streak on the canal under the lamps that stand on the
 * water's edge. Everything is one emissive, unlit, additive mesh — one draw
 * call for the whole layer — so the layer stays cheap and cannot re-light the
 * scene.
 *
 * Ground pools are clipped to the paved plan, not painted as floating cards:
 * each `GlowRect` is intersected with the plan's paving patches and public
 * spaces, and the additive quads follow the same overprint order as the ground
 * renderer (later patches overprint earlier ones, public spaces pave on top).
 * A patch rendered as a bridge deck (`kind: 'crossing'`) is an occluder only;
 * the canal streaks are the one exception and are emitted separately at the
 * water plane. UVs are derived from the full glow rect, so adjacent sub-quads
 * sample one continuous radial falloff and join without a seam.
 *
 * Pure rect/geometry helpers plus one PlayCanvas material factory. The mesh
 * builder is the shared production kit, so no new geometry contract is added.
 */
import { BLEND_ADDITIVE, Color, StandardMaterial } from 'playcanvas';
import type { GraphicsDevice } from 'playcanvas';
import { PLATE } from '../../layout';
import { canvasTexture } from '../../pixelTextures';
import { bakeMeshes, MeshBuilder } from '../buildings/kit';
import type { Vec3 } from '../buildings/contract';
import type { BuiltMesh, MaterialKey, PlacePlan } from '../contract';

/** A light pool either sits on the paving or on the canal water. */
export type GlowRectKind = 'ground' | 'canal';

/**
 * One authored light footprint in world space.
 *
 * Ground rects are clipped against the plan's paved surfaces; `y` is only set
 * for canal streaks, which are emitted directly at the water plane.
 */
export interface GlowRect {
  readonly id: string;
  readonly kind: GlowRectKind;
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  /** Absolute world height; canal streaks only. */
  readonly y?: number;
}

/** One paving or public-space rectangle a ground pool can land on. */
interface GlowSurface {
  readonly id: string;
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly height: number;
  /** Crossings are cutters, never emitters: they are bridge decks. */
  readonly emit: boolean;
}

interface Rect {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

/** Lamp pool side in metres at `scale` 1. */
const LAMP_POOL = 5.2;
/** Storefront pool depth (toward the street) in metres. */
const STOREFRONT_DEPTH = 2;
/** Storefront pool centre offset from the façade. */
const STOREFRONT_OFFSET = 1.1;
/** Storefront pool width as a fraction of the building width. */
const STOREFRONT_WIDTH = 0.8;
/** The lamps that stand on the canal edge, in plan x. */
const CANAL_LAMP_X0 = 15.65;
const CANAL_LAMP_X1 = 24;
/** Canal streak footprint: narrow across the water, long along it. */
const CANAL_STREAK_WIDTH = 0.6;
const CANAL_STREAK_LENGTH = 3.2;
/** Lift above the paved surface to avoid z-fighting. */
const GLOW_OFFSET = 0.015;
/** Public spaces use the same 0.14 m top the plaza paving carries. */
const PUBLIC_SPACE_TOP = 0.14;
/** One material key is enough: the integrator binds one glow material. */
const GLOW_MATERIAL: MaterialKey = 'bulb';
const EPSILON = 1e-9;

/** Radial light texture size in texels. */
export const PRACTICAL_GLOW_TEXTURE_SIZE = 64;
/** Scene-owned material name. */
export const PRACTICAL_GLOW_MATERIAL_NAME = 'city2-production-practical-glow';

/**
 * The plan geometry for every practical light pool.
 *
 * Deterministic: the output order follows the plan arrays (lamps, then
 * storefronts, then canal streaks), never iteration over an unordered set.
 */
export function practicalGlowRects(plan: PlacePlan): GlowRect[] {
  const rects: GlowRect[] = [];
  const lamps = plan.props.filter((prop) => prop.kind === 'lamp-post');

  for (const lamp of lamps) {
    const half = (LAMP_POOL * lamp.scale) / 2;
    rects.push({
      id: `lamp:${lamp.id}`,
      kind: 'ground',
      x0: lamp.x - half,
      z0: lamp.z - half,
      x1: lamp.x + half,
      z1: lamp.z + half,
    });
  }

  for (const building of plan.buildings) {
    if (building.facing !== 2 || !building.features.includes('storefront')) continue;
    const halfWidth = (STOREFRONT_WIDTH * building.width) / 2;
    const centreZ = building.z + building.depth / 2 + STOREFRONT_OFFSET;
    rects.push({
      id: `storefront:${building.id}`,
      kind: 'ground',
      x0: building.x - halfWidth,
      z0: centreZ - STOREFRONT_DEPTH / 2,
      x1: building.x + halfWidth,
      z1: centreZ + STOREFRONT_DEPTH / 2,
    });
  }

  if (plan.canal.points.length > 0) {
    for (const lamp of lamps) {
      if (lamp.x < CANAL_LAMP_X0 || lamp.x > CANAL_LAMP_X1) continue;
      const cx = canalCentreX(plan, lamp.z);
      rects.push({
        id: `canal:${lamp.id}`,
        kind: 'canal',
        x0: cx - CANAL_STREAK_WIDTH / 2,
        z0: lamp.z - CANAL_STREAK_LENGTH / 2,
        x1: cx + CANAL_STREAK_WIDTH / 2,
        z1: lamp.z + CANAL_STREAK_LENGTH / 2,
        y: PLATE + plan.canal.waterY + 0.01,
      });
    }
  }

  return rects;
}

/**
 * Ground and canal geometry for the practical light layer.
 *
 * Ground pools are clipped to every paved surface, and only the topmost surface
 * at each point emits. Additive blending makes coplanar duplicates visibly
 * brighter, so overprint order matters as much here as it does on the ground
 * mesh. A crossing patch is subtracted like any other later patch but never
 * emits a pool, because its visible surface is a bridge deck.
 */
export function buildPracticalGlowMeshes(plan: PlacePlan): BuiltMesh[] {
  const surfaces = glowSurfaces(plan);
  const builder = new MeshBuilder();

  for (const glow of practicalGlowRects(plan)) {
    if (glow.kind === 'canal') {
      if (glow.y !== undefined) emitQuad(builder, glow, glow, glow.y);
      continue;
    }

    for (let index = 0; index < surfaces.length; index++) {
      const surface = surfaces[index]!;
      const clipped = intersect(glow, surface);
      if (clipped === null || !surface.emit) continue;

      // Keep only the part of this surface not covered by a later patch or
      // public space: the plan renderer lets later patches overprint earlier
      // ones and paves the public rooms on top.
      let pieces: Rect[] = [clipped];
      for (let later = index + 1; later < surfaces.length && pieces.length > 0; later++) {
        const cut = surfaces[later]!;
        const remaining: Rect[] = [];
        for (const piece of pieces) remaining.push(...subtract(piece, cut));
        pieces = remaining;
      }
      for (const piece of pieces) emitQuad(builder, glow, piece, surface.height);
    }
  }

  return bakeMeshes(builder, { x: 0, z: 0, yaw: 0 });
}

/**
 * One unlit additive material for the whole layer.
 *
 * The 64×64 texture is a radial `(1 − r²)²` falloff, stored in both colour and
 * alpha so it reads as a soft pool under additive blending. The material owns
 * its texture, like the other production overlay materials, and never mutates
 * a shared material.
 */
export function createPracticalGlowMaterial(device: GraphicsDevice): StandardMaterial {
  const texture = canvasTexture(device, glowCanvas(), PRACTICAL_GLOW_MATERIAL_NAME, {
    repeat: false,
    smooth: true,
  });
  texture.flipY = false;

  const material = new StandardMaterial();
  material.name = PRACTICAL_GLOW_MATERIAL_NAME;
  material.useLighting = false;
  material.diffuse = new Color(0, 0, 0);
  material.emissive = new Color(1, 0.62, 0.32);
  material.emissiveMap = texture;
  material.emissiveIntensity = 0.55;
  material.blendType = BLEND_ADDITIVE;
  material.depthWrite = false;
  material.useFog = false;
  material.update();
  return material;
}

/**
 * The exact RGBA texels of the radial pool, top-left origin.
 *
 * `r` is the normalised distance from the texel centre to the texture centre;
 * colour and alpha are `(1 − r²)²`, clamped to zero outside the unit circle.
 * Exposed for the headless test: the PlayCanvas factory is the only DOM caller.
 */
export function practicalGlowTexturePixels(size = PRACTICAL_GLOW_TEXTURE_SIZE): Uint8ClampedArray<ArrayBuffer> {
  const data = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  for (let y = 0; y < size; y++) {
    const ny = ((y + 0.5) / size) * 2 - 1;
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const r2 = nx * nx + ny * ny;
      const falloff = r2 >= 1 ? 0 : (1 - r2) * (1 - r2);
      const value = Math.round(falloff * 255);
      const index = (y * size + x) * 4;
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
      data[index + 3] = value;
    }
  }
  return data;
}

function glowCanvas(): HTMLCanvasElement {
  const size = PRACTICAL_GLOW_TEXTURE_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas is not available');
  context.putImageData(new ImageData(practicalGlowTexturePixels(size), size, size), 0, 0);
  return canvas;
}

function glowSurfaces(plan: PlacePlan): GlowSurface[] {
  const surfaces: GlowSurface[] = [];
  for (const patch of plan.ground.patches) {
    surfaces.push({
      id: patch.id,
      x0: patch.x0,
      z0: patch.z0,
      x1: patch.x1,
      z1: patch.z1,
      height: PLATE + (patch.lift ?? 0) + GLOW_OFFSET,
      emit: patch.kind !== 'crossing',
    });
  }
  for (const space of plan.publicSpaces) {
    surfaces.push({
      id: space.id,
      x0: space.x0,
      z0: space.z0,
      x1: space.x1,
      z1: space.z1,
      height: PLATE + PUBLIC_SPACE_TOP + GLOW_OFFSET,
      emit: true,
    });
  }
  return surfaces;
}

/** Canal centreline x at `z`; the plan points are z-monotonic (north→south). */
function canalCentreX(plan: PlacePlan, z: number): number {
  const points = plan.canal.points;
  const first = points[0]!;
  if (points.length === 1 || z <= first.z) return first.x;
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1]!;
    const next = points[index]!;
    if (z <= next.z + EPSILON) {
      const span = next.z - previous.z;
      const t = span === 0 ? 0 : (z - previous.z) / span;
      return previous.x + (next.x - previous.x) * t;
    }
  }
  return points[points.length - 1]!.x;
}

function intersect(a: Rect, b: Rect): Rect | null {
  const x0 = Math.max(a.x0, b.x0);
  const z0 = Math.max(a.z0, b.z0);
  const x1 = Math.min(a.x1, b.x1);
  const z1 = Math.min(a.z1, b.z1);
  if (x1 - x0 <= EPSILON || z1 - z0 <= EPSILON) return null;
  return { x0, z0, x1, z1 };
}

/** Remove `cut` from `rect`, returning up to four remaining strips. */
function subtract(rect: Rect, cut: Rect): Rect[] {
  const overlap = intersect(rect, cut);
  if (overlap === null) return [rect];

  const pieces: Rect[] = [];
  if (overlap.x0 > rect.x0 + EPSILON) {
    pieces.push({ x0: rect.x0, z0: rect.z0, x1: overlap.x0, z1: rect.z1 });
  }
  if (overlap.x1 < rect.x1 - EPSILON) {
    pieces.push({ x0: overlap.x1, z0: rect.z0, x1: rect.x1, z1: rect.z1 });
  }
  if (overlap.z0 > rect.z0 + EPSILON) {
    pieces.push({ x0: overlap.x0, z0: rect.z0, x1: overlap.x1, z1: overlap.z0 });
  }
  if (overlap.z1 < rect.z1 - EPSILON) {
    pieces.push({ x0: overlap.x0, z0: overlap.z1, x1: overlap.x1, z1: rect.z1 });
  }
  return pieces;
}

function emitQuad(builder: MeshBuilder, origin: GlowRect, piece: Rect, y: number): void {
  const width = origin.x1 - origin.x0;
  const depth = origin.z1 - origin.z0;
  const uv = (x: number, z: number): readonly [number, number] => [
    width === 0 ? 0 : (x - origin.x0) / width,
    depth === 0 ? 0 : (z - origin.z0) / depth,
  ];
  const a: Vec3 = [piece.x0, y, piece.z0];
  const b: Vec3 = [piece.x0, y, piece.z1];
  const c: Vec3 = [piece.x1, y, piece.z1];
  const d: Vec3 = [piece.x1, y, piece.z0];
  builder.quadUv(
    GLOW_MATERIAL,
    a,
    b,
    c,
    d,
    [uv(piece.x0, piece.z0), uv(piece.x0, piece.z1), uv(piece.x1, piece.z1), uv(piece.x1, piece.z0)],
    [0, 1, 0],
  );
}
