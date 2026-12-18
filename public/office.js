import { drawChar, ROLE_STYLE } from './sprites.js';

const W = 384, H = 216;
const canvas = document.getElementById('office');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const rosterEl = document.getElementById('roster');
const logEl = document.getElementById('log');
const connEl = document.getElementById('conn');
const demoBtn = document.getElementById('demo');
const countEl = document.getElementById('count');

// ───────── 배치 ─────────
const CORRIDOR_Y = 108;
const DOOR = { x: 6, y: CORRIDOR_Y };
const DESKS = [];
for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) DESKS.push({ kind: 'desk', dx: 20 + c * 56, dy: r ? 140 : 70, row: r, occ: null });
const SEC = [262, 322].map((dx) => ({ kind: 'sec', dx, dy: 104, row: 0, occ: null }));
const BOSS = { dx: 300, dy: 48, x: 324, y: 52 };

const slotSeat = (s) => ({ x: s.dx + 20, y: s.dy + 4 });
function pathTo(slot) {
  const seat = slotSeat(slot);
  if (slot.kind === 'sec') return [{ x: seat.x, y: CORRIDOR_Y }];
  if (slot.row === 1) return [{ x: seat.x, y: CORRIDOR_Y }, { x: seat.x, y: seat.y }];
  const aisle = slot.dx + 48;
  return [{ x: aisle, y: CORRIDOR_Y }, { x: aisle, y: seat.y }, { x: seat.x, y: seat.y }];
}
function pathFrom(slot) { // 퇴근: 앉은 자리 -> 문
  const seat = slotSeat(slot);
  if (slot.kind === 'sec') return [{ x: DOOR.x, y: DOOR.y }];
  if (slot.row === 1) return [{ x: seat.x, y: CORRIDOR_Y }, { x: DOOR.x, y: DOOR.y }];
  const aisle = slot.dx + 48;
  return [{ x: aisle, y: seat.y }, { x: aisle, y: CORRIDOR_Y }, { x: DOOR.x, y: DOOR.y }];
}

// ───────── 상태 ─────────
const actors = new Map();
const boss = { text: '', until: 0 };
let t = 0;
let demoRunning = false;

function allocSlot(isMain) {
  const pools = isMain ? [SEC, DESKS] : [DESKS, SEC];
  for (const pool of pools) for (const s of pool) if (!s.occ) return s;
  return null;
}

function makeBubble() {
  const el = document.createElement('div');
  el.className = 'bubble'; overlay.appendChild(el); return el;
}

function spawn(info, seated) {
  if (actors.has(info.id)) return actors.get(info.id);
  const slot = allocSlot(info.isMain);
  const a = {
    ...info, slot, x: DOOR.x, y: DOOR.y, path: [], mode: 'entering', dir: 'right',
    walk: 0, typing: 0, bubble: makeBubble(), bubbleUntil: 0, flash: 0, workingSince: 0, leaveAt: 0,
  };
  if (slot) slot.occ = a;
  if (seated && slot) { const s = slotSeat(slot); a.x = s.x; a.y = s.y; a.mode = 'seated'; a.dir = 'down'; }
  else if (slot) a.path = pathTo(slot);
  else { a.mode = 'seated'; a.x = 230; a.y = 100; a.dir = 'down'; } // 자리가 없으면 복도 대기
  actors.set(a.id, a);
  return a;
}

function setBubble(a, text, ms) {
  if (!text) return;
  a.bubble.textContent = text; a.bubbleUntil = performance.now() + ms;
}

function despawn(id, text) {
  const a = actors.get(id); if (!a) return;
  setBubble(a, text || '작업 완료', 1800);
  a.mode = 'finishing'; a.leaveAt = performance.now() + 1500;
}

function applyActorInfo(a, info) {
  a.status = info.status; a.attention = info.attention; a.text = info.text;
}

