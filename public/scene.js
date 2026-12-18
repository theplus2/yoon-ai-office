// 정적 장면(바닥·벽·소품·그림자)을 한 번만 구워 두고, 책상·탁자는 스프라이트로 만들어 캐릭터와 깊이 정렬해 그린다.
// 재질 원칙: 모든 면에 '밝은 면 / 어두운 면'을 주고(납작한 단색 금지), 질감은 덩어리(2px 이상)로, 경계는 계단식으로.
import { W, H, DESKS, SEC, BOSS, MEET, WINS, COFFEE, slotSeat } from './layout.js';
import { rng, hex, rgb, mix, clamp01 } from './gfx.js';
import { shade } from './sprites.js';

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const R = (c, col, x, y, w, h) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, h); };

// ───────── 바닥 재질 ─────────
function planks(c, x0, y0, x1, y1, ph, tones, seam, seed, lenMin = 36, lenMax = 64) {
  const r = rng(seed);
  for (let y = y0, row = 0; y < y1; y += ph, row++) {
    let x = x0 - Math.floor(r() * lenMax);
    while (x < x1) {
      const len = lenMin + Math.floor(r() * (lenMax - lenMin));
      const tone = tones[Math.floor(r() * tones.length)];
      const px0 = Math.max(x, x0), pw = Math.min(x + len, x1) - px0;
      if (pw > 0) {
        R(c, tone, px0, y, pw, Math.min(ph, y1 - y));
        R(c, shade(tone, 0.08), px0, y, pw, 1);          // 윗면 하이라이트
        R(c, seam, px0, y + ph - 1, pw, 1);               // 판 사이 이음새
        if (x >= x0) R(c, seam, x, y, 1, ph);              // 판 끝 이음새
        if (r() < 0.25) R(c, shade(tone, -0.1), px0 + 4 + Math.floor(r() * Math.max(1, pw - 12)), y + 2, 6 + Math.floor(r() * 8), 1); // 결
        if (r() < 0.06) R(c, shade(tone, -0.22), px0 + Math.floor(r() * Math.max(1, pw - 2)), y + 2, 2, 2); // 옹이
      }
      x += len;
    }
  }
}

function carpet(c, x, y, w, h) {
  R(c, '#35507a', x, y, w, h);
  for (let j = 0; j < h; j += 4) for (let i = 0; i < w; i += 4) { if (((i + j) / 4) % 2 === 0) R(c, '#3a5885', x + i, y + j, 2, 2); }
  for (let i = 0; i < w; i += 8) { R(c, '#2d4569', x + i, y, 1, h); }
  R(c, '#c9a45a', x + 5, y + 5, w - 10, 1); R(c, '#c9a45a', x + 5, y + h - 6, w - 10, 1); R(c, '#c9a45a', x + 5, y + 5, 1, h - 10); R(c, '#c9a45a', x + w - 6, y + 5, 1, h - 10);
  R(c, '#a8863f', x + 7, y + 7, w - 14, 1); R(c, '#a8863f', x + 7, y + h - 8, w - 14, 1);
}
function tiles(c, x, y, w, h) {
  for (let j = 0; j < h; j += 8) for (let i = 0; i < w; i += 8) {
    const a = ((i + j) / 8) % 2; R(c, a ? '#d3d7e1' : '#c8ccd8', x + i, y + j, 8, 8); R(c, '#e2e5ee', x + i, y + j, 8, 1); R(c, '#b4b9c8', x + i, y + j + 7, 8, 1);
  }
}
function runner(c, x, y, w, h) {
  R(c, '#2f5558', x, y, w, h); R(c, '#3d6a6e', x + 1, y + 1, w - 2, h - 2);
  for (let i = 4; i < w - 4; i += 12) { R(c, '#d9c27a', x + i, y + 4, 6, 1); R(c, '#d9c27a', x + i, y + h - 5, 6, 1); R(c, '#4d8186', x + i + 2, y + h / 2 - 1, 2, 2); }
  R(c, '#d9c27a', x, y, w, 1); R(c, '#d9c27a', x, y + h - 1, w, 1);
  for (let i = 0; i < h; i += 2) { R(c, '#d9c27a', x - 2, y + i, 2, 1); R(c, '#d9c27a', x + w, y + i, 2, 1); } // 술
  R(c, 'rgba(0,0,0,.14)', x, y + h, w, 1);
}

