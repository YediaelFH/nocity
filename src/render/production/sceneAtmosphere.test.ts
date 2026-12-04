import { describe, expect, it } from 'vitest';
import {
  atmosphereAtlasRequestedFrom,
  atmosphereStudyFrom,
  candidateAtmosphereFrom,
} from './sceneAtmosphere';

/** Defaults for the selector arguments other than `search`. */
const active = (search: string) => candidateAtmosphereFrom(search, 'production', false, false);

describe('?art=blue-hour selector', () => {
  it('accepts only one exact opt-in value', () => {
    expect(atmosphereStudyFrom('?art=blue-hour')).toBe('blue-hour');
    expect(atmosphereStudyFrom('?city2&art=blue-hour')).toBe('blue-hour');
    expect(atmosphereStudyFrom('?live&art=blue-hour&atlas=on')).toBe('blue-hour');
    for (const search of [
      '',
      '?city2',
      '?art=',
      '?art',
      '?art=blue',
      '?art=Blue-Hour',
      '?art=blue-hour ',
      '?art= blue-hour',
      '?art=blue-hourx',
      '?art=production45',
      '?art=blue-hour&art=blue-hour',
      '?atlas=on',
    ]) {
      expect(atmosphereStudyFrom(search)).toBeNull();
    }
  });

  it('reads atlas only as one exact `on` value', () => {
    expect(atmosphereAtlasRequestedFrom('?atlas=on')).toBe(true);
    for (const search of [
      '',
      '?atlas',
      '?atlas=',
      '?atlas=off',
      '?atlas=ON',
      '?atlas=on&atlas=off',
      '?atlas=off&atlas=on',
      '?atlas=on&atlas=on',
    ]) {
      expect(atmosphereAtlasRequestedFrom(search)).toBe(false);
    }
  });
});

describe('candidate atmospheric activation', () => {
  it('activates on the resolved production source, fixed and live', () => {
    expect(active('?art=blue-hour')).toEqual({ blueHour: true, atlas: false });
    expect(active('?live&art=blue-hour&atlas=on')).toEqual({ blueHour: true, atlas: true });
  });

  it('never activates without the opt-in', () => {
    for (const search of ['', '?city2', '?light=warm', '?art=blue-hourx', '?art=', '?atlas=on']) {
      expect(active(search)).toEqual({ blueHour: false, atlas: false });
    }
  });

  it('never activates on comparison sources, even with the full flag set', () => {
    for (const source of ['place', 'c2'] as const) {
      expect(candidateAtmosphereFrom('?art=blue-hour&atlas=on', source, false, false)).toEqual({
        blueHour: false,
        atlas: false,
      });
    }
  });

  it('lets an existing review preset win in combinations', () => {
    expect(candidateAtmosphereFrom('?preset=production45&art=blue-hour&atlas=on', 'production', true, false)).toEqual({
      blueHour: false,
      atlas: false,
    });
    // Without an applied preset the same flags still select the study.
    expect(active('?preset=unknown&art=blue-hour')).toEqual({ blueHour: true, atlas: false });
  });

  it('lets the existing reflected-water path win in combinations', () => {
    // `?water=reflect` alone keeps its current path and selects no candidate.
    expect(candidateAtmosphereFrom('?water=reflect', 'production', false, true)).toEqual({
      blueHour: false,
      atlas: false,
    });
    // Reflection + the full study flags keeps the reflective evaluation only.
    expect(candidateAtmosphereFrom('?water=reflect&art=blue-hour&atlas=on', 'production', false, true)).toEqual({
      blueHour: false,
      atlas: false,
    });
  });

  it('is deterministic and does not mutate the search string', () => {
    const search = '?art=blue-hour&atlas=on';
    const first = active(search);
    const second = active(search);
    expect(first).toEqual(second);
    expect(search).toBe('?art=blue-hour&atlas=on');
  });
});