// ───────── 이벤트 처리 ─────────
function handle(ev) {
  switch (ev.kind) {
    case 'snapshot':
      for (const a of [...actors.values()]) { a.bubble.remove(); if (a.slot) a.slot.occ = null; }
      actors.clear();
      ev.actors.forEach((info) => { const a = spawn(info, true); applyActorInfo(a, info); if (info.status === 'working') setBubble(a, info.text, 4000); });
      logEl.innerHTML = ''; ev.recent.forEach(addLog);
      if (ev.bossText && Date.now() - ev.bossAt < 15000) { boss.text = ev.bossText; boss.until = performance.now() + 4000; }
      demoRunning = !!ev.demo; renderDemoBtn();
      document.body.classList.toggle('details-on', !!ev.details);
      break;
    case 'spawn': {
      const a = spawn(ev.actor, false); applyActorInfo(a, ev.actor);
      setBubble(a, '출근했습니다', 1600);
      break;
    }
    case 'rekey': { const a = actors.get(ev.from); if (a) { actors.delete(ev.from); a.id = ev.to; actors.set(ev.to, a); } break; }
    case 'despawn': despawn(ev.actorId, ev.text); break;
    case 'tool': { const a = actors.get(ev.actorId); if (a) { a.status = 'working'; a.attention = false; a.text = ev.text; setBubble(a, ev.text, 60000); } break; }
    case 'toolDone': { const a = actors.get(ev.actorId); if (a) { a.status = 'idle'; if (!ev.ok) { a.flash = 18; setBubble(a, ev.text || '앗, 실패', 1800); } else a.bubbleUntil = performance.now() + 700; } break; }
    case 'idle': { const a = actors.get(ev.actorId); if (a) { a.status = 'idle'; a.attention = false; setBubble(a, ev.text, 2200); } break; }
    case 'notify': { const a = actors.get(ev.actorId); if (a) { a.attention = true; setBubble(a, ev.text, 8000); } break; }
    case 'boss': boss.text = ev.text; boss.until = performance.now() + 6000; break;
    case 'demo': demoRunning = ev.running; renderDemoBtn(); break;
    default: break;
  }
  if (ev.kind !== 'snapshot') {
    const log = logLine(ev); if (log) addLog(log);
  }
  renderRoster();
}

function logLine(ev) {
  const a = ev.actorId ? actors.get(ev.actorId) : null;
  const who = ev.kind === 'boss' ? '사장님' : (a ? a.roleName : ev.actor ? ev.actor.roleName : null);
  if (!who) return null;
  if (ev.kind === 'tool') return { ts: ev.ts, who, kind: 'tool', text: ev.text };
  if (ev.kind === 'spawn') return { ts: ev.ts, who, kind: 'spawn', text: '출근했습니다' };
  if (ev.kind === 'despawn') return { ts: ev.ts, who, kind: 'despawn', text: ev.text };
  if (ev.kind === 'boss') return { ts: ev.ts, who, kind: 'boss', text: ev.text };
  if (ev.kind === 'notify') return { ts: ev.ts, who, kind: 'notify', text: ev.text };
  if (ev.kind === 'toolDone' && !ev.ok) return { ts: ev.ts, who, kind: 'fail', text: ev.text || '실패' };
  if (ev.kind === 'idle' && ev.text && ev.text !== '지시 확인 중') return { ts: ev.ts, who, kind: 'idle', text: ev.text };
  return null;
}

const ICON = { tool: '🔧', spawn: '🚪', despawn: '✅', boss: '📣', notify: '❗', fail: '⚠️', idle: '💬' };
function addLog(l) {
  const li = document.createElement('li');
  li.className = l.kind;
  const d = new Date(l.ts); const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  li.innerHTML = `<time>${time}</time><span class="ic">${ICON[l.kind] || '•'}</span><b></b><span class="tx"></span>`;
  li.querySelector('b').textContent = l.who;
  li.querySelector('.tx').textContent = l.text;
  logEl.prepend(li);
  while (logEl.children.length > 80) logEl.lastChild.remove();
}

