// オーバーレイ（Shadow DOM 内）の CSS。YouTube 側の CSS とは干渉しない。
(() => {
  globalThis.DOPA.OVERLAY_CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif; }

/* 画面全体の色あせ・ぼかし。自分たちの UI はこの上に置くので劣化しない */
.layer {
  position: fixed; inset: 0; pointer-events: none;
  transition: backdrop-filter 2s ease, -webkit-backdrop-filter 2s ease;
}

/* 見すぎた未来の自分（亡霊画像） */
.ghost {
  position: fixed; pointer-events: none; opacity: 0;
  object-fit: contain; transition: opacity 2s ease;
}

/* 反実仮想メッセージ */
.msg {
  position: fixed; left: 50%; bottom: 32px; transform: translateX(-50%);
  max-width: min(90vw, 560px); padding: 10px 18px; border-radius: 999px;
  background: rgba(20, 20, 20, 0.78); color: #f2f2f2; font-size: 15px; line-height: 1.5;
  text-align: center; pointer-events: none; opacity: 0; transition: opacity 1.2s ease;
}
.msg.show { opacity: 1; }

/* ===== 解除の儀式 ===== */
/* 劣化中だけ左下に出るボタン（右側は各サイトのいいね・コメントのボタンと重なるので避ける） */
.unlock-btn {
  position: fixed; left: 20px; bottom: 84px; pointer-events: auto;
  padding: 10px 16px; border: 0; border-radius: 999px; cursor: pointer;
  background: rgba(255, 255, 255, 0.94); color: #1d1b16; font-size: 14px; font-weight: 700;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
}
.unlock-btn:hover { background: #fff; }
/* 深呼吸画面：点滅や揺れは使わず、静かな暗幕とカウントダウンだけ */
.breath {
  position: fixed; inset: 0; pointer-events: auto;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  background: rgba(10, 14, 20, 0.92); color: #f2f2f2; text-align: center;
  animation: fade-in 0.4s ease;
}
.breath-msg { margin: 0; font-size: 22px; }
.breath-count { margin: 0; font-size: 72px; font-weight: 700; line-height: 1; }
.breath-sub { margin: 0; font-size: 14px; color: #b8c0cc; }
.unlock-btn[hidden], .breath[hidden] { display: none; }

/* ===== 自由視聴時間の設定 ===== */
.budget-ask[hidden], .budget-dock[hidden], .budget-panel[hidden] { display: none; }
/* サイトを開いたとき */
.budget-ask {
  position: fixed; inset: 0; pointer-events: auto;
  display: flex; align-items: center; justify-content: center;
  background: rgba(10, 14, 20, 0.72); animation: fade-in 0.3s ease;
}
.budget-card {
  width: min(92vw, 440px); padding: 24px; border-radius: 16px; background: #fff; color: #1d1b16;
  display: flex; flex-direction: column; gap: 14px; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.4);
}
.budget-card h2 { margin: 0; font-size: 20px; line-height: 1.4; }
.budget-card p { margin: 0; font-size: 13px; line-height: 1.6; color: #555; }
.budget-choices { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 8px; }
.budget-choices button, .budget-steps button {
  padding: 10px 4px; border: 1px solid #ccc; border-radius: 10px; background: #fff; color: #1d1b16;
  font-size: 14px; font-weight: 600; cursor: pointer;
}
.budget-choices button[aria-pressed="true"] { border-color: #065fd4; background: #065fd4; color: #fff; }
.budget-ok {
  padding: 12px 18px; border: 0; border-radius: 999px; background: #065fd4; color: #fff;
  font-size: 15px; font-weight: 700; cursor: pointer;
}
.budget-ok:disabled { opacity: 0.45; cursor: default; }
.budget-card .budget-error, .budget-panel .budget-error { color: #b3261e; font-size: 12px; }
.budget-error:empty { display: none; }
.budget-ask button:focus-visible, .budget-dock button:focus-visible { outline: 3px solid #ffb02e; outline-offset: 2px; }
/* 視聴中：左下の「残り◯分」。解除ボタン（bottom: 84px）の上に置く */
.budget-dock {
  position: fixed; left: 20px; bottom: 136px; pointer-events: none;
  display: flex; flex-direction: column; align-items: flex-start; gap: 8px;
}
.budget-pill {
  pointer-events: auto; padding: 8px 14px; border: 0; border-radius: 999px; cursor: pointer;
  background: rgba(20, 20, 20, 0.78); color: #f2f2f2; font-size: 13px; font-weight: 600;
}
.budget-pill:hover { background: rgba(20, 20, 20, 0.95); }
.budget-pill.over { background: #b3261e; }
.budget-panel {
  pointer-events: auto; width: 260px; padding: 14px; border-radius: 14px; background: #fff; color: #1d1b16;
  display: flex; flex-direction: column; gap: 10px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
}
.budget-panel p { margin: 0; font-size: 13px; }
.budget-draft { font-size: 16px; font-weight: 700; }
.budget-steps { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }

/* ===== 偽広告 ===== */
.ad-backdrop {
  position: fixed; inset: 0; pointer-events: auto;
  background: rgba(0, 0, 0, 0.45);
  display: flex; align-items: center; justify-content: center;
  animation: fade-in 0.4s ease;
}
@keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }

.ad {
  position: relative; width: min(92vw, 620px);
  display: grid; grid-template-columns: 220px 1fr;
  background: #fff; color: #0f0f0f; border-radius: 14px; overflow: hidden;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.4);
}
@media (max-width: 560px) { .ad { grid-template-columns: 1fr; } .ad-media { height: 160px; } }

.ad-media { background: #f4f1ea; display: flex; align-items: center; justify-content: center; }
.ad-media img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ad-media img.sepia { filter: sepia(0.8) contrast(0.95); }

.ad-body { padding: 22px 22px 18px; display: flex; flex-direction: column; gap: 10px; }
.ad-badge {
  align-self: flex-start; font-size: 12px; font-weight: 700; color: #3a3a3a;
  background: #ffd84d; padding: 2px 8px; border-radius: 4px;
}
.ad h2 { margin: 0; font-size: 19px; line-height: 1.45; }
.ad p { margin: 0; font-size: 14px; line-height: 1.6; color: #3d3d3d; }
.ad .ad-waste { font-size: 13px; color: #b3261e; font-weight: 600; }

.ad-cta {
  margin-top: 6px; border: 0; border-radius: 999px; padding: 12px 18px;
  background: #065fd4; color: #fff; font-size: 15px; font-weight: 700; cursor: pointer;
}
.ad-cta:hover { background: #0552b5; }
.ad-more { font-size: 12px; color: #065fd4; text-decoration: underline; cursor: pointer; align-self: flex-start; background: none; border: 0; padding: 0; }

.ad-close {
  position: absolute; top: 8px; right: 8px; width: 28px; height: 28px;
  border-radius: 50%; border: 0; background: rgba(0, 0, 0, 0.55); color: #fff;
  font-size: 13px; line-height: 28px; text-align: center; cursor: pointer;
  transition: top 0.25s ease, right 0.25s ease, bottom 0.25s ease, left 0.25s ease;
}
.ad-close:disabled { cursor: default; background: rgba(0, 0, 0, 0.3); }
.ad-close.tiny {
  width: 14px; height: 14px; line-height: 14px; font-size: 10px; top: 4px; right: 4px;
  background: rgba(0, 0, 0, 0.25);
}
.ad-root.is-light.leaving { opacity: 0; transform: translateY(12px); transition: opacity 0.3s ease, transform 0.3s ease; }

/* 操作ブロック用の透明な面（Cookie・動画広告風） */
.ad-blocker { position: fixed; inset: 0; pointer-events: auto; }
.ad-blocker.dim { background: rgba(0, 0, 0, 0.35); animation: fade-in 0.4s ease; }

/* ---- 動画広告風 ---- */
.preroll { position: fixed; overflow: hidden; background: #000; color: #fff; border-radius: 8px; animation: fade-in 0.3s ease; }
.preroll-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.preroll-bg.sepia { filter: sepia(0.8); }
.preroll-shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,0.15) 30%, rgba(0,0,0,0.8)); }
.preroll-label { position: absolute; top: 10px; left: 12px; font-size: 12px; background: rgba(0,0,0,0.6); padding: 3px 8px; border-radius: 4px; }
.preroll-copy { position: absolute; left: 16px; right: 16px; bottom: 124px; }
.preroll-copy h2 { margin: 0 0 6px; font-size: 18px; line-height: 1.4; }
.preroll-copy p { margin: 0; font-size: 13px; line-height: 1.6; opacity: 0.9; }
.preroll-cta { position: absolute; left: 16px; bottom: 16px; border: 0; border-radius: 4px; padding: 9px 14px; background: #ffd84d; color: #222; font-weight: 700; font-size: 13px; cursor: pointer; max-width: calc(100% - 32px); }
.preroll-skip { position: absolute; right: 0; bottom: 70px; border: 1px solid rgba(255,255,255,0.5); border-right: 0; background: rgba(0,0,0,0.7); color: #fff; padding: 8px 14px; font-size: 13px; cursor: pointer; }
.preroll-skip:disabled { cursor: default; opacity: 0.85; }
.preroll-bar { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: rgba(255,255,255,0.25); }
.preroll-bar i { display: block; height: 100%; width: 0; background: #ffd84d; transition: width 5s linear; }

/* ---- ボタン位置シャッフル ---- */
.ad.shuffle { display: flex; flex-direction: column; gap: 10px; padding: 22px; width: min(92vw, 520px); }
.shuffle-head { display: flex; gap: 12px; align-items: flex-start; }
.shuffle-thumb { width: 72px; height: 72px; border-radius: 10px; object-fit: cover; flex: none; }
.shuffle-thumb.sepia { filter: sepia(0.8); }
.shuffle-head h2 { margin-top: 6px; font-size: 17px; }
.shuffle-grid { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 52px 52px; gap: 8px; margin-top: 6px; }
.shuffle-grid .cell { display: flex; align-items: center; justify-content: center; }
.shuffle-grid .ad-cta { margin: 0; width: 100%; font-size: 13px; padding: 10px; }
.shuffle-stay { border: 1px solid #ddd; background: #fafafa; color: #555; border-radius: 999px; padding: 9px 10px; font-size: 12px; cursor: pointer; width: 100%; }

/* ---- Cookie 同意バナー風 ---- */
.cookie {
  position: fixed; left: 0; right: 0; bottom: 0; background: #fff; color: #222;
  display: flex; gap: 20px; align-items: flex-end; justify-content: space-between; flex-wrap: wrap;
  padding: 20px max(20px, 4vw); box-shadow: 0 -8px 30px rgba(0,0,0,0.25);
  animation: slide-up 0.5s ease;
}
@keyframes slide-up { from { transform: translateY(100%); } to { transform: translateY(0); } }
.cookie-main { flex: 1 1 420px; }
.cookie h2 { margin: 0 0 6px; font-size: 16px; }
.cookie p { margin: 0; font-size: 13px; line-height: 1.7; color: #444; }
.cookie-settings { margin-top: 10px; display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.cookie-settings[hidden] { display: none; }
.cookie-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.cookie-actions .ad-cta { margin: 0; }
.cookie-manage, .cookie-reject { border: 1px solid #ccc; background: #fff; color: #333; border-radius: 999px; padding: 10px 14px; font-size: 13px; cursor: pointer; }
.cookie-reject { border: 0; text-decoration: underline; color: #888; font-size: 12px; padding: 4px; }
.cookie-reject[hidden] { display: none; }

/* ---- 当選おめでとう風 ---- */
.ad.lottery {
  display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px;
  padding: 26px 24px 18px; width: min(92vw, 460px);
  border: 4px solid #f5c542; background: linear-gradient(180deg, #fffbe6, #fff);
}
.lottery-ribbon { font-size: 20px; font-weight: 800; color: #c2410c; }
.lottery-sub { font-size: 12px !important; color: #888 !important; }
.ad.lottery h2 { font-size: 18px; }
.lottery-prize { background: #fff3c4; border: 2px dashed #f5c542; border-radius: 10px; padding: 10px 14px; font-weight: 700; font-size: 15px; }
.lottery-limit { font-size: 11px !important; color: #999 !important; }

/* ---- 時間の明細書（レシート風） ---- */
.receipt {
  width: min(92vw, 380px); max-height: 94vh; display: flex; flex-direction: column; gap: 12px;
  animation: receipt-print 1.2s ease-out;
}
@keyframes receipt-print { from { transform: translateY(100vh); } to { transform: translateY(0); } }
/* 下端のギザギザは、紙を切り取った形に見せるためのマスク */
.receipt-paper {
  min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 22px 20px 26px; background: #fffef9; color: #222;
  -webkit-mask: conic-gradient(from -45deg at 50% calc(100% - 1px), #0000, #000 1deg 89deg, #0000 90deg) 50% / 14px 100%;
  mask: conic-gradient(from -45deg at 50% calc(100% - 1px), #0000, #000 1deg 89deg, #0000 90deg) 50% / 14px 100%;
}
.receipt-paper h2 { margin: 0; font-size: 20px; text-align: center; letter-spacing: 0.2em; }
.receipt-paper p { margin: 0; font-size: 12px; line-height: 1.6; text-align: center; color: #555; }
.receipt-paper hr { margin: 10px 0; border: 0; border-top: 1px dashed #999; }
.receipt-row { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; line-height: 1.9; font-variant-numeric: tabular-nums; }
.receipt-row span:last-child { flex: none; }
.receipt-row.strong { font-weight: 700; }
.receipt-row.total { font-size: 18px; font-weight: 800; color: #b3261e; }
.receipt-actions { flex: none; display: flex; flex-direction: column; gap: 8px; }
.receipt-actions .ad-cta { margin: 0; font-size: 14px; text-wrap: balance; }
.receipt-stay { border: 0; border-radius: 999px; background: rgba(255, 255, 255, 0.9); color: #444; padding: 9px 14px; font-size: 13px; cursor: pointer; }

/* ---- 下から出るバナー ---- */
.banner {
  position: fixed; left: 50%; bottom: 0; transform: translateX(-50%); width: min(96vw, 520px);
  display: flex; align-items: center; gap: 10px; padding: 10px 28px 10px 10px;
  background: #fff; color: #222; border-radius: 12px 12px 0 0; box-shadow: 0 -6px 24px rgba(0,0,0,0.3);
  pointer-events: auto; animation: banner-up 0.6s ease;
}
@keyframes banner-up { from { transform: translate(-50%, 100%); } to { transform: translate(-50%, 0); } }
.ad-root.banner.leaving { transform: translate(-50%, 12px); }
.banner-thumb { width: 56px; height: 56px; border-radius: 8px; object-fit: cover; flex: none; }
.banner-thumb.sepia { filter: sepia(0.8); }
.banner-text { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.banner-text .ad-badge { font-size: 10px; padding: 0 5px; }
.banner-text strong { font-size: 14px; }
.banner-text small { font-size: 11px; color: #777; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.banner-cta { border: 0; border-radius: 999px; background: #065fd4; color: #fff; padding: 8px 14px; font-weight: 700; cursor: pointer; }

/* ---- プッシュ通知風 ---- */
.toast {
  position: fixed; top: 16px; right: 16px; width: min(92vw, 340px);
  background: rgba(250, 250, 250, 0.97); color: #222; border-radius: 14px; padding: 12px 14px;
  box-shadow: 0 10px 30px rgba(0,0,0,0.3); pointer-events: auto; animation: toast-in 0.5s ease;
}
@keyframes toast-in { from { transform: translateX(120%); } to { transform: translateX(0); } }
.toast-head { display: flex; gap: 6px; align-items: center; font-size: 12px; color: #666; }
.toast-head b { color: #222; }
.toast p { margin: 6px 0 10px; font-size: 14px; line-height: 1.5; }
.toast-actions { display: flex; gap: 8px; justify-content: flex-end; }
.toast-actions button { border: 0; border-radius: 8px; padding: 6px 12px; font-size: 13px; cursor: pointer; }
.toast-open { background: #065fd4; color: #fff; font-weight: 700; }
.toast-later { background: #eee; color: #333; }

/* ---- チャットウィジェット風 ---- */
.chat {
  position: fixed; right: 16px; bottom: 16px; width: min(92vw, 300px);
  background: #fff; color: #222; border-radius: 16px; overflow: hidden;
  box-shadow: 0 10px 30px rgba(0,0,0,0.3); pointer-events: auto; animation: banner-up-r 0.5s ease;
}
@keyframes banner-up-r { from { transform: translateY(30px); opacity: 0; } to { transform: none; opacity: 1; } }
.chat-head { display: flex; gap: 10px; align-items: center; padding: 10px 12px; background: #065fd4; color: #fff; }
.chat-head small { display: block; font-size: 11px; opacity: 0.85; }
.chat-avatar { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; background: #fff; }
.chat-avatar.sepia { filter: sepia(0.8); }
.chat-log { padding: 12px; display: flex; flex-direction: column; gap: 6px; min-height: 52px; }
.bubble { align-self: flex-start; background: #f0f2f5; border-radius: 14px 14px 14px 4px; padding: 8px 12px; font-size: 13px; line-height: 1.5; max-width: 90%; }
.bubble.typing { display: flex; gap: 4px; }
.bubble.typing i { width: 6px; height: 6px; border-radius: 50%; background: #999; animation: dot 1.2s infinite ease-in-out; }
.bubble.typing i:nth-child(2) { animation-delay: 0.2s; }
.bubble.typing i:nth-child(3) { animation-delay: 0.4s; }
@keyframes dot { 0%, 80%, 100% { opacity: 0.3; } 40% { opacity: 1; } }
.chat-replies { display: flex; flex-direction: column; gap: 6px; padding: 0 12px 12px; }
.chat-replies[hidden] { display: none; }
.chat-replies button { border: 1px solid #065fd4; background: #fff; color: #065fd4; border-radius: 999px; padding: 7px 10px; font-size: 12px; cursor: pointer; text-align: left; }
.chat-replies .chat-go { background: #065fd4; color: #fff; }
.chat .ad-close.tiny { background: rgba(255,255,255,0.4); }
`;
})();
