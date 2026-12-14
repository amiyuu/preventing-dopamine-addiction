// 演出担当：解除の儀式（develop の機能3を移植）。
// 劣化中だけ「深呼吸して元に戻す」ボタンを出し、押すと深呼吸画面で数秒待たせてから解除する。
// 解除の期限（state.unlockUntil）の管理と、解除中に何を止めるかは main.js が決める。
(() => {
  const DOPA = globalThis.DOPA;
  const C = globalThis.DOPA_CONFIG;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  let button, curtain, count;
  let handlers = {};
  let breathing = false;

  function build() {
    if (button) return;
    button = document.createElement("button");
    button.type = "button";
    button.className = "unlock-btn";
    button.textContent = "😮‍💨 深呼吸して元に戻す";
    button.hidden = true;
    button.addEventListener("click", start);

    curtain = document.createElement("div");
    curtain.className = "breath";
    curtain.hidden = true;
    curtain.innerHTML = `
      <p class="breath-msg">ゆっくり深呼吸…</p>
      <p class="breath-count"></p>
      <p class="breath-sub">終わったら、${C.unlock.minutes}分だけ元の画面に戻ります</p>`;
    count = curtain.querySelector(".breath-count");
  }

  function mount() {
    build();
    DOPA.overlay.mount(button);
    DOPA.overlay.mount(curtain);
  }

  async function start() {
    if (breathing) return;
    breathing = true;
    button.hidden = true;
    handlers.onStart?.();
    curtain.hidden = false;
    for (let i = C.unlock.breathSec; i >= 1; i--) {
      count.textContent = i;
      await sleep(1000);
    }
    curtain.hidden = true;
    try {
      // 解除の保存が終わるまで breathing のままにする（先に戻すと、その一瞬に劣化がかけ直されるため）
      await handlers.onDone?.();
    } finally {
      breathing = false;
    }
  }

  // main.js が毎秒呼ぶ。show = ボタンを出すかどうか
  function update({ show }) {
    mount();
    if (!breathing) button.hidden = !show;
  }

  function hide() {
    if (button) button.hidden = true;
  }

  DOPA.unlock = {
    init: (h) => (handlers = h || {}),
    update,
    hide,
    start,
    isBreathing: () => breathing
  };
})();
