/**
 * Parse SEPTA Key trip history from pasted text, HTML, or JSON.
 *
 * The SEPTA Key trip grid is a pile of nested divs, not a real table, so a
 * plain copy often arrives as one field per line. We handle three shapes:
 *   1. JSON   - our own export / the bookmarklet payload
 *   2. HTML   - copied page source or a saved page
 *   3. text   - tab-separated rows, or the one-field-per-line stream
 *
 * Pure functions; works in the browser and Node (HTML parsing needs DOMParser).
 */

const MODE_RULES = [
  [/norristown|nhsl/i, 'NHSL'],
  [/regional\s*rail|commuter\s*rail|^rail$|^train$/i, 'Regional Rail'],
  [/trackless|trolley|streetcar/i, 'Trolley'],
  [/subway|metro|market.?frankford|broad.?street|^mfl$|^bsl$/i, 'Subway'],
  [/bus/i, 'Bus'],
];

const MODE_LABELS = ['Bus', 'Subway', 'Trolley', 'Regional Rail', 'NHSL', 'Other'];

const LABEL_RULES = [
  ['exitDate', /^exit\s*date\b/i],
  ['exitStop', /^exit\s*stop\b/i],
  ['date', /^(?:entry\s*date|transaction\s*date|date(?:\s*\/\s*time)?)\b/i],
  ['stop', /^(?:entry\s*stop|stop|location)\b/i],
  ['fare', /^(?:fare|amount)\b/i],
  ['mode', /^(?:mode|service)\b/i],
  ['type', /^(?:type|fare\s*type|product)\b/i],
  ['route', /^(?:route\s*\/?\s*vehicle\s*#?|route|vehicle\s*#?)\b/i],
];

const NOISE = /^(?:show|hide|view)\s+details|^(?:details|close|print|previous|next|page\s+\d+|\d+\s+of\s+\d+)$/i;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const MONTH_LOOKUP = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

export function normalizeMode(raw) {
  if (raw == null) return 'Other';
  const s = String(raw).trim();
  if (!s) return 'Other';
  for (const [re, mode] of MODE_RULES) {
    if (re.test(s)) return mode;
  }
  return 'Other';
}

export function isModeLabel(raw) {
  return normalizeMode(raw) !== 'Other';
}

export function modeLabel(mode) {
  return MODE_LABELS.includes(mode) ? mode : 'Other';
}

function daysInMonth(year, month) {
  if (month === 2 && (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0))) return 29;
  return DAYS_IN_MONTH[month - 1];
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Parse a date cell in any of the formats SEPTA throws at us:
 * ISO, US numeric, "Nov 22, 2026 12:47 PM", or "Today 6:55 AM".
 * Returns {date: 'YYYY-MM-DD', time: 'HH:MM'|null} or null.
 * `now` anchors Today/Yesterday; pass a fixed date in tests.
 */
export function parseDateCell(raw, now = new Date()) {
  if (raw == null) return null;
  let s = String(raw).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;

  // Strip a leading label if one survived.
  s = s.replace(/^(?:entry|exit|transaction|purchase)\s*(?:date|time|date\s*\/\s*time)?\s*[:\-]?\s*/i, '');

  // Relative: Today 6:55 AM / Yesterday 6:12 PM
  let m = s.match(/^(today|yesterday)\b(?:[,\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP])\.?M\.?)?/i);
  if (m) {
    const ref = referenceDate(now);
    const offset = m[1].toLowerCase() === 'today' ? 0 : -1;
    const base = new Date(Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate()) + offset * 86400000);
    return buildDate(
      base.getUTCFullYear(),
      base.getUTCMonth() + 1,
      base.getUTCDate(),
      m[2] == null ? null : +m[2],
      m[3] == null ? null : +m[3],
      m[4] || null,
    );
  }

  // Month name: Nov 22, 2026 12:47 PM
  m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP])\.?M\.?)?/i);
  if (m) {
    const month = MONTH_LOOKUP[m[1].slice(0, 3).toLowerCase()];
    if (!month) return null;
    return buildDate(+m[3], month, +m[2], m[4] == null ? null : +m[4], m[5] == null ? null : +m[5], m[6] || null);
  }

  // ISO: 2026-03-14[ T]23:41[:00]
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?/);
  if (m) {
    return buildDate(+m[1], +m[2], +m[3], m[4] == null ? null : +m[4], m[5] == null ? null : +m[5], null);
  }

  // US: 3/14/26 or 03/14/2026, optional 11:41 AM
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:[,\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP])\.?M\.?)?/i);
  if (m) {
    let year = +m[3];
    if (year < 100) year = year < 70 ? 2000 + year : 1900 + year;
    return buildDate(year, +m[1], +m[2], m[4] == null ? null : +m[4], m[5] == null ? null : +m[5], m[6] || null);
  }

  return null;
}

