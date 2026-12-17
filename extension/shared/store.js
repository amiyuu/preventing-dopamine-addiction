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

  // 数えるもの。普段の分は usage の直下、デモ用倍速モードの分は usage.demo に、同じ形で分けて入れる
  const emptyCounters = () => ({
    wasteSec: 0,
    studySec: 0,
    unsureSec: 0, // 保留（学習か暇つぶしか決められない）・判定待ちの動画を見ていた秒数。制限には使わない
    invested: 0, // 偽広告から学習先へ飛んだ回数
    adShown: 0,
    adDismissed: 0,
    unlocks: 0, // 解除の儀式（深呼吸して元に戻す）をした回数
    hourly: Array(24).fill(0), // 時間帯ごとの暇つぶし秒数
    bySite: {}, // サイトごとの暇つぶし秒数 { "youtube-shorts": 120, "tiktok": 30 }
    views: {}, // 見た本数 { "youtube-shorts": 42 }。1本ずつ URL が変わる Shorts だけ数える
    formats: {}, // 広告フォーマットごとの { shown, go, dismissed, ignored }
    stepsDone: [], // 今日達成した「小さな一歩」の文言
    events: [] // { at, type, detail }
  });

  const emptyUsage = () => ({
    date: todayStr(),
    ...emptyCounters(),
    demo: null, // デモ中の分（emptyCounters と同じ形）。履歴にも書き出しにも入れない
    // 今日の自由視聴時間と、その変更の記録。デモ用倍速モードの分は demoMin / demo: true に分ける
    //   log: { at, type, site, demo } ＋ set / change には { from, to, usedSec }
    //     open … タブでサイトを新しく開いた ／ set … 開いたときに時間を決めた ／ change … 見始めてから変えた
    budget: { min: null, demoMin: null, log: [] },
    sessions: [], // 視聴1回ずつの記録 { start, end, site, maxLevel, endLevel, overBudget, adShown, how, demo }
    toggles: [] // オン・オフの記録 { at, target, on, demo }。target は "app"（全体）か、サイトの id（targets の id）
  });

  // 画面に出す集計。デモ中はデモの分だけ、普段は普段の分だけを見せる
  const usageView = (usage, demo) => (demo ? { ...usage, ...emptyCounters(), ...(usage.demo || {}) } : usage);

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
    const s = { ...C.defaultSettings, ...(d[K.settings] || {}) };
    for (const k of C.legacySettings) delete s[k];
    return s;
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

  // 今日より前の日の集計。履歴へ移すのは次に記録が届いたときなので、
  // まだ移っていない日（最後に使った日）が usage に残っていれば、それも足す
  async function getPastDays() {
    const d = await chrome.storage.local.get([K.history, K.usage]);
    const history = d[K.history] || [];
    const last = d[K.usage];
    if (!last?.date || last.date === todayStr() || history.some((day) => day.date === last.date)) return history;
    return [...history, { ...emptyUsage(), ...last }];
  }

  // デモ用倍速モードの状態は別のキーに置く（デモで遊んだ分が、普段の残り時間や色あせに混ざらないように）
  const stateKey = (demo) => demo ? K.demoState : K.state;
  async function getState(demo = false) {
    const key = stateKey(demo);
    const d = await chrome.storage.local.get(key);
    const s = d[key];
    return s && s.date === todayStr() ? { ...emptyState(), ...s } : emptyState();
  }

  async function saveState(state, demo = false) {
    await chrome.storage.local.set({ [stateKey(demo)]: state });
  }

  // popup の「劣化をリセット」はデモ中だけ出す。消すのもデモの状態だけ（普段の制限を戻す抜け道にしない）
  async function resetState(demo = true) {
    const s = { ...emptyState(), resetAt: Date.now() };
    await saveState(s, demo);
    return s;
  }

  // 設定画面で決めた自由視聴時間の初期値（分）。長くする変更は from の日から有効
  function configuredBudgetMin(s) {
    const p = s.pendingBudget;
    if (p && p.from <= todayStr()) return p.min;
    return s.dailyBudgetMin ?? C.defaultSettings.dailyBudgetMin;
  }
  // 今日実際に使う値。今日サイト上で決めた値（usage.budget）があれば優先し、なければ初期値
  function budgetMin(s, usage) {
    const b = usage?.date === todayStr() ? usage.budget : null;
    return s.demoMode ? (b?.demoMin ?? C.demoBudgetMin) : (b?.min ?? configuredBudgetMin(s));
  }

  // URL → サイトの id（youtube / tiktok / x / instagram）。監視対象外なら null
  function siteGroup(url) {
    try {
      const { hostname } = new URL(url);
      return C.siteGroups.find((g) => g.hosts.includes(hostname))?.id ?? null;
    } catch {
      return null;
    }
  }

  // 1日分の変更記録を集計する。その日最初の set は「最初の設定」なので、増減には数えない
  function budgetSummary(budget, demo = false) {
    const log = (budget?.log || []).filter((e) => !!e.demo === !!demo);
    const tally = () => ({ count: 0, upCount: 0, upMin: 0, downCount: 0, downMin: 0 });
    const r = { opens: 0, setMins: [], watching: tally(), reopen: tally(), netMin: 0 };
    let decided = false;
    for (const e of log) {
      if (e.type === "open") {
        r.opens += 1;
        continue;
      }
      if (e.type === "set") r.setMins.push(e.to);
      const initial = e.type === "set" && !decided;
      decided = true;
      const diff = e.to - e.from;
      if (initial || diff === 0) continue;
      const t = e.type === "set" ? r.reopen : r.watching;
      t.count += 1;
      if (diff > 0) {
        t.upCount += 1;
        t.upMin += diff;
      } else {
        t.downCount += 1;
        t.downMin -= diff;
      }
      r.netMin += diff;
    }
    return r;
  }

  // 自由視聴時間を超えた分から決まる劣化の下限（これより下には回復しない）
  //   自由時間内は 0（普通に見られる）。超えたら overFloorBaseSec（段階1の始まり）＋ 超えた時間 × overFloorRatio、最大で限界ライン
  function degradeFloor(wasteVirtualSec, budgetMinutes) {
    const over = wasteVirtualSec - budgetMinutes * 60;
    if (over <= 0) return 0;
    return Math.min(C.adAfterSec, C.overFloorBaseSec + over * C.overFloorRatio);
  }

  // 今日より前の累計。days は最初に記録した日から昨日までの日数（見なかった日も含めるので、1日あたりを多く見積もらない）
  function pastTotal(pastDays) {
    const days = pastDays.filter((d) => d?.date && d.date < todayStr());
    if (!days.length) return { days: 0, wasteSec: 0 };
    const first = days.map((d) => d.date).sort()[0];
    const at = (s) => {
      const [y, m, d] = s.split("-").map(Number);
      return new Date(y, m - 1, d);
    };
    return {
      days: Math.round((at(todayStr()) - at(first)) / 86400000),
      wasteSec: days.reduce((sum, d) => sum + (Number(d.wasteSec) || 0), 0)
    };
  }

  // 時間の明細書（レシート風の広告）に載せる数字。counts は今日の { wasteSec, bySite, views }、past は pastTotal の結果
  // 明細の足し算が合うように、1行ずつ秒に丸めてから合計する
  function receiptData(counts, past, hourlyWage) {
    const lines = [];
    for (const t of C.targets) {
      const sec = Math.round(counts.bySite?.[t.id] || 0);
      if (sec > 0) lines.push({ label: t.label, sec, count: counts.views?.[t.id] || 0 });
    }
    const listed = lines.reduce((sum, l) => sum + l.sec, 0);
    const rest = Math.round(counts.wasteSec || 0) - listed;
    if (rest > C.targets.length) lines.push({ label: "その他", sec: rest, count: 0 }); // サイト別に数える前の版の分（丸めのずれは無視）
    const todaySec = lines.reduce((sum, l) => sum + l.sec, 0);
    const pastSec = Math.round(past.wasteSec);
    const totalSec = pastSec + todaySec;
    const days = past.days + 1; // 今日を含む
    const wage = Number(hourlyWage) > 0 ? Number(hourlyWage) : C.defaultSettings.hourlyWage;
    const yen = (sec) => Math.round((sec / 3600) * wage);
    const yearSec = days >= C.receipt.projectionMinDays ? (totalSec / days) * 365 : null;
    return {
      lines, wage, days, todaySec, pastSec, totalSec, yearSec,
      todayYen: yen(todaySec),
      totalYen: yen(totalSec),
      yearYen: yearSec == null ? null : yen(yearSec)
    };
  }

  const tomorrowStr = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return todayStr(d);
  };

  return { pastTotal, receiptData, budgetMin, budgetSummary, siteGroup, configuredBudgetMin, degradeFloor, tomorrowStr, todayStr, emptyCounters, emptyUsage, usageView, emptyState, getSettings, saveSettings, getUsage, getRawUsage, getHistory, getPastDays, getState, saveState, resetState, stateKey };
})();

globalThis.DOPA_STORE = DOPA_STORE;
