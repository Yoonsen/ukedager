import { useState } from 'react';
import { fetchTrends, type MultiTrendResponse } from '../api';
import type { CorpusSet } from '../corpora';
import { downloadCsv, parseWords } from '../format';
import { movingAverage } from '../stats';
import { WEEKDAY_NAMES } from '../weekdays';
import { Pending } from './Pending';
import { LineChart } from './LineChart';

interface Props {
  set: CorpusSet;
}

export function TrendsView({ set }: Props) {
  const [input, setInput] = useState('vold');
  const [smooth, setSmooth] = useState(3);
  const [minPapers, setMinPapers] = useState(20);
  const [result, setResult] = useState<{ word: string; data: MultiTrendResponse; ms: number } | null>(null);
  const [busy, setBusy] = useState<{ startedAt: number; word: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    const word = parseWords(input)[0];
    if (!word) return;
    const t0 = performance.now();
    setBusy({ startedAt: t0, word });
    setError(null);
    try {
      const data = await fetchTrends(
        word,
        set.corpora.map((c) => c.token),
        set.yearFrom,
        set.yearTo
      );
      setResult({ word, data, ms: Math.round(performance.now() - t0) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const years: number[] = [];
  for (let y = set.yearFrom; y <= set.yearTo; y++) years.push(y);

  // Years with few newspapers on a day give noisy rates: they are left out (gaps in the line).
  const papers = (d: number, y: number) =>
    set.coverage.corpora[d]?.rows.find((r) => r.year === y)?.books ?? 0;

  const series =
    result?.data.corpora.map((c, d) => {
      const byYear = new Map(c.rows.map((r) => [r.year, r]));
      const raw = years.map((y) => {
        if (papers(d, y) < minPapers) return null;
        const r = byYear.get(y);
        if (r) return r.perMillion;
        // No row: no hit that year. The coverage tells whether the day had newspapers.
        return 0;
      });
      return { label: WEEKDAY_NAMES[d], color: `var(--s${d + 1})`, values: movingAverage(raw, smooth) };
    }) ?? [];

  const csv = () => {
    if (!result) return;
    const rows: (string | number)[][] = [['word', 'weekday', 'year', 'hits', 'newspapers_with_word', 'newspapers', 'tokens', 'per_million']];
    result.data.corpora.forEach((c, d) => {
      for (const r of c.rows) rows.push([result.word, WEEKDAY_NAMES[d], r.year, r.total, r.docs, r.books, r.tokens, r.perMillion]);
    });
    downloadCsv(`ukedager_trend_${result.word}_${set.yearFrom}-${set.yearTo}.csv`, rows);
  };

  return (
    <section className="view">
      <p className="lead">Ett ord, sju linjer: treff per million ord per år for hver ukedag, i ett kall.</p>
      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input className="text-input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="vold" />
        <button type="submit" className="primary" disabled={!!busy}>
          {busy ? 'Henter …' : 'Vis trend'}
        </button>
        <label className="inline">
          Glatting
          <select value={smooth} onChange={(e) => setSmooth(Number(e.target.value))}>
            <option value={1}>ingen</option>
            <option value={3}>3 år</option>
            <option value={5}>5 år</option>
            <option value={11}>11 år</option>
          </select>
        </label>
        <label className="inline">
          Hopp over år med under
          <select value={minPapers} onChange={(e) => setMinPapers(Number(e.target.value))}>
            <option value={1}>1</option>
            <option value={20}>20</option>
            <option value={100}>100</option>
          </select>
          aviser
        </label>
      </form>
      {busy && (
        <Pending label={`Henter trenden for «${busy.word}» i sju ukedagskorpus`} startedAt={busy.startedAt} />
      )}
      {error && <p className="error">{error}</p>}
      {result && (
        <div className={busy ? 'stale' : undefined}>
          <LineChart
            title={`«${result.word}» per ukedag, ${set.yearFrom}–${set.yearTo}${smooth > 1 ? `, glidende snitt over ${smooth} år` : ''}`}
            years={years}
            series={series}
            yLabel="per million ord"
            digits={2}
          />
          <p className="caption">
            Hentet på {result.ms} ms. Hull i en linje betyr at dagen hadde færre enn {minPapers} aviser det året.
          </p>
          <div className="row-actions">
            <button onClick={csv}>Last ned CSV</button>
          </div>
        </div>
      )}
    </section>
  );
}
