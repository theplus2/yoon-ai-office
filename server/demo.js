'use strict';
// Claude Code 없이도 사무실이 어떻게 움직이는지 보여주는 가짜 훅 이벤트 시나리오.
// 실제 훅과 같은 모양의 페이로드를 만들어 서버의 ingest 로 흘려보낸다.

function makeDemo(ingest) {
  const sid = 'demo-session';
  let timers = [];
  let running = false;

  const at = (ms, payload) => { timers.push(setTimeout(() => ingest({ session_id: sid, ...payload }, true), ms)); };
  const sub = (ms, id, type, steps, doneAt) => {
    at(ms, { hook_event_name: 'SubagentStart', agent_id: id, agent_type: type });
    steps.forEach(([dt, tool, input], i) => {
      at(ms + dt, { hook_event_name: 'PreToolUse', agent_id: id, agent_type: type, tool_name: tool, tool_input: input });
      at(ms + dt + 1100 + (i % 2) * 400, { hook_event_name: 'PostToolUse', agent_id: id, agent_type: type, tool_name: tool });
    });
    at(ms + doneAt, { hook_event_name: 'SubagentStop', agent_id: id, agent_type: type, last_assistant_message: '조사/작업을 마쳤습니다.' });
  };

  function start() {
    stop();
    running = true;
    at(0, { hook_event_name: 'SessionStart', source: 'startup' });
    at(900, { hook_event_name: 'UserPromptSubmit', prompt: '설교 자료 재가공 도구를 만들어줘' });
    at(1700, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: '기획·탐색·개발 팀 동시 투입' } });
    sub(2600, 'a1', 'Plan', [[600, 'Read', { file_path: '/repo/README.md' }], [2200, 'Write', { file_path: '/repo/PLAN.md' }]], 5200);
    sub(3000, 'a2', 'Explore', [[500, 'Grep', { pattern: 'sermon' }], [1700, 'Glob', { pattern: '**/*.md' }], [3200, 'Read', { file_path: '/repo/docs/guide.md' }]], 6800);
    sub(3400, 'a3', 'general-purpose', [[700, 'Write', { file_path: '/repo/src/app.js' }], [2300, 'Bash', { command: 'npm test' }], [4000, 'Edit', { file_path: '/repo/src/app.js' }]], 8800);
    sub(7000, 'a4', 'code-reviewer', [[600, 'Read', { file_path: '/repo/src/app.js' }], [2000, 'Bash', { command: 'npm run lint' }]], 10200);
    at(10600, { hook_event_name: 'Notification', message: '권한 확인이 필요합니다' });
    at(12500, { hook_event_name: 'Stop' });
    timers.push(setTimeout(() => { running = false; }, 13000));
  }

  function stop() {
    timers.forEach(clearTimeout); timers = [];
    running = false;
  }

  return { start, stop, isRunning: () => running };
}

module.exports = { makeDemo };
