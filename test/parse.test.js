import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInput, parseDateCell, parseMoney, normalizeMode, normalizeTrip } from '../js/parse.js';

test('parses the labelled, one-field-per-line copy from the trip grid', () => {
  const text = `
    Entry Date
    03/14/2026 11:41 PM
    Entry Stop
    15th St Station
    Fare
    $2.50
    Mode
    Subway
    Type
    Travel Wallet
    Route/Vehicle #
    MFL
  `;
  const { trips, format } = parseInput(text);
  assert.equal(format, 'text');
  assert.equal(trips.length, 1);
  assert.deepEqual(
    { date: trips[0].date, time: trips[0].time, stop: trips[0].stop, fare: trips[0].fare, mode: trips[0].mode, fareType: trips[0].fareType, route: trips[0].route },
    { date: '2026-03-14', time: '23:41', stop: '15th St Station', fare: 2.5, mode: 'Subway', fareType: 'Travel Wallet', route: 'Market-Frankford Line' },
  );
});

test('parses a bare positional stream (date, stop, fare, mode, type, route)', () => {
  const text = `03/14/2026 8:05 AM
15th St & Market St
$2.50
Bus
Travel Wallet
42`;
  const { trips } = parseInput(text);
  assert.equal(trips.length, 1);
  assert.equal(trips[0].mode, 'Bus');
  assert.equal(trips[0].route, '42');
  assert.equal(trips[0].fare, 2.5);
  assert.equal(trips[0].time, '08:05');
});

test('parses tab-separated rows with a header', () => {
  const text = [
    'Entry Date\tEntry Stop\tFare\tMode\tType\tRoute/Vehicle #',
    '03/14/2026 8:05 AM\t15th St Station\t$2.50\tBus\tTravel Wallet\t42',
    '03/14/2026 5:42 PM\tCity Hall Station\t$2.00\tSubway\tTransfer\tMFL',
  ].join('\n');
  const { trips } = parseInput(text);
  assert.equal(trips.length, 2);
  assert.equal(trips[0].stop, '15th St Station');
  assert.equal(trips[0].time, '08:05');
  assert.equal(trips[1].fareType, 'Transfer');
});

test('parses JSON with several key spellings', () => {
  const json = JSON.stringify([
    { entryDate: '2026-03-14T23:41:00', entryStop: '15th St Station', fare: '2.50', mode: 'Subway', type: 'Travel Wallet', route: 'MFL' },
    { date: '2026-03-15', stop: '30th St Station', amount: 5.25, service: 'Regional Rail', product: 'Key Card', line: 'Paoli/Thorndale' },
  ]);
  const { trips, format } = parseInput(json);
  assert.equal(format, 'json');
  assert.equal(trips.length, 2);
  assert.equal(trips[0].time, '23:41');
  assert.equal(trips[1].mode, 'Regional Rail');
  assert.equal(trips[1].route, 'Paoli/Thorndale');
});

test('dedupes repeated rows and sorts by date/time', () => {
  const row = '03/14/2026 8:05 AM\n15th St Station\n$2.50\nBus\nTravel Wallet\n42';
  const text = `${row}\n${row}\n03/13/2026 9:00 AM\nCity Hall Station\n$2.50\nSubway\nTravel Wallet\nMFL`;
  const { trips } = parseInput(text);
  assert.equal(trips.length, 2);
  assert.equal(trips[0].date, '2026-03-13');
});

test('reports no trips for junk', () => {
  const { trips, warnings } = parseInput('hello there, this is not a trip history');
  assert.equal(trips.length, 0);
  assert.equal(warnings.length, 1);
});

test('parses comma-separated rows with quoted cells', () => {
  const text = [
    'Entry Date,Entry Stop,Fare,Mode,Type,Route/Vehicle #',
    '"03/14/2026 8:05 AM","15th St, Market St","$2.50",Bus,Travel Wallet,42',
    '03/15/2026 9:10 AM,City Hall Station,$2.00,Subway,Transfer,MFL',
  ].join('\n');
  const { trips } = parseInput(text);
  assert.equal(trips.length, 2);
  assert.equal(trips[0].stop, '15th St, Market St');
  assert.equal(trips[1].fareType, 'Transfer');
});

