// 設定（オンボーディング）とふりかえりダッシュボード。
(async () => {
  const C = globalThis.DOPA_CONFIG;
  const S = globalThis.DOPA_STORE;
  const K = C.storageKeys;
  const G = globalThis.DOPA_GOALS;
  const $ = (sel) => document.querySelector(sel);
  let picker = null; // 目標カード（初期表示で作る）

  // ---- タブ切替 ----
  function showTab(name) {
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === name));
  }
  document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

  // ---- 目標カード（押したらすぐ保存） ----
  function showGoalStatus(s, prefix = "") {
    const where = s.studyUrl ? G.describe(s.studyUrl) : "";
    $("#goal-status").textContent = `${prefix}${where ? `広告の「行く」を押すと、${where} が開きます。` : ""}`;
  }

  async function onGoalPick(patch) {
    const next = await S.saveSettings({ ...patch, onboarded: true });
    // 詳しい設定の欄のうち、カードで決まる3つだけを新しい値にする（書きかけの他の欄は消さない）
    for (const k of ["goal", "studyUrl", "studyKeywords"]) form.elements[k].value = next[k] ?? "";
    showGoalStatus(next, `「${next.goal}」に変えました。`);
    renderPack();
  }

  // ---- 外に出したスイッチ（押したらすぐ保存） ----
  const flashToggle = (text) => {
    $("#toggle-saved").textContent = text;
    setTimeout(() => ($("#toggle-saved").textContent = ""), 2000);
  };

  // ---- 設定フォーム ----
  const form = $("#form");
  for (const name of ["demoMode", "enabled"]) {
    form.elements[name].addEventListener("change", async (e) => {
      await S.saveSettings({ [name]: e.target.checked });
      flashToggle("保存しました。");
    });
  }
  const TEXT_FIELDS = ["goal", "studyKeywords", "studyUrl", "idealText", "pastEffort", "context", "aiProvider", "apiKey", "model"];

  function fillForm(s) {
    for (const k of TEXT_FIELDS) form.elements[k].value = s[k] ?? "";
    form.elements.demoMode.checked = !!s.demoMode;
    form.elements.enabled.checked = s.enabled !== false;
    form.elements.shareActivity.checked = s.shareActivity !== false;
    const sel = form.elements.dailyBudgetMin;
    const current = S.configuredBudgetMin(s);
    sel.innerHTML = C.budgetOptions.map((m) => `<option value="${m}">${m === 0 ? "0分（最初から介入する）" : `${m}分`}</option>`).join("");
    sel.value = String(current);
    const pending = s.pendingBudget && s.pendingBudget.from > S.todayStr() ? s.pendingBudget : null;
    $("#budget-pending")?.remove();
    if (pending) {
      const note = document.createElement("small");
      note.id = "budget-pending";
      note.textContent = `明日（${pending.from}）から ${pending.min}分 に変わります。`;
      sel.after(note);
    }
  }

  function readForm() {
    const patch = {};
    for (const k of TEXT_FIELDS) patch[k] = form.elements[k].value.trim();
    patch.demoMode = form.elements.demoMode.checked;
    patch.enabled = form.elements.enabled.checked;
    patch.shareActivity = form.elements.shareActivity.checked;
    return patch;
  }

  // 初期値：短くするのは即時、長くするのは翌日から。
  // 今日の時間を延ばすのはサイト上の画面だけにして、延ばした記録が必ず残るようにする
  function budgetPatch(s, wantedMin) {
    const current = S.configuredBudgetMin(s);
    if (!Number.isFinite(wantedMin) || wantedMin === current) return { dailyBudgetMin: current, pendingBudget: s.pendingBudget && s.pendingBudget.from > S.todayStr() ? s.pendingBudget : null };
    if (wantedMin < current) return { dailyBudgetMin: wantedMin, pendingBudget: null };
    return { dailyBudgetMin: current, pendingBudget: { min: wantedMin, from: S.tomorrowStr() } };
  }

  function validUrl(url) {
    return /^https?:\/\//i.test(url) || /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? !/^(javascript|data|file):/i.test(url) : false;
  }

  // AI の文言パック（またはテンプレート）の中身を見せる
  async function renderPack() {
    const [settings, pack] = await Promise.all([S.getSettings(), S.getPack()]);
    const c = globalThis.DOPA_COPY.build(settings, pack);
    const el = $("#pack-preview");
    el.innerHTML = "";
    const section = (title, items) => {
      const h = document.createElement("h4");
      h.textContent = title;
      const ul = document.createElement("ul");
      items.forEach((t) => {
        const li = document.createElement("li");
        li.textContent = t;
        ul.appendChild(li);
      });
      el.append(h, ul);
    };
    const when = c.source === "ai" && pack?.at ? `（AI 生成：${new Date(pack.at).toLocaleString()}）` : "（テンプレート）";
    section(`広告の語り手 ${when}`, ["future", "past", "over"].map((k) => `${c.personas[k].title} — ${c.personas[k].body}`));
    section("通知・チャットの一言", c.nudges);
    section("「見続ける」ボタンの文言", c.dismissLabels);
    section("反実仮想の単位", c.units.map((u) => `${u.unit}（1分で${u.perMinute}${u.counter}）`));
  }

  async function renderContext() {
    const r = await chrome.runtime.sendMessage({ type: "previewContext" });
    $("#context-preview").textContent = r?.text || "取得できませんでした";
  }
  $("#context-details").addEventListener("toggle", (e) => e.target.open && renderContext());

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const patch = readForm();
    if (!validUrl(patch.studyUrl)) {
      $("#saved").textContent = "飛ぶ先は https://〜 か obsidian:// などのアプリ URL を入れてください";
      return;
    }
    const before = await S.getSettings();
    const wanted = Number(form.elements.dailyBudgetMin.value);
    const bp = budgetPatch(before, wanted);
    // 目標を手で書き換えたら、選んだ目標カード（単位など）との結びつきを外す
    if (patch.goal !== before.goal) patch.goalId = C.goalPresets.find((p) => p.label === patch.goal)?.id ?? null;
    const next = await S.saveSettings({ ...patch, ...bp, onboarded: true });
    fillForm(next);
    // 目標を手で書き換えたときは、カードの印も合わせる
    picker.select(next.goalId);
    showGoalStatus(next);
    $("#saved").textContent = bp.pendingBudget && wanted > S.configuredBudgetMin(before) ? `保存しました。自由視聴時間の初期値 ${wanted}分 は明日から有効です。` : "保存しました。";
    // 目標や背景が変わったら、AI に広告文を作り直してもらう
    const changed = ["goal", "idealText", "pastEffort", "context"].some((k) => before[k] !== next[k]);
    if (next.aiProvider !== "none" && next.apiKey && (changed || !(await S.getPack()))) {
      $("#saved").textContent = "保存しました。AI があなた向けの広告文を作っています…";
      const r = await chrome.runtime.sendMessage({ type: "generatePack" });
      $("#saved").textContent = r?.pack ? "保存しました。広告文を更新しました。" : `保存しました（広告文の生成に失敗：${r?.error || "不明"}）`;
      renderPack();
    }
    setTimeout(() => ($("#saved").textContent = ""), 4000);
  });

  async function withBusy(btn, fn) {
    btn.disabled = true;
    try {
      await fn();
    } finally {
      btn.disabled = false;
    }
  }

  $("#btn-test").addEventListener("click", (e) =>
    withBusy(e.currentTarget, async () => {
      await S.saveSettings(readForm());
      const r = await chrome.runtime.sendMessage({ type: "testAI" });
      $("#ai-status").textContent = r?.ok ? "接続できました。" : `接続できませんでした：${r?.error || "不明なエラー"}`;
    })
  );

  $("#btn-pack").addEventListener("click", (e) =>
    withBusy(e.currentTarget, async () => {
      await S.saveSettings(readForm());
      $("#ai-status").textContent = "あなた向けの広告文を作っています…";
      const r = await chrome.runtime.sendMessage({ type: "generatePack" });
      $("#ai-status").textContent = r?.pack ? "作成しました。次の広告から使われます。" : `作成できませんでした：${r?.error || "不明なエラー"}`;
      renderPack();
    })
  );

  // ---- ダッシュボード ----
  const fmtMin = (sec) => `${Math.round(sec / 60)}分`;
  const EVENT_LABELS = {
    adShown: "偽広告が表示された",
    adDismissed: "×で閉じて見続けた",
    invested: "未来へ移動した 🚀",
    tabClosed: "動画のタブを閉じた",
    leftTab: "別のタブへ移った",
    nudgeShown: "通知が届いた",
    nudgeDismissed: "通知を閉じた",
    nudgeIgnored: "通知をスルーした",
    stepDone: "小さな一歩を達成 ✅",
    unlocked: "深呼吸して一時解除した 😮‍💨",
    budgetSet: "開いたときに時間を決めた",
    budgetChanged: "見始めてから時間を変えた"
  };
  const PERSONA_LABELS = { future: "理想の未来", past: "過去の自分", over: "見すぎた未来" };

  const signed = (min) => (min === 0 ? "±0分" : `${min > 0 ? "＋" : "−"}${Math.abs(min)}分`);

  // 時間の設定と変更の記録（日ごと）。デモ用倍速モードの記録は混ぜず、デモ中だけデモの記録を見せる
  function renderBudgetLog(days, demo) {
    const tally = (t) => (t.count ? `${t.count}回（延長${t.upCount}回 ＋${t.upMin}分 ／ 短縮${t.downCount}回 −${t.downMin}分）` : "0回");
    const rows = days
      .map((day) => ({ day, r: S.budgetSummary(day.budget, demo) }))
      .filter(({ r }) => r.opens || r.setMins.length || r.watching.count);
    $("#budget-log-note").textContent = demo ? "デモ用倍速モードの記録だけを表示しています（普段の記録とは分けて保存しています）。" : "";
    $("#budget-log").innerHTML = rows.length
      ? rows
          .map(
            ({ day, r }) => `<tr><td>${day.date}</td><td>${r.opens}回</td><td>${r.setMins.length ? r.setMins.map((m) => `${m}分`).join(" → ") : "—"}</td>
              <td>${tally(r.watching)}</td><td>${tally(r.reopen)}</td><td>${signed(r.netMin)}</td><td>${fmtMin(day.wasteSec || 0)}</td></tr>`
          )
          .join("")
      : '<tr><td colspan="7">まだ記録がありません。</td></tr>';
  }

  async function renderDashboard() {
    const [usage, history, settings] = await Promise.all([S.getUsage(), S.getHistory(), S.getSettings()]);

    $("#s-invested").textContent = usage.invested;
    $("#s-study").textContent = fmtMin(usage.studySec);
    $("#s-waste").textContent = fmtMin(usage.wasteSec);
    $("#s-dismissed").textContent = usage.adDismissed;

    // 未来予想図：投資（学習・移動）が多いほど理想の絵が鮮やかになる
    const investMin = usage.invested * 15 + usage.studySec / 60 + usage.stepsDone.length * 10;
    const wasteMin = usage.wasteSec / 60;
    const ratio = (investMin + 1) / (investMin + wasteMin + 2);
    $("#img-ideal").style.filter = `saturate(${(0.3 + ratio * 0.9).toFixed(2)})`;
    // 投資が半分を超えたら理想の絵だけ。下回るほど「見すぎた未来」が濃く重なる
    $("#img-over").style.opacity = ratio >= 0.5 ? "0" : Math.min(1, (0.5 - ratio) * 2.5).toFixed(2);
    const caption =
      ratio > 0.75 ? "理想の未来に、着実に近づいています。" : ratio > 0.5 ? "理想の未来が、少しずつ見えてきました。" : ratio > 0.3 ? "未来の自分が、少し霞んでいます。" : "未来の自分が、画面の向こうに消えかけています。";
    $("#future-caption").textContent = caption;
    $("#future-detail").textContent = `今日：未来への投資 ${Math.round(investMin)}分相当 ／ 暇つぶし ${Math.round(wasteMin)}分`;

    // 時間帯分析（過去の日も合算）
    const total = Array(24).fill(0);
    for (const day of [...history, usage]) day.hourly?.forEach((v, h) => (total[h] += v));
    const max = Math.max(...total, 1);
    $("#hourly").innerHTML = total
      .map((v, h) => `<div class="bar${h === new Date().getHours() ? " today" : ""}" style="height:${Math.max(2, (v / max) * 100)}%" title="${h}時台：${fmtMin(v)}"></div>`)
      .join("");
    const worst = total.indexOf(Math.max(...total));
    $("#worst-hour").textContent = total[worst] > 0 ? `${worst}時台にいちばん暇つぶしが増えます（${history.length + 1}日分）。この時間の前に、やることを1つ決めておきましょう。` : "まだデータがありません。";

    $("#coaching").textContent = usage.lastCoaching?.text || "まだメッセージはありません。偽広告から学習へ移ったり、「今日をふりかえる」を押すと届きます。";

    await renderSteps(usage);
    renderFormats(usage);
    renderBudgetLog([usage, ...history.slice().reverse()], !!settings.demoMode);

    const events = usage.events.slice(-15).reverse();
    $("#events").innerHTML = events.length
      ? events
          .map((ev) => {
            const t = new Date(ev.at);
            const time = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
            const d = ev.detail || {};
            const parts = [C.adFormats[d.format]?.label, PERSONA_LABELS[d.persona]].filter(Boolean);
            if (Number.isFinite(d.from) && Number.isFinite(d.to)) parts.push(d.from === d.to ? `${d.to}分` : `${d.from}分 → ${d.to}分、${signed(d.to - d.from)}`);
            const detail = parts.length ? `（${parts.join(" × ")}）` : "";
            return `<li><time>${time}</time><span>${EVENT_LABELS[ev.type] || "その他"}${detail}</span></li>`;
          })
          .join("")
      : '<li class="muted">まだありません。</li>';
  }

  async function renderSteps(usage) {
    const [settings, pack] = await Promise.all([S.getSettings(), S.getPack()]);
    const c = globalThis.DOPA_COPY.build(settings, pack);
    $("#steps-source").textContent = c.source === "ai" ? "AI コーチが提案" : "テンプレート";
    const ul = $("#steps");
    ul.innerHTML = "";
    for (const step of c.nextSteps) {
      const li = document.createElement("li");
      const label = document.createElement("label");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = usage.stepsDone.includes(step.text);
      cb.addEventListener("change", () => chrome.runtime.sendMessage({ type: "toggleStep", text: step.text, done: cb.checked }));
      const text = document.createElement("span");
      text.textContent = step.text;
      const min = document.createElement("span");
      min.className = "min";
      min.textContent = `${step.minutes}分`;
      label.append(cb, text, min);
      li.appendChild(label);
      ul.appendChild(li);
    }
  }

  function renderFormats(usage) {
    const rows = Object.entries(C.adFormats).map(([k, meta]) => {
      const f = usage.formats?.[k] || { shown: 0, go: 0, dismissed: 0, ignored: 0 };
      const rate = f.shown ? `${Math.round((f.go / f.shown) * 100)}%` : "—";
      const tag = meta.heavy ? '<span class="heavy">限界</span>' : '<span class="light">途中</span>';
      return `<tr><td>${meta.label}${tag}</td><td>${f.shown}</td><td>${f.go}</td><td>${f.dismissed + f.ignored}</td><td>${rate}</td></tr>`;
    });
    $("#formats").innerHTML = rows.join("");
  }

  function renderGallery() {
    const desc = {
      interstitial: "画面中央の全画面ポップアップ。「見すぎた未来」が語るときは×が3回逃げる。",
      preroll: "動画の上に重なる動画広告風。5秒たつまでスキップできない。",
      shuffle: "「行く」と「見続ける」のボタン位置が毎回ちがう。見続けるは2秒後に出現。",
      cookie: "「このページはあなたの『時間』を使用します」。拒否リンクは3秒後に小さく出る。",
      lottery: "「おめでとうございます！」…当選したのは、失った時間と今すぐできる一歩。",
      banner: "画面下からせり上がるバナー。×がとても小さい。",
      toast: "右上に届くプッシュ通知風。放っておくと消える。",
      chat: "右下のチャット。「入力中…」のあと、過去や未来の自分が話しかけてくる。"
    };
    $("#gallery-list").innerHTML = Object.entries(C.adFormats)
      .map(
        ([k, meta]) => `<div class="card"><span class="kind">${meta.heavy ? "限界ラインで出る（動画を止める）" : "劣化の途中で出る（動画は止めない）"}</span>
          <h3>${meta.label}</h3><p class="muted">${desc[k] || ""}</p><code>DOPA.demoAd("${k}")</code></div>`
      )
      .join("");
  }

  $("#btn-coach").addEventListener("click", (e) =>
    withBusy(e.currentTarget, async () => {
      $("#coaching").textContent = "考え中…";
      await chrome.runtime.sendMessage({ type: "coach" });
      await renderDashboard();
    })
  );

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes[K.usage] || changes[K.history] || changes[K.pack] || changes[K.settings])) renderDashboard();
    if (area === "local" && changes[K.pack]) renderPack();
  });

  // ---- 効果検証用の書き出し（CSV / JSON） ----
  // 名前の代わりに使う参加者 ID。端末ごとに1回だけ作って、設定に保存しておく
  async function getParticipantId() {
    const s = await S.getSettings();
    if (s.participantId) return s.participantId;
    const id = `p${Math.random().toString(36).slice(2, 10)}`;
    await S.saveSettings({ participantId: id });
    return id;
  }

  // 1日分の集計から、書き出してよい項目だけを取り出す（目標・タイトル・AI の文章は入れない）
  // その日の自由視聴時間の記録（mihira さんの budget.js が残す usage.budget を読むだけ）
  //   デモ用倍速モードで決めた時間は効果検証に使わないので外す
  const pickBudget = (budget) => {
    const r = S.budgetSummary(budget, false);
    return {
      firstMin: r.setMins[0] ?? null, // その日最初に決めた時間（決めなかった日は null）
      finalMin: budget?.min ?? null, // その日の終わりに有効だった時間
      opens: r.opens, // サイトを新しく開いた回数
      upCount: r.watching.upCount + r.reopen.upCount, // 時間を延ばした回数
      upMin: r.watching.upMin + r.reopen.upMin, // 延ばした分の合計
      downCount: r.watching.downCount + r.reopen.downCount, // 時間を縮めた回数
      downMin: r.watching.downMin + r.reopen.downMin,
      netMin: r.netMin, // 最初に決めた時間からの増減の合計
      // JSON 用の細かい記録。サイト名と時間だけで、個人を特定する情報は入らない
      log: (budget?.log || []).filter((e) => !e.demo).map(({ at, type, site, from, to, usedSec }) => ({ at, type, site, from, to, usedSec }))
    };
  };
  const BUDGET_COLS = ["firstMin", "finalMin", "opens", "upCount", "upMin", "downCount", "downMin", "netMin"];

  const pickDay = (u) => ({
    date: u.date,
    wasteSec: u.wasteSec || 0,
    studySec: u.studySec || 0,
    invested: u.invested || 0,
    adShown: u.adShown || 0,
    adDismissed: u.adDismissed || 0,
    unlocks: u.unlocks || 0,
    stepsDone: (u.stepsDone || []).length,
    bySite: u.bySite || {},
    hourly: u.hourly || Array(24).fill(0),
    formats: u.formats || {},
    budget: pickBudget(u.budget)
  });

  async function buildExport() {
    const [settings, usage, history] = await Promise.all([S.getSettings(), S.getUsage(), S.getHistory()]);
    return {
      participantId: await getParticipantId(),
      exportedAt: new Date().toISOString(),
      codeVersion: C.codeVersion,
      settings: { dailyBudgetMin: S.configuredBudgetMin(settings), demoMode: !!settings.demoMode, enabled: settings.enabled !== false },
      days: [...history, usage].map(pickDay),
      todayEvents: usage.events // { at, type, detail:{ format, persona } } だけなので個人情報は入らない
    };
  }

  // 1日 = 1行の CSV にする（Excel / Google スプレッドシートでそのまま開ける形）
  function toCsv(data) {
    const sites = [...new Set(data.days.flatMap((d) => Object.keys(d.bySite)))];
    const hours = Array.from({ length: 24 }, (_, h) => h);
    const min = (sec) => Math.round(((sec || 0) / 60) * 10) / 10; // 秒 → 分（小数1桁）
    const header = ["participantId", "date", "wasteMin", "studyMin", "invested", "adShown", "adDismissed", "unlocks", "stepsDone", ...BUDGET_COLS.map((k) => `budget_${k}`), ...sites.map((k) => `site_${k}_min`), ...hours.map((h) => `h${h}_min`)];
    const rows = data.days.map((d) => [
      data.participantId, d.date, min(d.wasteSec), min(d.studySec), d.invested, d.adShown, d.adDismissed, d.unlocks, d.stepsDone,
      ...BUDGET_COLS.map((k) => d.budget[k]),
      ...sites.map((k) => min(d.bySite[k])),
      ...hours.map((h) => min(d.hourly[h]))
    ]);
    // カンマ・改行・" を含む値は "…" で囲み、中の " は "" に変える（CSV のルール）
    const cell = (v) => {
      const s = String(v ?? "");
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  }

  // サーバーを通さず、ページの中で作った文字列をそのままファイルとして保存させる
  function download(filename, text, type) {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); // 使い終わった URL を片付ける
  }

  const exportName = (id, ext) => `dopa-guard_${id}_${S.todayStr()}.${ext}`;

  $("#btn-export-json").addEventListener("click", async () => {
    const data = await buildExport();
    download(exportName(data.participantId, "json"), JSON.stringify(data, null, 2), "application/json");
  });

  $("#btn-export-csv").addEventListener("click", async () => {
    const data = await buildExport();
    // 先頭の \uFEFF（BOM）は、Excel で開いたときに日本語や記号が文字化けしないための目印
    download(exportName(data.participantId, "csv"), "\uFEFF" + toCsv(data), "text/csv");
  });

  // ---- 初期表示 ----
  const settings = await S.getSettings();
  // まだ目標を選んでいない人は、5秒で終わる歓迎ページへ（戻るボタンでこの画面に戻らないようにする）
  if (!settings.onboarded) {
    location.replace(chrome.runtime.getURL("welcome/welcome.html"));
    return;
  }
  picker = G.mount($("#goal-picker"), { selectedId: settings.goalId, onPick: onGoalPick });
  showGoalStatus(settings);
  $("#participant-id").textContent = `参加者ID：${await getParticipantId()}`;
  fillForm(settings);
  renderGallery();
  renderPack();
  await renderDashboard();
  showTab(settings.onboarded ? "dashboard" : "setup");
})();
