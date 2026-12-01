import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSheet, axisFor, ticksFor, page, tally, PEOPLE } from '../src/board.js';
import * as S from '../src/sim.js';

test('64 different invented names', () => { assert.ok(PEOPLE.length >= 64); assert.equal(new Set(PEOPLE).size, PEOPLE.length); });

test('sheet: names, ratings only when every line has one', () => {
  assert.deepEqual(readSheet('Ada\n\n  Bo \nChen').players, ['Ada', 'Bo', 'Chen']);
  const r = readSheet('Bo 1720\nAda, 1850\nChen\t1655.5');
  assert.deepEqual(r.players, ['Ada', 'Bo', 'Chen']);
  assert.deepEqual(r.ratings.map(x => x.r), [1850, 1720, 1655.5]);
  assert.deepEqual(readSheet('1500\n1600\n1400').ratings.map(x => x.r), [1600, 1500, 1400]);
  const mixed = readSheet('Ada 1850\nBo\nChen 1655');
  assert.equal(mixed.ratings, null); assert.equal(mixed.rated, 2); assert.deepEqual(mixed.players, ['Ada 1850', 'Bo', 'Chen 1655']);
  assert.equal(readSheet('Table 1\nTable 2\nTable 3').ratings, null);
  assert.equal(readSheet('Team2024\nTeam2025\nTeam2026').ratings, null);
  assert.equal(readSheet('A 99\nB 100\nC 4000').ratings, null);
  assert.equal(readSheet('A 4001\nB 100\nC 4000').ratings, null);
  assert.ok(readSheet('A 100\nB 100\nC 4000').ratings);
  assert.equal(readSheet('Ada 1850\nBo 1720').ratings, null);
  assert.equal(readSheet('x\n'.repeat(90)).players.length, 64); assert.equal(readSheet('x\n'.repeat(90)).lines, 90);
  assert.equal(readSheet(' \n').lines, 0);
});

test('axis: the closing time (or a stretch after the longest) and the quickest format are always on it', () => {
  for (const q of [10, 80, 400]) for (const l of [q, q * 3, q * 60]) for (const c of [null, 0, 5, 60, 180, 600, 12000]) {
    const a = axisFor([l, q], c);
    assert.ok(a >= q, `${q} ${l} ${c} ${a}`); if (c) assert.ok(a >= Math.min(c * 1.1, l * 1.29), `${q} ${l} ${c} ${a}`);
    assert.ok(a <= Math.max(l * 1.05, (c || 0) * 1.16, 1), 'no empty stretch'); assert.ok(a <= Math.max(l * 1.31, 1), 'the longest fills most of it');
    assert.ok(a <= Math.max(q * 8, (c || 0) * 1.7 + 1, q * 1.21), 'the quickest stays visible');
    const t = ticksFor(a); assert.ok(t.length <= 7 && t.every(x => x > 0 && x <= a)); if (a >= 60) assert.ok(t.length >= 1);
  }
});

test('board: whole runs of sixty, in order, and what is said about them', () => {
  const w = Uint16Array.from({ length: 4000 }, (_, i) => i % 64);
  assert.deepEqual(page(w, 0), [...w.slice(0, 60)]);
  assert.deepEqual(page(w, 65), [...w.slice(3900, 3960)]);
  assert.deepEqual(page(w, 66), page(w, 0));
  assert.deepEqual(tally([1, 0, 5, 0, 5, 2]), { best: 2, names: 4, worst: 5, worstAt: 2, top3: 4 });
  assert.deepEqual(tally([0, 0]), { best: 2, names: 1, worst: 0, worstAt: 0, top3: 2 });
});

test('evaluate: the list of winners is the count behind the percentages', () => {
  const r = S.evaluate(S.knockout, 9, { seeded: false }, { sigma: 1, runs: 3000 });
  assert.equal(r.winners.length, 3000);
  for (let i = 0; i < 9; i++) assert.equal(r.winners.filter(x => x === i).length / 3000, r.winDist[i]);
});
test('evaluate: a run of sixty spreads as chance would have it (so the board is not streaky)', () => {
  for (const [f, o] of [[S.knockout, { seeded: true }], [S.swiss, { rounds: 5, seeded: 1 }]]) {
    const r = S.evaluate(f, 16, o, { sigma: 1, runs: 12000, seed: 7 });
    const k = Array.from({ length: 200 }, (_, i) => page(r.winners, i).filter(x => x === 0).length);
    const m = k.reduce((a, b) => a + b) / 200, v = k.reduce((a, b) => a + (b - m) ** 2, 0) / 199, want = 60 * r.pBest * (1 - r.pBest);
    assert.ok(v / want > 0.65 && v / want < 1.4, `${v} vs ${want}`);
  }
});
