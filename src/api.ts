/**
 * Calls to the corpus engine. The fetch pattern, session cache and 503 handling follow neo-dhlab's src/api.ts.
 * Set VITE_API_BASE to point the app at another instance.
 */
export const API_BASE: string = (
  (import.meta.env.VITE_API_BASE as string | undefined) || 'https://api.nb.no/dhlab/imag/ft_bok'
).replace(/\/+$/, '');

export const DOCTYPE = ['digavis'];

// ---------- Session cache ----------
// Every POST endpoint is deterministic for a given body, so the same call never needs a second round trip.
// Keyed by a hash of URL + body so long corpus tokens do not end up as Map keys. LRU above a size budget.
const RESPONSE_CACHE = new Map<string, string>();
const RESPONSE_CACHE_MAX_CHARS = 40_000_000;
let responseCacheChars = 0;

function cyrb53(str: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

function cacheKey(url: string, bodyJson: string): string {
  const s = url + '\n' + bodyJson;
  return `${s.length}:${cyrb53(s, 1)}:${cyrb53(s, 2)}`;
}

function remember(key: string, text: string): void {
  if (text.length > RESPONSE_CACHE_MAX_CHARS / 8) return;
  const old = RESPONSE_CACHE.get(key);
  if (old !== undefined) responseCacheChars -= old.length;
  RESPONSE_CACHE.delete(key);
  RESPONSE_CACHE.set(key, text);
  responseCacheChars += text.length;
  for (const [k, v] of RESPONSE_CACHE) {
    if (responseCacheChars <= RESPONSE_CACHE_MAX_CHARS) break;
    RESPONSE_CACHE.delete(k);
    responseCacheChars -= v.length;
  }
}

// ---------- Busy server (503) ----------
export interface ServerBusyInfo {
  waitS: number;
  attempt: number;
}
type BusyListener = (info: ServerBusyInfo | null) => void;
const busyListeners = new Set<BusyListener>();
const MAX_BUSY_RETRIES = 4;
const DEFAULT_BUSY_WAIT_S = 10;

/** Called with the wait when a call is retried after 503, and with null once a call gets through. */
export function onServerBusy(listener: BusyListener): () => void {
  busyListeners.add(listener);
  return () => busyListeners.delete(listener);
}

function notifyBusy(info: ServerBusyInfo | null) {
  busyListeners.forEach((l) => l(info));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const id = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(id);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public detail: unknown
  ) {
    super(message);
  }
}

function friendlyError(status: number, detail: string): string {
  if (status === 413) return `For stort kall (413): ${detail}`;
  if (status === 400) return `Ugyldig kall (400): ${detail}`;
  if (status === 422) return `Parameter utenfor gyldig område (422): ${detail}`;
  if (status === 502 || status === 503 || status === 504)
    return `Korpusmotoren er midlertidig utilgjengelig (${status}). Den startes ofte på nytt for tiden; prøv igjen om litt.`;
  return `Feil fra server (${status}): ${detail}`;
}

export async function post<T>(path: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const url = `${API_BASE}${path}`;
  const bodyJson = JSON.stringify(body);
  const key = cacheKey(url, bodyJson);
  const hit = RESPONSE_CACHE.get(key);
  if (hit !== undefined) {
    RESPONSE_CACHE.delete(key);
    RESPONSE_CACHE.set(key, hit);
    return JSON.parse(hit) as T;
  }

  let res: Response;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyJson,
        signal,
      });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      // Network error, often a restart of the backend: wait once and try again.
      if (attempt > MAX_BUSY_RETRIES) throw new Error('Fikk ikke kontakt med korpusmotoren. Prøv igjen om litt.');
      notifyBusy({ waitS: 5, attempt });
      await sleep(5000, signal);
      continue;
    }
    if (res.status !== 503 || attempt > MAX_BUSY_RETRIES) break;
    // Busy: the body says how long to wait (the Retry-After header is not readable across origins).
    let waitS = DEFAULT_BUSY_WAIT_S;
    try {
      const j = await res.json();
      const s = Number(j?.detail?.retryAfterS ?? res.headers.get('Retry-After'));
      if (Number.isFinite(s) && s > 0) waitS = Math.min(s, 60);
    } catch {
      // no JSON body: default wait
    }
    notifyBusy({ waitS, attempt });
    await sleep(waitS * 1000, signal);
  }
  notifyBusy(null);

  if (!res.ok) {
    let detail: unknown = res.statusText;
    let text = res.statusText;
    try {
      const j = await res.json();
      detail = j?.detail ?? detail;
      text = typeof j?.detail === 'string' ? j.detail : (j?.detail?.message ?? JSON.stringify(j?.detail));
    } catch {
      // ignore
    }
    throw new ApiError(res.status, friendlyError(res.status, text), detail);
  }
  const text = await res.text();
  remember(key, text);
  return JSON.parse(text) as T;
}

// ---------- Endpoints ----------

export interface CorpusResponse {
  corpusToken: string;
  size: number;
}

/** One newspaper corpus for an ISO weekday (1 = Monday) and a year span. */
export function buildWeekdayCorpus(
  weekday: number,
  yearFrom: number,
  yearTo: number,
  signal?: AbortSignal
): Promise<CorpusResponse> {
  return post<CorpusResponse>(
    '/corpus',
    {
      query: {
        and: [
          { k: 'doctype', v: 'digavis' },
          { k: 'weekday', v: String(weekday) },
          { k: 'year', from: yearFrom, to: yearTo },
        ],
      },
    },
    signal
  );
}

export interface CountsResponse {
  books: number;
  tokens: number;
  words: string[];
  tf: number[];
  df: number[];
  unknownWords: string[];
}

/** Summed tf/df for the given words in one corpus. No document cap when `words` is given. */
export function fetchCounts(corpusToken: string, words: string[], signal?: AbortSignal): Promise<CountsResponse> {
  return post<CountsResponse>('/counts', { by: 'corpus', words, corpusToken, doctype: DOCTYPE }, signal);
}

export interface YearRow {
  year: number;
  total: number;
  docs: number;
  /** Documents in the corpus that year (all of them, not only those with hits). */
  books: number;
  tokens: number;
  perMillion: number;
}

export interface MultiTrendResponse {
  corpora: { corpus: number; documents: number; total: number; tokens: number; rows: YearRow[] }[];
}

/** Yearly counts of one word in several corpora, in one call. */
export function fetchTrends(
  word: string,
  corpusTokens: string[],
  startYear: number,
  endYear: number,
  signal?: AbortSignal
): Promise<MultiTrendResponse> {
  return post<MultiTrendResponse>(
    '/near_query',
    { terms: [word], mode: 'year-count', corpusTokens, doctype: DOCTYPE, startYear, endYear },
    signal
  );
}

export interface VocabResponse {
  books: number;
  tokens: number;
  unmappedTf: number;
  /** Forms with a row before topN/minCount. */
  types: number;
  words: string[];
  tf: number[];
  df: number[];
}

/** The topN forms by tf in a corpus of at most 50 000 documents. */
export function fetchVocab(corpusToken: string, topN: number, signal?: AbortSignal): Promise<VocabResponse> {
  return post<VocabResponse>('/vocab', { corpusToken, topN, doctype: DOCTYPE }, signal);
}

/** Runs tasks with at most `limit` in flight; stops starting new ones when the signal aborts. */
export async function runPool(tasks: (() => Promise<void>)[], limit: number, signal?: AbortSignal): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length && !signal?.aborted) {
      const task = tasks[next++];
      await task();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
}
