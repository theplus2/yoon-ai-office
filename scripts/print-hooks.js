'use strict';
// 사용자 설정(~/.claude/settings.json)에 붙여 넣을 훅 JSON 을 '절대 경로'로 출력한다.
// 설정 파일을 자동으로 고치지 않는다 — 내용을 확인하고 직접 병합하는 쪽이 안전하다.
const path = require('path');
const emit = path.resolve(__dirname, "..", "hooks", "emit.js").replace(/\\/g, "/");
const cmd = `node "${emit}"`;
const EVENTS = ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse',
  'PostToolUseFailure', 'SubagentStart', 'SubagentStop', 'Stop', 'Notification'];
const hooks = {};
for (const e of EVENTS) hooks[e] = [{ hooks: [{ type: 'command', command: cmd, async: true, timeout: 5 }] }];
console.log(JSON.stringify({ hooks }, null, 2));
