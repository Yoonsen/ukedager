import { useMemo, useRef, useState } from 'react';
import { ApiError, buildWeekdayCorpus, fetchVocab, runPool } from '../api';
import { booksPerYear, sundayShare, type CorpusSet } from '../corpora';
import { downloadCsv, formatNumber } from '../format';
import { mergeChunks, planYearChunks, typicalWords, type MergedVocab, type TypicalWord, type VocabChunk } from '../stats';
import { WEEKDAY_NAMES } from '../weekdays';
import { Pending } from './Pending';

interface Props {
  set: CorpusSet;
}

/** /vocab takes at most 50 000 documents per call; keep a margin. */
const MAX_DOCS_PER_CALL = 48_000;
const OVERVIEW_ROWS = 12;

type SortKey = 'z' | 'pmi';

interface Job {
  weekday: number;
  from: number;
  to: number;
  books: number;
}

export function TypicalView({ set }: Props) {
  const [topN, setTopN] = useState(50_000);
  const [priorScale, setPriorScale] = useState(0.1);
  const [lettersOnly, setLettersOnly] = useState(true);
  const [minCount, setMinCount] = useState(20);
  const [day, setDay] = useState(6);
  const [sortKey, setSortKey] = useState<SortKey>('z');
  const [reverse, setReverse] = useState(false);
  const [rowsShown, setRowsShown] = useState(50);
  const [merged, setMerged] = useState<{ key: string; m: MergedVocab } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; startedAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const jobs = useMemo(() => {
    const out: Job[] = [];
    for (let d = 0; d < 7; d++) {
      for (const c of planYearChunks(booksPerYear(set, d), set.yearFrom, set.yearTo, MAX_DOCS_PER_CALL))
        out.push({ weekday: d + 1, from: c.from, to: c.to, books: c.books });
    }
    return out;
  }, [set]);

  const key = `${set.yearFrom}-${set.yearTo}-${topN}`;
  const m = merged?.key === key ? merged.m : null;

  const run = async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setError(null);
    const startedAt = performance.now();
    setProgress({ done: 0, total: jobs.length, startedAt });
    const chunks: VocabChunk[] = [];
    let done = 0;
    // One chunk: a corpus for the weekday and year range, then its word list. Split if still too large.
    const fetchChunk = async (wd: number, from: number, to: number): Promise<void> => {
      const c = await buildWeekdayCorpus(wd, from, to, ac.signal);
      if (c.size === 0) return;
      if (c.size > 50_000) {
        if (from === to) throw new Error(`${WEEKDAY_NAMES[wd - 1]} ${from} har ${c.size} aviser, flere enn /vocab tar i ett kall.`);
        const mid = Math.floor((from + to) / 2);
        await fetchChunk(wd, from, mid);
        await fetchChunk(wd, mid + 1, to);
        return;
      }
      try {
        const v = await fetchVocab(c.corpusToken, topN, ac.signal);
        chunks.push({ weekday: wd, yearFrom: from, yearTo: to, books: v.books, tokens: v.tokens, types: v.types, words: v.words, tf: v.tf });
      } catch (e) {
        if (e instanceof ApiError && e.status === 413 && from < to) {
          const mid = Math.floor((from + to) / 2);
          await fetchChunk(wd, from, mid);
          await fetchChunk(wd, mid + 1, to);
        } else throw e;
      }
    };
    try {
      await runPool(
        jobs.map((j) => async () => {
          await fetchChunk(j.weekday, j.from, j.to);
          done++;
          setProgress({ done, total: jobs.length, startedAt });
        }),
        2,
        ac.signal
      );
      if (ac.signal.aborted) return;
      setMerged({ key, m: mergeChunks(chunks) });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      if (abortRef.current === ac) setProgress(null);
    }
  };

  const alpha0 = m ? priorScale * Math.min(...m.tokens.filter((t) => t > 0)) : 0;
  const perDay = useMemo(() => {
    if (!m) return null;
    return [1, 2, 3, 4, 5, 6, 7].map((wd) => typicalWords(m, wd, { alpha0, lettersOnly, minCountDay: minCount }));
  }, [m, alpha0, lettersOnly, minCount]);

  const sorted = (list: TypicalWord[], k: SortKey, rev: boolean) =>
    [...list].sort((a, b) => (rev ? a[k] - b[k] : b[k] - a[k]));

  const share = sundayShare(set);
  const detail = perDay ? sorted(perDay[day - 1], sortKey, reverse) : [];

  const csv = () => {
    if (!perDay) return;
    const rows: (string | number)[][] = [['weekday', 'word', 'z', 'log_odds', 'pmi_bits', 'count_day', 'count_rest', 'per_million_day', 'per_million_rest']];
    perDay.forEach((list, d) => {
      for (const w of sorted(list, 'z', false).slice(0, 500))
        rows.push([WEEKDAY_NAMES[d], w.word, w.z, w.delta, w.pmi, w.countDay, w.countRest, w.perMillionDay, w.perMillionRest]);
    });
    downloadCsv(`ukedager_typiske_ord_${set.yearFrom}-${set.yearTo}.csv`, rows);
  };

  return (
    <section className="view">
      <p className="lead">
        Hvilke ord skiller en ukedag fra resten av uka? Hver dag sammenlignes med de seks andre samlet, med log-odds og
        informativ Dirichlet-prior (Monroe, Colaresi og Quinn 2008, «Fightin' Words»). Listene sorteres etter z-verdi.
        PMI vises ved siden av som et enklere mål.
      </p>

      <details className="settings">
        <summary>Innstillinger</summary>
        <div className="settings-grid">
          <label>
            Ord per ordliste (topN)
            <select value={topN} onChange={(e) => setTopN(Number(e.target.value))}>
              <option value={20000}>20 000</option>
              <option value={50000}>50 000</option>
              <option value={100000}>100 000</option>
            </select>
          </label>
          <label>
            Priorens styrke (α₀)
            <select value={priorScale} onChange={(e) => setPriorScale(Number(e.target.value))}>
              <option value={0.01}>svak: 1 % av den minste dagen</option>
              <option value={0.1}>middels: 10 % av den minste dagen</option>
              <option value={1}>sterk: 100 % av den minste dagen</option>
            </select>
          </label>
          <label>
            Minst antall treff på dagen
            <select value={minCount} onChange={(e) => setMinCount(Number(e.target.value))}>
              <option value={5}>5</option>
              <option value={20}>20</option>
              <option value={100}>100</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={lettersOnly} onChange={(e) => setLettersOnly(e.target.checked)} />
            Bare ord av bokstaver (uten tall og tegn)
          </label>
        </div>
        <p className="caption">
          Ordlistene hentes med <code>/vocab</code>, som tar høyst 50 000 aviser per kall. Hvert ukedagskorpus deles derfor
          i biter på noen år, og listene legges sammen her. Hver bit gir bare de {formatNumber(topN)} vanligste formene. Et
          ord er med bare når det er blant dem i alle bitene som ble kuttet, så alle tall i tabellene er eksakte. Sjeldne
          ord faller dermed ut; øk topN for å få med flere.
        </p>
      </details>

      <div className="toolbar">
        <button className="primary" onClick={run} disabled={!!progress}>
          {progress ? `Henter ordlister … ${progress.done} av ${progress.total}` : m ? 'Hent ordlistene på nytt' : 'Hent ordlister'}
        </button>
        {progress && <button onClick={() => abortRef.current?.abort()}>Avbryt</button>}
        <span className="muted">
          {jobs.length} biter: {jobs.length} korpuskall og {jobs.length} ordlistekall.
          {jobs.length > 40 && ' Det kan ta flere minutter første gang.'}
        </span>
      </div>
      {progress && (
        <Pending
          label="Henter ordlister"
          detail={`${progress.done} av ${progress.total} biter ferdige${progress.done === 0 ? '; et kaldt kall kan ta et halvt minutt' : ''}`}
          startedAt={progress.startedAt}
        />
      )}
      {error && <p className="error">{error}</p>}

      {share < 0.2 && m && (
        <p className="warning">
          Søndag bygger på bare {formatNumber(set.corpora[6].size)} aviser, {formatNumber(share * 100, 1)} % av en vanlig
          dag. Prioren trekker ord med lite data mot gjennomsnittet for hele uka, så et ord må være mye vanligere om
          søndagen for å komme høyt. Når søndag likevel får høye z-verdier, kommer det ofte av at noen få titler preger
          hele dagen. PMI har ingen slik demping og bør leses med forsiktighet for søndag.
        </p>
      )}

      {m && perDay && (
        <>
          <p className="caption">
            {formatNumber(m.words.length)} ord med eksakte tall fra {m.chunks} biter ({m.truncatedChunks} kuttet ved
            topN); {formatNumber(m.dropped)} sjeldnere former er utelatt. α₀ = {formatNumber(alpha0)} ord.
          </p>
          <h3>Mest typisk for hver dag (z)</h3>
          <div className="overview">
            {perDay.map((list, d) => (
              <div key={d} className={`overview-col${d + 1 === day ? ' active' : ''}`}>
                <button className="overview-head" onClick={() => setDay(d + 1)}>
                  <span className="swatch" style={{ background: `var(--s${d + 1})` }} />
                  {WEEKDAY_NAMES[d]}
                </button>
                <ol>
                  {sorted(list, 'z', false)
                    .slice(0, OVERVIEW_ROWS)
                    .map((w) => (
                      <li key={w.word} title={`z = ${formatNumber(w.z, 1)}`}>
                        <span>{w.word}</span>
                        <span className="num muted">{formatNumber(w.z, 0)}</span>
                      </li>
                    ))}
                </ol>
              </div>
            ))}
          </div>

          <h3>
            {WEEKDAY_NAMES[day - 1]} mot resten av uka
          </h3>
          <div className="toolbar">
            <div className="segmented">
              {WEEKDAY_NAMES.map((n, d) => (
                <button key={n} className={d + 1 === day ? 'on' : ''} onClick={() => setDay(d + 1)}>
                  {n}
                </button>
              ))}
            </div>
            <label className="inline">
              Sorter etter
              <select value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}>
                <option value="z">z (log-odds med prior)</option>
                <option value="pmi">PMI</option>
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={reverse} onChange={(e) => setReverse(e.target.checked)} />
              Minst typiske først
            </label>
            <button onClick={csv}>Last ned CSV</button>
          </div>
          <table className="data">
            <thead>
              <tr>
                <th className="num">#</th>
                <th>Ord</th>
                <th className="num">z</th>
                <th className="num">Log-odds</th>
                <th className="num">PMI (bit)</th>
                <th className="num">Per mill. {WEEKDAY_NAMES[day - 1]}</th>
                <th className="num">Per mill. resten</th>
                <th className="num">Treff {WEEKDAY_NAMES[day - 1]}</th>
              </tr>
            </thead>
            <tbody>
              {detail.slice(0, rowsShown).map((w, i) => (
                <tr key={w.word}>
                  <td className="num muted">{i + 1}</td>
                  <td>{w.word}</td>
                  <td className="num">{formatNumber(w.z, 1)}</td>
                  <td className="num">{formatNumber(w.delta, 2)}</td>
                  <td className="num">{formatNumber(w.pmi, 2)}</td>
                  <td className="num">{formatNumber(w.perMillionDay, 2)}</td>
                  <td className="num">{formatNumber(w.perMillionRest, 2)}</td>
                  <td className="num">{formatNumber(w.countDay)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {detail.length > rowsShown && (
            <button className="more" onClick={() => setRowsShown((n) => n + 100)}>
              Vis flere
            </button>
          )}
        </>
      )}
    </section>
  );
}
