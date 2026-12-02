/**
 * Render a real trip export (TSV text) through the app and save the poster PNG.
 *
 *   npm run serve &
 *   node tools/render-data.mjs artifacts/trips-real.tsv artifacts/poster-real.png
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CHROME = process.env.CHROME || 'google-chrome';
const APP = process.env.APP_URL || 'http://127.0.0.1:8099/';
const DATA = resolve(process.argv[2] || '');
const OUT = resolve(process.argv[3] || 'artifacts/poster-real.png');
const PORT = 9227;
const userDir = mkdtempSync(join(process.env.TMPDIR || '/tmp', 'kw-real-'));

if (!process.argv[2]) {
  console.error('usage: node tools/render-data.mjs <trips.tsv> <out.png>');
  process.exit(1);
}

const trips = readFileSync(DATA, 'utf8');
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDir}`,
    '--window-size=1200,1400',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
let seq = 0;
const pending = new Map();

function send(method, params = {}) {
  return new Promise((resolvePromise, reject) => {
    const id = (seq += 1);
    pending.set(id, { resolve: resolvePromise, reject });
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

async function waitFor(fn, label, timeout = 20000) {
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
  await new Promise((resolvePromise, reject) => {
    ws.onopen = resolvePromise;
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

  await evaluate(`(() => {
    const ta = document.querySelector('#trip-input');
    ta.value = ${JSON.stringify(trips)};
    document.querySelector('#btn-generate').click();
  })()`);

  await waitFor(
    () => evaluate('!document.querySelector("#screen-story").classList.contains("hidden")'),
    'story screen',
  );

  const status = await evaluate('document.querySelector("#status").textContent');
  console.log(status);

  await evaluate('for (let i = 0; i < 20; i += 1) document.querySelector("#btn-next").click()');
  await waitFor(() => evaluate('!!document.querySelector("#poster-canvas")'), 'poster canvas');
  await evaluate('document.fonts ? document.fonts.ready.then(() => true) : true');
  await new Promise((r) => setTimeout(r, 1000));

  const dataUrl = await evaluate('document.querySelector("#poster-canvas").toDataURL("image/png")');
  if (!dataUrl || !dataUrl.startsWith('data:image/png;base64,')) throw new Error('canvas did not export a PNG');
  writeFileSync(OUT, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log(`wrote ${OUT}`);
} finally {
  try {
    ws?.close();
  } catch {
    /* ignore */
  }
  chrome.kill('SIGKILL');
}
