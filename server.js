// Endriome server
const express = require('express'), crypto = require('crypto'), path = require('path');
const { q, one, init } = require('./lib/db'), mail = require('./lib/mail'), media = require('./lib/media'), ai = require('./lib/ai'), fs = require('fs');
const { SUBJ, DEFAULTS, flag, tagsOf } = require('./lib/rules');
const E = process.env, DAY = 864e5, TWO_WEEKS = 14 * DAY;
const ADMIN = 'endriome', RESERVED = ['endriome', 'wyre', 'rio'], ADMIN_PASSWORD = E.ADMIN_PASSWORD || E.WYRE_ADMIN_PASSWORD;

class Oops extends Error { constructor(m, status = 400) { super(m); this.status = status; } }
const no = (m, s) => { throw new Oops(m, s); };
const h = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res)).then(v => { if (v !== undefined && !res.headersSent) res.json(v); }).catch(next);
const OK = { ok: true };
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const len = s => [...String(s)].length;
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const nameOk = u => /^[A-Za-z0-9\-_.()]{3,21}$/.test(u || '');

// ---------- passwords ----------
const scrypt = (p, salt) => new Promise((ok, bad) => crypto.scrypt(p, salt, 64, (e, k) => e ? bad(e) : ok(k)));
async function hashPass(p) { const s = crypto.randomBytes(16); return `s1$${s.toString('hex')}$${(await scrypt(p, s)).toString('hex')}`; }
async function checkPass(p, stored) {
  if (!stored.startsWith('s1$')) return require('bcryptjs').compare(String(p || ''), stored); // accounts made on the first version
  const [, s, k] = stored.split('$'); return crypto.timingSafeEqual(await scrypt(String(p || ''), Buffer.from(s, 'hex')), Buffer.from(k, 'hex'));
}

// ---------- slow down repeated tries ----------
const hits = new Map();
function limit(key, max, ms) { const now = Date.now(), a = (hits.get(key) || []).filter(t => t > now - ms); if (a.length >= max) no('Too many tries. Wait a few minutes, then try again.', 429); a.push(now); hits.set(key, a); }
const seenBy = new Map();
setInterval(() => { const old = Date.now() - 6 * 36e5; for (const [k, a] of hits) if (!a.length || a[a.length - 1] < old) hits.delete(k); for (const [k, t] of seenBy) if (t < old) seenBy.delete(k); }, 6e5).unref();

// ---------- live updates ----------
const live = new Map();
const push = (usr, type, data = {}) => (live.get(usr) || []).forEach(r => r.write(`data: ${JSON.stringify({ type, ...data })}\n\n`));
setInterval(() => live.forEach(s => s.forEach(r => r.write(': hi\n\n'))), 25000).unref();

// ---------- people, visibility, safety ----------
const USER = a => `json_build_object('id',${a}.id,'username',${a}.username,'display',${a}.display,'verified',${a}.verified,'bot',${a}.is_bot,'pfp',(SELECT key FROM media WHERE id=${a}.pfp),'badge',(SELECT json_build_object('label',b.label,'color',b.color) FROM badges b WHERE b.id=${a}.badge AND b.usr=${a}.id))`;
const VISIBLE = `(v.owner=$1 OR ((coalesce(u.settings->>'videos_vis','everyone')='everyone' OR (u.settings->>'videos_vis'='followers' AND f1.follower IS NOT NULL) OR (u.settings->>'videos_vis'='friends' AND f1.follower IS NOT NULL AND f2.follower IS NOT NULL)) AND (NOT v.followers_only OR f1.follower IS NOT NULL)))`;
const vis = req => isStaff(req.me) ? '($1::int IS NOT NULL)' : VISIBLE;
const VIDEO = `SELECT v.id,v.title,v.descr,v.tags,v.comments_on,v.followers_only,v.duration,v.created,v.views,v.owner,v.secs,(SELECT json_agg(m.key ORDER BY s.o) FROM unnest(v.slides) WITH ORDINALITY s(id,o) JOIN media m ON m.id=s.id) slides,mm.key media,mt.key thumb,${USER('u')} "user",
(SELECT count(*)::int FROM reactions r WHERE r.video=v.id AND r.val=1) likes,(SELECT count(*)::int FROM reactions r WHERE r.video=v.id AND r.val=-1) dislikes,
(SELECT count(*)::int FROM comments c WHERE c.video=v.id) comments,(SELECT val FROM reactions r WHERE r.video=v.id AND r.usr=$1) mine,(f1.follower IS NOT NULL) following
FROM videos v JOIN users u ON u.id=v.owner LEFT JOIN media mm ON mm.id=v.media LEFT JOIN media mt ON mt.id=v.thumb LEFT JOIN follows f1 ON f1.follower=$1 AND f1.followee=v.owner LEFT JOIN follows f2 ON f2.follower=v.owner AND f2.followee=$1`;
const isStaff = u => !!u && (u.is_staff || u.is_admin);
const uid = req => req.me ? req.me.id : 0;
const mode = req => req.me ? req.me.settings.safety : 'auto';
// Automatic hides it for good, Ask hides it but sends the original so the viewer can choose to look.
function person(req, u) {
  if (!u || u.id === uid(req) || mode(req) === 'off' || !flag(u.username + ' ' + u.display)) return u;
  if (mode(req) === 'ask') u.real = u.display; u.display = 'Hidden name'; u.hidden = true; return u;
}
function textField(req, o, k, owner) {
  if (owner === uid(req) || mode(req) === 'off' || !flag(o[k])) return true;
  if (mode(req) === 'auto') return false; o.flagged = true; return true;
}
const videos = (req, rows) => rows.filter(v => { person(req, v.user); v.words = v.title + ' ' + v.descr + ' ' + v.tags.join(' '); const keep = textField(req, v, 'words', v.owner); delete v.words; return keep; });
const relation = async (a, b) => one('SELECT EXISTS(SELECT 1 FROM follows WHERE follower=$1 AND followee=$2) f1,EXISTS(SELECT 1 FROM follows WHERE follower=$2 AND followee=$1) f2', [a, b]);
const friends = async (a, b) => { const r = await relation(a, b); return r.f1 && r.f2; };
const allowed = (rule, r, self) => self || rule === 'everyone' || (rule === 'followers' && r.f1) || (rule === 'friends' && r.f1 && r.f2);

async function notify(usr, type, body, o = {}) {
  const u = await one('SELECT settings FROM users WHERE id=$1', [usr]); if (!u) return;
  const s = { ...DEFAULTS, ...u.settings }, key = { follow: 'notif_follow', friend: 'notif_friend', milestone: 'notif_milestone', vmilestone: 'notif_video_milestone' }[type];
  if (key && !s[key]) return;
  if (o.actor && (type === 'follow' || type === 'friend')) await q("DELETE FROM notifs WHERE usr=$1 AND actor=$2 AND type IN('follow','friend')", [usr, o.actor]);
  await q('INSERT INTO notifs(usr,type,body,ref,actor,video) VALUES($1,$2,$3,$4,$5,$6)', [usr, type, body, o.ref || null, o.actor || null, o.video || null]);
  push(usr, 'notif');
}
const addTags = (usr, tags, d) => tags.length ? q('INSERT INTO tag_scores(usr,tag,score) SELECT $1,t,$3 FROM unnest($2::text[]) t ON CONFLICT(usr,tag) DO UPDATE SET score=tag_scores.score+$3', [usr, tags, d]) : null;
const addCreator = (usr, c, d) => usr === c ? null : q('INSERT INTO creator_scores VALUES($1,$2,$3) ON CONFLICT(usr,creator) DO UPDATE SET score=creator_scores.score+$3', [usr, c, d]);
const learn = (usr, v, d) => v.tags.length ? addTags(usr, v.tags, d) : addCreator(usr, v.owner, d); // untagged videos teach the feed about their creator instead

// ---------- one-time codes ----------
async function makeCode(usr, kind, payload = null) {
  const code = String(crypto.randomInt(1e5, 1e6));
  await q("INSERT INTO codes VALUES($1,$2,$3,$4,0,now()+interval '10 minutes') ON CONFLICT(usr,kind) DO UPDATE SET hash=$3,payload=$4,tries=0,exp=excluded.exp", [usr, kind, sha(usr + kind + code), payload]);
  return code;
}
async function useCode(usr, kind, code) {
  const c = await one('UPDATE codes SET tries=tries+1 WHERE usr=$1 AND kind=$2 AND exp>now() AND tries<5 RETURNING hash,payload', [usr, kind]);
  if (!c || c.hash !== sha(usr + kind + String(code || '').trim())) no('That code is wrong or expired.');
  await q('DELETE FROM codes WHERE usr=$1 AND kind=$2', [usr, kind]); return c;
}
const sendCode = (u, code, subject, title) => mail.send(u.email, subject, title, `<p>Enter this code on Endriome. It works for 10 minutes.</p>${mail.code(code)}`, `Your code is ${code}. It works for 10 minutes.`);
const siteUrl = req => (E.BASE_URL || E.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

// ---------- app ----------
const app = express();
app.set('trust proxy', 1); app.disable('x-powered-by');
// GIF finder: KLIPY's rules say each person's own browser searches and loads GIFs straight from KLIPY, and no copies are kept. So only the link is saved here.
const gifKey = E.KLIPY_KEY || '', gifSrc = ' https://static.klipy.com https://static1.klipy.com https://static2.klipy.com';
const gifLink = u => { if (!u) return null; if (typeof u !== 'string' || u.length > 400 || !/^https:\/\/static[12]?\.klipy\.com\/[\w\-./%]+(\?[\w=&.%-]*)?$/.test(u)) no('Pick a GIF from the list.'); return u; };
const mediaSrc = media.r2on ? ' ' + new URL(media.r2url).origin : '';
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Permissions-Policy': 'camera=(self),microphone=(self)',
    'Content-Security-Policy': `default-src 'self';style-src 'self' 'unsafe-inline';img-src 'self' data: blob:${mediaSrc}${gifSrc};connect-src 'self'${gifKey ? ' https://api.klipy.com' : ''};media-src 'self' blob:${mediaSrc};frame-ancestors 'none';base-uri 'none';form-action 'self'` });
  next();
});
app.get('/healthz', (req, res) => res.send('ok'));
const api = express.Router();
api.use(express.json({ limit: '200kb' }));
api.use((req, res, next) => { if (req.path.startsWith('/media/')) return next(); res.set('Cache-Control', 'no-store'); next(); });

