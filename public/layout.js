// 사무실 좌표(논리 해상도 384x216). 렌더러와 장면 굽기가 함께 쓴다.
export const W = 384, H = 216;
export const CORRIDOR_Y = 108;
export const DOOR = { x: 6, y: CORRIDOR_Y };

export const DESKS = [];
for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) DESKS.push({ kind: 'desk', dx: 20 + c * 56, dy: r ? 140 : 70, row: r, occ: null, v: r * 4 + c });
export const SEC = [262, 322].map((dx, i) => ({ kind: 'sec', dx, dy: 104, row: 0, occ: null, v: 8 + i }));
export const BOSS = { dx: 300, dy: 48, x: 324, y: 52 };

export const MEET = {
  room: { x: 246, y: 134, w: 138, h: 76 },
  table: { x: 284, y: 162, w: 64, h: 26 },
  seats: { claude: { x: 296, y: 158 }, codex: { x: 316, y: 158 }, agy: { x: 336, y: 158 } },
  boss: { x: 358, y: 176 },
  westGate: { x: 238, y: 162 },
  northGate: { x: 312, y: 128 },
  screen: { x: 290, y: 136, w: 56, h: 12 },
  lamp: { x: 316, y: 170 },
};

export const WINS = [24, 64, 104, 144, 184, 290, 330].map((x) => ({ x, y: 6, w: 24, h: 16 }));
export const CLOCK = { x: 262, y: 6 };
export const COFFEE = { x: 2, y: 18, w: 20, h: 14 };

export const slotSeat = (s) => ({ x: s.dx + 20, y: s.dy + 4 });
