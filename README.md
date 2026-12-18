# 🏢 윤's AI Office

Claude Code 의 서브에이전트 활동을 **픽셀 사무실**로 실시간 보여주는 로컬 대시보드입니다.
직원(서브에이전트)이 출근하고, 일하고(타이핑·말풍선), 퇴근하는 모습이 화면에 그대로 보입니다.

> 현재 **1단계(사무실)** 입니다. 2단계에서 회의실을 열어 Codex·Antigravity(`agy`) 직원과 비평 토론을 붙입니다.

## 빠른 시작 (내 컴퓨터에서)

필요한 것: Node.js 20 이상. 설치할 패키지는 없습니다(의존성 0).

```bash
git clone https://github.com/theplus2/yoon-ai-office.git
cd yoon-ai-office
npm start
```

브라우저에서 <http://localhost:4317> 을 열고 **‘데모 재생’** 을 누르면 Claude Code 없이도 사무실이 움직이는 것을 볼 수 있습니다.

## 실제 Claude Code 와 연결하기

훅(hook)이 이벤트를 `hooks/emit.js` 로 넘기고, 이 스크립트가 로컬 서버(`127.0.0.1:4317`)에 전달합니다.

**방법 A. 이 폴더에서 Claude Code 를 실행할 때만** — 이미 `.claude/settings.json` 에 들어 있습니다. 아무것도 안 해도 됩니다.

**방법 B. 모든 프로젝트에서** — 아래 명령이 출력하는 JSON 을 `~/.claude/settings.json` 의 `hooks` 에 직접 병합하세요.
(설정 파일을 자동으로 고치지 않습니다. 이미 `hooks` 가 있다면 항목을 합쳐야 합니다.)

> ⚠ **A 와 B 를 함께 쓰지 마세요.** 둘 다 켜져 있으면 이 폴더에서 Claude Code 를 실행할 때 모든 이벤트가 두 번 전송되어 일지가 두 배로 쌓입니다. B 를 쓴다면 이 리포의 `.claude/settings.json` 은 지우세요.

```bash
npm run hooks:print
```

## 직원(역할) 매핑

| 에이전트 타입 | 부서 |
|---|---|
| 메인 Claude | 비서실장 (비서실 자리) |
| `Plan` | 기획팀 |
| `Explore`, 검색·리서치·가이드 계열 | 탐색팀 |
| `general-purpose`, 개발 계열 | 개발팀 |
| `*review*`, `*test*`, `*qa*` | 검수팀 |
| `*design*`, `*frontend*` | 디자인팀 |
| 그 외 | 임시직 |

매핑은 `server/normalize.js` 의 `roleFor()` 에서 바꿀 수 있습니다.

## 개인정보·보안

- 서버는 `127.0.0.1` 에만 열립니다. 외부 네트워크에서 접속할 수 없고, 다른 웹사이트가 보내는 요청(Origin)·잘못된 Host 는 거절합니다.
- **기본값은 민감 정보 가리기**: 화면에는 `터미널 작업 중`, `파일 읽는 중`, `새 지시가 내려왔습니다`처럼 일반화된 문구만 표시됩니다(파일명·명령어·프롬프트 없음). 인스타그램 등에 화면을 올릴 때 노출되지 않게 하기 위함입니다.
  파일명·명령어·프롬프트 일부까지 보고 싶다면 `OFFICE_SHOW_DETAILS=1 npm start`. 단, MCP 도구 이름 등은 그대로 표시될 수 있으니 올리기 전에 한 번 확인하세요.
- 훅 페이로드 **내용은 디스크에 저장하지 않습니다.** 어떤 필드가 오는지 확인용으로 필드 *이름*만 `data/hook-schemas.json` 에 기록합니다(`OFFICE_DEBUG_SCHEMA=0` 으로 끌 수 있음).
- `hooks/emit.js` 는 항상 종료 코드 0, 출력 없음, 타임아웃 0.7초입니다. 서버가 꺼져 있어도 Claude Code 를 방해하지 않습니다.

## 알려진 한계 (정직하게)

- **실제 Claude Code(`claude -p`, 서브에이전트 1개 호출)로 확인한 것**: `SubagentStart`·`SubagentStop` 모두 `agent_id`·`agent_type` 을 담고 있고, 서브에이전트 안의 `PreToolUse`/`PostToolUse` 에도 같은 `agent_id` 가 붙습니다.
- **아직 실제로 확인하지 못한 것**: `Notification` 이벤트(권한 확인 알림)의 필드, 서브에이전트가 여러 개 동시에 도는 큰 작업, 버전이 다른 Claude Code. 그래서 id 가 없거나 늦게 오는 경우에도 같은 직원으로 합쳐 주는 방어 로직을 넣어 두었습니다.
  실제로 온 필드는 `data/hook-schemas.json` 에서 확인하세요. 문서와 다르면 알려주세요.
- 직원 자리는 8석 + 비서실 2석입니다. 넘치면 복도에서 대기합니다.
- 15분 동안 소식이 없는 직원은 퇴근 처리됩니다(Claude Code 가 비정상 종료된 경우 대비).

## 설정값 (환경변수)

| 변수 | 기본값 | 설명 |
|---|---|---|
| `OFFICE_PORT` | `4317` | 서버·훅 공통 포트 |
| `OFFICE_SHOW_DETAILS` | `0` | `1` 이면 파일명·명령어·프롬프트 일부 표시 |
| `OFFICE_DEBUG_SCHEMA` | `1` | `0` 이면 필드 이름 기록 끔 |

## 구조

```
hooks/emit.js        Claude Code 훅 → 로컬 서버 (stdin JSON 을 POST)
server/normalize.js  훅 페이로드 → 대시보드 이벤트 (순수 함수, 테스트 대상)
server/office-state  현재 사무실 상태(접속 시 스냅샷), 오래된 직원 정리
server/server.js     HTTP + SSE (의존성 없음)
server/demo.js       데모 시나리오
public/              픽셀 사무실 (Canvas) + 명단/일지 패널
```

## 개발

```bash
npm test     # 정규화·상태 로직 단위 테스트
```

## 로드맵

- [x] 1단계: 픽셀 사무실 + 실시간 훅 이벤트
- [ ] 2단계: 회의실 — `codex exec`(읽기 전용)·`agy -p` 직원과 비평 / 초보자 약점 / 아이디어 100개(중복 제거) / 끝장 토론. 라운드·시간 상한 포함
- [ ] 3단계: 캐릭터 연출 다듬기
