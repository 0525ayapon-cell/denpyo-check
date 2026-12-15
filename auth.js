// 端末への保存の確認（Cookie）→ ログイン（メールに届く6桁の番号）→ 毎週の番号（4桁）。
// アプリを選ぶ画面（index.html）と各ページの <head> で auth-config.js の次に読む。
// 画面の題字は、そのページの <html data-app-name="…">。1回ログインすれば、同じ場所のどのページも開ける。
// アプリには <html data-app-id="…"> を付ける（どのアプリをいつ開いたかの記録に使う）。
// サーバーに送るのはメールアドレス・番号・端末の鍵・申請のときの名前・開いたアプリの種類と時刻だけ。伝票の情報は送らない。
// 意見箱・マイページ・管理者画面は window.LPSAuth.send で、端末の鍵を付けて送る。
(function () {
  'use strict';
  // 会社のマークを続けて2回触れたら、アプリを選ぶ画面へ。各画面の「戻る」があれば、それを通す（保存の確認を飛ばさない）
  var logoAt = 0;
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('.logo')) return;
    var now = Date.now();
    if (now - logoAt > 700) { logoAt = now; return; }
    logoAt = 0;
    var back = document.getElementById('backBtn');
    if (back) back.click();
  });
  var logoStyle = document.createElement('style');
  logoStyle.textContent = '.logo { touch-action: manipulation; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }';
  (document.head || document.documentElement).appendChild(logoStyle);

  var URL_ = String(window.LPS_AUTH_URL || '').trim();
  if (!URL_) return; // 設定前はログインを求めない

  var STORE = 'lpsAuth';          // { key, email, expires }
  var PENDING = 'lpsAuthPending'; // { email, sentAt } 番号を待っている間にページが読み直されても続きから
  var NOTE = 'lpsAuthNote';       // 読み直した後に出す知らせ
  var CONSENT = 'lpsConsent';     // 端末への保存に同意した日
  var APPLY = 'lpsApply';         // { email, ticket, state } 申請した後の状態の表示に使う
  var OPENS = 'lpsOpens';         // まだ送っていない「アプリを開いた記録」[{ app, at }]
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
  // 毎週の番号：サーバーから一度も聞いていない端末（until が無い）は止めない
  function blocked(s) { return !!(s && s.until && (s.need || Date.now() >= s.until)); }
  // サーバーの返事の「今週の状態」を鍵と一緒に覚える。残り時間で持つので、端末の時計がずれていても合う
  function setWeek(s, week) {
    if (week && Number(week.until) > 0) {
      s.need = !!week.need;
      s.until = Date.now() + Math.max(0, Number(week.until) - Number(week.now));
    } else { delete s.need; delete s.until; }
  }
  function consented() {
    return !!read(CONSENT) || /(^|;\s*)lps_consent=1(;|$)/.test(document.cookie);
  }
  function consent() {
    write(CONSENT, new Date().toISOString());
    try { document.cookie = 'lps_consent=1; Max-Age=31536000; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : ''); } catch (e) {}
  }

  var locked = false, screen = '', waiters = [], opened = false;

  // ログインするまでカメラを使わせない。使っているカメラは覚えておき、番号の画面を出すときに止める
  var streams = [], reloadAfter = false;
  function stopCameras() {
    var stopped = false;
    streams.splice(0).forEach(function (s) {
      s.getTracks().forEach(function (t) { if (t.readyState !== 'ended') { stopped = true; t.stop(); } });
    });
    return stopped;
  }
  var md = navigator.mediaDevices;
  if (md && md.getUserMedia) {
    var realGum = md.getUserMedia.bind(md);
    md.getUserMedia = function (c) {
      if (locked) return Promise.reject(new DOMException('ログインが必要です', 'NotAllowedError'));
      return realGum(c).then(function (s) { streams.push(s); return s; });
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
  var lastCheck = 0, checking = false, weekInfo = null;
  // このページのアプリを開いた記録を1回だけ足す（電波が無いときは、次につながったときに送る）
  function noteOpen() {
    var app = document.documentElement.getAttribute('data-app-id');
    if (opened || !app) return;
    opened = true;
    var list = read(OPENS);
    list = Array.isArray(list) ? list : [];
    list.push({ app: app, at: Date.now() });
    write(OPENS, list.slice(-20));
  }
  function recheck(force) {
    var s = session();
    if (!s) { if (!locked) kick(read(STORE) ? 'old' : ''); return; }
    if (checking || navigator.onLine === false || (!force && Date.now() - lastCheck < RECHECK_MS)) return;
    checking = true;
    var list = read(OPENS);
    list = Array.isArray(list) ? list : [];
    var data = { action: 'check', key: s.key };
    if (list.length) data.opens = list.map(function (o) { return { app: o.app, ago: Math.max(0, Math.round((Date.now() - o.at) / 1000)) }; });
    call(data).then(function (r) {
      checking = false;
      if (!r || r.ok !== true) return; // 調べられなかったときは、そのまま使える
      lastCheck = Date.now();
      var now = read(STORE);
      if (!now || now.key !== s.key) return;
      if (r.valid === false) { kick('revoked'); return; }
      if (Number(r.expires) > 0) now.expires = Number(r.expires);
      setWeek(now, r.week);
      now.admin = !!r.admin; now.owner = !!r.owner;
      write(STORE, now);
      if (typeof r.keepDays === 'number') { // 前の版のサーバーには無い。無ければ前の値のまま
        write('lps.keepDays', r.keepDays);
        window.dispatchEvent(new Event('lps-keep'));
      }
      if (r.week && list.length) { // 前の版のサーバー（week が無い）のときは、残しておいて後で送る
        var rest = read(OPENS);
        write(OPENS, Array.isArray(rest) && rest.length > list.length ? rest.slice(list.length) : null);
      }
      weekInfo = r.week || null;
      tell();
      applyWeek();
    }, function () { checking = false; }); // 電波が弱いときなど
  }
  // 今週の番号が要るようになったら番号の画面へ。済んでいたら開ける
  function applyWeek() {
    var s = session();
    if (!s) return;
    if (blocked(s)) {
      if (!locked) {
        // ここでは読み直さない（電波が無いとページが開けなくなる）。カメラを止めて、番号の画面を上に重ねる
        if (stopCameras()) reloadAfter = true; // 確認できたら読み直して、カメラの画面を作り直す
        lock('week');
      } else if (screen === 'week') paintWeek(true);
      else if (screen === 'login') lock('week');
    } else if (locked && screen === 'week') enter();
  }
  // 鍵を消して読み直す（動いているカメラも確実に止まる）
  function kick(why) {
    write(STORE, null);
    try { if (why) sessionStorage.setItem(NOTE, why); } catch (e) {}
    location.reload();
  }
  function tell() { window.dispatchEvent(new Event('lpsauth')); }

  // ---------- アプリから使う ----------
  window.LPSAuth = {
    // この端末の鍵を付けてサーバーに送る。「今週の番号がまだ」と言われたら番号の画面へ
    send: function (data) {
      var s = session();
      if (!s) return Promise.resolve({ ok: false, error: 'auth' });
      return call(Object.assign({}, data, { key: s.key })).then(function (r) {
        if (r && r.error === 'week') {
          var now = read(STORE);
          if (now) { now.need = true; now.until = now.until || Date.now(); write(STORE, now); applyWeek(); }
        }
        return r;
      });
    },
    // サーバーに「鍵が使えない」と言われたとき：ログイン画面に戻す
    relogin: function () { kick(session() ? 'revoked' : 'old'); },
    // いまの端末の人（管理者の入口を出すかどうかに使う。権限はサーバーが毎回確かめる）
    info: function () { var s = session(); return s ? { weekDone: !!(s.until && !blocked(s)), email: s.email, admin: !!s.admin, owner: !!s.owner } : null; },
    // この端末からログアウトする（一覧と履歴はこの端末に残る。次に使うときはメールの番号でログインし直す）
    logout: function () { try { localStorage.removeItem('lpsName'); } catch (e) {} kick(''); },
    // ログインと今週の番号が済んでから fn を呼ぶ
    ready: function (fn) { if (locked) waiters.push(fn); else fn(); }
  };

  // ---------- 画面 ----------
  var CSS = [
    'html.lps-locked, html.lps-locked body { overflow: hidden !important; }',
    'html.lps-locked body > :not(#lpsAuth) { visibility: hidden !important; }',
    'html.lps-locked::before { content: ""; position: fixed; inset: 0; background: #fff; z-index: 2147483646; }',
    '#lpsAuth { position: fixed; inset: 0; z-index: 2147483647; overflow-y: auto; overscroll-behavior: contain; background: #fff; color: #000; border-top: 6px solid #D90000;',
    '  font-family: "Noto Sans JP", "Noto Sans CJK JP", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", Meiryo, sans-serif; font-size: 16px; line-height: 1.5; text-align: left; }',
    '#lpsAuth * { box-sizing: border-box; margin: 0; padding: 0; letter-spacing: normal; }',
    /* 上からの固定の位置に置く（中央そろえにすると、キーボードが出たとき部品が動く）。下の余白はキーボードの分だけ送れるように */
    '#lpsAuth .la-wrap { width: 100%; max-width: 400px; margin: 0 auto; padding: 14px 20px 360px; }',
    '#lpsAuth .la-head { display: flex; align-items: center; gap: 14px; height: 64px; }',
    '#lpsAuth .la-head img { width: 72px; height: 63px; object-fit: contain; flex: none; }',
    '#lpsAuth .la-co { font-size: 13px; color: #555; white-space: nowrap; }',
    '#lpsAuth h1 { font-family: "Noto Serif JP", "Noto Serif CJK JP", "Hiragino Mincho ProN", "Yu Mincho", serif; font-size: 25px; line-height: 1.3; font-weight: 700; white-space: nowrap; }',
    '#lpsAuth .la-modes { display: grid; grid-template-columns: 1fr 1fr; margin-top: 12px; border-bottom: 2px solid #222; height: 46px; }',
    '#lpsAuth .la-modes button { border: 0; background: #fff; color: #555; font: inherit; border-bottom: 4px solid transparent; height: 44px; cursor: pointer; }',
    '#lpsAuth .la-modes button[aria-pressed="true"] { color: #000; font-weight: 700; border-bottom-color: #D90000; }',
    '#lpsAuth label { display: block; font-size: 14px; font-weight: 700; height: 22px; margin-top: 12px; white-space: nowrap; }',
    '#lpsAuth input { border-radius: 8px; display: block; width: 100%; height: 48px; border: 2px solid #111; background: #fff; color: #000; padding: 0 12px; font: inherit; font-size: 18px; -webkit-appearance: none; appearance: none; }',
    '#lpsAuth input:disabled { border-color: #CCC; background: #F4F4F4; }',
    '#lpsAuth #laCode { font-size: 26px; letter-spacing: .35em; text-align: center; font-variant-numeric: tabular-nums; }',
    '#lpsAuth .la-btn { border-radius: 8px; display: block; width: 100%; height: 48px; margin-top: 10px; border: 2px solid #D90000; background: #D90000; color: #fff; font: inherit; font-size: 17px; font-weight: 700; cursor: pointer; white-space: nowrap; }',
    '#lpsAuth .la-btn.la-sub { background: #fff; color: #D90000; }',
    '#lpsAuth .la-btn:disabled { border-color: #CCC; background: #EEE; color: #666; cursor: default; }',
    '#lpsAuth .la-msg { height: 62px; margin-top: 10px; padding: 7px 10px; border-left: 4px solid transparent; font-size: 14px; line-height: 22px; overflow: hidden; }',
    '#lpsAuth .la-msg[data-kind="wait"] { border-left-color: #888; background: #F4F4F4; }',
    '#lpsAuth .la-msg[data-kind="ok"] { border-left-color: #0B7A3E; background: #EDF7F1; }',
    '#lpsAuth .la-msg[data-kind="error"] { border-left-color: #D90000; background: #FDEEEE; color: #8A0000; font-weight: 700; }',
    '#lpsAuth .la-off { visibility: hidden; }',
    /* 番号の欄と名前の欄は同じ場所に重ねる（切り替えても、ほかの部品は動かない） */
    '#lpsAuth .la-stack { display: grid; }',
    '#lpsAuth .la-stack > * { grid-area: 1 / 1; }',
    '#lpsAuth :focus-visible { outline: 3px solid #FFB400; outline-offset: 2px; }',
    /* 保存の確認と、毎週の番号 */
    '#lpsAuth h2 { font-size: 17px; height: 46px; line-height: 42px; margin-top: 12px; border-bottom: 2px solid #222; white-space: nowrap; }',
    '#lpsAuth .la-text { margin-top: 12px; font-size: 15px; line-height: 1.7; }',
    '#lpsAuth ul.la-text { padding-left: 1.3em; }',
    '#lpsAuth .la-who { height: 22px; margin-top: 12px; font-size: 14px; color: #333; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '#lpsAuth #laWeek { font-size: 26px; letter-spacing: .5em; text-align: center; font-variant-numeric: tabular-nums; }',
    '#lpsAuth .la-msg.la-tall { height: 84px; }',
    /* 申請した後の状態（申請した → 管理者の確認中 → 承認 → ログイン） */
    /* 申請した後は「登録を申請」ボタンの場所から下に状態を出す（名前の欄はそのまま） */
    '#lpsAuth #laSteps { align-self: start; padding-top: 82px; }',
    '#lpsAuth .la-steps { display: grid; grid-template-columns: repeat(4, 1fr); list-style: none; height: 72px; margin-top: 12px; }',
    '#lpsAuth .la-steps li { position: relative; padding-top: 26px; text-align: center; font-size: 12px; line-height: 18px; color: #666; }',
    '#lpsAuth .la-steps li::before { content: ""; position: absolute; top: 2px; left: calc(50% - 9px); width: 18px; height: 18px; border: 3px solid #BBB; border-radius: 9px; background: #fff; z-index: 1; }',
    '#lpsAuth .la-steps li + li::after { content: ""; position: absolute; top: 10px; left: -50%; width: 100%; height: 3px; background: #BBB; }',
    '#lpsAuth .la-steps li[data-s="done"] { color: #000; }',
    '#lpsAuth .la-steps li[data-s="done"]::before { border-color: #D90000; background: #D90000; }',
    '#lpsAuth .la-steps li[data-s="done"]::after, #lpsAuth .la-steps li[data-s="now"]::after, #lpsAuth .la-steps li[data-s="no"]::after { background: #D90000; }',
    '#lpsAuth .la-steps li[data-s="now"] { color: #000; font-weight: 700; }',
    '#lpsAuth .la-steps li[data-s="now"]::before { border-color: #D90000; box-shadow: 0 0 0 3px #F8CACA; }',
    '#lpsAuth .la-steps li[data-s="no"] { color: #8A0000; font-weight: 700; }',
    '#lpsAuth .la-steps li[data-s="no"]::before { border-color: #8A0000; background: #8A0000; }',
    '#lpsAuth #laStepText { height: 48px; margin-top: 8px; font-size: 14px; line-height: 22px; overflow: hidden; }',
    '#lpsAuth .la-link { display: block; width: 100%; height: 44px; margin-top: 6px; border: 0; background: #fff; color: #555; font: inherit; font-size: 14px; text-decoration: underline; cursor: pointer; }'
  ].join('\n');

  var CONSENT_HTML =
    '<div class="la-wrap">' +
    '<div class="la-head"><img src="img/logo.png" alt=""><div><div class="la-co">株式会社リプス・ワークス</div><h1 id="laTitle">宅配伝票チェック</h1></div></div>' +
    '<h2>はじめにご確認ください</h2>' +
    '<p class="la-text">ログインの状態と設定をこの端末に保存します（Cookie など）。</p>' +
    '<ul class="la-text"><li>追跡はしません。広告もありません。</li>' +
    '<li>どのアプリをいつ開いたかは、会社の管理者が確認できます。</li>' +
    '<li>伝票の画像は送りません。一覧と読んだ番号は、共有したものだけ承認済みの人に見えます。</li></ul>' +
    '<button class="la-btn" id="laAgree" type="button">同意して使う</button>' +
    '</div>';

  var WEEK_HTML =
    '<div class="la-wrap">' +
    '<div class="la-head"><img src="img/logo.png" alt=""><div><div class="la-co">株式会社リプス・ワークス</div><h1 id="laTitle">宅配伝票チェック</h1></div></div>' +
    '<h2>今週の番号の確認</h2>' +
    '<p class="la-who" id="laWho"></p>' +
    '<form id="laWeekForm" novalidate>' +
    '<label for="laWeek">メールに届いた4桁の番号</label>' +
    '<input id="laWeek" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" enterkeyhint="go">' +
    '<button class="la-btn" id="laWeekOpen" type="submit">開く</button>' +
    '</form>' +
    '<div class="la-msg la-tall" id="laMsg" role="status" aria-live="polite"></div>' +
    '<button class="la-btn la-sub" id="laWeekSend" type="button">番号をメールで送る</button>' +
    '</div>';

  var HTML =
    '<div class="la-wrap">' +
    '<div class="la-head"><img src="img/logo.png" alt=""><div><div class="la-co">株式会社リプス・ワークス</div><h1 id="laTitle">宅配伝票チェック</h1></div></div>' +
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
    '<div id="laSteps" class="la-off">' +
    '<ol class="la-steps"><li>申請した</li><li>管理者の<br>確認中</li><li id="laStepOk">承認</li><li>ログイン</li></ol>' +
    '<p id="laStepText"></p>' +
    '<button class="la-btn la-sub" id="laGoLogin" type="button">ログインへ進む</button>' +
    '<button class="la-link" id="laAgain" type="button">別のメールアドレスで申請する</button>' +
    '</div>' +
    '</div>' +
    '</div>';

  var root = null, el = {}, mode = 'login', busy = '', sentTo = '', sentAt = 0, tick = null, observer = null;

  function $(id) { return el[id] || (el[id] = root.querySelector('#' + id)); }
  function mailValue() { return $('laMail').value.normalize('NFKC').trim().toLowerCase(); }
  function nameValue() { return $('laName').value.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, '').trim().slice(0, 40); }
  function applied() { var a = read(APPLY); return a && typeof a.email === 'string' && a.email ? a : null; }
  function mailOk(v) { return /^[a-z0-9_][a-z0-9._+\-]*@[a-z0-9\-]+(\.[a-z0-9\-]+)*\.[a-z]{2,}$/.test(v); }
  function say(text, kind) { var m = $('laMsg'); m.textContent = text; m.setAttribute('data-kind', kind || ''); }

  function paintSteps(a) {
    var st = a.state === 'approved' ? ['done', 'done', 'done', 'now'] : a.state === 'rejected' ? ['done', 'done', 'no', ''] : ['done', 'now', '', ''];
    Array.prototype.forEach.call(root.querySelectorAll('.la-steps li'), function (li, i) {
      li.setAttribute('data-s', st[i]);
      if (st[i] === 'now') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    $('laStepOk').textContent = a.state === 'rejected' ? '承認されず' : '承認';
    $('laStepText').textContent = a.state === 'approved' ? '承認されました。「ログイン」から番号を送ってください。' :
      a.state === 'rejected' ? '承認されませんでした。管理者に確認してください。' : '管理者が確認しています。承認されるとメールが届きます。';
    $('laGoLogin').classList.toggle('la-off', a.state !== 'approved');
  }
  // 申請の状態をサーバーに聞く。聞けないとき（電波・前の版のサーバー）は、前の表示のまま
  function askStatus() {
    var a = applied();
    if (!a || navigator.onLine === false) return;
    call({ action: 'status', email: a.email, ticket: a.ticket || '' }).then(function (r) {
      var now = applied();
      if (!r || r.ok !== true || !r.state || !now || now.email !== a.email) return;
      now.state = r.state;
      // 承認されたら、ログインの画面へ自動で移る（移るのは1回だけ。そのあと「はじめての方」に戻れる）
      var move = r.state === 'approved' && !now.moved && screen === 'login' && mode === 'apply' && !busy;
      if (move) now.moved = true;
      write(APPLY, now);
      if (screen !== 'login') return;
      if (!move) { paint(); return; }
      $('laMail').value = now.email;
      setMode('login');
      say('承認されました。「番号を送る」を押して、届いた番号を入れてください。', 'ok');
    }, function () {});
  }

  function paint() {
    var apply = mode === 'apply';
    var done = apply ? applied() : null;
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
    $('laName').readOnly = !!busy || !!done;
    $('laNameForm').classList.toggle('la-off', !apply);
    $('laApply').classList.toggle('la-off', !!done); // ボタンの場所は、下の状態の表示に変える
    if (done) $('laName').value = done.name || '';
    $('laSteps').classList.toggle('la-off', !done);
    if (done) paintSteps(done);
    $('laOpen').textContent = busy === 'verify' ? '確かめています…' : '開く';
    $('laOpen').disabled = !!busy || !codeReady;
    $('laCode').disabled = !codeReady;
    $('laCodeForm').classList.toggle('la-off', apply); // 場所は残して見えなくする
    $('laMail').readOnly = !!busy || !!done;
    $('laModeLogin').setAttribute('aria-pressed', String(!apply));
    $('laModeApply').setAttribute('aria-pressed', String(apply));
    $('laModeLogin').disabled = $('laModeApply').disabled = !!busy;
    if (waiting > 0 && !tick) tick = setInterval(paint, 1000);
    if (waiting <= 0 && tick) { clearInterval(tick); tick = null; }
  }

  function setMode(m) {
    mode = m;
    var a = m === 'apply' ? applied() : null;
    if (a) { $('laMail').value = a.email; say('この端末から申請しています。下がいまの状態です。'); askStatus(); }
    else if (m === 'apply') say('メールアドレスとお名前を入れて申請します。承認されるとメールが届きます。');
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
    if (busy || (mode === 'apply' && applied())) return;
    var v = mailValue();
    if (!mailOk(v)) { say('メールアドレスの形を確かめてください。', 'error'); $('laMail').focus(); return; }
    var apply = mode === 'apply';
    var name = apply ? nameValue() : '';
    if (apply && !name) { say('お名前を入れてください。', 'error'); $('laName').focus(); return; }
    if (!apply && v === sentTo && Date.now() < sentAt + RESEND_MS) return;
    busy = apply ? 'apply' : 'send';
    say(apply ? '申請しています。少し待ってください。' : '番号を送っています。少し待ってください。', 'wait');
    paint();
    var data = apply ? { action: 'apply', email: v, name: name } : { action: 'code', email: v };
    var before = read(APPLY); // 同じアドレスで申請し直すときは、前の合言葉を付ける
    if (apply && before && before.prev === v && before.ticket) data.ticket = before.ticket;
    call(data).then(function (r) {
      busy = '';
      if (apply) {
        if (r && r.ok) {
          write(APPLY, { email: v, name: name, ticket: r.ticket || '', state: 'wait' });
          say('受け付けました。承認されるとメールが届きます。そのあと「ログイン」から入ります。', 'ok');
          askStatus();
        } else say(failText(r), 'error');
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
        var fresh = { key: r.key, email: email, expires: Number(r.expires) };
        setWeek(fresh, r.week);
        var saved = write(STORE, fresh);
        write(PENDING, null);
        write(APPLY, null);
        say(saved ? 'ログインしました。この端末は1年間使えます（毎週の番号の確認があります）。' : 'ログインしました。この端末は設定上、次回も番号が必要です。', 'ok');
        busy = 'done';
        paint();
        $('laOpen').textContent = '開いています…';
        $('laCode').blur();
        setTimeout(function () {
          var s = session();
          if (blocked(s)) lock('week'); else enter();
        }, 900);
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

  /* ---------- 毎週の番号の画面 ---------- */
  var weekSentAt = 0;
  // fromCheck：サーバーに聞いた結果で描き直すとき
  function paintWeek(fromCheck) {
    var s = session();
    if (!s || screen !== 'week') return;
    var w = weekInfo || {};
    var lockedWeek = !!w.locked;
    var waiting = Math.ceil((weekSentAt + RESEND_MS - Date.now()) / 1000);
    $('laWho').textContent = s.email;
    $('laWeek').disabled = lockedWeek;
    $('laWeekOpen').textContent = busy === 'wverify' ? '確かめています…' : '開く';
    $('laWeekOpen').disabled = !!busy || lockedWeek;
    var send = $('laWeekSend');
    send.textContent = busy === 'wsend' ? '送っています…' : lockedWeek ? '解除されたか確かめる' :
      waiting > 0 ? 'もう一度送る（あと' + waiting + '秒）' : (w.sent ? '番号を送り直す' : '番号をメールで送る');
    send.disabled = !!busy || (!lockedWeek && waiting > 0);
    if (waiting > 0 && !tick) tick = setInterval(paintWeek, 1000);
    if (waiting <= 0 && tick) { clearInterval(tick); tick = null; }
    if (fromCheck === true && !busy) {
      if (lockedWeek) say('5回まちがえたので、今週は使えません。管理者に解除を頼んでください。', 'error');
      else if (!$('laMsg').getAttribute('data-kind') || $('laMsg').getAttribute('data-kind') === 'wait') sayWeekStart(); // 操作の結果の知らせは残す
    }
  }
  function sayWeekStart() {
    if (navigator.onLine === false) say('電波がありません。今週の番号の確認が済むまで使えません。つながる場所で開いてください。', 'error');
    else if (weekInfo && weekInfo.sent) say('毎週月曜の朝に届くメールの、4桁の番号を入れてください。');
    else say('毎週の確認です。「番号をメールで送る」を押すと、4桁の番号が届きます。');
  }
  function weekFail(r) {
    if (r && r.error === 'auth') { kick('revoked'); return; }
    if (r && r.error === 'locked') {
      weekInfo = Object.assign({}, weekInfo, { locked: true });
      say('5回まちがえたので、今週は使えません。管理者に解除を頼んでください。', 'error');
    } else if (r && r.error === 'wrong') say('番号が違います。あと' + Number(r.left) + '回入れられます。送り直したときは、新しい番号を。', 'error');
    else if (r && r.error === 'nocode') say('先に「番号をメールで送る」を押してください。', 'error');
    else if (r && r.error === 'wait') {
      weekSentAt = Date.now() - RESEND_MS + Math.max(1, Number(r.wait) || 60) * 1000;
      say('さっき送ったばかりです。届いた番号を入れてください。', 'error');
    } else if (r && r.error === 'limit') say('送り直しは1日3回までです。最後に届いた番号を入れてください。', 'error');
    else if (r && r.error === 'busy') say('今日はメールを送れる数の上限です。明日やり直すか、管理者に伝えてください。', 'error');
    else say(failText(r), 'error');
  }
  function onWeekSend() {
    if (busy) return;
    if (weekInfo && weekInfo.locked) { say('確かめています。', 'wait'); lastCheck = 0; recheck(true); return; }
    busy = 'wsend';
    say('番号を送っています。少し待ってください。', 'wait');
    paintWeek();
    window.LPSAuth.send({ action: 'wsend' }).then(function (r) {
      busy = '';
      if (screen !== 'week') return;
      if (r && r.ok) {
        weekSentAt = Date.now();
        weekInfo = Object.assign({}, weekInfo, { sent: true });
        $('laWeek').value = '';
        say('番号を送りました。いちばん新しいメールの番号を入れてください。', 'ok');
        paintWeek();
        $('laWeek').focus({ preventScroll: true });
        return;
      }
      weekFail(r);
      paintWeek();
    }, function () { busy = ''; if (screen === 'week') { say(failText(null), 'error'); paintWeek(); } });
  }
  function onWeek(e) {
    if (e) e.preventDefault();
    if (busy || (weekInfo && weekInfo.locked)) return;
    var code = $('laWeek').value.normalize('NFKC').replace(/\D/g, '');
    if (code.length !== 4) { say('番号は4桁です。', 'error'); return; }
    busy = 'wverify';
    say('番号を確かめています。', 'wait');
    paintWeek();
    window.LPSAuth.send({ action: 'wverify', code: code }).then(function (r) {
      busy = '';
      if (screen !== 'week') return;
      if (r && r.ok) {
        var s = read(STORE);
        if (!s) return;
        setWeek(s, r.week);
        write(STORE, s);
        say('確認しました。', 'ok');
        busy = 'done';
        paintWeek();
        $('laWeek').blur();
        setTimeout(function () { busy = ''; enter(); }, 700);
        return;
      }
      $('laWeek').value = '';
      weekFail(r);
      if (screen === 'week') paintWeek();
    }, function () { busy = ''; if (screen === 'week') { say(failText(null), 'error'); paintWeek(); } });
  }

  function freeze(node) {
    if (node.nodeType === 1 && node !== root && !node.inert && node.tagName !== 'SCRIPT') { node.inert = true; node.setAttribute('data-lps-inert', ''); }
  }

  function build() {
    if (!locked) return;
    if (!root) {
      root = document.createElement('div');
      root.id = 'lpsAuth';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-labelledby', 'laTitle');
      document.body.appendChild(root);
      Array.prototype.forEach.call(document.body.children, freeze);
      observer = new MutationObserver(function (list) {
        list.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, freeze); });
      });
      observer.observe(document.body, { childList: true });
      // 画面の中のキー操作を、後ろのアプリに伝えない
      ['keydown', 'keyup', 'keypress', 'paste'].forEach(function (t) { root.addEventListener(t, function (e) { e.stopPropagation(); }); });
    }
    if (tick) { clearInterval(tick); tick = null; }
    busy = '';
    el = {};
    root.setAttribute('data-screen', screen);
    root.innerHTML = screen === 'consent' ? CONSENT_HTML : screen === 'week' ? WEEK_HTML : HTML;
    root.scrollTop = 0;
    var appName = document.documentElement.getAttribute('data-app-name');
    if (appName) root.querySelector('#laTitle').textContent = appName;

    if (screen === 'consent') {
      $('laAgree').addEventListener('click', function () { consent(); proceed(); });
      return;
    }
    if (screen === 'week') {
      $('laWeekForm').addEventListener('submit', onWeek);
      $('laWeek').addEventListener('input', function () {
        if ($('laWeek').value.normalize('NFKC').replace(/\D/g, '').length === 4) onWeek();
      });
      $('laWeekSend').addEventListener('click', onWeekSend);
      weekInfo = null;
      sayWeekStart();
      paintWeek();
      lastCheck = 0; checking = false;
      recheck(true); // 番号を送ってあるか・ロックされていないかを聞く
      return;
    }

    $('laMailForm').addEventListener('submit', onMail);
    $('laCodeForm').addEventListener('submit', onCode);
    $('laNameForm').addEventListener('submit', onMail);
    $('laMail').addEventListener('input', paint);
    $('laCode').addEventListener('input', function () {
      if ($('laCode').value.normalize('NFKC').replace(/\D/g, '').length === 6) onCode();
    });
    $('laModeLogin').addEventListener('click', function () { setMode('login'); });
    $('laModeApply').addEventListener('click', function () { setMode('apply'); });
    $('laGoLogin').addEventListener('click', function () { setMode('login'); });
    $('laAgain').addEventListener('click', function () {
      var a = applied();
      write(APPLY, a ? { email: '', prev: a.email, ticket: a.ticket } : null);
      $('laMail').value = ''; $('laName').value = '';
      setMode('apply');
      $('laMail').focus({ preventScroll: true });
    });

    sentTo = ''; sentAt = 0;
    var p = read(PENDING);
    var fresh = p && p.email && Date.now() - p.sentAt < CODE_MS;
    if (fresh) { sentTo = p.email; sentAt = p.sentAt; $('laMail').value = p.email; }
    var note = '';
    try { note = sessionStorage.getItem(NOTE) || ''; sessionStorage.removeItem(NOTE); } catch (e) {}
    setMode(!fresh && !note && applied() ? 'apply' : 'login');
    if (note === 'revoked') say('この端末のログインは無効になりました。管理者に確認してください。', 'error');
    if (note === 'old') say('ログインの期限（1年）が切れました。もう一度番号を送ってください。', 'error');
  }

  function lock(name) {
    locked = true;
    screen = name;
    document.documentElement.classList.add('lps-locked');
    if (document.body) build();
    else document.addEventListener('DOMContentLoaded', build, { once: true });
  }
  function unlock() {
    if (!locked) return;
    locked = false;
    screen = '';
    if (observer) { observer.disconnect(); observer = null; }
    if (tick) { clearInterval(tick); tick = null; }
    Array.prototype.forEach.call(document.querySelectorAll('[data-lps-inert]'), function (n) { n.inert = false; n.removeAttribute('data-lps-inert'); });
    if (root) { root.remove(); root = null; el = {}; }
    document.documentElement.classList.remove('lps-locked');
    busy = '';
  }
  // アプリを使える状態にする
  function enter() {
    if (reloadAfter) { reloadAfter = false; location.reload(); return; }
    unlock();
    noteOpen();
    tell();
    waiters.splice(0).forEach(function (fn) { fn(); });
    lastCheck = 0; checking = false;
    recheck(true);
  }
  // 保存の確認 → ログイン → 今週の番号 の順に、足りない所の画面を出す
  function proceed() {
    if (!consented()) { lock('consent'); return; }
    var s = session();
    if (!s) {
      if (read(STORE)) { write(STORE, null); try { sessionStorage.setItem(NOTE, 'old'); } catch (e) {} }
      lock('login');
    } else if (blocked(s)) lock('week');
    else enter();
  }

  // ---------- はじめ ----------
  var style = document.createElement('style');
  style.textContent = CSS;
  (document.head || document.documentElement).appendChild(style);

  proceed();
  window.addEventListener('online', function () {
    if (!locked) recheck(true);
    else if (screen === 'week') { say('確かめています。', 'wait'); lastCheck = 0; recheck(true); }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    if (!locked) { if (blocked(session())) applyWeek(); else recheck(false); }
    else if (screen === 'week') recheck(true);
    else if (screen === 'login' && mode === 'apply') askStatus();
  });
  // 申請した状態を開いている間は、承認されたかを20秒ごとに聞く
  setInterval(function () { if (screen === 'login' && mode === 'apply' && document.visibilityState === 'visible') askStatus(); }, 20000);
  setInterval(function () { if (!locked) { if (blocked(session())) applyWeek(); else recheck(false); } }, 60000);
  // 別のタブでログインした・無効になったときに合わせる
  window.addEventListener('storage', function (e) {
    if (e.key !== STORE) return;
    if (locked) {
      var s = session();
      if ((screen === 'login' && s) || (screen === 'week' && s && !blocked(s))) proceed();
    } else if (!session()) location.reload();
  });
})();
