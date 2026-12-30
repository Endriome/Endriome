// Small helpers shared by every page.
export const S = { me: null, subjects: {}, muted: true };
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k); return e;
}
const P = {
  fyp: '<path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8Z"/>', account: '<circle cx="12" cy="8" r="4"/><path d="M4 20.5c.6-4 3.700-6 8-6s7.400 2 8 6"/>', chat: '<path d="M12 4c5 0 9 3.300 9 7.500S17 19 12 19c-1 0-2-.1-2.900-.4L4 20.500l1.300-3.900C3.900 15.200 3 13.500 3 11.500 3 7.300 7 4 12 4Z"/>',
  notifications: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15Z"/><path d="M10 21.500h4"/>', settings: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.800"/><circle cx="8" cy="17" r="2.800"/>', staff: '<path d="M12 3l7.500 2.800V11c0 5-3.200 8.200-7.500 10-4.300-1.800-7.500-5-7.500-10V5.800Z"/><path d="m9 11.500 2.200 2.200L15.200 9.700"/>',
  heart: '<path d="M12 20.500S3.500 15.400 3.500 9.300A4.700 4.700 0 0 1 12 6.600a4.700 4.700 0 0 1 8.500 2.700c0 6.100-8.500 11.200-8.500 11.200Z"/>', dislike: '<path d="M7 13.500V4.500h9.300c1 0 1.800.7 2 1.600l1.300 6c.3 1.300-.7 2.400-2 2.400H14l.7 3.700c.2 1.300-.6 2.300-1.700 2.300L8.700 14.300 7 13.500ZM7 4.500H4v9h3"/>',
  comment: '<path d="M12 4c5 0 9 3.300 9 7.500S17 19 12 19c-1 0-2-.1-2.900-.4L4 20.500l1.300-3.900C3.900 15.200 3 13.500 3 11.500 3 7.300 7 4 12 4Z"/><path d="M8.500 11.500h.01M12 11.500h.01M15.500 11.500h.01"/>', share: '<path d="M13 5.500 20.500 12 13 18.500V14.500c-4.500 0-7.500 1.300-9.500 4.500.3-5.500 3.500-9 9.500-9.500Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="6.500"/><path d="m20 20-4.300-4.300"/>', more: '<path d="M5.500 12h.01M12 12h.01M18.500 12h.01" stroke-width="3.200"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>', back: '<path d="m14.500 5-7 7 7 7"/>', up: '<path d="m5 14.500 7-7 7 7"/>', down: '<path d="m5 9.500 7 7 7-7"/>',
  sound: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500ZM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>', muted: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500ZM16 9.500l5 5M21 9.500l-5 5"/>', camera: '<rect x="3" y="6.500" width="12.500" height="11" rx="2.500"/><path d="m15.500 11 5.500-3v8l-5.500-3"/>', flip: '<path d="M4 9a8 8 0 0 1 14.500-2M20 15a8 8 0 0 1-14.500 2M18.500 3v4h-4M5.500 21v-4h4"/>',
  phone: '<path d="M6.500 4h3l1.500 4.500-2 1.500a11 11 0 0 0 5 5l1.500-2 4.500 1.500v3a2 2 0 0 1-2.200 2A16 16 0 0 1 4.500 6.200 2 2 0 0 1 6.500 4Z"/>', hangup: '<path d="M3 14.500c0-3 4-5 9-5s9 2 9 5v1.300a1 1 0 0 1-1.200 1l-3.300-.7a1 1 0 0 1-.8-1v-1.900a12 12 0 0 0-7.400 0v1.900a1 1 0 0 1-.8 1l-3.300.7a1 1 0 0 1-1.200-1Z"/>', mic: '<rect x="9" y="3.500" width="6" height="11" rx="3"/><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3"/>', micoff: '<path d="M9 9v2.500a3 3 0 0 0 4.500 2.600M15 10.500v-4a3 3 0 0 0-5.700-1.300M5.500 11.500a6.500 6.500 0 0 0 10 5.500M18.300 13a6 6 0 0 0 .2-1.500M12 18v3M4 3.500l16 17"/>', videooff: '<path d="M13 6.500a2.500 2.500 0 0 1 2.500 2.500v2l5.500-3v8M15.500 15.500a2.500 2.500 0 0 1-2.500 2H5.500A2.500 2.500 0 0 1 3 15V9a2.500 2.500 0 0 1 2.300-2.500M3.500 3.500l17 17"/>', slides: '<rect x="3.500" y="7.500" width="13" height="13" rx="2.500"/><path d="M7.500 4h10A2.500 2.500 0 0 1 20 6.500v10M4 18l4-3.500 3 2.500 2-1.700 3 2.500"/>', next: '<path d="m9.500 5 7 7-7 7"/>',
  text: '<path d="M5 7V4.800h14V7M12 4.800v14.400M9 19.200h6"/>', pen: '<path d="m4 20 1-4.500L16 4.500a2.100 2.100 0 0 1 3 0l.5.5a2.100 2.100 0 0 1 0 3L8.500 19ZM14 6.500l3.500 3.500"/>', undo: '<path d="M8.500 5 4 9.500 8.500 14M4.500 9.500H14a5.500 5.500 0 0 1 0 11h-3"/>', eraser: '<path d="m13.500 4.500 6 6L11 19H7.500L4 15.500a1.500 1.500 0 0 1 0-2.100ZM9 9l6 6M11 19.500h9"/>', trash: '<path d="M5 7h14M9.500 7V4.500h5V7M7 7l1 13h8l1-13M10.500 11v5M13.500 11v5"/>',
  image: '<rect x="3.500" y="4.500" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.700"/><path d="m4 17 4.500-4 3.500 3 3.500-3.500 5 4.500"/>', send: '<path d="M4 12 20 4.500 15 20l-3.500-6.500Z"/>', pin: '<path d="M9 4h6l-1 6 3 3.500H7L10 10ZM12 13.500V20"/>', lock: '<rect x="5" y="10.500" width="14" height="9.500" rx="2.500"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>', check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>', eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z"/><circle cx="12" cy="12" r="2.800"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>', group: '<circle cx="9" cy="9" r="3.300"/><path d="M3 19c.4-3.200 2.700-5 6-5s5.600 1.800 6 5M15.500 6a3.300 3.300 0 0 1 0 6M17.500 14.300c2 .6 3.200 2.200 3.500 4.700"/>', play: '<path d="M8 5.500v13l11-6.500Z"/>', warn: '<path d="M12 4 2.800 19.500h18.400ZM12 10v4.500M12 17.200h.01"/>', upload: '<path d="M12 16V5M7.500 9.500 12 5l4.500 4.500M5 16v3h14v-3"/>', badge: '<circle cx="12" cy="9.500" r="5.500"/><path d="m8.500 14-1 7 4.500-2.500 4.500 2.500-1-7"/>'
};
export const icon = (n, s = 24) => h('span', { class: 'ic', 'aria-hidden': 'true', html: `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>` });
export const iconBtn = (n, label, onclick, cls = '', s) => h('button', { type: 'button', class: 'ib ' + cls, 'aria-label': label, title: label, onclick }, icon(n, s));
export const btn = (label, onclick, cls = '', ic) => h('button', { type: 'button', class: 'btn ' + cls, onclick }, ic && icon(ic, 19), label);

