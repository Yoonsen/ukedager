import { useEffect, useRef, useState } from 'react';
import { onServerBusy, type ServerBusyInfo } from './api';
import { buildCorpusSet, MAX_YEAR, MIN_YEAR, sundayShare, type CorpusSet } from './corpora';
import { formatNumber } from './format';
import { WEEKDAY_NAMES } from './weekdays';
import { LineChart } from './components/LineChart';
import { WordsView } from './components/WordsView';
import { TrendsView } from './components/TrendsView';
import { TypicalView } from './components/TypicalView';
import { Pending } from './components/Pending';

type Tab = 'words' | 'trends' | 'typical';

const TABS: { id: Tab; label: string }[] = [
  { id: 'words', label: 'Ord over uka' },
  { id: 'trends', label: 'Trender per ukedag' },
  { id: 'typical', label: 'Typiske ord' },
];

export default function App() {
  const [yearFrom, setYearFrom] = useState(1950);
  const [yearTo, setYearTo] = useState(1959);
  const [set, setSet] = useState<CorpusSet | null>(null);
  const [building, setBuilding] = useState<{ startedAt: number; from: number; to: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<ServerBusyInfo | null>(null);
  const [tab, setTab] = useState<Tab>('words');
  const [showCoverage, setShowCoverage] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => onServerBusy(setBusy), []);

  const build = async () => {
    const from = Math.max(MIN_YEAR, Math.min(yearFrom, yearTo));
    const to = Math.min(MAX_YEAR, Math.max(yearFrom, yearTo));
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBuilding({ startedAt: performance.now(), from, to });
    setError(null);
    try {
      setSet(await buildCorpusSet(from, to, ac.signal));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      if (abortRef.current === ac) setBuilding(null);
    }
  };

  useEffect(() => {
    build();
    // build once on start with the default span
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const share = set ? sundayShare(set) : 1;
  const totalDocs = set ? set.corpora.reduce((a, c) => a + c.size, 0) : 0;
  const years: number[] = [];
  if (set) for (let y = set.yearFrom; y <= set.yearTo; y++) years.push(y);

  return (
    <>
      {/* Top bar in Aubergine (NB design profile): it frames the app and stays out of the way of the work area. */}
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="https://www.nb.no/" title="Nasjonalbiblioteket">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 17 24" width="15" height="21" aria-hidden="true">
              <path d="M1.4 7.8c.6 0 1.1-.5 1.1-1.1s-.5-1-1.1-1C.8 5.7.3 6.2.3 6.8c0 .5.5 1 1.1 1zM12.2 23.7c.6 0 1.1-.5 1.1-1.1 0-.6-.5-1.1-1.1-1.1-.6 0-1.1.5-1.1 1.1 0 .7.5 1.1 1.1 1.1zM4.1.3v19.8h12.6V.3H4.1zm2.7 7.5c-.6 0-1.1-.5-1.1-1.1s.5-1.1 1.1-1.1c.6 0 1.1.5 1.1 1.1s-.5 1.1-1.1 1.1zm5.3 10.6c-.6 0-1.1-.5-1.1-1.1s.5-1.1 1.1-1.1 1.1.5 1.1 1.1-.5 1.1-1.1 1.1zm0-5.3c-.6 0-1.1-.5-1.1-1.1s.5-1.1 1.1-1.1 1.1.5 1.1 1.1-.5 1.1-1.1 1.1zm0-5.3c-.6 0-1.1-.5-1.1-1.1s.5-1.1 1.1-1.1 1.1.5 1.1 1.1-.5 1.1-1.1 1.1z" />
            </svg>
            <span className="brand-name">Nasjonalbiblioteket</span>
          </a>
          <span className="brand-app">DHLAB · Ukedager</span>
        </div>
      </header>
    <div className="app">
      <header className="masthead">
        <h1>Ukedagene i avisene</h1>
        <p className="muted">Hvordan skiller ukedagene seg fra hverandre i norske aviser?</p>
      </header>

      {busy && (
        <div className="busy" role="status">
          Korpusmotoren har mye å gjøre. Prøver igjen om {busy.waitS} s (forsøk {busy.attempt}).
        </div>
      )}

      <section className="corpus-panel">
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            build();
          }}
        >
          <label className="inline">
            Fra år
            <input
              type="number"
              className="year"
              min={MIN_YEAR}
              max={MAX_YEAR}
              value={yearFrom}
              onChange={(e) => setYearFrom(Number(e.target.value))}
            />
          </label>
          <label className="inline">
            til
            <input
              type="number"
              className="year"
              min={MIN_YEAR}
              max={MAX_YEAR}
              value={yearTo}
              onChange={(e) => setYearTo(Number(e.target.value))}
            />
          </label>
          <button type="submit" className="primary" disabled={!!building}>
            {building ? 'Lager korpus …' : 'Lag sju korpus'}
          </button>
          {set && (
            <span className="muted">
              {set.yearFrom}–{set.yearTo}: {formatNumber(totalDocs)} aviser
            </span>
          )}
        </form>
        {building && (
          <Pending label={`Lager sju ukedagskorpus for ${building.from}–${building.to}`} startedAt={building.startedAt} />
        )}
        {error && <p className="error">{error}</p>}
        {set && (
          <>
            <table className="days">
              <thead>
                <tr>
                  <th />
                  {WEEKDAY_NAMES.map((n, d) => (
                    <th key={n} className="num">
                      <span className="swatch" style={{ background: `var(--s${d + 1})` }} />
                      {n}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Aviser</td>
                  {set.corpora.map((c) => (
                    <td key={c.weekday} className="num">
                      {formatNumber(c.size)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td>Millioner ord</td>
                  {set.tokens.map((t, d) => (
                    <td key={d} className="num">
                      {formatNumber(t / 1e6, t < 1e7 ? 1 : 0)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
            {share < 0.2 && (
              <p className="warning">
                <strong>Få søndagsaviser.</strong> Søndag har {formatNumber(set.corpora[6].size)} aviser i{' '}
                {set.yearFrom}–{set.yearTo}, {formatNumber(share * 100, 1)} % av en vanlig ukedag. Søndagsaviser er få
                før 1980-tallet, og samlingen har langt færre av dem enn av de andre dagene også senere (se «Vis aviser
                per år»). Tall for søndag er derfor mer usikre.
              </p>
            )}
            <button className="link" onClick={() => setShowCoverage((v) => !v)}>
              {showCoverage ? 'Skjul aviser per år' : 'Vis aviser per år'}
            </button>
            {showCoverage && years.length > 1 && (
              <LineChart
                title={`Aviser per år og ukedag, ${set.yearFrom}–${set.yearTo}`}
                years={years}
                yLabel="aviser"
                digits={0}
                series={set.coverage.corpora.map((c, d) => {
                  const by = new Map(c.rows.map((r) => [r.year, r.books]));
                  return { label: WEEKDAY_NAMES[d], color: `var(--s${d + 1})`, values: years.map((y) => by.get(y) ?? 0) };
                })}
              />
            )}
          </>
        )}
      </section>

      {set && (
        <>
          <nav className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          {/* Views stay mounted so their results survive a tab switch; a new span remounts them. */}
          <div key={`${set.yearFrom}-${set.yearTo}`}>
            <div hidden={tab !== 'words'}>
              <WordsView set={set} />
            </div>
            <div hidden={tab !== 'trends'}>
              <TrendsView set={set} />
            </div>
            <div hidden={tab !== 'typical'}>
              <TypicalView set={set} />
            </div>
          </div>
        </>
      )}

      <footer className="muted">
        Data: Nasjonalbibliotekets korpusmotor (<code>api.nb.no/dhlab/imag/ft_bok</code>), bare tall, ingen tekst. Ukedag
        etter ISO, 1 = mandag.
      </footer>
    </div>
    </>
  );
}
