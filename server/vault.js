// Everything CatMail keeps on disk goes through here and is encrypted with AES-256-GCM.
// The key itself is locked to the Windows account with DPAPI, so copying the folder is not enough to read it.
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { randomBytes, createCipheriv, createDecipheriv, createHmac } from 'node:crypto';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

export const defaultDir = () =>
  process.env.CATMAIL_DATA || join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'CatMail');

function dpapi(mode, b64) {
  const script = `Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${mode}($b,$null,'CurrentUser'))`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { input: b64, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0 || !r.stdout.trim()) throw new Error('Windows could not unlock the CatMail key: ' + (r.stderr || r.error || 'no output'));
  return r.stdout.trim();
}

function loadKey(dir) {
  const file = join(dir, 'key');
  const win = process.platform === 'win32' && !process.env.CATMAIL_PLAIN_KEY;
  if (existsSync(file)) {
    const [kind, value] = readFileSync(file, 'utf8').trim().split(':');
    return Buffer.from(kind === 'dpapi' ? dpapi('Unprotect', value) : value, 'base64');
  }
  if (existsSync(join(dir, 'catmail.db'))) throw new Error('The CatMail key file is missing, so the saved mail cannot be opened.');
  const key = randomBytes(32);
  const b64 = key.toString('base64');
  writeFileSync(file, win ? 'dpapi:' + dpapi('Protect', b64) : 'plain:' + b64, { mode: 0o600 });
  return key;
}

export class Vault {
  constructor(dir = defaultDir()) {
    mkdirSync(dir, { recursive: true });
    this.dir = dir;
    this.key = loadKey(dir);
    this.db = new DatabaseSync(join(dir, 'catmail.db'));
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS rec(acct TEXT, kind TEXT, id TEXT, data BLOB, PRIMARY KEY(acct, kind, id));`);
    this.sPut = this.db.prepare('INSERT INTO rec VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET data=excluded.data');
    this.sDel = this.db.prepare('DELETE FROM rec WHERE acct=? AND kind=? AND id=?');
    this.sAll = this.db.prepare('SELECT id, data FROM rec WHERE acct=? AND kind=?');
    this.sWipe = this.db.prepare('DELETE FROM rec WHERE acct=?');
  }
  seal(value, aad) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv).setAAD(Buffer.from(aad));
    return Buffer.concat([iv, c.update(JSON.stringify(value), 'utf8'), c.final(), c.getAuthTag()]);
  }
  open(blob, aad) {
    const b = Buffer.from(blob);
    const d = createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12)).setAAD(Buffer.from(aad));
    d.setAuthTag(b.subarray(-16));
    return JSON.parse(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8'));
  }
  put(acct, kind, id, value) { this.sPut.run(acct, kind, id, this.seal(value, `${acct}|${kind}|${id}`)); }
  del(acct, kind, id) { this.sDel.run(acct, kind, id); }
  all(acct, kind) { return new Map(this.sAll.all(acct, kind).map(r => [r.id, this.open(r.data, `${acct}|${kind}|${r.id}`)])); }
  wipe(acct) { this.sWipe.run(acct); this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); }
  tx(fn) { this.db.exec('BEGIN'); try { fn(); this.db.exec('COMMIT'); } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
  // Stable secret for the browser session, derived so the key never leaves this class.
  session() { return createHmac('sha256', this.key).update('session').digest('hex'); }
  close() { this.db.close(); }
}

// A Map that writes through to the vault.
export class Table {
  constructor(vault, acct, kind) { Object.assign(this, { vault, acct, kind }); this.map = vault ? vault.all(acct, kind) : new Map(); }
  get(id) { return this.map.get(id); }
  has(id) { return this.map.has(id); }
  set(id, v) { this.map.set(id, v); this.vault?.put(this.acct, this.kind, id, v); return v; }
  delete(id) { this.map.delete(id); this.vault?.del(this.acct, this.kind, id); }
  values() { return [...this.map.values()]; }
  entries() { return [...this.map.entries()]; }
  get size() { return this.map.size; }
}
