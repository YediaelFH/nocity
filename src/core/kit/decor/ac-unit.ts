import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

/** A wall-mounted AC unit with a grille and two brackets. */
const acUnit: DecorationModule = {
  id: 'ac-unit',
  fits: ['facade'],
  weight: 3,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const w = Math.min(0.55, p.across * 0.9);
    const h = Math.min(0.36, p.height * 0.6);
    const o = Math.min(0.3, p.out);
    const a = (p.across - w) * rng();
    const y = (p.height - h) * (0.2 + 0.3 * rng());
    const bracket = Math.min(0.06, w * 0.15);
    const boxes = [
      p.box(a, y, 0, w, h, o * 0.92, 'metal'),
      // Grille on the outer face.
      p.box(a + w * 0.15, y + h * 0.15, o * 0.92, w * 0.7, h * 0.7, o * 0.08, 'trim'),
    ];
    if (y >= bracket) {
      boxes.push(p.box(a + w * 0.1, y - bracket, 0, bracket, bracket, o * 0.8, 'metal'));
      boxes.push(p.box(a + w * 0.9 - bracket, y - bracket, 0, bracket, bracket, o * 0.8, 'metal'));
    }
    return boxes;
  },
};

export default acUnit;
