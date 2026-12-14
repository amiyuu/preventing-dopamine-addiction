// chrome.storage の読み書きヘルパー（全コンテキスト共通）。
// 書き込みの担当：
//   settings … options / popup
//   usage, history … service worker のみ（競合を避けるため content はメッセージで依頼）
//   state … content script（表示中のタブだけが書く）
const DOPA_STORE = (() => {
  const C = globalThis.DOPA_CONFIG;
  const K = C.storageKeys;

  const pad = (n) => String(n).padStart(2, "0");
  const todayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  const emptyUsage = () => ({
    date: todayStr(),
    wasteSec: 0,
    studySec: 0,
    invested: 0, // 偽広告から学習先へ飛んだ回数
    adShown: 0,
    adDismissed: 0,
    unlocks: 0, // 解除の儀式（深呼吸して元に戻す）をした回数
    hourly: Array(24).fill(0), // 時間帯ごとの暇つぶし秒数
    bySite: {}, // サイトごとの暇つぶし秒数 { "youtube-shorts": 120, "tiktok": 30 }
    formats: {}, // 広告フォーマットごとの { shown, go, dismissed, ignored }
    stepsDone: [], // 今日達成した「小さな一歩」の文言
    events: [], // { at, type, detail }
    lastCoaching: null // { at, text, source }
  });

  const emptyState = () => ({
    date: todayStr(),
    degradeSec: 0,
    wasteVirtual: 0, // 今日の暇つぶし時間（デモ倍率込み）
    nextAdAt: C.adAfterSec,
    nextNudgeAt: C.levels[1].afterSec,
    lastWasteAt: 0, // 最後に暇つぶし視聴していた時刻（回復の猶予の基準）
    unlockUntil: 0, // 解除の儀式で劣化を止めている期限（ミリ秒）。全タブ共通
    updatedAt: Date.now(),
    resetAt: 0
  });

  async function getSettings() {
    const d = await chrome.storage.local.get(K.settings);
    return { ...C.defaultSettings, ...(d[K.settings] || {}) };
  }

  async function saveSettings(patch) {
    const next = { ...(await getSettings()), ...patch };
    await chrome.storage.local.set({ [K.settings]: next });
    return next;
  }

  // 今日の集計。日付が変わっていれば空の集計を返す（読み取り専用）
  async function getUsage() {
    const d = await chrome.storage.local.get(K.usage);
    const u = d[K.usage];
    return u && u.date === todayStr() ? { ...emptyUsage(), ...u } : emptyUsage();
  }

  async function getRawUsage() {
    const d = await chrome.storage.local.get(K.usage);
    return d[K.usage] || null;
  }

  async function getHistory() {
    const d = await chrome.storage.local.get(K.history);
    return d[K.history] || [];
  }

  async function getState() {
    const d = await chrome.storage.local.get(K.state);
    const s = d[K.state];
    return s && s.date === todayStr() ? { ...emptyState(), ...s } : emptyState();
  }

  async function saveState(state) {
    await chrome.storage.local.set({ [K.state]: state });
  }

  async function resetState() {
    const s = { ...emptyState(), resetAt: Date.now() };
    await saveState(s);
    return s;
  }

  // 今日有効な自由視聴時間（分）。ゆるめる変更は from の日から有効
  function configuredBudgetMin(s) {
    const p = s.pendingBudget;
    if (p && p.from <= todayStr()) return p.min;
    return s.dailyBudgetMin ?? C.defaultSettings.dailyBudgetMin;
  }
  // 実際に使う値（デモ用倍速モード中は短い自由時間）
  function budgetMin(s) {
    return s.demoMode ? C.demoBudgetMin : configuredBudgetMin(s);
  }

  // 自由視聴時間を超えた分から決まる劣化の下限（これより下には回復しない）
  //   自由時間内は 0（普通に見られる）。超えたら overFloorBaseSec（ほぼ白黒）＋ 超えた時間 × overFloorRatio、最大で限界ライン
  function degradeFloor(wasteVirtualSec, budgetMinutes) {
    const over = wasteVirtualSec - budgetMinutes * 60;
    if (over <= 0) return 0;
    return Math.min(C.adAfterSec, C.overFloorBaseSec + over * C.overFloorRatio);
  }

  const tomorrowStr = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return todayStr(d);
  };

  async function getPack() {
    const d = await chrome.storage.local.get(K.pack);
    return d[K.pack] || null;
  }

  return { budgetMin, configuredBudgetMin, degradeFloor, tomorrowStr, getPack, todayStr, emptyUsage, emptyState, getSettings, saveSettings, getUsage, getRawUsage, getHistory, getState, saveState, resetState };
})();

globalThis.DOPA_STORE = DOPA_STORE;
