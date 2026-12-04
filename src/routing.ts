/**
 * Pure route resolution for the single published HTML entry point.
 *
 * The precedence below mirrors the historical `src/main.ts` if-chain exactly:
 * gallery > bench > blockout > place > legacy > city2 (+live) > root.
 *
 * `?legacy` is the escape hatch for a promoted root. It resolves to the legacy
 * primary scene even when `city2` is also present, so the promoted default can
 * be reverted per visit with a single query parameter.
 */

/**
 * Single flip point for promoting the production live route to the root URL.
 *
 * Keep this `false` until a verified candidate has explicit owner acceptance.
 * Flipping it changes only the bare root (`/nocity/` and `?`): `?legacy` keeps
 * the legacy primary scene, and every other route keeps its existing
 * precedence. The default root output must stay unchanged until then.
 */
export const PRODUCTION_ROOT_ENABLED = false;

/**
 * The page selected by the URL query.
 *
 * - `primary` is today's legacy city at the bare root while promotion is off.
 * - `legacy` is the explicit `?legacy` alias for that same page.
 * - `production-root` is the promoted root (production live page) and only
 *   appears when `productionRootEnabled` is true.
 * - `city2-live` is `?city2&live`; `city2` is the review-only district.
 */
export type Route =
  | { readonly kind: 'gallery' }
  | { readonly kind: 'bench' }
  | { readonly kind: 'blockout' }
  | { readonly kind: 'place' }
  | { readonly kind: 'legacy' }
  | { readonly kind: 'city2' }
  | { readonly kind: 'city2-live' }
  | { readonly kind: 'primary' }
  | { readonly kind: 'production-root' };

/**
 * Resolves the route from a raw query string (`window.location.search` or any
 * equivalent). Presence (`.has`) is what selects a route, matching the
 * historical behavior: `?gallery=0` still shows the gallery, and unknown
 * parameters alone never select `city2`.
 */
export function resolveRoute(search: string, productionRootEnabled: boolean): Route {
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
  // `?legacy` outranks `city2` so the escape hatch always reaches the legacy
  // scene, but review-only routes above it keep their existing precedence.
  if (params.has('legacy')) {
    return { kind: 'legacy' };
  }
  if (params.has('city2')) {
    return params.has('live') ? { kind: 'city2-live' } : { kind: 'city2' };
  }
  return { kind: productionRootEnabled ? 'production-root' : 'primary' };
}
