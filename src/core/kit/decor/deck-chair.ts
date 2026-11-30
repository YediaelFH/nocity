import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const deckChair: DecorationModule = {
  id: 'deck-chair',
  fits: ['roof'],
  weight: 1,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const length = Math.min(1.28, p.out * 0.94, p.across * 1.65, p.height * 1.6);
    const width = length * 0.56;
    const left = (p.across - width) / 2;
    const back = (p.out - length) / 2;
    const seat = length * 0.24;
    const boxes = [];
    for (const x of [left, left + width * 0.88]) {
      for (const z of [0.23, 0.81]) {
        boxes.push(p.box(x, 0, back + length * z, width * 0.12, length * 0.18, length * 0.09, 'wood'));
      }
      boxes.push(p.box(x, length * 0.18, back + length * 0.12, width * 0.12, length * 0.06, length * 0.84, 'wood'));
    }
    boxes.push(p.box(left, seat, back + length * 0.32, width, length * 0.07, length * 0.65, 'fabric'));
    // The canvas back reclines in two steps above the head end of the runners.
    const step = length * (0.13 + 0.04 * rng());
    boxes.push(
      p.box(left, seat, back + length * 0.16, width, step, length * 0.16, 'fabric'),
      p.box(left, seat + step, back + length * 0.06, width, step, length * 0.16, 'fabric'),
    );
    return boxes;
  },
};

export default deckChair;
