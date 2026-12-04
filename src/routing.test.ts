import { describe, expect, it } from 'vitest';
import { resolveRoute } from './routing';
import type { Route } from './routing';

interface RouteCase {
  readonly search: string;
  readonly kind: Route['kind'];
}

const routeCases: readonly RouteCase[] = [
  { search: '?city2', kind: 'city2' },
  { search: '?city2&light=neutral', kind: 'city2' },
  { search: '?city2&live', kind: 'city2-live' },
  { search: '?live&city2', kind: 'city2-live' },
  { search: '?city2&live=0', kind: 'city2-live' },
  { search: '', kind: 'production-root' },
  { search: '?', kind: 'production-root' },
  { search: '?live', kind: 'production-root' },
  { search: '?light=warm', kind: 'production-root' },
  { search: '?utm_source=x&utm_campaign=y', kind: 'production-root' },
  // Removed routes are now unknown parameters and reach the root.
  { search: '?legacy', kind: 'production-root' },
  { search: '?gallery', kind: 'production-root' },
  { search: '?bench', kind: 'production-root' },
  { search: '?blockout', kind: 'production-root' },
  { search: '?place', kind: 'production-root' },
];

describe('resolveRoute', () => {
  it.each(routeCases)('$search resolves to $kind', ({ search, kind }) => {
    expect(resolveRoute(search)).toEqual({ kind });
  });

  it('returns every route as a pure tagged union with no extra fields', () => {
    expect(new Set(routeCases.map((routeCase) => routeCase.kind))).toEqual(
      new Set(['city2', 'city2-live', 'production-root']),
    );
    for (const routeCase of routeCases) {
      expect(Object.keys(resolveRoute(routeCase.search))).toEqual(['kind']);
    }
  });
});
