/**
 * Approach A geometry: procedural, rounded, non-voxel forms for the café
 * frontage feasibility slice.
 *
 * Every builder appends triangles into a buffer per material key. The slice
 * then uploads one vertex buffer per key, so the whole scene stays around two
 * dozen draw calls. Flat faces keep hard normals; cylinders, tubes, canopies,
 * and cloth use smooth per-vertex normals.
 *
 * Pure geometry and math: no PlayCanvas types, no DOM, no clock, no random.
 */
import type { SliceMaterialKey } from './aMaterials';

export type V3 = readonly [number, number, number];
export type UV = readonly [number, number];

export interface Buffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

export type GeometrySet = Partial<Record<SliceMaterialKey, Buffers>>;

export function createBuffers(): Buffers {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

export function getBuffers(set: GeometrySet, key: SliceMaterialKey): Buffers {
  return (set[key] ??= createBuffers());
}

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (a: V3): V3 => {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

/** World-planar UVs from the dominant axis of a face normal. */
function planarUv(p: V3, n: V3): UV {
  const ax = Math.abs(n[0]);
  const ay = Math.abs(n[1]);
  const az = Math.abs(n[2]);
  if (ax >= ay && ax >= az) return [p[2], p[1]];
  if (ay >= az) return [p[0], p[2]];
  return [p[0], p[1]];
}

function pushVertex(target: Buffers, p: V3, n: V3, uv: UV): void {
  target.positions.push(p[0], p[1], p[2]);
  target.normals.push(n[0], n[1], n[2]);
  target.uvs.push(uv[0], uv[1]);
}

/** One flat-shaded triangle. The normal hint fixes winding. */
export function addTri(
  set: GeometrySet,
  key: SliceMaterialKey,
  a: V3,
  b: V3,
  c: V3,
  normalHint?: V3,
): void {
  const target = getBuffers(set, key);
  const raw = cross(sub(b, a), sub(c, a));
  const n = normalHint ? normalize(normalHint) : normalize(raw);
  let p1 = b;
  let p2 = c;
  if (dot(raw, n) < 0) {
    p1 = c;
    p2 = b;
  }
  const base = target.positions.length / 3;
  pushVertex(target, a, n, planarUv(a, n));
  pushVertex(target, p1, n, planarUv(p1, n));
  pushVertex(target, p2, n, planarUv(p2, n));
  target.indices.push(base, base + 1, base + 2);
}

/** One flat-shaded quad; the points may be listed in either winding. */
export function addQuad(
  set: GeometrySet,
  key: SliceMaterialKey,
  a: V3,
  b: V3,
  c: V3,
  d: V3,
  normalHint?: V3,
): void {
  const target = getBuffers(set, key);
  const raw = cross(sub(b, a), sub(c, a));
  const n = normalHint ? normalize(normalHint) : normalize(raw);
  let p1 = b;
  let p3 = d;
  if (dot(raw, n) < 0) {
    p1 = d;
    p3 = b;
  }
  const base = target.positions.length / 3;
  for (const p of [a, p1, c, p3]) pushVertex(target, p, n, planarUv(p, n));
  target.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/** A quad with explicit per-corner UVs, for roof tiles and fabric panels. */
export function addQuadUv(
  set: GeometrySet,
  key: SliceMaterialKey,
  points: readonly [V3, V3, V3, V3],
  uvs: readonly [UV, UV, UV, UV],
  normalHint?: V3,
): void {
  const target = getBuffers(set, key);
  const raw = cross(sub(points[1], points[0]), sub(points[2], points[0]));
  const n = normalHint ? normalize(normalHint) : normalize(raw);
  const order = dot(raw, n) < 0 ? [0, 3, 2, 1] : [0, 1, 2, 3];
  const base = target.positions.length / 3;
  for (const i of order) pushVertex(target, points[i]!, n, uvs[i]!);
  target.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/** One smooth-shaded triangle with explicit vertex normals and UVs. */
function addTriSmooth(
  set: GeometrySet,
  key: SliceMaterialKey,
  points: readonly [V3, V3, V3],
  normals: readonly [V3, V3, V3],
  uvs: readonly [UV, UV, UV],
): void {
  const target = getBuffers(set, key);
  const average = normalize([
    normals[0][0] + normals[1][0] + normals[2][0],
    normals[0][1] + normals[1][1] + normals[2][1],
    normals[0][2] + normals[1][2] + normals[2][2],
  ]);
  const raw = cross(sub(points[1], points[0]), sub(points[2], points[0]));
  const order = dot(raw, average) < 0 ? [0, 2, 1] : [0, 1, 2];
  const base = target.positions.length / 3;
  for (const i of order) pushVertex(target, points[i]!, normals[i]!, uvs[i]!);
  target.indices.push(base, base + 1, base + 2);
}

/** One smooth-shaded quad with explicit vertex normals and UVs. */
function addQuadSmooth(
  set: GeometrySet,
  key: SliceMaterialKey,
  points: readonly [V3, V3, V3, V3],
  normals: readonly [V3, V3, V3, V3],
  uvs: readonly [UV, UV, UV, UV],
): void {
  const target = getBuffers(set, key);
  const average = normalize([
    normals[0][0] + normals[1][0] + normals[2][0] + normals[3][0],
    normals[0][1] + normals[1][1] + normals[2][1] + normals[3][1],
    normals[0][2] + normals[1][2] + normals[2][2] + normals[3][2],
  ]);
  const raw = cross(sub(points[1], points[0]), sub(points[2], points[0]));
  const order = dot(raw, average) < 0 ? [0, 3, 2, 1] : [0, 1, 2, 3];
  const base = target.positions.length / 3;
  for (const i of order) pushVertex(target, points[i]!, normals[i]!, uvs[i]!);
  target.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/**
 * A beveled box. The six faces stay flat, twelve edge quads catch the light,
 * and eight corner triangles round the silhouette: the Minkowski sum of a
 * smaller box and an octahedron, so it stays watertight.
 */
export function addBox(
  set: GeometrySet,
  key: SliceMaterialKey,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  bevel = 0,
): void {
  const hx = w / 2;
  const hy = h / 2;
  const hz = d / 2;
  const b = Math.max(0, Math.min(bevel, Math.min(hx * 0.7, Math.min(hy * 0.7, hz * 0.7))));
  const p = (x: number, y: number, z: number): V3 => [cx + x, cy + y, cz + z];

  if (b <= 1e-5) {
    addQuad(set, key, p(-hx, -hy, hz), p(hx, -hy, hz), p(hx, hy, hz), p(-hx, hy, hz), [0, 0, 1]);
    addQuad(set, key, p(hx, -hy, -hz), p(-hx, -hy, -hz), p(-hx, hy, -hz), p(hx, hy, -hz), [0, 0, -1]);
    addQuad(set, key, p(hx, -hy, hz), p(hx, -hy, -hz), p(hx, hy, -hz), p(hx, hy, hz), [1, 0, 0]);
    addQuad(set, key, p(-hx, -hy, -hz), p(-hx, -hy, hz), p(-hx, hy, hz), p(-hx, hy, -hz), [-1, 0, 0]);
    addQuad(set, key, p(-hx, hy, hz), p(hx, hy, hz), p(hx, hy, -hz), p(-hx, hy, -hz), [0, 1, 0]);
    addQuad(set, key, p(-hx, -hy, -hz), p(hx, -hy, -hz), p(hx, -hy, hz), p(-hx, -hy, hz), [0, -1, 0]);
    return;
  }

  const ix = hx - b;
  const iy = hy - b;
  const iz = hz - b;
  // Six inset faces.
  addQuad(set, key, p(hx, -iy, -iz), p(hx, -iy, iz), p(hx, iy, iz), p(hx, iy, -iz), [1, 0, 0]);
  addQuad(set, key, p(-hx, -iy, iz), p(-hx, -iy, -iz), p(-hx, iy, -iz), p(-hx, iy, iz), [-1, 0, 0]);
  addQuad(set, key, p(-ix, hy, -iz), p(ix, hy, -iz), p(ix, hy, iz), p(-ix, hy, iz), [0, 1, 0]);
  addQuad(set, key, p(-ix, -hy, iz), p(ix, -hy, iz), p(ix, -hy, -iz), p(-ix, -hy, -iz), [0, -1, 0]);
  addQuad(set, key, p(-ix, -iy, hz), p(ix, -iy, hz), p(ix, iy, hz), p(-ix, iy, hz), [0, 0, 1]);
  addQuad(set, key, p(ix, -iy, -hz), p(-ix, -iy, -hz), p(-ix, iy, -hz), p(ix, iy, -hz), [0, 0, -1]);

  const half = [hx, hy, hz] as const;
  const inner = [ix, iy, iz] as const;
  // Twelve edge bevel quads.
  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 3; j++) {
      const k = 3 - i - j;
      for (const si of [-1, 1]) {
        for (const sj of [-1, 1]) {
          const make = (fi: number, fj: number, fk: number): V3 => {
            const out: [number, number, number] = [0, 0, 0];
            out[i] = fi;
            out[j] = fj;
            out[k] = fk;
            return [cx + out[0], cy + out[1], cz + out[2]];
          };
          const normal: [number, number, number] = [0, 0, 0];
          normal[i] = si;
          normal[j] = sj;
          addQuad(
            set,
            key,
            make(si * half[i]!, sj * inner[j]!, -inner[k]!),
            make(si * half[i]!, sj * inner[j]!, inner[k]!),
            make(si * inner[i]!, sj * half[j]!, inner[k]!),
            make(si * inner[i]!, sj * half[j]!, -inner[k]!),
            normal,
          );
        }
      }
    }
  }
  // Eight corner triangles.
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addTri(
          set,
          key,
          p(sx * hx, sy * iy, sz * iz),
          p(sx * ix, sy * hy, sz * iz),
          p(sx * ix, sy * iy, sz * hz),
          [sx, sy, sz],
        );
      }
    }
  }
}

