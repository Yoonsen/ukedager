const cache = new Map<number, Intl.NumberFormat>();

export function formatNumber(v: number, digits = 0): string {
  let f = cache.get(digits);
  if (!f) {
    f = new Intl.NumberFormat('nb-NO', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    cache.set(digits, f);
  }
  return f.format(v);
}

/** Splits user input into casefolded words (comma, semicolon or whitespace between them). */
export function parseWords(input: string): string[] {
  const seen = new Set<string>();
  for (const w of input.split(/[\s,;]+/)) {
    const t = w.trim().toLowerCase();
    if (t) seen.add(t);
  }
  return [...seen];
}

export function downloadCsv(filename: string, rows: (string | number)[][]): void {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = rows.map((r) => r.map(esc).join(',')).join('\n');
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