// ───────── 가구 스프라이트 ─────────
export function deskSprite(v) {
  const cv = mk(44, 28); const c = cv.getContext('2d'); const r = rng(100 + v);
  R(c, '#7a5733', 2, 14, 40, 6);                     // 앞판(그늘)
  R(c, '#8f6840', 2, 14, 40, 5); R(c, '#a57a46', 2, 14, 40, 1);
  for (const dx of [8, 24]) { R(c, '#7a5733', dx, 15, 12, 4); R(c, '#9a7345', dx, 15, 12, 1); R(c, '#e0c89a', dx + 5, 17, 2, 1); } // 서랍+손잡이
  R(c, '#c9a06b', 2, 0, 40, 14);                      // 상판
  R(c, '#e3c08c', 2, 0, 40, 1); R(c, '#e3c08c', 2, 0, 1, 14); // 밝은 가장자리(빛은 왼쪽 위)
  R(c, '#a57a46', 2, 13, 40, 1); R(c, '#b68c58', 41, 1, 1, 13);
  for (let i = 0; i < 7; i++) R(c, '#bd9560', 4 + Math.floor(r() * 28), 2 + Math.floor(r() * 10), 5 + Math.floor(r() * 8), 1); // 나뭇결
  R(c, '#5a4128', 4, 20, 3, 4); R(c, '#5a4128', 37, 20, 3, 4); R(c, '#3f2d1b', 4, 23, 3, 1); R(c, '#3f2d1b', 37, 23, 3, 1); // 다리
  // 책상 위 물건(모니터는 동적으로 그림)
  R(c, '#d8dbe3', 14, 10, 12, 3); R(c, '#9aa0b0', 15, 11, 10, 1); R(c, '#eef0f5', 14, 10, 12, 1);   // 키보드
  R(c, '#d8dbe3', 29, 10, 2, 3);                                                                  // 마우스
  const mugs = ['#e5584f', '#4c8dff', '#3fb67a', '#f2b632', '#ee7fb5'];
  R(c, mugs[v % 5], 5, 5, 4, 4); R(c, shade(mugs[v % 5], 0.3), 5, 5, 4, 1); R(c, '#fff', 9, 6, 1, 2); // 머그컵
  if (v % 3 === 0) { R(c, '#3a3f4d', 33, 7, 4, 2); R(c, '#3a3f4d', 34, 2, 1, 6); R(c, '#3a3f4d', 34, 2, 4, 1); R(c, '#ffe39a', 37, 2, 3, 2); } // 스탠드
  else if (v % 3 === 1) { R(c, '#fdfdfd', 32, 3, 6, 7); R(c, '#cfd3dc', 33, 5, 4, 1); R(c, '#cfd3dc', 33, 7, 4, 1); R(c, '#e8e8ee', 32, 3, 6, 1); } // 서류
  else { R(c, '#a0643a', 33, 6, 5, 4); R(c, '#3f9a52', 34, 2, 3, 4); R(c, '#4fb264', 35, 1, 1, 3); }                                              // 화분
  if (v % 2 === 0) { R(c, '#ffd75e', 11, 3, 3, 3); R(c, '#ff9bb5', 14, 4, 3, 3); }                                                                // 포스트잇
  return cv;
}

