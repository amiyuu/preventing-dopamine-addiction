// バックグラウンド（service worker）
// 役割：
//   - 集計（usage / history）の唯一の書き込み役
//   - タイトル群の学習/暇つぶし判定（通常動画はルール判定、Shorts はキーワード判定。どちらも端末内だけで行う）
//   - 偽広告から学習先への遷移
importScripts("../shared/config.js", "../shared/store.js", "../shared/copy.js", "../shared/classifier.js");

const C = DOPA_CONFIG;
const S = DOPA_STORE;
const K = C.storageKeys;

// ===== 初期化 =====
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const settings = await S.getSettings();
  await chrome.storage.local.set({ [K.settings]: settings }); // getSettings が昔の項目（API キーなど）を捨てているので、ここで端末からも消える
  await chrome.storage.local.remove(C.legacyStorageKeys);
  // 初めて入れたときは、設定画面ではなく5秒で終わる歓迎ページを開く
  if (reason === "install" && !settings.onboarded) chrome.tabs.create({ url: chrome.runtime.getURL("welcome/welcome.html") });
});

// ===== 集計の書き込み（直列化して競合を防ぐ） =====
let queue = Promise.resolve();

function mutateUsage(fn) {
  const run = queue.then(async () => {
    let usage = await S.getRawUsage();
    if (!usage || usage.date !== S.todayStr()) {
      if (usage) await archive(usage);
      usage = S.emptyUsage();
    }
    usage = { ...S.emptyUsage(), ...usage };
    fn(usage);
    await chrome.storage.local.set({ [K.usage]: usage });
    return usage;
  });
  queue = run.catch((e) => console.error("[Dopa Guard] usage update failed", e));
  return run;
}

// 数える先。デモ用倍速モードの分は usage.demo に分け、普段の集計に混ぜない
const counters = (usage, demo) => (demo ? (usage.demo ||= S.emptyCounters()) : usage);

async function archive(raw) {
  // 古い版（develop の usage.js 形式など）で保存されたデータでも欠けた項目を 0 で補う
  const usage = { ...S.emptyUsage(), ...raw };
  const history = await S.getHistory();
  // 効果検証の書き出し用に、解除の回数・自由視聴時間の記録・その日のイベントも履歴に残す
  const { date, wasteSec, studySec, unsureSec, invested, adShown, adDismissed, hourly, bySite, views, formats, stepsDone, budget, unlocks, events, sessions, toggles } = usage;
  history.push({ date, wasteSec, studySec, unsureSec, invested, adShown, adDismissed, hourly, bySite, views, formats, stepsDone, budget, unlocks, events, sessions, toggles });
  // 古い日から消す。何日分残すかは config.js で決める
  await chrome.storage.local.set({ [K.history]: history.slice(-C.historyKeepDays) });
}

function pushEvent(usage, type, detail) {
  usage.events.push({ at: Date.now(), type, detail: detail ?? null });
  if (usage.events.length > C.eventsPerDay) usage.events = usage.events.slice(-C.eventsPerDay);
}

// ===== オン・オフの記録 =====
// popup と設定画面のどちらで変えても拾えるように、設定の変化そのものを見て記録する
chrome.storage.onChanged.addListener((changes, area) => {
  const ch = area === "local" ? changes[K.settings] : null;
  if (!ch?.newValue) return;
  const before = { ...C.defaultSettings, ...ch.oldValue };
  const after = { ...C.defaultSettings, ...ch.newValue };
  const at = Date.now();
  const list = [];
  const add = (target, on) => list.push({ at, target, on, demo: !!after.demoMode });
  if (!!before.enabled !== !!after.enabled) add("app", !!after.enabled);
  const wasOff = new Set(before.disabledSiteIds || []);
  const isOff = new Set(after.disabledSiteIds || []);
  for (const t of C.targets) if (wasOff.has(t.id) !== isOff.has(t.id)) add(t.id, !isOff.has(t.id));
  if (!list.length) return;
  mutateUsage((u) => {
    u.toggles = [...(u.toggles || []), ...list].slice(-C.togglesPerDay);
  }).catch(() => {}); // 失敗は mutateUsage の中でログに出している
});

// ===== 判定 =====
const splitWords = (t) => (t || "").toLowerCase().split(/[\s、,，・/]+/).filter((w) => w.length >= 2);

// Shorts 用
function localJudge(titles, s) {
  const goalWords = splitWords(s.goal);
  const myWords = splitWords(s.studyKeywords);
  let study = 0;
  let waste = 0;
  for (const raw of titles) {
    const t = raw.toLowerCase();
    if (goalWords.some((w) => t.includes(w))) study += 2;
    if (myWords.some((w) => t.includes(w))) study += 3;
    study += C.keywords.study.filter((k) => t.includes(k)).length;
    waste += C.keywords.waste.filter((k) => t.includes(k)).length;
  }
  // 学習と言える手がかり（目標・学習キーワード）がなければ暇つぶし扱い。
  // （以前は通常動画の同点を「学習」に倒していたため、娯楽動画の多くが数えられず色も戻っていた）
  const label = study > waste ? "study" : "waste";
  return { label, reason: `キーワード判定（学習${study} / 暇つぶし${waste}）` };
}

