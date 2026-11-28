// Sums for the owner's statistics page. Input: one row per day, campaign and step from GET /api/funnel.
export type Row = { day: string; source: string; step: string; count: number };
export const ALL = '';

/** Total per step, optionally for one campaign. */
export function totals(rows: Row[], source = ALL): Record<string, number> {
  const out: Record<string, number> = Object.create(null);
  for (const r of rows) if (source === ALL || r.source === source) out[r.step] = (out[r.step] ?? 0) + r.count;
  return out;
}
/** Every day from `since` to `today` (inclusive) with the step's count; days without visits are 0. */
export function daily(rows: Row[], step: string, since: string, today: string, source = ALL): { day: string; count: number }[] {
  const by = new Map<string, number>();
  for (const r of rows) if (r.step === step && (source === ALL || r.source === source)) by.set(r.day, (by.get(r.day) ?? 0) + r.count);
  const out: { day: string; count: number }[] = [];
  for (let t = Date.parse(since + 'T00:00:00Z'), end = Date.parse(today + 'T00:00:00Z'); t <= end; t += 86400000) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push({ day, count: by.get(day) ?? 0 });
  }
  return out;
}
/** Campaigns with their totals per step, most visits first. */
export function campaigns(rows: Row[]): { source: string; steps: Record<string, number> }[] {
  const by = new Map<string, Record<string, number>>();
  for (const r of rows) { const s = by.get(r.source) ?? Object.create(null) as Record<string, number>; s[r.step] = (s[r.step] ?? 0) + r.count; by.set(r.source, s); }
  return [...by].map(([source, steps]) => ({ source, steps })).sort((a, b) => (b.steps.visit ?? 0) - (a.steps.visit ?? 0) || a.source.localeCompare(b.source));
}
/** Share as a whole percent, or null when there is nothing to divide by. */
export const share = (part: number, whole: number) => (whole > 0 ? Math.round((100 * part) / whole) : null);
/** CSV of the campaign table; labels are first-party campaign names, quoted and guarded against spreadsheet formulas. */
export function campaignCsv(list: { source: string; steps: Record<string, number> }[], steps: readonly string[]): string {
  const cell = (v: string | number) => { let s = String(v); if (/^[=+@\-\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  return [['campaign', ...steps].map(cell).join(','), ...list.map(c => [c.source, ...steps.map(s => c.steps[s] ?? 0)].map(cell).join(','))].join('\r\n');
}
