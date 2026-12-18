'use strict';
// 서버가 들고 있는 '현재 사무실 상태'. 새로 접속한 브라우저에 스냅샷을 보내기 위해 필요하다.

const STALE_MS = 15 * 60 * 1000; // 이 시간 동안 소식이 없으면 퇴근 처리(비정상 종료 대비)

class OfficeState {
  constructor() {
    this.actors = new Map();
    this.recent = [];
    this.bossText = '';
    this.bossAt = 0;
    this.lastResult = null; // 메인 Claude 의 마지막 답변(회의 안건으로 불러오기용). 메모리에만 두고 화면 이벤트에는 싣지 않는다.
  }

  // 이벤트가 가리키는 직원을 찾는다. agent_id 가 없던 시작 이벤트로 만든 임시 직원(fallback)이
  // 있으면, 나중에 id 가 확인될 때 그 직원을 승계해 같은 사람이 두 명 생기는 것을 막는다.
  _find(actor, now, events) {
    if (actor.id) {
      const hit = this.actors.get(actor.id);
      if (hit) return hit;
      if (!actor.isMain) {
        const fb = this._oldest((a) => a.fallback && a.sessionId === actor.sessionId && a.role === actor.role);
        if (fb) {
          this.actors.delete(fb.id);
          if (events) events.push({ kind: 'rekey', from: fb.id, to: actor.id, ts: now });
          fb.id = actor.id; fb.fallback = false;
          this.actors.set(fb.id, fb);
          return fb;
        }
      }
      return null;
    }
    return this._oldest((a) => !a.isMain && a.sessionId === actor.sessionId && a.role === actor.role);
  }

  _oldest(pred) {
    let found = null;
    for (const a of this.actors.values()) if (pred(a) && (!found || a.since < found.since)) found = a;
    return found;
  }

  _ensure(actor, now, events) {
    let a = this._find(actor, now, events);
    let created = false;
    if (!a) {
      const id = actor.id || `agent:${actor.fallbackKey}:${now}:${this.actors.size}`;
      a = {
        id, role: actor.role, roleName: actor.roleName, agentType: actor.agentType || '',
        isMain: !!actor.isMain, sessionId: actor.sessionId, fallback: !actor.id,
        status: 'idle', text: '', tool: '', attention: false, since: now, lastSeen: now,
      };
      this.actors.set(id, a);
      created = true;
    }
    a.lastSeen = now;
    return { a, created };
  }

  // 정규화된 이벤트 1개를 반영하고, 브라우저로 보낼 이벤트 목록을 돌려준다.
  apply(ev, now = Date.now()) {
    const out = [];
    const emit = (e) => { out.push(e); };

    if (ev.kind === 'boss') {
      this.bossText = ev.text; this.bossAt = now;
      emit({ kind: 'boss', text: ev.text, ts: now });
      this._log(now, '사장님', 'boss', ev.text);
      return out;
    }

    if (ev.kind === 'despawn') {
      const a = this._find(ev.actor, now, out);
      if (!a) return out;
      this.actors.delete(a.id);
      emit({ kind: 'despawn', actorId: a.id, text: ev.text, ts: now });
      this._log(now, a.roleName, 'despawn', ev.text);
      return out;
    }

    const { a, created } = this._ensure(ev.actor, now, out);
    if (created) {
      emit({ kind: 'spawn', actor: this._pub(a), ts: now });
      this._log(now, a.roleName, 'spawn', '출근했습니다');
    }

    switch (ev.kind) {
      case 'spawn': break; // 위에서 처리됨(이미 있으면 무시)
      case 'tool':
        a.status = 'working'; a.tool = ev.tool; a.text = ev.text; a.attention = false;
        emit({ kind: 'tool', actorId: a.id, tool: ev.tool, text: ev.text, ts: now });
        this._log(now, a.roleName, 'tool', ev.text);
        break;
      case 'toolDone':
        a.status = 'idle'; a.tool = '';
        emit({ kind: 'toolDone', actorId: a.id, ok: ev.ok, text: ev.text || '', ts: now });
        if (!ev.ok) this._log(now, a.roleName, 'fail', ev.text || '실패');
        break;
      case 'idle':
        a.status = 'idle'; a.tool = ''; a.text = ev.text; a.attention = false;
        if (ev.lastMessage && a.isMain) this.lastResult = { text: ev.lastMessage, ts: now, sessionId: a.sessionId };
        emit({ kind: 'idle', actorId: a.id, text: ev.text, ts: now });
        if (!ev.quiet) this._log(now, a.roleName, 'idle', ev.text);
        break;
      case 'notify':
        a.attention = true; a.text = ev.text;
        emit({ kind: 'notify', actorId: a.id, text: ev.text, ts: now });
        this._log(now, a.roleName, 'notify', ev.text);
        break;
      default: break;
    }
    return out;
  }

  sweep(now = Date.now()) {
    const out = [];
    for (const a of [...this.actors.values()]) {
      if (now - a.lastSeen > STALE_MS) {
        this.actors.delete(a.id);
        out.push({ kind: 'despawn', actorId: a.id, text: '퇴근 처리(응답 없음)', ts: now });
        this._log(now, a.roleName, 'despawn', '퇴근 처리(응답 없음)');
      }
    }
    return out;
  }

  _pub(a) {
    return {
      id: a.id, role: a.role, roleName: a.roleName, agentType: a.agentType, isMain: a.isMain,
      sessionId: a.sessionId, status: a.status, text: a.text, tool: a.tool, attention: a.attention, since: a.since,
    };
  }

  _log(ts, who, kind, text) {
    this.recent.push({ ts, who, kind, text });
    if (this.recent.length > 100) this.recent.shift();
  }

  snapshot() {
    return {
      actors: [...this.actors.values()].map((a) => this._pub(a)),
      recent: this.recent.slice(-60),
      bossText: this.bossText,
      bossAt: this.bossAt,
    };
  }
}

module.exports = { OfficeState, STALE_MS };
