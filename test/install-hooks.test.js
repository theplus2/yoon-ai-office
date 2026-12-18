'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { run, isOurs } = require('../scripts/install-global-hooks');

function tmpHome(cfg) {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'office-home-'));
  if (cfg !== undefined) { fs.mkdirSync(path.join(h, '.claude')); fs.writeFileSync(path.join(h, '.claude', 'settings.json'), cfg); }
  return h;
}
const read = (h) => JSON.parse(fs.readFileSync(path.join(h, '.claude', 'settings.json'), 'utf8'));

test('설치는 기존 설정을 보존하고 여러 번 실행해도 중복되지 않는다', () => {
  const h = tmpHome(JSON.stringify({ model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] } }));
  run([], h); run([], h);
  const c = read(h);
  assert.equal(c.model, 'x');
  assert.equal(c.hooks.Stop.length, 2); // 남의 훅 1 + 우리 훅 1
  assert.equal(c.hooks.PreToolUse.length, 1);
  assert.ok(fs.readdirSync(path.join(h, '.claude')).some((f) => f.includes('.bak-')));
});

test('제거는 우리 훅만 지우고 남의 훅은 남긴다', () => {
  const h = tmpHome(JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] } }));
  run([], h); run(['--remove'], h);
  assert.deepEqual(read(h), { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] } });
});

test('깨진 JSON 이면 아무것도 바꾸지 않는다', () => {
  const h = tmpHome('{bad');
  const r = run([], h);
  assert.equal(r.ok, false);
  assert.equal(fs.readFileSync(path.join(h, '.claude', 'settings.json'), 'utf8'), '{bad');
});

test('설정 파일이 없어도 만들어진다 / dry-run 은 쓰지 않는다', () => {
  const h = tmpHome();
  run(['--dry-run'], h);
  assert.equal(fs.existsSync(path.join(h, '.claude', 'settings.json')), false);
  run([], h);
  assert.equal(Object.keys(read(h).hooks).length, 10);
});

test('윈도우 경로(백슬래시)도 우리 훅으로 인식한다', () => {
  assert.ok(isOurs('node "E:\\coding\\yoon-ai-office\\hooks\\emit.js"'));
  assert.ok(!isOurs('node "E:/other/script.js"'));
});
