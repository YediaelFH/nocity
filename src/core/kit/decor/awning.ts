import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

/** A striped fabric awning that steps down and out from the wall, with a trim valance. */
const awning: DecorationModule = {
  id: 'awning',
  fits: ['facade'],
  weight: 2,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const w = p.across * (0.7 + 0.25 * rng());
    const a = (p.across - w) / 2;
    const steps = 3;
    const stepOut = p.out / steps;
    const stepH = Math.min(0.08, (p.height * 0.4) / steps);
    const top = p.height - stepH;
    const boxes = [];
    for (let i = 0; i < steps; i++) {
      boxes.push(p.box(a, top - i * stepH, i * stepOut, w, stepH, stepOut, i % 2 === 0 ? 'fabric' : 'trim'));
    }
    // Valance hanging from the outer edge.
    const valanceH = Math.min(0.12, top - (steps - 1) * stepH);
    if (valanceH > 0.01) {
      boxes.push(
        p.box(a, top - (steps - 1) * stepH - valanceH, p.out - stepOut * 0.3, w, valanceH, stepOut * 0.3, 'fabric'),
      );
    }
    return boxes;
  },
};

export default awning;
