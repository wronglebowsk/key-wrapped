import { parseInput, tripKey } from './parse.js';
import { analyze, listYears, hourLabel, timeLabel, shortDate } from './stats.js';
import { sampleTrips } from './sample.js';

const STORAGE_KEY = 'keywrapped.trips.v1';
const MODE_COLORS = ['#f7c948', '#4d8dff', '#ff6b6b', '#5ad2a0', '#b78cff', '#8fa3c8'];
const $ = (sel) => document.querySelector(sel);

const state = { trips: [], year: null, stats: null, cards: [], index: 0 };

document.addEventListener('DOMContentLoaded', init);

function init() {
  wire();
  renderBookmarklet();
  const params = new URLSearchParams(location.search);
  if (params.has('static')) document.documentElement.classList.add('no-anim');
  if (params.has('demo')) {
    state.trips = sampleTrips();
    startStory('2026');
    const card = Number(params.get('card'));
    if (Number.isFinite(card) && card > 0) {
      state.index = Math.min(Math.max(0, Math.floor(card) - 1), state.cards.length - 1);
      renderCard();
    }
    return;
  }
  const saved = loadSaved();
  if (saved && saved.length) {
    state.trips = saved;
    $('#saved-text').textContent = `${saved.length.toLocaleString()} trips saved in this browser.`;
    $('#saved-banner').classList.remove('hidden');
  }
}

function wire() {
  $('#btn-generate').addEventListener('click', () => ingest($('#trip-input').value));
  $('#btn-sample').addEventListener('click', () => useTrips(sampleTrips(), 'sample', true));
  $('#file-input').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      ingest(await file.text());
    } catch (err) {
      announce(err.message, true);
    }
    event.target.value = '';
  });
  $('#btn-resume').addEventListener('click', () => {
    if (!state.trips.length) return;
    startStory(listYears(state.trips).at(-1));
  });
  $('#btn-clear').addEventListener('click', clearSaved);
  $('#btn-close').addEventListener('click', showImport);
  $('#btn-prev').addEventListener('click', prev);
  $('#btn-next').addEventListener('click', next);
  $('#card-host').addEventListener('click', onCardClick);
  window.addEventListener('message', onExternalImport);
  let touchStart = null;
  $('#card-host').addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length === 1) touchStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    },
    { passive: true },
  );
  $('#card-host').addEventListener(
    'touchend',
    (event) => {
      if (!touchStart) return;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - touchStart.x;
      const dy = touch.clientY - touchStart.y;
      touchStart = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (dx < 0) next();
        else prev();
      }
    },
    { passive: true },
  );
  $('#story-year').addEventListener('change', (event) => {
    startStory(event.target.value === 'all' ? null : event.target.value);
  });
  document.addEventListener('keydown', (event) => {
    if ($('#screen-story').classList.contains('hidden')) return;
    if (event.key === 'ArrowRight' || event.key === ' ') {
      event.preventDefault();
      next();
    } else if (event.key === 'ArrowLeft') {
      prev();
    } else if (event.key === 'Escape') {
      showImport();
    }
  });
}

function ingest(text) {
  try {
    const { trips, format, warnings } = parseInput(text);
    if (!trips.length) throw new Error(warnings[0] || 'No trips found.');
    useTrips(trips, format);
  } catch (err) {
    announce(err.message, true);
  }
}

function useTrips(trips, format, replace = false) {
  const before = state.trips.length;
  state.trips = replace ? trips : mergeTrips(state.trips, trips);
  saveSaved();
  const added = state.trips.length - before;
  const suffix = !replace && before > 0 ? ` · ${added.toLocaleString()} new, ${state.trips.length.toLocaleString()} total` : '';
  announce(`Parsed ${trips.length.toLocaleString()} trips (${format})${suffix}.`, false);
  startStory(listYears(state.trips).at(-1));
}

function mergeTrips(existing, incoming) {
  const seen = new Set(existing.map(tripKey));
  const merged = [...existing];
  for (const trip of incoming) {
    const key = tripKey(trip);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(trip);
  }
  return merged.sort((a, b) => `${a.date} ${a.time || '99:99'}`.localeCompare(`${b.date} ${b.time || '99:99'}`));
}

/**
 * A userscript/extension running on septakey.org hands over the page text with
 * postMessage. It never sends credentials; this only receives trip rows.
 */
