// 効果検証用：友人から集めた書き出しファイル（JSON）を、全員分まとめた1つの CSV にする。
// 拡張機能には入れない（チーム側で使う道具）。Node.js だけで動く。
//
// 使い方：
//   node tools/merge-exports.js <JSON を集めたフォルダ> [出力する CSV の名前]
//   例）node tools/merge-exports.js ~/Downloads/dopa-data days.csv
//
// できる CSV：1人 × 1日 = 1行。同じ人が2回送ってきても、日付が重なる行は新しい方だけ残す。
const fs = require("fs");
const path = require("path");

const [dir, out = "days.csv"] = process.argv.slice(2);
if (!dir) {
  console.error("使い方: node tools/merge-exports.js <JSON を集めたフォルダ> [出力する CSV の名前]");
  process.exit(1);
}

// ---- 1. フォルダの JSON を全部読む ----
const files = fs.readdirSync(dir).filter((f) => /\.json$/i.test(f));
const exportsList = files
  .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))
  .sort((a, b) => a.exportedAt.localeCompare(b.exportedAt)); // 古い書き出しから順に（あとで新しい方で上書きするため）

// ---- 2. 「1人分のファイル × その中の日数」を、1日ずつの行に平らにする ----
const allRows = exportsList.flatMap((e) =>
  e.days.map((d, i) => ({
    participantId: e.participantId,
    codeVersion: e.codeVersion,
    // 書き出した日は、まだその日の途中（集計が途中）なので印を付ける
    partialDay: i === e.days.length - 1 ? 1 : 0,
    ...d
  }))
);

// ---- 3. 同じ人・同じ日が重なったら、新しい書き出しの方だけ残す ----
const byKey = new Map();
for (const r of allRows) byKey.set(`${r.participantId} ${r.date}`, r);
const rows = [...byKey.values()].sort((a, b) => a.participantId.localeCompare(b.participantId) || a.date.localeCompare(b.date));

// ---- 3.5 その日の終わりにアプリがオフだったかを、オン・オフの記録から順にたどる ----
// 「切っていた日」と「見なかった日」を見分けるため。オフのまま一度も動かなかった日は行そのものがないので、
// 前の行の appOffAtEnd が 1 なら、その間はオフだったと読む。記録を始める前の版の日は空欄にする
const latest = new Map(exportsList.map((e) => [e.participantId, e])); // 古い順なので、最後に残るのは新しい書き出し
for (const [id, e] of latest) {
  const days = rows.filter((r) => r.participantId === id && r.toggles);
  const first = days.flatMap((r) => r.toggles).find((t) => t.target === "app");
  let on = first ? !first.on : e.settings?.enabled !== false; // 最初の切り替えより前は、その逆の状態だった
  for (const r of days) {
    for (const t of r.toggles) if (t.target === "app") on = t.on;
    r.appOffAtEnd = on ? 0 : 1;
  }
}
const offCount = (d, isApp) => d.toggles?.filter((t) => !t.on && (t.target === "app") === isApp).length;

// ---- 4. CSV の列を決める（サイト・広告の形は、誰かのデータに出てきたものだけ列にする） ----
const union = (pick) => [...new Set(rows.flatMap((r) => Object.keys(pick(r) || {})))].sort();
const sites = union((r) => r.bySite);
const formats = union((r) => r.formats);
const hours = Array.from({ length: 24 }, (_, h) => h);
const BUDGET_COLS = ["firstMin", "finalMin", "opens", "upCount", "upMin", "downCount", "downMin", "netMin"];
const min = (sec) => Math.round(((sec || 0) / 60) * 10) / 10; // 秒 → 分（小数1桁）
// 視聴1回ずつの記録を、1日の数にまとめる（細かい分析は JSON の sessions を直接見る）
const LEVELS = [0, 1, 2, 3];
const HOWS = ["stopped", "leftTab", "invested", "disabled", "demoToggled", "unsure"];
const NOT_QUIT = ["disabled", "demoToggled", "unsure"]; // 設定を変えた・保留の動画へ移ったなどで区切れただけで、見るのをやめたとは限らない
const sessionCols = (d) => {
  const ss = d.sessions || [];
  const count = (f) => ss.filter(f).length;
  return [
    ss.length,
    ...LEVELS.map((lv) => count((s) => s.endLevel === lv && !NOT_QUIT.includes(s.how))), // どの段階でやめたか
    ...HOWS.map((h) => count((s) => s.how === h)), // どうやめたか
    count((s) => s.adShown) // 広告が出た視聴の数
  ];
};

const header = [
  "participantId", "codeVersion", "date", "partialDay",
  "wasteMin", "studyMin", "unsureMin", "invested", "adShown", "adDismissed", "unlocks", "stepsDone",
  "appOffCount", "siteOffCount", "appOffAtEnd",
  ...BUDGET_COLS.map((k) => `budget_${k}`),
  "sessions", ...LEVELS.map((lv) => `end_lv${lv}`), ...HOWS.map((h) => `how_${h}`), "sessions_adShown",
  ...sites.map((k) => `site_${k}_min`),
  ...formats.flatMap((k) => [`ad_${k}_shown`, `ad_${k}_go`]),
  ...hours.map((h) => `h${h}_min`)
];
const lines = rows.map((d) => [
  d.participantId, d.codeVersion, d.date, d.partialDay,
  min(d.wasteSec), min(d.studySec), d.unsureSec == null ? "" : min(d.unsureSec), d.invested, d.adShown, d.adDismissed, d.unlocks, d.stepsDone,
  offCount(d, true), offCount(d, false), d.appOffAtEnd,
  ...BUDGET_COLS.map((k) => d.budget?.[k]), // 分・回数のまま（min() に通さない）。決めていない日は空欄
  ...sessionCols(d),
  ...sites.map((k) => min(d.bySite?.[k])),
  ...formats.flatMap((k) => [d.formats?.[k]?.shown ?? 0, d.formats?.[k]?.go ?? 0]),
  ...hours.map((h) => min(d.hourly?.[h]))
]);

// カンマ・改行・" を含む値は "…" で囲み、中の " は "" に変える（CSV のルール）
const cell = (v) => {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = [header, ...lines].map((r) => r.map(cell).join(",")).join("\r\n");

// 先頭の ﻿（BOM）は、Excel で開いたときに日本語や記号が文字化けしないための目印
fs.writeFileSync(out, "﻿" + csv);
const people = new Set(rows.map((r) => r.participantId)).size;
console.log(`${files.length} ファイル → ${people} 人・${rows.length} 行を ${out} に書き出しました`);
