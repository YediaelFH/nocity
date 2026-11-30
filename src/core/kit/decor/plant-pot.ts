import { slotPlacer } from '../boxes';
import type { DecorationModule } from '../types';

/** A pot with soil and a blocky plant of one to three tiers. */
const plantPot: DecorationModule = {
  id: 'plant-pot',
  fits: ['ledge', 'balcony', 'ground', 'roof'],
  weight: 3,
  place(rng, slot) {
    const p = slotPlacer(slot);
    const size = Math.min(0.34, p.across * 0.8, p.out * 0.8);
    const potH = Math.min(size * 0.8, p.height * 0.3);
    const a = (p.across - size) * rng();
    const o = (p.out - size) * rng();
    const boxes = [
      p.box(a, 0, o, size, potH, size, rng() < 0.5 ? 'stone' : 'wood'),
      p.box(a + size * 0.1, potH, o + size * 0.1, size * 0.8, Math.min(0.03, p.height * 0.02), size * 0.8, 'soil'),
    ];
    // Foliage tiers shrink as they rise and never leave the slot.
    const tiers = 1 + Math.floor(rng() * 3);
    let y = potH;
    let tier = size * 1.1;
    const room = p.height - potH;
    for (let i = 0; i < tiers; i++) {
      const width = Math.min(tier, p.across, p.out);
      const h = Math.min(width * 0.7, (room / tiers) * 0.95);
      const ca = Math.min(Math.max(a + size / 2 - width / 2, 0), p.across - width);
      const co = Math.min(Math.max(o + size / 2 - width / 2, 0), p.out - width);
      boxes.push(p.box(ca, y, co, width, h, width, 'plant'));
      y += h;
      tier *= 0.7;
    }
    return boxes;
  },
};

export default plantPot;