function renderRoster() {
  const list = [...actors.values()].filter((a) => a.mode !== 'finishing' && a.mode !== 'leaving');
  countEl.textContent = String(list.length);
  rosterEl.innerHTML = '';
  if (!list.length) { rosterEl.innerHTML = '<li class="empty">아직 출근한 직원이 없어요.<br>Claude Code 를 실행하거나 ‘데모 재생’을 눌러보세요.</li>'; return; }
  for (const a of list) {
    const li = document.createElement('li');
    const st = a.attention ? 'attn' : a.status === 'working' ? 'work' : 'idle';
    li.className = st;
    li.innerHTML = '<i class="dot"></i><b></b><span class="tx"></span>';
    li.querySelector('.dot').style.background = (ROLE_STYLE[a.role] || ROLE_STYLE.temp).color;
    li.querySelector('b').textContent = a.agentType && !a.isMain ? `${a.roleName} · ${a.agentType}` : a.roleName;
    li.querySelector('.tx').textContent = a.attention ? '사장님 확인 필요' : a.status === 'working' ? (a.text || '작업 중') : '대기 중';
    rosterEl.appendChild(li);
  }
}

function renderDemoBtn() {
  demoBtn.textContent = demoRunning ? '데모 중지' : '데모 재생';
  demoBtn.classList.toggle('on', demoRunning);
}
demoBtn.addEventListener('click', () => fetch('/demo', { method: demoRunning ? 'DELETE' : 'POST' }));

// ───────── 렌더 ─────────
const C = {
  floorA: '#d9cdb4', floorB: '#d1c4a9', wall: '#8a93a8', wallTop: '#6f7890', trim: '#5d6580',
  carpet: '#8fa6c9', carpet2: '#869dc0', wood: '#b98a55', woodD: '#8f6840', desk: '#c9a06b',
};
function rect(x, y, w, h, col) { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); }

function drawBackground() {
  for (let y = 0; y < H; y += 8) for (let x = 0; x < W; x += 8) rect(x, y, 8, 8, ((x + y) / 8) % 2 ? C.floorA : C.floorB);
  // 위쪽 벽
  rect(0, 0, W, 30, C.wall); rect(0, 24, W, 6, C.wallTop); rect(0, 30, W, 2, C.trim);
  for (let i = 0; i < 6; i++) { const wx = 24 + i * 40; rect(wx, 6, 24, 16, '#bfe3f7'); rect(wx, 6, 24, 1, '#fff'); rect(wx + 11, 6, 2, 16, C.trim); rect(wx, 13, 24, 1, C.trim); }
  // 시계
  rect(262, 6, 14, 14, '#f4f1e8'); rect(262, 6, 14, 1, C.trim); rect(262, 19, 14, 1, C.trim);
  const d = new Date(); const m = d.getMinutes(), h = d.getHours() % 12;
  ctx.fillStyle = '#222';
  const hand = (len, ang) => ctx.fillRect(Math.round(269 + Math.sin(ang) * len), Math.round(13 - Math.cos(ang) * len), 1, 1);
  for (let i = 0; i <= 5; i++) { hand(i, (m / 60) * Math.PI * 2); }
  for (let i = 0; i <= 3; i++) { hand(i, ((h + m / 60) / 12) * Math.PI * 2); }
  // 문(왼쪽 벽)
  rect(0, 90, 7, 26, '#6b4a2e'); rect(0, 90, 7, 2, '#4c321e'); rect(5, 102, 1, 2, '#f2d27a');
  ctx.globalAlpha = 0.9; rect(0, 116, 24, 3, 'rgba(0,0,0,0.08)'); ctx.globalAlpha = 1;

  // 사장실(카펫 + 반벽)
  rect(246, 34, 138, 56, C.carpet);
  for (let y = 34; y < 90; y += 4) rect(246, y, 138, 1, C.carpet2);
  rect(244, 34, 2, 58, C.trim); rect(244, 90, 42, 2, C.trim); rect(330, 90, 54, 2, C.trim); // 출입구 틈
  // 사장 책상
  deskShape(BOSS.dx, BOSS.dy, 48, true);
  // 비서실 팻말
  rect(250, 96, 130, 1, 'rgba(0,0,0,0.07)');

  // 회의실(2단계) — 흐리게
  rect(246, 134, 138, 76, '#a7b1a0'); rect(244, 132, 2, 80, C.trim); rect(244, 132, 140, 2, C.trim);
  rect(284, 160, 64, 28, C.woodD); rect(286, 162, 60, 24, C.wood);
  for (let i = 0; i < 3; i++) { rect(292 + i * 20, 152, 10, 6, '#6a7589'); rect(292 + i * 20, 190, 10, 6, '#6a7589'); }
  rect(246, 134, 138, 76, 'rgba(40,46,60,0.38)');
  // 화분
  plant(232, 36); plant(236, 190); plant(376, 100);
}

