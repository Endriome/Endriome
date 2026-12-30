// Navigation, the FYP and search pages, and live updates.
import { S, h, $, icon, iconBtn, btn, app, api, post, input, toast, oops, store } from './util.js';
import { discover, sideStart, grid, empty, row, followBtn, subjectCells, signedIn } from './parts.js';
import { stage } from './feed.js';
import { culture } from './cells.js';
import { uploadPage, storyView, record } from './create.js';
import * as P from './pages.js';
import { event as callEvent, leave as leaveCall } from './call.js';

const main = $('#main'), nav = $('#nav'); let page = null, turn = 0, feedTab = 'foryou';
const TABS = [['/', 'fyp', 'FYP'], ['/account', 'account', 'Account'], ['/chat', 'chat', 'Chat'], ['/notifications', 'notifications', 'Notifications'], ['/settings', 'settings', 'Settings']];
const section = () => { const s = location.pathname.split('/')[1]; return { '': 'fyp', v: 'fyp', search: 'fyp', u: 'account' }[s] || s; };
const nlink = (to, cls, ...k) => h('a', { href: to, class: cls, onclick: e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); app.go(to); } }, ...k);
app.nav = () => {
  const at = section(), me = S.me; document.title = (me && me.unread + me.chats ? `(${me.unread + me.chats}) ` : '') + 'Endriome';
  nav.replaceChildren(nlink('/', 'brand', h('img', { src: '/logo.svg', alt: '', width: 38, height: 38 }), h('span', {}, 'Endriome')), h('div', { class: 'tabs5' }, [...TABS, ...(me && me.staff ? [['/staff', 'staff', 'Staff']] : [])].map(([to, k, l]) => { const n = me ? k === 'chat' ? me.chats : k === 'notifications' ? me.unread : 0 : 0, a = nlink(to, 'ntab' + (at === k ? ' on' : ''), icon(k, 25), h('span', {}, l), n ? h('i', { class: 'dot', 'aria-label': n + ' new' }, n > 99 ? '99+' : n) : null); a.title = l; if (at === k) a.setAttribute('aria-current', 'page'); return a; })),
    h('div', { class: 'navend' }, btn('Upload', () => signedIn() && app.go('/upload'), 'upb', 'plus'), me ? null : [btn('Sign in', () => app.signIn(), 'soft'), h('p', { class: 'mute' }, 'Watch without an account. Make one to like, comment, follow and post.')]));
};
app.theme = t => { document.documentElement.dataset.theme = t; store.set('theme', t); $('meta[name=theme-color]').content = t === 'light' ? '#f3edff' : '#16082f'; };
const locked = () => !!S.me && (!S.me.terms_ok || S.me.restr.some(r => r.kind === 'blocked'));
app.refreshMe = async redraw => { const b = S.me && S.me.restr.length; try { S.me = await api('/me'); } catch (e) { return; } app.nav(); if (redraw || locked() !== !!$('.isblocked')) if (redraw || b || (S.me && S.me.restr.length)) route(); };
app.agreed = async () => { await app.refreshMe(true); discover(true); };
app.signIn = P.signIn; app.signUp = P.signUp; app.story = storyView;
app.signedIn = async () => { S.me = await api('/me'); if (S.me) app.theme(S.me.theme); live && live.close(); live = null; connect(); discover(true); route(); };
app.signedOut = () => { leaveCall(); S.me = null; live && live.close(); live = null; history.pushState(null, '', '/'); discover(true); route(); };
app.signOut = async () => { try { await post('/logout'); app.signedOut(); } catch (e) { oops(e); } };
app.go = to => { if (location.pathname + location.search !== to) history.pushState(null, '', to); route(); };
app.refresh = () => route();
app.show = el => { swap(h('div', { class: 'viewer' }, iconBtn('back', 'Back', () => route(), 'glass vback'), el)); page.leave = el.leave; page.classList.add('full'); };
function swap(el) { if (page && page.leave) page.leave(); page = el; main.replaceChildren(el); main.scrollTop = 0; document.body.classList.toggle('stagepage', el.classList.contains('full') || el.classList.contains('viewer')); }

