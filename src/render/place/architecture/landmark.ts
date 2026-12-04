/**
 * Nocity Tower: the opening landmark, rebuilt as an articulated clock tower.
 * A stone base with corner buttresses and an arched entry carries two set-back
 * shafts, a railed gallery, a four-face clock band, a stepped crown and a beacon
 * lantern. It consumes the existing `opening-landmark` volume footprint and
 * never leaves it except for a 0.15 step at the front.
 */

import { box } from '../../../core/kit';
import type { Box, MaterialId } from '../../../core/kit';
import { PLATE } from '../../layout';
import type { AmbientVolume } from '../../reservedSites';
import { LANE_CENTER_Z } from './ambient';

export interface LandmarkMass {
  id: string;
  boxes: Box[];
  palette: number;
  accent: number;
}

const PALETTE = 4; // warm stone
const ACCENT = 2; // amber

function add(out: Box[], x: number, y: number, z: number, w: number, h: number, d: number, material: MaterialId): void {
  out.push(box(x, y, z, Math.max(0.01, w), Math.max(0.01, h), Math.max(0.01, d), material));
}

/** Recessed window centred on a face. `axis` is the outward normal axis. */
function faceWindow(
  out: Box[],
  axis: 'z' | 'x',
  sign: 1 | -1,
  plane: number,
  across: number,
  y: number,
  width: number,
  height: number,
  lit: boolean,
): void {
  const glass: MaterialId = lit ? 'window' : 'glass';
  if (axis === 'z') {
    add(out, across, y, plane - sign * 0.035, width, height, 0.05, glass);
    add(out, across, y - height / 2 - 0.05, plane + sign * 0.04, width + 0.14, 0.09, 0.12, 'stone');
    add(out, across, y + height / 2 + 0.05, plane + sign * 0.03, width + 0.12, 0.09, 0.1, 'trim');
    add(out, across - width / 2 - 0.03, y, plane + sign * 0.01, 0.06, height, 0.09, 'trim');
    add(out, across + width / 2 + 0.03, y, plane + sign * 0.01, 0.06, height, 0.09, 'trim');
    add(out, across, y, plane - sign * 0.01, 0.035, height, 0.06, 'wood');
  } else {
    add(out, plane - sign * 0.035, y, across, 0.05, height, width, glass);
    add(out, plane + sign * 0.04, y - height / 2 - 0.05, across, 0.12, 0.09, width + 0.14, 'stone');
    add(out, plane + sign * 0.03, y + height / 2 + 0.05, across, 0.1, 0.09, width + 0.12, 'trim');
    add(out, plane + sign * 0.01, y, across - width / 2 - 0.03, 0.09, height, 0.06, 'trim');
    add(out, plane + sign * 0.01, y, across + width / 2 + 0.03, 0.09, height, 0.06, 'trim');
    add(out, plane - sign * 0.01, y, across, 0.06, height, 0.035, 'wood');
  }
}

/** A clock face centred on one side of the shaft. */
function clockFace(out: Box[], axis: 'z' | 'x', sign: 1 | -1, plane: number, y: number): void {
  if (axis === 'z') {
    add(out, 0, y, plane + sign * 0.04, 0.84, 0.84, 0.08, 'trim');
    add(out, 0, y, plane + sign * 0.09, 0.64, 0.64, 0.05, 'lamp');
    add(out, 0, y, plane + sign * 0.12, 0.045, 0.26, 0.03, 'sign');
    add(out, 0.08, y + 0.1, plane + sign * 0.12, 0.18, 0.035, 0.03, 'sign');
    for (let i = 0; i < 4; i++) {
      add(out, 0, y + 0.27, plane + sign * 0.11, 0.05, 0.05, 0.02, 'trim');
      add(out, 0, y - 0.27 + i * 0.18, plane + sign * 0.11, 0.05, 0.04, 0.02, 'trim');
    }
  } else {
    add(out, plane + sign * 0.04, y, 0, 0.08, 0.84, 0.84, 'trim');
    add(out, plane + sign * 0.09, y, 0, 0.05, 0.64, 0.64, 'lamp');
    add(out, plane + sign * 0.12, y, 0, 0.03, 0.26, 0.045, 'sign');
    add(out, plane + sign * 0.12, y + 0.1, 0.08, 0.03, 0.035, 0.18, 'sign');
    for (let i = 0; i < 4; i++) {
      add(out, plane + sign * 0.11, y + 0.27, 0, 0.02, 0.05, 0.05, 'trim');
      add(out, plane + sign * 0.11, y - 0.27 + i * 0.18, 0, 0.02, 0.04, 0.05, 'trim');
    }
  }
}

