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
