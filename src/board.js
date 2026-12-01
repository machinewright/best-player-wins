// The page's own arithmetic, apart from the drawing: the sign-up sheet, the time axis, the honours board.

// Invented names for the board until somebody fills in the sign-up sheet. Strongest first, like the players.
export const PEOPLE = ('Ada Bo Chen Dilys Emre Fatou Goran Hana Iris Jomo Kirsten Leif Mina Nuno Odile Priya Quentin Rosa Sami Tove Uma Viktor Wren Ximena '
  + 'Yusuf Zora Anders Beatriz Cyrus Dara Elio Freya Gita Hugo Ines Jarek Kofi Lucia Marek Noor Otis Petra Rafi Selma Tariq Ulla Vera Walt Yara Zeno '
  + 'Amina Bram Celia Dov Esme Farid Greta Haruki Ilse Jude Katya Lior Maeve Nils').split(' ');

// One player per line. Ratings are used only if every line ends in one (100 to 4000, so "Table 3" stays a name).
// Returns { lines, rated, players: names in order, strongest first if rated, ratings: [{ name, r }] or null }.
export function readSheet(text) {
  const all = String(text).split('\n').map(s => s.trim()).filter(Boolean);
  const rows = all.slice(0, 64).map(line => {
    const m = /^(?:(.*?)[\s,;:]+)?(\d{3,4}(?:\.\d+)?)$/.exec(line);
    return m && +m[2] >= 100 && +m[2] <= 4000 ? { name: (m[1] || '').trim(), r: +m[2], line } : { name: line, r: null, line };
  });
  const rated = rows.filter(x => x.r !== null).length;
  if (rows.length >= 3 && rated === rows.length) {
    const ratings = rows.map(({ name, r }) => ({ name, r })).sort((a, b) => b.r - a.r);
    return { lines: all.length, rated, players: ratings.map(x => x.name), ratings };
  }
  return { lines: all.length, rated, players: rows.map(x => x.line), ratings: null };
}

// How many minutes the ribbons' axis shows: room around the closing time (unless it is long after the longest format),
// but never so long that the short formats vanish.
export function axisFor(minutes, closing) {
  const quick = Math.min(...minutes), long = Math.max(...minutes);
  const want = closing === null ? Math.min(long * 1.04, quick * 8) : Math.min(long * 1.04, Math.max(closing * 1.7, quick * 1.2));
  return Math.max(want, closing === null ? 0 : Math.min(closing * 1.15, long * 1.3), 1);
}
// Round tick marks (in minutes), at most `most` of them.
export function ticksFor(axis, most = 7) {
  const steps = [5, 15, 30, 60, 120, 240, 480, 720, 1440, 2880, 7200, 14400];
  const step = steps.find(s => axis / s <= most) || Math.ceil(axis / most / 1440) * 1440;
  const out = []; for (let t = step; t <= axis; t += step) out.push(t);
  return out;
}

// Sixty years of champions: the k-th run of sixty among the simulated tournaments (whole runs only, then round again).
export function page(winners, k, size = 60) {
  const pages = Math.max(1, Math.floor(winners.length / size));
  const a = ((k % pages) + pages) % pages * size;
  return Array.from(winners.slice(a, a + size));
}
// Who is on it: times the best player is, how many different names, and the weakest champion with the first place they come up.
export function tally(list) {
  const worst = Math.max(...list);
  return { best: list.filter(x => x === 0).length, names: new Set(list).size, worst, worstAt: list.indexOf(worst), top3: list.filter(x => x < 3).length };
}
