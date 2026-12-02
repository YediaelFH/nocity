import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const roofGarden: DecorationModule = {
  id: 'roof-garden',
  fits: ['roof'],
  weight: 2,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const width = Math.min(1.45, p.across * 0.95);
    const depth = Math.min(0.85, p.out * 0.95, width);
    const left = (p.across - width) / 2;
    const back = (p.out - depth) / 2;
    const height = Math.min(0.6, p.height, depth);
    const boxes = [
      p.box(left, 0, back, width, height * 0.3, depth, 'wood'),
      p.box(left + width * 0.04, height * 0.3, back + depth * 0.06, width * 0.92, height * 0.05, depth * 0.88, 'soil'),
    ];
    // Two rows of herbs with a narrow strip of exposed soil between them.
    for (const z of [0.13, 0.57]) {
      for (const x of [0.09, 0.39, 0.69]) {
        const foliage = height * (0.24 + 0.41 * rng());
        boxes.push(
          p.box(left + width * x, height * 0.35, back + depth * z, width * 0.22, foliage, depth * 0.3, 'plant'),
        );
      }
    }
    return boxes;
  },
};

export default roofGarden;
