// Starts CatMail without keeping a console window open, and says why if it can't start.
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultDir } from './vault.js';

const DIR = defaultDir(); mkdirSync(DIR, { recursive: true });
const file = join(DIR, 'catmail.log'), log = openSync(file, 'w');
const p = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'index.js')], { detached: true, windowsHide: true, stdio: ['ignore', log, log] });
const failed = () => { console.error(readFileSync(file, 'utf8').trim() || 'CatMail could not start'); process.exit(1); };
let ended = false;
p.on('error', failed); p.on('exit', code => { if (code) failed(); ended = true; });
const url = `http://127.0.0.1:${Number(process.env.CATMAIL_PORT) || 4747}/health`;
// The first start can be slow, because Windows checks every new file.
for (let i = 0; i < 360; i++) {
  // A clean exit means CatMail was already running and its window was opened again.
  if (ended || await fetch(url, { signal: AbortSignal.timeout(1000) }).then(r => r.text()).catch(() => '') === 'catmail' && i) process.exit(0);
  await new Promise(k => setTimeout(k, 250));
}
failed();
