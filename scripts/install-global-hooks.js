'use strict';
// 모든 프로젝트에서 사무실에 이벤트가 전달되도록 사용자 전역 설정(~/.claude/settings.json)에 훅을 넣는다.
//   node scripts/install-global-hooks.js            설치(이미 있으면 경로만 갱신)
//   node scripts/install-global-hooks.js --remove   제거
//   node scripts/install-global-hooks.js --dry-run  파일을 바꾸지 않고 결과만 출력
// 안전장치: 기존 설정은 보존, 바꾸기 전 백업(.bak-날짜) 생성, JSON 이 깨져 있으면 아무것도 하지 않고 중단.
const fs = require('fs');
const os = require('os');
const path = require('path');

const EVENTS = ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse',
  'PostToolUseFailure', 'SubagentStart', 'SubagentStop', 'Stop', 'Notification'];
// 슬래시 경로는 cmd·bash·node 모두에서 동작한다 (백슬래시는 bash 에서 깨질 수 있음)
const emit = path.resolve(__dirname, '..', 'hooks', 'emit.js').replace(/\\/g, '/');
const OURS = `node "${emit}"`;
const isOurs = (cmd) => typeof cmd === 'string' && /^node "[^"]*\/hooks\/emit\.js"$/.test(cmd.replace(/\\/g, '/'));

function run(argv, home) {
  const remove = argv.includes('--remove');
  const dry = argv.includes('--dry-run');
  const file = path.join(home, '.claude', 'settings.json');
  let cfg = {};
  let existed = false;
  if (fs.existsSync(file)) {
    existed = true;
    try { cfg = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
    catch (e) { return { ok: false, msg: `설정 파일을 JSON 으로 읽지 못해 아무것도 바꾸지 않았습니다: ${file}\n  (${e.message})` }; }
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return { ok: false, msg: '설정 파일 최상위가 객체가 아니어서 중단했습니다.' };
  }
  cfg.hooks = cfg.hooks && typeof cfg.hooks === 'object' ? cfg.hooks : {};
  let removed = 0, added = 0;
  for (const ev of Object.keys(cfg.hooks)) {
    if (!Array.isArray(cfg.hooks[ev])) continue;
    // 우리 훅만 제거(옛 경로 포함). 같은 그룹에 다른 사람의 훅이 있으면 그룹은 남긴다.
    cfg.hooks[ev] = cfg.hooks[ev].map((g) => {
      if (!g || !Array.isArray(g.hooks)) return g;
      const keep = g.hooks.filter((h) => { const mine = isOurs(h && h.command); if (mine) removed++; return !mine; });
      return keep.length ? { ...g, hooks: keep } : null;
    }).filter(Boolean);
    if (!cfg.hooks[ev].length) delete cfg.hooks[ev];
  }
  if (!remove) {
    for (const ev of EVENTS) {
      (cfg.hooks[ev] = cfg.hooks[ev] || []).push({ hooks: [{ type: 'command', command: OURS, async: true, timeout: 5 }] });
      added++;
    }
  }
  if (!Object.keys(cfg.hooks).length) delete cfg.hooks;
  const out = JSON.stringify(cfg, null, 2) + '\n';
  if (!dry) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (existed) fs.copyFileSync(file, `${file}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    fs.writeFileSync(file, out);
  }
  return { ok: true, file, added, removed, dry, out };
}

if (require.main === module) {
  const r = run(process.argv.slice(2), process.env.OFFICE_TEST_HOME || os.homedir());
  if (!r.ok) { console.error('\n  ✖ ' + r.msg + '\n'); process.exit(1); }
  console.log(`\n  ${r.dry ? '[미리보기] ' : ''}${r.file}`);
  console.log(`  훅 ${r.added}개 등록, 기존 사무실 훅 ${r.removed}개 정리${r.dry ? '' : ' (이전 설정은 .bak-날짜 로 백업)'}`);
  if (!r.dry && r.added) console.log('  → 이미 켜져 있는 Claude Code 는 껐다가 다시 켜야 적용됩니다.\n');
  if (r.dry) console.log('\n' + r.out);
}
module.exports = { run, isOurs };