function onExternalImport(event) {
  if (event.origin !== 'https://www.septakey.org' && event.origin !== 'https://septakey.org') return;
  const data = event.data;
  if (!data || data.type !== 'keywrapped:import' || typeof data.text !== 'string') return;
  try {
    const { trips, warnings } = parseInput(data.text);
    if (!trips.length) throw new Error(warnings[0] || 'No trips found in the SEPTA data.');
    state.trips = mergeTrips(state.trips, trips);
    saveSaved();
    startStory(listYears(state.trips).at(-1));
    toast(`Imported ${trips.length.toLocaleString()} trips from SEPTA.`);
    if (event.source && typeof event.source.postMessage === 'function') {
      event.source.postMessage({ type: 'keywrapped:ack' }, event.origin);
    }
  } catch (err) {
    toast(err.message);
  }
}

function startStory(year) {
  try {
    state.year = year;
    state.stats = analyze(state.trips, year);
    state.cards = buildCards(state.stats);
    state.index = 0;
    $('#screen-import').classList.add('hidden');
    $('#screen-story').classList.remove('hidden');
    renderYearSelect();
    renderCard();
  } catch (err) {
    announce(err.message, true);
  }
}

function renderYearSelect() {
  const years = listYears(state.trips);
  const selected = state.year == null ? 'all' : String(state.year);
  $('#story-year').innerHTML =
    years.map((y) => `<option value="${esc(y)}"${selected === y ? ' selected' : ''}>${esc(y)}</option>`).join('') +
    `<option value="all"${selected === 'all' ? ' selected' : ''}>All time</option>`;
}

