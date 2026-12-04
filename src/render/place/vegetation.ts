/**
 * Structural vegetation for the `?place` scene (visual reset workstream C2).
 *
 * Deep, faceted low-poly canopies frame the overview, blossom accents the canal
 * and plaza, shrubs and flower beds soften fronts, and vines climb from facade
 * seed points. Geometry is derived from a stable hash of each seed, merged into
 * one mesh per material bucket so the whole set costs a handful of draw calls.
 *
 * Pure helpers (`treeSpec`, `vegetationGeometry`, `insideCanalWater`) stay free
 * of a GraphicsDevice; `buildVegetation` is the thin PlayCanvas adapter and is
 * verified by the integration lead in the browser.
 */
import { Color, Entity, Mesh, MeshInstance, StandardMaterial, Vec2 } from 'playcanvas';
import type { Texture } from 'playcanvas';
import { fnv1a32 } from '../../core/hash';
import { mulberry32 } from '../../core/prng';
import type { PlaceVegetationSeed } from './contract';
import type { Rgb } from '../environment';
import type { Stage } from '../stage';

/** Top of the integrated plate/ground in `?place`. */
export const PLATE_Y = 0.12;

/** Contract vegetation kind, kept as a readable alias for local signatures. */
export type VegetationKind = PlaceVegetationSeed['kind'];

/** Contract seed, aliased for existing local call sites and tests. */
export type VegetationSeed = PlaceVegetationSeed;

/**
 * Narrow structural view of the contract canal: only the centreline, widths,
 * and water height matter for placement rejection.
 */
export interface CanalLike {
  points: readonly { x: number; z: number }[];
  widths: readonly number[];
  waterY?: number;
}

export interface PlaceFeatureLike {
  x: number;
  z: number;
  radius: number;
}

export interface KeepOut {
  x: number;
  z: number;
  radius: number;
}

export interface VegetationBuildOptions {
  canal?: CanalLike;
  features?: readonly PlaceFeatureLike[];
  exclude?: readonly KeepOut[];
}

export interface VegetationBuildResult {
  entity: Entity;
  drawCalls: number;
  triangles: number;
  placed: number;
}

/**
 * Material buckets. Eleven buckets keep the vegetation under the twelve draw
 * call budget while separating trunk, deep leaf mass, a lighter sun rim, a
 * per-seed olive hue variant, the two blossom tones, shrubs, three flower
 * colors, and soil. Vines reuse the deep leaf tone.
 */
export const VEGETATION_BUCKETS = [
  'trunk',
  'leaf-deep',
  'leaf-rim',
  'leaf-hue',
  'blossom',
  'blossom-pale',
  'shrub',
  'flower-a',
  'flower-b',
  'flower-c',
  'soil',
] as const;

export type VegetationBucket = (typeof VEGETATION_BUCKETS)[number];

export type VegetationMaterials = Record<VegetationBucket, StandardMaterial>;

export interface MeshBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

export type VegetationGeometry = Partial<Record<VegetationBucket, MeshBuffers>>;

export interface TreeLobe {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
  sides: number;
  rings: number;
  phase: number;
}

export interface TreeSpec {
  /** Full tree height, plate to the highest leaf, already scaled. */
  height: number;
  /** Maximum crown width, already scaled. */
  crownWidth: number;
  /** Trunk height, 30-40% of the total, already scaled. */
  trunkHeight: number;
  /** Side count of the main canopy lobe, 8..16. */
  canopySides: number;
  lobes: TreeLobe[];
}

/** Clamp a seed scale into the contract range, keeping a sane default on NaN. */
export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(1.7, Math.max(0.7, scale));
}

/** Quantize a yaw in degrees to the nearest 15 degrees in [0, 360). */
export function quantizeYaw(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  const q = Math.round(degrees / 15) * 15;
  return ((q % 360) + 360) % 360;
}