/** A smooth disc facing `normal`, for cylinder caps and table tops. */
function addDisc(
  set: GeometrySet,
  key: SliceMaterialKey,
  center: V3,
  normal: V3,
  radius: number,
  sides: number,
): void {
  const target = getBuffers(set, key);
  const n = normalize(normal);
  const helper: V3 = Math.abs(n[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize(cross(n, helper));
  const v = cross(n, u);
  const centerIndex = target.positions.length / 3;
  pushVertex(target, center, n, planarUv(center, n));
  const ringBase = target.positions.length / 3;
  for (let s = 0; s < sides; s++) {
    const angle = (s / sides) * Math.PI * 2;
    const dir = add(scale(u, Math.cos(angle)), scale(v, Math.sin(angle)));
    const point = add(center, scale(dir, radius));
    pushVertex(target, point, n, planarUv(point, n));
  }
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    target.indices.push(centerIndex, ringBase + s, ringBase + s1);
  }
}

/** A smooth cylinder or tapered cone between two points. */
export function addCylinder(
  set: GeometrySet,
  key: SliceMaterialKey,
  from: V3,
  to: V3,
  radiusFrom: number,
  radiusTo: number,
  sides = 12,
  caps = true,
): void {
  const axis = normalize(sub(to, from));
  const helper: V3 = Math.abs(axis[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0];
  const u = normalize(cross(axis, helper));
  const v = cross(axis, u);
  const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const bottom: V3[] = [];
  const top: V3[] = [];
  const radial: V3[] = [];
  for (let s = 0; s < sides; s++) {
    const angle = (s / sides) * Math.PI * 2;
    const dir = add(scale(u, Math.cos(angle)), scale(v, Math.sin(angle)));
    radial.push(dir);
    bottom.push(add(from, scale(dir, radiusFrom)));
    top.push(add(to, scale(dir, radiusTo)));
  }
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    addQuadSmooth(
      set,
      key,
      [bottom[s]!, bottom[s1]!, top[s1]!, top[s]!],
      [radial[s]!, radial[s1]!, radial[s1]!, radial[s]!],
      [
        [s / sides, 0],
        [(s + 1) / sides, 0],
        [(s + 1) / sides, length],
        [s / sides, length],
      ],
    );
  }
  if (caps) {
    addDisc(set, key, from, scale(axis, -1), radiusFrom, sides);
    addDisc(set, key, to, axis, radiusTo, sides);
  }
}

/** A tube through a path of points with per-point radii. */
export function addTube(
  set: GeometrySet,
  key: SliceMaterialKey,
  path: readonly { p: V3; r: number }[],
  sides = 8,
  caps = true,
): void {
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    addCylinder(set, key, a.p, b.p, a.r, b.r, sides, false);
  }
  if (caps) {
    const first = path[0]!;
    const last = path[path.length - 1]!;
    const startAxis = normalize(sub(first.p, path[1]?.p ?? first.p));
    const endAxis = normalize(sub(last.p, path[path.length - 2]?.p ?? last.p));
    addDisc(set, key, first.p, startAxis, first.r, sides);
    addDisc(set, key, last.p, endAxis, last.r, sides);
  }
}

