import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const appUrl = (process.env.APP_URL || 'http://localhost:8099/').replace(/\/?$/, '/');
if (!/^https?:\/\/.+\/$/.test(appUrl)) {
  console.error('APP_URL must start with http:// or https://');
  process.exit(1);
}

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
for (const entry of ['index.html', 'css', 'js', 'userscript']) {
  await cp(entry, `dist/${entry}`, { recursive: true });
}

const userPath = 'dist/userscript/keywrapped.user.js';
let source = await readFile(userPath, 'utf8');
source = source.split('http://localhost:8099/').join(appUrl);
await writeFile(userPath, source);

console.log(`built dist/ with APP_URL=${appUrl}`);
