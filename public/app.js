/* Wyre front end (vanilla JS) */
const S = { me: null, token: localStorage.getItem('wyre_token'), tab: 'fyp', muted: true, sec: 'site', viewUser: null, timer: null };
const IC = {
  fyp: '<path d="M6 4l13 8-13 8z"/>', account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>', chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  notifs: '<path d="M6 17v-6a6 6 0 0112 0v6l2 2H4z"/><path d="M10 21h4"/>', settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  staff: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>', heart: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 018-2 4.5 4.5 0 018 2c0 6-8 11-8 11z"/>', down: '<path d="M12 4v15M6 13l6 6 6-6"/>',
  comment: '<path d="M4 5h16v11H9l-5 4z"/>', share: '<path d="M4 13v7h16v-7M12 3v13M7 8l5-5 5 5"/>', plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/>',
  cam: '<rect x="3" y="6" width="18" height="13" rx="3"/><circle cx="12" cy="12.5" r="3.5"/>', trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>', pin: '<path d="M12 3v9M8 12h8M12 12v9"/>', vol: '<path d="M4 9v6h4l5 4V5L8 9z"/>', mute: '<path d="M4 9v6h4l5 4V5L8 9zM17 9l4 6M21 9l-4 6"/>'
};
const $ = (s, r = document) => r.querySelector(s);
function h(t, a, ...c) {
  const e = document.createElement(t);
  for (const [k, v] of Object.entries(a || {})) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v); }
  c.flat(9).forEach(x => x != null && x !== false && e.append(x.nodeType ? x : document.createTextNode(x))); return e;
}
const ic = (n, s = 22) => h('span', { class: 'ic', html: `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IC[n]}</svg>` });
async function api(p, o = {}) {
  const x = { method: o.method || 'GET', headers: {} }; if (S.token) x.headers.Authorization = 'Bearer ' + S.token;
  if (o.body instanceof FormData) x.body = o.body; else if (o.body) { x.headers['Content-Type'] = 'application/json'; x.body = JSON.stringify(o.body); }
  const r = await fetch('/api' + p, x), j = await r.json().catch(() => ({}));
  if (!r.ok) { if (j.blocked && S.me) { S.me.restr = [{ kind: 'blocked', until: j.blocked.until }]; render(); } throw Object.assign(new Error(j.error || 'Something went wrong'), { status: r.status }); } return j;
}
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2600); };
const fail = e => toast(e.message || 'Something went wrong');
const ago = d => { const s = (Date.now() - new Date(d)) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'; };
const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : n;
const media = id => '/api/media/' + id;
const setTheme = t => { document.documentElement.dataset.theme = t; localStorage.setItem('wyre_theme', t); };
const avatar = (u, s = 40) => u.pfp ? h('img', { class: 'av', src: media(u.pfp), width: s, height: s, style: `width:${s}px;height:${s}px` }) : h('div', { class: 'av', style: `width:${s}px;height:${s}px;font-size:${s * .42}px` }, ([...(u.display || u.username || '?')][0] || '?').toUpperCase());
const badges = u => [u.is_staff && h('span', { class: 'badge', style: 'background:#6d28d9' }, 'Staff'), u.badge && h('span', { class: 'badge', style: `background:${u.badge_color}` }, u.badge)];
const dur = f => new Promise(r => { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => r(v.duration); v.onerror = () => r(0); v.src = URL.createObjectURL(f); });
function need() { if (S.me) return true; authModal(); return false; }
function modal(title, body, wide) { const ov = h('div', { class: 'ov', onmousedown: e => { if (e.target === ov) ov.remove(); } }, h('div', { class: 'modal' + (wide ? ' wide' : '') }, h('div', { class: 'row' }, h('h3', {}, title), h('span', { class: 'sp' }), h('button', { class: 'btn alt sm', onclick: () => ov.remove() }, 'Close')), body)); document.body.append(ov); ov.close = () => ov.remove(); return ov; }
const field = (label, input) => [h('label', { class: 'l' }, label), input];
const tgl = (on, fn) => { const b = h('button', { class: 'sw' + (on ? ' on' : ''), onclick: async () => { try { await fn(!b.classList.contains('on')); b.classList.toggle('on'); } catch (e) { fail(e); } } }); return b; };

/* ---------- boot ---------- */
async function boot() {
  setTheme(localStorage.getItem('wyre_theme') || 'dark');
  if (S.token) { try { S.me = await api('/me'); setTheme(S.me.theme); } catch (e) { S.token = null; localStorage.removeItem('wyre_token'); } }
  render();
  const m = location.pathname.match(/^\/(v|u)\/(.+)$/);
  if (m) { history.replaceState(null, '', '/'); try { if (m[1] === 'v') { const v = await api('/videos/' + m[2]); if (v) openViewer([v], 0); } else showProfile(decodeURIComponent(m[2])); } catch (e) { fail(e); } }
}
function setToken(t) { S.token = t; localStorage.setItem('wyre_token', t); return boot(); }
function logout() { S.token = null; S.me = null; localStorage.removeItem('wyre_token'); S.tab = 'fyp'; render(); }
const TABS = () => [['fyp', 'FYP'], ['account', 'Account'], ['chat', 'Chat'], ['notifs', 'Notifications'], ['settings', 'Settings'], ...(S.me && (S.me.is_staff || S.me.is_admin) ? [['staff', 'Staff']] : [])];
function go(t) { S.tab = t; if (t === 'account') S.viewUser = null; render(); }
function render() {
  clearInterval(S.timer); document.querySelectorAll('.drawer').forEach(x => x.remove());
  const app = $('#app'); app.innerHTML = '';
  const main = h('div', { class: 'main' });
  const side = h('div', { class: 'side' }, h('div', { class: 'brand' }, h('img', { src: '/logo.svg', alt: '' }), 'Wyre'),
    TABS().map(([k, l]) => h('button', { class: 'tab' + (S.tab === k ? ' on' : ''), onclick: () => go(k) }, ic(k), h('span', { class: 'lb' }, l), k === 'notifs' && S.me && S.me.unread ? h('span', { class: 'dot' }, S.me.unread) : null)),
    h('div', { class: 'grow' }), S.me ? h('button', { class: 'tab', onclick: logout }, h('span', { class: 'lb' }, 'Sign out')) : h('button', { class: 'btn', onclick: () => authModal() }, 'Sign in'));
  app.append(side, main);
  if (S.me && S.me.restr.find(r => r.kind === 'blocked')) { const b = S.me.restr.find(r => r.kind === 'blocked'); main.append(h('div', { class: 'page' }, h('div', { class: 'box' }, h('h2', {}, 'Your account is blocked'), h('p', {}, b.until ? 'Access returns on ' + new Date(b.until).toLocaleString() + '.' : 'Access stays off until a staff member unblocks it.'), b.reason ? h('p', {}, 'Reason: ' + b.reason) : null, h('button', { class: 'btn alt', onclick: logout }, 'Sign out')))); return; }
  ({ fyp: viewFyp, account: viewAccount, chat: viewChat, notifs: viewNotifs, settings: viewSettings, staff: viewStaff }[S.tab])(main);
}

/* ---------- auth ---------- */
function authModal(signup) {
  const box = h('div'); const ov = modal(signup ? 'Create your Wyre account' : 'Sign in to Wyre', box); signup ? wizard(box, ov) : login(box, ov);
}
function login(box, ov) {
  const u = h('input', { type: 'text', placeholder: 'Username', autocomplete: 'username' }), p = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password' }), err = h('div', { class: 'err' });
  const go = h('button', { class: 'btn', onclick: async () => { try { const r = await api('/login', { method: 'POST', body: { username: u.value, password: p.value } }); if (r.need2fa) return twofa(box, ov, r.tmp); ov.close(); await setToken(r.token); } catch (e) { err.textContent = e.message; } } }, 'Sign in');
  box.append(field('Username', u), field('Password', p), err, h('div', { class: 'row' }, go, h('span', { class: 'sp' }), h('button', { class: 'btn alt', onclick: () => { ov.close(); authModal(true); } }, 'Create account')));
}
function twofa(box, ov, tmp) {
  box.innerHTML = ''; const c = h('input', { type: 'text', placeholder: '6-digit code', inputmode: 'numeric' }), err = h('div', { class: 'err' });
  box.append(h('p', {}, 'We emailed you a login code.'), c, err, h('button', { class: 'btn', onclick: async () => { try { const r = await api('/login/2fa', { method: 'POST', body: { tmp, code: c.value } }); ov.close(); await setToken(r.token); } catch (e) { err.textContent = e.message; } } }, 'Verify'));
}
async function wizard(box, ov) {
  const W = { username: '', display: '', password: '', subjects: [], theme: localStorage.getItem('wyre_theme') || 'dark' }, subj = await api('/subjects');
  const step1 = () => {
    box.innerHTML = ''; const u = h('input', { type: 'text', value: W.username, maxlength: 21, placeholder: '3-21 characters: letters, numbers, - _ . ( )' }), d = h('input', { type: 'text', value: W.display, placeholder: 'Display name (1-24 characters)' }), p = h('input', { type: 'password', placeholder: 'At least 8 characters' }), p2 = h('input', { type: 'password' }), err = h('div', { class: 'err' });
    box.append(h('p', {}, 'Step 1 of 3: your details'), field('Username', u), field('Display name', d), field('Password', p), field('Confirm password', p2), err, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => {
      W.username = u.value; W.display = d.value; W.password = p.value; const dl = [...d.value].length;
      if (dl < 1 || dl > 24) return err.textContent = 'Display name must be 1-24 characters'; if (p.value.length < 8) return err.textContent = 'Password must be at least 8 characters'; if (p.value !== p2.value) return err.textContent = 'Passwords do not match';
      const r = await api('/username/' + encodeURIComponent(W.username)); if (!r.ok) return err.textContent = r.why; step2();
    } }, 'Next'), h('span', { class: 'sp' }), h('button', { class: 'btn alt', onclick: () => { ov.close(); authModal(); } }, 'I have an account')));
  };
  const step2 = () => {
    box.innerHTML = ''; const nx = h('button', { class: 'btn', onclick: step3 }, 'Next'), cnt = h('span', {}); const upd = () => { cnt.textContent = W.subjects.length + ' of 6 selected'; nx.disabled = W.subjects.length !== 6; nx.style.opacity = nx.disabled ? .5 : 1; };
    const chips = subj.map(s => { const c = h('div', { class: 'chip' + (W.subjects.includes(s) ? ' on' : ''), onclick: () => { const i = W.subjects.indexOf(s); if (i >= 0) W.subjects.splice(i, 1); else if (W.subjects.length < 6) W.subjects.push(s); c.classList.toggle('on', W.subjects.includes(s)); upd(); } }, s); return c; });
    box.append(h('p', {}, 'Step 2 of 3: pick 6 subjects you like'), h('div', { class: 'chips' }, chips), h('div', { class: 'row' }, h('button', { class: 'btn alt', onclick: step1 }, 'Back'), h('span', { class: 'sp' }), cnt, nx)); upd();
  };
  const step3 = () => {
    box.innerHTML = ''; const err = h('div', { class: 'err' }); const pick = t => { W.theme = t; setTheme(t); step3(); };
    box.append(h('p', {}, 'Step 3 of 3: choose your look. You can change it later in Settings.'), h('div', { class: 'row' }, h('button', { class: 'btn' + (W.theme === 'dark' ? '' : ' alt'), onclick: () => pick('dark') }, 'Dark mode'), h('button', { class: 'btn' + (W.theme === 'light' ? '' : ' alt'), onclick: () => pick('light') }, 'Light mode')), err,
      h('div', { class: 'row', style: 'margin-top:16px' }, h('button', { class: 'btn alt', onclick: step2 }, 'Back'), h('span', { class: 'sp' }), h('button', { class: 'btn', onclick: async () => { try { const r = await api('/signup', { method: 'POST', body: W }); ov.close(); await setToken(r.token); } catch (e) { err.textContent = e.message; } } }, 'Create account')));
  };
  step1();
}

