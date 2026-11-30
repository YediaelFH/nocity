import { Scalar, stringify as stringifyYaml } from 'yaml';
import { normalizeBody } from './entry';
import type { Entry, Lot } from './entry';

/** Never fold long strings: every field must stay on its own `key: value` line. */
const SCALAR_OPTIONS = { lineWidth: 0, minContentWidth: 0 } as const;

/**
 * Renders one string as a single-line YAML scalar.
 *
 * `yaml.stringify` quotes strings that would otherwise read as numbers, booleans,
 * null, comments, or mappings, so the parser's failsafe read returns the exact
 * original text. Strings that would still need several lines (line breaks, for
 * example) are forced into double-quoted form, where line breaks become escapes.
 */
function scalar(value: string): string {
  const plain = stringifyYaml(value, SCALAR_OPTIONS).replace(/\n$/, '');
  if (!plain.includes('\n')) {
    return plain;
  }
  const node = new Scalar(value);
  node.type = Scalar.QUOTE_DOUBLE;
  return stringifyYaml(node, SCALAR_OPTIONS).replace(/\n$/, '');
}

/** Writes a Lot in flow form, for example `[3, -2]`. */
function flowLot(lot: Lot): string {
  return `[${String(lot[0])}, ${String(lot[1])}]`;
}

/**
 * Serializes an Entry into Markdown note text: a `---` front matter block, a
 * blank line, and the normalized body.
 *
 * Fields are written in the fixed order `id`, `thread`, `event`, `kind`, `title`,
 * `district`, `lot`, `created`, so the output is a deterministic function of the
 * entry. `kind` and `lot` are written only on start entries; `title` and
 * `district` are written whenever present.
 */
export function serializeEntry(entry: Entry): string {
  const isStart = entry.event === 'start';
  const lines: string[] = [
    `id: ${scalar(entry.id)}`,
    `thread: ${scalar(entry.thread)}`,
    `event: ${scalar(entry.event)}`,
  ];
  if (isStart && entry.kind !== undefined) {
    lines.push(`kind: ${scalar(entry.kind)}`);
  }
  if (entry.title !== undefined) {
    lines.push(`title: ${scalar(entry.title)}`);
  }
  if (entry.district !== undefined) {
    lines.push(`district: ${scalar(entry.district)}`);
  }
  if (isStart && entry.lot !== undefined) {
    lines.push(`lot: ${flowLot(entry.lot)}`);
  }
  lines.push(`created: ${scalar(entry.created)}`);

  const body = normalizeBody(entry.body);
  return `---\n${lines.join('\n')}\n---\n\n${body}${body === '' ? '' : '\n'}`;
}
