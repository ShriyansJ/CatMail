// Publishes the version in package.json: the download goes to GitHub, where every CatMail looks for updates, and the website goes to Cloudflare Pages.
// Run "npm run site" first, then commit and push. "--site" only updates the website.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { changelog } from '../server/update.js';

const ROOT = resolve(import.meta.dirname, '..'), REPO = 'ShriyansJ/catmail', PAGES = 'catmail-app', FILE = 'CatMail-for-Windows.zip';
const stop = m => { console.error(m); process.exit(1); }, git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version, page = readFileSync(join(ROOT, 'website/index.html'), 'utf8'), zip = readFileSync(join(ROOT, 'website/download', FILE)), sha = createHash('sha256').update(zip).digest('hex');
if (!page.includes(`Version ${version},`) || !page.includes(sha)) stop('The website does not show this version. Run npm run site first');

async function github() {
  const notes = changelog(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'))[0]; if (notes?.version !== version || !notes.points.length) stop(`CHANGELOG.md has to start with ${version}`);
  if (git('status', '--porcelain')) stop('Commit everything first'); const head = git('rev-parse', 'HEAD'); if (git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0] !== head) stop('Push to main first');
  // The sign-in Git already uses for GitHub. It is never shown or saved.
  const token = /^password=(.+)$/m.exec(execFileSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' }))?.[1]; if (!token) stop('Git is not signed in to GitHub');
  const call = async (url, o = {}) => { const r = await fetch(url, { ...o, headers: { accept: 'application/vnd.github+json', authorization: 'Bearer ' + token, 'user-agent': 'CatMail', ...o.headers } }); if (!r.ok && !(o.maybe && r.status === 404)) stop(`GitHub answered ${r.status}: ${(await r.text()).slice(0, 300)}`); return r.ok ? r.json() : null; };
  const api = `https://api.github.com/repos/${REPO}`; if (await call(`${api}/releases/tags/v${version}`, { maybe: true })) return console.log(`Version ${version} is already on GitHub`);
  // It stays hidden until the download is complete, so nobody is offered half a version.
  const draft = await call(`${api}/releases`, { method: 'POST', body: JSON.stringify({ tag_name: 'v' + version, target_commitish: head, name: `CatMail ${version}`, body: notes.points.map(p => '- ' + p).join('\n'), draft: true }) });
  const file = await call(`https://uploads.github.com/repos/${REPO}/releases/${draft.id}/assets?name=${FILE}`, { method: 'POST', headers: { 'content-type': 'application/zip' }, body: zip });
  if (file.size !== zip.length || file.digest !== 'sha256:' + sha) stop('GitHub received something else, so the version was left hidden');
  console.log((await call(`${api}/releases/${draft.id}`, { method: 'PATCH', body: JSON.stringify({ draft: false, make_latest: 'true' }) })).html_url);
}
function site() {
  const work = mkdtempSync(join(tmpdir(), 'catmail-site-'));
  try {
    for (const f of ['index.html', 'site.css', 'site.js', 'models.js', 'icon.svg', 'img', 'fonts']) cpSync(join(ROOT, 'website', f), join(work, f), { recursive: true });
    execFileSync(`npx --yes wrangler pages deploy "${work}" --project-name ${PAGES} --branch main --commit-dirty=true`, { shell: true, stdio: 'inherit', cwd: work });
  } finally { rmSync(work, { recursive: true, force: true }); }
}
if (!process.argv.includes('--site')) await github(); site();
