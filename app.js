'use strict';
/* Ghi điểm bài – web app ghi điểm Phỏm. Dữ liệu lưu trong localStorage của trình duyệt. */

const KEY = 'gdb.v1';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const sgn = n => (n > 0 ? '+' + n : String(n));
const MAX_PLAYERS = 10;

/* ---------- lưu trữ ---------- */
function blank() { return { games: [], seq: 0, lastPlayers: [], lastConfig: null, filter: { onlyOpen: false, sort: 'new' }, lastExportAt: null }; }
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && Array.isArray(d.games)) return Object.assign(blank(), d); } catch (e) { /* bỏ qua */ }
  return blank();
}
let S = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('Không lưu được dữ liệu: bộ nhớ trình duyệt đầy hoặc bị chặn'); }
}

/* ---------- trạng thái giao diện (không lưu) ---------- */
const ui = { view: 'list', gameId: null, select: false, selected: new Set(), mode: 'round', draft: null, rd: null, eat: null, cb: {} };
const G = () => S.games.find(g => g.id === ui.gameId);

/* ---------- tính toán ---------- */
const val = (r, pid) => (r.scores && r.scores[pid]) || 0;
function roundSum(g, r) { return g.players.reduce((a, p) => a + val(r, p.id), 0); }
function roundTotals(g) { const t = {}; g.players.forEach(p => { t[p.id] = g.rounds.reduce((a, r) => a + val(r, p.id), 0); }); return t; }
function eatTotals(g, filter) {
  const t = {}; g.players.forEach(p => { t[p.id] = 0; });
  (g.eats || []).filter(filter || (() => true)).forEach(e => { if (e.eater in t) t[e.eater] += e.points; if (e.victim in t) t[e.victim] -= e.points; });
  return t;
}
function finalTotals(g) { const a = roundTotals(g); if (!g.eat.on) return a; const b = eatTotals(g); const t = {}; g.players.forEach(p => { t[p.id] = a[p.id] + b[p.id]; }); return t; }
function rankLabel(k, n) { if (k === 1) return 'Nhất'; if (k === n) return 'Bét'; if (k === 2) return 'Nhì'; if (k === 3) return 'Ba'; return 'Hạng ' + k; }
function defaultRanks(n) { const r = [0]; for (let k = 2; k <= n; k++) r.push(-2 * (k - 1)); return r; }
function fixRanks(ranks, n) {
  const r = (ranks || [0]).slice(0, n); if (!r.length) r.push(0);
  while (r.length < n) r.push((r.length > 1 ? r[r.length - 1] : 0) - 2);
  return r;
}
function eatPoints(g, order) { const v = g.eat.values; return v[Math.min(order, 4) - 1]; }
function competitionRank(list, key) { return list.map(x => ({ ...x, rank: 1 + list.filter(y => y[key] > x[key]).length })); }

/* ---------- định dạng ---------- */
const pad = n => String(n).padStart(2, '0');
function fmtCard(ts) { const d = new Date(ts); let h = d.getHours(); const ap = h >= 12 ? 'CH' : 'SA'; h = h % 12 || 12; return `${pad(h)}:${pad(d.getMinutes())} ${ap}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; }
function fmtCsv(ts) { const d = new Date(ts); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function fmtFile(ts) { const d = new Date(ts); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`; }

