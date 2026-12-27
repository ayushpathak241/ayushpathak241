// Draws every card (light and dark) into profile/cards/ and writes README.md.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as icons from 'simple-icons';

const here = (p) => new URL(p, import.meta.url);
const config = JSON.parse(await readFile(here('config.json')));

const THEMES = {
  light: {
    card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', sub: '#7A5E5A',
    sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    shades: ['#F7C6BF', '#F3A89F', '#F08A80', '#E85050', '#E1141A', '#BE0F15', '#9A0B10'],
  },
  dark: {
    card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', sub: '#A98F8B',
    sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    shades: ['#3D0B0F', '#5A0D12', '#7A1015', '#9A1218', '#E1141A', '#FF5A5E', '#FFA3A5'],
  },
};

const FONTS = {};
for (const weight of [400, 700]) {
  FONTS[weight] = await readFile(here(`../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${weight}-normal.woff2`));
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const num = (n) => Math.round(n * 100) / 100;

// Deterministic random numbers, so a rebuild with the same input gives the same files.
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- card builder ----------

const MOTIONS = {
  pop: 'opacity:0;transform:scale(.2)',
  fade: 'opacity:0',
  drop: 'opacity:0;transform:translateY(-60px)',
  flip: 'opacity:0;transform:scaleX(0)',
};

class Card {
  constructor(theme, w, h, loop) {
    Object.assign(this, { theme, t: THEMES[theme], w, h, loop, body: [], rules: new Map(), chars: { 400: new Set(), 700: new Set() } });
  }

  // Class name for "appear at `at` seconds". The unanimated state is always the finished one.
  anim(at, motion = 'pop', length = 0.4) {
    const start = Math.round(at * 20) / 20;
    const name = `${motion}${Math.round(start * 100)}l${Math.round(length * 100)}`;
    if (!this.rules.has(name)) {
      const from = MOTIONS[motion];
      const a = num((start / this.loop) * 100);
      const b = num(((start + length) / this.loop) * 100);
      this.rules.set(
        name,
        `@keyframes ${name}{0%,${a}%{${from}}${b}%,93%{opacity:1;transform:none}97%,100%{${from}}}` +
          `.${name}{animation:${name} ${this.loop}s ease-out infinite;transform-box:fill-box;transform-origin:center}`,
      );
    }
    return name;
  }

  add(markup) {
    this.body.push(markup);
  }

  square(x, y, size, fill, cls = '', extra = '') {
    this.add(`<rect x="${num(x)}" y="${num(y)}" width="${num(size)}" height="${num(size)}" rx="${num(size * 0.2)}" fill="${fill}"${cls ? ` class="${cls}"` : ''}${extra}/>`);
  }

  text(x, y, value, { size = 18, weight = 400, fill = this.t.text, anchor = 'start', cls = '' } = {}) {
    for (const c of String(value)) this.chars[weight].add(c);
    this.add(`<text x="${num(x)}" y="${num(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${cls ? ` class="${cls}"` : ''}>${esc(value)}</text>`);
  }

  icon(key, x, y, size, color, cls = '') {
    const brand = icons[`si${key[0].toUpperCase()}${key.slice(1)}`];
    const inner = brand
      ? `<path d="${brand.path}" fill="${color}"/>`
      : `<g fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${LINE_ICONS[key] ?? LINE_ICONS.box}</g>`;
    this.add(`<g${cls ? ` class="${cls}"` : ''}><svg x="${num(x)}" y="${num(y)}" width="${size}" height="${size}" viewBox="0 0 24 24">${inner}</svg></g>`);
  }

  sampleLabel() {
    this.text(this.w - 28, this.h - 14, 'Sample data', { size: 14, fill: this.t.sub, anchor: 'end' });
  }

  async svg(title, extraCss = '') {
    let faces = '';
    for (const weight of [400, 700]) {
      if (!this.chars[weight].size) continue;
      const font = await subsetFont(FONTS[weight], [...this.chars[weight]].join(''), { targetFormat: 'woff2' });
      faces += `@font-face{font-family:'JBM';font-weight:${weight};src:url(data:font/woff2;base64,${font.toString('base64')}) format('woff2')}`;
    }
    const css = `${faces}text{font-family:'JBM',monospace}${[...this.rules.values()].join('')}${extraCss}@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img">` +
      `<title>${esc(title)}</title><style>${css}</style>` +
      `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="18" fill="${this.t.card}" stroke="${this.t.border}" stroke-width="2"/>` +
      `${this.body.join('')}</svg>`
    );
  }
}