export function bossDeskSprite() {
  const cv = mk(54, 30); const c = cv.getContext('2d');
  R(c, '#4b2f1c', 2, 15, 48, 6); R(c, '#5d3b24', 2, 15, 48, 5); R(c, '#7a5233', 2, 15, 48, 1);
  for (const dx of [6, 28]) { R(c, '#432a19', dx, 16, 16, 4); R(c, '#d9c29a', dx + 7, 18, 2, 1); }
  R(c, '#7a4a2b', 2, 0, 48, 15); R(c, '#9a6a42', 2, 0, 48, 1); R(c, '#9a6a42', 2, 0, 1, 15); R(c, '#5d3b24', 2, 14, 48, 1);
  R(c, '#24302a', 8, 4, 30, 8); R(c, '#2f3d36', 8, 4, 30, 1); R(c, '#c9a45a', 8, 4, 30, 0);            // 가죽 패드
  R(c, '#fdfdfd', 12, 5, 9, 6); R(c, '#cfd3dc', 13, 7, 7, 1); R(c, '#cfd3dc', 13, 9, 7, 1);               // 서류
  R(c, '#c9a45a', 40, 9, 8, 3); R(c, '#e9d28a', 40, 9, 8, 1);                                              // 명패
  R(c, '#3a3f4d', 42, 2, 5, 2); R(c, '#3a3f4d', 44, -0, 1, 0); R(c, '#2a2f3a', 41, 5, 2, 4); R(c, '#e5584f', 41, 4, 1, 2); // 펜꽂이
  R(c, '#5a4128', 4, 21, 3, 5); R(c, '#5a4128', 45, 21, 3, 5);
  return cv;
}

export function tableSprite() {
  const cv = mk(70, 34); const c = cv.getContext('2d'); const r = rng(77);
  R(c, '#6b4527', 3, 22, 64, 6); R(c, '#7d5230', 3, 22, 64, 1); R(c, '#4f321b', 3, 27, 64, 1);
  R(c, '#b98a55', 3, 0, 64, 22); R(c, '#d5a874', 3, 0, 64, 1); R(c, '#d5a874', 3, 0, 1, 22); R(c, '#8f6840', 3, 21, 64, 1); R(c, '#a07446', 66, 1, 1, 21);
  R(c, '#c49a63', 8, 4, 54, 13);                          // 상판 안쪽 면(상감)
  for (let i = 0; i < 9; i++) R(c, '#b68c58', 10 + Math.floor(r() * 42), 5 + Math.floor(r() * 11), 6 + Math.floor(r() * 9), 1);
  R(c, '#5a4128', 8, 28, 4, 5); R(c, '#5a4128', 58, 28, 4, 5);
  R(c, '#fdfdfd', 12, 6, 8, 6); R(c, '#cfd3dc', 13, 8, 6, 1); R(c, '#fdfdfd', 15, 8, 8, 6); R(c, '#cfd3dc', 16, 10, 6, 1);   // 서류
  R(c, '#fdfdfd', 30, 7, 8, 6); R(c, '#cfd3dc', 31, 9, 6, 1);
  R(c, '#e5584f', 44, 7, 4, 4); R(c, '#4c8dff', 52, 12, 4, 4); R(c, '#fff', 48, 8, 1, 2);                                  // 머그컵
  R(c, '#a0643a', 33, 14, 5, 3); R(c, '#3f9a52', 33, 11, 5, 3); R(c, '#4fb264', 35, 10, 1, 2);                              // 화분
  return cv;
}

