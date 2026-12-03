/**
 * Shared site frame for the two family assemblers.
 *
 * Coordinates are site space: area-local x and z with absolute y from the
 * ground. The façade plane is inset a small amount behind the site entry line
 * so frontage boxes are visible from outside; the front door's outer face still
 * lands exactly on the entry line.
 *
 * Pure data and math: no PlayCanvas, no DOM, no clock, no unseeded randomness.
 */
import type { SitePlacement } from '../reservedSites';

/** How far the façade plane sits behind the site entry line. */
export const FACE_INSET = 0.04;

/** `outward` is the site-space z direction toward the street. */
export interface SiteFrame {
  entryX: number;
  entryZ: number;
  outward: 1 | -1;
  faceZ: number;
  /** Z plane at `distance` behind the façade plane. */
  insideZ: (distance: number) => number;
  /** Z centre of a body of `depth` whose front sits on the façade plane. */
  bodyZ: (depth: number) => number;
  /** Z of a frontage-plane box of `depth` centred on the façade plane. */
  faceBoxZ: () => number;
}

/** The building sits on the opposite side of the entry line from the street. */
export function siteFrame(site: SitePlacement, faceInset: number = FACE_INSET): SiteFrame {
  const outward: 1 | -1 = site.facing === 'south' ? 1 : -1;
  const faceZ = site.entry.z - outward * faceInset;
  const insideZ = (distance: number): number => faceZ - outward * distance;
  return {
    entryX: site.entry.x,
    entryZ: site.entry.z,
    outward,
    faceZ,
    insideZ,
    bodyZ: (depth: number) => insideZ(depth / 2),
    faceBoxZ: () => faceZ,
  };
}
