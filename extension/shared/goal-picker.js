// 目標カード（歓迎ページと設定画面で共通の部品）。
// カードを並べ、資格・試験／その他のように ask がある目標は一言だけ入力してもらい、
// 決まったら onPick に「保存する設定（目標・学習先・キーワード）」を渡す。保存は呼び出し側がする。
const DOPA_GOALS = (() => {
  const C = globalThis.DOPA_CONFIG;
  const find = (id) => C.goalPresets.find((p) => p.id === id);

  // 入力された言葉を埋め込んだ Google 検索の URL を作る（例：「基本情報」→ 基本情報 過去問 の検索結果）
  function searchUrl(template, text) {
    const q = template.replace("{q}", () => text);
    return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  }

  // プリセットと入力から、保存する設定を作る
  function settingsFor(preset, customGoal = "") {
    const goal = customGoal || preset.label;
    // searchTemplate がある目標は検索 URL、ない目標は決まった URL
    const studyUrl = preset.searchTemplate ? searchUrl(preset.searchTemplate, customGoal) : preset.studyUrl;
    // 入力した言葉（例：基本情報）も、動画タイトルに含まれていたら学習扱いにする
    const studyKeywords = [preset.studyKeywords, customGoal].filter(Boolean).join(", ");
    return { goalId: preset.id, goal, studyUrl, studyKeywords };
  }

  // 「広告の『行く』で何が開くか」を人が読める形にする。URL から作るので、手で書き換えた URL でも正しく出る
  function describe(studyUrl) {
    let u;
    try {
      u = new URL(studyUrl);
    } catch {
      return "";
    }
    if (u.hostname === "www.google.com" && u.pathname === "/search") return `「${u.searchParams.get("q")}」の検索結果`;
    return u.hostname;
  }

  function mount(root, { selectedId = null, onPick }) {
    root.innerHTML = "";

    const grid = document.createElement("div");
    grid.className = "goals";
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
      grid.appendChild(btn);
    }

    // ask がある目標を押したときだけ出る、一言の入力欄
    const form = document.createElement("form");
    form.className = "other";
    form.hidden = true;
    const input = document.createElement("input");
    input.maxLength = 40;
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.textContent = "これにする";
    form.append(input, submit);
    root.append(grid, form);

    // 今の目標のカードに印を付ける（設定画面で「いまの目標」が分かるように）
    function select(id) {
      for (const btn of grid.querySelectorAll(".goal")) {
        const on = btn.dataset.id === id;
        btn.classList.toggle("selected", on);
        btn.setAttribute("aria-pressed", String(on)); // 画面読み上げにも「選択中」を伝える
      }
    }
    select(selectedId);

    let asking = null; // いま入力欄を出している目標
    grid.addEventListener("click", (e) => {
      const btn = e.target.closest(".goal");
      if (!btn) return;
      const preset = find(btn.dataset.id);
      if (preset.ask) {
        asking = preset;
        input.placeholder = preset.ask;
        input.value = "";
        form.hidden = false;
        input.focus();
        return;
      }
      form.hidden = true;
      select(preset.id);
      onPick(settingsFor(preset));
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || !asking) return;
      form.hidden = true;
      select(asking.id);
      onPick(settingsFor(asking, text));
    });

    return { select };
  }

  return { find, settingsFor, describe, mount };
})();

globalThis.DOPA_GOALS = DOPA_GOALS;