/** True when a point lies in the canal water, including a safety margin. */
export function insideCanalWater(x: number, z: number, canal: CanalLike | undefined, margin = 0.5): boolean {
  if (!canal || canal.points.length < 2) return false;
  const points = canal.points;
  const lastWidth = canal.widths.length > 0 ? canal.widths[canal.widths.length - 1]! : 4;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const width = canal.widths[i] ?? lastWidth;
    const half = Math.max(0.4, width / 2);
    if (distanceToSegment(x, z, a.x, a.z, b.x, b.z) < half + margin) return true;
  }
  return false;
}

/** True when a point lies inside any circle (feature footprints, site keep-outs). */
export function insideCircle(
  x: number,
  z: number,
  circles: readonly { x: number; z: number; radius: number }[],
): boolean {
  for (const c of circles) {
    if (Math.hypot(x - c.x, z - c.z) < c.radius) return true;
  }
  return false;
}

/** True when a vegetation seed is allowed by the canal, feature, and keep-out rules. */
export function vegetationAllowed(seed: VegetationSeed, options: VegetationBuildOptions = {}): boolean {
  if (insideCanalWater(seed.x, seed.z, options.canal)) return false;
  if (options.features && insideCircle(seed.x, seed.z, options.features)) return false;
  if (options.exclude && insideCircle(seed.x, seed.z, options.exclude)) return false;
  return true;
}

function distanceToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 1e-9 ? Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function rngFor(seed: VegetationSeed): () => number {
  const key = `${seed.id}|${seed.kind}|${Math.round(seed.x * 1000)}|${Math.round(seed.z * 1000)}`;
  return mulberry32(fnv1a32(key));
}

