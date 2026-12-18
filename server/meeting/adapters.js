'use strict';
// 회의 참석자 = 각 회사의 공식 CLI 를 '읽기 전용·텍스트 전용'으로 호출하는 어댑터.
// 원칙: 셸을 쓰지 않는다(인자 배열) / 모든 호출에 타임아웃 / 저장소 밖 임시 폴더에서 실행 /
//       도구·파일 쓰기 권한을 주지 않는다 / CLI 가 없거나 로그인이 안 돼 있으면 '결근' 처리.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

class AdapterError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; } // missing | auth | timeout | cancelled | failed
}

let _cwd = null;
function meetingCwd() {
  if (!_cwd) _cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'yoon-office-meeting-'));
  return _cwd;
}
function cleanupCwd() { if (_cwd) { try { fs.rmSync(_cwd, { recursive: true, force: true }); } catch { /* 무시 */ } _cwd = null; } }

const MAX_OUT = 4 * 1024 * 1024;

function runProcess(bin, args, { input, timeoutMs, signal, cwd } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(bin, args, {
        cwd: cwd || meetingCwd(),
        env: { ...process.env, OFFICE_MEETING: '1' }, // 훅 전송기가 이 호출을 사무실에 표시하지 않게 하는 표식
        stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
      });
    } catch (e) { reject(new AdapterError('missing', `${bin} 실행 실패: ${e.message}`)); return; }

    let out = ''; let err = ''; let killed = null; let settled = false;
    const finish = (fn, v) => { if (settled) return; settled = true; clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); fn(v); };
    const kill = (why) => { killed = why; try { child.kill('SIGKILL'); } catch { /* 이미 종료 */ } };
    const timer = setTimeout(() => kill('timeout'), timeoutMs || 180000);
    const onAbort = () => kill('cancelled');
    if (signal) { if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true }); }

    child.stdout.on('data', (d) => { out += d; if (out.length > MAX_OUT) kill('failed'); });
    child.stderr.on('data', (d) => { err += d; if (err.length > MAX_OUT) err = err.slice(-MAX_OUT); });
    child.on('error', (e) => finish(reject, e.code === 'ENOENT'
      ? new AdapterError('missing', `${bin} 이(가) 설치되어 있지 않습니다`) : new AdapterError('failed', e.message)));
    child.on('close', (code) => {
      if (killed === 'timeout') return finish(reject, new AdapterError('timeout', `${Math.round((timeoutMs || 180000) / 1000)}초 안에 응답이 없어 중단했습니다`));
      if (killed === 'cancelled') return finish(reject, new AdapterError('cancelled', '회의가 중단되었습니다'));
      if (killed) return finish(reject, new AdapterError('failed', '출력이 너무 큽니다'));
      finish(resolve, { code, stdout: out, stderr: err });
    });
    if (input != null) { child.stdin.on('error', () => {}); child.stdin.end(input); } else child.stdin.end();
  });
}

const AUTH_RE = /(log\s?in|sign\s?in|unauthori[sz]ed|authentication|auth required|not authenticated|401|credentials|로그인)/i;
function classify(stderrOrText, fallbackMsg) {
  return AUTH_RE.test(stderrOrText || '') ? new AdapterError('auth', '로그인이 필요합니다 (터미널에서 한 번 로그인해 주세요)') : new AdapterError('failed', fallbackMsg);
}
const tail = (s, n = 300) => String(s || '').trim().slice(-n);

// ───────── 실제 어댑터 3종 ─────────
const PEOPLE = {
  claude: { id: 'claude', name: 'Claude', company: 'Anthropic', bin: 'claude', maxChars: 120000 },
  codex: { id: 'codex', name: 'Codex', company: 'OpenAI', bin: 'codex', maxChars: 120000 },
  agy: { id: 'agy', name: 'Antigravity', company: 'Google', bin: 'agy', maxChars: 28000 }, // 프롬프트를 인자로 넘기므로 OS 인자 길이 한도 고려
};

