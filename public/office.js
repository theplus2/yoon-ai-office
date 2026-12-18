import { drawChar, ROLE_STYLE } from './sprites.js';
import { W, H, CORRIDOR_Y, DOOR, DESKS, SEC, BOSS, MEET, WINS, CLOCK, COFFEE, slotSeat } from './layout.js';
import { Lights, Particles, timeOfDay, MODES_TOD, rng, hex, disc } from './gfx.js';
import { bakeScene, deskSprite, bossDeskSprite, tableSprite, drawSky } from './scene.js';
import { MeetingUI } from './meeting-ui.js';

const canvas = document.getElementById('office');
const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
const overlay = document.getElementById('overlay');
const rosterEl = document.getElementById('roster');
const logEl = document.getElementById('log');
const connEl = document.getElementById('conn');
const demoBtn = document.getElementById('demo');
const todBtn = document.getElementById('tod');
const countEl = document.getElementById('count');

// ───────── 미리 만들어 두는 그림 ─────────
const baked = bakeScene();
const deskSprites = Array.from({ length: 10 }, (_, i) => deskSprite(i));
const bossDesk = bossDeskSprite();
const tableImg = tableSprite();
const lights = new Lights(W, H);
const parts = new Particles();
const API = { token: '' };

// ───────── 시간대 ─────────
const TOD_KEYS = ['auto', 'day', 'dusk', 'night'];
const TOD_LABEL = { auto: '🕒 자동', day: '☀️ 낮', dusk: '🌇 저녁', night: '🌙 밤' };
let todMode = new URLSearchParams(location.search).get('tod') || localStorage.getItem('office.tod') || 'auto';
if (!TOD_KEYS.includes(todMode)) todMode = 'auto';
const renderTodBtn = () => { todBtn.textContent = TOD_LABEL[todMode]; };
todBtn.addEventListener('click', () => { todMode = TOD_KEYS[(TOD_KEYS.indexOf(todMode) + 1) % TOD_KEYS.length]; localStorage.setItem('office.tod', todMode); renderTodBtn(); });
renderTodBtn();
const currentHour = () => (todMode === 'auto' ? new Date().getHours() + new Date().getMinutes() / 60 : MODES_TOD[todMode]);

// ───────── 길 찾기(손으로 정한 경로) ─────────
function pathTo(slot) {
  const seat = slotSeat(slot);
  if (slot.kind === 'sec') return [{ x: seat.x, y: CORRIDOR_Y }];
  if (slot.row === 1) return [{ x: seat.x, y: CORRIDOR_Y }, { x: seat.x, y: seat.y }];
  const aisle = slot.dx + 48;
  return [{ x: aisle, y: CORRIDOR_Y }, { x: aisle, y: seat.y }, { x: seat.x, y: seat.y }];
}
function pathFrom(slot) {
  const seat = slotSeat(slot);
  if (slot.kind === 'sec') return [{ x: DOOR.x, y: DOOR.y }];
  if (slot.row === 1) return [{ x: seat.x, y: CORRIDOR_Y }, { x: DOOR.x, y: DOOR.y }];
  const aisle = slot.dx + 48;
  return [{ x: aisle, y: seat.y }, { x: aisle, y: CORRIDOR_Y }, { x: DOOR.x, y: DOOR.y }];
}
const guestIn = (id) => { const s = MEET.seats[id]; return [{ x: 238, y: CORRIDOR_Y }, { x: 238, y: 162 }, { x: 252, y: 162 }, { x: 252, y: 146 }, { x: s.x, y: 146 }, { x: s.x, y: s.y }]; };
const guestOut = (id) => { const s = MEET.seats[id]; return [{ x: s.x, y: 146 }, { x: 252, y: 146 }, { x: 252, y: 162 }, { x: 238, y: 162 }, { x: 238, y: CORRIDOR_Y }, { x: DOOR.x, y: DOOR.y }]; };
const BOSS_HOME = { x: BOSS.x, y: BOSS.y };
const bossToMeeting = [{ x: 296, y: 52 }, { x: 296, y: 96 }, { x: 314, y: 96 }, { x: 314, y: 146 }, { x: 358, y: 146 }, { x: MEET.boss.x, y: MEET.boss.y }];
const bossToHome = [{ x: 358, y: 146 }, { x: 314, y: 146 }, { x: 314, y: 96 }, { x: 296, y: 96 }, { x: 296, y: 52 }, { x: BOSS_HOME.x, y: BOSS_HOME.y }];

