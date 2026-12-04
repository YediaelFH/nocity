/**
 * Pure route resolution for the single published HTML entry point.
 *
 * - `production-root` is the main experience: the production city and note UI.
 * - `city2-live` is `?city2&live`, kept as an alias of the root.
 * - `city2` is `?city2`, the fixed district without the note UI.
 *
 * Presence (`.has`) selects a route; unknown parameters reach the root. The
 * review routes (gallery, bench, blockout, place) were removed with their
 * renderers when production became the only city.
 */
export type Route =
  | { readonly kind: 'city2' }
  | { readonly kind: 'city2-live' }
  | { readonly kind: 'production-root' };

/** Resolves the route from a raw query string such as `window.location.search`. */
export function resolveRoute(search: string): Route {
  const params = new URLSearchParams(search);
  if (params.has('city2')) {
    return params.has('live') ? { kind: 'city2-live' } : { kind: 'city2' };
  }
  return { kind: 'production-root' };
}
