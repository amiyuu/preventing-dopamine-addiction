// 演出担当：ネットに蔓延る広告のパロディで「未来の自分」からのメッセージを出す。
//
// 「誰が語るか（persona）」×「どんな広告の形か（format）」を毎回ランダムに組み合わせ、慣れ（馴化）を防ぐ。
//   persona : future（理想の未来）/ past（過去の自分）/ over（見すぎた未来）
//   heavy   : 限界ラインで出る。動画を止め、閉じるまで操作をブロック
//     interstitial … 全画面ポップアップ（over のときは×が逃げる）
//     preroll      … 動画広告風。5秒たつまでスキップできない
//     shuffle      … 「行く／見続ける」ボタンの位置が毎回変わる
//     cookie       … Cookie 同意バナー風（あなたの「時間」を使用します）
//     lottery      … 当選おめでとう風
//     receipt      … 時間の明細書（レシート風。今日と累計の視聴をお金に換算）
//   light   : 劣化の途中で出る。動画は止めず、放っておくと消える
//     banner … 画面下からせり上がるバナー（×が極小）
//     toast  … プッシュ通知風
//     chat   … 右下のチャットウィジェット風（入力中…→メッセージ）
//
// どの形式でも、本人が「見続ける」を選べる逃げ道を必ず残す（強制ロックはしない）。
// 点滅・揺れは使わず、ゆっくりしたスライド・フェードのみ。
(() => {
  const DOPA = globalThis.DOPA;
  const C = globalThis.DOPA_CONFIG;
  const { esc, asset } = DOPA;

  const HEAVY = Object.keys(C.adFormats).filter((k) => C.adFormats[k].heavy);
  const LIGHT = Object.keys(C.adFormats).filter((k) => !C.adFormats[k].heavy);
  const PERSONAS = ["future", "past", "over"];
  // 未来の絵は5段階（assets/stage-1.jpg 〜 stage-5.jpg）。1 がいちばんいい未来、3 がふつう、5 がいちばん悪い未来
  // 3 から始まり、今日「学習へ行く」を選ぶほど 2→1 へ上がり、見すぎるほど（色あせが進むほど）4→5 へ落ちる
  const START_STAGE = 3;
  const stageSrc = (n) => `assets/stage-${n}.jpg`;
  function stageOf(level, invested) {
    // 落ちる分：色あせの段階 0・1 → 0、2 → 1、3 → 2
    const down = Math.max(0, level - 1);
    // 上がる分：今日「学習へ行く」を選んだ回数。2回で頭打ち
    const up = Math.min(2, invested || 0);
    return Math.max(1, Math.min(5, START_STAGE + down - up));
  }
  // 語り手の言葉と絵を食い違わせない。
  // 「理想の未来は、こんな姿ですか？」（future・past）は 3 より悪い絵を見せず、
  // 「このまま見続けた、1年後のあなた」（over）は 3 より良い絵を見せない
  const forPersona = (persona, stage) => (persona === "over" ? Math.max(stage, 3) : Math.min(stage, 3));
  const SPEAKER = { future: "未来のあなた", past: "過去のあなた", over: "1年後のあなた" };

  const rand = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const pickNot = (arr, avoid) => rand(arr.filter((x) => x !== avoid).length ? arr.filter((x) => x !== avoid) : arr);
  const shuffled = (arr) => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const h = (html) => {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };
  // ctx.stage は show() が決めた段階（1〜5）
  const img = (ctx, extra = "") => `<img class="${ctx.persona === "past" ? "sepia" : ""} ${extra}" src="${asset(stageSrc(ctx.stage))}" alt="">`;

  let current = null; // { heavy, finish }
  const last = { heavy: null, light: null, persona: null };

  // heavy 表示中は YouTube のショートカット（↑↓・スペース・j/k で次の動画へ）を止める
  window.addEventListener(
    "keydown",
    (e) => {
      if (current?.heavy && ["ArrowUp", "ArrowDown", "PageUp", "PageDown", " ", "j", "k"].includes(e.key)) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
    true
  );

  // ---- 部品 ----
  // mode: countdown（3秒後に押せる）/ flee（カウントダウン＋3回逃げる）/ tiny（極小の×）
  function closeButton(mode, api) {
    const b = h(`<button class="ad-close${mode === "tiny" ? " tiny" : ""}" type="button" aria-label="閉じて見続ける">×</button>`);
    b.addEventListener("click", () => !b.disabled && api.dismiss());
    if (mode === "tiny") return b;
    let n = 3;
    b.disabled = true;
    b.textContent = String(n);
    const t = api.interval(() => {
      n -= 1;
      if (n > 0) return (b.textContent = String(n));
      b.textContent = "×";
      b.disabled = false;
      clearInterval(t);
    }, 1000);
    if (mode === "flee") {
      const spots = [
        { top: "auto", right: "auto", bottom: "8px", left: "8px" },
        { top: "8px", right: "auto", bottom: "auto", left: "8px" },
        { top: "auto", right: "8px", bottom: "8px", left: "auto" }
      ];
      let flees = 0;
      b.addEventListener("pointerenter", () => {
        if (b.disabled || flees >= spots.length) return;
        Object.assign(b.style, spots[flees++]);
      });
    }
    return b;
  }

  function blocker(el) {
    const stop = (e) => {
      e.stopPropagation();
      e.preventDefault();
    };
    el.addEventListener("wheel", stop, { passive: false });
    el.addEventListener("touchmove", stop, { passive: false });
    return el;
  }

  const ctaLabel = (ctx) => (Math.random() < 0.5 ? "動画を閉じて、この未来へ行く" : `「${ctx.step.text}」へ行く（${ctx.step.minutes}分）`);

  // 明細書の数字の書き方：1時間以上は「13時間19分」、それより短ければ「12分36秒」
  const pad2 = (n) => String(n).padStart(2, "0");
  const fmtTime = (sec) =>
    sec >= 3600 ? `${Math.floor(sec / 3600).toLocaleString()}時間${pad2(Math.floor((sec % 3600) / 60))}分` : `${Math.floor(sec / 60)}分${pad2(sec % 60)}秒`;
  const fmtYen = (yen) => `¥${yen.toLocaleString()}`;

  // ---- フォーマット ----
  const FORMATS = {
    // 全画面ポップアップ
    interstitial(ctx, api) {
      const el = blocker(
        h(`<div class="ad-backdrop"><div class="ad" role="dialog" aria-modal="true" aria-label="${esc(SPEAKER[ctx.persona])}からのお知らせ">
          <div class="ad-media">${img(ctx)}</div>
          <div class="ad-body">
            <span class="ad-badge">スポンサー · ${esc(SPEAKER[ctx.persona])}</span>
            <h2>${esc(ctx.p.title)}</h2>
            <p>${esc(ctx.p.body)}</p>
            ${ctx.wasteText ? `<p class="ad-waste">${esc(ctx.wasteText)}</p>` : ""}
            <button class="ad-cta" type="button">${esc(ctaLabel(ctx))}</button>
            <button class="ad-more" type="button">詳細はこちら</button>
          </div></div></div>`)
      );
      el.querySelector(".ad").appendChild(closeButton(ctx.persona === "over" ? "flee" : "countdown", api));
      el.querySelector(".ad-cta").addEventListener("click", api.go);
      el.querySelector(".ad-more").addEventListener("click", api.go);
      return el;
    },

    // 動画広告風：動画の上に重なり、5秒たつまでスキップできない
    preroll(ctx, api) {
      const r = ctx.videoRect;
      const box = r && r.width > 200 ? r : { left: (innerWidth - 640) / 2, top: (innerHeight - 360) / 2, width: 640, height: 360 };
      const el = blocker(
        h(`<div class="ad-blocker"><div class="preroll">
          ${img(ctx, "preroll-bg")}
          <div class="preroll-shade"></div>
          <div class="preroll-label">広告 · <span class="sec">0:05</span> ／ ${esc(SPEAKER[ctx.persona])}</div>
          <div class="preroll-copy"><h2>${esc(ctx.p.title)}</h2><p>${esc(ctx.p.body)}</p></div>
          <button class="preroll-cta" type="button">${esc(ctaLabel(ctx))}</button>
          <button class="preroll-skip" type="button" disabled>5 秒後にスキップできます</button>
          <div class="preroll-bar"><i></i></div>
        </div></div>`)
      );
      // 位置は style 属性ではなく JS で指定する（CSP で style 属性を禁止しているサイトがあるため）
      Object.assign(el.querySelector(".preroll").style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      const skip = el.querySelector(".preroll-skip");
      const sec = el.querySelector(".sec");
      let n = 5;
      const t = api.interval(() => {
        n -= 1;
        sec.textContent = `0:0${Math.max(0, n)}`;
        if (n > 0) return (skip.textContent = `${n} 秒後にスキップできます`);
        skip.textContent = "スキップして見続ける ▷";
        skip.disabled = false;
        clearInterval(t);
      }, 1000);
      requestAnimationFrame(() => (el.querySelector(".preroll-bar i").style.width = "100%"));
      skip.addEventListener("click", () => !skip.disabled && api.dismiss());
      el.querySelector(".preroll-cta").addEventListener("click", api.go);
      return el;
    },

    // ボタン位置シャッフル：「行く」と「見続ける」が毎回ちがう角に置かれる。見続けるは2秒後に出現
    shuffle(ctx, api) {
      const el = blocker(
        h(`<div class="ad-backdrop"><div class="ad shuffle" role="dialog" aria-modal="true">
          <div class="shuffle-head">${img(ctx, "shuffle-thumb")}<div>
            <span class="ad-badge">PR · ${esc(SPEAKER[ctx.persona])}</span>
            <h2>${esc(ctx.p.title)}</h2></div></div>
          <p>${esc(ctx.p.body)}</p>
          ${ctx.wasteText ? `<p class="ad-waste">${esc(ctx.wasteText)}</p>` : ""}
          <div class="shuffle-grid"></div>
        </div></div>`)
      );
      const grid = el.querySelector(".shuffle-grid");
      const cells = shuffled([0, 1, 2, 3]);
      const go = h(`<button class="ad-cta" type="button">${esc(ctaLabel(ctx))}</button>`);
      const stay = h(`<button class="shuffle-stay" type="button">${esc(ctx.dismissLabel)}</button>`);
      for (let i = 0; i < 4; i++) grid.appendChild(h(`<div class="cell"></div>`));
      grid.children[cells[0]].appendChild(go);
      grid.children[cells[1]].appendChild(stay);
      stay.style.visibility = "hidden";
      api.timeout(() => (stay.style.visibility = "visible"), 2000);
      go.addEventListener("click", api.go);
      stay.addEventListener("click", api.dismiss);
      return el;
    },

    // Cookie 同意バナー風
    cookie(ctx, api) {
      const goal = ctx.goal || "やりたいこと";
      const el = blocker(
        h(`<div class="ad-blocker dim"><div class="cookie" role="dialog" aria-modal="true">
          <div class="cookie-main">
            <h2>🍪 このページは、あなたの「時間」を使用します</h2>
            <p>当サイトは、あなたの集中力・睡眠時間・「${esc(goal)}」の進捗を収集し、おすすめ動画の精度向上に利用しています。
              ${esc(SPEAKER[ctx.persona])}より：${esc(ctx.p.title)}</p>
            <div class="cookie-settings" hidden>
              <label><input type="checkbox" checked disabled> 理想の未来の自分（必須）</label>
              <label><input type="checkbox" checked disabled> 「${esc(goal)}」（必須）</label>
              <label><input type="checkbox" class="inertia"> 惰性スクロール（任意）</label>
            </div>
          </div>
          <div class="cookie-actions">
            <button class="ad-cta" type="button">未来を受け入れる</button>
            <button class="cookie-manage" type="button">設定を管理</button>
            <button class="cookie-reject" type="button" hidden>${esc(ctx.dismissLabel)}</button>
          </div>
        </div></div>`)
      );
      const settings = el.querySelector(".cookie-settings");
      const reject = el.querySelector(".cookie-reject");
      api.timeout(() => (reject.hidden = false), 3000);
      el.querySelector(".cookie-manage").addEventListener("click", () => (settings.hidden = !settings.hidden));
      el.querySelector(".inertia").addEventListener("change", (e) => e.target.checked && api.dismiss());
      el.querySelector(".ad-cta").addEventListener("click", api.go);
      reject.addEventListener("click", api.dismiss);
      return el;
    },

    // 当選おめでとう風
    lottery(ctx, api) {
      const n = Math.floor(100000 + Math.random() * 900000).toLocaleString();
      const el = blocker(
        h(`<div class="ad-backdrop"><div class="ad lottery" role="dialog" aria-modal="true">
          <div class="lottery-ribbon">🎉 おめでとうございます！ 🎉</div>
          <p class="lottery-sub">あなたは本日 ${n} 人目の訪問者です</p>
          <h2>${esc(ctx.wasteText || "あなたは今日、たくさんの時間を手に入れ…ませんでした。")}</h2>
          <p>代わりに、${esc(SPEAKER[ctx.persona])}から特別なプレゼントが届いています：</p>
          <div class="lottery-prize">🎁 ${esc(ctx.step.text)}（${ctx.step.minutes}分）</div>
          <button class="ad-cta" type="button">今すぐ受け取る</button>
          <p class="lottery-limit">受取期限：今だけ ／ 先着：あなた1名</p>
        </div></div>`)
      );
      el.querySelector(".ad").appendChild(closeButton("countdown", api));
      el.querySelector(".ad-cta").addEventListener("click", api.go);
      return el;
    },

    // 時間の明細書（レシート風）：今日と累計の視聴を、時給でお金に換算して並べる。見続けるは2秒後に出現
    receipt(ctx, api) {
      const r = ctx.receipt;
      const row = (label, value, cls = "") => `<div class="receipt-row ${cls}"><span>${esc(label)}</span><span>${esc(value)}</span></div>`;
      const lines = r.lines
        .map((l) => row(l.count ? `${l.label} ${l.count}本 × 平均${Math.round(l.sec / l.count)}秒` : l.label, fmtTime(l.sec)))
        .join("");
      // 記録の初日は累計＝今日なので、同じ数字を2回並べない
      const total =
        r.days > 1
          ? `<hr>${row(`前回までの累計${r.demo ? "（見本）" : ""}`, fmtTime(r.pastSec))}${row("今回のご利用", fmtTime(r.todaySec))}${row(`累計（記録${r.days}日間）`, fmtTime(r.totalSec), "strong")}`
          : "";
      const year = r.yearSec == null ? "" : `<hr>${row("このペースで1年", `約${Math.round(r.yearSec / 3600).toLocaleString()}時間`)}${row("", `約${fmtYen(r.yearYen)}`)}`;
      const el = blocker(
        h(`<div class="ad-backdrop"><div class="receipt" role="dialog" aria-modal="true" aria-label="時間の明細書">
          <div class="receipt-paper">
            <h2>時間の明細書</h2>
            <p>${new Date().toLocaleDateString("ja-JP")}　${esc(SPEAKER[ctx.persona])} 発行</p>
            <hr>
            ${lines}
            ${row("本日合計", fmtTime(r.todaySec), "strong")}
            ${row(`時給${r.wage.toLocaleString()}円で換算`, fmtYen(r.todayYen))}
            ${total}
            ${row("お支払い済みの時間", fmtYen(r.totalYen), "total")}
            ${year}
            <hr>
            <p>今ここでやめれば、本日の分はこの金額で止まります。</p>
          </div>
          <div class="receipt-actions">
            <button class="ad-cta" type="button">お会計する → ${esc(ctx.step.text)}（${ctx.step.minutes}分）</button>
            <button class="receipt-stay" type="button">ツケで見続ける</button>
          </div>
        </div></div>`)
      );
      // 画面が低くて明細が入りきらないときは、紙の中だけスクロールできるようにする
      const paper = el.querySelector(".receipt-paper");
      for (const type of ["wheel", "touchmove"]) {
        paper.addEventListener(type, (e) => paper.scrollHeight > paper.clientHeight && e.stopPropagation(), { passive: true });
      }
      const stay = el.querySelector(".receipt-stay");
      stay.style.visibility = "hidden";
      api.timeout(() => (stay.style.visibility = "visible"), 2000);
      stay.addEventListener("click", api.dismiss);
      el.querySelector(".ad-cta").addEventListener("click", api.go);
      return el;
    },

    // 画面下からせり上がるバナー（×が極小）
    banner(ctx, api) {
      const el = h(`<div class="banner" role="complementary">
        ${img(ctx, "banner-thumb")}
        <div class="banner-text"><span class="ad-badge">広告</span><strong>${esc(ctx.nudge)}</strong><small>${esc(SPEAKER[ctx.persona])} · ${esc(ctx.goal || "")}</small></div>
        <button class="banner-cta" type="button">行く</button>
      </div>`);
      el.appendChild(closeButton("tiny", api));
      el.querySelector(".banner-cta").addEventListener("click", api.go);
      return el;
    },

    // プッシュ通知風
    toast(ctx, api) {
      const el = h(`<div class="toast" role="status">
        <div class="toast-head"><span class="toast-icon">🔔</span><b>${esc(SPEAKER[ctx.persona])}</b><span>· たった今</span></div>
        <p>${esc(ctx.nudge)}</p>
        <div class="toast-actions"><button class="toast-open" type="button">開く</button><button class="toast-later" type="button">あとで</button></div>
      </div>`);
      el.querySelector(".toast-open").addEventListener("click", api.go);
      el.querySelector(".toast-later").addEventListener("click", api.dismiss);
      return el;
    },

    // チャットウィジェット風
    chat(ctx, api) {
      const el = h(`<div class="chat" role="status">
        <div class="chat-head">${img(ctx, "chat-avatar")}<div><b>${esc(SPEAKER[ctx.persona])}</b><small>オンライン</small></div></div>
        <div class="chat-log"><div class="bubble typing"><i></i><i></i><i></i></div></div>
        <div class="chat-replies" hidden>
          <button class="chat-go" type="button">やる：${esc(ctx.step.text)}</button>
          <button class="chat-later" type="button">あとで</button>
        </div>
      </div>`);
      el.appendChild(closeButton("tiny", api));
      api.timeout(() => {
        const log = el.querySelector(".chat-log");
        log.innerHTML = `<div class="bubble">${esc(ctx.nudge)}</div><div class="bubble">${esc(ctx.p.title)}</div>`;
        el.querySelector(".chat-replies").hidden = false;
      }, 1600);
      el.querySelector(".chat-go").addEventListener("click", api.go);
      el.querySelector(".chat-later").addEventListener("click", api.dismiss);
      return el;
    }
  };

  // ---- 表示 ----
  // ctx: { goal, copy, wasteText, receipt, videoRect }
  // 戻り値: { format, persona } / 表示できなければ null
  // ctx: { goal, copy, wasteText, videoRect, level, invested }
  // 戻り値: { format, persona, stage } / 表示できなければ null
  // format を指定するとそのフォーマットで出す（デモ・テスト用）
  function show({ heavy, format: forced, ctx, onGo, onDismiss, onIgnore }) {
    if (forced && FORMATS[forced]) heavy = C.adFormats[forced].heavy;
    if (current) {
      if (!heavy || current.heavy) return null;
      current.finish(); // 軽い広告が出ていれば片付けてから重い広告
    }
    const format = forced && FORMATS[forced] ? forced : pickNot(heavy ? HEAVY : LIGHT, heavy ? last.heavy : last.light);
    const persona = pickNot(PERSONAS, last.persona);
    const stage = forPersona(persona, stageOf(ctx.level, ctx.invested));
    last[heavy ? "heavy" : "light"] = format;
    last.persona = persona;

    const copy = ctx.copy;
    const full = {
      ...ctx,
      persona,
      stage,
      p: copy.personas[persona],
      nudge: rand(copy.nudges),
      dismissLabel: rand(copy.dismissLabels),
      step: rand(copy.nextSteps)
    };

    const timers = [];
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      timers.forEach((t) => (clearInterval(t), clearTimeout(t)));
      el.classList.add("leaving");
      setTimeout(() => el.remove(), heavy ? 0 : 300);
      if (current?.finish === finish) current = null;
    };
    const info = { format, persona, stage, heavy, step: full.step };
    const api = {
      go: () => (finish(), onGo?.(info)),
      dismiss: () => (finish(), onDismiss?.(info)),
      interval: (fn, ms) => (timers.push(setInterval(fn, ms)), timers[timers.length - 1]),
      timeout: (fn, ms) => (timers.push(setTimeout(fn, ms)), timers[timers.length - 1])
    };

    const el = FORMATS[format](full, api);
    el.classList.add("ad-root", heavy ? "is-heavy" : "is-light");
    if (!heavy) api.timeout(() => (finish(), onIgnore?.(info)), C.nudgeAutoHideSec * 1000);

    DOPA.overlay.slot().appendChild(el);
    current = { heavy, finish };
    return info;
  }

  DOPA.ad = {
    show,
    isOpen: () => !!current,
    isBlocking: () => !!current?.heavy,
    close: () => current?.finish(),
    formats: Object.keys(FORMATS)
  };
})();
