/*
 * 伝票チェック：カメラの1コマの下ごしらえを画面とは別の所（Web Worker）でする。
 * 赤消し・白黒・濃淡・回転・向きの手がかり・NW-7 の検出。通信はしない。
 */
importScripts('denpyo-core.js');
self.onmessage = function (e) {
  var m = e.data, t0 = Date.now();
  try {
    var r = self.DenpyoCore.prepFrame(new Uint8ClampedArray(m.buf), m.w, m.h, { rot: m.rot, red: m.red, color: m.color, bars: m.bars });
    self.postMessage({ id: m.id, pgm: r.pgm.buffer, w: r.w, h: r.h, dir: r.dir, bars: r.bars, ms: Date.now() - t0 }, [r.pgm.buffer]);
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err && err.message || err) });
  }
};
