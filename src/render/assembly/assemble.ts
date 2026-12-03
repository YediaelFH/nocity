/**
 * Family dispatch for the minimal assembly boundary (decision B, #53).
 *
 * Each family owns its own spatial rules behind the same input and output.
 * Production renders only the initial form. The café also exposes a developed
 * intent for the review-only Growth_Proof; the apartment rejects that intent
 * explicitly instead of silently scaling its base.
 */
import { assembleApartment } from './apartment';
import { assembleCafe } from './cafe';
import type { AssemblyInput, AssemblyOutput } from './types';

export function assemble(input: AssemblyInput): AssemblyOutput {
  switch (input.family) {
    case 'cafe':
      return assembleCafe(input);
    case 'apartment':
      return assembleApartment(input);
  }
}