// ───────── 상태 ─────────
const actors = new Map();
const guests = new Map();
const boss = { x: BOSS_HOME.x, y: BOSS_HOME.y, path: [], mode: 'home', dir: 'down', walk: 0, text: '', until: 0, el: null };
const meet = { active: false, mode: '', name: '', progress: '', frac: 0, absent: {}, endedAt: 0 };
let t = 0; let demoRunning = false; let tod = timeOfDay(currentHour());

function allocSlot(isMain) { for (const pool of isMain ? [SEC, DESKS] : [DESKS, SEC]) for (const s of pool) if (!s.occ) return s; return null; }
function makeBubble(cls = '') { const el = document.createElement('div'); el.className = `bubble ${cls}`; overlay.appendChild(el); return el; }

function spawn(info, seated) {
  if (actors.has(info.id)) return actors.get(info.id);
  const slot = allocSlot(info.isMain);
  const a = { ...info, slot, x: DOOR.x, y: DOOR.y, path: [], mode: 'entering', dir: 'right', walk: 0, typing: 0, bubble: makeBubble(), bubbleUntil: 0, flash: 0, leaveAt: 0, blinkAt: 2 + Math.random() * 4 };
  if (slot) slot.occ = a;
  if (seated && slot) { const s = slotSeat(slot); a.x = s.x; a.y = s.y; a.mode = 'seated'; a.dir = 'down'; }
  else if (slot) a.path = pathTo(slot);
  else { a.mode = 'seated'; a.x = 230; a.y = 100; a.dir = 'down'; }
  actors.set(a.id, a); return a;
}
function setBubble(a, text, ms) { if (!text) return; a.bubble.textContent = text; a.bubbleUntil = performance.now() + ms; }
function despawn(id, text) {
  const a = actors.get(id); if (!a) return;
  setBubble(a, text || '작업 완료', 1800); a.mode = 'finishing'; a.leaveAt = performance.now() + 1500;
  confetti(a.x, a.y - 10, ROLE_STYLE[a.role] ? ROLE_STYLE[a.role].color : '#fff');
}
function confetti(x, y, col) { for (let i = 0; i < 16; i++) parts.add({ x, y, vx: (Math.random() - 0.5) * 60, vy: -30 - Math.random() * 40, g: 120, col: [col, '#fff', '#ffd75e', '#ff9bb5'][i % 4], size: 2, ttl: 0.9 + Math.random() * 0.4 }); }

// ───────── 회의 장면 ─────────
function spawnGuest(id, delayMs) {
  if (guests.has(id)) return;
  const el = makeBubble(`guest g-${id}`);
  guests.set(id, { id, role: id, x: DOOR.x, y: DOOR.y, path: [], mode: 'waiting', enterAt: performance.now() + delayMs, dir: 'right', walk: 0, bubble: el, bubbleUntil: 0, thinking: false, talkUntil: 0, blinkAt: 3, trail: [], name: ({ claude: 'Claude', codex: 'Codex', agy: 'Antigravity' })[id] });
}
function seatGuestNow(g) { const s = MEET.seats[g.id]; g.x = s.x; g.y = s.y; g.mode = 'seated'; g.dir = 'down'; g.trail = guestIn(g.id); }
function bossWalk(path, mode) { boss.path = path.map((p) => ({ ...p })); boss.mode = mode; boss.trail = mode === 'going' ? [] : null; }
const backAlong = (trail, end) => [...trail].reverse().concat([end]);
function startMeetingScene(ev, instant) {
  meet.active = true; meet.mode = ev.mode; meet.name = ev.modeName; meet.progress = ''; meet.frac = 0; meet.absent = {};
  document.body.classList.add('in-meeting');
  if (instant) { boss.x = MEET.boss.x; boss.y = MEET.boss.y; boss.mode = 'meeting'; boss.dir = 'left'; boss.path = []; boss.trail = bossToMeeting.map((p) => ({ ...p })); }
  else bossWalk(bossToMeeting, 'going');
  ev.attendees.forEach((id, i) => { spawnGuest(id, 1500 + i * 1100); if (instant) seatGuestNow(guests.get(id)); });
}
function endMeetingScene(text) {
  meet.active = false; meet.endedAt = performance.now(); document.body.classList.remove('in-meeting');
  let i = 0; const now = performance.now();
  for (const g of guests.values()) {
    if (g.mode === 'waiting') { g.bubble.remove(); guests.delete(g.id); continue; }
    if (g.mode === 'seated') setGuestBubble(g, text, 1800);
    g.thinking = false; g.mode = 'finishing'; g.leaveAt = now + (g.walk && g.path.length ? 0 : 1800) + i * 450; i++; // 걸어오는 중이면 바로 돌아선다
  }
  boss.leaveAt = now + 2600 + i * 450;
  if (boss.mode === 'meeting' || boss.mode === 'going') boss.mode = 'finishing';
}
const setGuestBubble = (g, text, ms) => { g.bubble.textContent = text; g.bubbleUntil = performance.now() + ms; };

