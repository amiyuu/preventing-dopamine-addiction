// ポップアップ：今日の状態の表示、有効/無効・デモモードの切替、劣化リセット。
(async () => {
  const C = globalThis.DOPA_CONFIG;
  const S = globalThis.DOPA_STORE;
  const $ = (id) => document.getElementById(id);

  $("scale").textContent = C.demoScale;

  async function render() {
    const [settings, usage, state] = await Promise.all([S.getSettings(), S.getUsage(), S.getState()]);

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

    const budgetMin = S.budgetMin(settings);
    const usedMin = state.wasteVirtual / 60;
    const left = Math.round(budgetMin - usedMin);
    const over = usedMin >= budgetMin;
    $("budget").textContent = !over ? `残り ${Math.max(0, left)}分 / ${budgetMin}分` : `${Math.round(usedMin - budgetMin)}分 オーバー / ${budgetMin}分`;
    $("budget").classList.toggle("over", over);
    $("budget-fill").style.width = `${budgetMin > 0 ? Math.min(100, (usedMin / budgetMin) * 100) : 100}%`;

    const pct = Math.min(100, (state.degradeSec / C.adAfterSec) * 100);
    $("meter-fill").style.width = `${pct}%`;
    $("level").textContent = pct >= 100 ? "限界ライン：未来の自分が待っています" : pct > 0 ? `世界の色あせ度 ${Math.round(pct)}%` : "世界は鮮やかです";

    $("waste").textContent = `${Math.round(usage.wasteSec / 60)}分`;
    $("study").textContent = `${Math.round(usage.studySec / 60)}分`;
    $("invested").textContent = `${usage.invested}回`;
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
    render();
  });
  $("open-dashboard").addEventListener("click", () => chrome.runtime.openOptionsPage());

  // 開いている YouTube タブで最新の content script が動いているか確認する
  async function checkTab() {
    const warn = $("tab-warning");
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https:\/\/(www|m)\.youtube\.com\//.test(tab.url || "")) return; // YouTube 以外では何もしない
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
