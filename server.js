const express = require('express'), { Pool } = require('pg'), bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken'),
  multer = require('multer'), nodemailer = require('nodemailer'), crypto = require('crypto'), path = require('path');
const DB = process.env.DATABASE_URL || '';
const pool = new Pool({ connectionString: DB, ssl: /localhost|127\.0\.0\.1/.test(DB) ? false : { rejectUnauthorized: false } });
const SECRET = process.env.JWT_SECRET || 'change-me-in-render';
const BASE = process.env.BASE_URL || '';
const q = (s, p) => pool.query(s, p).then(r => r.rows);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });
const h = fn => (req, res) => fn(req, res).catch(e => { console.error(e); res.status(500).json({ error: 'Server error' }); });
const fail = (res, m, c = 400) => res.status(c).json({ error: m });

// ---------- schema ----------
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(id serial PRIMARY KEY,username text NOT NULL,uname_lc text UNIQUE NOT NULL,display text NOT NULL,pass text NOT NULL,email text,pending_email text,verify_token text,verified boolean DEFAULT false,bio text DEFAULT '',pfp int,theme text DEFAULT 'dark',subjects text[] DEFAULT '{}',settings jsonb DEFAULT '{}',is_staff boolean DEFAULT false,is_admin boolean DEFAULT false,badge int,uname_at timestamptz,bio_at timestamptz,tfa_code text,tfa_exp timestamptz,created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS media(id serial PRIMARY KEY,mime text,data bytea,created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS badges(id serial PRIMARY KEY,usr int REFERENCES users ON DELETE CASCADE,label text,color text);
CREATE TABLE IF NOT EXISTS follows(follower int REFERENCES users ON DELETE CASCADE,followee int REFERENCES users ON DELETE CASCADE,PRIMARY KEY(follower,followee));
CREATE TABLE IF NOT EXISTS videos(id serial PRIMARY KEY,owner int REFERENCES users ON DELETE CASCADE,media int,title text,descr text DEFAULT '',tags text[] DEFAULT '{}',comments_on boolean DEFAULT true,followers_only boolean DEFAULT false,duration real,created timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS vtags ON videos USING gin(tags);
CREATE TABLE IF NOT EXISTS reactions(usr int REFERENCES users ON DELETE CASCADE,video int REFERENCES videos ON DELETE CASCADE,val int,PRIMARY KEY(usr,video));
CREATE TABLE IF NOT EXISTS views(usr int REFERENCES users ON DELETE CASCADE,video int REFERENCES videos ON DELETE CASCADE,pct real,counted boolean DEFAULT false,PRIMARY KEY(usr,video));
CREATE TABLE IF NOT EXISTS tag_scores(usr int REFERENCES users ON DELETE CASCADE,tag text,score real,PRIMARY KEY(usr,tag));
CREATE TABLE IF NOT EXISTS creator_scores(usr int REFERENCES users ON DELETE CASCADE,creator int REFERENCES users ON DELETE CASCADE,score real,PRIMARY KEY(usr,creator));
ALTER TABLE media ADD COLUMN IF NOT EXISTS key text;
CREATE TABLE IF NOT EXISTS comments(id serial PRIMARY KEY,video int REFERENCES videos ON DELETE CASCADE,usr int REFERENCES users ON DELETE CASCADE,body text,pinned boolean DEFAULT false,created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS comment_likes(usr int REFERENCES users ON DELETE CASCADE,comment int REFERENCES comments ON DELETE CASCADE,PRIMARY KEY(usr,comment));
CREATE TABLE IF NOT EXISTS stories(id serial PRIMARY KEY,usr int REFERENCES users ON DELETE CASCADE,media int,kind text,duration real,created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS notifs(id serial PRIMARY KEY,usr int REFERENCES users ON DELETE CASCADE,type text,body text,ref int,seen boolean DEFAULT false,created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS threads(id serial PRIMARY KEY,kind text,name text,owner int,dmkey text UNIQUE,last_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS members(thread int REFERENCES threads ON DELETE CASCADE,usr int REFERENCES users ON DELETE CASCADE,status text DEFAULT 'active',PRIMARY KEY(thread,usr));
CREATE TABLE IF NOT EXISTS messages(id serial PRIMARY KEY,thread int REFERENCES threads ON DELETE CASCADE,sender int REFERENCES users ON DELETE CASCADE,body text DEFAULT '',media int,video int,created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS restr(id serial PRIMARY KEY,usr int REFERENCES users ON DELETE CASCADE,kind text,until timestamptz,reason text,created timestamptz DEFAULT now());`;

// ---------- constants ----------
const SUBJ = {}; 
`Gaming:gaming,games,gamer,minecraft,roblox|Music:music,song,singing,guitar,piano|Dance:dance,dancing,choreo|Comedy:comedy,funny,meme,skit,humor|Sports:sports,football,soccer,basketball|Fitness:fitness,gym,workout,running|Cooking:cooking,recipe,baking|Food:food,foodie,mukbang|Travel:travel,vacation,adventure|Fashion:fashion,style,outfit|Beauty:beauty,makeup,skincare|Art:art,painting,artist|Drawing:drawing,sketch,digitalart|Animation:animation,3d,cartoon|Technology:tech,technology,gadgets|Coding:coding,programming,developer|Science:science,space,physics,experiment|Education:education,learn,study,howto|Nature:nature,outdoors,hiking|Animals:animals,wildlife|Pets:pets,dog,cat,puppy|Cars:cars,racing,automotive|DIY:diy,crafts,build|Photography:photography,photo,camera|Film:film,movies,cinema|Anime:anime,manga|Books:books,reading,booktok|Business:business,money,entrepreneur|Health:health,wellness,mindfulness|News:news,politics,current`
  .split('|').forEach(s => { const [n, t] = s.split(':'); SUBJ[n] = t.split(','); });
const DEFAULTS = { videos_vis: 'everyone', story_vis: 'everyone', notif_follow: true, notif_milestone: true, group_req: true, twostep: false, safety: 'auto' };
const BAD = /\b(fuck\w*|shit\w*|bitch\w*|cunt|nigg\w*|fag\w*|porn\w*|nudes?|sex\w*|rape\w*|kys|retard\w*|slut\w*|whore)\b/i;

// ---------- helpers ----------
let mailer = null;
if (process.env.SMTP_HOST) mailer = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: +(process.env.SMTP_PORT || 587), secure: process.env.SMTP_PORT === '465', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
async function mail(to, subject, html) {
  if (!mailer) { console.log('[MAIL not configured]', to, subject, html.replace(/<[^>]+>/g, ' ')); return; }
  await mailer.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, html });
}
const mode = u => (u && u.settings && u.settings.safety) || 'auto';
const flag = s => BAD.test(s || '');
async function notify(usr, type, body, ref = null) {
  const [u] = await q('SELECT settings FROM users WHERE id=$1', [usr]); if (!u) return;
  const s = { ...DEFAULTS, ...u.settings };
  if (type === 'follow' && !s.notif_follow) return;
  if (type === 'milestone' && !s.notif_milestone) return;
  await q('INSERT INTO notifs(usr,type,body,ref) VALUES($1,$2,$3,$4)', [usr, type, body, ref]);
}
const tagsOf = s => [...new Set(String(s || '').toLowerCase().split(/[\s,]+/).map(t => t.replace(/^#/, '').replace(/[^a-z0-9_]/g, '')).filter(Boolean))].slice(0, 30);
let R2 = null;
if (process.env.R2_BUCKET) {
  const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
  R2 = { Put: PutObjectCommand, Del: DeleteObjectCommand, bucket: process.env.R2_BUCKET, url: (process.env.R2_PUBLIC_URL || '').replace(/\/$/, ''),
    c: new S3Client({ region: 'auto', endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY } }) };
}
async function saveMedia(f) {
  if (R2) { const key = crypto.randomUUID(); await R2.c.send(new R2.Put({ Bucket: R2.bucket, Key: key, Body: f.buffer, ContentType: f.mimetype })); const [m] = await q('INSERT INTO media(mime,key) VALUES($1,$2) RETURNING id', [f.mimetype, key]); return m.id; }
  const [m] = await q('INSERT INTO media(mime,data) VALUES($1,$2) RETURNING id', [f.mimetype, f.buffer]); return m.id;
}
async function dropMedia(id) { const [m] = await q('DELETE FROM media WHERE id=$1 RETURNING key', [id]); if (m && m.key && R2) await R2.c.send(new R2.Del({ Bucket: R2.bucket, Key: m.key })).catch(() => { }); }
async function addCreator(usr, creator, d) { await q('INSERT INTO creator_scores(usr,creator,score) VALUES($1,$2,$3) ON CONFLICT (usr,creator) DO UPDATE SET score=creator_scores.score+$3', [usr, creator, d]); }
async function addScore(usr, tags, d) { if (!tags || !tags.length) return; await q('INSERT INTO tag_scores(usr,tag,score) SELECT $1,t,$3 FROM unnest($2::text[]) t ON CONFLICT (usr,tag) DO UPDATE SET score=tag_scores.score+$3', [usr, tags, d]); }
const pub = u => ({ id: u.id, username: u.username, display: u.display, pfp: u.pfp, is_staff: u.is_staff, is_admin: u.is_admin, badge: u.badge_label, badge_color: u.badge_color });
const hrs = n => new Date(Date.now() + n * 36e5);
const VIS = `(v.owner=$1 OR ((coalesce(u.settings->>'videos_vis','everyone')='everyone' OR (u.settings->>'videos_vis'='followers' AND f1.follower IS NOT NULL) OR (u.settings->>'videos_vis'='friends' AND f1.follower IS NOT NULL AND f2.follower IS NOT NULL)) AND (NOT v.followers_only OR f1.follower IS NOT NULL)))`;
const VSEL = `SELECT v.id,v.title,v.descr,v.tags,v.comments_on,v.followers_only,v.duration,v.created,v.media,u.id uid,u.username,u.display,u.pfp,u.is_staff,u.is_admin,u.verified,bg.label badge,bg.color badge_color,
(SELECT count(*)::int FROM reactions r WHERE r.video=v.id AND r.val=1) likes,(SELECT count(*)::int FROM reactions r WHERE r.video=v.id AND r.val=-1) dislikes,
(SELECT count(*)::int FROM comments c WHERE c.video=v.id) ccount,(SELECT val FROM reactions r WHERE r.video=v.id AND r.usr=$1) mine,(f1.follower IS NOT NULL) following
FROM videos v JOIN users u ON u.id=v.owner LEFT JOIN badges bg ON bg.id=u.badge LEFT JOIN follows f1 ON f1.follower=$1 AND f1.followee=v.owner LEFT JOIN follows f2 ON f2.follower=v.owner AND f2.followee=$1`;
function safeVids(me, rows) {
  const m = mode(me); if (m === 'off') return rows; const out = [];
  for (const v of rows) {
    if (flag(v.title + ' ' + v.descr)) { if (m === 'auto') continue; v.flagged = true; }
    if (flag(v.display)) { if (m === 'auto') v.display = 'Hidden name'; else v.flagged = true; }
    out.push(v);
  }
  return out;
}
async function isFriend(a, b) { const r = await q('SELECT count(*)::int n FROM follows WHERE (follower=$1 AND followee=$2) OR (follower=$2 AND followee=$1)', [a, b]); return r[0].n === 2; }
async function relation(me, other) { const r = await q('SELECT (SELECT count(*) FROM follows WHERE follower=$1 AND followee=$2)::int a,(SELECT count(*) FROM follows WHERE follower=$2 AND followee=$1)::int b', [me, other]); return { f1: !!r[0].a, f2: !!r[0].b }; }
const allowed = (rule, rel, self) => self || rule === 'everyone' || (rule === 'followers' && rel.f1) || (rule === 'friends' && rel.f1 && rel.f2);

// ---------- app ----------
const app = express(); app.use(express.json({ limit: '1mb' }));
const api = express.Router();
async function auth(req, res, next) {
  req.me = null; const hd = req.headers.authorization;
  if (hd && hd.startsWith('Bearer ')) {
    try {
      const { id, tfa } = jwt.verify(hd.slice(7), SECRET); if (tfa) throw 0;
      const [u] = await q('SELECT u.*,bg.label badge_label,bg.color badge_color FROM users u LEFT JOIN badges bg ON bg.id=u.badge WHERE u.id=$1', [id]);
      if (u) { u.restr = await q('SELECT kind,until,reason FROM restr WHERE usr=$1 AND (until IS NULL OR until>now())', [id]); u.settings = { ...DEFAULTS, ...u.settings }; req.me = u; }
    } catch (e) { }
  }
  next();
}
const need = (req, res, next) => {
  if (!req.me) return fail(res, 'Sign in required', 401);
  const b = req.me.restr.find(r => r.kind === 'blocked');
  if (b && !(req.method === 'GET' && req.path === '/me')) return res.status(403).json({ error: 'Your account is blocked', blocked: b });
  next();
};
const staff = (req, res, next) => (req.me && (req.me.is_staff || req.me.is_admin)) ? next() : fail(res, 'Staff only', 403);
const restricted = (u, kind) => u.restr.find(r => r.kind === kind);
api.use(auth);

async function myInfo(u) {
  const badges = await q('SELECT id,label,color FROM badges WHERE usr=$1', [u.id]);
  const [n] = await q('SELECT count(*)::int c FROM notifs WHERE usr=$1 AND NOT seen', [u.id]);
  return { id: u.id, username: u.username, display: u.display, pfp: u.pfp, bio: u.bio, email: u.email, pending_email: u.pending_email, verified: u.verified, theme: u.theme,
    subjects: u.subjects, settings: u.settings, is_staff: u.is_staff, is_admin: u.is_admin, badge_id: u.badge, badge: u.badge_label, badge_color: u.badge_color, badges, unread: n.c,
    restr: u.restr, uname_at: u.uname_at, bio_at: u.bio_at };
}
const token = (id, extra = {}, exp = '60d') => jwt.sign({ id, ...extra }, SECRET, { expiresIn: exp });

// ---------- accounts ----------
api.get('/subjects', (req, res) => res.json(Object.keys(SUBJ)));
api.get('/username/:u', h(async (req, res) => {
  const u = req.params.u; if (!/^[A-Za-z0-9\-_.()]{3,21}$/.test(u)) return res.json({ ok: false, why: 'Use 3-21 letters, numbers, and - _ . ( )' });
  const r = await q('SELECT 1 FROM users WHERE uname_lc=$1', [u.toLowerCase()]); res.json({ ok: !r.length && u.toLowerCase() !== 'wyre', why: 'That username is taken' });
}));
api.post('/signup', h(async (req, res) => {
  const { username, display, password, subjects, theme } = req.body;
  if (!/^[A-Za-z0-9\-_.()]{3,21}$/.test(username || '')) return fail(res, 'Invalid username');
  if (username.toLowerCase() === 'wyre') return fail(res, 'That username is reserved');
  const dl = [...String(display || '')].length; if (dl < 1 || dl > 24) return fail(res, 'Display name must be 1-24 characters');
  if (!password || password.length < 8) return fail(res, 'Password must be at least 8 characters');
  if (!Array.isArray(subjects) || new Set(subjects).size !== 6 || subjects.some(s => !SUBJ[s])) return fail(res, 'Pick exactly 6 subjects');
  if (await q('SELECT 1 FROM users WHERE uname_lc=$1', [username.toLowerCase()]).then(r => r.length)) return fail(res, 'That username is taken');
  const [u] = await q('INSERT INTO users(username,uname_lc,display,pass,subjects,theme) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [username, username.toLowerCase(), display, await bcrypt.hash(password, 10), subjects, theme === 'light' ? 'light' : 'dark']);
  res.json({ token: token(u.id) });
}));
api.post('/login', h(async (req, res) => {
  const { username, password } = req.body; const [u] = await q('SELECT * FROM users WHERE uname_lc=$1', [String(username || '').toLowerCase()]);
  if (!u || !(await bcrypt.compare(password || '', u.pass))) return fail(res, 'Wrong username or password', 401);
  const s = { ...DEFAULTS, ...u.settings };
  if (s.twostep && u.verified && u.email) {
    const code = String(crypto.randomInt(100000, 1000000));
    await q('UPDATE users SET tfa_code=$1,tfa_exp=$2 WHERE id=$3', [await bcrypt.hash(code, 8), new Date(Date.now() + 10 * 60000), u.id]);
    await mail(u.email, 'Your Wyre login code', `<p>Your Wyre login code is <b>${code}</b>. It expires in 10 minutes.</p>`);
    return res.json({ need2fa: true, tmp: token(u.id, { tfa: true }, '10m') });
  }
  res.json({ token: token(u.id) });
}));
api.post('/login/2fa', h(async (req, res) => {
  let id; try { const t = jwt.verify(req.body.tmp, SECRET); if (!t.tfa) throw 0; id = t.id; } catch (e) { return fail(res, 'Session expired, sign in again', 401); }
  const [u] = await q('SELECT * FROM users WHERE id=$1', [id]);
  if (!u || !u.tfa_code || u.tfa_exp < new Date() || !(await bcrypt.compare(String(req.body.code || ''), u.tfa_code))) return fail(res, 'Wrong or expired code', 401);
  await q('UPDATE users SET tfa_code=NULL WHERE id=$1', [id]); res.json({ token: token(id) });
}));
api.get('/me', need, h(async (req, res) => res.json(await myInfo(req.me))));
api.put('/me/theme', need, h(async (req, res) => { await q('UPDATE users SET theme=$1 WHERE id=$2', [req.body.theme === 'light' ? 'light' : 'dark', req.me.id]); res.json({ ok: true }); }));
api.put('/me/settings', need, h(async (req, res) => {
  const ok = { videos_vis: ['everyone', 'followers', 'friends'], story_vis: ['everyone', 'followers', 'friends'], safety: ['auto', 'ask', 'off'] }; const bools = ['notif_follow', 'notif_milestone', 'group_req', 'twostep'];
  const s = { ...req.me.settings };
  for (const [k, v] of Object.entries(req.body)) {
    if (ok[k] && ok[k].includes(v)) s[k] = v;
    else if (bools.includes(k) && typeof v === 'boolean') { if (k === 'twostep' && v && !req.me.verified) return fail(res, 'Verify your email first'); s[k] = v; }
  }
  await q('UPDATE users SET settings=$1 WHERE id=$2', [s, req.me.id]); res.json(s);
}));
api.put('/me/profile', need, upload.single('pfp'), h(async (req, res) => {
  const u = req.me, b = req.body;
  if (b.display !== undefined) { const l = [...b.display].length; if (l < 1 || l > 24) return fail(res, 'Display name must be 1-24 characters'); await q('UPDATE users SET display=$1 WHERE id=$2', [b.display, u.id]); }
  if (req.file) { if (!/^image\//.test(req.file.mimetype)) return fail(res, 'Profile picture must be an image'); await q('UPDATE users SET pfp=$1 WHERE id=$2', [await saveMedia(req.file), u.id]); }
  if (b.bio !== undefined && b.bio !== u.bio) {
    if (u.bio_at && Date.now() - new Date(u.bio_at) < 14 * 864e5) return fail(res, 'You can change your bio once every 2 weeks');
    if (b.bio.length > 300) return fail(res, 'Bio is 300 characters max');
    await q('UPDATE users SET bio=$1,bio_at=now() WHERE id=$2', [b.bio, u.id]);
  }
  if (b.username && b.username !== u.username) {
    if (u.uname_at && Date.now() - new Date(u.uname_at) < 14 * 864e5) return fail(res, 'You can change your username once every 2 weeks');
    if (!/^[A-Za-z0-9\-_.()]{3,21}$/.test(b.username) || b.username.toLowerCase() === 'wyre') return fail(res, 'Invalid username');
    const t = await q('SELECT id FROM users WHERE uname_lc=$1 AND id<>$2', [b.username.toLowerCase(), u.id]); if (t.length) return fail(res, 'That username is taken');
    await q('UPDATE users SET username=$1,uname_lc=$2,uname_at=now() WHERE id=$3', [b.username, b.username.toLowerCase(), u.id]);
  }
  res.json({ ok: true });
}));
api.put('/me/password', need, h(async (req, res) => {
  if (!req.me.verified) return fail(res, 'Verify your email before changing your password');
  if (!(await bcrypt.compare(req.body.current || '', req.me.pass))) return fail(res, 'Current password is wrong');
  if (!req.body.next || req.body.next.length < 8) return fail(res, 'New password must be at least 8 characters');
  await q('UPDATE users SET pass=$1 WHERE id=$2', [await bcrypt.hash(req.body.next, 10), req.me.id]); res.json({ ok: true });
}));
api.post('/me/email', need, h(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(res, 'Enter a valid email');
  if (req.me.verified && req.me.email) { if (!(await bcrypt.compare(req.body.password || '', req.me.pass))) return fail(res, 'Enter your password to change a verified email'); }
  const t = crypto.randomBytes(24).toString('hex'); await q('UPDATE users SET pending_email=$1,verify_token=$2 WHERE id=$3', [email, t, req.me.id]);
  await mail(email, 'Verify your Wyre account', `<p>Hi ${req.me.username}, confirm your email for Wyre:</p><p><a href="${BASE}/api/verify?t=${t}">Verify my account</a></p>`);
  res.json({ ok: true });
}));
api.get('/verify', h(async (req, res) => {
  const [u] = await q('SELECT id,pending_email FROM users WHERE verify_token=$1', [String(req.query.t || '')]);
  if (!u) return res.status(400).send('<h2 style="font-family:sans-serif">This link is invalid or already used.</h2>');
  await q('UPDATE users SET email=pending_email,pending_email=NULL,verified=true,verify_token=NULL WHERE id=$1', [u.id]);
  res.send('<body style="font-family:sans-serif;text-align:center;padding:60px;background:#120a24;color:#fff"><h2>Your Wyre account is verified.</h2><p><a style="color:#a78bfa" href="/">Return to Wyre</a></p></body>');
}));
api.put('/me/badge', need, h(async (req, res) => {
  if (req.body.id === null) await q('UPDATE users SET badge=NULL WHERE id=$1', [req.me.id]);
  else { const b = await q('SELECT 1 FROM badges WHERE id=$1 AND usr=$2', [req.body.id, req.me.id]); if (!b.length) return fail(res, 'Badge not found'); await q('UPDATE users SET badge=$1 WHERE id=$2', [req.body.id, req.me.id]); }
  res.json({ ok: true });
}));

// ---------- media ----------
api.get('/media/:id', h(async (req, res) => {
  const id = +req.params.id; const [m] = await q('SELECT mime,key,octet_length(data) len FROM media WHERE id=$1', [id]); if (!m) return res.sendStatus(404);
  if (m.key && R2) return res.set('Cache-Control', 'public,max-age=86400').redirect(302, R2.url + '/' + m.key);
  let s = 0, e = m.len - 1; const r = req.headers.range;
  if (r) { const mm = /bytes=(\d*)-(\d*)/.exec(r); if (mm && mm[1]) s = +mm[1]; e = mm && mm[2] ? Math.min(+mm[2], e) : Math.min(s + 2 * 1024 * 1024 - 1, e); if (s > e) return res.sendStatus(416); }
  const [c] = await q('SELECT substring(data from $2 for $3) d FROM media WHERE id=$1', [id, s + 1, e - s + 1]);
  res.status(r ? 206 : 200).set({ 'Content-Type': m.mime, 'Accept-Ranges': 'bytes', 'Content-Length': e - s + 1, 'Cache-Control': 'public,max-age=86400', ...(r ? { 'Content-Range': `bytes ${s}-${e}/${m.len}` } : {}) }).end(c.d);
}));

// ---------- tags & videos ----------
api.get('/tags/top', h(async (req, res) => res.json(await q('SELECT t tag,count(*)::int n FROM videos,unnest(tags) t GROUP BY t ORDER BY n DESC LIMIT 50'))));
api.get('/tags/count', h(async (req, res) => { const t = tagsOf(req.query.tag)[0]; if (!t) return res.json({ n: 0 }); const [r] = await q('SELECT count(*)::int n FROM videos WHERE $1=ANY(tags)', [t]); res.json({ tag: t, n: r.n }); }));
api.post('/videos', need, upload.single('file'), h(async (req, res) => {
  const b = req.body, f = req.file;
  if (restricted(req.me, 'posting')) return fail(res, 'Posting is disabled on your account right now', 403);
  if (!f || !/^video\//.test(f.mimetype)) return fail(res, 'Choose a video file');
  const d = +b.duration; if (!(d >= 2 && d <= 560)) return fail(res, 'Videos must be 2 to 560 seconds long');
  const title = String(b.title || '').trim(); if (!title || title.length > 100) return fail(res, 'A name (up to 100 characters) is required');
  const [v] = await q('INSERT INTO videos(owner,media,title,descr,tags,comments_on,followers_only,duration) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
    [req.me.id, await saveMedia(f), title, String(b.descr || '').slice(0, 2000), tagsOf(b.tags), b.comments_on !== 'false', b.followers_only === 'true', d]);
  res.json({ id: v.id });
}));
api.get('/videos/:id', h(async (req, res) => {
  const me = req.me ? req.me.id : 0; const r = await q(`${VSEL} WHERE v.id=$2 AND ${VIS}`, [me, +req.params.id]); if (!r.length) return fail(res, 'Video not found', 404); res.json(safeVids(req.me, r)[0] || null);
}));
api.delete('/videos/:id', need, h(async (req, res) => {
  const [v] = await q('SELECT owner,media FROM videos WHERE id=$1', [+req.params.id]); if (!v) return fail(res, 'Not found', 404);
  if (v.owner !== req.me.id && !req.me.is_staff && !req.me.is_admin) return fail(res, 'Not allowed', 403);
  await q('DELETE FROM videos WHERE id=$1', [+req.params.id]); await dropMedia(v.media); res.json({ ok: true });
}));
api.get('/feed', h(async (req, res) => {
  const me = req.me ? req.me.id : 0, qs = String(req.query.q || '').trim(), ex = String(req.query.exclude || '').split(',').map(Number).filter(Boolean);
  if (qs) { const t = tagsOf(qs)[0] || ''; return res.json(safeVids(req.me, await q(`${VSEL} WHERE ${VIS} AND (v.title ILIKE $2 OR $3=ANY(v.tags)) ORDER BY v.created DESC LIMIT 40`, [me, '%' + qs.replace(/[%_]/g, '') + '%', t]))); }
  let rows = await q(`${VSEL} WHERE ${VIS} AND NOT (v.id=ANY($2::int[])) ORDER BY v.created DESC LIMIT 300`, [me, ex]);
  const mt = {}, cs = {}, seen = new Set(), st = new Set(), rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  if (req.me) { (await q('SELECT tag,score FROM tag_scores WHERE usr=$1', [me])).forEach(r => mt[r.tag] = r.score); (await q('SELECT creator,score FROM creator_scores WHERE usr=$1', [me])).forEach(r => cs[r.creator] = r.score); (await q('SELECT video FROM views WHERE usr=$1', [me])).forEach(r => seen.add(r.video)); req.me.subjects.forEach(s => (SUBJ[s] || []).forEach(t => st.add(t))); }
  const tagged = [], plain = [];
  rows.forEach(v => {
    const age = (Date.now() - new Date(v.created)) / 36e5; let s = Math.random() * 1.5 + 3 / (1 + age / 24);
    if (req.me) { s += Math.max(-3, Math.min(cs[v.uid] || 0, 10)) * .8; if (seen.has(v.id)) s -= 6; v.tags.forEach(t => { s += Math.max(-3, Math.min(mt[t] || 0, 10)) * .6; if (st.has(t)) s += 2.5; }); }
    if (v.verified && age < 2) s *= 1.2; v._s = s; (req.me && !v.tags.length ? plain : tagged).push(v);
  });
  tagged.sort((a, b) => b._s - a._s); plain.sort((a, b) => b._s - a._s);
  let out = tagged.slice(0, 12);
  if (req.me && !out.length) out = plain.slice(0, 12);                       // no tagged videos at all: fall back to untagged
  else if (req.me && plain.length) {                                          // otherwise 1 untagged video every 6-12 videos
    let pos = Math.max(0, rnd(6, 12) - (+req.query.since || 0)), pi = 0;
    while (pos <= out.length && pi < plain.length) { plain[pi].explore = true; out.splice(pos, 0, plain[pi++]); pos += rnd(6, 12) + 1; }
  }
  res.json(safeVids(req.me, out));
}));
api.post('/videos/:id/react', need, h(async (req, res) => {
  const id = +req.params.id, val = +req.body.val === -1 ? -1 : 1; const [v] = await q('SELECT tags,owner FROM videos WHERE id=$1', [id]); if (!v) return fail(res, 'Not found', 404); const cr = d => v.tags.length ? null : addCreator(req.me.id, v.owner, d);
  const [old] = await q('SELECT val FROM reactions WHERE usr=$1 AND video=$2', [req.me.id, id]);
  if (old && old.val === val) { await q('DELETE FROM reactions WHERE usr=$1 AND video=$2', [req.me.id, id]); await addScore(req.me.id, v.tags, -val * 2); await cr(-val * 2); }
  else { await q('INSERT INTO reactions VALUES($1,$2,$3) ON CONFLICT (usr,video) DO UPDATE SET val=$3', [req.me.id, id, val]); await addScore(req.me.id, v.tags, val * 2 - (old ? old.val * 2 : 0)); await cr(val * 2 - (old ? old.val * 2 : 0)); }
  const [c] = await q('SELECT (SELECT count(*)::int FROM reactions WHERE video=$1 AND val=1) likes,(SELECT count(*)::int FROM reactions WHERE video=$1 AND val=-1) dislikes,(SELECT val FROM reactions WHERE video=$1 AND usr=$2) mine', [id, req.me.id]); res.json(c);
}));
api.post('/videos/:id/view', need, h(async (req, res) => {
  const id = +req.params.id, pct = Math.max(0, Math.min(1, +req.body.pct || 0)); const [v] = await q('SELECT tags,owner FROM videos WHERE id=$1', [id]); if (!v) return res.json({});
  const [r] = await q('INSERT INTO views(usr,video,pct) VALUES($1,$2,$3) ON CONFLICT (usr,video) DO UPDATE SET pct=greatest(views.pct,$3) RETURNING pct,counted', [req.me.id, id, pct]);
  if (r.pct >= .65 && !r.counted) { await q('UPDATE views SET counted=true WHERE usr=$1 AND video=$2', [req.me.id, id]); await addScore(req.me.id, v.tags, 1); if (!v.tags.length) await addCreator(req.me.id, v.owner, 1); }
  res.json({});
}));

// ---------- comments ----------
const CSEL = `SELECT c.id,c.body,c.pinned,c.created,c.usr uid,u.username,u.display,u.pfp,u.is_staff,bg.label badge,bg.color badge_color,(SELECT count(*)::int FROM comment_likes l WHERE l.comment=c.id) likes,(SELECT count(*)::int FROM comment_likes l WHERE l.comment=c.id AND l.usr=$2) mine FROM comments c JOIN users u ON u.id=c.usr LEFT JOIN badges bg ON bg.id=u.badge`;
api.get('/videos/:id/comments', h(async (req, res) => {
  const rows = await q(`${CSEL} WHERE c.video=$1 ORDER BY c.pinned DESC,likes DESC,c.created DESC LIMIT 200`, [+req.params.id, req.me ? req.me.id : 0]);
  const m = mode(req.me); res.json(m === 'off' ? rows : rows.flatMap(c => { if (flag(c.body)) { if (m === 'auto') return []; c.flagged = true; } return [c]; }));
}));
api.post('/videos/:id/comments', need, h(async (req, res) => {
  const [v] = await q('SELECT owner,comments_on,tags FROM videos WHERE id=$1', [+req.params.id]); if (!v) return fail(res, 'Not found', 404);
  if (!v.comments_on) return fail(res, 'Comments are off for this video', 403);
  if (restricted(req.me, 'comments')) return fail(res, 'Commenting is disabled on your account right now', 403);
  const body = String(req.body.body || '').trim(); if (!body || body.length > 500) return fail(res, 'Comment must be 1-500 characters');
  await q('INSERT INTO comments(video,usr,body) VALUES($1,$2,$3)', [+req.params.id, req.me.id, body]); await addScore(req.me.id, v.tags, 2); if (!v.tags.length) await addCreator(req.me.id, v.owner, 2); res.json({ ok: true });
}));
api.post('/comments/:id/like', need, h(async (req, res) => {
  const id = +req.params.id; const [c] = await q('SELECT c.usr,v.owner FROM comments c JOIN videos v ON v.id=c.video WHERE c.id=$1', [id]); if (!c) return fail(res, 'Not found', 404);
  const had = await q('DELETE FROM comment_likes WHERE usr=$1 AND comment=$2 RETURNING 1', [req.me.id, id]);
  let n; if (!had.length) { await q('INSERT INTO comment_likes VALUES($1,$2)', [req.me.id, id]); [{ n }] = await q('SELECT count(*)::int n FROM comment_likes WHERE comment=$1', [id]);
    if (n >= 100 && Math.log10(n) % 1 === 0) { await notify(c.usr, 'milestone', `Your comment reached ${n} likes`); if (c.owner !== c.usr) await notify(c.owner, 'milestone', `A comment on your video reached ${n} likes`); } }
  res.json({ mine: had.length ? 0 : 1 });
}));
api.post('/comments/:id/pin', need, h(async (req, res) => {
  const [c] = await q('SELECT c.video,c.pinned,v.owner FROM comments c JOIN videos v ON v.id=c.video WHERE c.id=$1', [+req.params.id]); if (!c || c.owner !== req.me.id) return fail(res, 'Only the creator can pin comments', 403);
  await q('UPDATE comments SET pinned=false WHERE video=$1', [c.video]); if (!c.pinned) await q('UPDATE comments SET pinned=true WHERE id=$1', [+req.params.id]); res.json({ ok: true });
}));
api.delete('/comments/:id', need, h(async (req, res) => {
  const [c] = await q('SELECT c.usr,v.owner FROM comments c JOIN videos v ON v.id=c.video WHERE c.id=$1', [+req.params.id]); if (!c) return res.json({});
  if (![c.usr, c.owner].includes(req.me.id) && !req.me.is_staff && !req.me.is_admin) return fail(res, 'Not allowed', 403);
  await q('DELETE FROM comments WHERE id=$1', [+req.params.id]); res.json({ ok: true });
}));

// ---------- users / follows / stories ----------
api.get('/users/search', h(async (req, res) => {
  const s = '%' + String(req.query.q || '').replace(/[%_]/g, '') + '%';
  const rows = await q('SELECT u.id,u.username,u.display,u.pfp,u.is_staff,bg.label badge,bg.color badge_color FROM users u LEFT JOIN badges bg ON bg.id=u.badge WHERE u.username ILIKE $1 OR u.display ILIKE $1 ORDER BY u.username LIMIT 20', [s]);
  const m = mode(req.me); res.json(m === 'off' ? rows : rows.flatMap(u => { if (flag(u.display + ' ' + u.username)) { if (m === 'auto') return []; u.flagged = true; } return [u]; }));
}));
api.get('/users/:username', h(async (req, res) => {
  const me = req.me ? req.me.id : 0; const [u] = await q('SELECT u.id,u.username,u.display,u.pfp,u.bio,u.is_staff,u.settings,bg.label badge,bg.color badge_color FROM users u LEFT JOIN badges bg ON bg.id=u.badge WHERE u.uname_lc=$1', [req.params.username.toLowerCase()]);
  if (!u) return fail(res, 'Account not found', 404);
  const rel = await relation(me, u.id), s = { ...DEFAULTS, ...u.settings };
  const [c] = await q('SELECT (SELECT count(*)::int FROM follows WHERE followee=$1) followers,(SELECT count(*)::int FROM follows WHERE follower=$1) following,(SELECT count(*)::int FROM reactions r JOIN videos v ON v.id=r.video WHERE v.owner=$1 AND r.val=1) likes', [u.id]);
  await q('DELETE FROM stories WHERE created<date_trunc(\'month\',now())');
  const [st] = await q('SELECT count(*)::int n FROM stories WHERE usr=$1', [u.id]);
  let videos = [], hidden = false;
  if (allowed(s.videos_vis, rel, me === u.id)) videos = safeVids(req.me, await q(`${VSEL} WHERE ${VIS} AND v.owner=$2 ORDER BY v.created DESC`, [me, u.id])); else hidden = true;
  const m = mode(req.me); let flagged = false; if (m !== 'off' && flag(u.display + ' ' + u.bio)) { if (m === 'auto') { u.display = 'Hidden name'; u.bio = ''; } else flagged = true; }
  delete u.settings;
  res.json({ ...u, ...c, following: rel.f1, follows_me: rel.f2, friends: rel.f1 && rel.f2, has_story: st.n > 0 && allowed(s.story_vis, rel, me === u.id), videos, videos_hidden: hidden, flagged });
}));
api.post('/users/:id/follow', need, h(async (req, res) => {
  const id = +req.params.id; if (id === req.me.id) return fail(res, 'You cannot follow yourself');
  const del = await q('DELETE FROM follows WHERE follower=$1 AND followee=$2 RETURNING 1', [req.me.id, id]);
  if (!del.length) { await q('INSERT INTO follows VALUES($1,$2) ON CONFLICT DO NOTHING', [req.me.id, id]); const fr = await isFriend(req.me.id, id); await notify(id, 'follow', fr ? `${req.me.display} followed you back. You are now friends` : `${req.me.display} followed you`, req.me.id); }
  res.json({ following: !del.length });
}));
api.post('/story', need, upload.single('file'), h(async (req, res) => {
  const f = req.file; if (!f) return fail(res, 'Choose a file'); const kind = /^video\//.test(f.mimetype) ? 'video' : /^image\//.test(f.mimetype) ? 'image' : null; if (!kind) return fail(res, 'Photos or videos only');
  await q('DELETE FROM stories WHERE created<date_trunc(\'month\',now())'); const [n] = await q('SELECT count(*)::int n FROM stories WHERE usr=$1', [req.me.id]); if (n.n >= 4) return fail(res, 'Your story already has 4 items. Delete one first');
  const d = +req.body.duration || 0; if (kind === 'video' && !(d >= 1 && d <= 10)) return fail(res, 'Story videos must be 1 to 10 seconds');
  await q('INSERT INTO stories(usr,media,kind,duration) VALUES($1,$2,$3,$4)', [req.me.id, await saveMedia(f), kind, kind === 'video' ? d : 5]); res.json({ ok: true });
}));
api.delete('/story/:id', need, h(async (req, res) => { await q('DELETE FROM stories WHERE id=$1 AND usr=$2', [+req.params.id, req.me.id]); res.json({ ok: true }); }));
api.get('/users/:id/story', h(async (req, res) => {
  const id = +req.params.id, me = req.me ? req.me.id : 0; const [u] = await q('SELECT settings FROM users WHERE id=$1', [id]); if (!u) return res.json([]);
  await q('DELETE FROM stories WHERE created<date_trunc(\'month\',now())');
  if (!allowed({ ...DEFAULTS, ...u.settings }.story_vis, await relation(me, id), me === id)) return res.json([]);
  res.json(await q('SELECT id,media,kind,duration FROM stories WHERE usr=$1 ORDER BY id', [id]));
}));

// ---------- chat ----------
api.get('/friends', need, h(async (req, res) => res.json(await q('SELECT u.id,u.username,u.display,u.pfp FROM follows a JOIN follows b ON b.follower=a.followee AND b.followee=a.follower JOIN users u ON u.id=a.followee WHERE a.follower=$1 ORDER BY u.display', [req.me.id]))));
api.get('/chats', need, h(async (req, res) => res.json(await q(`SELECT t.id,t.kind,t.name,m.status,(SELECT json_agg(json_build_object('id',u.id,'username',u.username,'display',u.display,'pfp',u.pfp)) FROM members mm JOIN users u ON u.id=mm.usr WHERE mm.thread=t.id AND mm.status='active') people,(SELECT body FROM messages x WHERE x.thread=t.id ORDER BY id DESC LIMIT 1) last FROM threads t JOIN members m ON m.thread=t.id AND m.usr=$1 ORDER BY t.last_at DESC`, [req.me.id]))));
api.post('/chats/dm', need, h(async (req, res) => {
  const o = +req.body.user; if (!(await isFriend(req.me.id, o))) return fail(res, 'You can only message friends', 403);
  const key = [req.me.id, o].sort((a, b) => a - b).join('-'); let [t] = await q('SELECT id FROM threads WHERE dmkey=$1', [key]);
  if (!t) { [t] = await q("INSERT INTO threads(kind,dmkey) VALUES('dm',$1) RETURNING id", [key]); await q('INSERT INTO members(thread,usr) VALUES($1,$2),($1,$3)', [t.id, req.me.id, o]); }
  res.json({ id: t.id });
}));
api.post('/chats/group', need, h(async (req, res) => {
  const ids = [...new Set((req.body.members || []).map(Number))].filter(x => x !== req.me.id), name = String(req.body.name || '').trim().slice(0, 40);
  if (!name) return fail(res, 'Give the group a name'); if (!ids.length || ids.length > 8) return fail(res, 'Add 1 to 8 friends');
  for (const i of ids) if (!(await isFriend(req.me.id, i))) return fail(res, 'Only friends can be added', 403);
  const [t] = await q("INSERT INTO threads(kind,name,owner) VALUES('group',$1,$2) RETURNING id", [name, req.me.id]); await q('INSERT INTO members(thread,usr) VALUES($1,$2)', [t.id, req.me.id]);
  for (const i of ids) { const [u] = await q('SELECT settings FROM users WHERE id=$1', [i]); const ask = { ...DEFAULTS, ...u.settings }.group_req;
    await q('INSERT INTO members(thread,usr,status) VALUES($1,$2,$3)', [t.id, i, ask ? 'pending' : 'active']); if (ask) await notify(i, 'group', `${req.me.display} invited you to the group "${name}"`, t.id); }
  res.json({ id: t.id });
}));
api.post('/chats/:id/accept', need, h(async (req, res) => {
  const id = +req.params.id; if (req.body.accept) await q("UPDATE members SET status='active' WHERE thread=$1 AND usr=$2 AND status='pending'", [id, req.me.id]); else await q('DELETE FROM members WHERE thread=$1 AND usr=$2 AND status=\'pending\'', [id, req.me.id]);
  await q("UPDATE notifs SET seen=true WHERE usr=$1 AND type='group' AND ref=$2", [req.me.id, id]); res.json({ ok: true });
}));
const member = async (t, u) => (await q("SELECT 1 FROM members WHERE thread=$1 AND usr=$2 AND status='active'", [t, u])).length > 0;
api.get('/chats/:id/messages', need, h(async (req, res) => {
  const id = +req.params.id; if (!(await member(id, req.me.id))) return fail(res, 'Not in this chat', 403);
  const rows = await q('SELECT m.id,m.body,m.media,m.video,m.created,m.sender,u.display,u.username FROM messages m JOIN users u ON u.id=m.sender WHERE m.thread=$1 AND m.id>$2 ORDER BY m.id DESC LIMIT 100', [id, +req.query.after || 0]);
  const md = mode(req.me); res.json(rows.reverse().map(m => { if (md !== 'off' && flag(m.body)) { if (md === 'auto') m.body = '[Message hidden by Safety Mode]'; else m.flagged = true; } return m; }));
}));
api.post('/chats/:id/messages', need, upload.single('file'), h(async (req, res) => {
  const id = +req.params.id; if (!(await member(id, req.me.id))) return fail(res, 'Not in this chat', 403);
  const [t] = await q('SELECT kind,dmkey FROM threads WHERE id=$1', [id]);
  if (t.kind === 'dm') { const o = t.dmkey.split('-').map(Number).find(x => x !== req.me.id); if (!(await isFriend(req.me.id, o))) return fail(res, 'You are no longer friends', 403); }
  const body = String(req.body.body || '').slice(0, 2000); let media = null;
  if (req.file) { if (!/^image\//.test(req.file.mimetype)) return fail(res, 'Images only'); media = await saveMedia(req.file); }
  if (!body && !media && !req.body.video) return fail(res, 'Empty message');
  await q('INSERT INTO messages(thread,sender,body,media,video) VALUES($1,$2,$3,$4,$5)', [id, req.me.id, body, media, +req.body.video || null]); await q('UPDATE threads SET last_at=now() WHERE id=$1', [id]); res.json({ ok: true });
}));

// ---------- notifications ----------
api.get('/notifications', need, h(async (req, res) => res.json(await q("SELECT n.*,(SELECT status FROM members m WHERE m.thread=n.ref AND m.usr=n.usr AND n.type='group') gstatus FROM notifs n WHERE usr=$1 ORDER BY id DESC LIMIT 60", [req.me.id]))));
api.post('/notifications/read', need, h(async (req, res) => { await q("UPDATE notifs SET seen=true WHERE usr=$1 AND type<>'group'", [req.me.id]); res.json({ ok: true }); }));

// ---------- staff ----------
async function target(req, res) {
  const [t] = await q('SELECT * FROM users WHERE id=$1', [+req.params.id]); if (!t) { fail(res, 'Account not found', 404); return null; }
  if (t.is_admin && !req.me.is_admin) { fail(res, 'You cannot act on the Wyre account', 403); return null; }
  if (t.is_staff && !req.me.is_admin && t.id !== req.me.id) { fail(res, 'Only Wyre can act on staff accounts', 403); return null; }
  return t;
}
api.get('/staff/users', need, staff, h(async (req, res) => {
  const s = '%' + String(req.query.q || '').replace(/[%_]/g, '') + '%';
  const rows = await q('SELECT id,username,display,email,verified,is_staff,is_admin,created,(SELECT count(*)::int FROM videos WHERE owner=users.id) videos FROM users WHERE username ILIKE $1 OR display ILIKE $1 OR email ILIKE $1 ORDER BY username LIMIT 30', [s]);
  for (const r of rows) { r.restr = await q('SELECT id,kind,until,reason FROM restr WHERE usr=$1 AND (until IS NULL OR until>now())', [r.id]); r.badges = await q('SELECT id,label,color FROM badges WHERE usr=$1', [r.id]); }
  res.json(rows);
}));
api.post('/staff/users/:id/warn', need, staff, h(async (req, res) => {
  const t = await target(req, res); if (!t) return; const { kind, hours, reason } = req.body;
  if (!['comments', 'posting'].includes(kind) || !(+hours > 0)) return fail(res, 'Choose a feature and a number of hours');
  await q('INSERT INTO restr(usr,kind,until,reason) VALUES($1,$2,$3,$4)', [t.id, kind, hrs(+hours), reason || '']); await notify(t.id, 'warning', `Warning: ${kind} disabled for ${hours} hour(s). ${reason || ''}`); res.json({ ok: true });
}));
api.post('/staff/users/:id/block', need, staff, h(async (req, res) => { const t = await target(req, res); if (!t) return; await q('INSERT INTO restr(usr,kind,until,reason) VALUES($1,$2,$3,$4)', [t.id, 'blocked', +req.body.hours > 0 ? hrs(+req.body.hours) : null, req.body.reason || '']); res.json({ ok: true }); }));
api.post('/staff/users/:id/unblock', need, staff, h(async (req, res) => { const t = await target(req, res); if (!t) return; await q('DELETE FROM restr WHERE usr=$1', [t.id]); res.json({ ok: true }); }));
api.post('/staff/users/:id/rename', need, staff, h(async (req, res) => {
  const t = await target(req, res); if (!t) return; const { username, display } = req.body;
  if (username) { const x = await q('SELECT 1 FROM users WHERE uname_lc=$1 AND id<>$2', [username.toLowerCase(), t.id]); if (x.length || !username.trim()) return fail(res, 'Username unavailable'); await q('UPDATE users SET username=$1,uname_lc=$2 WHERE id=$3', [username, username.toLowerCase(), t.id]); }
  if (display) await q('UPDATE users SET display=$1 WHERE id=$2', [display, t.id]); res.json({ ok: true });
}));
api.post('/staff/users/:id/badge', need, staff, h(async (req, res) => { const t = await target(req, res); if (!t) return; const { label, color } = req.body; if (!label || !/^#[0-9a-fA-F]{6}$/.test(color || '')) return fail(res, 'Give a label and a hex color'); await q('INSERT INTO badges(usr,label,color) VALUES($1,$2,$3)', [t.id, label.slice(0, 20), color]); res.json({ ok: true }); }));
api.delete('/staff/badges/:id', need, staff, h(async (req, res) => { await q('DELETE FROM badges WHERE id=$1', [+req.params.id]); res.json({ ok: true }); }));
api.delete('/staff/users/:id', need, staff, h(async (req, res) => { const t = await target(req, res); if (!t) return; if (t.is_admin) return fail(res, 'Cannot delete Wyre'); await q('DELETE FROM users WHERE id=$1', [t.id]); res.json({ ok: true }); }));
api.post('/staff/users/:id/promote', need, h(async (req, res) => { if (!req.me.is_admin) return fail(res, 'Only Wyre can promote staff', 403); await q('UPDATE users SET is_staff=$1 WHERE id=$2 AND NOT is_admin', [!!req.body.staff, +req.params.id]); res.json({ ok: true }); }));

app.use('/api', api);
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

(async () => {
  await pool.query(SCHEMA);
  if (process.env.WYRE_ADMIN_PASSWORD && !(await q("SELECT 1 FROM users WHERE uname_lc='wyre'")).length)
    await q("INSERT INTO users(username,uname_lc,display,pass,is_admin,is_staff) VALUES('Wyre','wyre','Wyre',$1,true,true)", [await bcrypt.hash(process.env.WYRE_ADMIN_PASSWORD, 10)]);
  app.listen(process.env.PORT || 3000, () => console.log('Wyre running'));
})().catch(e => { console.error(e); process.exit(1); });
