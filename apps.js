// アプリを選ぶ画面（index.html）に出すアプリの一覧。
// アプリを足すときは、下の配列に { name, desc, url, icon } を1件足すだけ。
//   name：アプリ名　desc：一言の説明　url：同じフォルダのページ
//   icon：インラインの SVG（viewBox="0 0 96 96"。色は会社の赤 #D90000・黒 #222・白）
// 新しいページにも <head> で auth-config.js と auth.js を読み込むと、同じログインがかかります。
window.LPS_APPS = [
  {
    name: '伝票チェック',
    desc: '伝票の番号を読んで、一覧と照らし合わせる',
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
  }
];
