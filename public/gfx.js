// 그리기 보조: 난수, 색 보간, 시간대(하늘·주변광), 계단식(포스터라이즈) 조명, 입자.
// pixelcore 의 원칙을 Canvas2D 에 옮긴 것: 빛은 '계산'해서 얹고(칠하지 않는다), 광원은 가장자리가 단계로 끊기며,
// 발광체(모니터·램프)는 실제 광원이 되어 주변 재질을 밝힌다.
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = (v) => Math.max(0, Math.min(1, v));
export const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
export const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
export function hex(h) { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }

// 키프레임(시각) → 주변광 / 하늘 위·아래 색
const KEYS = [
  { h: 0,    amb: [58, 68, 112],  sky: [[10, 14, 40], [26, 38, 86]] },
  { h: 5,    amb: [66, 78, 122],  sky: [[14, 20, 54], [40, 52, 104]] },
  { h: 6.8,  amb: [232, 196, 170], sky: [[120, 140, 200], [255, 190, 150]] },
  { h: 9,    amb: [255, 252, 244], sky: [[112, 188, 245], [205, 234, 255]] },
  { h: 16,   amb: [255, 247, 232], sky: [[112, 188, 245], [205, 234, 255]] },
  { h: 18.3, amb: [242, 168, 128], sky: [[96, 110, 190], [255, 160, 110]] },
  { h: 20.3, amb: [74, 82, 128],  sky: [[16, 22, 58], [60, 62, 120]] },
  { h: 24,   amb: [58, 68, 112],  sky: [[10, 14, 40], [26, 38, 86]] },
];
export function timeOfDay(hour) {
  let i = 0; while (i < KEYS.length - 2 && hour >= KEYS[i + 1].h) i++;
  const a = KEYS[i], b = KEYS[i + 1]; const t = clamp01((hour - a.h) / (b.h - a.h));
  const amb = mix(a.amb, b.amb, t);
  const lum = (amb[0] * 0.3 + amb[1] * 0.59 + amb[2] * 0.11) / 255; // 0(깜깜)..1(밝음)
  return { amb, sky: [mix(a.sky[0], b.sky[0], t), mix(a.sky[1], b.sky[1], t)], night: clamp01((0.62 - lum) / 0.4), sun: clamp01((lum - 0.7) / 0.25), dusk: hour > 17 && hour < 20.5 ? 1 : hour > 6 && hour < 8 ? 1 : 0, hour };
}
export const MODES_TOD = { day: 12, dusk: 18.4, night: 23 };

// 가장자리가 계단식으로 끊기는 타원(스캔라인) — 안티앨리어싱 없이 픽셀아트 느낌 유지
export function disc(c, x, y, rx, ry) {
  for (let dy = -ry; dy <= ry; dy++) { const w = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry)))); if (w > 0) c.fillRect(Math.round(x - w), Math.round(y + dy), w * 2, 1); }
}

// ───────── 조명 ─────────
// 어둠 지도(주변광 색으로 채움) 위에 광원을 더해 밝히고, 마지막에 장면 위에 multiply 로 곱한다.
export class Lights {
  constructor(w, h) {
    this.cv = document.createElement('canvas'); this.cv.width = w; this.cv.height = h; this.c = this.cv.getContext('2d'); this.w = w; this.h = h;
    this.list = [];
  }
  begin(amb) { this.list.length = 0; this.amb = amb; }
  // 바닥에 떨어지는 빛 웅덩이(타원). strength: 0..1, steps: 계단 수
  pool(x, y, r, color, strength, steps = 4, squash = 0.7) { this.list.push({ t: 'pool', x, y, r, color, s: strength, steps, sq: squash }); }
  poly(pts, color, strength) { this.list.push({ t: 'poly', pts, color, s: strength }); }
  dark(x, y, w, h, strength) { this.list.push({ t: 'dark', x, y, w, h, s: strength }); }
  render(ctx, { glow = 0 } = {}) {
    const c = this.c;
    c.globalCompositeOperation = 'source-over'; c.fillStyle = rgb(this.amb); c.fillRect(0, 0, this.w, this.h);
    c.globalCompositeOperation = 'lighter';
    for (const L of this.list) {
      if (L.t === 'pool') {
        for (let i = 0; i < L.steps; i++) {
          const k = 1 - i / L.steps; const a = (L.s / L.steps) * (0.55 + 0.45 * k);
          c.fillStyle = rgb(L.color, a); disc(c, L.x, L.y, Math.max(2, L.r * k), Math.max(2, L.r * k * L.sq));
        }
      } else if (L.t === 'poly') {
        c.fillStyle = rgb(L.color, L.s); c.beginPath(); L.pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); c.fill();
      }
    }
    c.globalCompositeOperation = 'source-over';
    for (const L of this.list) if (L.t === 'dark') { c.fillStyle = `rgba(0,0,0,${L.s})`; c.fillRect(L.x, L.y, L.w, L.h); }
    // 가장자리 비네트(3단)
    for (let i = 0; i < 3; i++) { c.fillStyle = 'rgba(0,0,0,0.05)'; c.fillRect(0, 0, this.w, 2 + i * 2); c.fillRect(0, this.h - 2 - i * 2, this.w, 2 + i * 2); c.fillRect(0, 0, 2 + i * 2, this.h); c.fillRect(this.w - 2 - i * 2, 0, 2 + i * 2, this.h); }
    ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(this.cv, 0, 0); ctx.restore();
    // 야간에만 발광체 주변이 살짝 번지는 느낌(블룸)
    if (glow > 0.02) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (const L of this.list) if (L.t === 'pool' && L.bloom !== false) { ctx.fillStyle = rgb(L.color, L.s * 0.16 * glow); disc(ctx, L.x, L.y, Math.max(2, L.r * 0.5), Math.max(2, L.r * 0.5 * L.sq)); }
      ctx.restore();
    }
  }
}

// ───────── 입자 ─────────
export class Particles {
  constructor() { this.p = []; }
  add(o) { if (this.p.length < 400) this.p.push({ life: 1, ...o }); }
  update(dt) {
    for (const q of this.p) { q.life -= dt / (q.ttl || 1); q.x += (q.vx || 0) * dt; q.y += (q.vy || 0) * dt; q.vy = (q.vy || 0) + (q.g || 0) * dt; }
    this.p = this.p.filter((q) => q.life > 0);
  }
  draw(c) {
    for (const q of this.p) {
      c.globalAlpha = Math.max(0, Math.min(1, q.life * (q.fade ?? 1)));
      c.fillStyle = q.col; c.fillRect(Math.round(q.x), Math.round(q.y), q.size || 1, q.size || 1);
    }
    c.globalAlpha = 1;
  }
}