const LINE_ICONS = {
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  cloud: '<path d="M7 19a5 5 0 0 1-.6-10A6 6 0 0 1 18 10a4.5 4.5 0 0 1-.5 9z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2c3 3 4 6 4 10s-1 7-4 10c-3-3-4-6-4-10s1-7 4-10z"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m3 6 9 7 9-7"/>',
  linkedin: '<rect x="2" y="2" width="20" height="20" rx="4"/><path d="M7 10v7M7 7v.01M11 17v-7M11 13c0-4 6-4 6 0v4"/>',
  box: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
};

// ---------- data ----------

function sampleData() {
  const rand = random(7);
  const days = [];
  const today = new Date();
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 364));
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  for (const d = new Date(start); d <= today; d.setUTCDate(d.getUTCDate() + 1)) {
    const level = rand() < 0.45 ? 0 : 1 + Math.floor(rand() * 4);
    days.push({ date: d.toISOString().slice(0, 10), count: level * 2, level });
  }
  return {
    stats: { commits: 420, prs: 24, issues: 9, stars: 12, repos: 8 },
    languages: { Python: 52, TypeScript: 24, JavaScript: 11, HTML: 7, CSS: 4, Shell: 2 },
    totalContributions: days.reduce((s, d) => s + d.count, 0),
    days,
    sample: true,
  };
}

let data;
try {
  data = JSON.parse(await readFile(here('data/github.json')));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  data = sampleData();
}

function streaks(days) {
  let longest = [];
  let run = [];
  for (const d of days) {
    run = d.count > 0 ? [...run, d] : [];
    if (run.length > longest.length) longest = run;
  }
  // A day with nothing yet (today) does not break the current streak.
  let end = days.length - 1;
  if (end >= 0 && days[end].count === 0) end--;
  let first = end;
  while (first >= 0 && days[first].count > 0) first--;
  return { longest, current: days.slice(first + 1, end + 1) };
}

const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const range = (run) => (run.length ? `${day(run[0].date)} - ${day(run.at(-1).date)}` : 'no active days yet');

// ---------- photo ----------

const GRID = 40;
async function photoGrid() {
  const file = await readFile(here('avatar.jpg'));
  const meta = await sharp(file).metadata();
  const size = Math.min(meta.width, meta.height);
  const c = config.avatarCrop ?? { left: Math.floor((meta.width - size) / 2), top: 0, size };
  const pixels = await sharp(file)
    .extract({ left: c.left, top: c.top, width: c.size, height: c.size })
    .resize(GRID, GRID)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer();
  const cells = [];
  for (let i = 0; i < GRID * GRID; i++) {
    const [r, g, b] = pixels.subarray(i * 3, i * 3 + 3);
    const plain = Math.min(r, g, b) > 228; // plain light background
    cells.push(plain ? null : 0.299 * r + 0.587 * g + 0.114 * b);
  }
  const sorted = cells.filter((v) => v !== null).sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * 0.02)];
  const high = sorted[Math.floor(sorted.length * 0.98)];
  return cells.map((v) => (v === null ? null : Math.min(1, Math.max(0, (v - low) / (high - low || 1)))));
}

// ---------- cards ----------

const PIXEL = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110', D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001',
  I: '11111 00100 00100 00100 00100 00100 11111', J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110', P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110', V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10011 10101 10101 10101 11001 01110', 1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00010 00100 01000 11111', 3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110', 9: '01110 10001 10001 01111 00001 00010 01100',
  ' ': '00000 00000 00000 00000 00000 00000 00000', '.': '00000 00000 00000 00000 00000 01100 01100',
  '-': '00000 00000 00000 11111 00000 00000 00000',
};

