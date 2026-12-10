/**
 * Merging per-chunk word lists from /vocab, and the two measures of how typical a word is of a weekday:
 * log-odds with an informative Dirichlet prior (Monroe, Colaresi & Quinn 2008, "Fightin' Words"), each day
 * against the rest, and PMI(word, day).
 */

/** One /vocab answer for one weekday and a range of years (at most 50 000 documents). */
export interface VocabChunk {
  weekday: number; // 1..7
  yearFrom: number;
  yearTo: number;
  books: number;
  tokens: number;
  /** Forms with a row in the chunk before the topN cut. */
  types: number;
  words: string[];
  tf: number[];
}

export interface MergedVocab {
  words: string[];
  /** counts[i * 7 + (weekday - 1)]: exact tf of words[i] on that weekday. */
  counts: Float64Array;
  /** Tokens per weekday (all tokens, also forms outside the lists). */
  tokens: number[];
  books: number[];
  chunks: number;
  truncatedChunks: number;
  /** Forms seen in some list but left out because they fell below the cut in at least one truncated chunk. */
  dropped: number;
}

/**
 * Sums the chunk lists per weekday. A list cut by topN gives no count for forms below its cut, so a form
 * enters the result only when it is in every cut list; missing from a list that was not cut means 0.
 * The counts of the forms kept are therefore exact.
 */
export function mergeChunks(chunks: VocabChunk[]): MergedVocab {
  const tokens = [0, 0, 0, 0, 0, 0, 0];
  const books = [0, 0, 0, 0, 0, 0, 0];
  const truncated = chunks.filter((c) => c.types > c.words.length).length;
  const acc = new Map<string, { c: number[]; inCut: number }>();
  for (const ch of chunks) {
    const d = ch.weekday - 1;
    tokens[d] += ch.tokens;
    books[d] += ch.books;
    const cut = ch.types > ch.words.length;
    for (let i = 0; i < ch.words.length; i++) {
      const w = ch.words[i];
      let e = acc.get(w);
      if (!e) {
        e = { c: [0, 0, 0, 0, 0, 0, 0], inCut: 0 };
        acc.set(w, e);
      }
      e.c[d] += ch.tf[i];
      if (cut) e.inCut++;
    }
  }
  const words: string[] = [];
  const rows: number[][] = [];
  let dropped = 0;
  for (const [w, e] of acc) {
    if (e.inCut === truncated) {
      words.push(w);
      rows.push(e.c);
    } else dropped++;
  }
  const counts = new Float64Array(words.length * 7);
  rows.forEach((r, i) => counts.set(r, i * 7));
  return { words, counts, tokens, books, chunks: chunks.length, truncatedChunks: truncated, dropped };
}

export interface TypicalWord {
  word: string;
  /** Log-odds ratio day vs rest, with the prior. */
  delta: number;
  z: number;
  /** log2 of p(word | day) / p(word). */
  pmi: number;
  countDay: number;
  countRest: number;
  perMillionDay: number;
  perMillionRest: number;
}

export interface TypicalOptions {
  /** Prior strength α0 in tokens. */
  alpha0: number;
  /** Only forms made of letters (drops numbers, punctuation and most OCR noise). */
  lettersOnly: boolean;
  /** Lowest count on the day for a word to be listed (mostly matters for PMI). */
  minCountDay: number;
}

const LETTERS = /^\p{L}+(-\p{L}+)*$/u;

/**
 * Monroe et al. (2008), eq. 16 and 18: with pooled background frequencies as the prior,
 * α_w = α0 · (Σ_d y_wd) / (Σ_d n_d),
 * δ_w = log((y_i + α_w) / (n_i + α0 − y_i − α_w)) − log((y_r + α_w) / (n_r + α0 − y_r − α_w)),
 * σ²_w ≈ 1/(y_i + α_w) + 1/(y_r + α_w), z = δ/σ,
 * where i is the weekday and r the other six days pooled.
 * The prior pulls words with little evidence towards the background, which matters most for a small day
 * such as Sunday: its z-values stay modest unless the counts are large enough to carry them.
 */
export function typicalWords(m: MergedVocab, weekday: number, opt: TypicalOptions): TypicalWord[] {
  const d = weekday - 1;
  const nAll = m.tokens.reduce((a, b) => a + b, 0);
  const nDay = m.tokens[d];
  const nRest = nAll - nDay;
  const a0 = opt.alpha0;
  const out: TypicalWord[] = [];
  if (nDay <= 0 || nRest <= 0) return out;
  for (let i = 0; i < m.words.length; i++) {
    const w = m.words[i];
    if (opt.lettersOnly && !LETTERS.test(w)) continue;
    let total = 0;
    for (let k = 0; k < 7; k++) total += m.counts[i * 7 + k];
    const yDay = m.counts[i * 7 + d];
    const yRest = total - yDay;
    if (yDay < opt.minCountDay) continue;
    const aw = (a0 * total) / nAll;
    const delta =
      Math.log((yDay + aw) / (nDay + a0 - yDay - aw)) - Math.log((yRest + aw) / (nRest + a0 - yRest - aw));
    const z = delta / Math.sqrt(1 / (yDay + aw) + 1 / (yRest + aw));
    const pmi = Math.log2(yDay / nDay / (total / nAll));
    out.push({
      word: w,
      delta,
      z,
      pmi,
      countDay: yDay,
      countRest: yRest,
      perMillionDay: (yDay / nDay) * 1e6,
      perMillionRest: (yRest / nRest) * 1e6,
    });
  }
  return out;
}

/** 95 % interval for a rate per million under a Poisson model (a lower bound on the real uncertainty). */
export function poissonInterval(count: number, tokens: number): [number, number] {
  if (tokens <= 0) return [0, 0];
  const lo = count > 0 ? Math.max(0, count - 1.96 * Math.sqrt(count)) : 0;
  const hi = count + 1.96 * Math.sqrt(Math.max(count, 1));
  return [(lo / tokens) * 1e6, (hi / tokens) * 1e6];
}

/** Groups consecutive years into ranges of at most `max` documents. A year above `max` stays alone. */
export function planYearChunks(
  booksPerYear: Map<number, number>,
  yearFrom: number,
  yearTo: number,
  max: number
): { from: number; to: number; books: number }[] {
  // Aim for chunks of about equal size, so the topN cut lands at a similar frequency in each.
  let sum = 0;
  for (let y = yearFrom; y <= yearTo; y++) sum += booksPerYear.get(y) ?? 0;
  const target = sum / Math.max(1, Math.ceil(sum / max));
  const out: { from: number; to: number; books: number }[] = [];
  let cur: { from: number; to: number; books: number } | null = null;
  for (let y = yearFrom; y <= yearTo; y++) {
    const b = booksPerYear.get(y) ?? 0;
    if (b === 0) continue;
    if (cur && cur.books + b <= max && cur.books + b / 2 <= target) {
      cur.to = y;
      cur.books += b;
    } else {
      if (cur) out.push(cur);
      cur = { from: y, to: y, books: b };
    }
  }
  if (cur) out.push(cur);
  return out;
}

export function movingAverage(values: (number | null)[], width: number): (number | null)[] {
  if (width <= 1) return values;
  const h = Math.floor(width / 2);
  return values.map((own, i) => {
    if (own == null) return null;
    let s = 0;
    let n = 0;
    for (let j = i - h; j <= i + h; j++) {
      const v = values[j];
      if (v != null && j >= 0 && j < values.length) {
        s += v;
        n++;
      }
    }
    return n ? s / n : null;
  });
}
