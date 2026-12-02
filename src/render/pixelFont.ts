/**
 * A code-defined 3×5 pixel font for title signs. Uppercase letters, digits,
 * and common punctuation; lowercase is drawn as uppercase. Each glyph is five
 * space-separated rows of three cells, where '#' is a lit pixel.
 */

export const GLYPH_WIDTH = 3;
export const GLYPH_HEIGHT = 5;
/** Horizontal advance per character, including one pixel of spacing. */
export const GLYPH_ADVANCE = GLYPH_WIDTH + 1;

const GLYPHS: Record<string, string> = {
  A: '.#. #.# ### #.# #.#',
  B: '##. #.# ##. #.# ##.',
  C: '.## #.. #.. #.. .##',
  D: '##. #.# #.# #.# ##.',
  E: '### #.. ##. #.. ###',
  F: '### #.. ##. #.. #..',
  G: '.## #.. #.# #.# .##',
  H: '#.# #.# ### #.# #.#',
  I: '### .#. .#. .#. ###',
  J: '..# ..# ..# #.# .#.',
  K: '#.# #.# ##. #.# #.#',
  L: '#.. #.. #.. #.. ###',
  M: '#.# ### ### #.# #.#',
  N: '##. #.# #.# #.# #.#',
  O: '.#. #.# #.# #.# .#.',
  P: '##. #.# ##. #.. #..',
  Q: '.#. #.# #.# ##. .##',
  R: '##. #.# ##. #.# #.#',
  S: '.## #.. .#. ..# ##.',
  T: '### .#. .#. .#. .#.',
  U: '#.# #.# #.# #.# ###',
  V: '#.# #.# #.# #.# .#.',
  W: '#.# #.# ### ### #.#',
  X: '#.# #.# .#. #.# #.#',
  Y: '#.# #.# .#. .#. .#.',
  Z: '### ..# .#. #.. ###',
  '0': '### #.# #.# #.# ###',
  '1': '.#. ##. .#. .#. ###',
  '2': '##. ..# .#. #.. ###',
  '3': '##. ..# .#. ..# ##.',
  '4': '#.# #.# ### ..# ..#',
  '5': '### #.. ##. ..# ##.',
  '6': '.## #.. ### #.# ###',
  '7': '### ..# .#. .#. .#.',
  '8': '### #.# ### #.# ###',
  '9': '### #.# ### ..# ##.',
  ' ': '... ... ... ... ...',
  '.': '... ... ... ... .#.',
  ',': '... ... ... .#. #..',
  '!': '.#. .#. .#. ... .#.',
  '?': '##. ..# .#. ... .#.',
  "'": '.#. .#. ... ... ...',
  '-': '... ... ### ... ...',
  ':': '... .#. ... .#. ...',
  '/': '..# ..# .#. #.. #..',
  '&': '.#. #.# .#. #.# .##',
  '+': '... .#. ### .#. ...',
  '(': '.#. #.. #.. #.. .#.',
  ')': '.#. ..# ..# ..# .#.',
  '…': '... ... ... ... #.#',
};

/** Text the sign can show: uppercase, unknown characters replaced. */
export function normalizeSignText(text: string): string {
  return [...text.toUpperCase()].map((ch) => (ch in GLYPHS ? ch : ch.trim() === '' ? ' ' : '?')).join('');
}

/** Truncates `text` to at most `maxChars`, ending with an ellipsis when cut. */
export function truncateSignText(text: string, maxChars: number): string {
  const chars = [...normalizeSignText(text.trim())];
  if (chars.length <= maxChars) return chars.join('');
  if (maxChars <= 1) return chars.slice(0, Math.max(0, maxChars)).join('');
  return (
    chars
      .slice(0, maxChars - 1)
      .join('')
      .trimEnd() + '…'
  );
}

/** Pixel width of `text` in font pixels (no trailing spacing). */
export function textWidth(text: string): number {
  const n = [...text].length;
  return n === 0 ? 0 : n * GLYPH_ADVANCE - 1;
}

/** Calls `plot(x, y)` for every lit pixel of `text`, with (x, y) from the top-left. */
export function forEachTextPixel(text: string, plot: (x: number, y: number) => void): void {
  let cursor = 0;
  for (const ch of text) {
    const rows = (GLYPHS[ch] ?? GLYPHS['?']!).split(' ');
    rows.forEach((row, y) => {
      for (let x = 0; x < GLYPH_WIDTH; x++) {
        if (row[x] === '#') plot(cursor + x, y);
      }
    });
    cursor += GLYPH_ADVANCE;
  }
}