/* ---------- video cards ---------- */
const io = new IntersectionObserver(es => es.forEach(e => { const v = e.target; if (e.isIntersecting && e.intersectionRatio > .7) { v.muted = S.muted; v.play().catch(() => { }); } else { if (!v.paused) v.pause(); report(v); } }), { threshold: [0, .7] });
function report(v) { if (!S.me || !v.duration) return; const pct = Math.min(1, (v._max || 0) / v.duration); if (pct > (v._sent || 0)) { v._sent = pct; api('/videos/' + v.dataset.id + '/view', { method: 'POST', body: { pct } }).catch(() => { }); } }
function card(d, onGone) {
  const vid = h('video', { src: media(d.media), loop: true, playsinline: true, preload: 'metadata', 'data-id': d.id }); vid.muted = S.muted;
  vid.addEventListener('click', () => vid.paused ? vid.play() : vid.pause()); vid.addEventListener('timeupdate', () => { vid._max = Math.max(vid._max || 0, vid.currentTime); });
  const el = h('div', { class: 'vcard' }, vid); io.observe(vid);
  const mbtn = h('button', { class: 'rb', style: 'position:absolute;top:56px;left:10px;width:38px;height:38px', onclick: () => { S.muted = !S.muted; document.querySelectorAll('video').forEach(v => v.muted = S.muted); mbtn.replaceChildren(ic(S.muted ? 'mute' : 'vol', 18)); } }, ic(S.muted ? 'mute' : 'vol', 18));
  const likeN = h('div', { class: 'rn' }, fmt(d.likes)), disN = h('div', { class: 'rn' }, fmt(d.dislikes));
  const lb = h('button', { class: 'rb' + (d.mine === 1 ? ' on' : ''), onclick: () => react(1) }, ic('heart')), db = h('button', { class: 'rb' + (d.mine === -1 ? ' on' : ''), onclick: () => react(-1) }, ic('down'));
  async function react(val) { if (!need()) return; try { const r = await api('/videos/' + d.id + '/react', { method: 'POST', body: { val } }); likeN.textContent = fmt(r.likes); disN.textContent = fmt(r.dislikes); lb.classList.toggle('on', r.mine === 1); db.classList.toggle('on', r.mine === -1); } catch (e) { fail(e); } }
  const fol = h('button', { class: 'btn sm', style: 'margin-top:-14px', onclick: async () => { if (!need()) return; try { const r = await api('/users/' + d.uid + '/follow', { method: 'POST' }); fol.textContent = r.following ? 'Following' : 'Follow'; } catch (e) { fail(e); } } }, d.following ? 'Following' : 'Follow');
  const cN = h('div', { class: 'rn' }, fmt(d.ccount));
  const mine = S.me && S.me.id === d.uid;
  el.append(mbtn, h('div', { class: 'rail' }, h('div', { style: 'cursor:pointer', onclick: () => showProfile(d.username) }, avatar(d, 46)), !mine ? fol : null, lb, likeN, db, disN,
    h('button', { class: 'rb', onclick: () => openComments(d, cN) }, ic('comment')), cN, h('button', { class: 'rb', onclick: () => shareModal(d) }, ic('share')),
    S.me && (mine || S.me.is_staff || S.me.is_admin) ? h('button', { class: 'rb', onclick: async () => { if (!confirm('Delete this video?')) return; try { await api('/videos/' + d.id, { method: 'DELETE' }); el.closest('.slot') ? el.closest('.slot').remove() : el.remove(); onGone && onGone(); } catch (e) { fail(e); } } }, ic('trash')) : null),
    h('div', { class: 'vmeta' }, h('b', { onclick: () => showProfile(d.username) }, '@' + d.username), badges(d), h('div', {}, d.title), d.descr ? h('div', { style: 'font-size:13px;opacity:.85' }, d.descr) : null,
      h('div', {}, d.tags.map(t => h('span', { class: 'tagl', onclick: () => { S.tab = 'fyp'; S.q = '#' + t; document.querySelectorAll('.ov').forEach(o => o.remove()); render(); } }, '#' + t)))));
  if (d.flagged) { const v = h('div', { class: 'veil' }, h('b', {}, 'Hidden by Safety Mode'), h('div', {}, 'This video may contain inappropriate content.'), h('button', { class: 'btn', onclick: () => v.remove() }, 'Show anyway')); el.append(v); }
  return el;
}
function openComments(d, counter) {
  document.querySelectorAll('.drawer').forEach(x => x.remove());
  const list = h('div', { class: 'bd' }), mine = S.me && S.me.id === d.uid;
  const inp = h('input', { type: 'text', placeholder: d.comments_on ? 'Add a comment' : 'Comments are off', disabled: !d.comments_on, maxlength: 500 });
  const dr = h('div', { class: 'drawer' }, h('div', { class: 'hd' }, h('span', {}, 'Comments'), h('button', { class: 'btn alt sm', onclick: () => dr.remove() }, 'Close')), list, h('div', { class: 'ft' }, inp, h('button', { class: 'btn', disabled: !d.comments_on, onclick: async () => { if (!need()) return; try { await api('/videos/' + d.id + '/comments', { method: 'POST', body: { body: inp.value } }); inp.value = ''; load(); counter.textContent = +counter.textContent.replace(/\D/g, '') + 1; } catch (e) { fail(e); } } }, 'Post')));
  async function load() {
    const rows = await api('/videos/' + d.id + '/comments'); list.innerHTML = ''; if (!rows.length) list.append(h('div', { class: 'empty' }, d.comments_on ? 'No comments yet' : 'Comments are turned off'));
    rows.forEach(c => { const body = h('div', {}, c.body); if (c.flagged) { body.textContent = 'Hidden by Safety Mode. '; body.append(h('a', { href: '#', onclick: e => { e.preventDefault(); body.textContent = c.body; } }, 'Show')); }
      const lk = h('span', {}, `Like (${c.likes})`); lk.onclick = async () => { if (!need()) return; try { await api('/comments/' + c.id + '/like', { method: 'POST' }); load(); } catch (e) { fail(e); } };
      list.append(h('div', { class: 'cm' }, h('div', { style: 'cursor:pointer', onclick: () => { dr.remove(); showProfile(c.username); } }, avatar(c, 34)), h('div', { style: 'flex:1' }, h('small', {}, c.display + ' ', badges(c), ' ' + ago(c.created), c.pinned ? ' - Pinned' : ''), body,
        h('div', { class: 'acts' }, lk, mine ? h('span', {}, c.pinned ? 'Unpin' : 'Pin') : null, S.me && (S.me.id === c.uid || mine || S.me.is_staff || S.me.is_admin) ? h('span', {}, 'Delete') : null)))); const acts = list.lastChild.querySelectorAll('.acts span');
      acts.forEach(s => { if (s.textContent === 'Pin' || s.textContent === 'Unpin') s.onclick = async () => { try { await api('/comments/' + c.id + '/pin', { method: 'POST' }); load(); } catch (e) { fail(e); } }; if (s.textContent === 'Delete') s.onclick = async () => { try { await api('/comments/' + c.id, { method: 'DELETE' }); load(); } catch (e) { fail(e); } }; });
    });
  }
  $('.main').append(dr); load();
}
function shareModal(d) {
  const link = location.origin + '/v/' + d.id, box = h('div');
  box.append(h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { navigator.clipboard.writeText(link).then(() => toast('Link copied')); } }, 'Copy link'), navigator.share ? h('button', { class: 'btn alt', onclick: () => navigator.share({ title: d.title, url: link }).catch(() => { }) }, 'Share to apps') : null));
  const fr = h('div'); box.append(h('label', { class: 'l' }, 'Share to Friends'), fr);
  if (S.me) api('/friends').then(list => { const sel = new Set(); fr.append(h('div', { class: 'chips' }, list.length ? list.map(f => h('div', { class: 'chip', onclick: e => { sel.has(f.id) ? sel.delete(f.id) : sel.add(f.id); e.currentTarget.classList.toggle('on'); } }, f.display)) : 'No friends yet. Friends are accounts that follow each other.'),
    list.length ? h('button', { class: 'btn', onclick: async () => { try { for (const id of sel) { const t = await api('/chats/dm', { method: 'POST', body: { user: id } }); await api('/chats/' + t.id + '/messages', { method: 'POST', body: { video: d.id } }); } toast('Sent'); ov.close(); } catch (e) { fail(e); } } }, 'Send') : null); }); else fr.append('Sign in to send videos to friends.');
  const ov = modal('Share', box);
}
function openViewer(list, i) {
  const feed = h('div', { class: 'feed', style: 'height:100%' }, list.map(d => h('div', { class: 'slot' }, card(d)))); const ov = h('div', { style: 'position:fixed;inset:0;z-index:40;background:var(--bg)' }, h('button', { class: 'btn alt', style: 'position:absolute;top:12px;left:12px;z-index:5', onclick: () => ov.remove() }, 'Back'), feed);
  document.body.append(ov); feed.scrollTop = feed.clientHeight * i;
}

