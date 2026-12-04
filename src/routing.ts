/**
 * Pure route resolution for the single published HTML entry point.
 *
 * Precedence: gallery > bench > blockout > place > city2 (+live) > root.
 *
 * The bare root is the production city with the note UI (`production-root`),
 * the same page and lifecycle as `?city2&live`. The legacy primary page and its
 * `?legacy` escape hatch were removed when production became the main
 * experience; an unknown parameter such as `?legacy` now reaches the root.
 */

/**
 * The page selected by the URL query.
 *
 * - `production-root` is the main experience: the production city and note UI.
 * - `city2-live` is `?city2&live`, the same page as the root.
 * - `city2` is the review-only district without the note UI.
 * - `gallery`, `bench`, `blockout` and `place` are developer review routes.
 */
export type Route =
  | { readonly kind: 'gallery' }
  | { readonly kind: 'bench' }
  | { readonly kind: 'blockout' }
  | { readonly kind: 'place' }
  | { readonly kind: 'city2' }
  | { readonly kind: 'city2-live' }
  | { readonly kind: 'production-root' };

/**
 * Resolves the route from a raw query string (`window.location.search` or any
 * equivalent). Presence (`.has`) is what selects a route: `?gallery=0` still
 * shows the gallery, and unknown parameters alone never select `city2`.
 */
export function resolveRoute(search: string): Route {
  const params = new URLSearchParams(search);
  if (params.has('gallery')) {
    return { kind: 'gallery' };
  }
  if (params.has('bench')) {
    return { kind: 'bench' };
  }
  if (params.has('blockout')) {
    return { kind: 'blockout' };
  }
  if (params.has('place')) {
    return { kind: 'place' };
  }
  if (params.has('city2')) {
    return params.has('live') ? { kind: 'city2-live' } : { kind: 'city2' };
  }
  return { kind: 'production-root' };
}
