import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const solarPanel: DecorationModule = {
  id: 'solar-panel',
  fits: ['roof'],
  weight: 2,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const width = Math.min(1.45, p.across * 0.94, p.out * 1.8);
    const depth = width * 0.54;
    const left = (p.across - width) / 2;
    const back = (p.out - depth) / 2;
    const rise = Math.min(width * (0.23 + 0.06 * rng()), p.height);
    const boxes = [];
    // Two stepped banks approximate a tilted rack. The gaps expose its metal dividers.
    for (let row = 0; row < 2; row++) {
      const z = back + (depth * row) / 2;
      const support = rise * (0.7 - row * 0.42);
      boxes.push(
        p.box(left + width * 0.14, 0, z + depth * 0.16, width * 0.72, support, depth * 0.14, 'trim'),
        p.box(left, support, z, width, rise * 0.19, depth * 0.5, 'metal'),
      );
      for (const x of [0.04, 0.515]) {
        boxes.push(
          p.box(
            left + width * x,
            support + rise * 0.19,
            z + depth * 0.03,
            width * 0.445,
            rise * 0.11,
            depth * 0.44,
            'roof',
          ),
        );
      }
    }
    return boxes;
  },
};

export default solarPanel;
