const { chromium } = require('playwright');
const assert = (c, m) => { if (!c) { console.log('FAIL:', m); process.exitCode = 1; } else console.log('ok:', m); };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://localhost:8765/');
  const act = async (a, extra = '') => { await p.click(`[data-act="${a}"]${extra}`); };
  await act('newGame');
  for (const n of ['Nhân', 'Dung', 'Thảo', 'Hạc']) { await p.fill('[data-inp="newName"]', n); await p.press('[data-inp="newName"]', 'Enter'); }
  await act('createGame'); await act('backList');
  await act('newGame');
  assert(await p.isVisible('text=Sử dụng tên cũ'), 'hỏi dùng tên cũ');
  await act('cbOk');
  assert((await p.$$('[data-inp="pname"]')).length === 4, 'điền lại 4 tên cũ');
  await act('setMode', '[data-v="limit"]'); await act('setBy', '[data-v="points"]');
  await p.fill('[data-inp="target"]', '20');
  await act('createGame');
  const G = () => p.evaluate(() => { const s = window.__gdb.S; return s.games.find(x => x.no === 2); });
  let g = await G(); const id = n => g.players.find(x => x.name === n).id;
  assert(g && g.mode.type === 'limit' && g.mode.target === 20, 'bàn Giới hạn 20 điểm');
  const quick = async order => { await act('addRound'); for (let i = 0; i < order.length; i++) await act('qRank', `[data-id="${id(order[i])}"][data-k="${i + 1}"]`); await act('saveRound'); };
  await quick(['Nhân', 'Dung', 'Thảo', 'Hạc']);
  assert(!(await p.isVisible('text=Về đích')), 'chưa đạt mục tiêu thì không báo');
  await quick(['Nhân', 'Dung', 'Thảo', 'Hạc']);
  assert(await p.isVisible('text=Về đích'), 'báo về đích khi Nhân đạt 24 ≥ 20');
  await act('cbCancel');
  await quick(['Nhân', 'Hạc', 'Thảo', 'Dung']);
  assert(!(await p.isVisible('text=Về đích')), 'không báo lặp cho người đã báo');
  // settings: add 5th player mid-game; delete button locked
  await act('settings');
  assert((await p.$$('#modal [data-act="delPlayer"]')).length === 0, 'khóa xóa người khi đã có ván');
  await p.fill('#modal [data-inp="newName"]', 'Lan'); await p.press('#modal [data-inp="newName"]', 'Enter');
  await act('saveSettings');
  g = await G();
  assert(g.players.length === 5 && g.rounds.every(r => !r.scores[g.players[4].id]), 'thêm người giữa bàn, ván cũ = 0');
  // tie: make Dung & Thảo equal? end game without eats
  await act('endGame'); await act('cbOk');
  g = await G();
  assert(g.status === 'ended' && !g.settled, 'kết thúc không có ăn cây thì bỏ qua chốt điểm');
  const rk = await p.evaluate(() => window.__gdb.ranking(window.__gdb.S.games.find(x => x.no === 2)));
  console.log(JSON.stringify(rk));
  await act('closeResult');
  await act('resume'); await act('cbOk');
  g = await G(); assert(g.status === 'playing', 'Chơi tiếp mở lại bàn');
  await act('backList');
  // filter only open
  await act('selStart'); await p.click('.card >> nth=1');
  const [dl] = await Promise.all([p.waitForEvent('download'), act('selExport')]);
  const path = await dl.path(); const txt = require('fs').readFileSync(path, 'utf8');
  assert(txt.charCodeAt(0) === 0xFEFF && /GhiDiemBai_\d{8}_\d{4}\.csv/.test(dl.suggestedFilename()), 'xuất CSV có BOM, tên file đúng: ' + dl.suggestedFilename());
  await act('selCancel');
  await act('info'); await p.screenshot({ path: 'tests/out/14-info.png' });
  assert(await p.isVisible('text=2 bàn'), 'thông tin dung lượng');
  console.log('ERRORS:', errs);
  await b.close();
})().catch(e => { console.log('CRASH', e.message); process.exit(1); });