function header(card, photo) {
  const { t, theme } = card;
  photo.forEach((v, i) => {
    const x = i % GRID;
    const y = Math.floor(i / GRID);
    // Dark mode: bright pixels get bright shades. Light mode: dark pixels get dark shades.
    const shade = v === null ? null : Math.min(6, Math.floor((theme === 'dark' ? v : 1 - v) * 7));
    card.square(40 + x * 8.5, 40 + y * 8.5, 7.5, shade === null ? t.sq[0] : t.shades[shade], card.anim(((x + y) / 78) * 2.5));
  });

  const name = config.name.toUpperCase().slice(0, 8);
  const glyphs = [...name].map((c) => (PIXEL[c] ?? PIXEL[' ']).split(' '));
  const width = glyphs.length * 6 - 1;
  const cols = Math.max(width + 4, 36);
  const rows = 11;
  const cell = Math.floor((810 / cols) * 10) / 10;
  const left = 420 + (820 - cols * cell) / 2;
  const top = 40 + (280 - rows * cell) / 2;
  const offset = Math.floor((cols - width) / 2);
  const rand = random(11);
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) {
      const gx = x - offset;
      const on = gx >= 0 && gx < width && gx % 6 < 5 && y >= 2 && y < 9 && glyphs[Math.floor(gx / 6)][y - 2][gx % 6] === '1';
      const r = rand();
      const base = on ? t.sq[Math.floor(r * 4)] : t.sq[r < 0.82 ? 0 : 1];
      card.square(left + x * cell, top + y * cell, cell * 0.84, base, card.anim(((x + y) / (cols + rows)) * 1.5));
      if (on) card.square(left + x * cell, top + y * cell, cell * 0.84, t.sq[theme === 'dark' ? 4 : 3], card.anim(2.2 + (gx / width) * 2));
    }
  }
  card.add(`<rect class="sweep" x="${num(left)}" y="${num(top)}" width="70" height="${num(rows * cell)}" rx="20" fill="#fff" opacity="0"/>`);
  card.text(830, 356, config.role, { size: 22, weight: 700, anchor: 'middle', cls: card.anim(4.4, 'fade') });
  card.text(830, 390, config.location, { size: 18, fill: t.sub, anchor: 'middle', cls: card.anim(4.8, 'fade') });
  const travel = num(cols * cell - 70);
  return (
    `@keyframes sweep{0%,37%{opacity:0;transform:translateX(0)}40%{opacity:.28}53%{opacity:.28}56%,100%{opacity:0;transform:translateX(${travel}px)}}` +
    `.sweep{animation:sweep ${card.loop}s linear infinite}`
  );
}

function about(card) {
  const { t } = card;
  card.text(40, 52, '$ git log --graph --oneline', { size: 20, weight: 700 });
  const entries = config.about;
  const gap = 66;
  for (let y = 100; y < 100 + (entries.length - 1) * gap; y += 14) {
    card.square(52, y, 8, t.sq[2], card.anim(0.4 + ((y - 100) / gap) * 0.9, 'pop', 0.25));
  }
  entries.forEach((entry, i) => {
    const y = 100 + i * gap;
    const at = 0.4 + i * 0.9;
    const hash = createHash('sha1').update(entry.message + entry.date).digest('hex').slice(0, 7);
    card.square(45, y - 11, 22, t.sq[i === 0 ? 3 : 2], card.anim(at));
    const cls = card.anim(at + 0.15, 'fade');
    card.text(92, y + 6, hash, { size: 19, fill: t.sq[3], weight: 700, cls });
    let x = 190;
    if (i === 0) {
      card.text(x, y + 6, '(HEAD -> main)', { size: 19, weight: 700, cls });
      x += 15 * 19 * 0.6;
    }
    card.text(x, y + 6, entry.message, { size: 19, cls });
    card.text(card.w - 40, y + 6, entry.date, { size: 16, fill: t.sub, anchor: 'end', cls });
  });
}