/* ---------- toast, modal, confirm ---------- */
let toastTimer;
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button data-act="toastAction">${esc(action.label)}</button>` : '');
  ui.cb.toast = action ? action.fn : null;
  t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), action ? 5000 : 2600);
}
function openModal(html) { const m = $('#modal'); m.innerHTML = html; m.classList.remove('hidden'); }
function closeModal() { const m = $('#modal'); m.classList.add('hidden'); m.innerHTML = ''; ui.rd = null; ui.eat = null; ui.cb.ok = null; ui.cb.cancel = null; if (ui.diceTimer) { clearInterval(ui.diceTimer); ui.diceTimer = null; } }
function confirmBox({ title, text, ok = 'Đồng ý', cancel = 'Hủy', danger = false, onOk, onCancel }) {
  ui.cb.ok = onOk; ui.cb.cancel = onCancel;
  openModal(`<div class="sheet"><h2>${esc(title)}</h2>${text ? `<p class="hint" style="font-size:16px">${text}</p>` : ''}
    <div class="row" style="margin-top:14px"><button class="btn" data-act="cbCancel">${esc(cancel)}</button><button class="btn ${danger ? 'red' : 'blue'}" data-act="cbOk">${esc(ok)}</button></div></div>`);
}

/* ---------- render ---------- */
function render() {
  const app = $('#app');
  if (ui.view === 'list') app.innerHTML = viewList();
  else if (ui.view === 'new') app.innerHTML = viewConfig(true);
  else if (ui.view === 'board') app.innerHTML = viewBoard();
  else if (ui.view === 'result') { app.innerHTML = viewResult(); confetti(); }
}

function sortedGames() {
  let gs = S.games.slice();
  if (S.filter.onlyOpen) gs = gs.filter(g => g.status !== 'ended');
  gs.sort((a, b) => (S.filter.sort === 'new' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt));
  return gs;
}

function viewList() {
  const gs = sortedGames();
  const cards = gs.map(g => `
    <button class="card ${ui.selected.has(g.id) ? 'sel' : ''}" data-act="openGame" data-id="${g.id}">
      <div class="hd"><span class="badge">${g.no}</span><span class="time">${fmtCard(g.createdAt)}</span>${g.status === 'ended' ? '<span class="done">Đã kết thúc</span>' : ''}</div>
      <div class="names">${g.players.map(p => `<span>${esc(p.name)}</span>`).join('')}</div>
    </button>`).join('');
  const empty = S.games.length ? '<div class="empty">Không có bàn nào khớp bộ lọc.</div>'
    : '<div class="empty">Chưa có bàn nào.<br>Bấm <b>+</b> để mở bàn đầu tiên.</div>';
  const bottom = ui.select
    ? `<div class="selbar"><span>Đã chọn ${ui.selected.size}</span><div class="row"><button class="btn" data-act="selExport">Xuất CSV</button><button class="btn red" data-act="selDelete">Xóa</button><button class="btn" data-act="selCancel">Hủy</button></div></div>`
    : `${S.games.length ? '<button class="pill" data-act="selStart">☰ Chọn</button>' : ''}<button class="fab" data-act="newGame" aria-label="Tạo bàn">+</button>`;
  return `<header class="top"><button class="ic" data-act="info" aria-label="Thông tin"><i>i</i></button><h1>Ghi điểm bài</h1><button class="ic" data-act="filter" aria-label="Bộ lọc">☰</button></header>
    <main class="list">${gs.length ? cards : empty}</main>${bottom}`;
}

/* ---------- cấu hình bàn (tạo mới / cài đặt) ---------- */
function newDraft(useOld) {
  const c = S.lastConfig;
  const names = useOld ? S.lastPlayers.slice() : [];
  const n = Math.max(names.length, 4);
  return {
    players: names.map(nm => ({ id: null, name: nm })),
    showTotal: c ? c.showTotal : true, warnSum: c ? c.warnSum : true,
    mode: 'free', by: 'points', target: '',
    ranks: fixRanks(c ? c.ranks : defaultRanks(n), Math.max(n, c ? c.ranks.length : 0)), mom: c ? c.mom : -8, u: c ? c.u : 10,
    eatOn: c ? c.eatOn : true, eatValues: c ? c.eatValues.slice() : [1, 1, 2, 2], newName: '', err: ''
  };
}
function draftFromGame(g) {
  return {
    players: g.players.map(p => ({ id: p.id, name: p.name })), showTotal: g.showTotal, warnSum: g.warnSum,
    mode: g.mode.type, by: g.mode.by, target: g.mode.target || '', ranks: fixRanks(g.scoring.ranks, Math.max(g.players.length, g.scoring.ranks.length, 4)),
    mom: g.scoring.mom, u: g.scoring.u, eatOn: g.eat.on, eatValues: g.eat.values.slice(), newName: '', err: ''
  };
}

function viewConfig(isNew) {
  const d = ui.draft; const g = isNew ? null : G();
  const locked = g && g.rounds.length > 0;
  const n = Math.max(d.players.length, 4, d.ranks.length);
  const ranks = fixRanks(d.ranks, n);
  const cfgLabel = k => (k === 1 ? 'Nhất' : k === 2 ? 'Nhì' : k === 3 ? 'Ba' : 'Hạng ' + k);
  const chips = d.players.map((p, i) => `<div class="chip"><input value="${esc(p.name)}" data-inp="pname" data-i="${i}" maxlength="16" aria-label="Tên người chơi ${i + 1}">${locked && p.id ? '' : `<button class="minus" data-act="delPlayer" data-i="${i}" aria-label="Xóa">−</button>`}</div>`).join('');
  const rankRows = ranks.map((v, i) => i === 0
    ? `<span>${cfgLabel(1)}</span><span class="sub">tự tính = tổng điểm người thua</span>`
    : `<span>${cfgLabel(i + 1)}</span><input class="num" type="number" inputmode="numeric" value="${v}" data-inp="rank" data-i="${i}">`).join('');
  const eatRows = d.eatOn ? ['Cây thứ 1', 'Cây thứ 2', 'Cây thứ 3 (chốt)', 'Cây thứ 4 trở đi'].map((l, i) =>
    `<span>${l}</span><input class="num" type="number" inputmode="numeric" min="0" value="${d.eatValues[i]}" data-inp="eatv" data-i="${i}">`).join('') : '';
  const body = `
    <h3>NGƯỜI CHƠI</h3>
    <div class="chips">${chips}</div>
    ${d.players.length < MAX_PLAYERS ? `<div class="addrow"><input placeholder="Tên người chơi" value="${esc(d.newName)}" data-inp="newName" maxlength="16" enterkeyhint="done"><button class="btn" data-act="addPlayer">Thêm</button></div>` : '<p class="hint">Đã đủ 10 người chơi.</p>'}
    ${locked ? '<p class="hint">Bàn đã có ván nên không xóa được người chơi.</p>' : ''}
    <label class="field">Hiện tổng điểm khi chơi<span class="switch"><input type="checkbox" data-inp="showTotal" ${d.showTotal ? 'checked' : ''}><span></span></span></label>
    <h3>CHẾ ĐỘ CHƠI</h3>
    <div class="seg"><button class="${d.mode === 'free' ? 'on' : ''}" data-act="setMode" data-v="free">Tự do</button><button class="${d.mode === 'limit' ? 'on' : ''}" data-act="setMode" data-v="limit">Giới hạn</button></div>
    ${d.mode === 'free' ? '<p class="hint">Chế độ chơi tự do, không giới hạn gì cả :v</p>'
      : `<div class="row" style="justify-content:center;margin:8px 0"><div class="seg small" style="margin:0;width:150px"><button class="${d.by === 'points' ? 'on' : ''}" data-act="setBy" data-v="points">Điểm</button><button class="${d.by === 'rounds' ? 'on' : ''}" data-act="setBy" data-v="rounds">Ván</button></div><input class="num" type="number" inputmode="numeric" min="1" value="${esc(d.target)}" data-inp="target"><span>${d.by === 'points' ? 'điểm' : 'ván'}</span></div>
         <p class="hint">${d.by === 'points' ? 'Ai có tổng điểm đạt mục tiêu trước thì nhất.' : 'Đủ số ván thì báo để kết thúc.'} Có thể đổi chế độ sau khi tạo bàn.</p>`}
    <details class="adv" ${isNew ? '' : 'open'}><summary>Điểm mặc định & tùy chọn</summary>
      <div class="grid2">${rankRows}
        <span class="sub" style="grid-column:1/-1">Bét = hạng cuối theo số người của bàn (4 người: Bét là hạng 4).</span>
        <span>Móm</span><input class="num" type="number" inputmode="numeric" value="${d.mom}" data-inp="mom">
        <span>Ù: mỗi người trả</span><input class="num" type="number" inputmode="numeric" min="0" value="${d.u}" data-inp="u">
      </div>
      <label class="field dark">Cảnh báo tổng ván khác 0<span class="switch"><input type="checkbox" data-inp="warnSum" ${d.warnSum ? 'checked' : ''}><span></span></span></label>
      <label class="field dark">Tính điểm ăn cây<span class="switch"><input type="checkbox" data-inp="eatOn" ${d.eatOn ? 'checked' : ''}><span></span></span></label>
      ${d.eatOn ? `<div class="grid2">${eatRows}</div><p class="sub">Đếm riêng theo từng người ăn trong mỗi ván.</p>` : ''}
    </details>
    ${d.err ? `<p class="err">${esc(d.err)}</p>` : ''}`;
  if (isNew) {
    return `<div class="screen"><p class="lead">Nhập tên vào mới quẩy được<br>nha các bạn!</p><div class="panel">${body}
      <button class="btn pri block" style="margin-top:14px" data-act="createGame">Lên nóc nhà...</button></div>
      <div style="text-align:center;margin-top:18px"><button class="btn ghost" data-act="backList">Cho em lui</button></div></div>`;
  }
  return `<div class="sheet"><button class="x" data-act="closeModal">✕</button><h2>Cài đặt bàn</h2>${body}
    <div class="row" style="margin-top:12px"><button class="btn" data-act="closeModal">Hủy</button><button class="btn blue" data-act="saveSettings">Lưu</button></div></div>`;
}

function validateDraft(d, g) {
  d.players.forEach(p => { p.name = p.name.trim(); });
  if (d.players.some(p => !p.name)) return 'Tên người chơi không được để trống.';
  if (d.players.length < 2) return 'Cần ít nhất 2 người chơi.';
  if (d.players.length > MAX_PLAYERS) return 'Tối đa 10 người chơi.';
  const low = d.players.map(p => p.name.toLocaleLowerCase('vi'));
  if (new Set(low).size !== low.length) return 'Tên người chơi bị trùng.';
  if (d.mode === 'limit' && !(parseInt(d.target, 10) > 0)) return 'Nhập số mục tiêu cho chế độ Giới hạn.';
  if (g && g.mode.type === 'limit') { /* giữ nguyên */ }
  return '';
}
function applyDraft(g, d) {
  const old = new Map(g.players.map(p => [p.id, p]));
  g.players = d.players.map(p => (p.id && old.has(p.id) ? Object.assign(old.get(p.id), { name: p.name }) : { id: uid(), name: p.name }));
  g.showTotal = d.showTotal; g.warnSum = d.warnSum;
  g.mode = { type: d.mode, by: d.by, target: d.mode === 'limit' ? parseInt(d.target, 10) : null };
  g.scoring = { ranks: fixRanks(d.ranks, Math.max(g.players.length, d.ranks.length)).map(Number), mom: Number(d.mom) || 0, u: Math.abs(Number(d.u) || 0) };
  g.eat = { on: d.eatOn, values: d.eatValues.map(v => Math.abs(Number(v) || 0)) };
}

/* ---------- bảng điểm ---------- */
function viewBoard() {
  const g = G(); if (!g) { ui.view = 'list'; return viewList(); }
  const n = g.players.length;
  const mode = g.eat.on ? ui.mode : 'round';
  const tot = mode === 'round' ? roundTotals(g) : mode === 'eat' ? eatTotals(g) : finalTotals(g);
  const cols = `grid-template-columns:24px repeat(${n},minmax(${n > 5 ? 64 : 0}px,1fr))`;
  const head = `<div></div>` + g.players.map(p => `<div class="hcell"><div class="n">${esc(p.name)}</div>${g.showTotal ? `<div class="t">${tot[p.id]}</div>` : ''}</div>`).join('');
  const rows = g.rounds.map((r, i) => ({ r, no: i + 1 })).reverse().map(({ r, no }) => {
    const eats = (g.eats || []).filter(e => e.roundId === r.id);
    const et = mode !== 'round' ? eatTotals(g, e => e.roundId === r.id) : null;
    const cell = p => mode === 'round' ? val(r, p.id) : mode === 'eat' ? et[p.id] : val(r, p.id) + et[p.id];
    const flags = [r.flagged ? `⚠ lệch ${sgn(roundSum(g, r))}` : '', r.note ? '📝 ' + esc(r.note.slice(0, 24)) : '', eats.length ? `🃏 ${eats.length} lượt ăn` : ''].filter(Boolean);
    return `<div class="rline" data-act="editRound" data-id="${r.id}" data-lp="${r.id}"><div class="rno"><span>${no}</span></div>${g.players.map(p => `<div class="vcell">${cell(p)}</div>`).join('')}</div>${flags.length ? `<div class="rflags">${flags.join(' · ')}</div>` : ''}`;
  }).join('');
  const pending = (g.eats || []).filter(e => e.roundId === null).length;
  const blank = g.rounds.length ? '' : `<div class="blank">Trước khi đánh thì quay số chọn người chia bài nha!<br><br><button class="btn pri" data-act="dice">Quay nào!</button></div>`;
  const ended = g.status === 'ended';
  return `<div class="board">
    <div class="btop"><button class="ic sm" data-act="backList" aria-label="Quay lại">‹</button><button class="ic sm" data-act="settings" aria-label="Cài đặt">⚙</button>
      <div class="sp"><div class="cnt">${g.rounds.length}</div></div><button class="ic sm" data-act="chart" aria-label="Biểu đồ">📈</button><button class="ic sm" data-act="dice" aria-label="Quay số">🎲</button></div>
    ${g.eat.on ? `<div class="vmode"><div class="seg">${[['round', 'Điểm ván'], ['eat', 'Ăn cây'], ['total', 'Tổng']].map(([k, l]) => `<button class="${mode === k ? 'on' : ''}" data-act="setView" data-v="${k}">${l}</button>`).join('')}</div></div>` : ''}
    ${pending ? `<button class="pendline" data-act="eat">🃏 Ván ${g.rounds.length + 1} (đang đánh): ${pending} lượt ăn · chạm để xem</button>` : ''}
    <div class="tablewrap"><div class="grid" style="${cols}">${head}${rows}</div>${blank}</div>
    <nav class="bottombar">
      <button data-act="toggleTotal"><span class="i">${g.showTotal ? '🙈' : '👀'}</span>${g.showTotal ? 'Ẩn' : 'Hiện'}</button>
      <button data-act="addRound"><span class="i">➕</span>Thêm</button>
      ${g.eat.on ? '<button data-act="eat"><span class="i">🃏</span>Ăn cây</button>' : ''}
      ${ended ? '<button data-act="resume"><span class="i">▶️</span>Chơi tiếp</button><button data-act="showResult"><span class="i">🏆</span>Xếp hạng</button>'
        : '<button data-act="endGame"><span class="i">🏁</span>Kết thúc</button>'}
    </nav></div>`;
}

/* ---------- nhập ván ---------- */
function openRound(roundId, tab) {
  const g = G(); const r = roundId ? g.rounds.find(x => x.id === roundId) : null;
  const buf = {}; g.players.forEach(p => { const v = r ? val(r, p.id) : 0; buf[p.id] = v ? String(v) : ''; });
  ui.rd = { roundId, buf, sel: g.players[0].id, fresh: true, tab: 'quick', res: r ? restoreRes(g, r) : {}, note: r ? r.note || '' : '', noteOpen: false, u: null, uPayer: null, e: { eater: null, victim: null, order: 1, auto: true } };
  if (tab) ui.rd.tab = tab;
  ui.rd.uPayer = suggestPayer(g, roundId);
  renderRound();
}
/* giữ highlight xếp hạng khi sửa ván: dùng hạng đã lưu nếu điểm còn khớp, nếu không thì suy ra từ điểm */
function resScore(g, k) { const n = g.players.length; return k === 'mom' ? g.scoring.mom : fixRanks(g.scoring.ranks, n)[k - 1]; }
function restoreRes(g, r) {
  const res = {};
  if (r.res) {
    Object.entries(r.res).forEach(([pid, k]) => { if (k !== 1 && g.players.some(p => p.id === pid) && val(r, pid) === resScore(g, k)) res[pid] = k; });
    const w = Object.keys(r.res).find(pid => r.res[pid] === 1);
    if (w) { const loss = g.players.filter(p => p.id !== w).reduce((a, p) => a + (res[p.id] !== undefined ? val(r, p.id) : 0), 0); if (val(r, w) === -loss) res[w] = 1; }
    return res;
  }
  const n = g.players.length; const ranks = fixRanks(g.scoring.ranks, n); const used = new Set(); let winner = null;
  for (const p of g.players) {
    const v = val(r, p.id);
    if (v > 0) { if (winner) return {}; winner = p.id; continue; }
    if (v === g.scoring.mom) { res[p.id] = 'mom'; continue; }
    const k = ranks.findIndex((x, i) => i > 0 && x === v && !used.has(i + 1)) + 1;
    if (k < 2) return {};
    res[p.id] = k; used.add(k);
  }
  if (winner && roundSum(g, r) === 0) res[winner] = 1; else if (winner) return {};
  return res;
}
function suggestPayer(g, roundId) {
  const cnt = {}; (g.eats || []).filter(e => e.roundId === (roundId || null)).forEach(e => { cnt[e.victim] = (cnt[e.victim] || 0) + 1; });
  const p = Object.keys(cnt).find(k => cnt[k] >= 3); return p || null;
}
const bufVal = s => { const v = parseInt(s, 10); return isNaN(v) ? 0 : v; };
function renderRound() {
  const g = G(); const rd = ui.rd; if (!rd) return;
  const n = g.players.length;
  const no = rd.roundId ? g.rounds.findIndex(r => r.id === rd.roundId) + 1 : g.rounds.length + 1;
  const sum = g.players.reduce((a, p) => a + bufVal(rd.buf[p.id]), 0);
  const cells = g.players.map(p => `<button class="cell ${rd.sel === p.id ? 'on' : ''}" data-act="selCell" data-id="${p.id}"><div class="n">${esc(p.name)}</div><div class="v">${rd.buf[p.id] === '' ? 0 : esc(rd.buf[p.id])}</div></button>`).join('');
  const eats = (g.eats || []).filter(e => e.roundId === (rd.roundId || null)).sort((a, b) => a.createdAt - b.createdAt);
  let panel;
  if (rd.noteOpen) {
    panel = `<p class="hint">📝 Note lại cho khỏi cãi nhau nha!</p><textarea class="note" data-inp="note" maxlength="200">${esc(rd.note)}</textarea>
      <div class="row" style="margin-top:8px"><button class="btn" data-act="noteCancel">Hủy</button><button class="btn blue" data-act="noteDone">Xong</button></div>`;
  } else if (rd.tab === 'quick') {
    const opts = p => {
      const ks = []; for (let k = 1; k <= n; k++) ks.push(`<button class="opt ${rd.res[p.id] === k ? 'on' : ''}" data-act="qRank" data-id="${p.id}" data-k="${k}">${rankLabel(k, n)}</button>`);
      ks.push(`<button class="opt mom ${rd.res[p.id] === 'mom' ? 'on' : ''}" data-act="qRank" data-id="${p.id}" data-k="mom">Móm</button>`);
      return ks.join('');
    };
    const uOpts = g.players.map(p => `<button class="opt ${rd.u === p.id ? 'on' : ''}" data-act="uWin" data-id="${p.id}">${esc(p.name)}</button>`).join('');
    const payOpts = `<button class="opt ${!rd.uPayer ? 'on' : ''}" data-act="uPay" data-id="">Không đền</button>` + g.players.filter(p => p.id !== rd.u).map(p => `<button class="opt ${rd.uPayer === p.id ? 'on' : ''}" data-act="uPay" data-id="${p.id}">${esc(p.name)}</button>`).join('');
    panel = `<div class="quick">${g.players.map(p => `<div class="qrow"><span class="nm">${esc(p.name)}</span><div class="opts">${opts(p)}</div></div>`).join('')}
      <div class="ubox"><b>Ù</b> (mỗi người trả ${g.scoring.u}) – ai ù?<div class="opts">${uOpts}</div>
      ${rd.u ? `Đền:<div class="opts">${payOpts}</div><button class="btn blue block" data-act="uApply">Điền điểm Ù</button>` : ''}</div></div>`;
  } else if (rd.tab === 'eat') {
    panel = eatPanel(g, rd, eats);
  } else {
    panel = `<div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `<button data-act="key" data-k="${k}">${k}</button>`).join('')}<button data-act="key" data-k="pm">+/−</button><button data-act="key" data-k="0">0</button><button data-act="key" data-k="bs">⌫</button></div>`;
  }
  const nm = id => esc((g.players.find(p => p.id === id) || {}).name || '?');
  openModal(`<div class="sheet">
    <div class="mtitle"><button class="closebtn" data-act="closeModal" aria-label="Đóng">✕</button><h2>Ván ${no}</h2><button class="notebtn" data-act="noteOpen">${rd.note ? '📝 ghi chú' : '+ ghi chú'}</button></div>
    <div class="cells" style="${n > 4 ? 'grid-template-columns:1fr 1fr 1fr' : ''}">${cells}</div>
    <div class="sum ${sum !== 0 ? 'bad' : ''}">Tổng ván: ${sgn(sum)}</div>
    ${rd.noteOpen ? '' : `<div class="seg small"><button class="${rd.tab === 'quick' ? 'on' : ''}" data-act="rdTab" data-v="quick">Bấm nhanh</button><button class="${rd.tab === 'keys' ? 'on' : ''}" data-act="rdTab" data-v="keys">Bàn phím</button>${g.eat.on ? `<button class="${rd.tab === 'eat' ? 'on' : ''}" data-act="rdTab" data-v="eat">Ăn cây${eats.length ? ` (${eats.length})` : ''}</button>` : ''}</div>`}
    ${panel}
    ${rd.noteOpen ? '' : `<div class="actions"><button class="btn green" data-act="key" data-k="c">C</button><button class="btn blue" data-act="saveRound">👍</button></div>`}
    ${rd.roundId ? '<button class="btn block" style="margin-top:12px;color:#e0112b" data-act="delRound">Xóa ván này</button>' : ''}
  </div>`);
}
function quickRecalc() {
  const g = G(); const rd = ui.rd; const n = g.players.length; const ranks = fixRanks(g.scoring.ranks, n);
  let loss = 0; let winner = null;
  g.players.forEach(p => {
    const k = rd.res[p.id];
    if (k === 1) winner = p.id;
    else if (k === 'mom') { rd.buf[p.id] = String(g.scoring.mom); loss += g.scoring.mom; }
    else if (typeof k === 'number') { rd.buf[p.id] = String(ranks[k - 1]); loss += ranks[k - 1]; }
  });
  if (winner) rd.buf[winner] = String(-loss);
}

function cleanRes(res) { const o = {}; Object.keys(res || {}).forEach(k => { if (res[k] !== undefined) o[k] = res[k]; }); return o; }
function saveRound(force) {
  const g = G(); const rd = ui.rd;
  const scores = {}; g.players.forEach(p => { scores[p.id] = bufVal(rd.buf[p.id]); });
  const sum = Object.values(scores).reduce((a, b) => a + b, 0);
  if (Object.values(scores).every(v => v === 0)) { toast('Ván chưa có điểm'); return; }
  if (sum !== 0 && g.warnSum && !force) {
    const keep = rd; ui.cb.ok = () => { ui.rd = keep; saveRound(true); }; ui.cb.cancel = () => { ui.rd = keep; renderRound(); };
    openModal(`<div class="sheet"><h2>Tổng ván đang là ${sgn(sum)}</h2><p class="hint" style="font-size:16px">Lẽ ra phải bằng 0. Sửa lại hay vẫn lưu?</p>
      <div class="row"><button class="btn blue" data-act="cbCancel">Sửa lại</button><button class="btn" data-act="cbOk">Vẫn lưu</button></div></div>`);
    return;
  }
  const now = Date.now(); let isNew = false;
  if (rd.roundId) {
    const r = g.rounds.find(x => x.id === rd.roundId);
    Object.assign(r, { scores, res: cleanRes(rd.res), note: rd.note.trim(), flagged: sum !== 0, updatedAt: now });
  } else {
    const r = { id: uid(), scores, res: cleanRes(rd.res), note: rd.note.trim(), flagged: sum !== 0, createdAt: now, updatedAt: now };
    g.rounds.push(r); isNew = true;
    (g.eats || []).forEach(e => { if (e.roundId === null) e.roundId = r.id; });
  }
  save(); closeModal(); render();
  if (isNew) checkLimit(g);
}
function checkLimit(g) {
  if (g.mode.type !== 'limit' || g.status === 'ended') return;
  g.notified = g.notified || [];
  let msg = '';
  if (g.mode.by === 'points') {
    const t = roundTotals(g);
    const reached = g.players.filter(p => t[p.id] >= g.mode.target && !g.notified.includes(p.id));
    if (reached.length) { reached.forEach(p => g.notified.push(p.id)); msg = `Đã có người về đích: ${reached.map(p => `${esc(p.name)} (${t[p.id]} điểm)`).join(', ')}`; }
  } else if (g.rounds.length >= g.mode.target && !g.notified.includes('rounds')) {
    g.notified.push('rounds'); msg = `Đã đủ ${g.mode.target} ván.`;
  }
  if (!msg) return;
  save();
  confirmBox({ title: '🏁 Về đích!', text: msg + '<br>Kết thúc bàn luôn không?', ok: 'Kết thúc', cancel: 'Chơi tiếp', onOk: () => endFlow() });
}

/* ---------- ăn cây: nhập ngay trong ván ---------- */
function eatPanel(g, rd, eats) {
  const ps = g.players; const e = rd.e; const rid = rd.roundId || null;
  const nm = id => esc((ps.find(p => p.id === id) || {}).name || '?');
  if (e.eater && e.auto) {
    const i = ps.findIndex(p => p.id === e.eater);
    if (!e.victim || e.victim === e.eater) e.victim = ps[(i - 1 + ps.length) % ps.length].id;
    e.order = eats.filter(x => x.eater === e.eater).length + 1;
  }
  const net = eatTotals(g, x => x.roundId === rid);
  const victimCnt = {}; eats.forEach(x => { victimCnt[x.victim] = (victimCnt[x.victim] || 0) + 1; });
  const den = Object.keys(victimCnt).filter(k => victimCnt[k] >= 3);
  const pts = e.eater ? eatPoints(g, e.order) : 0;
  return `<div class="eatbox">
    <div class="enet">${ps.map(p => `<span class="${net[p.id] > 0 ? 'pos' : net[p.id] < 0 ? 'neg' : ''}">${esc(p.name)} <b>${sgn(net[p.id])}</b></span>`).join('')}</div>
    ${den.length ? `<p class="warn">⚠ ${den.map(nm).join(', ')} đã bị ăn ${den.map(k => victimCnt[k]).join('/')} cây: nếu có Ù thì đền.</p>` : ''}
    ${eats.length ? `<ol class="etl">${eats.map(x => `<li><span><b>${nm(x.eater)}</b> ăn <b>${nm(x.victim)}</b> · cây ${x.order}${x.order === 3 ? ' (chốt)' : ''} · ${x.points}đ</span><button data-act="delEat" data-id="${x.id}" aria-label="Xóa lượt ăn">✕</button></li>`).join('')}</ol>`
      : '<p class="sub" style="text-align:center">Ván này chưa có lượt ăn nào.</p>'}
    <p class="sub" style="margin-top:10px">Ai ăn?</p><div class="pickgrid sm">${ps.map(p => `<button class="pick ${e.eater === p.id ? 'on' : ''}" data-act="eatEater" data-id="${p.id}">${esc(p.name)}</button>`).join('')}</div>
    ${e.eater ? `<p class="sub" style="margin-top:8px">Bị ăn (mặc định người đánh trước):</p><div class="pickgrid sm">${ps.filter(p => p.id !== e.eater).map(p => `<button class="pick ${e.victim === p.id ? 'on' : ''}" data-act="eatVictim" data-id="${p.id}">${esc(p.name)}</button>`).join('')}</div>
      <p class="sub" style="margin-top:8px">Cây thứ (của ${nm(e.eater)} trong ván):</p><div class="row">${[1, 2, 3, 4].map(k => `<button class="opt ${Math.min(e.order, 4) === k ? 'on' : ''}" style="flex:1" data-act="eatOrder" data-k="${k}">${k === 3 ? '3 (chốt)' : k === 4 ? '4+' : k}</button>`).join('')}</div>
      <button class="btn blue block" style="margin-top:10px" data-act="eatSave">Ghi lượt ăn: ${nm(e.eater)} +${pts} · ${nm(e.victim)} −${pts}</button>` : ''}
    <p class="sub" style="margin-top:8px">Lượt ăn được lưu ngay vào ván này, không cần bấm 👍.</p></div>`;
}
function saveEat() {
  const g = G(); const rd = ui.rd; const e = rd.e; if (!e.eater || !e.victim || e.eater === e.victim) return;
  g.eats = g.eats || [];
  g.eats.push({ id: uid(), roundId: rd.roundId || null, eater: e.eater, victim: e.victim, order: e.order, points: eatPoints(g, e.order), createdAt: Date.now() });
  save(); rd.e = { eater: null, victim: null, order: 1, auto: true };
  rd.uPayer = rd.uPayer || suggestPayer(g, rd.roundId);
  render(); renderRound();
}

/* ---------- kết thúc, chốt điểm, xếp hạng ---------- */
function endFlow() {
  const g = G();
  confirmBox({
    title: 'Kết thúc', text: 'Một phát xong luôn. Tới luôn không?', ok: 'Tới đi', cancel: 'Chưa nghĩ',
    onOk: () => { if (g.eat.on && (g.eats || []).length) openSettle(); else finishGame(); }
  });
}
function openSettle() {
  const g = G(); const a = roundTotals(g); const b = eatTotals(g);
  const rows = g.players.map(p => ({ p, a: a[p.id], b: b[p.id], t: a[p.id] + b[p.id] })).sort((x, y) => y.t - x.t);
  openModal(`<div class="sheet"><h2>Chốt điểm</h2><p class="hint">Cấn trừ điểm ăn cây vào tổng điểm ván.</p>
    <table class="stbl"><tr><th>Người chơi</th><th>Điểm ván</th><th>Ăn cây</th><th>Tổng</th></tr>
    ${rows.map(r => `<tr><td>${esc(r.p.name)}</td><td>${r.a}</td><td>${sgn(r.b)}</td><td>${r.t}</td></tr>`).join('')}</table>
    <div class="row" style="margin-top:14px"><button class="btn" data-act="closeModal">Quay lại</button><button class="btn blue" data-act="settle">Chốt điểm</button></div></div>`);
}
function finishGame() {
  const g = G(); g.status = 'ended'; g.endedAt = Date.now(); g.settled = !!(g.eat.on && (g.eats || []).length);
  save(); closeModal(); ui.view = 'result'; render();
}

function titles(g) {
  const ps = g.players; const t = roundTotals(g); const out = [];
  if (!g.rounds.length) return out;
  const pick = (name, desc, score, better, fmt) => {
    const vals = ps.map(p => ({ p, v: score(p) })).filter(x => x.v !== null);
    if (!vals.length) return;
    const best = vals.reduce((m, x) => (better(x.v, m) ? x.v : m), vals[0].v);
    const who = vals.filter(x => x.v === best);
    out.push({ name, desc, who: who.map(x => x.p.name).join(', '), extra: fmt ? fmt(best) : '' });
  };
  const all = p => g.rounds.map(r => val(r, p.id));
  pick('👑 Đại gia', 'Cầm nhiều điểm nhất', p => t[p.id], (a, b) => a > b, v => `${v} điểm`);
  pick('🐒 Đồ nghèo khỉ', 'Người ra về tay trắng', p => t[p.id], (a, b) => a < b, v => `${v} điểm`);
  pick('💣 Kẻ hủy diệt', 'Ăn đậm nhất 1 ván', p => Math.max(...all(p)), (a, b) => a > b, v => `${sgn(v)} điểm`);
  pick('🩸 Thánh nhọ', 'Thua thảm nhất 1 ván', p => Math.min(...all(p)), (a, b) => a < b, v => `${v} điểm`);
  pick('🏧 Cây ATM', 'Bị trừ điểm nhiều ván nhất', p => all(p).filter(v => v < 0).length, (a, b) => a > b, v => `${v} ván`);
  pick('🎢 Tàu lượn siêu tốc', 'Phong độ thất thường nhất', p => { const a = all(p); const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.round(Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length) * 10) / 10; }, (a, b) => a > b, v => `độ lệch ${v}`);
  if (g.eat.on && (g.eats || []).length) {
    pick('🍽 Vua ăn cây', 'Ăn nhiều cây nhất', p => g.eats.filter(e => e.eater === p.id).length, (a, b) => a > b, v => `${v} cây`);
    pick('🎁 Mạnh Thường Quân', 'Bị ăn nhiều cây nhất', p => g.eats.filter(e => e.victim === p.id).length, (a, b) => a > b, v => `${v} cây`);
  }
  return out;
}
function ranking(g) {
  const t = g.settled ? finalTotals(g) : roundTotals(g);
  return competitionRank(g.players.map(p => ({ name: p.name, v: t[p.id] })), 'v').sort((a, b) => a.rank - b.rank);
}
const RANK_NAMES = ['🏆 VÔ ĐỊCH', '🥈 HẠNG NHÌ', '🥉 HẠNG BA', '🐢 HẠNG TƯ'];
function viewResult() {
  const g = G(); const rk = ranking(g); const tl = titles(g);
  return `<div class="result" id="result"><div class="swipe">Vuốt qua để xem danh hiệu</div>
    <div class="pages" id="pages">
      <div class="page"><h2>Bảng xếp hạng</h2>${rk.map(r => `<div class="rk"><div class="lb">${RANK_NAMES[r.rank - 1] || 'HẠNG ' + r.rank}</div><div class="vl">${esc(r.name)} ${r.v} điểm</div></div>`).join('')}
        ${g.settled ? '<p class="sub" style="text-align:center">Đã cấn trừ điểm ăn cây</p>' : ''}</div>
      <div class="page"><h2>🏆 Danh hiệu vui 🏆</h2>${tl.map(x => `<div class="ttl"><b>${x.name}</b><div>${esc(x.who)} <small>(${x.extra})</small></div><small>${x.desc}</small></div>`).join('') || '<p class="hint">Chưa có ván nào.</p>'}</div>
    </div>
    <div class="dots" id="dots"><i class="on"></i><i></i></div>
    <div class="row" style="z-index:2;width:100%;max-width:460px"><button class="btn blue" data-act="shareResult">Chia sẻ</button><button class="btn" data-act="closeResult">Đóng</button></div></div>`;
}
function confetti() {
  const box = $('#result'); if (!box) return;
  const colors = ['#ff3b5c', '#ffd166', '#06d6a0', '#118ab2', '#9b5de5', '#f15bb5'];
  for (let i = 0; i < 70; i++) {
    const s = document.createElement('i'); s.className = 'conf';
    s.style.left = Math.random() * 100 + '%'; s.style.background = colors[i % colors.length];
    s.style.animationDuration = 2.5 + Math.random() * 2.5 + 's'; s.style.animationDelay = Math.random() * 1.2 + 's';
    if (i % 3 === 0) s.style.borderRadius = '50%';
    box.appendChild(s);
  }
  const pages = $('#pages');
  pages.addEventListener('scroll', () => { const i = Math.round(pages.scrollLeft / pages.clientWidth); document.querySelectorAll('#dots i').forEach((d, k) => d.classList.toggle('on', k === i)); }, { passive: true });
}
async function shareResult() {
  const g = G(); const rk = ranking(g); const tl = titles(g);
  const W = 720; const H = 200 + rk.length * 70 + tl.length * 60;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  const grd = x.createLinearGradient(0, 0, W, H); grd.addColorStop(0, '#fbe0b5'); grd.addColorStop(1, '#ee8c96'); x.fillStyle = grd; x.fillRect(0, 0, W, H);
  x.fillStyle = '#fff'; x.fillRect(30, 30, W - 60, H - 60);
  x.textAlign = 'center'; x.fillStyle = '#e0405e'; x.font = 'bold 38px Georgia, serif'; x.fillText('Bảng xếp hạng', W / 2, 90);
  x.font = '18px sans-serif'; x.fillStyle = '#777'; x.fillText(fmtCard(g.createdAt), W / 2, 120);
  let y = 160;
  rk.forEach(r => { x.fillStyle = '#ef6b78'; x.fillRect(80, y, W - 160, 30); x.fillStyle = '#fff'; x.font = 'bold 18px sans-serif'; x.fillText(RANK_NAMES[r.rank - 1] || 'HẠNG ' + r.rank, W / 2, y + 21); x.fillStyle = '#222'; x.font = '20px sans-serif'; x.fillText(`${r.name}  ${r.v} điểm`, W / 2, y + 56); y += 70; });
  y += 10; x.fillStyle = '#e0405e'; x.font = 'bold 26px Georgia, serif'; x.fillText('Danh hiệu vui', W / 2, y); y += 36;
  tl.forEach(t => { x.fillStyle = '#e0405e'; x.font = 'bold 18px sans-serif'; x.fillText(t.name.replace(/^\S+\s/, ''), W / 2, y); x.fillStyle = '#222'; x.font = '17px sans-serif'; x.fillText(`${t.who} (${t.extra})`, W / 2, y + 24); y += 60; });
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const file = new File([blob], `XepHang_${fmtFile(g.createdAt)}.png`, { type: 'image/png' });
  await shareOrDownload(file);
}
async function shareOrDownload(file) {
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: file.name }); return true; }
  } catch (e) { if (e && e.name === 'AbortError') return false; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return true;
}

/* ---------- CSV ---------- */
const csvCell = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function gameCsv(g) {
  const L = []; const row = a => L.push(a.map(csvCell).join(','));
  row([`Ngày tạo: ${fmtCsv(g.createdAt)}`, g.status === 'ended' ? 'Đã kết thúc' : 'Đang chơi']);
  row(['Ván', ...g.players.map(p => p.name), 'Ghi chú']);
  g.rounds.forEach((r, i) => row([`Ván ${i + 1}`, ...g.players.map(p => val(r, p.id)), r.note || '']));
  const t = roundTotals(g); row(['Tổng', ...g.players.map(p => t[p.id]), '']);
  if (g.eat.on && (g.eats || []).length) {
    const nm = id => (g.players.find(p => p.id === id) || {}).name || '';
    const rno = id => { const i = g.rounds.findIndex(r => r.id === id); return i < 0 ? 'Đang đánh' : `Ván ${i + 1}`; };
    row(['Ăn cây']); row(['Ván', 'Người ăn', 'Người bị ăn', 'Cây thứ', 'Điểm']);
    g.eats.forEach(e => row([rno(e.roundId), nm(e.eater), nm(e.victim), e.order, e.points]));
    const b = eatTotals(g); row(['Tổng ăn cây', ...g.players.map(p => b[p.id]), '']);
    row(['Tổng sau cấn trừ', ...g.players.map(p => t[p.id] + b[p.id]), '']);
  }
  return L.join('\r\n');
}
async function exportCsv(games) {
  if (!games.length) { toast('Không có bàn nào để xuất'); return; }
  const txt = '﻿' + games.slice().sort((a, b) => b.createdAt - a.createdAt).map(gameCsv).join('\r\n\r\n') + '\r\n';
  const file = new File([txt], `GhiDiemBai_${fmtFile(Date.now())}.csv`, { type: 'text/csv' });
  const ok = await shareOrDownload(file);
  if (ok) { S.lastExportAt = Date.now(); save(); }
}

/* ---------- biểu đồ, quay số, thông tin, bộ lọc ---------- */
const PAL = ['#5b45d8', '#ec6b6b', '#13a36b', '#f29340', '#2b8fd6', '#c04fc0', '#8a6d3b', '#e0405e', '#4a5568', '#00a6a6'];
function openChart() {
  const g = G(); if (!g.rounds.length) { toast('Chưa có ván nào'); return; }
  const W = 420, H = 240, P = 30;
  const series = g.players.map(p => { let s = 0; return [0, ...g.rounds.map(r => (s += val(r, p.id)))]; });
  const all = series.flat(); const lo = Math.min(...all), hi = Math.max(...all) || 1;
  const X = i => P + (i / g.rounds.length) * (W - P - 10), Y = v => 10 + (hi - v) / (hi - lo || 1) * (H - 30);
  const lines = series.map((s, k) => `<polyline fill="none" stroke="${PAL[k % PAL.length]}" stroke-width="2" points="${s.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>`).join('');
  openModal(`<div class="sheet"><button class="x" data-act="closeModal">✕</button><h2>Điểm tích lũy</h2>
    <svg class="chart" viewBox="0 0 ${W} ${H}"><line x1="${P}" x2="${W - 10}" y1="${Y(0)}" y2="${Y(0)}" stroke="#bbb" stroke-dasharray="4 4"/><text x="4" y="${Y(hi) + 4}" font-size="11" fill="#777">${hi}</text><text x="4" y="${Y(lo)}" font-size="11" fill="#777">${lo}</text><text x="4" y="${Y(0) + 4}" font-size="11" fill="#777">0</text>${lines}<text x="${W - 10}" y="${H - 4}" font-size="11" fill="#777" text-anchor="end">Ván ${g.rounds.length}</text></svg>
    <div class="legend">${g.players.map((p, k) => `<span><i style="background:${PAL[k % PAL.length]}"></i>${esc(p.name)}</span>`).join('')}</div></div>`);
}
function openDice() {
  const g = G(); const ps = g.players;
  openModal(`<div class="sheet"><button class="x" data-act="closeModal">✕</button><h2>🎲 Ai chia bài?</h2><div class="dice" id="dice">…</div><button class="btn pri block" data-act="dice">Quay lại lần nữa</button></div>`);
  let k = 0; const end = Date.now() + 2000; const pick = Math.floor(Math.random() * ps.length);
  ui.diceTimer = setInterval(() => {
    const el = $('#dice'); if (!el) { clearInterval(ui.diceTimer); return; }
    if (Date.now() >= end) { clearInterval(ui.diceTimer); ui.diceTimer = null; el.innerHTML = `${esc(ps[pick].name)}<div class="sub" style="font-size:16px;font-weight:400">chia bài nha!</div>`; return; }
    el.textContent = ps[k++ % ps.length].name;
  }, 90);
}
function openInfo() {
  const n = S.games.length; const rounds = S.games.reduce((a, g) => a + g.rounds.length, 0);
  const kb = Math.round(new Blob([localStorage.getItem(KEY) || '']).size / 102.4) / 10;
  openModal(`<div class="sheet"><button class="x" data-act="closeModal">✕</button><h2>Ghi điểm bài</h2>
    <p class="hint">Dữ liệu chỉ lưu trong trình duyệt của máy này: ${n} bàn, ${rounds} ván, khoảng ${kb} KB.<br>
    Lần xuất CSV gần nhất: <b>${S.lastExportAt ? fmtCard(S.lastExportAt) : 'chưa xuất lần nào'}</b>.</p>
    <p class="hint">Xóa dữ liệu trình duyệt hoặc đổi máy sẽ mất các bàn chưa xuất. Nên xuất CSV và lưu vào Google Drive định kỳ.</p>
    <button class="btn blue block" data-act="exportAll">Xuất CSV tất cả bàn</button>
    <p class="sub" style="margin-top:14px">Cài lên màn hình chính: Safari bấm Chia sẻ → Thêm vào MH chính. Chrome/Edge bấm ⋮ → Cài đặt ứng dụng.</p></div>`);
}
function openFilter() {
  ui.ftmp = { ...S.filter };
  renderFilter();
}
function renderFilter() {
  const f = ui.ftmp;
  openModal(`<div class="sheet"><h2 style="color:#ec6b6b">BỘ LỌC</h2>
    <label class="field dark">Chỉ hiện bàn chưa kết thúc<span class="switch"><input type="checkbox" data-inp="fOpen" ${f.onlyOpen ? 'checked' : ''}><span></span></span></label>
    <h2 style="color:#ec6b6b;margin-top:16px">SẮP XẾP</h2>
    <div class="seg"><button class="${f.sort === 'new' ? 'on' : ''}" data-act="fSort" data-v="new">Mới nhất trước</button><button class="${f.sort === 'old' ? 'on' : ''}" data-act="fSort" data-v="old">Cũ nhất trước</button></div>
    <button class="btn pri block" style="margin-top:16px" data-act="fApply">Áp dụng</button>
    <div style="text-align:center;margin-top:8px"><button class="btn" style="background:none;color:#888" data-act="closeModal">Huỷ hoq đổi nữa</button></div></div>`);
}

