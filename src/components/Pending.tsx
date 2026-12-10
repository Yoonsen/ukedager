import { useEffect, useState } from 'react';

interface Props {
  /** What is happening, e.g. "Teller ord i sju korpus". */
  label: string;
  /** Extra detail after the label, e.g. "7 av 13 biter". */
  detail?: string;
  /** performance.now() when the work started. */
  startedAt: number;
}

/** A visible spinner with a status line and the seconds spent so far. */
export function Pending({ label, detail, startedAt }: Props) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(id);
  }, []);
  const s = Math.max(0, (now - startedAt) / 1000);
  return (
    <div className="pending" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>
        {label}
        {detail ? ` – ${detail}` : ''} …
      </span>
      <span className="pending-time">{s < 10 ? s.toFixed(1) : Math.round(s)} s</span>
    </div>
  );
}
