/**
 * Mesh accumulation for the production building kit.
 *
 * `MeshBuilder` is the same triangle contract as the C2 `SliceBuilder`: one
 * bucket per `MaterialKey`, face normals oriented by an expected direction, and
 * smooth normals for curved surfaces. `bakeMeshes` turns the local buckets into
 * the integration `BuiltMesh` records in world space.
 */

import { mulberry32 } from '../../../core/prng';
import type { BuiltMesh, MaterialKey } from '../contract';
import type { KitBuilder, UV, Vec3 } from './contract';

interface Buffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

/** Deterministic bucket order, matching the C2 material vocabulary. */
const MATERIAL_ORDER: readonly MaterialKey[] = [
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

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function mul(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
}
function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function planarUv(p: Vec3, normal: Vec3): UV {
  const ax = Math.abs(normal[0]);
  const ay = Math.abs(normal[1]);
  const az = Math.abs(normal[2]);
  if (ay >= ax && ay >= az) return [p[0], p[2]];
  if (ax >= az) return [p[2], p[1]];
  return [p[0], p[1]];
}

/** Accumulates triangles per `MaterialKey`; the real C2 builder satisfies the same contract. */
export class MeshBuilder implements KitBuilder {
  readonly buckets = new Map<MaterialKey, Buffers>();

  private data(key: MaterialKey): Buffers {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { positions: [], normals: [], uvs: [], indices: [] };
      this.buckets.set(key, bucket);
    }
    return bucket;
  }

  private emit(
    key: MaterialKey,
    points: readonly [Vec3, Vec3, Vec3],
    normals: readonly [Vec3, Vec3, Vec3],
    uvs: readonly [UV, UV, UV],
    expected?: Vec3,
  ): void {
    let [a, bb, c] = points;
    let [na, nb, nc] = normals;
    let [ua, ub, uc] = uvs;
    const face = cross(sub(bb, a), sub(c, a));
    if (expected && dot(face, expected) < 0) {
      [bb, c] = [c, bb];
      [nb, nc] = [nc, nb];
      [ub, uc] = [uc, ub];
    }
    const target = this.data(key);
    const base = target.positions.length / 3;
    for (const [p, n, uv] of [
      [a, na, ua],
      [bb, nb, ub],
      [c, nc, uc],
    ] as const) {
      target.positions.push(p[0], p[1], p[2]);
      target.normals.push(n[0], n[1], n[2]);
      target.uvs.push(uv[0], uv[1]);
    }
    target.indices.push(base, base + 1, base + 2);
  }

  flat(key: MaterialKey, a: Vec3, b: Vec3, c: Vec3, expected?: Vec3): void {
    const n = normalize(cross(sub(b, a), sub(c, a)));
    this.emit(key, [a, b, c], [n, n, n], [planarUv(a, n), planarUv(b, n), planarUv(c, n)], expected);
  }

  quad(key: MaterialKey, a: Vec3, b: Vec3, c: Vec3, d: Vec3, expected?: Vec3): void {
    const n = normalize(cross(sub(b, a), sub(c, a)));
    this.quadUv(key, a, b, c, d, [planarUv(a, n), planarUv(b, n), planarUv(c, n), planarUv(d, n)], expected);
  }

  quadUv(key: MaterialKey, a: Vec3, b: Vec3, c: Vec3, d: Vec3, uvs: readonly [UV, UV, UV, UV], expected?: Vec3): void {
    const n = normalize(cross(sub(b, a), sub(c, a)));
    this.emit(key, [a, b, c], [n, n, n], [uvs[0], uvs[1], uvs[2]], expected);
    this.emit(key, [a, c, d], [n, n, n], [uvs[0], uvs[2], uvs[3]], expected);
  }

  quadSmooth(
    key: MaterialKey,
    points: readonly [Vec3, Vec3, Vec3, Vec3],
    normals: readonly [Vec3, Vec3, Vec3, Vec3],
    uvs: readonly [UV, UV, UV, UV],
    expected?: Vec3,
  ): void {
    this.emit(
      key,
      [points[0], points[1], points[2]],
      [normals[0], normals[1], normals[2]],
      [uvs[0], uvs[1], uvs[2]],
      expected,
    );
    this.emit(
      key,
      [points[0], points[2], points[3]],
      [normals[0], normals[2], normals[3]],
      [uvs[0], uvs[2], uvs[3]],
      expected,
    );
  }

  box(key: MaterialKey, center: Vec3, size: Vec3): void {
    const [cx, cy, cz] = center;
    const [w, h, d] = size;
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const y0 = cy - h / 2;
    const y1 = cy + h / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const p = (x: number, y: number, z: number): Vec3 => [x, y, z];
    const top = [p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0)] as const;
    const bottom = [p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)] as const;
    const front = [p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)] as const;
    const back = [p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)] as const;
    const right = [p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)] as const;
    const left = [p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)] as const;
    this.quad(key, top[0], top[1], top[2], top[3], [0, 1, 0]);
    this.quad(key, bottom[0], bottom[1], bottom[2], bottom[3], [0, -1, 0]);
    this.quad(key, front[0], front[1], front[2], front[3], [0, 0, 1]);
    this.quad(key, back[0], back[1], back[2], back[3], [0, 0, -1]);
    this.quad(key, right[0], right[1], right[2], right[3], [1, 0, 0]);
    this.quad(key, left[0], left[1], left[2], left[3], [-1, 0, 0]);
  }

  orientedBox(key: MaterialKey, center: Vec3, size: Vec3, right: Vec3, up: Vec3, normal: Vec3): void {
    const r = normalize(right);
    const u = normalize(up);
    const f = normalize(normal);
    const corner = (sx: number, sy: number, sz: number): Vec3 =>
      add(add(add(center, mul(r, (sx * size[0]) / 2)), mul(u, (sy * size[1]) / 2)), mul(f, (sz * size[2]) / 2));
    const p000 = corner(-1, -1, -1);
    const p100 = corner(1, -1, -1);
    const p110 = corner(1, 1, -1);
    const p010 = corner(-1, 1, -1);
    const p001 = corner(-1, -1, 1);
    const p101 = corner(1, -1, 1);
    const p111 = corner(1, 1, 1);
    const p011 = corner(-1, 1, 1);
    this.quad(key, p010, p011, p111, p110, u);
    this.quad(key, p000, p100, p101, p001, mul(u, -1));
    this.quad(key, p001, p101, p111, p011, f);
    this.quad(key, p100, p000, p010, p110, mul(f, -1));
    this.quad(key, p101, p100, p110, p111, r);
    this.quad(key, p000, p001, p011, p010, mul(r, -1));
  }

  prism(
    key: MaterialKey,
    footprint: readonly (readonly [number, number])[],
    y0: number,
    y1: number,
    caps = true,
  ): void {
    if (footprint.length < 3) return;
    let cx = 0;
    let cz = 0;
    for (const point of footprint) {
      cx += point[0];
      cz += point[1];
    }
    cx /= footprint.length;
    cz /= footprint.length;
    let perimeter = 0;
    for (let i = 0; i < footprint.length; i++) {
      const p0 = footprint[i]!;
      const p1 = footprint[(i + 1) % footprint.length]!;
      const expected: Vec3 = normalize([(p0[0] + p1[0]) / 2 - cx, 0, (p0[1] + p1[1]) / 2 - cz]);
      const length = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const u0 = perimeter;
      const u1 = perimeter + length;
      perimeter = u1;
      this.quadUv(
        key,
        [p0[0], y0, p0[1]],
        [p1[0], y0, p1[1]],
        [p1[0], y1, p1[1]],
        [p0[0], y1, p0[1]],
        [
          [u0, y0],
          [u1, y0],
          [u1, y1],
          [u0, y1],
        ],
        expected,
      );
    }
    if (caps) {
      const top: Vec3 = [cx, y1, cz];
      const bottom: Vec3 = [cx, y0, cz];
      for (let i = 0; i < footprint.length; i++) {
        const p0 = footprint[i]!;
        const p1 = footprint[(i + 1) % footprint.length]!;
        this.flat(key, top, [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], [0, 1, 0]);
        this.flat(key, bottom, [p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [0, -1, 0]);
      }
    }
  }

  cylinder(
    key: MaterialKey,
    cx: number,
    cz: number,
    y0: number,
    y1: number,
    r0: number,
    r1: number,
    sides: number,
    caps = true,
  ): void {
    const height = y1 - y0;
    const slope = height > 1e-5 ? (r0 - r1) / height : 0;
    const normalAt = (theta: number): Vec3 => normalize([Math.cos(theta), slope, Math.sin(theta)]);
    const pointAt = (theta: number, y: number, r: number): Vec3 => [
      cx + Math.cos(theta) * r,
      y,
      cz + Math.sin(theta) * r,
    ];
    for (let i = 0; i < sides; i++) {
      const t0 = (i / sides) * Math.PI * 2;
      const t1 = ((i + 1) / sides) * Math.PI * 2;
      const u0 = t0 * ((r0 + r1) / 2);
      const u1 = t1 * ((r0 + r1) / 2);
      this.quadSmooth(
        key,
        [pointAt(t0, y0, r0), pointAt(t1, y0, r0), pointAt(t1, y1, r1), pointAt(t0, y1, r1)],
        [normalAt(t0), normalAt(t1), normalAt(t1), normalAt(t0)],
        [
          [u0, y0],
          [u1, y0],
          [u1, y1],
          [u0, y1],
        ],
        normalize([Math.cos((t0 + t1) / 2), slope, Math.sin((t0 + t1) / 2)]),
      );
    }
    if (caps) {
      const top: Vec3 = [cx, y1, cz];
      const bottom: Vec3 = [cx, y0, cz];
      for (let i = 0; i < sides; i++) {
        const t0 = (i / sides) * Math.PI * 2;
        const t1 = ((i + 1) / sides) * Math.PI * 2;
        this.flat(key, top, pointAt(t0, y1, r1), pointAt(t1, y1, r1), [0, 1, 0]);
        this.flat(key, bottom, pointAt(t1, y0, r0), pointAt(t0, y0, r0), [0, -1, 0]);
      }
    }
  }

  tube(key: MaterialKey, points: readonly Vec3[], radii: readonly number[], sides: number, caps = true): void {
    if (points.length < 2 || radii.length < 2) return;
    const rings: Vec3[][] = [];
    const normals: Vec3[][] = [];
    let distance = 0;
    for (let i = 0; i < points.length; i++) {
      const prev = points[Math.max(0, i - 1)]!;
      const next = points[Math.min(points.length - 1, i + 1)]!;
      const tangent = normalize(sub(next, prev));
      const reference: Vec3 = Math.abs(tangent[1]) > 0.94 ? [1, 0, 0] : [0, 1, 0];
      const side = normalize(cross(reference, tangent));
      const other = normalize(cross(tangent, side));
      const r = radii[i] ?? radii[radii.length - 1]!;
      if (i > 0) distance += Math.hypot(...(sub(points[i]!, points[i - 1]!) as [number, number, number]));
      const ring: Vec3[] = [];
      const normalRing: Vec3[] = [];
      for (let s = 0; s < sides; s++) {
        const theta = (s / sides) * Math.PI * 2;
        const n = add(mul(side, Math.cos(theta)), mul(other, Math.sin(theta)));
        ring.push(add(points[i]!, mul(n, r)));
        normalRing.push(n);
      }
      rings.push(ring);
      normals.push(normalRing);
    }
    let along = 0;
    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = radii[i]!;
      const r1 = radii[i + 1]!;
      const segment = Math.hypot(...(sub(points[i + 1]!, points[i]!) as [number, number, number]));
      const u0 = along;
      const u1 = along + segment;
      along = u1;
      for (let s = 0; s < sides; s++) {
        const s1 = (s + 1) % sides;
        const a = rings[i]![s]!;
        const b = rings[i + 1]![s]!;
        const c = rings[i + 1]![s1]!;
        const d = rings[i]![s1]!;
        const na = normals[i]![s]!;
        const nb = normals[i + 1]![s]!;
        const nc = normals[i + 1]![s1]!;
        const nd = normals[i]![s1]!;
        const ua = (s / sides) * Math.PI * 2 * r0;
        const ub = (s / sides) * Math.PI * 2 * r1;
        const uc = ((s + 1) / sides) * Math.PI * 2 * r1;
        const ud = ((s + 1) / sides) * Math.PI * 2 * r0;
        this.quadSmooth(
          key,
          [a, b, c, d],
          [na, nb, nc, nd],
          [
            [ua, u0],
            [ub, u1],
            [uc, u1],
            [ud, u0],
          ],
          normalize(add(add(na, nb), add(nc, nd))),
        );
      }
    }
    if (caps) {
      const mid = normalize(sub(points[points.length - 1]!, points[0]!));
      const end = rings[rings.length - 1]!;
      const start = rings[0]!;
      const endCenter = points[points.length - 1]!;
      const startCenter = points[0]!;
      for (let s = 0; s < sides; s++) {
        const s1 = (s + 1) % sides;
        this.flat(key, endCenter, end[s]!, end[s1]!, mid);
        this.flat(key, startCenter, start[s1]!, start[s]!, mul(mid, -1));
      }
    }
  }

  ellipsoid(key: MaterialKey, center: Vec3, radii: Vec3, sides: number, rings: number, seed: number): void {
    const rng = mulberry32(seed);
    const phase = rng() * Math.PI * 2;
    const wobble = (theta: number, lat: number): number =>
      1 +
      0.055 * Math.sin(theta * 2.3 + phase) * Math.cos(lat * 2) +
      0.035 * Math.sin(theta * 5.1 + 1.7) * Math.cos(lat);
    const pointAt = (theta: number, lat: number): Vec3 => {
      const w = wobble(theta, lat);
      const r = Math.cos(lat) * w;
      return [
        center[0] + Math.cos(theta) * radii[0] * r,
        center[1] + Math.sin(lat) * radii[1],
        center[2] + Math.sin(theta) * radii[2] * r,
      ];
    };
    const normalAt = (theta: number, lat: number): Vec3 => {
      const p = pointAt(theta, lat);
      return normalize([
        (p[0] - center[0]) / (radii[0] * radii[0]),
        (p[1] - center[1]) / (radii[1] * radii[1]),
        (p[2] - center[2]) / (radii[2] * radii[2]),
      ]);
    };
    const uvAt = (theta: number, lat: number): UV => [
      theta * Math.max(radii[0], radii[2]),
      center[1] + Math.sin(lat) * radii[1],
    ];
    const ringPoints: Vec3[][] = [];
    const ringNormals: Vec3[][] = [];
    for (let r = 1; r <= rings; r++) {
      const lat = -Math.PI / 2 + (r * Math.PI) / (rings + 1);
      const points: Vec3[] = [];
      const normalRing: Vec3[] = [];
      for (let s = 0; s < sides; s++) {
        const theta = (s / sides) * Math.PI * 2;
        points.push(pointAt(theta, lat));
        normalRing.push(normalAt(theta, lat));
      }
      ringPoints.push(points);
      ringNormals.push(normalRing);
    }
    const bottom = pointAt(0, -Math.PI / 2);
    const top = pointAt(0, Math.PI / 2);
    const bottomN = normalAt(0, -Math.PI / 2);
    const topN = normalAt(0, Math.PI / 2);
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      const first = ringPoints[0]!;
      this.emit(
        key,
        [bottom, first[s1]!, first[s]!],
        [bottomN, ringNormals[0]![s1]!, ringNormals[0]![s]!],
        [
          [0, center[1] - radii[1]],
          uvAt(((s + 1) / sides) * Math.PI * 2, -Math.PI / 2 + Math.PI / (rings + 1)),
          uvAt((s / sides) * Math.PI * 2, -Math.PI / 2 + Math.PI / (rings + 1)),
        ],
        [0, -1, 0],
      );
    }
    for (let r = 0; r < rings - 1; r++) {
      const lower = ringPoints[r]!;
      const upper = ringPoints[r + 1]!;
      const lowerN = ringNormals[r]!;
      const upperN = ringNormals[r + 1]!;
      const lat0 = -Math.PI / 2 + ((r + 1) * Math.PI) / (rings + 1);
      const lat1 = -Math.PI / 2 + ((r + 2) * Math.PI) / (rings + 1);
      for (let s = 0; s < sides; s++) {
        const s1 = (s + 1) % sides;
        this.quadSmooth(
          key,
          [lower[s]!, lower[s1]!, upper[s1]!, upper[s]!],
          [lowerN[s]!, lowerN[s1]!, upperN[s1]!, upperN[s]!],
          [
            uvAt((s / sides) * Math.PI * 2, lat0),
            uvAt(((s + 1) / sides) * Math.PI * 2, lat0),
            uvAt(((s + 1) / sides) * Math.PI * 2, lat1),
            uvAt((s / sides) * Math.PI * 2, lat1),
          ],
          normalize(add(add(lowerN[s]!, upperN[s]!), add(lowerN[s1]!, upperN[s1]!))),
        );
      }
    }
    const last = ringPoints[ringPoints.length - 1]!;
    const lastN = ringNormals[ringNormals.length - 1]!;
    const lastLat = -Math.PI / 2 + (rings * Math.PI) / (rings + 1);
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      this.emit(
        key,
        [top, last[s]!, last[s1]!],
        [topN, lastN[s]!, lastN[s1]!],
        [
          [0, center[1] + radii[1]],
          uvAt((s / sides) * Math.PI * 2, lastLat),
          uvAt(((s + 1) / sides) * Math.PI * 2, lastLat),
        ],
        [0, 1, 0],
      );
    }
  }

  torus(key: MaterialKey, center: Vec3, major: number, minor: number, segments: number, sides: number): void {
    const at = (u: number, v: number): { p: Vec3; n: Vec3; uv: UV } => {
      const cu = Math.cos(u);
      const su = Math.sin(u);
      const cv = Math.cos(v);
      const sv = Math.sin(v);
      return {
        p: [center[0] + (major + minor * cv) * cu, center[1] + minor * sv, center[2] + (major + minor * cv) * su],
        n: normalize([cv * cu, sv, cv * su]),
        uv: [u * major, v * minor],
      };
    };
    for (let i = 0; i < segments; i++) {
      const u0 = (i / segments) * Math.PI * 2;
      const u1 = ((i + 1) / segments) * Math.PI * 2;
      for (let j = 0; j < sides; j++) {
        const v0 = (j / sides) * Math.PI * 2;
        const v1 = ((j + 1) / sides) * Math.PI * 2;
        const a = at(u0, v0);
        const b = at(u1, v0);
        const c = at(u1, v1);
        const d = at(u0, v1);
        this.quadSmooth(key, [a.p, b.p, c.p, d.p], [a.n, b.n, c.n, d.n], [a.uv, b.uv, c.uv, d.uv], a.n);
      }
    }
  }

  extrudeX(key: MaterialKey, profile: readonly (readonly [number, number])[], x0: number, x1: number): void {
    let cz = 0;
    let cy = 0;
    for (const point of profile) {
      cz += point[0];
      cy += point[1];
    }
    cz /= profile.length;
    cy /= profile.length;
    for (let i = 0; i < profile.length; i++) {
      const p0 = profile[i]!;
      const p1 = profile[(i + 1) % profile.length]!;
      const expected = normalize([0, (p0[1] + p1[1]) / 2 - cy, (p0[0] + p1[0]) / 2 - cz]);
      const length = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      this.quadUv(
        key,
        [x0, p0[1], p0[0]],
        [x1, p0[1], p0[0]],
        [x1, p1[1], p1[0]],
        [x0, p1[1], p1[0]],
        [
          [0, 0],
          [x1 - x0, 0],
          [x1 - x0, length],
          [0, length],
        ],
        expected,
      );
    }
    const cap = profile.map((point): Vec3 => [x0, point[1], point[0]]);
    const cap2 = profile.map((point): Vec3 => [x1, point[1], point[0]]);
    for (let i = 1; i < cap.length - 1; i++) {
      this.flat(key, cap[0]!, cap[i]!, cap[i + 1]!, [-1, 0, 0]);
      this.flat(key, cap2[0]!, cap2[i + 1]!, cap2[i]!, [1, 0, 0]);
    }
  }
}