// 通常動画：ルールで判定する（決めきれないときは保留＝介入しない）
async function judgeWatch(meta) {
  const s = await S.getSettings();
  const r = DOPA_CLASSIFIER.classify(meta, { studyKeywords: splitWords(s.studyKeywords) });
  const result = { label: r.label, reason: r.reasons.join("、") || "手がかりなし", source: "rules" };
  return result;
}

async function judgeShorts(titles) {
  const s = await S.getSettings();
  return { ...localJudge(titles, s), source: "local" };
}

const clip = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

// ===== 離脱検知（視聴中だったタブが閉じられた） =====
async function markWatching(tabId) {
  const d = await chrome.storage.session.get("watching");
  const watching = d.watching || {};
  watching[tabId] = Date.now();
  await chrome.storage.session.set({ watching });
}

// ===== 「タブでサイトを新しく開いた」の検知 =====
// タブごとに今いるサイトを覚えておく。再読み込みやサイト内の移動では数えず、
// 別のサイトへ移ったら忘れるので、同じタブで戻ってきたときは新しく1回と数える
const openKey = (tabId) => `open:${tabId}`;

chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== "complete") return;
  const key = openKey(tabId);
  const rec = (await chrome.storage.session.get(key))[key];
  // 監視対象外のページでは tab.url が読めない（権限がない）ので、その場合も「離れた」とみなす
  if (rec && S.siteGroup(tab.url) !== rec.site) await chrome.storage.session.remove(key);
});

function pushBudgetLog(usage, entry) {
  usage.budget.log.push({ at: Date.now(), ...entry });
  if (usage.budget.log.length > 500) usage.budget.log = usage.budget.log.slice(-500);
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await chrome.storage.session.remove(openKey(tabId));
  const d = await chrome.storage.session.get("watching");
  const watching = d.watching || {};
  const at = watching[tabId];
  if (!at) return;
  delete watching[tabId];
  await chrome.storage.session.set({ watching });
  if (Date.now() - at < 60 * 1000) {
    const { demoMode } = await S.getSettings();
    await mutateUsage((u) => pushEvent(counters(u, demoMode), "tabClosed"));
  }
});