const cookie = (req, name) => (new RegExp('(?:^|; )' + name + '=([^;]+)').exec(req.headers.cookie || '') || [])[1];
const setCookie = (req, res, v, age) => res.append('Set-Cookie', `endriome_sid=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${req.secure ? '; Secure' : ''}`);
async function signIn(req, res, id) { const t = crypto.randomBytes(32).toString('hex'); await q('INSERT INTO sessions VALUES($1,$2)', [sha(t), id]); setCookie(req, res, t, 90 * 86400); }
api.use((req, res, next) => (async () => {
  req.me = null; const t = cookie(req, 'endriome_sid'); if (!t) return;
  const u = await one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.usr WHERE s.hash=$1', [sha(t)]); if (!u) return;
  u.settings = { ...DEFAULTS, ...u.settings }; u.sid = sha(t);
  u.restr = await q('SELECT id,kind,until,reason FROM restr WHERE usr=$1 AND (until IS NULL OR until>now()) ORDER BY id', [u.id]); req.me = u;
})().then(() => next(), next));
api.use((req, res, next) => { const w = req.me && req.me.restr.find(r => r.kind === 'blocked'); if (w && !['/me', '/logout'].includes(req.path)) return res.status(403).json({ error: 'Your account is blocked.', blocked: true }); next(); });
// Terms of Service. Every saved version is kept, and the newest one is the active one. Nobody signed in can use the site until they agree to it.
let terms = { id: 0, body: '', created: null };
const loadTerms = async () => { terms = await one('SELECT id,body,created FROM terms ORDER BY id DESC LIMIT 1') || await one('INSERT INTO terms(body) VALUES($1) RETURNING id,body,created', [require('fs').readFileSync(require('path').join(__dirname, 'lib/terms.txt'), 'utf8').trim()]); };
const TERMS_FREE = ['/me', '/logout', '/me/delete', '/terms', '/terms/agree', '/subjects', '/live'];
api.use((req, res, next) => { if (req.me && req.me.terms !== terms.id && !TERMS_FREE.includes(req.path) && !req.path.startsWith('/media/')) return res.status(403).json({ error: 'Agree to the Terms of Service to keep using Endriome.', terms: true }); next(); });
api.get('/terms', h(async () => terms));
const need = (req, res, next) => req.me ? next() : res.status(401).json({ error: 'Create an account or sign in to do that.' });
const staff = (req, res, next) => isStaff(req.me) ? next() : res.status(403).json({ error: 'Only staff can do that.' });
const can = kind => (req, res, next) => { if (!req.me) return need(req, res, next); const r = req.me.restr.find(x => x.kind === kind); if (r) return res.status(403).json({ error: `Staff turned off ${{ comments: 'commenting', posting: 'posting', chat: 'chat', stories: 'stories', likes: 'likes', follows: 'following' }[kind]} on your account until ${new Date(r.until).toUTCString().slice(0, 22)} UTC.` }); next(); };
const getVideo = async (req, id) => await one(`${VIDEO} WHERE v.id=$2 AND ${vis(req)}`, [uid(req), +id || 0]) || no('That video is gone or private.', 404);

// ---------- sign up and sign in ----------
const mustUser = u => { if (!nameOk(u)) no('Usernames are 3 to 21 characters: letters, numbers and - _ . ( )'); };
const mustDisplay = d => { if (len(d) < 1 || len(d) > 24 || !d.trim()) no('Display names are 1 to 24 characters.'); };
const mustPass = p => { if (typeof p !== 'string' || p.length < 8 || p.length > 200) no('Use at least 8 characters for your password.'); };
const taken = async (u, id = 0) => RESERVED.includes(u.toLowerCase()) || !!(await one('SELECT 1 x FROM users WHERE uname_lc=$1 AND id<>$2', [u.toLowerCase(), id]));
api.get('/subjects', (req, res) => res.json(SUBJ));
api.get('/username', h(async req => { mustUser(req.query.u); return { ok: !(await taken(req.query.u)) }; }));
api.post('/terms/agree', need, h(async req => { if (+req.body.id !== terms.id) no('The terms were just updated. Read the new version first.', 409); await q('UPDATE users SET terms=$2 WHERE id=$1', [req.me.id, terms.id]); return OK; }));
api.post('/signup', h(async (req, res) => {
  const { username, display, password, confirm, subjects, theme } = req.body;
  mustUser(username); mustDisplay(String(display || '')); mustPass(password); if (password !== confirm) no('The two passwords do not match.');
  if (!Array.isArray(subjects) || subjects.length !== 6 || new Set(subjects).size !== 6 || subjects.some(s => !Object.hasOwn(SUBJ, s))) no('Pick exactly 6 subjects.');
  if (+req.body.terms !== terms.id) no(req.body.terms ? 'The terms were just updated. Read the new version, then agree to it.' : 'Agree to the Terms of Service first.');
  if (await taken(username)) no('That username is taken.'); limit('signup' + req.ip, 8, 36e5);
  const u = await one('INSERT INTO users(username,uname_lc,display,pass,subjects,theme,terms) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id', [username, username.toLowerCase(), display, await hashPass(password), subjects, theme === 'light' ? 'light' : 'dark', terms.id]);
  if (!u) no('That username is taken.'); await signIn(req, res, u.id); return OK;
}));
const pending = new Map(); // sign-ins waiting for an emailed code
api.post('/login', h(async (req, res) => {
  const name = String(req.body.username || '').trim().toLowerCase(); limit('login' + req.ip, 30, 9e5); limit('login' + name, 12, 9e5);
  const u = await one('SELECT * FROM users WHERE uname_lc=$1', [name]);
  if (!u || !(await checkPass(req.body.password, u.pass))) no('Wrong username or password.', 401);
  if (u.settings.twostep && u.verified && u.email) {
    await sendCode(u, await makeCode(u.id, 'login'), 'Your Endriome sign-in code', 'Sign in to Endriome');
    const t = crypto.randomBytes(24).toString('hex'); pending.set(t, u.id); setTimeout(() => pending.delete(t), 6e5).unref();
    return { twostep: t };
  }
  await signIn(req, res, u.id); return OK;
}));
api.post('/login/code', h(async (req, res) => { const id = pending.get(req.body.ticket) || no('That took too long. Sign in again.', 401); await useCode(id, 'login', req.body.code); pending.delete(req.body.ticket); await signIn(req, res, id); return OK; }));
api.post('/logout', h(async (req, res) => { if (req.me) await q('DELETE FROM sessions WHERE hash=$1', [req.me.sid]); setCookie(req, res, '', 0); return OK; }));
api.post('/forgot', h(async req => {
  limit('forgot' + req.ip, 5, 36e5); const u = await one('SELECT id,email,verified FROM users WHERE uname_lc=$1', [String(req.body.username || '').trim().toLowerCase()]);
  if (u && u.verified) await sendCode(u, await makeCode(u.id, 'reset'), 'Reset your Endriome password', 'Reset your password'); return OK;
}));
api.post('/reset', h(async (req, res) => {
  limit('reset' + req.ip, 10, 36e5); mustPass(req.body.password); const u = await one('SELECT id FROM users WHERE uname_lc=$1', [String(req.body.username || '').trim().toLowerCase()]) || no('That code is wrong or expired.');
  await useCode(u.id, 'reset', req.body.code); await q('UPDATE users SET pass=$1 WHERE id=$2', [await hashPass(req.body.password), u.id]); await q('DELETE FROM sessions WHERE usr=$1', [u.id]); await signIn(req, res, u.id); return OK;
}));

