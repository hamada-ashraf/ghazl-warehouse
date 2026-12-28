/* نظام مخازن مصنع غزل ونسيج — منطق النظام (نقي، يعمل في المتصفح وفي الاختبار) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var TYPES = {
    cotton: { key: 'cotton', prefix: 'Y', label: 'قطن خام' },
    yarn: { key: 'yarn', prefix: 'G', label: 'غزل' },
    fabric: { key: 'fabric', prefix: 'F', label: 'تام' },
    parts: { key: 'parts', prefix: 'P', label: 'قطع غيار' },
    dye: { key: 'dye', prefix: 'D', label: 'أصباغ وكيماويات' },
    wip: { key: 'wip', prefix: 'W', label: 'تحت التشغيل' },
    waste: { key: 'waste', prefix: 'S', label: 'هوالك' }
  };
  var TYPE_ORDER = ['cotton', 'yarn', 'fabric', 'parts', 'dye', 'wip', 'waste'];
  var UNITS = ['كجم', 'عدد', 'متر'];

  /* ---------- sha256 (للتحقق من كلمة السر) ---------- */
  function sha256(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    var maxWord = Math.pow(2, 32), result = '', words = [], asciiBitLength = ascii.length * 8;
    var hash = sha256.h = sha256.h || [], k = sha256.k = sha256.k || [], primeCounter = k.length;
    var isComposite = {};
    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (var i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii.length; i++) {
      var j = ascii.charCodeAt(i);
      if (j >> 8) return '';
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16), oldHash = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2];
        var a = hash[0], e = hash[4];
        var temp1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i]
          + (w[i] = (i < 16) ? w[i] : (
            w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7]
            + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        var temp2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }
  function hashPass(pass, salt) { return sha256(salt + '|' + pass); }
  function makeSalt() { return sha256(String(Date.now()) + Math.random()).slice(0, 16); }

  /* ---------- أدوات ---------- */
  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }
  function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
  function nowIso() { return new Date().toISOString(); }
  function pad(n, len) { n = String(n); while (n.length < len) n = '0' + n; return n; }

  function newDb(company) {
    return {
      version: 1,
      meta: { company: company || 'مصنع غزل ونسيج', createdAt: nowIso() },
      users: [], warehouses: [], items: [], receipts: [], requests: [], movements: [], stocktakes: [],
      counters: { Y: 0, G: 0, F: 0, P: 0, D: 0, W: 0, S: 0, req: 0, permit: 0, receipt: 0, item: 0, stocktake: 0 }
    };
  }

  function fail(msg) { var e = new Error(msg); e.userMessage = msg; throw e; }

  /* ---------- المستخدمون ---------- */
  function addUser(db, u) {
    if (!u || !u.name || !u.username || !u.password) fail('لازم تكتب الاسم واسم الدخول وكلمة السر');
    if (String(u.password).length < 4) fail('كلمة السر لازم 4 حروف أو أرقام على الأقل');
    var uname = String(u.username).trim().toLowerCase();
    if (db.users.some(function (x) { return x.username === uname; })) fail('اسم الدخول "' + u.username + '" مستخدم بالفعل');
    if (u.role !== 'admin' && u.role !== 'keeper') fail('نوع الحساب غير صحيح');
    if (u.role === 'keeper' && !(u.warehouseIds && u.warehouseIds.length)) fail('أمين المخزن لازم يتحدد له مخزن');
    var salt = makeSalt();
    var user = {
      id: uid('u'), name: String(u.name).trim(), username: uname, salt: salt,
      pass: hashPass(u.password, salt), role: u.role,
      warehouseIds: (u.warehouseIds || []).slice(), active: true, createdAt: nowIso()
    };
    db.users.push(user);
    return user;
  }

  function login(db, username, password) {
    var uname = String(username || '').trim().toLowerCase();
    var u = db.users.find(function (x) { return x.username === uname; });
    if (!u || !u.active) return null;
    if (hashPass(password || '', u.salt) !== u.pass) return null;
    return u;
  }

  function setPassword(db, userId, newPass) {
    var u = db.users.find(function (x) { return x.id === userId; });
    if (!u) fail('المستخدم غير موجود');
    if (String(newPass || '').length < 4) fail('كلمة السر لازم 4 حروف أو أرقام على الأقل');
    u.salt = makeSalt(); u.pass = hashPass(newPass, u.salt);
    return u;
  }

  /* ---------- المخازن والأصناف ---------- */
  function addWarehouse(db, w) {
    if (!w || !w.name) fail('اكتب اسم المخزن');
    if (!TYPES[w.type]) fail('نوع المخزن غير صحيح');
    var wh = { id: uid('w'), name: String(w.name).trim(), type: w.type, active: true, createdAt: nowIso() };
    db.warehouses.push(wh);
    return wh;
  }

  function nextItemCode(db, type) {
    var t = TYPES[type];
    if (!t) fail('نوع الصنف غير صحيح');
    db.counters[t.prefix] = (db.counters[t.prefix] || 0) + 1;
    return t.prefix + '-' + pad(db.counters[t.prefix], 4);
  }

  function addItem(db, it) {
    if (!it || !it.name) fail('اكتب اسم الصنف');
    if (!TYPES[it.type]) fail('نوع الصنف غير صحيح');
    if (UNITS.indexOf(it.unit) === -1) fail('الوحدة غير صحيحة');
    var code = it.code ? String(it.code).trim() : nextItemCode(db, it.type);
    if (db.items.some(function (x) { return x.code === code; })) fail('كود الصنف "' + code + '" مستخدم بالفعل');
    var item = {
      id: uid('i'), code: code, factoryCode: (it.factoryCode || '').trim(),
      name: String(it.name).trim(), type: it.type, unit: it.unit,
      minLevel: it.minLevel === '' || it.minLevel == null ? null : round2(it.minLevel),
      createdAt: nowIso()
    };
    db.items.push(item);
    return item;
  }

  function itemById(db, id) { return db.items.find(function (x) { return x.id === id; }); }
  function whById(db, id) { return db.warehouses.find(function (x) { return x.id === id; }); }

  function userWarehouses(db, user) {
    if (!user) return [];
    if (user.role === 'admin') return db.warehouses.slice();
    return db.warehouses.filter(function (w) { return user.warehouseIds.indexOf(w.id) !== -1; });
  }
  function canUseWarehouse(db, user, warehouseId) {
    if (!user) return false;
    if (user.role === 'admin') return true;
    return user.warehouseIds.indexOf(warehouseId) !== -1;
  }

  /* ---------- الرصيد والحركة ---------- */
  function balance(db, itemId, warehouseId) {
    var b = 0;
    for (var i = 0; i < db.movements.length; i++) {
      var m = db.movements[i];
      if (m.itemId !== itemId || m.warehouseId !== warehouseId) continue;
      b += (m.kind === 'in' ? m.qty : -m.qty);
    }
    return round2(b);
  }

  function itemBalances(db, itemId) {
    return db.warehouses.map(function (w) {
      return { warehouseId: w.id, warehouseName: w.name, qty: balance(db, itemId, w.id) };
    });
  }

  function movementsOf(db, itemId, warehouseId) {
    return db.movements
      .filter(function (m) { return m.itemId === itemId && (!warehouseId || m.warehouseId === warehouseId); })
      .sort(function (a, b) { return a.ts < b.ts ? 1 : -1; });
  }

  function warehouseTotals(db, warehouseId) {
    var map = {};
    db.movements.forEach(function (m) {
      if (warehouseId && m.warehouseId !== warehouseId) return;
      var key = m.warehouseId;
      map[key] = map[key] || { warehouseId: key, items: 0, qty: 0 };
    });
    db.warehouses.forEach(function (w) {
      if (warehouseId && w.id !== warehouseId) return;
      map[w.id] = map[w.id] || { warehouseId: w.id, items: 0, qty: 0 };
      var n = 0, q = 0;
      db.items.forEach(function (it) {
        var b = balance(db, it.id, w.id);
        if (b > 0) { n++; q += b; }
      });
      map[w.id].items = n; map[w.id].qty = round2(q);
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }

  /* ---------- الاستلام ---------- */
  function receive(db, user, r) {
    if (!user) fail('لازم تسجل دخول');
    var item = itemById(db, r.itemId);
    if (!item) fail('اختر الصنف');
    var wh = whById(db, r.warehouseId);
    if (!wh) fail('اختر المخزن');
    if (!canUseWarehouse(db, user, wh.id)) fail('مش مسموح لك تصرف أو تستلم في المخزن ده');
    var qty = round2(r.qty);
    if (!(qty > 0)) fail('الكمية لازم تكون أكبر من صفر');
    if (!r.lot || !String(r.lot).trim()) fail('اكتب رقم اللوت');
    if (!r.supplier || !String(r.supplier).trim()) fail('اكتب اسم المورد');
    db.counters.receipt = (db.counters.receipt || 0) + 1;
    var receipt = {
      id: uid('r'), no: 'IN-' + pad(db.counters.receipt, 4),
      itemId: item.id, warehouseId: wh.id, qty: qty,
      lot: String(r.lot).trim(), supplier: String(r.supplier).trim(),
      grade: (r.grade || '').trim(), date: r.date || nowIso(),
      note: (r.note || '').trim(), userId: user.id, userName: user.name, createdAt: nowIso()
    };
    db.receipts.push(receipt);
    db.movements.push({
      id: uid('m'), itemId: item.id, warehouseId: wh.id, kind: 'in', qty: qty,
      refType: 'receipt', refId: receipt.id, refNo: receipt.no,
      userId: user.id, userName: user.name, ts: receipt.date || nowIso(),
      note: 'استلام — لوت ' + receipt.lot
    });
    return receipt;
  }

  /* ---------- طلب الصرف ---------- */
  function createRequest(db, user, r) {
    if (!user) fail('لازم تسجل دخول');
    if (user.role !== 'keeper') fail('طلب الصرف بيتعمل من حساب أمين المخزن');
    var item = itemById(db, r.itemId);
    if (!item) fail('اختر الصنف');
    var wh = whById(db, r.warehouseId);
    if (!wh) fail('اختر المخزن');
    if (!canUseWarehouse(db, user, wh.id)) fail('مش مسموح لك تصرف من المخزن ده');
    var qty = round2(r.qty);
    if (!(qty > 0)) fail('الكمية لازم تكون أكبر من صفر');
    if (!r.workOrder || !String(r.workOrder).trim()) fail('اكتب أمر التشغيل');
    if (!r.recipient || !String(r.recipient).trim()) fail('اكتب اسم اللي هيستلم');
    var avail = balance(db, item.id, wh.id);
    if (qty > avail) fail('الرصيد المتاح في ' + wh.name + ' هو ' + avail + ' ' + item.unit + ' بس');
    db.counters.req = (db.counters.req || 0) + 1;
    var req = {
      id: uid('q'), no: 'S-' + pad(db.counters.req, 4),
      itemId: item.id, warehouseId: wh.id, qty: qty,
      workOrder: String(r.workOrder).trim(), recipient: String(r.recipient).trim(),
      note: (r.note || '').trim(), status: 'pending',
      createdBy: user.id, createdByName: user.name, createdAt: nowIso(),
      decidedBy: null, decidedByName: null, decidedAt: null, rejectReason: null,
      permitNo: null, issuedAt: null
    };
    db.requests.push(req);
    return req;
  }

  function requestById(db, id) { return db.requests.find(function (x) { return x.id === id; }); }

  function approveRequest(db, user, requestId) {
    if (!user) fail('لازم تسجل دخول');
    if (user.role !== 'admin') fail('الموافقة من الإدارة بس');
    var req = requestById(db, requestId);
    if (!req) fail('الطلب غير موجود');
    if (req.status !== 'pending') fail('الطلب ده اتحسم قبل كده');
    if (req.createdBy === user.id) fail('مينفعش توافق على طلبك بنفسك');
    var item = itemById(db, req.itemId);
    var wh = whById(db, req.warehouseId);
    var avail = balance(db, req.itemId, req.warehouseId);
    if (req.qty > avail) fail('الرصيد بقى ' + avail + ' ' + (item ? item.unit : '') + ' — مش كفاية للصرف');
    db.counters.permit = (db.counters.permit || 0) + 1;
    req.status = 'approved';
    req.decidedBy = user.id; req.decidedByName = user.name; req.decidedAt = nowIso();
    req.permitNo = 'P-' + pad(db.counters.permit, 4);
    req.issuedAt = nowIso();
    db.movements.push({
      id: uid('m'), itemId: req.itemId, warehouseId: req.warehouseId, kind: 'out', qty: req.qty,
      refType: 'request', refId: req.id, refNo: req.no,
      userId: user.id, userName: user.name, ts: req.issuedAt,
      note: 'صرف — أمر تشغيل ' + req.workOrder + ' — استلم: ' + req.recipient
    });
    return req;
  }

  function rejectRequest(db, user, requestId, reason) {
    if (!user) fail('لازم تسجل دخول');
    if (user.role !== 'admin') fail('الرفض من الإدارة بس');
    var req = requestById(db, requestId);
    if (!req) fail('الطلب غير موجود');
    if (req.status !== 'pending') fail('الطلب ده اتحسم قبل كده');
    if (!reason || !String(reason).trim()) fail('لازم تكتب سبب الرفض');
    req.status = 'rejected';
    req.decidedBy = user.id; req.decidedByName = user.name; req.decidedAt = nowIso();
    req.rejectReason = String(reason).trim();
    return req;
  }

  function requestsFor(db, user, filter) {
    var list = db.requests.slice();
    if (user.role !== 'admin') {
      list = list.filter(function (q) { return q.createdBy === user.id; });
    }
    if (filter && filter.status) list = list.filter(function (q) { return q.status === filter.status; });
    if (filter && filter.warehouseId) list = list.filter(function (q) { return q.warehouseId === filter.warehouseId; });
    return list.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  }

  function receiptsFor(db, user) {
    var list = db.receipts.slice();
    if (user.role !== 'admin') list = list.filter(function (r) { return r.warehouseId && canUseWarehouse(db, user, r.warehouseId); });
    return list.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  }

  function pendingCount(db, user) {
    return requestsFor(db, user, { status: 'pending' }).length;
  }

  function fmtQty(n) {
    n = round2(n);
    return (Math.round(n) === n ? String(n) : n.toFixed(2));
  }

  /* ---------- الجرد ---------- */
  function createStocktake(db, user, st) {
    if (!user) fail('لازم تسجل دخول');
    var wh = whById(db, st.warehouseId);
    if (!wh) fail('اختر المخزن');
    if (!canUseWarehouse(db, user, wh.id)) fail('مش مسموح لك تجرد المخزن ده');
    var lines = [], diffs = 0;
    (st.lines || []).forEach(function (l) {
      var item = itemById(db, l.itemId);
      if (!item || item.type !== wh.type) return;
      if (l.actual === '' || l.actual == null || isNaN(Number(l.actual))) return;
      var book = balance(db, item.id, wh.id);
      var actual = round2(Number(l.actual));
      if (actual < 0) fail('الكمية الفعلية مش ممكن تكون بالسالب');
      var diff = round2(actual - book);
      lines.push({ itemId: item.id, itemName: item.name, itemCode: item.code, unit: item.unit, book: book, actual: actual, diff: diff });
      if (diff !== 0) diffs++;
    });
    if (!lines.length) fail('مفيش أصناف متسجلة في الجرد');
    db.counters.stocktake = (db.counters.stocktake || 0) + 1;
    var doc = {
      id: uid('st'), no: 'ST-' + pad(db.counters.stocktake, 4), warehouseId: wh.id,
      date: st.date || nowIso(), userId: user.id, userName: user.name,
      note: (st.note || '').trim(), lines: lines, diffs: diffs, createdAt: nowIso()
    };
    db.stocktakes.push(doc);
    lines.forEach(function (l) {
      if (l.diff === 0) return;
      db.movements.push({
        id: uid('m'), itemId: l.itemId, warehouseId: wh.id, kind: l.diff > 0 ? 'in' : 'out',
        qty: Math.abs(l.diff), refType: 'stocktake', refId: doc.id, refNo: doc.no,
        userId: user.id, userName: user.name, ts: doc.date,
        note: 'تسوية جرد — الدفتري ' + fmtQty(l.book) + ' / الفعلي ' + fmtQty(l.actual)
      });
    });
    return doc;
  }

  function stocktakesFor(db, user) {
    var list = db.stocktakes.slice();
    if (user.role !== 'admin') list = list.filter(function (s) { return canUseWarehouse(db, user, s.warehouseId); });
    return list.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  }

  return {
    TYPES: TYPES, UNITS: UNITS,
    newDb: newDb, uid: uid, round2: round2, fmtQty: fmtQty, pad: pad,
    hashPass: hashPass,
    addUser: addUser, login: login, setPassword: setPassword,
    addWarehouse: addWarehouse, addItem: addItem, itemById: itemById, whById: whById,
    userWarehouses: userWarehouses, canUseWarehouse: canUseWarehouse,
    balance: balance, itemBalances: itemBalances, movementsOf: movementsOf, warehouseTotals: warehouseTotals,
    receive: receive, receiptsFor: receiptsFor,
    createRequest: createRequest, requestById: requestById, approveRequest: approveRequest,
    rejectRequest: rejectRequest, requestsFor: requestsFor, pendingCount: pendingCount,
    createStocktake: createStocktake, stocktakesFor: stocktakesFor, TYPE_ORDER: TYPE_ORDER
  };
});
