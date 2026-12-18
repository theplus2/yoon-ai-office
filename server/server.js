'use strict';
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { normalize } = require('./normalize');
const { OfficeState } = require('./office-state');
const { makeDemo } = require('./demo');
const { Meeting, MODES } = require('./meeting/meeting');
const { REAL, probe, cleanupCwd } = require('./meeting/adapters');
const { makeFake } = require('./meeting/fake');

const PORT = Number(process.env.OFFICE_PORT) || 4317;
const HOST = '127.0.0.1'; // 로컬 전용. 외부 네트워크에는 절대 열지 않는다.
const DETAILS = process.env.OFFICE_SHOW_DETAILS === '1'; // 기본: 명령어·프롬프트 원문 숨김
const DEBUG_SCHEMA = process.env.OFFICE_DEBUG_SCHEMA !== '0'; // 필드 '이름'만 기록(값은 기록 안 함)
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const DATA_DIR = process.env.OFFICE_DATA_DIR || path.join(__dirname, '..', 'data');
// 브라우저가 상태 변경·데이터 조회 요청에 붙여 보내는 세션 토큰(서버가 켜질 때마다 새로 생성).
const TOKEN = crypto.randomBytes(16).toString('hex');
const MAX_BODY = 1024 * 1024;

const state = new OfficeState();
const clients = new Set();
const schemaSeen = {}; // { 이벤트명: Set(필드명) }

function broadcast(ev) {
  const line = `data: ${JSON.stringify(ev)}\n\n`;
  for (const res of clients) res.write(line);
}

function recordSchema(p) {
  if (!DEBUG_SCHEMA || !p || !p.hook_event_name) return;
  const set = (schemaSeen[p.hook_event_name] ||= new Set());
  const before = set.size;
  Object.keys(p).forEach((k) => set.add(k));
  if (set.size !== before) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const out = {};
      for (const [k, v] of Object.entries(schemaSeen)) out[k] = [...v].sort();
      fs.writeFileSync(path.join(DATA_DIR, 'hook-schemas.json'), JSON.stringify(out, null, 2));
    } catch { /* 디버그 기록 실패는 무시 */ }
  }
}

function ingest(payload, fromDemo = false) {
  if (!fromDemo) recordSchema(payload);
  for (const ev of normalize(payload, { details: DETAILS })) {
    for (const out of state.apply(ev)) broadcast(out);
  }
}

const demo = makeDemo(ingest);

// ───────── 회의실 ─────────
let meeting = null;
let probeCache = { at: 0, list: [] };
async function adapterStatus(force) {
  if (!force && Date.now() - probeCache.at < 60000 && probeCache.list.length) return probeCache.list;
  probeCache = { at: Date.now(), list: await Promise.all(['claude', 'codex', 'agy'].map(probe)) };
  return probeCache.list;
}
function tokenOk(req) { return req.headers['x-office-token'] === TOKEN; }
function sendJson(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(obj)); }

async function startMeeting(body) {
  if (meeting && meeting.status === 'running') return { code: 409, error: '이미 진행 중인 회의가 있습니다' };
  if (!MODES[body.mode]) return { code: 400, error: '알 수 없는 회의 모드' };
  const material = String(body.material || '').trim();
  if (material.length < 5) return { code: 400, error: '안건/자료를 입력해 주세요' };
  const wanted = (Array.isArray(body.attendees) ? body.attendees : ['claude', 'codex', 'agy']).filter((id) => REAL[id]);
  if (!wanted.length) return { code: 400, error: '참석자를 선택해 주세요' };
  const rehearsal = !!body.rehearsal;
  const adapters = {}; const preAbsent = {};
  if (rehearsal) {
    const delays = { claude: 2800, codex: 4200, agy: 3400 }; // 입장·이동 연출을 볼 수 있도록 실제보다 느리게
    wanted.forEach((id) => { adapters[id] = makeFake(id, { delayMs: delays[id] }); });
  } else {
    const st = await adapterStatus(false);
    wanted.forEach((id) => {
      adapters[id] = REAL[id]();
      const info = st.find((x) => x.id === id);
      if (info && !info.installed) preAbsent[id] = info.reason || '설치 안 됨';
    });
  }
  meeting = new Meeting({ mode: body.mode, material, options: body.options || {}, adapters, attendees: wanted, preAbsent, emit: broadcast, dataDir: DATA_DIR });
  const m = meeting;
  m.run().catch((e) => { console.error('회의 오류', e); m.status = 'error'; broadcast({ kind: 'meeting', phase: 'end', status: 'error', error: String(e.message || e), ts: Date.now() }); });
  return { code: 202, id: m.id };
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json',
};

function hostOk(req) {
  const h = String(req.headers.host || '');
  return h === `127.0.0.1:${PORT}` || h === `localhost:${PORT}`;
}

