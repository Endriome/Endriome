// Stores uploads in Cloudflare R2 when it is set up, otherwise in the database in 1 MB pieces.
// Files are streamed through, never held in memory whole, so big videos do not crash a small server.
const crypto = require('crypto'), https = require('https');
const { q, one } = require('./db');
const E = process.env, CHUNK = 1024 * 1024;
const r2on = !!(E.R2_BUCKET && E.R2_ACCOUNT_ID && E.R2_ACCESS_KEY_ID && E.R2_SECRET_ACCESS_KEY && E.R2_PUBLIC_URL);
const r2url = (E.R2_PUBLIC_URL || '').replace(/\/+$/, '');
const maxBytes = (+E.MAX_UPLOAD_MB || (r2on ? 500 : 100)) * CHUNK;
const TYPES = { 'video/mp4': 'video/mp4', 'video/quicktime': 'video/mp4', 'video/x-m4v': 'video/mp4', 'video/webm': 'video/webm', 'image/jpeg': 'image/jpeg', 'image/png': 'image/png', 'image/webp': 'image/webp', 'image/gif': 'image/gif' };

const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest(), sha = s => crypto.createHash('sha256').update(s).digest('hex');
function sign({ method, path, headers, id, secret, region, date }) { // AWS Signature V4, which R2 uses
  const day = date.slice(0, 8), names = Object.keys(headers).sort(), signed = names.join(';');
  const canon = [method, path, '', ...names.map(n => `${n}:${headers[n]}`), '', signed, headers['x-amz-content-sha256']].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`, key = ['s3', 'aws4_request'].reduce(hmac, hmac(hmac('AWS4' + secret, day), region));
  return `AWS4-HMAC-SHA256 Credential=${id}/${scope},SignedHeaders=${signed},Signature=${hmac(key, ['AWS4-HMAC-SHA256', date, scope, sha(canon)].join('\n')).toString('hex')}`;
}
function r2(method, key, body, mime, size) {
  return new Promise((ok, no) => {
    const host = `${E.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, path = `/${E.R2_BUCKET}/${key}`, date = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
    const headers = { host, 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD', 'x-amz-date': date, ...(mime ? { 'content-type': mime } : {}) };
    const auth = sign({ method, path, headers, id: E.R2_ACCESS_KEY_ID, secret: E.R2_SECRET_ACCESS_KEY, region: 'auto', date });
    const rq = https.request({ host, path, method, headers: { ...headers, authorization: auth, ...(body ? { 'content-length': size, 'cache-control': 'public,max-age=31536000' } : {}) } }, rs => {
      let t = ''; rs.on('data', d => t += d); rs.on('end', () => rs.statusCode < 300 ? ok() : no(new Error(`Cloudflare R2 refused the file (${rs.statusCode}): ${t.slice(0, 300)}`)));
    });
    rq.on('error', no); if (body) { body.on('error', no); body.on('aborted', () => { rq.destroy(); no(new Error('Upload cancelled')); }); body.pipe(rq); } else rq.end();
  });
}
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
async function save(req, owner) {
  const mime = TYPES[(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()], size = +req.headers['content-length'];
  if (!mime) throw bad('Use an MP4, MOV or WebM video, or a JPG, PNG, WebP or GIF picture.');
  if (!size) throw bad('That file is empty.');
  if (size > maxBytes) throw bad(`That file is too big. The limit is ${Math.round(maxBytes / CHUNK)} MB.`, 413);
  if (mime.startsWith('image/') && size > 12 * CHUNK) throw bad('Pictures can be up to 12 MB.', 413);
  const key = crypto.randomUUID();
  if (r2on) { await r2('PUT', key, req, mime, size); return one("INSERT INTO media(mime,key,store,size,owner) VALUES($1,$2,'r2',$3,$4) RETURNING id,key", [mime, key, size, owner]); }
  const m = await one("INSERT INTO media(mime,key,store,size,owner) VALUES($1,$2,'chunks',$3,$4) RETURNING id,key", [mime, key, size, owner]);
  try {
    let parts = [], len = 0, idx = 0, total = 0;
    const flush = async () => { const b = Buffer.concat(parts); parts = []; len = 0; for (let o = 0; o < b.length; o += CHUNK) { const c = b.subarray(o, o + CHUNK); if (c.length < CHUNK && total < size) { parts = [c]; len = c.length; break; } await q('INSERT INTO media_chunks VALUES($1,$2,$3)', [m.id, idx++, c]); } };
    for await (const c of req) { parts.push(c); len += c.length; total += c.length; if (len >= CHUNK) await flush(); }
    if (len) { total = size; await flush(); }
  } catch (e) { await q('DELETE FROM media WHERE id=$1', [m.id]); throw e; }
  return m;
}
// Saves a small file that ships with the site, like Rio's pictures.
async function keep(buf, mime, owner) { const m = await one("INSERT INTO media(mime,key,store,size,owner) VALUES($1,$2,'chunks',$3,$4) RETURNING id", [mime, crypto.randomUUID(), buf.length, owner]); for (let i = 0; i * CHUNK < buf.length; i++) await q('INSERT INTO media_chunks VALUES($1,$2,$3)', [m.id, i, buf.subarray(i * CHUNK, (i + 1) * CHUNK)]); return m.id; }
async function serve(req, res) {
  const m = await one('SELECT id,mime,store,size::int size FROM media WHERE key=$1', [req.params.key]);
  if (!m) return res.sendStatus(404);
  if (m.store === 'r2') return res.redirect(302, r2url + '/' + req.params.key);
  let s = 0, e = m.size - 1; const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r) { if (r[1]) { s = +r[1]; e = Math.min(r[2] ? +r[2] : e, e, s + 2 * CHUNK - 1); } else s = Math.max(0, m.size - +r[2]); if (s > e) return res.status(416).set('Content-Range', `bytes */${m.size}`).end(); }
  res.status(r ? 206 : 200).set({ 'Content-Type': m.mime, 'Accept-Ranges': 'bytes', 'Content-Length': String(e - s + 1), 'Cache-Control': 'private,max-age=31536000,immutable', ...(r ? { 'Content-Range': `bytes ${s}-${e}/${m.size}` } : {}) });
  if (req.method === 'HEAD') return res.end();
  for (let p = s; p <= e;) {
    const i = Math.floor(p / CHUNK), off = p - i * CHUNK, n = Math.min(CHUNK - off, e - p + 1);
    const c = m.store === 'db' ? await one('SELECT substring(data from $2::int for $3::int) d FROM media WHERE id=$1', [m.id, p + 1, n]) : await one('SELECT substring(data from $3::int for $4::int) d FROM media_chunks WHERE media=$1 AND idx=$2', [m.id, i, off + 1, n]);
    if (!c || !c.d || !c.d.length || res.destroyed) return res.destroy();
    if (!res.write(c.d)) await new Promise(ok => { res.once('drain', ok); res.once('close', ok); });
    p += c.d.length;
  }
  res.end();
}
// Clears last month's stories and any file nothing points at any more (deleted videos, accounts, replaced pictures).
async function sweep() {
  await q("DELETE FROM stories WHERE created<date_trunc('month',now())");
  await q("DELETE FROM codes WHERE exp<now()"); await q("DELETE FROM sessions WHERE created<now()-interval '90 days'");
  const dead = await q(`SELECT id,key,store FROM media m WHERE created<now()-interval '3 hours' AND NOT EXISTS(SELECT 1 FROM videos WHERE media=m.id OR thumb=m.id OR m.id=ANY(slides)) AND NOT EXISTS(SELECT 1 FROM users WHERE pfp=m.id OR banner=m.id) AND NOT EXISTS(SELECT 1 FROM stories WHERE media=m.id) AND NOT EXISTS(SELECT 1 FROM messages WHERE media=m.id) AND NOT EXISTS(SELECT 1 FROM comments WHERE media=m.id) LIMIT 200`);
  for (const d of dead) { try { if (d.store === 'r2') { if (!r2on) continue; await r2('DELETE', d.key); } await q('DELETE FROM media WHERE id=$1', [d.id]); } catch (e) { console.error('Cleanup:', e.message); } }
  return dead.length;
}
module.exports = { save, keep, serve, sweep, sign, r2on, r2url, maxBytes };