function handleMeeting(ev) {
  MeetingUI.event(ev);
  const g = ev.who ? guests.get(ev.who) : null;
  switch (ev.phase) {
    case 'start': startMeetingScene(ev, false); break;
    case 'absent': {
      meet.absent[ev.who] = ev.why;
      if (g) { g.bubble.remove(); guests.delete(ev.who); }
      break;
    }
    case 'turn': if (g) { g.thinking = true; setGuestBubble(g, `💭 ${ev.label}…`, 120000); } break;
    case 'say': if (g) { g.thinking = false; g.talkUntil = performance.now() + 2500; setGuestBubble(g, ev.snippet, 7000); } break;
    case 'fail': if (g) { g.thinking = false; setGuestBubble(g, '앗, 응답 실패', 3000); } break;
    case 'progress': { meet.progress = ev.text; const m = String(ev.text).match(/(\d+)\s*\/\s*(\d+)/); if (m) meet.frac = Math.min(1, Number(m[1]) / Number(m[2])); break; }
    case 'end': endMeetingScene(ev.status === 'done' ? '회의 끝!' : ev.status === 'cancelled' ? '중단됐어요' : '문제가 생겼어요'); meet.frac = ev.status === 'done' ? 1 : meet.frac; break;
    default: break;
  }
}

// ───────── 이벤트 처리 ─────────
function handle(ev) {
  switch (ev.kind) {
    case 'snapshot':
      for (const a of [...actors.values()]) { a.bubble.remove(); if (a.slot) a.slot.occ = null; }
      actors.clear();
      for (const g of guests.values()) g.bubble.remove(); guests.clear();
      API.token = ev.token || '';
      ev.actors.forEach((info) => { const a = spawn(info, true); a.status = info.status; a.attention = info.attention; a.text = info.text; if (info.status === 'working') setBubble(a, info.text, 4000); });
      logEl.innerHTML = ''; ev.recent.forEach(addLog);
      if (ev.bossText && Date.now() - ev.bossAt < 15000) { boss.text = ev.bossText; boss.until = performance.now() + 4000; }
      demoRunning = !!ev.demo; renderDemoBtn();
      document.body.classList.toggle('details-on', !!ev.details);
      MeetingUI.snapshot(ev);
      if (ev.meeting && ev.meeting.status === 'running') { startMeetingScene({ mode: ev.meeting.mode, modeName: ev.meeting.modeName, attendees: ev.meeting.attendees.filter((id) => !ev.meeting.absent[id]) }, true); }
      break;
    case 'spawn': { const a = spawn(ev.actor, false); a.status = ev.actor.status; setBubble(a, '출근했습니다', 1600); break; }
    case 'rekey': { const a = actors.get(ev.from); if (a) { actors.delete(ev.from); a.id = ev.to; actors.set(ev.to, a); } break; }
    case 'despawn': despawn(ev.actorId, ev.text); break;
    case 'tool': { const a = actors.get(ev.actorId); if (a) { a.status = 'working'; a.attention = false; a.text = ev.text; setBubble(a, ev.text, 60000); sparks(a); } break; }
    case 'toolDone': { const a = actors.get(ev.actorId); if (a) { a.status = 'idle'; if (!ev.ok) { a.flash = 18; setBubble(a, ev.text || '앗, 실패', 1800); } else a.bubbleUntil = performance.now() + 700; } break; }
    case 'idle': { const a = actors.get(ev.actorId); if (a) { a.status = 'idle'; a.attention = false; setBubble(a, ev.text, 2200); } break; }
    case 'notify': { const a = actors.get(ev.actorId); if (a) { a.attention = true; setBubble(a, ev.text, 8000); } break; }
    case 'boss': boss.text = ev.text; boss.until = performance.now() + 6000; break;
    case 'demo': demoRunning = ev.running; renderDemoBtn(); break;
    case 'meeting': handleMeeting(ev); break;
    default: break;
  }
  if (ev.kind !== 'snapshot') { const l = logLine(ev); if (l) addLog(l); }
  renderRoster();
}
function sparks(a) {
  if (!a.slot || a.mode !== 'seated') return; const col = ROLE_STYLE[a.role] ? ROLE_STYLE[a.role].color : '#fff';
  for (let i = 0; i < 4; i++) parts.add({ x: a.slot.dx + 16 + Math.random() * 8, y: a.slot.dy + 1, vx: (Math.random() - 0.5) * 16, vy: -14 - Math.random() * 16, col, size: 1, ttl: 0.7 });
}