/* ---------- FYP ---------- */
function viewFyp(main) {
  const feed = h('div', { class: 'feed' }); let ids = [], busy = false, done = false, since = 0; const q = S.q || ''; S.q = '';
  const inp = h('input', { type: 'text', placeholder: 'Search videos, #tags, accounts', value: q }), sel = h('select', {}, h('option', { value: 'v' }, 'Videos'), h('option', { value: 'a' }, 'Accounts'));
  const go = () => { if (sel.value === 'a') return searchAccounts(inp.value); S.q = inp.value; render(); };
  main.append(h('div', { class: 'topbar' }, h('div', { class: 'sb' }, ic('search', 16), inp, sel, h('button', { class: 'btn sm', onclick: go }, 'Search')), h('button', { class: 'btn', onclick: () => need() && uploadModal() }, ic('plus', 18), 'Upload')), feed);
  inp.addEventListener('keydown', e => e.key === 'Enter' && go());
  const obs = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && more()), { root: feed });
  async function more() {
    if (busy || done) return; busy = true;
    try { const rows = await api('/feed?q=' + encodeURIComponent(q) + '&exclude=' + ids.join(',') + '&since=' + since); if (q || !rows.length) done = true; rows.forEach(d => { ids.push(d.id); since = d.explore ? 0 : since + 1; feed.append(h('div', { class: 'slot' }, card(d))); });
      if (!feed.children.length) feed.append(h('div', { class: 'empty', style: 'margin:auto' }, q ? 'No videos found for that search.' : 'No videos for you yet. Be the first to upload.')); else obs.observe(feed.lastChild); } catch (e) { fail(e); } busy = false;
  }
  more();
}
async function searchAccounts(s) {
  const box = h('div'), ov = modal('Accounts', box); const rows = await api('/users/search?q=' + encodeURIComponent(s)); if (!rows.length) box.append(h('div', { class: 'empty' }, 'No accounts found'));
  rows.forEach(u => box.append(h('div', { class: 'ci', onclick: () => { ov.close(); showProfile(u.username); } }, avatar(u), h('div', {}, h('b', {}, u.display), badges(u), h('small', {}, '@' + u.username)))));
}
async function uploadModal() {
  const box = h('div'); let file = null, rec = null; const err = h('div', { class: 'err' });
  const prev = h('div', { class: 'vis', style: 'display:none' }), fi = h('input', { type: 'file', accept: 'video/*' });
  const title = h('input', { type: 'text', maxlength: 100, placeholder: 'Video name (required)' }), desc = h('textarea', { rows: 2, placeholder: 'Description (optional)' }), tags = h('input', { type: 'text', placeholder: 'Tags (optional), e.g. geometrydash funny' }), cnt = h('div', { class: 'l', style: 'margin:4px 0' });
  let com = true, fo = false; const show = async f => { file = f; prev.style.display = ''; prev.innerHTML = ''; prev.append(h('video', { src: URL.createObjectURL(f), controls: true })); file._dur = f._dur || await dur(f); };
  fi.onchange = () => fi.files[0] && show(fi.files[0]);
  const recBtn = h('button', { class: 'btn alt', onclick: async () => {
    if (rec) { rec.stop(); return; }
    try { const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 720, height: 1280, aspectRatio: 9 / 16 }, audio: true }); const mt = ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)); const chunks = []; rec = new MediaRecorder(st, { mimeType: mt }); const t0 = Date.now();
      prev.style.display = ''; prev.innerHTML = ''; const lv = h('video', { autoplay: true, muted: true, playsinline: true }); lv.srcObject = st; prev.append(lv); recBtn.textContent = 'Stop recording';
      rec.ondataavailable = e => chunks.push(e.data); rec.onstop = () => { st.getTracks().forEach(t => t.stop()); const f = new File(chunks, 'recording.' + (mt.includes('mp4') ? 'mp4' : 'webm'), { type: mt.split(';')[0] }); f._dur = (Date.now() - t0) / 1000; rec = null; recBtn.textContent = 'Record with camera'; show(f); }; rec.start(); setTimeout(() => rec && rec.state === 'recording' && rec.stop(), 559000);
    } catch (e) { toast('Camera or microphone is not available'); }
  } }, 'Record with camera');
  const top = h('div', { class: 'chips' }); api('/tags/top').then(r => { top.append(...r.map(t => h('span', { class: 'chip sm', onclick: () => { tags.value = (tags.value + ' ' + t.tag).trim(); tags.oninput(); } }, `#${t.tag} (${t.n})`))); });
  let tm; tags.oninput = () => { clearTimeout(tm); tm = setTimeout(async () => { const last = tags.value.trim().split(/[\s,]+/).pop(); if (!last) return cnt.textContent = ''; const r = await api('/tags/count?tag=' + encodeURIComponent(last)); cnt.textContent = `#${r.tag || last}: ${r.n} video${r.n === 1 ? '' : 's'} use this tag`; }, 300); };
  box.append(h('div', { class: 'row' }, fi, recBtn), prev, field('Name', title), field('Description', desc), field('Tags', tags), cnt, h('label', { class: 'l' }, 'Most used tags'), top,
    h('div', { class: 'tg' }, 'Allow comments', tgl(true, async v => com = v)), h('div', { class: 'tg' }, 'Only followers can view', tgl(false, async v => fo = v)), err,
    h('button', { class: 'btn', style: 'margin-top:12px', onclick: async e => {
      if (!file) return err.textContent = 'Choose or record a video'; if (!(file._dur >= 2 && file._dur <= 560)) return err.textContent = 'Videos must be 2 to 560 seconds long'; if (!title.value.trim()) return err.textContent = 'Add a name';
      const fd = new FormData(); fd.append('title', title.value); fd.append('descr', desc.value); fd.append('tags', tags.value); fd.append('comments_on', com); fd.append('followers_only', fo); fd.append('duration', file._dur); fd.append('file', file);
      e.target.disabled = true; e.target.textContent = 'Uploading...'; try { await api('/videos', { method: 'POST', body: fd }); ov.close(); toast('Video posted'); S.tab === 'fyp' ? render() : go('account'); } catch (x) { err.textContent = x.message; e.target.disabled = false; e.target.textContent = 'Post'; } } }, 'Post'));
  const ov = modal('Upload a video', box, true);
}