/** A smooth ellipsoid blob with a gentle deterministic wobble. */
export function addEllipsoid(
  set: GeometrySet,
  key: SliceMaterialKey,
  center: V3,
  radii: V3,
  sides: number,
  rings: number,
  phase: number,
  wobble = 0.06,
): void {
  const ringPoints: V3[][] = [];
  const ringNormals: V3[][] = [];
  const ringV: number[] = [];
  for (let k = 1; k < rings; k++) {
    const lat = -Math.PI / 2 + (k * Math.PI) / rings;
    const points: V3[] = [];
    const normals: V3[] = [];
    for (let s = 0; s < sides; s++) {
      const theta = (s / sides) * Math.PI * 2;
      const bump = 1 + wobble * Math.sin(theta * 3 + phase) * Math.cos(lat * 2);
      const x = Math.cos(lat) * Math.cos(theta) * radii[0] * bump;
      const y = Math.sin(lat) * radii[1] * bump;
      const z = Math.cos(lat) * Math.sin(theta) * radii[2] * bump;
      points.push([center[0] + x, center[1] + y, center[2] + z]);
      normals.push(
        normalize([
          x / (radii[0] * radii[0]),
          y / (radii[1] * radii[1]),
          z / (radii[2] * radii[2]),
        ]),
      );
    }
    ringPoints.push(points);
    ringNormals.push(normals);
    ringV.push(k / rings);
  }
  const bottom: V3 = [center[0], center[1] - radii[1], center[2]];
  const top: V3 = [center[0], center[1] + radii[1], center[2]];
  const bottomNormal: V3 = [0, -1, 0];
  const topNormal: V3 = [0, 1, 0];
  const first = ringPoints[0]!;
  const firstNormals = ringNormals[0]!;
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    addTriSmooth(
      set,
      key,
      [bottom, first[s]!, first[s1]!],
      [bottomNormal, firstNormals[s]!, firstNormals[s1]!],
      [
        [s / sides, 0],
        [s / sides, ringV[0]!],
        [(s + 1) / sides, ringV[0]!],
      ],
    );
  }
  for (let k = 0; k < ringPoints.length - 1; k++) {
    const lower = ringPoints[k]!;
    const upper = ringPoints[k + 1]!;
    const lowerNormal = ringNormals[k]!;
    const upperNormal = ringNormals[k + 1]!;
    const v0 = ringV[k]!;
    const v1 = ringV[k + 1]!;
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      addQuadSmooth(
        set,
        key,
        [lower[s]!, lower[s1]!, upper[s1]!, upper[s]!],
        [lowerNormal[s]!, lowerNormal[s1]!, upperNormal[s1]!, upperNormal[s]!],
        [
          [s / sides, v0],
          [(s + 1) / sides, v0],
          [(s + 1) / sides, v1],
          [s / sides, v1],
        ],
      );
    }
  }
  const last = ringPoints[ringPoints.length - 1]!;
  const lastNormals = ringNormals[ringNormals.length - 1]!;
  const lastV = ringV[ringV.length - 1]!;
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    addTriSmooth(
      set,
      key,
      [top, last[s1]!, last[s]!],
      [topNormal, lastNormals[s1]!, lastNormals[s]!],
      [
        [s / sides, lastV],
        [(s + 1) / sides, lastV],
        [s / sides, lastV],
      ],
    );
  }
}

