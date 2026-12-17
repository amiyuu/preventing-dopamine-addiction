// content script の司令塔：毎秒のループで
//   検知 → 劣化ポイント更新 → 演出 → 偽広告 → 学習先へ遷移
// を回す。集計は service worker にメッセージで送る。
(async () => {
  const DOPA = globalThis.DOPA;
  const C = globalThis.DOPA_CONFIG;
  const S = globalThis.DOPA_STORE;
  const K = C.storageKeys;
  const { detector, overlay, ad, unlock, budgetUi } = DOPA;

  let settings = await S.getSettings();
  let state = await S.getState(settings.demoMode); // デモ中はデモ用の状態を読む
  let usage = await S.getUsage(); // 今日の自由視聴時間（usage.budget）を読むため。書き込みは service worker だけ
  // 昨日までの累計（時間の明細書に出す）。履歴は日をまたいだときしか変わらないので、合計だけ覚えておく
  let past = S.pastTotal(await S.getPastDays());
  detector.setDisabled(settings.disabledSiteIds);

  const scale = () => (settings.demoMode ? C.demoScale : 1);

  // 日付が変わっていたら今日の状態に切り替える（日をまたいで開いていたタブが昨日の日付を書き戻さないように）
  function ensureToday(st) {
    return st.date === S.todayStr() ? st : { ...S.emptyState(), resetAt: st.resetAt };
  }

  const budget = () => S.budgetMin(settings, usage);
  const floor = () => S.degradeFloor(state.wasteVirtual, budget());
  const overBudget = () => state.wasteVirtual >= budget() * 60;
  const graceMs = () => (C.recoveryGraceSec * 1000) / scale();
  // 解除の儀式のあと、劣化と広告を止めている間か（期限は state に入れて全タブで共有）
  const unlocked = () => (state.unlockUntil || 0) > Date.now();

  // 回復は「最後に暇つぶしをしてから猶予が過ぎた後」の時間ぶんだけ。今日の消費量の下限より下には戻らない
  // → タブを閉じてすぐ開き直しても、劣化はほぼそのまま
  function recover(st) {
    st = ensureToday(st);
    const now = Date.now();
    const since = Math.max(st.updatedAt, (st.lastWasteAt || 0) + graceMs());
    const elapsed = Math.max(0, (now - since) / 1000);
    const min = S.degradeFloor(st.wasteVirtual, budget());
    st.degradeSec = Math.max(min, st.degradeSec - elapsed * C.recoveryRate * scale());
    if (st.degradeSec < C.adAfterSec) st.nextAdAt = C.adAfterSec;
    st.nextNudgeAt = Math.max(C.levels[1].afterSec, Math.min(st.nextNudgeAt ?? 0, st.degradeSec + C.nudgeEverySec));
    st.updatedAt = Date.now();
    return st;
  }
  state = recover(state);

  // ---- 判定（学習 or 暇つぶし） ----
  let shortsJudge = null; // Shorts 全体の判定
  let watchJudge = null; // 今見ている通常動画の判定
  let lastJudgeAt = 0;
  let lastJudgeKey = "";
  let watchJudgeKey = "";
  let watchSince = Date.now(); // 今の通常動画を開いた時刻
  let judging = false;

  function effectiveLabel(kind) {
    if (kind === "shorts") return shortsJudge?.label || "waste";
    // 保留（unsure）は判定待ちと同じ扱い：時間を数えず、劣化も回復もさせない
    if (kind === "watch") return ["study", "waste"].includes(watchJudge?.label) ? watchJudge.label : "unknown";
    if (kind === "feed") return "waste"; // TikTok・X・Instagram はタイトル判定をせず、常に暇つぶし扱い
    return null;
  }

  // 通常動画：カテゴリ・ゲーム枠・タイトルなどで判定する。
  // 材料が増えたとき（概要欄を開いてゲーム枠が見えた等）と、学習キーワードを変えたときは判定し直す
  async function judgeWatch() {
    if (judging) return;
    const meta = detector.watchMeta();
    if (!meta) return;
    // カテゴリが読めるまで少し待つ。読めなければタイトルだけで判定する
    if (!meta.ready && Date.now() - watchSince < C.metaWaitSec * 1000) return;
    const key = [meta.videoId, meta.title, meta.category, meta.hasGameCard, settings.studyKeywords].join("|");
    if (key === watchJudgeKey && watchJudge) return;
    judging = true;
    const r = await DOPA.send({ type: "judge", kind: "watch", meta });
    judging = false;
    if (!r || new URL(location.href).searchParams.get("v") !== meta.videoId) return;
    watchJudgeKey = key;
    watchJudge = r;
    console.debug(`[Dopa Guard] 判定(${r.source}):`, r.label, r.reason, meta.title);
  }

  // Shorts：直近のタイトルをまとめて判定する
  async function judgeShorts() {
    const titles = detector.recentTitles("shorts", 8);
    if (!titles.length || judging) return;
    const key = titles.join("|");
    if (key === lastJudgeKey) return;
    judging = true;
    lastJudgeAt = Date.now();
    const r = await DOPA.send({ type: "judge", kind: "shorts", titles });
    judging = false;
    if (!r) return;
    lastJudgeKey = key;
    shortsJudge = r;
    console.debug(`[Dopa Guard] 判定(${r.source}):`, r.label, r.reason, titles);
  }

  // ---- 文言（目標から作るテンプレート） ----
  const copy = () => globalThis.DOPA_COPY.build(settings);

  // ---- 反実仮想メッセージ ----
  let unitIdx = 0;
  let unitRotatedAt = 0;
  function currentUnit() {
    const units = copy().units;
    if (Date.now() - unitRotatedAt > 15000) {
      unitIdx = (unitIdx + 1) % units.length;
      unitRotatedAt = Date.now();
    }
    return units[unitIdx % units.length];
  }

  function wasteText() {
    const min = state.wasteVirtual / 60;
    if (min < 1) return "";
    const u = currentUnit();
    const n = Math.max(1, Math.round(min * u.perMinute));
    return `今日、${u.unit}${n}${u.counter}分の時間（${Math.round(min)}分）が消えました`;
  }

  // 自由視聴時間の残りが1分を切ったら、静かに知らせる（それまでは何も出さない）
  function freeTimeText() {
    const left = budget() * 60 - state.wasteVirtual;
    if (left > 60) return "";
    return `自由視聴時間、残り${Math.max(1, Math.ceil(left))}秒`;
  }

  // ---- 広告 ----
  let pausedByAd = [];
  function pauseVideos() {
    pausedByAd = detector.videos().filter((v) => !v.paused);
    pausedByAd.forEach((v) => v.pause());
  }
  function resumeVideos() {
    pausedByAd.forEach((v) => v.play().catch(() => {}));
    pausedByAd = [];
  }

  // 時間の明細書（レシート風の広告）に出す数字
  function receipt() {
    const demo = !!settings.demoMode;
    const today = usage.date === S.todayStr() ? S.usageView(usage, demo) : S.emptyCounters();
    // まだ service worker に送っていない分（最大10秒）も足す
    const add = (a, b) => {
      const sum = { ...a };
      for (const [id, n] of Object.entries(b)) sum[id] = (sum[id] || 0) + n;
      return sum;
    };
    const counts = {
      wasteSec: today.wasteSec + pending.waste,
      bySite: add(today.bySite, pending.sites),
      views: add(today.views, pending.views)
    };
    return { ...S.receiptData(counts, demo ? C.receipt.demoPast : past, settings.hourlyWage), demo };
  }

  const adCtx = () => ({
    goal: settings.goal,
    copy: copy(),
    wasteText: wasteText(),
    receipt: receipt(),
    videoRect: detector.activeVideo()?.getBoundingClientRect() || null,
    // 今の色あせの段階（0〜3）。広告の絵の段階を決めるのに使う
    level: overlay.params(state.degradeSec).level,
    // 今日「学習へ行く」を選んだ回数。デモ中はデモの分を数える
    invested: S.usageView(usage, settings.demoMode).invested
  });
  // デモ中の分は service worker が普段の集計と分けるので、どちらなのかを必ず付けて送る
  const sendEvent = (event, detail) => DOPA.send({ type: "event", event, detail, demo: !!settings.demoMode });
  // どの段階の絵を見せたかも残す（あとで「どの絵だと学習へ行きやすいか」を比べられるように）
  const detailOf = (info) => ({ format: info.format, persona: info.persona, stage: info.stage });

  // 重い広告（限界ライン）：動画を止めて選ばせる
  function openAd(format) {
    if (ad.isBlocking()) return;
    pauseVideos();
    const info = ad.show({
      heavy: true,
      format,
      ctx: adCtx(),
      onGo: (i) => goToStudy(i),
      onDismiss: (i) => {
        state.nextAdAt = state.degradeSec + C.adRepeatSec;
        sendEvent("adDismissed", detailOf(i));
        resumeVideos();
      }
    });
    if (info) {
      sendEvent("adShown", detailOf(info));
      if (session) session.adShown = true;
    } else resumeVideos();
  }

  // 軽い広告（劣化の途中）：通知・バナー・チャット。動画は止めない
  function openNudge(format) {
    if (ad.isOpen()) return;
    const info = ad.show({
      heavy: false,
      format,
      ctx: adCtx(),
      onGo: (i) => goToStudy(i),
      onDismiss: (i) => sendEvent("nudgeDismissed", detailOf(i)),
      onIgnore: (i) => sendEvent("nudgeIgnored", detailOf(i))
    });
    if (info) {
      sendEvent("nudgeShown", detailOf(info));
      if (session) session.adShown = true;
    }
  }

  async function goToStudy(info) {
    endSession("invested"); // 偽広告から学習先へ飛んだ
    pausedByAd = [];
    detector.videos().forEach((v) => v.pause());
    state.nextAdAt = state.degradeSec + C.adRepeatSec;
    persist(true);
    await sendEvent("invested", detailOf(info));
    const url = (settings.studyUrl || "").trim();
    if (!url || /^(javascript|data|file):/i.test(url)) {
      DOPA.send({ type: "openOptions" });
      return;
    }
    if (/^https?:/i.test(url)) {
      // 同じタブを学習ページに置き換える（＝動画を閉じる）
      const r = await DOPA.send({ type: "goToStudy" });
      if (!r?.ok) location.href = url;
      return;
    }
    // obsidian:// や notion:// など。初回は Chrome の「外部アプリを開く」確認が出る
    location.href = url;
  }

  // ---- 自由視聴時間の設定（開いたとき・視聴中） ----
  const site = C.siteGroups.find((g) => g.id === S.siteGroup(location.href));
  const siteOff = () => !site || site.targetIds.every((id) => (settings.disabledSiteIds || []).includes(id));
  let openChecked = false; // 「新しく開いたか」を service worker に確認したか
  let checkingOpen = false; // その返事を待っている間（時間を数えない）

  const saveBudget = (phase, min) => DOPA.send({ type: "setBudget", phase, min, usedSec: state.wasteVirtual });
  budgetUi.init({
    onSet: async (min) => {
      const r = await saveBudget("open", min);
      if (r?.ok) resumeVideos();
      return !!r?.ok;
    },
    onChange: async (min) => !!(await saveBudget("watching", min))?.ok
  });

  async function checkOpen() {
    openChecked = true;
    checkingOpen = true;
    const r = await DOPA.send({ type: "siteOpen" });
    checkingOpen = false;
    if (!r) openChecked = false; // 届かなかったら次の tick でもう一度
    else if (r.ask) budgetUi.ask({ label: site.label, min: budget(), usedSec: state.wasteVirtual });
  }

  // 無効化されたときなど、時間を決める前に画面を片付ける（次に有効になったら聞き直す）
  function closeBudgetUi() {
    if (budgetUi.isAsking()) {
      openChecked = false;
      resumeVideos();
    }
    budgetUi.hide();
  }

  // 時間を決めている間は動画を止めておく（あとから自動再生が始まっても止める）
  function holdVideos() {
    for (const v of detector.videos()) {
      if (v.paused) continue;
      v.pause();
      if (!pausedByAd.includes(v)) pausedByAd.push(v);
    }
  }

  // 今日の時間が変わったらすぐ反映する。延ばして時間内に戻ったら、色と音も元に戻す
  function applyUsage(next) {
    const before = budget();
    usage = next;
    if (budget() === before || overBudget()) return;
    state.degradeSec = 0;
    state.nextAdAt = C.adAfterSec;
    state.nextNudgeAt = C.levels[1].afterSec;
    if (!ad.isBlocking()) ad.close();
    if (document.visibilityState === "visible") persist(true);
  }

  // ---- 解除の儀式 ----
  unlock.init({
    onStart: () => {
      // 深呼吸の間は動画を止め、劣化も外す（幕の文字がぼやけないように）
      detector.videos().forEach((v) => v.pause());
      ad.close();
      budgetUi.hide();
      overlay.render({ degradeSec: 0, video: null, message: "" });
    },
    onDone: async () => {
      state.unlockUntil = Date.now() + (C.unlock.minutes * 60 * 1000) / scale();
      persist(true);
      await sendEvent("unlocked");
    }
  });

  function unlockLeftText() {
    const sec = Math.max(0, Math.ceil((state.unlockUntil - Date.now()) / 1000));
    return `深呼吸ありがとう。あと${Math.floor(sec / 60)}分${String(sec % 60).padStart(2, "0")}秒は元の画面です（時間は数えています）`;
  }

  // ---- 保存・送信 ----
  // unsure：保留（学習か暇つぶしか決められない）と判定待ちの動画を再生していた秒数。制限には使わず、記録だけする
  // views：見た本数。URL が1本ずつ変わる Shorts だけ数える（TikTok は URL が変わらない画面があり、正しく数えられない）
  const pending = { waste: 0, study: 0, unsure: 0, sites: {}, views: {} };
  let countedPath = ""; // 最後に1本と数えた Shorts。広告で止まったあとの再開などで二重に数えないため
  function countView() {
    if (location.pathname === countedPath) return;
    countedPath = location.pathname;
    const id = detector.target()?.id;
    if (id) pending.views[id] = (pending.views[id] || 0) + 1;
  }
  const addSite = (sec) => {
    const id = detector.target()?.id;
    if (id) pending.sites[id] = (pending.sites[id] || 0) + sec;
  };
  let lastPersist = 0;
  let lastFlush = Date.now();
  let wastingRecently = false;

  function persist(force = false) {
    if (!force && Date.now() - lastPersist < 2000) return;
    lastPersist = Date.now();
    state = ensureToday(state);
    state.updatedAt = Date.now();
    S.saveState(state, settings.demoMode).catch(() => {}); // 今のモードのキーに書く
  }

  function flush(force = false) {
    if (!force && Date.now() - lastFlush < 10000) return;
    lastFlush = Date.now();
    if (pending.waste > 0 || pending.study > 0 || pending.unsure > 0) {
      DOPA.send({ type: "track", waste: pending.waste, study: pending.study, unsure: pending.unsure, sites: pending.sites, views: pending.views, hour: new Date().getHours(), demo: !!settings.demoMode });
      pending.waste = 0;
      pending.study = 0;
      pending.unsure = 0;
      pending.sites = {};
      pending.views = {};
    }
    if (wastingRecently) DOPA.send({ type: "heartbeat" });
    wastingRecently = false;
  }

  // ---- 視聴の記録（効果検証：どの劣化段階で動画をやめたか） ----
  // 1回の視聴 = 暇つぶし動画を見始めてから、離れるまで。終わったら service worker に送って保存する
  let session = null;
  // unsure：今、保留（または判定待ち）の動画を再生しているか
  function trackSession(wasting, level, now, unsure = false) {
    if (wasting) {
      if (!session) session = { start: now, site: detector.target()?.id ?? null, maxLevel: level, adShown: false, overBudget: false };
      session.last = now; // 最後に暇つぶしを見ていた時刻（＝やめた時刻の候補）
      session.endLevel = level; // やめた瞬間の段階は、最後に見ていたときの段階
      session.maxLevel = Math.max(session.maxLevel, level);
      if (overBudget()) session.overBudget = true;
      return;
    }
    // 次の動画を選んでいる間など、少し止まっただけなら同じ視聴として続ける。
    // 重い広告で止めている間は、本人が選ぶのを待っているので数えない
    // 保留の動画へ移って区切れたときは、見るのをやめたとは限らないので "unsure" として分ける
    if (session && !ad.isBlocking() && now - session.last > C.sessionGapSec * 1000) endSession(unsure ? "unsure" : "stopped");
  }
  // how：stopped（見るのをやめた）／ leftTab（別のタブ・アプリへ移った、タブを閉じた）／ invested（偽広告から学習先へ飛んだ）
  //       disabled（アプリかこのサイトをオフにした）／ demoToggled（デモ用倍速モードを切り替えた）
  //       unsure（保留の動画へ移った。動画は見続けている）
  function endSession(how) {
    if (!session) return;
    const s = session;
    session = null;
    // タブを切り替えた拍子に一瞬だけ表示された、などのごく短い視聴は記録しない（回数の水増しを防ぐ）
    if (s.last - s.start < C.sessionMinSec * 1000) return;
    DOPA.send({
      type: "session",
      session: { start: s.start, end: s.last, site: s.site, maxLevel: s.maxLevel, endLevel: s.endLevel, overBudget: s.overBudget, adShown: s.adShown, how, demo: !!settings.demoMode }
    });
  }

  // ---- メインループ ----
  let lastTick = Date.now();
  let wasWasting = false;

  let lastError = null;
  function tick() {
    try {
      tickInner();
    } catch (e) {
      lastError = String(e?.stack || e).slice(0, 300);
      console.error("[Dopa Guard] tick failed", e);
    }
  }

  function tickInner() {
    if (!DOPA.alive()) {
      clearInterval(timer);
      ad.close();
      resumeVideos(); // 重い広告で止めていた動画を再生に戻す
      unlock.hide();
      closeBudgetUi();
      overlay.clear();
      return;
    }
    const now = Date.now();
    const dt = Math.min(5, (now - lastTick) / 1000);
    lastTick = now;

    const { urlChanged, newTitle } = detector.poll();
    const kind = detector.kind();
    if (urlChanged) {
      watchJudge = null;
      watchSince = now;
    }
    if (kind === "watch") judgeWatch();
    if (kind === "shorts" && (newTitle || urlChanged) && now - lastJudgeAt > (C.judgeIntervalSec * 1000) / scale()) {
      judgeShorts();
    }

    // 別タブ表示中は state を触らない（表示中のタブが持ち主）
    if (document.visibilityState !== "visible") {
      flush();
      return;
    }

    if (!settings.enabled || detector.disabledHere()) {
      // 無効のとき・popup で監視を外したサイトでは何もしない（数えず、劣化もしない）
      ad.close();
      resumeVideos(); // 重い広告で止めていた動画を再生に戻す
      overlay.clear();
      unlock.hide();
      closeBudgetUi();
      wasWasting = false;
      trackSession(false, 0, now); // 見ている途中で監視しないサイトへ移ったときも、視聴を終わらせる
      flush();
      return;
    }

    // 新しく開いたタブなら、今日の時間を決めてもらう。決めるまでは動画を止め、時間も数えない
    if (!openChecked && !siteOff()) checkOpen();
    if (budgetUi.isAsking()) {
      holdVideos();
      return;
    }
    if (checkingOpen) return;

    // 深呼吸中は数えず、劣化もかけ直さない
    if (unlock.isBreathing()) return;

    const playing = !!kind && detector.engaged(kind);
    const label = effectiveLabel(kind);
    const wasting = playing && label === "waste" && !ad.isBlocking();

    if (wasting && kind === "shorts") countView();

    if (wasting && !overBudget()) {
      // 自由視聴時間内：普通に見られる（消費量だけ数える）
      state.wasteVirtual += dt * scale();
      state.lastWasteAt = now;
      pending.waste += dt * scale();
      addSite(dt * scale());
      wastingRecently = true;
    } else if (wasting) {
      if (state.degradeSec < floor()) state.degradeSec = floor(); // 自由時間が終わった瞬間に、段階1まで色あせる
      const boost = Math.min(C.swipe.maxBoost, detector.swipesPerMin(C.swipe.windowSec) * C.swipe.boostPerSwipe);
      state.degradeSec += dt * scale() * (1 + boost);
      state.wasteVirtual += dt * scale();
      state.lastWasteAt = now;
      pending.waste += dt * scale(); // デモ中は集計も倍速（ダッシュボードを見せるため）
      addSite(dt * scale());
      wastingRecently = true;
    } else if (!ad.isBlocking()) {
      // 見ていない・学習中は、猶予が過ぎてから色と音が少しずつ戻る（今日の消費量の下限まで）
      // 判定待ち（unknown）の間は回復させない
      if (label !== "unknown" && now - (state.lastWasteAt || 0) > graceMs()) {
        state.degradeSec = Math.max(floor(), state.degradeSec - dt * C.recoveryRate * scale());
      }
      if (state.degradeSec < floor()) state.degradeSec = floor();
      if (state.degradeSec < C.adAfterSec) state.nextAdAt = Math.min(state.nextAdAt, C.adAfterSec);
      // 回復したら軽い広告のタイミングも巻き戻す
      if (state.nextNudgeAt - state.degradeSec > C.nudgeEverySec) state.nextNudgeAt = Math.max(C.levels[1].afterSec, state.degradeSec + C.nudgeEverySec);
      if (playing && label === "study") pending.study += dt * scale();
      if (playing && label === "unknown") pending.unsure += dt * scale(); // 保留・判定待ちの動画を見ていた時間
    }
    wasWasting = wasting;

    // 学習動画を見ている間・解除中は、劣化状態に関係なく色と音を戻す
    // （解除中も劣化ポイントは進んでいるので、解除が終わるとその分の劣化に戻る）
    const studying = kind === "watch" && label === "study";
    const free = studying || unlocked();
    const p = overlay.params(free ? 0 : state.degradeSec);
    overlay.render({
      degradeSec: free ? 0 : state.degradeSec,
      video: kind ? detector.activeVideo() : null,
      message: !wasting ? "" : unlocked() ? unlockLeftText() : overBudget() ? (p.level >= 1 ? wasteText() : "今日の自由視聴時間が終わりました") : freeTimeText()
    });

    // 劣化して見えているときだけ「深呼吸して元に戻す」を出す
    // （画面を止める重い広告の間は出さない。通知・バナーなど軽い広告とは並べて出す）
    unlock.update({ show: !free && p.level >= 1 && !ad.isBlocking() });

    // 見えている劣化の段階（0：普通 〜 3：限界）で、今の視聴を記録する
    trackSession(wasting, p.level, now, playing && label === "unknown");

    budgetUi.update({ show: !siteOff() && !ad.isBlocking(), min: budget(), usedSec: state.wasteVirtual });

    if (unlocked()) {
      // 解除中は広告を出さない
    } else if (wasting && overBudget() && state.degradeSec >= state.nextAdAt) openAd();
    else if (wasting && overBudget() && state.degradeSec >= state.nextNudgeAt) {
      state.nextNudgeAt = state.degradeSec + C.nudgeEverySec;
      if (state.degradeSec < state.nextAdAt - 20) openNudge();
    }

    persist();
    flush();
  }

  const timer = setInterval(tick, 1000);

  // popup からの問い合わせ：このタブで動いているコードの版と状態を返す
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type !== "ping") return false;
    const kind = detector.kind();
    sendResponse({
      codeVersion: C.codeVersion,
      kind,
      site: detector.target()?.id ?? null,
      label: effectiveLabel(kind),
      unlocked: unlocked(),
      degradeSec: Math.round(state.degradeSec),
      floor: Math.round(floor()),
      overBudget: overBudget(),
      lastError
    });
    return false;
  });

  // ---- 外部からの変更（popup・options） ----
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== "local") return;
    let modeChanged = false;
    if (changes[K.settings]) {
      const next = { ...C.defaultSettings, ...changes[K.settings].newValue };
      if (!!next.demoMode !== !!settings.demoMode) {
        // 切り替える前の分を、切り替える前のモードの記録として送りきる
        endSession("demoToggled");
        flush(true);
        // 切り替える前の状態を、切り替える前のモードのキーに保存しておく。
        // 裏のタブは古い状態を持っているので書かない（隠れたときに保存済み）
        if (document.visibilityState === "visible") await S.saveState(state, settings.demoMode);
        modeChanged = true;
        countedPath = ""; // 切り替えた先の記録でも、今の動画を1本目として数える
      }
      settings = next;
      detector.setDisabled(settings.disabledSiteIds); // popup でサイトの監視を切り替えたらすぐ反映
      // オフにした時点で視聴を区切る（オフの間も見続けていたことにしない）
      if (!settings.enabled || detector.disabledHere()) endSession("disabled");
    }
    if (changes[K.usage]?.newValue) applyUsage(changes[K.usage].newValue);
    if (changes[K.history]) past = S.pastTotal(changes[K.history].newValue || []);
    const st = changes[S.stateKey(settings.demoMode)]?.newValue; // 今のモードの状態だけを見る
    if (st && st.resetAt !== state.resetAt) {
      state = { ...st };
      ad.close();
      resumeVideos();
    }
    if (modeChanged) {
      // 切り替えた先のモードの状態に入れ替える（デモをオフにしたら、デモ前の普段の状態に戻る）
      state = recover(await S.getState(settings.demoMode));
      ad.close();
      resumeVideos();
      lastTick = Date.now();
    }
  });

  document.addEventListener("visibilitychange", async () => {
    if (!DOPA.alive()) return; // 拡張機能を↻したあとの古いタブでは、保存データを読めない
    if (document.visibilityState === "hidden") {
      if (wasWasting) sendEvent("leftTab");
      endSession("leftTab"); // 別のタブ・アプリへ移った（タブを閉じたときもここを通る）
      persist(true);
      flush(true);
    } else {
      // 他のタブが進めた劣化を引き継いでから、離れていた時間ぶん回復
      state = recover(await S.getState(settings.demoMode));
      lastTick = Date.now();
    }
  });

  window.addEventListener("pagehide", () => {
    // 裏のタブを閉じたときは保存しない（古い状態で、今日使った時間を上書きしないように）
    if (document.visibilityState === "visible") persist(true);
    flush(true);
  });

  // デバッグ用：コンソールで DOPA.debug() と打つと現在の状態が見られる
  // デモ用：DOPA.demoAd("cookie") のようにフォーマットを指定して今すぐ出す
  DOPA.demoAd = (format) => (C.adFormats[format]?.heavy ? openAd(format) : openNudge(format));
  DOPA.debug = () => ({ site: detector.target()?.id, kind: detector.kind(), label: effectiveLabel(detector.kind()), unlocked: unlocked(), state, shortsJudge, watchJudge, settings });
  console.debug("[Dopa Guard] content script ready");
})();