export const app = {}; // filled in by main.js: go, refresh, refreshMe
export async function api(path, method = 'GET', body) {
  let r; try { r = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); } catch (e) { throw new Error('No connection. Check your internet and try again.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (j.blocked && !(S.me && S.me.restr.some(x => x.kind === 'blocked'))) app.refreshMe(true); if (j.terms && S.me && S.me.terms_ok) app.refreshMe(true); throw Object.assign(new Error(j.error || 'Something broke. Try again.'), { status: r.status }); } return j;
}
export const post = (p, b = {}) => api(p, 'POST', b), put = (p, b = {}) => api(p, 'PUT', b), del = p => api(p, 'DELETE');
export function upload(file, onprogress) {
  return new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('POST', '/api/media'); x.setRequestHeader('Content-Type', file.type || 'video/mp4'); if (onprogress) x.upload.onprogress = e => onprogress(e.loaded / e.total);
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch (e) { } x.status < 300 ? ok(j) : no(new Error(j.error || 'The upload failed. Try again.')); }; x.onerror = () => no(new Error('The upload was cut off. Check your connection and try again.')); x.send(file); });
}
let tt; export const toast = m => { const t = $('#toast'), top = [...document.querySelectorAll('dialog[open]')].pop(); (top || document.body).append(t); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); };
export const oops = e => toast(e.message);
export const guard = (b, fn) => async (...a) => { if (b.disabled) return; b.disabled = true; try { await fn(...a); } catch (e) { oops(e); } finally { b.disabled = false; } };
export const media = k => '/api/media/' + k;
export const fmt = n => n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? +(n / 1e3).toFixed(1) + 'K' : String(n || 0);
export const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
export const ago = d => { const s = (Date.now() - new Date(d)) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : s < 6048e2 ? Math.floor(s / 86400) + 'd' : new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const when = d => new Date(d).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } } };

