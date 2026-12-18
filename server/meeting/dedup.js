'use strict';
// 의존성 없는 '문자 2-gram 자카드' 중복 제거. 표현만 다른 같은 아이디어를 잡는다.
// 한계: 어휘가 전혀 다른 '의미상 중복'은 못 잡는다 → modes.ideas 의 선택적 LLM 판정 단계가 보완한다.

const normText = (s) => String(s || '').toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, '');

function bigrams(s) {
  const n = normText(s); const set = new Set();
  if (n.length < 2) { if (n) set.add(n); return set; }
  for (let i = 0; i < n.length - 1; i++) set.add(n.slice(i, i + 2));
  return set;
}
function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0; for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

const TITLE_T = 0.75; // 제목끼리 비슷하면 중복
const FULL_T = 0.58;  // 제목+설명 전체가 매우 비슷해도 중복

function prep(idea) {
  return { ...idea, _key: normText(idea.title), _tb: bigrams(idea.title), _fb: bigrams(`${idea.title} ${idea.desc || ''}`) };
}
function similar(a, b) {
  if (a._key && a._key === b._key) return 'exact';
  if (jaccard(a._tb, b._tb) >= TITLE_T) return 'title';
  if (a.desc && b.desc && jaccard(a._fb, b._fb) >= FULL_T) return 'full'; // 설명이 둘 다 있을 때만(없으면 제목 기준과 같아져 과하게 합쳐짐)
  return null;
}

// existing: 이미 채택된 아이디어[], incoming: 새 후보[] -> { kept, dropped:[{idea, of}] }
function dedupe(existing, incoming) {
  const pool = existing.map((e) => (e._tb ? e : prep(e)));
  const kept = []; const dropped = [];
  for (const raw of incoming) {
    if (!raw || !raw.title || normText(raw.title).length < 2) continue;
    const idea = prep(raw);
    const hit = pool.find((p) => similar(p, idea));
    if (hit) dropped.push({ idea: raw, of: hit.title });
    else { pool.push(idea); kept.push(idea); }
  }
  return { kept, dropped };
}

// 모델이 쓴 '번호. 제목 — 설명' 목록 파싱
function parseIdeas(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:\d{1,3}\s*[.)]|[-*•])\s*(.+)$/);
    if (!m) continue;
    let body = m[1].replace(/\*\*/g, '').replace(/`/g, '').trim();
    if (!body) continue;
    const split = body.match(/^(.{1,60}?)\s*(?:[—–]|\s-\s|:|：)\s*(.+)$/);
    const title = (split ? split[1] : body).trim().slice(0, 60);
    const desc = (split ? split[2] : '').trim().slice(0, 140);
    out.push({ title, desc });
  }
  return out;
}

module.exports = { dedupe, parseIdeas, normText, bigrams, jaccard, prep };
