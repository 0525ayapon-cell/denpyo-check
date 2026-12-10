/*
 * 伝票チェック：AI の文字認識（PaddleOCR）を画面とは別の所（Web Worker）で動かす。
 * 部品もモデルも、このサイトの vendor/paddle/ から読む。通信はそれだけで、画像は外へ出さない。
 */
importScripts('vendor/paddle/ort.wasm.min.js', 'paddle-ocr.js');
var engine = null;
function load() {
  if (engine) return engine;
  var base = new URL('vendor/paddle/', self.location.href).href;
  ort.env.wasm.numThreads = 1; // GitHub Pages では複数スレッドが使えない
  ort.env.wasm.wasmPaths = base;
  var opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  var keys = fetch(base + 'ppocr_keys_v1.txt').then(function (r) { if (!r.ok) throw new Error('keys'); return r.text(); });
  // モデルは1つずつ読み込む（スマホの記憶の使いすぎを避ける）
  var det, rec, cls;
  engine = ort.InferenceSession.create(base + 'ch_PP-OCRv4_det_infer.onnx', opt).then(function (s) {
    det = s; return ort.InferenceSession.create(base + 'ch_PP-OCRv4_rec_infer.onnx', opt);
  }).then(function (s) {
    rec = s; return ort.InferenceSession.create(base + 'ch_ppocr_mobile_v2.0_cls_infer.onnx', opt);
  }).then(function (s) {
    cls = s; return keys;
  }).then(function (k) { return new DenpyoPaddle.Engine({ ort: ort, det: det, rec: rec, cls: cls, keys: k }); });
  engine.catch(function () { engine = null; });
  return engine;
}
var chain = Promise.resolve(); // 1枚ずつ順に読む
self.onmessage = function (e) {
  var m = e.data;
  chain = chain.then(function () {
    return load().then(function (en) {
      if (m.type === 'load') return null;
      var opt = m.opt || {};
      opt.onProgress = function (done, total) { self.postMessage({ id: m.id, progress: done / total }); };
      return en.read({ data: new Uint8ClampedArray(m.buf), width: m.w, height: m.h }, opt).then(function (r) {
        var lines = DenpyoPaddle.toLines(r);
        return { rot: r.rot, angle: r.angle || 0, H: r.H, ms: r.ms, boxes: r.boxes, read: r.read, lines: lines.map(function (l) { return { text: l.text, alts: l.alts, y: l.y }; }) };
      });
    }).then(function (r) { self.postMessage({ id: m.id, result: r }); }, function (err) { self.postMessage({ id: m.id, error: String(err && err.message || err) }); });
  });
};
