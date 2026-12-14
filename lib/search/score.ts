import { fold, type Folded } from "./normalize";

export interface Match {
  score: number;
  /** Matched positions in the folded target. */
  indices: number[];
}

/** Subsequence matching is skipped for long text: it is the expensive kind and noisy there. */
const FUZZY_MAX_LENGTH = 90;

const isBoundary = (text: string, index: number) => index === 0 || !/[\p{L}\p{N}]/u.test(text[index - 1]);

function range(start: number, length: number) {
  return Array.from({ length }, (_, i) => start + i);
}

function matchToken(token: string, target: Folded): Match | null {
  const text = target.text;
  if (!token || !text) return null;
  if (text === token) return { score: 1000, indices: range(0, token.length) };
  if (text.startsWith(token)) return { score: 900 - Math.min(text.length - token.length, 60) * 0.5, indices: range(0, token.length) };
  let word = -1;
  let seen = 0;
  for (let i = text.indexOf(token); i !== -1; i = text.indexOf(token, i + 1)) {
    if (isBoundary(text, i)) { word = i; break; }
  }
  if (word !== -1) {
    for (let i = 0; i < word; i++) if (text[i] === " ") seen++;
    return { score: 800 - Math.min(seen * 12, 120), indices: range(word, token.length) };
  }
  const inside = text.indexOf(token);
  if (inside !== -1) return { score: 600 - Math.min(inside, 100) * 0.5, indices: range(inside, token.length) };
  if (token.length < 2 || text.length > FUZZY_MAX_LENGTH) return null;

  const indices: number[] = [];
  let at = 0;
  let gaps = 0;
  let bonus = 0;
  for (const char of token) {
    const found = text.indexOf(char, at);
    if (found === -1) return null;
    if (indices.length && found > indices[indices.length - 1] + 1) gaps += found - indices[indices.length - 1] - 1;
    if (isBoundary(text, found)) bonus += 12;
    indices.push(found);
    at = found + 1;
  }
  // Letters spread across a long title are a coincidence, not a typo or an abbreviation.
  if (indices[indices.length - 1] - indices[0] + 1 > token.length * 2 + 2) return null;
  const score = 300 - Math.min(gaps * 4, 160) + Math.min(bonus, 60) - Math.min(indices[0], 40);
  return { score: Math.max(score, 40), indices };
}

/**
 * Scores a folded query against one folded piece of text. Every word of the query has to match; matching is a
 * ladder from the whole text, through its start and the start of one of its words, to anywhere inside it, and
 * finally to the letters appearing in order (so "msg" finds "Messages"). Higher is better; null is no match.
 */
export function matchTokens(tokens: readonly string[], target: Folded): Match | null {
  if (!tokens.length) return null;
  let total = 0;
  const indices: number[] = [];
  for (const token of tokens) {
    const match = matchToken(token, target);
    if (!match) return null;
    total += match.score;
    indices.push(...match.indices);
  }
  return { score: total / tokens.length - target.text.length * 0.05, indices: [...new Set(indices)] };
}

export const tokenize = (query: string): string[] => fold(query).text.split(" ").filter(Boolean);
