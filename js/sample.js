/**
 * Deterministic demo data for 2026: a SEPTA commuter with a late-night habit
 * and the odd weekend wander. Not real trips; just enough shape to show the app.
 */

const BUS_ROUTES = ['42', '42', '42', '21', '29', '12', '23', '47', '64', '17'];
const BUS_STOPS = [
  '15th St & Market St',
  '16th St & Market St',
  'Walnut St & 19th St',
  'Girard Ave & Front St',
  'Frankford Ave & Torresdale Ave',
  'Broad St & Snyder Ave',
  'Chestnut St & 22nd St',
  'Spring Garden St & 2nd St',
  '23rd St & Market St',
  '34th St & Spruce St',
];

const SUBWAY_STOPS = [
  '15th St Station',
  'City Hall Station',
  '30th St Station',
  '40th St Station',
  '8th St Station',
  'Girard Station',
  'Frankford Transportation Center',
  'Fern Rock Transportation Center',
  'Walnut-Locust Station',
  'Snyder Station',
  'Erie Station',
  'Allegheny Station',
];

const SUBWAY_ROUTES = ['Market-Frankford Line', 'Broad Street Line'];
const TROLLEY_ROUTES = ['Lancaster Avenue Line', 'Baltimore Avenue Line', 'Chester Avenue Line', 'Woodland Avenue Line', 'Elmwood Avenue Line'];
const TROLLEY_STOPS = ['13th St Station', '15th St Station', '30th St Station', '40th St Station', '49th St & Woodland Ave', '63rd St & Malvern Ave'];

const RAIL_LINES = ['Paoli/Thorndale', 'Lansdale/Doylestown', 'Media/Wawa', 'Trenton', 'Airport Line', 'Chestnut Hill East'];
const RAIL_STOPS = ['30th St Station', 'Suburban Station', 'Jefferson Station', 'Temple University', 'Paoli', 'Ardmore', 'Media', 'Lansdale', 'Doylestown', 'Airport Terminal A', 'Trenton', 'Chestnut Hill East'];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function iso(date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function minutesToTime(minutes) {
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

function addDays(date, days) {
  return new Date(date.getTime() + days * 86400000);
}

export function sampleTrips() {
  const rand = mulberry32(20261201);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const rint = (min, max) => min + Math.floor(rand() * (max - min + 1));
  const trips = [];

  const addTrip = (date, minutes, transfer = false) => {
    let day = date;
    if (minutes >= 1440) {
      day = addDays(date, 1);
      minutes -= 1440;
    }
    const roll = rand();
    let mode;
    let route;
    let stop;
    let fare;

    if (roll < 0.48) {
      mode = 'Bus';
      route = pick(BUS_ROUTES);
      stop = pick(BUS_STOPS);
      fare = 2.9;
    } else if (roll < 0.78) {
      mode = 'Subway';
      route = pick(SUBWAY_ROUTES);
      stop = pick(SUBWAY_STOPS);
      fare = 2.9;
    } else if (roll < 0.88) {
      mode = 'Trolley';
      route = pick(TROLLEY_ROUTES);
      stop = pick(TROLLEY_STOPS);
      fare = 2.9;
    } else {
      mode = 'Regional Rail';
      route = pick(RAIL_LINES);
      stop = pick(RAIL_STOPS);
      fare = pick([3.75, 5.25, 6.5]);
    }

    if (transfer && mode !== 'Regional Rail' && rand() < 0.6) fare = 0;

    trips.push({
      date: iso(day),
      time: minutesToTime(minutes),
      stop,
      fare,
      mode,
      fareType: transfer ? 'Transfer' : 'Single Trip',
      route,
      exitStop: mode === 'Regional Rail' ? pick(RAIL_STOPS.filter((s) => s !== stop)) : '',
      exitDate: null,
      exitTime: null,
    });
  };

  const start = Date.UTC(2026, 0, 5);
  const end = Date.UTC(2026, 10, 27);

  for (let stamp = start; stamp <= end; stamp += 86400000) {
    const day = new Date(stamp);
    const weekday = day.getUTCDay();

    if (weekday >= 1 && weekday <= 5) {
      if (rand() < 0.74) {
        addTrip(day, 7 * 60 + rint(0, 125));
        if (rand() < 0.68) addTrip(day, 16 * 60 + 25 + rint(0, 125), rand() < 0.08);
      }
      if (weekday === 5 && rand() < 0.24) {
        addTrip(day, 21 * 60 + 20 + rint(0, 170));
        if (rand() < 0.35) addTrip(day, 22 * 60 + 40 + rint(0, 100), true);
      }
    } else if (rand() < 0.34) {
      addTrip(day, 11 * 60 + rint(0, 420));
      if (rand() < 0.36) addTrip(day, 15 * 60 + rint(0, 300), rand() < 0.12);
    }
  }

  return trips.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}
