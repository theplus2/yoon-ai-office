// 외부 이미지 없이 코드로 그리는 픽셀 캐릭터. 앵커: x=가운데, y=발바닥.
export const ROLE_STYLE = {
  main:     { color: '#f2b632', hat: '#f2b632', skin: '#f1c9a0', hair: '#3a2a1c', acc: 'tie' },
  planner:  { color: '#4c8dff', hat: null,      skin: '#f1c9a0', hair: '#2b2118', acc: 'glasses' },
  scout:    { color: '#3fb67a', hat: '#2e8f5e', skin: '#e8b98f', hair: '#5a3a1e', acc: 'cap' },
  dev:      { color: '#8b6cf0', hat: null,      skin: '#f1c9a0', hair: '#1f1a2e', acc: 'phones' },
  reviewer: { color: '#e5584f', hat: null,      skin: '#e8b98f', hair: '#3b2a22', acc: 'glasses' },
  designer: { color: '#ee7fb5', hat: '#c9588f', skin: '#f6d3b0', hair: '#7a3b2e', acc: 'beret' },
  temp:     { color: '#9aa3b2', hat: null,      skin: '#f1c9a0', hair: '#4a4a4a', acc: null },
  boss:     { color: '#2a2f3a', hat: null,      skin: '#efc59b', hair: '#b9b9b9', acc: 'bosstie' },
};

const px = (c, col, x, y, w, h) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, h); };

// o: { role, dir:'down'|'up'|'left'|'right', walk:number(걸음 위상), sitting:bool, typing:number(0이면 안 침) }
export function drawChar(c, x, y, o) {
  const s = ROLE_STYLE[o.role] || ROLE_STYLE.temp;
  const dir = o.dir || 'down';
  const step = o.walk ? Math.floor(o.walk) % 2 : 0;
  const bob = o.sitting ? 0 : (o.walk ? (step ? -1 : 0) : 0);
  const yy = y + bob;

  // 그림자
  c.globalAlpha = 0.18; px(c, '#000', x - 5, y - 1, 10, 2); c.globalAlpha = 1;

  // 다리
  if (!o.sitting) {
    const l = o.walk ? (step ? 0 : -1) : 0;
    const r = o.walk ? (step ? -1 : 0) : 0;
    px(c, '#2b3345', x - 4, yy - 4 + l, 3, 4 - l);
    px(c, '#2b3345', x + 1, yy - 4 + r, 3, 4 - r);
  }
  // 몸
  px(c, s.color, x - 5, yy - 11, 10, 7);
  px(c, 'rgba(0,0,0,.14)', x - 5, yy - 5, 10, 1);
  // 팔
  const t = o.typing ? (Math.floor(o.typing) % 2) : 0;
  const swing = o.walk ? (step ? 1 : -1) : 0;
  px(c, s.color, x - 7, yy - 10 + (o.typing ? 2 + t : 0) + swing, 2, 5);
  px(c, s.color, x + 5, yy - 10 + (o.typing ? 3 - t : 0) - swing, 2, 5);
  px(c, s.skin, x - 7, yy - 5 + (o.typing ? 2 + t : 0) + swing, 2, 1);
  px(c, s.skin, x + 5, yy - 5 + (o.typing ? 3 - t : 0) - swing, 2, 1);
  // 넥타이
  if (dir !== 'up' && (s.acc === 'tie' || s.acc === 'bosstie')) px(c, s.acc === 'bosstie' ? '#c0392b' : '#fff', x, yy - 11, 1, 5);

  // 머리
  px(c, s.skin, x - 4, yy - 18, 8, 7);
  // 머리카락
  px(c, s.hair, x - 4, yy - 19, 8, 3);
  if (dir === 'up') px(c, s.hair, x - 4, yy - 19, 8, 8);
  if (dir === 'left') px(c, s.hair, x + 1, yy - 19, 3, 7);
  if (dir === 'right') px(c, s.hair, x - 4, yy - 19, 3, 7);
  if (dir === 'down') { px(c, s.hair, x - 4, yy - 19, 1, 5); px(c, s.hair, x + 3, yy - 19, 1, 5); }
  // 눈
  const eye = '#1b1b24';
  if (dir === 'down') { px(c, eye, x - 2, yy - 15, 1, 2); px(c, eye, x + 1, yy - 15, 1, 2); }
  if (dir === 'left') px(c, eye, x - 3, yy - 15, 1, 2);
  if (dir === 'right') px(c, eye, x + 2, yy - 15, 1, 2);

  // 소품
  if (s.acc === 'glasses' && dir !== 'up') px(c, 'rgba(20,20,30,.85)', x - 3, yy - 15, 6, 1);
  if (s.acc === 'phones') { px(c, '#222', x - 5, yy - 17, 1, 4); px(c, '#222', x + 4, yy - 17, 1, 4); px(c, '#222', x - 4, yy - 20, 8, 1); }
  if (s.acc === 'cap') { px(c, s.hat, x - 4, yy - 20, 8, 2); if (dir === 'down') px(c, s.hat, x - 4, yy - 18, 8, 1); }
  if (s.acc === 'beret') { px(c, s.hat, x - 5, yy - 21, 8, 2); px(c, s.hat, x - 3, yy - 22, 4, 1); }
  if (s.hat && o.role === 'main') px(c, '#fff3b0', x - 1, yy - 21, 2, 2); // 비서실장 왕관 반짝
}
