// 5秒オンボーディング：目標カードを1枚押すだけで、学習先・学習キーワードまでまとめて決まる。
// カードの部品は shared/goal-picker.js（設定画面と共通）。
(async () => {
  const C = globalThis.DOPA_CONFIG;
  const S = globalThis.DOPA_STORE;
  const G = globalThis.DOPA_GOALS;
  const $ = (sel) => document.querySelector(sel);

  // 今は30分固定（あとで「1日1回ポップアップで選ぶ」方式にする予定）
  const budget = C.defaultSettings.dailyBudgetMin;
  $("#budget-note").textContent = `1日${budget}分までは、ショート動画も普通に見られます。`;

  G.mount($("#goal-picker"), {
    onPick: async (patch) => {
      await S.saveSettings({ ...patch, onboarded: true });
      showDone(patch);
    }
  });

  function showDone(patch) {
    $("#step-pick").hidden = true;
    $("#step-done").hidden = false;
    $("#done-title").textContent = `「${patch.goal}」を応援します`;
    $("#done-budget").textContent = `1日${budget}分までは、いつも通り見られます。`;
    $("#done-url").textContent = `広告の「行く」を押すと、${G.describe(patch.studyUrl)} が開きます。`;
  }

  $("#btn-close").addEventListener("click", () => window.close());
  $("#btn-options").addEventListener("click", () => chrome.runtime.openOptionsPage());
})();