function plant(x, y) {
  rect(x, y + 8, 8, 7, '#a0643a'); rect(x + 1, y + 7, 6, 2, '#7a4a28');
  rect(x + 1, y + 1, 6, 7, '#3f9a52'); rect(x + 3, y - 2, 2, 5, '#4fb264'); rect(x - 1, y + 3, 3, 3, '#2f7e42'); rect(x + 6, y + 3, 3, 3, '#2f7e42');
}

function deskShape(dx, dy, w, bossDesk) {
  rect(dx, dy + 14, w, 6, C.woodD);
  rect(dx, dy, w, 14, bossDesk ? '#a37446' : C.desk);
  rect(dx, dy, w, 1, 'rgba(255,255,255,.28)');
  rect(dx + 2, dy + 20, 3, 3, '#6a4a2c'); rect(dx + w - 5, dy + 20, 3, 3, '#6a4a2c');
}

function monitor(slot, working, role, attention) {
  const mx = slot.dx + 13, my = slot.dy + 1;
  rect(mx, my, 14, 10, '#222833'); rect(mx + 5, my + 10, 4, 2, '#222833');
  if (!slot.occ) { rect(mx + 1, my + 1, 12, 8, '#39404f'); return; }
  const col = (ROLE_STYLE[role] || ROLE_STYLE.temp).color;
  if (working) {
    rect(mx + 1, my + 1, 12, 8, '#101521');
    for (let i = 0; i < 4; i++) {
      const w = 3 + ((Math.floor(t * 6) + i * 5) % 8);
      rect(mx + 2, my + 2 + i * 2, Math.min(w, 10), 1, col);
    }
  } else rect(mx + 1, my + 1, 12, 8, attention ? '#5a2a2a' : '#2c3a52');
}

function drawables() {
  const list = [];
  for (const s of [...DESKS, ...SEC]) {
    list.push({ y: s.dy + 14, draw: () => { deskShape(s.dx, s.dy, 40, false); const a = s.occ; monitor(s, a && a.status === 'working' && a.mode === 'seated', a && a.role, a && a.attention); } });
  }
  list.push({ y: BOSS.dy + 14, draw: () => { deskShape(BOSS.dx, BOSS.dy, 48, true); rect(BOSS.dx + 4, BOSS.dy + 2, 10, 6, '#f4f1e8'); rect(BOSS.dx + 33, BOSS.dy + 1, 10, 7, '#222833'); } });
  list.push({ y: BOSS.y, draw: () => drawChar(ctx, BOSS.x, BOSS.y, { role: 'boss', dir: 'down', sitting: true }) });
  for (const a of actors.values()) {
    const sitting = a.mode === 'seated' && a.slot;
    list.push({ y: sitting ? a.slot.dy + 3 : a.y, draw: () => {
      const working = a.status === 'working' && a.mode === 'seated';
      drawChar(ctx, a.x, a.y, { role: a.role, dir: a.dir, walk: a.mode === 'seated' ? 0 : a.walk, sitting, typing: working ? a.typing : 0 });
      if (a.flash > 0 && Math.floor(a.flash / 3) % 2) { ctx.globalAlpha = 0.45; rect(a.x - 7, a.y - 22, 14, 22, '#ff3b30'); ctx.globalAlpha = 1; }
    } });
  }
  return list.sort((p, q) => p.y - q.y);
}

