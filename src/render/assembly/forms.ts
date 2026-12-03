/**
 * Review-only data for the two complete initial forms (city-renderer Task 7.1).
 *
 * Both forms are assembled through the approved B boundary at the approved
 * café and apartment sites. This module is pure: it does not know about notes,
 * threads, selection, lighting or the scene. The review page renders the
 * returned boxes with the shared material vocabulary.
 */
import { fnv1a32 } from '../../core/hash';
import { PLATE } from '../layout';
import { placementForSite, siteForLot } from '../reservedSites';
import type { SitePlacement } from '../reservedSites';
import { assemble } from './assemble';
import type { AssemblyFamily, AssemblyOutput } from './types';

export const FORMS_SCHEMA = 'city-renderer/initial-forms@1';
export const CAFE_FORM_LOT: readonly [number, number] = [0, 0];
export const APARTMENT_FORM_LOT: readonly [number, number] = [2, 0];
export const CAFE_FORM_THREAD = 'initial-form-cafe';
export const APARTMENT_FORM_THREAD = 'initial-form-apartment';
export const CAFE_FORM_TITLE = 'Fern';
export const APARTMENT_FORM_TITLE = 'Cedar';
const EPSILON = 1e-6;

export interface InitialFormEntry {
  family: AssemblyFamily;
  threadId: string;
  title: string;
  seed: number;
  site: SitePlacement;
  output: AssemblyOutput;
  /** True when every box stays inside the site footprint. */
  fitsEnvelope: boolean;
}

export interface InitialFormsData {
  schema: typeof FORMS_SCHEMA;
  note: string;
  intent: 'initial';
  forms: InitialFormEntry[];
}

/** Conservative footprint test used by the review data and the focused tests. */
export function fitsSiteEnvelope(output: AssemblyOutput, site: SitePlacement): boolean {
  const { min, max } = output.bounds;
  const { x0, z0, x1, z1 } = site.footprint;
  return (
    min.x >= x0 - EPSILON &&
    max.x <= x1 + EPSILON &&
    min.z >= z0 - EPSILON &&
    max.z <= z1 + EPSILON &&
    min.y >= PLATE - EPSILON
  );
}

function entry(
  family: AssemblyFamily,
  threadId: string,
  title: string,
  lot: readonly [number, number],
): InitialFormEntry {
  const site = placementForSite(siteForLot([lot[0], lot[1]]));
  const seed = fnv1a32(threadId);
  const output = assemble({ threadId, family, site, seed, intent: 'initial' });
  return { family, threadId, title, seed, site, output, fitsEnvelope: fitsSiteEnvelope(output, site) };
}

/** The two approved initial forms on their approved sites, in stable order. */
export function buildInitialForms(): InitialFormsData {
  return {
    schema: FORMS_SCHEMA,
    note:
      'Review-only initial forms through the B assembly boundary. Both are intent "initial" at the approved café and ' +
      'apartment sites; no note, thread state or growth control participates.',
    intent: 'initial',
    forms: [
      entry('cafe', CAFE_FORM_THREAD, CAFE_FORM_TITLE, CAFE_FORM_LOT),
      entry('apartment', APARTMENT_FORM_THREAD, APARTMENT_FORM_TITLE, APARTMENT_FORM_LOT),
    ],
  };
}
