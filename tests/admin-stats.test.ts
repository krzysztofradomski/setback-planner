import { test } from 'node:test';
import assert from 'node:assert/strict';
import { totals, daily, campaigns, share, campaignCsv, ALL } from '../public/admin/stats.ts';

const rows = [
  { day: '2026-11-26', source: 'direct', step: 'visit', count: 3 },
  { day: '2026-11-28', source: 'direct', step: 'visit', count: 2 },
  { day: '2026-11-28', source: 'wiosna', step: 'visit', count: 5 },
  { day: '2026-11-28', source: 'wiosna', step: 'parcel', count: 2 },
  { day: '2026-11-27', source: '=cmd', step: 'visit', count: 1 },
];
test('totals per step, for all campaigns or one', () => {
  assert.deepEqual({ ...totals(rows) }, { visit: 11, parcel: 2 });
  assert.deepEqual({ ...totals(rows, 'wiosna') }, { visit: 5, parcel: 2 });
  assert.equal(totals(rows, ALL).toString, undefined, 'no prototype keys');
});
test('daily fills quiet days with zero and filters by campaign', () => {
  assert.deepEqual(daily(rows, 'visit', '2026-11-25', '2026-11-28').map(d => d.count), [0, 3, 1, 7]);
  assert.deepEqual(daily(rows, 'visit', '2026-11-27', '2026-11-28', 'direct').map(d => d.count), [0, 2]);
});
test('campaigns are sorted by visits; share and CSV are safe', () => {
  assert.deepEqual(campaigns(rows).map(c => c.source), ['direct', 'wiosna', '=cmd']);
  assert.equal(share(2, 5), 40);
  assert.equal(share(1, 0), null);
  const csv = campaignCsv(campaigns(rows), ['visit', 'parcel']);
  assert.match(csv, /"'=cmd","1","0"/);
  assert.equal(csv.split('\r\n')[0], '"campaign","visit","parcel"');
});
import { checks, townOf, countBy, designs, checksCsv } from '../public/admin/stats.ts';
const ev = (at: number, visit: string, type: string, data: Record<string, unknown>) => ({ day: '2026-11-28', at, type, source: 'wiosna', visit, data });
const events = [
  ev(1, 'v1', 'check', { method: 'address', address: 'Błonie, Poniatowskiego 28', parcel: '140501_1.0001.12', area: 1045 }),
  ev(2, 'v1', 'fit', { parcel: '140501_1.0001.12', results: { 'de-75': 'yes', 'de-105': 'alone', 'de-165': 'no' } }),
  ev(3, 'v1', 'design', { model: 'de-75', auto: true }),
  ev(4, 'v1', 'design', { model: 'de-105', auto: false }),
  ev(5, 'v1', 'option', { model: 'de-105', name: 'solarPanels', value: 'on' }),
  ev(6, 'v1', 'option', { model: 'de-105', name: 'parking', value: 'garage' }),
  ev(7, 'v1', 'option', { model: 'de-105', name: 'heatPump', value: 'off' }),
  ev(8, 'v2', 'check', { method: 'map', address: '', parcel: '146502_8.0101.7', area: 800 }),
];
test('a check is joined with fits, designs and extras of the same visit', () => {
  const [second, first] = checks(events);
  assert.equal(second.parcel, '146502_8.0101.7');
  assert.deepEqual(second.designs, []);
  assert.deepEqual(first.fits, ['de-75']);
  assert.deepEqual(first.fitsAlone, ['de-105']);
  assert.deepEqual(first.designs, ['de-75 (auto)', 'de-105']);
  assert.deepEqual(first.options, ['solarPanels', 'garage']);
  assert.match(checksCsv(checks(events)), /"Błonie, Poniatowskiego 28","140501_1.0001.12","1045","address","wiosna","de-75","de-105"/);
});
test('towns come from the address, else from the commune code', () => {
  assert.equal(townOf('Błonie, Poniatowskiego 28', ''), 'Błonie');
  assert.equal(townOf('', '146502_8.0101.7'), 'gmina TERYT 146502');
  assert.deepEqual(countBy(events, 'check', d => townOf(String(d.address), String(d.parcel))), [['Błonie', 1], ['gmina TERYT 146502', 1]]);
});
test('design table counts choices and fit share', () => {
  const d = designs(events);
  assert.deepEqual(d.map(x => [x.model, x.chosen, x.auto, x.fits, x.fitsAlone, x.checked]), [['de-75', 0, 1, 1, 0, 1], ['de-105', 1, 0, 0, 1, 1], ['de-165', 0, 0, 0, 0, 1]]);
});
test('repeat checks of one parcel stack into the newest row with a count', async () => {
  const { groupChecks } = await import('../public/admin/stats.ts');
  const base = { address: 'Błonie', area: 955, fits: [], fitsAlone: [], options: [] };
  const rows = groupChecks([
    { ...base, at: 3, parcel: 'A', method: 'address', source: 'direct', designs: ['de-135 (auto)'] },
    { ...base, at: 2, parcel: 'B', method: 'id', source: 'direct', designs: [] },
    { ...base, at: 1, parcel: 'A', method: 'map', source: 'direct', designs: ['de-165'] },
  ]);
  assert.deepEqual(rows.map(r => [r.parcel, r.count, r.at, r.method]), [['A', 2, 3, 'address, map'], ['B', 1, 2, 'id']]);
  assert.deepEqual(rows[0].designs, ['de-135 (auto)', 'de-165']);
});
