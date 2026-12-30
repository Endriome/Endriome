// Pieces used on several pages: people, video grids, sharing, reporting, the side panel.
import { S, h, $, icon, iconBtn, btn, app, api, post, dialog, form, field, input, toast, oops, guard, media, upload, fmt, plural, ago, store } from './util.js';
import { cell, membrane } from './cells.js';
import { gifBtn, gifPic } from './gifs.js';

export const avatar = (u, size = 40, cls = '') => h('span', { class: 'av ' + cls, style: `width:${size}px;height:${size}px`, ...(u.pfp ? {} : { html: cell(u.username) }) }, u.pfp ? h('img', { src: media(u.pfp), alt: '', loading: 'lazy' }) : null);
export function name(u, tag = 'b') {
  const t = h(tag, { class: 'nm' }, u.display), box = h('span', { class: 'name' }, t);
  if (u.real) box.append(h('button', { type: 'button', class: 'linky', onclick: e => { e.stopPropagation(); e.preventDefault(); t.textContent = u.real; e.currentTarget.remove(); } }, 'Show'));
  if (u.verified) box.append(h('span', { class: 'tick', title: 'Verified', role: 'img', 'aria-label': 'Verified' }, icon('check', 11)));
  if (u.badge) box.append(h('span', { class: 'tag-badge', style: `background:${u.badge.color}` }, u.badge.label)); return box;
}
export const at = u => h('small', { class: 'at' }, u.hidden ? 'Hidden by Safety Mode' : '@' + u.username);
export const href = u => '/u/' + encodeURIComponent(u.username);
export const link = (to, cls, ...kids) => h('a', { href: to, class: cls, onclick: e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); e.stopPropagation(); document.querySelectorAll('dialog[open]').forEach(d => d.close()); app.go(to); } }, ...kids);
export const row = (u, extra) => h('div', { class: 'person' }, link(href(u), 'who', avatar(u, 44), h('span', { class: 'two' }, name(u), at(u))), extra);
export const signedIn = () => { if (S.me) return true; app.signIn(); return false; };
export function followBtn(u, following, cls = 'sm', done) {
  if (S.me && S.me.id === u.id) return null; let on = following; const b = h('button', { type: 'button', class: '' }); const draw = () => { b.className = `btn ${cls} ${on ? 'soft' : ''}`; b.textContent = on ? 'Following' : u.follows_me ? 'Follow back' : 'Follow'; }; draw();
  b.onclick = guard(b, async () => { if (!signedIn()) return; const r = await post(`/users/${u.id}/follow`); on = r.following; draw(); if (r.friends) toast(`You and ${u.display} are friends now. You can chat.`); done && done(r); }); return b;
}
export async function personDialog(title, path, none) { const box = h('div', { class: 'list' }, h('p', { class: 'mute' }, 'Loading')), d = dialog(title, box); try { const r = await api(path); box.replaceChildren(...(r.length ? r.map(u => row(u)) : [h('p', { class: 'mute' }, none)])); } catch (e) { box.replaceChildren(e.message); } return d; }

export const tagLink = t => link('/search?q=' + encodeURIComponent('#' + t), 'tag', '#' + t);
export function grid(list, open, none) {
  if (!list.length) return none; return h('div', { class: 'grid' }, list.map((v, i) => { const t = h('button', { type: 'button', class: 'tile', 'aria-label': v.title, onclick: () => open(i) }, v.thumb ? h('img', { src: media(v.thumb), alt: '', loading: 'lazy' }) : h('span', { class: 'art', html: cell(v.title + v.id) }), v.flagged ? h('span', { class: 'veil' }, icon('eye'), 'Hidden by Safety Mode') : null, v.slides ? h('span', { class: 'corner two' }, icon('slides', 16)) : null, v.followers_only ? h('span', { class: 'corner' }, icon('lock', 15)) : null, h('span', { class: 'cap' }, h('b', {}, v.flagged ? '' : v.title), h('span', {}, icon('play', 14), fmt(v.views)))); return t; }));
}
export const empty = (seed, title, text, ...actions) => h('div', { class: 'empty' }, h('div', { class: 'dish', 'aria-hidden': 'true' }, ['a', 'b', 'c', 'd', 'e'].map(k => h('span', { html: cell(seed + k), style: `border-radius:${membrane(seed + k)}` }))), h('h2', {}, title), h('p', {}, text), actions.length ? h('div', { class: 'row mid' }, actions) : null);
export function subjectCells(selected, onpick) { return h('div', { class: 'culture' }, Object.keys(S.subjects).map(s => { const b = h('button', { type: 'button', class: 'sub', style: `border-radius:${membrane(s)}`, ...(selected ? { 'aria-pressed': String(selected.includes(s)) } : {}), onclick: () => onpick(s, b) }, s); return b; })); }

