// Owner statistics page for ub.radomski.dev: sign-in, usage by step / day / campaign, and the campaign link + QR builder.
// Counts are anonymous (one per page load and step); see public/core/funnel.ts.
import { ALL, totals, daily, campaigns, share, campaignCsv, checks, groupChecks, townOf, countBy, designs, checksCsv, type Row, type UsageRow } from './stats.ts';

const STEP_LABEL: Record<string, string> = { visit: 'Wejścia', parcel: 'Działka potwierdzona', house: 'Dom wybrany', view3d: 'Widok 3D', report: 'Pełny raport', share: 'Udostępnienie', video: 'Film 9:16' };
const STEP_SHORT: Record<string, string> = { visit: 'Wejścia', parcel: 'Działka', house: 'Dom', view3d: '3D', report: 'Raport', share: 'Udost.', video: 'Film' };
const PERIODS = [7, 30, 90, 365];
const num = new Intl.NumberFormat('pl-PL');
const dayFmt = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayLong = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const fmtDay = (d: string, long = false) => (long ? dayLong : dayFmt).format(new Date(d + 'T00:00:00Z'));
const pct = (v: number | null) => (v === null ? '–' : v + '%');

const root = document.getElementById('admin')!, tip = document.getElementById('tip')!;
type Attrs = Record<string, string | number | boolean | ((e: Event) => void)>;
/** Element builder: text always goes in as textContent, never as HTML. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = String(v);
    else if (typeof v === 'boolean') { if (v) el.setAttribute(k, ''); }
    else el.setAttribute(k, String(v));
  }
  for (const kid of kids) if (kid !== null && kid !== false) el.append(kid);
  return el;
}
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};
function showTip(text: string, x: number, y: number) { tip.textContent = text; tip.hidden = false; const w = tip.offsetWidth; tip.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, x - w / 2)) + 'px'; tip.style.top = (y - tip.offsetHeight - 10) + 'px'; }
const hideTip = () => { tip.hidden = true; };
window.addEventListener('scroll', hideTip, { passive: true });

async function api(path: string, body?: unknown) {
  const r = await fetch(path, { method: body ? 'POST' : 'GET', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error((data as { error?: string } | null)?.error ?? 'Błąd ' + r.status), { status: r.status });
  return data;
}
const message = (e: unknown, map: Record<number, string>) => map[(e as { status?: number }).status ?? 0] ?? 'Usługa jest chwilowo niedostępna. Spróbuj za chwilę.';

// ---------- sign-in ----------
function loginView() {
  const err = h('p', { class: 'error', role: 'alert' });
  const email = h('input', { type: 'email', autocomplete: 'username', required: true });
  const password = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const login = h('form', { onsubmit: async (e: Event) => {
    e.preventDefault(); err.textContent = '';
    try { await api('/api/auth/login', { email: email.value, password: password.value }); await start(); }
    catch (x) { err.textContent = message(x, { 400: 'Sprawdź e-mail i hasło.', 401: 'Nieprawidłowy e-mail lub hasło.', 429: 'Za dużo prób z tego adresu. Odczekaj 15 minut.' }); }
  } }, h('label', {}, 'E-mail', email), h('label', {}, 'Hasło', password), h('button', { class: 'primary', type: 'submit' }, 'Zaloguj'));
  // First owner only: needs BOOTSTRAP_SECRET on the worker; refused once an owner exists.
  const fEmail = h('input', { type: 'email', autocomplete: 'username', required: true }), fPass = h('input', { type: 'password', autocomplete: 'new-password', minlength: 12, required: true }), fSecret = h('input', { type: 'password', autocomplete: 'off', required: true });
  const first = h('form', { onsubmit: async (e: Event) => {
    e.preventDefault(); err.textContent = '';
    try { await api('/api/auth/bootstrap', { email: fEmail.value, password: fPass.value, bootstrapSecret: fSecret.value }); await start(); }
    catch (x) { err.textContent = message(x, { 400: 'Sprawdź e-mail i hasło (min. 12 znaków).', 403: 'Sekret inicjalizacji jest nieprawidłowy (albo został już usunięty z serwera).', 409: 'Konto właściciela już istnieje. Zaloguj się powyżej.', 429: 'Za dużo prób z tego adresu. Odczekaj 15 minut.' }); }
  } }, h('label', {}, 'E-mail', fEmail), h('label', {}, 'Hasło (min. 12 znaków)', fPass), h('label', {}, 'Sekret inicjalizacji', fSecret), h('button', { type: 'submit' }, 'Utwórz konto'));
  root.replaceChildren(h('section', { class: 'login card' },
    h('h1', {}, 'Statystyki'), h('p', { class: 'muted' }, 'ub.radomski.dev · tylko dla właściciela'), login, err,
    h('details', {}, h('summary', {}, 'Pierwsze konto właściciela'), first),
    h('p', { class: 'small' }, h('a', { href: '/' }, '← Wróć do planera'))));
  email.focus();
}

// ---------- dashboard ----------
const state = { days: 30, source: ALL, trendStep: 'visit', sort: { key: 'visit', dir: -1 as 1 | -1 } };
let data: { since: string; today: string; steps: string[]; rows: Row[]; events: UsageRow[]; truncated: boolean } | null = null, me: { email: string } | null = null;

async function load() {
  const [funnel, usage] = await Promise.all([api('/api/funnel?days=' + state.days), api('/api/events?days=' + state.days)]);
  data = { ...funnel, events: usage.events, truncated: usage.truncated };
  render();
}

function render() {
  if (!data || !me) return;
  const { steps, rows, since, today } = data, list = campaigns(rows);
  if (state.source !== ALL && !list.some(c => c.source === state.source)) state.source = ALL;
  const t = totals(rows, state.source), visits = t.visit ?? 0;
  const period = h('div', { class: 'seg', role: 'group', 'aria-label': 'Okres' }, ...PERIODS.map(d => h('button', { type: 'button', 'aria-pressed': String(d === state.days), onclick: () => { state.days = d; void load().catch(fail); } }, d === 365 ? '12 mies.' : d + ' dni')));
  const pick = h('select', { 'aria-label': 'Kampania', onchange: (e: Event) => { state.source = (e.target as HTMLSelectElement).value; render(); } },
    h('option', { value: ALL }, 'Wszystkie kampanie'), ...list.map(c => h('option', { value: c.source }, c.source)));
  pick.value = state.source;
  const scope = (state.source === ALL ? 'wszystkie kampanie' : 'kampania „' + state.source + '”') + ' · ' + fmtDay(since) + ' – ' + fmtDay(today);

  root.replaceChildren(
    h('div', { class: 'top' },
      h('div', {}, h('h1', {}, 'Statystyki ub.radomski.dev'), h('p', { class: 'small' }, 'Liczba wczytań strony, w których odwiedzający doszedł do danego kroku. Bez cookies i bez identyfikacji osób.')),
      h('div', { class: 'who' }, h('span', { class: 'small' }, me.email), h('a', { href: '/' }, h('button', { type: 'button' }, 'Planer')), h('button', { type: 'button', onclick: passwordDialog }, 'Zmień hasło'), h('button', { type: 'button', onclick: logout }, 'Wyloguj'))),
    h('div', { class: 'filters' }, period, pick, h('span', { class: 'small' }, scope)),
    tiles(steps, t, visits),
    h('div', { class: 'grid2' }, stepsCard(steps, t, visits), trendCard(steps, rows, since, today)),
    campaignCard(steps, list),
    ...usageCards(data.events.filter(e => state.source === ALL || e.source === state.source), data.truncated),
    builderCard(),
  );
}
const fail = (e: unknown) => { if ((e as { status?: number }).status === 401) { me = null; loginView(); } else root.prepend(h('p', { class: 'error', role: 'alert' }, message(e, {}))); };

function tiles(steps: string[], t: Record<string, number>, visits: number) {
  return h('div', { class: 'tiles' }, ...steps.map(s => h('div', { class: 'tile' + (s === 'visit' ? ' hero' : '') },
    h('div', { class: 'label' }, STEP_LABEL[s] ?? s), h('div', { class: 'value' }, num.format(t[s] ?? 0)),
    h('div', { class: 'sub' }, s === 'visit' ? 'wczytania strony' : pct(share(t[s] ?? 0, visits)) + ' wejść'))));
}

/** Steps as horizontal bars: a single series, so no legend; each value is labelled at the end of its bar. */
function stepsCard(steps: string[], t: Record<string, number>, visits: number) {
  const max = Math.max(1, ...steps.map(s => t[s] ?? 0));
  const bars = h('div', { class: 'bars', role: 'list' }, ...steps.map(s => {
    const n = t[s] ?? 0, p = share(n, visits), label = `${STEP_LABEL[s] ?? s}: ${num.format(n)}${s !== 'visit' ? ' (' + pct(p) + ' wejść)' : ''}`;
    const row = h('div', { class: 'bar-row', role: 'listitem', tabindex: 0, 'aria-label': label },
      h('span', { class: 'name' }, STEP_LABEL[s] ?? s), h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${(100 * n) / max}%` })),
      h('span', { class: 'num' }, num.format(n), s !== 'visit' ? h('span', {}, ' · ' + pct(p)) : ''));
    row.addEventListener('mousemove', e => showTip(label, e.clientX, e.clientY));
    row.addEventListener('mouseleave', hideTip);
    return row;
  }));
  return h('section', { class: 'card' }, h('header', {}, h('div', {}, h('h2', {}, 'Kroki'), h('p', { class: 'small' }, 'Ile wczytań doszło do każdego kroku; % liczony od wejść.'))),
    steps.some(s => t[s]) ? bars : h('p', { class: 'empty' }, 'Brak danych w tym okresie.'));
}

/** Daily columns for one chosen step (single series). Zero days are kept so quiet days stay visible. */
function trendCard(steps: string[], rows: Row[], since: string, today: string) {
  const series = daily(rows, state.trendStep, since, today, state.source), total = series.reduce((a, d) => a + d.count, 0);
  const pickStep = h('select', { 'aria-label': 'Krok na wykresie', onchange: (e: Event) => { state.trendStep = (e.target as HTMLSelectElement).value; render(); } }, ...steps.map(s => h('option', { value: s }, STEP_LABEL[s] ?? s)));
  pickStep.value = state.trendStep;
  pickStep.style.width = 'auto';
  const box = h('div', { class: 'chart' });
  let lastW = 0;
  const draw = () => {
    const W = Math.max(280, box.clientWidth);
    if (W === lastW) return; lastW = W;
    const H = 240, left = 34, bottom = 22, top = 8, plotW = W - left - 4, plotH = H - bottom - top;
    const max = Math.max(...series.map(d => d.count)), stepY = niceStep(max), yMax = Math.max(stepY, Math.ceil(max / stepY) * stepY);
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${STEP_LABEL[state.trendStep]} dziennie, razem ${total}` });
    for (let v = 0; v <= yMax; v += stepY) {
      const y = top + plotH - (v / yMax) * plotH;
      s.append(svg('line', { class: v === 0 ? 'baseline' : 'gridline', x1: left, x2: W - 4, y1: y, y2: y }));
      const label = svg('text', { class: 'axis', x: left - 6, y: y + 4, 'text-anchor': 'end' }); label.textContent = num.format(v); s.append(label);
    }
    const slot = plotW / series.length, gap = slot > 6 ? 2 : 0, bw = Math.max(1, slot - gap);
    series.forEach((d, i) => {
      const x = left + i * slot + gap / 2, hgt = (d.count / yMax) * plotH, y = top + plotH - hgt;
      const hit = svg('rect', { class: 'hit', x: left + i * slot, y: top, width: slot, height: plotH });
      const col = svg('rect', { class: 'col', x, y, width: bw, height: Math.max(0, hgt), rx: Math.min(4, bw / 2) });
      hit.addEventListener('mousemove', e => { col.classList.add('on'); showTip(`${fmtDay(d.day, true)}: ${num.format(d.count)}`, (e as MouseEvent).clientX, (e as MouseEvent).clientY); });
      hit.addEventListener('mouseleave', () => { col.classList.remove('on'); hideTip(); });
      s.append(col, hit);
    });
    const ticks = series.length <= 7 ? series.map((_, i) => i) : [0, Math.floor((series.length - 1) / 2), series.length - 1];
    for (const i of ticks) { const t = svg('text', { class: 'axis', x: left + i * slot + slot / 2, y: H - 4, 'text-anchor': i === 0 && series.length > 7 ? 'start' : i === series.length - 1 && series.length > 7 ? 'end' : 'middle' }); t.textContent = fmtDay(series[i].day); s.append(t); }
    box.replaceChildren(s);
  };
  new ResizeObserver(draw).observe(box);
  return h('section', { class: 'card' }, h('header', {}, h('div', {}, h('h2', {}, 'Dzień po dniu'), h('p', { class: 'small' }, `Razem: ${num.format(total)}`)), pickStep), box);
}
function niceStep(max: number) { if (max <= 4) return 1; const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 5, 10].map(m => m * mag).find(v => v >= raw)!; }

