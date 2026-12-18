// 외부 이미지 없이 코드로 그리는 픽셀 캐릭터 v2. 앵커: x=가운데, y=발바닥.
// 직원마다 id 해시로 피부·머리색·머리모양이 달라 같은 부서 직원도 구분된다. 빛은 왼쪽 위에서 온다고 가정(하이라이트/그림자 2톤).
export const ROLE_STYLE = {
  main:     { color: '#f2b632', acc: 'crown' },
  planner:  { color: '#4c8dff', acc: 'glasses' },
  scout:    { color: '#3fb67a', acc: 'cap', hat: '#2e8f5e' },
  dev:      { color: '#8b6cf0', acc: 'phones' },
  reviewer: { color: '#e5584f', acc: 'glasses' },
  designer: { color: '#ee7fb5', acc: 'beret', hat: '#c9588f' },
  temp:     { color: '#9aa3b2', acc: null },
  boss:     { color: '#2a2f3a', acc: 'bosstie', fixedHair: '#bdbdc4', fixedSkin: '#efc59b', style: 0 },
  // 회의실 손님(다른 회사 직원): 유니폼 색 + 이름표 배지
  claude:   { color: '#d9774b', acc: 'badge', badge: '#fff2e8', guest: true },
  codex:    { color: '#2fb59a', acc: 'badge', badge: '#e6fff9', guest: true },
  agy:      { color: '#5b7cf0', acc: 'badge', badge: '#eaf0ff', guest: true },
};

const SKINS = ['#f6d3b0', '#f1c9a0', '#e8b98f', '#d9a074', '#b97f57'];
const HAIRS = ['#2b2118', '#3a2a1c', '#5a3a1e', '#7a3b2e', '#1f1a2e', '#4a4a4a', '#8a5a2b'];

function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function lookFor(id) {
  const h = hash(String(id));
  return { skin: SKINS[h % SKINS.length], hair: HAIRS[(h >>> 3) % HAIRS.length], style: (h >>> 7) % 5 };
}

export function shade(hex, amt) { // amt<0 어둡게, >0 밝게
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

const px = (c, col, x, y, w, h) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, h); };