export interface MeshPose {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly groundY?: number;
}

/** Rotate local vertices/normals by `yaw` about +y, then translate. */
export function bakeMeshes(builder: MeshBuilder, pose: MeshPose): BuiltMesh[] {
  const rad = (pose.yaw * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const groundY = pose.groundY ?? 0;
  const meshes: BuiltMesh[] = [];
  for (const material of MATERIAL_ORDER) {
    const data = builder.buckets.get(material);
    if (!data || data.indices.length === 0) continue;
    const positions: number[] = new Array(data.positions.length);
    const normals: number[] = new Array(data.normals.length);
    for (let i = 0; i < data.positions.length; i += 3) {
      const lx = data.positions[i]!;
      const ly = data.positions[i + 1]!;
      const lz = data.positions[i + 2]!;
      positions[i] = lx * cos + lz * sin + pose.x;
      positions[i + 1] = ly + groundY;
      positions[i + 2] = -lx * sin + lz * cos + pose.z;
      const nx = data.normals[i]!;
      const ny = data.normals[i + 1]!;
      const nz = data.normals[i + 2]!;
      normals[i] = nx * cos + nz * sin;
      normals[i + 1] = ny;
      normals[i + 2] = -nx * sin + nz * cos;
    }
    meshes.push({
      positions,
      normals,
      uvs: [...data.uvs],
      indices: [...data.indices],
      material,
    });
  }
  return meshes;
}