// ───────── 정적 장면 굽기 ─────────
export function bakeScene() {
  const cv = mk(W, H); const c = cv.getContext('2d'); const r = rng(2026);
  // 1) 바닥
  planks(c, 0, 30, W, H, 6, ['#d6c3a0', '#cdb994', '#d9c8a8', '#d1be9b'], '#b9a47e', 11);
  carpet(c, 246, 34, 138, 56);
  tiles(c, 246, 92, 138, 42);
  planks(c, 246, 134, W, 212, 4, ['#6f4a2e', '#7a5334', '#684427', '#74502f'], '#4a2f1b', 33, 20, 36);
  // 2) 러그
  runner(c, 16, 100, 222, 18);
  // 3) 그림자(가구 아래)
  c.fillStyle = 'rgba(30,20,10,0.22)';
  for (const s of [...DESKS, ...SEC]) { c.fillRect(s.dx + 3, s.dy + 21, 42, 5); c.fillStyle = 'rgba(30,20,10,0.12)'; c.fillRect(s.dx + 2, s.dy + 14, 44, 9); c.fillStyle = 'rgba(30,20,10,0.22)'; }
  c.fillRect(BOSS.dx + 3, BOSS.dy + 21, 52, 5); c.fillStyle = 'rgba(30,20,10,0.12)'; c.fillRect(BOSS.dx + 2, BOSS.dy + 15, 54, 8);
  c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(MEET.table.x + 3, MEET.table.y + 24, 66, 6); c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(MEET.table.x + 1, MEET.table.y + 20, 68, 10);
  // 4) 벽
  R(c, '#a3adc4', 0, 0, W, 22);
  for (let x = 12; x < W; x += 24) { R(c, '#97a2bb', x, 0, 1, 22); R(c, '#b3bdd2', x + 1, 0, 1, 22); }
  R(c, '#8e99b4', 0, 0, W, 2);
  R(c, '#6c7794', 0, 22, W, 8); R(c, '#8793b0', 0, 22, W, 1); for (let x = 0; x < W; x += 16) R(c, '#5d6784', x, 23, 1, 7); R(c, '#5d6784', 0, 29, W, 1);
  R(c, '#4a516b', 0, 30, W, 2); R(c, '#6a7392', 0, 30, W, 1);
  // 벽 아래 접촉 그림자(분위기 차폐)
  for (let i = 0; i < 6; i++) { c.fillStyle = `rgba(20,16,30,${0.2 - i * 0.032})`; c.fillRect(0, 32 + i, W, 1); }
  // 5) 창문(투명하게 뚫고 틀을 얹는다 — 아래에 하늘이 깔린다)
  for (const w of WINS) {
    c.clearRect(w.x, w.y, w.w, w.h);
    R(c, '#eef1f8', w.x - 1, w.y - 1, w.w + 2, 1); R(c, '#c8cfe0', w.x - 1, w.y + w.h, w.w + 2, 1);
    R(c, '#eef1f8', w.x - 1, w.y, 1, w.h); R(c, '#c8cfe0', w.x + w.w, w.y, 1, w.h);
    R(c, '#dfe4ef', w.x + w.w / 2 - 1, w.y, 2, w.h); R(c, '#dfe4ef', w.x, w.y + 7, w.w, 1);
    R(c, '#f4f6fb', w.x - 2, w.y + w.h + 1, w.w + 4, 2); R(c, 'rgba(0,0,0,.18)', w.x - 2, w.y + w.h + 3, w.w + 4, 1); // 창턱
  }
  // 6) 벽 소품: 책장, 커피대, 그림, 문
  shelf(c, 212, 4);
  coffee(c);
  painting(c, 362, 7);
  R(c, '#6b4a2e', 0, 90, 7, 26); R(c, '#8a6240', 0, 90, 7, 2); R(c, '#4c321e', 0, 114, 7, 2); R(c, '#5a3d26', 1, 94, 4, 8); R(c, '#5a3d26', 1, 104, 4, 8); R(c, '#f2d27a', 5, 103, 1, 2);
  R(c, '#8e5b3a', 0, 116, 20, 3); R(c, 'rgba(0,0,0,.2)', 0, 119, 20, 1); // 현관 매트
  // 7) 방 벽(사장실·회의실)
  wallPiece(c, 244, 32, 2, 60); wallPiece(c, 246, 90, 40, 2, true); wallPiece(c, 330, 90, 54, 2, true);
  wallPiece(c, 244, 132, 2, 18); wallPiece(c, 244, 176, 2, 36); wallPiece(c, 246, 132, 56, 2, true); wallPiece(c, 322, 132, 62, 2, true);
  // 8) 의자
  for (const s of [...DESKS, ...SEC]) chair(c, slotSeat(s).x, slotSeat(s).y);
  for (const id of Object.keys(MEET.seats)) chair(c, MEET.seats[id].x, MEET.seats[id].y);
  chair(c, BOSS.x, BOSS.y); chairSide(c, MEET.boss.x + 4, MEET.boss.y);
  // 9) 화분
  for (const [x, y] of [[232, 36], [236, 190], [374, 100], [6, 150], [250, 38], [250, 136]]) plant(c, x, y);
  waterCooler(c, 8, 176);
  return cv;
}