// ---------- my account ----------
api.get('/me', h(async req => {
  const u = req.me; if (!u) return null;
  const x = await one(`SELECT ${USER('u')} me,(SELECT key FROM media WHERE id=u.banner) banner,(SELECT count(*)::int FROM notifs WHERE usr=u.id AND NOT seen) unread,
    (SELECT count(*)::int FROM members m WHERE m.usr=u.id AND (m.status='pending' OR EXISTS(SELECT 1 FROM messages x WHERE x.thread=m.thread AND x.id>m.last_read AND x.sender<>u.id))) chats,
    (SELECT coalesce(json_agg(json_build_object('id',id,'label',label,'color',color) ORDER BY id),'[]') FROM badges WHERE usr=u.id) badges FROM users u WHERE u.id=$1`, [u.id]);
  return { ...x.me, banner: x.banner, bio: u.bio, email: u.email, pending_email: u.pending_email, theme: u.theme, subjects: u.subjects, settings: u.settings, staff: isStaff(u), admin: u.is_admin, badges: x.badges, badge_id: u.badge, unread: x.unread, chats: x.chats, restr: u.restr, terms_ok: u.terms === terms.id, terms_before: u.terms > 0,
    username_next: u.uname_at && +new Date(u.uname_at) + TWO_WEEKS, bio_next: u.bio_at && +new Date(u.bio_at) + TWO_WEEKS, max_mb: Math.round(media.maxBytes / 1048576), gif_key: gifKey, gif_id: sha('gif' + u.id + (E.DATABASE_URL || '')).slice(0, 32) };
}));
api.put('/me/theme', need, h(async req => { await q('UPDATE users SET theme=$1 WHERE id=$2', [req.body.theme === 'light' ? 'light' : 'dark', req.me.id]); return OK; }));
api.put('/me/subjects', need, h(async req => { const s = req.body.subjects; if (!Array.isArray(s) || new Set(s).size !== 6 || s.length !== 6 || s.some(x => !Object.hasOwn(SUBJ, x))) no('Pick exactly 6 subjects.'); await q('UPDATE users SET subjects=$1 WHERE id=$2', [s, req.me.id]); return OK; }));
api.put('/me/settings', need, h(async req => {
  const s = { ...req.me.settings }, who = ['everyone', 'followers', 'friends'], picks = { videos_vis: who, story_vis: who, safety: ['auto', 'ask', 'off'] };
  for (const [k, v] of Object.entries(req.body)) {
    if (picks[k]) { if (!picks[k].includes(v)) no('That option does not exist.'); s[k] = v; }
    else if (typeof DEFAULTS[k] === 'boolean' && typeof v === 'boolean') { if (k === 'twostep' && v && !req.me.verified) no('Verify your email first, in Site Settings.'); s[k] = v; }
  }
  await q('UPDATE users SET settings=$1 WHERE id=$2', [s, req.me.id]); return s;
}));
const myMedia = async (req, id, kind) => { const m = await one('SELECT id,mime FROM media WHERE id=$1 AND owner=$2', [+id || 0, req.me.id]); if (!m || !m.mime.startsWith(kind)) no(kind === 'video/' ? 'Choose a video.' : 'Choose a picture.'); return m; };
api.put('/me/profile', need, h(async req => {
  const u = req.me, b = req.body, set = {};
  if (b.display !== undefined && b.display !== u.display) { mustDisplay(String(b.display)); set.display = b.display; }
  if (b.pfp !== undefined) set.pfp = b.pfp === null ? null : (await myMedia(req, b.pfp, 'image/')).id;
  if (b.banner !== undefined) set.banner = b.banner === null ? null : (await myMedia(req, b.banner, 'image/')).id;
  if (b.bio !== undefined && b.bio !== u.bio) { if (u.bio_at && Date.now() - new Date(u.bio_at) < TWO_WEEKS) no('You can change your bio once every 2 weeks.'); if (len(b.bio) > 200) no('Bios can be up to 200 characters.'); set.bio = b.bio; set.bio_at = new Date(); }
  if (b.username !== undefined && b.username !== u.username) {
    if (u.is_admin) no('The Endriome account keeps its username.'); if (u.uname_at && Date.now() - new Date(u.uname_at) < TWO_WEEKS) no('You can change your username once every 2 weeks.');
    mustUser(b.username); if (await taken(b.username, u.id)) no('That username is taken.'); set.username = b.username; set.uname_lc = b.username.toLowerCase(); set.uname_at = new Date();
  }
  const k = Object.keys(set); if (k.length) await q(`UPDATE users SET ${k.map((x, i) => `${x}=$${i + 2}`).join(',')} WHERE id=$1`, [u.id, ...Object.values(set)]); return OK;
}));
api.put('/me/badge', need, h(async req => {
  const id = req.body.id; if (id !== null && !(await one('SELECT 1 x FROM badges WHERE id=$1 AND usr=$2', [+id || 0, req.me.id]))) no('You do not have that badge.');
  await q('UPDATE users SET badge=$1,settings=$2 WHERE id=$3', [id, { ...req.me.settings, no_badge: id === null }, req.me.id]); return OK;
}));
api.post('/me/email', need, h(async req => { // first email, or a change that was confirmed with a code sent to the old one
  const email = str(req.body.email, 200).toLowerCase(); if (!/^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(email)) no('Enter a real email address.');
  limit('email' + req.me.id, 6, 36e5);
  if (req.me.verified) await useCode(req.me.id, 'account', req.body.code);
  if (await one('SELECT 1 x FROM users WHERE email=$1 AND verified AND id<>$2', [email, req.me.id])) no('Another account already uses that email.');
  const t = crypto.randomBytes(24).toString('hex'); await q('UPDATE users SET pending_email=$1,verify_token=$2 WHERE id=$3', [email, sha(t), req.me.id]);
  const link = `${siteUrl(req)}/verify/${t}`;
  const sent = await mail.send(email, 'Verify your Endriome account', 'Verify your account', `<p>Hi @${req.me.username.replace(/[<>&"]/g, '')}, confirm this is your email to finish verifying your account.</p><p>${mail.button(link, 'Verify my account')}</p>`, `Open this link to verify your account: ${link}`);
  return { sent };
}));
api.post('/verify', h(async req => {
  const u = await one('SELECT id,pending_email FROM users WHERE verify_token=$1', [sha(String(req.body.token || ''))]) || no('This link was already used or is out of date.');
  if (await one('SELECT 1 x FROM users WHERE email=$1 AND verified AND id<>$2', [u.pending_email, u.id])) no('Another account already uses that email.');
  await q('UPDATE users SET email=pending_email,pending_email=NULL,verified=true,verify_token=NULL WHERE id=$1', [u.id]); return OK;
}));
api.post('/me/code', need, h(async req => { if (!req.me.verified) no('Verify your email first, in Site Settings.'); limit('code' + req.me.id, 5, 36e5); return { sent: await sendCode(req.me, await makeCode(req.me.id, 'account'), 'Your Endriome security code', 'Confirm it is you') }; }));
api.put('/me/password', need, h(async req => {
  if (!req.me.verified) no('Verify your email first, in Site Settings.'); mustPass(req.body.password); await useCode(req.me.id, 'account', req.body.code);
  await q('UPDATE users SET pass=$1 WHERE id=$2', [await hashPass(req.body.password), req.me.id]); await q('DELETE FROM sessions WHERE usr=$1 AND hash<>$2', [req.me.id, req.me.sid]); return OK;
}));
api.post('/me/delete', need, h(async (req, res) => { if (req.me.is_admin) no('The Endriome account cannot be deleted.'); limit('del' + req.me.id, 5, 36e5); if (!(await checkPass(req.body.password, req.me.pass))) no('Wrong password.'); await q('DELETE FROM users WHERE id=$1', [req.me.id]); setCookie(req, res, '', 0); return OK; }));

// ---------- files ----------
api.post('/media', need, h(async req => { limit('up' + req.me.id, 80, 36e5); return media.save(req, req.me.id); }));
api.get('/media/:key', h((req, res) => media.serve(req, res)));

// ---------- discover ----------
const people = (req, rows) => rows.map(r => person(req, r.user));
api.get('/tags/top', h(() => q('SELECT t tag,count(*)::int n FROM videos,unnest(tags) t GROUP BY t ORDER BY n DESC,t LIMIT 50').then(r => r.filter(t => !flag(t.tag)))));
api.get('/tags/count', h(async req => { const tag = tagsOf(req.query.tag)[0]; return tag ? { tag, n: (await one('SELECT count(*)::int n FROM videos WHERE tags @> ARRAY[$1]::text[]', [tag])).n } : { n: 0 }; }));
api.get('/discover', h(async req => ({
  tags: (await q("SELECT t tag,count(*)::int n,sum(v.views)::int views FROM videos v,unnest(tags) t WHERE NOT followers_only GROUP BY t ORDER BY count(*) FILTER(WHERE created>now()-interval '7 days') DESC,n DESC,t LIMIT 12")).filter(t => !flag(t.tag)).slice(0, 8),
  creators: people(req, await q(`SELECT ${USER('u')} "user" FROM users u WHERE u.id<>$1 AND NOT EXISTS(SELECT 1 FROM follows WHERE follower=$1 AND followee=u.id) ORDER BY (SELECT count(*) FROM follows WHERE followee=u.id) DESC,u.id DESC LIMIT 5`, [uid(req)])),
  stories: req.me ? people(req, await q(`SELECT ${USER('u')} "user" FROM follows f JOIN users u ON u.id=f.followee LEFT JOIN follows b ON b.follower=u.id AND b.followee=$1 WHERE f.follower=$1 AND (coalesce(u.settings->>'story_vis','everyone')<>'friends' OR b.follower IS NOT NULL) AND EXISTS(SELECT 1 FROM stories s WHERE s.usr=u.id AND s.created>=date_trunc('month',now())) ORDER BY (SELECT max(id) FROM stories WHERE usr=u.id) DESC LIMIT 20`, [req.me.id])) : []
})));
api.get('/search/users', h(async req => people(req, await q(`SELECT ${USER('u')} "user" FROM users u WHERE u.username ILIKE $1 OR u.display ILIKE $1 ORDER BY (SELECT count(*) FROM follows WHERE followee=u.id) DESC,u.username LIMIT 30`, ['%' + str(req.query.q, 60).replace(/^@/, '').replace(/[%_\\]/g, '\\$&') + '%'])).filter(u => !(u.hidden && mode(req) === 'auto'))));
api.get('/search/videos', h(async req => {
  const s = str(req.query.q, 100), subj = Object.hasOwn(SUBJ, req.query.subject || '') ? SUBJ[req.query.subject] : null;
  if (!s && !subj) return [];
  return videos(req, await q(`${VIDEO} WHERE ${vis(req)} AND (($2<>'' AND v.title ILIKE $2) OR v.tags && $3::text[]) ORDER BY v.created DESC LIMIT 60`, [uid(req), s && !s.startsWith('#') ? '%' + s.replace(/[%_\\]/g, '\\$&') + '%' : '', subj || tagsOf(s)]));
}));

