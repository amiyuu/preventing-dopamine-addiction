// content script 共通の名前空間とメッセージ送信。
// 各ファイルは globalThis.DOPA.<モジュール名> に自分の機能を載せる（担当者ごとにファイルを分離）。
(() => {
  const DOPA = (globalThis.DOPA = globalThis.DOPA || {});

  // 拡張機能を再読み込みすると古い content script は chrome.runtime を失う
  DOPA.alive = () => {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  };

  DOPA.send = async (msg) => {
    if (!DOPA.alive()) return null;
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (e) {
      console.debug("[Dopa Guard] message failed:", msg.type, e);
      return null;
    }
  };

  DOPA.esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  DOPA.asset = (path) => chrome.runtime.getURL(path);
})();
