import { describe, expect, it } from 'vitest';
import { resolveRoute } from './routing';
import type { Route } from './routing';

interface RouteCase {
  readonly search: string;
  readonly kind: Route['kind'];
}

/** Table of precedence cases; the bare root is always the production city. */
const routeCases: readonly RouteCase[] = [
  // `?gallery` wins over every other parameter in the existing order.
  { search: '?gallery', kind: 'gallery' },
  { search: '?gallery&city2&live', kind: 'gallery' },
  { search: '?gallery&bench&blockout&place&city2&live', kind: 'gallery' },
  { search: '?city2&live&gallery', kind: 'gallery' },
  { search: '?gallery=0', kind: 'gallery' },

  // Review routes keep their existing precedence below gallery.
  { search: '?bench', kind: 'bench' },
  { search: '?bench&city2&live', kind: 'bench' },
  { search: '?blockout', kind: 'blockout' },
  { search: '?blockout&place', kind: 'blockout' },
  { search: '?place', kind: 'place' },
  { search: '?place&city2', kind: 'place' },

  // `?city2` and `?city2&live` are unchanged.
  { search: '?city2', kind: 'city2' },
  { search: '?city2&light=neutral', kind: 'city2' },
  { search: '?city2&live', kind: 'city2-live' },
  { search: '?live&city2', kind: 'city2-live' },
  { search: '?city2&live=0', kind: 'city2-live' },

  // The bare root and unknown parameters reach the production city.
  { search: '', kind: 'production-root' },
  { search: '?', kind: 'production-root' },
  { search: '?foo=1&bar=2', kind: 'production-root' },
  { search: '?live', kind: 'production-root' },
  { search: '?light=warm', kind: 'production-root' },
  { search: '?utm_source=x&utm_campaign=y', kind: 'production-root' },
  { search: '?Gallery', kind: 'production-root' },
  // The removed legacy escape hatch is now an unknown parameter.
  { search: '?legacy', kind: 'production-root' },
  { search: '?legacy&city2&live', kind: 'city2-live' },
];

describe('resolveRoute', () => {
  it.each(routeCases)('$search resolves to $kind', ({ search, kind }) => {
    expect(resolveRoute(search)).toEqual({ kind });
  });

  it('returns every route as a pure tagged union with no extra fields', () => {
    const kinds = new Set(routeCases.map((routeCase) => routeCase.kind));
    expect(kinds).toEqual(new Set(['gallery', 'bench', 'blockout', 'place', 'city2', 'city2-live', 'production-root']));
    for (const routeCase of routeCases) {
      expect(Object.keys(resolveRoute(routeCase.search))).toEqual(['kind']);
    }
  });
});
