// 회의 소집 폼 · 진행 상황 · 회의록 패널. 화면의 한글 텍스트는 전부 textContent 로 넣는다(HTML 주입 방지).
const $ = (s, r = document) => r.querySelector(s);
const NAMES = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity' };
const COMPANY = { claude: 'Anthropic', codex: 'OpenAI', agy: 'Google' };
const MODE_HELP = {
  critique: '다른 회사 AI 가 반대 의견으로 약점·위험·대안을 지적하고, 사회자가 공통/상충/우선순위로 종합합니다.',
  beginner: '초보자 시선으로 헷갈린 지점·빠진 전제·질문을 뽑고, 수정 우선순위를 정리합니다.',
  ideas: '세 회사가 라운드마다 서로 겹치지 않게 아이디어를 내고, 중복을 걸러 목표 개수까지 모읍니다.',
  debate: '입장(옹호·비판·제3의 길)을 나눠 라운드 토론. 단순 동조는 금지, 합의/쟁점/선택지로 회의록을 정리합니다.',
};

let API = { token: '' }; let running = false; let lastMinutes = ''; let lastFile = '';

async function api(method, path, body) {
  const r = await fetch(path, { method, headers: { 'X-Office-Token': API.token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* 텍스트 응답 */ }
  return { ok: r.ok, code: r.status, json, text };
}

// 아주 작은 마크다운 → DOM(제목·목록·굵게). innerHTML 을 쓰지 않는다.
function inline(el, text) { text.split(/(\*\*[^*]+\*\*)/g).forEach((p) => { if (/^\*\*[^*]+\*\*$/.test(p)) { const b = document.createElement('b'); b.textContent = p.slice(2, -2); el.appendChild(b); } else el.appendChild(document.createTextNode(p.replace(/_\(([^)]*)\)_/g, '($1)'))); }); }
export function renderMd(root, md) {
  root.replaceChildren(); let ul = null;
  for (const line of String(md).split(/\r?\n/)) {
    const h = line.match(/^(#{1,4})\s+(.*)$/); const li = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
    if (h) { ul = null; const e = document.createElement(`h${Math.min(6, h[1].length + 2)}`); inline(e, h[2]); root.appendChild(e); }
    else if (li) { if (!ul) { ul = document.createElement('ul'); root.appendChild(ul); } const e = document.createElement('li'); inline(e, li[1]); ul.appendChild(e); }
    else if (line.trim() === '---') { ul = null; root.appendChild(document.createElement('hr')); }
    else if (line.trim()) { ul = null; const p = document.createElement('p'); inline(p, line.replace(/^>\s?/, '')); root.appendChild(p); }
  }
}

function selectTab(name) {
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  document.querySelectorAll('.tabpanel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
}
function setRunning(v) { running = v; $('#mt-start').disabled = v; $('#mt-stop').disabled = !v; document.querySelectorAll('#tab-meet fieldset, #tab-meet textarea').forEach((e) => { e.disabled = v; }); }
function status(text, cls) { const el = $('#mt-status'); el.textContent = text; el.className = cls || ''; }

function addLive(ev) {
  const li = document.createElement('li'); li.className = `say ${ev.who}`;
  const head = document.createElement('div'); head.className = 'head';
  const who = document.createElement('b'); who.textContent = NAMES[ev.who] || ev.who; const lab = document.createElement('span'); lab.textContent = ev.label || ''; head.append(who, lab);
  const body = document.createElement('div'); body.className = 'body';
  const full = ev.text || ev.snippet || ''; const short = full.length > 260 ? `${full.slice(0, 260)}…` : full; body.textContent = short;
  li.append(head, body);
  if (full.length > 260) { const more = document.createElement('button'); more.type = 'button'; more.className = 'more'; more.textContent = '펼치기'; let open = false; more.addEventListener('click', () => { open = !open; body.textContent = open ? full : short; more.textContent = open ? '접기' : '펼치기'; }); li.appendChild(more); }
  $('#mt-live').prepend(li);
}

async function refreshAdapters(force) {
  const r = await api('GET', `/meeting/status${force ? '?refresh=1' : ''}`); if (!r.ok || !r.json) return;
  for (const a of r.json.adapters) {
    const el = $(`#st-${a.id}`); if (!el) continue;
    el.textContent = a.installed ? '설치됨' : (a.reason || '설치 안 됨'); el.className = `st ${a.installed ? 'ok' : 'bad'}`;
    $(`#att-${a.id}`).dataset.installed = a.installed ? '1' : '0';
  }
}

async function refreshHistory() {
  const r = await api('GET', '/meetings'); const ul = $('#minutes-history'); ul.replaceChildren();
  if (!r.ok || !r.json) return;
  if (!r.json.files.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = '저장된 회의록이 아직 없어요.'; ul.appendChild(li); return; }
  for (const f of r.json.files) { const li = document.createElement('li'); const b = document.createElement('button'); b.type = 'button'; b.textContent = f.replace(/\.md$/, ''); b.addEventListener('click', async () => { const m = await api('GET', `/meetings/${f}`); if (m.ok) showMinutes(m.text, f); }); li.appendChild(b); ul.appendChild(li); }
}
function showMinutes(md, file) { lastMinutes = md; lastFile = file || ''; renderMd($('#minutes-view'), md); $('#minutes-actions').hidden = !md; $('#minutes-empty').hidden = !!md; }

async function start() {
  const material = $('#mt-material').value.trim(); const rehearsal = $('#mt-rehearsal').checked;
  const attendees = ['claude', 'codex', 'agy'].filter((id) => $(`#att-${id}`).checked);
  if (material.length < 5) return status('안건/자료를 입력해 주세요.', 'bad');
  if (!attendees.length) return status('참석자를 한 명 이상 선택해 주세요.', 'bad');
  if (!rehearsal && !$('#mt-consent').checked) return status('외부 전송 동의(체크박스)를 확인해 주세요.', 'bad');
  const mode = document.querySelector('input[name=mode]:checked').value;
  const options = { maxRounds: +$('#opt-rounds').value, maxCalls: +$('#opt-calls').value, totalSec: +$('#opt-sec').value, ideaTarget: +$('#opt-ideas').value };
  status('회의를 소집하는 중…');
  const r = await api('POST', '/meeting', { mode, material, attendees, rehearsal, options });
  if (!r.ok) return status((r.json && r.json.error) || `소집 실패 (HTTP ${r.code})`, 'bad');
  $('#mt-live').replaceChildren(); showMinutes('', '');
}

export const MeetingUI = {
  init(apiRef) {
    API = apiRef;
    document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { selectTab(b.dataset.tab); if (b.dataset.tab === 'meet') refreshAdapters(false); if (b.dataset.tab === 'minutes') refreshHistory(); }));
    document.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', syncMode));
    $('#mt-rehearsal').addEventListener('change', syncConsent);
    $('#mt-start').addEventListener('click', start);
    $('#mt-stop').addEventListener('click', () => api('DELETE', '/meeting'));
    $('#mt-last').addEventListener('click', async () => {
      const r = await api('GET', '/last-result'); const text = r.json && r.json.text;
      if (!text) return status('불러올 결과가 아직 없어요. Claude Code 가 작업을 마치면 여기서 가져올 수 있어요.', 'bad');
      $('#mt-material').value = text; status(`직전 결과 ${text.length.toLocaleString()}자를 불러왔어요. 전송 전에 내용을 확인하세요.`);
    });
    $('#mt-refresh').addEventListener('click', () => refreshAdapters(true));
    $('#minutes-copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(lastMinutes); $('#minutes-copy').textContent = '복사됨 ✓'; setTimeout(() => { $('#minutes-copy').textContent = '복사'; }, 1500); } catch { status('복사에 실패했어요. 직접 선택해서 복사해 주세요.', 'bad'); } });
    $('#minutes-dl').addEventListener('click', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lastMinutes], { type: 'text/markdown' })); a.download = lastFile || 'meeting.md'; a.click(); URL.revokeObjectURL(a.href); });
    syncMode(); syncConsent(); selectTab('staff'); setRunning(false);
  },
  snapshot(ev) {
    API.token = ev.token || API.token; refreshAdapters(false);
    const m = ev.meeting; if (!m) return;
    $('#mt-live').replaceChildren(); (m.transcript || []).forEach(addLive);
    if (m.status === 'running') { setRunning(true); status(`회의 진행 중 · ${m.modeName} (${m.calls}/${m.maxCalls}회)`); } else if (m.minutes) showMinutes(m.minutes, m.file || '');
  },
  event(ev) {
    switch (ev.phase) {
      case 'start': $('#mt-live').replaceChildren(); setRunning(true); status(`회의 시작 · ${ev.modeName}`); break;
      case 'turn': status(`💭 ${NAMES[ev.who] || ev.who} · ${ev.label} (${ev.calls}/${ev.maxCalls}회)`); break;
      case 'say': addLive(ev); break;
      case 'absent': { const li = document.createElement('li'); li.className = 'note bad'; li.textContent = `${NAMES[ev.who] || ev.who} 결근 — ${ev.why}`; $('#mt-live').prepend(li); break; }
      case 'fail': { const li = document.createElement('li'); li.className = 'note bad'; li.textContent = `${NAMES[ev.who] || ev.who} 응답 실패 — ${ev.why}`; $('#mt-live').prepend(li); break; }
      case 'progress': { const li = document.createElement('li'); li.className = 'note'; li.textContent = ev.text; $('#mt-live').prepend(li); status(ev.text); break; }
      case 'end': {
        setRunning(false);
        status(ev.status === 'done' ? `회의 종료 (${ev.calls}회 호출 · ${ev.sec}초)` : ev.status === 'cancelled' ? '회의가 중단되었습니다' : `회의 오류: ${ev.error || '알 수 없음'}`, ev.status === 'done' ? 'ok' : 'bad');
        if (ev.minutes) { showMinutes(ev.minutes, ev.file || ''); selectTab('minutes'); refreshHistory(); }
        break;
      }
      default: break;
    }
  },
};

function syncMode() {
  const mode = document.querySelector('input[name=mode]:checked').value;
  $('#mode-help').textContent = MODE_HELP[mode]; $('#row-ideas').hidden = mode !== 'ideas';
  $('#mt-material').placeholder = mode === 'ideas' ? '아이디어를 모을 주제나 상황을 적어 주세요.\n예) 청년부 새가족이 3개월 안에 정착하도록 돕는 방법' : mode === 'debate' ? '토론할 안건과 쟁점을 적어 주세요.\n예) 수련회를 1박2일로 줄이고 온라인 모임을 늘릴까?' : '평가받을 결과물(글·계획·코드 설명 등)을 붙여 넣으세요.\n‘직전 결과 불러오기’로 방금 Claude Code 가 낸 답을 가져올 수도 있어요.';
}
function syncConsent() { const r = $('#mt-rehearsal').checked; $('#consent-row').hidden = r; }
