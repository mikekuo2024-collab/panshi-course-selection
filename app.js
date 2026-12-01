let JUDGE = null, IMPORT = null, TOKEN = null, USER = null, SDATA = null, ADATA = null, ADMIN_DIRTY = false, TABLE = null, changeId = null;
const COURSES = {};
const DAYS = ['週一', '週二', '週三', '週四', '週五', '週六', '週日'];
const ROLE_NAME = { student: '學生', teacher: '教師', admin: '管理者' };
const SYS = '新竹市磐石高中夜間及週六多元課程選課系統';
const $ = id => document.getElementById(id);
let SETTINGS = { label: '' };

/* ================= 學年度、學期抬頭 ================= */
function applySettings(st) {
  SETTINGS = st;
  $('termLabel').textContent = st.label;
  document.title = SYS + (st.label ? '｜' + st.label : '');
  if (ADATA) ADATA.term = st.label;
}

window.addEventListener('load', async () => {
  const st = await run('getSettings');
  if (st) applySettings(st);
});

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 呼叫 Apps Script API。不設 Content-Type（預設 text/plain），避免 CORS 預檢請求 */
async function call(fn, ...args) {
  if (!window.GAS_URL || GAS_URL.indexOf('/exec') < 0) throw new Error('尚未設定後端網址（config.js 的 GAS_URL）');
  let resp;
  try {
    resp = await fetch(GAS_URL, { method: 'POST', body: JSON.stringify({ fn: fn, args: args }) });
  } catch (e) {
    throw new Error('無法連線到後端，請檢查網路或 Apps Script 部署設定');
  }
  let out;
  try { out = await resp.json(); }
  catch (e) { throw new Error('後端回應格式錯誤，請確認 Apps Script 已部署為「任何人」可存取'); }
  if (!out.ok) throw new Error(out.error);
  return out.data;
}

/** 呼叫後端；失敗時顯示訊息並回傳 undefined */
async function run(fn, ...args) {
  $('busy').classList.remove('hidden');
  try { return await call(fn, ...args); }
  catch (e) { msg(e && e.message ? e.message : String(e), 'error'); return undefined; }
  finally { $('busy').classList.add('hidden'); }
}

function msg(text, type) {
  const m = $('msg');
  m.textContent = text;
  m.className = 'msg no-print ' + (type || 'info');
  setTimeout(() => { if (m.textContent === text) m.classList.add('hidden'); }, type === 'error' ? 15000 : 5000);
}

function show(viewId) {
  document.querySelectorAll('main > section').forEach(s => s.classList.add('hidden'));
  $(viewId).classList.remove('hidden');
}

function subShow(viewId, subId) {
  document.querySelectorAll('#' + viewId + ' .sub').forEach(s => s.classList.add('hidden'));
  $(subId).classList.remove('hidden');
  window.scrollTo(0, 0);
}

function checked(name) {
  const el = document.querySelector('input[name="' + name + '"]:checked');
  return el ? el.value : '';
}

/* ================= 登入 ================= */

function hidePwd() {
  $('pwdBox').classList.add('hidden');
  $('loginPwd').value = '';
}

async function doLogin() {
  const id = $('loginId').value.trim();
  if (!id) return msg('請輸入 ID', 'error');
  const pwdShown = !$('pwdBox').classList.contains('hidden');
  const pwd = $('loginPwd').value;
  if (pwdShown && !pwd) return msg('請輸入密碼', 'error');
  const u = await run('login', id, pwdShown ? pwd : '');
  $('loginPwd').value = '';
  if (!u) return;
  if (u.needPassword) {
    $('pwdBox').classList.remove('hidden');
    $('loginPwd').focus();
    return msg('管理者請輸入密碼', 'info');
  }
  USER = u;
  TOKEN = u.token || null;
  hidePwd();
  $('userName').textContent = u.name + '（' + ROLE_NAME[u.role] + '）';
  $('userbar').classList.remove('hidden');
  if (u.role === 'student') loadStudent('s-home');
  else if (u.role === 'teacher') loadTeacher();
  else loadAdmin('ad-home');
}

function logout() {
  if (TOKEN) call('logoutAdmin', TOKEN).catch(() => {});
  TOKEN = USER = SDATA = ADATA = null;
  hidePwd();
  $('loginId').value = '';
  $('userbar').classList.add('hidden');
  show('v-login');
}

/* ================= 學生 ================= */

async function loadStudent(sub) {
  const d = await run('getStudentData', USER.id);
  if (!d) return;
  SDATA = d;
  show('v-student');
  renderStudentHome();
  renderEdit();
  subShow('v-student', sub);
}

function backHome() { subShow('v-student', 's-home'); }

function infoTable(s) {
  return '<table class="info">' +
    '<tr><th>學號</th><td>' + esc(s.id) + '</td><th>姓名</th><td>' + esc(s.name) + '</td></tr>' +
    '<tr><th>班級</th><td>' + esc(clsLabel(s.classId, s.className)) + '</td><th>導師</th><td>' + esc(s.tutor) + '</td></tr>' +
    '<tr><th>email</th><td colspan="3">' + (s.email ? esc(s.email) : '<span class="muted">未填寫</span>') + '</td></tr></table>';
}

function enrollRows(list, actions) {
  let total = 0;
  const rows = list.map(e => {
    const c = e.course || { name: '（課程已刪除）', fee: 0, charged: false, status: '—' };
    if (c.charged) total += c.fee;
    return '<tr><td>' + esc(c.week) + '</td><td>' + esc(c.name) + '</td><td>' + esc(c.teacher) + '</td><td>' +
      esc(c.room) + '</td><td class="num">' + (c.charged ? c.fee : '<s>' + c.fee + '</s> 不計') + '</td><td>' +
      (c.status === '未開班' ? '<b style="color:#c0392b">未開班</b>' : esc(statusText(c))) + '</td>' +
      (actions ? '<td><button class="small" onclick="startChange(\'' + esc(e.enrollId) + '\')">更改</button> ' +
        '<button class="small danger" onclick="delEnroll(\'' + esc(e.enrollId) + '\')">刪除</button></td>' : '') + '</tr>';
  }).join('');
  return '<table><tr><th>開課時間</th><th>課程名稱</th><th>授課教師</th><th>地點</th><th class="num">學費</th><th>開班</th>' +
    (actions ? '<th>操作</th>' : '') + '</tr>' + rows +
    '<tr><td colspan="4" class="num">學費合計（不含未開班）</td><td class="num">' + total + '</td><td colspan="' + (actions ? 2 : 1) + '"></td></tr></table>';
}

