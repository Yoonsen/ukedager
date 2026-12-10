import { buildWeekdayCorpus, fetchTrends, runPool, type MultiTrendResponse } from './api';
import { WEEKDAYS } from './weekdays';

export interface WeekdayCorpus {
  weekday: number;
  token: string;
  size: number;
}

export interface CorpusSet {
  yearFrom: number;
  yearTo: number;
  corpora: WeekdayCorpus[];
  /** Documents and tokens per weekday and year (from a year count of a very common word). */
  coverage: MultiTrendResponse;
  /** Tokens per weekday over the whole span. */
  tokens: number[];
}

/** The word whose yearly count gives documents and tokens per year (it is in practically every newspaper). */
const COVERAGE_WORD = 'og';

export const MIN_YEAR = 1763;
export const MAX_YEAR = 2026;

export async function buildCorpusSet(yearFrom: number, yearTo: number, signal?: AbortSignal): Promise<CorpusSet> {
  const corpora: WeekdayCorpus[] = new Array(7);
  await runPool(
    WEEKDAYS.map((wd) => async () => {
      const r = await buildWeekdayCorpus(wd, yearFrom, yearTo, signal);
      corpora[wd - 1] = { weekday: wd, token: r.corpusToken, size: r.size };
    }),
    3,
    signal
  );
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const coverage = await fetchTrends(
    COVERAGE_WORD,
    corpora.map((c) => c.token),
    yearFrom,
    yearTo,
    signal
  );
  const tokens = coverage.corpora.map((c) => c.tokens);
  return { yearFrom, yearTo, corpora, coverage, tokens };
}

/** Documents per year for one weekday (index 0 = Monday). */
export function booksPerYear(set: CorpusSet, dayIndex: number): Map<number, number> {
  const m = new Map<number, number>();
  for (const r of set.coverage.corpora[dayIndex]?.rows ?? []) m.set(r.year, r.books);
  return m;
}

/** Sunday is small when it has under a fifth of the median of the other days. */
export function sundayShare(set: CorpusSet): number {
  const others = set.corpora
    .slice(0, 6)
    .map((c) => c.size)
    .sort((a, b) => a - b);
  const median = (others[2] + others[3]) / 2;
  return median > 0 ? set.corpora[6].size / median : 1;
}
