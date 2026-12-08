/* Chấm công gia đình — app.js
   Thuần HTML/CSS/JS, không framework, không build step.
   Dữ liệu lưu ở máy (localStorage, key "chamcong.giadinh.v1") và
   đồng bộ lên Google Sheets qua Google Apps Script khi đã liên kết.
   Đọc theo 3 lớp: (1) dữ liệu mặc định + Store, (2) xoay việc,
   (3) render từng tab + đồng bộ. */

'use strict';

/* ================= 1. DỮ LIỆU MẶC ĐỊNH ================= */

var STORAGE_KEY = 'chamcong.giadinh.v1';
var ANCHOR_DATE = '2026-12-07'; // Thứ Hai, mốc bắt đầu chu kỳ xoay việc
var CUTOFF_HOUR = 21;           // Giờ chốt chấm công (chỉ để hiển thị/nhắc)

// Gia đình cố định đúng 6 người — KHÔNG có thêm/xóa thành viên.
// Muốn đổi tên thật: sửa ở tab Cài đặt, hoặc sửa name ở đây rồi tải lại.
var DEFAULT_MEMBERS = [
  { id: 'tv1', name: 'Thành viên 1', color: '#2563eb' },
  { id: 'tv2', name: 'Thành viên 2', color: '#db2777' },
  { id: 'tv3', name: 'Thành viên 3', color: '#059669' },
  { id: 'tv4', name: 'Thành viên 4', color: '#d97706' },
  { id: 'tv5', name: 'Thành viên 5', color: '#7c3aed' },
  { id: 'tv6', name: 'Thành viên 6', color: '#0891b2' }
];

// 4 việc, mỗi việc 10 điểm, mỗi việc một màu riêng — dùng nhất quán mọi nơi.
var DEFAULT_CHORES = [
  { id: 'phoi',    name: 'Phơi quần áo', color: '#2563eb', icon: 'shirt', points: 10 },
  { id: 'do-rac',  name: 'Đổ rác',       color: '#ea580c', icon: 'trash', points: 10 },
  { id: 'quet',    name: 'Quét nhà',     color: '#7c3aed', icon: 'broom', points: 10 },
  { id: 'rua-bat', name: 'Rửa bát',      color: '#0d9488', icon: 'dish',  points: 10 }
];

function defaultState() {
  return {
    version: 1,
    members: JSON.parse(JSON.stringify(DEFAULT_MEMBERS)),
    chores: JSON.parse(JSON.stringify(DEFAULT_CHORES)),
    // checkin: { id, date: 'YYYY-MM-DD', choreId, memberId, time: ISO, points }
    checkins: [],
    // overrides: { 'YYYY-MM-DD|choreId': memberId } — đổi người cho 1 ngày cụ thể
    overrides: {},
    selectedMemberId: 'tv1',
    sheetUrl: '',        // URL Web App Apps Script, dán ở tab Cài đặt
    lastSync: null,      // ISO string lần đồng bộ thành công gần nhất
    pendingSync: false   // true khi có dữ liệu chưa kịp gửi lên Sheets
  };
}

/* ================= 2. STORE (localStorage) ================= */

var store = {
  load: function () {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      var s = JSON.parse(raw);
      if (!s || !Array.isArray(s.members)) return defaultState();
      // Ép đúng 6 thành viên / 4 việc dù dữ liệu cũ có lệch
      s.members = s.members.slice(0, 6);
      while (s.members.length < 6) s.members.push(DEFAULT_MEMBERS[s.members.length]);
      s.chores = (s.chores || []).slice(0, 4);
      while (s.chores.length < 4) s.chores.push(DEFAULT_CHORES[s.chores.length]);
      s.checkins = s.checkins || [];
      s.overrides = s.overrides || {};
      return s;
    } catch (e) { return defaultState(); }
  },
  save: function (state) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* bộ nhớ đầy/khóa */ }
  }
};

/* ================= 3. NGÀY & XOAY VIỆC ================= */

// YYYY-MM-DD theo giờ địa phương (không dùng toISOString vì lệch múi giờ)
function toDateStr(d) {
  var m = String(d.getMonth() + 1).padStart(2, '0');
  var day = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + m + '-' + day;
}
function parseDate(s) {
  var p = s.split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}