function wallPiece(c, x, y, w, h, horizontal) {
  R(c, '#4d557a', x, y, w, h);
  if (horizontal) { R(c, '#8c97b8', x, y, w, 1); R(c, '#363c58', x, y + h - 1, w, 1); } else { R(c, '#8c97b8', x, y, 1, h); R(c, '#363c58', x + w - 1, y, 1, h); }
}
function chair(c, x, y) {
  R(c, 'rgba(0,0,0,.22)', x - 7, y - 3, 14, 4);
  R(c, '#3b4256', x - 6, y - 17, 12, 11); R(c, '#4d566e', x - 6, y - 17, 12, 1); R(c, '#4d566e', x - 6, y - 17, 1, 11); R(c, '#2b3144', x + 5, y - 16, 1, 10); R(c, '#2b3144', x - 6, y - 7, 12, 1);
  R(c, '#2b3144', x - 1, y - 6, 2, 5); R(c, '#2b3144', x - 5, y - 2, 10, 1);
}
function chairSide(c, x, y) { R(c, 'rgba(0,0,0,.22)', x - 3, y - 2, 8, 4); R(c, '#3b4256', x, y - 14, 4, 14); R(c, '#4d566e', x, y - 14, 4, 1); R(c, '#2b3144', x + 3, y - 13, 1, 12); }
function plant(c, x, y) {
  R(c, 'rgba(0,0,0,.22)', x - 1, y + 14, 11, 3);
  R(c, '#a0643a', x, y + 8, 8, 7); R(c, '#bb7a49', x, y + 8, 8, 1); R(c, '#7a4a28', x + 6, y + 9, 2, 6); R(c, '#7a4a28', x + 1, y + 7, 6, 2);
  R(c, '#2f7e42', x - 1, y + 3, 3, 4); R(c, '#2f7e42', x + 6, y + 3, 3, 4);
  R(c, '#3f9a52', x + 1, y + 1, 6, 7); R(c, '#4fb264', x + 3, y - 3, 2, 6); R(c, '#58c56f', x + 2, y, 2, 3); R(c, '#2f7e42', x + 5, y + 4, 2, 3);
}
function shelf(c, x, y) {
  const r = rng(5);
  R(c, '#4a3220', x, y, 28, 26); R(c, '#6a4a2c', x + 1, y + 1, 26, 24);
  for (let row = 0; row < 3; row++) {
    const yy = y + 2 + row * 8; R(c, '#2e1f12', x + 1, yy, 26, 7);
    let bx = x + 2; while (bx < x + 25) { const bw = 2 + Math.floor(r() * 2); const bh = 4 + Math.floor(r() * 3); const col = ['#e5584f', '#4c8dff', '#3fb67a', '#f2b632', '#8b6cf0', '#ee7fb5', '#e9e3d2'][Math.floor(r() * 7)]; R(c, col, bx, yy + 7 - bh, bw, bh); R(c, shade(col, 0.3), bx, yy + 7 - bh, 1, bh); bx += bw; }
    R(c, '#8a6240', x + 1, yy + 7, 26, 1);
  }
  R(c, 'rgba(0,0,0,.2)', x, y + 26, 28, 2);
}
function coffee(c) {
  const { x, y, w, h } = COFFEE;
  R(c, '#585e70', x, y + 6, w, h - 6); R(c, '#8a90a6', x, y + 6, w, 1); R(c, '#3f4456', x, y + h - 2, w, 2);
  R(c, '#2a2e3c', x + 3, y - 4, 9, 10); R(c, '#454b60', x + 3, y - 4, 9, 1); R(c, '#e5584f', x + 9, y - 2, 2, 2); R(c, '#0f1118', x + 5, y + 1, 5, 4);
  R(c, '#fdfdfd', x + 13, y + 2, 3, 4); R(c, '#e5584f', x + 16, y + 3, 2, 3); R(c, '#cfd3dc', x + 13, y + 2, 3, 1);
}
function painting(c, x, y) {
  R(c, '#5a3d2b', x, y, 18, 13); R(c, '#7a5638', x, y, 18, 1);
  R(c, '#8fd0ff', x + 2, y + 2, 14, 9); R(c, '#ffe39a', x + 11, y + 3, 3, 3);
  R(c, '#4fb264', x + 2, y + 8, 14, 3); R(c, '#2f7e42', x + 2, y + 9, 6, 2); R(c, '#3f9a52', x + 8, y + 8, 4, 1);
}
function waterCooler(c, x, y) {
  R(c, 'rgba(0,0,0,.22)', x - 1, y + 20, 12, 3);
  R(c, '#dfe4ef', x, y + 8, 10, 13); R(c, '#fff', x, y + 8, 10, 1); R(c, '#aab2c4', x + 8, y + 9, 2, 12);
  R(c, '#9fd3ff', x + 1, y - 2, 8, 10); R(c, '#cfeaff', x + 2, y - 1, 2, 8); R(c, '#7fb6e8', x + 1, y + 6, 8, 2); R(c, '#4c8dff', x + 3, y + 11, 2, 2); R(c, '#e5584f', x + 6, y + 11, 2, 2);
}

