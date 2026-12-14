// 検知担当：ページ種別・再生状態・ショート動画の切替（スワイプ）・動画タイトルの蓄積・操作の有無。
// タイトルはローカルに貯めるだけで、AI 判定は main.js がまとめて依頼する。
(() => {
  const DOPA = globalThis.DOPA;
  const C = globalThis.DOPA_CONFIG;
  const targets = C.targets.map((t) => ({ ...t, re: new RegExp(t.pattern) }));

  let disabled = new Set(); // popup で監視を外したサイトの id
  let lastUrl = location.href;
  let lastTitle = "";
  let lastInputAt = 0; // 最後にスクロール・クリック・キー操作をした時刻
  const switches = []; // ショート動画を切り替えた時刻
  const titles = []; // { t, kind, at }

  // 今のページが当てはまる「監視中の」対象。なければ null
  const target = (url = location.href) => targets.find((t) => !disabled.has(t.id) && t.re.test(url)) ?? null;
  const kind = (url = location.href) => target(url)?.kind ?? null;
  // 今のページが「popup で監視を外したサイト」か
  const disabledHere = (url = location.href) => targets.some((t) => disabled.has(t.id) && t.re.test(url));
  const setDisabled = (ids) => {
    disabled = new Set(Array.isArray(ids) ? ids : []);
  };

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

  // TikTok・X・Instagram は画像や文字だけの投稿も多いので、操作が続いている間も「見ている」とみなす
  for (const type of ["wheel", "scroll", "keydown", "pointerdown", "touchstart"]) {
    window.addEventListener(type, () => (lastInputAt = Date.now()), { capture: true, passive: true });
  }
  const recentlyActive = (sec) => Date.now() - lastInputAt < sec * 1000;

  // その種類のページを「今見ている」か
  function engaged(k) {
    if (!k) return false;
    if (k === "feed") return isPlaying() || recentlyActive(C.feedIdleSec);
    return isPlaying();
  }

  // 「(3) タイトル - YouTube」→「タイトル」
  const cleanTitle = () =>
    document.title.replace(/^\(\d+\)\s*/, "").replace(/\s*-\s*YouTube$/, "").trim();

  // 毎秒呼ばれる。どのサイトも SPA なので URL・タイトルの変化をポーリングで拾う
  function poll() {
    const url = location.href;
    let urlChanged = false;
    if (url !== lastUrl) {
      urlChanged = true;
      lastUrl = url;
      // Shorts と TikTok は「次の動画へ」で URL が変わるので、切替の速さ（スワイプ）として数える
      const k = kind(url);
      if (k === "shorts" || target(url)?.id === "tiktok") switches.push(Date.now());
    }

    // タイトルの判定は YouTube だけ（TikTok・X・Instagram は常に暇つぶし扱い）
    let newTitle = null;
    const k = kind(url);
    const t = cleanTitle();
    if ((k === "shorts" || k === "watch") && t && t !== "YouTube" && t !== lastTitle) {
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

  DOPA.detector = { target, kind, setDisabled, disabledHere, videos, activeVideo, isPlaying, engaged, poll, swipesPerMin, recentTitles };
})();
