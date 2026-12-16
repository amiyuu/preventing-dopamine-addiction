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
    const preset = C.goalPresets.find((p) => p.id === btn.dataset.id);
    // ask がある目標（資格・試験／その他）は、一言だけ入力してもらってから保存する
    if (preset?.ask) {
      askingId = preset.id;
      $("#ask-text").placeholder = preset.ask;
      $("#ask-text").value = "";
      $("#ask-form").hidden = false;
      $("#ask-text").focus();
      return;
    }
    choose(btn.dataset.id);
  });

  let askingId = null; // いま入力欄を出している目標の id
  $("#ask-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("#ask-text").value.trim();
    if (text && askingId) choose(askingId, text);
  });

  // 入力された言葉を埋め込んだ Google 検索の URL を作る（例：「基本情報」→ 基本情報 過去問 の検索結果）
  function searchUrl(template, text) {
    const q = template.replace("{q}", () => text);
    return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  }

  // ---- 選んだ目標を保存する ----
  async function choose(id, customGoal = "") {
    const preset = C.goalPresets.find((p) => p.id === id);
    if (!preset) return;
    const goal = customGoal || preset.label;
    // searchTemplate がある目標は検索 URL、ない目標は決まった URL
    const studyUrl = preset.searchTemplate ? searchUrl(preset.searchTemplate, customGoal) : preset.studyUrl;
    // 入力した言葉（例：基本情報）も、動画タイトルに含まれていたら学習扱いにする
    const studyKeywords = [preset.studyKeywords, customGoal].filter(Boolean).join(", ");
    await S.saveSettings({ goalId: preset.id, goal, studyUrl, studyKeywords, onboarded: true });
    showDone(goal, preset, studyUrl);
  }

  function showDone(goal, preset, studyUrl) {
    $("#step-pick").hidden = true;
    $("#step-done").hidden = false;
    $("#done-title").textContent = `「${goal}」を応援します`;
    $("#done-budget").textContent = `1日${budget}分までは、いつも通り見られます。`;
    $("#done-url").textContent = preset.searchTemplate
      ? `広告の「行く」を押すと、「${preset.searchTemplate.replace("{q}", () => goal)}」の検索結果が開きます。`
      : `広告の「行く」を押すと、${new URL(studyUrl).hostname} が開きます。`;
  }

  $("#btn-close").addEventListener("click", () => window.close());
  $("#btn-options").addEventListener("click", () => chrome.runtime.openOptionsPage());
})();
