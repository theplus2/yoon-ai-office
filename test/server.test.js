'use strict';
// 실제 서버 프로세스를 띄워 보안 검사와 '리허설 회의' 전체 흐름을 확인하는 통합 테스트(실제 AI 호출 없음).
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');

const PORT = 4390 + Math.floor(Math.random() * 50);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'office-srv-'));
let proc; let token; let sse; const events = [];

function req(method, p, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ code: res.statusCode, body: d }));
    });
    r.on('error', reject); if (body) r.write(JSON.stringify(body)); r.end();
  });
}
const waitFor = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error('시간 초과'); };

test.before(async () => {
  proc = spawn(process.execPath, ['server/server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, OFFICE_PORT: String(PORT), OFFICE_DATA_DIR: DATA }, stdio: 'ignore' });
  await waitFor(async () => false, 0).catch(() => {});
  for (let i = 0; i < 60; i++) { try { if ((await req('GET', '/healthz')).code === 200) break; } catch { /* 아직 */ } await new Promise((r) => setTimeout(r, 100)); }
  sse = http.get({ host: '127.0.0.1', port: PORT, path: '/stream' }, (res) => {
    let buf = '';
    res.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const chunk = buf.slice(0, i); buf = buf.slice(i + 2); const m = chunk.match(/^data: (.*)$/m); if (m) events.push(JSON.parse(m[1])); } });
  });
  await waitFor(() => events.find((e) => e.kind === 'snapshot'));
  token = events.find((e) => e.kind === 'snapshot').token;
});
test.after(() => { if (sse) sse.destroy(); if (proc) proc.kill(); });

test('보안: 토큰 없이는 회의·결과 조회가 403, 잘못된 Origin 도 403', async () => {
  assert.equal((await req('POST', '/meeting', { body: { mode: 'critique', material: '안건입니다 안건' } })).code, 403);
  assert.equal((await req('GET', '/last-result')).code, 403);
  assert.equal((await req('GET', '/meetings')).code, 403);
  assert.equal((await req('POST', '/meeting', { body: {}, headers: { Origin: 'https://evil.example', 'X-Office-Token': token } })).code, 403);
  assert.equal((await req('GET', '/meetings/../../etc/passwd.md', { headers: { 'X-Office-Token': token } })).code, 404);
});

test('입력 검증: 빈 안건/잘못된 모드는 400, JSON 이 아니면 415', async () => {
  const h = { 'X-Office-Token': token };
  assert.equal((await req('POST', '/meeting', { body: { mode: 'critique', material: '' }, headers: h })).code, 400);
  assert.equal((await req('POST', '/meeting', { body: { mode: 'nope', material: '충분히 긴 안건' }, headers: h })).code, 400);
  const raw = await new Promise((resolve) => { const r = http.request({ host: '127.0.0.1', port: PORT, path: '/meeting', method: 'POST', headers: { 'X-Office-Token': token, 'Content-Type': 'text/plain' } }, (res) => resolve(res.statusCode)); r.end('x'); });
  assert.equal(raw, 415);
});

test('리허설 회의 전체 흐름: 시작 → 발언 → 종료, 회의록 파일 저장·조회, 동시 회의는 409', async () => {
  const h = { 'X-Office-Token': token };
  const r = await req('POST', '/meeting', { body: { mode: 'critique', material: '이 설교 원고의 약점을 찾아주세요', rehearsal: true }, headers: h });
  assert.equal(r.code, 202);
  assert.equal((await req('POST', '/meeting', { body: { mode: 'critique', material: '두 번째 회의 시도입니다' }, headers: h })).code, 409);
  const end = await waitFor(() => events.find((e) => e.kind === 'meeting' && e.phase === 'end'));
  assert.equal(end.status, 'done');
  assert.ok(events.filter((e) => e.kind === 'meeting' && e.phase === 'say').length >= 3);
  assert.ok(events.some((e) => e.kind === 'meeting' && e.phase === 'turn'));
  const list = JSON.parse((await req('GET', '/meetings', { headers: h })).body).files;
  assert.ok(list.includes(end.file));
  const md = (await req('GET', `/meetings/${end.file}`, { headers: h })).body;
  assert.ok(md.includes('# 비평 회의') && md.includes('[리허설]'));
});

test('실제 모드에서 CLI 가 없으면 결근 처리되고 회의는 오류로 끝난다(서버는 죽지 않음)', async () => {
  const h = { 'X-Office-Token': token };
  const before = events.length;
  const r = await req('POST', '/meeting', { body: { mode: 'critique', material: '실제 CLI 호출 경로 확인용', attendees: ['codex', 'agy'] }, headers: h });
  assert.equal(r.code, 202);
  const end = await waitFor(() => events.slice(before).find((e) => e.kind === 'meeting' && e.phase === 'end'));
  assert.equal(end.status, 'error');
  assert.ok(events.slice(before).filter((e) => e.phase === 'absent').length === 2);
  assert.equal((await req('GET', '/healthz')).code, 200);
});

test('중단: 진행 중 회의를 DELETE 하면 cancelled 로 끝난다', async () => {
  const h = { 'X-Office-Token': token };
  const before = events.length;
  await req('POST', '/meeting', { body: { mode: 'debate', material: '중단 시험용 안건입니다', rehearsal: true, options: { maxRounds: 4 } }, headers: h });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal((await req('DELETE', '/meeting', { headers: h })).code, 204);
  const end = await waitFor(() => events.slice(before).find((e) => e.kind === 'meeting' && e.phase === 'end'));
  assert.equal(end.status, 'cancelled');
});

test('훅 경로: Stop 의 마지막 답변은 /last-result 로만 조회되고 화면 이벤트에는 실리지 않는다', async () => {
  const before = events.length;
  await req('POST', '/events', { body: { hook_event_name: 'Stop', session_id: 's1', last_assistant_message: '비밀스러운 최종 답변 본문' } });
  const r = JSON.parse((await req('GET', '/last-result', { headers: { 'X-Office-Token': token } })).body);
  assert.equal(r.text, '비밀스러운 최종 답변 본문');
  assert.ok(!JSON.stringify(events.slice(before)).includes('비밀스러운'));
});
