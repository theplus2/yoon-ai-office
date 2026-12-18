'use strict';
// 리허설용 가짜 참석자. 실제 AI 를 호출하지 않으므로 쿼터를 쓰지 않는다.
// UI 의 '리허설' 모드와 테스트에서 쓴다. 일부러 중복 아이디어·JSON 응답 등을 섞어 실제와 비슷한 상황을 만든다.
const { AdapterError, PEOPLE } = require('./adapters');

const TOPICS = ['새벽기도', '소그룹 나눔', '주일 점심', '찬양 모임', '전도 캠페인', '멘토링', '독서 모임', '봉사 활동', '말씀 암송', '수련회',
  '신입 환영', '온라인 기도방', '청년 상담', '진로 특강', '재정 훈련', '가정 방문', '카페 사역', '운동 모임', '영화 나눔', '글쓰기 모임'];
const MODS = ['챌린지', '프로젝트', '워크숍', '릴레이', '캠프', '앱', '카드뉴스', '팟캐스트', '배지 제도', '페어링'];

function makeFake(id, { delayMs = 0, failWith = null } = {}) {
  const base = PEOPLE[id];
  let seq = 0;
  const sleep = (ms, signal) => new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(new AdapterError('cancelled', '회의가 중단되었습니다')); }, { once: true });
  });
  return {
    ...base,
    fake: true,
    async run(prompt, { signal, meta = {} }) {
      if (failWith) throw new AdapterError(failWith, `${base.name}: 가짜 실패(${failWith})`);
      if (delayMs) await sleep(delayMs, signal);
      if (signal && signal.aborted) throw new AdapterError('cancelled', '회의가 중단되었습니다');
      seq++;
      const who = base.name;
      switch (meta.kind) {
        case 'critique': return `## 치명적\n- [${who}] 근거가 제시되지 않은 주장이 2곳 있습니다 (추정: 출처 확인 필요).\n## 중요\n- 구조상 결론이 앞부분 논지와 이어지지 않습니다.\n## 사소\n- 표현이 반복됩니다.\n## 더 나은 대안\n- 핵심 주장 하나로 줄이고 사례를 앞에 두세요.`;
        case 'beginner': return `## 헷갈린 지점 TOP 5\n1. "그러므로" 앞뒤 연결이 안 보였어요 (${who})\n## 설명 없이 쓰인 용어\n- 전문 용어가 설명 없이 나옵니다.\n## 내가 던지고 싶은 질문 5개\n1. 이게 제 삶과 무슨 상관인가요?`;
        case 'ideas': {
          const n = meta.count || 10; const off = ['claude', 'codex', 'agy'].indexOf(id) * 7 + (meta.round || 1) * 3;
          const lines = [];
          for (let i = 0; i < n; i++) {
            const k = off + i;
            lines.push(`${i + 1}. ${TOPICS[k % TOPICS.length]} ${MODS[(k * 3 + (meta.round || 1)) % MODS.length]} — ${who}가 낸 ${k}번째 아이디어`);
          }
          if (lines.length > 2) lines[1] = lines[0].replace(/^1\./, '2.'); // 일부러 중복 1개 섞기
          return lines.join('\n');
        }
        case 'dedup': return '[]';
        case 'debateOpen': return `[${who}] 저는 이 안에 대해 이렇게 봅니다. 핵심 주장 1: 현실성. 핵심 주장 2: 비용.\n내 입장 한 줄 요약: ${who}의 1라운드 입장`;
        case 'debateRebut': return `## 상대 주장 중 인정하는 점\n- 일정 위험은 인정합니다 (새 근거: 지난 분기 사례).\n## 끝까지 반대하는 점\n- 비용 추정은 과장입니다.\n## 아직 아무도 말하지 않은 쟁점\n- 청년부 참여율.\n## 내 입장 한 줄 요약\n${who}의 ${meta.round}라운드 입장`;
        case 'consensus': return JSON.stringify({ consensus: (meta.round || 1) >= 2, open_points: ['비용 추정 방식', '참여율 가정'] });
        case 'synth': return `## 종합 (${who} 사회)\n- 공통 지적: 근거 보강 필요\n- 상충: 규모에 대한 의견이 갈림\n## 우선순위 TOP 5\n1. 근거 보강\n2. 구조 정리\n## 사장님이 판단해야 할 것\n- 범위를 줄일지 여부`;
        default: return `[${who}] 응답 #${seq}`;
      }
    },
  };
}

module.exports = { makeFake };