function stack(card) {
  const { t } = card;
  card.text(40, 52, '$ ls ./stack', { size: 20, weight: 700 });
  config.stack.slice(0, 16).forEach((item, i) => {
    const x = 40 + (i % 8) * 152;
    const y = 78 + Math.floor(i / 8) * 136;
    const cls = card.anim(0.3 + i * 0.18, 'flip', 0.45);
    card.add(`<rect x="${x}" y="${y}" width="136" height="120" rx="14" fill="${t.sq[0]}" class="${cls}"/>`);
    card.icon(item.icon, x + 46, y + 22, 44, t.text, cls);
    card.text(x + 68, y + 100, item.name, { size: 15, anchor: 'middle', cls });
  });
}

function stats(card) {
  const { t } = card;
  card.text(28, 44, 'Stats', { size: 22, weight: 700 });
  const items = [['commits', 'commits'], ['prs', 'PRs'], ['issues', 'issues'], ['stars', 'stars'], ['repos', 'repos']];
  const max = Math.max(1, ...items.map(([key]) => data.stats[key]));
  items.forEach(([key, label], i) => {
    const value = data.stats[key];
    const blocks = value > 0 ? Math.max(1, Math.round((Math.log10(value + 1) / Math.log10(max + 1)) * 8)) : 0;
    const x = 35 + i * 112;
    for (let b = 0; b < blocks; b++) card.square(x + 45, 280 - b * 24, 22, t.sq[1 + Math.min(3, Math.floor(b / 2))], card.anim(0.3 + i * 0.35 + b * 0.14, 'drop'));
    card.square(x + 45, 304, 22, t.sq[0]);
    card.text(x + 56, (blocks ? 280 - (blocks - 1) * 24 : 304) - 12, value.toLocaleString('en-US'), { size: 20, weight: 700, anchor: 'middle', cls: card.anim(0.5 + i * 0.35 + blocks * 0.14, 'fade') });
    card.text(x + 56, 346, label, { size: 15, fill: t.sub, anchor: 'middle' });
  });
  card.text(602, 44, 'commits: last 12 months', { size: 13, fill: t.sub, anchor: 'end' });
  if (data.sample) card.sampleLabel();
}

function languageShares() {
  const sorted = Object.entries(data.languages).sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 5);
  const rest = sorted.slice(5).reduce((s, [, v]) => s + v, 0);
  if (rest) top.push(['Other', rest]);
  const total = top.reduce((s, [, v]) => s + v, 0);
  // Largest remainder, so the squares always add up to exactly 100.
  const shares = top.map(([name, v]) => ({ name, exact: (v / total) * 100, n: Math.floor((v / total) * 100) }));
  let left = total ? 100 - shares.reduce((s, x) => s + x.n, 0) : 0;
  for (const s of [...shares].sort((a, b) => (b.exact % 1) - (a.exact % 1))) if (left-- > 0) s.n++;
  return shares;
}

function languages(card) {
  const { t } = card;
  const colors = (card.theme === 'dark' ? [4, 6, 2, 5, 1, 3] : [4, 6, 2, 0, 5, 1]).map((i) => t.shades[i]);
  card.text(28, 44, 'Languages', { size: 22, weight: 700 });
  const shares = languageShares();
  const owners = shares.flatMap((s, i) => Array(s.n).fill(i));
  for (let i = 0; i < 100; i++) {
    card.square(28 + (i % 10) * 28, 64 + Math.floor(i / 10) * 28, 24, t.sq[0]);
    if (i < owners.length) card.square(28 + (i % 10) * 28, 64 + Math.floor(i / 10) * 28, 24, colors[owners[i]], card.anim(0.3 + i * 0.04));
  }
  shares.forEach((s, i) => {
    const y = 88 + i * 42;
    const cls = card.anim(0.6 + i * 0.4, 'fade');
    card.square(340, y - 15, 18, colors[i], cls);
    card.text(370, y, s.name, { size: 18, cls });
    card.text(602, y, `${s.exact < 1 ? '<1' : Math.round(s.exact)}%`, { size: 18, fill: t.sub, anchor: 'end', cls });
  });
  if (!shares.length) card.text(340, 88, 'No code yet', { fill: t.sub });
  if (data.sample) card.sampleLabel();
}