test('parses a five-field stream with no Type column', () => {
  const text = `03/14/2026 8:05 AM
15th St & Market St
$2.50
Bus
42`;
  const { trips } = parseInput(text);
  assert.equal(trips.length, 1);
  assert.equal(trips[0].fareType, '');
  assert.equal(trips[0].route, '42');
});

test('skips a repeated column-header block', () => {
  const text = `Entry Date
Entry Stop
Fare
Mode
Type
Route/Vehicle #
03/14/2026 8:05 AM
15th St Station
$2.50
Bus
Key Card
42`;
  const { trips } = parseInput(text);
  assert.equal(trips.length, 1);
  assert.equal(trips[0].stop, '15th St Station');
  assert.equal(trips[0].route, '42');
});

test('drops reload/purchase rows that are not trips', () => {
  const text = `Entry Date
03/14/2026 10:00 AM
Type
Load
Fare
$10.00
Entry Date
03/14/2026 11:00 AM
Entry Stop
15th St Station
Fare
$2.50
Mode
Bus
Type
Key Card
Route/Vehicle #
42`;
  const { trips } = parseInput(text);
  assert.equal(trips.length, 1);
  assert.equal(trips[0].fare, 2.5);
  assert.equal(trips[0].stop, '15th St Station');
});

test('date parsing handles ISO, US, two-digit years, and 12 AM', () => {
  assert.deepEqual(parseDateCell('2026-03-14 23:41'), { date: '2026-03-14', time: '23:41' });
  assert.deepEqual(parseDateCell('3/14/26 8:05 AM'), { date: '2026-03-14', time: '08:05' });
  assert.deepEqual(parseDateCell('03/14/2026 12:05 AM'), { date: '2026-03-14', time: '00:05' });
  assert.deepEqual(parseDateCell('03/14/2026 12:05 PM'), { date: '2026-03-14', time: '12:05' });
  assert.equal(parseDateCell('02/30/2026'), null);
});

test('date parsing handles SEPTA month-name and relative dates', () => {
  const now = new Date('2026-12-01T12:00:00');
  assert.deepEqual(parseDateCell('Nov 22, 2026 12:47 PM', now), { date: '2026-11-22', time: '12:47' });
  assert.deepEqual(parseDateCell('November 22, 2026', now), { date: '2026-11-22', time: null });
  assert.deepEqual(parseDateCell('Today 6:55 AM', now), { date: '2026-12-01', time: '06:55' });
  assert.deepEqual(parseDateCell('Yesterday 6:12 PM', now), { date: '2026-11-30', time: '18:12' });
  assert.deepEqual(parseDateCell('Today', now), { date: '2026-12-01', time: null });
});

test('maps SEPTA Metro route codes to line names', () => {
  const now = new Date('2026-12-01T12:00:00');
  const subway = normalizeTrip({ date: 'Nov 18, 2026 9:34 AM', stop: 'NRG Station', fare: '$0.00', mode: 'Subway', type: 'Transfer', route: 'B1/-' }, now);
  assert.equal(subway.route, 'Broad Street Line');
  const trolley = normalizeTrip({ date: 'Nov 18, 2026 4:27 PM', stop: '40th St Portal', fare: '$2.90', mode: 'Trolley', type: 'Single Trip', route: 'T5/9104' }, now);
  assert.equal(trolley.route, 'Elmwood Avenue Line');
  const bus = normalizeTrip({ date: 'Nov 18, 2026 4:27 PM', stop: '15th & Market', fare: '$2.90', mode: 'Bus', type: 'Single Trip', route: '42/3120' }, now);
  assert.equal(bus.route, '42');
  const rail = normalizeTrip({ date: 'Nov 18, 2026 4:27 PM', stop: '30th St Station', fare: '$5.25', mode: 'Regional Rail', type: 'Single Trip', route: 'Paoli/Thorndale' }, now);
  assert.equal(rail.route, 'Paoli/Thorndale');
});

test('money and mode helpers', () => {
  assert.equal(parseMoney('$1,234.50'), 1234.5);
  assert.equal(parseMoney('2.5'), 2.5);
  assert.equal(parseMoney('nope'), null);
  assert.equal(normalizeMode('Market-Frankford Line'), 'Subway');
  assert.equal(normalizeMode('Trolley'), 'Trolley');
  assert.equal(normalizeMode('Regional Rail'), 'Regional Rail');
  assert.equal(normalizeMode('Norristown High Speed Line'), 'NHSL');
});
