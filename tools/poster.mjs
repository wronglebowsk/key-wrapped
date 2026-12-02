/**
 * Render the demo poster straight to a PNG (1080x1920) for READMEs or sharing.
 *
 *   npm run serve &
 *   node tools/poster.mjs artifacts/poster-demo.png
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CHROME = process.env.CHROME || 'google-chrome';
const APP = process.env.APP_URL || 'http://127.0.0.1:8099/';
const OUT = resolve(process.argv[2] || 'artifacts/poster-demo.png');
const PORT = 9225;
const userDir = mkdtempSync(join(process.env.TMPDIR || '/tmp', 'kw-poster-'));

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
  if (result.result?.exceptionDetails) throw new Error(result.result.exceptionDetails.text || 'page exception');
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
  await send('Page.navigate', { url: `${APP}?demo=1&static=1&card=10` });
  await waitFor(() => evaluate('!!document.querySelector("#poster-canvas")'), 'poster canvas');
  await evaluate('document.fonts ? document.fonts.ready.then(() => true) : true');
  await new Promise((r) => setTimeout(r, 800));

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
