'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { normalize, roleFor } = require('../server/normalize');
const { OfficeState } = require('../server/office-state');

test('roleFor: 에이전트 타입을 역할로 매핑', () => {
  assert.equal(roleFor('Explore'), 'scout');
  assert.equal(roleFor('Plan'), 'planner');
  assert.equal(roleFor('general-purpose'), 'dev');
  assert.equal(roleFor('code-reviewer'), 'reviewer');
  assert.equal(roleFor('claude-code-guide'), 'scout');
  assert.equal(roleFor(''), 'temp');
  assert.equal(roleFor('whatever'), 'temp');
});

test('기본 모드에서는 Bash 명령어·프롬프트 원문이 새지 않는다', () => {
  const [tool] = normalize({ hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'Bash', tool_input: { command: 'curl -H "Authorization: Bearer SECRET" x' } });
  assert.ok(!tool.text.includes('SECRET'));
  const boss = normalize({ hook_event_name: 'UserPromptSubmit', session_id: 's', prompt: '비밀번호는 1234' });
  assert.ok(!boss[0].text.includes('1234'));
});

test('details 모드에서는 일부만 보여주고 길이를 제한한다', () => {
  const [tool] = normalize({ hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'Bash', tool_input: { command: 'x'.repeat(200) } }, { details: true });
  assert.ok(tool.text.length < 60);
});

test('서브에이전트 이벤트는 agent_id 로 별도 직원이 된다', () => {
  const [ev] = normalize({ hook_event_name: 'PreToolUse', session_id: 's', agent_id: 'a1', agent_type: 'Explore', tool_name: 'Read', tool_input: { file_path: '/x/y/z.md' } });
  assert.equal(ev.actor.id, 'agent:a1');
  assert.equal(ev.actor.role, 'scout');
  assert.equal(ev.text, '파일 읽는 중'); // 기본 모드: 파일명 숨김
  const [d] = normalize({ hook_event_name: 'PreToolUse', session_id: 's', agent_id: 'a1', agent_type: 'Explore', tool_name: 'Read', tool_input: { file_path: '/x/y/z.md' } }, { details: true });
  assert.equal(d.text, '읽는 중 z.md');
});

test('알 수 없거나 깨진 페이로드는 무시', () => {
  assert.deepEqual(normalize(null), []);
  assert.deepEqual(normalize({}), []);
  assert.deepEqual(normalize({ hook_event_name: 'SomethingNew', session_id: 's' }), []);
});

test('상태: 출근 -> 작업 -> 퇴근, 도구 이벤트만 와도 자동 출근', () => {
  const st = new OfficeState();
  const run = (p) => normalize(p).flatMap((e) => st.apply(e));
  run({ hook_event_name: 'PreToolUse', session_id: 's', agent_id: 'a1', agent_type: 'Plan', tool_name: 'Write', tool_input: { file_path: '/p.md' } });
  assert.equal(st.snapshot().actors.length, 1);
  assert.equal(st.snapshot().actors[0].status, 'working');
  run({ hook_event_name: 'PostToolUse', session_id: 's', agent_id: 'a1', agent_type: 'Plan', tool_name: 'Write' });
  assert.equal(st.snapshot().actors[0].status, 'idle');
  run({ hook_event_name: 'SubagentStop', session_id: 's', agent_id: 'a1', agent_type: 'Plan' });
  assert.equal(st.snapshot().actors.length, 0);
});

test('상태: agent_id 없는 SubagentStop 도 같은 세션·역할의 직원을 퇴근시킨다', () => {
  const st = new OfficeState();
  const run = (p) => normalize(p).flatMap((e) => st.apply(e));
  run({ hook_event_name: 'SubagentStart', session_id: 's', agent_type: 'Explore' });
  assert.equal(st.snapshot().actors.length, 1);
  run({ hook_event_name: 'SubagentStop', session_id: 's', agent_type: 'Explore' });
  assert.equal(st.snapshot().actors.length, 0);
});

test('상태: 오래 소식 없는 직원은 sweep 으로 퇴근 처리', () => {
  const st = new OfficeState();
  normalize({ hook_event_name: 'SessionStart', session_id: 's' }).forEach((e) => st.apply(e, 1000));
  assert.equal(st.sweep(1000 + 16 * 60 * 1000).length, 1);
  assert.equal(st.snapshot().actors.length, 0);
});

test('상태: id 없는 SubagentStart 후 id 있는 이벤트가 오면 같은 직원으로 승계(중복 출근 방지)', () => {
  const st = new OfficeState();
  const run = (p) => normalize(p).flatMap((e) => st.apply(e));
  run({ hook_event_name: 'SubagentStart', session_id: 's', agent_type: 'Explore' });
  const evs = run({ hook_event_name: 'PreToolUse', session_id: 's', agent_id: 'a9', agent_type: 'Explore', tool_name: 'Grep', tool_input: { pattern: 'x' } });
  assert.equal(st.snapshot().actors.length, 1, '직원은 1명이어야 함');
  assert.equal(st.snapshot().actors[0].id, 'agent:a9');
  assert.ok(evs.some((e) => e.kind === 'rekey'));
  run({ hook_event_name: 'SubagentStop', session_id: 's', agent_id: 'a9', agent_type: 'Explore' });
  assert.equal(st.snapshot().actors.length, 0, '퇴근 후 남는 직원이 없어야 함');
});

test('상태: 같은 역할 직원 두 명이 각자 id 로 오면 두 명으로 유지', () => {
  const st = new OfficeState();
  const run = (p) => normalize(p).flatMap((e) => st.apply(e));
  run({ hook_event_name: 'SubagentStart', session_id: 's', agent_id: 'a1', agent_type: 'Explore' });
  run({ hook_event_name: 'SubagentStart', session_id: 's', agent_id: 'a2', agent_type: 'Explore' });
  assert.equal(st.snapshot().actors.length, 2);
  run({ hook_event_name: 'SubagentStop', session_id: 's', agent_id: 'a1', agent_type: 'Explore' });
  assert.equal(st.snapshot().actors.length, 1);
  assert.equal(st.snapshot().actors[0].id, 'agent:a2');
});
