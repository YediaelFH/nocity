import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const flowerBox: DecorationModule = {
  id: 'flower-box',
  fits: ['ledge', 'balcony'],
  weight: 2,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const width = Math.min(0.95, p.across * 0.92);
    const left = (p.across - width) / 2;
    const depth = Math.min(0.28, p.out, width * 0.5);
    const height = Math.min(0.38, p.height, width * 0.65);
    const boxes = [
      p.box(left, 0, 0, width, height * 0.4, depth, 'wood'),
      p.box(left + width * 0.04, height * 0.4, depth * 0.06, width * 0.92, height * 0.06, depth * 0.88, 'soil'),
    ];
    // Uneven mounds with little clusters of accent-colored petals.
    for (const center of [0.26, 0.72]) {
      const foliage = height * (0.25 + 0.17 * rng());
      boxes.push(
        p.box(left + width * (center - 0.2), height * 0.46, depth * 0.1, width * 0.4, foliage, depth * 0.8, 'plant'),
        p.box(
          left + width * (center - 0.08),
          height * 0.46 + foliage,
          depth * 0.38,
          width * 0.16,
          height * 0.12,
          depth * 0.42,
          'fabric',
        ),
      );
    }
    return boxes;
  },
};

export default flowerBox;