export function dialog(title, body, cls = '') {
  const d = h('dialog', { class: cls, 'aria-label': title }, h('header', {}, h('h2', {}, title), iconBtn('close', 'Close', () => d.close())), h('div', { class: 'dbody' }, body));
  const off = () => { const t = $('#toast'); if (d.contains(t)) document.body.append(t); d.remove(); }; d.close = () => { HTMLDialogElement.prototype.close.call(d); off(); }; d.addEventListener('close', off); d.addEventListener('mousedown', e => { if (e.target === d) d.close(); });
  document.body.append(d); d.showModal(); return d;
}
export const ask = (title, text, yes, cls = 'danger') => new Promise(ok => { let v = false; const d = dialog(title, [h('p', {}, text), h('div', { class: 'row end' }, btn('Cancel', () => d.close(), 'soft'), btn(yes, () => { v = true; d.close(); }, cls))], 'small'); d.addEventListener('close', () => ok(v)); });
let fid = 0;
export function field(label, input, hint) { const id = input.id || (input.id = 'f' + ++fid); return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint && h('small', {}, hint)); }
export const input = (o = {}) => h('input', { type: 'text', autocomplete: 'off', ...o });
export const toggle = (label, note, on, save) => { const b = h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label }); b.onclick = guard(b, async () => { const v = b.getAttribute('aria-checked') !== 'true'; await save(v); b.setAttribute('aria-checked', String(v)); }); return h('div', { class: 'opt' }, h('div', {}, h('b', {}, label), note && h('small', {}, note)), b); };
export const choice = (label, note, value, options, save) => { let cur = value; const bs = options.map(([v, l]) => { const b = h('button', { type: 'button', 'aria-pressed': String(v === value) }, l); b.onclick = guard(b, async () => { if (v === cur) return; await save(v); cur = v; bs.forEach(x => x.setAttribute('aria-pressed', String(x === b))); }); return b; }); return h('div', { class: 'opt wrap' }, h('div', {}, h('b', {}, label), note && h('small', {}, note)), h('div', { class: 'seg', role: 'group', 'aria-label': label }, bs)); };
export function form(fields, label, submit, cls = '') { const err = h('p', { class: 'err', role: 'alert' }), b = h('button', { class: 'btn ' + cls }, label); return h('form', { onsubmit: async e => { e.preventDefault(); if (b.disabled) return; err.textContent = ''; b.disabled = true; try { await submit(); } catch (x) { err.textContent = x.message; } b.disabled = false; } }, fields, err, b); }

// Reads length and frames from a video file on this device.
export function readVideo(file) {
  return new Promise((ok, no) => {
    const v = h('video', { muted: true, playsinline: true, preload: 'auto' }); v.muted = true; const bad = () => no(new Error('This browser cannot open that video. Try an MP4.')); const timer = setTimeout(bad, 20000);
    const done = () => { clearTimeout(timer); ok({ el: v, duration: file.seconds || v.duration }); }; v.onerror = bad;
    v.onloadeddata = () => { if (v.duration !== Infinity || file.seconds) return done(); v.ondurationchange = () => { if (v.duration !== Infinity) { v.ondurationchange = null; done(); } }; v.currentTime = 1e7; }; v.src = URL.createObjectURL(file); v.load();
  });
}
export const seek = (v, t) => new Promise(r => { const f = () => { clearTimeout(k); r(); }, k = setTimeout(f, 2500); v.addEventListener('seeked', f, { once: true }); v.currentTime = t; });
export function drawCover(src, w, hgt, sw, sh) { const c = h('canvas', { width: w, height: hgt }), k = Math.max(w / sw, hgt / sh); c.getContext('2d').drawImage(src, (w - sw * k) / 2, (hgt - sh * k) / 2, sw * k, sh * k); return c; }
export const toJpeg = c => new Promise(r => c.toBlob(r, 'image/jpeg', .86));
export const pick = (accept, cb, many) => { const i = h('input', { type: 'file', accept, multiple: !!many }); i.onchange = () => i.files[0] && cb(many ? i.files : i.files[0]); i.click(); };
