// Voice and video calls. Sound and picture go straight between the browsers in the call; the server only introduces them.
import { S, h, icon, iconBtn, btn, app, api, post, toast, oops } from './util.js';
import { avatar, name } from './parts.js';

let call = null, ring = null; const box = h('section', { id: 'call', 'aria-label': 'Call', hidden: true }), card = h('section', { id: 'ring', role: 'alertdialog', 'aria-label': 'Incoming call', hidden: true });
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
export const inCall = t => !!call && call.thread === t;

// ---------- ringing ----------
let tone = null;
function sound(kind) { stopSound(); try { const c = new AudioContext(), beep = () => (kind === 'in' ? [[660, 0], [880, .18], [660, .36]] : [[440, 0]]).forEach(([f, t]) => { const o = c.createOscillator(), g = c.createGain(), at = c.currentTime + t; o.frequency.value = f; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(.09, at + .02); g.gain.exponentialRampToValueAtTime(.0008, at + (kind === 'in' ? .3 : .9)); o.connect(g).connect(c.destination); o.start(at); o.stop(at + 1); }); beep(); tone = { c, i: setInterval(beep, kind === 'in' ? 1900 : 3200) }; } catch (e) { } }
function stopSound() { if (tone) { clearInterval(tone.i); tone.c.close().catch(() => { }); tone = null; } }
const stopRing = () => { if (!ring) return; clearTimeout(ring.t); ring = null; card.hidden = true; stopSound(); };
async function ringing(thread) {
  if (inCall(thread) || (ring && ring.thread === thread)) return; let i; try { i = await api(`/chats/${thread}/call`); } catch (e) { return; } if (!i.n || !i.starter) return;
  if (call || ring) return toast(`${i.title || i.starter.display} is calling. Open Chat to join.`);
  const yes = cam => { stopRing(); join(thread, cam); }; ring = { thread, t: setTimeout(stopRing, 45000) };
  card.replaceChildren(avatar(i.starter, 60), h('div', { class: 'two' }, name(i.starter), h('small', {}, `${i.video ? 'Video call' : 'Voice call'}${i.title ? ' in ' + i.title : ''}`)), h('div', { class: 'row' }, btn('Answer', () => yes(false), '', 'phone'), btn('Video', () => yes(true), 'soft', 'camera'), btn('Decline', () => { stopRing(); post(`/chats/${thread}/call/decline`).catch(() => { }); }, 'danger'))); card.hidden = false; sound('in');
}

// ---------- joining and leaving ----------
export async function join(thread, cam) {
  if (inCall(thread)) return show(true); if (call) await leave(); stopRing();
  if (!navigator.mediaDevices || !window.RTCPeerConnection) return toast('This browser cannot make calls.');
  const c = call = { thread, me: newId(), pcs: new Map(), users: new Map(), mic: true, cam: !!cam, local: new MediaStream(), q: Promise.resolve(), met: false, title: '' }; draw(); show(true);
  try {
    const got = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: cam ? CAM : false }).catch(async e => { if (!cam) throw e; c.cam = false; toast('The camera did not open, so this is a voice call.'); return navigator.mediaDevices.getUserMedia({ audio: true }); });
    if (call !== c) return got.getTracks().forEach(t => t.stop()); got.getTracks().forEach(t => c.local.addTrack(t));
  } catch (e) { end(c); return toast('Allow the microphone in your browser, then call again.'); }
  try { const r = await post(`/chats/${thread}/call/join`, { peer: c.me, cam: c.cam, mic: true }); if (call !== c) return; c.ice = r.ice; for (const p of r.peers) offer(c, p); await people(c); if (!r.peers.length) { sound('out'); c.lonely = setTimeout(() => { if (call === c && !c.met) { leave(); toast('No answer'); } }, 45000); } }
  catch (e) { end(c); return oops(e); }
  if (!S.muted) { S.muted = true; document.dispatchEvent(new Event('mute')); } // keeps feed videos quiet during the call
  c.start = Date.now(); c.beat = setInterval(async () => { clock(); if (Date.now() - (c.last || 0) < 10000) return; c.last = Date.now(); beat(c); }, 1000); draw();
}
const CAM = { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 }, frameRate: { ideal: 24 } };
async function beat(c) { try { const r = await post(`/chats/${c.thread}/call/beat`, { peer: c.me, cam: c.cam, mic: c.mic }); if (r.gone && call === c) { const j = await post(`/chats/${c.thread}/call/join`, { peer: c.me, cam: c.cam, mic: c.mic, again: true }); for (const p of j.peers) if (!c.pcs.has(p)) offer(c, p); } } catch (e) { if (e.status === 403 && call === c) { end(c); toast(e.message); } } }
function end(c) { clearInterval(c.beat); clearTimeout(c.lonely); stopSound(); c.pcs.forEach(shut); c.local.getTracks().forEach(t => t.stop()); if (call === c) { call = null; box.hidden = true; box.replaceChildren(); document.dispatchEvent(new Event('call')); } }
export async function leave() { const c = call; if (!c) return; end(c); try { await post(`/chats/${c.thread}/call/leave`, { peer: c.me }); } catch (e) { } }
addEventListener('pagehide', () => { if (call) navigator.sendBeacon(`/api/chats/${call.thread}/call/leave`, new Blob([JSON.stringify({ peer: call.me })], { type: 'application/json' })); });