function buffers(): MeshBuffers {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

type P3 = [number, number, number];

function uvOf(p: P3): [number, number] {
  return [p[0] * 0.9 + p[1] * 0.2, p[2] * 0.9 + p[1] * 0.35];
}

/**
 * Append one flat-shaded triangle. `center` orients the face outward for blobs
 * and prisms; without it the winding is trusted.
 */
function pushTriangle(target: MeshBuffers, a: P3, b: P3, c: P3, center?: P3): void {
  let p1 = b;
  let p2 = c;
  const ab: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ac: P3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let nx = ab[1] * ac[2] - ab[2] * ac[1];
  let ny = ab[2] * ac[0] - ab[0] * ac[2];
  let nz = ab[0] * ac[1] - ab[1] * ac[0];
  const length = Math.hypot(nx, ny, nz) || 1;
  nx /= length;
  ny /= length;
  nz /= length;
  if (center) {
    const mx = (a[0] + b[0] + c[0]) / 3 - center[0];
    const my = (a[1] + b[1] + c[1]) / 3 - center[1];
    const mz = (a[2] + b[2] + c[2]) / 3 - center[2];
    if (nx * mx + ny * my + nz * mz < 0) {
      p1 = c;
      p2 = b;
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
  }
  const base = target.positions.length / 3;
  for (const p of [a, p1, p2]) {
    target.positions.push(p[0], p[1], p[2]);
    target.normals.push(nx, ny, nz);
    const uv = uvOf(p);
    target.uvs.push(uv[0], uv[1]);
  }
  target.indices.push(base, base + 1, base + 2);
}

/**
 * A ring-based faceted blob (an irregular low-poly ellipsoid). Triangles above
 * `rimFrom` of the normalized height go to the lighter rim bucket, which gives
 * canopies their sunlit upper band without a second mesh per lobe.
 */
function addBlob(
  target: VegetationGeometry,
  main: VegetationBucket,
  rim: VegetationBucket,
  center: P3,
  radii: P3,
  sides: number,
  rings: number,
  rimFrom: number,
  rng: () => number,
): void {
  const [cx, cy, cz] = center;
  const [rx, ry, rz] = radii;
  const mainBuffers = (target[main] ??= buffers());
  const rimBuffers = (target[rim] ??= buffers());
  const ringPoints: P3[][] = [];
  const phase = rng() * Math.PI * 2;
  for (let k = 1; k <= rings; k++) {
    const lat = -Math.PI / 2 + (k * Math.PI) / (rings + 1);
    const wobble = 0.96 + rng() * 0.09;
    const ring: P3[] = [];
    for (let s = 0; s < sides; s++) {
      const theta = phase + (s * Math.PI * 2) / sides + (rng() - 0.5) * 0.06;
      const r = Math.cos(lat) * wobble;
      ring.push([cx + Math.cos(theta) * rx * r, cy + Math.sin(lat) * ry, cz + Math.sin(theta) * rz * r]);
    }
    ringPoints.push(ring);
  }
  const bottom: P3 = [cx + (rng() - 0.5) * rx * 0.1, cy - ry, cz + (rng() - 0.5) * rz * 0.1];
  const top: P3 = [cx + (rng() - 0.5) * rx * 0.1, cy + ry, cz + (rng() - 0.5) * rz * 0.1];
  const first = ringPoints[0]!;
  for (let s = 0; s < sides; s++) {
    pushTriangle(mainBuffers, bottom, first[s]!, first[(s + 1) % sides]!, center);
  }
  for (let k = 0; k < ringPoints.length - 1; k++) {
    const lower = ringPoints[k]!;
    const upper = ringPoints[k + 1]!;
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const yMid = (lower[s]![1] + upper[s]![1] + lower[s1]![1] + upper[s1]![1]) / 4;
      const bucket = (yMid - cy) / ry > rimFrom ? rim : main;
      const target2 = bucket === rim ? rimBuffers : mainBuffers;
      pushTriangle(target2, lower[s]!, lower[s1]!, upper[s1]!, center);
      pushTriangle(target2, lower[s]!, upper[s1]!, upper[s]!, center);
    }
  }
  const last = ringPoints[ringPoints.length - 1]!;
  for (let s = 0; s < sides; s++) {
    pushTriangle(rimBuffers, top, last[(s + 1) % sides]!, last[s]!, center);
  }
}

/** A tapered prism, used for trunks, vine strips, and the flower-bed soil rim. */
function addPrism(
  target: VegetationGeometry,
  bucket: VegetationBucket,
  center: P3,
  rBottom: number,
  rTop: number,
  height: number,
  sides: number,
  leanX: number,
  leanZ: number,
): void {
  const out = (target[bucket] ??= buffers());
  const [cx, cy, cz] = center;
  const bottom: P3[] = [];
  const top: P3[] = [];
  for (let s = 0; s < sides; s++) {
    const theta = (s * Math.PI * 2) / sides;
    bottom.push([cx + Math.cos(theta) * rBottom, cy, cz + Math.sin(theta) * rBottom]);
    top.push([cx + leanX + Math.cos(theta) * rTop, cy + height, cz + leanZ + Math.sin(theta) * rTop]);
  }
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    pushTriangle(out, bottom[s]!, bottom[s1]!, top[s1]!, [cx, cy + height / 2, cz]);
    pushTriangle(out, bottom[s]!, top[s1]!, top[s]!, [cx, cy + height / 2, cz]);
  }
  const capCenter: P3 = [cx + leanX, cy + height, cz + leanZ];
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    pushTriangle(out, capCenter, top[s]!, top[s1]!, [cx + leanX, cy + height - 1, cz + leanZ]);
  }
}

