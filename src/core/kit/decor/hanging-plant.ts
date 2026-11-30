import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const hangingPlant: DecorationModule = {
  id: 'hanging-plant',
  fits: ['roof', 'balcony', 'facade'],
  weight: 2,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const height = Math.min(0.92, p.height * 0.94, p.across * 2);
    const width = Math.min(height * 0.52, p.across * 0.8);
    const reach = Math.min(width * 1.2, p.out);
    const center = p.across / 2;
    const beam = width * 0.13;
    const bracketBase = slot.kind === 'roof' ? 0 : height * 0.7;
    const vineX = center + width * (rng() < 0.5 ? -0.4 : 0.16);
    return [
      p.box(center - beam / 2, bracketBase, 0, beam, height - bracketBase, reach * 0.14, 'wood'),
      p.box(center - beam / 2, height - beam, reach * 0.14, beam, beam, reach * 0.54, 'wood'),
      p.box(center - beam * 0.25, height * 0.48, reach * 0.59, beam * 0.5, height * 0.52 - beam, reach * 0.06, 'metal'),
      p.box(center - width * 0.44, height * 0.25, reach * 0.27, width * 0.88, height * 0.18, reach * 0.56, 'wood'),
      p.box(center - width / 2, height * 0.43, reach * 0.24, width, height * 0.12, reach * 0.76, 'plant'),
      p.box(vineX, height * 0.1, reach * 0.83, width * 0.24, height * 0.33, reach * 0.15, 'plant'),
    ];
  },
};

export default hangingPlant;
