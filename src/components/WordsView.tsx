import { useState } from 'react';
import { fetchCounts, runPool, type CountsResponse } from '../api';
import type { CorpusSet } from '../corpora';
import { downloadCsv, formatNumber, parseWords } from '../format';
import { poissonInterval } from '../stats';
import { SERIES_COLORS, WEEKDAY_NAMES } from '../weekdays';
import { Pending } from './Pending';
import { WeekBarChart, type BarSeries } from './WeekBarChart';

type Metric = 'perMillion' | 'docShare';

interface Props {
  set: CorpusSet;
}

const MAX_WORDS = 7;

export function WordsView({ set }: Props) {
  const [input, setInput] = useState('vold');
  const [metric, setMetric] = useState<Metric>('perMillion');
  const [result, setResult] = useState<{ words: string[]; unknown: string[]; perDay: CountsResponse[] } | null>(null);
  const [busy, setBusy] = useState<{ startedAt: number; words: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);

  const run = async () => {
    const words = parseWords(input).slice(0, MAX_WORDS);
    if (!words.length) return;
    setBusy({ startedAt: performance.now(), words });
    setError(null);
    try {
      const perDay: CountsResponse[] = new Array(7);
      await runPool(
        set.corpora.map((c, i) => async () => {
          perDay[i] = await fetchCounts(c.token, words, undefined);
        }),
        3
      );
      setResult({ words, unknown: perDay[0].unknownWords ?? [], perDay });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const series: BarSeries[] = [];
  if (result) {
    result.words.forEach((w, wi) => {
      if (result.unknown.includes(w)) return;
      series.push({
        label: w,
        color: SERIES_COLORS[wi % SERIES_COLORS.length],
        values: result.perDay.map((r) => {
          const idx = r.words.indexOf(w);
          const tf = idx >= 0 ? r.tf[idx] : 0;
          const df = idx >= 0 ? r.df[idx] : 0;
          if (metric === 'perMillion') {
            const [lo, hi] = poissonInterval(tf, r.tokens);
            return { v: (tf / r.tokens) * 1e6, lo, hi, count: tf };
          }
          // Share of newspapers with the word; binomial (Wilson) 95 % interval.
          const n = r.books;
          const p = n ? df / n : 0;
          const z = 1.96;
          const den = 1 + (z * z) / n;
          const c = (p + (z * z) / (2 * n)) / den;
          const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
          return { v: p * 100, lo: Math.max(0, (c - h) * 100), hi: (c + h) * 100, count: df };
        }),
      });
    });
  }

  const csv = () => {
    if (!result) return;
    const rows: (string | number)[][] = [['word', 'weekday', 'tf', 'df', 'tokens', 'newspapers', 'per_million', 'newspaper_share']];
    for (const w of result.words)
      result.perDay.forEach((r, d) => {
        const i = r.words.indexOf(w);
        const tf = i >= 0 ? r.tf[i] : 0;
        const df = i >= 0 ? r.df[i] : 0;
        rows.push([w, WEEKDAY_NAMES[d], tf, df, r.tokens, r.books, (tf / r.tokens) * 1e6, df / r.books]);
      });
    downloadCsv(`ukedager_ord_${set.yearFrom}-${set.yearTo}.csv`, rows);
  };

  return (
    <section className="view">
      <p className="lead">
        Skriv ett eller flere ord (høyst {MAX_WORDS}), skilt med komma eller mellomrom. Ordene telles som de står, uten
        hensyn til store og små bokstaver.
      </p>
      <form
        className="toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input className="text-input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="vold, krig" />
        <button type="submit" className="primary" disabled={!!busy}>
          {busy ? 'Teller …' : 'Tell'}
        </button>
        <label className="inline">
          Mål
          <select value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
            <option value="perMillion">treff per million ord</option>
            <option value="docShare">andel aviser med ordet (%)</option>
          </select>
        </label>
      </form>
      {busy && (
        <Pending
          label={`Teller ${busy.words.map((w) => `«${w}»`).join(', ')} i sju ukedagskorpus`}
          detail="første gang tar det ofte noen sekunder"
          startedAt={busy.startedAt}
        />
      )}
      {error && <p className="error">{error}</p>}
      {result && result.unknown.length > 0 && (
        <p className="note">Finnes ikke i ordlisten: {result.unknown.join(', ')}</p>
      )}
      {result && series.length > 0 && (
        <div className={busy ? 'stale' : undefined}>
          <WeekBarChart
            title={`${series.map((s) => `«${s.label}»`).join(', ')} per ukedag, aviser ${set.yearFrom}–${set.yearTo}`}
            series={series}
            yLabel={metric === 'perMillion' ? 'per million ord' : '% av avisene'}
          />
          <p className="caption">
            Strekene viser et 95 %-intervall ({metric === 'perMillion' ? 'Poisson' : 'Wilson'}). Ord klumper seg i
            aviser, så den reelle usikkerheten er større enn strekene viser. Det gjelder særlig søndag, som har få aviser.
          </p>
          <div className="row-actions">
            <button onClick={() => setShowTable((v) => !v)}>{showTable ? 'Skjul tabell' : 'Vis tabell'}</button>
            <button onClick={csv}>Last ned CSV</button>
          </div>
          {showTable && (
            <table className="data">
              <thead>
                <tr>
                  <th>Ord</th>
                  <th>Ukedag</th>
                  <th className="num">Treff</th>
                  <th className="num">Per million</th>
                  <th className="num">Aviser med ordet</th>
                  <th className="num">Andel aviser</th>
                </tr>
              </thead>
              <tbody>
                {result.words.flatMap((w) =>
                  result.perDay.map((r, d) => {
                    const i = r.words.indexOf(w);
                    const tf = i >= 0 ? r.tf[i] : 0;
                    const df = i >= 0 ? r.df[i] : 0;
                    return (
                      <tr key={w + d}>
                        <td>{w}</td>
                        <td>{WEEKDAY_NAMES[d]}</td>
                        <td className="num">{formatNumber(tf)}</td>
                        <td className="num">{formatNumber((tf / r.tokens) * 1e6, 2)}</td>
                        <td className="num">{formatNumber(df)}</td>
                        <td className="num">{formatNumber((df / r.books) * 100, 1)} %</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