/** Height, crown, trunk split, and canopy lobes of one tree. Deterministic in the seed. */
export function treeSpec(seed: VegetationSeed): TreeSpec {
  const scale = clampScale(seed.scale);
  const rng = rngFor(seed);
  const blossom = seed.kind === 'blossom';
  // Smaller, human-scale canopy band: 2.85..4.5 tall, 2.0..2.5 green crown.
  const height = (2.85 + rng() * 1.65) * scale;
  let crownWidth = (2.0 + rng() * 0.5) * scale;
  // Blossom is another 10..16% narrower and uses fewer, tighter lobes.
  if (blossom) crownWidth *= 0.84 + rng() * 0.04;
  const trunkHeight = height * (0.3 + rng() * 0.1);
  const canopyH = height - trunkHeight;
  const cw = crownWidth;
  const mainSides = 8 + Math.floor(rng() * 9);
  const mainRx = cw * (0.52 + rng() * 0.04);
  const lobes: TreeLobe[] = [
    {
      cx: 0,
      cy: trunkHeight + canopyH * (0.38 + rng() * 0.12),
      cz: 0,
      rx: mainRx,
      ry: canopyH * (0.3 + rng() * 0.08),
      rz: mainRx * (0.9 + rng() * 0.1),
      sides: mainSides,
      rings: 3 + Math.floor(rng() * 2),
      phase: rng() * Math.PI * 2,
    },
  ];
  // The top lobe always reaches the declared height, so every silhouette obeys
  // the size band no matter how the lower lobes vary.
  const topRy = canopyH * (blossom ? 0.2 + rng() * 0.07 : 0.2 + rng() * 0.1);
  lobes.push({
    cx: cw * (rng() - 0.5) * (blossom ? 0.08 : 0.12),
    cy: trunkHeight + canopyH - topRy,
    cz: cw * (rng() - 0.5) * (blossom ? 0.08 : 0.12),
    rx: cw * (0.2 + rng() * 0.09),
    ry: topRy,
    rz: cw * (0.18 + rng() * 0.09),
    sides: 8 + Math.floor(rng() * 7),
    rings: 2 + Math.floor(rng() * 2),
    phase: rng() * Math.PI * 2,
  });
  const lobeCount = blossom ? 2 + Math.floor(rng() * 2) : 2 + Math.floor(rng() * 3);
  const spread = blossom ? 0.6 : 1;
  for (let i = lobes.length; i < lobeCount; i++) {
    const theta = rng() * Math.PI * 2;
    const dist = cw * (0.05 + rng() * 0.1) * spread;
    lobes.push({
      cx: Math.cos(theta) * dist,
      cy: trunkHeight + canopyH * (0.3 + rng() * 0.3),
      cz: Math.sin(theta) * dist,
      rx: cw * (0.22 + rng() * 0.09),
      ry: canopyH * (0.2 + rng() * 0.12),
      rz: cw * (0.2 + rng() * 0.09),
      sides: 8 + Math.floor(rng() * 7),
      rings: 2 + Math.floor(rng() * 2),
      phase: rng() * Math.PI * 2,
    });
  }
  return { height, crownWidth, trunkHeight, canopySides: mainSides, lobes };
}

function addTree(target: VegetationGeometry, seed: VegetationSeed): void {
  const spec = treeSpec(seed);
  const rng = rngFor(seed);
  const blossom = seed.kind === 'blossom';
  // Two deep olive tones give each green tree a slight, deterministic hue shift.
  const main: VegetationBucket = blossom ? 'blossom' : rng() < 0.45 ? 'leaf-hue' : 'leaf-deep';
  const rim: VegetationBucket = blossom ? 'blossom-pale' : 'leaf-rim';
  const rBase = Math.max(0.07, spec.height * 0.028);
  addPrism(target, 'trunk', [0, 0, 0], rBase, rBase * 0.58, spec.trunkHeight, 6, 0.015, 0);
  for (const lobe of spec.lobes) {
    addBlob(
      target,
      main,
      rim,
      [lobe.cx, lobe.cy, lobe.cz],
      [lobe.rx, lobe.ry, lobe.rz],
      lobe.sides,
      lobe.rings,
      0.2,
      rng,
    );
  }
}

function addShrub(target: VegetationGeometry, seed: VegetationSeed): void {
  const scale = clampScale(seed.scale);
  const rng = rngFor(seed);
  const height = (0.75 + rng() * 0.55) * scale;
  const width = height * (1.05 + rng() * 0.3);
  const count = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < count; i++) {
    const theta = i * 2.1 + rng();
    const offset = width * (0.06 + rng() * 0.16);
    const centerY = height * (0.26 + rng() * 0.24);
    addBlob(
      target,
      'shrub',
      'shrub',
      [Math.cos(theta) * offset, centerY, Math.sin(theta) * offset],
      [width * (0.2 + rng() * 0.12), height * (0.22 + rng() * 0.11), width * (0.2 + rng() * 0.12)],
      7 + Math.floor(rng() * 5),
      2 + Math.floor(rng() * 2),
      2,
      rng,
    );
  }
}

