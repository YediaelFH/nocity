import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const wallLamp: DecorationModule = {
  id: 'wall-lamp',
  fits: ['facade'],
  weight: 2,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const width = Math.min(0.24, p.across * 0.72, p.height * 0.52);
    const depth = Math.min(0.27, p.out, width * 1.35);
    const left = (p.across - width) * (0.2 + 0.6 * rng());
    const bottom = (p.height - width * 1.6) * 0.65;
    const capY = bottom + width;
    return [
      p.box(left + width * 0.3, capY, 0, width * 0.4, width * 0.6, depth * 0.18, 'metal'),
      p.box(left + width * 0.41, capY + width * 0.18, depth * 0.18, width * 0.18, width * 0.14, depth * 0.56, 'metal'),
      p.box(left, capY, depth * 0.36, width, width * 0.18, depth * 0.64, 'metal'),
      p.box(left + width * 0.12, bottom + width * 0.14, depth * 0.42, width * 0.76, width * 0.86, depth * 0.52, 'lamp'),
      p.box(left + width * 0.06, bottom, depth * 0.39, width * 0.88, width * 0.14, depth * 0.58, 'metal'),
    ];
  },
};

export default wallLamp;
