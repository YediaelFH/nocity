/**
 * Test-only recording builder for the production building kit. Import this from
 * `*.test.ts` files only; it records calls and conservative vertex sets without
 * creating any PlayCanvas object.
 */

import type { KitBuilder, MaterialKey, UV, Vec3 } from './contract';
import { cafeSpec, residentialSpec, roofSpec } from './fixtures';

export { cafeSpec, residentialSpec, roofSpec };

export interface RecordedCall {
  readonly method: string;
  readonly key: MaterialKey;
  readonly points: readonly Vec3[];
  readonly uvs?: readonly UV[];
  readonly size?: Vec3;
  readonly y0?: number;
  readonly y1?: number;
  readonly footprint?: readonly (readonly [number, number])[];
}

function vec(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function mul(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function normalOf(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const n = cross(vec(b, a), vec(c, a));
  const length = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / length, n[1] / length, n[2] / length];
}

export class RecordingBuilder implements KitBuilder {
  readonly calls: RecordedCall[] = [];

  private push(call: RecordedCall): void {
    this.calls.push(call);
  }

  flat(key: MaterialKey, a: Vec3, b: Vec3, c: Vec3): void {
    this.push({ method: 'flat', key, points: [a, b, c] });
  }
  quad(key: MaterialKey, a: Vec3, b: Vec3, c: Vec3, d: Vec3): void {
    this.push({ method: 'quad', key, points: [a, b, c, d] });
  }
  quadUv(key: MaterialKey, a: Vec3, b: Vec3, c: Vec3, d: Vec3, uvs: readonly [UV, UV, UV, UV]): void {
    this.push({ method: 'quadUv', key, points: [a, b, c, d], uvs });
  }
  quadSmooth(
    key: MaterialKey,
    points: readonly [Vec3, Vec3, Vec3, Vec3],
    _normals: readonly [Vec3, Vec3, Vec3, Vec3],
    uvs: readonly [UV, UV, UV, UV],
  ): void {
    this.push({ method: 'quadSmooth', key, points, uvs });
  }
  box(key: MaterialKey, center: Vec3, size: Vec3): void {
    const [cx, cy, cz] = center;
    const [w, h, d] = size;
    const points: Vec3[] = [];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          points.push([cx + (sx * w) / 2, cy + (sy * h) / 2, cz + (sz * d) / 2]);
        }
      }
    }
    this.push({ method: 'box', key, points, size });
  }
  orientedBox(key: MaterialKey, center: Vec3, size: Vec3, right: Vec3, up: Vec3, normal: Vec3): void {
    const points: Vec3[] = [];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          points.push(
            add(
              add(add(center, mul(right, (sx * size[0]) / 2)), mul(up, (sy * size[1]) / 2)),
              mul(normal, (sz * size[2]) / 2),
            ),
          );
        }
      }
    }
    this.push({ method: 'orientedBox', key, points, size });
  }
  prism(key: MaterialKey, footprint: readonly (readonly [number, number])[], y0: number, y1: number): void {
    const points: Vec3[] = [];
    for (const [x, z] of footprint) {
      points.push([x, y0, z], [x, y1, z]);
    }
    this.push({ method: 'prism', key, points, y0, y1, footprint });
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
  ): void {
    const points: Vec3[] = [];
    const r = Math.max(r0, r1);
    for (let i = 0; i < Math.max(6, sides); i++) {
      const a = (i / Math.max(6, sides)) * Math.PI * 2;
      points.push([cx + Math.cos(a) * r, y0, cz + Math.sin(a) * r], [cx + Math.cos(a) * r, y1, cz + Math.sin(a) * r]);
    }
    this.push({ method: 'cylinder', key, points, y0, y1 });
  }
  tube(key: MaterialKey, points: readonly Vec3[], radii: readonly number[], sides: number): void {
    const r = Math.max(...radii, 0.01);
    const out: Vec3[] = [];
    for (const p of points) {
      out.push(
        [p[0] + r, p[1], p[2]],
        [p[0] - r, p[1], p[2]],
        [p[0], p[1] + r, p[2]],
        [p[0], p[1] - r, p[2]],
        [p[0], p[1], p[2] + r],
        [p[0], p[1], p[2] - r],
      );
    }
    void sides;
    this.push({ method: 'tube', key, points: out });
  }
  ellipsoid(key: MaterialKey, center: Vec3, radii: Vec3, sides: number, rings: number, seed: number): void {
    const points: Vec3[] = [
      [center[0] + radii[0], center[1], center[2]],
      [center[0] - radii[0], center[1], center[2]],
      [center[0], center[1] + radii[1], center[2]],
      [center[0], center[1] - radii[1], center[2]],
      [center[0], center[1], center[2] + radii[2]],
      [center[0], center[1], center[2] - radii[2]],
    ];
    void sides;
    void rings;
    void seed;
    this.push({ method: 'ellipsoid', key, points });
  }
  torus(key: MaterialKey, center: Vec3, major: number, minor: number, segments: number, sides: number): void {
    const r = major + minor;
    const points: Vec3[] = [
      [center[0] + r, center[1], center[2]],
      [center[0] - r, center[1], center[2]],
      [center[0], center[1] + minor, center[2]],
      [center[0], center[1] - minor, center[2]],
      [center[0], center[1], center[2] + r],
      [center[0], center[1], center[2] - r],
    ];
    void segments;
    void sides;
    this.push({ method: 'torus', key, points });
  }
  extrudeX(key: MaterialKey, profile: readonly (readonly [number, number])[], x0: number, x1: number): void {
    const points: Vec3[] = [];
    for (const [z, y] of profile) {
      points.push([x0, y, z], [x1, y, z]);
    }
    this.push({ method: 'extrudeX', key, points });
  }

  vertices(): Vec3[] {
    return this.calls.flatMap((call) => [...call.points]);
  }
}
