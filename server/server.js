'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { normalize } = require('./normalize');
const { OfficeState } = require('./office-state');
const { makeDemo } = require('./demo');

const PORT = Number(process.env.OFFICE_PORT) || 4317;
const HOST = '127.0.0.1'; // 로컬 전용. 외부 네트워크에는 절대 열지 않는다.
const DETAILS = process.env.OFFICE_SHOW_DETAILS === '1'; // 기본: 명령어·프롬프트 원문 숨김
const DEBUG_SCHEMA = process.env.OFFICE_DEBUG_SCHEMA !== '0'; // 필드 '이름'만 기록(값은 기록 안 함)
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const DATA_DIR = path.join(__dirname, '..', 'data');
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
    res.write(`data: ${JSON.stringify({ kind: 'snapshot', ...state.snapshot(), demo: demo.isRunning(), details: DETAILS })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/healthz') { res.writeHead(200).end('ok'); return; }
  if (req.method === 'GET' && url.pathname === '/state') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(state.snapshot()));
    return;
  }

  if (req.method === 'POST' || req.method === 'DELETE') {
    if (!originOk(req)) { res.writeHead(403).end('bad origin'); return; }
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
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `포트 ${PORT} 가 이미 사용 중입니다. OFFICE_PORT 로 바꿔주세요.` : e);
  process.exit(1);
});