function referenceDate(now) {
  const date = now instanceof Date ? now : now == null ? new Date() : new Date(now);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function buildDate(year, month, day, hour, minute, ampm) {
  if (!year || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  let time = null;
  if (hour != null) {
    if (minute < 0 || minute > 59) return null;
    if (ampm) {
      if (hour < 1 || hour > 12) return null;
      const upper = ampm.toUpperCase();
      if (upper === 'A' && hour === 12) hour = 0;
      if (upper === 'P' && hour !== 12) hour += 12;
    } else if (hour > 23) {
      return null;
    }
    time = `${pad2(hour)}:${pad2(minute)}`;
  }
  return { date: `${year}-${pad2(month)}-${pad2(day)}`, time };
}

export function parseMoney(raw) {
  if (raw == null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : null;
  const m = String(raw).match(/-?\$?\s*([\d,]+(?:\.\d{1,2})?)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function looksLikeFare(value) {
  return /^-?\$?\s*[\d,]+(?:\.\d{1,2})?$/.test(value || '');
}

function looksLikeType(value) {
  return /key\s*card|travel\s*wallet|transfer|pass|single|senior|student|reduced|employee|ride/i.test(value || '');
}

function cleanRoute(value) {
  return String(value || '')
    .replace(/^(?:route\s*\/?\s*vehicle\s*#?|route|vehicle\s*#?)\s*/i, '')
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanStop(value) {
  return String(value || '').replace(/^(?:entry\s*stop|exit\s*stop|stop|location)\s*[:\-]?\s*/i, '').replace(/\s+/g, ' ').trim();
}

const METRO_ROUTE_NAMES = {
  L1: 'Market-Frankford Line',
  B1: 'Broad Street Line',
  B2: 'Broad Street Express',
  B3: 'Broad-Ridge Spur',
  T1: 'Lancaster Avenue Line',
  T2: 'Baltimore Avenue Line',
  T3: 'Chester Avenue Line',
  T4: 'Woodland Avenue Line',
  T5: 'Elmwood Avenue Line',
  G1: 'Girard Avenue Line',
  M1: 'Norristown High Speed Line',
  D1: 'Media Line',
  D2: 'Sharon Hill Line',
  MFL: 'Market-Frankford Line',
  BSL: 'Broad Street Line',
  NHSL: 'Norristown High Speed Line',
};

function routeCode(value) {
  const cleaned = cleanRoute(value);
  // SEPTA Key writes "L1/-" for rail (no vehicle) and "T2/9045" for trolleys.
  const m = cleaned.match(/^([A-Za-z]{0,2}\d{1,4})\s*\/\s*(\d{1,5}|-)$/);
  return m ? m[1] : cleaned;
}

function normalizeRoute(value, mode) {
  const code = routeCode(value);
  if (!code) return '';
  if (code === '999') return 'Unknown route';
  const key = code.toUpperCase();
  const name = METRO_ROUTE_NAMES[key];
  if (!name) return code;
  if (mode === 'Subway' && /^(?:L1|B[123]|M1|MFL|BSL)$/.test(key)) return name;
  if (mode === 'Trolley' && /^(?:T[1-5]|G1|D[12])$/.test(key)) return name;
  if (mode === 'NHSL' && /^(?:M1|NHSL)$/.test(key)) return name;
  return code;
}

function blankTrip() {
  return {
    date: null,
    time: null,
    stop: '',
    fare: null,
    mode: 'Other',
    fareType: '',
    route: '',
    exitStop: '',
    exitDate: null,
    exitTime: null,
  };
}

function splitLabel(line) {
  for (const [field, re] of LABEL_RULES) {
    const m = line.match(re);
    if (m) {
      const value = line.slice(m[0].length).replace(/^[\s:.\-#]+/, '').trim();
      return { field, value };
    }
  }
  return null;
}

function isPureLabel(line) {
  const label = splitLabel(String(line || ''));
  return Boolean(label && !label.value);
}

function isHeaderRun(lines, index) {
  return isPureLabel(lines[index]) && isPureLabel(lines[index + 1]) && isPureLabel(lines[index + 2]);
}

function splitCsvLine(line) {
  const cells = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      cells.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

function applyField(trip, field, value) {
  if (!value) return;
  switch (field) {
    case 'stop':
      trip.stop = cleanStop(value);
      break;
    case 'exitStop':
      trip.exitStop = cleanStop(value);
      break;
    case 'fare': {
      const fare = parseMoney(value);
      if (fare != null) trip.fare = fare;
      break;
    }
    case 'mode':
      trip.mode = normalizeMode(value);
      break;
    case 'type':
      trip.fareType = value.trim();
      break;
    case 'route':
      trip.route = normalizeRoute(value, trip.mode);
      break;
    default:
      break;
  }
}

function assignInOrder(trip, value) {
  if (!trip.stop && !looksLikeFare(value) && !isModeLabel(value) && !looksLikeType(value) && value.length < 80) {
    trip.stop = cleanStop(value);
    return;
  }
  if (trip.fare == null && looksLikeFare(value)) {
    const fare = parseMoney(value);
    if (fare != null) {
      trip.fare = fare;
      return;
    }
  }
  if (isModeLabel(value) && /^(?:bus|subway|metro|trolley|streetcar|trackless|regional\s*rail|rail|train|norristown|nhsl|market|broad|mfl|bsl)/i.test(value)) {
    trip.mode = normalizeMode(value);
    return;
  }
  if (!trip.fareType && !trip.route) {
    if (looksLikeType(value)) {
      trip.fareType = value;
      return;
    }
    // Five-field copies (no Type column) leave a short route code next.
    if (value.length <= 12 && !/\s/.test(value)) {
      trip.route = normalizeRoute(value, trip.mode);
      return;
    }
    trip.fareType = value;
    return;
  }
  if (!trip.fareType && !looksLikeFare(value) && !isModeLabel(value)) {
    trip.fareType = value;
    return;
  }
  if (!trip.route && value.length <= 24) {
    trip.route = normalizeRoute(value, trip.mode);
  }
}

/**
 * One-field-per-line stream, with or without labels.
 * Order after the date is Entry Stop, Fare, Mode, Type, Route/Vehicle #.
 */
export function parseText(text, options = {}) {
  const now = options.now ?? new Date();
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\u00a0/g, ' ').replace(/[ \t]+$/, '').trim())
    .filter((line) => line.length > 0 && !NOISE.test(line));

  const tabular = lines.filter((line) => line.split('\t').length >= 3);
  const firstLooksTabular = lines.length > 0 && lines[0].split('\t').length >= 3 && /date/i.test(lines[0]) && /stop|location/i.test(lines[0]);
  if (tabular.length >= 3 && tabular.length / Math.max(lines.length, 1) >= 0.5) {
    return parseTabular(lines, 'text', now);
  }
  if (firstLooksTabular) {
    return parseTabular(lines, 'text', now);
  }
  if (lines.length > 2 && lines[0].includes(',') && /date/i.test(lines[0]) && /stop|location/i.test(lines[0])) {
    return parseTabular(lines.map((line) => splitCsvLine(line).join('\t')), 'text', now);
  }

  const trips = [];
  let current = null;
  let pending = null;

  const ensure = () => {
    if (!current) {
      current = blankTrip();
      trips.push(current);
    }
    return current;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    // A repeated column-header block (six bare labels in a row) is not data.
    if (pending == null && isHeaderRun(lines, index)) {
      while (index + 1 < lines.length && isPureLabel(lines[index + 1])) index += 1;
      continue;
    }

    const label = splitLabel(line);
    if (label) {
      if (label.field === 'date' || label.field === 'exitDate') {
        if (!label.value) {
          pending = label.field;
          continue;
        }
        const parsed = parseDateCell(label.value, now);
        if (parsed) {
          if (label.field === 'date') {
            current = blankTrip();
            current.date = parsed.date;
            current.time = parsed.time;
            trips.push(current);
          } else {
            const t = ensure();
            t.exitDate = parsed.date;
            t.exitTime = parsed.time;
          }
          pending = null;
          continue;
        }
      }
      if (label.value) {
        applyField(ensure(), label.field, label.value);
        pending = null;
      } else {
        pending = label.field;
      }
      continue;
    }

    if (pending) {
      if (pending === 'date') {
        const parsed = parseDateCell(line, now);
        if (parsed) {
          current = blankTrip();
          current.date = parsed.date;
          current.time = parsed.time;
          trips.push(current);
          pending = null;
          continue;
        }
      } else if (pending === 'exitDate') {
        const parsed = parseDateCell(line, now);
        if (parsed) {
          const t = ensure();
          t.exitDate = parsed.date;
          t.exitTime = parsed.time;
          pending = null;
          continue;
        }
      } else {
        applyField(ensure(), pending, line);
        pending = null;
        continue;
      }
    }

    const parsedDate = parseDateCell(line, now);
    if (parsedDate) {
      current = blankTrip();
      current.date = parsedDate.date;
      current.time = parsedDate.time;
      trips.push(current);
      continue;
    }

    if (current) assignInOrder(current, line);
  }

  return finish(trips, 'text', []);
}

function parseTabular(lines, format, now = new Date()) {
  const rows = lines.map((line) => line.split('\t').map((cell) => cell.trim()));
  const headerIdx = rows.findIndex(
    (row) => row.some((cell) => /date/i.test(cell) && !/exit/i.test(cell)) && row.some((cell) => /stop|location/i.test(cell)),
  );

  let map;
  if (headerIdx >= 0) {
    const header = rows[headerIdx].map((cell) => cell.toLowerCase());
    const find = (re, notRe) => header.findIndex((cell) => re.test(cell) && (!notRe || !notRe.test(cell)));
    map = {
      date: find(/date/, /exit/),
      stop: find(/stop|location/, /exit/),
      fare: find(/fare|amount/),
      mode: find(/mode|service/),
      type: find(/type|product/),
      route: find(/route|vehicle/),
      exitDate: find(/exit.*date|date.*exit/),
      exitStop: find(/exit.*stop|stop.*exit/),
    };
  } else {
    map = { date: 0, stop: 1, fare: 2, mode: 3, type: 4, route: 5, exitDate: -1, exitStop: -1 };
  }

  const trips = [];
  for (let i = headerIdx + 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || row.length < 2) continue;
    const parsed = parseDateCell(row[map.date >= 0 ? map.date : 0], now);
    if (!parsed) continue;
    const pick = (idx) => (idx >= 0 && idx < row.length ? row[idx] : '');
    const exit = map.exitDate >= 0 ? parseDateCell(pick(map.exitDate), now) : null;
    trips.push(
      normalizeTrip(
        {
          date: parsed.date,
          time: parsed.time,
          stop: pick(map.stop),
          fare: pick(map.fare),
          mode: pick(map.mode),
          fareType: pick(map.type),
          route: pick(map.route),
          exitStop: pick(map.exitStop),
          exitDate: exit ? exit.date : null,
          exitTime: exit ? exit.time : null,
        },
        now,
      ),
    );
  }

  return finish(trips.filter(Boolean), format, []);
}

export function normalizeTrip(input, now) {
  if (!input || typeof input !== 'object') return null;
  const get = (...keys) => {
    for (const key of keys) {
      if (input[key] != null && input[key] !== '') return input[key];
    }
    return null;
  };

  const rawDate = get('date', 'entryDate', 'entry_date', 'transactionDate', 'transaction_date', 'timestamp', 'ts', 'datetime', 'dateTime');
  const rawTime = get('time', 'entryTime', 'entry_time');
  const parsed = parseDateCell(rawTime ? `${rawDate} ${rawTime}` : rawDate, now);
  if (!parsed) return null;

  const exitRaw = get('exitDate', 'exit_date', 'exitTimestamp', 'exit_timestamp');
  const exitTime = get('exitTime', 'exit_time');
  const exitParsed = parseDateCell(exitTime ? `${exitRaw} ${exitTime}` : exitRaw, now);
  const mode = normalizeMode(get('mode', 'service', 'transportation', 'modeName'));
  const route = normalizeRoute(get('route', 'routeVehicle', 'route_vehicle', 'routeName', 'route_name', 'line') || '', mode);

  return {
    date: parsed.date,
    time: parsed.time,
    stop: cleanStop(get('stop', 'entryStop', 'entry_stop', 'location', 'station') || ''),
    fare: parseMoney(get('fare', 'amount', 'price', 'fareAmount', 'fare_amount')),
    mode,
    fareType: String(get('fareType', 'fare_type', 'type', 'product', 'passType') || '').trim(),
    route,
    exitStop: cleanStop(get('exitStop', 'exit_stop', 'destination') || ''),
    exitDate: exitParsed ? exitParsed.date : null,
    exitTime: exitParsed ? exitParsed.time : null,
  };
}

export function tripKey(trip) {
  return [trip.date, trip.time || '', trip.stop, trip.route, trip.mode, trip.fare == null ? '' : trip.fare].join('|');
}

function finish(trips, format, warnings) {
  const valid = trips.filter(
    (trip) =>
      trip &&
      trip.date &&
      !/^(?:load|reload|purchase|add\s*value|top\s*up)/i.test(trip.fareType || '') &&
      (trip.stop || trip.route || trip.mode !== 'Other'),
  );
  const seen = new Set();
  const deduped = [];
  for (const trip of valid) {
    const key = tripKey(trip);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(trip);
  }

  deduped.sort((a, b) => {
    const ak = `${a.date} ${a.time || '99:99'}`;
    const bk = `${b.date} ${b.time || '99:99'}`;
    return ak.localeCompare(bk);
  });

  if (!deduped.length) {
    warnings.push('No trips found. Copy the whole trip history list — dates, stops, fares — and try again.');
  }

  return { trips: deduped, format, warnings };
}

export function parseJson(text, options = {}) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error('That JSON did not parse. Re-check the export file.');
  }
  const arr = Array.isArray(data) ? data : data.trips || data.entries || data.history || data.rows;
  if (!Array.isArray(arr)) throw new Error('That JSON has no trip array in it.');
  const trips = arr.map((item) => normalizeTrip(item, options.now)).filter(Boolean);
  return finish(trips, 'json', []);
}

export function parseHtml(html, options = {}) {
  let text = '';
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    const rows = [...doc.querySelectorAll('tr')]
      .map((tr) => [...tr.cells].map((cell) => cell.innerText.trim()).join('\t'))
      .filter((row) => row.split('\t').some(Boolean));
    text = rows.length ? rows.join('\n') : doc.body?.innerText || doc.body?.textContent || '';
  } else {
    text = String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, '\n');
  }
  return parseText(text, options);
}

export function parseInput(raw, options = {}) {
  const text = String(raw ?? '').trim();
  if (!text) throw new Error('Paste your trip history first.');
  if (text.startsWith('{') || text.startsWith('[')) return parseJson(text, options);
  if (options.allowHtml !== false && /<(?:!doctype|html|body|div|table|span|p)\b/i.test(text)) return parseHtml(text, options);
  return parseText(text, options);
}