function buildCards(s) {
  const yearLabel = s.year || 'All time';
  const range = s.firstTrip && s.lastTrip ? `${shortDate(s.firstTrip.date)} – ${shortDate(s.lastTrip.date)}` : '';
  const heading = s.year ? 'Your year,<br>one tap at a time.' : 'Your SEPTA story,<br>one tap at a time.';
  const cards = [];

  cards.push({
    cls: 'card--intro',
    html: `
      <p class="kicker">Key Wrapped · ${esc(yearLabel)}</p>
      <h1 class="display">${heading}</h1>
      <div class="mega">${num(s.totalRides)}</div>
      <p class="sub">rides across ${num(s.daysRidden)} days on SEPTA</p>
      ${range ? `<p class="fine">${esc(range)}</p>` : ''}`,
  });

  if (s.faresKnown) {
    cards.push({
      html: `
        <p class="kicker">The damage</p>
        <h2>What the turnstile saw</h2>
        <div class="mega">$${money(s.totalSpend)}</div>
        <p class="sub">${s.avgFare == null ? '' : `$${money(s.avgFare)} average per tap`}${
          s.transferRides ? ` · ${num(s.transferRides)} transfers` : ''
        }</p>`,
    });
  }

  if (s.topRoutes.length) {
    const [top, ...rest] = s.topRoutes;
    cards.push({
      html: `
        <p class="kicker">Your ride-or-die</p>
        <h2>You spent the year with</h2>
        <div class="mega mega--text">${esc(top.name)}</div>
        <p class="sub">${num(top.count)} rides · ${pct(top.count / s.totalRides)}% of your taps</p>
        ${
          rest.length
            ? `<ul class="rank">${rest
                .map((row) => `<li><b>${esc(row.name)}</b><span>${num(row.count)} rides</span></li>`)
                .join('')}</ul>`
            : ''
        }
        ${s.unknownRouteRides ? `<p class="fine">${num(s.unknownRouteRides)} rides had no route reported.</p>` : ''}`,
    });
  }

  if (s.topStops.length) {
    const [top, ...rest] = s.topStops;
    cards.push({
      html: `
        <p class="kicker">Home base</p>
        <h2>Your most-used stop</h2>
        <div class="mega mega--text">${esc(top.name)}</div>
        <p class="sub">${num(top.count)} boardings</p>
        ${
          rest.length
            ? `<ul class="rank">${rest
                .slice(0, 2)
                .map((row) => `<li><b>${esc(row.name)}</b><span>${num(row.count)} times</span></li>`)
                .join('')}</ul>`
            : ''
        }`,
    });
  }

  if (s.byMode.length) {
    cards.push({
      html: `
        <p class="kicker">How you moved</p>
        <h2>Your mode mix</h2>
        <div class="bars">
          ${s.byMode
            .map(
              (row, i) => `
            <div class="row">
              <span class="mode">${esc(row.mode)}</span>
              <span class="bar"><i style="width:${Math.max(3, Math.round(row.share * 100))}%;background:${MODE_COLORS[i % MODE_COLORS.length]}"></i></span>
              <span class="pct">${pct(row.share)}%</span>
            </div>`,
            )
            .join('')}
        </div>`,
    });
  }

  if (s.timesKnown) {
    const stats = [];
    if (s.latestTap) stats.push([timeLabel(s.latestTap.time), 'latest tap']);
    if (s.earliestTap) stats.push([timeLabel(s.earliestTap.time), 'earliest tap']);
    if (s.busiestWeekday) stats.push([s.busiestWeekday.name, 'busiest day']);
    if (s.busiestHour) stats.push([hourLabel(s.busiestHour.hour), 'busiest hour']);
    cards.push({
      html: `
        <p class="kicker">Your riding rhythm</p>
        <h2>When the city moved you</h2>
        <div class="mega mega--text">${pct(s.nightShare)}%</div>
        <p class="sub">of your taps were between 10 PM and 5 AM${s.afterMidnight ? ` · ${num(s.afterMidnight)} after midnight` : ''}</p>
        <div class="statgrid">
          ${stats.map(([value, label]) => `<div><b>${esc(value)}</b><span>${esc(label)}</span></div>`).join('')}
        </div>`,
    });
  }

  cards.push({
    html: `
      <p class="kicker">The streak</p>
      <h2>${num(s.daysRidden)} days with a tap</h2>
      <div class="mega">${num(s.longestStreak.days)}</div>
      <p class="sub">${
        s.longestStreak.days >= 2
          ? `days in a row · ${shortDate(s.longestStreak.start)} – ${shortDate(s.longestStreak.end)}`
          : 'longest run of consecutive riding days'
      }</p>`,
  });

  if (s.year) {
    const heat = heatmap(s.year, s.heat);
    cards.push({
      html: `
        <p class="kicker">${esc(s.year)} in squares</p>
        <h2>Every day you tapped in</h2>
        ${heat}
        <div class="legend"><span>less</span><i class="lv1"></i><i class="lv2"></i><i class="lv3"></i><i class="lv4"></i><span>more</span></div>`,
    });
  }

  cards.push({
    cls: 'card--persona',
    html: `
      <p class="kicker">Your transit persona</p>
      <div class="emoji">${s.persona.emoji}</div>
      <h2>${esc(s.persona.title)}</h2>
      <p class="blurb">${esc(s.persona.blurb)}</p>
      ${
        s.topStops.length
          ? `<p class="sub">Most likely to be found: ${esc(s.topStops[0].name)}${
              s.latestTap ? ` at ${esc(timeLabel(s.latestTap.time))}` : ''
            }</p>`
          : ''
      }`,
  });

  cards.push({
    cls: 'card--final',
    html: `
      <p class="kicker">That's a wrap</p>
      <h2>${esc(yearLabel)}, in one card.</h2>
      <canvas id="poster-canvas" width="1080" height="1920" aria-label="Your wrapped poster"></canvas>
      <div class="row center">
        <button id="btn-download" class="primary">Save the poster</button>
        <button id="btn-share" class="ghost">Share the stat line</button>
      </div>
      <p class="fine">Made in your browser. Nothing uploaded.</p>`,
    after(host) {
      const canvas = host.querySelector('#poster-canvas');
      if (!canvas) return;
      const render = () => drawPoster(canvas, state.stats);
      if (document.fonts?.ready) document.fonts.ready.then(render);
      else render();
      host.querySelector('#btn-download').addEventListener('click', () => downloadPoster(canvas, state.stats));
      host.querySelector('#btn-share').addEventListener('click', () => shareStats(state.stats));
    },
  });

  return cards;
}

function renderCard() {
  const host = $('#card-host');
  const card = state.cards[state.index];
  host.innerHTML = `<article class="card ${card.cls || ''}">${card.html}</article>`;
  host.scrollTop = 0;
  $('#progress-fill').style.width = `${((state.index + 1) / state.cards.length) * 100}%`;
  $('#card-count').textContent = `${state.index + 1} / ${state.cards.length}`;
  $('#btn-prev').disabled = state.index === 0;
  $('#btn-next').disabled = state.index === state.cards.length - 1;
  if (card.after) card.after(host);
}

function next() {
  if (state.index < state.cards.length - 1) {
    state.index += 1;
    renderCard();
  }
}

function prev() {
  if (state.index > 0) {
    state.index -= 1;
    renderCard();
  }
}

function onCardClick(event) {
  if (event.target.closest('button, a, input, select, canvas')) return;
  if (window.getSelection()?.toString()) return;
  next();
}

