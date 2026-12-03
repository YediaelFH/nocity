import { describe, expect, it } from 'vitest';
import { publicRoomDetailBoxes } from './cityBlockout';
import { compositionForArea } from './reservedSites';
import type { AreaAddress, Site } from './reservedSites';

const AREAS: AreaAddress[] = [
  [0, 0],
  [1, 0],
];
const EPSILON = 1e-6;

function outside(box: { x: number; z: number; w: number; d: number }, site: Site): boolean {
  const { x0, z0, x1, z1 } = site.envelope.footprint;
  return (
    box.x - box.w / 2 < x0 - EPSILON ||
    box.x + box.w / 2 > x1 + EPSILON ||
    box.z - box.d / 2 < z0 - EPSILON ||
    box.z + box.d / 2 > z1 + EPSILON
  );
}

describe('public room detail bounds', () => {
  it('clamps every detail and water box inside its own site footprint', () => {
    const failures: string[] = [];
    let details = 0;
    for (const area of AREAS) {
      const composition = compositionForArea(area);
      for (const room of composition.publicRooms) {
        for (const key of room.siteKeys) {
          const site = composition.sites.find((candidate) => candidate.key === key);
          if (!site) throw new Error(`missing site ${key}`);
          const { boxes, water } = publicRoomDetailBoxes(site, room);
          for (const [kind, list] of [
            ['detail', boxes],
            ['water', water],
          ] as const) {
            for (const box of list) {
              details += 1;
              if (outside(box, site)) {
                failures.push(
                  `${kind} ${room.id} ${key} (${box.x},${box.z},${box.w},${box.d}) outside ` +
                    `(${site.envelope.footprint.x0},${site.envelope.footprint.z0},` +
                    `${site.envelope.footprint.x1},${site.envelope.footprint.z1})`,
                );
              }
            }
          }
        }
      }
    }
    expect(details).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  });

  it('keeps the fountain and its four corner planters inside the feature site', () => {
    const composition = compositionForArea([0, 0]);
    const room = composition.publicRooms.find((candidate) => candidate.id === 'fountain-plaza');
    if (!room) throw new Error('fountain plaza room is missing');
    const site = composition.sites.find((candidate) => candidate.key === room.featureSiteKey);
    if (!site) throw new Error('fountain feature site is missing');
    const { boxes, water } = publicRoomDetailBoxes(site, room);
    expect(water.length).toBeGreaterThan(0);
    const planters = boxes.filter((b) => b.material === 'wood' && Math.abs(b.w - 0.44) < 0.01);
    expect(planters).toHaveLength(4);
    for (const box of [...boxes, ...water]) {
      expect(outside(box, site)).toBe(false);
    }
  });
});