function addDays(dateStr, n) {
  var d = parseDate(dateStr);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}
function daysBetween(a, b) { // b - a, theo ngày
  return Math.round((parseDate(b) - parseDate(a)) / 86400000);
}
function mondayOf(dateStr) {
  var d = parseDate(dateStr);
  var dow = (d.getDay() + 6) % 7; // Thứ Hai = 0
  d.setDate(d.getDate() - dow);
  return toDateStr(d);
}
function fmtDateVi(dateStr) {
  var d = parseDate(dateStr);
  var days = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  return days[d.getDay()] + ', ' + d.getDate() + '/' + (d.getMonth() + 1);
}

// Xoay việc: ngày d, việc thứ c giao cho thành viên (d + c) % 6.
// Sau 6 ngày, mỗi việc đã đi qua đủ 6 người; mỗi ngày có 2 người nghỉ.
function rotationForDate(dateStr, state) {
  var offset = daysBetween(ANCHOR_DATE, dateStr);
  return state.chores.map(function (chore, c) {
    var idx = ((offset + c) % 6 + 6) % 6;
    var key = dateStr + '|' + chore.id;
    var memberId = state.overrides[key] || state.members[idx].id;
    var member = state.members.find(function (m) { return m.id === memberId; }) || state.members[idx];
    return { chore: chore, member: member, overridden: !!state.overrides[key] };
  });
}
function weekRotation(mondayStr, state) {
  var out = [];
  for (var i = 0; i < 7; i++) {
    var date = addDays(mondayStr, i);
    out.push({ date: date, assignments: rotationForDate(date, state) });
  }
  return out;
}

/* ================= 4. CHẤM CÔNG & ĐIỂM ================= */

function findCheckin(state, dateStr, choreId) {
  return state.checkins.find(function (c) { return c.date === dateStr && c.choreId === choreId; });
}
function checkin(state, dateStr, choreId, memberId) {
  if (findCheckin(state, dateStr, choreId)) return null; // mỗi việc 1 lần/ngày
  var chore = state.chores.find(function (c) { return c.id === choreId; });
  if (!chore) return null;
  var rec = {
    id: 'ck_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
    date: dateStr, choreId: choreId, memberId: memberId,
    time: new Date().toISOString(), points: chore.points
  };
  state.checkins.push(rec);
  state.pendingSync = true;
  return rec;
}
function undoCheckin(state, dateStr, choreId) {
  var before = state.checkins.length;
  state.checkins = state.checkins.filter(function (c) { return !(c.date === dateStr && c.choreId === choreId); });
  if (state.checkins.length !== before) state.pendingSync = true;
  return state.checkins.length !== before;
}

// Tổng điểm từng người trong [from, to] (null = không giới hạn)
function totalsInRange(state, from, to) {
  var totals = {};
  state.members.forEach(function (m) { totals[m.id] = { member: m, points: 0, count: 0 }; });
  state.checkins.forEach(function (c) {
    if (from && c.date < from) return;
    if (to && c.date > to) return;
    if (totals[c.memberId]) { totals[c.memberId].points += c.points; totals[c.memberId].count += 1; }
  });
  return Object.values(totals).sort(function (a, b) { return b.points - a.points || b.count - a.count; });
}

/* ================= 5. ĐỒNG BỘ GOOGLE SHEETS ================= */

