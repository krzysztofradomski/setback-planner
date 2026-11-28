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

// ---------- usage events (GET /api/events) ----------
export type UsageRow = { day: string; at: number; type: string; source: string; visit: string; data: Record<string, unknown> };
const str = (v: unknown) => (typeof v === 'string' ? v : '');
export type Check = { at: number; source: string; address: string; parcel: string; area: number; method: string; fits: string[]; fitsAlone: string[]; designs: string[]; options: string[] };
/** Each checked parcel with what happened in the same visit: designs that fit, designs placed, extras switched on. Newest first. */
export function checks(events: UsageRow[]): Check[] {
  const byVisit = new Map<string, UsageRow[]>();
  for (const e of events) (byVisit.get(e.visit) ?? byVisit.set(e.visit, []).get(e.visit)!).push(e);
  return events.filter(e => e.type === 'check').map(e => {
    const same = byVisit.get(e.visit) ?? [], parcel = str(e.data.parcel);
    const fit = [...same].reverse().find(x => x.type === 'fit' && str(x.data.parcel) === parcel)?.data.results as Record<string, string> | undefined;
    const designs = [...new Set(same.filter(x => x.type === 'design' && x.at >= e.at).map(x => str(x.data.model) + (x.data.auto ? ' (auto)' : '')))];
    const options = [...new Set(same.filter(x => x.type === 'option' && x.at >= e.at && x.data.value !== 'off' && x.data.value !== 'none').map(x => x.data.name === 'parking' ? str(x.data.value) : str(x.data.name)))];
    return { at: e.at, source: e.source, address: str(e.data.address), parcel, area: Number(e.data.area) || 0, method: str(e.data.method), fits: Object.entries(fit ?? {}).filter(([, v]) => v === 'yes').map(([k]) => k), fitsAlone: Object.entries(fit ?? {}).filter(([, v]) => v === 'alone').map(([k]) => k), designs, options };
  }).sort((a, b) => b.at - a.at);
}
/** Checks of the same parcel stacked into one row (the newest), with how many times it was checked and everything placed or switched on across them. Newest first. */
export function groupChecks(list: Check[]): (Check & { count: number })[] {
  const out = new Map<string, Check & { count: number }>();
  const join = (a: string[], b: string[]) => [...new Set([...a, ...b])];
  for (const c of list) {
    const g = out.get(c.parcel);
    if (!g) { out.set(c.parcel, { ...c, count: 1 }); continue; }
    g.count++;
    g.designs = join(g.designs, c.designs); g.options = join(g.options, c.options);
    g.method = join(g.method.split(', '), [c.method]).join(', '); g.source = join(g.source.split(', '), [c.source]).join(', ');
  }
  return [...out.values()];
}
/** Town from the searched address ("Błonie, Poniatowskiego 28" → "Błonie"); without one, the commune code from the parcel id. */
export function townOf(address: string, parcel: string): string {
  const town = address.split(',')[0].trim();
  if (town) return town;
  const teryt = parcel.match(/^(\d{6})_\d/)?.[1];
  return teryt ? 'gmina TERYT ' + teryt : 'nieznana';
}
/** Counts of a label over events of one type, largest first. */
export function countBy(events: UsageRow[], type: string, label: (data: Record<string, unknown>) => string | null): [string, number][] {
  const out = new Map<string, number>();
  for (const e of events) if (e.type === type) { const k = label(e.data); if (k) out.set(k, (out.get(k) ?? 0) + 1); }
  return [...out].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
/** Per design: placed by the visitor, placed automatically, and on how many checked parcels it fits (with or without the annex). */
export function designs(events: UsageRow[]): { model: string; chosen: number; auto: number; fits: number; fitsAlone: number; checked: number }[] {
  const out = new Map<string, { model: string; chosen: number; auto: number; fits: number; fitsAlone: number; checked: number }>();
  const get = (model: string) => out.get(model) ?? out.set(model, { model, chosen: 0, auto: 0, fits: 0, fitsAlone: 0, checked: 0 }).get(model)!;
  for (const e of events) {
    if (e.type === 'design') { const d = get(str(e.data.model)); if (e.data.auto) d.auto++; else d.chosen++; }
    if (e.type === 'fit') for (const [model, v] of Object.entries((e.data.results ?? {}) as Record<string, string>)) { const d = get(model); d.checked++; if (v === 'yes') d.fits++; if (v === 'alone') d.fitsAlone++; }
  }
  return [...out.values()].sort((a, b) => a.model.localeCompare(b.model, 'pl', { numeric: true }));
}
export function checksCsv(list: Check[]): string {
  const cell = (v: string | number) => { let s = String(v); if (/^[=+@\-\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const head = ['time', 'address', 'parcel', 'area_m2', 'method', 'campaign', 'fits', 'fits_without_annex', 'designs', 'extras'];
  return [head.map(cell).join(','), ...list.map(c => [new Date(c.at).toISOString(), c.address, c.parcel, c.area, c.method, c.source, c.fits.join(' '), c.fitsAlone.join(' '), c.designs.join(' '), c.options.join(' ')].map(cell).join(','))].join('\r\n');
}
