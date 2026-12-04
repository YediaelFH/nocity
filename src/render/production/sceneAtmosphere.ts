/**
 * Pure selector for the opt-in atmosphere study (`place-visual` 5.43).
 *
 * The production preview mounts the same scene for the fixed `?city2` route and
 * the `?city2&live` route, and only the scene knows the *resolved* plan source
 * (the live route never passes one). Keeping the flag decision here makes it
 * testable without a Stage or a browser.
 *
 * Rules, in order:
 * - only the resolved production source may select the study; `place`, `c2`
 *   and any other comparison source never do;
 * - an applied review preset wins: combining `?preset=` with `?art=` keeps the
 *   preset path byte-for-byte instead of silently stacking two candidates;
 * - an existing `?water=reflect` reflection path wins too: combining it with
 *   `?art=` keeps the reflective evaluation and selects nothing;
 * - `art` must be exactly one `blue-hour` value; absent, empty, repeated or
 *   malformed values select nothing (strict single opt-in);
 * - `atlas=on` is meaningful only inside an active study, must be exactly one
 *   `on` value, and anything else keeps the no-atlas fallback.
 *
 * No DOM, clock, randomness or PlayCanvas: `URLSearchParams` is the same URL
 * parser the scene already uses for `?water=reflect`.
 */

export type AtmosphereStudy = 'blue-hour';
export type AtmosphereSource = 'production' | 'place' | 'c2';

/** The one accepted `art` value. */
export const ATMOSPHERE_STUDY: AtmosphereStudy = 'blue-hour';

export interface CandidateAtmosphere {
  /** The blue-hour study is active; legacy output is untouched when false. */
  readonly blueHour: boolean;
  /** The optional environment atlas is requested inside the active study. */
  readonly atlas: boolean;
}

/** Parse one exact opt-in value; repeated keys are ambiguous and select nothing. */
function singleOptIn(search: string, name: string, value: string): boolean {
  const values = new URLSearchParams(search).getAll(name);
  return values.length === 1 && values[0] === value;
}

/** Exact `art=blue-hour` opt-in; anything else selects nothing. */
export function atmosphereStudyFrom(search: string): AtmosphereStudy | null {
  return singleOptIn(search, 'art', ATMOSPHERE_STUDY) ? ATMOSPHERE_STUDY : null;
}

/** Exact single `atlas=on`; `off`, empty, malformed or repeated values mean no atlas. */
export function atmosphereAtlasRequestedFrom(search: string): boolean {
  return singleOptIn(search, 'atlas', 'on');
}

/**
 * Resolve the one candidate activation state from a search string, the resolved
 * plan source, whether an existing review preset was applied, and whether the
 * existing `?water=reflect` path is active.
 *
 * `atlas` can only be true when `blueHour` is true, so the 750 KB atlas chunk is
 * never requested by a bare `?atlas=on`, a comparison source, or any existing
 * preset/reflection route.
 */
export function candidateAtmosphereFrom(
  search: string,
  source: AtmosphereSource,
  presetApplied: boolean,
  reflectionEnabled: boolean,
): CandidateAtmosphere {
  const blueHour =
    source === 'production' &&
    !presetApplied &&
    !reflectionEnabled &&
    atmosphereStudyFrom(search) !== null;
  return { blueHour, atlas: blueHour && atmosphereAtlasRequestedFrom(search) };
}