// ---------- the feed ----------
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1)), clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const TAG_SUBJ = {}; for (const [s, ts] of Object.entries(SUBJ)) ts.forEach(t => (TAG_SUBJ[t] ||= []).push(s));
api.post('/feed', h(async req => {
  const me = uid(req), skip = (Array.isArray(req.body.skip) ? req.body.skip : []).map(Number).filter(Number.isInteger).slice(-2000), tab = req.body.tab;
  const base = `${VIDEO} WHERE ${vis(req)} AND NOT(v.id=ANY($2::int[]))`;
  if (tab === 'following') return req.me ? videos(req, await q(`${base} AND f1.follower IS NOT NULL ORDER BY v.created DESC LIMIT 12`, [me, skip])) : [];
  if (tab === 'trending') return videos(req, await q(`SELECT * FROM (${base}) z ORDER BY (likes*3+comments*4+views*0.5+1)/power(extract(epoch FROM now()-created)/3600+4,1.1) DESC LIMIT 12`, [me, skip]));
  let pool = videos(req, await q(`${base} AND v.owner<>$1 ORDER BY v.created DESC LIMIT 400`, [me, skip]));
  if (!pool.length && me) pool = videos(req, await q(`${base} ORDER BY v.created DESC LIMIT 100`, [me, skip])); // only your own videos are left
  if (!req.me) return pool.map(v => ({ v, s: Math.random() * 2 + Math.log2(2 + v.likes) + 3 / (1 + (Date.now() - v.created) / DAY) })).sort((a, b) => b.s - a.s).slice(0, 12).map(x => x.v);
  const tag = {}, subj = {}, creator = {}, seen = new Set((await q('SELECT video FROM views WHERE usr=$1', [me])).map(r => r.video));
  for (const r of await q('SELECT tag,score FROM tag_scores WHERE usr=$1', [me])) { tag[r.tag] = r.score; (TAG_SUBJ[r.tag] || []).forEach(s => subj[s] = (subj[s] || 0) + r.score); }
  for (const r of await q('SELECT creator,score FROM creator_scores WHERE usr=$1', [me])) creator[r.creator] = r.score;
  const tagged = [], plain = [];
  for (const v of pool) {
    const age = (Date.now() - v.created) / 36e5; let s = 3 + Math.random() * 1.5 + 3 / (1 + age / 24) + clamp(creator[v.owner] || 0, -4, 10) * .8;
    for (const x of new Set(v.tags.flatMap(t => TAG_SUBJ[t] || []))) s += (req.me.subjects.includes(x) ? 2.5 : 0) + clamp(subj[x] || 0, -5, 15) * .12; // major groups
    for (const t of v.tags) s += clamp(tag[t] || 0, -4, 10) * .6;                                                                              // every tag is its own minor group
    if (v.user.verified && age < 2) s += Math.abs(s) * .2;                                                                                     // verified creators: +20% for 2 hours
    if (seen.has(v.id)) s -= 12;
    (v.tags.length ? tagged : plain).push({ v, s });
  }
  const order = a => a.sort((x, y) => y.s - x.s).map(x => x.v), T = order(tagged), P = order(plain);
  if (!T.length) return P.slice(0, 12); // nothing tagged to show, so use untagged videos
  const out = T.slice(0, 12); let at = Math.max(0, rnd(6, 12) - clamp(+req.body.since || 0, 0, 12)); // 1 untagged video after every 6 to 12
  while (at <= out.length && P.length) { out.splice(at, 0, { ...P.shift(), wild: true }); at += rnd(6, 12) + 1; }
  return out;
}));

// ---------- videos ----------
api.post('/videos', can('posting'), h(async req => {
  const b = req.body, pics = Array.isArray(b.slides) ? b.slides : null, secs = pics ? clamp(+b.secs || 4, 2, 10) : null, d = pics ? pics.length * secs : +b.duration, title = str(b.title, 101); if (!title) no('Give your post a name.'); if (len(title) > 100) no('Names can be up to 100 characters.');
  if (pics && (pics.length < 1 || pics.length > 20)) no('Slideshows hold 1 to 20 pictures.');
  if (!pics && !(d >= 2 && d <= 560.5)) no('Videos must be 2 to 560 seconds long.');
  const slides = pics && []; if (pics) for (const x of pics) slides.push((await myMedia(req, x, 'image/')).id);
  const m = pics ? null : await myMedia(req, b.media, 'video/'), t = b.thumb ? await myMedia(req, b.thumb, 'image/') : null;
  return one('INSERT INTO videos(owner,media,thumb,title,descr,tags,comments_on,followers_only,duration,slides,secs) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id', [req.me.id, m && m.id, t ? t.id : slides && slides[0], title, str(b.descr, 2000), tagsOf(b.tags), b.comments_on !== false, b.followers_only === true, d, slides, secs]);
}));
api.get('/videos/:id', h(async req => videos(req, [await getVideo(req, req.params.id)])[0] || no('Safety Mode is hiding this video.', 403)));
api.put('/videos/:id', need, h(async req => {
  const b = req.body, v = await getVideo(req, req.params.id); if (v.owner !== req.me.id) no('Only the creator can edit this.', 403); const title = str(b.title, 100); if (!title) no('Give your video a name.');
  await q('UPDATE videos SET title=$2,descr=$3,tags=$4,comments_on=$5,followers_only=$6 WHERE id=$1', [v.id, title, str(b.descr, 2000), tagsOf(b.tags), !!b.comments_on, !!b.followers_only]); return getVideo(req, v.id);
}));
api.delete('/videos/:id', need, h(async req => { const v = await getVideo(req, req.params.id); if (v.owner !== req.me.id && !isStaff(req.me)) no('Only the creator can delete this.', 403); await q('DELETE FROM videos WHERE id=$1', [v.id]); return OK; }));
api.post('/videos/:id/react', can('likes'), h(async req => {
  const v = await getVideo(req, req.params.id), val = req.body.val === -1 ? -1 : 1, next = v.mine === val ? 0 : val;
  if (next) await q('INSERT INTO reactions VALUES($1,$2,$3) ON CONFLICT(usr,video) DO UPDATE SET val=$3', [req.me.id, v.id, next]); else await q('DELETE FROM reactions WHERE usr=$1 AND video=$2', [req.me.id, v.id]);
  await learn(req.me.id, v, (next - (v.mine || 0)) * 2);
  return one('SELECT count(*) FILTER(WHERE val=1)::int likes,count(*) FILTER(WHERE val=-1)::int dislikes,coalesce(max(val) FILTER(WHERE usr=$2),0) mine FROM reactions WHERE video=$1', [v.id, req.me.id]);
}));
api.post('/videos/:id/view', h(async req => {
  const v = await getVideo(req, req.params.id), pct = clamp(+req.body.pct || 0, 0, 1), k = (uid(req) || req.ip) + ':' + v.id;
  if (!seenBy.has(k)) { seenBy.set(k, Date.now()); await q('UPDATE videos SET views=views+1 WHERE id=$1', [v.id]); }
  if (req.me && v.owner !== req.me.id) {
    await q('INSERT INTO views(usr,video,pct) VALUES($1,$2,$3) ON CONFLICT(usr,video) DO UPDATE SET pct=greatest(views.pct,$3)', [req.me.id, v.id, pct]);
    if (await one('UPDATE views SET counted=true WHERE usr=$1 AND video=$2 AND pct>=0.65 AND NOT counted RETURNING 1 x', [req.me.id, v.id])) await learn(req.me.id, v, 1);
  }
  return OK;
}));

