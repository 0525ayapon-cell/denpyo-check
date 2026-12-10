# vendor/ の部品（伝票チェックと同じ場所に置いて使う）

取得元はすべて npm（版を固定してダウンロード。インストール時の自動実行は止めて取得）。アプリはこの部品を `vendor/` から読み、外のサイトにはつなぎません。
各パッケージの LICENSE は `vendor/licenses/` にあります。ハッシュは SHA-384（base64。HTML の `integrity` と同じ形）。

## @zxing/library 0.23.0
- 用途：バーコードの読み取り
- 取得元：npm（@zxing/library）
- ライセンス：Apache-2.0（`licenses/zxing-library.LICENSE`）
- ファイル：1 個
  - `zxing/index.min.js`  354 KB  sha384-0ASr5PEWAMtTnWsn0PzKmioHVDA4+QqFiJr94io/0DCrGP6E1gRAmbO6O8y5WZW9

## tesseract.js 7.0.0
- 用途：文字認識（本体と worker）。同梱物のライセンス表記（buffer: MIT、ieee754: BSD-3-Clause、regenerator-runtime: MIT、zlib.js: MIT）は各ファイルの先頭コメントによる
- 取得元：npm（tesseract.js）
- ライセンス：Apache-2.0（`licenses/tesseract.js.LICENSE.md`）
- ファイル：2 個
  - `tesseract/tesseract.min.js`  61 KB  sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM
  - `tesseract/worker.min.js`  109 KB  sha384-iUyp1FxLBc4DYaSwxT1/G6elMdSh3vvQffNSmMiySoXDpk2XfS9ZcM4RjPSiqiw3

## tesseract.js-core 7.0.0
- 用途：文字認識の中身（WebAssembly。LSTM 版の3系統：relaxedsimd / simd / 通常）
- 取得元：npm（tesseract.js-core）
- ライセンス：Apache-2.0（`licenses/tesseract.js-core.LICENSE`）
- ファイル：3 個
  - `tesseract-core/tesseract-core-lstm.wasm.js`  3805 KB  sha384-ljppwjVnA7rpAU/v9enQiR6pXDStaEAYw9I+7ddiEynJcmDNnjHCmcvizBeO3cSA
  - `tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js`  3814 KB  sha384-/8lT8Rpy0sk4iWEyUA0rKewXOiWu/nV0JjVCd2vMw2nlpqBsk1/6GttRwex7g/S8
  - `tesseract-core/tesseract-core-simd-lstm.wasm.js`  3808 KB  sha384-1PHRxr8cs/w6IDh6HZYHEHS+Li9cfjahWYKnioD1xvjs7wZD20qpwhD2+ZvhDmHU

## @tesseract.js-data/eng 1.0.0（4.0.0_best_int）
- 用途：英数字の言語データ
- 取得元：npm（@tesseract.js-data/eng）
- ライセンス：パッケージの宣言は MIT（元の tessdata_best は Apache-2.0 と公表されている。パッケージに LICENSE ファイルは無い）
- ファイル：1 個
  - `tessdata/eng.traineddata.gz`  2884 KB  sha384-JI+fraGAoc5GBGIliuqzHRnP1nJyrukg5ggNSBv/TO+YOVj+6Te6XXQOx7ia10xq

## pdfjs-dist 4.10.38
- 用途：PDF を読む（pdf.js。cmaps と standard_fonts を含む）
- 取得元：npm（pdfjs-dist）
- ライセンス：Apache-2.0（`licenses/pdfjs-dist.LICENSE`）
- ファイル：187 個（下に先頭の3個のハッシュ。全体は `vendor/HASHES.txt`）
  - `pdfjs/build/pdf.min.mjs`  344 KB  sha384-+0ti2moQlmLN7WZHE2RHIf5lV8hHxhxEalN0il3YZceG26fUPyOkR0hp9daxk1i7
  - `pdfjs/build/pdf.worker.min.mjs`  1344 KB  sha384-ToeVvShCxKc6CEvhHeMt0Q8A06pSPDbAlngO9nokrDmh914gk/pYd0N7D0a4Lz2o
  - `pdfjs/cmaps/78-EUC-H.bcmap`  2 KB  sha384-8B6vD8ASBkrE04TBihkzPoSYkGcFVNMpC4RoZ1qavGI0IFXU+XcWakJ0N1XWQLWv

## xlsx（SheetJS） 0.20.3
- 用途：Excel の読み書き
- 取得元：npm（xlsx）
- ライセンス：Apache-2.0（`licenses/xlsx.LICENSE`）
- ファイル：1 個
  - `xlsx/xlsx.full.min.js`  930 KB  sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT

## onnxruntime-web 1.31.1
- 用途：AI の文字認識（PaddleOCR のモデル）をブラウザの中で動かす（WebAssembly・1スレッド）
- 取得元：npm（onnxruntime-web。Microsoft 公式）
- ライセンス：MIT（`licenses/onnxruntime-web.LICENSE`）
- ファイル：3 個
  - `paddle/ort.wasm.min.js`  53 KB  sha384-tNxIwEqSlcdvKtUte98AsccPbDKM958LBXB/+3BLS42TTihXHKTWgdqPqXI/lot8
  - `paddle/ort-wasm-simd-threaded.mjs`  24 KB  sha384-L9olMNCg9w3FaNhr+m7EAeeiUpM5zy2Nlh6APnoogtFXjsL4ZZZRXlYhSVJc1r3j
  - `paddle/ort-wasm-simd-threaded.wasm`  14501 KB  sha384-bQJgW/bZhNOlc9KU45Zu0dyd0EFfNpkOZjfHyH/90dkZQSBBGkFTsAJaabSyYA4Z

## PaddleOCR PP-OCRv4 のモデル（@gutenye/ocr-models 1.4.2）
- 用途：文字の場所を探す（det）・数字を読む（rec）・上下の向きを調べる（cls）と、文字の一覧
- 取得元：npm（@gutenye/ocr-models。第三者が PaddleOCR のモデルを ONNX 形式にしたもの）
- ライセンス：パッケージの宣言は MIT（`licenses/gutenye-ocr-models.LICENSE`）。元の PaddleOCR は Apache-2.0（`licenses/PaddleOCR.LICENSE`）
- ファイル：4 個
  - `paddle/ch_PP-OCRv4_det_infer.onnx`  4634 KB  sha384-OhRErVT6e+3CNz1BTZeAeIrChF1wlE9tuElao0v5TeKMLLM1gRs7L9jwrdBucpv3
  - `paddle/ch_PP-OCRv4_rec_infer.onnx`  10569 KB  sha384-neSGC7sm4wq+Fvl0WDI86X0A3cqvxOyH4zQXAuGgRyt11E9uyPeBz44lB1hIS2jp
  - `paddle/ch_ppocr_mobile_v2.0_cls_infer.onnx`  565 KB  sha384-n4p7rIJnestFdhuVgsXCzbn2YwikuKOfAZoLWiDxR4xfXd/nI0dCpFy4lpffmZu7
  - `paddle/ppocr_keys_v1.txt`  26 KB  sha384-lHCaPp5mlntBakdrBLCMJ1neU91ArUiSjdMusL5eaFqf3US39VOeJajWD05oKNxg
