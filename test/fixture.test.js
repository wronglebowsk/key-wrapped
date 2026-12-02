import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseInput } from '../js/parse.js';
import { analyze } from '../js/stats.js';

// A 12-row fixture modeled on the live septakey.org row shape; station names
// are synthetic. "Today" and "Yesterday" are anchored with `now`; the rest use
// "Nov 22, 2026" style dates.
const text = readFileSync(new URL('./fixtures/trip-history-2026.tsv', import.meta.url), 'utf8');
const { trips } = parseInput(text, { now: '2026-12-01T12:00:00' });

test('parses the real SEPTA Key row shape', () => {
  assert.equal(trips.length, 12);
  const today = trips.at(-1);
  assert.equal(today.date, '2026-12-01');
  assert.equal(today.time, '06:55');
  assert.equal(today.route, 'Market-Frankford Line');
  const yesterday = trips.at(-2);
  assert.equal(yesterday.date, '2026-11-30');
  assert.equal(yesterday.time, '18:12');
  assert.equal(yesterday.route, 'Baltimore Avenue Line');
  const nov22 = trips.find((trip) => trip.date === '2026-11-22');
  assert.ok(nov22);
  assert.equal(nov22.route, 'Broad Street Line');
  const transfer = trips.find((trip) => trip.fareType === 'Transfer');
  assert.ok(transfer);
  assert.equal(transfer.fare, 0);
});

test('aggregates the real slice correctly', () => {
  const s = analyze(trips, '2026');
  assert.equal(s.totalRides, 12);
  assert.equal(s.daysRidden, 7);
  assert.equal(s.totalSpend, 29);
  assert.equal(s.avgFare, 2.42);
  assert.equal(s.transferRides, 2);
  assert.equal(s.topRoutes[0].name, 'Broad Street Line');
  assert.equal(s.topRoutes[0].count, 5);
  assert.equal(s.topRoutes[1].name, 'Market-Frankford Line');
  assert.equal(s.byMode.find((row) => row.mode === 'Subway').count, 9);
  assert.equal(s.byMode.find((row) => row.mode === 'Trolley').count, 3);
  assert.equal(s.longestStreak.days, 3);
  assert.equal(s.weekendRides, 2);
  assert.equal(s.earlyRides, 2);
});
