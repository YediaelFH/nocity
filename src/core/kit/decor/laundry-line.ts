import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const laundryLine: DecorationModule = {
  id: 'laundry-line',
  fits: ['facade', 'balcony'],
  weight: 1,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const width = Math.min(1.5, p.across * 0.94);
    const left = (p.across - width) / 2;
    const depth = Math.min(0.24, p.out);
    const top = p.height * 0.84;
    const peg = Math.min(0.05, width * 0.05, p.height * 0.1);
    const cord = Math.min(peg * 0.5, depth * 0.12);
    const boxes = [
      p.box(left, top, 0, peg, peg, depth, 'wood'),
      p.box(left + width - peg, top, 0, peg, peg, depth, 'wood'),
      p.box(left + peg, top, depth - cord, width - peg * 2, cord, cord, 'metal'),
    ];
    const count = width > 0.85 ? 3 : 2;
    const interval = (width * 0.84) / count;
    for (let i = 0; i < count; i++) {
      const x = left + width * 0.08 + interval * i;
      const towelWidth = interval * (0.62 + 0.25 * rng());
      const drop = Math.min(top, towelWidth * (1.15 + 0.55 * rng()));
      boxes.push(p.box(x, top - drop, depth - cord, towelWidth, drop, cord, i === 1 ? 'trim' : 'fabric'));
    }
    return boxes;
  },
};

export default laundryLine;
