// 検知担当：ページ種別・再生状態・ショート動画の切替（スワイプ）・動画タイトルの蓄積・操作の有無。
// タイトルはローカルに貯めるだけで、判定は main.js が service worker にまとめて依頼する（外部には送らない）。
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

  // ---- 通常動画の判定材料 ----
  // 【YouTube の利用規約を守るための約束】
  // 本人が開いたページに既にある情報を読むだけにする。fetch などの通信・別の動画を開く・
  // クリックやスクロールの代行・概要欄の自動展開はしない。
  let cardVideoId = null; // ゲーム枠を見つけた動画の id

  // ページに埋め込まれた検索エンジン向けの構造化データ（JSON-LD の VideoObject）。
  // 画面遷移の直後は前の動画のものが残っているので、今の動画の id を含むものだけ使う
  function videoObject(id) {
    for (const el of document.querySelectorAll('script[type="application/ld+json"]')) {
      if (!el.textContent.includes(id)) continue;
      try {
        const d = JSON.parse(el.textContent);
        const ids = [d.embedUrl, d["@id"], d.url, d.thumbnailUrl].flat().join(" ");
        if (d["@type"] === "VideoObject" && ids.includes(id)) return d;
      } catch {
        // 読めないデータは使わない
      }
    }
    return null;
  }

  // 概要欄の「ゲーム」枠。本人が概要欄を開いて見えているときだけ分かる
  const gameCardVisible = () =>
    Array.from(document.querySelectorAll("yt-video-attributes-section-view-model")).some(
      (el) => el.getClientRects().length > 0 && /^(ゲーム|Gaming)$/.test((el.innerText || "").trim().split("\n")[0].trim())
    );

  // ready: 今の動画のカテゴリまで読めたか（false ならタイトルだけで判定することになる）
  function watchMeta() {
    const id = new URL(location.href).searchParams.get("v");
    if (!id) return null;
    const d = videoObject(id);
    if (d && gameCardVisible()) cardVideoId = id;
    const title = String(d?.name || cleanTitle());
    if (!title || title === "YouTube") return null;
    return {
      videoId: id,
      title,
      description: String(d?.description || ""),
      category: typeof d?.genre === "string" ? d.genre : null,
      hasGameCard: cardVideoId === id,
      ready: !!d?.genre
    };
  }

  function swipesPerMin(windowSec) {
    const cut = Date.now() - windowSec * 1000;
    while (switches.length && switches[0] < cut) switches.shift();
    return (switches.length * 60) / windowSec;
  }

  const recentTitles = (k, n = 8) => titles.filter((x) => x.kind === k).slice(-n).map((x) => x.t);

  DOPA.detector = { target, kind, setDisabled, disabledHere, videos, activeVideo, isPlaying, engaged, poll, swipesPerMin, recentTitles, watchMeta };
})();