const GUEST_NAME = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity' };
function logLine(ev) {
  if (ev.kind === 'meeting') {
    const who = ev.who ? GUEST_NAME[ev.who] || ev.who : '회의실';
    if (ev.phase === 'start') return { ts: ev.ts, who: '사장님', kind: 'boss', text: `${ev.modeName} 소집` };
    if (ev.phase === 'say') return { ts: ev.ts, who, kind: 'idle', text: `${ev.label}: ${ev.snippet}` };
    if (ev.phase === 'absent') return { ts: ev.ts, who, kind: 'fail', text: `결근 — ${ev.why}` };
    if (ev.phase === 'progress') return { ts: ev.ts, who: '사회자', kind: 'idle', text: ev.text };
    if (ev.phase === 'end') return { ts: ev.ts, who: '회의실', kind: ev.status === 'done' ? 'despawn' : 'fail', text: `회의 ${ev.status === 'done' ? '종료' : ev.status === 'cancelled' ? '중단' : '오류'} (${ev.calls}회 호출, ${ev.sec}초)` };
    return null;
  }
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
  const li = document.createElement('li'); li.className = l.kind;
  const d = new Date(l.ts); const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  li.innerHTML = `<time>${time}</time><span class="ic">${ICON[l.kind] || '•'}</span><b></b><span class="tx"></span>`;
  li.querySelector('b').textContent = l.who; li.querySelector('.tx').textContent = l.text;
  logEl.prepend(li); while (logEl.children.length > 80) logEl.lastChild.remove();
}
function renderRoster() {
  const list = [...actors.values()].filter((a) => a.mode !== 'finishing' && a.mode !== 'leaving');
  countEl.textContent = String(list.length); rosterEl.innerHTML = '';
  if (!list.length) { rosterEl.innerHTML = '<li class="empty">아직 출근한 직원이 없어요.<br>Claude Code 를 실행하거나 ‘데모 재생’을 눌러보세요.</li>'; return; }
  for (const a of list) {
    const li = document.createElement('li'); li.className = a.attention ? 'attn' : a.status === 'working' ? 'work' : 'idle';
    li.innerHTML = '<i class="dot"></i><b></b><span class="tx"></span>';
    li.querySelector('.dot').style.background = (ROLE_STYLE[a.role] || ROLE_STYLE.temp).color;
    li.querySelector('b').textContent = a.agentType && !a.isMain ? `${a.roleName} · ${a.agentType}` : a.roleName;
    li.querySelector('.tx').textContent = a.attention ? '사장님 확인 필요' : a.status === 'working' ? (a.text || '작업 중') : '대기 중';
    rosterEl.appendChild(li);
  }
}
function renderDemoBtn() { demoBtn.textContent = demoRunning ? '데모 중지' : '데모 재생'; demoBtn.classList.toggle('on', demoRunning); }
demoBtn.addEventListener('click', () => fetch('/demo', { method: demoRunning ? 'DELETE' : 'POST' }));

// ───────── 업데이트 ─────────
const SPEED = 62;
function walk(o, dt) { // 경로를 따라 이동. 도착하면 true
  const target = o.path[0]; if (!target) return true;
  const dx = target.x - o.x, dy = target.y - o.y, d = Math.hypot(dx, dy), step = SPEED * dt;
  if (d <= step) { o.x = target.x; o.y = target.y; o.path.shift(); if (o.trail) o.trail.push({ x: target.x, y: target.y }); return !o.path.length; }
  o.x += (dx / d) * step; o.y += (dy / d) * step; o.walk += dt * 8;
  o.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'); return false;
}
function place(el, x, y) { el.style.left = `${(x / W) * 100}%`; el.style.top = `${(y / H) * 100}%`; }