export function report(kind, id) { if (!signedIn()) return; const t = h('textarea', { rows: 3, maxlength: 300 }); const d = dialog('Report this ' + kind, form([field('What is wrong with it?', t)], 'Send to staff', async () => { if (!t.value.trim()) throw new Error('Tell staff what is wrong.'); await post('/report', { kind, id, reason: t.value }); d.close(); toast('Sent to staff'); }), 'small'); }
export async function share(v) {
  const url = location.origin + '/v/' + v.id, box = h('div');
  const copy = async () => { try { await navigator.clipboard.writeText(url); } catch (e) { const i = $('input.url', box); i.select(); document.execCommand('copy'); } toast('Link copied'); };
  box.append(h('div', { class: 'copy' }, input({ class: 'url', readonly: true, value: url, 'aria-label': 'Video link' }), btn('Copy link', copy, '', 'link')));
  if (navigator.share) box.append(btn('Share somewhere else', () => navigator.share({ title: v.title, url }).catch(() => { }), 'soft wide', 'share'));
  const fr = h('div', { class: 'list' }); box.append(h('h3', {}, 'Share to Friends'), fr); dialog('Share', box);
  if (!S.me) return fr.append(h('p', { class: 'mute' }, 'Sign in to send videos to friends.'));
  try { const [f, c] = await Promise.all([api('/friends'), api('/chats')]), groups = c.filter(t => t.kind === 'group' && t.status === 'active');
    if (!f.length && !groups.length) return fr.append(h('p', { class: 'mute' }, 'Friends are people you follow who follow you back. You have none yet.'));
    const send = to => { const b = btn('Send', null, 'sm'); b.onclick = async () => { b.disabled = true; try { await post(`/chats/${await to()}/messages`, { video: v.id }); b.textContent = 'Sent'; } catch (e) { b.disabled = false; oops(e); } }; return b; };
    fr.append(...groups.map(g => h('div', { class: 'person' }, h('span', { class: 'who' }, groupArt(g, 44), h('span', { class: 'two' }, h('b', {}, g.name), h('small', {}, 'Group'))), send(async () => g.id))), ...f.map(u => row(u, send(async () => (await post('/chats/dm', { user: u.id })).id)))); } catch (e) { fr.append(e.message); }
}
export const groupArt = (g, s) => h('span', { class: 'av', style: `width:${s}px;height:${s}px`, html: cell('group' + g.id + g.name) });

// ---------- side panel: discover ----------
let disc = null, discAt = 0;
// On computers the panel can be folded away. The choice is remembered on this device.
export const sidePanel = on => { document.body.classList.toggle('sideoff', !on); store.set('side', on ? 'on' : 'off'); discover(); (on ? $('#side .sidehide') : $('#sidetab'))?.focus(); };
export function sideStart() { document.body.classList.toggle('sideoff', store.get('side') === 'off'); document.body.append(h('button', { type: 'button', id: 'sidetab', title: 'Show the side panel', 'aria-label': 'Show the side panel', onclick: () => sidePanel(true) }, icon('back', 20))); }
export async function discover(force) {
  const side = $('#side'); side.className = ''; side.replaceChildren(h('button', { type: 'button', class: 'ib sidehide', title: 'Hide this panel', 'aria-label': 'Hide this panel', onclick: () => sidePanel(false) }, icon('next', 20))); if (getComputedStyle(side).display === 'none') return;
  if (S.me && !S.me.terms_ok) return side.replaceChildren();
  try { if (force || !disc || Date.now() - discAt > 6e4) { disc = await api('/discover'); discAt = Date.now(); } } catch (e) { return; }
  if (side.className) return; const max = Math.max(1, ...disc.tags.map(t => t.n));
  side.replaceChildren(side.firstChild, ...[
    disc.stories.length ? h('section', {}, h('h2', {}, 'Stories'), h('div', { class: 'stories' }, disc.stories.map(u => h('button', { type: 'button', class: 'story-b', onclick: () => app.story(u) }, avatar(u, 56, 'ring'), h('span', {}, u.display))))) : null,
    disc.tags.length ? h('section', {}, h('h2', {}, 'Growing tags'), h('div', { class: 'tags-up' }, disc.tags.map(t => link('/search?q=' + encodeURIComponent('#' + t.tag), '', h('b', {}, '#' + t.tag), h('small', {}, plural(t.n, 'post')), h('i', { style: `width:${Math.max(6, t.n / max * 100)}%` }))))) : null,
    disc.creators.length ? h('section', {}, h('h2', {}, 'People to follow'), h('div', { class: 'list' }, disc.creators.map(u => row(u, followBtn(u, false))))) : null,
    h('section', {}, h('h2', {}, 'Browse by subject'), subjectCells(null, s => app.go('/search?subject=' + encodeURIComponent(s))))
  ].filter(Boolean));
}

