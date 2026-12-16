// ポップアップ：今日の状態の表示、有効/無効・デモモードの切替、劣化リセット。
(async () => {
  const C = globalThis.DOPA_CONFIG;
  const S = globalThis.DOPA_STORE;
  const $ = (id) => document.getElementById(id);

  $("scale").textContent = C.demoScale;

  // ---- サイト別の一覧（開いたときに1回だけ作り、時間の文字だけを render で書き換える） ----
  // 1秒ごとに作り直すと、クリックの途中でチェックボックスが入れ替わってしまうため
  const siteRows = {};
  for (const t of C.targets) {
    const li = document.createElement("li");
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.addEventListener("change", async () => {
      const off = new Set((await S.getSettings()).disabledSiteIds || []);
      if (box.checked) off.delete(t.id);
      else off.add(t.id);
      await S.saveSettings({ disabledSiteIds: [...off] });
      render();
    });
    label.append(box, t.label);
    const time = document.createElement("span");
    time.className = "site-time";
    li.append(label, time);
    $("site-list").append(li);
    siteRows[t.id] = { li, box, time };
  }

  async function render() {
    const settings = await S.getSettings(); // どちらのモードの状態を読むかを決めるので先に読む
    const [allUsage, state] = await Promise.all([S.getUsage(), S.getState(settings.demoMode)]); // デモ中はデモの状態
    const usage = S.usageView(allUsage, settings.demoMode); // デモ中はデモの分だけを見せる

    $("status").textContent = settings.enabled ? "有効" : "無効";
    $("status").classList.toggle("off", !settings.enabled);
    $("enabled").checked = settings.enabled;
    $("demo").checked = settings.demoMode;
    // リセットは抜け道になるのでデモモード中だけ
    $("reset").hidden = !settings.demoMode;

    $("goal").innerHTML = "";
    if (settings.goal) {
      $("goal").append("目標：");
      const strong = document.createElement("strong");
      strong.textContent = settings.goal;
      $("goal").append(strong);
    } else {
      $("goal").textContent = "まだ目標が設定されていません";
    }

    const budgetMin = S.budgetMin(settings, usage);
    const usedMin = state.wasteVirtual / 60;
    const left = Math.round(budgetMin - usedMin);
    const over = usedMin >= budgetMin;
    $("budget").textContent = !over ? `残り ${Math.max(0, left)}分 / ${budgetMin}分` : `${Math.round(usedMin - budgetMin)}分 オーバー / ${budgetMin}分`;
    $("budget").classList.toggle("over", over);
    $("budget-fill").style.width = `${budgetMin > 0 ? Math.min(100, (usedMin / budgetMin) * 100) : 100}%`;

    const pct = Math.min(100, (state.degradeSec / C.adAfterSec) * 100);
    $("meter-fill").style.width = `${pct}%`;
    const unlockLeft = Math.ceil(((state.unlockUntil || 0) - Date.now()) / 60000);
    $("level").textContent =
      (pct >= 100 ? "限界ライン：未来の自分が待っています" : pct > 0 ? `世界の色あせ度 ${Math.round(pct)}%` : "世界は鮮やかです") +
      (unlockLeft > 0 ? `（深呼吸で一時解除中・あと${unlockLeft}分）` : "");

    $("waste").textContent = `${Math.round(usage.wasteSec / 60)}分`;
    $("study").textContent = `${Math.round(usage.studySec / 60)}分`;
    $("invested").textContent = `${usage.invested}回`;

    const off = new Set(settings.disabledSiteIds || []);
    for (const t of C.targets) {
      const row = siteRows[t.id];
      row.box.checked = !off.has(t.id);
      row.li.classList.toggle("off", off.has(t.id));
      row.time.textContent = off.has(t.id) ? "監視しない" : `${Math.round((usage.bySite?.[t.id] || 0) / 60)}分`;
    }
  }

  $("enabled").addEventListener("change", async (e) => {
    await S.saveSettings({ enabled: e.target.checked });
    render();
  });
  $("demo").addEventListener("change", async (e) => {
    await S.saveSettings({ demoMode: e.target.checked });
    render();
  });
  $("reset").addEventListener("click", async () => {
    if (!(await S.getSettings()).demoMode) return;
    await S.resetState();
    await chrome.runtime.sendMessage({ type: "resetDemoBudget" });
    render();
  });
  $("open-dashboard").addEventListener("click", () => chrome.runtime.openOptionsPage());

  // content script が入るページ（manifest の matches）を正規表現にする。例：https://x.com/* → ^https://x\.com/.*$
  const matchPatterns = chrome.runtime
    .getManifest()
    .content_scripts.flatMap((cs) => cs.matches)
    .map((m) => new RegExp(`^${m.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`));

  // 開いている監視対象のタブ（YouTube・TikTok・X・Instagram）で最新の content script が動いているか確認する
  async function checkTab() {
    const warn = $("tab-warning");
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !matchPatterns.some((re) => re.test(tab.url || ""))) return; // 対象外のページでは何もしない
    let res = null;
    try {
      res = await chrome.tabs.sendMessage(tab.id, { type: "ping" });
    } catch {
      res = null;
    }
    const show = (html) => {
      warn.innerHTML = html;
      warn.hidden = false;
    };
    const reloadSteps = "<code>chrome://extensions</code> で Dopa Guard の ↻ を押してから、このタブを再読み込みしてください。";
    if (!res) return show(`このタブでは Dopa Guard が動いていないか、古い版が動いています。${reloadSteps}`);
    if (res.codeVersion !== C.codeVersion) return show(`このタブでは古い版（${res.codeVersion || "不明"}）が動いています。${reloadSteps}`);
    if (res.lastError) return show(`エラーが起きています：${res.lastError.replace(/</g, "&lt;")}`);
  }

  await render();
  checkTab();
  setInterval(render, 2000);
})();
