import { describe, expect, it } from 'vitest';
import { generateDescriptor, parseEntry, reduceThreads, resolveLots } from '../../core';
import type { Descriptor, Entry, LotAssignment, Thread } from '../../core';
import { BENCH_CITY_SIZES, BENCH_DISTRICT_MAX, benchCity, districtSizes } from './benchCity';
import type { BenchNote } from './benchCity';

const SEED = 20261130;

interface PipelineResult {
  errors: string[];
  threads: Thread[];
  lots: LotAssignment[];
  descriptors: Descriptor[];
}

/** Runs notes through the real core pipeline: parse, reduce, lots, descriptors. */
function runPipeline(notes: readonly BenchNote[]): PipelineResult {
  const errors: string[] = [];
  const entries: Entry[] = [];
  for (const note of notes) {
    const result = parseEntry(note.text);
    if (result.ok) {
      entries.push(result.entry);
    } else {
      errors.push(`${note.path}: ${result.error.code} ${result.error.message}`);
    }
  }
  const threads = reduceThreads(entries);
  const lots = resolveLots(threads);
  const descriptors = threads.map((thread) =>
    generateDescriptor({
      thread: thread.thread,
      floors: thread.floors,
      reopenedFloors: thread.reopenedFloors,
      beacon: thread.beacon,
      title: thread.title ?? '',
      district: thread.district ?? '',
    }),
  );
  return { errors, threads, lots, descriptors };
}

describe('benchCity', () => {
  describe.each(BENCH_CITY_SIZES)('Benchmark_City of %i buildings', (size) => {
    const notes = benchCity(size, SEED);
    const { errors, threads, lots, descriptors } = runPipeline(notes);

    it('parses every note with zero errors', () => {
      expect(errors).toEqual([]);
    });

    it('yields exactly the requested number of threads, none waiting', () => {
      expect(threads).toHaveLength(size);
      expect(threads.filter((thread) => thread.waiting)).toEqual([]);
    });

    it('places every thread on a distinct lot and generates a descriptor for each', () => {
      expect(lots).toHaveLength(size);
      const lotKeys = new Set(lots.map((assignment) => assignment.lot.join(',')));
      expect(lotKeys.size).toBe(size);
      expect(descriptors).toHaveLength(size);
      expect(new Set(descriptors.map((descriptor) => descriptor.threadId)).size).toBe(size);
    });

    it('uses unique file paths', () => {
      expect(new Set(notes.map((note) => note.path)).size).toBe(notes.length);
    });

    it('keeps every district at or below the district maximum', () => {
      const perDistrict = new Map<string, number>();
      for (const thread of threads) {
        const district = thread.district ?? '';
        perDistrict.set(district, (perDistrict.get(district) ?? 0) + 1);
      }
      for (const count of perDistrict.values()) {
        expect(count).toBeLessThanOrEqual(BENCH_DISTRICT_MAX);
      }
      expect(perDistrict.size).toBe(Math.ceil(size / BENCH_DISTRICT_MAX));
    });
  });

  it('returns identical notes for the same seed', () => {
    for (const size of BENCH_CITY_SIZES) {
      expect(benchCity(size, SEED)).toEqual(benchCity(size, SEED));
    }
  });

  it('gives the 15-building city at least one beacon and one reopened floor', () => {
    const { threads } = runPipeline(benchCity(15, SEED));
    expect(threads.some((thread) => thread.beacon)).toBe(true);
    expect(threads.some((thread) => thread.reopenedFloors.length > 0)).toBe(true);
  });

  it('rejects sizes that are not positive integers', () => {
    expect(() => benchCity(0, SEED)).toThrow(RangeError);
    expect(() => benchCity(1.5, SEED)).toThrow(RangeError);
  });

  it('splits districts as evenly as possible', () => {
    expect(districtSizes(15)).toEqual([15]);
    expect(districtSizes(50)).toEqual([13, 13, 12, 12]);
    expect(districtSizes(150)).toEqual(Array<number>(10).fill(15));
  });
});