function renderStudentHome() {
  $('s-info').innerHTML = infoTable(SDATA.student);
  $('s-list').innerHTML = SDATA.enrolls.length ? enrollRows(SDATA.enrolls, false) : '<p>尚未選課</p>';
}

/* --- 基本資料 --- */
function openProfile() {
  const s = SDATA.student;
  $('p-id').textContent = s.id;
  $('p-name').textContent = s.name;
  $('p-class').textContent = clsLabel(s.classId, s.className);
  $('p-email').value = s.email;
  subShow('v-student', 's-profile');
}

async function saveEmail() {
  const r = await run('updateEmail', USER.id, $('p-email').value.trim());
  if (r === undefined) return;
  msg(r, 'ok');
  loadStudent('s-home');
}

/* --- 課程單選清單（新增與更改共用） --- */
function courseRadios(list, name, currentId) {
  COURSES[name] = list;
  if (!list.length) return '<p>此時段沒有開課</p>';
  return list.map(c => {
    const off = c.full && c.id !== currentId;
    return '<label class="radio' + (off ? ' disabled' : '') + '"><input type="radio" name="' + name + '" value="' + esc(c.id) + '"' +
      (off ? ' disabled' : '') + (c.id === currentId ? ' checked' : '') + ' onchange="pickCourse(\'' + name + '\')"> ' +
      esc(c.name) + '｜' + esc(c.teacher) + '｜' + esc(c.room) + '｜學費 ' + c.fee + ' 元｜已選 ' + c.count + '/' + (c.cap || '不限') +
      (c.full ? '（額滿）' : '') + '</label>';
  }).join('');
}

function pickCourse(name) {
  const c = (COURSES[name] || []).find(x => x.id === checked(name));
  $(name + '-detail').innerHTML = c ? '課程名稱：<b>' + esc(c.name) + '</b>　學費：<b>' + c.fee + ' 元</b>' : '';
  if (name === 'addc') $('a-confirm').disabled = !c;
}

/* --- 新增選課 --- */
function openAdd() {
  $('a-week').innerHTML = '<option value="">-- 請選擇選課時間（星期）--</option>' +
    SDATA.weeks.map(w => '<option>' + esc(w) + '</option>').join('');
  $('a-courses').innerHTML = '';
  $('addc-detail').innerHTML = '';
  $('a-confirm').disabled = true;
  subShow('v-student', 's-add');
}

async function onWeek() {
  const w = $('a-week').value;
  $('a-courses').innerHTML = '';
  $('addc-detail').innerHTML = '';
  $('a-confirm').disabled = true;
  if (!w) return;
  const r = await run('getCoursesByWeek', USER.id, w, '');
  if (!r) return;
  $('a-courses').innerHTML = r.conflict ? '<p class="warn">⚠ ' + esc(r.message) + '</p>' : courseRadios(r.courses, 'addc');
}

async function confirmAdd() {
  const v = checked('addc');
  if (!v) return;
  const r = await run('addEnrollment', USER.id, v);
  if (r === undefined) return;
  msg(r, 'ok');
  loadStudent('s-home');
}

/* --- 選課內容編輯 --- */
function openEdit() { renderEdit(); subShow('v-student', 's-edit'); }

function renderEdit() {
  $('e-info').innerHTML = infoTable(SDATA.student);
  $('e-list').innerHTML = SDATA.enrolls.length ? enrollRows(SDATA.enrolls, true) : '<p>尚未選課</p>';
  $('e-change').innerHTML = '';
}

async function startChange(enrollId) {
  const e = SDATA.enrolls.find(x => x.enrollId === enrollId);
  if (!e || !e.course) return;
  const r = await run('getCoursesByWeek', USER.id, e.course.week, enrollId);
  if (!r) return;
  changeId = enrollId;
  $('e-change').innerHTML = '<div class="card"><h3>更改「' + esc(e.course.week) + '」的課程</h3>' +
    (r.conflict ? '<p class="warn">⚠ ' + esc(r.message) + '</p>' : courseRadios(r.courses, 'chgc', e.course.id)) +
    '<div id="chgc-detail" class="detail"></div><div class="actions"><button onclick="confirmChange()">確認更改</button> ' +
    '<button class="secondary" onclick="$(\'e-change\').innerHTML=\'\'">取消</button></div></div>';
  pickCourse('chgc');
}

async function confirmChange() {
  const v = checked('chgc');
  if (!v) return msg('請選擇課程', 'error');
  const r = await run('changeEnrollment', USER.id, changeId, v);
  if (r === undefined) return;
  msg(r, 'ok');
  loadStudent('s-edit');
}

async function delEnroll(enrollId) {
  if (!confirm('確定刪除這筆選課？')) return;
  const r = await run('deleteEnrollment', USER.id, enrollId);
  if (r === undefined) return;
  msg(r, 'ok');
  loadStudent('s-edit');
}

async function sendMail() {
  if (!SDATA.student.email) return msg('請先在「基本資料維護」填寫 email', 'error');
  const r = await run('sendConfirmEmail', USER.id);
  if (r !== undefined) msg(r, 'ok');
}

/* ================= 教師 ================= */

async function loadTeacher() {
  const d = await run('getTeacherData', USER.id);
  if (!d) return;
  show('v-teacher');
  $('t-courses').innerHTML = d.courses.length ? d.courses.map(c =>
    '<details><summary>' + esc(c.week) + '｜' + esc(c.name) + '｜' + esc(c.room) + '｜已選 ' + c.count + '/' + (c.cap || '不限') +
    '｜' + (c.open ? '確認開班' : '尚未確認') + '</summary>' +
    (c.roster.length ? '<table><tr><th>學號</th><th>姓名</th><th>班級</th></tr>' +
      c.roster.map(s => '<tr><td>' + esc(s.id) + '</td><td>' + esc(s.name) + '</td><td>' + esc(clsLabel(s.classId, s.className)) + '</td></tr>').join('') +
      '</table>' : '<p>尚無學生選課</p>') + '</details>').join('') : '<p>目前沒有授課課程</p>';
  $('t-classes').innerHTML = d.classes.length ? d.classes.map(cl =>
    '<h3>' + esc(clsLabel(cl.classId, cl.className)) + '</h3><table><tr><th>學號</th><th>姓名</th><th>已選課程</th></tr>' +
    cl.students.map(s => '<tr><td>' + esc(s.id) + '</td><td>' + esc(s.name) + '</td><td>' +
      (s.courses.length ? s.courses.map(esc).join('<br>') : '<span class="muted">未選課</span>') + '</td></tr>').join('') +
    '</table>').join('') : '<p>非導師或無導師班資料</p>';
}

