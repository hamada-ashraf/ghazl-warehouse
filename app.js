/* نظام مخازن مصنع غزل ونسيج — واجهة الاستخدام */
(function () {
  'use strict';
  var C = window.Core;
  var KEY = 'ghazl_wh_v1';
  var SKEY = 'ghazl_wh_session';
  var db = null, me = null;
  var ui = { screen: 'dashboard', err: '', ok: '', filter: 'all', permitId: null, itemView: null, whView: null };

  /* ---------- تخزين ---------- */
  function load() {
    try { var raw = localStorage.getItem(KEY); if (raw) db = JSON.parse(raw); } catch (e) { db = null; }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { ui.err = 'مش قادر أحفظ البيانات على الجهاز'; } }
  function setSession(userId) {
    try { if (userId) localStorage.setItem(SKEY, userId); else localStorage.removeItem(SKEY); } catch (e) {}
  }
  function restoreSession() {
    try {
      var id = localStorage.getItem(SKEY);
      if (!id || !db) return;
      me = db.users.find(function (u) { return u.id === id && u.active; }) || null;
    } catch (e) { me = null; }
  }

  /* ---------- أدوات ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function qty(n) { return C.fmtQty(n); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(iso, withTime) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    var s = d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate());
    if (withTime !== false) {
      var h = d.getHours(), m = pad2(d.getMinutes()), ap = h < 12 ? 'ص' : 'م';
      h = h % 12; if (h === 0) h = 12;
      s += ' — ' + pad2(h) + ':' + m + ' ' + ap;
    }
    return s;
  }
  function todayInput() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function typeLabel(t) { return (C.TYPES[t] || {}).label || t; }
  function itemOf(id) { return C.itemById(db, id); }
  function whOf(id) { return C.whById(db, id); }
  function itemName(id) { var i = itemOf(id); return i ? i.name : '—'; }
  function itemCode(id) { var i = itemOf(id); return i ? i.code : '—'; }
  function itemUnit(id) { var i = itemOf(id); return i ? i.unit : ''; }
  function whName(id) { var w = whOf(id); return w ? w.name : '—'; }
  function statusChip(st) {
    var map = { pending: ['pending', 'منتظر الموافقة'], approved: ['approved', 'موافق عليه'], rejected: ['rejected', 'مرفوض'] };
    var x = map[st] || ['pending', st];
    return '<span class="chip ' + x[0] + '">' + x[1] + '</span>';
  }
  function itemOptions(warehouseId) {
    var wh = whOf(warehouseId);
    var list = db.items.filter(function (i) { return !wh || i.type === wh.type; });
    if (!list.length) return '<option value="">— مفيش أصناف من النوع ده —</option>';
    return list.map(function (i) {
      return '<option value="' + i.id + '">' + esc(i.name) + ' (' + esc(i.code) + ') — ' + esc(i.unit) + '</option>';
    }).join('');
  }
  function whOptions(user, selected) {
    return C.userWarehouses(db, user).map(function (w) {
      return '<option value="' + w.id + '"' + (w.id === selected ? ' selected' : '') + '>' + esc(w.name) + ' — ' + esc(typeLabel(w.type)) + '</option>';
    }).join('');
  }
  function alertBox() {
    var h = '';
    if (ui.err) h += '<div class="alert err">' + esc(ui.err) + '</div>';
    if (ui.ok) h += '<div class="alert ok">' + esc(ui.ok) + '</div>';
    return h;
  }
  function clearMsg() { ui.err = ''; ui.ok = ''; }

  /* ---------- التهيئة الأولى ---------- */
  function viewSetup() {
    return '' +
      '<div class="auth-wrap"><div class="auth-card wide">' +
      '<div class="brand"><div class="brand-mark">م</div><div><h1>نظام المخازن</h1><small>مصنع غزل ونسيج — إعداد أول مرة</small></div></div>' +
      alertBox() +
      '<h2>بيانات المصنع والحسابات</h2>' +
      '<div class="sub">الخطوة دي مرة واحدة بس: بتعمل حساب الإدارة وحساب أمين المخزن والمخازن الثلاثة.</div>' +
      '<form id="f-setup">' +
      '<div class="field"><label>اسم المصنع (يظهر على إذن الصرف)</label><input type="text" name="company" value="مصنع غزل ونسيج" required></div>' +
      '<div class="hr"></div>' +
      '<h3 style="font-size:14.5px;margin-bottom:10px">حساب الإدارة</h3>' +
      '<div class="row2">' +
      '<div class="field"><label>الاسم</label><input type="text" name="a_name" placeholder="مثال: م. محمد عبد الله" required></div>' +
      '<div class="field"><label>اسم الدخول</label><input type="text" name="a_user" value="admin" required></div>' +
      '</div>' +
      '<div class="field"><label>كلمة السر</label><input type="password" name="a_pass" required><div class="hint">4 حروف أو أرقام على الأقل</div></div>' +
      '<div class="hr"></div>' +
      '<h3 style="font-size:14.5px;margin-bottom:10px">حساب أمين المخزن</h3>' +
      '<div class="row2">' +
      '<div class="field"><label>الاسم</label><input type="text" name="k_name" placeholder="مثال: أ. سيد إبراهيم" required></div>' +
      '<div class="field"><label>اسم الدخول</label><input type="text" name="k_user" value="keeper" required></div>' +
      '</div>' +
      '<div class="row2">' +
      '<div class="field"><label>كلمة السر</label><input type="password" name="k_pass" required></div>' +
      '<div class="field"><label>المخزن التابع له</label><select name="k_wh">' +
      '<option value="0">مخزن القطن الخام</option><option value="1">مخزن الغزل</option><option value="2">مخزن التام</option>' +
      '</select><div class="hint">تقدر تضيف مخازن وأمناء تانيين بعدين من الإعدادات</div></div>' +
      '</div>' +
      '<div class="hr"></div>' +
      '<h3 style="font-size:14.5px;margin-bottom:10px">المخازن</h3>' +
      '<div class="row3">' +
      '<div class="field"><label>القطن الخام</label><input type="text" name="w0" value="مخزن القطن الخام"></div>' +
      '<div class="field"><label>الغزل</label><input type="text" name="w1" value="مخزن الغزل"></div>' +
      '<div class="field"><label>التام</label><input type="text" name="w2" value="مخزن التام"></div>' +
      '</div>' +
      '<button class="btn block" type="submit">ابدأ النظام</button>' +
      '</form></div></div>';
  }

  function submitSetup(form) {
    var f = form.elements;
    clearMsg();
    try {
      var names = ['cotton', 'yarn', 'fabric'];
      var d = C.newDb(f.company.value.trim() || 'مصنع غزل ونسيج');
      var whs = names.map(function (t, i) { return C.addWarehouse(d, { name: f['w' + i].value.trim() || typeLabel(t), type: t }); });
      var admin = C.addUser(d, { name: f.a_name.value, username: f.a_user.value, password: f.a_pass.value, role: 'admin' });
      C.addUser(d, {
        name: f.k_name.value, username: f.k_user.value, password: f.k_pass.value,
        role: 'keeper', warehouseIds: [whs[Number(f.k_wh.value) || 0].id]
      });
      db = d; save();
      me = db.users.find(function (u) { return u.id === admin.id; });
      setSession(me.id);
      ui.screen = 'dashboard'; ui.ok = 'النظام جاهز. ابدأ بإضافة الأصناف والاستلام.';
      render();
    } catch (e) { ui.err = e.userMessage || e.message; render(); }
  }

  /* ---------- الدخول ---------- */
  function viewLogin() {
    return '' +
      '<div class="auth-wrap"><div class="auth-card">' +
      '<div class="brand"><div class="brand-mark">م</div><div><h1>' + esc(db.meta.company) + '</h1><small>نظام المخازن</small></div></div>' +
      alertBox() +
      '<h2>تسجيل الدخول</h2><div class="sub">ادخل باسم المستخدم وكلمة السر بتاعتك</div>' +
      '<form id="f-login">' +
      '<div class="field"><label>اسم الدخول</label><input type="text" name="user" autocomplete="username" required></div>' +
      '<div class="field"><label>كلمة السر</label><input type="password" name="pass" autocomplete="current-password" required></div>' +
      '<button class="btn block" type="submit">دخول</button>' +
      '</form></div></div>';
  }

  function submitLogin(form) {
    var f = form.elements;
    clearMsg();
    var u = C.login(db, f.user.value, f.pass.value);
    if (!u) { ui.err = 'اسم الدخول أو كلمة السر غلط'; render(); return; }
    me = u; setSession(u.id); ui.screen = 'dashboard'; render();
  }

  /* ---------- الهيكل ---------- */
  var NAV = [
    { k: 'dashboard', t: 'الرئيسية', i: '⌂' },
    { k: 'receipts', t: 'استلام', i: '↓' },
    { k: 'requests', t: 'طلب صرف', i: '↑' },
    { k: 'approvals', t: 'الموافقات', i: '✓', admin: true },
    { k: 'items', t: 'الأصناف', i: '▤' },
    { k: 'balances', t: 'الأرصدة والحركة', i: '≡' },
    { k: 'log', t: 'سجل الطلبات', i: '☰' },
    { k: 'settings', t: 'الإعدادات', i: '⚙', admin: true }
  ];

  function shell(title, body, actions) {
    var pend = C.pendingCount(db, me);
    var nav = NAV.filter(function (n) { return !n.admin || me.role === 'admin'; }).map(function (n) {
      var badge = (n.k === 'approvals' && pend) ? '<span class="badge">' + pend + '</span>' : '';
      return '<a href="#" data-nav="' + n.k + '" class="' + (ui.screen === n.k ? 'active' : '') + '"><span>' + n.i + '</span><span>' + n.t + '</span>' + badge + '</a>';
    }).join('');
    return '' +
      '<div class="shell"><aside class="side">' +
      '<div class="brand"><div class="brand-mark">م</div><div><h1>' + esc(db.meta.company) + '</h1><small>نظام المخازن</small></div></div>' +
      '<nav>' + nav + '</nav>' +
      '<div class="who"><b>' + esc(me.name) + '</b><span class="role">' + (me.role === 'admin' ? 'الإدارة' : 'أمين مخزن') + '</span>' +
      '<button data-act="logout">خروج</button></div></aside>' +
      '<div class="main"><div class="topbar"><h2>' + esc(title) + '</h2><div class="spacer"></div>' + (actions || '') + '</div>' +
      '<div class="content">' + alertBox() + body + '</div></div></div>';
  }

  /* ---------- الرئيسية ---------- */
  function viewDashboard() {
    var whs = C.userWarehouses(db, me);
    var kpis = '' +
      '<div class="kpi teal"><div class="lbl">أصناف مسجلة</div><div class="val">' + db.items.length + '</div></div>' +
      '<div class="kpi amber"><div class="lbl">' + (me.role === 'admin' ? 'طلبات منتظرة موافقتك' : 'طلباتك المنتظرة') + '</div><div class="val">' + C.pendingCount(db, me) + '</div></div>' +
      '<div class="kpi navy"><div class="lbl">مخازن</div><div class="val">' + whs.length + '</div></div>';

    var whCards = whs.map(function (w) {
      var t = C.warehouseTotals(db, w.id).find(function (x) { return x.warehouseId === w.id; }) || { items: 0, qty: 0 };
      return '<div class="card"><div class="hd"><h3>' + esc(w.name) + '</h3><div class="spacer"></div><span class="chip pending">' + esc(typeLabel(w.type)) + '</span></div>' +
        '<div class="bd"><div class="small muted">أصناف فيها رصيد</div><div style="font-size:22px;font-weight:800">' + t.items + '</div>' +
        '<a href="#" data-nav="balances" data-wh="' + w.id + '" class="small">عرض الأرصدة والحركة ←</a></div></div>';
    }).join('');

    var last = db.movements.slice().sort(function (a, b) { return a.ts < b.ts ? 1 : -1; }).slice(0, 8);
    if (me.role !== 'admin') last = last.filter(function (m) { return C.canUseWarehouse(db, me, m.warehouseId); });
    var lastRows = last.length ? last.map(function (m) {
      return '<tr><td class="small">' + fmtDate(m.ts) + '</td><td><span class="chip ' + m.kind + '">' + (m.kind === 'in' ? 'استلام' : 'صرف') + '</span></td>' +
        '<td>' + esc(itemName(m.itemId)) + ' <span class="code">' + esc(itemCode(m.itemId)) + '</span></td>' +
        '<td class="num">' + qty(m.qty) + ' ' + esc(itemUnit(m.itemId)) + '</td>' +
        '<td class="small">' + esc(whName(m.warehouseId)) + '</td><td class="small">' + esc(m.userName) + '</td></tr>';
    }).join('') : '<tr><td colspan="6"><div class="empty">مفيش حركات لسه — ابدأ باستلام صنف.</div></td></tr>';

    var pending = C.requestsFor(db, me, { status: 'pending' }).slice(0, 3);
    var pendCard = '';
    if (me.role === 'admin' && pending.length) {
      pendCard = '<div class="card" style="margin-top:16px"><div class="hd"><h3>طلبات مستنية موافقتك</h3><div class="spacer"></div><a href="#" data-nav="approvals" class="small">كل الطلبات ←</a></div>' +
        '<div class="bd tight"><table><tbody>' + pending.map(function (q) {
          return '<tr><td><b>' + esc(q.no) + '</b></td><td>' + esc(itemName(q.itemId)) + '</td><td class="num">' + qty(q.qty) + ' ' + esc(itemUnit(q.itemId)) + '</td>' +
            '<td class="small">' + esc(whName(q.warehouseId)) + '</td><td class="small">' + esc(q.createdByName) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }

    return shell('الرئيسية',
      '<div class="grid g3">' + kpis + '</div>' +
      '<div class="grid g3" style="margin-top:16px">' + whCards + '</div>' +
      pendCard +
      '<div class="card" style="margin-top:16px"><div class="hd"><h3>آخر الحركات</h3></div><div class="bd tight">' +
      '<table><thead><tr><th>التاريخ</th><th>النوع</th><th>الصنف</th><th>الكمية</th><th>المخزن</th><th>بواسطة</th></tr></thead><tbody>' + lastRows + '</tbody></table></div></div>');
  }

  window.__render = null;
  function render() {
    var app = document.getElementById('app');
    if (!db) { app.innerHTML = viewSetup(); bind(); return; }
    if (!me) { app.innerHTML = viewLogin(); bind(); return; }
    if (ui.screen === 'permit') { app.innerHTML = viewPermit(); bind(); return; }
    var v = { dashboard: viewDashboard, receipts: viewReceipts, requests: viewRequests, approvals: viewApprovals, items: viewItems, balances: viewBalances, log: viewLog, settings: viewSettings };
    if (me.role !== 'admin' && (ui.screen === 'approvals' || ui.screen === 'settings')) ui.screen = 'dashboard';
    var out = (v[ui.screen] || viewDashboard)();
    app.innerHTML = typeof out === 'string' ? out : out.html;
    bind();
    if (typeof out === 'object' && out.after) out.after();
  }
  window.__render = render;

  /* ---------- ربط الأحداث ---------- */
  function fillItemOptions(sel, warehouseId) {
    if (!sel) return;
    var wh = whOf(warehouseId);
    var list = db.items.filter(function (i) { return !wh || i.type === wh.type; });
    sel.innerHTML = list.length ? list.map(function (i) {
      return '<option value="' + i.id + '">' + esc(i.name) + ' (' + esc(i.code) + ') — ' + esc(i.unit) + '</option>';
    }).join('') : '<option value="">— مفيش أصناف من النوع ده، ضيفها من «الأصناف» —</option>';
  }
  function showAvailable(itemId, warehouseId, el) {
    if (!el) return;
    if (!itemId || !warehouseId) { el.textContent = ''; return; }
    var b = C.balance(db, itemId, warehouseId);
    el.textContent = 'الرصيد المتاح: ' + qty(b) + ' ' + itemUnit(itemId);
  }

  function hookForm(id, fn) {
    var form = document.getElementById(id);
    if (form) form.addEventListener('submit', function (e) { e.preventDefault(); fn(form); });
  }

  function bind() {
    var i, f, el;
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        ui.screen = a.getAttribute('data-nav');
        var wh = a.getAttribute('data-wh');
        if (wh) ui.whView = wh;
        ui.itemView = null; clearMsg(); render();
      });
    });
    el = document.querySelector('[data-act="logout"]');
    if (el) el.addEventListener('click', function () { me = null; setSession(null); ui.screen = 'dashboard'; clearMsg(); render(); });

    hookForm('f-setup', submitSetup);
    hookForm('f-login', submitLogin);
    hookForm('f-receipt', submitReceipt);
    hookForm('f-request', submitRequest);
    hookForm('f-item', submitItem);
    hookForm('f-user', submitUser);
    hookForm('f-warehouse', submitWarehouse);
    hookForm('f-pass', submitPass);

    // تغيير المخزن يغيّر أصنافه
    el = document.getElementById('rc-wh');
    if (el) el.addEventListener('change', function () {
      fillItemOptions(document.getElementById('rc-item'), el.value);
      showAvailable(document.querySelector('#rc-item') ? document.querySelector('#rc-item').value : '', el.value, document.getElementById('rc-avail'));
    });
    el = document.getElementById('rq-wh');
    if (el) el.addEventListener('change', function () {
      fillItemOptions(document.getElementById('rq-item'), el.value);
      var it = document.getElementById('rq-item');
      showAvailable(it ? it.value : '', el.value, document.getElementById('rq-avail'));
    });
    el = document.getElementById('rq-item');
    if (el) el.addEventListener('change', function () {
      var w = document.getElementById('rq-wh');
      showAvailable(el.value, w ? w.value : '', document.getElementById('rq-avail'));
    });

    document.querySelectorAll('[data-act="approve"]').forEach(function (b) {
      b.addEventListener('click', function () { doApprove(b.getAttribute('data-id')); });
    });
    document.querySelectorAll('[data-act="reject"]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-id');
        var inp = document.getElementById('rj-' + id);
        doReject(id, inp ? inp.value : '');
      });
    });
    document.querySelectorAll('[data-act="print"]').forEach(function (b) {
      b.addEventListener('click', function () { window.print(); });
    });
    document.querySelectorAll('[data-act="permit"]').forEach(function (b) {
      b.addEventListener('click', function () { ui.permitId = b.getAttribute('data-id'); ui.screen = 'permit'; clearMsg(); render(); });
    });
    document.querySelectorAll('[data-act="back"]').forEach(function (b) {
      b.addEventListener('click', function () { ui.screen = 'log'; ui.permitId = null; render(); });
    });
    document.querySelectorAll('[data-act="filter"]').forEach(function (b) {
      b.addEventListener('click', function () { ui.filter = b.getAttribute('data-f'); render(); });
    });
    document.querySelectorAll('[data-act="item-mv"]').forEach(function (b) {
      b.addEventListener('click', function () { ui.itemView = b.getAttribute('data-id'); render(); });
    });
    document.querySelectorAll('[data-act="wh-pick"]').forEach(function (b) {
      b.addEventListener('click', function () { ui.whView = b.getAttribute('data-id'); ui.itemView = null; render(); });
    });
    document.querySelectorAll('[data-act="export"]').forEach(function (b) {
      b.addEventListener('click', function () { doExport(); });
    });
    if ((el = document.getElementById('import-file'))) el.addEventListener('change', function (e) { doImport(e); });
  }

  /* ---------- الاستلام ---------- */
  function viewReceipts() {
    var whs = C.userWarehouses(db, me);
    if (!whs.length) return shell('استلام', '<div class="empty">مفيش مخزن متاح لحسابك.</div>');
    var first = ui.whView && whs.some(function (w) { return w.id === ui.whView; }) ? ui.whView : whs[0].id;
    var form = '<div class="card"><div class="hd"><h3>استلام جديد</h3><div class="spacer"></div><span class="small muted">بيسجل حركة «وارد» في المخزن على طول</span></div><div class="bd">' +
      '<form id="f-receipt">' +
      '<div class="row2"><div class="field"><label>المخزن</label><select name="wh" id="rc-wh">' + whOptions(me, first) + '</select></div>' +
      '<div class="field"><label>الصنف</label><select name="itemId" id="rc-item">' + itemOptions(first) + '</select></div></div>' +
      '<div class="row3"><div class="field"><label>الكمية</label><input type="number" name="qty" min="0.01" step="0.01" required placeholder="0"><div class="hint" id="rc-avail"></div></div>' +
      '<div class="field"><label>رقم اللوت</label><input type="text" name="lot" required placeholder="LOT-2026-014"></div>' +
      '<div class="field"><label>الدرجة</label><input type="text" name="grade" placeholder="أولى / تانية"></div></div>' +
      '<div class="row2"><div class="field"><label>المورد</label><input type="text" name="supplier" required placeholder="اسم المورد"></div>' +
      '<div class="field"><label>التاريخ</label><input type="date" name="date" value="' + todayInput() + '"></div></div>' +
      '<div class="field"><label>ملاحظات</label><input type="text" name="note" placeholder="اختياري"></div>' +
      '<button class="btn" type="submit">تسجيل الاستلام</button></form></div></div>';

    var rows = C.receiptsFor(db, me);
    var table = rows.length ? '<table><thead><tr><th>رقم</th><th>التاريخ</th><th>المخزن</th><th>الصنف</th><th>الكمية</th><th>اللوت</th><th>المورد</th><th>الدرجة</th><th>بواسطة</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td><b>' + esc(r.no) + '</b></td><td class="small">' + fmtDate(r.date) + '</td><td class="small">' + esc(whName(r.warehouseId)) + '</td>' +
          '<td>' + esc(itemName(r.itemId)) + '<div class="small muted">' + esc(itemCode(r.itemId)) + '</div></td>' +
          '<td class="num">' + qty(r.qty) + ' ' + esc(itemUnit(r.itemId)) + '</td><td class="small">' + esc(r.lot) + '</td>' +
          '<td class="small">' + esc(r.supplier) + '</td><td class="small">' + esc(r.grade || '—') + '</td><td class="small">' + esc(r.userName) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="empty">مفيش استلامات مسجلة لسه.</div>';

    return shell('استلام', form + '<div class="card" style="margin-top:16px"><div class="hd"><h3>سجل الاستلام</h3></div><div class="bd tight">' + table + '</div></div>');
  }

  function submitReceipt(form) {
    var f = form.elements;
    clearMsg();
    try {
      var r = C.receive(db, me, {
        itemId: f.itemId.value, warehouseId: f.wh.value, qty: f.qty.value,
        lot: f.lot.value, supplier: f.supplier.value, grade: f.grade.value,
        date: f.date.value ? new Date(f.date.value + 'T' + new Date().toTimeString().slice(0, 8)).toISOString() : null,
        note: f.note.value
      });
      save();
      ui.ok = 'تم تسجيل استلام ' + r.no + ' — ' + qty(r.qty) + ' ' + itemUnit(r.itemId) + ' ' + itemName(r.itemId) + ' في ' + whName(r.warehouseId);
      render();
    } catch (e) { ui.err = e.userMessage || e.message; render(); }
  }

  /* ---------- طلب صرف ---------- */
  function viewRequests() {
    var whs = C.userWarehouses(db, me);
    if (me.role !== 'keeper') {
      return shell('طلب صرف', '<div class="alert info">طلب الصرف بيتعمل من حساب أمين المخزن، والإدارة بتوافق أو ترفض من شاشة «الموافقات».</div>' +
        requestsTable(C.requestsFor(db, me, {}), true));
    }
    if (!whs.length) return shell('طلب صرف', '<div class="empty">مفيش مخزن متاح لحسابك.</div>');
    var first = ui.whView && whs.some(function (w) { return w.id === ui.whView; }) ? ui.whView : whs[0].id;
    var firstItem = (db.items.filter(function (i) { return i.type === whOf(first).type; })[0] || {}).id || '';
    var form = '<div class="card"><div class="hd"><h3>طلب صرف جديد</h3><div class="spacer"></div><span class="small muted">مش بيخرج شغل غير بعد موافقة الإدارة</span></div><div class="bd">' +
      '<form id="f-request">' +
      '<div class="row2"><div class="field"><label>المخزن</label><select name="wh" id="rq-wh">' + whOptions(me, first) + '</select></div>' +
      '<div class="field"><label>الصنف</label><select name="itemId" id="rq-item">' + itemOptions(first) + '</select></div></div>' +
      '<div class="row3"><div class="field"><label>الكمية المطلوبة</label><input type="number" name="qty" min="0.01" step="0.01" required placeholder="0"><div class="hint" id="rq-avail">' +
      (firstItem ? 'الرصيد المتاح: ' + qty(C.balance(db, firstItem, first)) + ' ' + itemUnit(firstItem) : '') + '</div></div>' +
      '<div class="field"><label>أمر التشغيل</label><input type="text" name="workOrder" required placeholder="WO-1042"></div>' +
      '<div class="field"><label>المستلم</label><input type="text" name="recipient" required placeholder="اسم اللي هيستلم + الخط"></div></div>' +
      '<div class="field"><label>ملاحظات</label><input type="text" name="note" placeholder="اختياري"></div>' +
      '<button class="btn" type="submit">إرسال الطلب للموافقة</button></form></div></div>';
    return shell('طلب صرف', form + '<div style="margin-top:16px">' + requestsTable(C.requestsFor(db, me, {}), false) + '</div>');
  }

  function requestsTable(list, adminView) {
    if (!list.length) return '<div class="card"><div class="empty">مفيش طلبات لسه.</div></div>';
    return '<div class="card"><div class="hd"><h3>الطلبات</h3><div class="spacer"></div><span class="small muted">' + list.length + ' طلب</span></div><div class="bd tight">' +
      '<table><thead><tr><th>رقم الطلب</th><th>التاريخ</th><th>المخزن</th><th>الصنف</th><th>الكمية</th><th>أمر التشغيل</th><th>المستلم</th>' +
      (adminView ? '<th>مقدّم الطلب</th>' : '') + '<th>الحالة</th><th></th></tr></thead><tbody>' +
      list.map(function (r) {
        var extra = '';
        if (r.status === 'rejected') extra = '<div class="small" style="color:#b42318">سبب الرفض: ' + esc(r.rejectReason) + '</div>';
        if (r.status === 'approved') extra = '<div class="small muted">إذن صرف ' + esc(r.permitNo) + ' — ' + esc(r.decidedByName) + '</div>';
        return '<tr><td><b>' + esc(r.no) + '</b></td><td class="small">' + fmtDate(r.createdAt) + '</td><td class="small">' + esc(whName(r.warehouseId)) + '</td>' +
          '<td>' + esc(itemName(r.itemId)) + '<div class="small muted">' + esc(itemCode(r.itemId)) + '</div></td>' +
          '<td class="num">' + qty(r.qty) + ' ' + esc(itemUnit(r.itemId)) + '</td><td class="small">' + esc(r.workOrder) + '</td>' +
          '<td class="small">' + esc(r.recipient) + '</td>' + (adminView ? '<td class="small">' + esc(r.createdByName) + '</td>' : '') +
          '<td>' + statusChip(r.status) + extra + '</td>' +
          '<td>' + (r.status === 'approved' ? '<button class="btn ghost sm" data-act="permit" data-id="' + r.id + '">إذن الصرف</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }

  function submitRequest(form) {
    var f = form.elements;
    clearMsg();
    try {
      var r = C.createRequest(db, me, {
        itemId: f.itemId.value, warehouseId: f.wh.value, qty: f.qty.value,
        workOrder: f.workOrder.value, recipient: f.recipient.value, note: f.note.value
      });
      save();
      ui.ok = 'تم إرسال الطلب ' + r.no + ' للموافقة. مفيش شغل بيخرج غير بعد موافقة الإدارة.';
      render();
    } catch (e) { ui.err = e.userMessage || e.message; render(); }
  }

  /* ---------- الموافقات ---------- */
  function viewApprovals() {
    var pend = C.requestsFor(db, me, { status: 'pending' });
    var body = '<div class="alert info">الموافقة على الطلب هي اللي بتطلّع الشغل من المخزن وتفتح طباعة إذن الصرف. الرفض لازم يكون بسببه.</div>';
    if (!pend.length) {
      body += '<div class="card"><div class="empty">مفيش طلبات مستنية موافقة دلوقتي.</div></div>';
    } else {
      body += pend.map(function (r) {
        return '<div class="req-card"><div class="top"><span class="no">' + esc(r.no) + '</span>' + statusChip(r.status) +
          '<span class="small muted">' + fmtDate(r.createdAt) + '</span></div>' +
          '<div class="meta">' +
          '<div>المخزن: <b>' + esc(whName(r.warehouseId)) + '</b></div>' +
          '<div>الصنف: <b>' + esc(itemName(r.itemId)) + '</b> <span class="code">' + esc(itemCode(r.itemId)) + '</span></div>' +
          '<div>الكمية: <b>' + qty(r.qty) + ' ' + esc(itemUnit(r.itemId)) + '</b></div>' +
          '<div>أمر التشغيل: <b>' + esc(r.workOrder) + '</b></div>' +
          '<div>المستلم: <b>' + esc(r.recipient) + '</b></div>' +
          '<div>مقدّم الطلب: <b>' + esc(r.createdByName) + '</b></div>' +
          '<div>الرصيد الحالي: <b>' + qty(C.balance(db, r.itemId, r.warehouseId)) + ' ' + esc(itemUnit(r.itemId)) + '</b></div>' +
          (r.note ? '<div>ملاحظات: <b>' + esc(r.note) + '</b></div>' : '') +
          '</div>' +
          '<div class="reject-form">' +
          '<input type="text" id="rj-' + r.id + '" placeholder="سبب الرفض (لازم يتكتب لو هترفض)">' +
          '<button class="btn sm" data-act="approve" data-id="' + r.id + '">موافقة وصرف</button>' +
          '<button class="btn danger sm" data-act="reject" data-id="' + r.id + '">رفض</button>' +
          '</div></div>';
      }).join('');
    }
    var decided = C.requestsFor(db, me, {}).filter(function (r) { return r.status !== 'pending'; }).slice(0, 10);
    if (decided.length) {
      body += '<div class="card" style="margin-top:16px"><div class="hd"><h3>آخر الطلبات المحسومة</h3></div><div class="bd tight"><table><tbody>' +
        decided.map(function (r) {
          return '<tr><td><b>' + esc(r.no) + '</b></td><td>' + esc(itemName(r.itemId)) + '</td><td class="num">' + qty(r.qty) + ' ' + esc(itemUnit(r.itemId)) + '</td>' +
            '<td>' + statusChip(r.status) + '</td><td class="small">' + esc(r.decidedByName) + ' — ' + fmtDate(r.decidedAt) + '</td>' +
            '<td class="small">' + (r.status === 'rejected' ? esc(r.rejectReason) : esc(r.permitNo || '')) + '</td>' +
            '<td>' + (r.status === 'approved' ? '<button class="btn ghost sm" data-act="permit" data-id="' + r.id + '">إذن الصرف</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }
    return shell('الموافقات', body);
  }

  function doApprove(id) {
    clearMsg();
    try {
      var r = C.approveRequest(db, me, id);
      save();
      ui.ok = 'تمت الموافقة على ' + r.no + ' — إذن الصرف ' + r.permitNo + ' جاهز للطباعة.';
      render();
    } catch (e) { ui.err = e.userMessage || e.message; render(); }
  }
  function doReject(id, reason) {
    clearMsg();
    try {
      var r = C.rejectRequest(db, me, id, reason);
      save();
      ui.ok = 'تم رفض الطلب ' + r.no + '.';
      render();
    } catch (e) { ui.err = e.userMessage || e.message; render(); }
  }

  /* ---------- الأصناف ---------- */
  function viewItems() {
    var form = me.role === 'admin' || me.role === 'keeper' ? '<div class="card"><div class="hd"><h3>صنف جديد</h3><div class="spacer"></div><span class="small muted">الكود بيتولد لوحده: Y للقطن، G للغزل، F للتام</span></div><div class="bd">' +
      '<form id="f-item"><div class="row3">' +
      '<div class="field"><label>النوع</label><select name="type"><option value="cotton">قطن خام (Y)</option><option value="yarn">غزل (G)</option><option value="fabric">تام (F)</option></select></div>' +
      '<div class="field"><label>اسم الصنف</label><input type="text" name="name" required placeholder="مثال: قطن جيزة 86"></div>' +
      '<div class="field"><label>الوحدة</label><select name="unit"><option>كجم</option><option>عدد</option><option>متر</option></select></div>' +
      '</div><div class="row2">' +
      '<div class="field"><label>كود المصنع (اختياري)</label><input type="text" name="factoryCode" placeholder="الكود اللي عندكم"></div>' +
      '<div class="field"><label>كود النظام (اختياري)</label><input type="text" name="code" placeholder="سيبه فاضي ويتولد تلقائي"></div>' +
      '</div><button class="btn" type="submit">إضافة الصنف</button></form></div></div>' : '';

    var whs = C.userWarehouses(db, me);
    var head = '<tr><th>كود النظام</th><th>كود المصنع</th><th>الصنف</th><th>النوع</th><th>الوحدة</th>' +
      whs.map(function (w) { return '<th>' + esc(w.name) + '</th>'; }).join('') + '</tr>';
    var rows = db.items.length ? db.items.map(function (it) {
      return '<tr><td><span class="code">' + esc(it.code) + '</span></td><td class="small">' + esc(it.factoryCode || '—') + '</td>' +
        '<td><b>' + esc(it.name) + '</b></td><td class="small">' + esc(typeLabel(it.type)) + '</td><td class="small">' + esc(it.unit) + '</td>' +
        whs.map(function (w) {
          var b = C.balance(db, it.id, w.id);
          return '<td class="num" style="' + (b > 0 ? '' : 'color:#9aa8b8') + '">' + qty(b) + '</td>';
        }).join('') + '</tr>';
    }).join('') : '<tr><td colspan="' + (5 + whs.length) + '"><div class="empty">مفيش أصناف لسه — أضف أول صنف من الفورم فوق.</div></td></tr>';

    return shell('الأصناف', form + '<div class="card" style="margin-top:16px"><div class="hd"><h3>كل الأصناف</h3><div class="spacer"></div><span class="small muted">' + db.items.length + ' صنف</span></div>' +
      '<div class="bd tight"><table><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div></div>');
  }

  function submitItem(form) {
    var f = form.elements;
    clearMsg();
    try {
      var it = C.addItem(db, { type: f.type.value, name: f.name.value, unit: f.unit.value, factoryCode: f.factoryCode.value, code: f.code.value });
      save();
      ui.ok = 'تمت إضافة ' + it.name + ' بكود ' + it.code;
      render();
    } catch (e) { ui.err = e.userMessage || e.message; render(); }
  }

  /* ---------- الأرصدة والحركة ---------- */
  function viewBalances() {
    var whs = C.userWarehouses(db, me);
    if (!whs.length) return shell('الأرصدة والحركة', '<div class="empty">مفيش مخزن متاح لحسابك.</div>');
    var cur = ui.whView && whs.some(function (w) { return w.id === ui.whView; }) ? ui.whView : whs[0].id;
    var tabs = '<div class="tabs">' + whs.map(function (w) {
      return '<button data-act="wh-pick" data-id="' + w.id + '" class="' + (w.id === cur ? 'on' : '') + '">' + esc(w.name) + '</button>';
    }).join('') + '</div>';

    var items = db.items.filter(function (i) { return i.type === whOf(cur).type; });
    var rows = items.length ? items.map(function (it) {
      var b = C.balance(db, it.id, cur);
      return '<tr><td><span class="code">' + esc(it.code) + '</span></td><td><b>' + esc(it.name) + '</b></td><td class="small">' + esc(it.unit) + '</td>' +
        '<td class="num" style="font-size:16px;' + (b > 0 ? '' : 'color:#9aa8b8') + '">' + qty(b) + '</td>' +
        '<td><button class="btn ghost sm" data-act="item-mv" data-id="' + it.id + '">الحركة</button></td></tr>';
    }).join('') : '<tr><td colspan="5"><div class="empty">مفيش أصناف من نوع ' + esc(typeLabel(whOf(cur).type)) + ' لسه.</div></td></tr>';

    var body = tabs + '<div class="card"><div class="hd"><h3>أرصدة ' + esc(whName(cur)) + '</h3></div><div class="bd tight">' +
      '<table><thead><tr><th>الكود</th><th>الصنف</th><th>الوحدة</th><th>الرصيد</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';

    if (ui.itemView) {
      var it = itemOf(ui.itemView);
      if (it) {
        var mv = C.movementsOf(db, it.id, cur);
        body += '<div class="card" style="margin-top:16px"><div class="hd"><h3>حركة ' + esc(it.name) + ' — ' + esc(whName(cur)) + '</h3><div class="spacer"></div>' +
          '<span class="small muted">الرصيد: ' + qty(C.balance(db, it.id, cur)) + ' ' + esc(it.unit) + '</span></div><div class="bd tight">' +
          (mv.length ? '<table><thead><tr><th>التاريخ</th><th>النوع</th><th>الكمية</th><th>المرجع</th><th>التفاصيل</th><th>بواسطة</th></tr></thead><tbody>' +
            mv.map(function (m) {
              return '<tr><td class="small">' + fmtDate(m.ts) + '</td><td><span class="chip ' + m.kind + '">' + (m.kind === 'in' ? 'وارد' : 'صادر') + '</span></td>' +
                '<td class="num">' + (m.kind === 'in' ? '+' : '−') + qty(m.qty) + ' ' + esc(it.unit) + '</td>' +
                '<td class="small">' + esc(m.refNo || '') + '</td><td class="small">' + esc(m.note || '') + '</td><td class="small">' + esc(m.userName) + '</td></tr>';
            }).join('') + '</tbody></table>' : '<div class="empty">مفيش حركات على الصنف ده في المخزن ده.</div>') + '</div></div>';
      }
    }
    return shell('الأرصدة والحركة', body);
  }

  /* ---------- سجل الطلبات ---------- */
  function viewLog() {
    var filters = [['all', 'الكل'], ['pending', 'منتظر'], ['approved', 'موافق عليه'], ['rejected', 'مرفوض']];
    var tabs = '<div class="tabs">' + filters.map(function (f) {
      return '<button data-act="filter" data-f="' + f[0] + '" class="' + (ui.filter === f[0] ? 'on' : '') + '">' + f[1] + '</button>';
    }).join('') + '</div>';
    var list = C.requestsFor(db, me, ui.filter === 'all' ? {} : { status: ui.filter });
    return shell('سجل الطلبات', tabs + requestsTable(list, me.role === 'admin'));
  }

  /* ---------- الإعدادات ---------- */
  function viewSettings() {
    var users = '<div class="card"><div class="hd"><h3>الحسابات</h3></div><div class="bd tight"><table><thead><tr><th>الاسم</th><th>اسم الدخول</th><th>النوع</th><th>المخازن</th></tr></thead><tbody>' +
      db.users.map(function (u) {
        return '<tr><td><b>' + esc(u.name) + '</b></td><td><span class="code">' + esc(u.username) + '</span></td>' +
          '<td class="small">' + (u.role === 'admin' ? 'الإدارة' : 'أمين مخزن') + '</td>' +
          '<td class="small">' + esc(u.role === 'admin' ? 'كل المخازن' : u.warehouseIds.map(whName).join('، ')) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';

    var addUser = '<div class="card" style="margin-top:16px"><div class="hd"><h3>إضافة حساب</h3></div><div class="bd">' +
      '<form id="f-user"><div class="row3">' +
      '<div class="field"><label>الاسم</label><input type="text" name="name" required></div>' +
      '<div class="field"><label>اسم الدخول</label><input type="text" name="username" required></div>' +
      '<div class="field"><label>كلمة السر</label><input type="password" name="password" required></div></div>' +
      '<div class="row2"><div class="field"><label>النوع</label><select name="role" id="u-role"><option value="keeper">أمين مخزن</option><option value="admin">إدارة</option></select></div>' +
      '<div class="field"><label>المخزن (لأمين المخزن)</label><select name="wh">' + db.warehouses.map(function (w) { return '<option value="' + w.id + '">' + esc(w.name) + '</option>'; }).join('') + '</select></div></div>' +
      '<button class="btn" type="submit">إضافة الحساب</button></form></div></div>';

    var whs = '<div class="card" style="margin-top:16px"><div class="hd"><h3>المخازن</h3></div><div class="bd tight"><table><tbody>' +
      db.warehouses.map(function (w) {
        return '<tr><td><b>' + esc(w.name) + '</b></td><td class="small">' + esc(typeLabel(w.type)) + '</td><td class="small muted">أصناف: ' +
          db.items.filter(function (i) { return i.type === w.type; }).length + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="bd"><form id="f-warehouse"><div class="row2">' +
      '<div class="field"><label>اسم مخزن جديد</label><input type="text" name="name" required placeholder="مثال: مخزن الغزل — العنبر 2"></div>' +
      '<div class="field"><label>النوع</label><select name="type"><option value="cotton">قطن خام (Y)</option><option value="yarn">غزل (G)</option><option value="fabric">تام (F)</option></select></div>' +
      '</div><button class="btn" type="submit">إضافة مخزن</button></form></div></div>';

    var pass = '<div class="card" style="margin-top:16px"><div class="hd"><h3>كلمة السر بتاعتك</h3></div><div class="bd"><form id="f-pass"><div class="row2">' +
      '<div class="field"><label>كلمة السر الجديدة</label><input type="password" name="p1" required></div>' +
      '<div class="field"><label>تأكيد كلمة السر</label><input type="password" name="p2" required></div></div>' +
      '<button class="btn ghost" type="submit">تغيير كلمة السر</button></form></div></div>';

    var backup = '<div class="card" style="margin-top:16px"><div class="hd"><h3>نسخة احتياطية</h3></div><div class="bd">' +
      '<p class="small muted" style="margin-top:0">نزّل نسخة من كل البيانات كملف، وترجعها في أي وقت.</p>' +
      '<div class="actions"><button class="btn ghost sm" data-act="export">تنزيل نسخة</button>' +
      '<label class="btn ghost sm" style="cursor:pointer">استرجاع نسخة<input type="file" id="import-file" accept="application/json" style="display:none"></label></div></div></div>';

    return shell('الإعدادات', users + addUser + whs + pass + backup);
  }

  function submitUser(form) {
    var f = form.elements;
    clearMsg();
    try {
      var role = f.role.value;
      var u = C.addUser(db, {
        name: f.name.value, username: f.username.value, password: f.password.value, role: role,
        warehouseIds: role === 'keeper' ? [f.wh.value] : []
      });
      save(); ui.ok = 'تمت إضافة حساب ' + u.name; render();
    } catch (e) { ui.err = e.userMessage || e.message; render(); }
  }
  function submitWarehouse(form) {
    var f = form.elements;
    clearMsg();
    try {
      var w = C.addWarehouse(db, { name: f.name.value, type: f.type.value });
      save(); ui.ok = 'تمت إضافة ' + w.name; render();
    } catch (e) { ui.err = e.userMessage || e.message; render(); }
  }
  function submitPass(form) {
    var f = form.elements;
    clearMsg();
    if (f.p1.value !== f.p2.value) { ui.err = 'كلمتين السر مش زي بعض'; render(); return; }
    try { C.setPassword(db, me.id, f.p1.value); save(); ui.ok = 'تم تغيير كلمة السر'; render(); }
    catch (e) { ui.err = e.userMessage || e.message; render(); }
  }
  function doExport() {
    try {
      var blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'ghazl-warehouse-backup-' + todayInput() + '.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    } catch (e) { ui.err = 'التحميل مش شغال هنا'; render(); }
  }
  function doImport(ev) {
    var file = ev.target.files && ev.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var d = JSON.parse(reader.result);
        if (!d || !d.users || !d.warehouses) throw new Error('الملف مش نسخة صحيحة');
        db = d; save();
        me = db.users.find(function (u) { return u.id === (me && me.id); }) || null;
        if (!me) setSession(null);
        ui.ok = 'تم استرجاع النسخة'; ui.screen = 'dashboard'; render();
      } catch (e) { ui.err = 'الملف مش نسخة صالحة'; render(); }
    };
    reader.readAsText(file);
  }

  /* ---------- إذن الصرف المطبوع ---------- */
  function viewPermit() {
    var r = ui.permitId ? C.requestById(db, ui.permitId) : null;
    if (!r || r.status !== 'approved') {
      return '<div class="permit-wrap"><div class="permit-toolbar no-print"><button class="btn ghost" data-act="back">رجوع</button></div>' +
        '<div class="permit"><div class="empty">مفيش إذن صرف معتمد لعرضه.</div></div></div>';
    }
    var it = itemOf(r.itemId) || { name: '—', code: '—', factoryCode: '', unit: '' };
    var rows = [
      ['رقم الطلب', r.no],
      ['المخزن', whName(r.warehouseId)],
      ['الصنف', it.name],
      ['كود الصنف', it.code],
      ['كود المصنع', it.factoryCode || '—'],
      ['الكمية المصروفة', qty(r.qty) + ' ' + it.unit],
      ['أمر التشغيل', r.workOrder],
      ['اسم المستلم', r.recipient],
      ['أمين المخزن', r.createdByName],
      ['تاريخ الصرف', fmtDate(r.issuedAt || r.decidedAt)]
    ];
    return '' +
      '<div class="permit-wrap">' +
      '<div class="permit-toolbar no-print"><button class="btn" data-act="print">طباعة</button><button class="btn ghost" data-act="back">رجوع</button></div>' +
      '<div class="permit">' +
      '<div class="p-head"><div class="co">' + esc(db.meta.company) + '<small>إدارة المخازن</small></div>' +
      '<div class="doc"><div class="t">إذن صرف مخزني</div><div class="n">No. ' + esc(r.permitNo) + '</div></div></div>' +
      '<table><tbody>' + rows.map(function (x) {
        return '<tr><th>' + esc(x[0]) + '</th><td>' + esc(x[1]) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<div class="note-box"><div class="lbl">ملاحظات</div>' + esc(r.note || '') + '</div>' +
      '<div class="sigs">' +
      '<div class="sig"><div class="role">المستلم</div><div class="small">الاسم: ' + esc(r.recipient) + '</div><div class="line"><span>التوقيع</span><span>................</span></div></div>' +
      '<div class="sig"><div class="role">أمين المخزن</div><div class="small">الاسم: ' + esc(r.createdByName) + '</div><div class="line"><span>التوقيع</span><span>................</span></div></div>' +
      '</div>' +
      '<div class="p-foot"><span>' + esc(db.meta.company) + ' — نظام المخازن</span><span>صفحة 1 من 1</span></div>' +
      '</div></div>';
  }

  /* ---------- بدء التشغيل ---------- */
  load();
  restoreSession();
  render();
})();
