/**
 * Production roof kit: true sloped planes, overhangs, fascia, gutters, and
 * chimneys for every integration roof style (`gable | hip | mansard | flat |
 * terrace | sawtooth`).
 *
 * Pure geometry only: no engine objects and no material mutation. All local `y`
 * values are shifted by `ctx.groundY` before emission.
 */

import type { BuildingSpec, DerivedBuilding, KitBuilder, KitContext, UV, Vec3 } from './contract';
import { deriveBuilding } from './contract';

const UV_LR: readonly [UV, UV, UV, UV] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const TILE = 1.4;

type Plane = readonly [Vec3, Vec3, Vec3, Vec3];

function slopedPlane(b: KitBuilder, quad: Plane, run: number, rise: number, width: number, expected: Vec3): void {
  const slope = Math.hypot(run, rise);
  const u = width / TILE;
  const v = slope / TILE;
  b.quadUv(
    'roof',
    quad[0],
    quad[1],
    quad[2],
    quad[3],
    [
      [0, 0],
      [u, 0],
      [u, v],
      [0, v],
    ],
    expected,
  );
}

function fascia(b: KitBuilder, x0: number, x1: number, y: number, z: number): void {
  b.box('paintedWood', [(x0 + x1) / 2, y, z], [Math.max(0.2, x1 - x0), 0.18, 0.1]);
}

function gutter(b: KitBuilder, x0: number, x1: number, y: number, z: number): void {
  b.tube(
    'metal',
    [
      [x0, y, z],
      [x1, y, z],
    ],
    [0.075, 0.075],
    8,
  );
}

function downpipe(b: KitBuilder, x: number, z: number, yTop: number, yBottom: number): void {
  b.tube(
    'metal',
    [
      [x, yTop, z],
      [x, yTop - 0.14, z + 0.05],
      [x, yBottom, z + 0.05],
    ],
    [0.05, 0.05, 0.045],
    7,
  );
  for (const y of [yBottom + 1.2, (yTop + yBottom) / 2]) {
    b.box('metal', [x, y, z + 0.05], [0.09, 0.07, 0.09]);
  }
}

function ridgeCap(b: KitBuilder, x0: number, x1: number, y: number, z: number): void {
  b.tube(
    'roof',
    [
      [x0, y, z],
      [x1, y, z],
    ],
    [0.1, 0.1],
    8,
  );
}

/** Stone stack, cap and pots; keeps the top within the envelope's 1.2 m reserve. */
function chimney(b: KitBuilder, d: DerivedBuilding, g: number, x: number, z: number, ridgeY: number): void {
  const top = ridgeY + 0.7;
  const bottom = Math.max(g + d.eave - 0.2, ridgeY - 0.8);
  b.box('stone', [x, (bottom + top) / 2, z], [0.66, top - bottom, 0.66]);
  b.box('paintedWood', [x, top + 0.05, z], [0.8, 0.12, 0.8]);
  for (const sx of [-1, 1]) {
    b.cylinder('metal', x + sx * 0.15, z, top + 0.1, top + 0.34, 0.11, 0.09, 8);
  }
}

function gableFrame(d: DerivedBuilding, g: number) {
  const halfWidth = d.footprint.width / 2;
  const depth = d.footprint.depth;
  const { overhangX, overhangZ } = d.roofParams;
  const x0 = -halfWidth - overhangX;
  const x1 = halfWidth + overhangX;
  const zF = overhangZ;
  const zB = -depth - overhangZ;
  const midZ = (zF + zB) / 2;
  const eaveY = g + d.eave;
  const ridgeY = g + d.ridge;
  return { halfWidth, depth, x0, x1, zF, zB, midZ, eaveY, ridgeY };
}

/** Gable ends: the plaster wall between the two planes. */
function gableEnds(b: KitBuilder, f: ReturnType<typeof gableFrame>): void {
  const rise = f.ridgeY - f.eaveY;
  const roofY = (z: number): number =>
    z >= f.midZ ? f.eaveY + ((f.zF - z) / (f.zF - f.midZ)) * rise : f.eaveY + ((z - f.zB) / (f.midZ - f.zB)) * rise;
  for (const sx of [-1, 1] as const) {
    const x = sx * f.halfWidth;
    const outward: Vec3 = [sx, 0, 0];
    const baseFront: Vec3 = [x, f.eaveY, 0];
    const front: Vec3 = [x, roofY(0), 0];
    const ridge: Vec3 = [x, f.ridgeY, f.midZ];
    const back: Vec3 = [x, roofY(-f.depth), -f.depth];
    const baseBack: Vec3 = [x, f.eaveY, -f.depth];
    b.flat('plaster', baseFront, front, ridge, outward);
    b.flat('plaster', baseFront, ridge, back, outward);
    b.flat('plaster', baseFront, back, baseBack, outward);
  }
}

