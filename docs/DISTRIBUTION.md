# Distributing Key Wrapped

The app is static. Distribution is two pieces:

1. **Host the app** — `index.html`, `css/`, `js/`.
2. **Give people a way to hand over their own trip history** — a userscript is the recommended path,
   because it runs on septakey.org in their existing session and never sees a password.

No backend, no accounts, no database.

## 1. Build a deployable folder

```bash
cd ~/septa-wrapped
APP_URL=https://your-site.example/ npm run build
# dist/ now has index.html, css/, js/, userscript/
```

`APP_URL` is baked into the userscript's default target. If you skip it, the script points at
`http://localhost:8099/` and the user has to click **change** in the panel.

Deploy `dist/` to any static host:

- **Cloudflare Pages** — `npx wrangler pages deploy dist --project-name keywrapped`, or connect the
  repo with build command `APP_URL=https://keywrapped.pages.dev/ npm run build` and output `dist`.
- **GitHub Pages** — publish `dist/` to `gh-pages` (or use an Actions workflow). HTTPS is required.
- **Netlify** — drag `dist/` into the dashboard, or set the build command above.
- **Docker** — `docker build --build-arg APP_URL=https://your-site.example/ -t keywrapped .` then
  `docker run -p 8099:80 keywrapped`.
- **Any box** — `python3 -m http.server` behind Caddy/nginx; `tailscale serve` for a private demo.

Check `https://your-site.example/?demo=1` before sharing.

## 2. Userscript (recommended v1)

The script lives at `userscript/keywrapped.user.js` and is copied into `dist/`. After deploy:

1. User installs Tampermonkey or Violentmonkey.
2. User opens `https://your-site.example/userscript/keywrapped.user.js` and installs it.
3. User signs in at septakey.org and opens **My Activity → Trip History**.
4. A floating **Generate my Key Wrapped** button appears. It sets the date filter to All, sets
   25 trips/page, pages through everything, opens the app, and posts the page text over
   `postMessage`.

The script only reads the page the user is already on. It does not send anything to a server and
never touches credentials. If the app URL is wrong, the panel's **change** link stores the right one
in localStorage.

Mobile: Safari does not run userscripts natively. Options are the **Userscripts** app for Safari, or
the paste/bookmarklet fallback.

## 3. Bookmarklet fallback

Zero install. The app's import screen has a drag-to-bookmarks link that copies the current Trip
History page text. It cannot page automatically, so set 25/page and page through manually, or use a
month at a time. This is the fallback for locked-down browsers.

## 4. Browser extension (v2)

The extension is the polished version of the same idea:

- Manifest V3 content script on `https://www.septakey.org/trips-history*`.
- Injects the button, paginates, and `postMessage`s to the app.
- Host permissions only for septakey.org; no remote code; no trip storage.
- Distribution: Chrome Web Store ($5 one-time registration), Firefox AMO, Edge Add-ons. An unpacked
  zip is fine for friends.

Store review may ask about automation. Describe it as user-initiated, read-only, and not affiliated
with SEPTA. Do not request broad host permissions.

## 5. What not to build

A hosted username/password form. SEPTA's login is a React SPA with reCAPTCHA and a `reese84` bot
token; a server-side login is brittle, looks like phishing, and turns a fun app into a
credential-breach target. Keep the login on SEPTA's origin.

There is also no reason to store trip data server-side. localStorage is enough, and it keeps the
privacy story simple.

## 6. Privacy and legal

- No credentials, no backend, no analytics.
- Trip data stays in the user's browser. The userscript reads the page they are already viewing.
- Static hosts log IPs for delivery; pick a privacy-friendly host or disclose it.
- Add a visible "Unofficial, not affiliated with SEPTA" note. Do not use SEPTA logos.
- Avoid "SEPTA" in the domain; `keywrapped.*` is safer than `septawrapped.*`.
- SEPTA Key is a SEPTA trademark. The app's README already carries the disclaimer; keep it.
- Automation can conflict with a site's terms. Keep it user-initiated, read-only, low-rate, and
  provide a paste fallback.

## 7. Release checklist

- `npm test` and `npm run smoke` pass.
- Build with the production `APP_URL`; grep `dist/userscript/keywrapped.user.js` for it.
- Test a fresh account end to end: sign in → Trip History → button → app import.
- HTTPS, mobile layout, `?demo=1` works.
- Real exports are private: `artifacts/trips-real.tsv` and `artifacts/poster-real.png` are
  gitignored. Never ship or commit them.
- Version the userscript and add `@updateURL` / `@downloadURL` once the URL is stable.
- Add a support/issue link and a short privacy page.

## 8. Cost

Static hosting on a free tier, no server bills. A domain is optional. Chrome Web Store registration
is a one-time $5. TinyFish/Camofox are only needed for your own testing, not for users.
