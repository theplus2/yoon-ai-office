'use strict';
const fs = require('fs');
const path = require('path');
const P = require('./prompts');
const { dedupe, parseIdeas } = require('./dedup');
const { AdapterError } = require('./adapters');

// 서버가 강제하는 절대 상한(요청이 더 크게 와도 이 값으로 깎는다). 구독 쿼터 보호용.
const HARD = { maxRounds: 6, maxCalls: 60, totalSec: 1800, callSec: 600, material: 12000, ideaTarget: 150 };
const DEFAULTS = { maxRounds: 3, maxCalls: 30, totalSec: 900, callSec: 180, ideaTarget: 100 };
const MODES = {
  critique: '비평 회의', beginner: '초보자 약점 회의', ideas: '아이디어 100개 회의', debate: '끝장 토론',
};

const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
const stripMd = (s) => String(s).replace(/^[\s#>*\-\d.)]+/gm, ' ').replace(/[*_`]/g, '');
const short = (s, n) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');

class Meeting {
  // adapters: { claude, codex, agy } (실제 또는 가짜). emit(ev): 브라우저로 보낼 이벤트.
  constructor({ mode, material, options = {}, adapters, attendees, emit, dataDir, preAbsent = {} }) {
    if (!MODES[mode]) throw new Error('알 수 없는 회의 모드');
    this.id = `${stamp()}-${mode}`;
    this.mode = mode;
    this.material = String(material || '').slice(0, HARD.material);
    this.opt = {
      maxRounds: clamp(options.maxRounds, 1, HARD.maxRounds, DEFAULTS.maxRounds),
      maxCalls: clamp(options.maxCalls, 3, HARD.maxCalls, DEFAULTS.maxCalls),
      totalSec: clamp(options.totalSec, 30, HARD.totalSec, DEFAULTS.totalSec),
      callSec: clamp(options.callSec, 10, HARD.callSec, DEFAULTS.callSec),
      ideaTarget: clamp(options.ideaTarget, 10, HARD.ideaTarget, DEFAULTS.ideaTarget),
    };
    this.adapters = adapters;
    this.order = (attendees && attendees.length ? attendees : Object.keys(adapters)).filter((id) => adapters[id]);
    this.present = new Set(this.order);
    this.emit = emit;
    this.dataDir = dataDir;
    this.status = 'running';
    this.calls = 0;
    this.startedAt = Date.now();
    this.ac = new AbortController();
    this.sections = []; // 회의록 조각 { title, body }
    this.transcript = []; // { who, label, text, round }
    this.absent = {};
    Object.entries(preAbsent).forEach(([id, why]) => { if (this.present.has(id)) { this.present.delete(id); this.absent[id] = why; } });
    this.file = null;
  }

  publicState() {
    return {
      id: this.id, mode: this.mode, modeName: MODES[this.mode], status: this.status,
      attendees: this.order, absent: this.absent, calls: this.calls, maxCalls: this.opt.maxCalls,
      transcript: this.transcript.map((t) => ({ ...t, text: t.text.slice(0, 4000) })),
      minutes: this.status === 'running' ? null : this._markdown(), file: this.file,
    };
  }

  cancel() { if (this.status === 'running') { this.ac.abort(); } }

  _elapsed() { return (Date.now() - this.startedAt) / 1000; }

  // 한 번의 AI 호출. 예산·시간·취소 검사 → 이벤트 → 결과. 실패 유형이 missing/auth 면 그 참석자는 결근 처리.
  async ask(id, prompt, meta) {
    if (this.ac.signal.aborted) throw new AdapterError('cancelled', '중단됨');
    if (this.calls >= this.opt.maxCalls) throw new AdapterError('budget', `호출 횟수 상한(${this.opt.maxCalls})에 도달했습니다`);
    if (this._elapsed() > this.opt.totalSec) throw new AdapterError('budget', `전체 시간 상한(${this.opt.totalSec}초)에 도달했습니다`);
    const ad = this.adapters[id];
    this.calls++;
    this.emit({ kind: 'meeting', phase: 'turn', who: id, label: meta.label, calls: this.calls, maxCalls: this.opt.maxCalls, ts: Date.now() });
    const fit = prompt.length > ad.maxChars ? prompt.slice(0, ad.maxChars - 200) + '\n…(길이 제한으로 일부 생략)' : prompt;
    try {
      const text = await ad.run(fit, { timeoutMs: this.opt.callSec * 1000, signal: this.ac.signal, meta });
      return text;
    } catch (e) {
      if (e.kind === 'missing' || e.kind === 'auth') this._markAbsent(id, e.message);
      throw e;
    }
  }

  _markAbsent(id, why) {
    if (!this.present.has(id)) return;
    this.present.delete(id); this.absent[id] = why;
    this.emit({ kind: 'meeting', phase: 'absent', who: id, why, ts: Date.now() });
  }

  say(who, label, text, round) {
    this.transcript.push({ who, label, text, round: round || 0, ts: Date.now() });
    this.emit({ kind: 'meeting', phase: 'say', who, label, round: round || 0, snippet: short(stripMd(text), 80), text: text.slice(0, 4000), ts: Date.now() });
  }

  // 여러 참석자에게 동시에 물어보고, 성공한 답만 돌려준다. 실패는 로그로 남기고 계속 진행.
  async askAll(ids, makePrompt, meta, round) {
    const rs = await Promise.allSettled(ids.map((id) => this.ask(id, makePrompt(id), { ...meta, label: meta.label, round })));
    const ok = []; let fatal = null;
    rs.forEach((r, i) => {
      const id = ids[i];
      if (r.status === 'fulfilled') { this.say(id, meta.label, r.value, round); ok.push({ id, text: r.value }); }
      else if (r.reason && (r.reason.kind === 'cancelled' || r.reason.kind === 'budget')) fatal = fatal || r.reason;
      else {
        this.say(id, '오류', `(응답 실패) ${r.reason && r.reason.message}`, round);
        this.emit({ kind: 'meeting', phase: 'fail', who: id, why: r.reason && r.reason.message, ts: Date.now() });
      }
    });
    if (fatal && (fatal.kind === 'cancelled' || !ok.length)) throw fatal; // 상한 도달 시에는 이미 받은 답변을 살린다
    if (!ok.length) throw new AdapterError('failed', '이번 라운드에서 응답한 참석자가 없습니다');
    return ok;
  }

  _moderator() { return ['claude', ...this.order].find((id) => this.present.has(id)); }

  async run() {
    this.emit({ kind: 'meeting', phase: 'start', id: this.id, mode: this.mode, modeName: MODES[this.mode], attendees: this.order, opt: this.opt, material: short(this.material, 120), ts: Date.now() });
    Object.entries(this.absent).forEach(([id, why]) => this.emit({ kind: 'meeting', phase: 'absent', who: id, why, ts: Date.now() }));
    let error = null;
    try {
      if (!this.present.size) throw new AdapterError('failed', '참석 가능한 참석자가 없습니다 (CLI 설치·로그인을 확인하세요)');
      if (!this.order.length) throw new AdapterError('failed', '참석자가 없습니다');
      await this['_' + this.mode]();
      this.status = 'done';
    } catch (e) {
      if (e.kind === 'cancelled') this.status = 'cancelled';
      else { this.status = 'error'; error = e.message; }
      if (e.kind === 'budget') this.sections.push({ title: '⚠ 상한 도달', body: e.message + ' — 여기까지의 결과로 정리했습니다.' });
    }
    this._save();
    this.emit({ kind: 'meeting', phase: 'end', status: this.status, error, file: this.file, minutes: this._markdown(), calls: this.calls, sec: Math.round(this._elapsed()), ts: Date.now() });
  }

  // ───────── 모드 1: 비평 / 모드 2: 초보자 ─────────
  async _review(kind, label, promptFn) {
    const peers = this.order.filter((id) => this.present.has(id));
    const reviewers = peers.filter((id) => id !== 'claude').length ? peers.filter((id) => id !== 'claude') : peers; // 다른 회사 직원이 있으면 그들이 먼저
    const answers = await this.askAll(reviewers, () => promptFn(this.material), { kind, label }, 1);
    answers.forEach((a) => this.sections.push({ title: `${this.adapters[a.id].name} (${this.adapters[a.id].company}) — ${label}`, body: a.text }));
    const mod = this._moderator();
    if (mod) {
      const bodies = answers.map((a) => `### ${this.adapters[a.id].name}\n${a.text}`).join('\n\n');
      const [s] = await this.askAll([mod], () => P.synth(kind, { material: this.material, bodies }), { kind: 'synth', label: '종합 정리' }, 2);
      this.sections.unshift({ title: `종합 (${this.adapters[s.id].name} 사회)`, body: s.text });
    }
  }
  _critique() { return this._review('critique', '비평', P.critique); }
  _beginner() { return this._review('beginner', '초보자 시선', P.beginner); }

  // ───────── 모드 3: 아이디어 N개 (중복 없이) ─────────
  async _ideas() {
    const target = this.opt.ideaTarget; let all = []; let droppedTotal = 0;
    const persona = { claude: '실용적 기획자', codex: '엉뚱하고 대담한 발상가', agy: '데이터·사례에 기반한 분석가' };
    for (let round = 1; round <= this.opt.maxRounds && all.length < target; round++) {
      const ids = this.order.filter((id) => this.present.has(id));
      if (!ids.length) break;
      const need = target - all.length;
      const per = Math.min(40, Math.max(5, Math.ceil(need / ids.length) + 4));
      const taken = all.slice(-150).map((a) => a.title); // 프롬프트 길이 보호: 최근 150개 제목만 제외 목록으로
      const answers = await this.askAll(ids, (id) => P.ideas({ brief: this.material, count: per, taken, persona: persona[id] || '발상가' }),
        { kind: 'ideas', label: `아이디어 ${round}라운드`, count: per, round }, round);
      let kept = 0;
      for (const a of answers) {
        const { kept: k, dropped } = dedupe(all, parseIdeas(a.text).map((x) => ({ ...x, by: a.id })));
        all = all.concat(k); kept += k.length; droppedTotal += dropped.length;
      }
      this.emit({ kind: 'meeting', phase: 'progress', text: `${round}라운드 후 고유 아이디어 ${all.length}/${target}개 (중복 ${droppedTotal}개 제거)`, ts: Date.now() });
      if (!kept) break; // 새로 건진 게 없으면 더 돌려도 소용없다
    }
    // 선택: 의미 중복 판정(어휘가 달라도 같은 아이디어). 호출 여유가 있을 때만.
    const mod = this._moderator();
    if (mod && all.length > 10 && this.calls < this.opt.maxCalls) {
      try {
        const [j] = await this.askAll([mod], () => P.dedupJudge(all.slice(0, 160)), { kind: 'dedup', label: '의미 중복 판정' }, 99);
        const groups = this._parseGroups(j.text, Math.min(all.length, 160));
        const drop = new Set();
        groups.forEach((g) => g.slice(1).forEach((n) => drop.add(n - 1)));
        if (drop.size) { all = all.filter((_, i) => !drop.has(i)); droppedTotal += drop.size; }
        this.emit({ kind: 'meeting', phase: 'progress', text: `의미 중복 ${drop.size}개 추가 제거 → ${all.length}개`, ts: Date.now() });
      } catch (e) { if (e.kind === 'cancelled') throw e; /* 판정 실패는 치명적이지 않음 */ }
    }
    const by = {}; all.forEach((a) => { by[a.by] = (by[a.by] || 0) + 1; });
    const final = all.slice(0, target);
    const note = final.length < target ? `\n\n> ⚠ 목표 ${target}개 중 ${final.length}개만 확보했습니다(라운드·호출 상한 또는 새 아이디어 고갈).` : '';
    this.sections.push({
      title: `아이디어 ${final.length}개 (중복 ${droppedTotal}개 제거)`,
      body: final.map((a, i) => `${i + 1}. **${a.title}**${a.desc ? ` — ${a.desc}` : ''} _(${this.adapters[a.by] ? this.adapters[a.by].name : a.by})_`).join('\n') + note,
    });
    this.sections.push({ title: '참석자별 기여', body: Object.entries(by).map(([id, n]) => `- ${this.adapters[id] ? this.adapters[id].name : id}: ${n}개`).join('\n') });
  }

  _parseGroups(text, n) {
    const m = String(text).match(/\[[\s\S]*\]/); if (!m) return [];
    try {
      const arr = JSON.parse(m[0]);
      return arr.filter((g) => Array.isArray(g)).map((g) => [...new Set(g.map(Number).filter((x) => Number.isInteger(x) && x >= 1 && x <= n))].sort((a, b) => a - b)).filter((g) => g.length > 1);
    } catch { return []; }
  }

  // ───────── 모드 4: 끝장 토론 ─────────
  async _debate() {
    const stances = ['advocate', 'critic', 'alternative'];
    const ids0 = this.order.filter((id) => this.present.has(id));
    const stanceOf = {}; ids0.forEach((id, i) => { stanceOf[id] = stances[i % stances.length]; });
    // 비평 입장은 다른 회사 직원에게 맡긴다(자기 회사 안을 스스로 공격하게 하지 않기 위해)
    if (stanceOf.claude && ids0.length > 1) { const c = ids0.find((i) => i !== 'claude'); [stanceOf.claude, stanceOf[c]] = [stanceOf[c], stanceOf.claude]; }
    let last = []; let digest = '';
    for (let round = 1; round <= this.opt.maxRounds; round++) {
      const ids = this.order.filter((id) => this.present.has(id));
      if (ids.length < 1) break;
      const answers = await this.askAll(ids, (id) => {
        const st = stanceOf[id] || 'alternative';
        if (round === 1) return P.debateOpen({ topic: this.material, stance: st });
        const others = last.filter((l) => l.id !== id).map((l) => `### ${this.adapters[l.id].name}\n${l.text.slice(0, 1800)}`).join('\n\n');
        return P.debateRebut({ topic: this.material, stance: st, others, round });
      }, { kind: round === 1 ? 'debateOpen' : 'debateRebut', label: `토론 ${round}라운드` }, round);
      last = answers;
      digest += `\n## ${round}라운드\n` + answers.map((a) => `### ${this.adapters[a.id].name}\n${a.text.slice(0, 1800)}`).join('\n\n');
      this.sections.push({ title: `${round}라운드`, body: answers.map((a) => `**${this.adapters[a.id].name}** (${P.STANCE[stanceOf[a.id] || 'alternative'].split(':')[0]})\n\n${a.text}`).join('\n\n---\n\n') });
      if (round < this.opt.maxRounds && round >= 2 && this._moderator()) {
        try { // 합의 여부 확인(합의했으면 조기 종료)
          const [c] = await this.askAll([this._moderator()], () => P.consensusCheck({ topic: this.material, digest: digest.slice(-6000) }), { kind: 'consensus', label: '합의 확인', round }, round);
          const m = c.text.match(/\{[\s\S]*\}/); const j = m ? JSON.parse(m[0]) : null;
          if (j && j.consensus === true) { this.emit({ kind: 'meeting', phase: 'progress', text: '사회자: 합의에 도달해 토론을 마칩니다', ts: Date.now() }); break; }
        } catch (e) { if (e.kind === 'cancelled' || e.kind === 'budget') throw e; }
      }
    }
    const mod = this._moderator();
    if (mod) {
      const [s] = await this.askAll([mod], () => P.synth('debate', { material: this.material, bodies: digest.slice(-9000) }), { kind: 'synth', label: '회의록 정리' }, 98);
      this.sections.unshift({ title: `회의록 요약 (${this.adapters[s.id].name} 사회)`, body: s.text });
    }
  }

  // ───────── 회의록 ─────────
  _markdown() {
    const d = new Date(this.startedAt).toLocaleString('ko-KR');
    const names = this.order.map((id) => `${this.adapters[id].name}(${this.adapters[id].company})${this.absent[id] ? ' ✗결근' : ''}${this.adapters[id].fake ? ' [리허설]' : ''}`).join(', ');
    const head = `# ${MODES[this.mode]}\n\n- 일시: ${d}\n- 참석: ${names}\n- 호출: ${this.calls}/${this.opt.maxCalls}회 · 소요 ${Math.round(this._elapsed())}초 · 상태: ${this.status}\n${Object.keys(this.absent).length ? `- 결근 사유: ${Object.entries(this.absent).map(([k, v]) => `${k}: ${v}`).join(' / ')}\n` : ''}`;
    const mat = `\n## 안건/자료\n\n${this.material.length > 700 ? this.material.slice(0, 700) + '\n…(생략)' : this.material}\n`;
    return head + mat + this.sections.map((s) => `\n## ${s.title}\n\n${s.body}\n`).join('');
  }

  _save() {
    try {
      const dir = path.join(this.dataDir, 'meetings');
      fs.mkdirSync(dir, { recursive: true });
      this.file = `${this.id}.md`;
      fs.writeFileSync(path.join(dir, this.file), this._markdown());
    } catch { this.file = null; }
  }
}

module.exports = { Meeting, MODES, HARD, DEFAULTS };
