import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const waterTank: DecorationModule = {
  id: 'water-tank',
  fits: ['roof'],
  weight: 2,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const size = Math.min(1, p.across, p.out, p.height / 1.35) * 0.92;
    const left = (p.across - size) / 2;
    const back = (p.out - size) / 2;
    const height = size * (1.1 + 0.25 * rng());
    const boxes = [];
    for (const x of [0.12, 0.73]) {
      boxes.push(p.box(left + x * size, 0, back + size * 0.1, size * 0.15, height * 0.18, size * 0.8, 'stone'));
    }
    // Metal hoops project past the timber staves, below a shallow lid and hatch.
    boxes.push(
      p.box(left + size * 0.04, height * 0.18, back + size * 0.04, size * 0.92, height * 0.7, size * 0.92, 'wood'),
    );
    for (const y of [0.28, 0.72, 0.88]) {
      boxes.push(p.box(left, height * y, back, size, height * 0.045, size, 'metal'));
    }
    boxes.push(
      p.box(
        left + size * 0.28,
        height * 0.925,
        back + size * 0.28,
        size * 0.44,
        height * 0.075,
        size * 0.44,
        'shutter',
      ),
    );
    return boxes;
  },
};

export default waterTank;
