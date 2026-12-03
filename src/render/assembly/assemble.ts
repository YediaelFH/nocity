/**
 * Family dispatch for the minimal assembly boundary (decision B, #53).
 *
 * Each family owns its own spatial rules behind the same input and output. Only
 * the café assembler exists for Task 5.1; the apartment form is Task 7 and is
 * rejected explicitly rather than silently falling back to another family.
 */
import { assembleCafe } from './cafe';
import type { AssemblyInput, AssemblyOutput } from './types';

export function assemble(input: AssemblyInput): AssemblyOutput {
  switch (input.family) {
    case 'cafe':
      return assembleCafe(input);
    case 'apartment':
      throw new Error('apartment assembly is not implemented yet (city-renderer Task 7)');
  }
}