function streak(card) {
  const { t } = card;
  const { longest, current } = streaks(data.days);
  card.text(32, 44, 'Contribution streak', { size: 22, weight: 700 });
  const offset = data.days.length ? new Date(`${data.days[0].date}T00:00:00Z`).getUTCDay() : 0;
  const lit = new Map(longest.map((d, i) => [d.date, i]));
  const step = Math.min(0.25, 5 / Math.max(1, longest.length));
  let month = '';
  let lastLabel = -3;
  data.days.forEach((d, i) => {
    const col = Math.floor((i + offset) / 7);
    const row = (i + offset) % 7;
    const x = 32 + col * 16;
    const y = 92 + row * 16;
    card.square(x, y, 13, t.sq[d.level], card.anim((col / 53) * 2.2));
    if (lit.has(d.date)) card.square(x, y, 13, t.sq[4], card.anim(3 + lit.get(d.date) * step), ` stroke="${t.text}" stroke-width="1.5"`);
    const m = new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
    if (m !== month && row === 0) {
      if (month && col - lastLabel >= 3) {
        card.text(x, 82, m, { size: 13, fill: t.sub });
        lastLabel = col;
      }
      month = m;
    }
  });
  const block = (y, value, label, detail, at) => {
    const cls = card.anim(at, 'fade');
    card.text(910, y, value.toLocaleString('en-US'), { size: 34, weight: 700, fill: t.sq[3], cls });
    card.text(1020, y - 14, label, { size: 16, weight: 700, cls });
    card.text(1020, y + 6, detail, { size: 13, fill: t.sub, cls });
  };
  const shown = data.days.length ? `${day(data.days[0].date)} - ${day(data.days.at(-1).date)}` : '';
  block(84, data.totalContributions, 'total', shown, 1);
  block(154, current.length, 'current streak', range(current), 2);
  block(224, longest.length, 'longest streak', range(longest), 3);
  card.text(32, 236, 'Outlined squares: longest streak', { size: 14, fill: t.sub });
  if (data.sample) card.sampleLabel();
}

function projectsHeading(card) {
  card.text(40, 60, '$ ls ./projects', { size: 24, weight: 700 });
  for (let i = 0; i < 30; i++) card.square(520 + i * 24, 40, 18, card.t.sq[i % 5], card.anim(0.2 + i * 0.08));
}

function wrap(value, limit) {
  const lines = [''];
  for (const word of value.split(' ')) {
    if (lines.at(-1) && `${lines.at(-1)} ${word}`.length > limit) lines.push(word);
    else lines[lines.length - 1] = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
  }
  return lines.slice(0, 3);
}

function project(card, p) {
  const { t } = card;
  for (let i = 0; i < 3; i++) card.square(28 + i * 16, 30, 12, t.sq[i + 2], card.anim(0.2 + i * 0.15));
  card.text(84, 44, p.name, { size: 24, weight: 700, cls: card.anim(0.5, 'fade') });
  wrap(p.description, 52).forEach((line, i) => card.text(28, 86 + i * 26, line, { size: 18, fill: t.sub, cls: card.anim(0.9 + i * 0.3, 'fade') }));
  card.square(28, 176, 16, t.sq[3], card.anim(1.8));
  card.text(52, 190, p.language, { size: 16, cls: card.anim(1.9, 'fade') });
  let x = 52 + p.language.length * 9.6 + 24;
  p.tags.forEach((tag, i) => {
    const width = tag.length * 8.4 + 20;
    const cls = card.anim(2.2 + i * 0.25);
    card.add(`<rect x="${num(x)}" y="170" width="${num(width)}" height="28" rx="7" fill="${t.sq[0]}" class="${cls}"/>`);
    card.text(x + width / 2, 189, tag, { size: 14, anchor: 'middle', cls });
    x += width + 10;
  });
}

function link(card, item) {
  const width = item.label.length * 14.4;
  const left = (card.w - width - 46) / 2;
  card.icon(item.icon, left, 30, 32, card.t.sq[3], card.anim(0.3));
  card.text(left + 46, 54, item.label, { size: 24, weight: 700, cls: card.anim(0.6, 'fade') });
  for (let i = 0; i < 10; i++) card.square(75 + i * 15.5, 74, 10, card.t.sq[1 + (i % 4)], card.anim(0.9 + i * 0.1));
}

