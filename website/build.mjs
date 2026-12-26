// Builds everything the website offers: the download, its size and fingerprint, and the list of AI models. Run it with: npm run site
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { advise, CATALOG } from '../server/local.js';

const SITE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(SITE, '..'), GB = 1024 ** 3, sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');

// ---- which AI each kind of computer gets, worked out by the app's own rules
const KINDS = { 8: [8, 0, 'With 8 GB of memory and no separate graphics card'], 16: [16, 0, 'With 16 GB of memory and no separate graphics card'], 32: [32, 0, 'With 32 GB of memory and no separate graphics card'], card: [16, 12, 'With 16 GB of memory and a 12 GB graphics card'] };
const SAYS = { fast: 'Fast', ok: 'Runs well', slow: 'Slow', no: 'Too big' };
export function models() {
  return Object.fromEntries(Object.entries(KINDS).map(([k, [ram, vram, hint]]) => { const a = advise({ ram: ram * GB * .98, vram: vram * GB }); return [k, { hint, models: CATALOG.map(m => ({ name: m.name, size: (m.size / 1e9).toFixed(1) + ' GB', fit: a.fits[m.id], best: a.best === m.id, says: `${SAYS[a.fits[m.id]]}. ${m.note}` })) }]; }));
}
export const file = () => `// Made by build.mjs from the app's own rules. Don't edit it by hand.\nconst PCS = ${JSON.stringify(models(), null, 1)};\n`;

function pack() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')), work = mkdtempSync(join(tmpdir(), 'catmail-pack-')), app = join(work, 'CatMail'); mkdirSync(join(app, 'runtime'), { recursive: true });
  try {
    for (const f of ['server', 'web', 'package.json', 'package-lock.json', 'README.md', 'CHANGELOG.md', 'Start CatMail.cmd']) cpSync(join(ROOT, f), join(app, f), { recursive: true });
    execFileSync('npm ci --prefer-offline --omit=dev --ignore-scripts --no-audit --no-fund', { cwd: app, shell: true, stdio: 'inherit' });
    // Files only programmers use, which make up most of the unzipping.
    const tidy = d => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) tidy(f); else if (/\.(map|[cm]?ts)$/.test(n)) rmSync(f); } }; tidy(join(app, 'node_modules')); rmSync(join(app, 'node_modules/@anthropic-ai/sdk/src'), { recursive: true, force: true });
    // The official Node.js program, compared with the fingerprint nodejs.org publishes for this version.
    const v = process.version, list = execFileSync('curl', ['-sf', `https://nodejs.org/dist/${v}/SHASUMS256.txt`], { encoding: 'utf8' }), want = / {2}win-x64\/node\.exe$/m.exec(list) && /^([0-9a-f]{64}) {2}win-x64\/node\.exe$/m.exec(list)[1];
    if (process.arch !== 'x64' || sha(process.execPath) !== want) throw new Error('This copy of Node.js is not the official 64-bit one');
    cpSync(process.execPath, join(app, 'runtime/node.exe')); writeFileSync(join(app, 'runtime/LICENSE.txt'), execFileSync('curl', ['-sf', `https://raw.githubusercontent.com/nodejs/node/${v}/LICENSE`]));
    mkdirSync(join(SITE, 'download'), { recursive: true }); const zip = join(SITE, 'download/CatMail-for-Windows.zip'), fresh = join(work, 'CatMail.zip');
    execFileSync(join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe'), ['-a', '-cf', fresh, '-C', work, 'CatMail']); cpSync(fresh, zip); // the old one stays until the new one is complete
    const mb = Math.round(statSync(zip).size / 1e6), line = `Version ${pkg.version}, ${mb} MB<br>SHA-256 ${sha(zip)}`, page = join(SITE, 'index.html'), html = readFileSync(page, 'utf8');
    writeFileSync(page, html.replace(/<!--size-->[\s\S]*?<!--\/size-->/, `<!--size-->${line}<!--/size-->`)); console.log(line.replace('<br>', '\n'));
  } finally { rmSync(work, { recursive: true, force: true }); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { writeFileSync(join(SITE, 'models.js'), file()); if (!process.argv.includes('--models')) pack(); }