function showImport() {
  $('#screen-story').classList.add('hidden');
  $('#screen-import').classList.remove('hidden');
}

function announce(message, bad = false) {
  const el = $('#status');
  el.textContent = message;
  el.className = `status ${bad ? 'error' : 'ok'}`;
}

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => el.classList.remove('show'), 2200);
}

function clearSaved() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  state.trips = [];
  $('#saved-banner').classList.add('hidden');
  $('#trip-input').value = '';
  announce('Cleared the trips saved in this browser.');
}

function saveSaved() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, savedAt: Date.now(), trips: state.trips }));
  } catch {
    announce('Parsed, but this browser would not let the data be saved locally.', true);
  }
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!Array.isArray(data.trips)) return null;
    return data.trips.filter((trip) => trip && typeof trip.date === 'string');
  } catch {
    return null;
  }
}

function renderBookmarklet() {
  const code =
    "javascript:(function(){var t=document.body.innerText;function ok(){alert('Trip history copied. Paste it into Key Wrapped.');}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(ok).catch(function(){window.prompt('Copy this text and paste it into Key Wrapped:',t);});}else{window.prompt('Copy this text and paste it into Key Wrapped:',t);}})();";
  const link = $('#bookmarklet-link');
  link.href = code;
  link.addEventListener('click', (event) => {
    event.preventDefault();
    toast('Drag this link to your bookmarks bar, then click it on the Trip History page.');
  });
}

function heatmap(year, heat) {
  const y = Number(year);
  const start = Date.UTC(y, 0, 1);
  const end = Date.UTC(y, 11, 31);
  const pad = new Date(start).getUTCDay();
  const totalDays = Math.round((end - start) / 86400000) + 1;
  const max = Math.max(1, ...Object.values(heat));
  let cells = '';
  for (let i = 0; i < pad; i += 1) cells += '<i class="pad"></i>';
  for (let i = 0; i < totalDays; i += 1) {
    const day = new Date(start + i * 86400000);
    const date = `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`;
    const count = heat[date] || 0;
    const level = count === 0 ? 0 : Math.max(1, Math.ceil((count / max) * 4));
    cells += `<i class="lv${level}" title="${date}: ${count} ride${count === 1 ? '' : 's'}"></i>`;
  }
  return `<div class="heat">${cells}</div>`;
}

/* ---------- poster ---------- */