// ---------- connections ----------
const send = (c, to, data) => c.q = c.q.then(() => call === c && post(`/chats/${c.thread}/call/signal`, { peer: c.me, to, data })).catch(() => { });
function link(c, id, first) {
  const pc = new RTCPeerConnection({ iceServers: c.ice || [] }), p = { pc, first, ice: [], tries: 0, el: h('video', { autoplay: true, playsinline: true }), au: h('audio', { autoplay: true }) }; c.pcs.set(id, p); p.el.muted = true; document.body.append(p.au); // sound has its own player, so redrawing never interrupts it
  pc.onicecandidate = e => e.candidate && send(c, id, { ice: e.candidate.toJSON() }); pc.ontrack = e => { const x = e.track.kind === 'audio' ? p.au : p.el; x.srcObject = new MediaStream([e.track]); x.play().catch(() => { }); };
  pc.onconnectionstatechange = () => { p.state = pc.connectionState; if (p.state === 'connected') { p.tries = 0; meet(c); } if (p.state === 'failed' && first && p.tries++ < 3) sdp(c, id, p, true); draw(); }; draw(); return p;
}
const shut = p => { p.pc.close(); p.au.srcObject = null; p.au.remove(); };
const meet = c => { c.met = true; clearTimeout(c.lonely); stopSound(); };
async function sdp(c, id, p, again) { try { await p.pc.setLocalDescription(await p.pc.createOffer({ iceRestart: !!again })); send(c, id, { sdp: p.pc.localDescription }); } catch (e) { console.error(e); } }
async function offer(c, id) { const p = link(c, id, true); for (const k of ['audio', 'video']) { const t = p.pc.addTransceiver(k, { direction: 'sendrecv' }), track = c.local.getTracks().find(x => x.kind === k); if (track) await t.sender.replaceTrack(track); } sdp(c, id, p); }
async function signal(c, id, d) {
  let p = c.pcs.get(id); if (!p) { if (!d.sdp || d.sdp.type !== 'offer') return; p = link(c, id, false); } const pc = p.pc;
  if (d.sdp) { await pc.setRemoteDescription(d.sdp); if (d.sdp.type === 'offer') { for (const t of pc.getTransceivers()) { t.direction = 'sendrecv'; const k = c.local.getTracks().find(x => x.kind === t.receiver.track.kind); if (k && !t.sender.track) await t.sender.replaceTrack(k); } await pc.setLocalDescription(await pc.createAnswer()); send(c, id, { sdp: pc.localDescription }); } for (const i of p.ice.splice(0)) await pc.addIceCandidate(i).catch(() => { }); }
  else if (d.ice) { if (pc.remoteDescription) await pc.addIceCandidate(d.ice).catch(() => { }); else p.ice.push(d.ice); }
}
async function people(c) { // who is here now, and whose camera is on
  let i; try { i = await api(`/chats/${c.thread}/call`); } catch (e) { return; } if (call !== c) return; c.title = i.title || ''; if (!i.n) return; const here = new Map(i.peers.map(p => [p.peer, p])); if (!here.has(c.me)) return;
  c.users = here; for (const [id, p] of c.pcs) if (!here.has(id)) { shut(p); c.pcs.delete(id); } if (c.pcs.size) c.had = true; draw();
  if (!c.title && c.had && here.size === 1) { end(c); post(`/chats/${c.thread}/call/leave`, { peer: c.me }).catch(() => { }); toast('Call ended'); }
}
let line = Promise.resolve();
export function event(e) {
  if (e.type === 'ring') ringing(e.thread);
  else if (e.type === 'answered') { if (ring && ring.thread === e.thread) stopRing(); if (inCall(e.thread) && e.peer && e.peer !== call.me) { end(call); toast('This call moved to your other device'); } }
  else if (e.type === 'declined') { if (inCall(e.thread)) { end(call); toast('They cannot talk right now'); } }
  else if (e.type === 'call') { if (!e.n && ring && ring.thread === e.thread) stopRing(); if (inCall(e.thread)) people(call); }
  else if (e.type === 'signal' && inCall(e.thread) && e.to === call.me) { const c = call; line = line.then(() => call === c && signal(c, e.from, e.data)).catch(x => console.error(x)); }
}

