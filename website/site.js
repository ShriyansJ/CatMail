// Plain scripts, so the page also works when it is opened straight from a folder. PCS comes from models.js.
const $ = s => document.querySelector(s), el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

// ---- the mail: the same made-up emails the app shows before you connect your own
const NEED = [
  ['Dr Amara Okafor', 'Re: Supervision this week', 'Tell Amara if Monday at 2 pm works', 'Your supervisor needs an answer today', 'Today', 'hill', 1],
  ['Priya Nair', 'Client review moved to 3 pm', 'Decide how you’re joining tomorrow’s review', 'Priya is waiting to book the room', 'Today', 'sun', 1],
  ['Northgate Energy', 'We couldn’t take your payment', 'Update your card for the £64.20 energy bill', 'Your card expired, so the retry will fail too', 'By Monday', 'bolt', 1],
  ['Marcus Bell', 'Boiler check', 'Say if the engineer can come on Friday', 'Your landlord asks for permission to enter', 'By Tuesday', 'house'],
  ['Leila Haddad', 'Poster size?', 'Give Leila the poster size and print date', 'You already have both answers', 'By Wednesday', 'wave'],
  ['Elm Street Dental', 'Your appointment on 5 January', 'Confirm your check-up on 5 January', 'The slot is lost unless you confirm', 'By 3 January', 'leaf'],
  ['Tom Whitlock', 'Climbing?', 'Pick a weekend to go climbing with Tom', 'A friend asks, with no rush', '', 'hill'],
  ['Jonah Park', 'That podcast', 'Send Jonah the name of that podcast', 'One question, no rush', '', 'sun'],
];
const REST = [
  ['Lumen Music', 'Your monthly receipt', 0, 'wave'], ['Pedal & Co', 'Invoice 2081, bike service', 0, 'wheel'], ['Halden Rail', 'Refund of £18.40 sent', 0, 'house'],
  ['Parcelway', 'Out for delivery', 1, 'wheel'], ['Fernhill Books', 'Your order has shipped', 1, 'leaf'],
  ['The Weekly Margin', 'Why small shops keep better books', 2, 'hill'], ['Harbour Cinema', 'This week’s listings', 2, 'wave'],
  ['Oat & Iron', '20% off beans until Tuesday', 3, 'leaf'], ['Fernhill Books', 'Winter sale, up to half price', 3, 'sun'],
  ['University Library', 'Two loans renewed', 4, 'house'], ['Postgraduate Admissions', 'Your application has been received', 4, 'hill'], ['Priya Nair', 'Open day poster details', 4, 'sun'],
  ['Kestrel Bank', 'New sign-in from Chrome', 5, 'wave'], ['Campus IT', 'Planned maintenance at the weekend', 5, 'bolt'],
  ['Trailmate', 'Ines followed you', 6, 'hill'], ['Mum', 'Photos from the weekend', 6, 'sun'], ['Rowan Street Residents', 'Bin days are changing', 7, 'leaf'],
];
const PILES = ['Payments', 'Shopping', 'Newsletters', 'Promotions', 'Work', 'Notifications', 'Social', 'Other'], PAPER = ['#ffffff', '#f4eddf', '#e9eef3', '#ffffff', '#f3e6de', '#ecefe6'];
// Little stamps, flat and printed in two or three inks.
const ART = {
  hill: ['#2f6f62', '<circle cx="27" cy="13" r="5" fill="#f3c35b"/><path d="M4 40 16 20l8 11 5-6 7 15z" fill="#e9f1ea"/>'],
  sun: ['#d9653b', '<circle cx="20" cy="24" r="8" fill="#ffe2a1"/><path d="M4 34q8-5 16 0t16 0v10H4z" fill="#8f3520"/>'],
  bolt: ['#e9b233', '<path d="M22 8 11 27h8l-3 14 13-19h-8z" fill="#2b2a28"/>'],
  house: ['#38577d', '<path d="M8 24 20 12l12 12v16H8z" fill="#f2e7d2"/><path d="M17 29h6v11h-6z" fill="#c4553a"/>'],
  wave: ['#2d7f9d', '<path d="M4 22q4-5 8 0t8 0 8 0 8 0v22H4z" fill="#cfe6ea"/><path d="M4 32q4-5 8 0t8 0 8 0 8 0v12H4z" fill="#1e566d"/>'],
  leaf: ['#e6dfcb', '<path d="M20 42V20" stroke="#3c6b45" stroke-width="2"/><path d="M20 26q-12-1-11-13 11 0 11 13zM20 33q0-11 12-12-1 12-12 12z" fill="#4d8a59"/>'],
  wheel: ['#7a4a63', '<circle cx="20" cy="25" r="11" fill="none" stroke="#f3dccb" stroke-width="2.5"/><path d="M20 14v22M9 25h22M12 17l16 16M28 17 12 33" stroke="#f3dccb" stroke-width="1.2"/>'],
};
const stamp = k => `<svg viewBox="0 0 84 56" aria-hidden="true"><g transform="translate(42 2)"><rect x="-1" y="-1" width="42" height="52" fill="#fbfaf6" stroke="#fbfaf6" stroke-width="3" stroke-dasharray="3 2.2"/><rect x="2" y="2" width="36" height="46" fill="${ART[k][0]}"/><svg x="2" y="2" width="36" height="46" viewBox="4 4 32 40" preserveAspectRatio="xMidYMid slice">${ART[k][1]}</svg></g><g fill="none" stroke="#2b2c30" stroke-opacity=".42" stroke-width="1.3"><circle cx="42" cy="30" r="15"/><circle cx="42" cy="30" r="11"/><path d="M0 22q6-4 12 0t12 0M0 29q6-4 12 0t12 0M0 36q6-4 12 0t12 0"/></g></svg>`;

