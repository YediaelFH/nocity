import { describe, expect, it } from 'vitest';
import { APPROVED_MANUAL_CAFE, buildContractProbe, probeDescriptor, probeRegistry } from './contractProbe';
import { buildBlueprint } from '../core/kit';
import { SITE_TILE } from './reservedSites';

describe('city-renderer contract probe (Task 3.1)', () => {
  const fixture = buildContractProbe();

  it('builds both forms through buildBlueprint with the registered café module', () => {
    expect(fixture.data.invariants.blueprintArchetype).toBe('cafe');
    expect(fixture.data.variants.initial.blueprintArchetype).toBe('cafe');
    expect(fixture.data.variants.changed.blueprintArchetype).toBe('cafe');

    // The global registry has no café module, so the shophouse fallback would
    // win without the deliberate probe registration.
    const fallback = buildBlueprint(probeDescriptor(1), 'high');
    expect(fallback.archetype).toBe('shophouse');

    const probe = buildBlueprint(probeDescriptor(1), 'high', probeRegistry(false));
    expect(probe.archetype).toBe('cafe');
  });

  it('holds thread identity, site, facing and entrance fixed while only floors change', () => {
    const { invariants, threadState, variants } = fixture.data;
    expect(invariants.sameThreadId).toBe(true);
    expect(invariants.sameTitle).toBe(true);
    expect(invariants.sameDistrict).toBe(true);
    expect(invariants.sameBeacon).toBe(true);
    expect(invariants.sameReopenedFloors).toBe(true);
    expect(invariants.sameSite).toBe(true);
    expect(invariants.sameFacing).toBe(true);
    expect(invariants.onlyFloorsChanged).toBe(true);
    expect(invariants.sameGroundFloorBoxes).toBe(true);
    expect(invariants.sameEntranceWorld).toBe(true);
    expect(invariants.sameSignAnchor).toBe(true);

    expect(threadState.threadId).toBe('cafe-contract-probe');
    expect(threadState.title).toBe('Contract probe cafe');
    expect(threadState.beacon).toBe(false);
    expect(threadState.reopenedFloors).toEqual([]);
    expect(variants.initial.floors).toBe(1);
    expect(variants.changed.floors).toBe(2);
    expect(variants.initial.input).toEqual({ ...variants.changed.input, floors: 1 });
  });

  it('reproduces both forms and their anchors for repeated inputs', () => {
    const again = buildContractProbe();
    expect(fixture.data.repeatable).toBe(true);
    expect(again.data).toEqual(fixture.data);
    expect(again.data.variants.initial.structural).toEqual(fixture.data.variants.initial.structural);
    expect(again.data.variants.changed.structural).toEqual(fixture.data.variants.changed.structural);
  });

  it('records the lateral change only in the added storey, with the café rising by one floor', () => {
    const { invariants, variants } = fixture.data;
    const floorHeight = variants.initial.descriptor.floorHeight;
    // The ground floor is box-for-box identical, so there is no ground-level
    // lateral wing; the small width/depth delta belongs to the added storey.
    expect(invariants.sameGroundFloorBoxes).toBe(true);
    expect(invariants.widthDelta).toBeGreaterThan(0);
    expect(invariants.widthDelta).toBeLessThan(0.3);
    expect(invariants.depthDelta).toBeGreaterThanOrEqual(0);
    expect(invariants.heightDelta).toBeCloseTo(floorHeight, 3);
    expect(invariants.roofTopDelta).toBeCloseTo(floorHeight, 3);
    expect(variants.changed.structural.worldBounds.max.y).toBeGreaterThan(
      variants.initial.structural.worldBounds.max.y,
    );
    expect(variants.initial.structural.worldBounds.min.y).toBeCloseTo(variants.changed.structural.worldBounds.min.y, 3);

    // The approved café mass is taller than the descriptor-driven initial form,
    // which the negative-results record keeps as evidence rather than hiding.
    expect(variants.initial.structural.worldBounds.max.y).toBeLessThan(APPROVED_MANUAL_CAFE.maxY);
  });

  it('keeps the door on the approach line and records the measured site overhang', () => {
    const { fit, site, variants } = fixture.data;
    const initial = fit.variants.initial;
    const changed = fit.variants.changed;
    expect(initial.doorOnApproachCenter).toBe(true);
    expect(changed.doorOnApproachCenter).toBe(true);
    expect(fit.frontageContainsEntry).toBe(true);
    expect(initial.frontClearance).toBeCloseTo(0, 3);
    expect(changed.frontClearance).toBeCloseTo(0, 3);

    // The identity-seeded depth exceeds the 2.7 buildable depth, so neither
    // form fits the envelope. The probe records the overhang instead of hiding it.
    expect(initial.fitsEnvelope).toBe(false);
    expect(changed.fitsEnvelope).toBe(false);
    expect(initial.sideClearances.west).toBeCloseTo(0.176, 3);
    expect(initial.sideClearances.east).toBeCloseTo(0.176, 3);
    expect(changed.sideClearances.west).toBeCloseTo(-0.008, 3);
    expect(changed.sideClearances.east).toBeCloseTo(0.176, 3);
    expect(initial.rearClearance).toBeCloseTo(-0.279, 3);
    expect(changed.rearClearance).toBeCloseTo(-0.309, 3);
    expect(initial.rearOverhang).toBeCloseTo(0.279, 3);
    expect(changed.rearOverhang).toBeCloseTo(0.309, 3);
    expect(fit.rearSetback).toBeCloseTo(0.3, 3);
    expect(initial.insideRearSetback).toBe(true);
    expect(changed.insideRearSetback).toBe(false);

    // Initial z max 3.979 stays inside the 4.0 tile edge; changed z max 4.009
    // crosses it. Both still clear the neighbouring footprint.
    expect(variants.initial.structural.worldBounds.max.z).toBeLessThan(SITE_TILE);
    expect(variants.changed.structural.worldBounds.max.z).toBeGreaterThan(SITE_TILE);
    expect(variants.initial.structural.worldBounds.max.z).toBeCloseTo(3.979, 3);
    expect(variants.changed.structural.worldBounds.max.z).toBeCloseTo(4.009, 3);
    expect(fit.neighborFootprintClearance).toBeGreaterThan(0);
    expect(variants.initial.structural.worldBounds.min.z).toBeCloseTo(site.entry.z, 3);
  });

  it('shows the scaffold overlay is coupled to the architectural floor count', () => {
    const { variants } = fixture.data;
    expect(variants.initial.overlay.hasScaffold).toBe(true);
    expect(variants.changed.overlay.hasScaffold).toBe(false);
    expect(variants.initial.overlay.hasSign).toBe(true);
    expect(variants.changed.overlay.hasSign).toBe(true);
    expect(variants.initial.overlay.hasReopenBand).toBe(false);
    expect(variants.changed.overlay.hasReopenBand).toBe(false);
    expect(variants.initial.overlay.hasBeacon).toBe(false);
    expect(variants.changed.overlay.hasBeacon).toBe(false);
  });

  it('isolates decoration from structural geometry', () => {
    const { variants } = fixture.data;
    expect(variants.initial.decorated.decorationCount).toBeGreaterThan(0);
    expect(variants.changed.decorated.decorationCount).toBeGreaterThan(0);
    expect(variants.initial.decorated.boxCount).toBeGreaterThan(variants.initial.structural.boxCount);
    expect(variants.changed.decorated.boxCount).toBeGreaterThan(variants.changed.structural.boxCount);
    // Every decorated-state box is in the render set; the bare render set is
    // exactly the structural and overlay geometry.
    expect(fixture.render.initial.bare.length).toBe(
      variants.initial.structural.boxCount + variants.initial.overlay.boxCount,
    );
    expect(fixture.render.changed.decorated.length).toBe(
      variants.changed.decorated.boxCount + variants.changed.overlay.boxCount,
    );
  });

  it('is honest about the failed horizontal request', () => {
    const { negativeResults, registration } = fixture.data;
    expect(registration.registeredArchetype).toBe('cafe');
    expect(registration.fallbackArchetype).toBe('shophouse');
    expect(negativeResults.fakeFloorCount.evidence.onlyChangedDescriptorField).toBe('floors');
    expect(negativeResults.fakeFloorCount.evidence.groundLevelLateralExtension).toBe(0);
    expect(negativeResults.cafeHeight.evidence.roofTopDelta).toBeCloseTo(
      fixture.data.variants.initial.descriptor.floorHeight,
      3,
    );
    expect(negativeResults.decorationConcealsMismatch.evidence.undecoratedHeightDelta).toBeGreaterThan(0);
    expect((negativeResults.specialCasesPropagate.evidence.surfaces as string[]).length).toBeGreaterThanOrEqual(5);
  });
});