/* ---------- Account / profiles ---------- */
function showProfile(name) { S.tab = 'account'; S.viewUser = name; document.querySelectorAll('.ov').forEach(o => o.remove()); render(); }
async function viewAccount(main) {
  if (!S.viewUser && !S.me) { main.append(h('div', { class: 'page' }, h('div', { class: 'empty' }, 'Create an account to have a profile.', h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: () => authModal(true) }, 'Create account'))))); return; }
  const name = S.viewUser || S.me.username, own = S.me && name.toLowerCase() === S.me.username.toLowerCase(), pg = h('div', { class: 'page' }); main.append(pg);
  const sin = h('input', { type: 'text', placeholder: 'Search accounts', style: 'max-width:260px' }); sin.addEventListener('keydown', e => e.key === 'Enter' && searchAccounts(sin.value));
  let u; try { u = await api('/users/' + encodeURIComponent(name)); } catch (e) { pg.append(h('div', { class: 'empty' }, e.message)); return; }
  const stats = h('div', { class: 'stats' }, [['followers', 'Followers'], ['following', 'Following'], ['likes', 'Likes']].map(([k, l]) => h('div', {}, h('b', {}, fmt(u[k])), h('span', {}, l))));
  const fb = h('button', { class: 'btn' + (u.following ? ' alt' : ''), onclick: async () => { if (!need()) return; try { await api('/users/' + u.id + '/follow', { method: 'POST' }); showProfile(u.username); } catch (e) { fail(e); } } }, u.following ? 'Following' : u.follows_me ? 'Follow back' : 'Follow');
  const pic = avatar(u, 96); const head = u.has_story ? h('div', { class: 'ring', onclick: () => viewStory(u) }, pic) : pic;
  pg.append(h('div', { class: 'row', style: 'margin-bottom:14px' }, sin, h('button', { class: 'btn sm', onclick: () => searchAccounts(sin.value) }, 'Search')),
    h('div', { class: 'hero' }, h('div', { style: 'text-align:center' }, head, u.has_story ? h('div', { style: 'margin-top:6px' }, h('button', { class: 'btn sm alt', onclick: () => viewStory(u) }, 'View Story')) : null),
      h('div', { style: 'flex:1;min-width:200px' }, h('h2', { style: 'margin:0' }, u.display, badges(u)), h('div', { style: 'color:var(--mu)' }, '@' + u.username), stats, h('div', {}, u.bio),
        h('div', { class: 'row', style: 'margin-top:10px' }, own ? [h('button', { class: 'btn', onclick: () => editInfo() }, 'Edit Account Info'), h('button', { class: 'btn alt', onclick: () => { S.sec = 'account'; go('settings'); } }, 'Account Settings'), h('button', { class: 'btn alt', onclick: () => manageStory() }, 'My Story')] :
          [fb, u.friends ? h('button', { class: 'btn alt', onclick: async () => { try { const t = await api('/chats/dm', { method: 'POST', body: { user: u.id } }); S.openChat = t.id; go('chat'); } catch (e) { fail(e); } } }, 'Message') : null, S.me && (S.me.is_staff || S.me.is_admin) ? h('button', { class: 'btn alt', onclick: () => { S.staffQ = u.username; go('staff'); } }, 'Staff tools') : null]))));
  if (u.flagged) pg.append(h('div', { class: 'box' }, 'This account name or bio may be inappropriate (Safety Mode: Ask).'));
  if (u.videos_hidden) pg.append(h('div', { class: 'empty' }, 'This account limits who can see its videos.'));
  else if (!u.videos.length) pg.append(h('div', { class: 'empty' }, 'No videos yet'));
  else pg.append(h('div', { class: 'grid' }, u.videos.map((d, i) => h('div', { class: 'gi', onclick: () => openViewer(u.videos, i) }, h('video', { src: media(d.media) + '#t=0.1', preload: 'metadata', muted: true }), h('span', {}, d.title)))));
}
function editInfo() {
  const me = S.me, box = h('div'), err = h('div', { class: 'err' }); const f = h('input', { type: 'file', accept: 'image/*' }), d = h('input', { type: 'text', value: me.display }), u = h('input', { type: 'text', value: me.username }), b = h('textarea', { rows: 3, maxlength: 300 }, me.bio || '');
  box.append(field('Profile picture', f), field('Display name', d), field('Username (once every 2 weeks)', u), field('Bio (once every 2 weeks)', b), err, h('button', { class: 'btn', style: 'margin-top:12px', onclick: async () => {
    const fd = new FormData(); fd.append('display', d.value); if (u.value !== me.username) fd.append('username', u.value); if (b.value !== (me.bio || '')) fd.append('bio', b.value); if (f.files[0]) fd.append('pfp', f.files[0]);
    try { await api('/me/profile', { method: 'PUT', body: fd }); ov.close(); S.me = await api('/me'); S.viewUser = null; render(); toast('Saved'); } catch (e) { err.textContent = e.message; } } }, 'Save'));
  const ov = modal('Edit Account Info', box);
}
async function viewStory(u) {
  const items = await api('/users/' + u.id + '/story'); if (!items.length) return toast('No story to show'); let i = 0, tm; const ov = h('div', { class: 'stv' }), fr = h('div', { class: 'stf' }); ov.append(fr);
  const end = () => { clearTimeout(tm); ov.remove(); document.removeEventListener('keydown', key); }; const key = e => { if (e.key === 'Escape') end(); }; document.addEventListener('keydown', key);
  function show() {
    clearTimeout(tm); fr.innerHTML = ''; const it = items[i], bars = h('div', { class: 'bars' }, items.map((x, n) => h('i', {}, h('b', { style: n < i ? 'width:100%' : '' }))));
    const el = it.kind === 'image' ? h('img', { src: media(it.media) }) : h('video', { src: media(it.media), autoplay: true, playsinline: true }); const bar = bars.children[i].firstChild; const secs = it.kind === 'image' ? 5 : Math.min(10, it.duration || 10);
    fr.append(el, bars, h('div', { style: 'position:absolute;top:22px;left:12px;color:#fff;font-weight:700;z-index:2' }, u.display), h('button', { class: 'btn alt sm', style: 'position:absolute;top:18px;right:12px;z-index:3', onclick: e => { e.stopPropagation(); end(); } }, 'Close'));
    requestAnimationFrame(() => { bar.style.transition = `width ${secs}s linear`; bar.style.width = '100%'; }); tm = setTimeout(next, secs * 1000);
  }
  const next = () => { if (++i >= items.length) end(); else show(); }; fr.onclick = e => { const r = fr.getBoundingClientRect(); if (e.clientX - r.left < r.width / 3 && i > 0) { i--; show(); } else next(); }; document.body.append(ov); show();
}
async function manageStory() {
  const box = h('div'), ov = modal('My Story', box); const err = h('div', { class: 'err' });
  async function load() { const items = await api('/users/' + S.me.id + '/story'); box.innerHTML = ''; box.append(h('p', { style: 'color:var(--mu)' }, `Up to 4 items (photos, or videos of 1-10 seconds). Your story is wiped at the start of every month. ${items.length} of 4 used.`),
    h('div', { class: 'grid' }, items.map(it => h('div', { class: 'gi' }, it.kind === 'image' ? h('img', { src: media(it.media), style: 'width:100%;height:100%;object-fit:cover' }) : h('video', { src: media(it.media) + '#t=0.1', preload: 'metadata' }), h('button', { class: 'btn dng sm', style: 'position:absolute;top:6px;right:6px', onclick: async () => { await api('/story/' + it.id, { method: 'DELETE' }); load(); } }, 'Delete')))),
    items.length < 4 ? [h('label', { class: 'l' }, 'Add a photo or video'), h('input', { type: 'file', accept: 'image/*,video/*', onchange: async e => { const f = e.target.files[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); if (f.type.startsWith('video/')) { const d = await dur(f); if (!(d >= 1 && d <= 10.2)) return err.textContent = 'Story videos must be 1 to 10 seconds'; fd.append('duration', Math.min(10, d)); } try { await api('/story', { method: 'POST', body: fd }); load(); } catch (x) { err.textContent = x.message; } } })] : null, err); }
  load();
}

