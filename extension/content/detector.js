// 検知担当：ページ種別・再生状態・Shorts の切替（スワイプ）・動画タイトルの蓄積。
// タイトルはローカルに貯めるだけで、AI 判定は main.js がまとめて依頼する。
(() => {
  const DOPA = globalThis.DOPA;
  const targets = globalThis.DOPA_CONFIG.targets.map((t) => ({ ...t, re: new RegExp(t.pattern) }));

  let lastUrl = location.href;
  let lastTitle = "";
  const switches = []; // Shorts を切り替えた時刻
  const titles = []; // { t, kind, at }

  const kind = (url = location.href) => targets.find((t) => t.re.test(url))?.kind ?? null;

  const videos = () => Array.from(document.querySelectorAll("video"));
  const area = (v) => {
    const r = v.getBoundingClientRect();
    return r.width * r.height;
  };

  function activeVideo() {
    const visible = videos().filter((v) => area(v) > 0);
    return visible.find((v) => !v.paused) || visible.sort((a, b) => area(b) - area(a))[0] || null;
  }

  const isPlaying = () => videos().some((v) => !v.paused && !v.ended && v.readyState > 2);

  // 「(3) タイトル - YouTube」→「タイトル」
  const cleanTitle = () =>
    document.title.replace(/^\(\d+\)\s*/, "").replace(/\s*-\s*YouTube$/, "").trim();

  // 毎秒呼ばれる。YouTube は SPA なので URL・タイトルの変化をポーリングで拾う
  function poll() {
    const url = location.href;
    let urlChanged = false;
    if (url !== lastUrl) {
      urlChanged = true;
      lastUrl = url;
      if (kind(url) === "shorts") switches.push(Date.now());
    }

    let newTitle = null;
    const k = kind(url);
    const t = cleanTitle();
    if (k && t && t !== "YouTube" && t !== lastTitle) {
      lastTitle = t;
      newTitle = t;
      titles.push({ t, kind: k, at: Date.now() });
      if (titles.length > 30) titles.shift();
    }
    return { urlChanged, newTitle };
  }

  function swipesPerMin(windowSec) {
    const cut = Date.now() - windowSec * 1000;
    while (switches.length && switches[0] < cut) switches.shift();
    return (switches.length * 60) / windowSec;
  }

  const recentTitles = (k, n = 8) => titles.filter((x) => x.kind === k).slice(-n).map((x) => x.t);

  DOPA.detector = { kind, videos, activeVideo, isPlaying, poll, swipesPerMin, recentTitles };
})();
