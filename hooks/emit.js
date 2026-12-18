#!/usr/bin/env node
'use strict';
// Claude Code 훅 -> 로컬 사무실 서버로 이벤트를 던지는 아주 작은 전송기.
// 원칙: (1) stdout 에 아무것도 쓰지 않는다 (일부 훅은 stdout 이 Claude 컨텍스트에 들어간다)
//       (2) 서버가 꺼져 있어도, 느려도 Claude 를 절대 방해하지 않는다 (항상 exit 0, 짧은 타임아웃)
const http = require('http');

// 사무실 회의실이 띄운 `claude -p` 호출(OFFICE_MEETING=1)은 사무실에 직원으로 나타나면 안 된다.
if (process.env.OFFICE_MEETING) process.exit(0);

const port = Number(process.env.OFFICE_PORT) || 4317;
let body = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { body += c; if (body.length > 2e6) body = body.slice(0, 2e6); });
process.stdin.on('end', send);
process.stdin.on('error', () => process.exit(0));
setTimeout(() => process.exit(0), 1500).unref(); // stdin 이 닫히지 않는 경우 대비

function send() {
  if (!body.trim()) return process.exit(0);
  const req = http.request(
    { host: '127.0.0.1', port, path: '/events', method: 'POST', timeout: 700,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
    (res) => { res.resume(); res.on('end', () => process.exit(0)); },
  );
  req.on('timeout', () => { req.destroy(); process.exit(0); });
  req.on('error', () => process.exit(0));
  req.end(body);
}