/** Rotate local boxes about +y to the lane-facing pose and translate to world. */
function pose(boxes: readonly Box[], facing: 0 | 1 | 2 | 3, tx: number, tz: number): Box[] {
  return boxes.map((b) => {
    switch (facing) {
      case 2:
        return { ...b, x: b.x + tx, z: b.z + tz };
      case 1:
        return { ...b, x: b.z + tx, z: -b.x + tz, w: b.d, d: b.w };
      case 0:
        return { ...b, x: -b.x + tx, z: -b.z + tz };
      default:
        return { ...b, x: -b.z + tx, z: b.x + tz, w: b.d, d: b.w };
    }
  });
}

/** Build the opening landmark from its reserved volume. */
export function buildLandmark(volume: AmbientVolume): LandmarkMass {
  const { x0, z0, x1, z1 } = volume.footprint;
  const width = x1 - x0;
  const depth = z1 - z0;
  const tx = (x0 + x1) / 2;
  const tz = (z0 + z1) / 2;
  const facing: 0 | 1 | 2 | 3 = tz < LANE_CENTER_Z ? 2 : 0;
  const out: Box[] = [];

  // Keep x flush inside the 2.2 footprint; the base body is 2.0 wide.
  const W = width; // 2.2
  const D = depth; // 3.2
  const shaftW = 1.5;
  const shaftD = 2.0;
  const shaft2W = 1.1;
  const shaft2D = 1.5;

  // -------------------------------------------------------------------------
  // Base: plinth, body, corner buttresses, arched entry.
  // -------------------------------------------------------------------------
  add(out, 0, 0.1, 0, W - 0.02, 0.2, D - 0.02, 'stone');
  add(out, 0, 0.22, 0, W - 0.1, 0.08, D - 0.1, 'trim');
  add(out, 0, 0.3 + 1.3, 0, W - 0.2, 2.6, D - 0.2, 'wall');
  add(out, 0, 2.94, 0, W - 0.12, 0.14, D - 0.12, 'trim');

  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      add(out, sx * 0.94, 0.3 + 1.45, sz * 1.45, 0.26, 2.9, 0.26, 'stone');
      add(out, sx * 0.94, 0.34, sz * 1.45, 0.3, 0.2, 0.3, 'stone');
      add(out, sx * 0.94, 3.18, sz * 1.45, 0.3, 0.12, 0.3, 'trim');
      add(out, sx * 0.94, 1.8, sz * 1.45, 0.28, 0.07, 0.28, 'trim');
    }
  }

  // Arched entry on the south face (+z).
  const entryZ = D / 2 - 0.1;
  add(out, 0, 1.1, entryZ - 0.07, 0.8, 1.95, 0.06, 'door');
  add(out, 0, 1.45, entryZ - 0.02, 0.62, 1.1, 0.05, 'window');
  add(out, 0, 2.1, entryZ + 0.02, 0.72, 0.14, 0.1, 'trim');
  for (const sx of [-1, 1] as const) {
    add(out, sx * 0.49, 1.35, entryZ + 0.03, 0.18, 2.3, 0.14, 'stone');
    add(out, sx * 0.52, 1.85, entryZ + 0.08, 0.11, 0.16, 0.09, 'lamp');
  }
  for (let i = 0; i < 5; i++) {
    add(out, 0, 2.36 + i * 0.1, entryZ + 0.02, 0.88 - i * 0.14, 0.1, 0.13, i % 2 === 0 ? 'stone' : 'trim');
  }
  add(out, 0, 2.86, entryZ + 0.05, 0.92, 0.11, 0.14, 'trim');
  add(out, 0, 2.74, entryZ + 0.1, 0.56, 0.16, 0.06, 'sign');

  // Entry steps project no further than the 0.15 front allowance.
  add(out, 0, 0.06, D / 2 + 0.02, 1.1, 0.12, 0.2, 'stone');
  add(out, 0, 0.12, D / 2 + 0.08, 0.94, 0.1, 0.12, 'stone');

  // Base side/back windows, two per face.
  for (const sz of [-1, 1] as const) {
    for (const ax of [-1, 1] as const) {
      const zz = ax * 0.72;
      faceWindow(out, 'z', sz, D / 2 - 0.1, zz, 1.55, 0.46, 1.45, ax === sz);
    }
  }
  for (const sx of [-1, 1] as const) {
    for (const az of [-1, 1] as const) {
      faceWindow(out, 'x', sx, W / 2 - 0.1, az * 0.72, 1.55, 0.46, 1.45, az === sx);
    }
  }

  // -------------------------------------------------------------------------
  // Shaft one: windows on four faces, clock band and vertical neon.
  // -------------------------------------------------------------------------
  const shaftBase = 3.06;
  const shaftTop = 6.7;
  const shaftH = shaftTop - shaftBase;
  add(out, 0, shaftBase + shaftH / 2, 0, shaftW, shaftH, shaftD, 'wall');
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      add(out, sx * (shaftW / 2 - 0.04), shaftBase + shaftH / 2, sz * (shaftD / 2 - 0.04), 0.12, shaftH, 0.12, 'trim');
    }
  }
  for (const level of [4.2, 5.4]) {
    for (const side of [-1, 1] as const) {
      add(out, 0, level, side * (shaftD / 2 + 0.04), shaftW + 0.06, 0.09, 0.12, 'trim');
      add(out, side * (shaftW / 2 + 0.04), level, 0, 0.12, 0.09, shaftD + 0.06, 'trim');
    }
  }

  // Windows on all four faces, two floors, two per face.
  for (const side of [-1, 1] as const) {
    for (const across of [-0.34, 0.34] as const) {
      faceWindow(out, 'z', side, shaftD / 2, across, 3.68, 0.4, 0.86, across > 0);
      faceWindow(out, 'z', side, shaftD / 2, across, 4.88, 0.4, 0.86, across < 0);
    }
    for (const across of [-0.44, 0.44] as const) {
      faceWindow(out, 'x', side, shaftW / 2, across, 3.68, 0.4, 0.86, across < 0);
      faceWindow(out, 'x', side, shaftW / 2, across, 4.88, 0.4, 0.86, across > 0);
    }
  }

  // Clock band on all four faces at the top of shaft one.
  const clockY = 6.08;
  clockFace(out, 'z', 1, shaftD / 2, clockY);
  clockFace(out, 'z', -1, shaftD / 2, clockY);
  clockFace(out, 'x', 1, shaftW / 2, clockY);
  clockFace(out, 'x', -1, shaftW / 2, clockY);
  // A thin lit band joins the four clocks.
  for (const side of [-1, 1] as const) {
    add(out, 0, 6.58, side * (shaftD / 2 + 0.03), shaftW - 0.1, 0.06, 0.08, 'neon');
    add(out, side * (shaftW / 2 + 0.03), 6.58, 0, 0.08, 0.06, shaftD - 0.1, 'neon');
  }
  // Vertical neon accents at the shaft's corners.
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      for (let i = 0; i < 5; i++) {
        add(out, sx * (shaftW / 2 - 0.02), 3.4 + i * 0.46, sz * (shaftD / 2 + 0.02), 0.05, 0.26, 0.05, 'neon');
      }
    }
  }

  // -------------------------------------------------------------------------
  // Gallery with railing.
  // -------------------------------------------------------------------------
  const galleryY = shaftTop;
  add(out, 0, galleryY + 0.1, 0, 1.96, 0.2, 2.46, 'stone');
  add(out, 0, galleryY + 0.22, 0, 1.86, 0.06, 2.36, 'trim');
  const railY = galleryY + 0.66;
  const railTop = galleryY + 0.92;
  for (const side of [-1, 1] as const) {
    add(out, 0, railTop, side * 1.16, 1.86, 0.05, 0.05, 'metal');
    add(out, 0, railY, side * 1.16, 1.86, 0.04, 0.04, 'metal');
    add(out, side * 0.88, railTop, 0, 0.05, 0.05, 2.32, 'metal');
    add(out, side * 0.88, railY, 0, 0.04, 0.04, 2.32, 'metal');
  }
  const balusters = 38;
  for (let i = 0; i < balusters; i++) {
    const t = (i + 0.5) / balusters;
    const along = -1.0 + t * 2.0;
    for (const side of [-1, 1] as const) {
      add(out, along, galleryY + 0.58, side * 1.16, 0.025, 0.3, 0.025, 'metal');
      add(out, side * 0.88, galleryY + 0.58, along, 0.025, 0.3, 0.025, 'metal');
    }
  }
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      add(out, sx * 0.96, galleryY + 0.55, sz * 1.12, 0.06, 0.76, 0.06, 'metal');
      add(out, sx * 0.96, galleryY + 1.0, sz * 1.12, 0.14, 0.1, 0.14, 'trim');
    }
  }
  // Brackets under the gallery.
  for (const side of [-1, 1] as const) {
    for (const along of [-0.65, 0, 0.65] as const) {
      add(out, along, galleryY - 0.08, side * 1.06, 0.08, 0.24, 0.22, 'stone');
    }
  }

  // -------------------------------------------------------------------------
  // Shaft two and its stepped crown.
  // -------------------------------------------------------------------------
  const shaft2Base = galleryY + 0.26;
  const shaft2Top = 9.55;
  const shaft2H = shaft2Top - shaft2Base;
  add(out, 0, shaft2Base + shaft2H / 2, 0, shaft2W, shaft2H, shaft2D, 'wall');
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      add(
        out,
        sx * (shaft2W / 2 - 0.02),
        shaft2Base + shaft2H / 2,
        sz * (shaft2D / 2 - 0.02),
        0.09,
        shaft2H,
        0.09,
        'trim',
      );
    }
  }
  for (const side of [-1, 1] as const) {
    for (const across of [-0.26, 0.26] as const) {
      faceWindow(out, 'z', side, shaft2D / 2, across, 7.72, 0.3, 0.72, across > 0);
      faceWindow(out, 'z', side, shaft2D / 2, across, 8.72, 0.3, 0.72, across < 0);
    }
    for (const across of [-0.32, 0.32] as const) {
      faceWindow(out, 'x', side, shaft2W / 2, across, 7.72, 0.3, 0.72, across < 0);
      faceWindow(out, 'x', side, shaft2W / 2, across, 8.72, 0.3, 0.72, across > 0);
    }
  }
  for (const level of [7.3, 8.3, 9.3]) {
    for (const side of [-1, 1] as const) {
      add(out, 0, level, side * (shaft2D / 2 + 0.03), shaft2W + 0.05, 0.08, 0.1, 'trim');
      add(out, side * (shaft2W / 2 + 0.03), level, 0, 0.1, 0.08, shaft2D + 0.05, 'trim');
    }
  }
  // Cornice under the crown.
  add(out, 0, 9.63, 0, 1.44, 0.12, 1.84, 'trim');
  add(out, 0, 9.73, 0, 1.3, 0.09, 1.7, 'stone');
  for (let i = 0; i < 10; i++) {
    const x = -0.62 + i * 0.138;
    add(out, x, 9.55, 0.93, 0.07, 0.09, 0.1, 'trim');
  }

  // Crown tiers, each stepping inward.
  const crownTiers: readonly { w: number; d: number; y: number; h: number }[] = [
    { w: 0.96, d: 1.26, y: 9.96, h: 0.42 },
    { w: 0.78, d: 1.06, y: 10.39, h: 0.4 },
    { w: 0.6, d: 0.86, y: 10.8, h: 0.38 },
  ];
  for (const tier of crownTiers) {
    add(out, 0, tier.y, 0, tier.w, tier.h, tier.d, 'wall');
    add(out, 0, tier.y + tier.h / 2 + 0.03, 0, tier.w + 0.08, 0.06, tier.d + 0.08, 'trim');
    // Louvered openings on four faces.
    for (const side of [-1, 1] as const) {
      add(out, 0, tier.y, side * (tier.d / 2 + 0.02), tier.w * 0.5, tier.h * 0.45, 0.05, 'glass');
      add(out, side * (tier.w / 2 + 0.02), tier.y, 0, 0.05, tier.h * 0.45, tier.d * 0.5, 'glass');
    }
  }
  // Corner pinnacles around the crown.
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      add(out, sx * 0.44, 11.22, sz * 0.6, 0.12, 0.7, 0.12, 'stone');
      add(out, sx * 0.44, 11.62, sz * 0.6, 0.16, 0.08, 0.16, 'trim');
      add(out, sx * 0.44, 11.74, sz * 0.6, 0.08, 0.24, 0.08, 'metal');
    }
  }

  // Spire: stepped tiers narrowing to the beacon.
  let spireW = 0.56;
  let spireD = 0.78;
  let spireY = 10.99;
  for (let i = 0; i < 5; i++) {
    const h = 0.24;
    add(out, 0, spireY + h / 2, 0, spireW, h, spireD, 'roof');
    add(out, 0, spireY + h + 0.02, 0, spireW + 0.05, 0.05, spireD + 0.05, 'trim');
    spireY += h;
    spireW *= 0.82;
    spireD *= 0.82;
  }
  add(out, 0, spireY + 0.08, 0, 0.34, 0.16, 0.34, 'stone');
  // Beacon lantern: the topmost element is the beacon itself.
  add(out, 0, spireY + 0.34, 0, 0.4, 0.32, 0.4, 'lamp');
  add(out, 0, spireY + 0.52, 0, 0.46, 0.05, 0.46, 'trim');
  add(out, 0, spireY + 0.68, 0, 0.3, 0.28, 0.3, 'beacon');

  return {
    id: volume.id,
    boxes: pose(out, facing, tx, tz).map((b) => ({ ...b, y: b.y + PLATE })),
    palette: PALETTE,
    accent: ACCENT,
  };
}