/* ---------- hành động ---------- */
const A = {
  toastAction() { $('#toast').classList.add('hidden'); if (ui.cb.toast) ui.cb.toast(); },
  cbOk() { const f = ui.cb.ok; closeModal(); if (f) f(); },
  cbCancel() { const f = ui.cb.cancel; closeModal(); if (f) f(); },
  closeModal() { const wasSettings = ui.settingsOpen; ui.settingsOpen = false; closeModal(); if (wasSettings) render(); },
  info: openInfo, filter: openFilter,
  fSort(el) { ui.ftmp.sort = el.dataset.v; renderFilter(); },
  fApply() { S.filter = { ...ui.ftmp }; save(); closeModal(); render(); },
  exportAll() { exportCsv(S.games).then(() => openInfo()); },
  newGame() {
    const go = useOld => { ui.draft = newDraft(useOld); ui.view = 'new'; render(); window.scrollTo(0, 0); };
    if (S.lastPlayers.length) confirmBox({ title: 'Sử dụng tên cũ', text: 'Sử dụng tên cũ được điền lần cuối cùng?', ok: 'OK', cancel: 'Huỷ', onOk: () => go(true), onCancel: () => go(false) });
    else go(false);
  },
  backList() { ui.view = 'list'; ui.gameId = null; render(); },
  addPlayer() {
    const d = ui.draft; const nm = d.newName.trim(); if (!nm) return;
    if (d.players.length >= MAX_PLAYERS) { d.err = 'Tối đa 10 người chơi.'; }
    else if (d.players.some(p => p.name.trim().toLocaleLowerCase('vi') === nm.toLocaleLowerCase('vi'))) { d.err = 'Tên người chơi bị trùng.'; }
    else { d.players.push({ id: null, name: nm }); d.newName = ''; d.err = ''; d.ranks = fixRanks(d.ranks, Math.max(d.players.length, d.ranks.length)); }
    rerenderDraft(); const inp = document.querySelector('[data-inp="newName"]'); if (inp) inp.focus();
  },
  delPlayer(el) { const d = ui.draft; d.players.splice(+el.dataset.i, 1); rerenderDraft(); },
  setMode(el) { ui.draft.mode = el.dataset.v; rerenderDraft(); },
  setBy(el) { ui.draft.by = el.dataset.v; rerenderDraft(); },
  createGame() {
    const d = ui.draft; d.err = validateDraft(d, null); if (d.err) { rerenderDraft(); return; }
    S.seq = (S.seq || S.games.reduce((m, g) => Math.max(m, g.no), 0)) + 1;
    const g = { id: uid(), no: S.seq, createdAt: Date.now(), status: 'playing', rounds: [], eats: [], players: [] };
    applyDraft(g, d); S.games.push(g);
    S.lastPlayers = g.players.map(p => p.name);
    S.lastConfig = { showTotal: g.showTotal, warnSum: g.warnSum, ranks: g.scoring.ranks, mom: g.scoring.mom, u: g.scoring.u, eatOn: g.eat.on, eatValues: g.eat.values };
    save(); ui.gameId = g.id; ui.mode = 'round'; ui.view = 'board'; render();
  },
  openGame(el) {
    if (ui.select) { const id = el.dataset.id; ui.selected.has(id) ? ui.selected.delete(id) : ui.selected.add(id); render(); return; }
    ui.gameId = el.dataset.id; ui.mode = 'round'; ui.view = 'board'; render(); window.scrollTo(0, 0);
  },
  selStart() { ui.select = true; ui.selected.clear(); render(); },
  selCancel() { ui.select = false; ui.selected.clear(); render(); },
  selExport() { exportCsv(S.games.filter(g => ui.selected.has(g.id))); },
  selDelete() {
    const n = ui.selected.size; if (!n) return;
    confirmBox({ title: `Xóa ${n} bàn?`, text: 'Không khôi phục được. Nên xuất CSV trước khi xóa.', ok: 'Xóa', danger: true, onOk: () => { S.games = S.games.filter(g => !ui.selected.has(g.id)); save(); ui.select = false; ui.selected.clear(); render(); } });
  },
  settings() { ui.draft = draftFromGame(G()); ui.settingsOpen = true; openModal(viewConfig(false)); },
  saveSettings() {
    const g = G(); const d = ui.draft; d.err = validateDraft(d, g);
    if (d.err) { rerenderDraft(); return; }
    applyDraft(g, d); save(); ui.settingsOpen = false; closeModal(); render(); toast('Đã lưu cài đặt');
  },
  setView(el) { ui.mode = el.dataset.v; render(); },
  toggleTotal() { const g = G(); g.showTotal = !g.showTotal; save(); render(); },
  addRound() { openRound(null); },
  editRound(el) { if (ui.longPressed) { ui.longPressed = false; return; } openRound(el.dataset.id); },
  selCell(el) { ui.rd.sel = el.dataset.id; ui.rd.fresh = true; if (ui.rd.tab !== 'keys') ui.rd.tab = 'keys'; renderRound(); },
  rdTab(el) { ui.rd.tab = el.dataset.v; renderRound(); },
  key(el) {
    const rd = ui.rd; const k = el.dataset.k; let s = rd.buf[rd.sel] || '';
    if (k === 'c') { s = ''; rd.res[rd.sel] = undefined; }
    else if (k === 'bs') { s = s.slice(0, -1); if (s === '-') s = ''; }
    else if (k === 'pm') { s = rd.fresh ? '-' : s.startsWith('-') ? s.slice(1) : (s ? '-' + s : '-'); }
    else { if (rd.fresh) s = ''; if (s.replace('-', '').length < 4) s = (s === '0' ? '' : s) + k; }
    rd.fresh = false; rd.buf[rd.sel] = s; rd.res[rd.sel] = undefined; renderRound();
  },
  qRank(el) {
    const rd = ui.rd; const id = el.dataset.id; const k = el.dataset.k === 'mom' ? 'mom' : +el.dataset.k;
    if (rd.res[id] === k) { rd.res[id] = undefined; rd.buf[id] = ''; }
    else {
      if (k !== 'mom') Object.keys(rd.res).forEach(o => { if (o !== id && rd.res[o] === k) { rd.res[o] = undefined; rd.buf[o] = ''; } });
      rd.res[id] = k;
    }
    rd.u = null; quickRecalc(); renderRound();
  },
  uWin(el) { const rd = ui.rd; rd.u = rd.u === el.dataset.id ? null : el.dataset.id; if (rd.uPayer === rd.u) rd.uPayer = null; renderRound(); },
  uPay(el) { ui.rd.uPayer = el.dataset.id || null; renderRound(); },
  uApply() {
    const g = G(); const rd = ui.rd; const u = g.scoring.u; const n = g.players.length;
    g.players.forEach(p => { rd.buf[p.id] = p.id === rd.u ? String(u * (n - 1)) : rd.uPayer ? (p.id === rd.uPayer ? String(-u * (n - 1)) : '') : String(-u); });
    rd.res = {}; renderRound();
  },
  saveRound() { saveRound(false); },
  noteOpen() { ui.rd.noteOpen = true; ui.rd.noteBak = ui.rd.note; renderRound(); const t = $('textarea.note'); if (t) t.focus(); },
  noteCancel() { ui.rd.note = ui.rd.noteBak; ui.rd.noteOpen = false; renderRound(); },
  noteDone() { ui.rd.noteOpen = false; renderRound(); },
  delRound() {
    const g = G(); const id = ui.rd.roundId; const no = g.rounds.findIndex(r => r.id === id) + 1;
    const ne = (g.eats || []).filter(e => e.roundId === id).length;
    confirmBox({ title: `Xóa ván ${no}?`, text: ne ? `Xóa luôn ${ne} lượt ăn cây của ván này. Các ván sau sẽ được đánh số lại.` : 'Các ván sau sẽ được đánh số lại.', ok: 'Xóa', danger: true,
      onOk: () => { g.rounds = g.rounds.filter(r => r.id !== id); g.eats = (g.eats || []).filter(e => e.roundId !== id); save(); render(); }, onCancel: () => openRound(id) });
  },
  delEat(el) { const g = G(); g.eats = g.eats.filter(e => e.id !== el.dataset.id); save(); render(); renderRound(); },
  eat() { openRound(null, 'eat'); },
  eatEater(el) { const e = ui.rd.e; e.eater = el.dataset.id; e.auto = true; e.victim = null; renderRound(); },
  eatVictim(el) { ui.rd.e.victim = el.dataset.id; ui.rd.e.auto = false; renderRound(); },
  eatOrder(el) { ui.rd.e.order = +el.dataset.k; ui.rd.e.auto = false; renderRound(); },
  eatSave() { saveEat(); },
  endGame() { endFlow(); },
  settle() { finishGame(); },
  resume() { confirmBox({ title: 'Chơi tiếp?', text: 'Bàn sẽ quay về trạng thái Đang chơi. Khi kết thúc lần sau sẽ chốt điểm lại từ đầu.', ok: 'Chơi tiếp', onOk: () => { const g = G(); g.status = 'playing'; g.settled = false; g.endedAt = null; g.notified = []; save(); render(); } }); },
  showResult() { ui.view = 'result'; render(); },
  closeResult() { ui.view = 'board'; render(); },
  shareResult() { shareResult(); },
  chart: openChart, dice: openDice
};
function rerenderDraft() {
  if (ui.view === 'new') { const y = window.scrollY; render(); window.scrollTo(0, y); }
  else openModal(viewConfig(false));
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const f = A[el.dataset.act]; if (f) f(el, e);
});
document.addEventListener('input', e => {
  const el = e.target; const k = el.dataset && el.dataset.inp; if (!k) return;
  const d = ui.draft;
  switch (k) {
    case 'pname': d.players[+el.dataset.i].name = el.value; break;
    case 'newName': d.newName = el.value; break;
    case 'target': d.target = el.value; break;
    case 'rank': d.ranks[+el.dataset.i] = el.value === '' ? 0 : Number(el.value); break;
    case 'mom': d.mom = Number(el.value) || 0; break;
    case 'u': d.u = Number(el.value) || 0; break;
    case 'eatv': d.eatValues[+el.dataset.i] = Number(el.value) || 0; break;
    case 'note': ui.rd.note = el.value; break;
    default: break;
  }
});
document.addEventListener('change', e => {
  const el = e.target; const k = el.dataset && el.dataset.inp; if (!k) return;
  if (k === 'fOpen') { ui.ftmp.onlyOpen = el.checked; return; }
  const d = ui.draft; if (!d) return;
  if (k === 'showTotal' || k === 'warnSum') d[k] = el.checked;
  if (k === 'eatOn') { d.eatOn = el.checked; rerenderDraft(); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.inp === 'newName') { e.preventDefault(); A.addPlayer(); }
});
/* nhấn giữ dòng ván để xóa */
let lpTimer = null;
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('[data-lp]'); if (!el) return;
  lpTimer = setTimeout(() => {
    ui.longPressed = true; const g = G(); const id = el.dataset.lp; const no = g.rounds.findIndex(r => r.id === id) + 1;
    confirmBox({ title: `Xóa ván ${no}?`, text: 'Các ván sau sẽ được đánh số lại.', ok: 'Xóa', danger: true, onOk: () => { g.rounds = g.rounds.filter(r => r.id !== id); g.eats = (g.eats || []).filter(x => x.roundId !== id); save(); render(); }, onCancel: () => { ui.longPressed = false; } });
  }, 650);
});
['pointerup', 'pointercancel', 'pointermove'].forEach(t => document.addEventListener(t, ev => { if (t === 'pointermove' && Math.abs(ev.movementY) < 4) return; clearTimeout(lpTimer); }));
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' && !ui.rd && !ui.cb.ok) { A.closeModal(); } });

render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
window.__gdb = { get S() { return S; }, ui, A, roundTotals, eatTotals, finalTotals, gameCsv, titles, ranking };
