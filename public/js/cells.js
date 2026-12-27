// Every account, tag and subject grows its own cell. The same name always gives the same shape.
function rng(s) { let a = 2166136261; for (const c of String(s)) a = Math.imul(a ^ c.codePointAt(0), 16777619); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const f = n => n.toFixed(1);
function blob(r, x, y, size, wob = .16, n = 7) {
  const turn = r() * 6.28, p = Array.from({ length: n }, (_, i) => { const a = turn + i / n * 6.283, d = size * (1 - wob + r() * wob * 2); return [x + Math.cos(a) * d, y + Math.sin(a) * d]; });
  let d = `M${f(p[0][0])} ${f(p[0][1])}`; for (let i = 0; i < n; i++) { const [a, b, c, e] = [-1, 0, 1, 2].map(k => p[(i + k + n) % n]); d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`; } return d + 'Z';
}
const INK = [['#7a3cff', '#e3d5ff', '#3a10a0'], ['#b896ff', '#3a10a0', '#fff'], ['#4a16bd', '#c8aeff', '#fff'], ['#dccbff', '#7a3cff', '#2b0b73'], ['#2f0c80', '#9b6cff', '#efe6ff'], ['#9d5cff', '#fff', '#3a10a0'], ['#c25bff', '#f7e6ff', '#4d0f8a'], ['#5a4bff', '#d9d5ff', '#1d0d6b']];
function inside(r, x, y, s, [, light, deep]) {
  let o = `<path d="${blob(r, x, y, s, .13)}" fill="${light}"/>`; const nx = x + (r() - .5) * s * .5, ny = y + (r() - .5) * s * .5, ns = s * (.3 + r() * .14); o += `<path d="${blob(r, nx, ny, ns, .1, 6)}" fill="${deep}"/><circle cx="${f(nx + ns * .25)}" cy="${f(ny - ns * .25)}" r="${f(ns * .24)}" fill="${light}"/>`;
  for (let i = 0, n = 2 + r() * 4 | 0; i < n; i++) { const a = r() * 6.28, d = s * (.62 + r() * .14); o += `<circle cx="${f(x + Math.cos(a) * d)}" cy="${f(y + Math.sin(a) * d)}" r="${f(s * (.05 + r() * .07))}" fill="${deep}" opacity=".75"/>`; } return o;
}
export function cell(seed) { const r = rng(seed), c = INK[r() * INK.length | 0]; return `<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" fill="${c[0]}"/>${inside(r, 50, 50, 37, c)}</svg>`; }
export function culture(seed, w = 900, ht = 220, n = 16) { // a wide group of cells, used for banners and empty pages
  const r = rng(seed), base = INK[r() * INK.length | 0], put = []; let o = `<rect width="${w}" height="${ht}" fill="${base[0]}"/>`;
  for (let i = 0; i < n * 12 && put.length < n; i++) { const s = ht * (.1 + r() * r() * .38), x = r() * w, y = r() * ht; if (put.some(p => Math.hypot(p[0] - x, p[1] - y) < p[2] + s + 6)) continue; put.push([x, y, s]); o += inside(r, x, y, s, base); }
  return `<svg viewBox="0 0 ${w} ${ht}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${o}</svg>`;
}
export function membrane(seed) { const r = rng(seed), a = () => 42 + Math.round(r() * 16); const [x, y, z, w] = [a(), a(), a(), a()]; return `${x}% ${100 - x}% ${y}% ${100 - y}%/${z}% ${w}% ${100 - w}% ${100 - z}%`; }
