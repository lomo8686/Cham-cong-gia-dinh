/**
 * Chấm công gia đình — Code.gs (Google Apps Script)
 *
 * Cầu nối giữa web PWA và file Google Sheets chung của gia đình.
 * Web gửi JSON lên Web App này; script ghi vào 4 sheet:
 *   ChamCong  — chỉ THÊM dòng mới, không bao giờ ghi đè / xóa dòng cũ
 *   TongKet   — ghi lại toàn bộ (điểm từng người, tuần/tháng/tất cả)
 *   ThanhVien — ghi lại toàn bộ (6 thành viên cố định)
 *   LichLam   — ghi lại toàn bộ (lịch xoay 7 ngày)
 *
 * Cài đặt (xem README.md mục 3):
 *  1. Mở file Sheets chung > Extensions > Apps Script, dán toàn bộ file này.
 *  2. Deploy > New deployment > Web app > Execute as: Me,
 *     Who has access: Anyone (ai có link cũng gửi được — chỉ dùng trong nhà).
 *  3. Copy URL .../exec, dán vào tab Cài đặt của web, bấm "Đồng bộ ngay".
 */

// Tên sheet + tiêu đề cột. Đổi tên sheet ở đây thì nhớ đổi cả trong web.
var SHEETS = {
  ChamCong:  ['ID', 'Ngày', 'Giờ', 'Thành viên', 'Việc', 'Điểm'],
  TongKet:   ['Thành viên', 'Điểm tuần', 'Việc tuần', 'Điểm tháng', 'Việc tháng', 'Điểm tất cả', 'Việc tất cả'],
  ThanhVien: ['ID', 'Tên', 'Màu'],
  LichLam:   ['Ngày', 'Việc', 'Thành viên']
};

function doGet() {
  return json_({ ok: true, app: 'cham-cong-gia-dinh', message: 'Web App đang chạy. Gửi POST JSON để đồng bộ.' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var data = JSON.parse(e.postData.contents);
    if (!data || data.type !== 'sync') return json_({ ok: false, error: 'Payload phải có type = "sync".' });

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var added = appendCheckins_(ss, data.checkins || []);
    writeAll_(ss, 'ThanhVien', SHEETS.ThanhVien, (data.members || []).map(function (m) { return [m.id, m.name, m.color]; }));
    writeAll_(ss, 'LichLam', SHEETS.LichLam, flattenRotation_(data.rotation || []));
    writeAll_(ss, 'TongKet', SHEETS.TongKet, buildTongKet_(data));

    return json_({ ok: true, addedCheckins: added, syncedAt: new Date().toISOString() });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/** Chỉ thêm dòng mới: đọc ID đã có, bỏ qua check-in trùng ID. */
function appendCheckins_(ss, checkins) {
  var sheet = ensureSheet_(ss, 'ChamCong', SHEETS.ChamCong);
  var existing = {};
  var last = sheet.getLastRow();
  if (last > 1) {
    sheet.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { existing[r[0]] = true; });
  }
  var rows = [];
  checkins.forEach(function (c) {
    if (!c.id || existing[c.id]) return;
    var member = memberName_(c);
    var chore = choreName_(c);
    rows.push([c.id, c.date, c.time || '', member, chore, c.points || 0]);
    existing[c.id] = true;
  });
  if (rows.length) sheet.getRange(last + 1, 1, rows.length, rows[0].length).setValues(rows);
  return rows.length;
}

/** Ghi lại toàn bộ sheet (dùng cho TongKet / ThanhVien / LichLam — không phải ChamCong). */
function writeAll_(ss, name, headers, rows) {
  var sheet = ensureSheet_(ss, name, headers);
  sheet.clearContents();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  if (rows.length) sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  sheet.setFrozenRows(1);
}

function flattenRotation_(rotation) {
  var rows = [];
  rotation.forEach(function (day) {
    (day.assignments || []).forEach(function (a) { rows.push([day.date, a.choreName, a.memberName]); });
  });
  return rows;
}

function buildTongKet_(data) {
  var byId = {};
  (data.totals.all || []).forEach(function (t) { byId[t.memberId] = { all: t }; });
  (data.totals.week || []).forEach(function (t) { (byId[t.memberId] = byId[t.memberId] || {}).week = t; });
  (data.totals.month || []).forEach(function (t) { (byId[t.memberId] = byId[t.memberId] || {}).month = t; });
  return (data.members || []).map(function (m) {
    var r = byId[m.id] || {};
    var w = r.week || { points: 0, count: 0 }, mo = r.month || { points: 0, count: 0 }, a = r.all || { points: 0, count: 0 };
    return [m.name, w.points, w.count, mo.points, mo.count, a.points, a.count];
  });
}

function ensureSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  return sheet;
}

function memberName_(c) { return c.memberName || c.memberId || ''; }
function choreName_(c) { return c.choreName || c.choreId || ''; }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