// ---------- comments ----------
api.get('/videos/:id/comments', h(async req => {
  const v = await getVideo(req, req.params.id);
  const rows = await q(`SELECT c.id,c.body,c.pinned,c.parent,c.created,c.usr,c.gif,k.key media,${USER('u')} "user",(SELECT count(*)::int FROM comment_likes l WHERE l.comment=c.id) likes,EXISTS(SELECT 1 FROM comment_likes l WHERE l.comment=c.id AND l.usr=$2) mine FROM comments c JOIN users u ON u.id=c.usr LEFT JOIN media k ON k.id=c.media WHERE c.video=$1 ORDER BY c.pinned DESC,likes DESC,c.id DESC LIMIT 500`, [v.id, uid(req)]);
  return rows.filter(c => { person(req, c.user); return textField(req, c, 'body', c.usr); });
}));
api.post('/videos/:id/comments', can('comments'), h(async req => {
  const v = await getVideo(req, req.params.id), body = str(req.body.body, 501); if (!v.comments_on) no('The creator turned comments off.', 403); const gif = gifLink(req.body.gif); if (!body && !req.body.media && !gif) no('Write something first.'); if (len(body) > 500) no('Comments can be up to 500 characters.');
  limit('com' + req.me.id, 30, 3e5); let parent = null;
  if (req.body.parent) { const p = await one('SELECT id,parent FROM comments WHERE id=$1 AND video=$2', [+req.body.parent, v.id]); if (!p) no('That comment is gone.'); parent = p.parent || p.id; }
  const pic = req.body.media ? (await myMedia(req, req.body.media, 'image/')).id : null; if (pic && (await one('SELECT size::int size FROM media WHERE id=$1', [pic])).size > 5 * 1048576) no('Photos and GIFs in comments can be up to 5 MB.');
  const first = !(await one('SELECT 1 x FROM comments WHERE usr=$1 AND video=$2', [req.me.id, v.id]));
  const c = await one('INSERT INTO comments(video,usr,body,parent,media,gif) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [v.id, req.me.id, body, parent, pic, pic ? null : gif]); if (first) await learn(req.me.id, v, 2);
  const ask = ai.question(body); if (ask === null || !RIO) return c;
  return { ...c, rio: askRio(req, ask, 400, async a => { if (!(await one('SELECT 1 x FROM comments WHERE id=$1', [c.id]))) return; await q('INSERT INTO comments(video,usr,body,parent) VALUES($1,$2,$3,$4)', [v.id, RIO, a, parent || c.id]); push(req.me.id, 'comments', { video: v.id }); await notify(req.me.id, 'rio', 'answered your question', { actor: RIO, video: v.id }); }) };
}));
const getComment = async id => await one('SELECT c.*,v.owner,v.title FROM comments c JOIN videos v ON v.id=c.video WHERE c.id=$1', [+id || 0]) || no('That comment is gone.', 404);
api.post('/comments/:id/like', can('likes'), h(async req => {
  const c = await getComment(req.params.id); await getVideo(req, c.video);
  const off = await one('DELETE FROM comment_likes WHERE usr=$1 AND comment=$2 RETURNING 1 x', [req.me.id, c.id]); if (!off) await q('INSERT INTO comment_likes VALUES($1,$2) ON CONFLICT DO NOTHING', [req.me.id, c.id]);
  const { n } = await one('SELECT count(*)::int n FROM comment_likes WHERE comment=$1', [c.id]); let m = 100; while (m * 10 <= n) m *= 10; // 100, 1000, 10000...
  if (n >= 100 && await one('UPDATE comments SET milestone=$2 WHERE id=$1 AND milestone<$2 RETURNING 1 x', [c.id, m])) {
    await notify(c.usr, 'milestone', `Your comment reached ${m.toLocaleString('en-US')} likes`, { video: c.video });
    if (c.owner !== c.usr) await notify(c.owner, 'vmilestone', `A comment on "${c.title}" reached ${m.toLocaleString('en-US')} likes`, { video: c.video });
  }
  return { mine: !off, likes: n };
}));
api.post('/comments/:id/pin', need, h(async req => { const c = await getComment(req.params.id); if (c.owner !== req.me.id) no('Only the creator of the video can pin comments.', 403); if (c.parent) no('Replies cannot be pinned.'); await q('UPDATE comments SET pinned=(id=$2 AND NOT pinned) WHERE video=$1', [c.video, c.id]); return OK; }));
api.delete('/comments/:id', need, h(async req => { const c = await getComment(req.params.id); if (![c.usr, c.owner].includes(req.me.id) && !isStaff(req.me)) no('You cannot delete that comment.', 403); await q('DELETE FROM comments WHERE id=$1', [c.id]); return OK; }));

// ---------- profiles, follows, stories ----------
api.get('/users/:name', h(async req => {
  const u = await one(`SELECT u.id,u.settings,u.bio,u.created,(SELECT key FROM media WHERE id=u.banner) banner,${USER('u')} "user",(SELECT count(*)::int FROM follows WHERE followee=u.id) followers,(SELECT count(*)::int FROM follows WHERE follower=u.id) follows,(SELECT count(*)::int FROM reactions r JOIN videos v ON v.id=r.video WHERE v.owner=u.id AND r.val=1) likes,(SELECT count(*)::int FROM stories s WHERE s.usr=u.id AND s.created>=date_trunc('month',now())) stories FROM users u WHERE u.uname_lc=$1`, [req.params.name.toLowerCase()]) || no('No account has that username.', 404);
  const rel = await relation(uid(req), u.id), s = { ...DEFAULTS, ...u.settings }, self = u.id === uid(req), p = person(req, u.user), o = { bio: u.bio };
  if (!textField(req, o, 'bio', u.id)) { o.bio = ''; o.bio_hidden = true; }
  const open = isStaff(req.me) || allowed(s.videos_vis, rel, self);
  return { ...p, ...o, banner: u.banner, created: u.created, followers: u.followers, follows: u.follows, likes: u.likes, following: rel.f1, follows_me: rel.f2, story: u.stories > 0 && allowed(s.story_vis, rel, self), locked: open ? null : s.videos_vis, videos: open ? videos(req, await q(`${VIDEO} WHERE ${vis(req)} AND v.owner=$2 ORDER BY v.id DESC LIMIT 200`, [uid(req), u.id])) : [] };
}));
api.get('/me/liked', need, h(async req => videos(req, await q(`${VIDEO} JOIN reactions lk ON lk.video=v.id AND lk.usr=$1 AND lk.val=1 WHERE ${vis(req)} ORDER BY v.id DESC LIMIT 200`, [req.me.id]))));
api.get('/users/:id/list/:which', h(async req => { const [a, b] = req.params.which === 'followers' ? ['follower', 'followee'] : ['followee', 'follower']; return people(req, await q(`SELECT ${USER('u')} "user" FROM follows f JOIN users u ON u.id=f.${a} WHERE f.${b}=$1 ORDER BY u.username LIMIT 300`, [+req.params.id || 0])); }));
api.post('/users/:id/follow', can('follows'), h(async req => {
  const id = +req.params.id || 0; if (id === req.me.id) no('You cannot follow yourself.'); if (!(await one('SELECT 1 x FROM users WHERE id=$1', [id]))) no('That account is gone.', 404); limit('fol' + req.me.id, 120, 36e5);
  if (await one('DELETE FROM follows WHERE follower=$1 AND followee=$2 RETURNING 1 x', [req.me.id, id])) { if (id === RIO) await q('DELETE FROM follows WHERE follower=$1 AND followee=$2', [id, req.me.id]); return { following: false, friends: false }; }
  await q('INSERT INTO follows VALUES($1,$2) ON CONFLICT DO NOTHING', [req.me.id, id]); if (id === RIO) { await q('INSERT INTO follows VALUES($1,$2) ON CONFLICT DO NOTHING', [id, req.me.id]); return { following: true, friends: true }; } const fr = await friends(req.me.id, id);
  await notify(id, fr ? 'friend' : 'follow', fr ? 'followed you back. You are friends now, so you can chat.' : 'followed you', { actor: req.me.id }); return { following: true, friends: fr };
}));
api.get('/users/:id/story', h(async req => {
  const id = +req.params.id || 0, u = await one('SELECT settings FROM users WHERE id=$1', [id]); if (!u || !allowed({ ...DEFAULTS, ...u.settings }.story_vis, await relation(uid(req), id), id === uid(req))) return [];
  return q("SELECT s.id,s.kind,s.duration,s.created,m.key media FROM stories s JOIN media m ON m.id=s.media WHERE s.usr=$1 AND s.created>=date_trunc('month',now()) ORDER BY s.id", [id]);
}));
api.post('/story', can('stories'), h(async req => {
  if ((await one("SELECT count(*)::int n FROM stories WHERE usr=$1 AND created>=date_trunc('month',now())", [req.me.id])).n >= 4) no('Your story is full. Remove something to add more.');
  const kind = req.body.kind === 'video' ? 'video' : 'image', d = +req.body.duration; if (kind === 'video' && !(d >= .95 && d <= 10.5)) no('Story videos must be 1 to 10 seconds long.');
  const m = await myMedia(req, req.body.media, kind + '/'); await q('INSERT INTO stories(usr,media,kind,duration) VALUES($1,$2,$3,$4)', [req.me.id, m.id, kind, kind === 'video' ? d : 5]); return OK;
}));
api.delete('/story/:id', need, h(async req => { await q('DELETE FROM stories WHERE id=$1 AND usr=$2', [+req.params.id || 0, req.me.id]); return OK; }));

// ---------- chat ----------
const memberOf = async (req, st = 'active') => await one('SELECT t.*,m.status FROM threads t JOIN members m ON m.thread=t.id AND m.usr=$2 AND m.status=$3 WHERE t.id=$1', [+req.params.id || 0, req.me.id, st]) || no('You are not in that chat.', 403);
const tell = async (thread, type, data) => { for (const m of await q("SELECT usr FROM members WHERE thread=$1 AND status='active'", [thread])) push(m.usr, type, { thread, ...data }); };
api.get('/friends', need, h(async req => people(req, await q(`SELECT ${USER('u')} "user" FROM follows a JOIN follows b ON b.follower=a.followee AND b.followee=a.follower JOIN users u ON u.id=a.followee WHERE a.follower=$1 ORDER BY u.display`, [req.me.id]))));
api.get('/chats', need, h(async req => {
  const rows = await q(`SELECT t.id,t.kind,t.name,t.owner,t.last_at,m.status,(SELECT json_agg(${USER('u')} ORDER BY u.id) FROM members x JOIN users u ON u.id=x.usr WHERE x.thread=t.id AND x.status='active' AND x.usr<>$1) people,
    (SELECT json_build_object('body',body,'sender',sender,'media',media,'gif',gif,'video',video,'kind',kind) FROM messages x WHERE x.thread=t.id ORDER BY id DESC LIMIT 1) last,(SELECT count(*)::int FROM messages x WHERE x.thread=t.id AND x.id>m.last_read AND x.sender<>$1) unread FROM threads t JOIN members m ON m.thread=t.id AND m.usr=$1 ORDER BY t.last_at DESC`, [req.me.id]);
  return rows.map(t => { (t.people || []).forEach(p => person(req, p)); t.call = rooms.has(t.id) ? rooms.get(t.id).peers.size : 0; if (t.last) { const l = t.last; t.last = { mine: l.sender === req.me.id && l.kind !== 'call', text: l.video ? 'Shared a video' : l.media ? 'Sent a picture' : l.gif && !l.body ? 'Sent a GIF' : !(mode(req) === 'off' || l.sender === req.me.id) && flag(l.body) ? 'Hidden by Safety Mode' : l.body }; } return t; });
}));
api.post('/chats/dm', can('chat'), h(async req => {
  const o = +req.body.user || 0; if (!(await friends(req.me.id, o))) no('You can chat once you both follow each other.', 403); const key = [req.me.id, o].sort((a, b) => a - b).join('-');
  await q("INSERT INTO threads(kind,dmkey) VALUES('dm',$1) ON CONFLICT DO NOTHING", [key]); const t = await one('SELECT id FROM threads WHERE dmkey=$1', [key]);
  await q('INSERT INTO members(thread,usr) VALUES($1,$2),($1,$3) ON CONFLICT DO NOTHING', [t.id, req.me.id, o]); return t;
}));
async function invite(req, t, ids) {
  for (const i of ids) if (!(await friends(req.me.id, i))) no('You can only add friends to a group.', 403);
  for (const i of ids) { const ask = { ...DEFAULTS, ...(await one('SELECT settings FROM users WHERE id=$1', [i])).settings }.group_req;
    const added = await one('INSERT INTO members(thread,usr,status) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1 x', [t.id, i, ask ? 'pending' : 'active']);
    if (added) { await notify(i, 'group', ask ? `invited you to join "${t.name}"` : `added you to "${t.name}"`, { actor: req.me.id, ref: t.id }); push(i, 'chats'); } }
}
const ids = v => [...new Set((Array.isArray(v) ? v : []).map(Number).filter(Number.isInteger))];
api.post('/chats/group', can('chat'), h(async req => {
  const name = str(req.body.name, 40), add = ids(req.body.members).filter(i => i !== req.me.id); if (!name) no('Give the group a name.'); if (!add.length || add.length > 8) no('Pick 1 to 8 friends.');
  for (const i of add) if (!(await friends(req.me.id, i))) no('You can only add friends to a group.', 403);
  const t = await one("INSERT INTO threads(kind,name,owner) VALUES('group',$1,$2) RETURNING id,name", [name, req.me.id]); await q('INSERT INTO members(thread,usr) VALUES($1,$2)', [t.id, req.me.id]); await invite(req, t, add); return { id: t.id };
}));
api.post('/chats/:id/add', can('chat'), h(async req => { const t = await memberOf(req), add = ids(req.body.members); if (t.kind !== 'group' || t.owner !== req.me.id) no('Only the person who made the group can add friends.', 403); if ((await one('SELECT count(*)::int n FROM members WHERE thread=$1', [t.id])).n - 1 + add.length > 8) no('Groups hold up to 8 friends.'); await invite(req, t, add); return OK; }));
api.post('/chats/:id/answer', need, h(async req => {
  const t = await memberOf(req, 'pending'); if (req.body.accept) await q("UPDATE members SET status='active',last_read=coalesce((SELECT max(id) FROM messages WHERE thread=$1),0) WHERE thread=$1 AND usr=$2", [t.id, req.me.id]); else await q('DELETE FROM members WHERE thread=$1 AND usr=$2', [t.id, req.me.id]);
  await tell(t.id, 'chats'); return OK;
}));
api.post('/chats/:id/leave', need, h(async req => {
  const t = await memberOf(req); if (t.kind !== 'group') no('You can only leave groups.'); await dropPeers(t.id, p => p.usr === req.me.id); await q('DELETE FROM members WHERE thread=$1 AND usr=$2', [t.id, req.me.id]);
  const next = await one("SELECT usr FROM members WHERE thread=$1 AND status='active' ORDER BY usr LIMIT 1", [t.id]); if (!next) await q('DELETE FROM threads WHERE id=$1', [t.id]); else if (t.owner === req.me.id) await q('UPDATE threads SET owner=$2 WHERE id=$1', [t.id, next.usr]); await tell(t.id, 'chats'); return OK;
}));
api.get('/chats/:id/messages', need, h(async req => {
  const t = await memberOf(req), after = +req.query.after || 0, before = +req.query.before || 0;
  const rows = (await q(`SELECT m.id,m.body,m.kind,m.video,m.created,m.sender,m.gif,k.key media,${USER('u')} "user" FROM messages m JOIN users u ON u.id=m.sender LEFT JOIN media k ON k.id=m.media WHERE m.thread=$1 AND m.id>$2 AND ($3=0 OR m.id<$3) ORDER BY m.id DESC LIMIT 60`, [t.id, after, before])).reverse();
  const vids = rows.some(m => m.video) ? videos(req, await q(`${VIDEO} WHERE ${vis(req)} AND v.id=ANY($2::int[])`, [req.me.id, rows.map(m => m.video).filter(Boolean)])) : [];
  for (const m of rows) { person(req, m.user); if (!textField(req, m, 'body', m.sender)) { m.body = ''; m.blocked = true; } if (m.video) { const v = vids.find(x => x.id === m.video); m.video = v ? { id: v.id, title: v.title, thumb: v.thumb, flagged: v.flagged, user: v.user } : { gone: true }; } }
  if (rows.length && !before) await q('UPDATE members SET last_read=greatest(last_read,$3) WHERE thread=$1 AND usr=$2', [t.id, req.me.id, rows[rows.length - 1].id]);
  return rows;
}));
api.post('/chats/:id/messages', can('chat'), h(async req => {
  const t = await memberOf(req), body = str(req.body.body, 2000); limit('msg' + req.me.id, 60, 6e4);
  if (t.kind === 'dm') { const o = t.dmkey.split('-').map(Number).find(x => x !== req.me.id); if (!(await friends(req.me.id, o))) no('You are not friends any more, so you cannot send messages here.', 403); }
  const m = req.body.media ? (await myMedia(req, req.body.media, 'image/')).id : null, v = req.body.video ? (await getVideo(req, req.body.video)).id : null, gif = gifLink(req.body.gif); if (!body && !m && !v && !gif) no('Write something first.');
  const r = await one('INSERT INTO messages(thread,sender,body,media,video,gif) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [t.id, req.me.id, body, m, v, m ? null : gif]); await q('UPDATE threads SET last_at=now() WHERE id=$1', [t.id]); await tell(t.id, 'message');
  let ask = ai.question(body); if (ask === null && t.kind === 'dm' && t.dmkey.split('-').map(Number).includes(RIO)) ask = body; if (!RIO || ask === null || (!ask && !body)) return r;
  return { ...r, rio: askRio(req, ask, 900, async a => { await q('INSERT INTO messages(thread,sender,body) VALUES($1,$2,$3)', [t.id, RIO, a]); await q('UPDATE threads SET last_at=now() WHERE id=$1', [t.id]); await tell(t.id, 'message'); }) };
}));

// ---------- Rio, the AI account ----------
let RIO = 0;
// Answers in the background, so the question shows up right away. Returns what to tell the person who asked.
function askRio(req, question, max, reply) {
  if (!question) { reply('Ask me something after my name, like: ?Rio What is the capital of France?').catch(e => console.error('Rio:', e.message)); return 'soon'; }
  if (!ai.on) { reply('I am not switched on yet. The Endriome team still has to connect my AI.').catch(e => console.error('Rio:', e.message)); return 'soon'; }
  try { limit('rio' + req.me.id, 12, 6e5); } catch (e) { return 'You have asked Rio a lot. Try again in a few minutes.'; }
  (async () => { let a; try { a = flag(question) && mode(req) === 'auto' ? 'I would rather not answer that one. Ask me something else.' : await ai.ask(question.slice(0, 800), max); if (flag(a)) a = 'I would rather not answer that one. Ask me something else.'; } catch (e) { console.error(e.message); a = 'I could not come up with an answer just now. Try me again later.'; } await reply(a); })().catch(e => console.error('Rio:', e.message));
  return 'soon';
}
async function makeRio() {
  let r = await one('SELECT id FROM users WHERE is_bot ORDER BY id LIMIT 1');
  if (!r) { const name = (await one("SELECT 1 x FROM users WHERE uname_lc='rio'")) ? 'Rio.AI' : 'Rio';
    r = await one("INSERT INTO users(username,uname_lc,display,pass,is_bot,bio,settings) VALUES($1,$2,'Rio',$3,true,$4,'{\"group_req\":false}') ON CONFLICT DO NOTHING RETURNING id", [name, name.toLowerCase(), await hashPass(crypto.randomBytes(32).toString('hex')), 'Hi, I am Rio, the Endriome AI. Type ?Rio and a question in any comment or chat and I will answer. I am a bot and I make mistakes, so double-check anything important.']);
    if (!r) return; const b = await one("INSERT INTO badges(usr,label,color) VALUES($1,'AI','#0e7490') RETURNING id", [r.id]); await q('UPDATE users SET badge=$1 WHERE id=$2', [b.id, r.id]); }
  RIO = r.id; const u = await one('SELECT pfp,banner FROM users WHERE id=$1', [RIO]);
  for (const k of ['pfp', 'banner']) if (!u[k]) await q(`UPDATE users SET ${k}=$1 WHERE id=$2`, [await media.keep(fs.readFileSync(path.join(__dirname, 'lib', 'rio', k + '.jpg')), 'image/jpeg', RIO), RIO]);
}

// ---------- calls ----------
// Sound and picture go straight between the people in the call. The server only helps them find each other.
const rooms = new Map(), PEER = /^[a-z0-9]{16,40}$/;
let turn = null;
async function iceServers() {
  const list = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
  if (E.TURN_URL) list.push({ urls: E.TURN_URL.split(','), username: E.TURN_USERNAME, credential: E.TURN_PASSWORD });
  if (E.CLOUDFLARE_TURN_KEY_ID && E.CLOUDFLARE_TURN_TOKEN) { try { if (!turn || turn.until < Date.now()) { const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${E.CLOUDFLARE_TURN_KEY_ID}/credentials/generate-ice-servers`, { method: 'POST', headers: { Authorization: 'Bearer ' + E.CLOUDFLARE_TURN_TOKEN, 'Content-Type': 'application/json' }, body: '{"ttl":14400}', signal: AbortSignal.timeout(6000) }); if (!r.ok) throw new Error(r.status); turn = { until: Date.now() + 36e5, list: [].concat((await r.json()).iceServers) }; } list.push(...turn.list); } catch (e) { console.error('Call relay:', e.message); } }
  return list;
}
const room = req => rooms.get(+req.params.id), myPeer = (req, r) => { const p = r && r.peers.get(String(req.body.peer)); return p && p.usr === req.me.id ? p : null; };
async function dropPeers(thread, test) {
  const r = rooms.get(thread); if (!r) return; let n = 0; for (const [k, p] of r.peers) if (test(p)) { r.peers.delete(k); n++; } if (!n) return;
  if (r.peers.size) return tell(thread, 'call', { n: r.peers.size });
  rooms.delete(thread); const s = Math.round((Date.now() - r.answered) / 1000), say = !r.answered ? 'Missed call' : `Call ended after ${s < 60 ? `${s} second${s === 1 ? '' : 's'}` : `${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? '' : 's'}`}`;
  await q("INSERT INTO messages(thread,sender,body,kind) SELECT $1,$2,$3,'call' WHERE EXISTS(SELECT 1 FROM threads WHERE id=$1) AND EXISTS(SELECT 1 FROM users WHERE id=$2)", [thread, r.starter, say]); await q('UPDATE threads SET last_at=now() WHERE id=$1', [thread]); await tell(thread, 'call', { n: 0 }); await tell(thread, 'message');
}
setInterval(() => rooms.forEach((r, t) => dropPeers(t, p => p.seen < Date.now() - 35000).catch(e => console.error('Calls:', e.message))), 8000).unref();
api.get('/chats/:id/call', need, h(async req => {
  const t = await memberOf(req), r = rooms.get(t.id); if (!r) return { n: 0 }; const us = await q(`SELECT ${USER('u')} "user" FROM users u WHERE u.id=ANY($1::int[])`, [[r.starter, ...[...r.peers.values()].map(p => p.usr)]]), who = id => { const u = us.find(x => x.user.id === id); return u ? person(req, { ...u.user }) : null; };
  return { n: r.peers.size, room: r.id, video: r.video, title: t.kind === 'group' ? t.name : null, starter: who(r.starter), peers: [...r.peers].map(([peer, p]) => ({ peer, user: who(p.usr), cam: p.cam, mic: p.mic })) };
}));
api.post('/chats/:id/call/join', can('chat'), h(async req => {
  const t = await memberOf(req), me = String(req.body.peer), again = !!req.body.again; if (!PEER.test(me)) no('Reload the page and try again.'); limit('call' + req.me.id, 30, 6e5);
  if (t.kind === 'dm') { const o = t.dmkey.split('-').map(Number).find(x => x !== req.me.id); if (o === RIO) no('Rio cannot take calls. Send a message instead.'); if (!(await friends(req.me.id, o))) no('You are not friends any more, so you cannot call.', 403); }
  let r = rooms.get(t.id); const fresh = !r; if (fresh) { r = { id: crypto.randomUUID(), starter: req.me.id, video: !!req.body.cam, answered: again ? Date.now() : 0, peers: new Map() }; rooms.set(t.id, r); }
  const others = [...r.peers].filter(([, p]) => p.usr !== req.me.id); if (others.length >= 9) no('This call is full.');
  for (const [k, p] of r.peers) if (p.usr === req.me.id && k !== me) r.peers.delete(k); // moving the call to this device
  r.peers.set(me, { usr: req.me.id, seen: Date.now(), cam: !!req.body.cam, mic: req.body.mic !== false }); if (others.length && !r.answered) r.answered = Date.now();
  if (fresh && !again) for (const m of await q("SELECT usr FROM members m JOIN users u ON u.id=m.usr WHERE m.thread=$1 AND m.status='active' AND NOT u.is_bot AND u.id<>$2", [t.id, req.me.id])) push(m.usr, 'ring', { thread: t.id });
  push(req.me.id, 'answered', { thread: t.id, peer: me }); await tell(t.id, 'call', { n: r.peers.size }); return { ice: await iceServers(), peers: others.map(([k]) => k) };
}));
api.post('/chats/:id/call/signal', need, h(req => { const r = room(req), p = myPeer(req, r), to = r && r.peers.get(String(req.body.to)); if (!p) return { gone: true }; limit('sig' + req.me.id, 1500, 6e4); if (to) push(to.usr, 'signal', { thread: +req.params.id, from: String(req.body.peer), to: String(req.body.to), data: req.body.data }); return OK; }));
api.post('/chats/:id/call/beat', need, h(async req => { const p = myPeer(req, room(req)); if (!p) return { gone: true }; p.seen = Date.now(); const cam = !!req.body.cam, mic = !!req.body.mic; if (p.cam !== cam || p.mic !== mic) { p.cam = cam; p.mic = mic; await tell(+req.params.id, 'call', { n: room(req).peers.size }); } return OK; }));
api.post('/chats/:id/call/leave', need, h(async req => { const p = myPeer(req, room(req)); if (p) await dropPeers(+req.params.id, x => x === p); return OK; }));
api.post('/chats/:id/call/decline', need, h(async req => { const t = await memberOf(req), r = rooms.get(t.id); push(req.me.id, 'answered', { thread: t.id }); if (r && t.kind === 'dm' && !r.answered) { push(r.starter, 'declined', { thread: t.id }); await dropPeers(t.id, () => true); } return OK; }));

// ---------- notifications, live updates, reports ----------
api.get('/notifications', need, h(async req => {
  const rows = await q(`SELECT n.id,n.type,n.body,n.ref,n.video,n.seen,n.created,CASE WHEN u.id IS NOT NULL THEN ${USER('u')} END "user",(SELECT status FROM members m WHERE n.type='group' AND m.thread=n.ref AND m.usr=n.usr) invite FROM notifs n LEFT JOIN users u ON u.id=n.actor WHERE n.usr=$1 ORDER BY n.id DESC LIMIT 80`, [req.me.id]);
  await q('UPDATE notifs SET seen=true WHERE usr=$1 AND NOT seen', [req.me.id]); rows.forEach(n => person(req, n.user)); return rows;
}));
api.get('/live', need, (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' }); res.flushHeaders(); res.write(': hi\n\n');
  const id = req.me.id, s = live.get(id) || new Set(); s.add(res); live.set(id, s); req.on('close', () => { s.delete(res); if (!s.size) live.delete(id); });
});
api.post('/report', need, h(async req => {
  const { kind, id } = req.body, col = { video: 'video', comment: 'comment', account: 'account' }[kind] || no('Nothing to report.'); limit('rep' + req.me.id, 20, 36e5);
  if (!(await one(`SELECT 1 x FROM ${{ video: 'videos', comment: 'comments', account: 'users' }[kind]} WHERE id=$1`, [+id || 0]))) no('That is already gone.');
  await q(`INSERT INTO reports(usr,kind,${col},reason) VALUES($1,$2,$3,$4)`, [req.me.id, kind, +id, str(req.body.reason, 300)]);
  for (const s of await q('SELECT id FROM users WHERE is_staff OR is_admin')) push(s.id, 'report'); return OK;
}));

// ---------- staff ----------
const T = [need, staff];
const target = async req => { const t = await one('SELECT * FROM users WHERE id=$1', [+req.params.id || 0]) || no('That account is gone.', 404); if (t.id !== req.me.id && !req.me.is_admin && isStaff(t)) no('Only Endriome can do that to a staff account.', 403); return t; };
const notMe = (req, t) => { if (t.id === req.me.id || t.is_admin) no('You cannot do that to this account.', 403); };
const until = b => { const n = +b.amount; if (!(n > 0)) return null; const ms = n * (b.unit === 'days' ? DAY : 36e5); if (ms > 3650 * DAY) no('Use a shorter time.'); return new Date(Date.now() + ms); };
api.get('/staff/overview', T, h(async () => ({ ...(await one("SELECT (SELECT count(*)::int FROM users) accounts,(SELECT count(*)::int FROM videos) videos,(SELECT count(*)::int FROM comments) comments,(SELECT coalesce(sum(views),0)::int FROM videos) views,(SELECT count(*)::int FROM reports WHERE NOT done) reports,(SELECT coalesce(sum(size),0)::float8 FROM media) bytes,(SELECT count(*)::int FROM users WHERE created>now()-interval '7 days') fresh")), email: mail.provider, rio: ai.on, gifs: !!gifKey, storage: media.r2on ? 'r2' : 'database' })));
api.post('/staff/test-email', T, h(async req => { if (!req.me.is_admin) no('Only Endriome can do that.', 403); limit('test', 5, 36e5); const to = str(req.body.to, 200); if (!/^\S+@\S+\.\S+$/.test(to)) no('Enter a real email address.'); return { sent: await mail.send(to, 'Endriome email works', 'It works', '<p>Your site can send email now.</p>', 'Your site can send email now.') }; }));
api.get('/staff/users', T, h(async req => {
  const s = str(req.query.q, 100).replace(/^@/, '').replace(/[%_\\]/g, '\\$&');
  return q(`SELECT ${USER('u')} "user",u.id,coalesce(u.email,u.pending_email) email,u.verified,u.is_staff,u.is_admin,u.created,(SELECT count(*)::int FROM videos WHERE owner=u.id) videos,(SELECT count(*)::int FROM follows WHERE followee=u.id) followers,(SELECT coalesce(json_agg(json_build_object('id',r.id,'kind',r.kind,'until',r.until,'reason',r.reason) ORDER BY r.id),'[]') FROM restr r WHERE r.usr=u.id AND (r.until IS NULL OR r.until>now())) restr,(SELECT coalesce(json_agg(json_build_object('id',b.id,'label',b.label,'color',b.color,'auto',b.auto) ORDER BY b.id),'[]') FROM badges b WHERE b.usr=u.id) badges FROM users u WHERE u.username ILIKE $1 OR u.display ILIKE $1 OR u.email ILIKE $1 ORDER BY u.id DESC LIMIT 40`, ['%' + s + '%']);
}));
api.get('/staff/terms', T, h(async () => ({ ...terms, by: (await one('SELECT u.username FROM terms t JOIN users u ON u.id=t.editor WHERE t.id=$1', [terms.id]) || {}).username })));
api.put('/staff/terms', T, h(async req => {
  const body = typeof req.body.body === 'string' ? req.body.body.replace(/\r\n?/g, '\n').trim() : ''; if (body.length < 50) no('The terms need at least 50 characters.'); if (body.length > 40000) no('The terms can be up to 40,000 characters.');
  if (+req.body.id !== terms.id) no('Someone else just updated the terms. Copy your changes, then reload this page.', 409); if (body === terms.body) no('Nothing changed yet.');
  terms = await one('INSERT INTO terms(body,editor) VALUES($1,$2) RETURNING id,body,created', [body, req.me.id]); await q('UPDATE users SET terms=$2 WHERE id=$1', [req.me.id, terms.id]); // whoever wrote it has read it
  for (const id of live.keys()) if (id !== req.me.id) push(id, 'me'); return OK;
}));
api.get('/staff/reports', T, h(() => q(`SELECT r.id,r.kind,r.reason,r.created,r.video,r.comment,${USER('u')} "by",(SELECT title FROM videos WHERE id=coalesce(r.video,c.video)) title,c.body,c.video cvideo,(SELECT key FROM media WHERE id=c.media) pic,c.gif,(SELECT ${USER('t')} FROM users t WHERE t.id=coalesce(r.account,c.usr,(SELECT owner FROM videos WHERE id=r.video))) target FROM reports r JOIN users u ON u.id=r.usr LEFT JOIN comments c ON c.id=r.comment WHERE NOT r.done ORDER BY r.id LIMIT 100`)));
api.post('/staff/reports/:id/done', T, h(async req => { await q('UPDATE reports SET done=true WHERE id=$1', [+req.params.id || 0]); return OK; }));
api.post('/staff/users/:id/warn', T, h(async req => {
  const t = await target(req); notMe(req, t); const names = { comments: 'Commenting', posting: 'Posting', chat: 'Chat', stories: 'Stories', likes: 'Likes', follows: 'Following' }, k = Object.hasOwn(names, req.body.kind) ? req.body.kind : no('Pick a feature to turn off.'), end = until(req.body) || no('Enter how long the warning lasts.'), reason = str(req.body.reason, 200);
  await q('INSERT INTO restr(usr,kind,until,reason) VALUES($1,$2,$3,$4)', [t.id, k, end, reason]); await notify(t.id, 'warning', `Staff gave you a warning. ${names[k]} is off for ${+req.body.amount} ${req.body.unit === 'days' ? 'days' : 'hours'}.${reason ? ' Reason: ' + reason : ''}`); push(t.id, 'me'); return OK;
}));
api.post('/staff/users/:id/block', T, h(async req => { const t = await target(req); notMe(req, t); await q("DELETE FROM restr WHERE usr=$1 AND kind='blocked'", [t.id]); await q("INSERT INTO restr(usr,kind,until,reason) VALUES($1,'blocked',$2,$3)", [t.id, until(req.body), str(req.body.reason, 200)]); push(t.id, 'me'); return OK; }));
api.post('/staff/users/:id/lift', T, h(async req => { const t = await target(req); await q('DELETE FROM restr WHERE usr=$1 AND id=$2', [t.id, +req.body.restr || 0]); push(t.id, 'me'); return OK; }));
api.post('/staff/users/:id/rename', T, h(async req => {
  const t = await target(req), un = str(req.body.username, 60), d = str(req.body.display, 60); if (un && un !== t.username) { if (t.is_admin) no('The Endriome account keeps its username.'); if (await taken(un, t.id)) no('That username is taken.'); await q('UPDATE users SET username=$1,uname_lc=$2 WHERE id=$3', [un, un.toLowerCase(), t.id]); }
  if (d) await q('UPDATE users SET display=$1 WHERE id=$2', [d, t.id]); push(t.id, 'me'); return OK;
}));
api.post('/staff/users/:id/badge', T, h(async req => { const t = await target(req), label = str(req.body.label, 20); if (!label || !/^#[0-9a-f]{6}$/i.test(req.body.color || '')) no('Give the badge a name and a color.'); await q('INSERT INTO badges(usr,label,color) VALUES($1,$2,$3)', [t.id, label, req.body.color]); await notify(t.id, 'badge', `You got the "${label}" badge. Equip it in Account Settings.`); return OK; }));
api.post('/staff/users/:id/unbadge', T, h(async req => { const t = await target(req); await q('DELETE FROM badges WHERE id=$1 AND usr=$2 AND NOT auto', [+req.body.badge || 0, t.id]); return OK; }));
api.post('/staff/users/:id/promote', T, h(async req => {
  if (!req.me.is_admin) no('Only Endriome can choose staff.', 403); const t = await target(req); notMe(req, t); const on = !!req.body.on; await q('UPDATE users SET is_staff=$1 WHERE id=$2', [on, t.id]); await q('DELETE FROM badges WHERE usr=$1 AND auto', [t.id]);
  if (on) { const b = await one("INSERT INTO badges(usr,label,color,auto) VALUES($1,'Staff','#7a3cff',true) RETURNING id", [t.id]); await q('UPDATE users SET badge=$1 WHERE id=$2', [b.id, t.id]); await notify(t.id, 'badge', 'You are staff now. Open the Staff tab to get started.'); }
  push(t.id, 'me'); return OK;
}));
api.delete('/staff/users/:id', T, h(async req => { const t = await target(req); notMe(req, t); if (t.is_bot) no('Rio is part of the site and cannot be deleted.'); await q('DELETE FROM users WHERE id=$1', [t.id]); return OK; }));

api.use((req, res) => res.status(404).json({ error: 'That does not exist.' }));
app.use('/api', api);
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res, f) => res.set('Cache-Control', /\.(woff|png)$/.test(f) ? 'public,max-age=604800' : 'no-cache') }));
app.use((req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(__dirname, 'public', 'index.html')));
app.use((e, req, res, next) => {
  if (res.headersSent) return res.destroy(); const s = e.status || 500; if (s >= 500) console.error(req.method, req.path, e.message);
  res.status(s).json({ error: e instanceof Oops || s === 502 || s === 413 || (s === 400 && !e.type) ? e.message : 'Something broke on our side. Try again.' });
});

(async () => {
  await init(); await loadTerms();
  let a = await one('SELECT id,username,uname_lc FROM users WHERE is_admin ORDER BY id LIMIT 1');
  if (a && a.uname_lc === 'wyre') await q("UPDATE users SET username='Endriome',uname_lc=$2,display=CASE WHEN display='Wyre' THEN 'Endriome' ELSE display END WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM users WHERE uname_lc=$2)", [a.id, ADMIN]);
  if (!a && ADMIN_PASSWORD) { a = await one("INSERT INTO users(username,uname_lc,display,pass,is_admin,is_staff,subjects) VALUES('Endriome',$1,'Endriome',$2,true,true,$3) RETURNING id", [ADMIN, await hashPass(ADMIN_PASSWORD), Object.keys(SUBJ).slice(0, 6)]); await init(); }
  else if (!a) console.log('No admin account yet. Add ADMIN_PASSWORD in Render > Environment to create the Endriome account.');
  else if (E.ADMIN_RESET === 'yes' && ADMIN_PASSWORD) { await q('UPDATE users SET pass=$1,settings=settings||\'{"twostep":false}\' WHERE id=$2', [await hashPass(ADMIN_PASSWORD), a.id]); console.log('Admin password was reset. Remove ADMIN_RESET now.'); }
  await makeRio();
  const clean = () => media.sweep().catch(e => console.error('Cleanup:', e.message)); clean(); setInterval(clean, 36e5).unref();
  app.listen(E.PORT || 3000, () => console.log(`Endriome is running. Files: ${media.r2on ? 'Cloudflare R2' : 'database'}. Email: ${mail.provider || 'not set up'}. Rio: ${ai.on ? 'on' : 'not set up'}. GIF finder: ${gifKey ? 'on' : 'not set up'}.`));
})().catch(e => { console.error('Could not start:', e.message); process.exit(1); });