export function buildRoof(spec: BuildingSpec, ctx: KitContext): void {
  const d = deriveBuilding(spec);
  const b = ctx.builder;
  const g = ctx.groundY;
  const f = gableFrame(d, g);
  const { x0, x1, zF, zB, midZ, eaveY, ridgeY } = f;
  const rise = ridgeY - eaveY;
  const width = x1 - x0;
  const style = d.roofParams.style;
  const pitched = style !== 'flat' && style !== 'terrace';

  switch (style) {
    case 'gable': {
      const run = zF - midZ;
      slopedPlane(
        b,
        [
          [x0, eaveY, zF],
          [x1, eaveY, zF],
          [x1, ridgeY, midZ],
          [x0, ridgeY, midZ],
        ],
        run,
        rise,
        width,
        [0, 1, 1],
      );
      slopedPlane(
        b,
        [
          [x1, eaveY, zB],
          [x0, eaveY, zB],
          [x0, ridgeY, midZ],
          [x1, ridgeY, midZ],
        ],
        run,
        rise,
        width,
        [0, 1, -1],
      );
      b.quadUv(
        'paintedWood',
        [x1, eaveY - 0.12, zF],
        [x0, eaveY - 0.12, zF],
        [x0, ridgeY - 0.12, midZ],
        [x1, ridgeY - 0.12, midZ],
        UV_LR,
        [0, -1, 0],
      );
      b.quadUv(
        'paintedWood',
        [x0, eaveY - 0.12, zB],
        [x1, eaveY - 0.12, zB],
        [x1, ridgeY - 0.12, midZ],
        [x0, ridgeY - 0.12, midZ],
        UV_LR,
        [0, -1, 0],
      );
      gableEnds(b, f);
      ridgeCap(b, x0, x1, ridgeY + 0.02, midZ);
      for (const x of [x0, x1]) {
        b.tube(
          'paintedWood',
          [
            [x, eaveY, zF],
            [x, ridgeY, midZ],
          ],
          [0.05, 0.045],
          5,
        );
        b.tube(
          'paintedWood',
          [
            [x, eaveY, zB],
            [x, ridgeY, midZ],
          ],
          [0.05, 0.045],
          5,
        );
      }
      break;
    }

    case 'hip': {
      const run = zF - midZ;
      const hipRun = Math.min(f.halfWidth * 0.7, d.footprint.depth * 0.5);
      const rx0 = -f.halfWidth + hipRun;
      const rx1 = f.halfWidth - hipRun;
      slopedPlane(
        b,
        [
          [x0, eaveY, zF],
          [x1, eaveY, zF],
          [rx1, ridgeY, midZ],
          [rx0, ridgeY, midZ],
        ],
        run,
        rise,
        width,
        [0, 1, 1],
      );
      slopedPlane(
        b,
        [
          [x1, eaveY, zB],
          [x0, eaveY, zB],
          [rx0, ridgeY, midZ],
          [rx1, ridgeY, midZ],
        ],
        run,
        rise,
        width,
        [0, 1, -1],
      );
      b.flat('roof', [x0, eaveY, zF], [rx0, ridgeY, midZ], [x0, eaveY, zB], [-1, 0, 0]);
      b.flat('roof', [x1, eaveY, zB], [rx1, ridgeY, midZ], [x1, eaveY, zF], [1, 0, 0]);
      b.quadUv(
        'paintedWood',
        [x1, eaveY - 0.12, zF],
        [x0, eaveY - 0.12, zF],
        [rx0, ridgeY - 0.12, midZ],
        [rx1, ridgeY - 0.12, midZ],
        UV_LR,
        [0, -1, 0],
      );
      b.quadUv(
        'paintedWood',
        [x0, eaveY - 0.12, zB],
        [x1, eaveY - 0.12, zB],
        [rx1, ridgeY - 0.12, midZ],
        [rx0, ridgeY - 0.12, midZ],
        UV_LR,
        [0, -1, 0],
      );
      ridgeCap(b, rx0, rx1, ridgeY + 0.02, midZ);
      for (const [hx, hz] of [
        [x0, zF],
        [x1, zF],
        [x0, zB],
        [x1, zB],
      ] as const) {
        const near = hx < 0 ? rx0 : rx1;
        b.tube(
          'paintedWood',
          [
            [hx, eaveY, hz],
            [near, ridgeY, midZ],
          ],
          [0.05, 0.045],
          5,
        );
      }
      break;
    }

    case 'mansard': {
      const lowerRun = Math.min(1.1, (zF - midZ) * 0.55);
      const zBreak = zF - lowerRun;
      const yBreak = eaveY + rise * 0.62;
      slopedPlane(
        b,
        [
          [x0, eaveY, zF],
          [x1, eaveY, zF],
          [x1, yBreak, zBreak],
          [x0, yBreak, zBreak],
        ],
        lowerRun,
        yBreak - eaveY,
        width,
        [0, 1, 1],
      );
      slopedPlane(
        b,
        [
          [x0, yBreak, zBreak],
          [x1, yBreak, zBreak],
          [x1, ridgeY, midZ],
          [x0, ridgeY, midZ],
        ],
        zBreak - midZ,
        ridgeY - yBreak,
        width,
        [0, 1, 1],
      );
      const zBreakBack = zB + lowerRun;
      slopedPlane(
        b,
        [
          [x1, eaveY, zB],
          [x0, eaveY, zB],
          [x0, yBreak, zBreakBack],
          [x1, yBreak, zBreakBack],
        ],
        lowerRun,
        yBreak - eaveY,
        width,
        [0, 1, -1],
      );
      slopedPlane(
        b,
        [
          [x1, yBreak, zBreakBack],
          [x0, yBreak, zBreakBack],
          [x0, ridgeY, midZ],
          [x1, ridgeY, midZ],
        ],
        zBreakBack - midZ,
        ridgeY - yBreak,
        width,
        [0, 1, 1],
      );
      const profileY = (z: number): number => {
        if (z >= zBreak) return eaveY + ((zF - z) / (zF - zBreak)) * (yBreak - eaveY);
        if (z >= midZ) return yBreak + ((zBreak - z) / (zBreak - midZ)) * (ridgeY - yBreak);
        if (z >= zBreakBack) return ridgeY - ((midZ - z) / (midZ - zBreakBack)) * (ridgeY - yBreak);
        return yBreak - ((zBreakBack - z) / lowerRun) * (yBreak - eaveY);
      };
      for (const sx of [-1, 1] as const) {
        const x = sx * f.halfWidth;
        const outward: Vec3 = [sx, 0, 0];
        const baseFront: Vec3 = [x, eaveY, 0];
        const pts: Vec3[] = [
          [x, profileY(0), 0],
          [x, yBreak, zBreak],
          [x, ridgeY, midZ],
          [x, yBreak, zBreakBack],
          [x, profileY(-f.depth), -f.depth],
          [x, eaveY, -f.depth],
        ];
        for (let i = 0; i < pts.length; i++) {
          const next = pts[(i + 1) % pts.length] ?? baseFront;
          b.flat('plaster', baseFront, pts[i] ?? baseFront, next, outward);
        }
      }
      ridgeCap(b, x0, x1, ridgeY + 0.02, midZ);
      // Gabled dormers with real glazing.
      const count = Math.min(3, d.roofParams.dormers);
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * 1.3;
        const dx = t * f.halfWidth;
        const dz = zF - lowerRun * 0.45;
        const baseY = profileY(dz) - 0.1;
        const topY = Math.min(ridgeY - 0.2, baseY + 0.9);
        b.box('plaster', [dx, (baseY + topY) / 2, dz - 0.3], [0.78, topY - baseY, 0.62]);
        b.quadUv(
          'glass',
          [dx - 0.27, baseY + 0.2, dz + 0.02],
          [dx + 0.27, baseY + 0.2, dz + 0.02],
          [dx + 0.27, topY - 0.18, dz + 0.02],
          [dx - 0.27, topY - 0.18, dz + 0.02],
          UV_LR,
          [0, 0, 1],
        );
        for (const sx of [-1, 1]) {
          b.box('paintedWood', [dx + sx * 0.32, (baseY + topY) / 2, dz + 0.02], [0.06, topY - baseY, 0.05]);
        }
        b.box('paintedWood', [dx, topY - 0.16, dz + 0.02], [0.66, 0.06, 0.05]);
        b.quadUv(
          'roof',
          [dx - 0.48, topY, dz + 0.18],
          [dx, topY + 0.32, dz - 0.05],
          [dx, topY + 0.32, dz - 0.35],
          [dx - 0.48, topY, dz - 0.5],
          UV_LR,
          [0, 1, 0],
        );
        b.quadUv(
          'roof',
          [dx, topY + 0.32, dz - 0.05],
          [dx + 0.48, topY, dz + 0.18],
          [dx + 0.48, topY, dz - 0.5],
          [dx, topY + 0.32, dz - 0.35],
          UV_LR,
          [0, 1, 0],
        );
      }
      break;
    }

    case 'sawtooth': {
      const teeth = Math.max(2, Math.round(f.halfWidth));
      const tooth = width / teeth;
      const run = zF - midZ;
      for (let i = 0; i < teeth; i++) {
        const xa = x0 + i * tooth;
        const xb = xa + tooth;
        slopedPlane(
          b,
          [
            [xa, eaveY, zF],
            [xb, eaveY, zF],
            [xb, eaveY + rise, midZ],
            [xa, eaveY + rise, midZ],
          ],
          run,
          rise,
          tooth,
          [0, 1, 1],
        );
        b.quadUv(
          'glass',
          [xa + 0.06, eaveY + 0.1, midZ + 0.02],
          [xb - 0.06, eaveY + 0.1, midZ + 0.02],
          [xb - 0.06, eaveY + rise * 0.88, midZ + 0.02],
          [xa + 0.06, eaveY + rise * 0.88, midZ + 0.02],
          UV_LR,
          [0, 0, 1],
        );
        b.box('paintedWood', [xa + tooth / 2, eaveY + rise, midZ + 0.02], [tooth - 0.08, 0.08, 0.06]);
      }
      // Flat deck behind the north lights.
      b.quadUv(
        'roof',
        [x0, eaveY + rise, midZ],
        [x1, eaveY + rise, midZ],
        [x1, eaveY + rise, zB],
        [x0, eaveY + rise, zB],
        UV_LR,
        [0, 1, 0],
      );
      for (const sx of [-1, 1] as const) {
        const x = sx * f.halfWidth;
        b.flat('plaster', [x, eaveY, zB], [x, eaveY + rise, zB], [x, eaveY + rise, midZ], [sx, 0, 0]);
        b.flat('plaster', [x, eaveY, zB], [x, eaveY + rise, midZ], [x, eaveY, zF], [sx, 0, 0]);
      }
      fascia(b, x0, x1, eaveY - 0.1, zF + 0.03);
      break;
    }

    case 'flat':
    case 'terrace': {
      const parapet = 0.55;
      b.box(
        'roof',
        [0, eaveY - 0.05, -d.footprint.depth / 2],
        [d.footprint.width + 0.2, 0.16, d.footprint.depth + 0.2],
      );
      const hw = f.halfWidth;
      b.box('plaster', [0, eaveY + parapet / 2, -0.06], [hw * 2, parapet, 0.12]);
      b.box('plaster', [0, eaveY + parapet / 2, -d.footprint.depth + 0.06], [hw * 2, parapet, 0.12]);
      for (const sx of [-1, 1]) {
        b.box(
          'plaster',
          [sx * (hw - 0.06), eaveY + parapet / 2, -d.footprint.depth / 2],
          [0.12, parapet, d.footprint.depth],
        );
      }
      b.box('stone', [0, eaveY + parapet + 0.04, -0.06], [hw * 2 + 0.18, 0.1, 0.24]);
      b.box('stone', [0, eaveY + parapet + 0.04, -d.footprint.depth + 0.06], [hw * 2 + 0.18, 0.1, 0.24]);
      if (d.roofParams.terrace) {
        const railY = eaveY + parapet + 0.1;
        const posts = Math.max(3, Math.round(d.footprint.width / 0.7));
        for (let i = 0; i <= posts; i++) {
          const px = -hw + (i * hw * 2) / posts;
          b.cylinder('metal', px, -0.06, railY, railY + 0.85, 0.016, 0.016, 6);
        }
        b.tube(
          'metal',
          [
            [-hw, railY + 0.86, -0.06],
            [hw, railY + 0.86, -0.06],
          ],
          [0.022, 0.022],
          6,
        );
      }
      fascia(b, x0, x1, eaveY - 0.12, zF + 0.03);
      break;
    }
  }

  // Shared eave furniture.
  const gutterY = style === 'flat' || style === 'terrace' ? eaveY - 0.12 : eaveY - 0.18;
  gutter(b, x0, x1, gutterY, zF + 0.1);
  const brackets = Math.max(2, Math.ceil(width / 1.4));
  for (let i = 0; i <= brackets; i++) {
    const bx = x0 + (i * width) / brackets;
    b.box('metal', [bx, gutterY - 0.07, zF + 0.07], [0.08, 0.08, 0.14]);
  }
  if (style !== 'flat' && style !== 'terrace') {
    // Visible 0.38 m soffit board under the front overhang.
    b.box('paintedWood', [(x0 + x1) / 2, eaveY - 0.2, 0.19], [Math.max(0.2, x1 - x0), 0.05, 0.38]);
  }
  if (style !== 'sawtooth') {
    fascia(b, x0, x1, eaveY - 0.1, zB - 0.03);
  }
  downpipe(b, x0 + 0.22, 0.14, pitched ? eaveY - 0.24 : eaveY - 0.05, g + 0.28);
  if (d.roofParams.chimneyAt !== undefined) {
    const cx = Math.max(-f.halfWidth + 0.5, Math.min(f.halfWidth - 0.5, d.roofParams.chimneyAt * d.footprint.width));
    chimney(b, d, g, cx, midZ, ridgeY);
  }
}