/* ================= 後台 ================= */

async function loadAdmin(tab) {
  const d = await run('getAdminData', TOKEN);
  if (!d) return;
  ADATA = d;
  ADMIN_DIRTY = false;
  show('v-admin');
  $('r-course').innerHTML = '<option value="">全部課程</option>' +
    d.courses.map(c => '<option value="' + esc(c.id) + '">' + esc(c.week + ' ' + c.name) + '</option>').join('');
  document.querySelectorAll('.classSel').forEach(sel => {
    sel.innerHTML = '<option value="">全部班級</option>' +
      d.classes.map(c => '<option value="' + esc(c.id) + '">' + esc(clsLabel(c.id, c.name)) + '</option>').join('');
  });
  adminTab(tab);
}

function adminTab(id) {
  if (ADMIN_DIRTY && id !== 'ad-data') return loadAdmin(id);
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
  subShow('v-admin', id);
  ({ 'ad-stats': renderStats, 'ad-data': loadTable, 'ad-report': renderReport,
     'ad-roster': renderRoster, 'ad-notice': renderNotice, 'ad-consent': renderConsent, 'ad-setting': renderSetting, 'ad-judge': renderJudge, 'ad-reselect': renderReselect, 'ad-home': () => {}, 'ad-unsel': renderUnsel })[id]();
}

function renderSetting() {
  $('st-year').value = SETTINGS.year || '';
  $('st-term').value = SETTINGS.term || '1';
  $('st-min').value = SETTINGS.minOpen || '';
}

async function saveSetting() {
  const st = await run('saveSettings', TOKEN, $('st-year').value.trim(), $('st-term').value, $('st-min').value.trim());
  if (!st) return;
  applySettings(st);
  msg('已更新：' + st.label + (st.minOpen ? '，開班最低人數 ' + st.minOpen + ' 人' : ''), 'ok');
}

/** 班級顯示：「101 汽車一甲」 */
function clsLabel(id, name) { return (id || '') + (name ? ' ' + name : ''); }

/** 開班狀態文字 */
function statusText(c) { return c.status || (c.open ? '已開班' : '待確認'); }

function sum(list, f) { return list.reduce((t, x) => t + f(x), 0); }

function courseTable(list) {
  return '<table><tr><th>編號</th><th>種類</th><th>課程名稱</th><th>開課時間</th><th>教師</th><th>地點</th>' +
    '<th class="num">學費</th><th class="num">人數/上限</th><th class="num">學費小計</th><th>開班</th></tr>' +
    list.map(c => '<tr><td>' + esc(c.id) + '</td><td>' + esc(c.type) + '</td><td>' + esc(c.name) + '</td><td>' + esc(c.week) +
      '</td><td>' + esc(c.teacher) + '</td><td>' + esc(c.room) + '</td><td class="num">' + c.fee + '</td><td class="num">' +
      c.count + '/' + (c.cap || '不限') + (c.full ? ' 額滿' : '') + '</td><td class="num">' + (c.closed ? '不計（未開班）' : c.feeTotal) + '</td><td>' +
      (c.open ? '確認開班' : '未開班') + '</td></tr>').join('') + '</table>';
}

function renderStats() {
  const d = ADATA;
  const chosen = d.students.filter(s => s.courses.length).length;
  $('stats-body').innerHTML = '<h2>開課及選課資料統計</h2><div class="stats">' +
    '<div class="stat">開課數<b>' + d.courses.length + '</b></div>' +
    '<div class="stat">確認開班<b>' + d.courses.filter(c => c.open).length + '</b></div>' +
    '<div class="stat">選課人次<b>' + sum(d.courses, c => c.count) + '</b></div>' +
    '<div class="stat">已選課學生<b>' + chosen + ' / ' + d.students.length + '</b></div>' +
    '<div class="stat">學費總額（不含未開班）<b>' + sum(d.students, s => s.fee) + '</b></div></div>' + courseTable(d.courses);
}

/* --- 基本資料維護 --- */
async function loadTable() {
  const key = $('d-table').value;
  if (IMPORT && IMPORT.key !== key) cancelImport();
  const t = await run('getTable', TOKEN, key);
  if (!t) return;
  TABLE = Object.assign(t, { key: key });
  renderGrid();
}

const GRID_LIMIT = 200;   // 一次最多顯示的列數，避免資料量大時畫面過慢

/** 依搜尋關鍵字（部分學號、姓名、ID 或任一欄位）篩選後顯示；保留原始列索引供儲存／刪除使用 */
function renderGrid() {
  if (!TABLE) return;
  const t = TABLE, key = t.key;
  const kw = $('d-search').value.trim().toLowerCase();
  const matched = [];
  t.rows.forEach((r, i) => {
    if (!kw || r.values.some((v, j) => t.headers[j] !== '密碼' && String(v).toLowerCase().indexOf(kw) >= 0)) matched.push(i);
  });
  const shown = matched.slice(0, GRID_LIMIT);
  const cell = (h, v, id, isNew) => {
    if (key === 'course' && h === '開課時間') {
      const opts = DAYS.includes(v) || !v ? DAYS : [v].concat(DAYS);   // 舊資料（非星期）也顯示，儲存時需改選
      return '<td><select id="' + id + '">' + (v ? '' : '<option value="">--</option>') +
        opts.map(d => '<option' + (d === v ? ' selected' : '') + '>' + esc(d) + '</option>').join('') + '</select></td>';
    }
    return '<td><input id="' + id + '"' + (h === '密碼' ? ' type="password" placeholder="' + (isNew ? '必填' : '不變更') + '"' : '') +
      ' value="' + esc(v) + '"></td>';
  };
  const rowHtml = (r, i) => '<tr>' + t.headers.map((h, j) => cell(h, r ? r.values[j] : '', 'g' + i + '_' + j, !r)).join('') +
    '<td>' + (r ? '<button class="small" onclick="saveGrid(' + i + ')">儲存</button> <button class="small danger" onclick="delGrid(' + i + ')">刪除</button>'
      : '<button class="small" onclick="saveGrid(-1)">新增</button>') + '</td></tr>';
  $('d-count').textContent = (kw ? '符合 ' + matched.length + ' 筆／' : '') + '共 ' + t.rows.length + ' 筆' +
    (matched.length > GRID_LIMIT ? '，只顯示前 ' + GRID_LIMIT + ' 筆，請輸入更精確的關鍵字' : '');
  $('d-grid').innerHTML = '<table class="grid"><tr>' + t.headers.map(h => '<th>' + esc(h) + '</th>').join('') + '<th>操作</th></tr>' +
    shown.map(i => rowHtml(t.rows[i], i)).join('') +
    (kw && !matched.length ? '<tr><td colspan="' + (t.headers.length + 1) + '" class="muted">查無符合「' + esc(kw) + '」的資料</td></tr>' : '') +
    rowHtml(null, -1) + '</table>';
}

