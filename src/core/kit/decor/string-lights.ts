import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

const stringLights: DecorationModule = {
  id: 'string-lights',
  fits: ['roof'],
  weight: 2,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const span = Math.min(1.8, p.across * 0.94);
    const height = Math.min(1.15, p.height * 0.96, span);
    const post = Math.min(0.075, span * 0.05, p.out * 0.3);
    const cord = Math.min(post * 0.38, height * 0.04);
    const bulb = Math.min(0.14, span * 0.09, p.out * 0.8, height * 0.16);
    const left = (p.across - span) / 2;
    const z = p.out / 2;
    const top = height - cord;
    const sag = height * (0.08 + 0.05 * rng());
    const segment = (span - 2 * post) / 3;
    const boxes = [
      p.box(left, 0, z - post / 2, post, height, post, 'wood'),
      p.box(left + span - post, 0, z - post / 2, post, height, post, 'wood'),
    ];
    // Drop the center span one step, with a square paper lantern under each span.
    for (let i = 0; i < 3; i++) {
      const x = left + post + segment * i;
      const y = i === 1 ? top - sag : top;
      boxes.push(
        p.box(x, y, z - cord / 2, segment, cord, cord, 'metal'),
        p.box(x + (segment - bulb) / 2, y - bulb * 1.25, z - bulb / 2, bulb, bulb * 1.25, bulb, 'lamp'),
      );
    }
    for (const joint of [1, 2]) {
      boxes.push(
        p.box(
          left + post + segment * joint - cord / 2,
          top - sag + cord,
          z - cord / 2,
          cord,
          sag - cord,
          cord,
          'metal',
        ),
      );
    }
    return boxes;
  },
};

export default stringLights;