export interface AwningOptions {
  centerX: number;
  halfWidth: number;
  wallZ: number;
  frontZ: number;
  wallY: number;
  frontY: number;
  sag: number;
  wave: number;
  valanceDrop: number;
  valanceScallop: number;
  cols: number;
  rows: number;
}

/** A sagging, gently waving cloth awning with a scalloped valance. */
export function addAwning(
  set: GeometrySet,
  clothKey: SliceMaterialKey,
  valanceKey: SliceMaterialKey,
  options: AwningOptions,
): void {
  const {
    centerX,
    halfWidth,
    wallZ,
    frontZ,
    wallY,
    frontY,
    sag,
    wave,
    valanceDrop,
    valanceScallop,
    cols,
    rows,
  } = options;
  const pointAt = (u: number, t: number): V3 => {
    const x = centerX + (u * 2 - 1) * halfWidth;
    const z = wallZ + (frontZ - wallZ) * t;
    const base = wallY + (frontY - wallY) * t;
    const droop = sag * Math.sin(Math.PI * u) * t * t;
    const ripple = wave * Math.sin(u * Math.PI * 6 + 0.4) * t * t;
    return [x, base - droop + ripple, z];
  };
  const normalAt = (u: number, t: number): V3 => {
    const e = 0.01;
    const du = sub(pointAt(Math.min(1, u + e), t), pointAt(Math.max(0, u - e), t));
    const dt = sub(pointAt(u, Math.min(1, t + e)), pointAt(u, Math.max(0, t - e)));
    const n = normalize(cross(dt, du));
    return n[1] < 0 ? scale(n, -1) : n;
  };
  for (let i = 0; i < cols; i++) {
    const u0 = i / cols;
    const u1 = (i + 1) / cols;
    for (let j = 0; j < rows; j++) {
      const t0 = j / rows;
      const t1 = (j + 1) / rows;
      addQuadSmooth(
        set,
        clothKey,
        [pointAt(u0, t0), pointAt(u1, t0), pointAt(u1, t1), pointAt(u0, t1)],
        [normalAt(u0, t0), normalAt(u1, t0), normalAt(u1, t1), normalAt(u0, t1)],
        [
          [u0, 1 - t0],
          [u1, 1 - t0],
          [u1, 1 - t1],
          [u0, 1 - t1],
        ],
      );
    }
  }
  // Front valance, top edge follows the awning, bottom edge scallops.
  const seam = Math.max(8, cols * 2);
  for (let i = 0; i < seam; i++) {
    const u0 = i / seam;
    const u1 = (i + 1) / seam;
    const top0 = pointAt(u0, 1);
    const top1 = pointAt(u1, 1);
    const scallop0 = Math.sin(Math.PI * ((u0 * 12) % 1));
    const scallop1 = Math.sin(Math.PI * ((u1 * 12) % 1));
    const bottom0: V3 = [top0[0], top0[1] - valanceDrop - valanceScallop * scallop0, top0[2]];
    const bottom1: V3 = [top1[0], top1[1] - valanceDrop - valanceScallop * scallop1, top1[2]];
    addQuad(set, valanceKey, top0, top1, bottom1, bottom0, [0, 0, 1]);
  }
  // Narrow side falls so the open ends do not read as a floating card.
  for (const u of [0, 1]) {
    const wall = pointAt(u, 0);
    const front = pointAt(u, 1);
    const low: V3 = [front[0], front[1] - valanceDrop * 0.6, front[2]];
    addTri(set, valanceKey, wall, front, low, [u === 0 ? -1 : 1, 0, 0]);
  }
}

