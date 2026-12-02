// ==UserScript==
// @name         Key Wrapped for SEPTA Key
// @namespace    https://github.com/keywrapped
// @version      0.1.0
// @description  Adds a "Generate my Key Wrapped" button to SEPTA Key Trip History.
// @match        https://www.septakey.org/*
// @match        https://septakey.org/*
// @grant        none
// @run-at       document-idle
// @updateURL    http://localhost:8099/userscript/keywrapped.user.js
// @downloadURL  http://localhost:8099/userscript/keywrapped.user.js
// ==/UserScript==

(() => {
  'use strict';

  // Build-time replacement: `APP_URL=https://your.site/ npm run build`.
  const DEFAULT_APP_URL = 'http://localhost:8099/';
  const PANEL_ID = 'keywrapped-panel';
  const MAX_PAGES = 40;

  function getAppUrl() {
    try {
      return localStorage.getItem('keywrapped.appUrl') || DEFAULT_APP_URL;
    } catch {
      return DEFAULT_APP_URL;
    }
  }

  function setAppUrl(url) {
    try {
      localStorage.setItem('keywrapped.appUrl', url);
    } catch {
      /* ignore */
    }
  }

  function isTripsPage() {
    return location.pathname.startsWith('/trips-history');
  }

  function waitFor(fn, timeout = 8000, label = 'SEPTA page') {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const tick = () => {
        let value;
        try {
          value = fn();
        } catch {
          /* page still rendering */
        }
        if (value) return resolve(value);
        if (Date.now() - start > timeout) return reject(new Error(`Timed out waiting for ${label}.`));
        setTimeout(tick, 150);
      };
      tick();
    });
  }

  function findSelectByOption(text) {
    const wanted = String(text).trim().toLowerCase();
    return [...document.querySelectorAll('select')].find((select) =>
      [...select.options].some((option) => option.text.trim().toLowerCase() === wanted),
    );
  }

  function setSelect(select, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    if (setter) setter.call(select, value);
    else select.value = value;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function buttonByText(text) {
    const wanted = String(text).trim().toLowerCase();
    return [...document.querySelectorAll('button')].find((button) => (button.textContent || '').trim().toLowerCase() === wanted);
  }

  function pageRange() {
    const match = document.body.innerText.match(/\d+-\d+ of \d+/);
    return match ? match[0] : '';
  }

  function hasRows() {
    return document.body.innerText.includes('Entry Date') && document.body.innerText.includes('Trips per page');
  }

  function pageText() {
    const text = document.body.innerText;
    const start = text.indexOf('Entry Date');
    if (start < 0) return '';
    const end = text.indexOf('Trips per page');
    return text.slice(start, end > start ? end : undefined);
  }

  async function ensureFilters() {
    if (!findSelectByOption('Last 7 days')) {
      const filters = buttonByText('Filters');
      if (filters) filters.click();
      await waitFor(() => findSelectByOption('Last 7 days'), 5000, 'filters');
    }
    const date = findSelectByOption('Last 7 days');
    if (date) {
      const all = [...date.options].find((option) => option.text.trim() === 'All');
      if (all && date.value !== all.value) setSelect(date, all.value);
    }
    const apply = buttonByText('Apply Filters');
    if (apply) apply.click();
    await waitFor(hasRows, 12000, 'trip rows');
  }

  async function ensurePageSize() {
    const select = findSelectByOption('25');
    const option = select ? [...select.options].find((entry) => entry.text.trim() === '25') : null;
    if (select && option && select.value !== option.value) {
      const before = `${pageRange()}|${pageText().slice(0, 120)}`;
      setSelect(select, option.value);
      await waitFor(() => hasRows() && `${pageRange()}|${pageText().slice(0, 120)}` !== before, 8000, '25 rows per page');
    }
    await waitFor(hasRows, 12000, 'trip rows');
  }

  async function collectAllPages() {
    const chunks = [];
    let pages = 0;
    while (pages < MAX_PAGES) {
      await waitFor(hasRows, 12000, 'trip rows');
      const text = pageText();
      if (!text) break;
      chunks.push(text);
      pages += 1;
      const next = document.querySelector('button[aria-label="Next Page"]');
      if (!next || next.disabled) break;
      const before = `${pageRange()}|${pageText().slice(0, 120)}`;
      next.click();
      await waitFor(() => hasRows() && `${pageRange()}|${pageText().slice(0, 120)}` !== before, 12000, 'next page');
    }
    return chunks.join('\n');
  }

  function copyText(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      /* ignore */
    }
    area.remove();
    return ok;
  }

  function loadingTab(win) {
    try {
      win.document.title = 'Loading Key Wrapped…';
      win.document.body.innerHTML =
        '<p style="font:16px ui-sans-serif,system-ui,sans-serif;padding:24px;color:#111">Loading Key Wrapped…</p>';
    } catch {
      /* cross-origin before navigation */
    }
  }

  function sendToApp(win, text) {
    return new Promise((resolve) => {
      const origin = new URL(getAppUrl(), location.href).origin;
      const payload = { type: 'keywrapped:import', text };
      let acked = false;
      let tries = 0;
      const onMessage = (event) => {
        if (event.source !== win) return;
        if (event.data && event.data.type === 'keywrapped:ack') {
          acked = true;
          cleanup();
          resolve(true);
        }
      };
      const timer = setInterval(() => {
        if (acked) return;
        if (++tries > 15) {
          cleanup();
          resolve(false);
          return;
        }
        try {
          win.postMessage(payload, origin);
        } catch {
          /* window went away */
        }
      }, 700);
      const cleanup = () => {
        clearInterval(timer);
        window.removeEventListener('message', onMessage);
      };
      window.addEventListener('message', onMessage);
      try {
        win.postMessage(payload, origin);
      } catch {
        /* retry below */
      }
    });
  }

  function setStatus(message, isError = false) {
    const el = document.getElementById('keywrapped-status');
    if (!el) return;
    el.textContent = message;
    el.style.color = isError ? '#ff8d8d' : '#9aabc7';
  }

  function renderHost() {
    const el = document.getElementById('keywrapped-app-host');
    if (!el) return;
    try {
      el.textContent = new URL(getAppUrl(), location.href).host;
    } catch {
      el.textContent = getAppUrl();
    }
  }

  async function run(button) {
    button.disabled = true;
    setStatus('Opening Key Wrapped…');
    const appWin = window.open('about:blank', '_blank');
    if (appWin) loadingTab(appWin);
    try {
      setStatus('Setting the date range to All…');
      await ensureFilters();
      setStatus('Loading all pages…');
      await ensurePageSize();
      const text = await collectAllPages();
      if (!text.trim()) throw new Error('No trips found. Make sure Trip History has rows.');
      if (!appWin) {
        const copied = copyText(text);
        setStatus(
          copied
            ? 'Popup blocked. Trips copied — open Key Wrapped and paste them.'
            : 'Popup blocked. Allow popups for septakey.org and try again.',
          true,
        );
        button.disabled = false;
        return;
      }
      appWin.location.href = getAppUrl();
      const acked = await sendToApp(appWin, text);
      if (acked) {
        setStatus('Done — your wrapped is in the new tab.');
      } else {
        const copied = copyText(text);
        setStatus(
          copied
            ? 'The app did not answer. Trips copied — paste them into Key Wrapped.'
            : 'The app did not answer. Open Key Wrapped and try again.',
          true,
        );
      }
      button.disabled = false;
    } catch (error) {
      if (appWin) appWin.close();
      setStatus(error.message || 'Something went wrong.', true);
      button.disabled = false;
    }
  }

  function buildPanel() {
    if (document.getElementById(PANEL_ID)) return;
    const style = document.createElement('style');
    style.textContent = `
      #${PANEL_ID}{position:fixed;right:18px;bottom:18px;z-index:2147483647;width:252px;padding:14px;border-radius:14px;background:#081428;border:1px solid rgba(255,255,255,.16);box-shadow:0 18px 50px rgba(0,0,0,.45);font:13px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#f4f7ff}
      #${PANEL_ID} .kw-title{font-size:11px;font-weight:800;letter-spacing:.14em;color:#f7c948;margin-bottom:8px}
      #${PANEL_ID} button{width:100%;border:0;border-radius:999px;padding:11px 14px;background:#f7c948;color:#171203;font:700 14px/1 ui-sans-serif,system-ui,sans-serif;cursor:pointer}
      #${PANEL_ID} button:disabled{opacity:.6;cursor:default}
      #${PANEL_ID} .kw-status{min-height:2.8em;margin-top:9px;color:#9aabc7;font-size:12px}
      #${PANEL_ID} .kw-app{margin-top:8px;color:#7286a5;font-size:11px}
      #${PANEL_ID} .kw-app button{width:auto;background:none;color:#4d8dff;padding:0;font:inherit;text-decoration:underline}
    `;
    document.head.appendChild(style);
    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.innerHTML = `
      <div class="kw-title">KEY WRAPPED</div>
      <button type="button" id="keywrapped-go">Generate my Key Wrapped</button>
      <div class="kw-status" id="keywrapped-status">Reads this Trip History page. Nothing is uploaded.</div>
      <div class="kw-app">App: <span id="keywrapped-app-host"></span> · <button type="button" id="keywrapped-change">change</button></div>
    `;
    document.body.appendChild(panel);

    document.getElementById('keywrapped-go').addEventListener('click', (event) => {
      run(event.currentTarget);
    });
    document.getElementById('keywrapped-change').addEventListener('click', () => {
      const next = window.prompt('Key Wrapped URL', getAppUrl());
      if (!next) return;
      try {
        const parsed = new URL(next, location.href);
        if (!/^https?:$/.test(parsed.protocol)) throw new Error('bad protocol');
        setAppUrl(parsed.href);
        renderHost();
        setStatus('App URL saved.');
      } catch {
        setStatus('That is not a valid URL.', true);
      }
    });
    renderHost();
  }

  function init() {
    if (!isTripsPage() || !document.body) return;
    buildPanel();
  }

  init();
  const observer = new MutationObserver(() => init());
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