/** Campaign table: the table view of everything above. Click a row to filter the page to that campaign. */
type Campaign = { source: string; steps: Record<string, number> };
function campaignCard(steps: string[], list: Campaign[]) {
  const cols: { key: string; label: string; value: (c: Campaign) => number | string }[] = [
    { key: 'source', label: 'Kampania', value: c => c.source },
    ...steps.map(s => ({ key: s, label: STEP_SHORT[s] ?? s, value: (c: Campaign) => c.steps[s] ?? 0 })),
    { key: 'rate-parcel', label: 'Działka / wejścia', value: c => share(c.steps.parcel ?? 0, c.steps.visit ?? 0) ?? -1 },
    { key: 'rate-house', label: 'Dom / wejścia', value: c => share(c.steps.house ?? 0, c.steps.visit ?? 0) ?? -1 },
  ];
  const col = cols.find(c => c.key === state.sort.key) ?? cols[1];
  const sorted = [...list].sort((a, b) => { const x = col.value(a), y = col.value(b); return (typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number)) * state.sort.dir; });
  const pickRow = (c: Campaign) => { state.source = state.source === c.source ? ALL : c.source; render(); };
  const head = h('tr', {}, ...cols.map(c => h('th', { scope: 'col', ...(c.key === state.sort.key ? { 'aria-sort': state.sort.dir === 1 ? 'ascending' : 'descending' } : {}) },
    h('button', { type: 'button', onclick: () => { state.sort = { key: c.key, dir: state.sort.key === c.key ? (-state.sort.dir as 1 | -1) : c.key === 'source' ? 1 : -1 }; render(); } }, c.label))));
  const body = sorted.map(c => h('tr', { class: c.source === state.source ? 'active' : '', tabindex: 0, title: 'Pokaż tylko tę kampanię', onclick: () => pickRow(c), onkeydown: (e: Event) => { if ((e as KeyboardEvent).key === 'Enter') pickRow(c); } },
    ...cols.map(k => { const v = k.value(c); return h('td', {}, typeof v === 'string' ? v : k.key.startsWith('rate-') ? pct(v < 0 ? null : v) : num.format(v)); })));
  const csv = h('button', { type: 'button', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + campaignCsv(sorted, steps)], { type: 'text/csv;charset=utf-8' })), download: `kampanie-${data!.since}-${data!.today}.csv` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } }, 'Pobierz CSV');
  return h('section', { class: 'card' },
    h('header', {}, h('div', {}, h('h2', {}, 'Kampanie'), h('p', { class: 'small' }, 'Kampania = utm_campaign, a gdy go brak: campaign, showroom, event lub utm_source; bez oznaczenia: direct. Kliknij wiersz, aby filtrować.')), csv),
    list.length ? h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, head), h('tbody', {}, ...body))) : h('p', { class: 'empty' }, 'Brak danych w tym okresie.'));
}