// ---------- the window ----------
async function camera() {
  const c = call; if (!c) return; const old = c.local.getVideoTracks()[0]; let track = null;
  if (old) { old.stop(); c.local.removeTrack(old); } else try { track = (await navigator.mediaDevices.getUserMedia({ video: CAM })).getVideoTracks()[0]; } catch (e) { return toast('Allow the camera in your browser, then try again.'); }
  if (call !== c) return track && track.stop(); if (track) c.local.addTrack(track); c.cam = !!track; for (const p of c.pcs.values()) { const t = p.pc.getTransceivers().find(x => x.receiver.track.kind === 'video'); if (t) await t.sender.replaceTrack(track).catch(() => { }); } draw(); beat(c);
}
const mic = () => { if (!call) return; call.mic = !call.mic; call.local.getAudioTracks().forEach(t => t.enabled = call.mic); draw(); beat(call); };
const show = big => { box.hidden = false; box.classList.toggle('mini', !big); };
const clock = () => { const t = box.querySelector('.ctime'); if (t && call && call.met) { call.since ||= Date.now(); const s = Math.floor((Date.now() - call.since) / 1000); t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } };
const myEl = h('video', { autoplay: true, playsinline: true, class: 'mirror' }); myEl.muted = true;
function draw() {
  const c = call; if (!c) return; if (myEl.srcObject !== c.local) myEl.srcObject = c.local;
  const tile = (el, u, cam, micOn, note) => h('div', { class: 'ctile' + (cam ? ' live' : '') }, el, h('div', { class: 'cface' }, u ? avatar(u, 78) : null), h('span', { class: 'cname' }, micOn ? null : icon('micoff', 15), u ? u.display : 'Connecting'), note ? h('small', {}, note) : null);
  const tiles = [...c.pcs].map(([id, p]) => { const i = c.users.get(id); return tile(p.el, i && i.user, i && i.cam && p.state === 'connected', !i || i.mic, p.state === 'connected' ? '' : p.state === 'failed' && p.tries > 2 ? 'Cannot connect on this network' : 'Connecting'); });
  tiles.push(tile(myEl, S.me && { ...S.me, display: 'You' }, c.cam, c.mic, ''));
  const b = (ic, l, fn, on, cls = '') => { const x = iconBtn(ic, l, fn, 'cbtn ' + cls); if (on !== null) x.setAttribute('aria-pressed', String(on)); return x; };
  box.replaceChildren(h('header', {}, h('b', {}, c.title || (c.pcs.size ? 'In a call' : 'Calling')), h('span', { class: 'ctime' }, c.met ? '' : c.pcs.size ? 'Connecting' : 'Waiting for someone to answer'), iconBtn('down', 'Make smaller or bigger', () => box.classList.toggle('mini'), 'csize')), h('div', { class: 'ctiles n' + Math.min(tiles.length, 5) }, tiles), h('footer', {}, b(c.mic ? 'mic' : 'micoff', c.mic ? 'Mute' : 'Unmute', mic, c.mic), b(c.cam ? 'camera' : 'videooff', c.cam ? 'Turn camera off' : 'Turn camera on', camera, c.cam), b('hangup', 'Leave call', leave, null, 'hang'))); clock();
  [myEl, ...[...c.pcs.values()].map(p => p.el)].forEach(v => v.play().catch(() => { })); document.dispatchEvent(new Event('call'));
}
document.body.append(box, card);
