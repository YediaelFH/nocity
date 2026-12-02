import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const workDesk: DecorationModule = {
  id: 'work-desk',
  fits: ['roof'],
  weight: 1,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const width = Math.min(1.15, p.across * 0.92, p.out * 1.8, p.height * 1.25);
    const depth = width * 0.55;
    const left = (p.across - width) / 2;
    const back = (p.out - depth) / 2;
    const top = width * 0.48;
    const lampX = left + width * (rng() < 0.5 ? 0.15 : 0.85);
    return [
      p.box(left + width * 0.06, 0, back + depth * 0.08, width * 0.08, width * 0.42, depth * 0.84, 'metal'),
      p.box(left + width * 0.86, 0, back + depth * 0.08, width * 0.08, width * 0.42, depth * 0.84, 'metal'),
      p.box(left, width * 0.42, back, width, width * 0.06, depth, 'wood'),
      // Open laptop, with the screen facing the front edge of the desk.
      p.box(left + width * 0.31, top, back + depth * 0.26, width * 0.38, width * 0.025, depth * 0.48, 'metal'),
      p.box(
        left + width * 0.31,
        top + width * 0.025,
        back + depth * 0.26,
        width * 0.38,
        width * 0.22,
        depth * 0.055,
        'roof',
      ),
      p.box(
        left + width * 0.335,
        top + width * 0.05,
        back + depth * 0.315,
        width * 0.33,
        width * 0.17,
        depth * 0.015,
        'glass',
      ),
      p.box(lampX - width * 0.025, top, back + depth * 0.2, width * 0.05, width * 0.23, depth * 0.09, 'metal'),
      p.box(
        lampX - width * 0.08,
        top + width * 0.23,
        back + depth * 0.12,
        width * 0.16,
        width * 0.08,
        depth * 0.25,
        'lamp',
      ),
    ];
  },
};

export default workDesk;
