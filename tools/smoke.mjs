/**
 * End-to-end smoke test: import a pasted trip history, walk the story, and
 * check that the poster canvas actually painted. Needs google-chrome and the
 * app served on :8099 (npm run serve).
 *
 *   npm run serve &
 *   npm run smoke
 */

import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';

const CHROME = process.env.CHROME || 'google-chrome';
const APP = process.env.APP_URL || 'http://127.0.0.1:8099/';
const PORT = 9223;
const userDir = mkdtempSync(join(process.env.TMPDIR || '/tmp', 'kw-smoke-'));

const fixture = `Entry Date
03/14/2026 8:05 AM
Entry Stop
15th St Station
Fare
$2.50
Mode
Bus
Type
Travel Wallet
Route/Vehicle #
42
Entry Date
03/14/2026 5:42 PM
Entry Stop
City Hall Station
Fare
$2.00
Mode
Subway
Type
Transfer
Route/Vehicle #
MFL
Entry Date
03/15/2026 12:20 AM
Entry Stop
15th St Station
Fare
$2.50
Mode
Subway
Type
Travel Wallet
Route/Vehicle #
BSL`;

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDir}`,
    '--window-size=1200,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
let seq = 0;
const pending = new Map();

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = (seq += 1);
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.result?.exceptionDetails) {
    const details = result.result.exceptionDetails;
    throw new Error(details.exception?.description || details.text || 'page exception');
  }
  return result.result?.result?.value;
}

async function waitFor(fn, label, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`timed out waiting for ${label}`);
}

try {
  let target;
  await waitFor(async () => {
    try {
      const list = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
      target = list.find((entry) => entry.type === 'page');
      return Boolean(target?.webSocketDebuggerUrl);
    } catch {
      return false;
    }
  }, 'chrome devtools');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (!message.id) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message);
  };

  await send('Runtime.enable');
  await send('Page.navigate', { url: APP });
  await waitFor(
    () => evaluate('document.readyState === "complete" && location.href.includes("8099") && !!document.querySelector("#trip-input")'),
    'import screen',
  );

  const imported = await evaluate(`(() => {
    const ta = document.querySelector('#trip-input');
    ta.value = ${JSON.stringify(fixture)};
    document.querySelector('#btn-generate').click();
    return true;
  })()`);
  if (!imported) throw new Error('could not drive the import form');

  const afterClick = await evaluate(`(() => ({
    status: document.querySelector('#status').textContent,
    storyHidden: document.querySelector('#screen-story').classList.contains('hidden'),
  }))()`);
  if (afterClick.storyHidden) console.error('import failed:', afterClick.status);

  await waitFor(
    () => evaluate('!document.querySelector("#screen-story").classList.contains("hidden")'),
    'story screen',
  );

  const state = await evaluate(`(() => ({
    count: document.querySelector('#card-count').textContent,
    status: document.querySelector('#status').textContent,
    years: [...document.querySelectorAll('#story-year option')].map((o) => o.value),
    savedBytes: (localStorage.getItem('keywrapped.trips.v1') || '').length,
    firstCard: document.querySelector('.card').innerText.replace(/\\s+/g, ' ').slice(0, 120),
  }))()`);

  // Re-import with one more trip: the app should merge, not replace.
  await evaluate('document.querySelector("#btn-close").click()');
  const merged = await evaluate(`(() => {
    const ta = document.querySelector('#trip-input');
    ta.value += "\\nEntry Date\\n03/15/2026 8:10 AM\\nEntry Stop\\n30th St Station\\nFare\\n$2.50\\nMode\\nBus\\nType\\nTravel Wallet\\nRoute/Vehicle #\\n21";
    document.querySelector('#btn-generate').click();
    const saved = JSON.parse(localStorage.getItem('keywrapped.trips.v1') || '{}');
    return {
      trips: (saved.trips || []).length,
      status: document.querySelector('#status').textContent,
      storyVisible: !document.querySelector('#screen-story').classList.contains('hidden'),
    };
  })()`);

  const external = await evaluate(`(() => {
    const text = "Entry Date\\n03/16/2026 9:00 AM\\nEntry Stop\\n30th St Station\\nFare\\n$2.90\\nMode\\nBus\\nType\\nSingle Trip\\nRoute/Vehicle #\\n21";
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'keywrapped:import', text }, origin: 'https://www.septakey.org' }));
    const saved = JSON.parse(localStorage.getItem('keywrapped.trips.v1') || '{}');
    return {
      trips: (saved.trips || []).length,
      storyVisible: !document.querySelector('#screen-story').classList.contains('hidden'),
    };
  })()`);

  await evaluate('for (let i = 0; i < 20; i += 1) document.querySelector("#btn-next").click()');
  await waitFor(() => evaluate('!!document.querySelector("#poster-canvas")'), 'poster card');
  await new Promise((r) => setTimeout(r, 1200));

  const poster = await evaluate(`(() => {
    const canvas = document.querySelector('#poster-canvas');
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let lit = 0;
    for (let i = 0; i < data.length; i += 4000) {
      if (data[i] > 90 || data[i + 1] > 90 || data[i + 2] > 90) lit += 1;
    }
    return { lit, urlLen: canvas.toDataURL().length, download: !!document.querySelector('#btn-download') };
  })()`);

  const problems = [];
  if (!state.count.includes('10')) problems.push(`expected 10 cards, got ${state.count}`);
  if (!state.years.includes('2026')) problems.push('year picker missing 2026');
  if (!(state.savedBytes > 100)) problems.push('trips were not saved to localStorage');
  if (merged.trips !== 4) problems.push(`expected 4 trips after merge, got ${merged.trips}`);
  if (!merged.storyVisible) problems.push('second import did not return to the story');
  if (external.trips !== 5) problems.push(`expected 5 trips after postMessage, got ${external.trips}`);
  if (!external.storyVisible) problems.push('postMessage import did not show the story');
  if (!(poster.lit > 20)) problems.push('poster canvas looks blank');
  if (!(poster.urlLen > 10000)) problems.push('poster PNG is suspiciously small');
  if (!poster.download) problems.push('download button missing');

  console.log(JSON.stringify({ state, merged, external, poster, problems }, null, 2));
  if (problems.length) process.exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {
    /* ignore */
  }
  chrome.kill('SIGKILL');
}
