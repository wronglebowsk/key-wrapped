/**
 * Turn normalized trips into the numbers a "wrapped" needs.
 * Everything here is derived from the trip log; nothing is invented.
 */

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const PERSONAS = {
  'night-owl': {
    title: 'The Night Owl',
    emoji: '☾',
    blurb: 'You do your best thinking after the last inbound. The 12:41 AM crowd knows your name.',
  },
  'early-bird': {
    title: 'The Early Bird',
    emoji: '☀',
    blurb: 'You are on the platform before the sun. The first buses of the day are basically your carpool.',
  },
  'weekend-wanderer': {
    title: 'The Weekend Wanderer',
    emoji: '✶',
    blurb: 'Weekdays are for other people. Your Key card comes alive on Saturdays.',
  },
  'route-loyalist': {
    title: 'The Route Loyalist',
    emoji: '◆',
    blurb: 'You found your line and you are sticking with it. Why fix what is not broken?',
  },
  'line-collector': {
    title: 'The Line Collector',
    emoji: '✧',
    blurb: 'A different route every week. You are not commuting — you are collecting the whole map.',
  },
  'transfer-tactician': {
    title: 'The Transfer Tactician',
    emoji: '⇄',
    blurb: 'Two vehicles, one seamless trip. You know exactly where to stand.',
  },
  'rail-regular': {
    title: 'The Rail Regular',
    emoji: '▬',
    blurb: 'Regional Rail is your second home. You know the quiet car by heart.',
  },
  regular: {
    title: 'The Regular',
    emoji: '●',
    blurb: 'Steady, consistent, always tapped in. You are the backbone of SEPTA ridership.',
  },
};

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function minutesOf(time) {
  if (!time) return null;
  const [h, m] = time.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function weekdayOf(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function dayNumber(date) {
  const [y, m, d] = date.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

export function listYears(trips) {
  return [...new Set(trips.map((trip) => trip.date.slice(0, 4)))].sort();
}

function topN(counts, n = 5) {
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, n);
}

export function analyze(allTrips, year = null) {
  const trips = (year ? allTrips.filter((trip) => trip.date.startsWith(String(year))) : [...allTrips]).sort((a, b) =>
    `${a.date} ${a.time || '99:99'}`.localeCompare(`${b.date} ${b.time || '99:99'}`),
  );

  if (!trips.length) throw new Error('No trips in that year.');

  const totalRides = trips.length;
  const fares = trips.filter((trip) => trip.fare != null);
  const totalSpend = round2(fares.reduce((sum, trip) => sum + trip.fare, 0));
  const avgFare = fares.length ? round2(totalSpend / fares.length) : null;

  const days = new Set();
  const stops = new Map();
  const routes = new Map();
  const modes = new Map();
  const hours = new Array(24).fill(0);
  const weekdays = new Array(7).fill(0);
  const months = new Array(12).fill(0);
  const heat = {};

  let nightRides = 0;
  let afterMidnight = 0;
  let earlyRides = 0;
  let weekendRides = 0;
  let commuteRides = 0;
  let transferRides = 0;
  let timesKnown = 0;

  let latest = null;
  let earliest = null;
  let earliestMorning = null;

  for (const trip of trips) {
    days.add(trip.date);
    if (trip.stop) stops.set(trip.stop, (stops.get(trip.stop) || 0) + 1);
    if (trip.route) routes.set(trip.route, (routes.get(trip.route) || 0) + 1);
    modes.set(trip.mode, (modes.get(trip.mode) || 0) + 1);
    heat[trip.date] = (heat[trip.date] || 0) + 1;

    const weekday = weekdayOf(trip.date);
    weekdays[weekday] += 1;
    if (weekday === 0 || weekday === 6) weekendRides += 1;

    const month = Number(trip.date.slice(5, 7)) - 1;
    months[month] += 1;

    if (/transfer/i.test(trip.fareType)) transferRides += 1;

    const minutes = minutesOf(trip.time);
    if (minutes == null) continue;
    timesKnown += 1;
    hours[Math.floor(minutes / 60)] += 1;

    const isNight = minutes >= 22 * 60 || minutes < 5 * 60;
    if (isNight) nightRides += 1;
    if (minutes < 5 * 60) afterMidnight += 1;
    if (minutes < 7 * 60) earlyRides += 1;

    const isWeekday = weekday >= 1 && weekday <= 5;
    if (isWeekday && ((minutes >= 7 * 60 && minutes < 10 * 60) || (minutes >= 16 * 60 && minutes < 19 * 60))) {
      commuteRides += 1;
    }

    if (!latest || minutes > latest.minutes || (minutes === latest.minutes && trip.date > latest.trip.date)) {
      latest = { minutes, trip };
    }
    if (!earliest || minutes < earliest.minutes) {
      earliest = { minutes, trip };
    }
    if (minutes >= 5 * 60 && minutes < 12 * 60 && (!earliestMorning || minutes < earliestMorning.minutes)) {
      earliestMorning = { minutes, trip };
    }
  }

  const uniqueDays = [...days].sort();
  let bestStreak = { days: uniqueDays.length ? 1 : 0, start: uniqueDays[0] || null, end: uniqueDays[0] || null };
  let runStart = uniqueDays[0] || null;
  let runLength = 1;
  for (let i = 1; i < uniqueDays.length; i += 1) {
    if (dayNumber(uniqueDays[i]) - dayNumber(uniqueDays[i - 1]) === 1) {
      runLength += 1;
    } else {
      runStart = uniqueDays[i];
      runLength = 1;
    }
    if (runLength > bestStreak.days) {
      bestStreak = { days: runLength, start: runStart, end: uniqueDays[i] };
    }
  }
  if (uniqueDays.length === 1) bestStreak = { days: 1, start: uniqueDays[0], end: uniqueDays[0] };

  const topRoutes = topN(routes, 10)
    .filter((row) => row.name !== 'Unknown route')
    .slice(0, 5);
  const topStops = topN(stops);
  const uniqueRoutes = [...routes.keys()].filter((name) => name !== 'Unknown route').length;
  const unknownRouteRides = routes.get('Unknown route') || 0;
  const byMode = [...modes.entries()]
    .map(([mode, count]) => ({ mode, count, share: count / totalRides }))
    .sort((a, b) => b.count - a.count || a.mode.localeCompare(b.mode));

  let busiestDay = null;
  for (const [date, count] of Object.entries(heat)) {
    if (!busiestDay || count > busiestDay.count) busiestDay = { date, count };
  }

  let busiestHour = null;
  for (let hour = 0; hour < 24; hour += 1) {
    if (!busiestHour || hours[hour] > busiestHour.count) busiestHour = { hour, count: hours[hour] };
  }
  if (busiestHour && busiestHour.count === 0) busiestHour = null;

  let busiestWeekday = null;
  for (let day = 0; day < 7; day += 1) {
    if (!busiestWeekday || weekdays[day] > busiestWeekday.count) busiestWeekday = { day, name: WEEKDAY_NAMES[day], count: weekdays[day] };
  }

  const topRouteShare = topRoutes.length ? topRoutes[0].count / totalRides : 0;
  const railShare = byMode.filter((row) => row.mode === 'Regional Rail' || row.mode === 'NHSL').reduce((sum, row) => sum + row.share, 0);
  const nightShare = timesKnown ? nightRides / timesKnown : 0;
  const earlyShare = timesKnown ? earlyRides / timesKnown : 0;
  const weekendShare = weekendRides / totalRides;
  const transferShare = transferRides / totalRides;
  const commuteShare = timesKnown ? commuteRides / timesKnown : 0;

  const persona = pickPersona({ nightShare, afterMidnight, earlyShare, weekendShare, topRouteShare, uniqueRoutes, transferShare, railShare, commuteShare });

  return {
    year: year ? String(year) : null,
    totalRides,
    totalSpend,
    avgFare,
    faresKnown: fares.length,
    daysRidden: days.size,
    uniqueStops: stops.size,
    uniqueRoutes,
    unknownRouteRides,
    byMode,
    topRoutes,
    topStops,
    weekdays,
    months,
    heat,
    busiestDay,
    busiestHour,
    busiestWeekday,
    latestTap: latest
      ? { time: latest.trip.time, date: latest.trip.date, stop: latest.trip.stop, route: latest.trip.route }
      : null,
    earliestTap: (earliestMorning || earliest)
      ? {
          time: (earliestMorning || earliest).trip.time,
          date: (earliestMorning || earliest).trip.date,
          stop: (earliestMorning || earliest).trip.stop,
          route: (earliestMorning || earliest).trip.route,
        }
      : null,
    nightRides,
    afterMidnight,
    earlyRides,
    weekendRides,
    commuteRides,
    transferRides,
    timesKnown,
    nightShare,
    earlyShare,
    weekendShare,
    transferShare,
    commuteShare,
    topRouteShare,
    railShare,
    longestStreak: bestStreak,
    firstTrip: trips[0],
    lastTrip: trips[trips.length - 1],
    persona,
  };
}

function pickPersona(features) {
  const { nightShare, afterMidnight, earlyShare, weekendShare, topRouteShare, uniqueRoutes, transferShare, railShare, commuteShare } = features;
  const scores = [
    ['night-owl', nightShare * 3 + Math.min(afterMidnight, 4) * 0.12],
    ['early-bird', earlyShare * 3.2],
    ['weekend-wanderer', weekendShare * 2.4],
    ['route-loyalist', topRouteShare * 2.6],
    ['line-collector', Math.min(uniqueRoutes / 18, 1) * 2.0],
    ['transfer-tactician', transferShare * 4.5],
    ['rail-regular', railShare * 2.6],
    ['regular', commuteShare * 1.4 + 0.3],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  const [id, score] = scores[0];
  const found = PERSONAS[id] || PERSONAS.regular;
  return { id, score: round2(score), ...found };
}

export const weekdayNames = WEEKDAY_NAMES;
export const monthNames = MONTH_NAMES;

export function hourLabel(hour) {
  if (hour == null) return '';
  const suffix = hour < 12 ? 'AM' : 'PM';
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${suffix}`;
}

export function timeLabel(time) {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  const suffix = h < 12 ? 'AM' : 'PM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function shortDate(date) {
  if (!date) return '';
  const [y, m, d] = date.split('-').map(Number);
  return `${MONTH_NAMES[m - 1].slice(0, 3)} ${d}, ${y}`;
}
