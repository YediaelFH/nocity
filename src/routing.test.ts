import { describe, expect, it } from 'vitest';
import { resolveRoute } from './routing';
import type { Route } from './routing';

interface RouteCase {
  readonly search: string;
  readonly promotion: boolean;
  readonly kind: Route['kind'];
}

/**
 * Table of precedence and alias cases. `promotion` is the
 * `PRODUCTION_ROOT_ENABLED` value passed to the resolver, so both sides of the
 * flip point are covered without changing the exported constant.
 */
const routeCases: readonly RouteCase[] = [
  // `?gallery` wins over every other parameter in the existing order.
  { search: '?gallery', promotion: false, kind: 'gallery' },
  { search: '?gallery&city2&live', promotion: false, kind: 'gallery' },
  { search: '?gallery&bench&blockout&place&legacy&city2&live', promotion: false, kind: 'gallery' },
  { search: '?city2&live&gallery', promotion: true, kind: 'gallery' },
  { search: '?legacy&gallery', promotion: false, kind: 'gallery' },
  { search: '?gallery=0', promotion: false, kind: 'gallery' },

  // Review routes keep their existing precedence below gallery.
  { search: '?bench', promotion: false, kind: 'bench' },
  { search: '?bench&city2&live', promotion: false, kind: 'bench' },
  { search: '?blockout', promotion: false, kind: 'blockout' },
  { search: '?blockout&place', promotion: false, kind: 'blockout' },
  { search: '?place', promotion: false, kind: 'place' },
  { search: '?place&city2', promotion: false, kind: 'place' },
  { search: '?place&legacy', promotion: false, kind: 'place' },

  // `?city2` and `?city2&live` are unchanged.
  { search: '?city2', promotion: false, kind: 'city2' },
  { search: '?city2&light=neutral', promotion: false, kind: 'city2' },
  { search: '?city2&live', promotion: false, kind: 'city2-live' },
  { search: '?live&city2', promotion: false, kind: 'city2-live' },
  { search: '?city2&live=0', promotion: false, kind: 'city2-live' },
  { search: '?city2&live', promotion: true, kind: 'city2-live' },
  { search: '?city2', promotion: true, kind: 'city2' },

  // `?legacy` selects the legacy primary path and never city2.
  { search: '?legacy', promotion: false, kind: 'legacy' },
  { search: '?legacy', promotion: true, kind: 'legacy' },
  { search: '?legacy&city2', promotion: false, kind: 'legacy' },
  { search: '?legacy&city2&live', promotion: false, kind: 'legacy' },
  { search: '?city2&legacy', promotion: true, kind: 'legacy' },

  // The bare root is the legacy primary page while promotion is off.
  { search: '', promotion: false, kind: 'primary' },
  { search: '?', promotion: false, kind: 'primary' },
  { search: '?foo=1', promotion: false, kind: 'primary' },
  { search: '?foo=1&bar=2', promotion: false, kind: 'primary' },
  { search: '?live', promotion: false, kind: 'primary' },
  { search: '?utm_source=x&utm_campaign=y', promotion: false, kind: 'primary' },
  { search: '?Gallery', promotion: false, kind: 'primary' },

  // With promotion enabled the bare root becomes the production live page.
  { search: '', promotion: true, kind: 'production-root' },
  { search: '?', promotion: true, kind: 'production-root' },
  { search: '?foo=1', promotion: true, kind: 'production-root' },
  { search: '?live', promotion: true, kind: 'production-root' },
];

describe('resolveRoute', () => {
  it.each(routeCases)('$search with promotion=$promotion resolves to $kind', ({ search, promotion, kind }) => {
    expect(resolveRoute(search, promotion)).toEqual({ kind });
  });

  it('returns every route as a pure tagged union with no extra fields', () => {
    const kinds = new Set(routeCases.map((routeCase) => routeCase.kind));
    expect(kinds).toEqual(
      new Set(['gallery', 'bench', 'blockout', 'place', 'legacy', 'city2', 'city2-live', 'primary', 'production-root']),
    );
    for (const routeCase of routeCases) {
      expect(Object.keys(resolveRoute(routeCase.search, routeCase.promotion))).toEqual(['kind']);
    }
  });
});
