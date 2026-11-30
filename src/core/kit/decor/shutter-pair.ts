import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const shutterPair: DecorationModule = {
  id: 'shutter-pair',
  fits: ['facade'],
  weight: 2,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const height = Math.min(0.85, p.height * 0.86);
    const width = Math.min(height * 0.38, p.across * 0.23);
    const gap = Math.min(p.across - 2 * width, height * (0.52 + 0.22 * rng()));
    const left = (p.across - 2 * width - gap) / 2;
    const bottom = (p.height - height) / 2;
    const depth = Math.min(0.07, p.out);
    const boxes = [];
    for (const x of [left, left + width + gap]) {
      boxes.push(p.box(x, bottom, 0, width, height, depth * 0.7, 'shutter'));
      for (const band of [0.18, 0.72]) {
        boxes.push(p.box(x, bottom + band * height, depth * 0.7, width * 0.86, height * 0.09, depth * 0.3, 'wood'));
      }
    }
    return boxes;
  },
};

export default shutterPair;