function update(dt) {
  t += dt; const now = performance.now(); tod = timeOfDay(currentHour());
  for (const a of [...actors.values()]) {
    a.typing += dt * 9; if (a.flash > 0) a.flash -= dt * 30;
    a.blinkAt -= dt; if (a.blinkAt < -0.12) a.blinkAt = 2 + Math.random() * 4;
    if (a.mode === 'entering' || a.mode === 'leaving') {
      if (walk(a, dt)) { if (a.mode === 'entering') { a.mode = 'seated'; a.dir = 'down'; a.walk = 0; } else { a.bubble.remove(); actors.delete(a.id); renderRoster(); continue; } }
    } else if (a.mode === 'finishing' && now >= a.leaveAt) {
      a.mode = 'leaving'; a.path = a.slot ? pathFrom(a.slot) : [{ x: DOOR.x, y: DOOR.y }]; if (a.slot) { a.slot.occ = null; a.slot = null; }
    }
    const show = a.bubbleUntil > now || (a.status === 'working' && a.mode === 'seated') || a.attention;
    a.bubble.classList.toggle('show', !!show && a.mode !== 'leaving'); a.bubble.classList.toggle('attn', !!a.attention); place(a.bubble, a.x, a.y - 24);
  }
  // 손님
  for (const g of [...guests.values()]) {
    g.blinkAt -= dt; if (g.blinkAt < -0.12) g.blinkAt = 2 + Math.random() * 4;
    if (g.mode === 'waiting' && now >= g.enterAt) { g.mode = 'entering'; g.trail = []; g.path = guestIn(g.id); }
    else if (g.mode === 'entering' || g.mode === 'leaving') {
      if (walk(g, dt)) { if (g.mode === 'entering') { g.mode = 'seated'; g.dir = 'down'; g.walk = 0; } else { g.bubble.remove(); guests.delete(g.id); continue; } }
    } else if (g.mode === 'finishing' && now >= g.leaveAt) { g.mode = 'leaving'; g.path = backAlong(g.trail.length ? g.trail : guestIn(g.id), { x: DOOR.x, y: DOOR.y }); g.thinking = false; }
    const show = g.bubbleUntil > now && g.mode !== 'leaving' && g.mode !== 'waiting';
    g.bubble.classList.toggle('show', show); place(g.bubble, g.x + (g.id === 'claude' ? -6 : g.id === 'agy' ? 6 : 0), g.y - (g.id === 'codex' ? 36 : 25));
  }
  // 사장님
  if (boss.mode === 'going' || boss.mode === 'returning') { if (walk(boss, dt)) { boss.mode = boss.mode === 'going' ? 'meeting' : 'home'; boss.dir = boss.mode === 'meeting' ? 'left' : 'down'; boss.walk = 0; } }
  else if (boss.mode === 'finishing' && now >= boss.leaveAt) { const back = boss.trail && boss.trail.length ? backAlong(boss.trail, { x: BOSS_HOME.x, y: BOSS_HOME.y }) : bossToHome; bossWalk(back, 'returning'); }
  if (!boss.el) { boss.el = makeBubble('boss'); }
  const showBoss = boss.until > now && boss.text; boss.el.classList.toggle('show', !!showBoss); if (showBoss) boss.el.textContent = `📣 ${boss.text}`; place(boss.el, boss.x, boss.y - 24);
  // 입자: 커피 김, 먼지
  if (Math.random() < dt * 5) parts.add({ x: COFFEE.x + 8 + Math.random() * 2, y: COFFEE.y - 5, vx: (Math.random() - 0.5) * 4, vy: -8 - Math.random() * 5, col: '#fff', size: 1, ttl: 1.4, fade: 0.55 });
  if (tod.sun > 0.2 && Math.random() < dt * 4) { const w = WINS[Math.floor(Math.random() * 5)]; parts.add({ x: w.x + 6 + Math.random() * 20, y: 40 + Math.random() * 45, vx: 2 + Math.random() * 2, vy: 1 + Math.random() * 2, col: '#fff4c8', size: 1, ttl: 3.5, fade: 0.8 }); }
  for (const a of actors.values()) if (a.status === 'working' && a.mode === 'seated' && a.slot && Math.random() < dt * 1.4) sparks(a);
  parts.update(dt);
}