function footer(card) {
  const { t } = card;
  card.text(40, 52, '$ git push origin main', { size: 20, weight: 700, cls: card.anim(0.3, 'fade') });
  for (let i = 0; i < 40; i++) {
    card.square(40 + i * 30, 74, 24, t.sq[0]);
    card.square(40 + i * 30, 74, 24, t.sq[i < 14 ? 2 : i < 28 ? 3 : 4], card.anim(1 + i * 0.11, 'pop', 0.25));
  }
  card.text(40, 136, 'Everything up-to-date', { size: 18, fill: t.sub, cls: card.anim(5.8, 'fade') });
}

// ---------- build ----------

const photo = await photoGrid();
const note = data.sample ? 'Sample data. ' : '';
const { longest, current } = streaks(data.days);
const cards = [
  { id: 'header', size: [1280, 420], loop: 12, draw: (c) => header(c, photo), alt: `${config.name}: ${config.role}, ${config.location}` },
  { id: 'about', size: [1280, 120 + config.about.length * 66], loop: 12, draw: about, alt: `About: ${config.about.map((e) => `${e.message} (${e.date})`).join('; ')}` },
  { id: 'stack', size: [1280, 366], loop: 12, draw: stack, alt: `Stack: ${config.stack.map((s) => s.name).join(', ')}` },
  { id: 'stats', size: [630, 380], loop: 11, draw: stats, alt: `${note}Stats: ${Object.entries(data.stats).map(([k, v]) => `${k} ${v}`).join(', ')}` },
  { id: 'languages', size: [630, 380], loop: 11, draw: languages, alt: `${note}Languages: ${languageShares().map((s) => `${s.name} ${Math.round(s.exact)}%`).join(', ')}` },
  { id: 'streak', size: [1280, 260], loop: 14, draw: streak, alt: `${note}${data.totalContributions} contributions, current streak ${current.length} days, longest streak ${longest.length} days` },
  { id: 'projects', size: [1280, 100], loop: 10, draw: projectsHeading, alt: 'Projects' },
  ...config.projects.map((p, i) => ({ id: `project-${i + 1}`, size: [630, 220], loop: 11, draw: (c) => project(c, p), alt: `${p.name}: ${p.description}`, url: p.link })),
  ...config.links.map((l, i) => ({ id: `link-${i + 1}`, size: [300, 100], loop: 10, draw: (c) => link(c, l), alt: l.label, url: l.url })),
  { id: 'footer', size: [1280, 160], loop: 12, draw: footer, alt: 'git push origin main: Everything up-to-date' },
];

await rm(here('cards/'), { recursive: true, force: true });
await mkdir(here('cards/'), { recursive: true });
for (const spec of cards) {
  for (const theme of Object.keys(THEMES)) {
    const card = new Card(theme, ...spec.size, spec.loop);
    const css = spec.draw(card) ?? '';
    await writeFile(here(`cards/${spec.id}-${theme}.svg`), await card.svg(spec.alt, css));
  }
}

function picture(id, width) {
  const spec = cards.find((c) => c.id === id);
  const img =
    `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${id}-dark.svg">` +
    `<img src="profile/cards/${id}-light.svg" width="${width}" alt="${esc(spec.alt)}"></picture>`;
  return spec.url ? `<a href="${esc(spec.url)}">${img}</a>` : img;
}
const row = (ids, width) => `<p align="center">\n  ${ids.map((id) => picture(id, width)).join('\n  ')}\n</p>`;
const projectIds = config.projects.map((_, i) => `project-${i + 1}`);
const pairs = [];
for (let i = 0; i < projectIds.length; i += 2) pairs.push(row(projectIds.slice(i, i + 2), '49%'));

await writeFile(
  here('../README.md'),
  [
    row(['header'], '100%'),
    row(['about'], '100%'),
    row(['stack'], '100%'),
    row(['stats', 'languages'], '49%'),
    row(['streak'], '100%'),
    row(['projects'], '100%'),
    ...pairs,
    row(config.links.map((_, i) => `link-${i + 1}`), '23%'),
    row(['footer'], '100%'),
  ].join('\n\n') + '\n',
);
console.log(`Rendered ${cards.length * 2} cards${data.sample ? ' with sample data' : ''}.`);