async function saveGrid(i) {
  const values = TABLE.headers.map((_, j) => $('g' + i + '_' + j).value);
  const row = i < 0 ? 0 : TABLE.rows[i].row;
  const r = await run('saveRow', TOKEN, TABLE.key, row, values);
  if (r === undefined) return;
  msg(r, 'ok');
  ADMIN_DIRTY = true;
  loadTable();
}

async function delGrid(i) {
  const row = TABLE.rows[i];
  if (!confirm('確定刪除「' + row.values[0] + '」？')) return;
  const r = await run('deleteTableRow', TOKEN, TABLE.key, row.row, row.values[0]);
  if (r === undefined) return;
  msg(r, 'ok');
  ADMIN_DIRTY = true;
  loadTable();
}

/* --- 報表 --- */
function title(t) {
  return '<h2>' + SYS + '</h2><h3 class="form-title">' + esc(ADATA.term) + '　' + t + '</h3><p class="muted">製表日期：' + esc(ADATA.today) + '</p>';
}

function renderReport() {
  const d = ADATA;
  const weeks = [...new Set(d.courses.map(c => c.week))];
  const byClass = d.classes.map(cl => {
    const st = d.students.filter(s => s.classId === cl.id);
    return '<tr><td>' + esc(clsLabel(cl.id, cl.name)) + '</td><td>' + esc(cl.tutor) + '</td><td class="num">' + st.length + '</td><td class="num">' +
      st.filter(s => s.courses.length).length + '</td><td class="num">' + sum(st, s => s.courses.length) +
      '</td><td class="num">' + sum(st, s => s.fee) + '</td></tr>';
  }).join('');
  $('report-body').innerHTML = '<div class="page">' + title('選課統計報表') +
    weeks.map(w => '<h3>' + esc(w) + '</h3>' + courseTable(d.courses.filter(c => c.week === w))).join('') +
    '<h3>各班選課統計</h3><table><tr><th>班級</th><th>導師</th><th class="num">學生數</th><th class="num">已選課人數</th>' +
    '<th class="num">選課人次</th><th class="num">學費合計（不含未開班）</th></tr>' + byClass + '</table></div>';
}