/* ---------- Chat ---------- */
async function viewChat(main) {
  if (!S.me) return main.append(h('div', { class: 'page' }, h('div', { class: 'empty' }, 'Sign in to chat with friends.', h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: () => authModal() }, 'Sign in')))));
  const wrap = h('div', { class: 'chat' }), cl = h('div', { class: 'cl' }), cw = h('div', { class: 'cw' }); wrap.append(cl, cw); main.append(wrap); let cur = S.openChat || null; S.openChat = null, last = 0;
  async function list() {
    const th = await api('/chats'); cl.innerHTML = ''; cl.append(h('div', { class: 'row', style: 'margin-bottom:8px' }, h('button', { class: 'btn sm', onclick: newDm }, 'New chat'), h('button', { class: 'btn sm alt', onclick: newGroup }, 'New group')));
    th.forEach(t => { const other = t.kind === 'dm' ? (t.people || []).find(p => p.id !== S.me.id) : null, name = t.kind === 'group' ? t.name : other ? other.display : 'Chat';
      if (t.status === 'pending') return cl.append(h('div', { class: 'ci' }, h('div', {}, h('b', {}, name), h('small', {}, 'Group invite'), h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: async () => { await api('/chats/' + t.id + '/accept', { method: 'POST', body: { accept: true } }); list(); } }, 'Accept'), h('button', { class: 'btn sm alt', onclick: async () => { await api('/chats/' + t.id + '/accept', { method: 'POST', body: { accept: false } }); list(); } }, 'Decline')))));
      cl.append(h('div', { class: 'ci' + (cur === t.id ? ' on' : ''), onclick: () => { cur = t.id; wrap.classList.add('sel'); open(t, name); list(); } }, other ? avatar(other) : h('div', { class: 'av', style: 'width:40px;height:40px' }, 'G'), h('div', {}, h('b', {}, name), h('small', {}, t.last || ''))));
      if (cur === t.id && !cw.firstChild) { wrap.classList.add('sel'); open(t, name); } });
    if (!th.length) cl.append(h('div', { class: 'empty' }, 'No chats yet. Friends are accounts that follow each other.'));
  }
  function open(t, name) {
    clearInterval(S.timer); cw.innerHTML = ''; let after = 0; const msgs = h('div', { class: 'msgs' }), inp = h('input', { type: 'text', placeholder: 'Message', maxlength: 2000 }), img = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    const send = async fd => { try { await api('/chats/' + t.id + '/messages', { method: 'POST', body: fd }); inp.value = ''; poll(); } catch (e) { fail(e); } };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && inp.value.trim()) { const fd = new FormData(); fd.append('body', inp.value); send(fd); } }); img.onchange = () => { const fd = new FormData(); fd.append('file', img.files[0]); send(fd); };
    cw.append(h('div', { class: 'row', style: 'padding:10px;border-bottom:1px solid var(--bd)' }, h('button', { class: 'btn alt sm', onclick: () => { wrap.classList.remove('sel'); cur = null; } }, 'Back'), h('b', {}, name), t.kind === 'group' ? h('small', { style: 'color:var(--mu)' }, (t.people || []).map(p => p.display).join(', ')) : null), msgs, h('div', { class: 'cin' }, h('button', { class: 'btn alt', onclick: () => img.click() }, 'Image'), img, inp, h('button', { class: 'btn', onclick: () => inp.value.trim() && (() => { const fd = new FormData(); fd.append('body', inp.value); send(fd); })() }, 'Send')));
    async function poll() { try { const rows = await api(`/chats/${t.id}/messages?after=${after}`); rows.forEach(m => { after = Math.max(after, m.id); const mine = m.sender === S.me.id; const body = h('span', {}, m.body); if (m.flagged) { body.textContent = 'Hidden by Safety Mode. '; body.append(h('a', { href: '#', onclick: e => { e.preventDefault(); body.textContent = m.body; } }, 'Show')); }
      msgs.append(h('div', { class: 'm' + (mine ? ' me' : '') }, t.kind === 'group' && !mine ? h('small', {}, m.display) : null, body, m.media ? h('img', { src: media(m.media) }) : null, m.video ? h('button', { class: 'btn sm alt', style: 'margin-top:4px', onclick: async () => { try { const v = await api('/videos/' + m.video); v ? openViewer([v], 0) : toast('Video unavailable'); } catch (e) { toast('Video unavailable'); } } }, 'Open shared video') : null)); }); if (rows.length) msgs.scrollTop = 1e9; } catch (e) { } }
    poll(); S.timer = setInterval(poll, 3000);
  }
  async function newDm() { const fr = await api('/friends'), box = h('div'); if (!fr.length) box.append('You have no friends yet. A friend is an account you follow that follows you back.'); fr.forEach(f => box.append(h('div', { class: 'ci', onclick: async () => { const t = await api('/chats/dm', { method: 'POST', body: { user: f.id } }); ov.close(); cur = t.id; await list(); } }, avatar(f), f.display))); const ov = modal('New chat', box); }
  async function newGroup() { const fr = await api('/friends'), box = h('div'), sel = new Set(), name = h('input', { type: 'text', placeholder: 'Group name', maxlength: 40 }), err = h('div', { class: 'err' }); box.append(name, h('label', { class: 'l' }, 'Add up to 8 friends'), h('div', { class: 'chips' }, fr.map(f => h('div', { class: 'chip', onclick: e => { if (sel.has(f.id)) sel.delete(f.id); else if (sel.size < 8) sel.add(f.id); e.currentTarget.classList.toggle('on', sel.has(f.id)); } }, f.display))), err, h('button', { class: 'btn', onclick: async () => { try { const t = await api('/chats/group', { method: 'POST', body: { name: name.value, members: [...sel] } }); ov.close(); cur = t.id; list(); } catch (e) { err.textContent = e.message; } } }, 'Create group')); const ov = modal('New friend group', box); }
  list();
}

