/* نظام مخازن مصنع غزل ونسيج — واجهة الاستخدام (يعمل على السحابة أو محليًا) */
(function () {
  'use strict';
  var C = window.Core;
  var db = null, me = null, snap = {}, busy = false, bootErr = '', pollTimer = null;
  var ui = { screen: 'dashboard', err: '', ok: '', filter: 'all', permitId: null, itemView: null, whView: null, repFrom: '', repTo: '', repKind: 'balances' };
  var TYPES = C.TYPES, ORDER = C.TYPE_ORDER;

  /* ---------- التخزين ---------- */
  var Store = (function () {
    var cfg = window.GHAZL_CLOUD || null;
    var remote = !!(cfg && cfg.url && cfg.key);
    var base = remote ? cfg.url.replace(/\/$/, '') + '/v2/pipeline' : '/api/rows';
    function headers() {
      var h = { 'Content-Type': 'application/json' };
      if (remote) h['Authorization'] = 'Bearer ' + cfg.key;
      return h;
    }
    async function sql(statements) {
      var res = await fetch(base, { method: 'POST', headers: headers(), body: JSON.stringify({ requests: statements.concat([{ type: 'close' }]) }) });
      if (!res.ok) throw new Error('تعذر الاتصال بقاعدة البيانات (' + res.status + ')');
      var j = await res.json();
      return j.results || [];
    }
    function cell(c) { return c == null ? null : (c.value == null ? null : c.value); }
    return {
      mode: remote ? 'turso' : 'local',
      pullAll: async function () {
        if (!remote) {
          var r = await fetch(base, { headers: headers(), cache: 'no-store' });
          if (!r.ok) throw new Error('تعذر الاتصال بقاعدة البيانات (' + r.status + ')');
          var rows = await r.json();
          return Array.isArray(rows) ? rows : [];
        }
        var out = await sql([{ type: 'execute', stmt: { sql: 'select id, kind, data from ghazl_rows' } }]);
        var first = out[0];
        if (!first || first.type !== 'ok') throw new Error('تعذر قراءة البيانات من القاعدة');
        var res = first.response.result;
        return (res.rows || []).map(function (row) {
          return { id: cell(row[0]), kind: cell(row[1]), data: JSON.parse(cell(row[2]) || '{}') };
        });
      },
      push: async function (rows) {
        if (!rows.length) return;
        if (!remote) {
          var r = await fetch(base, { method: 'POST', headers: headers(), body: JSON.stringify(rows) });
          if (!r.ok) throw new Error('تعذر حفظ البيانات (' + r.status + ')');
          return;
        }
        for (var i = 0; i < rows.length; i += 40) {
          var chunk = rows.slice(i, i + 40).map(function (row) {
            return {
              type: 'execute',
              stmt: {
                sql: 'insert into ghazl_rows (id, kind, data, updated_at) values (?, ?, ?, ?) on conflict(id) do update set kind=excluded.kind, data=excluded.data, updated_at=excluded.updated_at',
                args: [{ type: 'text', value: row.id }, { type: 'text', value: row.kind }, { type: 'text', value: JSON.stringify(row.data) }, { type: 'integer', value: String(Date.now()) }]
              }
            };
          });
          var out = await sql(chunk);
          var bad = out.find(function (x) { return x.type !== 'ok'; });
          if (bad) throw new Error('تعذر حفظ البيانات');
        }
      }
    };
  })();

  var TABLES = { user: 'users', warehouse: 'warehouses', item: 'items', receipt: 'receipts', request: 'requests', movement: 'movements', stocktake: 'stocktakes' };

  function rowsToDb(rows) {
    var d = C.newDb('مصنع غزل ونسيج');
    rows.forEach(function (r) {
      if (!r || !r.kind) return;
      if (r.kind === 'meta') { d.meta = r.data || d.meta; return; }
      if (r.kind === 'counters') { d.counters = r.data || d.counters; return; }
      var t = TABLES[r.kind];
      if (t && d[t]) d[t].push(r.data);
    });
    return d;
  }
  function rowsFromDb(d) {
    var out = [{ id: 'meta', kind: 'meta', data: d.meta }, { id: 'counters', kind: 'counters', data: d.counters }];
    Object.keys(TABLES).forEach(function (kind) {
      (d[TABLES[kind]] || []).forEach(function (row) { out.push({ id: row.id, kind: kind, data: row }); });
    });
    return out;
  }
  function indexRows(rows) {
    var m = {};
    rows.forEach(function (r) { m[r.id] = JSON.stringify(r.data); });
    return m;
  }
  function changedRows() {
    return rowsFromDb(db).filter(function (r) { return snap[r.id] !== JSON.stringify(r.data); });
  }
  async function save() {
    var changed = changedRows();
    await Store.push(changed);
    snap = indexRows(rowsFromDb(db));
  }
  async function refresh(force) {
    if (busy && !force) return false;
    var rows = await Store.pullAll();
    if (!rows.length) return false;
    var idx = indexRows(rows);
    var same = Object.keys(idx).length === Object.keys(snap).length && Object.keys(idx).every(function (k) { return snap[k] === idx[k]; });
    if (same) return false;
    db = rowsToDb(rows); snap = idx;
    var active = document.activeElement;
    var typing = active && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName);
    if (typing) { ui.ok = 'في تحديثات جديدة من جهاز تاني — هتظهر بعد ما تخلص اللي بتكتبه'; return true; }
    render();
    return true;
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
  function todayInput() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function isoFromInput(v) { return v ? new Date(v + 'T' + new Date().toTimeString().slice(0, 8)).toISOString() : new Date().toISOString(); }
  function typeLabel(t) { return (TYPES[t] || {}).label || t; }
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
      return '<option value="' + w.id + '"' + (w.id === selected ? ' selected' : '') + '>' + esc(w.name) + '</option>';
    }).join('');
  }
  function alertBox() {
    var h = '';
    if (bootErr) h += '<div class="alert err">' + esc(bootErr) + '</div>';
    if (ui.err) h += '<div class="alert err">' + esc(ui.err) + '</div>';
    if (ui.ok) h += '<div class="alert ok">' + esc(ui.ok) + '</div>';
    return h;
  }
  function clearMsg() { ui.err = ''; ui.ok = ''; }

  /* ---------- التهيئة الأولى ---------- */
  var DEFAULT_WH = [
    ['cotton', 'مخزن القطن الخام'], ['yarn', 'مخزن الغزل'], ['fabric', 'مخزن التام'],
    ['parts', 'مخزن قطع الغيار'], ['dye', 'مخزن الأصباغ والكيماويات'], ['wip', 'مخزن تحت التشغيل'], ['waste', 'مخزن الهوالك']
  ];
  function viewSetup() {
    return '<div class="auth-wrap"><div class="auth-card wide">' +
      '<div class="brand"><div class="brand-mark">م</div><div><h1>نظام المخازن</h1><small>مصنع غزل ونسيج — إعداد أول مرة</small></div></div>' +
      alertBox() +
      '<h2>بيانات المصنع والحسابات</h2>' +
      '<div class="sub">الخطوة دي مرة واحدة: بتعمل حساب الإدارة وحساب أمين المخزن والمخازن السبعة. كل ده تقدر تعدله بعدين من الإعدادات.</div>' +
      '<form id="f-setup">' +
      '<div class="field"><label>اسم المصنع (يظهر على إذن الصرف)</label><input type="text" name="company" value="مصنع غزل ونسيج" required></div>' +
      '<div class="hr"></div><h3 style="font-size:14.5px;margin-bottom:10px">حساب الإدارة</h3>' +
      '<div class="row2"><div class="field"><label>الاسم</label><input type="text" name="a_name" placeholder="مثال: م. محمد عبد الله" required></div>' +
      '<div class="field"><label>اسم الدخول</label><input type="text" name="a_user" value="admin" required></div></div>' +
      '<div class="field"><label>كلمة السر</label><input type="password" name="a_pass" required><div class="hint">4 حروف أو أرقام على الأقل</div></div>' +
      '<div class="hr"></div><h3 style="font-size:14.5px;margin-bottom:10px">حساب أمين المخزن</h3>' +
      '<div class="row2"><div class="field"><label>الاسم</label><input type="text" name="k_name" placeholder="مثال: أ. سيد إبراهيم" required></div>' +
      '<div class="field"><label>اسم الدخول</label><input type="text" name="k_user" value="keeper" required></div></div>' +
      '<div class="row2"><div class="field"><label>كلمة السر</label><input type="password" name="k_pass" required></div>' +
      '<div class="field"><label>المخزن التابع له</label><select name="k_wh">' +
      DEFAULT_WH.map(function (w, i) { return '<option value="' + i + '">' + esc(w[1]) + '</option>'; }).join('') +
      '</select></div></div>' +
      '<div class="hr"></div><h3 style="font-size:14.5px;margin-bottom:10px">المخازن</h3>' +
      '<div class="row2">' + DEFAULT_WH.map(function (w, i) {
        return '<div class="field"><label>' + esc(typeLabel(w[0])) + '</label><input type="text" name="w' + i + '" value="' + esc(w[1]) + '"></div>';
      }).join('') + '</div>' +
      '<button class="btn block" type="submit">ابدأ النظام</button></form></div></div>';
  }

  async function submitSetup(form) {
    var f = form.elements;
    clearMsg();
    try {
      var d = C.newDb(f.company.value.trim() || 'مصنع غزل ونسيج');
      var whs = DEFAULT_WH.map(function (w, i) {
        return C.addWarehouse(d, { name: f['w' + i].value.trim() || w[1], type: w[0] });
      });
      var admin = C.addUser(d, { name: f.a_name.value, username: f.a_user.value, password: f.a_pass.value, role: 'admin' });
      C.addUser(d, {
        name: f.k_name.value, username: f.k_user.value, password: f.k_pass.value,
        role: 'keeper', warehouseIds: [whs[Number(f.k_wh.value) || 0].id]
      });
      busy = true;
      db = d;
      await Store.push(rowsFromDb(db));
      snap = indexRows(rowsFromDb(db));
      busy = false;
      me = db.users.find(function (u) { return u.id === admin.id; });
      ui.screen = 'dashboard'; ui.ok = 'النظام جاهز. ابدأ بإضافة الأصناف والاستلام.';
      render();
    } catch (e) { busy = false; ui.err = e.userMessage || e.message; render(); }
  }

  /* ---------- الدخول ---------- */
  function viewLogin() {
    return '<div class="auth-wrap"><div class="auth-card">' +
      '<div class="brand"><div class="brand-mark">م</div><div><h1>' + esc(db.meta.company) + '</h1><small>نظام المخازن</small></div></div>' +
      alertBox() +
      '<h2>تسجيل الدخول</h2><div class="sub">ادخل باسم المستخدم وكلمة السر بتاعتك</div>' +
      '<form id="f-login"><div class="field"><label>اسم الدخول</label><input type="text" name="user" autocomplete="username" required></div>' +
      '<div class="field"><label>كلمة السر</label><input type="password" name="pass" autocomplete="current-password" required></div>' +
      '<button class="btn block" type="submit">دخول</button></form></div></div>';
  }

  function submitLogin(form) {
    var f = form.elements;
    clearMsg();
    var u = C.login(db, f.user.value, f.pass.value);
    if (!u) { ui.err = 'اسم الدخول أو كلمة السر غلط'; render(); return; }
    me = u; setSession(u.id); ui.screen = 'dashboard'; render();
  }
  function setSession(id) { try { if (id) localStorage.setItem('ghazl_wh_session', id); else localStorage.removeItem('ghazl_wh_session'); } catch (e) {} }
  function restoreSession() {
    try { var id = localStorage.getItem('ghazl_wh_session'); if (id && db) me = db.users.find(function (u) { return u.id === id && u.active; }) || null; } catch (e) { me = null; }
  }

  /* ---------- الهيكل ---------- */
  var NAV = [
    { k: 'dashboard', t: 'الرئيسية', i: '⌂' },
    { k: 'receipts', t: 'استلام', i: '↓' },
    { k: 'requests', t: 'طلب صرف', i: '↑' },
    { k: 'approvals', t: 'الموافقات', i: '✓', admin: true },
    { k: 'items', t: 'الأصناف', i: '▤' },
    { k: 'balances', t: 'الأرصدة والحركة', i: '≡' },
    { k: 'stocktake', t: 'الجرد', i: '⚖' },
    { k: 'reports', t: 'التقارير', i: '▦' },
    { k: 'log', t: 'سجل الطلبات', i: '☰' },
    { k: 'settings', t: 'الإعدادات', i: '⚙', admin: true }
  ];

  function shell(title, body, actions) {
    var pend = C.pendingCount(db, me);
    var nav = NAV.filter(function (n) { return !n.admin || me.role === 'admin'; }).map(function (n) {
      var badge = (n.k === 'approvals' && pend) ? '<span class="badge">' + pend + '</span>' : '';
      return '<a href="#" data-nav="' + n.k + '" class="' + (ui.screen === n.k ? 'active' : '') + '"><span>' + n.i + '</span><span>' + n.t + '</span>' + badge + '</a>';
    }).join('');
    return '<div class="shell"><aside class="side">' +
      '<div class="brand"><div class="brand-mark">م</div><div><h1>' + esc(db.meta.company) + '</h1><small>نظام المخازن</small></div></div>' +
      '<nav>' + nav + '</nav>' +
      '<div class="who"><b>' + esc(me.name) + '</b><span class="role">' + (me.role === 'admin' ? 'الإدارة' : 'أمين مخزن') + '</span>' +
      '<button data-act="logout">خروج</button></div></aside>' +
      '<div class="main"><div class="topbar"><h2>' + esc(title) + '</h2><div class="spacer"></div>' +
      '<button class="btn ghost sm" data-act="reload">تحديث البيانات</button>' + (actions || '') + '</div>' +
      '<div class="content">' + alertBox() + body + '</div></div></div>';
  }

  /* ---------- الرئيسية ---------- */
  function viewDashboard() {
    var whs = C.userWarehouses(db, me);
    var kpis = '<div class="kpi teal"><div class="lbl">أصناف مسجلة</div><div class="val">' + db.items.length + '</div></div>' +
      '<div class="kpi amber"><div class="lbl">' + (me.role === 'admin' ? 'طلبات منتظرة موافقتك' : 'طلباتك المنتظرة') + '</div><div class="val">' + C.pendingCount(db, me) + '</div></div>' +
      '<div class="kpi navy"><div class="lbl">مخازن</div><div class="val">' + whs.length + '</div></div>';
    var whCards = whs.map(function (w) {
      var t = C.warehouseTotals(db, w.id).find(function (x) { return x.warehouseId === w.id; }) || { items: 0 };
      return '<div class="card"><div class="hd"><h3>' + esc(w.name) + '</h3><div class="spacer"></div><span class="chip pending">' + esc(typeLabel(w.type)) + '</span></div>' +
        '<div class="bd"><div class="small muted">أصناف فيها رصيد</div><div style="font-size:22px;font-weight:800">' + t.items + '</div>' +
        '<a href="#" data-nav="balances" data-wh="' + w.id + '" class="small">عرض الأرصدة والحركة ←</a></div></div>';
    }).join('');
    var last = db.movements.slice().sort(function (a, b) { return a.ts < b.ts ? 1 : -1; });
    if (me.role !== 'admin') last = last.filter(function (m) { return C.canUseWarehouse(db, me, m.warehouseId); });
    last = last.slice(0, 8);
    var lastRows = last.length ? last.map(function (m) {
      return '<tr><td class="small">' + fmtDate(m.ts) + '</td><td><span class="chip ' + m.kind + '">' + (m.kind === 'in' ? 'استلام' : 'صرف') + '</span></td>' +
        '<td>' + esc(itemName(m.itemId)) + ' <span class="code">' + esc(itemCode(m.itemId)) + '</span></td>' +
        '<td class="num">' + qty(m.qty) + ' ' + esc(itemUnit(m.itemId)) + '</td><td class="small">' + esc(whName(m.warehouseId)) + '</td><td class="small">' + esc(m.userName) + '</td></tr>';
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
      '<div class="grid g3">' + kpis + '</div><div class="grid g3" style="margin-top:16px">' + whCards + '</div>' + pendCard +
      '<div class="card" style="margin-top:16px"><div class="hd"><h3>آخر الحركات</h3></div><div class="bd tight">' +
      '<table><thead><tr><th>التاريخ</th><th>النوع</th><th>الصنف</th><th>الكمية</th><th>المخزن</th><th>بواسطة</th></tr></thead><tbody>' + lastRows + '</tbody></table></div></div>');
  }

  window.__render = null;
  function render() {
    var app = document.getElementById('app');
    if (bootErr) { app.innerHTML = '<div class="auth-wrap"><div class="auth-card">' + alertBox() + '<p>جرّب تحديث الصفحة، ولو المشكلة مستمرة ابلغ الدعم.</p></div></div>'; return; }
    if (!db) { app.innerHTML = viewSetup(); bind(); return; }
    if (!me) { app.innerHTML = viewLogin(); bind(); return; }
    if (ui.screen === 'permit') { app.innerHTML = viewPermit(); bind(); return; }
    if (me.role !== 'admin' && (ui.screen === 'approvals' || ui.screen === 'settings')) ui.screen = 'dashboard';
    var v = { dashboard: viewDashboard, receipts: viewReceipts, requests: viewRequests, approvals: viewApprovals, items: viewItems, balances: viewBalances, stocktake: viewStocktake, reports: viewReports, log: viewLog, settings: viewSettings };
    app.innerHTML = (v[ui.screen] || viewDashboard)();
    bind();
  }
  window.__render = render;

  /* ---------- ربط الأحداث ---------- */
  function hookForm(id, fn) {
    var form = document.getElementById(id);
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      Promise.resolve(fn(form)).catch(function (err) { busy = false; ui.err = err.userMessage || err.message || 'حصل خطأ'; render(); });
    });
  }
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
    el.textContent = 'الرصيد المتاح: ' + qty(C.balance(db, itemId, warehouseId)) + ' ' + itemUnit(itemId);
  }

  function bind() {
    var el;
    document.querySelectorAll('[data-nav]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        ui.screen = a.getAttribute('data-nav');
        var wh = a.getAttribute('data-wh'); if (wh) ui.whView = wh;
        ui.itemView = null; clearMsg(); render();
      });
    });
    el = document.querySelector('[data-act="logout"]');
    if (el) el.addEventListener('click', function () { me = null; setSession(null); ui.screen = 'dashboard'; clearMsg(); render(); });
    el = document.querySelector('[data-act="reload"]');
    if (el) el.addEventListener('click', function () { ui.ok = 'بجيب آخر البيانات…'; render(); refresh(true).then(function (ch) { if (!ch) { ui.ok = 'البيانات محدّثة'; render(); } }); });

    hookForm('f-setup', submitSetup);
    hookForm('f-login', submitLogin);
    hookForm('f-receipt', submitReceipt);
    hookForm('f-request', submitRequest);
    hookForm('f-item', submitItem);
    hookForm('f-user', submitUser);
    hookForm('f-warehouse', submitWarehouse);
    hookForm('f-pass', submitPass);
    hookForm('f-company', submitCompany);
    hookForm('f-stocktake', submitStocktake);

    el = document.getElementById('rc-wh');
    if (el) el.addEventListener('change', function () {
      fillItemOptions(document.getElementById('rc-item'), el.value);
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
    document.querySelectorAll('[data-act="print"]').forEach(function (b) { b.addEventListener('click', function () { window.print(); }); });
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
    document.querySelectorAll('[data-act="rep"],[data-act="rep-wh"]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.getAttribute('data-act') === 'rep') ui.repKind = b.getAttribute('data-r'); else ui.whView = b.getAttribute('data-id');
        render();
      });
    });
    document.querySelectorAll('[data-act="rep-apply"]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a1 = document.getElementById('rep-from'), z1 = document.getElementById('rep-to');
        ui.repFrom = a1 ? a1.value : ''; ui.repTo = z1 ? z1.value : ''; render();
      });
    });
    document.querySelectorAll('[data-act="export"]').forEach(function (b) { b.addEventListener('click', function () { doExport(); }); });
    if ((el = document.getElementById('import-file'))) el.addEventListener('change', function (e) { doImport(e); });
  }

  /* ---------- الاستلام ---------- */
  function viewReceipts() {
    var whs = C.userWarehouses(db, me);
    if (!whs.length) return shell('استلام', '<div class="empty">مفيش مخزن متاح لحسابك.</div>');
    var first = ui.whView && whs.some(function (w) { return w.id === ui.whView; }) ? ui.whView : whs[0].id;
    var form = '<div class="card"><div class="hd"><h3>استلام جديد</h3><div class="spacer"></div><span class="small muted">بيسجل حركة «وارد» في المخزن على طول</span></div><div class="bd">' +
      '<form id="f-receipt"><div class="row2"><div class="field"><label>المخزن</label><select name="wh" id="rc-wh">' + whOptions(me, first) + '</select></div>' +
      '<div class="field"><label>الصنف</label><select name="itemId" id="rc-item">' + itemOptions(first) + '</select></div></div>' +
      '<div class="row3"><div class="field"><label>الكمية</label><input type="number" name="qty" min="0.01" step="0.01" required placeholder="0"></div>' +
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

  async function submitReceipt(form) {
    var f = form.elements;
    clearMsg(); busy = true;
    var r = C.receive(db, me, {
      itemId: f.itemId.value, warehouseId: f.wh.value, qty: f.qty.value,
      lot: f.lot.value, supplier: f.supplier.value, grade: f.grade.value,
      date: isoFromInput(f.date.value), note: f.note.value
    });
    await save(); busy = false;
    ui.ok = 'تم تسجيل استلام ' + r.no + ' — ' + qty(r.qty) + ' ' + itemUnit(r.itemId) + ' ' + itemName(r.itemId) + ' في ' + whName(r.warehouseId);
    render();
  }

  /* ---------- طلب صرف ---------- */
  function viewRequests() {
    var whs = C.userWarehouses(db, me);
    if (me.role !== 'keeper') {
      return shell('طلب صرف', '<div class="alert info">طلب الصرف بيتعمل من حساب أمين المخزن، والإدارة بتوافق أو ترفض من شاشة «الموافقات».</div>' + requestsTable(C.requestsFor(db, me, {}), true));
    }
    if (!whs.length) return shell('طلب صرف', '<div class="empty">مفيش مخزن متاح لحسابك.</div>');
    var first = ui.whView && whs.some(function (w) { return w.id === ui.whView; }) ? ui.whView : whs[0].id;
    var firstItem = (db.items.filter(function (i) { return i.type === whOf(first).type; })[0] || {}).id || '';
    var form = '<div class="card"><div class="hd"><h3>طلب صرف جديد</h3><div class="spacer"></div><span class="small muted">مش بيخرج شغل غير بعد موافقة الإدارة</span></div><div class="bd">' +
      '<form id="f-request"><div class="row2"><div class="field"><label>المخزن</label><select name="wh" id="rq-wh">' + whOptions(me, first) + '</select></div>' +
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

  async function submitRequest(form) {
    var f = form.elements;
    clearMsg(); busy = true;
    var r = C.createRequest(db, me, {
      itemId: f.itemId.value, warehouseId: f.wh.value, qty: f.qty.value,
      workOrder: f.workOrder.value, recipient: f.recipient.value, note: f.note.value
    });
    await save(); busy = false;
    ui.ok = 'تم إرسال الطلب ' + r.no + ' للموافقة. مفيش شغل بيخرج غير بعد موافقة الإدارة.';
    render();
  }

  /* ---------- الموافقات ---------- */
  function viewApprovals() {
    var pend = C.requestsFor(db, me, { status: 'pending' });
    var body = '<div class="alert info">الموافقة على الطلب هي اللي بتطلّع الشغل من المخزن وتفتح طباعة إذن الصرف. الرفض لازم يكون بسببه.</div>';
    if (!pend.length) body += '<div class="card"><div class="empty">مفيش طلبات مستنية موافقة دلوقتي.</div></div>';
    else body += pend.map(function (r) {
      return '<div class="req-card"><div class="top"><span class="no">' + esc(r.no) + '</span>' + statusChip(r.status) +
        '<span class="small muted">' + fmtDate(r.createdAt) + '</span></div><div class="meta">' +
        '<div>المخزن: <b>' + esc(whName(r.warehouseId)) + '</b></div>' +
        '<div>الصنف: <b>' + esc(itemName(r.itemId)) + '</b> <span class="code">' + esc(itemCode(r.itemId)) + '</span></div>' +
        '<div>الكمية: <b>' + qty(r.qty) + ' ' + esc(itemUnit(r.itemId)) + '</b></div>' +
        '<div>أمر التشغيل: <b>' + esc(r.workOrder) + '</b></div>' +
        '<div>المستلم: <b>' + esc(r.recipient) + '</b></div>' +
        '<div>مقدّم الطلب: <b>' + esc(r.createdByName) + '</b></div>' +
        '<div>الرصيد الحالي: <b>' + qty(C.balance(db, r.itemId, r.warehouseId)) + ' ' + esc(itemUnit(r.itemId)) + '</b></div>' +
        (r.note ? '<div>ملاحظات: <b>' + esc(r.note) + '</b></div>' : '') + '</div>' +
        '<div class="reject-form"><input type="text" id="rj-' + r.id + '" placeholder="سبب الرفض (لازم يتكتب لو هترفض)">' +
        '<button class="btn sm" data-act="approve" data-id="' + r.id + '">موافقة وصرف</button>' +
        '<button class="btn danger sm" data-act="reject" data-id="' + r.id + '">رفض</button></div></div>';
    }).join('');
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

  async function doApprove(id) {
    clearMsg(); busy = true;
    try {
      var r = C.approveRequest(db, me, id);
      await save(); busy = false;
      ui.ok = 'تمت الموافقة على ' + r.no + ' — إذن الصرف ' + r.permitNo + ' جاهز للطباعة.';
    } catch (e) { busy = false; ui.err = e.userMessage || e.message; }
    render();
  }
  async function doReject(id, reason) {
    clearMsg(); busy = true;
    try {
      var r = C.rejectRequest(db, me, id, reason);
      await save(); busy = false;
      ui.ok = 'تم رفض الطلب ' + r.no + '.';
    } catch (e) { busy = false; ui.err = e.userMessage || e.message; }
    render();
  }

  /* ---------- الأصناف ---------- */
  function viewItems() {
    var form = '<div class="card"><div class="hd"><h3>صنف جديد</h3><div class="spacer"></div><span class="small muted">الكود بيتولد لوحده حسب النوع</span></div><div class="bd">' +
      '<form id="f-item"><div class="row3"><div class="field"><label>النوع</label><select name="type">' +
      ORDER.map(function (t) { return '<option value="' + t + '">' + esc(TYPES[t].label) + ' (' + TYPES[t].prefix + ')</option>'; }).join('') +
      '</select></div><div class="field"><label>اسم الصنف</label><input type="text" name="name" required placeholder="مثال: قطن جيزة 86"></div>' +
      '<div class="field"><label>الوحدة</label><select name="unit"><option>كجم</option><option>عدد</option><option>متر</option></select></div></div>' +
      '<div class="row2"><div class="field"><label>كود المصنع (اختياري)</label><input type="text" name="factoryCode" placeholder="الكود اللي عندكم"></div>' +
      '<div class="field"><label>كود النظام (اختياري)</label><input type="text" name="code" placeholder="سيبه فاضي ويتولد تلقائي"></div></div>' +
      '<button class="btn" type="submit">إضافة الصنف</button></form></div></div>';
    var whs = C.userWarehouses(db, me);
    var head = '<tr><th>كود النظام</th><th>كود المصنع</th><th>الصنف</th><th>النوع</th><th>الوحدة</th>' +
      whs.map(function (w) { return '<th>' + esc(w.name) + '</th>'; }).join('') + '</tr>';
    var rows = db.items.length ? db.items.map(function (it) {
      return '<tr><td><span class="code">' + esc(it.code) + '</span></td><td class="small">' + esc(it.factoryCode || '—') + '</td>' +
        '<td><b>' + esc(it.name) + '</b></td><td class="small">' + esc(typeLabel(it.type)) + '</td><td class="small">' + esc(it.unit) + '</td>' +
        whs.map(function (w) { var b = C.balance(db, it.id, w.id); return '<td class="num" style="' + (b > 0 ? '' : 'color:#9aa8b8') + '">' + qty(b) + '</td>'; }).join('') + '</tr>';
    }).join('') : '<tr><td colspan="' + (5 + whs.length) + '"><div class="empty">مفيش أصناف لسه.</div></td></tr>';
    return shell('الأصناف', form + '<div class="card" style="margin-top:16px"><div class="hd"><h3>كل الأصناف</h3><div class="spacer"></div><span class="small muted">' + db.items.length + ' صنف</span></div>' +
      '<div class="bd tight"><table><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div></div>');
  }
  async function submitItem(form) {
    var f = form.elements;
    clearMsg(); busy = true;
    var it = C.addItem(db, { type: f.type.value, name: f.name.value, unit: f.unit.value, factoryCode: f.factoryCode.value, code: f.code.value });
    await save(); busy = false;
    ui.ok = 'تمت إضافة ' + it.name + ' بكود ' + it.code; render();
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

  /* ---------- الجرد ---------- */
  function viewStocktake() {
    var whs = C.userWarehouses(db, me);
    if (!whs.length) return shell('الجرد', '<div class="empty">مفيش مخزن متاح لحسابك.</div>');
    var cur = ui.whView && whs.some(function (w) { return w.id === ui.whView; }) ? ui.whView : whs[0].id;
    var tabs = '<div class="tabs">' + whs.map(function (w) {
      return '<button data-act="wh-pick" data-id="' + w.id + '" class="' + (w.id === cur ? 'on' : '') + '">' + esc(w.name) + '</button>';
    }).join('') + '</div>';
    var items = db.items.filter(function (i) { return i.type === whOf(cur).type; });
    var rows = items.length ? items.map(function (it) {
      var b = C.balance(db, it.id, cur);
      return '<tr><td><span class="code">' + esc(it.code) + '</span></td><td>' + esc(it.name) + '</td><td class="small">' + esc(it.unit) + '</td>' +
        '<td class="num">' + qty(b) + '</td><td><input type="number" step="0.01" min="0" name="st-' + it.id + '" placeholder="الفعلي" style="width:120px"></td></tr>';
    }).join('') : '<tr><td colspan="5"><div class="empty">مفيش أصناف في المخزن ده.</div></td></tr>';
    var form = '<div class="card"><div class="hd"><h3>جرد ' + esc(whName(cur)) + '</h3><div class="spacer"></div><span class="small muted">اكتب الكمية الفعلية، والفروق بتتسجل باسمك</span></div><div class="bd">' +
      '<form id="f-stocktake"><div class="bd tight" style="padding:0;margin:-18px -18px 14px"><table><thead><tr><th>الكود</th><th>الصنف</th><th>الوحدة</th><th>الرصيد الدفتري</th><th>الكمية الفعلية</th></tr></thead><tbody>' +
      rows + '</tbody></table></div>' +
      '<div class="row2"><div class="field"><label>التاريخ</label><input type="date" name="date" value="' + todayInput() + '"></div>' +
      '<div class="field"><label>ملاحظات الجرد</label><input type="text" name="note" placeholder="لجنة الجرد / ملاحظات"></div></div>' +
      '<input type="hidden" name="wh" value="' + cur + '"><button class="btn" type="submit">تسجيل الجرد وتسوية الفروق</button></form></div></div>';
    var hist = C.stocktakesFor(db, me).slice(0, 10);
    var histHtml = hist.length ? '<div class="card" style="margin-top:16px"><div class="hd"><h3>سجل الجرد</h3></div><div class="bd tight"><table><thead><tr><th>رقم</th><th>التاريخ</th><th>المخزن</th><th>أصناف</th><th>فروق</th><th>بواسطة</th><th></th></tr></thead><tbody>' +
      hist.map(function (s) {
        return '<tr><td><b>' + esc(s.no) + '</b></td><td class="small">' + fmtDate(s.date) + '</td><td class="small">' + esc(whName(s.warehouseId)) + '</td>' +
          '<td class="num">' + s.lines.length + '</td><td class="num">' + s.diffs + '</td><td class="small">' + esc(s.userName) + '</td>' +
          '<td class="small">' + s.lines.filter(function (l) { return l.diff !== 0; }).map(function (l) { return esc(l.itemName) + ': ' + (l.diff > 0 ? '+' : '') + qty(l.diff); }).join(' — ') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' : '';
    return shell('الجرد', tabs + form + histHtml);
  }
  async function submitStocktake(form) {
    var f = form.elements;
    clearMsg(); busy = true;
    var lines = [];
    db.items.forEach(function (it) {
      var el = f['st-' + it.id];
      if (el && el.value !== '') lines.push({ itemId: it.id, actual: el.value });
    });
    var doc = C.createStocktake(db, me, { warehouseId: f.wh.value, lines: lines, date: isoFromInput(f.date.value), note: f.note.value });
    await save(); busy = false;
    ui.ok = 'تم تسجيل الجرد ' + doc.no + ' — ' + doc.diffs + ' صنف بفرق، والفروق اتسجلت في حركة المخزن.';
    render();
  }

  /* ---------- التقارير ---------- */
  function viewReports() {
    var kinds = [['balances', 'أرصدة المخازن'], ['movement', 'حركة في فترة'], ['workorder', 'الصرف حسب أمر التشغيل'], ['supplier', 'الاستلام حسب المورد'], ['stocktake', 'فروق الجرد']];
    var tabs = '<div class="tabs">' + kinds.map(function (k) {
      return '<button data-act="rep" data-r="' + k[0] + '" class="' + (ui.repKind === k[0] ? 'on' : '') + '">' + k[1] + '</button>';
    }).join('') + '</div>';
    var whs = C.userWarehouses(db, me);
    var cur = ui.whView && whs.some(function (w) { return w.id === ui.whView; }) ? ui.whView : 'all';
    var whTabs = '<div class="tabs">' + (me.role === 'admin' ? '<button data-act="rep-wh" data-id="all" class="' + (cur === 'all' ? 'on' : '') + '">كل المخازن</button>' : '') +
      whs.map(function (w) { return '<button data-act="rep-wh" data-id="' + w.id + '" class="' + (w.id === cur ? 'on' : '') + '">' + esc(w.name) + '</button>'; }).join('') + '</div>';
    var body = tabs + whTabs;
    if (ui.repKind === 'balances') {
      var list = whs.filter(function (w) { return cur === 'all' || w.id === cur; });
      body += list.map(function (w) {
        var items = db.items.filter(function (i) { return i.type === w.type; });
        var rows = items.map(function (it) {
          var b = C.balance(db, it.id, w.id);
          return '<tr><td><span class="code">' + esc(it.code) + '</span></td><td>' + esc(it.name) + '</td><td class="small">' + esc(it.unit) + '</td><td class="num">' + qty(b) + '</td></tr>';
        }).join('') || '<tr><td colspan="4"><div class="empty">مفيش أصناف.</div></td></tr>';
        return '<div class="card" style="margin-bottom:14px"><div class="hd"><h3>' + esc(w.name) + '</h3></div><div class="bd tight">' +
          '<table><thead><tr><th>الكود</th><th>الصنف</th><th>الوحدة</th><th>الرصيد</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
      }).join('');
    } else if (ui.repKind === 'movement') {
      var from = ui.repFrom ? new Date(ui.repFrom + 'T00:00:00').getTime() : 0;
      var to = ui.repTo ? new Date(ui.repTo + 'T23:59:59').getTime() : Date.now() + 86400000;
      var mv = db.movements.filter(function (m) {
        var t = new Date(m.ts).getTime();
        return t >= from && t <= to && (cur === 'all' || m.warehouseId === cur) && (me.role === 'admin' || C.canUseWarehouse(db, me, m.warehouseId));
      }).sort(function (a, b) { return a.ts < b.ts ? 1 : -1; });
      body += '<div class="card" style="margin-bottom:14px"><div class="bd"><div class="row2"><div class="field"><label>من تاريخ</label><input type="date" id="rep-from" value="' + esc(ui.repFrom) + '"></div>' +
        '<div class="field"><label>إلى تاريخ</label><input type="date" id="rep-to" value="' + esc(ui.repTo) + '"></div></div>' +
        '<button class="btn ghost sm" data-act="rep-apply">تطبيق</button></div></div>' +
        '<div class="card"><div class="hd"><h3>الحركة (' + mv.length + ')</h3></div><div class="bd tight"><table><thead><tr><th>التاريخ</th><th>النوع</th><th>الصنف</th><th>الكمية</th><th>المخزن</th><th>المرجع</th><th>بواسطة</th></tr></thead><tbody>' +
        (mv.length ? mv.map(function (m) {
          return '<tr><td class="small">' + fmtDate(m.ts) + '</td><td><span class="chip ' + m.kind + '">' + (m.kind === 'in' ? 'وارد' : 'صادر') + '</span></td>' +
            '<td>' + esc(itemName(m.itemId)) + '</td><td class="num">' + qty(m.qty) + ' ' + esc(itemUnit(m.itemId)) + '</td>' +
            '<td class="small">' + esc(whName(m.warehouseId)) + '</td><td class="small">' + esc(m.refNo || '') + '</td><td class="small">' + esc(m.userName) + '</td></tr>';
        }).join('') : '<tr><td colspan="7"><div class="empty">مفيش حركات في الفترة دي.</div></td></tr>') + '</tbody></table></div></div>';
    } else if (ui.repKind === 'workorder') {
      var reqs = db.requests.filter(function (r) { return r.status === 'approved' && (cur === 'all' || r.warehouseId === cur); });
      var byWo = {};
      reqs.forEach(function (r) {
        var k = r.workOrder;
        byWo[k] = byWo[k] || { wo: k, count: 0, items: {} };
        byWo[k].count++;
        var key = r.itemId;
        byWo[k].items[key] = (byWo[k].items[key] || 0) + r.qty;
      });
      var keys = Object.keys(byWo);
      body += '<div class="card"><div class="hd"><h3>الصرف حسب أمر التشغيل</h3></div><div class="bd tight"><table><thead><tr><th>أمر التشغيل</th><th>عدد الإذونات</th><th>الأصناف المصروفة</th></tr></thead><tbody>' +
        (keys.length ? keys.map(function (k) {
          var g = byWo[k];
          return '<tr><td><b>' + esc(k) + '</b></td><td class="num">' + g.count + '</td><td class="small">' +
            Object.keys(g.items).map(function (id) { return esc(itemName(id)) + ': ' + qty(g.items[id]) + ' ' + esc(itemUnit(id)); }).join(' — ') + '</td></tr>';
        }).join('') : '<tr><td colspan="3"><div class="empty">مفيش صرف معتمد لسه.</div></td></tr>') + '</tbody></table></div></div>';
    } else if (ui.repKind === 'supplier') {
      var rc = db.receipts.filter(function (r) { return cur === 'all' || r.warehouseId === cur; });
      var bySup = {};
      rc.forEach(function (r) {
        bySup[r.supplier] = bySup[r.supplier] || { n: 0, qty: 0 };
        bySup[r.supplier].n++; bySup[r.supplier].qty += r.qty;
      });
      body += '<div class="card"><div class="hd"><h3>الاستلام حسب المورد</h3></div><div class="bd tight"><table><thead><tr><th>المورد</th><th>عدد الاستلامات</th><th>إجمالي الكميات</th></tr></thead><tbody>' +
        (Object.keys(bySup).length ? Object.keys(bySup).map(function (s) {
          return '<tr><td><b>' + esc(s) + '</b></td><td class="num">' + bySup[s].n + '</td><td class="num">' + qty(bySup[s].qty) + '</td></tr>';
        }).join('') : '<tr><td colspan="3"><div class="empty">مفيش استلامات.</div></td></tr>') + '</tbody></table></div></div>';
    } else {
      var sts = C.stocktakesFor(db, me).filter(function (s) { return cur === 'all' || s.warehouseId === cur; });
      body += '<div class="card"><div class="hd"><h3>فروق الجرد</h3></div><div class="bd tight"><table><thead><tr><th>رقم</th><th>التاريخ</th><th>المخزن</th><th>الصنف</th><th>الدفتري</th><th>الفعلي</th><th>الفرق</th></tr></thead><tbody>' +
        (sts.length ? sts.map(function (s) {
          return s.lines.map(function (l) {
            return '<tr><td class="small">' + esc(s.no) + '</td><td class="small">' + fmtDate(s.date, false) + '</td><td class="small">' + esc(whName(s.warehouseId)) + '</td>' +
              '<td>' + esc(l.itemName) + '</td><td class="num">' + qty(l.book) + '</td><td class="num">' + qty(l.actual) + '</td>' +
              '<td class="num" style="color:' + (l.diff === 0 ? '#6b7a8c' : (l.diff > 0 ? '#0f7b6c' : '#b42318')) + '">' + (l.diff > 0 ? '+' : '') + qty(l.diff) + '</td></tr>';
          }).join('');
        }).join('') : '<tr><td colspan="7"><div class="empty">مفيش جرد مسجل.</div></td></tr>') + '</tbody></table></div></div>';
    }
    return shell('التقارير', body, '<button class="btn sm" data-act="print">طباعة</button>');
  }

  /* ---------- سجل الطلبات ---------- */
  function viewLog() {
    var filters = [['all', 'الكل'], ['pending', 'منتظر'], ['approved', 'موافق عليه'], ['rejected', 'مرفوض']];
    var tabs = '<div class="tabs">' + filters.map(function (f) {
      return '<button data-act="filter" data-f="' + f[0] + '" class="' + (ui.filter === f[0] ? 'on' : '') + '">' + f[1] + '</button>';
    }).join('') + '</div>';
    return shell('سجل الطلبات', tabs + requestsTable(C.requestsFor(db, me, ui.filter === 'all' ? {} : { status: ui.filter }), me.role === 'admin'));
  }

  /* ---------- الإعدادات ---------- */
  function viewSettings() {
    var company = '<div class="card"><div class="hd"><h3>اسم المصنع</h3><div class="spacer"></div><span class="small muted">بيظهر في رأس كل شاشة وعلى إذن الصرف</span></div><div class="bd">' +
      '<form id="f-company"><div class="field"><label>اسم المصنع</label><input type="text" name="company" value="' + esc(db.meta.company) + '" required></div>' +
      '<button class="btn" type="submit">حفظ الاسم</button></form></div></div>';
    var users = '<div class="card" style="margin-top:16px"><div class="hd"><h3>الحسابات</h3></div><div class="bd tight"><table><thead><tr><th>الاسم</th><th>اسم الدخول</th><th>النوع</th><th>المخازن</th></tr></thead><tbody>' +
      db.users.map(function (u) {
        return '<tr><td><b>' + esc(u.name) + '</b></td><td><span class="code">' + esc(u.username) + '</span></td>' +
          '<td class="small">' + (u.role === 'admin' ? 'الإدارة' : 'أمين مخزن') + '</td>' +
          '<td class="small">' + esc(u.role === 'admin' ? 'كل المخازن' : u.warehouseIds.map(whName).join('، ')) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
    var addUser = '<div class="card" style="margin-top:16px"><div class="hd"><h3>إضافة حساب</h3></div><div class="bd"><form id="f-user"><div class="row3">' +
      '<div class="field"><label>الاسم</label><input type="text" name="name" required></div>' +
      '<div class="field"><label>اسم الدخول</label><input type="text" name="username" required></div>' +
      '<div class="field"><label>كلمة السر</label><input type="password" name="password" required></div></div>' +
      '<div class="row2"><div class="field"><label>النوع</label><select name="role"><option value="keeper">أمين مخزن</option><option value="admin">إدارة</option></select></div>' +
      '<div class="field"><label>المخزن (لأمين المخزن)</label><select name="wh">' + db.warehouses.map(function (w) { return '<option value="' + w.id + '">' + esc(w.name) + '</option>'; }).join('') + '</select></div></div>' +
      '<button class="btn" type="submit">إضافة الحساب</button></form></div></div>';
    var whs = '<div class="card" style="margin-top:16px"><div class="hd"><h3>المخازن</h3></div><div class="bd tight"><table><tbody>' +
      db.warehouses.map(function (w) {
        return '<tr><td><b>' + esc(w.name) + '</b></td><td class="small">' + esc(typeLabel(w.type)) + '</td><td class="small muted">أصناف: ' +
          db.items.filter(function (i) { return i.type === w.type; }).length + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="bd"><form id="f-warehouse"><div class="row2">' +
      '<div class="field"><label>اسم مخزن جديد</label><input type="text" name="name" required placeholder="مثال: مخزن الغزل — العنبر 2"></div>' +
      '<div class="field"><label>النوع</label><select name="type">' + ORDER.map(function (t) { return '<option value="' + t + '">' + esc(TYPES[t].label) + '</option>'; }).join('') + '</select></div>' +
      '</div><button class="btn" type="submit">إضافة مخزن</button></form></div></div>';
    var pass = '<div class="card" style="margin-top:16px"><div class="hd"><h3>كلمة السر بتاعتك</h3></div><div class="bd"><form id="f-pass"><div class="row2">' +
      '<div class="field"><label>كلمة السر الجديدة</label><input type="password" name="p1" required></div>' +
      '<div class="field"><label>تأكيد كلمة السر</label><input type="password" name="p2" required></div></div>' +
      '<button class="btn ghost" type="submit">تغيير كلمة السر</button></form></div></div>';
    var backup = '<div class="card" style="margin-top:16px"><div class="hd"><h3>نسخة احتياطية</h3></div><div class="bd">' +
      '<p class="small muted" style="margin-top:0">نزّل نسخة من كل البيانات كملف، وترجعها في أي وقت.</p>' +
      '<div class="actions"><button class="btn ghost sm" data-act="export">تنزيل نسخة</button>' +
      '<label class="btn ghost sm" style="cursor:pointer">استرجاع نسخة<input type="file" id="import-file" accept="application/json" style="display:none"></label></div></div></div>';
    return shell('الإعدادات', company + users + addUser + whs + pass + backup);
  }

  async function submitCompany(form) {
    var f = form.elements;
    clearMsg(); busy = true;
    var v = f.company.value.trim();
    if (!v) { busy = false; ui.err = 'اكتب اسم المصنع'; render(); return; }
    db.meta.company = v;
    await save(); busy = false;
    ui.ok = 'تم حفظ اسم المصنع'; render();
  }
  async function submitUser(form) {
    var f = form.elements;
    clearMsg(); busy = true;
    var role = f.role.value;
    var u = C.addUser(db, { name: f.name.value, username: f.username.value, password: f.password.value, role: role, warehouseIds: role === 'keeper' ? [f.wh.value] : [] });
    await save(); busy = false;
    ui.ok = 'تمت إضافة حساب ' + u.name; render();
  }
  async function submitWarehouse(form) {
    var f = form.elements;
    clearMsg(); busy = true;
    var w = C.addWarehouse(db, { name: f.name.value, type: f.type.value });
    await save(); busy = false;
    ui.ok = 'تمت إضافة ' + w.name; render();
  }
  async function submitPass(form) {
    var f = form.elements;
    clearMsg();
    if (f.p1.value !== f.p2.value) { ui.err = 'كلمتين السر مش زي بعض'; render(); return; }
    busy = true;
    C.setPassword(db, me.id, f.p1.value);
    await save(); busy = false;
    ui.ok = 'تم تغيير كلمة السر'; render();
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
    reader.onload = async function () {
      try {
        var d = JSON.parse(reader.result);
        if (!d || !d.users || !d.warehouses) throw new Error('bad');
        db = d; busy = true;
        await Store.push(rowsFromDb(db));
        snap = indexRows(rowsFromDb(db)); busy = false;
        me = db.users.find(function (u) { return u.id === (me && me.id); }) || null;
        ui.ok = 'تم استرجاع النسخة'; ui.screen = 'dashboard'; render();
      } catch (e) { busy = false; ui.err = 'الملف مش نسخة صالحة'; render(); }
    };
    reader.readAsText(file);
  }

  /* ---------- إذن الصرف ---------- */
  function viewPermit() {
    var r = ui.permitId ? C.requestById(db, ui.permitId) : null;
    if (!r || r.status !== 'approved') {
      return '<div class="permit-wrap"><div class="permit-toolbar no-print"><button class="btn ghost" data-act="back">رجوع</button></div>' +
        '<div class="permit"><div class="empty">مفيش إذن صرف معتمد لعرضه.</div></div></div>';
    }
    var it = itemOf(r.itemId) || { name: '—', code: '—', factoryCode: '', unit: '' };
    var rows = [['رقم الطلب', r.no], ['المخزن', whName(r.warehouseId)], ['الصنف', it.name], ['كود الصنف', it.code],
      ['كود المصنع', it.factoryCode || '—'], ['الكمية المصروفة', qty(r.qty) + ' ' + it.unit], ['أمر التشغيل', r.workOrder],
      ['اسم المستلم', r.recipient], ['أمين المخزن', r.createdByName], ['تاريخ الصرف', fmtDate(r.issuedAt || r.decidedAt)]];
    return '<div class="permit-wrap"><div class="permit-toolbar no-print"><button class="btn" data-act="print">طباعة</button><button class="btn ghost" data-act="back">رجوع</button></div>' +
      '<div class="permit"><div class="p-head"><div class="co">' + esc(db.meta.company) + '<small>إدارة المخازن</small></div>' +
      '<div class="doc"><div class="t">إذن صرف مخزني</div><div class="n">No. ' + esc(r.permitNo) + '</div></div></div>' +
      '<table><tbody>' + rows.map(function (x) { return '<tr><th>' + esc(x[0]) + '</th><td>' + esc(x[1]) + '</td></tr>'; }).join('') + '</tbody></table>' +
      '<div class="note-box"><div class="lbl">ملاحظات</div>' + esc(r.note || '') + '</div>' +
      '<div class="sigs"><div class="sig"><div class="role">المستلم</div><div class="small">الاسم: ' + esc(r.recipient) + '</div><div class="line"><span>التوقيع</span><span>................</span></div></div>' +
      '<div class="sig"><div class="role">أمين المخزن</div><div class="small">الاسم: ' + esc(r.createdByName) + '</div><div class="line"><span>التوقيع</span><span>................</span></div></div></div>' +
      '<div class="p-foot"><span>' + esc(db.meta.company) + ' — نظام المخازن</span><span>صفحة 1 من 1</span></div></div></div>';
  }

  /* ---------- بدء التشغيل ---------- */
  async function boot() {
    try {
      var rows = await Store.pullAll();
      if (rows.length) { db = rowsToDb(rows); snap = indexRows(rows); restoreSession(); }
    } catch (e) { bootErr = e.message || 'تعذر الاتصال بقاعدة البيانات'; }
    render();
    if (db) {
      pollTimer = setInterval(function () { refresh(false).catch(function () {}); }, 12000);
      window.addEventListener('focus', function () { refresh(false).catch(function () {}); });
    }
  }
  boot();
})();