function renderRoster() {
  const id = $('r-course').value;
  const list = ADATA.courses.filter(c => !id || c.id === id);
  $('roster-body').innerHTML = list.map(c => '<div class="page">' + title('選課名單') +
    '<p>課程：<b>' + esc(c.name) + '</b>（' + esc(c.type) + '）　開課時間：' + esc(c.week) + '　教師：' + esc(c.teacher) +
    '　地點：' + esc(c.room) + '　人數：' + c.count + '/' + (c.cap || '不限') + '　' + (c.open ? '確認開班' : (c.closed ? '未開班' : '尚未確認')) + '</p>' +
    '<table><tr><th>序</th><th>班級</th><th>學號</th><th>姓名</th><th>簽到</th></tr>' +
    (c.roster.length ? c.roster.map((s, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(clsLabel(s.classId, s.className)) + '</td><td>' + esc(s.id) +
      '</td><td>' + esc(s.name) + '</td><td style="width:120px"></td></tr>').join('') : '<tr><td colspan="5">尚無學生選課</td></tr>') +
    '</table></div>').join('') || '<p>無資料</p>';
}

function studentsWithCourses(selId) {
  return ADATA.students.filter(s => s.courses.length && (!$(selId).value || s.classId === $(selId).value));
}

function studentCourseTable(s) {
  return '<table><tr><th>開課時間</th><th>課程名稱</th><th>授課教師</th><th>地點</th><th>開班狀態</th><th class="num">學費</th></tr>' +
    s.courses.map(c => '<tr><td>' + esc(c.week) + '</td><td>' + esc(c.name) + '</td><td>' + esc(c.teacher) + '</td><td>' +
      esc(c.room) + '</td><td>' + esc(statusText(c)) + '</td><td class="num">' + (c.charged ? c.fee : '不計（未開班）') + '</td></tr>').join('') +
    '<tr><td colspan="5" class="num">學費合計（不含未開班課程）</td><td class="num">' + s.fee + '</td></tr></table>';
}

function renderNotice() {
  const list = studentsWithCourses('n-class');
  $('notice-body').innerHTML = list.map(s => '<div class="page">' + title('選課通知單') +
    '<p>親愛的家長您好：</p><p>貴子弟 <b>' + esc(s.name) + '</b>（班級 ' + esc(clsLabel(s.classId, s.className)) + '，學號 ' + esc(s.id) +
    '）' + esc(ADATA.term) + '多元課程選課結果如下，請查照。</p>' + studentCourseTable(s) +
    '<p>繳費期限：＿＿＿＿＿＿＿＿　　導師：' + esc(s.tutor) + '</p><p style="text-align:right">' + esc(ADATA.school) + ' 敬啟</p></div>').join('')
    || '<p>無已選課學生</p>';
}

const TYPE_ORDER = ['一般課程', '證照', '特殊選材', '組合課程', '一般選項'];

/** 課程依課程種類分組（固定順序在前，其餘依出現順序） */
function coursesByType() {
  const groups = [];
  ADATA.courses.forEach(c => {
    const t = c.type || '其他';
    let g = groups.find(x => x.type === t);
    if (!g) groups.push(g = { type: t, list: [] });
    g.list.push(c);
  });
  const rank = t => TYPE_ORDER.includes(t) ? TYPE_ORDER.indexOf(t) : TYPE_ORDER.length;
  return groups.sort((a, b) => rank(a.type) - rank(b.type));
}

/** 家長同意書：一、課程列表（依課程種類）二、已選修課程及應繳學費 三、家長同意書 */
function renderConsent() {
  const list = studentsWithCourses('c-class');
  const groups = coursesByType();
  $('consent-body').innerHTML = list.map(s => {
    const mine = new Set(s.courses.map(c => c.id));
    return '<div class="page consent">' +
      '<div class="corner-note">本張請繳回教務處</div>' + title('課外學習活動報名表暨家長同意書') +
      '<table class="info"><tr><th>班級</th><td>' + esc(clsLabel(s.classId, s.className)) + '</td><th>學號</th><td>' + esc(s.id) +
      '</td><th>姓名</th><td>' + esc(s.name) + '</td></tr></table>' +

      '<h3>一、課程列表</h3>' +
      groups.map(g => '<div class="ctype">● ' + esc(g.type) + '</div><div class="consent-grid">' +
        g.list.map(c => '<div>' + (mine.has(c.id) ? '☑' : '☐') + ' ' + esc(c.week) + '　' + esc(c.name) +
          (c.teacher ? '（' + esc(c.teacher) + '）' : '') + '</div>').join('') + '</div>').join('') +

      '<h3>二、已選修課程及應繳學費</h3>' + studentCourseTable(s) +

      '<h3>三、家長同意書</h3>' +
      '<div class="agree"><p>茲　☐ 同意　本人子弟參加課外學習活動課程，並遵守學校規定。</p>' +
      '<p>　　☐ 同意不參加</p>' +
      '<div class="sign">家長簽名：＿＿＿＿＿＿＿＿＿＿＿＿　　日期：＿＿＿＿年＿＿月＿＿日</div></div>' +
      '</div>';
  }).join('') || '<p>無已選課學生</p>';
}

/* --- 從檔案匯入 --- */
function downloadTemplate() {
  if (!TABLE) return;
  const csv = '\uFEFF' + TABLE.headers.join(',') + '\r\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = TABLE.name + '_範本.csv';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function cancelImport() {
  IMPORT = null;
  $('imp-file').value = '';
  $('imp-preview').innerHTML = '';
}

async function readImport() {
  const f = $('imp-file').files[0];
  IMPORT = null;
  $('imp-preview').innerHTML = '';
  if (!f || !TABLE) return;
  let rows;
  try { rows = await parseImportFile(f); }
  catch (e) { return msg(e.message, 'error'); }
  rows = rows.map(r => r.map(c => String(c == null ? '' : c).trim()));
  const hi = rows.findIndex(r => r.some(c => c !== ''));
  if (hi < 0) return msg('檔案沒有資料', 'error');

  const h = TABLE.headers, head = rows[hi];
  const map = [];
  head.forEach((name, i) => { if (h.includes(name) && !map.some(m => m[0] === name)) map.push([name, i]); });
  const ignored = head.filter(n => n && !h.includes(n));
  if (!map.length) return msg('第一列的欄位名稱與「' + TABLE.name + '」資料表都不符合，請先下載範本對照', 'error');
  if (!map.some(m => m[0] === h[0]) && TABLE.key !== 'course') {
    return msg('檔案缺少「' + h[0] + '」欄位', 'error');
  }

  const data = rows.slice(hi + 1).filter(r => r.some(c => c !== '')).map(r => {
    const o = {};
    map.forEach(([n, i]) => { o[n] = r[i] == null ? '' : r[i]; });
    return o;
  });
  if (!data.length) return msg('檔案只有欄位名稱，沒有資料列', 'error');

  const exist = new Set(TABLE.rows.map(r => r.values[0]));
  const upd = data.filter(o => o[h[0]] && exist.has(o[h[0]])).length;
  IMPORT = { key: TABLE.key, rows: data };
  const cols = map.map(m => m[0]);
  const show = (n, v) => n === '密碼' && v ? '******' : esc(v);
  $('imp-preview').innerHTML =
    '<p>檔案「' + esc(f.name) + '」→ 資料表「' + esc(TABLE.name) + '」：共 <b>' + data.length + '</b> 筆' +
    '（新增 ' + (data.length - upd) + ' 筆、更新 ' + upd + ' 筆）</p>' +
    '<p class="muted">使用欄位：' + cols.map(esc).join('、') +
    (ignored.length ? '<br>忽略欄位（名稱不符）：' + ignored.map(esc).join('、') : '') +
    (h.filter(x => !cols.includes(x)).length ? '<br>檔案沒有的欄位：' + h.filter(x => !cols.includes(x)).map(esc).join('、') + '（更新時保留原值，新增時留空）' : '') +
    '</p><div class="scroll"><table><tr>' + cols.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr>' +
    data.slice(0, 20).map(o => '<tr>' + cols.map(c => '<td>' + show(c, o[c]) + '</td>').join('') + '</tr>').join('') +
    '</table></div>' + (data.length > 20 ? '<p class="muted">只顯示前 20 筆</p>' : '') +
    '<div class="actions"><button onclick="confirmImport()">確認匯入</button>' +
    '<button class="secondary" onclick="cancelImport()">取消</button></div>';
}

async function confirmImport() {
  if (!IMPORT) return;
  if (IMPORT.key !== $('d-table').value) { cancelImport(); return msg('資料表已切換，請重新選擇檔案', 'error'); }
  const r = await run('importRows', TOKEN, IMPORT.key, IMPORT.rows);
  if (r === undefined) return;
  msg(r, 'ok');
  cancelImport();
  ADMIN_DIRTY = true;
  loadTable();
}

/* --- 開課判斷 --- */
function renderJudge() {
  $('j-min').textContent = SETTINGS.minOpen || '（未設定）';
  $('j-result').innerHTML = '';
  $('j-export').classList.add('hidden');
  JUDGE = null;
}

/** 成功開班／未成班統計表單 */
function renderJudgeReport(d) {
  JUDGE = d;
  const ok = d.courses.filter(c => c.ok && !c.option), no = d.courses.filter(c => !c.ok), opt = d.courses.filter(c => c.option);
  const table = (list, short) => list.length
    ? '<table><tr><th>序</th><th>編號</th><th>課程名稱</th><th>開課時間</th><th>教師</th><th>地點</th><th class="num">選課人數</th>' +
      '<th class="num">人數上限</th><th class="num">學費</th><th class="num">學費小計</th>' + (short ? '<th class="num">尚差人數</th>' : '') + '</tr>' +
      list.map((c, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(c.id) + '</td><td>' + esc(c.name) + '</td><td>' + esc(c.week) +
        '</td><td>' + esc(c.teacher) + '</td><td>' + esc(c.room) + '</td><td class="num">' + c.count + '</td><td class="num">' +
        (c.cap || '不限') + '</td><td class="num">' + c.fee + '</td><td class="num">' + (short ? '不計' : c.fee * c.count) + '</td>' +
        (short ? '<td class="num">' + (d.min - c.count) + '</td>' : '') + '</tr>').join('') +
      '<tr><td colspan="6" class="num">合計</td><td class="num">' + sum(list, c => c.count) + '</td><td></td><td></td><td class="num">' +
      (short ? 0 : sum(list, c => c.fee * c.count)) + '</td>' + (short ? '<td></td>' : '') + '</tr></table>' +
      (short ? '<p class="muted">未成班課程不計入學費統計。</p>' : '')
    : '<p>（無）</p>';
  $('j-report').innerHTML = '<div class="page">' + title('開班統計表') +
    '<p>開班最低人數：' + d.min + ' 人　課程總數：' + (ok.length + no.length) + ' 門　成功開班：' + ok.length + ' 門　未成班：' + no.length + ' 門</p>' +
    '<h3>一、成功開班課程（' + ok.length + ' 門）</h3>' + table(ok, false) +
    '<h3>二、未成班課程（' + no.length + ' 門）</h3>' + table(no, true) +
    (opt.length ? '<h3>三、一般選項（自習、不選等，不受開班人數限制）</h3><table><tr><th>開課時間</th><th>選項</th><th class="num">選擇人數</th></tr>' +
      opt.map(c => '<tr><td>' + esc(c.week) + '</td><td>' + esc(c.name) + '</td><td class="num">' + c.count + '</td></tr>').join('') + '</table>' : '') +
    '<div class="sign">承辦人：＿＿＿＿＿＿＿＿　　單位主管：＿＿＿＿＿＿＿＿</div></div>';
  $('j-export').classList.remove('hidden');
}

function downloadJudgeCsv() {
  if (!JUDGE) return;
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = [[SYS + ' ' + ADATA.term + ' 開班統計表'], ['製表日期', ADATA.today, '開班最低人數', JUDGE.min], [],
    ['開班結果', '編號', '課程名稱', '開課時間', '教師', '地點', '選課人數', '人數上限', '學費', '學費小計', '尚差人數']];
  [['成功開班', JUDGE.courses.filter(c => c.ok && !c.option)], ['未成班', JUDGE.courses.filter(c => !c.ok)],
   ['一般選項', JUDGE.courses.filter(c => c.option)]].forEach(([label, list]) =>
    list.forEach(c => lines.push([label, c.id, c.name, c.week, c.teacher, c.room, c.count, c.cap || '不限', c.fee, c.ok ? c.fee * c.count : '不計',
      c.ok ? '' : JUDGE.min - c.count])));
  const csv = '\uFEFF' + lines.map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = '開班統計表_' + (ADATA.term || '') + '.csv';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

async function runJudge() {
  const d = await run('judgeCourses', TOKEN);
  if (!d) return;
  $('j-min').textContent = d.min;
  const ok = d.courses.filter(c => c.ok && !c.option);
  const toOpen = d.courses.filter(c => c.ok && !c.open);
  const toClose = d.courses.filter(c => !c.ok && c.open);
  $('j-result').innerHTML =
    '<p>共 ' + d.courses.filter(c => !c.option).length + ' 門課：<b>可開班 ' + ok.length + ' 門</b>、人數不足 ' + d.courses.filter(c => !c.ok).length + ' 門' +
    '（另有一般選項 ' + d.courses.filter(c => c.option).length + ' 項，不受人數限制）。' +
    '需變更：設為 1 有 <b>' + toOpen.length + '</b> 門、設為 0 有 <b>' + toClose.length + '</b> 門</p>' +
    '<div class="scroll"><table><tr><th>編號</th><th>課程名稱</th><th>開課時間</th><th>教師</th><th class="num">選課人數</th>' +
    '<th class="num">最低人數</th><th>判斷結果</th><th>目前開班成立</th></tr>' +
    d.courses.map(c => '<tr><td>' + esc(c.id) + '</td><td>' + esc(c.name) + '</td><td>' + esc(c.week) + '</td><td>' + esc(c.teacher) +
      '</td><td class="num">' + c.count + '</td><td class="num">' + d.min + '</td><td>' +
      (c.option ? '一般選項（不受人數限制）' : c.ok ? '<b style="color:#2d6a2d">可開班</b>' : '<span style="color:#c0392b">人數不足（差 ' + (d.min - c.count) + ' 人）</span>') +
      '</td><td>' + (c.open ? '1（確認開班）' : '0（未開班）') +
      (c.ok !== c.open ? ' → <b>' + (c.ok ? '1' : '0') + '</b>' : '') + '</td></tr>').join('') + '</table></div>' +
    (toOpen.length + toClose.length
      ? '<div class="actions"><button onclick="applyJudge(' + toOpen.length + ',' + toClose.length + ')">套用判斷結果（設為 1：' +
        toOpen.length + ' 門、設為 0：' + toClose.length + ' 門）</button></div>'
      : '<p class="muted">所有課程的開班成立都已符合判斷結果。</p>');
  renderJudgeReport(d);
}

async function applyJudge(nOpen, nClose) {
  if (!confirm('套用判斷結果？\n開班成立設為 1：' + nOpen + ' 門\n開班成立設為 0：' + nClose + ' 門')) return;
  const r = await run('applyOpenCourses', TOKEN);
  if (r === undefined) return;
  msg(r, 'ok');
  ADMIN_DIRTY = true;
  runJudge();
}

/* --- 改選通知 --- */

/** 應改選名單：所有註記「未開班」的選課記錄，依課程分組 */
function reselectRows() {
  const rows = [];
  ADATA.students.forEach(s => s.courses.filter(c => c.status === '未開班').forEach(c => rows.push({ s: s, c: c })));
  rows.sort((a, b) => DAYS.indexOf(a.c.week) - DAYS.indexOf(b.c.week) || String(a.c.id).localeCompare(String(b.c.id), 'zh-Hant', { numeric: true }) ||
    (a.s.classId + a.s.id).localeCompare(b.s.classId + b.s.id, 'zh-Hant', { numeric: true }));
  return rows;
}

/** 同一天可改選的課程：未判定未開班且未額滿 */
function reselectOptions(c) {
  return ADATA.courses.filter(x => x.week === c.week && x.id !== c.id && !x.closed && !x.full);
}

function renderReselect() {
  $('rs-export').classList.add('hidden');
  const rows = reselectRows();
  if (!rows.length) {
    $('rs-list').innerHTML = '<p>目前沒有需要改選的學生。</p>';
    $('rs-options').classList.add('hidden');
    return;
  }
  $('rs-options').classList.remove('hidden');
  const groups = [];
  rows.forEach(r => {
    let g = groups.find(x => x.c.id === r.c.id);
    if (!g) groups.push(g = { c: r.c, list: [] });
    g.list.push(r.s);
  });
  const students = new Set(rows.map(r => r.s.id));
  $('rs-list').innerHTML =
    '<p>未開班課程 <b>' + groups.length + '</b> 門、應改選 <b>' + rows.length + '</b> 筆（學生 <b>' + students.size + '</b> 人）</p>' +
    '<label><input type="checkbox" id="rs-all" onchange="document.querySelectorAll(\'.rs-pick\').forEach(x => x.checked = this.checked)"> 全選</label>' +
    groups.map(g => '<h3>' + esc(g.c.week) + '｜課程代碼 ' + esc(g.c.id) + (g.c.type ? '（' + esc(g.c.type) + '）' : '') + '｜' + esc(g.c.name) +
      '｜' + esc(g.c.teacher) + '｜選課 ' + g.c.count + ' 人</h3>' +
      '<div class="scroll"><table><tr><th>勾選</th><th>班級</th><th>學號</th><th>姓名</th><th>email</th><th>同日可改選課程</th></tr>' +
      g.list.map(s => '<tr><td><input type="checkbox" class="rs-pick" value="' + esc(s.id) + '"></td><td>' + esc(clsLabel(s.classId, s.className)) +
        '</td><td>' + esc(s.id) + '</td><td>' + esc(s.name) + '</td><td>' + esc(s.email || '') + '</td><td>' +
        (reselectOptions(g.c).map(x => esc(x.name)).join('、') || '<span class="muted">無</span>') + '</td></tr>').join('') +
      '</table></div>').join('');
}

function renderReselectNotices() {
  const mode = document.querySelector('input[name="rs-mode"]:checked').value;
  let rows = reselectRows();
  if (mode === 'pick') {
    const picked = new Set(Array.from(document.querySelectorAll('.rs-pick:checked')).map(x => x.value));
    if (!picked.size) return msg('特別通知請先在名單中勾選學生', 'error');
    rows = rows.filter(r => picked.has(r.s.id));
  }
  const byStudent = [];
  rows.forEach(r => {
    let g = byStudent.find(x => x.s.id === r.s.id);
    if (!g) byStudent.push(g = { s: r.s, courses: [] });
    g.courses.push(r.c);
  });
  const dl = $('rs-deadline').value;
  const deadline = dl ? dl.replace(/-/g, '/') : '＿＿＿＿年＿＿月＿＿日';
  const note = $('rs-note').value.trim();
  const min = SETTINGS.minOpen || '＿＿';
  $('rs-report').innerHTML = byStudent.map(g => {
    const s = g.s;
    return '<div class="page">' + title('改選通知單') +
      '<p>' + esc(s.name) + ' 同學及家長您好：</p>' +
      '<p>貴子弟 <b>' + esc(s.name) + '</b>（班級 ' + esc(clsLabel(s.classId, s.className)) + '，學號 ' + esc(s.id) + '）於' + esc(ADATA.term) +
      '所選的下列多元課程，因選課人數未達開班最低人數（' + esc(min) + ' 人），<b>確定不開班</b>，該課程不收取學費。' +
      '請於 <b>' + esc(deadline) + '</b> 前完成改選。</p>' +
      '<table><tr><th>課程代碼</th><th>課程名稱</th><th>開課時間</th><th>授課教師</th><th>同日可改選課程（剩餘名額）</th></tr>' +
      g.courses.map(c => '<tr><td>' + esc(c.id) + (c.type ? '（' + esc(c.type) + '）' : '') + '</td><td>' + esc(c.name) + '</td><td>' +
        esc(c.week) + '</td><td>' + esc(c.teacher) + '</td><td>' +
        (reselectOptions(c).map(x => esc(x.name) + '（' + esc(x.teacher) + '，學費 ' + x.fee + ' 元，' +
          (x.cap ? '剩 ' + (x.cap - x.count) + ' 名' : '不限') + '）').join('<br>') || '目前無可改選課程') + '</td></tr>').join('') +
      '</table>' +
      (note ? '<p>' + esc(note) + '</p>' : '') +
      '<p>□ 已改選其他課程：＿＿＿＿＿＿＿＿＿＿　　□ 不改選</p>' +
      '<div class="sign">學生簽名：＿＿＿＿＿＿＿＿　　家長簽名：＿＿＿＿＿＿＿＿　　導師：' + esc(s.tutor) + '</div>' +
      '<p style="text-align:right">' + esc(ADATA.school) + ' 敬啟</p></div>';
  }).join('');
  $('rs-export').classList.remove('hidden');
  msg('已產出 ' + byStudent.length + ' 份改選通知單（' + (mode === 'pick' ? '特別通知' : '整體批次通知') + '）', 'ok');
  $('rs-export').scrollIntoView();
}

function downloadReselectCsv() {
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = [[SYS + ' ' + ADATA.term + ' 應改選名單'], ['製表日期', ADATA.today, '開班最低人數', SETTINGS.minOpen || ''], [],
    ['開課時間', '課程代碼', '課程種類', '未開班課程', '授課教師', '班級', '學號', '姓名', 'email', '同日可改選課程']];
  reselectRows().forEach(r => lines.push([r.c.week, r.c.id, r.c.type, r.c.name, r.c.teacher, clsLabel(r.s.classId, r.s.className),
    r.s.id, r.s.name, r.s.email || '', reselectOptions(r.c).map(x => x.name).join('、')]));
  const csv = '\uFEFF' + lines.map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = '應改選名單_' + (ADATA.term || '') + '.csv';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** 依通知方式（整體批次／特別通知）寄送改選 email；信件內容由後端依試算表資料產生 */
async function emailReselect() {
  const mode = document.querySelector('input[name="rs-mode"]:checked').value;
  let rows = reselectRows();
  let ids = null;
  if (mode === 'pick') {
    ids = Array.from(document.querySelectorAll('.rs-pick:checked')).map(x => x.value);
    if (!ids.length) return msg('特別通知請先在名單中勾選學生', 'error');
    rows = rows.filter(r => ids.includes(r.s.id));
  }
  const stu = [...new Map(rows.map(r => [r.s.id, r.s])).values()];
  const noMail = stu.filter(s => !s.email);
  if (!confirm((mode === 'pick' ? '特別通知' : '整體批次通知') + '：寄出改選通知 email 給 ' + (stu.length - noMail.length) + ' 位學生？' +
    (noMail.length ? '\n（' + noMail.length + ' 位沒有 email，不會寄出：' + noMail.map(s => s.name).join('、') + '）' : ''))) return;
  const r = await run('sendReselectEmails', TOKEN, ids, $('rs-deadline').value, $('rs-note').value.trim());
  if (r !== undefined) msg(r, 'ok');
}

/* --- 未選課統計／催收 --- */
const UNSEL_TEXT = { never: '未登入系統', nosel: '已登入未選課' };

function unselType(s) { return s.courses.length ? '' : (s.loginCount ? 'nosel' : 'never'); }

function unselList() {
  const type = $('u-type').value, cls = $('u-class').value;
  return ADATA.students.filter(s => {
    const t = unselType(s);
    return t && (type === 'all' || type === t) && (!cls || s.classId === cls);
  });
}

function renderUnsel() {
  $('u-export').classList.add('hidden');
  const all = ADATA.students;
  const never = all.filter(s => unselType(s) === 'never'), nosel = all.filter(s => unselType(s) === 'nosel');
  const done = all.length - never.length - nosel.length;
  const pct = n => all.length ? Math.round(n * 1000 / all.length) / 10 + '%' : '0%';
  $('u-summary').innerHTML = '<div class="stats">' +
    '<div class="stat">學生總數<b>' + all.length + '</b></div>' +
    '<div class="stat">已選課<b>' + done + '（' + pct(done) + '）</b></div>' +
    '<div class="stat">未登入系統<b>' + never.length + '</b></div>' +
    '<div class="stat">已登入未選課<b>' + nosel.length + '</b></div></div>' +
    '<h3>各班統計</h3><div class="scroll"><table><tr><th>班級</th><th>導師</th><th class="num">學生數</th><th class="num">已選課</th>' +
    '<th class="num">未登入</th><th class="num">已登入未選課</th><th class="num">完成率</th></tr>' +
    ADATA.classes.map(cl => {
      const st = all.filter(s => s.classId === cl.id);
      const n1 = st.filter(s => unselType(s) === 'never').length, n2 = st.filter(s => unselType(s) === 'nosel').length;
      return '<tr><td>' + esc(clsLabel(cl.id, cl.name)) + '</td><td>' + esc(cl.tutor) + '</td><td class="num">' + st.length +
        '</td><td class="num">' + (st.length - n1 - n2) + '</td><td class="num">' + n1 + '</td><td class="num">' + n2 +
        '</td><td class="num">' + (st.length ? Math.round((st.length - n1 - n2) * 1000 / st.length) / 10 + '%' : '-') + '</td></tr>';
    }).join('') + '</table></div>' +
    '<p class="muted">「已選課」指至少有一筆選課記錄。登入記錄從本功能上線後開始累計。</p>';
  const list = unselList();
  $('u-list').innerHTML = '<h3>未選課學生名單（' + list.length + ' 人）</h3>' + (list.length
    ? '<div class="scroll"><table><tr><th>班級</th><th>學號</th><th>姓名</th><th>狀態</th><th>最後登入</th><th>email</th></tr>' +
      list.map(s => '<tr><td>' + esc(clsLabel(s.classId, s.className)) + '</td><td>' + esc(s.id) + '</td><td>' + esc(s.name) + '</td><td>' +
        UNSEL_TEXT[unselType(s)] + '</td><td>' + esc(s.lastLogin || '—') + '</td><td>' + esc(s.email || '') + '</td></tr>').join('') +
      '</table></div>'
    : '<p>沒有符合條件的學生。</p>');
}

/** 催收表單：每班一頁，交給導師追蹤 */
function renderUnselForm() {
  const list = unselList();
  if (!list.length) return msg('沒有符合條件的學生', 'error');
  const dl = $('u-deadline').value ? $('u-deadline').value.replace(/-/g, '/') : '＿＿＿＿年＿＿月＿＿日';
  const typeText = { all: '全部未選課', never: '未登入系統', nosel: '已登入但未選課' }[$('u-type').value];
  const groups = [];
  list.forEach(s => {
    let g = groups.find(x => x.id === s.classId);
    if (!g) groups.push(g = { id: s.classId, name: s.className, tutor: s.tutor, list: [] });
    g.list.push(s);
  });
  $('u-report').innerHTML = groups.map(g => '<div class="page">' + title('選課催收單') +
    '<p>班級：<b>' + esc(clsLabel(g.id, g.name)) + '</b>　導師：' + esc(g.tutor) + '　名單類別：' + typeText + '　人數：' + g.list.length + ' 人</p>' +
    '<p>' + esc(g.tutor || '') + ' 導師您好：下列學生尚未完成' + esc(ADATA.term) + '多元課程選課，請協助督促於 <b>' + esc(dl) +
    '</b> 前登入選課系統完成選課，謝謝。</p>' +
    '<table><tr><th>序</th><th>學號</th><th>姓名</th><th>狀態</th><th>最後登入</th><th style="width:30%">導師追蹤紀錄</th></tr>' +
    g.list.map((s, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(s.id) + '</td><td>' + esc(s.name) + '</td><td>' + UNSEL_TEXT[unselType(s)] +
      '</td><td>' + esc(s.lastLogin || '—') + '</td><td></td></tr>').join('') + '</table>' +
    '<div class="sign">導師簽名：＿＿＿＿＿＿＿＿　　日期：＿＿＿＿年＿＿月＿＿日</div>' +
    '<p style="text-align:right">' + esc(ADATA.school) + ' 教務處</p></div>').join('');
  $('u-export').classList.remove('hidden');
  msg('已產出 ' + groups.length + ' 班催收單（共 ' + list.length + ' 人）', 'ok');
  $('u-export').scrollIntoView();
}

function downloadUnselCsv() {
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = [[SYS + ' ' + ADATA.term + ' 未選課名單'], ['製表日期', ADATA.today], [],
    ['班級', '導師', '學號', '姓名', '狀態', '最後登入', '登入次數', 'email']];
  unselList().forEach(s => lines.push([clsLabel(s.classId, s.className), s.tutor, s.id, s.name, UNSEL_TEXT[unselType(s)],
    s.lastLogin || '', s.loginCount, s.email || '']));
  const csv = '\uFEFF' + lines.map(r => r.map(q).join(',')).join('\r\n') + '\r\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = '未選課名單_' + (ADATA.term || '') + '.csv';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