// ===== メッセージ =====
const handlers = {
  async track(msg) {
    const waste = Math.max(0, Math.min(3600, Number(msg.waste) || 0));
    const study = Math.max(0, Math.min(3600, Number(msg.study) || 0));
    const unsure = Math.max(0, Math.min(3600, Number(msg.unsure) || 0));
    const hour = Number.isInteger(msg.hour) && msg.hour >= 0 && msg.hour < 24 ? msg.hour : new Date().getHours();
    // サイト別の内訳（targets にある id だけ受け付ける）
    const sites = msg.sites && typeof msg.sites === "object" ? msg.sites : {};
    const views = msg.views && typeof msg.views === "object" ? msg.views : {}; // 見た本数（Shorts だけ）
    await mutateUsage((usage) => {
      const u = counters(usage, msg.demo);
      u.wasteSec += waste;
      u.studySec += study;
      u.unsureSec = (u.unsureSec || 0) + unsure;
      // 古い版のデータで項目がなくても足せるように
      u.hourly[hour] += waste;
      u.bySite ||= {};
      u.views ||= {};
      for (const t of C.targets) {
        const sec = Math.max(0, Math.min(3600, Number(sites[t.id]) || 0));
        if (sec > 0) u.bySite[t.id] = (u.bySite[t.id] || 0) + sec;
        const n = Math.max(0, Math.min(3600, Math.floor(Number(views[t.id]) || 0)));
        if (n > 0) u.views[t.id] = (u.views[t.id] || 0) + n;
      }
    });
    return { ok: true };
  },

  async event(msg) {
    const type = String(msg.event);
    const d = msg.detail && typeof msg.detail === "object" ? msg.detail : {};
    const detail = {
      format: C.adFormats[d.format] ? d.format : null,
      persona: ["future", "past", "over"].includes(d.persona) ? d.persona : null,
      // 絵の段階は 1〜5 の整数だけ受け取る（それ以外は null）
      stage: Number.isInteger(d.stage) && d.stage >= 1 && d.stage <= 5 ? d.stage : null
    };
    const stat = { adShown: "shown", nudgeShown: "shown", invested: "go", adDismissed: "dismissed", nudgeDismissed: "dismissed", nudgeIgnored: "ignored" }[type];
    await mutateUsage((usage) => {
      const u = counters(usage, msg.demo);
      if (type === "invested") u.invested += 1;
      if (type === "adShown") u.adShown += 1;
      if (type === "adDismissed") u.adDismissed += 1;
      if (type === "unlocked") u.unlocks = (u.unlocks || 0) + 1;
      if (stat && detail.format) {
        const f = (u.formats[detail.format] ||= { shown: 0, go: 0, dismissed: 0, ignored: 0 });
        f[stat] += 1;
      }
      pushEvent(u, type, detail);
    });
    return { ok: true };
  },

  // 視聴1回ずつの記録（content/main.js の endSession から届く）。受け取った値はそのまま信用せず、形を確かめてから保存する
  async session(msg) {
    const s = msg.session && typeof msg.session === "object" ? msg.session : {};
    const level = (v) => (Number.isInteger(v) && v >= 0 && v < C.levels.length ? v : null);
    const rec = {
      start: Number(s.start) || 0,
      end: Number(s.end) || 0,
      site: C.targets.some((t) => t.id === s.site) ? s.site : null,
      maxLevel: level(s.maxLevel),
      endLevel: level(s.endLevel),
      overBudget: !!s.overBudget,
      adShown: !!s.adShown,
      how: ["stopped", "leftTab", "invested", "disabled", "demoToggled", "unsure"].includes(s.how) ? s.how : "stopped",
      demo: !!s.demo
    };
    if (!rec.start || rec.end < rec.start) return { ok: false };
    await mutateUsage((u) => {
      u.sessions ||= [];
      u.sessions.push(rec);
      if (u.sessions.length > C.sessionsPerDay) u.sessions = u.sessions.slice(-C.sessionsPerDay);
    });
    return { ok: true };
  },

  async heartbeat(msg, sender) {
    if (sender.tab?.id != null) await markWatching(sender.tab.id);
    return { ok: true };
  },

  // サイトを表示したとき。新しく開いたなら1回と数える。ask = 時間をまだ決めていない（再読み込みしても聞き直す）
  async siteOpen(msg, sender) {
    const site = S.siteGroup(sender.tab?.url || sender.url);
    if (!site || sender.tab?.id == null) return { ask: false };
    const key = openKey(sender.tab.id);
    const rec = (await chrome.storage.session.get(key))[key];
    if (rec?.site === site) return { ask: !rec.answered };
    await chrome.storage.session.set({ [key]: { site, answered: false } });
    const s = await S.getSettings();
    await mutateUsage((u) => pushBudgetLog(u, { type: "open", site, demo: !!s.demoMode }));
    return { ask: true };
  },

  // 今日の自由視聴時間を決める・変える（すぐ有効）。変更は必ずここを通して記録する
  async setBudget(msg, sender) {
    const site = S.siteGroup(sender.tab?.url || sender.url);
    const to = Number(msg.min);
    if (!site || !Number.isInteger(to) || to < 0 || to > C.budgetMaxMin) return { ok: false, error: "時間が正しくありません" };
    const type = msg.phase === "open" ? "set" : "change";
    const s = await S.getSettings();
    const demo = !!s.demoMode;
    const usedSec = Math.max(0, Math.round(Number(msg.usedSec) || 0));
    await mutateUsage((u) => {
      const from = S.budgetMin(s, u);
      if (type === "change" && from === to) return;
      u.budget = { ...u.budget, [demo ? "demoMin" : "min"]: to };
      pushBudgetLog(u, { type, site, demo, from, to, usedSec });
      pushEvent(counters(u, demo), type === "set" ? "budgetSet" : "budgetChanged", { from, to });
    });
    if (type === "set" && sender.tab?.id != null) await chrome.storage.session.set({ [openKey(sender.tab.id)]: { site, answered: true } });
    return { ok: true };
  },

  // デモのやり直し用：デモ中に変えた時間だけを元に戻す（記録は残す）
  async resetDemoBudget() {
    await mutateUsage((u) => {
      u.budget = { ...u.budget, demoMin: null };
    });
    return { ok: true };
  },

  judge(msg) {
    if (msg.kind === "shorts") return judgeShorts((msg.titles || []).map(String).slice(0, 10));
    const m = msg.meta || {};
    return judgeWatch({
      title: String(m.title || "").slice(0, 300),
      description: String(m.description || "").slice(0, 6000),
      category: typeof m.category === "string" ? m.category : null,
      hasGameCard: m.hasGameCard === true
    });
  },

  async goToStudy(msg, sender) {
    const s = await S.getSettings();
    const url = (s.studyUrl || "").trim();
    if (!/^https?:\/\//i.test(url) || sender.tab?.id == null) return { ok: false };
    await chrome.tabs.update(sender.tab.id, { url });
    return { ok: true };
  },

  async openOptions() {
    await chrome.runtime.openOptionsPage();
    return { ok: true };
  },

  async toggleStep(msg) {
    const text = clip(msg.text, 40);
    const { demoMode } = await S.getSettings();
    const usage = await mutateUsage((all) => {
      const u = counters(all, demoMode);
      const i = u.stepsDone.indexOf(text);
      if (i >= 0) u.stepsDone.splice(i, 1);
      else if (msg.done !== false) {
        u.stepsDone.push(text);
        pushEvent(u, "stepDone", null);
      }
    });
    return { ok: true, stepsDone: counters(usage, demoMode).stepsDone };
  }
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = handlers[msg?.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(msg, sender))
    .then(sendResponse)
    .catch((e) => {
      console.error(`[Dopa Guard] ${msg.type} failed`, e);
      sendResponse({ ok: false, error: String(e.message || e) });
    });
  return true; // 非同期で sendResponse する
});