function drawPoster(canvas, s) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const P = 84;
  const inner = W - P * 2;

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#07101f');
  bg.addColorStop(0.55, '#0a1830');
  bg.addColorStop(1, '#101c3a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(90, 90, 10, 90, 90, 760);
  glow.addColorStop(0, 'rgba(77,141,255,0.32)');
  glow.addColorStop(1, 'rgba(77,141,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#f7c948';
  setFont(ctx, 28, 700);
  letterSpacing(ctx, 6);
  ctx.fillText('KEY WRAPPED', P, 120);
  letterSpacing(ctx, 0);

  const yearText = s.year || 'ALL TIME';
  const yearSize = fitFont(ctx, yearText, inner, s.year ? 200 : 132, 800, 72);
  setFont(ctx, yearSize, 800);
  ctx.fillStyle = '#f4f7ff';
  ctx.fillText(yearText, P - 6, 330);

  setFont(ctx, 38, 500);
  ctx.fillStyle = '#9aabc7';
  ctx.fillText('Your year on SEPTA', P, 390);

  // hero panel
  panel(ctx, P, 448, inner, 300);
  setFont(ctx, 180, 800);
  ctx.fillStyle = '#f7c948';
  ctx.fillText(num(s.totalRides), P + 46, 652);
  setFont(ctx, 32, 600);
  ctx.fillStyle = '#9aabc7';
  ctx.fillText('rides', P + 52, 704);

  const colX = W - P - 300;
  setFont(ctx, 56, 800);
  ctx.fillStyle = '#f4f7ff';
  ctx.fillText(num(s.daysRidden), colX, 560);
  ctx.fillText(num(s.uniqueRoutes), colX, 660);
  setFont(ctx, 28, 500);
  ctx.fillStyle = '#9aabc7';
  ctx.fillText('days on SEPTA', colX, 604);
  ctx.fillText('routes ridden', colX, 704);

  // top route
  const topRoute = s.topRoutes[0];
  label(ctx, 'TOP ROUTE', P, 834);
  setFont(ctx, fitFont(ctx, topRoute ? topRoute.name : '—', inner, 80, 800, 34), 800);
  ctx.fillStyle = '#f4f7ff';
  ctx.fillText(topRoute ? topRoute.name : '—', P, 912);
  setFont(ctx, 28, 500);
  ctx.fillStyle = '#9aabc7';
  ctx.fillText(topRoute ? `${num(topRoute.count)} rides · ${pct(topRoute.count / s.totalRides)}% of your taps` : 'no route data', P, 956);

  // top stop
  const topStop = s.topStops[0];
  label(ctx, 'TOP STOP', P, 1054);
  setFont(ctx, fitFont(ctx, topStop ? topStop.name : '—', inner, 64, 800, 30), 800);
  ctx.fillStyle = '#f4f7ff';
  ctx.fillText(topStop ? topStop.name : '—', P, 1126);
  setFont(ctx, 28, 500);
  ctx.fillStyle = '#9aabc7';
  ctx.fillText(topStop ? `${num(topStop.count)} boardings` : 'no stop data', P, 1170);

  // modes
  label(ctx, 'HOW YOU MOVED', P, 1252);
  const modes = s.byMode.slice(0, 3);
  modes.forEach((row, i) => {
    const y = 1308 + i * 78;
    setFont(ctx, 28, 700);
    ctx.fillStyle = '#f4f7ff';
    ctx.fillText(row.mode, P, y);
    setFont(ctx, 24, 600);
    ctx.fillStyle = '#9aabc7';
    const share = `${pct(row.share)}%`;
    ctx.fillText(share, W - P - ctx.measureText(share).width, y);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(P, y + 14, inner, 12, 6) : ctx.rect(P, y + 14, inner, 12);
    ctx.fill();
    ctx.fillStyle = MODE_COLORS[i % MODE_COLORS.length];
    const w = Math.max(8, inner * row.share);
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(P, y + 14, w, 12, 6) : ctx.rect(P, y + 14, w, 12);
    ctx.fill();
  });

  // persona
  panel(ctx, P, 1518, inner, 224);
  setFont(ctx, 50, 800);
  ctx.fillStyle = '#f7c948';
  ctx.fillText(fitText(ctx, s.persona.title, inner - 80), P + 40, 1600);
  setFont(ctx, 28, 500);
  ctx.fillStyle = '#c5d2e8';
  drawWrapped(ctx, s.persona.blurb, P + 40, 1652, inner - 80, 40, 2);

  setFont(ctx, 24, 500);
  ctx.fillStyle = '#7286a5';
  const range = s.firstTrip && s.lastTrip ? `${shortDate(s.firstTrip.date)} – ${shortDate(s.lastTrip.date)}` : '';
  ctx.fillText(range ? `${range} · Unofficial` : 'Unofficial · trip history', P, 1846);
  ctx.fillText('key wrapped', W - P - ctx.measureText('key wrapped').width, 1846);
}

function setFont(ctx, size, weight) {
  ctx.font = `${weight} ${size}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
}

function letterSpacing(ctx, px) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

function fitFont(ctx, text, maxWidth, startSize, weight, minSize) {
  let size = startSize;
  while (size > minSize) {
    setFont(ctx, size, weight);
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 4;
  }
  return size;
}

function fitText(ctx, text, maxWidth) {
  let out = String(text);
  if (ctx.measureText(out).width <= maxWidth) return out;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

function panel(ctx, x, y, w, h) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, 28);
  else ctx.rect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function label(ctx, text, x, y) {
  setFont(ctx, 26, 700);
  ctx.fillStyle = '#7286a5';
  letterSpacing(ctx, 4);
  ctx.fillText(text, x, y);
  letterSpacing(ctx, 0);
}

function drawWrapped(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else {
      line = test;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  lines.forEach((entry, i) => ctx.fillText(entry, x, y + i * lineHeight));
}

function downloadPoster(canvas, s) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `septa-wrapped-${s.year || 'all-time'}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, 'image/png');
}

async function shareStats(s) {
  const route = s.topRoutes[0] ? ` — mostly on the ${s.topRoutes[0].name}` : '';
  const line = `I tapped into SEPTA ${s.totalRides} times in ${s.year || 'the last year'}${route}. Apparently I'm ${s.persona.title}.`;
  try {
    if (navigator.share) await navigator.share({ text: line });
    else {
      await navigator.clipboard.writeText(line);
      toast('Stat line copied.');
    }
  } catch {
    /* share cancelled */
  }
}

/* ---------- small helpers ---------- */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function num(n) {
  return Number(n).toLocaleString();
}

function money(n) {
  return Number(n).toFixed(2);
}

function pct(share) {
  return Math.round(share * 100);
}
