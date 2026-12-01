import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEV_SWITCH_NAMES,
  emptyDevSwitches,
  parseDevSwitches,
  type DevDevice,
  type DevSwitchName,
} from './devSwitches';

const KNOWN_DEVICES: readonly string[] = ['webgpu', 'webgl2'];

/** Tokens for `?off=`: known names, near misses, and arbitrary text. */
const offToken = fc.oneof(
  fc.constantFrom(...DEV_SWITCH_NAMES),
  fc.constantFrom(' fog', 'taa ', 'Fog', 'TAA', 'fogs', 'shadow', 'ss ao', '', 'gpu', 'webgl2'),
  fc.string({ maxLength: 8 }),
);

const deviceValue = fc.oneof(
  fc.constantFrom('webgpu', 'webgl2', 'WebGPU', 'webgl', 'webgl1', ' webgl2', ''),
  fc.string({ maxLength: 8 }),
);

/** Parameters other than `off`, `device`, and `gpu`; the parser must ignore them. */
const noiseParam = fc.record({
  key: fc.string({ minLength: 1, maxLength: 6 }).filter((k) => !['off', 'device', 'gpu'].includes(k)),
  value: fc.string({ maxLength: 6 }),
});

type Param = { key: string; value: string };

interface Query {
  offValues: string[][];
  devices: string[];
  gpu: boolean;
  noise: Param[];
  leadingQuestionMark: boolean;
}

const query: fc.Arbitrary<Query> = fc.record({
  offValues: fc.array(fc.array(offToken, { maxLength: 5 }), { maxLength: 3 }),
  devices: fc.array(deviceValue, { maxLength: 2 }),
  gpu: fc.boolean(),
  noise: fc.array(noiseParam, { maxLength: 3 }),
  leadingQuestionMark: fc.boolean(),
});

function toSearch(q: Query): string {
  const params: Param[] = [
    ...q.offValues.map((tokens) => ({ key: 'off', value: tokens.join(',') })),
    ...q.devices.map((value) => ({ key: 'device', value })),
    ...(q.gpu ? [{ key: 'gpu', value: '' }] : []),
    ...q.noise,
  ];
  const body = params
    .map((p) => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value)}`)
    .join('&');
  return (q.leadingQuestionMark ? '?' : '') + body;
}

/** Reference model of what `parseDevSwitches(search, true)` must return. */
function expected(q: Query): { off: Set<string>; device?: string; gpuTimings: boolean } {
  const known = new Set<string>(DEV_SWITCH_NAMES);
  const off = new Set<string>();
  for (const tokens of q.offValues) {
    for (const token of tokens.join(',').split(',')) {
      const trimmed = token.trim();
      if (known.has(trimmed)) off.add(trimmed);
    }
  }
  const result: { off: Set<string>; device?: string; gpuTimings: boolean } = {
    off,
    gpuTimings: q.gpu,
  };
  const first = q.devices[0];
  if (first !== undefined && KNOWN_DEVICES.includes(first)) result.device = first;
  return result;
}

describe('parseDevSwitches', () => {
  // Feature: render-pipeline, Property 7: For all query strings, parseDevSwitches(search, false) returns the empty switch set; and parseDevSwitches(search, true) accepts only the known switch names and ignores the rest.
  it('Property 7: development switches are off in production', () => {
    /** **Validates: Requirements 2.6** */
    fc.assert(
      fc.property(query, fc.string({ maxLength: 40 }), (q, raw) => {
        const search = toSearch(q);

        // Production: any query string, structured or raw, gives the empty set.
        for (const s of [search, raw, `?${raw}`]) {
          expect(parseDevSwitches(s, false)).toEqual(emptyDevSwitches());
        }

        // Development: only known names survive, exactly those present.
        const parsed = parseDevSwitches(search, true);
        const model = expected(q);
        expect(new Set<string>(parsed.off)).toEqual(model.off);
        expect(parsed.device).toBe(model.device);
        expect(parsed.gpuTimings).toBe(model.gpuTimings);

        // Raw strings never yield an unknown name or device.
        const fromRaw = parseDevSwitches(raw, true);
        for (const name of fromRaw.off) {
          expect(DEV_SWITCH_NAMES as readonly string[]).toContain(name);
        }
        if (fromRaw.device !== undefined) expect(KNOWN_DEVICES).toContain(fromRaw.device);
      }),
      { numRuns: 200 },
    );
  });

  it('keeps known names and drops unknown ones', () => {
    const switches = parseDevSwitches('?off=fog,blur,taa&off=Bloom,%20shadows', true);
    expect([...switches.off].sort()).toEqual<DevSwitchName[]>(['fog', 'shadows', 'taa']);
  });

  it('parses the device and the gpu flag', () => {
    expect(parseDevSwitches('?device=webgl2&gpu', true)).toEqual({
      off: new Set(),
      device: 'webgl2' satisfies DevDevice,
      gpuTimings: true,
    });
    expect(parseDevSwitches('device=webgl1', true).device).toBeUndefined();
    expect(parseDevSwitches('', true)).toEqual(emptyDevSwitches());
  });

  it('ignores every switch when dev is false', () => {
    expect(parseDevSwitches('?off=fog&device=webgl2&gpu', false)).toEqual(emptyDevSwitches());
  });
});
