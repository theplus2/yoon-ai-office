'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { Meeting } = require('../server/meeting/meeting');
const { makeFake } = require('../server/meeting/fake');
const { dedupe, parseIdeas } = require('../server/meeting/dedup');
const { runProcess, AdapterError } = require('../server/meeting/adapters');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'office-test-'));
function setup(mode, { adapters, options, material = '테스트 안건', attendees } = {}) {
  const events = [];
  const ad = adapters || { claude: makeFake('claude'), codex: makeFake('codex'), agy: makeFake('agy') };
  const m = new Meeting({ mode, material, options, adapters: ad, attendees, emit: (e) => events.push(e), dataDir: tmp() });
  return { m, events };
}

test('dedup: 표기만 다른 중복은 제거하고, 다른 아이디어는 남긴다', () => {
  const { kept, dropped } = dedupe([{ title: '청년 새벽기도 챌린지' }], [
    { title: '청년 새벽 기도 챌린지 운영' }, { title: '청년 소그룹 나눔 앱' }, { title: '청년 소그룹 나눔 카드' }, { title: '주일 점심 무료 나눔' },
  ]);
  assert.deepEqual(kept.map((k) => k.title), ['청년 소그룹 나눔 앱', '청년 소그룹 나눔 카드', '주일 점심 무료 나눔']);
  assert.equal(dropped.length, 1);
});

test('dedup: 같은 목록을 두 번 넣어도 두 번째는 전부 중복', () => {
  const list = parseIdeas('1. 가나다라 — 설명\n2. 마바사아 — 설명\n3. 자차카타 — 설명');
  const first = dedupe([], list).kept;
  assert.equal(dedupe(first, list).kept.length, 0);
});

test('parseIdeas: 번호/불릿/마크다운을 파싱', () => {
  const r = parseIdeas('1. **A앱** — 설명\n2) B카드: 설명2\n- C\n그냥 문장');
  assert.deepEqual(r.map((x) => x.title), ['A앱', 'B카드', 'C']);
});

test('비평 회의: 다른 회사 2명이 비평하고 사회자가 종합, 회의록 저장', async () => {
  const { m, events } = setup('critique');
  await m.run();
  assert.equal(m.status, 'done');
  assert.equal(m.transcript.filter((t) => t.label === '비평').length, 2); // codex, agy
  assert.ok(m.sections[0].title.startsWith('종합'));
  assert.ok(m.file && fs.existsSync(path.join(m.dataDir, 'meetings', m.file)));
  assert.ok(events.some((e) => e.phase === 'end' && e.status === 'done'));
});

test('아이디어 회의: 목표 개수에 도달하고, 결과에 중복 제목이 없다', async () => {
  const { m } = setup('ideas', { options: { ideaTarget: 60, maxRounds: 5 } });
  await m.run();
  assert.equal(m.status, 'done');
  const body = m.sections.find((s) => s.title.startsWith('아이디어')).body;
  const titles = [...body.matchAll(/\*\*(.+?)\*\*/g)].map((x) => x[1]);
  assert.ok(titles.length >= 40, `고유 아이디어 수 ${titles.length}`);
  assert.equal(new Set(titles).size, titles.length);
});

test('끝장 토론: 라운드 상한을 넘지 않고 회의록 요약이 맨 앞에 온다', async () => {
  const { m } = setup('debate', { options: { maxRounds: 2 } });
  await m.run();
  assert.equal(m.status, 'done');
  assert.ok(m.sections[0].title.startsWith('회의록 요약'));
  assert.ok(m.sections.filter((s) => /^\d라운드$/.test(s.title)).length <= 2);
});

test('호출 상한: 상한에 닿으면 멈추고 그때까지의 결과를 저장', async () => {
  const { m } = setup('ideas', { options: { maxCalls: 4, ideaTarget: 150, maxRounds: 6 } });
  await m.run();
  assert.ok(m.calls <= 4);
  assert.ok(['done', 'error'].includes(m.status));
  assert.ok(m.file);
});

test('결근: CLI 가 없는 참석자는 결근 처리되고 나머지로 회의가 진행된다', async () => {
  const { m, events } = setup('critique', { adapters: { claude: makeFake('claude'), codex: makeFake('codex', { failWith: 'missing' }), agy: makeFake('agy') } });
  await m.run();
  assert.equal(m.status, 'done');
  assert.ok(m.absent.codex);
  assert.ok(events.some((e) => e.phase === 'absent' && e.who === 'codex'));
  assert.ok(m._markdown().includes('결근'));
});

test('전원 실패: 오류로 끝나고 회의록은 남는다', async () => {
  const f = (id) => makeFake(id, { failWith: 'failed' });
  const { m } = setup('critique', { adapters: { claude: f('claude'), codex: f('codex'), agy: f('agy') } });
  await m.run();
  assert.equal(m.status, 'error');
  assert.ok(m.file);
});

test('중단: cancel() 하면 진행 중 호출이 끊기고 상태가 cancelled', async () => {
  const slow = (id) => makeFake(id, { delayMs: 5000 });
  const { m } = setup('debate', { adapters: { claude: slow('claude'), codex: slow('codex'), agy: slow('agy') } });
  const p = m.run();
  setTimeout(() => m.cancel(), 100);
  await p;
  assert.equal(m.status, 'cancelled');
});

test('옵션 클램프: 터무니없는 값은 서버 상한으로 깎인다', () => {
  const { m } = setup('critique', { options: { maxRounds: 999, maxCalls: 99999, totalSec: 1e9, callSec: 1e9 } });
  assert.equal(m.opt.maxRounds, 6); assert.equal(m.opt.maxCalls, 60); assert.equal(m.opt.totalSec, 1800); assert.equal(m.opt.callSec, 600);
});

test('runProcess: 없는 명령은 missing, 느린 명령은 timeout 으로 죽인다, 셸 문자열 주입 불가', async () => {
  await assert.rejects(runProcess('definitely-not-a-real-cli-xyz', [], { timeoutMs: 2000 }), (e) => e instanceof AdapterError && e.kind === 'missing');
  await assert.rejects(runProcess(process.execPath, ['-e', 'setTimeout(()=>{},10000)'], { timeoutMs: 300 }), (e) => e.kind === 'timeout');
  const r = await runProcess(process.execPath, ['-e', 'process.stdout.write(process.argv[1])', '$(touch /tmp/pwned); echo hi'], { timeoutMs: 3000 });
  assert.equal(r.stdout, '$(touch /tmp/pwned); echo hi');
  assert.ok(!fs.existsSync('/tmp/pwned'));
});
