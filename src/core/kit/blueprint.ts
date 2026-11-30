import type { Archetype, Descriptor } from '../descriptor';
import { mulberry32 } from '../prng';
import { LOW_DETAIL_KEEP, SLOT_FILL_RATE } from './constants';
import { frameOf } from './frame';
import { buildOverlays } from './overlays';
import { archetypeFor, decorationsFor, registry } from './registry';
import type { Registry } from './registry';
import { floorSeed, roofSeed, subRng } from './seed';
import type { Blueprint, Box, DecorationModule, DetailLevel, GroundPart, Rng, Slot } from './types';

/** Picks a module by weight; `pick` is a draw in [0, 1). */
function weightedPick(candidates: readonly DecorationModule[], pick: number): DecorationModule {
  const total = candidates.reduce((sum, module) => sum + module.weight, 0);
  let target = pick * total;
  for (const module of candidates) {
    target -= module.weight;
    if (target < 0) return module;
  }
  // Only reachable through float rounding at the very top of the range.
  return candidates[candidates.length - 1]!;
}

/**
 * Fills slots with decorations, in the order given. Each slot always takes
 * exactly four draws from `rng` (fill, pick, priority, seed), whatever the
 * outcome, so later slots get the same draws no matter what earlier slots did.
 * Each decoration gets its own generator for the same reason.
 */
export function fillSlots(
  slots: readonly Slot[],
  rng: Rng,
  archetype: Archetype,
  detail: DetailLevel,
  reg: Registry,
): Box[] {
  const boxes: Box[] = [];
  for (const slot of slots) {
    const fill = rng();
    const pick = rng();
    const priority = rng();
    const seedDraw = rng();
    const candidates = decorationsFor(reg, slot.kind, archetype);
    if (fill >= SLOT_FILL_RATE || candidates.length === 0) continue;
    const module = weightedPick(candidates, pick);
    if (detail === 'low' && priority >= LOW_DETAIL_KEEP) continue;
    boxes.push(...module.place(subRng(seedDraw), slot));
  }
  return boxes;
}

/**
 * Builds the boxes of one building.
 *
 * Floor `i` depends only on the Frame, `decorSeed`, and `i`, so adding a floor
 * never changes the floors below. Floors and roof never read the title,
 * district, beacon, or reopened floors; only the overlays do.
 */
export function buildBlueprint(
  descriptor: Descriptor,
  detail: DetailLevel,
  reg: Registry = registry,
): Blueprint {
  const frame = frameOf(descriptor);
  const module = archetypeFor(reg, descriptor.archetype);

  const floors: Box[][] = [];
  let ground: GroundPart | undefined;
  for (let i = 0; i < descriptor.floors; i++) {
    const rng = mulberry32(floorSeed(descriptor.decorSeed, i));
    const ctx = { frame, floorIndex: i, rng };
    const part = i === 0 ? (ground = module.groundFloor(ctx)) : module.upperFloor(ctx);
    floors.push([...part.boxes, ...fillSlots(part.slots, rng, module.id, detail, reg)]);
  }
  if (ground === undefined) {
    throw new Error(`Descriptor ${descriptor.threadId} has no floors`);
  }

  const rng = mulberry32(roofSeed(descriptor.decorSeed));
  const roofPart = module.roof({ frame, roofBase: descriptor.floors * frame.floorHeight, rng });
  const roof = [...roofPart.boxes, ...fillSlots(roofPart.slots, rng, module.id, detail, reg)];

  return {
    threadId: descriptor.threadId,
    archetype: module.id,
    floors,
    roof,
    overlay: buildOverlays(descriptor, frame, ground.sign, roofPart.beacon),
  };
}

/** Every box of a Blueprint in one list: floors in order, then roof, then overlay. */
export function allBoxes(blueprint: Blueprint): Box[] {
  return [...blueprint.floors.flat(), ...blueprint.roof, ...blueprint.overlay];
}
