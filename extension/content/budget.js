// 演出担当：自由視聴時間を決める画面（サイトを開いたとき）と、視聴中に変える左下のボタン。
// ここは表示だけ。保存と記録は main.js 経由で service worker が行う。
(() => {
  const DOPA = globalThis.DOPA;
  const C = globalThis.DOPA_CONFIG;

  let askEl, dock, pill, panel;
  let handlers = {};
  let asking = false;
  let saving = false;
  let chosen = 0; // 開いたときの画面で選んでいる時間
  let current = 0; // 今有効な時間
  let draft = 0; // 視聴中のパネルで、決定前の時間

  const $ = (el, sel) => el.querySelector(sel);
  const signed = (min) => `${min > 0 ? "＋" : "−"}${Math.abs(min)}分`;

  function build() {
    if (askEl) return;
    askEl = document.createElement("div");
    askEl.className = "budget-ask";
    askEl.hidden = true;
    askEl.innerHTML = `
      <div class="budget-card" role="dialog" aria-modal="true" aria-label="今日の自由視聴時間">
        <h2></h2>
        <p class="budget-used"></p>
        <div class="budget-choices"></div>
        <p class="budget-error" role="alert"></p>
        <button type="button" class="budget-ok"></button>
      </div>`;
    $(askEl, ".budget-ok").addEventListener("click", submitAsk);

    dock = document.createElement("div");
    dock.className = "budget-dock";
    dock.hidden = true;
    dock.innerHTML = `
      <div class="budget-panel" role="group" aria-label="今日の自由視聴時間を変更" hidden>
        <p>今日の自由視聴時間（全サイト合計）</p>
        <p class="budget-draft" aria-live="polite"></p>
        <div class="budget-steps"></div>
        <p class="budget-error" role="alert"></p>
        <button type="button" class="budget-ok">この時間に変更</button>
      </div>
      <button type="button" class="budget-pill" aria-expanded="false"></button>`;
    panel = $(dock, ".budget-panel");
    pill = $(dock, ".budget-pill");
    for (const step of C.budgetSteps) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = `${step > 0 ? "＋" : "−"}${Math.abs(step)}`;
      b.setAttribute("aria-label", signed(step));
      b.addEventListener("click", () => {
        draft = Math.max(0, Math.min(C.budgetMaxMin, draft + step));
        renderDraft();
      });
      $(panel, ".budget-steps").append(b);
    }
    pill.addEventListener("click", () => togglePanel(panel.hidden));
    $(panel, ".budget-ok").addEventListener("click", submitChange);

    // ここでのキー操作が、サイト側のショートカット（スペースで再生など）に伝わらないようにする
    for (const el of [askEl, dock]) {
      for (const type of ["keydown", "keyup", "keypress"]) el.addEventListener(type, (e) => e.stopPropagation());
    }
  }

  function mount() {
    build();
    DOPA.overlay.mount(dock);
    DOPA.overlay.mount(askEl);
  }

  // ---- 開いたとき ----
  function renderChoices() {
    for (const b of askEl.querySelectorAll(".budget-choices button")) b.setAttribute("aria-pressed", String(Number(b.dataset.min) === chosen));
    $(askEl, ".budget-ok").textContent = `今日は合計${chosen}分にする`;
  }

  function ask({ label, min, usedSec }) {
    mount();
    asking = true;
    chosen = min;
    dock.hidden = true;
    const used = Math.round(usedSec / 60);
    $(askEl, "h2").textContent = "今日は合計で何分見る？";
    $(askEl, ".budget-used").textContent = `${label} を開きました。全サイト合計で、今日はすでに${used}分見ています（今の設定：${min}分）。`;
    $(askEl, ".budget-error").textContent = "";
    const options = [...new Set([...C.budgetOptions, min])].sort((a, b) => a - b);
    $(askEl, ".budget-choices").replaceChildren(
      ...options.map((m) => {
        const b = document.createElement("button");
        b.type = "button";
        b.dataset.min = m;
        b.textContent = `${m}分`;
        b.addEventListener("click", () => {
          chosen = m;
          renderChoices();
        });
        return b;
      })
    );
    renderChoices();
    askEl.hidden = false;
    $(askEl, ".budget-ok").focus();
  }

  // 保存中の二重押しを防ぎ、失敗したら画面を残してもう一度押せるようにする
  async function save(el, fn) {
    if (saving) return false;
    saving = true;
    $(el, ".budget-error").textContent = "";
    try {
      const ok = await fn();
      if (!ok) $(el, ".budget-error").textContent = "保存できませんでした。もう一度押してください。";
      return ok;
    } finally {
      saving = false;
    }
  }

  async function submitAsk() {
    if (!(await save(askEl, () => handlers.onSet(chosen)))) return;
    asking = false;
    askEl.hidden = true;
  }

  // ---- 視聴中 ----
  function renderDraft() {
    const diff = draft - current;
    $(panel, ".budget-draft").textContent = diff === 0 ? `${current}分` : `${current}分 → ${draft}分（${signed(diff)}）`;
    $(panel, ".budget-ok").disabled = diff === 0;
  }

  function togglePanel(open) {
    panel.hidden = !open;
    pill.setAttribute("aria-expanded", String(open));
    if (!open) return;
    draft = current;
    $(panel, ".budget-error").textContent = "";
    renderDraft();
  }

  async function submitChange() {
    if (await save(panel, () => handlers.onChange(draft))) togglePanel(false);
  }

  // main.js が毎秒呼ぶ
  function update({ show, min, usedSec }) {
    mount();
    if (!show) return hide();
    if (min !== current) {
      current = min;
      if (!panel.hidden) renderDraft(); // 別のタブで変わったとき
    }
    const left = min * 60 - usedSec;
    const over = left <= 0;
    pill.textContent = over ? `⏱ ${Math.floor(-left / 60)}分オーバー / ${min}分` : `⏱ 残り${Math.ceil(left / 60)}分 / ${min}分`;
    pill.classList.toggle("over", over);
    dock.hidden = false;
  }

  function hide() {
    if (!askEl) return;
    asking = false;
    askEl.hidden = true;
    dock.hidden = true;
    togglePanel(false);
  }

  DOPA.budgetUi = { init: (h) => (handlers = h || {}), ask, update, hide, isAsking: () => asking };
})();
