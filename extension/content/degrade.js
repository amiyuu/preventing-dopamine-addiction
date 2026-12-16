// 演出担当：視覚の劣化（彩度・ぼかし）、亡霊画像、反実仮想メッセージ、音量の減衰。
// すべて Shadow DOM のオーバーレイに描画し、ページ本体の DOM には触らない（音量のみ video を操作）。
(() => {
  const DOPA = globalThis.DOPA;
  const C = globalThis.DOPA_CONFIG;

  let host, root, layer, ghost, msg, slot;

  function ensure() {
    const parent = document.fullscreenElement || document.documentElement;
    if (host && host.isConnected && host.parentNode === parent) return;
    if (!host) {
      host = document.createElement("dopa-guard-root");
      host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
      // closed：見ているサイトのプログラムから、画面の文字を読んだりボタンを押したりできないようにする
      root = host.attachShadow({ mode: "closed" });
      // X・Instagram などは CSP で <style> の埋め込みを禁止しているので、
      // CSP の影響を受けない adoptedStyleSheets で CSS を読み込む（使えない環境だけ <style>）
      let styleTag = "";
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(DOPA.OVERLAY_CSS);
        root.adoptedStyleSheets = [sheet];
      } catch {
        styleTag = `<style>${DOPA.OVERLAY_CSS}</style>`;
      }
      root.innerHTML = `
        ${styleTag}
        <div class="layer"></div>
        <img class="ghost" alt="" src="${DOPA.asset("assets/overwatched-future.svg")}">
        <div class="msg"></div>
        <div class="slot"></div>`;
      layer = root.querySelector(".layer");
      ghost = root.querySelector(".ghost");
      msg = root.querySelector(".msg");
      slot = root.querySelector(".slot");
    }
    // 全画面表示中は全画面要素の中に入れないと見えない
    parent.appendChild(host);
  }
  document.addEventListener("fullscreenchange", () => host && ensure());

  // 劣化ポイント → 見た目・音のパラメータ（段階の間を線形補間）
  function params(sec) {
    const L = C.levels;
    if (sec <= L[0].afterSec) return { ...L[0], level: 0 };
    for (let i = 0; i < L.length - 1; i++) {
      const a = L[i];
      const b = L[i + 1];
      if (sec < b.afterSec) {
        const r = (sec - a.afterSec) / (b.afterSec - a.afterSec);
        const mix = (k) => a[k] + (b[k] - a[k]) * r;
        // 周波数は「足し算」ではなく「掛け算」で補間する（耳は比率で高さを感じるため）
        //   r = 0 のとき a.lowpass、r = 1 のとき b.lowpass になる式にする
        const lowpass = Math.pow(a.lowpass, 1 - r) * Math.pow(b.lowpass, r);
        return { saturate: mix("saturate"), blur: mix("blur"), ghost: mix("ghost"), volume: mix("volume"), lowpass, level: i };
      }
    }
    return { ...L[L.length - 1], level: L.length - 1 };
  }

  // ---- 音量 ----
  const baseVolume = new WeakMap();
  function applyVolume(factor) {
    for (const v of document.querySelectorAll("video")) {
      if (factor >= 0.999) {
        if (baseVolume.has(v)) {
          v.volume = baseVolume.get(v);
          baseVolume.delete(v);
        }
        continue;
      }
      if (!baseVolume.has(v)) baseVolume.set(v, v.volume);
      const target = baseVolume.get(v) * factor;
      if (Math.abs(v.volume - target) > 0.01) v.volume = target;
    }
  }

  // ---- 音のこもり（Web Audio API のローパスフィルタ） ----
  //   <video> ──▶ source ──▶ filter（高い音をカット）──▶ スピーカー
  let audioCtx = null;
  const filters = new WeakMap(); // video → BiquadFilterNode の配列（1本の video につなげるのは一生に1回だけ）

  function getAudioCtx() {
    if (!audioCtx) audioCtx = new AudioContext();
    // ブラウザは「ユーザーが操作する前」の音を止めるので、止まっていたら再開を頼む
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  // 別サーバーの動画（CORS 許可なし）を Web Audio に通すと、ブラウザが無音にしてしまう。
  // YouTube・Instagram・X は blob: の URL で再生しているので安全。それ以外はつながない（音量の減衰だけ）
  const canHook = (v) => v.currentSrc.startsWith("blob:");

  // video をフィルタにつなぐ。つないだフィルタの配列を返す。つなげなければ null
  function hook(v) {
    const ctx = getAudioCtx();
    // 止まったままの AudioContext につなぐと、音が消えてしまう
    if (ctx.state !== "running" || !canHook(v)) return null;
    try {
      const source = ctx.createMediaElementSource(v);
      // フィルタを muffleStages 個つなげる：source ─▶ f ─▶ f ─▶ f ─▶ スピーカー
      const chain = [];
      let last = source; // 今いちばん後ろにあるノード
      for (let i = 0; i < C.muffleStages; i++) {
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        last.connect(f);
        chain.push(f);
        last = f;
      }
      last.connect(ctx.destination);
      filters.set(v, chain);
      return chain;
    } catch (e) {
      // 他の拡張機能がすでにつないでいる場合など
      console.debug("[Dopa Guard] 音のフィルタをつなげませんでした", e);
      return null;
    }
  }

  // 止まっている AudioContext は、ユーザーがクリック・キー操作をした瞬間なら再開できる
  for (const type of ["pointerdown", "keydown"]) {
    window.addEventListener(
      type,
      () => {
        if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      },
      { capture: true, passive: true }
    );
  }

  function applyMuffle(hz) {
    const clean = hz >= 19999;
    for (const v of document.querySelectorAll("video")) {
      let chain = filters.get(v);
      if (!chain) {
        if (clean) continue; // 劣化していない間は、まだつながない（AudioContext も作らない）
        chain = hook(v);
        if (!chain) continue;
      }
      // いきなり値を変えると「ブツッ」と鳴るので、0.3秒かけてなめらかに近づける
      // つないだフィルタ全部を、同じ周波数にそろえる
      chain.forEach((f) => {
        f.frequency.setTargetAtTime(hz, audioCtx.currentTime, 0.3);
      });
    }
  }

  // ---- 描画 ----
  function render({ degradeSec, message, video }) {
    ensure();
    const p = params(degradeSec);
    const filter = p.saturate > 0.999 && p.blur < 0.01 ? "none" : `saturate(${p.saturate.toFixed(3)}) blur(${p.blur.toFixed(2)}px)`;
    layer.style.backdropFilter = filter;
    layer.style.webkitBackdropFilter = filter;

    // 亡霊画像は再生中の動画の上に重ねる
    if (video && p.ghost > 0.001) {
      const r = video.getBoundingClientRect();
      Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      ghost.style.opacity = p.ghost.toFixed(3);
    } else {
      ghost.style.opacity = "0";
    }

    if (message) {
      msg.textContent = message;
      msg.classList.add("show");
    } else {
      msg.classList.remove("show");
    }

    applyVolume(p.volume);
    applyMuffle(p.lowpass); // こもりをかける（つないだフィルタがあれば、元の音に戻すのではなく、つないだフィルタを変える）
    return p;
  }

  function clear() {
    if (layer) {
      layer.style.backdropFilter = "none";
      layer.style.webkitBackdropFilter = "none";
      ghost.style.opacity = "0";
      msg.classList.remove("show");
    }
    applyVolume(1);
    applyMuffle(20000); // こもりを外す（つないだフィルタは残したまま、元の音に戻す）
  }

  DOPA.overlay = {
    params,
    render,
    clear,
    slot: () => (ensure(), slot),
    // 劣化レイヤーより上に、自分の部品（解除ボタンなど）を置く。広告の slot とは別にしておく
    mount: (el) => {
      ensure();
      if (el.parentNode !== root) root.appendChild(el);
      return el;
    }
  };
})();
