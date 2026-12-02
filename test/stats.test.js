import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, listYears } from '../js/stats.js';
import { sampleTrips } from '../js/sample.js';

const trip = (date, time, route, mode, fare, fareType = 'Travel Wallet', stop = 'Test Stop') => ({
  date,
  time,
  stop,
  fare,
  mode,
  fareType,
  route,
});

const fixture = [
  trip('2026-01-05', '08:00', '42', 'Bus', 2.5),
  trip('2026-01-06', '08:00', '42', 'Bus', 2.5),
  trip('2026-01-07', '08:00', '42', 'Bus', 2.5),
  trip('2026-01-08', '08:00', '42', 'Bus', 2.5),
  trip('2026-01-09', '08:00', '42', 'Bus', 2.5),
  trip('2026-01-10', '23:30', 'MFL', 'Subway', 1, 'Transfer'),
  trip('2026-01-11', '00:30', 'MFL', 'Subway', 2.5),
];

test('computes the core numbers', () => {
  const s = analyze(fixture, '2026');
  assert.equal(s.totalRides, 7);
  assert.equal(s.daysRidden, 7);
  assert.equal(s.totalSpend, 16);
  assert.equal(s.avgFare, 2.29);
  assert.equal(s.topRoutes[0].name, '42');
  assert.equal(s.topRoutes[0].count, 5);
  assert.equal(s.byMode[0].mode, 'Bus');
  assert.equal(s.transferRides, 1);
  assert.equal(s.weekendRides, 2);
  assert.equal(s.nightRides, 2);
  assert.equal(s.afterMidnight, 1);
  assert.equal(s.earliestTap.time, '08:00');
  assert.equal(s.latestTap.time, '23:30');
  assert.equal(s.busiestHour.hour, 8);
  assert.ok(s.busiestWeekday.name);
  assert.equal(s.busiestWeekday.count, 1);
  assert.equal(s.longestStreak.days, 7);
  assert.equal(s.longestStreak.start, '2026-01-05');
  assert.equal(s.longestStreak.end, '2026-01-11');
});

test('year filtering and year listing', () => {
  const mixed = [...fixture, trip('2025-12-31', '09:00', '21', 'Bus', 2.5)];
  assert.deepEqual(listYears(mixed), ['2025', '2026']);
  assert.equal(analyze(mixed, '2025').totalRides, 1);
  assert.equal(analyze(mixed, '2026').totalRides, 7);
});

test('persona is always one of the defined archetypes', () => {
  const s = analyze(fixture, '2026');
  assert.ok(s.persona.title);
  assert.ok(s.persona.blurb);
  assert.ok(['night-owl', 'early-bird', 'weekend-wanderer', 'route-loyalist', 'line-collector', 'transfer-tactician', 'rail-regular', 'regular'].includes(s.persona.id));
});

test('handles trips with no time without inventing an hour', () => {
  const noTime = fixture.map(({ time, ...rest }) => ({ ...rest, time: null }));
  const s = analyze(noTime, '2026');
  assert.equal(s.timesKnown, 0);
  assert.equal(s.nightRides, 0);
  assert.equal(s.latestTap, null);
  assert.equal(s.busiestHour, null);
});

test('sample data is deterministic and covers the year', () => {
  const a = sampleTrips();
  const b = sampleTrips();
  assert.equal(a.length, b.length);
  assert.ok(a.length > 150);
  assert.equal(a[0].date, b[0].date);
  const s = analyze(a, '2026');
  assert.ok(s.totalRides > 150);
  assert.ok(s.topRoutes.length > 0);
  assert.ok(s.uniqueStops > 5);
  assert.ok(s.persona.title);
});
