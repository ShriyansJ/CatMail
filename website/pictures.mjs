// Takes the pictures of the app for the website, using its made-up sample emails. Run it from the project folder: node website/pictures.mjs
import { writeFileSync } from 'node:fs';
import { start } from '../test/setup.js';
import { launch, open } from '../test/window.js';

const T = await start({ connect: false, key: false }), B = await launch();
await T.ok('/api/sample', {}).catch(() => {});
for (const scheme of ['light', 'dark']) {
  const p = await open(T, { newContext: o => B.newContext({ ...o, deviceScaleFactor: 2 }) }, { width: 1440, height: 900 }, scheme);
  if (await p.locator('[data-do=ailater]').count()) await p.click('[data-do=ailater]');
  if (await p.locator('[data-do=sample]').count()) await p.click('[data-do=sample]');
  await p.waitForSelector('.row'); await p.waitForTimeout(600);
  const png = (await p.screenshot()).toString('base64'), c = await (await B.newContext()).newPage();
  const webp = await c.evaluate(async b => { const i = new Image(); i.src = 'data:image/png;base64,' + b; await i.decode(); const k = document.createElement('canvas'); k.width = i.width; k.height = i.height; k.getContext('2d').drawImage(i, 0, 0); return k.toDataURL('image/webp', .86).split(',')[1]; }, png);
  writeFileSync(new URL(`img/inbox-${scheme}.webp`, import.meta.url), Buffer.from(webp, 'base64')); console.log(scheme, Math.round(webp.length * .75 / 1000) + ' KB');
}
await B.close(); T.stop(); process.exit(0);