/* ---------- Notifications ---------- */
async function viewNotifs(main) {
  const pg = h('div', { class: 'page' }); main.append(pg); if (!S.me) return pg.append(h('div', { class: 'empty' }, 'Sign in to see notifications.'));
  const rows = await api('/notifications'); pg.append(h('h2', {}, 'Notifications')); if (!rows.length) pg.append(h('div', { class: 'empty' }, 'Nothing yet'));
  rows.forEach(n => pg.append(h('div', { class: 'box' }, h('div', {}, n.body), h('small', { style: 'color:var(--mu)' }, ago(n.created)), n.type === 'group' && n.gstatus === 'pending' ? h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn sm', onclick: async () => { await api('/chats/' + n.ref + '/accept', { method: 'POST', body: { accept: true } }); render(); } }, 'Accept'), h('button', { class: 'btn sm alt', onclick: async () => { await api('/chats/' + n.ref + '/accept', { method: 'POST', body: { accept: false } }); render(); } }, 'Decline')) : null)));
  if (S.me.unread) { await api('/notifications/read', { method: 'POST' }); S.me.unread = 0; const d = $('.dot'); d && d.remove(); }
}

/* ---------- Settings ---------- */
function viewSettings(main) {
  const pg = h('div', { class: 'page' }); main.append(pg); const secs = [['site', 'Site Settings'], ['account', 'Account Settings'], ['privacy', 'Privacy Settings']];
  pg.append(h('h2', {}, 'Settings'), h('div', { class: 'seg' }, secs.map(([k, l]) => h('div', { class: 'chip' + (S.sec === k ? ' on' : ''), onclick: () => { S.sec = k; render(); } }, l))));
  const themeRow = h('div', { class: 'tg' }, h('div', {}, h('b', {}, 'Dark mode'), h('div', { style: 'color:var(--mu);font-size:13px' }, 'Turn off for light mode')), tgl(document.documentElement.dataset.theme === 'dark', async v => { const t = v ? 'dark' : 'light'; setTheme(t); if (S.me) await api('/me/theme', { method: 'PUT', body: { theme: t } }); }));
  const set = (k, v) => api('/me/settings', { method: 'PUT', body: { [k]: v } }).then(s => { S.me.settings = s; });
  const sel = (label, key, opts) => h('div', { class: 'tg' }, h('b', {}, label), h('select', { class: 'f', style: 'width:auto', onchange: e => set(key, e.target.value).catch(fail) }, opts.map(([v, l]) => h('option', { value: v, selected: S.me.settings[key] === v }, l))));
  const tg = (label, key) => h('div', { class: 'tg' }, h('b', {}, label), tgl(!!S.me.settings[key], v => set(key, v)));
  if (S.sec === 'site') {
    pg.append(h('div', { class: 'box' }, themeRow)); if (!S.me) return pg.append(h('div', { class: 'empty' }, 'Sign in for more settings.'));
    const em = h('input', { type: 'email', placeholder: 'you@example.com', value: S.me.pending_email || S.me.email || '' }), pw = h('input', { type: 'password', placeholder: 'Current password (needed to change a verified email)' });
    pg.append(h('div', { class: 'box' }, h('h3', { style: 'margin-top:0' }, 'Account Verification'), h('p', { style: 'color:var(--mu)' }, S.me.verified ? 'Your account is verified. Your new videos get a 20% boost on the FYP for their first 2 hours.' : 'Verify your email to boost your new videos by 20% on the FYP for their first 2 hours.'), S.me.pending_email ? h('p', {}, 'Waiting for you to confirm ' + S.me.pending_email) : null, em, S.me.verified ? pw : null,
      h('button', { class: 'btn', style: 'margin-top:10px', onclick: async () => { try { await api('/me/email', { method: 'POST', body: { email: em.value, password: pw.value } }); toast('Check your inbox to verify'); S.me = await api('/me'); render(); } catch (e) { fail(e); } } }, S.me.verified ? 'Change email' : 'Send verification email')));
  } else if (!S.me) pg.append(h('div', { class: 'empty' }, 'Sign in to view these settings.'));
  else if (S.sec === 'account') {
    const cp = h('input', { type: 'password', placeholder: 'Current password' }), np = h('input', { type: 'password', placeholder: 'New password (8+ characters)' });
    pg.append(h('div', { class: 'box' }, h('b', {}, 'Profile'), h('p', { style: 'color:var(--mu);margin:4px 0' }, 'Profile picture, display name, bio and username.'), h('button', { class: 'btn', onclick: editInfo }, 'Edit Account Info')),
      h('div', { class: 'box' }, sel('Who can see your videos', 'videos_vis', [['everyone', 'Everyone'], ['followers', 'Followers'], ['friends', 'Friends']]), sel('Who can see your story', 'story_vis', [['everyone', 'Everyone'], ['followers', 'Followers'], ['friends', 'Friends']]), tg('Notify me about new followers and friends', 'notif_follow'), tg('Notify me about comment milestones', 'notif_milestone'), tg('Ask me before adding me to a friend group', 'group_req')),
      h('div', { class: 'box' }, h('b', {}, 'Password'), h('p', { style: 'color:var(--mu);margin:4px 0' }, S.me.verified ? '' : 'Verify your email in Site Settings to change your password.'), cp, np, h('button', { class: 'btn', style: 'margin-top:8px', disabled: !S.me.verified, onclick: async () => { try { await api('/me/password', { method: 'PUT', body: { current: cp.value, next: np.value } }); cp.value = np.value = ''; toast('Password changed'); } catch (e) { fail(e); } } }, 'Change password')),
      h('div', { class: 'box' }, h('b', {}, 'Badge'), h('p', { style: 'color:var(--mu);margin:4px 0' }, S.me.badges.length ? 'Choose one badge to show next to your name.' : 'You have no badges yet.'), S.me.badges.length ? h('div', { class: 'chips' }, [...S.me.badges.map(b => h('span', { class: 'badge', style: `background:${b.color};cursor:pointer;padding:6px 12px;${S.me.badge_id === b.id ? 'outline:2px solid var(--p);outline-offset:2px' : ''}`, onclick: async () => { await api('/me/badge', { method: 'PUT', body: { id: b.id } }); S.me = await api('/me'); render(); } }, b.label)), h('button', { class: 'btn alt sm', onclick: async () => { await api('/me/badge', { method: 'PUT', body: { id: null } }); S.me = await api('/me'); render(); } }, 'Unequip')]) : null));
  } else pg.append(h('div', { class: 'box' }, h('div', { class: 'tg' }, h('div', {}, h('b', {}, '2-step verification'), h('div', { style: 'color:var(--mu);font-size:13px' }, 'Email a code each time you sign in. Needs a verified email.')), tgl(!!S.me.settings.twostep, v => set('twostep', v))), sel('Safety Mode', 'safety', [['auto', 'Automatic: block'], ['ask', 'Ask: blur and ask me'], ['off', 'Off']]), h('p', { style: 'color:var(--mu);font-size:13px' }, 'Safety Mode hides videos, accounts, bios, comments and messages with inappropriate words.')));
}

/* ---------- Staff ---------- */
function viewStaff(main) {
  const pg = h('div', { class: 'page' }), inp = h('input', { type: 'text', placeholder: 'Search by username, display name or email', value: S.staffQ || '' }), out = h('div'); S.staffQ = '';
  pg.append(h('h2', {}, 'Staff panel'), h('div', { class: 'row' }, inp, h('button', { class: 'btn', onclick: run }, 'Search')), out); main.append(pg); inp.addEventListener('keydown', e => e.key === 'Enter' && run());
  const ask = (title, fields, fn) => { const box = h('div'), els = fields.map(([l, el]) => { box.append(field(l, el)); return el; }), err = h('div', { class: 'err' }); box.append(err, h('button', { class: 'btn', onclick: async () => { try { await fn(...els.map(e => e.value)); ov.close(); run(); } catch (e) { err.textContent = e.message; } } }, 'Confirm')); const ov = modal(title, box); };
  const call = (p, m, b) => api('/staff' + p, { method: m || 'POST', body: b });
  async function run() {
    out.innerHTML = ''; const rows = await api('/staff/users?q=' + encodeURIComponent(inp.value)); if (!rows.length) out.append(h('div', { class: 'empty' }, 'No accounts found'));
    rows.forEach(u => out.append(h('div', { class: 'box' }, h('b', {}, u.display), ' @' + u.username, ' ', badges({ is_staff: u.is_staff }), h('div', { style: 'color:var(--mu)' }, `${u.email || 'no email'}${u.verified ? ' (verified)' : ''} - ${u.videos} videos - joined ${new Date(u.created).toLocaleDateString()}`),
      u.restr.length ? h('div', { style: 'color:var(--danger)' }, 'Active: ' + u.restr.map(r => r.kind + (r.until ? ' until ' + new Date(r.until).toLocaleString() : ' (indefinite)')).join(', ')) : null, u.badges.length ? h('div', { class: 'chips' }, u.badges.map(b => h('span', { class: 'badge', style: `background:${b.color};cursor:pointer`, title: 'Click to remove', onclick: async () => { await call('/badges/' + b.id, 'DELETE'); run(); } }, b.label))) : null,
      h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn sm alt', onclick: () => showProfile(u.username) }, 'View'),
        h('button', { class: 'btn sm alt', onclick: () => ask('Warn ' + u.username, [['Disable', h('select', { class: 'f' }, h('option', { value: 'comments' }, 'Comments'), h('option', { value: 'posting' }, 'Posting'))], ['Hours (use 24 per day)', h('input', { type: 'text', value: '24' })], ['Reason', h('input', { type: 'text' })]], (kind, hours, reason) => call(`/users/${u.id}/warn`, 'POST', { kind, hours, reason })) }, 'Warn'),
        h('button', { class: 'btn sm alt', onclick: () => ask('Block ' + u.username, [['Hours (0 = until unblocked)', h('input', { type: 'text', value: '0' })], ['Reason', h('input', { type: 'text' })]], (hours, reason) => call(`/users/${u.id}/block`, 'POST', { hours, reason })) }, 'Block'),
        h('button', { class: 'btn sm alt', onclick: async () => { await call(`/users/${u.id}/unblock`); run(); } }, 'Clear restrictions'),
        h('button', { class: 'btn sm alt', onclick: () => ask('Edit names', [['Username (blank = keep)', h('input', { type: 'text' })], ['Display name (blank = keep)', h('input', { type: 'text' })]], (username, display) => call(`/users/${u.id}/rename`, 'POST', { username, display })) }, 'Edit names'),
        h('button', { class: 'btn sm alt', onclick: () => ask('Give badge', [['Label', h('input', { type: 'text', maxlength: 20 })], ['Color', h('input', { type: 'text', value: '#7c3aed' })]], (label, color) => call(`/users/${u.id}/badge`, 'POST', { label, color })) }, 'Give badge'),
        S.me.is_admin && !u.is_admin ? h('button', { class: 'btn sm alt', onclick: async () => { await call(`/users/${u.id}/promote`, 'POST', { staff: !u.is_staff }); run(); } }, u.is_staff ? 'Remove staff' : 'Make staff') : null,
        !u.is_admin ? h('button', { class: 'btn sm dng', onclick: async () => { if (confirm('Delete this account permanently?')) { await call('/users/' + u.id, 'DELETE'); run(); } } }, 'Delete account') : null))));
  }
  run();
}
boot();