// Payload gửi lên Apps Script — đủ để Code.gs dựng lại toàn bộ bảng.
function buildSyncPayload(state, todayStr) {
  var monday = mondayOf(todayStr);
  return {
    type: 'sync',
    app: 'cham-cong-gia-dinh',
    syncedAt: new Date().toISOString(),
    members: state.members,
    chores: state.chores,
    // Ghi kèm tên để Sheets hiển thị tên thật, không chỉ mã tv1/phoi.
    checkins: state.checkins.map(function (c) {
      var m = state.members.find(function (x) { return x.id === c.memberId; }) || {};
      var ch = state.chores.find(function (x) { return x.id === c.choreId; }) || {};
      return Object.assign({}, c, { memberName: m.name || c.memberId, choreName: ch.name || c.choreId });
    }),
    totals: {
      week: totalsInRange(state, monday, addDays(monday, 6)).map(function (t) {
        return { memberId: t.member.id, name: t.member.name, points: t.points, count: t.count };
      }),
      month: totalsInRange(state, todayStr.slice(0, 7) + '-01', null).map(function (t) {
        return { memberId: t.member.id, name: t.member.name, points: t.points, count: t.count };
      }),
      all: totalsInRange(state, null, null).map(function (t) {
        return { memberId: t.member.id, name: t.member.name, points: t.points, count: t.count };
      })
    },
    rotation: weekRotation(monday, state).map(function (day) {
      return {
        date: day.date,
        assignments: day.assignments.map(function (a) {
          return { choreId: a.chore.id, choreName: a.chore.name, memberId: a.member.id, memberName: a.member.name };
        })
      };
    })
  };
}

// Dùng text/plain để tránh preflight CORS với Apps Script.
function syncToSheets(state, opts) {
  opts = opts || {};
  if (!state.sheetUrl) { setSyncStatus(state, 'Chưa liên kết Google Sheets.', 'error'); return Promise.resolve(false); }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    state.pendingSync = true; store.save(state);
    setSyncStatus(state, 'Đang ngoại tuyến — sẽ tự đồng bộ khi có mạng.', 'pending');
    return Promise.resolve(false);
  }
  setSyncStatus(state, 'Đang đồng bộ…', 'pending');
  var payload = buildSyncPayload(state, toDateStr(new Date()));
  return fetch(state.sheetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  }).then(function (res) {
    // Apps Script có thể trả opaque; cứ coi gửi thành công nếu không lỗi mạng.
    state.lastSync = new Date().toISOString();
    state.pendingSync = false;
    store.save(state);
    setSyncStatus(state, 'Đã đồng bộ lúc ' + new Date(state.lastSync).toLocaleString('vi-VN') + '.', 'ok');
    return true;
  }).catch(function (err) {
    state.pendingSync = true; store.save(state);
    setSyncStatus(state, 'Đồng bộ lỗi — đã lưu lại, sẽ thử lại sau. (' + err.message + ')', 'error');
    return false;
  });
}

/* ================= 6. ICON (SVG nội tuyến, tô màu theo việc) ================= */

var ICONS = {
  shirt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z"/></svg>',
  broom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 11 4 2l-2 2 9 9"/><path d="M14 11l6-6 2 2-6 6"/><path d="M14 13c1 1 3 1 4 0l2-2-3-3-2 2c-1 1-1 3 0 4z" transform="rotate(45 16 14)"/><path d="M5 21c-1-2 0-4 2-5l3-1 2 2-1 3c-1 2-3 3-6 1z"/></svg>',
  dish: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="8" rx="8" ry="3"/><path d="M4 8v2c0 4 3.5 7 8 7s8-3 8-7V8"/><path d="M12 17v3M8 21h8"/></svg>'
};
function iconSVG(chore) { return ICONS[chore.icon] || ICONS.dish; }
function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

/* ================= 7. RENDER (chỉ chạy trong trình duyệt) ================= */

var state = null;
var weekOffset = 0;   // 0 = tuần này, -1 = tuần trước…
var currentPeriod = 'week';

function $(id) { return document.getElementById(id); }
function toast(msg) {
  var t = $('toast'); t.textContent = msg; t.classList.add('show');
  setTimeout(function () { t.classList.remove('show'); }, 2500);
}
function setSyncStatus(s, msg, kind) {
  var el = $('sync-status'); if (el) el.textContent = msg;
  var dot = $('sync-dot'); if (dot) dot.className = 'sync-dot ' + (kind || '');
  if (s) { /* trạng thái hiển thị, không ghi đè lastSync ở đây */ }
}
function refreshSyncUI() {
  var dot = $('sync-dot');
  if (!dot) return;
  if (!state.sheetUrl) { dot.className = 'sync-dot'; setSyncStatus(state, 'Chưa liên kết Google Sheets.', 'error'); }
  else if (state.pendingSync) { dot.className = 'sync-dot pending'; setSyncStatus(state, 'Có dữ liệu chưa đồng bộ — bấm “Đồng bộ ngay”.', 'pending'); }
  else if (state.lastSync) { dot.className = 'sync-dot ok'; setSyncStatus(state, 'Đã đồng bộ lúc ' + new Date(state.lastSync).toLocaleString('vi-VN') + '.', 'ok'); }
  else { dot.className = 'sync-dot pending'; setSyncStatus(state, 'Đã liên kết — bấm “Đồng bộ ngay” để gửi lần đầu.', 'pending'); }
}