// ---------- usage: parcels, designs, extras, views, searches, devices ----------
const MODEL = (m: string) => m.replace(/^de-/, 'DE ').replace('custom', 'własny');
const OPTION: Record<string, string> = { fireplace: 'Kominek', recuperation: 'Rekuperacja', solarPanels: 'Fotowoltaika', heatPump: 'Pompa ciepła', carport: 'Wiata', garage: 'Garaż', none: 'Bez parkingu' };
const VIEW: Record<string, string> = { '3d': 'Widok 3D', map: 'Mapa', top: '3D z góry', axonometric: '3D ogólny', focus: '3D: zbliżenie domu', interior: 'Wnętrze', walk: 'Spacer', colours: 'Kolory włączone' };
const METHOD: Record<string, string> = { address: 'adres', id: 'nr działki', map: 'mapa', gps: 'GPS' };
const DEVICE: Record<string, string> = { mobile: 'Telefon', tablet: 'Tablet', desktop: 'Komputer' };
const PART: Record<string, string> = { facade: 'Elewacja', wall: 'Ściana', grout: 'Fuga', roofColor: 'Kolor dachu', frameColor: 'Okna', doorColor: 'Drzwi', gutterColor: 'Rynny', trimColor: 'Obróbki', layout: 'Układ', roofCovering: 'Pokrycie dachu' };
const timeFmt = new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** A ranked list with inline bars: one series, so no legend; each count is labelled. */
function countList(title: string, note: string, entries: [string, number][], limit = 12) {
  const shown = entries.slice(0, limit), max = Math.max(1, ...shown.map(e => e[1])), total = entries.reduce((a, e) => a + e[1], 0);
  return h('section', { class: 'card' }, h('header', {}, h('div', {}, h('h2', {}, title), h('p', { class: 'small' }, note))),
    shown.length ? h('div', { class: 'bars' }, ...shown.map(([label, n]) => h('div', { class: 'bar-row', role: 'listitem', title: `${label}: ${num.format(n)} (${pct(share(n, total))})` },
      h('span', { class: 'name' }, label), h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${(100 * n) / max}%` })), h('span', { class: 'num' }, num.format(n), h('span', {}, ' · ' + pct(share(n, total)))))),
      entries.length > limit ? h('p', { class: 'small' }, `+ ${entries.length - limit} więcej`) : '') : h('p', { class: 'empty' }, 'Brak danych w tym okresie.'));
}

let showAllChecks = false;
function usageCards(events: UsageRow[], truncated: boolean): HTMLElement[] {
  const list = checks(events), stacked = groupChecks(list);
  const towns = countBy(events, 'check', d => townOf(String(d.address ?? ''), String(d.parcel ?? '')));
  const extras = [...countBy(events, 'option', d => (d.name !== 'parking' && d.value === 'on' ? OPTION[String(d.name)] : null)), ...countBy(events, 'option', d => (d.name === 'parking' ? OPTION[String(d.value)] : null))].sort((a, b) => b[1] - a[1]);
  const finishes = countBy(events, 'finish', d => `${PART[String(d.part)] ?? d.part}: ${d.value}`);
  const views = countBy(events, 'view', d => VIEW[String(d.name)] ?? String(d.name));
  const searches = countBy(events, 'search', d => `${METHOD[String(d.method)]}${d.results === 0 ? ' – bez wyników' : ''}`);
  const failed = events.filter(e => e.type === 'search' && e.data.results === 0);
  const devices = countBy(events, 'visit', d => DEVICE[String(d.device)] ?? null), langs = countBy(events, 'visit', d => (d.lang === 'en' ? 'angielski' : 'polski'));
  const referrers = countBy(events, 'visit', d => String(d.referrer || 'bez strony odsyłającej (wpisany adres, QR, aplikacja)'));
  const extrasByModel = countBy(events, 'option', d => (d.value === 'on' || (d.name === 'parking' && d.value !== 'none') ? `${MODEL(String(d.model))}: ${OPTION[String(d.name === 'parking' ? d.value : d.name)]}` : null));

  const rows = (showAllChecks ? stacked : stacked.slice(0, 50)).map(c => h('tr', { class: 'static' },
    h('td', {}, timeFmt.format(c.at), c.count > 1 ? h('span', { class: 'small', title: `Sprawdzona ${c.count} razy; pokazano najnowsze` }, ` · ${c.count}×`) : ''), h('td', { class: 'wrap' }, c.address || '–'), h('td', {}, c.parcel), h('td', {}, num.format(c.area) + ' m²'),
    h('td', {}, c.method.split(', ').map(m => METHOD[m] ?? m).join(', ')), h('td', {}, c.source),
    h('td', { class: 'wrap' }, c.fits.map(MODEL).join(', ') + (c.fitsAlone.length ? (c.fits.length ? '; ' : '') + c.fitsAlone.map(MODEL).join(', ') + ' bez wiaty/garażu' : '') || (c.fits.length + c.fitsAlone.length === 0 ? '–' : '')),
    h('td', { class: 'wrap' }, c.designs.map(d => MODEL(d.replace(' (auto)', '')) + (d.endsWith('(auto)') ? ' (auto)' : '')).join(', ') || '–'),
    h('td', { class: 'wrap' }, c.options.map(o => OPTION[o] ?? o).join(', ') || '–')));
  const csv = h('button', { type: 'button', onclick: () => download(checksCsv(list), `dzialki-${data!.since}-${data!.today}.csv`) }, 'Pobierz CSV');
  const checksCard = h('section', { class: 'card' },
    h('header', {}, h('div', {}, h('h2', {}, `Sprawdzone działki (${num.format(stacked.length)}${stacked.length < list.length ? `, sprawdzeń: ${num.format(list.length)}` : ''})`), h('p', { class: 'small' }, 'Działki potwierdzone przez odwiedzających: adres z wyszukiwania, numer działki, powierzchnia, które projekty się mieszczą, co ustawiono i jakie dodatki włączono w tej samej wizycie. Ta sama działka sprawdzona kilka razy to jeden wiersz z liczbą sprawdzeń (CSV zawiera każde osobno).')), csv),
    list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'checks' },
      h('thead', {}, h('tr', {}, ...['Kiedy', 'Adres', 'Działka', 'Pow.', 'Jak', 'Kampania', 'Mieszczą się', 'Ustawiony dom', 'Dodatki'].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, ...rows))) : h('p', { class: 'empty' }, 'Brak sprawdzonych działek w tym okresie.'),
    stacked.length > 50 ? h('button', { type: 'button', onclick: () => { showAllChecks = !showAllChecks; render(); } }, showAllChecks ? 'Pokaż 50 najnowszych' : `Pokaż wszystkie (${stacked.length})`) : '');

  const ds = designs(events);
  const designCard = h('section', { class: 'card' },
    h('header', {}, h('div', {}, h('h2', {}, 'Projekty'), h('p', { class: 'small' }, '„Wybrany” = kliknięty przez odwiedzającego; „automatycznie” = planer sam ustawił największy pasujący. „Mieści się” = odsetek sprawdzonych działek, na których projekt się zmieścił (z wiatą/garażem lub bez).'))),
    ds.length ? h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ...['Projekt', 'Wybrany', 'Automatycznie', 'Mieści się', 'Tylko bez wiaty/garażu', 'Nie mieści się'].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, ...ds.map(d => h('tr', { class: 'static' }, h('td', {}, MODEL(d.model)), h('td', {}, num.format(d.chosen)), h('td', {}, num.format(d.auto)),
        h('td', {}, d.checked ? `${pct(share(d.fits, d.checked))} (${d.fits}/${d.checked})` : '–'), h('td', {}, d.checked ? pct(share(d.fitsAlone, d.checked)) : '–'), h('td', {}, d.checked ? pct(share(d.checked - d.fits - d.fitsAlone, d.checked)) : '–')))))) : h('p', { class: 'empty' }, 'Brak danych w tym okresie.'));

  return [
    h('h2', { class: 'section' }, 'Co robią odwiedzający'),
    ...(truncated ? [h('p', { class: 'error' }, 'Pokazano 20 000 najnowszych zdarzeń; wybierz krótszy okres, aby zobaczyć wszystko.')] : []),
    checksCard,
    h('div', { class: 'grid2' }, countList('Miejscowości', 'Gdzie leżą sprawdzane działki (z wyszukanego adresu, a bez niego kod gminy z numeru działki).', towns), designCard),
    h('div', { class: 'grid2' }, countList('Dodatki i parking', 'Ile wizyt włączyło dany dodatek lub wybrało parking; % z wszystkich takich wyborów.', extras), countList('Dodatki według projektu', 'Który dodatek przy którym domu.', extrasByModel)),
    h('div', { class: 'grid2' }, countList('Wykończenia', 'Zmiany materiałów i kolorów (raz na wizytę dla danego wyboru).', finishes), countList('Widoki', 'Ile wizyt otworzyło dany widok.', views)),
    h('div', { class: 'grid2' }, countList('Wyszukiwania', 'Sposób szukania działki i ile wyszukiwań nic nie znalazło.', searches),
      h('section', { class: 'card' }, h('header', {}, h('div', {}, h('h2', {}, `Wyszukiwania bez wyników (${failed.length})`), h('p', { class: 'small' }, 'Wpisane frazy, dla których nie znaleziono adresu ani działki: podpowiedź, czego szukają ludzie.'))),
        failed.length ? h('ul', { class: 'plain' }, ...failed.slice(0, 30).map(e => h('li', {}, h('span', { class: 'small' }, timeFmt.format(e.at) + ' · ' + (METHOD[String(e.data.method)] ?? '') + ' · '), String(e.data.query ?? '')))) : h('p', { class: 'empty' }, 'Wszystkie wyszukiwania coś znalazły.'))),
    h('div', { class: 'grid2' }, countList('Urządzenia', 'Rodzaj urządzenia przy wejściu.', [...devices, ...langs.map(([l, n]) => ['Język: ' + l, n] as [string, number])]), countList('Strony odsyłające', 'Skąd przyszli odwiedzający (domena), poza linkami kampanii.', referrers)),
  ];
}
const download = (text: string, name: string) => { const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

// ---------- campaign link + QR ----------
const builderState: Record<string, string> = { utm_source: '', utm_medium: '', utm_campaign: '', showroom: '', event: '', representative: '', dom: '' };
function builderCard() {
  const fields: [string, string, string][] = [['utm_source', 'Źródło', 'np. ulotka, facebook'], ['utm_medium', 'Medium', 'np. print, social'], ['utm_campaign', 'Kampania', 'np. wiosna-2027'], ['showroom', 'Salon', 'np. salon-warszawa'], ['event', 'Wydarzenie', 'np. targi-2027'], ['representative', 'Przedstawiciel', 'np. jan-k']];
  const out = h('input', { readonly: true, 'aria-label': 'Link kampanii' }), err = h('p', { class: 'error', role: 'alert' }), qr = h('canvas', { width: 360, height: 360, 'aria-label': 'Kod QR linku' });
  const update = async () => {
    err.textContent = '';
    const params = new URLSearchParams();
    for (const [k] of fields) { const v = builderState[k].trim(); if (!v) continue; if (!/^[\p{L}\p{N} _.-]{1,80}$/u.test(v)) { err.textContent = `${k}: tylko litery, cyfry, spacja, _ . - (do 80 znaków)`; return; } params.set(k, v); }
    if (builderState.dom) params.set('dom', builderState.dom);
    out.value = location.origin + '/' + (params.size ? '?' + params : '');
    const { toCanvas } = await import('qrcode');
    await toCanvas(qr, out.value, { width: 360, margin: 2, color: { dark: '#141413', light: '#ffffff' } });
    qr.style.width = qr.style.height = ''; // the library sizes it inline; the stylesheet shows it at 180 px, the PNG stays 360 px
  };
  const inputs = fields.map(([k, label, hint]) => h('label', {}, label, h('input', { value: builderState[k], placeholder: hint, oninput: (e: Event) => { builderState[k] = (e.target as HTMLInputElement).value; void update(); } })));
  const house = h('select', { onchange: (e: Event) => { builderState.dom = (e.target as HTMLSelectElement).value; void update(); } }, ...[['', 'najlepiej dopasowany'], ['de-75', 'DE 75'], ['de-105', 'DE 105'], ['de-135', 'DE 135'], ['de-165', 'DE 165']].map(([v, l]) => h('option', { value: v }, l)));
  house.value = builderState.dom;
  const copied = h('span', { class: 'ok' });
  requestAnimationFrame(() => void update());
  return h('section', { class: 'card' },
    h('header', {}, h('div', {}, h('h2', {}, 'Link kampanii z kodem QR'), h('p', { class: 'small' }, 'Każde wejście z tego linku liczy się pod tą kampanią. Dom z linku jest ustawiany, gdy mieści się na działce.'))),
    h('div', { class: 'builder' }, ...inputs, h('label', {}, 'Dom', house)), err,
    h('div', { class: 'result' },
      h('div', {}, out, h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'primary', onclick: async () => { await navigator.clipboard.writeText(out.value); copied.textContent = 'Skopiowano.'; setTimeout(() => { copied.textContent = ''; }, 2000); } }, 'Kopiuj link'),
        h('button', { type: 'button', onclick: () => { h('a', { href: qr.toDataURL('image/png'), download: 'qr-' + (builderState.utm_campaign.trim() || 'kampania') + '.png' }).click(); } }, 'Pobierz QR (PNG)'),
        h('button', { type: 'button', onclick: () => { window.open(out.value, '_blank', 'noopener'); } }, 'Otwórz link'), copied)),
      qr));
}

// ---------- account ----------
function passwordDialog() {
  const cur = h('input', { type: 'password', autocomplete: 'current-password', required: true }), next = h('input', { type: 'password', autocomplete: 'new-password', minlength: 12, required: true }), err = h('p', { class: 'error', role: 'alert' });
  const close = () => { dlg.close(); dlg.remove(); };
  const dlg = h('dialog', {}, h('form', { onsubmit: async (e: Event) => {
    e.preventDefault();
    try { await api('/api/auth/password', { currentPassword: cur.value, newPassword: next.value }); close(); me = null; loginView(); }
    catch (x) { err.textContent = message(x, { 400: 'Nowe hasło musi mieć co najmniej 12 znaków.', 403: 'Obecne hasło jest nieprawidłowe.', 429: 'Za dużo prób. Spróbuj później.' }); }
  } }, h('h2', {}, 'Zmień hasło'), h('label', {}, 'Obecne hasło', cur), h('label', {}, 'Nowe hasło (min. 12 znaków)', next), err,
    h('p', { class: 'small' }, 'Po zmianie wszystkie sesje zostaną wylogowane.'),
    h('div', { class: 'who' }, h('button', { class: 'primary', type: 'submit' }, 'Zmień hasło'), h('button', { type: 'button', onclick: close }, 'Anuluj'))));
  document.body.append(dlg); dlg.showModal();
}
async function logout() { await api('/api/auth/logout', {}).catch(() => { }); me = null; data = null; loginView(); }

async function start() {
  try { me = await api('/api/auth/me'); } catch { me = null; }
  if (!me) { loginView(); return; }
  await load().catch(fail);
}
void start();
