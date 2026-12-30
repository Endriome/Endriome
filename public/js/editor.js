// The picture editor: text bars, drawing and extra pictures. Used for stories, chat pictures and profile pictures.
import { h, icon, iconBtn, btn, ask, toast, oops, toJpeg, pick } from './util.js';
const NAMES = [['Nunito Sans', 700], ['DM Sans', 650], ['Montserrat', 700], ['Poppins', 700], ['Oswald', 600], ['Bebas Neue', 400], ['Anton', 400], ['Archivo Black', 400], ['Righteous', 400], ['Fredoka', 600], ['Comic Relief', 700], ['Bangers', 400], ['Playfair Display', 700], ['Lora', 600], ['Cinzel', 700], ['Abril Fatface', 400], ['Lobster', 400], ['Pacifico', 400], ['Dancing Script', 700], ['Caveat', 700], ['Permanent Marker', 400], ['Special Elite', 400], ['Anonymous Pro', 700], ['Press Start 2P', 400], ['Orbitron', 800], ['Creepster', 400]];
const FONTS = Object.fromEntries(NAMES.map(([n, w]) => [n, [n, String(w), n === 'DM Sans' ? '"DM Sans",system-ui,sans-serif' : `"E ${n}","DM Sans",sans-serif`]]));
// Avenir Next cannot be put on a website for free, but iPhones, iPads and Macs already have it. So it is only offered there.
const has = f => { const c = document.createElement('canvas').getContext('2d'), w = x => { c.font = `600 60px ${x}`; return c.measureText('Snap mix 0123 Wg').width; }; return ['serif', 'monospace'].every(b => w(`"${f}",${b}`) !== w(b)); };
const FACES = has('Avenir Next') ? { 'Avenir Next': ['Avenir Next', '600', '"Avenir Next",sans-serif'], ...FONTS } : FONTS;
const ready = k => document.fonts.load(`${FACES[k][1]} 40px ${FACES[k][2].split(',')[0]}`).catch(() => { });
const dark = c => { const n = parseInt(c.slice(1), 16); return (n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11 < 70; }, back = x => dark(x.color) ? (x.solid ? '#fff' : 'rgba(255,255,255,.72)') : x.solid ? '#000' : 'rgba(0,0,0,.62)'; // dark text gets a light bar so it stays readable
const INKS = [['#ffffff', 'White'], ['#000000', 'Black'], ['#7a3cff', 'Purple'], ['#ff3d6e', 'Pink'], ['#ff8a1f', 'Orange'], ['#ffd23f', 'Yellow'], ['#3ddc84', 'Green'], ['#3da5ff', 'Blue']];
const load = async f => { try { return await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch (e) { throw new Error('This browser cannot open that picture. Try a JPG or PNG.'); } };

// shape: 'story' (9:16), 'square' (profile pictures), 'banner' (wide) or 'free' (keeps the picture's own shape). Gives back a JPEG, or null if they cancel.
export async function editPhoto(file, { shape = 'free', label = 'Done' } = {}) {
  const pic = await load(file), k0 = Math.min(1, 1600 / Math.max(pic.width, pic.height));
  const crop = shape === 'square' || shape === 'banner', W = shape === 'story' ? 1080 : shape === 'square' ? 720 : shape === 'banner' ? 1500 : Math.max(240, Math.round(pic.width * k0)), H = shape === 'story' ? 1920 : shape === 'square' ? 720 : shape === 'banner' ? 420 : Math.max(240, Math.round(pic.height * k0)), U = Math.min(W, H * (shape === 'banner' ? 1.2 : .75)) / 1080; // U keeps text and pens the same relative size
  let tfont = Object.keys(FACES)[0]; await ready(tfont);

  // The picture itself never changes, so it is drawn once.
  const base = h('canvas', { width: W, height: H }), bx = base.getContext('2d'), put = (cx, img, k) => cx.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k), cover = Math.max(W / pic.width, H / pic.height), fit = Math.min(W / pic.width, H / pic.height);
  bx.imageSmoothingQuality = 'high'; bx.fillStyle = '#0d0420'; bx.fillRect(0, 0, W, H);
  const cut = { z: 1, x: 0, y: 0 }, recut = () => { const w = pic.width * cover * cut.z, ht = pic.height * cover * cut.z, mx = (w - W) / 2, my = (ht - H) / 2; cut.x = Math.max(-mx, Math.min(mx, cut.x)); cut.y = Math.max(-my, Math.min(my, cut.y)); bx.fillStyle = '#0d0420'; bx.fillRect(0, 0, W, H); bx.drawImage(pic, W / 2 + cut.x - w / 2, H / 2 + cut.y - ht / 2, w, ht); }; // where the picture sits in its frame
  if (crop) recut(); else if (cover / fit < 1.2) put(bx, pic, cover); else { const s = h('canvas', { width: 18, height: Math.round(18 * H / W) }), c = Math.max(s.width / pic.width, s.height / pic.height); s.getContext('2d').drawImage(pic, (s.width - pic.width * c) / 2, (s.height - pic.height * c) / 2, pic.width * c, pic.height * c); let b = s; for (let n = 0; n < 5; n++) { const t = h('canvas', { width: b.width * 2, height: b.height * 2 }), tx = t.getContext('2d'); tx.imageSmoothingQuality = 'high'; for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { tx.globalAlpha = 1 / (1 + ox + oy * 2); tx.drawImage(b, ox - .5, oy - .5, t.width + 1, t.height + 1); } b = t; } bx.drawImage(b, 0, 0, W, H); bx.fillStyle = 'rgba(13,4,32,.45)'; bx.fillRect(0, 0, W, H); put(bx, pic, fit); }

  const cv = h('canvas', { width: W, height: H, tabindex: 0, 'aria-label': 'Your picture. Select something, then use the arrow keys to move it or Delete to remove it.' }), cx = cv.getContext('2d'), ink = h('canvas', { width: W, height: H }), ix = ink.getContext('2d');
  let items = [], past = [], mode = 'move', sel = null, typing = null, onTools = false, color = '#ffffff', tcolor = '#ffffff', size = 14, erase = false, scale = 1, id = 0;
  const get = i => items.find(x => x.id === i), snap = () => { past.push({ items: items.map(x => ({ ...x })), cut: { ...cut } }); if (past.length > 60) past.shift(); };
  const bar = { px: x => Math.round(x.size * 54 * U), pad: 30 * U };
  const face = x => `${FACES[x.font][1]} ${bar.px(x)}px ${FACES[x.font][2]}`;
  function lines(x) { // wraps text the way the typing box does
    cx.font = face(x); const max = W - bar.pad * 2, out = [];
    for (const para of x.text.split('\n')) { let line = ''; for (const word of para.split(/(?<=\s)/)) { if (cx.measureText((line + word).trimEnd()).width <= max) { line += word; continue; } if (line) { out.push(line.trimEnd()); line = ''; } for (const ch of word) { if (line && cx.measureText(line + ch).width > max) { out.push(line); line = ''; } line += ch; } } out.push(line.trimEnd()); }
    return out;
  }
  const barH = x => (lines(x).length * 1.25 + .5) * bar.px(x);
  // A text bar goes across the whole picture until it is dragged sideways. Then it shrinks to fit its words and can sit anywhere.
  const rect = x => { const ht = barH(x); if (!x.fit) return { l: 0, t: x.y - ht / 2, w: W, h: ht }; const l = lines(x), w = Math.min(W, Math.max(bar.px(x), ...l.map(t => cx.measureText(t).width)) + bar.px(x) * .9); return { l: x.x - w / 2, t: x.y - ht / 2, w, h: ht }; };
  function stroke(s) { ix.save(); ix.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over'; ix.strokeStyle = ix.fillStyle = s.color; ix.lineWidth = s.size; ix.lineCap = ix.lineJoin = 'round'; const p = s.pts; ix.beginPath(); if (p.length === 1) { ix.arc(p[0][0], p[0][1], s.size / 2, 0, 7); ix.fill(); } else { ix.moveTo(...p[0]); for (let i = 1; i < p.length - 1; i++) ix.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2); ix.lineTo(...p[p.length - 1]); ix.stroke(); } ix.restore(); }
  const reink = () => { ix.clearRect(0, 0, W, H); items.filter(x => x.type === 'ink').forEach(stroke); };
  const corner = x => { const c = Math.cos(x.rot), s = Math.sin(x.rot), a = x.w / 2, b = x.w * x.img.height / x.img.width / 2; return [x.x + a * c - b * s, x.y + a * s + b * c]; };
  function paint(final) { // order: picture, added pictures, drawing, text bars
    cx.drawImage(base, 0, 0);
    for (const x of items) if (x.type === 'img') { const ht = x.w * x.img.height / x.img.width; cx.save(); cx.translate(x.x, x.y); cx.rotate(x.rot); cx.imageSmoothingQuality = 'high'; cx.drawImage(x.img, -x.w / 2, -ht / 2, x.w, ht); cx.restore(); }
    cx.drawImage(ink, 0, 0);
    for (const x of items) if (x.type === 'bar' && x.id !== typing) { const b = rect(x), l = lines(x), p = bar.px(x), ht = b.h; cx.fillStyle = back(x); if (x.fit && cx.roundRect) { cx.beginPath(); cx.roundRect(b.l, b.t, b.w, b.h, p * .35); cx.fill(); } else cx.fillRect(b.l, b.t, b.w, b.h); cx.fillStyle = x.color; cx.textAlign = 'center'; const m = cx.measureText('x'), up = m.fontBoundingBoxAscent, dn = m.fontBoundingBoxDescent; l.forEach((t, i) => cx.fillText(t, x.x, x.y - ht / 2 + (i * 1.25 + .25 + .625) * p + (up - dn) / 2)); }
    const x = !final && mode === 'move' && sel !== typing && get(sel); if (!x) return; const r = 1 / scale; cx.save(); cx.strokeStyle = '#fff'; cx.lineWidth = 2.5 * r; cx.setLineDash([9 * r, 6 * r]); cx.shadowColor = 'rgba(0,0,0,.7)'; cx.shadowBlur = 4;
    if (x.type === 'bar') { const b = rect(x); cx.strokeRect(b.l + 2 * r, b.t, b.w - 4 * r, b.h); } else { const ht = x.w * x.img.height / x.img.width; cx.translate(x.x, x.y); cx.rotate(x.rot); cx.strokeRect(-x.w / 2, -ht / 2, x.w, ht); cx.setLineDash([]); cx.beginPath(); cx.arc(x.w / 2, ht / 2, 13 * r, 0, 7); cx.fillStyle = '#7a3cff'; cx.fill(); cx.lineWidth = 3 * r; cx.stroke(); } cx.restore();
  }
  let raf; const draw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => paint()); };

  // ---------- typing in a bar ----------
  const box = h('textarea', { class: 'edtype', hidden: true, maxlength: 200, rows: 1, 'aria-label': 'Text on the picture', spellcheck: 'true' });
  const place = () => { const x = get(typing); if (!x) return; const p = bar.px(x), b = rect(x), w = x.fit ? Math.min(W, b.w + 4) : W, side = x.fit ? Math.min(p * .45, bar.pad) : bar.pad; box.style.cssText = `width:${w}px;border-radius:${x.fit ? p * .35 : 0}px;left:${(x.fit ? Math.max(0, Math.min(W - w, x.x - w / 2)) : 0) * scale}px;transform:scale(${scale});font-family:${FACES[x.font][2]};font-weight:${FACES[x.font][1]};color:${x.color};font-size:${p}px;padding:${p * .25}px ${side}px;background:${back(x)};height:0`; const ht = box.scrollHeight; box.style.height = ht + 'px'; box.style.top = Math.max(0, Math.min(H - ht, x.y - ht / 2)) * scale + 'px'; };
  function type(x) { sel = typing = x.id; box.value = x.text; box.hidden = false; place(); box.focus({ preventScroll: true }); box.setSelectionRange(box.value.length, box.value.length); bars(); draw(); }
  function stopTyping() { if (typing === null) return; const x = get(typing); typing = null; box.hidden = true; if (x && !x.text.trim()) { items = items.filter(y => y !== x); sel = null; } keep(); bars(); draw(); }
  const keep = () => { const x = get(sel); if (x && x.type === 'bar' && x.fit) { x.x = Math.max(0, Math.min(W, x.x)); x.y = Math.max(0, Math.min(H, x.y)); } else if (x && x.type === 'bar') { const half = Math.min(H / 2, barH(x) / 2); x.y = Math.max(half, Math.min(H - half, x.y)); } };
  box.oninput = () => { const x = get(typing); if (x) { x.text = box.value; place(); } }; box.onblur = () => setTimeout(() => { if (document.activeElement !== box && !onTools && !tools.contains(document.activeElement)) stopTyping(); }, 0);
  box.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); stopTyping(); cv.focus(); } };

  // ---------- moving, resizing, drawing ----------
  const hit = ([px, py]) => { const all = [...items].reverse(), b = all.find(x => { if (x.type !== 'bar') return; const r = rect(x); return Math.abs(py - x.y) <= Math.max(r.h / 2, 22 / scale) && Math.abs(px - (r.l + r.w / 2)) <= Math.max(r.w / 2, 22 / scale); }); if (b) return b; return all.find(x => { if (x.type !== 'img') return; const c = Math.cos(-x.rot), s = Math.sin(-x.rot), dx = px - x.x, dy = py - x.y; return Math.abs(dx * c - dy * s) <= x.w / 2 && Math.abs(dx * s + dy * c) <= x.w * x.img.height / x.img.width / 2; }); };
  const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; }, fingers = new Map(); let act = null;
  const gap = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, a: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };
  cv.onpointerdown = e => {
    if (e.button) return; e.preventDefault(); stopTyping(); cv.focus({ preventScroll: true }); cv.setPointerCapture(e.pointerId); const p = at(e); fingers.set(e.pointerId, p);
    if (mode === 'draw') { if (fingers.size > 1) return; snap(); const s = { id: ++id, type: 'ink', pts: [p], color, size: size * U * (erase ? 2.2 : 1), erase }; items.push(s); act = { s }; stroke(s); return draw(); }
    if (fingers.size === 2) { const x = get(sel); if (x && x.type === 'img') { if (!act || !act.saved) snap(); act = { pinch: gap(), x, w: x.w, rot: x.rot, saved: true }; } return; }
    const cur = get(sel); if (cur && cur.type === 'img') { const c = corner(cur); if (Math.hypot(p[0] - c[0], p[1] - c[1]) < 26 / scale) { act = { x: cur, turn: { d: Math.hypot(p[0] - cur.x, p[1] - cur.y) || 1, a: Math.atan2(p[1] - cur.y, p[0] - cur.x) }, w: cur.w, rot: cur.rot }; return; } }
    const x = hit(p), was = sel; sel = x ? x.id : null; act = x ? { x, from: p, ox: x.x, oy: x.y, was } : crop ? { pan: p, x0: cut.x, y0: cut.y } : null; bars(); draw();
  };
  cv.onpointermove = e => {
    if (!fingers.has(e.pointerId)) { if (mode === 'move') cv.style.cursor = crop || hit(at(e)) ? 'move' : 'default'; return; } const p = at(e); fingers.set(e.pointerId, p); if (!act) return;
    if (act.s) { const l = act.s.pts[act.s.pts.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 2) return; act.s.pts.push(p); if (act.s.erase || act.s.pts.length < 4) reink(); else stroke({ ...act.s, pts: act.s.pts.slice(-4) }); return draw(); }
    if (act.pan) { if (!act.saved) { if (Math.hypot(p[0] - act.pan[0], p[1] - act.pan[1]) * scale < 4) return; snap(); act.saved = true; } cut.x = act.x0 + p[0] - act.pan[0]; cut.y = act.y0 + p[1] - act.pan[1]; recut(); return draw(); }
    const x = act.x, begin = () => { if (!act.saved) { snap(); act.saved = true; } }, size2 = (d0, d) => Math.max(60 * U, Math.min(W * 3, act.w * d / d0));
    if (act.pinch) { if (fingers.size < 2) return; const g = gap(); x.w = size2(act.pinch.d, g.d); x.rot = act.rot + g.a - act.pinch.a; return draw(); }
    if (act.turn) { begin(); x.w = size2(act.turn.d, Math.hypot(p[0] - x.x, p[1] - x.y)); let r = act.rot + Math.atan2(p[1] - x.y, p[0] - x.x) - act.turn.a; const q = Math.round(r / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(r - q) < .07) r = q; x.rot = r; return draw(); }
    const dx = p[0] - act.from[0], dy = p[1] - act.from[1]; if (!act.saved && Math.hypot(dx, dy) * scale < 5) return; begin(); if (x.type === 'img') { x.x = Math.max(0, Math.min(W, act.ox + dx)); x.y = Math.max(0, Math.min(H, act.oy + dy)); } else {
      if (!x.fit && Math.abs(dx) * scale > 14) { x.fit = true; const w = rect(x).w; act.ox = Math.max(act.from[0] - w * .4, Math.min(act.from[0] + w * .4, W / 2)); bars(); }
      x.y = act.oy + dy; if (x.fit) { x.x = act.ox + dx; if (Math.abs(x.x - W / 2) * scale < 7) x.x = W / 2; } keep();
    } draw();
  };
  cv.onpointerup = cv.onpointercancel = e => { fingers.delete(e.pointerId); const a = act; if (fingers.size) return; act = null; if (!a) return; if (a.s) { reink(); bars(); return draw(); } if (e.type === 'pointerup' && a.x && a.from && !a.saved && a.x.type === 'bar') { snap(); type(a.x); } bars(); };
  const remove = () => { if (!get(sel)) return; snap(); items = items.filter(x => x.id !== sel); typing = null; box.hidden = true; sel = null; bars(); draw(); };
  const undo = () => { stopTyping(); if (!past.length) return; const was = past.pop(); items = was.items; Object.assign(cut, was.cut); if (crop) recut(); sel = null; reink(); bars(); draw(); };
  cv.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); } const x = get(sel), n = 12 * U * 2, m = { ArrowUp: [0, -n], ArrowDown: [0, n], ArrowLeft: [-n, 0], ArrowRight: [n, 0] }[e.key]; if (!x) return; if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); } else if (m) { e.preventDefault(); snap(); if (x.type === 'bar' && m[0]) x.fit = true; if (x.type === 'img' || x.fit) x.x += m[0]; x.y += m[1]; keep(); draw(); } else if (e.key === 'Enter' && x.type === 'bar') { e.preventDefault(); snap(); type(x); } };

  // ---------- toolbar ----------
  const addText = () => { setMode('move'); snap(); const n = items.filter(x => x.type === 'bar').length, x = { id: ++id, type: 'bar', text: '', x: W / 2, fit: false, y: H * Math.min(.85, .5 + n * .1), size: 1.25, solid: false, font: tfont, color: tcolor }; items.push(x); type(x); };
  const addPic = () => pick('image/*', async f => { try { let img = await load(f); const k = Math.min(1, 1400 / Math.max(img.width, img.height)); if (k < 1) { const c = h('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) }); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); img = c; } setMode('move'); snap(); const x = { id: ++id, type: 'img', img, x: W / 2, y: H / 2, w: Math.min(W * .5, H * .4 * img.width / img.height), rot: 0 }; items.push(x); sel = x.id; bars(); draw(); } catch (e) { oops(e); } });
  const setMode = m => { stopTyping(); mode = m; if (m === 'draw') sel = null; cv.style.cursor = m === 'draw' ? 'crosshair' : 'default'; bars(); draw(); };
  const tool = (ic, l, fn) => h('button', { type: 'button', class: 'edt', onclick: fn }, icon(ic, 23), h('span', {}, l)), T = { text: tool('text', 'Text', addText), draw: tool('pen', 'Draw', () => setMode(mode === 'draw' ? 'move' : 'draw')), pic: tool('image', 'Picture', addPic), undo: tool('undo', 'Undo', undo) };
  const range = (label, min, max, step, value, fn, first) => h('label', { class: 'edr' }, label, h('input', { type: 'range', min, max, step, value, onpointerdown: first, oninput: e => fn(+e.target.value) }));
  const opts = h('div', { class: 'edopts' }), tools = h('div', { class: 'edtools' }, opts, h('div', { class: 'edrow' }, Object.values(T)));
  tools.onpointerdown = () => { onTools = true; addEventListener('pointerup', () => setTimeout(() => { onTools = false; }, 50), { once: true }); }; tools.onmousedown = e => { if (typing !== null && e.target.closest('button')) e.preventDefault(); }; // keeps the keyboard open while styling text
  const inks = (cur, set) => { const all = [...INKS.map(([c, n]) => h('button', { type: 'button', class: 'edink', style: `background:${c}`, 'aria-label': n, title: n, 'aria-pressed': String(c === cur), onclick: e => { set(c); all.forEach(b => b.setAttribute && b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }))]; return h('div', { class: 'edinks' }, all, h('input', { type: 'color', value: cur, 'aria-label': 'Any color', title: 'Any color', oninput: e => { set(e.target.value); all.forEach(b => b.setAttribute('aria-pressed', 'false')); } })); };
  function bars() {
    T.draw.setAttribute('aria-pressed', String(mode === 'draw')); T.undo.disabled = !past.length; const x = get(sel);
    if (mode === 'draw') opts.replaceChildren(inks(color, c => { color = c; if (erase) { erase = false; bars(); } }), h('button', { type: 'button', class: 'edpill', 'aria-pressed': String(erase), onclick: () => { erase = !erase; bars(); } }, icon('eraser', 19), 'Eraser'), range('Size', 5, 70, 1, size, v => { size = v; }));
    else if (x) { let saved = false; const once = () => { if (!saved) { snap(); saved = true; T.undo.disabled = false; } }, bin = h('button', { type: 'button', class: 'edpill', onclick: remove }, icon('trash', 19), 'Remove');
      opts.replaceChildren(...(x.type === 'bar' ? [h('div', { class: 'edfonts', role: 'group', 'aria-label': 'Font', onwheel: e => { if (!e.deltaX) { e.currentTarget.scrollLeft += e.deltaY; e.preventDefault(); } } }, Object.entries(FACES).map(([k, f]) => h('button', { type: 'button', class: 'edpill', style: `font-family:${f[2].replace(/"/g, "'")};font-weight:${f[1]}`, 'aria-pressed': String(x.font === k), onclick: e => { once(); x.font = tfont = k; keep(); place(); draw(); ready(k).then(() => { place(); draw(); }); [...e.currentTarget.parentNode.children].forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, f[0]))), inks(x.color, c => { once(); x.color = tcolor = c; place(); draw(); }), range('Size', .6, 2.2, .05, x.size, v => { once(); x.size = v; keep(); place(); draw(); }), h('div', { class: 'edinks' }, h('button', { type: 'button', class: 'edpill', 'aria-pressed': String(x.solid), onclick: () => { once(); x.solid = !x.solid; place(); draw(); bars(); if (typing) box.focus(); } }, 'Solid bar'), h('button', { type: 'button', class: 'edpill', 'aria-pressed': String(!x.fit), onclick: () => { once(); x.fit = !x.fit; x.x = W / 2; keep(); place(); draw(); bars(); if (typing) box.focus({ preventScroll: true }); } }, 'Full width'), bin)] : [range('Size', .08, 2, .01, x.w / W, v => { once(); x.w = v * W; draw(); }), h('div', { class: 'edinks' }, h('button', { type: 'button', class: 'edpill', onclick: () => { snap(); x.rot += Math.PI / 12; bars(); draw(); } }, icon('undo', 19), 'Turn'), bin)])); const f = opts.querySelector('.edfonts [aria-pressed=true]'); if (f) f.parentNode.scrollLeft = f.offsetLeft - f.parentNode.offsetLeft - (f.parentNode.clientWidth - f.offsetWidth) / 2; }
    else if (crop) opts.replaceChildren(h('p', {}, 'Drag the picture to place it.'), range('Zoom', 1, 4, .01, cut.z, v => { cut.x *= v / cut.z; cut.y *= v / cut.z; cut.z = v; recut(); draw(); }, snap));
    else opts.replaceChildren(h('p', {}, items.some(i => i.type !== 'ink') ? 'Tap something to change it, or drag it anywhere.' : 'Add text, draw, or put another picture on top.'));
  }

  // ---------- window ----------
  return new Promise(ok => {
    let result = null; const wrap = h('div', { class: 'edpic' }, cv, box), space = h('div', { class: 'edspace' }, wrap);
    const save = btn(label, async () => { stopTyping(); save.disabled = true; await Promise.all([...new Set(items.filter(x => x.type === 'bar').map(x => x.font))].map(ready)); paint(true); result = await toJpeg(cv); if (!result) { save.disabled = false; draw(); return toast('That did not work. Try again.'); } d.close(); }), leave = async () => { stopTyping(); if (!past.length || await ask('Leave the editor?', 'Your changes to this picture will be lost.', 'Leave')) d.close(); };
    const d = h('dialog', { class: 'editor', 'aria-label': 'Edit picture' }, h('header', {}, iconBtn('close', 'Leave the editor', leave), h('h2', {}, 'Edit picture'), save), space, tools);
    const size1 = () => { const w = space.clientWidth, ht = space.clientHeight; if (!w || !ht) return; scale = Math.min(w / W, ht / H); wrap.style.width = W * scale + 'px'; wrap.style.height = H * scale + 'px'; place(); draw(); }, ro = new ResizeObserver(size1);
    d.addEventListener('cancel', e => { e.preventDefault(); leave(); }); d.addEventListener('close', () => { ro.disconnect(); cancelAnimationFrame(raf); const t = document.querySelector('#toast'); if (d.contains(t)) document.body.append(t); d.remove(); ok(result); });
    document.body.append(d); d.showModal(); ro.observe(space); bars(); size1(); cv.focus({ preventScroll: true });
  });
}