// ---- where everything goes
const desk = $('#desk'), mail = $('#mail'), rows = $('#rows'), piles = $('#piles'), says = [...document.querySelectorAll('.say')], story = $('.story');
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const items = [...REST.map((r, i) => ({ r, pile: r[2], art: r[3], i })), ...NEED.map((r, i) => ({ r, row: i, art: r[5], i }))].map(x => ({ ...x, a: rnd(), b: rnd(), c: rnd(), z: rnd() }));
for (const x of items) { x.e = el('div', 'env', `<small>${x.r[0]}</small>${stamp(x.art)}<strong>${x.r[1]}</strong>`); x.e.style.setProperty('--p', PAPER[Math.floor(x.a * PAPER.length)]); mail.append(x.e); }
for (const r of NEED) rows.append(el('li', r[6] ? 'hot' : '', `<b>${r[2]}</b><em>${r[4]}</em><span>${r[3]}</span>`));
PILES.forEach((n, i) => piles.append(el('span', '', `${n} <i>${REST.filter(r => r[2] === i).length}</i>`)));

const W = 240, H = 148; let D, small;
function layout() {
  small = matchMedia('(max-width:960px)').matches; D = small ? { w: 360, h: 572, env: .74, rowH: 48, cols: 4, pile: .27, gap: 84 } : { w: 720, h: 680, env: 1, rowH: 64, cols: 8, pile: .28, gap: 0 };
  const box = desk.parentElement, fit = (h, most) => Math.min(box.clientWidth / D.w, h / D.h, most);
  // On a phone the later texts are shorter than the first one, so the sorted mail grows into the space they leave.
  const spare = small ? Math.max(0, says[0].offsetHeight - Math.max(says[1].offsetHeight, says[2].offsetHeight)) : 0; D.k = fit(box.clientHeight, small ? 1.4 : 1.15); D.k2 = small ? fit(box.clientHeight + spare, 1.4) : D.k; D.up = spare / 2;
  desk.style.cssText = `width:${D.w}px;height:${D.h}px`;
  const by = NEED.length * D.rowH + (small ? 28 : 48), cw = D.w / D.cols; rows.style.cssText = `left:${small ? 60 : 88}px;right:0;top:0`;
  [...rows.children].forEach((li, i) => { li.style.top = i * D.rowH + 'px'; li.style.height = D.rowH + 'px'; });
  [...piles.children].forEach((s, i) => { s.style.left = (i % D.cols) * cw + 'px'; s.style.width = cw + 'px'; s.style.top = by + H * D.pile + 12 + Math.floor(i / D.cols) * D.gap + 'px'; });
  const count = {}; // centre points; the pile spreads as wide as the desk allows
  items.forEach((x, n) => {
    const g = n * 2.39996, r = Math.sqrt((n * 7 % items.length + .6) / items.length), sx = (D.w - W * D.env) / 2 - 4, sy = (D.h - H * D.env) / 2 - 8;
    x.A = [D.w / 2 + Math.cos(g) * r * sx, D.h / 2 + Math.sin(g) * r * sy, (x.c - .5) * 34, D.env];
    if (x.pile != null) { const n = count[x.pile] = (count[x.pile] ?? -1) + 1; x.B = x.C = [(x.pile % D.cols + .5) * cw + n * 3 - 3, by + H * D.pile / 2 - n * 3 + Math.floor(x.pile / D.cols) * D.gap, (x.b - .5) * 5, D.pile]; }
    else { const s = small ? .6 : .74; x.B = [D.w * (x.row % 2 ? .74 : .26), (Math.floor(x.row / 2) + .5) * (NEED.length * D.rowH / 4), (x.b - .5) * 5, s]; x.C = [small ? 26 : 36, (x.row + .5) * D.rowH, 0, small ? .2 : .26]; }
    x.e.style.zIndex = Math.floor(x.z * 40);
  });
}
const ease = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t), at = (p, a, b) => ease((p - a) / (b - a)), mix = (u, v, t) => u.map((n, i) => n + (v[i] - n) * t);
function draw(p) {
  const g = at(p, .12, .3); desk.style.transform = `translateY(${-D.up * g}px) scale(${D.k + (D.k2 - D.k) * g}) translate(-50%,-50%)`;
  for (const x of items) {
    const n = x.pile != null ? x.pile / 8 * .14 + x.i % 3 * .02 : x.row * .014, t = x.pile != null ? at(p, .12 + n, .3 + n) : at(p, .26 + n, .46 + n), u = x.row != null ? at(p, .56 + n, .74 + n) : 0;
    const [X, Y, R, S] = mix(mix(x.A, x.B, t), x.C, u); x.e.style.transform = `translate(${X - W / 2}px,${Y - H / 2}px) rotate(${R}deg) scale(${S})`;
    if (x.row != null) { const o = at(p, .68 + n, .78 + n), li = rows.children[x.row]; li.style.opacity = o; li.style.transform = `translateX(${(1 - o) * 12}px)`; }
  }
  [...piles.children].forEach((s, i) => { s.style.opacity = at(p, .28 + i / 8 * .14, .34 + i / 8 * .14); });
  const show = [1 - at(p, .1, .17), at(p, .19, .26) * (1 - at(p, .5, .56)), at(p, .58, .65)]; says.forEach((s, i) => { s.style.opacity = show[i]; s.style.visibility = show[i] < .02 ? 'hidden' : 'visible'; s.style.transform = `translateY(${(1 - show[i]) * 8}px)`; });
  $('#cue').style.opacity = 1 - at(p, .02, .08);
}
const still = matchMedia('(prefers-reduced-motion:reduce)'); let due = false;
function frame() {
  due = false; document.documentElement.classList.toggle('still', still.matches);
  if (still.matches) { draw(1); says.forEach((s, i) => { s.style.cssText = i ? 'display:none' : 'opacity:1;visibility:visible'; }); desk.style.transform = `scale(${D.k}) translate(-50%,-50%)`; $('#cue').hidden = true; return; }
  // The last tenth holds still, so the sorted inbox can be read before the page moves on.
  draw(Math.min(1, Math.max(0, scrollY / ((story.offsetHeight - innerHeight) * .94))));
}
const ask = () => { if (!due) { due = true; requestAnimationFrame(frame); } };
layout(); frame(); addEventListener('scroll', ask, { passive: true }); still.addEventListener('change', ask);
new ResizeObserver(() => { layout(); ask(); }).observe(desk.parentElement);

// ---- the reply you can try
const picks = [...document.querySelectorAll('[data-pick]')], send = $('#send'), gap = $('#gap');
for (const b of picks) b.onclick = () => { for (const x of picks) x.setAttribute('aria-pressed', x === b); gap.textContent = b.dataset.pick; gap.classList.add('done'); send.disabled = false; send.textContent = 'Send'; $('#sent').textContent = ''; };
send.onclick = () => { send.disabled = true; send.textContent = 'Sent'; $('#sent').textContent = 'Only here. This is a demo, so nothing was sent'; };

// ---- which AI fits
const pcs = [...document.querySelectorAll('[data-pc]')];
function pc(b) {
  for (const x of pcs) x.setAttribute('aria-pressed', x === b); const d = PCS[b.dataset.pc]; $('#pc-hint').textContent = d.hint;
  $('#models').replaceChildren(...d.models.map(m => el('li', m.fit === 'no' ? 'no' : '', `<span class="n">${m.name}${m.best ? '<u>Best for this one</u>' : ''}</span><span class="s">${m.size}</span><span>${m.says}</span>`)));
}
for (const b of pcs) b.onclick = () => pc(b); pc(pcs[1]);
