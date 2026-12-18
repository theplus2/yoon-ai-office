'use strict';
// Claude Code 훅 페이로드 -> 대시보드용 이벤트로 변환하는 순수 함수 모음.
// 주의: SubagentStart/Stop, Notification 의 정확한 필드는 공식 문서만으로 확정되지 않아
//       (agent_id, agent_type 외에는) 없는 경우를 전부 허용하도록 방어적으로 작성했다.

const ROLE_NAMES = {
  main: '비서실장',
  planner: '기획팀',
  scout: '탐색팀',
  dev: '개발팀',
  reviewer: '검수팀',
  designer: '디자인팀',
  temp: '임시직',
};

function roleFor(agentType) {
  const t = String(agentType || '').toLowerCase();
  if (!t) return 'temp';
  if (/explor|search|research|guide|scout/.test(t)) return 'scout';
  if (/plan|architect/.test(t)) return 'planner';
  if (/review|test|qa|verif|audit/.test(t)) return 'reviewer';
  if (/design|frontend|style/.test(t)) return 'designer';
  if (/general|dev|code|claude|build|impl/.test(t)) return 'dev';
  return 'temp';
}

function trunc(s, n) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

function basename(p) {
  return String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
}

// 화면 공유·캡처(인스타 등)를 고려해 기본값은 '민감 정보 가리기'.
// details=true 일 때만 파일명·명령어·프롬프트 원문 일부를 보여준다.
function summarizeTool(tool, input, details) {
  const i = input && typeof input === 'object' ? input : {};
  switch (tool) {
    case 'Read': return details ? `읽는 중 ${basename(i.file_path)}` : '파일 읽는 중';
    case 'Edit':
    case 'MultiEdit': return details ? `수정 중 ${basename(i.file_path)}` : '파일 수정 중';
    case 'Write': return details ? `작성 중 ${basename(i.file_path)}` : '파일 작성 중';
    case 'NotebookEdit': return details ? `노트북 수정 ${basename(i.notebook_path)}` : '노트북 수정 중';
    case 'Bash': return details ? `실행: ${trunc(i.command, 38)}` : '터미널 작업 중';
    case 'Grep': return details ? `검색: ${trunc(i.pattern, 30)}` : '코드 검색 중';
    case 'Glob': return details ? `파일 찾기: ${trunc(i.pattern, 28)}` : '파일 찾는 중';
    case 'WebSearch': return details ? `웹 검색: ${trunc(i.query, 28)}` : '웹 검색 중';
    case 'WebFetch': return '웹 페이지 읽는 중';
    case 'Agent':
    case 'Task': return details ? `업무 배정: ${trunc(i.description, 26)}` : '직원에게 업무 배정';
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate': return '할 일 정리 중';
    default: return trunc(String(tool || '작업').replace(/^mcp__/, '').replace(/__/g, ' · '), 34);
  }
}

function normalize(p, opts) {
  const details = !!(opts && opts.details);
  if (!p || typeof p !== 'object') return [];
  const name = p.hook_event_name;
  if (!name) return [];
  const sid = String(p.session_id || 'unknown');
  const mainId = `main:${sid}`;
  const hasAgent = !!p.agent_id;
  const isSubEvent = name === 'SubagentStart' || name === 'SubagentStop';

  let actor;
  if (hasAgent || isSubEvent) {
    const role = roleFor(p.agent_type);
    actor = {
      id: hasAgent ? `agent:${p.agent_id}` : null,
      fallbackKey: `${sid}|${role}`,
      role,
      roleName: ROLE_NAMES[role],
      agentType: p.agent_type ? String(p.agent_type) : '',
      isMain: false,
      sessionId: sid,
    };
  } else {
    actor = { id: mainId, role: 'main', roleName: ROLE_NAMES.main, agentType: '', isMain: true, sessionId: sid };
  }
  const mainActor = { id: mainId, role: 'main', roleName: ROLE_NAMES.main, agentType: '', isMain: true, sessionId: sid };

  switch (name) {
    case 'SessionStart':
      return [{ kind: 'spawn', actor: mainActor, text: '출근했습니다' }];
    case 'SessionEnd':
      return [{ kind: 'despawn', actor: mainActor, text: '퇴근합니다' }];
    case 'UserPromptSubmit':
      return [
        { kind: 'boss', actor: mainActor, text: details ? trunc(p.prompt, 70) : '새 지시가 내려왔습니다' },
        { kind: 'idle', actor: mainActor, text: '지시 확인 중', quiet: true },
      ];
    case 'PreToolUse':
      return [{ kind: 'tool', actor, tool: String(p.tool_name || ''), text: summarizeTool(p.tool_name, p.tool_input, details) }];
    case 'PostToolUse':
      return [{ kind: 'toolDone', actor, tool: String(p.tool_name || ''), ok: true }];
    case 'PostToolUseFailure':
      return [{ kind: 'toolDone', actor, tool: String(p.tool_name || ''), ok: false, text: '앗, 실패' }];
    case 'SubagentStart':
      return [{ kind: 'spawn', actor, text: '출근했습니다' }];
    case 'SubagentStop':
      return [{ kind: 'despawn', actor, text: details && p.last_assistant_message ? trunc(p.last_assistant_message, 70) : '작업 완료' }];
    case 'Stop':
      return [{ kind: 'idle', actor: mainActor, text: '보고 완료', lastMessage: typeof p.last_assistant_message === 'string' ? p.last_assistant_message.slice(0, 12000) : '' }];
    case 'Notification':
      return [{ kind: 'notify', actor: mainActor, text: details && p.message ? trunc(p.message, 60) : '사장님 확인이 필요합니다' }];
    default:
      return [];
  }
}

module.exports = { normalize, roleFor, summarizeTool, trunc, ROLE_NAMES };