// ---------- side panel: comments ----------
export async function comments(v, onCount) {
  const side = $('#side'); side.className = 'comments open'; const list = h('div', { class: 'clist' }), owner = S.me && S.me.id === v.owner; let replyTo = null, pic = null; const open = new Set();
  const close = () => { side.className = ''; discover(); }, count = h('span', { class: 'mute' }), rep = h('div', { class: 'replying', hidden: true });
  const box = h('textarea', { rows: 1, maxlength: 500, placeholder: S.me ? 'Comment or ask ?Rio' : 'Sign in to comment', 'aria-label': 'Add a comment' }), go = iconBtn('send', 'Post comment', null, 'fill');
  const setReply = c => { replyTo = c; rep.hidden = !c; rep.replaceChildren(...(c ? [`Replying to ${c.user.display}`, h('button', { type: 'button', class: 'linky', onclick: () => setReply(null) }, 'Cancel')] : [])); if (c) box.focus(); };
  const thumb = h('div', { class: 'cadd', hidden: true }), setPic = b => { if (pic && pic.blob) URL.revokeObjectURL(pic.url); pic = typeof b === 'string' ? { gif: b, url: b } : b && { blob: b, url: URL.createObjectURL(b) }; thumb.hidden = !b; thumb.replaceChildren(...(b ? [h('img', { src: pic.url, alt: 'Picture to post', referrerpolicy: 'no-referrer' }), iconBtn('close', 'Remove picture', () => setPic(null), 'glass', 16)] : [])); };
  const addPic = iconBtn('image', 'Add a photo or GIF', () => signedIn() && app.picture('Add a photo or GIF', { label: 'Add', gifs: true }, b => { if (b.size > 5 * 1048576) throw new Error('Photos and GIFs in comments can be up to 5 MB.'); setPic(b); box.focus(); }), 'soft');
  const send = guard(go, async () => { if (!signedIn()) return; if (!box.value.trim() && !pic) return box.focus(); const to = replyTo, m = pic && pic.blob ? (pic.id ||= (await upload(pic.blob)).id) : undefined, r = await post(`/videos/${v.id}/comments`, { body: box.value, parent: to ? to.id : undefined, media: m, gif: pic && pic.gif || undefined }); open.add(to ? to.parent || to.id : r.id); box.value = ''; setReply(null); setPic(null); if (r.rio === 'soon') thinking(true); else if (r.rio) toast(r.rio); await load(); });
  let think = false, tt; const thinking = on => { think = on; clearTimeout(tt); if (on) tt = setTimeout(() => { thinking(false); load().catch(() => { }); }, 45000); wait.hidden = !on; }, wait = h('p', { class: 'mute thinking', hidden: true, role: 'status' }, 'Rio is thinking'); side.live = e => { if (e.type === 'comments' && e.video === v.id && side.contains(list)) { thinking(false); load().catch(() => { }); } }; go.onclick = send;
  box.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }; box.onfocus = () => { if (!S.me) { box.blur(); app.signIn(); } };
  side.replaceChildren(h('header', {}, h('h2', {}, 'Comments '), count, iconBtn('close', 'Close comments', close)), wait, list, v.comments_on ? h('footer', {}, rep, thumb, h('div', { class: 'compose' }, addPic, gifBtn(signedIn, u => { setPic(u); box.focus(); }), box, go)) : h('footer', {}, h('p', { class: 'mute' }, 'The creator turned comments off.')));
  const one = c => {
    const like = h('button', { type: 'button', class: 'clike' + (c.mine ? ' on' : ''), 'aria-label': 'Like comment', 'aria-pressed': String(c.mine) }, icon('heart', 17), h('span', {}, c.likes ? fmt(c.likes) : '')); like.onclick = guard(like, async () => { if (!signedIn()) return; const r = await post(`/comments/${c.id}/like`); like.classList.toggle('on', r.mine); like.setAttribute('aria-pressed', String(r.mine)); like.lastChild.textContent = r.likes ? fmt(r.likes) : ''; });
    const shot = c.gif ? h('div', { class: 'cpic', hidden: !!c.flagged }, gifPic(c.gif)) : c.media ? h('a', { class: 'cpic', href: media(c.media), target: '_blank', rel: 'noopener', hidden: !!c.flagged }, h('img', { src: media(c.media), alt: `Picture from ${c.user.display}`, loading: 'lazy' })) : null;
    const text = c.body ? h('p', {}, c.flagged ? 'Hidden by Safety Mode. ' : c.body) : null; if (c.flagged && text) text.append(h('button', { type: 'button', class: 'linky', onclick: () => { text.textContent = c.body; if (shot) shot.hidden = false; } }, 'Show'));
    const act = (l, fn) => h('button', { type: 'button', class: 'linky', onclick: async () => { try { await fn(); } catch (e) { oops(e); } } }, l), mine = S.me && S.me.id === c.usr;
    return h('div', { class: 'com' + (c.parent ? ' rep' : '') }, link(href(c.user), '', avatar(c.user, c.parent ? 28 : 36)), h('div', {}, c.pinned ? h('small', { class: 'pinned' }, icon('pin', 13), 'Pinned by the creator') : null, h('div', { class: 'chead' }, link(href(c.user), '', name(c.user)), c.usr === v.owner ? h('small', { class: 'cre' }, 'Creator') : null, h('small', {}, ago(c.created))), text, shot,
      h('div', { class: 'cact' }, v.comments_on ? act('Reply', () => signedIn() && setReply(c)) : null, owner && !c.parent ? act(c.pinned ? 'Unpin' : 'Pin', async () => { await post(`/comments/${c.id}/pin`); await load(); }) : null, mine || owner || (S.me && S.me.staff) ? act('Delete', async () => { await api('/comments/' + c.id, 'DELETE'); await load(); }) : null, S.me && !mine ? act('Report', () => report('comment', c.id)) : null)), like);
  };
  // Replies stay folded until someone opens them. Threads you just wrote in open by themselves.
  const thread = (c, kids) => { if (!kids.length) return [one(c)]; const box = h('div', { class: 'reps' }, kids.map(one)), b = h('button', { type: 'button', class: 'reptog', onclick: () => { open.has(c.id) ? open.delete(c.id) : open.add(c.id); draw(); } }), draw = () => { const on = open.has(c.id); box.hidden = !on; b.setAttribute('aria-expanded', String(on)); b.replaceChildren(icon(on ? 'up' : 'down', 16), on ? 'Hide replies' : kids.length === 1 ? 'View 1 reply' : `View ${fmt(kids.length)} replies`); }; draw(); return [one(c), b, box]; };
  async function load() { const r = await api(`/videos/${v.id}/comments`); count.textContent = fmt(r.length); v.comments = r.length; onCount && onCount(r.length); const top = r.filter(c => !c.parent), ids = new Set(top.map(c => c.id)); list.replaceChildren(...(r.length ? [...top, ...r.filter(c => c.parent && !ids.has(c.parent))].flatMap(c => thread(c, r.filter(x => x.parent === c.id).sort((a, b) => a.id - b.id))) : [h('p', { class: 'mute pad' }, v.comments_on ? 'No comments yet. Say something first.' : '')])); }
  try { await load(); } catch (e) { list.replaceChildren(h('p', { class: 'mute pad' }, e.message)); }
}
