import { roundShape, slotsNeeded, circleSchedule, bracketOrder, deBracket, snakeGroups, crossDraw } from './src/sim.js';
import { readSheet, axisFor, ticksFor, page, tally, PEOPLE } from './src/board.js';

const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v); }
  for (const k of kids) e.append(k);
  return e;
};
const pct = x => `${Math.round(100 * x)}%`;

// ---------- inputs (mirrored in the URL hash so a setup can be shared) ----------
const inputs = { n: $('#n'), p: $('#p'), draw: $('#draw'), seeding: $('#seeding'), tables: $('#tables'), mins: $('#mins'), bestof: $('#bestof'), hours: $('#hours') };
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if ([...h.keys()].some(k => k in inputs)) inputs.hours.value = ''; // in a link, no hours means no limit
  for (const [k, inp] of Object.entries(inputs)) {
    if (!h.has(k)) continue;
    const v = h.get(k);
    if (inp.tagName === 'SELECT') { if ([...inp.options].some(o => o.value === v)) inp.value = v; continue; }
    const x = Number(v);
    if (v !== '' && Number.isFinite(x)) inp.value = String(Math.min(+inp.max || Infinity, Math.max(+inp.min || 0, x)));
  }
}
function writeHash(st) {
  const h = new URLSearchParams();
  for (const k of Object.keys(inputs)) if (inputs[k].value !== '') h.set(k, inputs[k].value);
  history.replaceState(null, '', '#' + h.toString());
}
function state() {
  const sh = readSheet($('#sheet').value);
  const ratings = sh.ratings, listed = sh.players.length >= 3 ? sh.players.length : 0;
  $('#sheet-status').textContent = !sh.lines ? ''
    : !listed ? 'Three names or more make a tournament.'
    : (ratings ? `${listed} players, rated from ${ratings[0].r} to ${ratings[listed - 1].r}. The strongest is at the top of the sheet.` : `${listed} players.`)
      + ' The sheet now sets the number of players above.'
      + (sh.lines > 64 ? ' Only the first 64 lines are used.' : '')
      + (sh.rated && !ratings ? ` ${sh.rated} of ${sh.lines} lines end in a rating; ratings count once every line has one.` : '');
  inputs.n.disabled = !!listed; inputs.p.disabled = !!ratings;
  if (listed) inputs.n.value = listed;
  let p = (+inputs.p.value) / 100;
  if (ratings) {
    const mid = (ratings.length - 1) / 2, rm = (ratings[Math.floor(mid)].r + ratings[Math.ceil(mid)].r) / 2;
    p = 1 / (1 + 10 ** (-(ratings[0].r - rm) / 400));
    inputs.p.value = Math.round(100 * p);
  }
  const n = listed || Math.max(3, Math.min(64, Math.round(+inputs.n.value || 16)));
  const tablesRaw = Math.round(+inputs.tables.value);
  const tables = tablesRaw >= 1 ? Math.min(64, tablesRaw) : Math.floor(n / 2);
  const mins = Math.min(600, Math.max(1, +inputs.mins.value || 20));
  const hours = inputs.hours.value === '' ? null : Math.min(200, Math.max(0, +inputs.hours.value));
  const bestOf = [1, 3, 5].includes(+inputs.bestof.value) ? +inputs.bestof.value : 1;
  return { n, p, draw: +inputs.draw.value, seeding: inputs.seeding.value, tables, mins, hours, ratings, bestOf, names: listed ? sh.players : null };
}

function feel(p) {
  if (p < 0.6) return 'barely better than a coin flip: a game with lots of luck, or a very even group';
  if (p < 0.7) return 'a small edge: luck decides many games';
  if (p < 0.8) return 'a clear favourite who still loses often';
  if (p < 0.9) return 'wins most of the time';
  if (p < 0.96) return 'almost always wins';
  return 'nearly never loses to an average player';
}