// ───────── 하늘(창문 뒤) ─────────
const starsBy = WINS.map((_, i) => { const r = rng(300 + i); return Array.from({ length: 7 }, () => [1 + Math.floor(r() * 22), 1 + Math.floor(r() * 12), r() > 0.6]); });
export function drawSky(ctx, tod, t) {
  for (let i = 0; i < WINS.length; i++) {
    const w = WINS[i];
    ctx.save(); ctx.beginPath(); ctx.rect(w.x, w.y, w.w, w.h); ctx.clip();
    const bands = 8;
    for (let b = 0; b < bands; b++) { ctx.fillStyle = rgb(mix(tod.sky[0], tod.sky[1], b / (bands - 1))); ctx.fillRect(w.x, w.y + b * 2, w.w, 2); }
    if (tod.night > 0.3) {
      for (const [sx, sy, big] of starsBy[i]) { const tw = (Math.floor(t * 1.5 + sx + sy) % 5) === 0; ctx.fillStyle = tw ? '#fff' : 'rgba(255,255,255,.7)'; ctx.fillRect(w.x + sx, w.y + sy, big ? 2 : 1, big ? 2 : 1); }
      if (i === 1 || i === 5) { ctx.fillStyle = '#f5f1d8'; ctx.fillRect(w.x + 14, w.y + 3, 5, 5); ctx.fillStyle = tod.sky[0].map ? rgb(tod.sky[0]) : '#0d1330'; ctx.fillRect(w.x + 16, w.y + 3, 4, 4); }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      for (let k = 0; k < 2; k++) { const cx = ((t * 2.2 + i * 17 + k * 29) % (w.w + 24)) - 12; ctx.fillRect(w.x + cx, w.y + 4 + k * 5, 10, 2); ctx.fillRect(w.x + cx + 2, w.y + 3 + k * 5, 6, 1); ctx.fillStyle = 'rgba(255,255,255,.7)'; }
      if (tod.dusk) { ctx.fillStyle = 'rgba(255,200,120,.9)'; ctx.fillRect(w.x + 4, w.y + 11, 6, 3); ctx.fillRect(w.x + 3, w.y + 12, 8, 1); }
    }
    ctx.fillStyle = '#4a5a7a'; ctx.fillRect(w.x, w.y + 13, 6, 3); ctx.fillRect(w.x + 8, w.y + 12, 5, 4); ctx.fillRect(w.x + 15, w.y + 13, 9, 3); // 먼 건물 실루엣
    ctx.fillStyle = tod.night > 0.3 ? '#ffd98a' : '#5f7094'; ctx.fillRect(w.x + 2, w.y + 14, 1, 1); ctx.fillRect(w.x + 10, w.y + 13, 1, 1); ctx.fillRect(w.x + 18, w.y + 14, 1, 1);
    ctx.restore();
  }
}
