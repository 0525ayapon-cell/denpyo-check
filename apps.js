// アプリを選ぶ画面（index.html）に出すアプリの一覧。
// アプリを足すときは、下の配列に { name, desc, url, icon } を1件足すだけ。
//   name：アプリ名　desc：一言の説明　url：同じフォルダのページ
//   icon：インラインの SVG（viewBox="0 0 96 96"。色は会社の赤 #D90000・黒 #222・白）
// 新しいページにも <head> で auth-config.js と auth.js を読み込むと、同じログインがかかります。
// 「開発中」の絵（工具と時計）
var SOON_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M14.500 3.500a5 5 0 0 0-5 6.600L3 16.600a2 2 0 0 0 2.900 2.900l6.500-6.500"/><path d="M14.500 3.500l-.5 3.500 2.500 2 3.200-1a5 5 0 0 1-1.200 2.300"/>' +
  '<circle cx="17" cy="17" r="5"/><path d="M17 14.500V17l1.800 1.200"/></svg>';

window.LPS_APPS = [
  {
    name: '宅配伝票チェック',
    desc: '伝票番号を読み取って一覧と照合する',
    sub: '（カメラ・写真・動画）',
    url: 'denpyo.html',
    icon:
      '<svg viewBox="0 0 96 96" aria-hidden="true" focusable="false">' +
      // 伝票（右上の角が折れた紙）
      '<path d="M14 6h45l17 17v63H14z" fill="#fff" stroke="#222" stroke-width="4" stroke-linejoin="miter"/>' +
      '<path d="M59 6v17h17" fill="none" stroke="#222" stroke-width="4"/>' +
      // 見出しの赤い帯
      '<path d="M23 18h27v9H23z" fill="#D90000"/>' +
      // 番号の行（4桁ずつ3つ）
      '<path d="M23 37h12v7H23zM39 37h12v7H39zM55 37h12v7H55z" fill="#222"/>' +
      '<path d="M23 53h44v4H23zM23 65h24v4H23z" fill="#999"/>' +
      // チェック印
      '<circle cx="66" cy="69" r="23" fill="#D90000" stroke="#fff" stroke-width="4"/>' +
      '<path d="M54 69l9 9 16-17" fill="none" stroke="#fff" stroke-width="8"/>' +
      '</svg>'
  },
  {
    name: '意見箱',
    desc: '困りごとや改善提案、写真を送る',
    url: 'iken.html',
    icon:
      '<svg viewBox="0 0 96 96" aria-hidden="true" focusable="false">' +
      // 投函する紙（吹き出しの形）
      '<path d="M20 6h56v38H50L38 56V44H20z" fill="#D90000"/>' +
      '<path d="M30 17h36v6H30zM30 29h24v6H30z" fill="#fff"/>' +
      // 箱（上に差し込み口）
      '<path d="M8 58h80v32H8z" fill="#fff" stroke="#222" stroke-width="4"/>' +
      '<path d="M24 62h48v6H24z" fill="#222"/>' +
      '<path d="M34 77h28v5H34z" fill="#D90000"/>' +
      '</svg>'
  },
  // まだ無いアプリの場所（増やせることが分かるように置いている）
  { name: '開発中', soon: true, icon: SOON_ICON },
  { name: '開発中', soon: true, icon: SOON_ICON }
];