// ---------- formats on offer ----------
function formatsFor(st, k = st.bestOf) {
  const { n } = st;
  const L = Math.max(1, Math.ceil(Math.log2(n)));
  const cap = swissRange(n).hi;
  const fits = r => st.hours === null || timeOf(roundShape('swiss', n, { rounds: r }), st, k) <= st.hours * 60;
  let more = Math.min(cap, L + 2);
  if (st.hours !== null) { // as many Swiss rounds as fit (at least L+1, at most the cap)
    let r = L + 1; while (r + 1 <= cap && fits(r + 1)) r++;
    more = Math.min(cap, Math.max(L + 1, r));
  }
  const moreWhat = st.hours !== null && fits(more) ? 'The most Swiss rounds that fit your time.'
    : `The same with ${more - L === 1 ? 'one extra round' : more - L === 2 ? 'two extra rounds' : `${more - L} extra rounds`}.`;
  const list = [
    { key: 'ko', fn: 'knockout', opts: {}, name: 'Knockout', say: 'a knockout', what: 'Lose once and you’re out.' },
    { key: 'de', fn: 'doubleElim', opts: {}, name: 'Double elimination', say: 'double elimination', what: 'Lose twice and you’re out. Players who lose once drop into a second bracket and can still win.' },
    { key: 'sw1', fn: 'swiss', opts: { rounds: L }, name: `Swiss, ${L} round${L > 1 ? 's' : ''}`, say: `a ${L}-round Swiss`, what: 'Everyone plays every round, against someone on the same score so far. Nobody is knocked out. This many rounds is the usual rule of thumb.' },
  ];
  if (more > L) list.push({ key: 'sw2', fn: 'swiss', opts: { rounds: more }, name: `Swiss, ${more} rounds`, say: `a ${more}-round Swiss`, what: moreWhat });
  if (n >= 6) list.push({ key: 'gr', fn: 'groupsKnockout', opts: { groupSize: 4, adv: 2 }, name: 'Groups, then knockout', say: 'groups then a knockout', what: 'Groups of three to five play everyone in their group; the top two of each group go into a knockout.' });
  list.push({ key: 'rr', fn: 'roundRobin', opts: {}, name: 'Round robin', say: 'a round robin', what: 'Everyone plays everyone once. Most points wins.' });
  for (const f of list) {
    f.shape = roundShape(f.fn, n, f.opts);
    f.rounds = f.shape.length;
    f.games = f.shape.reduce((a, b) => a + b, 0);
    f.bestOf = k;
    f.minutes = timeOf(f.shape, st, k);
    f.fits = st.hours === null || f.minutes <= st.hours * 60;
  }
  return list;
}
const timeOf = (shape, st, k = st.bestOf) => slotsNeeded(shape, st.tables) * st.mins * k;
function hm(min) {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

// ---------- the evening and the board ----------
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let jobId = 0, rows = new Map(), lastState = null, lastFormats = [], axis = 1;
let chosen = null, pick = null, sixty = 0;   // chosen: the visitor's ribbon; pick: the page's
const results = new Map();                    // by format key, for the settings on screen
const cache = new Map();                      // by settings and format, so moving the closing time costs nothing
const swissCache = new Map();
const settings = st => JSON.stringify([st.n, st.p, st.draw, st.seeding, st.bestOf, st.ratings && st.ratings.map(x => x.r)]);
const cacheKey = (st, f) => settings(st) + f.fn + JSON.stringify(f.opts);
const current = () => lastFormats.find(f => f.key === chosen) || lastFormats.find(f => f.key === pick) || null;
const unit = (f, n) => (f.bestOf > 1 ? (n === 1 ? 'match' : 'matches') : (n === 1 ? 'game' : 'games'));
const closing = st => (st.hours === null ? null : st.hours * 60);

function render(st) {
  lastState = st;
  $('#p-out').textContent = pct(st.p);
  $('#p-feel').textContent = feel(st.p).replace(/^./, c => c.toUpperCase()) + '.';
  $('#tables').placeholder = String(Math.floor(st.n / 2));
  for (const s of document.querySelectorAll('.say select')) fitSelect(s);
  lastFormats = formatsFor(st);
  results.clear();
  for (const f of lastFormats) { const r = cache.get(cacheKey(st, f)); if (r) results.set(f.key, r); }
  axis = axisFor(lastFormats.map(f => f.minutes), closing(st));
  buildRibbons(st);
  jobId++;
  const todo = lastFormats.filter(f => !results.has(f.key)), sk = settings(st), known = swissCache.get(sk);
  swissData = known || [];
  settle(); drawSwiss();
  if (!todo.length && known) { renderSchedule(); return; }
  const { lo, hi } = swissRange(st.n);
  worker.postMessage({ id: jobId, n: st.n, p: st.p, draw: st.draw, seeding: st.seeding, bestOf: st.bestOf, runs: 4000, ratings: st.ratings ? st.ratings.map(x => x.r) : null,
    formats: todo.map(({ key, fn, opts }) => ({ key, fn, opts })), swissMin: known ? 1 : lo, swissMax: known ? 0 : hi });
  renderSchedule();
}

worker.onmessage = e => {
  const m = e.data; if (m.id !== jobId) return;
  if (m.type === 'format') {
    const f = lastFormats.find(x => x.key === m.key); if (!f) return;
    if (cache.size > 300) cache.clear();
    cache.set(cacheKey(lastState, f), m.r);
    results.set(m.key, m.r);
    settle();
  } else if (m.type === 'swiss') {
    swissData = m.swiss; drawSwiss();
    const { lo, hi } = swissRange(lastState.n);
    if (m.swiss.length === hi - lo + 1) swissCache.set(settings(lastState), m.swiss);
  }
};

// A select as wide as what is chosen, so the sentence reads like one.
const pen = document.createElement('canvas').getContext('2d');
function fitSelect(s) {
  const cs = getComputedStyle(s);
  pen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  s.style.width = `calc(${Math.ceil(pen.measureText(s.selectedOptions[0].text).width) + 6}px + .95em)`;
}
// One button per format. Its ribbon runs from the start of the evening to the format's end. Buttons and the closing line
// are kept from one setup to the next, so focus and a drag in progress survive a change elsewhere.
let lanes = null, dragging = false;
function buildRibbons(st) {
  if (!lanes) {
    lanes = el('ul', { class: 'lanes' });
    const rail = el('div', { class: 'rail' }, el('div', { class: 'ticks', 'aria-hidden': 'true' }), el('div', { class: 'after' }),
      el('div', { id: 'close', class: 'close', role: 'slider', tabindex: '0', 'aria-label': 'Closing time, hours after the start', 'aria-valuemin': '0', 'aria-valuemax': '200' }, el('span')));
    $('#ribbons').append(lanes, rail);
    wireClose(rail.querySelector('#close'));
  }
  for (const [k, R] of rows) if (!lastFormats.some(f => f.key === k)) { R.li.remove(); rows.delete(k); }
  let prev = null;
  for (const f of lastFormats) {
    let R = rows.get(f.key);
    if (!R) {
      const b = el('button', { type: 'button', class: 'lane ' + f.key, 'data-key': f.key },
        el('span', { class: 'lname' }, el('strong'), el('span', { class: 'ltime' })),
        el('span', { class: 'track', 'aria-hidden': 'true' }, el('span', { class: 'ribbon' }), el('span', { class: 'rosette' })),
        el('span', { class: 'sr-only lsay' }));
      b.addEventListener('click', () => {
        const g = lastFormats.find(x => x.key === f.key); if (!g) return;
        chosen = g.key; sixty = 0; schedTouched = false; settle(); setSchedule(g);
      });
      R = { li: el('li', {}, b), b };
      rows.set(f.key, R);
      if (prev) prev.after(R.li); else lanes.prepend(R.li);
    }
    R.f = f; prev = R.li;
    R.b.querySelector('strong').textContent = f.name;
  }
  layRibbons(st);
}
// Widths and the closing line: no rebuild, so it can follow a finger.
function layRibbons(st) {
  for (const { b, f } of rows.values()) {
    const w = Math.min(1, f.minutes / axis);
    const r = b.querySelector('.ribbon');
    r.style.width = 100 * w + '%';
    const slots = slotsNeeded(f.shape, st.tables);
    r.style.setProperty('--slot', f.minutes <= axis && slots <= 80 ? 100 / slots + '%' : '100%');
    b.classList.toggle('long', f.minutes > axis);
    b.querySelector('.rosette').style.left = 100 * w + '%';
    b.classList.toggle('nofit', !f.fits);
    b.querySelector('.ltime').textContent = `${hm(f.minutes)}${f.fits ? '' : ', too long'}`;
  }
  const x = st.hours === null ? 1 : Math.min(1, st.hours * 60 / axis);
  const t = $('#ribbons .ticks'), c = $('#close'), a = $('#ribbons .after'); t.textContent = '';
  const ts = ticksFor(axis, innerWidth < 480 ? 5 : 7);
  for (const m of ts) {
    if (Math.abs(m / axis - x) < (innerWidth < 480 ? 0.1 : 0.05)) continue; // the closing line is there
    const s = el('span', { text: m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)}½ h` : `${m / 60} h` }); if (m % 60 && m % 30) s.textContent = `${m} min`; s.style.left = 100 * m / axis + '%'; t.append(s); }
  c.style.left = 100 * x + '%'; a.style.left = 100 * x + '%';
  c.classList.toggle('open', st.hours === null); c.classList.toggle('right', x > 0.72); c.classList.toggle('lefty', x < 0.2);
  c.setAttribute('aria-valuenow', st.hours === null ? '200' : String(st.hours));
  c.setAttribute('aria-valuetext', st.hours === null ? 'no closing time' : hm(st.hours * 60));
  c.firstChild.textContent = st.hours === null ? 'no closing time' : `closing time, ${hm(st.hours * 60)}`;
}
function setHours(h) {
  inputs.hours.value = h === null ? '' : String(+h.toFixed(2));
  lastState = { ...lastState, hours: h };
  for (const f of lastFormats) f.fits = h === null || f.minutes <= h * 60;
  layRibbons(lastState);
}
function wireClose(c) {
    const step = () => (axis > 1440 ? 60 : axis > 600 ? 30 : axis < 60 ? 5 : 15);
  const at = e => {
    const r = $('#ribbons .rail').getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
    const m = Math.round(x * axis / step()) * step();
    return x > 1.0 ? null : Math.max(0, m) / 60;
  };
  c.addEventListener('pointerdown', e => { dragging = true; c.setPointerCapture(e.pointerId); c.classList.add('held'); e.preventDefault(); c.focus(); });
  c.addEventListener('pointermove', e => { if (dragging) setHours(at(e)); });
  const end = () => { if (dragging) { dragging = false; c.classList.remove('held'); now(); } };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  c.addEventListener('keydown', e => {
    const s = step() / 60, h = lastState.hours ?? axis / 60;
    const to = { ArrowRight: h + s, ArrowUp: h + s, ArrowLeft: Math.max(0, h - s), ArrowDown: Math.max(0, h - s), PageUp: h + 4 * s, PageDown: Math.max(0, h - 4 * s), Home: 0, End: null }[e.key];
    if (to === undefined) return;
    e.preventDefault(); setHours(to === null ? null : Math.min(200, to)); now();
  });
}

const join = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);

// What the results so far say: the rosettes, the advice, and the board.
function settle() {
  const st = lastState;
  for (const { b, f } of rows.values()) {
    const r = results.get(f.key);
    b.querySelector('.rosette').textContent = r ? pct(r.pBest) : '';
    b.querySelector('.lsay').textContent = r ? `, the best player wins ${pct(r.pBest)}` : '';
  }
  const all = lastFormats.length > 0 && lastFormats.every(f => results.has(f.key));
  if (all) advise(st);
  else if (!lastFormats.some(f => f.key === pick)) pick = null;
  const cur = current();
  for (const { b, f } of rows.values()) {
    b.setAttribute('aria-pressed', String(!!cur && f.key === cur.key));
    b.classList.toggle('pick', all && f.key === pick);
  }
  if (!all) $('#takeaway').textContent = 'Playing each format four thousand times…';
  paint();
}

function advise(st) {
  const got = lastFormats.map(f => ({ f, r: results.get(f.key) }));
  const ko = got.find(x => x.f.key === 'ko');
  const ranked = got.filter(x => x.f.fits).sort((a, b) => b.r.pBest - a.r.pBest);
  if (!ranked.length) {
    const quick = got.slice().sort((a, b) => a.f.minutes - b.f.minutes)[0];
    pick = quick.f.key;
    $('#takeaway').textContent = `Nothing here fits in ${hm(st.hours * 60)} on ${st.tables} table${st.tables === 1 ? '' : 's'}. The quickest, ${quick.f.say}, needs about ${hm(quick.f.minutes)}. More tables or shorter games would help.`;
  } else {
    const top = ranked[0];
    // formats whose difference from the top one is within the margin of error count as equally good
    const near = ranked.filter(x => top.r.pBest - x.r.pBest <= 2 * Math.hypot(top.r.seBest, x.r.seBest));
    const best = near.slice().sort((a, b) => a.f.minutes - b.f.minutes)[0];
    pick = best.f.key;
    const within = st.hours !== null ? `In ${hm(st.hours * 60)}, ` : 'With no closing time, ';
    let t = near.length === 1 ? `${within}${top.f.say} gives your best player the most: ${pct(top.r.pBest)}.`
      : `${within}${join(near.map(x => `${x.f.say} (${pct(x.r.pBest)})`))} come out level: the gaps are within the margin of error. The quickest is ${best.f.say}, ${hm(best.f.minutes)}.`;
    if (!near.some(x => x.f.key === 'ko')) t += ` A knockout gives ${pct(ko.r.pBest)}.`;
    t += ` A name out of a hat: ${pct(1 / st.n)}.`;
    $('#takeaway').textContent = t;
  }
  if (!schedTouched && !chosen) { const f = lastFormats.find(x => x.key === pick); if (f) setSchedule(f); }
}

// ---------- the honours board ----------
const boardNames = st => Array.from({ length: st.n }, (_, i) => (st.names ? st.names[i] || `Player ${i + 1}` : PEOPLE[i]));
const ordinal = k => k + (k % 100 > 10 && k % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][k % 10] || 'th');
const firstYear = new Date().getFullYear() + 1;
let painted = '';
function paint() {
  const st = lastState, f = current() || lastFormats[0], r = f && results.get(f.key);
  const ol = $('#champions'), nm = boardNames(st);
  if (!r) { // not played yet: the board stays up, dimmed
    ol.classList.add('wet');
    if (!ol.children.length) for (let i = 0; i < 60; i++) ol.append(el('li', {}, el('span', { class: 'y', text: String(firstYear + i) }), el('span', { class: 'w', text: '' })));
    if (!painted) { $('#b-format').textContent = 'being painted'; $('#b-big').textContent = ''; $('#b-note').textContent = ''; }
    return;
  }
  const list = page(r.winners, sixty), t = tally(list);
  const key = [cacheKey(st, f), sixty, nm.join('\n')].join('|');
  $('#b-format').textContent = `by ${f.name.replace(/^./, c => c.toLowerCase()).replace('swiss', 'Swiss')}${st.bestOf > 1 ? `, best of ${st.bestOf}` : ''}`;
  const big = $('#b-big'); big.textContent = '';
  big.append(el('strong', { text: pct(r.pBest) }), el('span', { text: ` ${nm[0]}, your best player, wins ${pct(r.pBest)} of 4,000 tournaments (±${Math.max(1, Math.round(200 * r.seBest))}). One of your top three wins ${pct(r.pTop3)}.` }));
  if (key !== painted) {
    painted = key; ol.textContent = ''; ol.classList.remove('wet');
    list.forEach((w, i) => {
      const li = el('li', { class: w === 0 ? 'gold' : '' }, el('span', { class: 'y', text: String(firstYear + sixty * 60 + i) }), el('span', { class: 'w', text: nm[w] }));
      li.style.setProperty('--i', i);
      if (w === 0) li.append(el('span', { class: 'sr-only', text: ' (best player)' }));
      ol.append(li);
    });
  } else ol.classList.remove('wet');
  const y0 = firstYear + sixty * 60;
  let note = `${nm[0]} is up ${t.best === 0 ? 'nowhere' : t.best === 1 ? 'once' : `${t.best} times`} in these sixty years, beside ${t.names - (t.best ? 1 : 0)} other ${t.names - (t.best ? 1 : 0) === 1 ? 'name' : 'names'}.`;
  if (t.worst >= 3) note += ` Unlikeliest champion: ${nm[t.worst]}, ${ordinal(t.worst + 1)} best of ${st.n}, in ${y0 + t.worstAt}.`;
  note += ` ${describe(f, r, st)}`;
  if (!st.names) note += ' The names are invented until you fill in the sheet below.';
  $('#b-note').textContent = note;
}
function describe(f, r, st) {
  const parts = [f.what];
  if (f.fn === 'knockout') parts.push(`Every first-round loser plays only one ${unit(f, 1)}.`);
  else parts.push(`Everyone gets at least ${r.minGames} ${unit(f, r.minGames)}.`);
  parts.push(`${f.games} ${unit(f, f.games)}${f.fn === 'doubleElim' ? ' at most' : ''} in ${f.rounds} rounds: about ${hm(f.minutes)} on ${st.tables} table${st.tables === 1 ? '' : 's'}.`);
  return parts.join(' ');
}

// ---------- Swiss rounds chart ----------
// From the usual number of rounds up to 6 more.
// Capped at 60% of the field: beyond that, Swiss pairing often can't avoid rematches (measured in proto/swisscap.mjs).
function swissRange(n) {
  const L = Math.max(1, Math.ceil(Math.log2(n))), lo = Math.min(L, n - 1);
  return { lo, hi: Math.max(lo, Math.min(n - 1, L + 6, Math.floor(0.6 * n))) };
}
let swissData = [];
function drawSwiss() {
  const svg = $('#swiss-chart'), tbody = $('#swiss-table tbody');
  const st = lastState; if (!st) return;
  const { lo: minK, hi: maxK } = swissRange(st.n);
  const W = Math.round(Math.max(320, Math.min(640, svg.clientWidth || 640))), H = W < 480 ? 230 : 260, m = { l: 40, r: 12, t: 14, b: 40 };
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const x = k => m.l + (k - minK) / Math.max(1, maxK - minK) * (W - m.l - m.r);
  const y = v => m.t + (1 - v) * (H - m.t - m.b);
  const ns = 'http://www.w3.org/2000/svg';
  const mk = (tag, a) => { const e = document.createElementNS(ns, tag); for (const k in a) e.setAttribute(k, a[k]); return e; };
  svg.textContent = '';
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    svg.append(mk('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: 'grid' }));
    const t = mk('text', { x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' }); t.textContent = pct(v); svg.append(t);
  }
  for (let k = minK; k <= maxK; k++) {
    const t = mk('text', { x: x(k), y: H - m.b + 18, 'text-anchor': 'middle', class: 'tick' }); t.textContent = k; svg.append(t);
  }
  const xl = mk('text', { x: W - m.r, y: H - 2, 'text-anchor': 'end', class: 'axis' }); xl.textContent = 'number of Swiss rounds'; svg.append(xl);
  const ml = mk('text', { x: x(minK), y: H - 2, 'text-anchor': 'start', class: 'tick' }); ml.textContent = '↑ the usual number'; svg.append(ml);
  const rr = results.get('rr');
  if (rr) {
    svg.append(mk('line', { x1: m.l, x2: W - m.r, y1: y(rr.pBest), y2: y(rr.pBest), class: 'ref' }));
    const t = mk('text', { x: W - m.r, y: y(rr.pBest) - 6, 'text-anchor': 'end', class: 'tick' }); t.textContent = `round robin (${st.n % 2 ? st.n : st.n - 1} rounds): ${pct(rr.pBest)}`; svg.append(t);
  }
  if (swissData.length) {
    svg.append(mk('path', { d: swissData.map((d, i) => `${i ? 'L' : 'M'}${x(d.k)},${y(d.p)}`).join(''), class: 'line' }));
    for (const d of swissData) {
      const g = mk('g', { class: 'pt', tabindex: 0, role: 'img', 'aria-label': `${d.k} round${d.k > 1 ? 's' : ''}: the best player wins ${pct(d.p)}` });
      g.append(mk('circle', { cx: x(d.k), cy: y(d.p), r: 4.5 }));
      g.append(mk('circle', { cx: x(d.k), cy: y(d.p), r: 14, class: 'hit' }));
      const tip = mk('title', {}); tip.textContent = `${d.k} round${d.k > 1 ? 's' : ''}: the best player wins ${pct(d.p)}`; g.append(tip);
      svg.append(g);
    }
  }
  tbody.textContent = '';
  for (const d of swissData) tbody.append(el('tr', {}, el('td', { text: d.k }), el('td', { text: pct(d.p) })));
  const total = maxK - minK + 1;
  $('#swiss-status').textContent = swissData.length < total ? `Computing… ${swissData.length} of ${total}` : '';
}

// ---------- schedule ----------
const sheetNames = st => (st.names ? st.names.map((x, i) => x || `Player ${i + 1}`) : Array.from({ length: st.n }, (_, i) => `Player ${i + 1}`));
// With names drawn from a hat, the sheet uses a random order, kept until you draw again or the players change.
let hat = { key: '', order: [] };
function drawn(st, list, again = false) {
  const key = list.join('\n');
  if (again || hat.key !== key) {
    const o = list.slice();
    for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
    hat = { key, order: o };
  }
  return hat.order;
}
let schedTouched = false;
const KIND = { roundRobin: 'rr', knockout: 'ko', swiss: 'sw', doubleElim: 'de', groupsKnockout: 'gr' };
function setSchedule(f) { $('#sched-kind').value = KIND[f.fn] || 'rr'; renderSchedule(); }
function renderSchedule() {
  const st = lastState; if (!st) return;
  const kind = $('#sched-kind').value, out = $('#schedule'); out.textContent = '';
  const fromHat = st.seeding === 'none';
  const nm = fromHat ? drawn(st, sheetNames(st)) : sheetNames(st);
  $('#hat').hidden = !fromHat;
  const seeded = x => (fromHat ? x.slice() : x.map((t, i) => `${t} (${i + 1})`));
  const how = (a, b) => (fromHat ? b : a);
  const cur = current();
  const f = cur && KIND[cur.fn] === kind ? cur : lastFormats.find(x => KIND[x.fn] === kind);
  const title = { rr: 'Round robin', ko: 'Knockout', sw: 'Swiss', de: 'Double elimination', gr: 'Groups, then knockout' }[kind];
  out.append(el('h3', { class: 'sched-title', text: `${title} · ${st.n} players · ${st.tables} table${st.tables === 1 ? '' : 's'}${st.bestOf > 1 ? ` · best of ${st.bestOf}` : ''}` }));
  if (f && !f.fits) out.append(el('p', { class: 'warn', text: `This takes about ${hm(f.minutes)}, more than the ${hm(st.hours * 60)} you have.` }));
  const unitPl = st.bestOf > 1 ? 'matches' : 'games';
  const waveNote = `With more ${unitPl} than tables, a round is played in waves: wave 2 starts when wave 1 is done.`;
  const sec = (h) => { const x = el('section', { class: 'round' }, el('h4', { text: h })); out.append(x); return x; };
  const list = (parent, items) => { const ol = el('ol'); for (const t of items) ol.append(el('li', {}, el('span', { text: t }), el('span', { class: 'blank', 'aria-hidden': 'true' }))); parent.append(ol); };
  const tableLabel = (k, total) => { const waves = Math.ceil(total / st.tables); return `${waves > 1 ? `wave ${Math.floor(k / st.tables) + 1}, ` : ''}table ${(k % st.tables) + 1}`; };
  // A knockout bracket for the given entrants in seed order (null = bye), as sections of numbered matches.
  function koSections(entrants, firstMatch) {
    let m = 1; while (m < entrants.length) m *= 2;
    let slots = bracketOrder(m).map(k => (k <= entrants.length ? entrants[k - 1] : null));
    let match = firstMatch, r = 0;
    const roundName = left => (left === 2 ? 'Final' : left === 4 ? 'Semi-finals' : left === 8 ? 'Quarter-finals' : `Round ${r + 1}`);
    while (slots.length > 1) {
      const next = [], items = [];
      for (let k = 0; k < slots.length; k += 2) {
        const a = slots[k], b = slots[k + 1];
        if (!a || !b) { next.push(a || b); continue; }
        match++; items.push(`Match ${match}: ${a} – ${b}`); next.push(`winner of match ${match}`);
      }
      list(sec(roundName(slots.length)), items);
      slots = next; r++;
    }
  }
  // Up to 32 entrants, a bracket to write on: one column per round, names where they are already known.
  function bracket(entrants) {
    let m = 1; while (m < entrants.length) m *= 2;
    let slots = bracketOrder(m).map(k => (k <= entrants.length ? entrants[k - 1] : null));
    const box = el('div', { class: 'bracket', tabindex: '0', role: 'group', 'aria-label': 'Bracket' });
    const roundName = left => (left === 2 ? 'Final' : left === 4 ? 'Semi-finals' : left === 8 ? 'Quarter-finals' : `Last ${left}`);
    while (slots.length > 1) {
      const ol = el('ol'), next = [];
      for (let k = 0; k < slots.length; k += 2) {
        const a = slots[k], b = slots[k + 1], bye = a === null || b === null;
        ol.append(el('li', bye ? { class: 'bye', 'aria-hidden': 'true' } : {}, el('div', {}, el('span', { text: a || '\u00a0' }), el('span', { text: b || '\u00a0' }))));
        next.push(bye ? a || b : '');
      }
      box.append(el('section', {}, el('h4', { text: roundName(slots.length) }), ol));
      slots = next;
    }
    box.append(el('section', { class: 'cup' }, el('h4', { text: 'Champion' }), el('ol', {}, el('li', {}, el('div', {}, el('span', { text: '\u00a0' }))))));
    out.append(box);
  }
  // A grid to write points in: one row per player, one column per round.
  function pointsGrid(rowsIn, rounds) {
    const t = el('table', { class: 'grid-pts' }), tr = el('tr', {}, el('th', { text: 'Points' }));
    for (let r = 1; r <= rounds; r++) tr.append(el('th', { text: String(r) }));
    tr.append(el('th', { text: 'Total' })); t.append(el('thead', {}, tr));
    const tb = el('tbody'); t.append(tb);
    for (const x of rowsIn) { const row = el('tr', {}, el('th', { text: x, scope: 'row' })); for (let r = 0; r <= rounds; r++) row.append(el('td')); tb.append(row); }
    out.append(el('div', { class: 'wide-box', tabindex: '0', role: 'group', 'aria-label': 'Points table' }, t));
  }
  const koDraw = (entrants, firstMatch) => (entrants.length <= 32 ? bracket(entrants) : koSections(entrants, firstMatch));
  if (kind === 'rr') {
    const sched = circleSchedule(st.n);
    if (sched[0].length > st.tables) out.append(el('p', { class: 'note', text: waveNote }));
    sched.forEach((round, r) => {
      const x = sec(`Round ${r + 1}`);
      list(x, round.map(([a, b], k) => `${tableLabel(k, round.length)}: ${nm[a]} – ${nm[b]}`));
      const playing = new Set(round.flat());
      const sitting = nm.filter((_, i) => !playing.has(i));
      if (sitting.length) x.append(el('p', { class: 'note', text: `Sits out: ${sitting.join(', ')}` }));
    });
  } else if (kind === 'ko') {
    out.append(el('p', { class: 'note', text: how('Players are seeded strongest first (by your ratings, or else in the order of your list); the number after a name is the seed. Top seeds get the byes.', 'The places in the bracket were drawn from a hat, byes included.') }));
    koDraw(seeded(nm), 0);
  } else if (kind === 'sw') {
    const order = seeded(nm);
    const half = Math.floor(st.n / 2);
    const x = sec('Round 1');
    const items = [];
    for (let k = 0; k < half; k++) items.push(`${tableLabel(k, half)}: ${order[k]} – ${order[k + half]}`);
    list(x, items);
    if (st.n % 2) x.append(el('p', { class: 'note', text: `Bye (counts as a win): ${order[st.n - 1]}` }));
    out.append(el('p', { class: 'note', text: how('Players are listed strongest first (by your ratings, or else in the order of your list).', 'The order of the list was drawn from a hat; keep it for the whole tournament: ' + order.join(', ') + '.') + ` Later rounds depend on the results, so they can't be printed in advance. After each round: sort players by points (equal points: the order of your list). Pair the top half of each score group against its bottom half, first with first; if two players have met before, swap with the next player. An odd player out moves down to the next score group. With an odd number of players, the lowest player in the standings who hasn't had a bye gets one. Play ${f ? f.rounds : Math.ceil(Math.log2(st.n))} rounds; most points wins, ties broken by the sum of your opponents' points.` }));
    pointsGrid(order, f ? f.rounds : Math.ceil(Math.log2(st.n)));
  } else if (kind === 'de') {
    out.append(el('p', { class: 'note', text: how('Players are seeded strongest first (by your ratings, or else in the order of your list); the number after a name is the seed.', 'The places in the bracket were drawn from a hat.') + ' Lose twice and you’re out: the loser of each winners’-bracket match moves to the losers’ bracket. Any match can start as soon as both its players are known, so the two brackets run side by side.' }));
    const ms = deBracket(seeded(nm));
    const groups = new Map();
    for (const mt of ms) {
      const h = mt.bracket === 'W' ? `Winners’ bracket, round ${mt.round}` : mt.bracket === 'L' ? `Losers’ bracket, round ${mt.round}` : 'Grand final';
      (groups.get(h) || groups.set(h, []).get(h)).push(`Match ${mt.id}: ${mt.a} – ${mt.b}`);
    }
    for (const [h, items] of groups) {
      const x = sec(h); list(x, items);
      if (h === 'Grand final') x.append(el('p', { class: 'note', text: `If the player from the losers’ bracket wins, play one more ${st.bestOf > 1 ? 'match' : 'game'}: now both have lost once.` }));
    }
  } else if (kind === 'gr') {
    const G = Math.max(1, Math.round(st.n / 4)), letters = 'ABCDEFGHIJKLMNOP';
    const groups = snakeGroups(seeded(nm), G);
    out.append(el('p', { class: 'note', text: how('Players are spread over the groups by strength (by your ratings, or else in the order of your list): the strongest one in each group, then the next, so every group is about equally hard.', 'The groups were drawn from a hat.') + ' Each group plays a round robin; the top two go through.' }));
    // group rounds, with tables numbered across all groups
    const per = groups.map(g => circleSchedule(g.length));
    const R = Math.max(...per.map(x => x.length));
    for (let r = 0; r < R; r++) {
      const games = [];
      per.forEach((sch, gi) => (sch[r] || []).forEach(([a, b]) => games.push(`Group ${letters[gi]}: ${groups[gi][a]} – ${groups[gi][b]}`)));
      const x = sec(`Group round ${r + 1}`);
      list(x, games.map((t, k) => `${tableLabel(k, games.length)}: ${t}`));
      const sitting = [];
      per.forEach((sch, gi) => { if (!sch[r]) return; const on = new Set(sch[r].flat()); groups[gi].forEach((p, i) => { if (!on.has(i)) sitting.push(`${p} in group ${letters[gi]}`); }); });
      if (sitting.length) x.append(el('p', { class: 'note', text: `Sits out: ${sitting.join(', ')}` }));
    }
    const qual = [letters.slice(0, G).split('').map(c => `winner of group ${c}`), letters.slice(0, G).split('').map(c => `runner-up of group ${c}`)];
    const ko = crossDraw(qual, x => x.slice(-1));
    koDraw(ko, 0);
  } else {
    out.append(el('p', { class: 'note', text: 'This page doesn’t print group schedules yet. Run each group as a small round robin (choose "Round robin" with the group’s size), then a knockout for the top two of each group.' }));
  }
}

// ---------- wiring ----------
let timer = 0;
function now() {
  clearTimeout(timer);
  if (dragging) { timer = setTimeout(now, 200); return; } // the scale must not move under a finger
  const st = state(); writeHash(st); render(st);
}
function changed() { clearTimeout(timer); timer = setTimeout(now, 200); }
for (const inp of Object.values(inputs)) inp.addEventListener('input', changed);
// Once a field is left, it shows the number that is used.
const used = { n: st => st.n, tables: st => (inputs.tables.value === '' ? '' : st.tables), mins: st => st.mins, hours: st => (st.hours === null ? '' : st.hours) };
for (const k of Object.keys(used)) inputs[k].addEventListener('change', () => { now(); inputs[k].value = used[k](lastState); writeHash(lastState); });
$('#sheet').addEventListener('input', changed);
$('#sched-kind').addEventListener('change', () => { schedTouched = true; renderSchedule(); });
$('#hat').addEventListener('click', () => { drawn(lastState, sheetNames(lastState), true); renderSchedule(); });
$('#more').addEventListener('click', () => { sixty = (sixty + 1) % 66; paint(); });
$('#print').addEventListener('click', () => window.print());
addEventListener('hashchange', () => { readHash(); now(); });
readHash();
render(state());
if (document.fonts) document.fonts.ready.then(() => document.querySelectorAll('.say select').forEach(fitSelect));
let lastW = 0;
addEventListener('resize', () => { const w = $('#swiss-chart').clientWidth; if (Math.abs(w - lastW) > 40) { lastW = w; drawSwiss(); layRibbons(lastState); } });
