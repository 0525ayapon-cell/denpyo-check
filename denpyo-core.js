/*
 * 伝票チェック：番号の取り出し・チェックデジット・多数決・NW-7(Codabar)読み取り
 * ブラウザ（window.DenpyoCore）と node（module.exports）の両方で使う。
 * 通信はしない。画像の画素や文字列を受け取って計算するだけ。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DenpyoCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 文字のそろえ ----------
  // 全角数字→半角、いろいろな横棒→'-'
  var DASHES = /[-－ー‐−–—―﹣➖_~〜]/g;
  function normalizeText(s) {
    return String(s == null ? '' : s)
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(DASHES, '-')
      .replace(/[ \t　]+/g, ' ');
  }

  // ---------- チェックデジット ----------
  // 先頭11桁を7で割った余り＝12桁目（ヤマト運輸の送り状番号の方式として公開情報で広く知られているもの）
  function checkDigitOk(n12) {
    if (!/^\d{12}$/.test(n12)) return false;
    var head = parseInt(n12.slice(0, 11), 10);
    return head % 7 === parseInt(n12[11], 10);
  }
  function makeCheckDigit(n11) {
    return String(parseInt(n11, 10) % 7);
  }

  // 表示用 0000-0000-0000
  function formatNumber(n12) {
    n12 = String(n12 == null ? '' : n12);
    if (n12.length < 12) return n12; // 未確定の行（空）や途中の入力はそのまま
    return n12.slice(0, 4) + '-' + n12.slice(4, 8) + '-' + n12.slice(8, 12);
  }

  // ---------- 文から12桁を拾う ----------
  // 行ごとに次の形を拾う：
  //   ・0000-0000-0000（4-4-4。前の列の数字がくっついて「10010000-0000-0000」となっても後ろの4桁を使う）
  //   ・0000 0000 0000（文字認識でハイフンが空白になったとき。検算が合うものだけ）
  //   ・12桁続き（13桁以上の一部は拾わない）
  // 電話番号（03-1234-5678、0120-11-2233 など）・郵便番号（100-0001）は 4-4-4 でないので拾わない。
  // opts.strict：4-4-4 の前後に数字がくっついたものは拾わない（伝票1枚用。一覧の行は受付日・サイズがくっつくので使わない）。
  // opts.requireCheck（既定 true）：チェックデジットが合わないものを捨てる。
  //   false のときは捨てずに valid:false を付けて返す（写真から一覧で「要確認」にするため）。
  // 戻り値：[{ number, raw, valid, line }]（同じ番号は1つ。line は何行目か）
  function extractNumbers(text, opts) {
    opts = opts || {};
    var requireCheck = opts.requireCheck !== false;
    var strict = !!opts.strict;
    var lines = normalizeText(text).split(/\r?\n/);
    var found = [];
    var at = {};
    function push(raw, digits, li, strong) {
      if (/^0{9}/.test(digits) || digits.replace(/[^0]/g, '').length >= 10) return false; // 0 ばかり（電話番号の伏せ字「00-0000-0000」の読み違いなど）は番号にしない
      var valid = checkDigitOk(digits);
      if (requireCheck && !valid) return false;
      if (!valid && !strong) return false; // 空白区切りの検算違いは、ただの数字の並びのことが多いので拾わない
      if (at[digits] != null) return true;
      at[digits] = found.length;
      found.push({ number: digits, raw: raw.trim(), valid: valid, line: li });
      return true;
    }
    lines.forEach(function (t, li) {
      var m, used = [];
      // 4-4-4（区切りの前後の空白は許す）。前後の数字の塊が4桁より長ければ、番号側の4桁だけ使う
      // 区切りは「-」1つ（前後の空白1つまで）か、文字認識で増えた「- -」「--」も許す
      var reHy = /(\d+) ?-[ -]{0,2}(\d+) ?-[ -]{0,2}(\d+)/g;
      while ((m = reHy.exec(t))) {
        var a = m[1], b = m[2], c = m[3];
        if (a.length < 4 || b.length !== 4 || c.length < 4) {
          // 「03-1234-5678」などは 4-4-4 ではない。2つ目の区切りから探し直す
          reHy.lastIndex = m.index + m[1].length + 1;
          continue;
        }
        // 長すぎる塊は番号にしない。前は12桁まで（受付日＋赤いチェックが「1」に化けたもの「110071234-…」も読む）、
        // 後ろは10桁まで（サイズ「100」「140」と個数がくっついた「…-1234100」「…-915614010」も読む）
        if (a.length > 12 || c.length > 10) continue;
        // strict（伝票1枚を読むとき）：前後の塊がちょうど4桁のものだけ（別の数字とくっついた読み違いを番号にしない）
        if (strict && (a.length !== 4 || c.length !== 4)) continue;
        push(m[0], a.slice(-4) + b + c.slice(0, 4), li, true);
        used.push([m.index, m.index + m[0].length]);
      }
      // 4-4-4 の組の中に空白が入ったもの（文字認識で「1234-56 78-9012」）。空白を除いて各組がちょうど4桁で、検算が合うときだけ
      var reSp = /(\d[\d ]{2,5}\d) ?- ?(\d[\d ]{2,5}\d) ?- ?(\d[\d ]{2,5}\d)/g;
      while ((m = reSp.exec(t))) {
        if (inside(used, m.index) || !/ /.test(m[1] + m[2] + m[3])) { reSp.lastIndex = m.index + 1; continue; }
        var g1 = m[1].replace(/ /g, ''), g2 = m[2].replace(/ /g, ''), g3 = m[3].replace(/ /g, '');
        if (g1.length === 4 && g2.length === 4 && g3.length === 4 && t[m.index - 1] !== '-' && !/\d/.test(t[m.index - 1] || '')) {
          if (push(m[0], g1 + g2 + g3, li, false)) used.push([m.index, m.index + m[0].length]);
        } else reSp.lastIndex = m.index + 1;
      }
      // 0000 0000 0000（ハイフンが消えたとき）。並んだ4桁の組を3つずつ見て、検算が合うものを拾う
      var toks = [], reT = /\d+/g;
      while ((m = reT.exec(t))) toks.push({ s: m[0], i: m.index, e: m.index + m[0].length });
      // 空白1つでつながった4桁の組の並び（例：1001 0000 1111 2222）は、最後の3組を番号とみる（前は受付日など）
      var k = 0;
      while (k < toks.length) {
        var e = k;
        while (toks[e].s.length === 4 && e + 1 < toks.length && toks[e + 1].s.length === 4 && t.slice(toks[e].e, toks[e + 1].i) === ' ') e++;
        if (toks[k].s.length === 4 && e - k >= 2) {
          var x = toks[e - 2], y = toks[e - 1], z = toks[e];
          if (!inside(used, x.i) && !inside(used, z.e - 1) && t[x.i - 1] !== '-' && t[z.e] !== '-') {
            push(t.slice(x.i, z.e), x.s + y.s + z.s, li, false);
          }
        }
        k = e + 1;
      }
      // 12桁続き
      var re12 = /(?<!\d)(\d{12})(?!\d)/g;
      // 4-4-4 の前の塊（受付日と番号の頭がくっついた「202612010000-0000-…」など）の中は、12桁続きとして拾わない
      while ((m = re12.exec(t))) if (!inside(used, m.index)) push(m[0], m[1], li, true);
      // 12桁＋「*」（未収計算書の「12桁*」）の「*」が文字認識で「4」になったもの：
      // 13桁続きで最後が4、先頭12桁の検算が合うときだけ拾う（お客様コード 0312345670-000 のハイフン抜けなどは拾わない）
      var re13 = /(?<!\d)(\d{12})4(?!\d)/g;
      while ((m = re13.exec(t))) if (!inside(used, m.index) && checkDigitOk(m[1])) push(m[0], m[1], li, true);
    });
    return found;
  }
  function inside(ranges, p) {
    for (var i = 0; i < ranges.length; i++) if (p >= ranges[i][0] && p < ranges[i][1]) return true;
    return false;
  }

  // 2つの12桁が何桁ちがうか
  function digitDistance(a, b) {
    var d = 0;
    for (var i = 0; i < 12; i++) if (a[i] !== b[i]) d++;
    return d;
  }

  // いくつかの読み取り結果（写真・読み方ごと）を1つにまとめる
  // lists：[[{number, valid}], ...]
  // 戻り値：[{ number, valid, hits, near }]
  //   hits：何回の読み取りで出たか。near：検算が合わないとき、1桁ちがいの検算OKの番号（読み違いの候補）
  //   候補に ph（何枚目の写真か）と y（写真の中の上下の位置。0＝上端、1＝下端）があれば、
  //   結果にも ph（いちばん前の写真）と y（その写真での読みの真ん中の値）を付ける（並びは sortByPosition で）
  function mergeCandidates(lists) {
    var map = Object.create(null), order = [], pos = Object.create(null);
    lists.forEach(function (arr) {
      var once = {};
      (arr || []).forEach(function (c) {
        var n = c.number;
        if (!map[n]) { map[n] = { number: n, valid: checkDigitOk(n), hits: 0, near: null }; order.push(n); }
        if (!once[n]) { map[n].hits++; once[n] = 1; }
        if (typeof c.y === 'number' && isFinite(c.y)) (pos[n] = pos[n] || []).push({ ph: c.ph || 0, y: c.y });
      });
    });
    var goods = order.filter(function (n) { return map[n].valid; });
    order.forEach(function (n) {
      if (pos[n]) {
        var ph = Math.min.apply(null, pos[n].map(function (p) { return p.ph; }));
        var ys = pos[n].filter(function (p) { return p.ph === ph; }).map(function (p) { return p.y; }).sort(function (a, b) { return a - b; });
        map[n].ph = ph;
        map[n].y = ys.length % 2 ? ys[(ys.length - 1) / 2] : (ys[ys.length / 2 - 1] + ys[ys.length / 2]) / 2;
      }
      if (map[n].valid) return;
      for (var i = 0; i < goods.length; i++) if (digitDistance(n, goods[i]) === 1) { map[n].near = goods[i]; break; }
    });
    return order.map(function (n) { return map[n]; });
  }

  // 写真の順 → 上から下の順に並べる（位置の無いものは後ろ。同じ位置なら元の順のまま）
  function sortByPosition(items) {
    return items.map(function (x, i) { return { x: x, i: i }; }).sort(function (a, b) {
      var pa = a.x.ph == null ? Infinity : a.x.ph, pb = b.x.ph == null ? Infinity : b.x.ph;
      if (pa !== pb) return pa - pb;
      var ya = a.x.y == null ? Infinity : a.x.y, yb = b.x.y == null ? Infinity : b.x.y;
      if (ya !== yb) return ya - yb;
      return a.i - b.i;
    }).map(function (o) { return o.x; });
  }

  // 並んだ行（base）に、別の写真で読んだ並び（seq：上から下の [{ n, ph }]）を差し込む。
  //   ・base にもある番号を目印にして、目印の間に新しい番号を入れる（同じ表を2回撮った・重なって撮った写真で順がくずれない）
  //   ・目印が1つ以下（別のページの写真）のときは、base の後ろに続ける（＝写真の順 → 上から下）
  //   ・両方に上下の位置（y）があり目印が2つ以上あれば、2枚目の位置を1枚目の位置に写して（となりの目印の間で直線）、
  //     1枚目の行の間のその高さに入れる（目印の間に1枚目だけの行と2枚目だけの行が両方あっても順を決められる）
  //   ・位置が無いときは、すぐ前の目印の後ろ（前に目印が無ければ次の目印の前）に入れる
  //   ・差し込んだ行の ph は、目印の行の ph にする（写真ごとのまとまりを保つ）
  // base の要素はそのまま（同じオブジェクト）返す。新しい行は seq の要素をそのまま使う
  function mergeSequences(base, seq) {
    var out = base.slice();
    var at = function (n) { for (var i = 0; i < out.length; i++) if (out[i].n === n) return i; return -1; };
    var isNum = function (v) { return typeof v === 'number' && isFinite(v); };
    // 目印（両方で読めた番号）の上下の位置の組。いちばん多い写真（ph）の行だけ使う
    var cnt = {}, P = null, phOf = {};
    seq.forEach(function (x) { var k = x.n ? at(x.n) : -1; if (k >= 0 && isNum(x.y) && isNum(out[k].y)) { cnt[out[k].ph] = (cnt[out[k].ph] || 0) + 1; phOf[out[k].ph] = out[k].ph; } });
    Object.keys(cnt).forEach(function (k) { if (P === null || cnt[k] > cnt[P]) P = k; });
    var pairs = [];
    if (P !== null) seq.forEach(function (x) { var k = x.n ? at(x.n) : -1; if (k >= 0 && isNum(x.y) && isNum(out[k].y) && String(out[k].ph) === P) pairs.push([x.y, out[k].y]); });
    pairs.sort(function (a, b) { return a[0] - b[0]; });
    pairs = pairs.filter(function (p, i) { return i === 0 || p[0] > pairs[i - 1][0]; });
    // 2枚目の位置 → 1枚目の位置（となりの目印2つの間で直線で写す。外側はいちばん近い2つで延ばす）
    function mapY(y) {
      var i = 0;
      while (i < pairs.length - 2 && y > pairs[i + 1][0]) i++;
      var a = pairs[i], b = pairs[i + 1];
      return a[1] + (y - a[0]) * (b[1] - a[1]) / (b[0] - a[0]);
    }
    // 目印が1つ以下なら別のページとみて、後ろに続ける（読み違いがたまたま重なっただけで間に入れない）
    var anchors = seq.filter(function (x) { return x.n && at(x.n) >= 0; }).length;
    if (anchors < 2) {
      seq.forEach(function (x) { if (x.n && at(x.n) < 0) out.push(x); });
      return out;
    }
    var prev = null; // 直前に置いた行（目印か差し込んだ行）
    for (var i = 0; i < seq.length; i++) {
      var x = seq[i];
      if (!x.n) continue;
      var k = at(x.n);
      if (k >= 0) { prev = out[k]; continue; }
      if (pairs.length >= 2 && isNum(x.y)) {
        // 同じ表を撮った写真：1枚目の位置に写して、その写真の行の間に入れる
        var yy = mapY(x.y);
        x.y = yy; x.ph = phOf[P];
        var pos = -1, last = -1;
        for (var j = 0; j < out.length; j++) {
          if (String(out[j].ph) !== P) continue;
          last = j;
          if (pos < 0 && isNum(out[j].y) && out[j].y > yy) pos = j;
        }
        out.splice(pos >= 0 ? pos : last + 1, 0, x);
      } else if (prev) {
        x.ph = prev.ph;
        out.splice(out.indexOf(prev) + 1, 0, x);
      } else {
        // まだ目印が無い：この後の最初の目印の前に入れる。目印が全く無ければ後ろへ（別のページ＝写真の順 → 上から下）
        var next = null;
        for (var j2 = i + 1; j2 < seq.length && !next; j2++) { var q = seq[j2].n ? at(seq[j2].n) : -1; if (q >= 0) next = out[q]; }
        if (next) { x.ph = next.ph; out.splice(out.indexOf(next), 0, x); }
        else out.push(x);
      }
      prev = x;
    }
    return out;
  }

  // ---------- 束（10枚ずつ）----------
  // 一覧の n 行目（1から）→ 束 = floor((n-1)/10)+1、束の中の順番 = (n-1)%10+1。表記は「束-順番」
  var BUNDLE = 10;
  function bundleOf(n) {
    n = Math.floor(n);
    if (!(n >= 1)) return null;
    var b = Math.floor((n - 1) / BUNDLE) + 1, p = (n - 1) % BUNDLE + 1;
    return { bundle: b, pos: p, label: b + '-' + p, text: b + '束目の' + p + '枚目' };
  }
  // 1〜9999 をひらがなの読みに（読み上げ用。「に の なな」の形にする）
  var KANA1 = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
  var KANA100 = ['', 'ひゃく', 'にひゃく', 'さんびゃく', 'よんひゃく', 'ごひゃく', 'ろっぴゃく', 'ななひゃく', 'はっぴゃく', 'きゅうひゃく'];
  var KANA1000 = ['', 'せん', 'にせん', 'さんぜん', 'よんせん', 'ごせん', 'ろくせん', 'ななせん', 'はっせん', 'きゅうせん'];
  function numKana(n) {
    n = Math.floor(n);
    if (!(n >= 1 && n <= 9999)) return String(n);
    var th = Math.floor(n / 1000), h = Math.floor(n / 100) % 10, t = Math.floor(n / 10) % 10, o = n % 10;
    return KANA1000[th] + KANA100[h] + (t ? (t > 1 ? KANA1[t] : '') + 'じゅう' : '') + KANA1[o];
  }
  function bundleSpeech(n) {
    var b = bundleOf(n);
    return b ? numKana(b.bundle) + ' の ' + numKana(b.pos) : '';
  }
  // 束ごとの進み具合。list：一覧（並び順）、isDone(n)：読んだか
  // 戻り値：{ bundles:[{ bundle, size, done, complete, slots:[{ pos, label, n, done }] }], missing:[{ label, n }], done, completeCount }
  function bundleSummary(list, isDone) {
    var bundles = [], missing = [], done = 0;
    (list || []).forEach(function (n, i) {
      var b = bundleOf(i + 1);
      if (!bundles[b.bundle - 1]) bundles[b.bundle - 1] = { bundle: b.bundle, size: 0, done: 0, complete: false, slots: [] };
      var g = bundles[b.bundle - 1], d = !!isDone(n);
      g.size++; if (d) { g.done++; done++; } else missing.push({ label: b.label, n: n });
      g.slots.push({ pos: b.pos, label: b.label, n: n, done: d });
    });
    bundles.forEach(function (g) { g.complete = g.done === g.size; });
    return { bundles: bundles, missing: missing, done: done, completeCount: bundles.filter(function (g) { return g.complete; }).length };
  }

  // ---------- 写真の前処理（画素の計算だけ。node でも試せる） ----------
  // 赤い書き込み（チェック・下線）を消す。RGBA をその場で書き換え、消した画素数を返す。
  // 赤っぽい画素は「赤の明るさ」に置き換える：赤いペンは赤の成分では紙と同じくらい明るく、
  // 黒い印刷は赤の成分でも暗いので、赤い線が数字に重なっても数字は残る。
  // 黒・灰色・青の印刷はそのまま（赤は R が G・B よりはっきり大きい）。
  function removeRed(data, opts) {
    opts = opts || {};
    var dRG = opts.dRG == null ? 18 : opts.dRG, dRB = opts.dRB == null ? 8 : opts.dRB;
    var n = 0;
    for (var i = 0; i < data.length; i += 4) {
      var r = data[i], g = data[i + 1], b = data[i + 2];
      if (r - g > dRG && r - b > dRB && r > 90) {
        var v = Math.min(255, r + 5);
        data[i] = data[i + 1] = data[i + 2] = v; n++;
      }
    }
    return n;
  }

  // 色のついた印刷（赤・ピンク・紫・青の枠や地）をまとめて消す。伝票番号は黒で印刷されている前提。
  // 色の濃い画素（いちばん明るい成分といちばん暗い成分の差が大きい）を、いちばん明るい成分の明るさに置き換える。
  // 黒・灰色（3つの成分がほぼ同じ）はそのまま。
  function removeColor(data, opts) {
    opts = opts || {};
    var chroma = opts.chroma == null ? 45 : opts.chroma;
    var n = 0;
    for (var i = 0; i < data.length; i += 4) {
      var r = data[i], g = data[i + 1], b = data[i + 2];
      var mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      var mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
      if (mx - mn > chroma && mx > 90) {
        var v = Math.min(255, mx + 5);
        data[i] = data[i + 1] = data[i + 2] = v; n++;
      }
    }
    return n;
  }

  // 白黒にしたときの濃い画素（明るさの平均より十分暗い所）
  function darkMask(gray, w, h) {
    var s = 0, i;
    for (i = 0; i < gray.length; i++) s += gray[i];
    var th = s / gray.length * 0.72;
    var m = new Uint8Array(w * h);
    for (i = 0; i < gray.length; i++) m[i] = gray[i] < th ? 1 : 0;
    return m;
  }
  function variance(a) {
    var s = 0, s2 = 0;
    for (var i = 0; i < a.length; i++) { s += a[i]; s2 += a[i] * a[i]; }
    var m = s / a.length;
    return s2 / a.length - m * m;
  }
  // 行の並びが横か縦か：横書きの文字が横に並んでいれば行ごとの濃さの差が大きい
  // 戻り値：{ horizontal: 行方向の強さ, vertical: 列方向の強さ, turn: 90度回す必要がありそうか }
  function lineDirection(gray, w, h) {
    var m = darkMask(gray, w, h);
    var rows = new Float64Array(h), cols = new Float64Array(w);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) if (m[y * w + x]) { rows[y]++; cols[x]++; }
    for (y = 0; y < h; y++) rows[y] /= w;
    for (var x2 = 0; x2 < w; x2++) cols[x2] /= h;
    // 隣どうしの差（行の切れ目のはっきりさ）で比べる
    var dr = diffEnergy(rows), dc = diffEnergy(cols);
    return { horizontal: dr, vertical: dc, turn: dc > dr * 1.15 };
  }
  function diffEnergy(p) {
    var e = 0;
    for (var i = 1; i < p.length; i++) { var d = p[i] - p[i - 1]; e += d * d; }
    return e / Math.max(1, p.length - 1);
  }

  // 小さな傾き（度）を探す：その角度で横に投影したとき、行の切れ目がいちばんはっきりする角度
  // 横書きの文字が水平に近い（±maxDeg）ことが前提。
  // 戻り値：文字の行の傾き（度。画面の座標で時計回りが正）。まっすぐにするにはこの角度だけ反時計回りに回す。
  function estimateSkew(gray, w, h, opts) {
    opts = opts || {};
    var maxDeg = opts.maxDeg || 12, step = opts.step || 0.5;
    var m = darkMask(gray, w, h);
    var pts = [];
    var stride = Math.max(1, Math.floor(Math.sqrt(w * h / 60000)));
    // 写真の真ん中（既定 70%）だけを見る：紙の外の机・影（暗い所）を文字と間違えないため
    var cf = opts.center == null ? 0.7 : opts.center;
    var x0 = Math.floor(w * (1 - cf) / 2), x1 = w - x0, y0 = Math.floor(h * (1 - cf) / 2), y1 = h - y0;
    if (cf < 1) {
      var sub = new Float64Array((x1 - x0) * (y1 - y0)), si = 0;
      for (var yy0 = y0; yy0 < y1; yy0++) for (var xx0 = x0; xx0 < x1; xx0++) sub[si++] = gray[yy0 * w + xx0];
      m = darkMask(sub, x1 - x0, y1 - y0);
      // 四角で切ると、切り口がどの角度でも 0 度の行の切れ目に見えてしまうので、円の中だけを使う
      var R2 = Math.pow(Math.min(x1 - x0, y1 - y0) / 2, 2), mx = w / 2, my = h / 2;
      for (var y = y0; y < y1; y += stride) for (var x = x0; x < x1; x += stride) {
        if ((x - mx) * (x - mx) + (y - my) * (y - my) > R2) continue;
        if (m[(y - y0) * (x1 - x0) + (x - x0)]) pts.push(x, y);
      }
    } else {
      for (y = 0; y < h; y += stride) for (x = 0; x < w; x += stride) if (m[y * w + x]) pts.push(x, y);
    }
    if (pts.length < 40) return 0;
    var best = 0, bestE = -1;
    var cx = w / 2, cy = h / 2;
    // 間引き（stride）と同じ幅の箱に入れる（1画素の箱だと、0度のときだけ間引きの縞が「行の切れ目」に見えてしまう）
    var nb = Math.ceil(Math.sqrt(w * w + h * h) / stride) + 2;
    for (var a = -maxDeg; a <= maxDeg + 1e-9; a += step) {
      var r = a * Math.PI / 180, sn = Math.sin(r), cs = Math.cos(r);
      var bins = new Float64Array(nb);
      for (var i = 0; i < pts.length; i += 2) {
        // 画像を -a 度回したときの y（= 点を a 度の線に沿って投影）
        var yy = (-(pts[i] - cx) * sn + (pts[i + 1] - cy) * cs) / stride + nb / 2;
        var bi = yy | 0;
        if (bi >= 0 && bi < nb) bins[bi]++;
      }
      var e = diffEnergy(bins);
      if (e > bestE + 1e-9) { bestE = e; best = a; }
    }
    return Math.abs(best) < step / 2 ? 0 : best;
  }

  // バーコードの中身（例 "A000012345675A"）から12桁を取り出す
  function numberFromBarcode(text) {
    var digits = String(text || '').replace(/\D/g, '');
    if (digits.length === 12 && checkDigitOk(digits)) return digits;
    var list = extractNumbers(text);
    return list.length ? list[0].number : null;
  }

  // 表のセルの値から番号を取り出す（数値で入っていて先頭の0が消えたものも戻す）
  function numbersFromCell(v) {
    if (v == null) return [];
    if (typeof v === 'number') {
      if (!isFinite(v) || v < 0 || Math.floor(v) !== v) return [];
      var s = String(v);
      if (s.length > 12 || s.length < 7) return []; // 短い数（個数など）は番号にしない
      if (s.length < 12) s = ('000000000000' + s).slice(-12);
      return checkDigitOk(s) ? [s] : [];
    }
    return extractNumbers(String(v)).map(function (x) { return x.number; });
  }

  // ---------- 多数決 ----------
  // 同じ番号が need 回（windowMs の間に）出たら確定。
  function Voter(opts) {
    opts = opts || {};
    this.windowMs = opts.windowMs || 3000;
    this.need = opts.need || 2;
    this.reads = [];
  }
  Voter.prototype.add = function (number, now) {
    now = now == null ? Date.now() : now;
    var w = this.windowMs;
    this.reads = this.reads.filter(function (r) { return now - r.t <= w; });
    this.reads.push({ n: number, t: now });
    var counts = {};
    this.reads.forEach(function (r) { counts[r.n] = (counts[r.n] || 0) + 1; });
    var best = null, bestC = 0, tie = false;
    Object.keys(counts).forEach(function (k) {
      if (counts[k] > bestC) { best = k; bestC = counts[k]; tie = false; }
      else if (counts[k] === bestC) tie = true;
    });
    if (best && bestC >= this.need && !tie && best === number) {
      // 確定したら、その番号の記録は消して次に備える
      this.reads = this.reads.filter(function (r) { return r.n !== best; });
      return best;
    }
    return null;
  };
  Voter.prototype.reset = function () { this.reads = []; };

  // コマごとの多数決（カメラで映しながら読むとき用）
  // 1コマで読めた番号の集まりを add する。windowMs の間の need コマ以上で同じ番号が出たら確定。
  // 1枚に番号が何件もある紙（計算書など）でも、番号ごとに数えるので互いにじゃましない。
  // ただし、よく似た番号（2桁以内のちがい）が同じくらい出ているときは、読み違いの取り合いとみて確定しない。
  // 確定した番号は、映らなくなって windowMs たつまで二度は返さない。
  function FrameVoter(opts) {
    opts = opts || {};
    this.windowMs = opts.windowMs || 6000;
    this.need = opts.need || 2;
    this.frames = [];
    this.done = Object.create(null);
  }
  // tag：そのコマを読んだ向き（回した角度）。番号が読めたコマの数が、ほかの向きより多い向きの番号だけ確定する
  // （逆さまの数字を読むと、検算までたまたま合う別の番号に化けることがある。実物の控えで起きた）
  FrameVoter.prototype.add = function (numbers, now, tag) {
    now = now == null ? Date.now() : now;
    var w = this.windowMs, self = this;
    this.frames = this.frames.filter(function (f) { return now - f.t <= w; });
    var set = Object.create(null);
    (numbers || []).forEach(function (n) { set[n] = true; });
    this.frames.push({ t: now, set: set, tag: tag == null ? '' : String(tag), has: !!(numbers && numbers.length) });
    var byTag = Object.create(null);
    this.frames.forEach(function (f) { if (f.has) byTag[f.tag] = (byTag[f.tag] || 0) + 1; });
    var myTag = tag == null ? '' : String(tag);
    var tagOk = Object.keys(byTag).every(function (t) { return t === myTag || byTag[t] < byTag[myTag]; });
    var counts = Object.create(null);
    this.frames.forEach(function (f) { Object.keys(f.set).forEach(function (n) { counts[n] = (counts[n] || 0) + 1; }); });
    // 映らなくなって時間がたった確定済みの番号は、また確定できるようにする
    Object.keys(this.done).forEach(function (n) { if (!counts[n] && now - self.done[n] > w) delete self.done[n]; });
    Object.keys(this.done).forEach(function (n) { if (set[n]) self.done[n] = now; });
    var out = [];
    Object.keys(set).forEach(function (n) {
      if (self.done[n] != null || counts[n] < self.need || !tagOk) return;
      // 同じコマに一緒に出た番号は、別々に印刷された番号（計算書の3行など）なので取り合いにしない
      var rival = Object.keys(counts).some(function (m) {
        if (m === n || m.length !== n.length || counts[m] < counts[n] || digitDistance(m, n) > 2) return false;
        return !self.frames.some(function (f) { return f.set[m] && f.set[n]; });
      });
      if (rival) return;
      self.done[n] = now;
      out.push(n);
    });
    return out;
  };
  // 確定を取り消し、その番号の読みを数えなおさないようにする（向きを取り違えていたときに使う）
  FrameVoter.prototype.forget = function (n) {
    delete this.done[n];
    this.frames.forEach(function (f) { if (f.set[n]) { delete f.set[n]; f.has = Object.keys(f.set).length > 0; } });
  };
  // 逆さまにすると数字に見えない 3・4・7 の数（逆さまに読んだ読み違いには少ない）
  function flipScore(n) { return String(n).replace(/[^347]/g, '').length; }
  FrameVoter.prototype.reset = function () { this.frames = []; this.done = Object.create(null); };

  // ---------- 明るさの配列の回転・前処理（カメラの1コマ用。Web Worker でも node でも動く） ----------
  // 90度の倍数だけ回す（時計回り。canvas の rotate と同じ向き）
  function rotateGray(g, w, h, deg) {
    deg = ((deg % 360) + 360) % 360;
    if (!deg) return { gray: g, w: w, h: h };
    var n = w * h, out = new Uint8Array(n), x, y;
    if (deg === 180) {
      for (var i = 0; i < n; i++) out[i] = g[n - 1 - i];
      return { gray: out, w: w, h: h };
    }
    if (deg === 90) {
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) out[x * h + (h - 1 - y)] = g[y * w + x];
    } else if (deg === 270) {
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) out[(w - 1 - x) * h + y] = g[y * w + x];
    } else throw new Error('90度の倍数だけ回せます');
    return { gray: out, w: h, h: w };
  }

  // 濃淡を広げる（暗い所 2%・明るい所 2% を端に合わせる）。その場で書き換え
  function stretchGray(g) {
    var hist = new Uint32Array(256), i;
    for (i = 0; i < g.length; i++) hist[g[i]]++;
    var lo = 0, hi = 255, acc = 0, cut = g.length * 0.02;
    for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > cut) { lo = i; break; } }
    acc = 0;
    for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > cut) { hi = i; break; } }
    if (hi - lo < 30) return g; // ほとんど真っ白・真っ黒（紙が映っていない）
    var lut = new Uint8Array(256);
    for (i = 0; i < 256; i++) lut[i] = Math.max(0, Math.min(255, Math.round((i - lo) * 255 / (hi - lo))));
    for (i = 0; i < g.length; i++) g[i] = lut[g[i]];
    return g;
  }

  // 明るさの配列を PGM（白黒の画像ファイルの形。圧縮なしなので作るのが速い）にする
  function toPGM(g, w, h) {
    var head = 'P5\n' + w + ' ' + h + '\n255\n';
    var out = new Uint8Array(head.length + g.length);
    for (var i = 0; i < head.length; i++) out[i] = head.charCodeAt(i);
    out.set(g, head.length);
    return out;
  }

  // カメラの1コマ（枠の中だけ・RGBA）を文字認識に渡す形にする
  // opts.rot：回す角度（90の倍数）。opts.red（既定 true）：赤い印刷・書き込みを消す。opts.bars：NW-7 も探す
  // 戻り値：{ pgm, w, h, dir:{horizontal, vertical, turn}, bars:{番号:回数}, dark }
  function prepFrame(rgba, w, h, opts) {
    opts = opts || {};
    if (opts.red !== false) { if (opts.color === 'all') removeColor(rgba); else removeRed(rgba); }
    var g = rgbaToGray(rgba, w, h);
    var bars = opts.bars ? scanGray(g, w, h, { rows: 12, cols: 8 }) : {};
    // 向きの手がかり（小さくして数える）
    var st = Math.max(1, Math.round(Math.max(w, h) / 360)), sw = Math.floor(w / st), sh = Math.floor(h / st);
    var small = new Uint8Array(sw * sh);
    for (var y = 0; y < sh; y++) for (var x = 0; x < sw; x++) small[y * sw + x] = g[y * st * w + x * st];
    var dir = lineDirection(small, sw, sh);
    stretchGray(g);
    var r = rotateGray(g, w, h, opts.rot || 0);
    return { pgm: toPGM(r.gray, r.w, r.h), w: r.w, h: r.h, dir: { horizontal: dir.horizontal, vertical: dir.vertical, turn: dir.turn }, bars: bars };
  }

  // 次のコマで試す向きを決める
  // shape：枠の形（'h' 横長／'v' 縦長）。横長の枠では文字は横向き（0度か、紙が逆さまなら180度）、縦長の枠では 90度か270度。
  // state：{ hit: 前に番号が読めた向き, tried: その形で続けて外した回数 }
  // 前に読めた向きを先に試し、外れたら同じ形のもう一方の向きと交互に試す。
  function nextRotation(shape, state) {
    var pair = shape === 'v' ? [90, 270] : shape === 'any' ? [0, 180, 90, 270] : [0, 180];
    var hit = state && state.hit;
    if (hit != null && pair.indexOf(hit) >= 0) pair = [hit].concat(pair.filter(function (r) { return r !== hit; }));
    var k = (state && state.tried) || 0;
    // 前に読めた向きは3回続けて外れるまで使い続ける（ぶれで1〜2回読めないことはよくある。逆さまを試すと読み違いの元）
    if (hit != null && pair[0] === hit) return k < 3 ? hit : pair[(k - 2) % pair.length];
    return pair[k % pair.length];
  }
  // 次のコマで使う読み方（n 通りのうち何番目か）。前に読めた読み方を先に使い、
  // まだ読めていないときは2回外れるごとに次の読み方へ（向き 0/180 と組み合わせて 0A・180A・0B・180B の順に試す）。
  // 読めた読み方があるときは3回外れるまでそれを続け、そのあと2回ごとに切り替える
  function nextRecipe(state, n) {
    n = n || 2;
    var base = (state && state.recipe) || 0, k = (state && state.tried) || 0;
    if (state && state.hit != null) return k < 3 ? base % n : (base + Math.floor((k - 1) / 2)) % n;
    return (base + Math.floor(k / 2)) % n;
  }

  // ---------- NW-7 (Codabar) ----------
  // 要素の並び：棒・すき間・棒・すき間・棒・すき間・棒（n=細い, w=太い）
  var CODABAR = {
    nnnnnww: '0', nnnnwwn: '1', nnnwnnw: '2', wwnnnnn: '3', nnwnnwn: '4',
    wnnnnwn: '5', nwnnnnw: '6', nwnnwnn: '7', nwwnnnn: '8', wnnwnnn: '9',
    nnnwwnn: '-', nnwwnnn: '$', wnnnwnw: ':', wnwnnnw: '/', wnwnwnn: '.',
    nnwwwww: '+', nnwwnwn: 'A', nwnwnnw: 'B', nnnwnww: 'C', nnnwwwn: 'D'
  };
  var CODABAR_REV = {};
  Object.keys(CODABAR).forEach(function (k) { CODABAR_REV[CODABAR[k]] = k; });
  var STARTSTOP = { A: 1, B: 1, C: 1, D: 1 };

  // 文字列を棒とすき間の幅の列にする（試験画像づくり用）
  // 戻り値：幅の配列（棒から始まり、棒・すき間が交互）
  function codabarWidths(text, narrow, wide) {
    narrow = narrow || 1; wide = wide || 2.5;
    var out = [];
    for (var i = 0; i < text.length; i++) {
      var p = CODABAR_REV[text[i].toUpperCase()];
      if (!p) throw new Error('NW-7 で表せない文字: ' + text[i]);
      for (var j = 0; j < 7; j++) out.push(p[j] === 'w' ? wide : narrow);
      if (i < text.length - 1) out.push(narrow); // 文字の間のすき間
    }
    return out;
  }

  // 7本の幅を n/w に分ける（太いのは2本か3本）
  function classify7(ws) {
    var idx = [0, 1, 2, 3, 4, 5, 6].sort(function (a, b) { return ws[b] - ws[a]; });
    var best = null;
    [2, 3].forEach(function (k) {
      var minWide = ws[idx[k - 1]], maxNarrow = ws[idx[k]];
      var ratio = minWide / Math.max(maxNarrow, 0.0001);
      var pat = ['n', 'n', 'n', 'n', 'n', 'n', 'n'];
      for (var i = 0; i < k; i++) pat[idx[i]] = 'w';
      var key = pat.join('');
      if (CODABAR[key] && ratio >= 1.4 && (!best || ratio > best.ratio)) best = { ch: CODABAR[key], ratio: ratio, narrow: maxNarrow };
    });
    return best;
  }

  // 幅の列（runs[i] = {black, len}）から NW-7 を探す
  function decodeRuns(runs) {
    var results = [];
    for (var s = 0; s + 7 <= runs.length; s++) {
      if (!runs[s].black) continue;
      // 前に十分な余白
      var before = s > 0 ? runs[s - 1].len : Infinity;
      var first = classify7(widthsAt(runs, s));
      if (!first || !STARTSTOP[first.ch]) continue;
      var charW = sum(widthsAt(runs, s));
      if (before < charW * 0.6) continue;
      var str = first.ch;
      var pos = s + 7;
      var ok = false;
      while (pos + 8 <= runs.length) {
        var gap = runs[pos];
        if (gap.black) break;
        if (gap.len > charW * 0.5) break; // 文字の間のすき間が大きすぎる＝終わり
        var c = classify7(widthsAt(runs, pos + 1));
        if (!c) break;
        str += c.ch;
        pos += 8;
        if (STARTSTOP[c.ch]) {
          var after = pos < runs.length ? runs[pos].len : Infinity;
          if (after >= charW * 0.6) ok = true;
          break;
        }
        if (str.length > 40) break;
      }
      if (ok && str.length >= 3) {
        results.push(str);
        s = pos - 1;
      }
    }
    return results;
  }
  function widthsAt(runs, s) {
    var w = [];
    for (var i = 0; i < 7; i++) w.push(runs[s + i].len);
    return w;
  }
  function sum(a) { var t = 0; for (var i = 0; i < a.length; i++) t += a[i]; return t; }

  // 明るさの1列（0〜255）を棒とすき間に分ける
  function lineToRuns(line) {
    var n = line.length;
    if (n < 30) return [];
    var r = Math.max(8, Math.round(n / 24));
    // 局所の最小・最大（ブロック単位で近似）
    var bs = r;
    var nb = Math.ceil(n / bs);
    var bmin = new Array(nb), bmax = new Array(nb);
    for (var b = 0; b < nb; b++) {
      var mn = 255, mx = 0;
      for (var i = b * bs; i < Math.min(n, (b + 1) * bs); i++) {
        var v = line[i];
        if (v < mn) mn = v; if (v > mx) mx = v;
      }
      bmin[b] = mn; bmax[b] = mx;
    }
    var runs = [];
    var cur = null, len = 0;
    for (var x = 0; x < n; x++) {
      var bb = Math.floor(x / bs);
      var lo = 255, hi = 0;
      for (var d = -2; d <= 2; d++) {
        var k = bb + d;
        if (k < 0 || k >= nb) continue;
        if (bmin[k] < lo) lo = bmin[k];
        if (bmax[k] > hi) hi = bmax[k];
      }
      var black = (hi - lo) >= 40 ? line[x] < (lo + hi) / 2 : false;
      if (black === cur) len++;
      else {
        if (cur !== null) runs.push({ black: cur, len: len });
        cur = black; len = 1;
      }
    }
    runs.push({ black: cur, len: len });
    // 1画素の幅を少し正確に：そのまま使う
    return runs;
  }

  // 明るさの1列から NW-7 を探す（逆向きも試す）
  function decodeLine(line) {
    var runs = lineToRuns(line);
    var out = decodeRuns(runs);
    // 逆さま（右から左）の棒：並びを逆にすれば普通の向きになる
    decodeRuns(runs.slice().reverse()).forEach(function (s) { if (out.indexOf(s) < 0) out.push(s); });
    return out;
  }

  // 画像（明るさの配列 gray, 幅 w, 高さ h）の横の線・縦の線を何本か調べる
  // 戻り値：見つかった番号（チェックデジットが合うもの）と出た回数
  function scanGray(gray, w, h, opts) {
    opts = opts || {};
    var rows = opts.rows || 24, cols = opts.cols == null ? 16 : opts.cols;
    var counts = {};
    function take(line) {
      decodeLine(line).forEach(function (s) {
        var n = numberFromBarcode(s);
        if (n) counts[n] = (counts[n] || 0) + 1;
      });
    }
    var line, y, x, i;
    for (i = 1; i <= rows; i++) {
      y = Math.floor(h * i / (rows + 1));
      line = gray.subarray ? gray.subarray(y * w, y * w + w) : gray.slice(y * w, y * w + w);
      take(line);
    }
    for (i = 1; i <= cols; i++) {
      x = Math.floor(w * i / (cols + 1));
      line = new Uint8Array(h);
      for (y = 0; y < h; y++) line[y] = gray[y * w + x];
      take(line);
    }
    return counts;
  }

  // RGBA → 明るさ
  function rgbaToGray(data, w, h) {
    var g = new Uint8Array(w * h);
    for (var i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
    return g;
  }

  // ---------- 一覧の照合 ----------
  function buildIndex(numbers) {
    var set = Object.create(null);
    (numbers || []).forEach(function (n) { if (n) set[n] = true; }); // 空（未確定の行）は照合に入れない
    return set;
  }

  // ---------- CSV ----------
  function csvEscape(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(rows) {
    return rows.map(function (r) { return r.map(csvEscape).join(','); }).join('\r\n') + '\r\n';
  }
  // CSV の文字列から番号を拾う（列はどこでもよい。0 落ちの数値も戻す）
  function numbersFromCSV(text) {
    var out = [], seen = {};
    String(text || '').split(/\r?\n/).forEach(function (line) {
      line.split(',').forEach(function (cell) {
        var c = cell.replace(/^"|"$/g, '').trim();
        var nums = /^\d{7,11}$/.test(c) ? numbersFromCell(Number(c)) : numbersFromCell(c);
        nums.forEach(function (n) { if (!seen[n]) { seen[n] = 1; out.push(n); } });
      });
    });
    return out;
  }

  // CSV の文字列 → 行と列（"…" の中のカンマ・改行・"" に対応）
  function parseCSV(text) {
    var s = String(text || '').replace(/^\uFEFF/, ''), rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"' && cell === '') q = true;
      else if (c === '"' && cell === '=') { q = true; cell = ''; } // このアプリが書く ="2-7" の形
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  // ---------- 読み込んだ表の、元の列を残す ----------
  // rows：表の行（セルの配列）。戻り値：{ nums:[番号（行の順）], src:{ head:[見出し], numCol: 番号の列, rows:{ 番号: 元の行 } } }
  // 見出し：番号のある最初の行より上で、いちばん近い「2つ以上うまっている行」。無ければ「列1…」
  function tableSource(rows, fromText) {
    var nums = [], map = {}, first = -1, colCount = {}, width = 0;
    (rows || []).forEach(function (row, r) {
      var found = false;
      (row || []).forEach(function (v, c) {
        var t = typeof v === 'string' ? v.trim() : v;
        var got = fromText && /^\d{7,11}$/.test(t) ? numbersFromCell(Number(t)) : numbersFromCell(t);
        got.forEach(function (n) {
          nums.push(n); found = true;
          colCount[c] = (colCount[c] || 0) + 1;
          if (!map[n]) map[n] = row.slice();
        });
      });
      if (found) { if (first < 0) first = r; width = Math.max(width, row.length); }
    });
    var filled = function (v) { return v != null && String(v).trim() !== ''; };
    var head = null;
    for (var i = first - 1; i >= 0; i--) if ((rows[i] || []).filter(filled).length >= 2) { head = rows[i].map(function (v) { return v == null ? '' : String(v); }); break; }
    var numCol = 0, best = 0;
    Object.keys(colCount).forEach(function (c) { if (colCount[c] > best) { best = colCount[c]; numCol = Number(c); } });
    if (head) width = Math.max(width, head.length);
    var h = [];
    for (var k = 0; k < width; k++) h.push(head ? (head[k] || '') : (k === numCol ? '原票No.' : '列' + (k + 1)));
    // 空の列が右端に続くときは切る
    var used = function (c) { return filled(head && head[c]) || Object.keys(map).some(function (n) { return filled(map[n][c]); }); };
    while (h.length > numCol + 1 && !used(h.length - 1)) h.pop();
    // このアプリで保存した表を読み直したときは、付け直す列を外す（同じ列が2つにならないように）
    var drop = h.indexOf('チェック') >= 0 && h.indexOf('未読') >= 0 ? ['束-順番', '修正', '未読', 'チェック'] : [];
    var keep = h.map(function (x, c) { return c; }).filter(function (c) { return drop.indexOf(h[c]) < 0; });
    var pick = function (row) { return keep.map(function (c) { return row[c] == null ? '' : row[c]; }); };
    Object.keys(map).forEach(function (n) { map[n] = pick(map[n]); });
    return { nums: nums, src: { head: pick(h), numCol: Math.max(0, keep.indexOf(numCol)), rows: map } };
  }

  // ---------- 受付日 ----------
  // 請求明細書の行「1001 0000-0000-0000」のように、番号のすぐ左の4桁（月日）を拾う。
  // texts：読み取った文（読み方ごと）。戻り値：{ 番号: '1001' }（いちばん多く出た月日。同じ数で割れたら入れない）
  function receiptDates(texts) {
    var votes = {};
    var re = /(^|[^0-9])((?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01]))[ |.]*([0-9]{4}) ?- ?([0-9]{4}) ?- ?([0-9]{4})/;
    (texts || []).forEach(function (t) {
      String(t || '').split('\n').forEach(function (line) {
        var m = re.exec(normalizeText(line));
        if (!m) return;
        var n = m[3] + m[4] + m[5];
        if (!votes[n]) votes[n] = {};
        votes[n][m[2]] = (votes[n][m[2]] || 0) + 1;
      });
    });
    var out = {};
    Object.keys(votes).forEach(function (n) {
      var d = Object.keys(votes[n]).sort(function (a, b) { return votes[n][b] - votes[n][a]; });
      if (d.length === 1 || votes[n][d[0]] > votes[n][d[1]]) out[n] = d[0];
    });
    return out;
  }

  // ---------- 一覧の行の数え方（読めずに抜けた行の見積もり） ----------
  // ys：1枚の写真の中で読めた行の位置（0〜1・上から下の昇順）。行の間隔（ピッチ）を求め、
  // となり合う2行の間が 2〜6 行ぶんあいていれば、その間に読めなかった行があるとみて位置を補う。
  // 戻り値：{ pitch, gaps:[{ at: i（ys[i] と ys[i+1] の間）, count, ys:[補った位置] }] }（ピッチが決められなければ gaps は空）
  function findGaps(ys) {
    var v = (ys || []).filter(function (y) { return typeof y === 'number' && isFinite(y); });
    if (v.length < 4) return { pitch: null, gaps: [] };
    var d = [];
    for (var i = 0; i + 1 < v.length; i++) d.push(v[i + 1] - v[i]);
    var sorted = d.filter(function (x) { return x > 1e-6; }).sort(function (a, b) { return a - b; });
    if (sorted.length < 3) return { pitch: null, gaps: [] };
    var base = sorted[Math.floor(sorted.length * 0.4)];
    var near = sorted.filter(function (x) { return x >= base * 0.7 && x <= base * 1.3; });
    if (near.length < 3) return { pitch: null, gaps: [] };
    var pitch = near[Math.floor(near.length / 2)];
    var gaps = [];
    d.forEach(function (x, i) {
      var k = Math.round(x / pitch);
      if (k >= 2 && k <= 6 && Math.abs(x - k * pitch) <= pitch * 0.3) {
        var ys2 = [];
        for (var j = 1; j < k; j++) ys2.push(v[i] + x * j / k);
        gaps.push({ at: i, count: k - 1, ys: ys2 });
      }
    });
    return { pitch: pitch, gaps: gaps };
  }

  // ---------- 番号を手で直す ----------
  // 入力欄の文字（全角・空白・ハイフンまじり）→ 数字だけ（12桁まで）と、4-4-4 の見せ方、検算
  // 戻り値：{ digits, text: '1234-5678-9', complete: 12桁か, valid: 検算が合うか, left: あと何桁 }
  function fixInput(s) {
    var d = normalizeText(String(s == null ? '' : s)).replace(/\D/g, '').slice(0, 12);
    var text = d.slice(0, 4) + (d.length > 4 ? '-' + d.slice(4, 8) : '') + (d.length > 8 ? '-' + d.slice(8) : '');
    return { digits: d, text: text, complete: d.length === 12, valid: d.length === 12 && checkDigitOk(d), left: 12 - d.length };
  }

  // ---------- PDF の文字 ----------
  // pdf.js の getTextContent で取った文字のかけらを、行にまとめる（文字認識はしない）。
  // pages：[{ items:[{ str, transform:[a,b,c,d,x,y], width, height }], height: ページの高さ }]（ページの順）
  // 戻り値：[{ page: 何ページ目（0から）, y: ページの上からの位置（0〜1）, text }]（ページの順 → 上から下。行の中は左から右）
  // PDF の y は下から上に増えるので、上から下に並べるときは y の大きい順にする。かけらの並び（書かれた順）には頼らない。
  function pdfLines(pages) {
    var out = [];
    (pages || []).forEach(function (pg, pi) {
      var H = pg && pg.height > 0 ? pg.height : 0;
      var its = ((pg && pg.items) || []).filter(function (it) {
        return it && typeof it.str === 'string' && it.str.trim() && it.transform && it.transform.length >= 6;
      }).map(function (it) {
        var h = Math.abs(it.height || it.transform[3] || 0) || 10;
        return { s: it.str, x: it.transform[4], y: it.transform[5], w: typeof it.width === 'number' ? it.width : null, h: h };
      });
      its.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
      var lines = [];
      its.forEach(function (it) {
        var L = lines.length ? lines[lines.length - 1] : null;
        // 同じ行：高さの半分（最低 2）より近い
        if (L && Math.abs(L.y - it.y) <= Math.max(2, Math.min(L.h, it.h) * 0.5)) L.items.push(it);
        else lines.push({ y: it.y, h: it.h, items: [it] });
      });
      lines.forEach(function (L) {
        L.items.sort(function (a, b) { return a.x - b.x; });
        var t = '', prev = null;
        L.items.forEach(function (it) {
          // 前のかけらの右端から離れていれば空白を入れる（列の間）。幅がわからなければ空白を入れる
          if (prev) t += prev.w == null || it.x - (prev.x + prev.w) > Math.min(prev.h, it.h) * 0.25 ? ' ' : '';
          t += it.s; prev = it;
        });
        var yTop = H ? Math.min(1, Math.max(0, 1 - L.y / H)) : null;
        out.push({ page: pi, y: yTop, text: t.replace(/\s+/g, ' ').trim() });
      });
    });
    return out;
  }
  // PDF の行から番号を拾う（並び順のまま・同じ番号は1つ）。戻り値：{ numbers:[検算OK], bad:[検算の合わない12桁] }
  function numbersFromPdfLines(lines) {
    var numbers = [], bad = [], seen = {};
    (lines || []).forEach(function (l) {
      extractNumbers(l.text, { requireCheck: false }).forEach(function (c) {
        if (seen[c.number]) return;
        seen[c.number] = 1;
        (c.valid ? numbers : bad).push(c.number);
      });
    });
    return { numbers: numbers, bad: bad };
  }

  // 保存期間より古い読み取りの記録を外す。days が正の数でなければ、そのまま返す（何も消さない）
  function pruneHistory(history, days, now) {
    if (typeof days !== 'number' || !(days > 0)) return history;
    var from = now - days * 86400000;
    return history.filter(function (h) { return !(h.t < from); });
  }

  return {
    fixInput: fixInput,
    parseCSV: parseCSV,
    tableSource: tableSource,
    receiptDates: receiptDates,
    findGaps: findGaps,
    pdfLines: pdfLines,
    numbersFromPdfLines: numbersFromPdfLines,
    normalizeText: normalizeText,
    checkDigitOk: checkDigitOk,
    makeCheckDigit: makeCheckDigit,
    formatNumber: formatNumber,
    extractNumbers: extractNumbers,
    digitDistance: digitDistance,
    mergeCandidates: mergeCandidates,
    sortByPosition: sortByPosition,
    mergeSequences: mergeSequences,
    bundleOf: bundleOf,
    numKana: numKana,
    bundleSpeech: bundleSpeech,
    bundleSummary: bundleSummary,
    removeRed: removeRed,
    removeColor: removeColor,
    lineDirection: lineDirection,
    estimateSkew: estimateSkew,
    numberFromBarcode: numberFromBarcode,
    numbersFromCell: numbersFromCell,
    numbersFromCSV: numbersFromCSV,
    Voter: Voter,
    FrameVoter: FrameVoter,
    flipScore: flipScore,
    rotateGray: rotateGray,
    stretchGray: stretchGray,
    toPGM: toPGM,
    prepFrame: prepFrame,
    nextRotation: nextRotation,
    nextRecipe: nextRecipe,
    codabarWidths: codabarWidths,
    decodeRuns: decodeRuns,
    lineToRuns: lineToRuns,
    decodeLine: decodeLine,
    scanGray: scanGray,
    rgbaToGray: rgbaToGray,
    buildIndex: buildIndex,
    pruneHistory: pruneHistory,
    toCSV: toCSV
  };
});