// 브라우저가 보낸 요청이면 Origin 이 붙는다. 우리 사무실 페이지가 아닌 다른 사이트의 요청은 거절(CSRF 방지).
function originOk(req) {
  const o = req.headers.origin;
  if (!o) return true; // 훅(curl/node)은 Origin 이 없다
  return o === `http://127.0.0.1:${PORT}` || o === `http://localhost:${PORT}`;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${HOST}`);
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403).end('forbidden'); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  if (!hostOk(req)) { res.writeHead(403).end('bad host'); return; }
  const url = new URL(req.url, `http://${HOST}`);

  if (req.method === 'GET' && url.pathname === '/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify({ kind: 'snapshot', ...state.snapshot(), demo: demo.isRunning(), details: DETAILS, token: TOKEN, meeting: meeting ? meeting.publicState() : null, modes: MODES })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/meeting/status') {
    if (!tokenOk(req)) { res.writeHead(403).end('bad token'); return; }
    sendJson(res, 200, { adapters: await adapterStatus(url.searchParams.get('refresh') === '1'), running: !!(meeting && meeting.status === 'running') });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/last-result') {
    if (!tokenOk(req)) { res.writeHead(403).end('bad token'); return; }
    sendJson(res, 200, state.lastResult ? { text: state.lastResult.text, ts: state.lastResult.ts } : { text: '', ts: 0 });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/meetings') {
    if (!tokenOk(req)) { res.writeHead(403).end('bad token'); return; }
    let files = []; try { files = fs.readdirSync(path.join(DATA_DIR, 'meetings')).filter((f) => /^[0-9a-z-]+\.md$/.test(f)).sort().reverse().slice(0, 50); } catch { /* 아직 없음 */ }
    sendJson(res, 200, { files });
    return;
  }
  const mm = url.pathname.match(/^\/meetings\/([0-9a-z-]+\.md)$/);
  if (req.method === 'GET' && mm) {
    if (!tokenOk(req)) { res.writeHead(403).end('bad token'); return; }
    fs.readFile(path.join(DATA_DIR, 'meetings', mm[1]), (err, buf) => {
      if (err) res.writeHead(404).end('not found'); else res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store' }).end(buf);
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/healthz') { res.writeHead(200).end('ok'); return; }
  if (req.method === 'GET' && url.pathname === '/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(state.snapshot()));
    return;
  }

  if (req.method === 'POST' || req.method === 'DELETE') {
    if (!originOk(req)) { res.writeHead(403).end('bad origin'); return; }
    if (url.pathname !== '/events' && url.pathname !== '/demo' && !tokenOk(req)) { res.writeHead(403).end('bad token'); return; } // 훅(/events)과 무해한 데모(/demo)만 토큰 없이 허용
    if (url.pathname === '/meeting') {
      if (req.method === 'DELETE') { if (meeting) meeting.cancel(); res.writeHead(204).end(); return; }
      try {
        if (!/^application\/json/.test(req.headers['content-type'] || '')) { sendJson(res, 415, { error: 'JSON 만 받습니다' }); return; }
        const r = await startMeeting(JSON.parse(await readBody(req)));
        sendJson(res, r.code, r.error ? { error: r.error } : { id: r.id });
      } catch { sendJson(res, 400, { error: '잘못된 요청' }); }
      return;
    }
    if (url.pathname === '/events' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        ingest(JSON.parse(body));
        res.writeHead(204).end();
      } catch { res.writeHead(400).end('bad request'); }
      return;
    }
    if (url.pathname === '/demo') {
      if (req.method === 'POST') demo.start(); else demo.stop();
      broadcast({ kind: 'demo', running: demo.isRunning(), ts: Date.now() });
      res.writeHead(204).end();
      return;
    }
    res.writeHead(404).end('not found');
    return;
  }

  if (req.method === 'GET') { serveStatic(req, res); return; }
  res.writeHead(405).end();
});

setInterval(() => { for (const ev of state.sweep()) broadcast(ev); }, 30000).unref();
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 15000).unref();

server.listen(PORT, HOST, () => {
  console.log(`\n  🏢 윤's AI Office 가 열렸습니다  →  http://localhost:${PORT}`);
  console.log(`  훅 설정 보기: npm run hooks:print   |   데모: 화면의 '데모 재생' 버튼 또는 npm run demo`);
  if (DETAILS) console.log('  ⚠ OFFICE_SHOW_DETAILS=1 : 명령어·프롬프트 일부가 화면에 표시됩니다 (화면 공유/캡처 주의)');
});
process.on('exit', cleanupCwd);
process.on('SIGINT', () => { cleanupCwd(); process.exit(0); });
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `포트 ${PORT} 가 이미 사용 중입니다. OFFICE_PORT 로 바꿔주세요.` : e);
  process.exit(1);
});