// ───────── 그리기 ─────────
function drawClock() {
  const { x, y } = CLOCK; ctx.fillStyle = '#5d6784'; ctx.fillRect(x - 1, y - 1, 16, 16); ctx.fillStyle = '#f4f1e8'; ctx.fillRect(x, y, 14, 14); ctx.fillStyle = '#cfcab8'; ctx.fillRect(x, y + 13, 14, 1);
  const d = new Date(); const m = d.getMinutes(), h = d.getHours() % 12; const cx = x + 7, cy = y + 7;
  ctx.fillStyle = '#9a947f'; for (const [dx, dy] of [[0, -6], [6, 0], [0, 6], [-6, 0]]) ctx.fillRect(cx + dx, cy + dy, 1, 1);
  ctx.fillStyle = '#222'; const hand = (len, ang) => { for (let i = 0; i <= len; i++) ctx.fillRect(Math.round(cx + Math.sin(ang) * i), Math.round(cy - Math.cos(ang) * i), 1, 1); };
  hand(5, (m / 60) * Math.PI * 2); hand(3, ((h + m / 60) / 12) * Math.PI * 2); ctx.fillStyle = '#c0392b'; ctx.fillRect(cx, cy, 1, 1);
}

function monitorOf(slot, a) {
  const mx = slot.dx + 13, my = slot.dy + 1;
  ctx.fillStyle = '#222833'; ctx.fillRect(mx, my, 14, 10); ctx.fillStyle = '#3a4152'; ctx.fillRect(mx, my, 14, 1); ctx.fillStyle = '#222833'; ctx.fillRect(mx + 5, my + 10, 4, 2); ctx.fillStyle = '#3a4152'; ctx.fillRect(mx + 3, my + 12, 8, 1);
  if (!a) { ctx.fillStyle = '#1c2230'; ctx.fillRect(mx + 1, my + 1, 12, 8); ctx.fillStyle = '#2b3345'; ctx.fillRect(mx + 2, my + 2, 4, 1); return; }
  const col = (ROLE_STYLE[a.role] || ROLE_STYLE.temp).color;
  if (a.status === 'working' && a.mode === 'seated') {
    ctx.fillStyle = '#0d111c'; ctx.fillRect(mx + 1, my + 1, 12, 8);
    for (let i = 0; i < 4; i++) { const w = 3 + ((Math.floor(t * 6) + i * 5) % 8); ctx.fillStyle = col; ctx.fillRect(mx + 2, my + 2 + i * 2, Math.min(w, 10), 1); }
    ctx.fillStyle = '#fff'; ctx.fillRect(mx + 2 + (Math.floor(t * 4) % 9), my + 2, 1, 1);
  } else { ctx.fillStyle = a.attention ? '#6a2a2a' : '#2c3a52'; ctx.fillRect(mx + 1, my + 1, 12, 8); ctx.fillStyle = a.attention ? '#ff8a80' : '#4c6a98'; ctx.fillRect(mx + 2, my + 2, 5, 1); }
}

function drawables() {
  const list = [];
  for (const s of [...DESKS, ...SEC]) list.push({ y: s.dy + 14, draw: () => { ctx.drawImage(deskSprites[s.v % 10], s.dx - 2, s.dy); }, emi: () => monitorOf(s, s.occ) });
  list.push({ y: BOSS.dy + 16, draw: () => ctx.drawImage(bossDesk, BOSS.dx - 2, BOSS.dy) });
  list.push({ y: MEET.table.y + 22, draw: () => ctx.drawImage(tableImg, MEET.table.x - 3, MEET.table.y) });
  const sitting = boss.mode === 'home' || boss.mode === 'meeting' || (boss.mode === 'finishing');
  list.push({ y: boss.mode === 'home' ? BOSS.y : boss.mode === 'meeting' || boss.mode === 'finishing' ? MEET.boss.y : boss.y, draw: () => drawChar(ctx, boss.x, boss.y, { role: 'boss', id: 'boss', dir: boss.dir, walk: sitting ? 0 : boss.walk, sitting, t, blink: false }) });
  for (const a of actors.values()) {
    const sit = a.mode === 'seated' && a.slot; const working = a.status === 'working' && a.mode === 'seated';
    list.push({ y: sit ? a.slot.dy + 3 : a.y, draw: () => {
      drawChar(ctx, a.x, a.y, { role: a.role, id: a.id, dir: a.dir, walk: a.mode === 'seated' ? 0 : a.walk, sitting: sit, typing: working ? a.typing : 0, t, blink: a.blinkAt < 0 });
      if (a.flash > 0 && Math.floor(a.flash / 3) % 2) { ctx.globalAlpha = 0.45; ctx.fillStyle = '#ff3b30'; ctx.fillRect(a.x - 7, a.y - 22, 14, 22); ctx.globalAlpha = 1; }
      if (a.attention && Math.floor(t * 3) % 2) { ctx.fillStyle = '#ffd75e'; ctx.fillRect(a.x - 1, a.y - 32, 2, 5); ctx.fillRect(a.x - 1, a.y - 25, 2, 2); }
    } });
  }
  for (const g of guests.values()) {
    if (g.mode === 'waiting') continue; const sit = g.mode === 'seated' || g.mode === 'finishing';
    list.push({ y: sit ? MEET.table.y - 4 : g.y, draw: () => drawChar(ctx, g.x, g.y, { role: g.role, id: g.id, dir: g.dir, walk: sit ? 0 : g.walk, sitting: sit, typing: 0, t, blink: g.blinkAt < 0, talk: g.talkUntil > performance.now() && Math.floor(t * 8) % 2 === 0, think: g.thinking && sit }) });
  }
  return list.sort((p, q) => p.y - q.y);
}

