/*
 * 伝票チェック：AI の文字認識（PaddleOCR PP-OCRv4 を ONNX Runtime Web で動かす）。
 * 画素（RGBA）を受け取り、文字の場所を探して（det）、向きを調べ（cls）、数字だけを読む（rec）。通信はしない。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DenpyoPaddle = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 画像の下ごしらえ ----------
  // RGBA を (nw, nh) に縮めて（拡げて）、CHW の Float32 にする。縮めるときは面を平均するかわりに数点をとる
  function detInput(img, nw, nh) {
    var out = new Float32Array(3 * nw * nh), d = img.data, W = img.width, H = img.height;
    var kx = W / nw, ky = H / nh;
    var mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    var px = [0, 0, 0];
    for (var y = 0; y < nh; y++) {
      for (var x = 0; x < nw; x++) {
        bilinear(d, W, H, (x + 0.5) * kx - 0.5, (y + 0.5) * ky - 0.5, px);
        var i = y * nw + x;
        // モデルは BGR の順で学習されている
        out[i] = (px[2] / 255 - mean[0]) / std[0];
        out[nw * nh + i] = (px[1] / 255 - mean[1]) / std[1];
        out[2 * nw * nh + i] = (px[0] / 255 - mean[2]) / std[2];
      }
    }
    return out;
  }
  function bilinear(d, W, H, x, y, out) {
    if (x < 0) x = 0; else if (x > W - 1) x = W - 1;
    if (y < 0) y = 0; else if (y > H - 1) y = H - 1;
    var x0 = x | 0, y0 = y | 0, x1 = x0 + 1 < W ? x0 + 1 : x0, y1 = y0 + 1 < H ? y0 + 1 : y0;
    var fx = x - x0, fy = y - y0;
    var a = (y0 * W + x0) * 4, b = (y0 * W + x1) * 4, c = (y1 * W + x0) * 4, e = (y1 * W + x1) * 4;
    var w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy;
    out[0] = d[a] * w0 + d[b] * w1 + d[c] * w2 + d[e] * w3;
    out[1] = d[a + 1] * w0 + d[b + 1] * w1 + d[c + 1] * w2 + d[e + 1] * w3;
    out[2] = d[a + 2] * w0 + d[b + 2] * w1 + d[c + 2] * w2 + d[e + 2] * w3;
  }

  // ---------- 文字の場所（det の後処理） ----------
  function hull(pts) {
    pts.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    if (pts.length < 3) return pts;
    var cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
    var lo = [], up = [], i, p;
    for (i = 0; i < pts.length; i++) { p = pts[i]; while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (i = pts.length - 1; i >= 0; i--) { p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    lo.pop(); up.pop();
    return lo.concat(up);
  }
  // いちばん面積の小さい長方形。戻り値 { cx, cy, w, h, a }（a：w の向き。-45〜45 度をラジアンで）
  function minRect(h) {
    var best = null;
    for (var i = 0; i < h.length; i++) {
      var p = h[i], q = h[(i + 1) % h.length];
      var a = Math.atan2(q[1] - p[1], q[0] - p[0]);
      // -45〜45 度にそろえる（長方形は 90 度ごとに同じ）
      while (a > Math.PI / 4) a -= Math.PI / 2;
      while (a <= -Math.PI / 4) a += Math.PI / 2;
      var c = Math.cos(a), s = Math.sin(a), x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (var j = 0; j < h.length; j++) {
        var u = h[j][0] * c + h[j][1] * s, v = -h[j][0] * s + h[j][1] * c;
        if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v;
      }
      var area = (x1 - x0) * (y1 - y0);
      if (!best || area < best.area) {
        var mu = (x0 + x1) / 2, mv = (y0 + y1) / 2;
        best = { area: area, cx: mu * c - mv * s, cy: mu * s + mv * c, w: x1 - x0, h: y1 - y0, a: a };
      }
    }
    return best;
  }
  function findBoxes(prob, W, H, opt) {
    var th = opt.thresh || 0.3, boxTh = opt.boxThresh || 0.5, unclip = opt.unclip || 1.6;
    var seen = new Uint8Array(W * H), stack = new Int32Array(W * H), boxes = [];
    for (var s = 0; s < W * H; s++) {
      if (seen[s] || prob[s] <= th) continue;
      var n = 0, sum = 0, count = 0, edge = [];
      stack[n++] = s; seen[s] = 1;
      while (n) {
        var p = stack[--n], x = p % W, y = (p / W) | 0;
        sum += prob[p]; count++;
        var isEdge = x === 0 || y === 0 || x === W - 1 || y === H - 1 || prob[p - 1] <= th || prob[p + 1] <= th || prob[p - W] <= th || prob[p + W] <= th;
        if (isEdge) edge.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]);
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          var q = ny * W + nx;
          if (!seen[q] && prob[q] > th) { seen[q] = 1; stack[n++] = q; }
        }
      }
      if (count < 12 || sum / count < boxTh) continue;
      var r = minRect(hull(edge));
      if (!r || Math.min(r.w, r.h) < 3) continue;
      var grow = r.w * r.h * unclip / (2 * (r.w + r.h));
      r.w += 2 * grow; r.h += 2 * grow;
      r.score = sum / count;
      boxes.push(r);
    }
    return boxes;
  }

  // 長方形を、読む向き rot（0・90・180・270。紙をこの角度だけ右に回すと正しい向き）に合わせて、高さ th の帯に切り出す
  function cropBox(img, b, rot, th, maxW, fixedW, stretch, pad) {
    // 正しい向きで「右」にあたる、写真の中の向き
    var base = rot === 0 ? 0 : rot === 90 ? -Math.PI / 2 : rot === 180 ? Math.PI : Math.PI / 2;
    var ang = base + b.a;
    var ax = Math.cos(ang), ay = Math.sin(ang);
    var side = rot === 90 || rot === 270;
    var L = side ? b.h : b.w, S = (side ? b.w : b.h) * (pad || 1);
    var cw = Math.max(8, Math.round(th * L / S * (stretch || 1)));
    // pad で高さを広げても、横の長さは変えない
    if (cw > maxW) cw = maxW;
    var W = fixedW || cw;
    var out = new Float32Array(3 * th * W), px = [0, 0, 0], d = img.data;
    var ss = S / th > 1.8 ? 2 : 1; // 大きく縮めるときは1画素につき4点の平均
    var use = Math.min(cw, W);
    for (var v = 0; v < th; v++) for (var u = 0; u < use; u++) {
      var r = 0, g = 0, bl = 0;
      for (var j = 0; j < ss; j++) for (var i = 0; i < ss; i++) {
        var lx = ((u + (i + 0.5) / ss) / cw - 0.5) * L, ly = ((v + (j + 0.5) / ss) / th - 0.5) * S;
        bilinear(d, img.width, img.height, b.cx + lx * ax - ly * ay - 0.5, b.cy + lx * ay + ly * ax - 0.5, px);
        r += px[0]; g += px[1]; bl += px[2];
      }
      var k = v * W + u, n = ss * ss;
      out[k] = bl / n / 127.5 - 1;
      out[th * W + k] = g / n / 127.5 - 1;
      out[2 * th * W + k] = r / n / 127.5 - 1;
    }
    return { data: out, w: W };
  }

  // ---------- 読み取り（CTC） ----------
  function makeDecoder(keysText) {
    var keys = keysText.replace(/\r/g, '').split('\n');
    if (keys[keys.length - 1] === '') keys.pop();
    var chars = [''].concat(keys, [' ']);
    var allow = [0];
    for (var i = 1; i < chars.length; i++) if (/^[0-9\-* ]$/.test(chars[i])) allow.push(i);
    return { chars: chars, allow: allow };
  }
  // probs：[T, C]。出力は数字・ハイフン・*・空白だけ。ほかの文字が強いところは空白にする
  function decode(probs, off, T, C, dec) {
    var text = '', prev = -1, min = 1, sum = 0, n = 0;
    for (var t = 0; t < T; t++) {
      var o = off + t * C, bi = 0, bp = -1;
      for (var c = 0; c < C; c++) if (probs[o + c] > bp) { bp = probs[o + c]; bi = c; }
      var ai = 0, ap = -1;
      for (var k = 0; k < dec.allow.length; k++) { var idx = dec.allow[k]; if (probs[o + idx] > ap) { ap = probs[o + idx]; ai = idx; } }
      var pick, p;
      if (ai === bi) { pick = ai; p = ap; }
      else if (ap > 0.05) { pick = ai; p = ap; }
      else { pick = -2; p = bp; } // 数字でない字
      if (pick !== prev && pick !== 0) {
        if (pick === -2) text += ' ';
        else {
          var ch = dec.chars[pick];
          text += ch;
          if (/\d/.test(ch)) { if (p < min) min = p; sum += p; n++; }
        }
      }
      prev = pick;
    }
    return { text: text.replace(/ +/g, ' ').trim(), min: n ? min : 0, mean: n ? sum / n : 0, digits: n };
  }

  // 文の中の、検算（先頭11桁を7で割った余り＝12桁目）の合う 4-4-4。なければ ''
  function validNumber(t) {
    var m = /(d{4}) ?- ?(d{4}) ?- ?(d{4})/.exec(String(t || ''));
    if (!m) return '';
    var n = m[1] + m[2] + m[3];
    return parseInt(n.slice(0, 11), 10) % 7 === +n[11] ? n : '';
  }

  // ---------- まとめ ----------
  // o：{ ort, det, rec, cls（InferenceSession）, keys（文字列） }
  function Engine(o) { this.ort = o.ort; this.det = o.det; this.rec = o.rec; this.cls = o.cls; this.dec = makeDecoder(o.keys); }

  Engine.prototype.run = function (session, data, dims) {
    var feeds = {};
    feeds[session.inputNames[0]] = new this.ort.Tensor('float32', data, dims);
    return session.run(feeds).then(function (r) { return r[session.outputNames[0]]; });
  };

  Engine.prototype.detect = function (img, opt) {
    var long = Math.max(img.width, img.height);
    var k = Math.min((opt && opt.maxUp) || 1, ((opt && opt.detLong) || 1280) / long);
    var nw = Math.max(32, Math.round(img.width * k / 32) * 32), nh = Math.max(32, Math.round(img.height * k / 32) * 32);
    var sx = img.width / nw, sy = img.height / nh;
    return this.run(this.det, detInput(img, nw, nh), [1, 3, nh, nw]).then(function (t) {
      return findBoxes(t.data, nw, nh, opt || {}).map(function (b) {
        // 縦横の倍率のちがいはごく小さいので平均で直す
        return { cx: b.cx * sx, cy: b.cy * sy, w: b.w * (sx + sy) / 2, h: b.h * (sx + sy) / 2, a: b.a, score: b.score };
      });
    });
  };

  Engine.prototype.upsideScore = function (img, b, rot) {
    var c = cropBox(img, b, rot, 48, 192, 192);
    return this.run(this.cls, c.data, [1, 3, 48, 192]).then(function (t) { return t.data[1]; }); // 逆さまらしさ
  };

  // 文字の向きを決める。長い箱が横向きか縦向きか → その中の長い箱を何本か cls にかけて上下を決める
  Engine.prototype.direction = function (img, boxes, opt) {
    var self = this, flat = 0, tall = 0;
    boxes.forEach(function (b) { if (b.w > b.h * 2) flat += b.w; else if (b.h > b.w * 2) tall += b.h; });
    var turn = tall > flat;
    var rot = turn ? 90 : 0;
    var long = boxes.filter(function (b) { return turn ? b.h > b.w * 3 : b.w > b.h * 3; })
      .sort(function (a, b) { return Math.max(b.w, b.h) - Math.max(a.w, a.h); }).slice(0, (opt && opt.clsBoxes) || 9);
    var up = 0, n = 0, p = Promise.resolve();
    long.forEach(function (b) {
      p = p.then(function () { return self.upsideScore(img, b, rot); }).then(function (s) { up += s; n++; });
    });
    return p.then(function () {
      var score = n ? up / n : 0;
      return { rot: score > 0.5 ? (rot + 180) % 360 : rot, sure: n ? Math.abs(score - 0.5) * 2 : 0, turn: turn };
    });
  };

  // 画像1枚を読む。opt：{ detLong, maxUp, rot（決め打ちの向き）, minAspect, stretch, maxBoxes, onProgress }
  // 戻り値：{ rot, items:[{ text, conf, u, v, uw, vh }], W, H, ms }  u・v は正しい向きにしたときの左右・上下の位置
  Engine.prototype.read = function (img, opt) {
    opt = opt || {};
    var self = this, t0 = Date.now(), tDet, dir;
    var boxes;
    return this.detect(img, opt).then(function (bs) {
      boxes = bs; tDet = Date.now() - t0;
      if (opt.rot != null) return { rot: opt.rot, sure: 1, turn: opt.rot === 90 || opt.rot === 270 };
      return self.direction(img, boxes, opt);
    }).then(function (d) {
      dir = d;
      var rot = d.rot, side = rot === 90 || rot === 270;
      var minA = opt.minAspect || 3;
      var use = boxes.filter(function (b) { return (side ? b.h / b.w : b.w / b.h) >= minA; });
      if (opt.maxBoxes && use.length > opt.maxBoxes) use = use.sort(function (a, b) { return Math.max(b.w, b.h) - Math.max(a.w, a.h); }).slice(0, opt.maxBoxes);
      // 正しい向きにしたときの座標
      var th = rot * Math.PI / 180, cs = Math.round(Math.cos(th)), sn = Math.round(Math.sin(th));
      var W = side ? img.height : img.width, H = side ? img.width : img.height;
      var items = [], p = Promise.resolve();
      // variants：切り出し方（横の伸ばし方 stretch・上下の余白 pad）。1つ目は全部の箱、2つ目からは番号らしい箱だけ
      var variants = opt.variants || [{ stretch: 1.3 }];
      var readBox = function (b, v) {
        var c = cropBox(img, b, rot, 48, 1600, 0, v.stretch, v.pad);
        return self.run(self.rec, c.data, [1, 3, 48, c.w]).then(function (t) { return decode(t.data, 0, t.dims[1], t.dims[2], self.dec); });
      };
      use.forEach(function (b, i) {
        p = p.then(function () { return readBox(b, variants[0]); }).then(function (r) {
          var dx = b.cx - img.width / 2, dy = b.cy - img.height / 2;
          if (r.digits >= (opt.minDigits || 1)) items.push({ text: r.text, alts: [], conf: r.min, mean: r.mean, digits: r.digits, u: W / 2 + dx * cs - dy * sn, v: H / 2 + dx * sn + dy * cs, uw: side ? b.h : b.w, vh: side ? b.w : b.h, a: b.a, box: b });
          if (opt.onProgress && i % 8 === 7) opt.onProgress(i + 1, use.length);
        });
      });
      p = p.then(function () {
        var q = Promise.resolve();
        items.filter(function (x) { return x.digits >= 8; }).forEach(function (x) {
          variants.slice(1).forEach(function (v, k) {
            q = q.then(function () {
              // 3つ目からは、ここまでの2回が同じ「検算の合う番号」にならなかったときだけ読む
              if (k >= 1) { var a = validNumber(x.text); if (a && a === validNumber(x.alts[0])) return null; }
              return readBox(x.box, v).then(function (r) { x.alts.push(r.text); });
            });
          });
        });
        return q;
      });
      return p.then(function () { return { rot: rot, sure: dir.sure, items: items, W: W, H: H, boxes: boxes.length, read: use.length, detMs: tDet, ms: Date.now() - t0 }; });
    });
  };

  // 読んだ箱を行にまとめる（傾きは箱の角度の真ん中の値で直す）。戻り値 [{ text, y（0〜1）, h, items }] 上から順
  function toLines(res) {
    var it = res.items.slice();
    if (!it.length) return [];
    var wide = it.filter(function (x) { return x.uw > x.vh * 4; });
    var angs = (wide.length ? wide : it).map(function (x) { return x.a; }).sort(function (a, b) { return a - b; });
    var ang = angs[Math.floor(angs.length / 2)], t = Math.tan(ang);
    res.angle = ang * 180 / Math.PI; // 行の傾き（度。右下がりが正）
    it.forEach(function (x) { x.vv = x.v - (x.u - res.W / 2) * t; });
    var hs = it.map(function (x) { return x.vh; }).sort(function (a, b) { return a - b; }), mh = hs[Math.floor(hs.length / 2)];
    it.sort(function (a, b) { return a.vv - b.vv; });
    var rows = [];
    it.forEach(function (x) {
      var r = rows[rows.length - 1];
      if (r && x.vv - r.v < mh * 0.5) { r.items.push(x); r.v = (r.v * (r.items.length - 1) + x.vv) / r.items.length; }
      else rows.push({ v: x.vv, items: [x] });
    });
    return rows.map(function (r) {
      r.items.sort(function (a, b) { return a.u - b.u; });
      var join = function (k) { return r.items.map(function (x) { return k < 0 ? x.text : (x.alts[k] != null ? x.alts[k] : ''); }).join('  '); };
      var na = Math.max.apply(null, r.items.map(function (x) { return x.alts.length; }));
      var alts = []; for (var k = 0; k < na; k++) alts.push(join(k));
      return { text: join(-1), alts: alts, y: r.v / res.H, h: mh / res.H, items: r.items };
    });
  }

  return { Engine: Engine, toLines: toLines, findBoxes: findBoxes, decode: decode, makeDecoder: makeDecoder, cropBox: cropBox };
});
