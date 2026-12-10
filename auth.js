// ログイン画面（メールに届く6桁の番号）。アプリを選ぶ画面（index.html）と各アプリの <head> で auth-config.js の次に読む。
// 画面の題字は、そのページの <html data-app-name="…">。1回ログインすれば、同じ場所のどのページも開ける。
// ログインでサーバーに送るのはメールアドレス・番号・端末の鍵と、登録の申請のときの名前だけ。伝票の情報は送らない。
// 意見箱（iken.html）は window.LPSAuth.send で、本文と匿名かどうかを端末の鍵と一緒に送る。
(function () {
  'use strict';
  var URL_ = String(window.LPS_AUTH_URL || '').trim();
  if (!URL_) return; // 設定前はログインを求めない

  var STORE = 'lpsAuth';          // { key, email, expires }
  var PENDING = 'lpsAuthPending'; // { email, sentAt } 番号を待っている間にページが読み直されても続きから
  var NOTE = 'lpsAuthNote';       // 読み直した後に出す知らせ
  var CODE_MS = 10 * 60000, RESEND_MS = 60000, RECHECK_MS = 30 * 60000;

  var mem = {}; // 端末に保存できないときだけ使う（開いている間だけ有効）
  function read(k) {
    if (k in mem) return mem[k];
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function write(k, v) {
    try {
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v));
      delete mem[k];
      return true;
    } catch (e) { mem[k] = v; return false; }
  }
  function session() {
    var s = read(STORE);
    return s && typeof s.key === 'string' && s.key && Number(s.expires) > Date.now() ? s : null;
  }

  var locked = false;

  // ログインするまでカメラを使わせない
  var md = navigator.mediaDevices;
  if (md && md.getUserMedia) {
    var realGum = md.getUserMedia.bind(md);
    md.getUserMedia = function (c) {
      if (locked) return Promise.reject(new DOMException('ログインが必要です', 'NotAllowedError'));
      return realGum(c);
    };
  }

  // ---------- サーバーを呼ぶ ----------
  // Content-Type を text/plain にすると、事前確認（OPTIONS）の通信が起きない
  function call(data) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, 30000);
    return fetch(URL_, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(data),
      credentials: 'omit', redirect: 'follow', cache: 'no-store', referrerPolicy: 'no-referrer', signal: ctl.signal
    }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
  }

  // ---------- ログインできている端末の確認（裏で） ----------
  var lastCheck = 0, checking = false;
  function recheck(force) {
    var s = session();
    if (!s) { if (!locked) kick(read(STORE) ? 'old' : ''); return; }
    if (checking || navigator.onLine === false || (!force && Date.now() - lastCheck < RECHECK_MS)) return;
    checking = true;
    call({ action: 'check', key: s.key }).then(function (r) {
      checking = false;
      if (!r || r.ok !== true) return; // 調べられなかったときは、そのまま使える
      lastCheck = Date.now();
      var now = read(STORE);
      if (!now || now.key !== s.key) return;
      if (r.valid === false) kick('revoked');
      else if (Number(r.expires) > 0) write(STORE, { key: s.key, email: s.email, expires: Number(r.expires) });
    }, function () { checking = false; }); // 電波が弱いときなど
  }
  // 鍵を消して読み直す（動いているカメラも確実に止まる）
  function kick(why) {
    write(STORE, null);
    try { if (why) sessionStorage.setItem(NOTE, why); } catch (e) {}
    location.reload();
  }

  // ---------- アプリから使う ----------
  window.LPSAuth = {
    // この端末の鍵を付けてサーバーに送る
    send: function (data) {
      var s = session();
      if (!s) return Promise.resolve({ ok: false, error: 'auth' });
      return call(Object.assign({}, data, { key: s.key }));
    },
    // サーバーに「鍵が使えない」と言われたとき：ログイン画面に戻す
    relogin: function () { kick(session() ? 'revoked' : 'old'); }
  };

  // ---------- 画面 ----------
  var CSS = [
    'html.lps-locked, html.lps-locked body { overflow: hidden !important; }',
    'html.lps-locked body > :not(#lpsAuth) { visibility: hidden !important; }',
    'html.lps-locked::before { content: ""; position: fixed; inset: 0; background: #fff; z-index: 2147483646; }',
    '#lpsAuth { position: fixed; inset: 0; z-index: 2147483647; overflow-y: auto; overscroll-behavior: contain; background: #fff; color: #000; border-top: 6px solid #D90000;',
    '  font-family: "Segoe UI", Verdana, "游ゴシック", YuGothic, "Hiragino Kaku Gothic ProN", Meiryo, sans-serif; font-size: 16px; line-height: 1.5; text-align: left; }',
    '#lpsAuth * { box-sizing: border-box; border-radius: 0; margin: 0; padding: 0; letter-spacing: normal; }',
    /* 上からの固定の位置に置く（中央そろえにすると、キーボードが出たとき部品が動く）。下の余白はキーボードの分だけ送れるように */
    '#lpsAuth .la-wrap { width: 100%; max-width: 400px; margin: 0 auto; padding: 14px 20px 360px; }',
    '#lpsAuth .la-head { display: flex; align-items: center; gap: 14px; height: 64px; }',
    '#lpsAuth .la-head img { width: 72px; height: 63px; object-fit: contain; flex: none; }',
    '#lpsAuth .la-co { font-size: 13px; color: #555; white-space: nowrap; }',
    '#lpsAuth h1 { font-family: "Times New Roman", "游明朝", "Yu Mincho", YuMincho, "Hiragino Mincho ProN", serif; font-size: 25px; line-height: 1.3; font-weight: 700; white-space: nowrap; }',
    '#lpsAuth .la-modes { display: grid; grid-template-columns: 1fr 1fr; margin-top: 12px; border-bottom: 2px solid #222; height: 46px; }',
    '#lpsAuth .la-modes button { border: 0; background: #fff; color: #555; font: inherit; border-bottom: 4px solid transparent; height: 44px; cursor: pointer; }',
    '#lpsAuth .la-modes button[aria-pressed="true"] { color: #000; font-weight: 700; border-bottom-color: #D90000; }',
    '#lpsAuth label { display: block; font-size: 14px; font-weight: 700; height: 22px; margin-top: 12px; white-space: nowrap; }',
    '#lpsAuth input { display: block; width: 100%; height: 48px; border: 2px solid #222; background: #fff; color: #000; padding: 0 12px; font: inherit; font-size: 18px; -webkit-appearance: none; appearance: none; }',
    '#lpsAuth input:disabled { border-color: #CCC; background: #F4F4F4; }',
    '#lpsAuth #laCode { font-size: 26px; letter-spacing: .35em; text-align: center; font-variant-numeric: tabular-nums; }',
    '#lpsAuth .la-btn { display: block; width: 100%; height: 48px; margin-top: 10px; border: 2px solid #D90000; background: #D90000; color: #fff; font: inherit; font-size: 17px; font-weight: 700; cursor: pointer; white-space: nowrap; }',
    '#lpsAuth .la-btn.la-sub { background: #fff; color: #D90000; }',
    '#lpsAuth .la-btn:disabled { border-color: #CCC; background: #EEE; color: #666; cursor: default; }',
    '#lpsAuth .la-msg { height: 62px; margin-top: 10px; padding: 7px 10px; border-left: 4px solid transparent; font-size: 14px; line-height: 22px; overflow: hidden; }',
    '#lpsAuth .la-msg[data-kind="wait"] { border-left-color: #888; background: #F4F4F4; }',
    '#lpsAuth .la-msg[data-kind="ok"] { border-left-color: #0B7A3E; background: #EDF7F1; }',
    '#lpsAuth .la-msg[data-kind="error"] { border-left-color: #D90000; background: #FDEEEE; color: #8A0000; font-weight: 700; }',
    '#lpsAuth .la-off { visibility: hidden; }',
    /* 番号の欄と名前の欄は同じ場所に重ねる（切り替えても、ほかの部品は動かない） */
    '#lpsAuth .la-stack { display: grid; }',
    '#lpsAuth .la-stack > form { grid-area: 1 / 1; }',
    '#lpsAuth :focus-visible { outline: 3px solid #FFB400; outline-offset: 2px; }'
  ].join('\n');

  var HTML =
    '<div class="la-wrap">' +
    '<div class="la-head"><img src="img/logo.png" alt=""><div><div class="la-co">株式会社リプス・ワークス</div><h1 id="laTitle">伝票チェック</h1></div></div>' +
    '<div class="la-modes"><button type="button" id="laModeLogin" aria-pressed="true">ログイン</button><button type="button" id="laModeApply" aria-pressed="false">はじめての方</button></div>' +
    '<form id="laMailForm" novalidate>' +
    '<label for="laMail" id="laMailLabel">メールアドレス</label>' +
    '<input id="laMail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="100" enterkeyhint="send">' +
    '<button class="la-btn" id="laSend" type="submit">番号を送る</button>' +
    '</form>' +
    '<div class="la-msg" id="laMsg" role="status" aria-live="polite"></div>' +
    '<div class="la-stack">' +
    '<form id="laNameForm" class="la-off" novalidate>' +
    '<label for="laName">お名前</label>' +
    '<input id="laName" type="text" autocomplete="name" maxlength="40" enterkeyhint="send">' +
    '<button class="la-btn" id="laApply" type="submit">登録を申請</button>' +
    '</form>' +
    '<form id="laCodeForm" novalidate>' +
    '<label for="laCode">メールに届いた6桁の番号</label>' +
    '<input id="laCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="12" enterkeyhint="go" disabled>' +
    '<button class="la-btn" id="laOpen" type="submit" disabled>開く</button>' +
    '</form>' +
    '</div>' +
    '</div>';

  var root = null, el = {}, mode = 'login', busy = '', sentTo = '', sentAt = 0, tick = null, observer = null;

  function $(id) { return el[id] || (el[id] = root.querySelector('#' + id)); }
  function mailValue() { return $('laMail').value.normalize('NFKC').trim().toLowerCase(); }
  function nameValue() { return $('laName').value.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, '').trim().slice(0, 40); }
  function mailOk(v) { return /^[a-z0-9_][a-z0-9._+\-]*@[a-z0-9\-]+(\.[a-z0-9\-]+)*\.[a-z]{2,}$/.test(v); }
  function say(text, kind) { var m = $('laMsg'); m.textContent = text; m.setAttribute('data-kind', kind || ''); }

  function paint() {
    var apply = mode === 'apply';
    var v = mailValue();
    var waiting = !apply && sentTo && v === sentTo ? Math.ceil((sentAt + RESEND_MS - Date.now()) / 1000) : 0;
    var codeReady = !apply && !!sentTo && v === sentTo;
    var send = $('laSend');
    send.textContent = busy === 'send' ? '送っています…' :
      waiting > 0 ? 'もう一度送る（あと' + waiting + '秒）' : (sentTo && v === sentTo ? 'もう一度送る' : '番号を送る');
    send.disabled = !!busy || waiting > 0;
    send.classList.toggle('la-sub', codeReady);
    send.classList.toggle('la-off', apply); // 申請は下の「登録を申請」から。場所は残して見えなくする
    $('laApply').textContent = busy === 'apply' ? '申請しています…' : '登録を申請';
    $('laApply').disabled = !!busy;
    $('laName').readOnly = !!busy;
    $('laNameForm').classList.toggle('la-off', !apply);
    $('laOpen').textContent = busy === 'verify' ? '確かめています…' : '開く';
    $('laOpen').disabled = !!busy || !codeReady;
    $('laCode').disabled = !codeReady;
    $('laCodeForm').classList.toggle('la-off', apply); // 場所は残して見えなくする
    $('laMail').readOnly = !!busy;
    $('laModeLogin').setAttribute('aria-pressed', String(!apply));
    $('laModeApply').setAttribute('aria-pressed', String(apply));
    $('laModeLogin').disabled = $('laModeApply').disabled = !!busy;
    if (waiting > 0 && !tick) tick = setInterval(paint, 1000);
    if (waiting <= 0 && tick) { clearInterval(tick); tick = null; }
  }

  function setMode(m) {
    mode = m;
    if (m === 'apply') say('メールアドレスとお名前を入れて申請します。承認されるとメールが届きます。');
    else say(sentTo ? 'メールの6桁の番号を入れてください。' : '登録したメールアドレスに、番号を送ります。');
    paint();
  }

  function failText(r) {
    if (!r) return navigator.onLine === false ? '電波がありません。つながる場所でやり直してください。' : 'つながりませんでした。少し待ってやり直してください。';
    if (r.error === 'email') return 'メールアドレスの形を確かめてください。';
    if (r.error === 'limit') return '今日はもう番号を送れません。明日やり直してください。';
    if (r.error === 'busy') return '今日の受付は終わりました。明日やり直すか、管理者に伝えてください。';
    return 'サーバーでエラーになりました。少し待ってやり直してください。';
  }

  function onMail(e) {
    e.preventDefault();
    if (busy) return;
    var v = mailValue();
    if (!mailOk(v)) { say('メールアドレスの形を確かめてください。', 'error'); $('laMail').focus(); return; }
    var apply = mode === 'apply';
    var name = apply ? nameValue() : '';
    if (apply && !name) { say('お名前を入れてください。', 'error'); $('laName').focus(); return; }
    if (!apply && v === sentTo && Date.now() < sentAt + RESEND_MS) return;
    busy = apply ? 'apply' : 'send';
    say(apply ? '申請しています。少し待ってください。' : '番号を送っています。少し待ってください。', 'wait');
    paint();
    call(apply ? { action: 'apply', email: v, name: name } : { action: 'code', email: v }).then(function (r) {
      busy = '';
      if (apply) {
        if (r && r.ok) say('受け付けました。承認されるとメールが届きます。そのあと「ログイン」から入ります。', 'ok');
        else say(failText(r), 'error');
        paint();
        return;
      }
      if (r && r.ok) {
        sentTo = v; sentAt = Date.now(); write(PENDING, { email: v, sentAt: sentAt });
        $('laCode').value = '';
        say('登録済みなら番号が届きます（10分有効）。届かないときは迷惑メールも見てください。', 'ok');
        paint();
        $('laCode').focus({ preventScroll: true });
        return;
      }
      if (r && r.error === 'wait') {
        // さっき送った番号がまだ使えるので、入力できるようにする
        sentTo = v; sentAt = Date.now() - RESEND_MS + Math.max(1, Number(r.wait) || 60) * 1000;
        say('さっき送ったばかりです。届いた番号を入れてください。', 'error');
      } else if (r && r.error === 'limit') {
        sentTo = v; sentAt = 0;
        say('今日はもう番号を送れません。最後に届いた番号は10分間使えます。', 'error');
      } else say(failText(r), 'error');
      paint();
    }, function () { busy = ''; say(failText(null), 'error'); paint(); });
  }

  function onCode(e) {
    if (e) e.preventDefault();
    if (busy || !sentTo) return;
    var code = $('laCode').value.normalize('NFKC').replace(/\D/g, '');
    if (code.length !== 6) { say('番号は6桁です。', 'error'); return; }
    busy = 'verify';
    say('番号を確かめています。', 'wait');
    paint();
    var email = sentTo;
    call({ action: 'verify', email: email, code: code }).then(function (r) {
      busy = '';
      if (r && r.ok && r.key) {
        var saved = write(STORE, { key: r.key, email: email, expires: Number(r.expires) });
        write(PENDING, null);
        lastCheck = Date.now();
        say(saved ? 'ログインしました。この端末は1年間そのまま使えます。' : 'ログインしました。この端末は設定上、次回も番号が必要です。', 'ok');
        busy = 'done';
        paint();
        $('laOpen').textContent = '開いています…';
        $('laCode').blur();
        setTimeout(unlock, 900);
        return;
      }
      $('laCode').value = '';
      if (r && r.error === 'wrong') say('番号が違います。あと' + Number(r.left) + '回入れられます。', 'error');
      else if (r && r.error === 'locked') say('5回まちがえたので、この番号は使えません。もう一度送ってください。', 'error');
      else if (r && r.error === 'expired') say('この番号は期限切れか、使えません。もう一度送ってください。', 'error');
      else { $('laCode').value = code; say(failText(r), 'error'); }
      paint();
    }, function () { busy = ''; say(failText(null), 'error'); paint(); });
  }

  function freeze(node) {
    if (node.nodeType === 1 && node !== root && !node.inert && node.tagName !== 'SCRIPT') { node.inert = true; node.setAttribute('data-lps-inert', ''); }
  }

  function build() {
    if (root || !locked) return;
    root = document.createElement('div');
    root.id = 'lpsAuth';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'laTitle');
    root.innerHTML = HTML;
    var appName = document.documentElement.getAttribute('data-app-name');
    if (appName) root.querySelector('#laTitle').textContent = appName;
    document.body.appendChild(root);
    Array.prototype.forEach.call(document.body.children, freeze);
    observer = new MutationObserver(function (list) {
      list.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, freeze); });
    });
    observer.observe(document.body, { childList: true });

    $('laMailForm').addEventListener('submit', onMail);
    $('laCodeForm').addEventListener('submit', onCode);
    $('laNameForm').addEventListener('submit', onMail);
    $('laMail').addEventListener('input', paint);
    $('laCode').addEventListener('input', function () {
      if ($('laCode').value.normalize('NFKC').replace(/\D/g, '').length === 6) onCode();
    });
    $('laModeLogin').addEventListener('click', function () { setMode('login'); });
    $('laModeApply').addEventListener('click', function () { setMode('apply'); });
    // 画面の中のキー操作を、後ろのアプリに伝えない
    ['keydown', 'keyup', 'keypress', 'paste'].forEach(function (t) { root.addEventListener(t, function (e) { e.stopPropagation(); }); });

    var p = read(PENDING);
    if (p && p.email && Date.now() - p.sentAt < CODE_MS) { sentTo = p.email; sentAt = p.sentAt; $('laMail').value = p.email; }
    var note = '';
    try { note = sessionStorage.getItem(NOTE) || ''; sessionStorage.removeItem(NOTE); } catch (e) {}
    setMode('login');
    if (note === 'revoked') say('この端末のログインは無効になりました。管理者に確認してください。', 'error');
    if (note === 'old') say('ログインの期限（1年）が切れました。もう一度番号を送ってください。', 'error');
  }

  function lock() {
    locked = true;
    document.documentElement.classList.add('lps-locked');
    if (document.body) build();
    else document.addEventListener('DOMContentLoaded', build);
  }
  function unlock() {
    if (!locked) return;
    locked = false;
    if (observer) { observer.disconnect(); observer = null; }
    if (tick) { clearInterval(tick); tick = null; }
    Array.prototype.forEach.call(document.querySelectorAll('[data-lps-inert]'), function (n) { n.inert = false; n.removeAttribute('data-lps-inert'); });
    if (root) { root.remove(); root = null; el = {}; }
    document.documentElement.classList.remove('lps-locked');
    busy = '';
  }

  // ---------- はじめ ----------
  var style = document.createElement('style');
  style.textContent = CSS;
  (document.head || document.documentElement).appendChild(style);

  if (session()) recheck(true);
  else {
    if (read(STORE)) { write(STORE, null); try { sessionStorage.setItem(NOTE, 'old'); } catch (e) {} }
    lock();
  }
  window.addEventListener('online', function () { if (!locked) recheck(true); });
  document.addEventListener('visibilitychange', function () { if (!locked && document.visibilityState === 'visible') recheck(false); });
  setInterval(function () { if (!locked) recheck(false); }, 5 * 60000);
  // 別のタブでログインした・無効になったときに合わせる
  window.addEventListener('storage', function (e) {
    if (e.key !== STORE) return;
    if (locked && session()) unlock();
    else if (!locked && !session()) location.reload();
  });
})();
