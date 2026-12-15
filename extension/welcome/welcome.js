// 5秒オンボーディング：目標カードを1枚押すだけで、学習先・学習キーワードまでまとめて決まる。
(async () => {
  const C = globalThis.DOPA_CONFIG;
  const S = globalThis.DOPA_STORE;
  const $ = (sel) => document.querySelector(sel);

  // 今は30分固定（あとで「1日1回ポップアップで選ぶ」方式にする予定）
  const budget = C.defaultSettings.dailyBudgetMin;
  $("#budget-note").textContent = `1日${budget}分までは、ショート動画も普通に見られます。`;

  // ---- 目標カードを並べる（中身は config.js の goalPresets） ----
  const list = $("#goals");
  for (const p of C.goalPresets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "goal";
    btn.dataset.id = p.id;
    const emoji = document.createElement("span");
    emoji.className = "emoji";
    emoji.textContent = p.emoji;
    const label = document.createElement("span");
    label.textContent = p.label;
    btn.append(emoji, label);
    list.appendChild(btn);
  }

  // カード1枚ずつではなく、親の #goals で1回だけクリックを受け取る
  list.addEventListener("click", (e) => {
    const btn = e.target.closest(".goal");
    if (!btn) return;
    if (btn.dataset.id === "other") {
      $("#other-form").hidden = false;
      $("#other-goal").focus();
      return;
    }
    choose(btn.dataset.id);
  });

  $("#other-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("#other-goal").value.trim();
    if (text) choose("other", text);
  });

  // ---- 選んだ目標を保存する ----
  async function choose(id, customGoal = "") {
    const preset = C.goalPresets.find((p) => p.id === id);
    if (!preset) return;
    const goal = customGoal || preset.label;
    await S.saveSettings({
      goalId: preset.id,
      goal,
      studyUrl: preset.studyUrl,
      studyKeywords: preset.studyKeywords,
      onboarded: true
    });
    showDone(goal, preset);
  }

  function showDone(goal, preset) {
    $("#step-pick").hidden = true;
    $("#step-done").hidden = false;
    $("#done-title").textContent = `「${goal}」を応援します`;
    $("#done-budget").textContent = `1日${budget}分までは、いつも通り見られます。`;
    $("#done-url").textContent = preset.studyUrl
      ? `広告の「行く」を押すと、${new URL(preset.studyUrl).hostname} が開きます。`
      : "広告の「行く」で開くページは、詳しい設定で決められます。";
  }

  $("#btn-close").addEventListener("click", () => window.close());
  $("#btn-options").addEventListener("click", () => chrome.runtime.openOptionsPage());
})();