// o: { role, id, dir, walk, sitting, typing, blink, talk, think }
export function drawChar(c, x, y, o) {
  const s = ROLE_STYLE[o.role] || ROLE_STYLE.temp;
  const look = lookFor(o.id || o.role);
  const skin = s.fixedSkin || look.skin; const hair = s.fixedHair || look.hair; const style = s.style != null ? s.style : look.style;
  const dir = o.dir || 'down';
  const step = o.walk ? Math.floor(o.walk) % 2 : 0;
  const bob = o.sitting ? 0 : (o.walk ? (step ? -1 : 0) : 0);
  const breathe = (!o.walk && Math.floor((o.t || 0) * 1.6) % 2) ? -1 : 0; // 숨쉬기(머리·어깨가 1px 오르내림)
  const yy = y + bob;

  // 부드러운 바닥 그림자(2단)
  c.globalAlpha = 0.14; px(c, '#000', x - 6, y - 1, 12, 2); c.globalAlpha = 0.12; px(c, '#000', x - 4, y - 2, 8, 1); c.globalAlpha = 1;

  const body = s.color; const bodyD = shade(body, -0.22); const bodyL = shade(body, 0.18);
  // 다리
  if (!o.sitting) {
    const l = o.walk ? (step ? 0 : -1) : 0; const r = o.walk ? (step ? -1 : 0) : 0;
    px(c, '#2b3345', x - 4, yy - 4 + l, 3, 4 - l); px(c, '#2b3345', x + 1, yy - 4 + r, 3, 4 - r);
    px(c, '#171b27', x - 4, yy - 1 + l, 3, 1); px(c, '#171b27', x + 1, yy - 1 + r, 3, 1); // 신발
  }
  // 몸(왼쪽 하이라이트 / 오른쪽 그늘 / 허리 그늘)
  px(c, body, x - 5, yy - 11 + breathe, 10, 7 - breathe);
  px(c, bodyL, x - 5, yy - 11 + breathe, 1, 6 - breathe);
  px(c, bodyD, x + 4, yy - 11 + breathe, 1, 7 - breathe);
  px(c, bodyD, x - 5, yy - 5, 10, 1);
  // 팔
  const t = o.typing ? (Math.floor(o.typing) % 2) : 0;
  const sw = o.walk ? (step ? 1 : -1) : 0;
  const ay1 = yy - 10 + (o.typing ? 2 + t : 0) + sw; const ay2 = yy - 10 + (o.typing ? 3 - t : 0) - sw;
  px(c, body, x - 7, ay1, 2, 5); px(c, bodyD, x + 5, ay2, 2, 5);
  px(c, skin, x - 7, ay1 + 5, 2, 1); px(c, skin, x + 5, ay2 + 5, 2, 1);
  if (dir !== 'up' && (s.acc === 'bosstie' || s.acc === 'crown')) px(c, s.acc === 'bosstie' ? '#c0392b' : '#fff7d6', x, yy - 11, 1, 5);
  if (s.acc === 'badge' && dir !== 'up') { px(c, s.badge, x + 1, yy - 9, 3, 3); px(c, bodyD, x + 2, yy - 8, 1, 1); } // 방문증 배지

  // 목 + 머리
  const hy = yy - 18 + breathe;
  px(c, shade(skin, -0.12), x - 1, hy + 7, 2, 1);
  px(c, skin, x - 4, hy, 8, 7);
  px(c, shade(skin, -0.1), x - 4, hy + 6, 8, 1); // 턱 그늘
  px(c, shade(skin, 0.08), x - 3, hy + 2, 1, 2);  // 뺨 하이라이트

  // 머리카락(5가지 모양)
  const hairD = shade(hair, -0.25);
  px(c, hair, x - 4, hy - 1, 8, 3);
  if (style === 3) { px(c, hair, x - 3, hy - 2, 2, 1); px(c, hair, x + 1, hy - 2, 2, 1); }
  if (style === 2) { px(c, hair, x - 2, hy - 3, 4, 2); }
  if (style === 4) { px(c, skin, x - 4, hy + 1, 1, 1); px(c, skin, x + 3, hy + 1, 1, 1); }
  if (dir === 'up') { px(c, hair, x - 4, hy - 1, 8, 8); px(c, hairD, x - 4, hy + 5, 8, 2); }
  else if (dir === 'left') { px(c, hair, x + 1, hy - 1, 3, 7); px(c, hairD, x + 3, hy + 1, 1, 5); }
  else if (dir === 'right') { px(c, hair, x - 4, hy - 1, 3, 7); px(c, hairD, x - 4, hy + 1, 1, 5); }
  else {
    px(c, hair, x - 4, hy - 1, 1, 5); px(c, hair, x + 3, hy - 1, 1, 5);
    if (style === 1) { px(c, hair, x - 5, hy + 1, 1, 8); px(c, hair, x + 4, hy + 1, 1, 8); } // 긴 머리
  }
  // 눈·입
  const eye = '#1b1b24'; const closed = o.blink;
  if (dir === 'down') {
    if (closed) { px(c, eye, x - 2, hy + 4, 1, 1); px(c, eye, x + 1, hy + 4, 1, 1); } else { px(c, eye, x - 2, hy + 3, 1, 2); px(c, eye, x + 1, hy + 3, 1, 2); px(c, '#fff', x - 2, hy + 3, 1, 1); }
    px(c, o.talk ? '#7a2a2a' : shade(skin, -0.28), x - 1, hy + 6 - (o.talk ? 0 : 0), 2, o.talk ? 1 : 1);
    if (o.think) { px(c, '#fff', x + 5, hy - 4, 2, 2); px(c, '#fff', x + 7, hy - 7, 3, 3); }
  }
  if (dir === 'left') px(c, eye, x - 3, hy + 3, 1, closed ? 1 : 2);
  if (dir === 'right') px(c, eye, x + 2, hy + 3, 1, closed ? 1 : 2);

  // 소품
  if (s.acc === 'glasses' && dir !== 'up') { px(c, 'rgba(20,20,30,.9)', x - 3, hy + 3, 6, 1); px(c, 'rgba(160,200,255,.45)', x - 3, hy + 4, 2, 1); px(c, 'rgba(160,200,255,.45)', x + 1, hy + 4, 2, 1); }
  if (s.acc === 'phones') { px(c, '#222', x - 5, hy + 1, 1, 4); px(c, '#222', x + 4, hy + 1, 1, 4); px(c, '#222', x - 4, hy - 2, 8, 1); px(c, '#3d3d4a', x - 6, hy + 2, 2, 3); px(c, '#3d3d4a', x + 4, hy + 2, 2, 3); }
  if (s.acc === 'cap') { px(c, s.hat, x - 4, hy - 2, 8, 2); px(c, shade(s.hat, -0.25), x - 4, hy, 8, 1); if (dir === 'down') px(c, s.hat, x - 5, hy, 10, 1); }
  if (s.acc === 'beret') { px(c, s.hat, x - 5, hy - 3, 8, 2); px(c, shade(s.hat, 0.2), x - 3, hy - 4, 4, 1); px(c, shade(s.hat, -0.2), x - 5, hy - 2, 8, 1); }
  if (s.acc === 'crown') { px(c, '#ffd75e', x - 3, hy - 3, 6, 1); px(c, '#ffd75e', x - 3, hy - 4, 1, 1); px(c, '#ffd75e', x, hy - 4, 1, 1); px(c, '#ffd75e', x + 2, hy - 4, 1, 1); px(c, '#fff3b0', x, hy - 4, 1, 1); }
}