const searchBox = (q = '', type = 'videos') => { const i = input({ type: 'search', value: q, placeholder: 'Search', 'aria-label': 'Search videos, tags or accounts', enterkeyhint: 'search' }), t = h('select', { 'aria-label': 'Search for' }, [['videos', 'Videos'], ['accounts', 'Accounts']].map(([v, l]) => h('option', { value: v, selected: v === type }, l))); const go = () => i.value.trim() && app.go(`/search?q=${encodeURIComponent(i.value.trim())}${t.value === 'accounts' ? '&for=accounts' : ''}`); t.onchange = go; return h('form', { class: 'sbox', role: 'search', onsubmit: e => { e.preventDefault(); i.blur(); go(); } }, icon('search', 19), i, t); };
function fyp() {
  const tabs = [['foryou', 'For you'], ['following', 'Following'], ['trending', 'Trending']]; let since = 0;
  const st = stage({ more: async seen => { const r = await post('/feed', { tab: feedTab, skip: seen.map(v => v.id), since }); r.forEach(v => since = v.wild ? 0 : since + 1); return r; },
    end: n => { const up = btn('Upload a video', () => signedIn() && app.go('/upload'), '', 'plus');
      if (feedTab === 'following') return S.me ? empty('following', n ? 'That is everyone' : 'Nobody here yet', n ? 'You have seen every video from people you follow.' : 'Videos from people you follow show up here.', btn('Find videos', () => { feedTab = 'foryou'; route(); })) : empty('following', 'Follow people to fill this', 'Create an account to follow creators.', btn('Create an account', () => app.signUp()));
      if (n) return empty('done', 'You reached the end', 'You have seen every video there is for you right now.', btn('Start again', () => route()), btn('Upload a video', () => signedIn() && app.go('/upload'), 'soft', 'plus'));
      return h('div', { class: 'opening' }, h('div', { class: 'bigdish', html: culture('endriome', 720, 420, 34) }), h('h1', {}, 'Endriome is brand new'), h('p', {}, 'No one has posted for you yet. Put up the first video and this page starts to grow.'), h('div', { class: 'row mid' }, up, S.me ? btn('Record one now', () => app.go('/upload?record=1'), 'soft', 'camera') : btn('Create an account', () => app.signUp(), 'soft'))); } });
  const el = h('div', { class: 'fyp full' }, h('div', { class: 'topbar' }, iconBtn('plus', 'Upload', () => signedIn() && app.go('/upload'), 'glass onlysm'), h('div', { class: 'ftabs', role: 'group', 'aria-label': 'Feed' }, tabs.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === feedTab), onclick: () => { feedTab = k; route(); } }, l))), searchBox(), iconBtn('search', 'Search', () => app.go('/search'), 'glass onlysm')), st); el.leave = st.leave; return el;
}
async function search(p) {
  const q = p.get('q') || '', subject = p.get('subject'), acc = p.get('for') === 'accounts', el = h('div', { class: 'page' }, searchBox(q, acc ? 'accounts' : 'videos'));
  if (!q && !subject) { el.append(h('h1', {}, 'Browse by subject'), subjectCells(null, s => app.go('/search?subject=' + encodeURIComponent(s)))); return el; }
  el.append(h('h1', {}, subject || (acc ? `Accounts like "${q}"` : q)));
  if (acc) { const r = await api('/search/users?q=' + encodeURIComponent(q)); el.append(r.length ? h('div', { class: 'list' }, r.map(u => row(u))) : empty('noacc', 'No accounts match', 'Check the spelling or search for videos instead.')); return el; }
  const r = await api(`/search/videos?${subject ? 'subject=' + encodeURIComponent(subject) : 'q=' + encodeURIComponent(q)}`); el.append(grid(r, i => app.show(stage({ list: r, at: i })), empty('novid' + q, 'No videos here yet', subject ? `Post one with a tag like #${S.subjects[subject] ? S.subjects[subject][0] : 'fun'} and it shows up here.` : 'Try another word or tag.', btn('Upload a video', () => signedIn() && app.go('/upload'), '', 'plus')))); return el;
}
async function verify(token) { try { await post('/verify', { token }); await app.refreshMe(); return h('div', { class: 'page' }, empty('verified', 'Your account is verified', 'New videos now get a 20% boost for their first 2 hours.', btn('Go to FYP', () => app.go('/')))); } catch (e) { return h('div', { class: 'page' }, empty('expired', 'That link did not work', e.message + ' Send a new one from Site Settings.', btn('Open Site Settings', () => app.go('/settings/site')))); } }
async function route() {
  const me = ++turn, p = location.pathname.split('/').slice(1).map(x => { try { return decodeURIComponent(x); } catch (e) { return x; } }), qs = new URLSearchParams(location.search); app.nav(); let el;
  try {
    if (locked()) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); el = S.me.restr.some(r => r.kind === 'blocked') ? P.blocked() : await P.agree(); el.classList.add('isblocked'); }
    else if (p[0] === 'v') { const v = await api('/videos/' + p[1]); const s = stage({ list: [v], more: async seen => { const r = await post('/feed', { skip: seen.map(x => x.id) }); return r; }, end: () => empty('done', 'You reached the end', 'That is every video for now.', btn('Go to FYP', () => app.go('/'))) }); el = h('div', { class: 'viewer full' }, iconBtn('back', 'Go to FYP', () => app.go('/'), 'glass vback'), s); el.leave = s.leave; }
    else if (p[0] === 'u') { el = await P.account(p[1]); } else if (p[0] === 'account') el = await P.account(null, p[1]); else if (p[0] === 'chat') el = await P.chat(p[1]); else if (p[0] === 'notifications') el = await P.notifications(); else if (p[0] === 'settings') el = await P.settings(p[1] || 'site'); else if (p[0] === 'staff') el = await P.staff(p[1] || 'accounts', qs.get('q') || ''); else if (p[0] === 'search') el = await search(qs); else if (p[0] === 'verify') el = await verify(p[1]);
    else if (p[0] === 'upload' && S.me) { el = uploadPage(); if (qs.get('record')) { history.replaceState(null, '', '/upload'); setTimeout(() => { const b = [...document.querySelectorAll('.drop .btn')][1]; b && b.click(); }, 50); } } else if (p[0] === '' || p[0] === 'upload') el = fyp(); else el = h('div', { class: 'page' }, empty('lost', 'Nothing here', 'That page does not exist.', btn('Go to FYP', () => app.go('/'))));
  } catch (e) { el = h('div', { class: 'page' }, empty('error' + e.status, e.status === 404 || e.status === 403 ? 'Not available' : 'This page did not load', e.message, btn('Go to FYP', () => app.go('/')), e.status ? null : btn('Try again', () => route(), 'soft'))); }
  if (me !== turn) { el.leave && el.leave(); return; } swap(el); if (section() !== 'chat' && !$('#side').classList.contains('open')) discover(); else if ($('#side').classList.contains('open')) { $('#side').className = ''; discover(); }
  document.body.dataset.section = section();
}
let live = null;
function connect() {
  if (live || !S.me) return; live = new EventSource('/api/live'); live.onmessage = m => { const e = JSON.parse(m.data); if (['ring', 'answered', 'declined', 'call', 'signal'].includes(e.type)) { callEvent(e); if (e.type === 'call' && page && page.live) page.live(e); return; } if (e.type === 'comments') { const s = $('#side'); return s.live && s.live(e); } if (page && page.live) page.live(e); if (e.type === 'me') return app.refreshMe(true); if (page && page.live && e.type === 'message') return; if (e.type === 'report') return S.me && S.me.staff && toast('A new report came in'); app.refreshMe(); };
  live.onopen = () => { if (live.was) { app.refreshMe(); if (page && page.live) page.live({ type: 'message', thread: +location.pathname.split('/')[2] }); } live.was = true; };
}
addEventListener('popstate', () => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); route(); });
let wide = innerWidth > 1180; addEventListener('resize', () => { const w = innerWidth > 1180; if (w !== wide) { wide = w; if (!$('#side').classList.contains('open')) discover(); } });
sideStart(); (async () => { nav.append(h('div')); try { [S.me, S.subjects] = await Promise.all([api('/me'), api('/subjects')]); } catch (e) { main.replaceChildren(h('div', { class: 'page' }, empty('error', 'Endriome did not load', e.message, btn('Try again', () => location.reload())))); return; } if (S.me) app.theme(S.me.theme); connect(); route(); })();