// ───────── 업데이트 ─────────
const SPEED = 62; // 논리 px / 초
function update(dt) {
  t += dt;
  const now = performance.now();
  for (const a of [...actors.values()]) {
    a.typing += dt * 9;
    if (a.flash > 0) a.flash -= dt * 30;
    if (a.mode === 'entering' || a.mode === 'leaving') {
      const target = a.path[0];
      if (!target) { onArrive(a); continue; }
      const dx = target.x - a.x, dy = target.y - a.y, d = Math.hypot(dx, dy);
      const step = SPEED * dt;
      if (d <= step) { a.x = target.x; a.y = target.y; a.path.shift(); if (!a.path.length) onArrive(a); }
      else { a.x += (dx / d) * step; a.y += (dy / d) * step; a.walk += dt * 8; }
      if (Math.abs(dx) > Math.abs(dy)) a.dir = dx > 0 ? 'right' : 'left'; else a.dir = dy > 0 ? 'down' : 'up';
    } else if (a.mode === 'finishing' && now >= a.leaveAt) {
      a.mode = 'leaving'; a.path = a.slot ? pathFrom(a.slot) : [{ x: DOOR.x, y: DOOR.y }];
      if (a.slot) { a.slot.occ = null; a.slot = null; } // 일어서는 순간 자리 비움
    }
    // 말풍선 위치/표시
    const show = a.bubbleUntil > now || (a.status === 'working' && a.mode === 'seated') || a.attention;
    a.bubble.classList.toggle('show', !!show && a.mode !== 'leaving');
    a.bubble.classList.toggle('attn', !!a.attention);
    a.bubble.style.left = `${(a.x / W) * 100}%`;
    a.bubble.style.top = `${((a.y - 24) / H) * 100}%`;
  }
}

function onArrive(a) {
  if (a.mode === 'entering') { a.mode = 'seated'; a.dir = 'down'; a.walk = 0; }
  else if (a.mode === 'leaving') { a.bubble.remove(); actors.delete(a.id); renderRoster(); }
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt);
  ctx.clearRect(0, 0, W, H);
  drawBackground();
  for (const d of drawables()) d.draw();
  // 사장님 말풍선
  const bEl = bossBubble;
  const showBoss = boss.until > now && boss.text;
  bEl.classList.toggle('show', !!showBoss);
  if (showBoss) bEl.textContent = `📣 ${boss.text}`;
  requestAnimationFrame(frame);
}

// 오버레이 라벨(책상 이름표, 구역 이름)
const bossBubble = document.createElement('div');
bossBubble.className = 'bubble boss';
bossBubble.style.left = `${(BOSS.x / W) * 100}%`;
bossBubble.style.top = `${((BOSS.y - 24) / H) * 100}%`;
overlay.appendChild(bossBubble);

function label(text, x, y, cls) {
  const el = document.createElement('div');
  el.className = `tag ${cls || ''}`; el.textContent = text;
  el.style.left = `${(x / W) * 100}%`; el.style.top = `${(y / H) * 100}%`;
  overlay.appendChild(el); return el;
}
label('사장실', 268, 37, 'room'); label('사장님', 324, 74, 'plate');
label('비서실', 312, 97, 'room');
label('회의실 · 2단계 오픈 예정', 315, 140, 'room soon');
const deskTags = [...DESKS, ...SEC].map((s) => ({ s, el: label('', s.dx + 20, s.dy + 24, 'plate') }));
setInterval(() => {
  for (const { s, el } of deskTags) {
    const a = s.occ;
    el.textContent = a ? a.roleName : '';
    el.style.display = a ? 'block' : 'none';
  }
}, 250);

function fit() {
  const w = canvas.getBoundingClientRect().width;
  overlay.style.setProperty('--s', String(Math.max(1, w / W)));
}
new ResizeObserver(fit).observe(canvas); fit();

// ───────── 연결 ─────────
function connect() {
  const es = new EventSource('/stream');
  es.onopen = () => { connEl.textContent = '연결됨'; connEl.className = 'ok'; };
  es.onerror = () => { connEl.textContent = '서버 연결 끊김 · 재연결 중…'; connEl.className = 'bad'; };
  es.onmessage = (m) => { try { handle(JSON.parse(m.data)); } catch (e) { console.error(e); } };
}
renderRoster();
connect();
requestAnimationFrame(frame);