function buildLights() {
  const night = tod.night; const lampK = 0.3 + 0.55 * night;
  lights.begin(tod.amb);
  // 천장 조명(은은한 따뜻한 빛) — 낮에는 거의 안 보이고 밤에 살아난다
  for (const [x, y] of [[66, 64], [150, 64], [66, 132], [150, 132], [206, 100]]) lights.pool(x, y, 50, [255, 214, 150], 0.2 * lampK, 7, 0.8);
  lights.pool(310, 60, 46, [255, 214, 150], 0.22 * lampK, 7, 0.8); lights.pool(318, 114, 40, [255, 230, 190], 0.14 * lampK, 6, 0.7);
  lights.pool(BOSS.dx + 46, BOSS.dy + 16, 26, [255, 196, 110], 0.4 + 0.3 * night, 4, 0.7); // 사장님 스탠드
  lights.pool(COFFEE.x + 12, COFFEE.y + 12, 18, [255, 140, 110], 0.1 + 0.15 * night, 3, 0.8);
  // 창문 햇살(낮·저녁)·달빛(밤)이 바닥에 비스듬히 떨어진다
  const shaftCol = tod.night > 0.5 ? [120, 150, 230] : tod.dusk ? [255, 170, 100] : [255, 238, 190];
  const shaftA = tod.night > 0.5 ? 0.09 : 0.2 * (0.4 + tod.sun * 0.6);
  WINS.slice(0, 5).forEach((w) => { const x0 = w.x + 2, x1 = w.x + w.w - 2; lights.poly([[x0, 32], [x1, 32], [x1 + 30, 100], [x0 + 24, 100]], shaftCol, shaftA); });
  WINS.slice(5).forEach((w) => { const x0 = w.x + 2, x1 = w.x + w.w - 2; lights.poly([[x0, 33], [x1, 33], [x1 + 20, 86], [x0 + 16, 86]], shaftCol, shaftA * 0.9); });
  // 모니터가 켜지면 주변이 실제로 밝아진다
  for (const s of [...DESKS, ...SEC]) {
    const a = s.occ; if (!a || a.mode === 'leaving') continue; const col = hex((ROLE_STYLE[a.role] || ROLE_STYLE.temp).color);
    const cx = s.dx + 20, cy = s.dy + 14;
    if (a.status === 'working') { lights.pool(cx, cy + 4, 30, col.map((v) => v * 0.55 + 90), 0.46 + 0.25 * night, 6, 0.75); lights.pool(cx, cy, 11, [200, 225, 255], 0.28, 3, 0.8); }
    else lights.pool(cx, cy + 2, 16, [110, 150, 220], 0.18 + 0.1 * night, 3, 0.8);
  }
  // 회의실: 평소엔 어둡고, 회의 중엔 펜던트 램프와 화면 빛으로 밝아진다
  if (meet.active) { lights.pool(MEET.lamp.x, MEET.lamp.y, 54, [255, 220, 160], 0.75, 5, 0.65); lights.pool(318, 142, 36, [205, 238, 255], 0.9, 3, 0.3); }
  else lights.dark(MEET.room.x + 1, MEET.room.y + 2, MEET.room.w - 1, MEET.room.h - 2, 0.38);
}

