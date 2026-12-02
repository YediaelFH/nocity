import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const balconyRail: DecorationModule = {
  id: 'balcony-rail',
  fits: ['balcony'],
  weight: 2,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const width = p.across * 0.94;
    const left = (p.across - width) / 2;
    const depth = Math.min(0.42, p.out);
    const height = Math.min(0.52, p.height * 0.8);
    const deck = height * 0.16;
    const cap = height * 0.12;
    const post = Math.min(0.045, width * 0.06, depth * 0.2);
    const boxes = [
      p.box(left, 0, 0, width, deck, depth, 'stone'),
      p.box(left, height - cap, depth - post * 2, width, cap, post * 2, 'wood'),
    ];
    const count = 3 + Math.floor(rng() * 2);
    for (let i = 0; i < count; i++) {
      const x = left + post + (i * (width - 3 * post)) / (count - 1);
      boxes.push(p.box(x, deck, depth - post * 1.5, post, height - deck - cap, post, 'metal'));
    }
    return boxes;
  },
};

export default balconyRail;