function addVine(target: VegetationGeometry, seed: VegetationSeed): void {
  const scale = clampScale(seed.scale);
  const rng = rngFor(seed);
  const height = (2.2 + rng() * 1.5) * scale;
  const strips = 2 + Math.floor(rng() * 2);
  for (let i = 0; i < strips; i++) {
    const offsetX = (i - (strips - 1) / 2) * 0.18 * scale + (rng() - 0.5) * 0.08;
    const offsetZ = (rng() - 0.5) * 0.1;
    addPrism(
      target,
      'leaf-deep',
      [offsetX, 0, offsetZ],
      (0.05 + rng() * 0.025) * scale,
      (0.025 + rng() * 0.015) * scale,
      height * (0.82 + rng() * 0.18),
      5,
      (rng() - 0.5) * 0.22 * scale,
      (rng() - 0.5) * 0.08,
    );
    const leaves = 2 + Math.floor(rng() * 2);
    for (let j = 0; j < leaves; j++) {
      const t = 0.35 + (j / Math.max(1, leaves - 1)) * 0.55;
      const r = (0.08 + rng() * 0.1) * scale;
      addBlob(
        target,
        'leaf-deep',
        'leaf-deep',
        [offsetX + (rng() - 0.5) * 0.24 * scale, height * t, offsetZ + (rng() - 0.5) * 0.08],
        [r, r * 0.8, r],
        6,
        2,
        2,
        rng,
      );
    }
  }
}

function addFlowerBed(target: VegetationGeometry, seed: VegetationSeed): void {
  const scale = clampScale(seed.scale);
  const rng = rngFor(seed);
  const radius = (0.5 + rng() * 0.45) * scale;
  const soilH = (0.06 + rng() * 0.03) * scale;
  addPrism(target, 'soil', [0, 0, 0], radius, radius * 0.96, soilH, 8, 0, 0);
  const clumps = 3 + Math.floor(rng() * 3);
  const colors: VegetationBucket[] = ['flower-a', 'flower-b', 'flower-c'];
  for (let i = 0; i < clumps; i++) {
    const theta = (i * Math.PI * 2) / clumps + rng() * 0.6;
    const dist = radius * (0.18 + rng() * 0.45);
    const r = (0.1 + rng() * 0.11) * scale;
    addBlob(
      target,
      colors[i % colors.length]!,
      colors[i % colors.length]!,
      [Math.cos(theta) * dist, soilH + r * 0.7, Math.sin(theta) * dist],
      [r, r * 0.85, r],
      6 + Math.floor(rng() * 3),
      2,
      2,
      rng,
    );
  }
}

/**
 * Local vegetation geometry for one seed: base at y = 0, dimensions already
 * multiplied by the clamped scale, no yaw. Deterministic for identical seeds.
 */
export function vegetationGeometry(seed: VegetationSeed): VegetationGeometry {
  const geometry: VegetationGeometry = {};
  switch (seed.kind) {
    case 'tree':
    case 'blossom':
      addTree(geometry, seed);
      break;
    case 'shrub':
      addShrub(geometry, seed);
      break;
    case 'vine':
      addVine(geometry, seed);
      break;
    case 'flower-bed':
      addFlowerBed(geometry, seed);
      break;
    default:
      break;
  }
  return geometry;
}

/** Triangle count of one geometry set. */
export function geometryTriangles(geometry: VegetationGeometry): number {
  let total = 0;
  for (const bucket of VEGETATION_BUCKETS) {
    const data = geometry[bucket];
    if (data) total += data.indices.length / 3;
  }
  return total;
}

