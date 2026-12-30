// The GIF finder. KLIPY's rules: search and load straight from KLIPY, keep its order, say "Search KLIPY", and keep no copies of the GIFs.
import { S, h, btn, dialog, input } from './util.js';
const seen = new Map(); // results already fetched on this visit, so going back to a search is instant and uses less of the hourly limit
const call = async (path, o) => { let r; try { r = await fetch(`https://api.klipy.com/api/v1/${encodeURIComponent(S.me.gif_key)}/gifs/${path}`, { referrerPolicy: 'no-referrer', ...o }); } catch (e) { throw new Error('The GIF finder could not connect. Check your internet and try again.'); }
  if (r.status === 429) throw new Error('Everyone has been searching a lot. Try again in a little while.'); if (!r.ok) throw new Error('The GIF finder is not working right now.'); return r.json(); };
const size = (f, names) => { for (const n of names) for (const k of ['webp', 'gif']) if (f && f[n] && f[n][k] && f[n][k].url) return f[n][k]; return null; };
async function find(q, page) {
  const key = q.toLowerCase() + '\n' + page; if (seen.has(key)) return seen.get(key);
  const p = new URLSearchParams({ page, per_page: 24, customer_id: S.me.gif_id, content_filter: 'high', ...(q ? { q } : {}) }), j = await call((q ? 'search?' : 'trending?') + p), d = j.data || {}, r = { list: (Array.isArray(d) ? d : d.data || []).filter(x => x && x.slug && x.file), more: !!d.has_next };
  seen.set(key, r); return r;
}
export function gifFinder(done) {
  const box = input({ type: 'search', placeholder: 'Search KLIPY', 'aria-label': 'Search KLIPY for GIFs', maxlength: 60 }), cols = [h('div'), h('div')], grid = h('div', { class: 'gifs' }, cols), note = h('p', { class: 'mute', role: 'status' }), more = btn('Show more', () => load(false), 'soft sm'); more.hidden = true;
  let q = '', page = 0, turn = 0, tall = [0, 0], tm;
  async function load(fresh) {
    const me = ++turn; if (fresh) { page = 0; tall = [0, 0]; } more.disabled = true; note.textContent = fresh ? 'Loading' : '';
    try {
      const r = await find(q, page + 1); if (me !== turn) return; page++; if (fresh) { cols.forEach(c => c.replaceChildren()); d.querySelector('.dbody').scrollTop = 0; }
      for (const x of r.list) { const s = size(x.file, ['sm', 'xs', 'md', 'hd']), big = size(x.file, ['md', 'sm', 'hd']); if (!s) continue; const ratio = (s.height || 1) / (s.width || 1), c = tall[0] <= tall[1] ? 0 : 1; tall[c] += ratio;
        cols[c].append(h('button', { type: 'button', class: 'gifb', style: `aspect-ratio:${s.width || 1}/${s.height || 1}`, 'aria-label': x.title || 'GIF', onclick: () => { d.close(); done(big.url); call('share/' + encodeURIComponent(x.slug), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: S.me.gif_id, q }) }).catch(() => { }); } }, h('img', { src: s.url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }))); }
      note.textContent = tall[0] ? '' : 'No GIFs found. Try another word.'; more.hidden = !r.more;
    } catch (e) { if (me === turn) { if (fresh) cols.forEach(c => c.replaceChildren()); note.textContent = e.message; more.hidden = true; } } finally { if (me === turn) more.disabled = false; }
  }
  box.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { const v = box.value.trim(); if (v !== q) { q = v; load(true); } }, 500); };
  const d = dialog('Find a GIF', [h('div', { class: 'gifbar' }, box), note, grid, h('div', { class: 'gifend' }, more, h('small', { class: 'mute' }, 'Powered by KLIPY'))], 'gifd'); box.focus(); load(true);
}
// The GIF button, or nothing when the finder is not set up.
export const gifBtn = (ok, done) => !S.me || !S.me.gif_key ? null : h('button', { type: 'button', class: 'ib soft gifbtn', title: 'Find a GIF', 'aria-label': 'Find a GIF', onclick: () => ok() && gifFinder(done) }, 'GIF');
export const gifPic = (url, onload) => h('img', { src: url, alt: 'GIF', loading: 'lazy', referrerpolicy: 'no-referrer', onload });
