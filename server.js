// Respect War — static file + WebSocket room relay (no dependencies)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = +process.env.PORT || 3000;
const ROOT = __dirname;
const ROOM_TTL = 3 * 60 * 60 * 1000; // 3h idle
const MAX_MSG = 1 << 20;            // 1 MB

let indexHtml = null;
function loadIndex() { try { indexHtml = fs.readFileSync(path.join(ROOT, 'index.html')); } catch (e) { indexHtml = Buffer.from('index.html missing'); } }
loadIndex();

const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  if (u === '/' || u === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
    return res.end(indexHtml);
  }
  res.writeHead(302, { location: '/' }); res.end();
});

/* ---------- minimal RFC6455 ---------- */
function frame(str) {
  const p = Buffer.from(str);
  let h;
  if (p.length < 126) { h = Buffer.alloc(2); h[1] = p.length; }
  else if (p.length < 65536) { h = Buffer.alloc(4); h[1] = 126; h.writeUInt16BE(p.length, 2); }
  else { h = Buffer.alloc(10); h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
  h[0] = 0x81;
  return Buffer.concat([h, p]);
}
function ctrl(op, payload = Buffer.alloc(0)) { const h = Buffer.from([0x80 | op, payload.length]); return Buffer.concat([h, payload]); }

server.on('upgrade', (req, sock) => {
  if (req.url.split('?')[0] !== '/ws' || (req.headers.upgrade || '').toLowerCase() !== 'websocket') { sock.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { sock.destroy(); return; }
  const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  sock.setNoDelay(true);
  const c = { sock, buf: Buffer.alloc(0), frag: [], alive: true, room: null, role: -1 };
  sock.on('data', d => { c.buf = Buffer.concat([c.buf, d]); if (c.buf.length > MAX_MSG * 2) return sock.destroy(); parse(c); });
  sock.on('close', () => left(c));
  sock.on('error', () => left(c));
});

function parse(c) {
  for (;;) {
    const b = c.buf; if (b.length < 2) return;
    const fin = b[0] & 0x80, op = b[0] & 0x0f, masked = b[1] & 0x80;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
    if (len > MAX_MSG) return c.sock.destroy();
    const mOff = off; if (masked) off += 4;
    if (b.length < off + len) return;
    let p = b.subarray(off, off + len);
    if (masked) { const m = b.subarray(mOff, mOff + 4); p = Buffer.from(p); for (let i = 0; i < p.length; i++) p[i] ^= m[i & 3]; }
    c.buf = b.subarray(off + len);
    if (op === 8) { try { c.sock.write(ctrl(8)); } catch (e) {} c.sock.end(); return; }
    if (op === 9) { try { c.sock.write(ctrl(10, p.subarray(0, 125))); } catch (e) {} continue; }
    if (op === 10) { c.alive = true; continue; }
    if (op === 1 || op === 2 || op === 0) {
      c.frag.push(p);
      if (fin) { const msg = Buffer.concat(c.frag).toString('utf8'); c.frag = []; c.alive = true; onMsg(c, msg); }
    }
  }
}
function send(c, obj) { if (c && !c.sock.destroyed) { try { c.sock.write(frame(JSON.stringify(obj))); } catch (e) {} } }

/* ---------- rooms ---------- */
const rooms = new Map(); // code -> {conns:[c0,c1], log:[{from,seq,d}], seq, cids:[Set,Set], t, tok:[t0,t1]}
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() { let s; do { s = ''; for (let i = 0; i < 5; i++) s += ABC[crypto.randomInt(ABC.length)]; } while (rooms.has(s)); return s; }
function peerState(r) { r.conns.forEach((x, i) => send(x, { t: 'peer', on: !!r.conns[1 - i] && !r.conns[1 - i].sock.destroyed, joined: !!r.tok[1] })); }

function onMsg(c, raw) {
  let m; try { m = JSON.parse(raw); } catch (e) { return; }
  if (m.t === 'ping') return send(c, { t: 'pong' });
  if (m.t === 'create') {
    const code = newCode(), tok0 = crypto.randomBytes(9).toString('hex');
    const r = { conns: [c, null], log: [], seq: 0, cids: [new Set(), new Set()], t: Date.now(), tok: [tok0, null] };
    rooms.set(code, r); c.room = code; c.role = 0;
    send(c, { t: 'room', code, role: 0, tok: tok0 }); peerState(r); return;
  }
  if (m.t === 'join') {
    const code = String(m.code || '').toUpperCase().trim(), r = rooms.get(code);
    if (!r) return send(c, { t: 'err', m: 'الغرفة مش موجودة — تأكد من الكود' });
    if (r.tok[1]) return send(c, { t: 'err', m: 'الغرفة مليانة — فيها لاعبين' });
    r.tok[1] = crypto.randomBytes(9).toString('hex'); r.conns[1] = c; c.room = code; c.role = 1; r.t = Date.now();
    send(c, { t: 'room', code, role: 1, tok: r.tok[1] }); peerState(r); return;
  }
  if (m.t === 'rejoin') {
    const code = String(m.code || '').toUpperCase(), r = rooms.get(code), role = m.role === 1 ? 1 : 0;
    if (!r || r.tok[role] !== m.tok) return send(c, { t: 'err', m: 'انتهت الغرفة', fatal: true });
    const old = r.conns[role]; if (old && old !== c) { old.room = null; try { old.sock.destroy(); } catch (e) {} }
    r.conns[role] = c; c.room = code; c.role = role; r.t = Date.now();
    send(c, { t: 'room', code, role, tok: m.tok, re: true });
    const last = +m.last || 0;
    for (const e of r.log) if (e.from !== role && e.seq > last) send(c, { t: 'm', seq: e.seq, d: e.d });
    peerState(r); return;
  }
  if (m.t === 'm') {
    const r = rooms.get(c.room); if (!r) return;
    const role = c.role; r.t = Date.now();
    if (m.cid != null) { if (r.cids[role].has(m.cid)) return send(c, { t: 'ack', cid: m.cid }); r.cids[role].add(m.cid); }
    const e = { from: role, seq: ++r.seq, d: m.d };
    if (!m.eph) { r.log.push(e); if (r.log.length > 4000) r.log.splice(0, r.log.length - 4000); }
    send(c, { t: 'ack', cid: m.cid });
    send(r.conns[1 - role], { t: 'm', seq: e.seq, d: m.d });
    return;
  }
  if (m.t === 'leave') { const r = rooms.get(c.room); if (r) { r.conns.forEach(x => x && x !== c && send(x, { t: 'peer', on: false, left: true })); rooms.delete(c.room); } c.room = null; }
}
function left(c) {
  const r = c.room && rooms.get(c.room); c.room = null;
  if (!r) return;
  if (r.conns[c.role] === c) r.conns[c.role] = null;
  peerState(r);
}

setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) if (now - r.t > ROOM_TTL && !r.conns[0] && !r.conns[1]) rooms.delete(code);
}, 60000);

server.listen(PORT, () => console.log('Respect War on :' + PORT));
process.on('SIGHUP', loadIndex);