function renderToday() {
  var today = toDateStr(new Date());
  $('today-label').textContent = fmtDateVi(today) + ' • Giờ chốt ' + CUTOFF_HOUR + ':00';
  var sel = $('whoami');
  sel.innerHTML = state.members.map(function (m) {
    return '<option value="' + m.id + '"' + (m.id === state.selectedMemberId ? ' selected' : '') + '>' + esc(m.name) + '</option>';
  }).join('');
  var list = $('today-list');
  var rows = rotationForDate(today, state);
  var myJobs = rows.filter(function (r) { return r.member.id === state.selectedMemberId; });
  $('today-empty').classList.toggle('hidden', myJobs.length > 0);
  list.innerHTML = rows.map(function (r) {
    var done = findCheckin(state, today, r.chore.id);
    var isMine = r.member.id === state.selectedMemberId;
    var time = done ? new Date(done.time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '';
    var doer = done ? state.members.find(function (m) { return m.id === done.memberId; }) : null;
    return '<article class="chore-card' + (done ? ' done' : '') + '" style="--chore-color:' + r.chore.color + '">' +
      '<div class="chore-icon">' + iconSVG(r.chore) + '</div>' +
      '<div class="chore-body"><h3>' + esc(r.chore.name) + '</h3>' +
      '<p class="chore-meta">Người làm hôm nay: <strong>' + esc(r.member.name) + '</strong> • ' + r.chore.points + ' điểm' +
      (r.overridden ? ' • đã đổi người' : '') + '</p>' +
      '<div class="chore-actions">' +
      (done
        ? '<span class="done-time">✓ Đã làm xong lúc ' + time + ' (' + esc(doer ? doer.name : '') + ')</span>' +
          '<button class="btn" type="button" data-undo="' + r.chore.id + '">Hoàn tác</button>'
        : '<button class="btn primary" type="button" data-done="' + r.chore.id + '"' + (isMine ? '' : ' disabled') + '>Đã làm xong</button>' +
          (isMine ? '' : '<span class="hint">Không phải việc của bạn hôm nay</span>')) +
      '</div></div></article>';
  }).join('');
}

function renderWeek() {
  var monday = addDays(mondayOf(toDateStr(new Date())), weekOffset * 7);
  var sunday = addDays(monday, 6);
  $('week-label').textContent = fmtDateVi(monday) + ' – ' + fmtDateVi(sunday);
  var today = toDateStr(new Date());
  $('week-list').innerHTML = weekRotation(monday, state).map(function (day) {
    return '<div class="week-day' + (day.date === today ? ' today' : '') + '"><strong>' + fmtDateVi(day.date) + (day.date === today ? ' • hôm nay' : '') + '</strong>' +
      day.assignments.map(function (a) {
        var done = findCheckin(state, day.date, a.chore.id);
        return '<div class="week-row" style="--chore-color:' + a.chore.color + '">' +
          '<span class="dot"></span><span class="chore-name">' + esc(a.chore.name) + '</span>' +
          '<button class="assignee' + (done ? ' done' : '') + '" type="button" data-swap-date="' + day.date + '" data-swap-chore="' + a.chore.id + '" title="Chạm để đổi người">' + esc(a.member.name) + '</button></div>';
      }).join('') + '</div>';
  }).join('');
}

function renderLeaderboard() {
  var today = toDateStr(new Date());
  var monday = mondayOf(today);
  var range = currentPeriod === 'week' ? [monday, addDays(monday, 6)]
    : currentPeriod === 'month' ? [today.slice(0, 7) + '-01', null] : [null, null];
  var rows = totalsInRange(state, range[0], range[1]);
  $('leaderboard').innerHTML = rows.map(function (t, i) {
    return '<li><span class="rank">' + (i + 1) + '</span>' +
      '<span class="avatar" style="background:' + t.member.color + '">' + esc(t.member.name.trim().charAt(0) || '?') + '</span>' +
      '<span class="lb-name">' + esc(t.member.name) + '<br><span class="lb-count">' + t.count + ' việc đã làm</span></span>' +
      '<span class="lb-points">' + t.points + ' đ</span></li>';
  }).join('');
  var hist = state.checkins.slice().sort(function (a, b) { return b.time.localeCompare(a.time); }).slice(0, 30);
  $('history-list').innerHTML = hist.length ? hist.map(function (c) {
    var chore = state.chores.find(function (x) { return x.id === c.choreId; }) || {};
    var m = state.members.find(function (x) { return x.id === c.memberId; }) || {};
    return '<div class="history-row" style="--chore-color:' + (chore.color || '#888') + '"><span class="dot"></span>' +
      '<span><strong>' + esc(m.name || '?') + '</strong> — ' + esc(chore.name || '') + '</span>' +
      '<span style="margin-left:auto;color:var(--muted)">' + fmtDateVi(c.date) + ' ' + new Date(c.time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' • +' + c.points + 'đ</span></div>';
  }).join('') : '<p class="hint">Chưa có lần chấm công nào.</p>';
}

function renderSettings() {
  $('member-settings').innerHTML = state.members.map(function (m, i) {
    return '<div class="setting-row"><input type="color" value="' + m.color + '" data-member-color="' + i + '" aria-label="Màu của ' + esc(m.name) + '">' +
      '<input type="text" value="' + esc(m.name) + '" data-member-name="' + i + '" maxlength="30" aria-label="Tên thành viên ' + (i + 1) + '"></div>';
  }).join('');
  $('chore-settings').innerHTML = state.chores.map(function (c, i) {
    return '<div class="setting-row"><span class="chore-chip" style="--chore-color:' + c.color + '"><span class="dot"></span></span>' +
      '<input type="text" value="' + esc(c.name) + '" data-chore-name="' + i + '" maxlength="30" aria-label="Tên việc">' +
      '<input type="number" class="points" min="0" max="100" value="' + c.points + '" data-chore-points="' + i + '" aria-label="Điểm">' +
      '<input type="color" value="' + c.color + '" data-chore-color="' + i + '" aria-label="Màu việc"></div>';
  }).join('');
  var url = $('sheet-url');
  if (url && document.activeElement !== url) url.value = state.sheetUrl || '';
}

function renderAll() { renderToday(); renderWeek(); renderLeaderboard(); renderSettings(); refreshSyncUI(); }

function bindEvents() {
  document.querySelectorAll('.tabbtn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.tabbtn').forEach(function (b) { b.classList.remove('active'); });
      document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
      btn.classList.add('active');
      $('tab-' + btn.dataset.tab).classList.add('active');
      window.scrollTo({ top: 0 });
    });
  });
  $('whoami').addEventListener('change', function (e) {
    state.selectedMemberId = e.target.value; store.save(state); renderToday();
  });
  $('today-list').addEventListener('click', function (e) {
    var doneBtn = e.target.closest('[data-done]');
    var undoBtn = e.target.closest('[data-undo]');
    var today = toDateStr(new Date());
    if (doneBtn) {
      var rec = checkin(state, today, doneBtn.dataset.done, state.selectedMemberId);
      if (rec) { store.save(state); renderAll(); toast('Đã chấm công + ' + rec.points + ' điểm'); maybeSync(); }
    } else if (undoBtn) {
      if (undoCheckin(state, today, undoBtn.dataset.undo)) { store.save(state); renderAll(); toast('Đã hoàn tác'); maybeSync(); }
    }
  });
  $('week-prev').addEventListener('click', function () { weekOffset--; renderWeek(); });
  $('week-next').addEventListener('click', function () { weekOffset++; renderWeek(); });
  $('week-list').addEventListener('click', function (e) {
    var b = e.target.closest('[data-swap-date]');
    if (!b) return;
    var date = b.dataset.swapDate, choreId = b.dataset.swapChore;
    var key = date + '|' + choreId;
    var cur = rotationForDate(date, state).find(function (r) { return r.chore.id === choreId; }).member;
    var idx = state.members.findIndex(function (m) { return m.id === cur.id; });
    var next = state.members[(idx + 1) % state.members.length];
    state.overrides[key] = next.id;
    state.pendingSync = true;
    store.save(state); renderAll();
    toast('Đã đổi ' + fmtDateVi(date) + ' sang ' + next.name);
    maybeSync();
  });
  document.querySelectorAll('.seg').forEach(function (btn) {
    btn.addEventListener('click', function () {
      currentPeriod = btn.dataset.period;
      document.querySelectorAll('.seg').forEach(function (b) { b.classList.toggle('active', b === btn); });
      renderLeaderboard();
    });
  });
  $('member-settings').addEventListener('input', function (e) {
    var i;
    if (e.target.dataset.memberName !== undefined) { i = +e.target.dataset.memberName; state.members[i].name = e.target.value.trim() || ('Thành viên ' + (i + 1)); }
    if (e.target.dataset.memberColor !== undefined) { i = +e.target.dataset.memberColor; state.members[i].color = e.target.value; }
    store.save(state); renderToday(); renderLeaderboard(); renderWeek();
  });
  $('chore-settings').addEventListener('input', function (e) {
    var i;
    if (e.target.dataset.choreName !== undefined) { i = +e.target.dataset.choreName; state.chores[i].name = e.target.value.trim() || DEFAULT_CHORES[i].name; }
    if (e.target.dataset.chorePoints !== undefined) { i = +e.target.dataset.chorePoints; state.chores[i].points = Math.max(0, +e.target.value || 0); }
    if (e.target.dataset.choreColor !== undefined) { i = +e.target.dataset.choreColor; state.chores[i].color = e.target.value; }
    store.save(state); renderAll();
  });
  $('btn-save-sheet').addEventListener('click', function () {
    var url = $('sheet-url').value.trim();
    if (url && !/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) { toast('URL phải bắt đầu bằng https://script.google.com/…'); return; }
    state.sheetUrl = url; store.save(state); refreshSyncUI();
    toast(url ? 'Đã lưu liên kết Sheets' : 'Đã gỡ liên kết Sheets');
    if (url) syncToSheets(state);
  });
  $('btn-sync-now').addEventListener('click', function () { syncToSheets(state, { manual: true }); });
  $('btn-reset').addEventListener('click', function () {
    if (!confirm('Khôi phục về 6 thành viên và 4 việc mặc định? Lịch sử chấm công sẽ mất.')) return;
    state = defaultState(); store.save(state); renderAll(); toast('Đã khôi phục mặc định');
  });
  window.addEventListener('online', function () { if (state.pendingSync) syncToSheets(state); });
}

function maybeSync() { if (state.sheetUrl && typeof navigator !== 'undefined' && navigator.onLine) syncToSheets(state); }

function init() {
  state = store.load();
  renderAll();
  bindEvents();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* chạy không có SW vẫn được */ });
  }
  if (state.pendingSync) syncToSheets(state);
}

// Chỉ chạy trong trình duyệt; Node test sẽ gọi các hàm thuần bên dưới.
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', init);
}

/* Xuất hàm thuần để test bằng Node (không ảnh hưởng trình duyệt) */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { defaultState: defaultState, rotationForDate: rotationForDate, weekRotation: weekRotation, checkin: checkin, undoCheckin: undoCheckin, totalsInRange: totalsInRange, buildSyncPayload: buildSyncPayload, toDateStr: toDateStr, mondayOf: mondayOf, daysBetween: daysBetween };
}
if (typeof window !== 'undefined') {
  window.ChamCong = { rotationForDate: rotationForDate, weekRotation: weekRotation, totalsInRange: totalsInRange, buildSyncPayload: buildSyncPayload };
}