function claudeAdapter() {
  return {
    ...PEOPLE.claude,
    async run(prompt, { timeoutMs, signal }) {
      // 도구 없음(--tools ""), 세션 저장 없음. 구독 로그인을 쓰므로 --bare 는 쓰지 않는다(키체인 읽기가 꺼져 인증 실패).
      const r = await runProcess('claude', ['-p', '--tools', '', '--no-session-persistence', '--output-format', 'json'], { input: prompt, timeoutMs, signal });
      let j; try { j = JSON.parse(r.stdout); } catch { j = null; }
      if (j && !j.is_error && typeof j.result === 'string' && j.result.trim()) return j.result.trim();
      const msg = (j && j.result) || r.stderr || r.stdout;
      throw classify(msg, `Claude 호출 실패: ${tail(msg)}`);
    },
  };
}

function codexAdapter() {
  return {
    ...PEOPLE.codex,
    async run(prompt, { timeoutMs, signal }) {
      // 읽기 전용 샌드박스, 세션 저장 없음, 마지막 메시지를 파일로 받는다(JSON 이벤트 형식에 의존하지 않기 위해).
      const file = path.join(meetingCwd(), `codex-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.txt`);
      try {
        const r = await runProcess('codex', ['exec', '--sandbox', 'read-only', '--ephemeral', '--skip-git-repo-check', '-o', file, '-'], { input: prompt, timeoutMs, signal });
        let text = ''; try { text = fs.readFileSync(file, 'utf8').trim(); } catch { /* 없음 */ }
        if (!text && r.code === 0) text = r.stdout.trim();
        if (text && r.code === 0) return text;
        throw classify(r.stderr + r.stdout, `Codex 호출 실패(코드 ${r.code}): ${tail(r.stderr || r.stdout)}`);
      } finally { try { fs.unlinkSync(file); } catch { /* 무시 */ } }
    },
  };
}

function agyAdapter() {
  return {
    ...PEOPLE.agy,
    async run(prompt, { timeoutMs, signal }) {
      // 권한 모드는 기본값(승인 필요 동작은 조용히 거부됨). 종료 코드 0 이어도 status 를 반드시 확인한다.
      const r = await runProcess('agy', ['-p', prompt, '--output-format', 'json'], { timeoutMs, signal });
      let j; try { j = JSON.parse(r.stdout); } catch { j = null; }
      if (j && typeof j === 'object') {
        const st = j.status && String(j.status).toUpperCase();
        const text = ['response', 'result', 'text', 'output', 'message'].map((k) => j[k]).find((v) => typeof v === 'string' && v.trim());
        if ((!st || st === 'SUCCESS') && text) return text.trim();
        throw classify(JSON.stringify(j).slice(0, 400) + r.stderr, `Antigravity 응답 상태: ${st || '알 수 없음'} ${tail(r.stderr)}`);
      }
      if (r.code === 0 && r.stdout.trim()) return r.stdout.trim(); // JSON 이 아닌 일반 텍스트로 온 경우
      throw classify(r.stderr + r.stdout, `Antigravity 호출 실패(코드 ${r.code}): ${tail(r.stderr || r.stdout)}`);
    },
  };
}

const REAL = { claude: claudeAdapter, codex: codexAdapter, agy: agyAdapter };

// CLI 설치 여부 확인(로그인 여부는 첫 호출에서야 알 수 있다)
async function probe(id) {
  const p = PEOPLE[id];
  try {
    const r = await runProcess(p.bin, ['--version'], { timeoutMs: 8000 });
    return { id, name: p.name, company: p.company, installed: r.code === 0, version: tail(r.stdout, 60) };
  } catch (e) {
    return { id, name: p.name, company: p.company, installed: false, reason: e.kind === 'missing' ? '설치 안 됨' : e.message };
  }
}

module.exports = { AdapterError, REAL, PEOPLE, probe, runProcess, cleanupCwd, meetingCwd };
