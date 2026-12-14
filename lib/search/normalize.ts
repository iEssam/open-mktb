export interface Folded {
  text: string;
  /** For every character of `text`, where it starts and ends in the original string (UTF-16 offsets). */
  starts: number[];
  ends: number[];
}

const MARKS = /[̀-ًͯ-ٰٟۖ-ۭـ]/u;
const ARABIC_LETTERS: Record<string, string> = {
  "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا",
  "ى": "ي", "ئ": "ي", "ی": "ي",
  "ؤ": "و",
  "ة": "ه",
  "ک": "ك",
};

function foldCodePoint(char: string): string {
  const code = char.codePointAt(0)!;
  if (code >= 0x660 && code <= 0x669) return String(code - 0x660);
  if (code >= 0x6f0 && code <= 0x6f9) return String(code - 0x6f0);
  return ARABIC_LETTERS[char] ?? char.toLowerCase();
}

/**
 * Makes two spellings of the same word compare equal: case, Latin accents, Arabic diacritics and tatweel are dropped,
 * alef/yeh/teh-marbuta variants and Arabic-Indic digits are unified, and runs of whitespace become one space.
 * Offsets back into the original string are kept so a match can be highlighted where it was typed.
 */
export function fold(input: string): Folded {
  let text = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const char of input) {
    const start = offset;
    offset += char.length;
    if (/\s/u.test(char)) {
      if (text && !text.endsWith(" ")) { text += " "; starts.push(start); ends.push(offset); }
      continue;
    }
    for (const part of char.normalize("NFD")) {
      if (MARKS.test(part)) continue;
      const folded = foldCodePoint(part);
      for (let i = 0; i < folded.length; i++) { starts.push(start); ends.push(offset); }
      text += folded;
    }
  }
  if (text.endsWith(" ")) { text = text.slice(0, -1); starts.pop(); ends.pop(); }
  return { text, starts, ends };
}

export const foldText = (input: string): string => fold(input).text;

/** Merges matched character positions of a folded string into ranges of the original string. */
export function highlightRanges(folded: Folded, indices: readonly number[]): [number, number][] {
  const ranges: [number, number][] = [];
  let previous = -2;
  for (const index of [...indices].sort((a, b) => a - b)) {
    const start = folded.starts[index];
    const end = folded.ends[index];
    if (start === undefined || end === undefined) continue;
    const last = ranges[ranges.length - 1];
    // Letters next to each other in the folded text are one run, even if diacritics sat between them in the original.
    if (last && (start <= last[1] || index === previous + 1)) last[1] = Math.max(last[1], end);
    else ranges.push([start, end]);
    previous = index;
  }
  return ranges;
}