export interface RoofOptions {
  centerX: number;
  centerZ: number;
  halfWidth: number;
  eaveFrontZ: number;
  eaveBackZ: number;
  ridgeZ: number;
  eaveY: number;
  ridgeY: number;
  overhangX: number;
}

/** Two real sloped roof planes, gable ends, ridge and eave caps. */
export function addGableRoof(
  set: GeometrySet,
  roofKey: SliceMaterialKey,
  plasterKey: SliceMaterialKey,
  trimKey: SliceMaterialKey,
  options: RoofOptions,
): void {
  const { centerX, centerZ, halfWidth, eaveFrontZ, eaveBackZ, ridgeZ, eaveY, ridgeY, overhangX } =
    options;
  const x0 = centerX - halfWidth - overhangX;
  const x1 = centerX + halfWidth + overhangX;
  const zFront = centerZ + eaveFrontZ;
  const zBack = centerZ + eaveBackZ;
  const zRidge = centerZ + ridgeZ;
  const width = x1 - x0;
  const run = zFront - zRidge;
  const rise = ridgeY - eaveY;
  const slope = Math.hypot(run, rise);
  const frontNormal = normalize([0, run, rise]);
  const backNormal = normalize([0, run, -rise]);
  addQuadUv(
    set,
    roofKey,
    [
      [x0, eaveY, zFront],
      [x1, eaveY, zFront],
      [x1, ridgeY, zRidge],
      [x0, ridgeY, zRidge],
    ],
    [
      [0, 0],
      [width / 1.4, 0],
      [width / 1.4, slope / 1.4],
      [0, slope / 1.4],
    ],
    frontNormal,
  );
  addQuadUv(
    set,
    roofKey,
    [
      [x1, eaveY, zBack],
      [x0, eaveY, zBack],
      [x0, ridgeY, zRidge],
      [x1, ridgeY, zRidge],
    ],
    [
      [0, 0],
      [width / 1.4, 0],
      [width / 1.4, slope / 1.4],
      [0, slope / 1.4],
    ],
    backNormal,
  );
  addQuadUv(
    set,
    trimKey,
    [
      [x1, eaveY - 0.02, zFront],
      [x0, eaveY - 0.02, zFront],
      [x0, ridgeY - 0.1, zRidge],
      [x1, ridgeY - 0.1, zRidge],
    ],
    [
      [0, 0],
      [width, 0],
      [width, slope],
      [0, slope],
    ],
    scale(frontNormal, -1),
  );
  addQuadUv(
    set,
    trimKey,
    [
      [x0, eaveY - 0.02, zBack],
      [x1, eaveY - 0.02, zBack],
      [x1, ridgeY - 0.1, zRidge],
      [x0, ridgeY - 0.1, zRidge],
    ],
    [
      [0, 0],
      [width, 0],
      [width, slope],
      [0, slope],
    ],
    scale(backNormal, -1),
  );
  for (const x of [x0, x1]) {
    addTri(
      set,
      plasterKey,
      [x, eaveY, zFront],
      [x, eaveY, zBack],
      [x, ridgeY, zRidge],
      [x === x0 ? -1 : 1, 0, 0],
    );
  }
  addCylinder(
    set,
    roofKey,
    [x0 - 0.02, ridgeY + 0.02, zRidge],
    [x1 + 0.02, ridgeY + 0.02, zRidge],
    0.09,
    0.09,
    8,
    true,
  );
  for (const x of [x0, x1]) {
    addCylinder(set, trimKey, [x, eaveY, zFront], [x, ridgeY, zRidge], 0.055, 0.05, 5, true);
    addCylinder(set, trimKey, [x, eaveY, zBack], [x, ridgeY, zRidge], 0.055, 0.05, 5, true);
  }
}