/** Materials shared by every vegetation mesh of the scene. */
export function createVegetationMaterials(stage: Stage): VegetationMaterials {
  const tx = stage.materials.textures;
  const make = (color: Rgb, map: Texture, repeat: number, gloss: number): StandardMaterial => {
    const material = new StandardMaterial();
    material.useMetalness = true;
    material.metalness = 0;
    material.gloss = gloss;
    material.diffuse = new Color(color[0], color[1], color[2]);
    material.diffuseMap = map;
    material.diffuseMapTiling = new Vec2(1 / repeat, 1 / repeat);
    material.update();
    return material;
  };
  return {
    trunk: make([0.34, 0.23, 0.15], tx.darkWood, 2, 0.12),
    'leaf-deep': make([0.115, 0.205, 0.105], tx.leaves, 1, 0.08),
    'leaf-rim': make([0.27, 0.375, 0.18], tx.leaves, 1, 0.1),
    'leaf-hue': make([0.15, 0.225, 0.08], tx.leaves, 1, 0.08),
    blossom: make([0.64, 0.27, 0.39], tx.plaster, 2, 0.14),
    'blossom-pale': make([0.8, 0.46, 0.56], tx.plaster, 2, 0.16),
    shrub: make([0.165, 0.285, 0.125], tx.leaves, 1, 0.08),
    'flower-a': make([0.84, 0.24, 0.46], tx.plaster, 2, 0.12),
    'flower-b': make([0.97, 0.62, 0.73], tx.plaster, 2, 0.12),
    'flower-c': make([0.96, 0.8, 0.32], tx.plaster, 2, 0.12),
    soil: make([0.27, 0.19, 0.12], tx.soil, 2, 0.08),
  };
}

function appendTransformed(
  target: VegetationGeometry,
  source: VegetationGeometry,
  yawDegrees: number,
  tx: number,
  ty: number,
  tz: number,
): void {
  const rad = (yawDegrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  for (const bucket of VEGETATION_BUCKETS) {
    const data = source[bucket];
    if (!data || data.indices.length === 0) continue;
    const out = (target[bucket] ??= buffers());
    const base = out.positions.length / 3;
    for (let i = 0; i < data.positions.length; i += 3) {
      const x = data.positions[i]!;
      const y = data.positions[i + 1]!;
      const z = data.positions[i + 2]!;
      out.positions.push(x * cos + z * sin + tx, y + ty, -x * sin + z * cos + tz);
      const nx = data.normals[i]!;
      const nz = data.normals[i + 2]!;
      out.normals.push(nx * cos + nz * sin, data.normals[i + 1]!, -nx * sin + nz * cos);
      out.uvs.push(data.uvs[i]!, data.uvs[i + 1]!);
    }
    for (const index of data.indices) out.indices.push(base + index);
  }
}

/**
 * Merge every accepted seed into one entity with one mesh per material bucket.
 * Water seeds, feature footprints, and keep-outs are skipped, not trimmed.
 */
export function buildVegetation(
  stage: Stage,
  parent: Entity,
  seeds: readonly VegetationSeed[],
  options: VegetationBuildOptions = {},
): VegetationBuildResult {
  const entity = new Entity('vegetation');
  parent.addChild(entity);
  const merged: VegetationGeometry = {};
  let placed = 0;
  for (const seed of seeds) {
    if (!vegetationAllowed(seed, options)) continue;
    appendTransformed(merged, vegetationGeometry(seed), quantizeYaw(seed.yaw), seed.x, PLATE_Y, seed.z);
    placed++;
  }
  const materials = createVegetationMaterials(stage);
  const meshInstances: MeshInstance[] = [];
  let triangles = 0;
  for (const bucket of VEGETATION_BUCKETS) {
    const data = merged[bucket];
    if (!data || data.indices.length === 0) continue;
    const mesh = new Mesh(stage.device);
    mesh.setPositions(data.positions);
    mesh.setNormals(data.normals);
    mesh.setUvs(0, data.uvs);
    mesh.setIndices(data.indices);
    mesh.update();
    triangles += data.indices.length / 3;
    meshInstances.push(new MeshInstance(mesh, materials[bucket]));
  }
  if (meshInstances.length > 0) {
    entity.addComponent('render', { meshInstances, castShadows: true, receiveShadows: true });
  }
  return { entity, drawCalls: meshInstances.length, triangles, placed };
}
