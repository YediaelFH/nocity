import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const antenna: DecorationModule = {
  id: 'antenna',
  fits: ['roof'],
  weight: 1,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const width = Math.min(0.92, p.across * 0.92, p.out * 1.6);
    const height = Math.min(p.height * 0.94, width * (1.2 + 0.25 * rng()));
    const depth = width * 0.6;
    const x = p.across / 2;
    const z = p.out / 2;
    const rod = Math.min(width * 0.045, height * 0.07);
    const boxes = [
      p.box(x - width * 0.17, 0, z - depth * 0.25, width * 0.34, height * 0.12, depth * 0.5, 'stone'),
      p.box(x - rod / 2, height * 0.12, z - rod / 2, rod, height * 0.88 - 2 * rod, rod, 'metal'),
      p.box(x - rod / 2, height - 2 * rod, z - depth / 2, rod, rod, depth, 'metal'),
    ];
    // Graduated aerial elements cross the boom at right angles.
    for (let i = 0; i < 4; i++) {
      const span = width * (1 - i * 0.14);
      boxes.push(p.box(x - span / 2, height - rod, z + depth * (i * 0.3 - 0.46), span, rod, rod, 'shutter'));
    }
    return boxes;
  },
};

export default antenna;