/** Append a transformed copy of some local geometry into a set. */
export function appendTransformed(
  target: GeometrySet,
  source: GeometrySet,
  yawDegrees: number,
  tx: number,
  ty: number,
  tz: number,
): void {
  const rad = (yawDegrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  for (const key of Object.keys(source) as SliceMaterialKey[]) {
    const data = source[key];
    if (!data || data.indices.length === 0) continue;
    const out = getBuffers(target, key);
    const base = out.positions.length / 3;
    for (let i = 0; i < data.positions.length; i += 3) {
      const x = data.positions[i]!;
      const y = data.positions[i + 1]!;
      const z = data.positions[i + 2]!;
      out.positions.push(x * cos + z * sin + tx, y + ty, -x * sin + z * cos + tz);
      const nx = data.normals[i]!;
      const nz = data.normals[i + 2]!;
      out.normals.push(nx * cos + nz * sin, data.normals[i + 1]!, -nx * sin + nz * cos);
    }
    out.uvs.push(...data.uvs);
    for (const index of data.indices) out.indices.push(base + index);
  }
}

/** Triangle count of a geometry set. */
export function triangleCount(set: GeometrySet): number {
  let total = 0;
  for (const key of Object.keys(set) as SliceMaterialKey[]) {
    total += (set[key]?.indices.length ?? 0) / 3;
  }
  return total;
}