function drawMeetScreen() {
  const s = MEET.screen; ctx.fillStyle = '#10141f'; ctx.fillRect(s.x - 1, s.y - 1, s.w + 2, s.h + 2); ctx.fillStyle = '#2a3045'; ctx.fillRect(s.x - 2, s.y - 2, s.w + 4, 1);
  if (!meet.active) { ctx.fillStyle = '#161b2a'; ctx.fillRect(s.x, s.y, s.w, s.h); return; }
  ctx.fillStyle = '#0f2233'; ctx.fillRect(s.x, s.y, s.w, s.h);
  for (let i = 0; i < 3; i++) { ctx.fillStyle = ['#5bd0ff', '#8be0b0', '#ffd75e'][i]; const w = 10 + ((Math.floor(t * 3) + i * 7) % 24); ctx.fillRect(s.x + 3, s.y + 2 + i * 3, w, 1); }
  ctx.fillStyle = '#1b3a52'; ctx.fillRect(s.x + 3, s.y + s.h - 3, s.w - 6, 2); ctx.fillStyle = '#5bd0ff'; ctx.fillRect(s.x + 3, s.y + s.h - 3, Math.round((s.w - 6) * meet.frac), 2);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt);
  ctx.clearRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  drawSky(ctx, tod, t);
  ctx.drawImage(baked, 0, 0);
  drawClock();
  drawMeetScreen();
  const items = drawables(); items.forEach((d) => d.draw());
  parts.draw(ctx);
  buildLights(); lights.render(ctx, { glow: tod.night * 0.9 });
  items.forEach((d) => d.emi && d.emi());
  updateOverlayLabels();
  requestAnimationFrame(frame);
}
let last = performance.now();

// ───────── 라벨(한글은 HTML 로) ─────────
function label(text, x, y, cls) { const el = document.createElement('div'); el.className = `tag ${cls || ''}`; el.textContent = text; place(el, x, y); overlay.appendChild(el); return el; }
label('사장실', 268, 37, 'room'); label('사장님', 324, 74, 'plate'); label('비서실', 312, 97, 'room');
const roomTag = label('회의실', 266, 138, 'room');
const deskTags = [...DESKS, ...SEC].map((s) => ({ s, el: label('', s.dx + 20, s.dy + 25, 'plate') }));
const guestTags = Object.keys(MEET.seats).map((id) => ({ id, el: label('', MEET.seats[id].x, 166, 'plate guest ' + id) }));
const screenTxt = document.createElement('div'); screenTxt.className = 'screentxt'; overlay.appendChild(screenTxt);
const sc = MEET.screen; screenTxt.style.left = `${(sc.x / W) * 100}%`; screenTxt.style.top = `${(sc.y / H) * 100}%`; screenTxt.style.width = `${(sc.w / W) * 100}%`; screenTxt.style.height = `${(sc.h / H) * 100}%`;
function updateOverlayLabels() {
  for (const { s, el } of deskTags) { const a = s.occ; el.textContent = a ? a.roleName : ''; el.style.display = a ? 'block' : 'none'; }
  roomTag.textContent = '회의실';
  for (const { id, el } of guestTags) {
    const g = guests.get(id); const absent = meet.absent[id];
    el.textContent = absent ? `${GUEST_NAME[id]} 결근` : (g && g.mode !== 'waiting') ? GUEST_NAME[id] : '';
    el.style.display = el.textContent ? 'block' : 'none'; el.classList.toggle('absent', !!absent);
  }
  screenTxt.textContent = meet.active ? (meet.progress ? meet.progress.replace(/\(.*\)/, '').slice(0, 22) : meet.name) : '';
}

function fit() { const w = canvas.getBoundingClientRect().width; overlay.style.setProperty('--s', String(Math.max(1, w / W))); }
new ResizeObserver(fit).observe(canvas); fit();

// ───────── 연결 ─────────
function connect() {
  const es = new EventSource('/stream');
  es.onopen = () => { connEl.textContent = '연결됨'; connEl.className = 'ok'; };
  es.onerror = () => { connEl.textContent = '서버 연결 끊김 · 재연결 중…'; connEl.className = 'bad'; };
  es.onmessage = (m) => { try { handle(JSON.parse(m.data)); } catch (e) { console.error(e); } };
}
MeetingUI.init(API);
renderRoster(); connect(); requestAnimationFrame(frame);
window.__office = { actors, guests, boss, meet, API }; // 디버깅/테스트용 읽기 전용 노출
