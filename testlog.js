// 試験モードの記録（管理者画面か伝票チェックの歯車でオンにするか、アドレスに ?test=1 を付けて開いた端末だけ）。端末の中に残し、どこにも送らない。
// 伝票番号・画像・名前は入れない。念のため、長い数字とメールアドレスは伏せてから残す。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    var T = factory();
    var log = T.create(root.localStorage, Date.now);
    root.LPSTest = log;
    if (/[?&]test=1\b/.test((root.location && root.location.search) || '')) log.set(true);
    root.addEventListener('error', function (e) {
      log.add('error', { at: String(e.filename || '').split('/').pop() + ':' + (e.lineno || 0), msg: e.message });
    });
    root.addEventListener('unhandledrejection', function (e) {
      var r = e.reason;
      log.add('error', { at: 'promise', msg: (r && (r.message || r.name)) || String(r) });
    });
    root.addEventListener('load', function () {
      var n = root.performance && root.performance.getEntriesByType('navigation')[0];
      log.add('open', { page: root.location.pathname.split('/').pop() || 'index.html', ms: n ? Math.round(n.domContentLoadedEventEnd) : -1 });
    });
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAX = 2000, ON = 'lps.test', LOG = 'lps.testlog';
  var VER = '1215c'; // 記録がどの版のものか分かるように、記録の取り方か画面を変えたら書き換える
  // 記録の頭に付ける数え上げ（改善する場所が分かるように、遅さ・間隔・「なし」の中身を分けて数える）
  function med(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.floor(a.length / 2)] : null; }
  function pct(a, p) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : null; }
  function summary(list) {
    var n = {}, via = {}, why = {}, secs = { ocr: [], bar: [] }, gaps = [], waits = [], cams = [], ready = [], frames = [], avgs = [];
    var ngNear = { close: 0, far: 0, badCheck: 0 }, slow = 0, holds = { ok: 0, ng: 0 }, holdMs = [];
    list.forEach(function (r) {
      n[r.e] = (n[r.e] || 0) + 1;
      if (r.e === 'read') {
        via[r.via] = (via[r.via] || 0) + 1;
        if (r.again) n.again = (n.again || 0) + 1; else if (r.hit) n.hit = (n.hit || 0) + 1; else {
          n.miss = (n.miss || 0) + 1;
          if (r.chk === false) ngNear.badCheck++; else if (typeof r.near === 'number') ngNear.close++; else ngNear.far++;
        }
        if (r.check) n.check = (n.check || 0) + 1;
        if (typeof r.sec === 'number') { (secs[r.via === 'bar' ? 'bar' : 'ocr']).push(r.sec); if (r.sec > 5) slow++; }
        if (typeof r.gap === 'number' && r.gap < 90) gaps.push(r.gap);
        if (typeof r.wait === 'number' && r.wait < 90) waits.push(r.wait);
      }
      if (r.e === 'camera' && typeof r.ms === 'number') cams.push(r.ms);
      if (r.e === 'ocrReady' && typeof r.ms === 'number') ready.push(r.ms);
      if (r.e === 'camstop') { if (typeof r.frames === 'number') frames.push(r.frames); if (typeof r.avgMs === 'number') avgs.push(r.avgMs); }
      if (r.e === 'holdEnd') { holds[r.kind === 'ng' ? 'ng' : 'ok']++; if (typeof r.ms === 'number') holdMs.push(r.ms / 1000); }
      if (r.e === 'mark') why[r.why] = (why[r.why] || 0) + 1;
      if (r.e === 'photo' && !r.found) n.photoNone = (n.photoNone || 0) + 1;
    });
    var join = function (o) { return Object.keys(o).map(function (k) { return k + ' ' + o[k]; }).join('・') || 'なし'; };
    var c = function (k) { return n[k] || 0; };
    var fmt = function (v, u) { return v == null ? '―' : v + (u || ''); };
    return [
      '読み取り ' + c('read') + '回（あり ' + c('hit') + '・なし ' + c('miss') + '・読み取り済み ' + c('again') + '・要確認 ' + c('check') + '）読み方: ' + join(via),
      '確定までの秒（映してから）：文字 真ん中 ' + fmt(med(secs.ocr)) + '・最長 ' + fmt(secs.ocr.length ? Math.max.apply(null, secs.ocr) : null) + '（' + secs.ocr.length + '回）／バーコード 真ん中 ' + fmt(med(secs.bar)) + '（' + secs.bar.length + '回）／5秒より遅い ' + slow + '回',
      '次の伝票までの間隔（秒）：真ん中 ' + fmt(med(gaps)) + '・遅い方の1割 ' + fmt(pct(gaps, 0.9)) + '／うち、結果の表示が終わってから読むまで 真ん中 ' + fmt(med(waits)) + '（表示の長さは「結果を表示する時間」）',
      '「なし」' + c('miss') + '回の中身：一覧に1〜3桁ちがいの番号がある（読み違いの疑い）' + ngNear.close + '・検算が合わない ' + ngNear.badCheck + '・一覧に近い番号が無い（本当に一覧に無い）' + ngNear.far,
      '読めなかった ' + c('unread') + '・読み取り後の直し ' + c('fix') + '・読めなかった分の手入力 ' + c('unreadFixed') + '・「次へ」で飛ばした ' + c('skip') + '・結果の表示が時間で終わった ' + c('holdEnd'),
      'カメラ：起動 真ん中 ' + fmt(med(cams), 'ms') + '（' + cams.length + '回）・文字認識の準備 ' + fmt(med(ready) == null ? null : Math.round(med(ready) / 100) / 10, '秒') + '・1コマの読み 平均 ' + fmt(med(avgs), 'ms') + '・止めた回数 ' + c('camstop'),
      '写真 ' + c('photo') + '枚（番号なし ' + c('photoNone') + '）・エラー ' + c('error') + '・カメラの失敗 ' + c('cameraError') + '・複数の番号を同時に読んだ ' + c('multi'),
      '気になった ' + c('mark') + '回: ' + join(why)
    ];
  }
  function clean(v) {
    return String(v).replace(/[^\s()<>]+@[^\s()<>]+/g, '@').replace(/\d(?:[\d\- ]{2,}\d)/g, '#').slice(0, 120);
  }
  function create(store, now) {
    function read() { try { var a = JSON.parse(store.getItem(LOG)); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
    function on() { try { return store.getItem(ON) === '1'; } catch (e) { return false; } }
    return {
      on: on,
      set: function (v) { try { if (v) store.setItem(ON, '1'); else store.removeItem(ON); } catch (e) {} },
      add: function (event, data) {
        if (!on()) return;
        var rec = { t: now(), e: event }, k;
        for (k in data || {}) {
          var v = data[k];
          if (v === undefined || v === null || v === '') continue;
          rec[k] = typeof v === 'number' || typeof v === 'boolean' ? v : clean(v);
        }
        var a = read(); a.push(rec);
        try { store.setItem(LOG, JSON.stringify(a.slice(-MAX))); } catch (e) {}
      },
      count: function () { return read().length; },
      clear: function () { try { store.removeItem(LOG); } catch (e) {} },
      // 貼り付けて伝えるための文。時刻は日本時間
      text: function (head) {
        var lines = read().map(function (r) {
          var at = new Date(r.t + 9 * 3600000).toISOString().slice(5, 19).replace('T', ' ');
          var rest = Object.keys(r).filter(function (k) { return k !== 't' && k !== 'e'; }).map(function (k) { return k + '=' + r[k]; });
          return at + ' ' + r.e + (rest.length ? ' ' + rest.join(' ') : '');
        });
        return ['【試験モードの記録】' + lines.length + '件（番号・画像は入っていません）版 ' + VER, head || '', '--- まとめ ---'].concat(summary(read()), ['--- 記録 ---'], lines).join('\n');
      }
    };
  }
  return { MAX: MAX, VER: VER, clean: clean, create: create, summary: summary };
});
