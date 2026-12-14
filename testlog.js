// 試験モードの記録（管理者がこの端末でオンにしたときだけ）。端末の中に残し、どこにも送らない。
// 伝票番号・画像・名前は入れない。念のため、長い数字とメールアドレスは伏せてから残す。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    var T = factory();
    var log = T.create(root.localStorage, Date.now);
    root.LPSTest = log;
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
  var MAX = 300, ON = 'lps.test', LOG = 'lps.testlog';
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
        return ['【試験モードの記録】' + lines.length + '件（番号・画像・名前は入っていません）', head || ''].concat(lines).join('\n');
      }
    };
  }
  return { MAX: MAX, clean: clean, create: create };
});
