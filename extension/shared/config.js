// 拡張機能全体で共有する設定値。
// content script・popup・options からは <script> / manifest の js 配列で読み込み、
// service worker からは importScripts で読み込む（ES modules を使わない構成）。
const DOPA_CONFIG = {
  // コードの版。content script を変えたら上げる。
  // popup はディスクの最新を、YouTube タブの content script は「拡張機能を↻した時点」のものを読むので、
  // 両者がずれていたら「拡張機能の再読み込みが必要」と popup で警告する
  codeVersion: "1.0.0-test5",
  // 監視対象。kind によって判定の初期値が変わる
  //   shorts: 判定前は「暇つぶし」扱い（介入する）。タイトルをキーワードでまとめて判定する
  //   watch : 判定前は「不明」扱い（介入しない＝学習を邪魔しない）。shared/classifier.js で判定する
  //   feed  : タイトル判定はせず、常に「暇つぶし」扱い（TikTok・X・Instagram）。
  //           動画がなくても、スクロールなどの操作がある間は見ているとみなす（feedIdleSec）
  // popup でチェックを外したサイト（settings.disabledSiteIds）は監視しない
  targets: [
    { id: "youtube-shorts", label: "YouTube Shorts", pattern: "^https://(www|m)\\.youtube\\.com/shorts/", kind: "shorts" },
    { id: "youtube-watch", label: "YouTube 動画", pattern: "^https://(www|m)\\.youtube\\.com/watch", kind: "watch" },
    { id: "tiktok", label: "TikTok", pattern: "^https://www\\.tiktok\\.com/", kind: "feed" },
    { id: "x", label: "X", pattern: "^https://(x|twitter)\\.com/", kind: "feed" },
    { id: "instagram", label: "Instagram", pattern: "^https://www\\.instagram\\.com/", kind: "feed" }
  ],
  // 「サイトを開いた回数」を数える単位。YouTube は Shorts も通常動画もトップも同じ1つのサイトとして扱う
  siteGroups: [
    { id: "youtube", label: "YouTube", hosts: ["www.youtube.com", "m.youtube.com"], targetIds: ["youtube-shorts", "youtube-watch"] },
    { id: "tiktok", label: "TikTok", hosts: ["www.tiktok.com"], targetIds: ["tiktok"] },
    { id: "x", label: "X", hosts: ["x.com", "twitter.com"], targetIds: ["x"] },
    { id: "instagram", label: "Instagram", hosts: ["www.instagram.com"], targetIds: ["instagram"] }
  ],
  // feed のサイトで、最後の操作（スクロール・クリック・キー）からこの秒数たつと「見ていない」とみなす
  feedIdleSec: 20,

  // 解除の儀式：劣化中に「深呼吸して元に戻す」を押すと、breathSec 秒の深呼吸画面のあと、
  // minutes 分だけ見た目の劣化と広告を止める。解除中も視聴時間は数え続けるので、
  // 解除が終わると、その間に進んだぶんの劣化に戻る（デモ用倍速モードでは時間も倍速）
  unlock: { minutes: 3, breathSec: 5 },

  // 劣化の段階（劣化ポイント[秒] → 見た目・音）。段階の間は線形補間する。
  // 揺れ・点滅は使わない（光過敏・映像酔い対策）
  // lowpass: 音の「こもり」。この周波数[Hz]より高い音をカットする（ローパスフィルタ）。
  //   20000 = 人の耳に聞こえる上限なので、実質なにもしない（元の音）。
  //   数字が小さいほど高い音が消えて、壁の向こう・水の中のような音になる
  levels: [
    { afterSec: 0, saturate: 1, blur: 0, ghost: 0, volume: 1, lowpass: 20000 },
    { afterSec: 3 * 60, saturate: 0.6, blur: 0, ghost: 0.03, volume: 0.8, lowpass: 5000 },
    { afterSec: 6 * 60, saturate: 0.3, blur: 0.8, ghost: 0.07, volume: 0.55, lowpass: 1500 },
    { afterSec: 9 * 60, saturate: 0.05, blur: 1.8, ghost: 0.12, volume: 0.35, lowpass: 500 },
  ],
  // ローパスフィルタを何段重ねるか。1段だと高い音を「ゆるやか」にしか削れない（1オクターブ上がるごとに約12dB）。
  // 2段で24dB、3段で36dB … と、重ねるほど「急な崖」のように削れて、はっきりこもる
  muffleStages: 3,
  // 偽広告が最初に出る劣化ポイント
  adAfterSec: 12 * 60,
  // × で閉じたあと、次に偽広告が出るまでの劣化ポイント
  adRepeatSec: 2 * 60,
  // 劣化が始まってから限界ラインまでの間、この劣化ポイントごとに「軽い広告」（通知・バナー等）を出す
  nudgeEverySec: 150,
  // 軽い広告が自動で消えるまでの秒数（実時間）
  nudgeAutoHideSec: 10,

  // 広告フォーマット（ダッシュボードの表示名）
  //   heavy: 限界ラインで出る。動画を止め、閉じるまで操作をブロック
  //   light: 劣化の途中で出る。動画は止めず、放っておくと消える
  adFormats: {
    interstitial: { label: "全画面ポップアップ", heavy: true },
    preroll: { label: "動画広告風（スキップまで5秒）", heavy: true },
    shuffle: { label: "ボタン位置シャッフル", heavy: true },
    cookie: { label: "Cookie 同意バナー風", heavy: true },
    lottery: { label: "当選おめでとう風", heavy: true },
    receipt: { label: "時間の明細書（レシート風）", heavy: true },
    banner: { label: "下から出るバナー", heavy: false },
    toast: { label: "プッシュ通知風", heavy: false },
    chat: { label: "チャットウィジェット風", heavy: false }
  },
  // 時間の明細書（レシート風の広告）
  //   projectionMinDays: 記録がこの日数に満たないうちは「このペースで1年」を出さない（数日分では当てにならないため）
  //   demoPast: デモ中に出す「前回までの累計」の見本。普段の記録をデモに混ぜないための仮の値で、画面にも見本と書く
  receipt: { projectionMinDays: 3, demoPast: { days: 17, wasteSec: 13 * 3600 + 19 * 60 } },
  // 見ていないとき、1秒あたりに回復する劣化ポイント（タブの開き直しで逃げられないよう控えめに）
  recoveryRate: 0.5,
  // 暇つぶしをやめてから回復が始まるまでの秒数（YouTube のトップで次の動画を探している間は回復しない）
  recoveryGraceSec: 90,
  // 1日の自由視聴時間（分）の選択肢。この時間までは普通に見られ、超えた分から劣化・広告が始まる
  budgetOptions: [0, 10, 15, 20, 30, 45, 60, 90, 120],
  // 視聴中に時間を変えるボタンの刻み（分）と、設定できる最大（分）
  budgetSteps: [-10, -5, 5, 10],
  budgetMaxMin: 240,
  // デモ用倍速モードでの自由視聴時間（分・倍率込み）。×10 なら実時間12秒
  demoBudgetMin: 2,
  // 自由視聴時間を超えたら、その日はこの劣化ポイントより下には戻らない。
  // 段階1の始まり（levels[1].afterSec）にそろえて、超えたあとは 1 → 2 → 3 と少しずつ強くする
  // （いきなり段階3にすると「どの段階で見るのをやめたか」を比べられないため）。
  // さらに 超えた時間 × overFloorRatio だけ下限が上がり、最大で限界ライン（広告）まで。
  // タブを閉じても・再読み込みしても・しばらく離れても戻らない。学習動画を見ている間だけ色が戻る
  overFloorBaseSec: 3 * 60,
  overFloorRatio: 0.5,
  // 通常動画のカテゴリがページに現れるのを待つ秒数（過ぎたらタイトルだけで判定）
  metaWaitSec: 5,
  // Shorts のタイトルをまとめて判定する間隔（秒）
  judgeIntervalSec: 60,
  // デモ用倍速モードの倍率（劣化・回復・判定間隔すべてに掛かる）
  demoScale: 10,
  // スワイプ（Shorts の切替）が速いほど劣化が速くなる
  swipe: { windowSec: 60, boostPerSwipe: 0.1, maxBoost: 2 },

  // Shorts の判定用キーワード（小文字で比較）。通常動画は classifier.js
  keywords: {
    study: [
      "講義", "解説", "勉強", "授業", "入門", "講座", "対策", "問題", "演習", "論文", "研究",
      "プログラミング", "数学", "物理", "化学", "英語", "英単語", "toeic", "toefl", "英検",
      "資格", "試験", "lecture", "tutorial", "course", "how to", "explained", "study with me",
      "作業用", "ポモドーロ", "python", "javascript", "統計", "経済"
    ],
    waste: [
      "#shorts", "切り抜き", "爆笑", "ドッキリ", "あるある", "歌ってみた", "踊ってみた",
      "ゲーム実況", "神回", "放送事故", "閲覧注意", "ガチャ", "モッパン", "vlog", "funny",
      "prank", "meme", "challenge", "reaction"
    ]
  },

  // 反実仮想（「今、◯◯分の時間が消えました」）の単位。選んだ目標に専用の単位があればそちらを使う（goalPresets の units）
  counterfactualUnits: [
    { unit: "英単語", counter: "個", perMinute: 3 },
    { unit: "問題集の問題", counter: "問", perMinute: 0.5 },
    { unit: "本", counter: "ページ", perMinute: 1 },
    { unit: "腕立て伏せ", counter: "回", perMinute: 15 }
  ],

  // 効果検証のために残すデータの量（unlimitedStorage で 10MB の上限をなくしてある）
  historyKeepDays: 365, // 1日ごとの集計を何日分残すか
  eventsPerDay: 300, // 1日に残すイベント（広告が出た・閉じた など）の数
  sessionsPerDay: 300, // 1日に残す視聴の記録の数
  togglesPerDay: 300, // 1日に残すオン・オフの記録の数
  sessionMinSec: 3, // これより短い視聴は記録しない（タブを切り替えた拍子に一瞬表示されただけ、など）
  sessionGapSec: 15, // 暇つぶし動画から何秒離れたら「1回の視聴が終わった」とみなすか

  // 5秒オンボーディングで選ぶ目標。選ぶと学習先・学習キーワード・反実仮想の単位がまとめて決まる
  //   ask がある目標は、押すと一言だけ入力してもらい、その言葉を searchTemplate の {q} に入れた Google 検索を飛ぶ先にする
  goalPresets: [
    {
      id: "english", emoji: "📘", label: "英語",
      studyUrl: "https://www.duolingo.com/",
      studyKeywords: "英語, English, TOEIC, 英単語, 英会話, リスニング",
      units: [{ unit: "英単語", counter: "個", perMinute: 3 }, { unit: "英文", counter: "文", perMinute: 1 }]
    },
    {
      id: "report", emoji: "🎓", label: "大学の課題・レポート",
      studyUrl: "https://docs.google.com/document/",
      studyKeywords: "講義, 授業, レポート, 解説, 論文",
      units: [{ unit: "レポート", counter: "文字", perMinute: 30 }, { unit: "論文", counter: "ページ", perMinute: 0.5 }]
    },
    {
      id: "exam", emoji: "📝", label: "資格・試験",
      ask: "どの資格・試験？ 例：基本情報、簿記2級、TOEIC",
      searchTemplate: "{q} 過去問",
      studyKeywords: "過去問, 資格, 試験対策, 解説",
      units: [{ unit: "過去問", counter: "問", perMinute: 0.5 }]
    },
    {
      id: "programming", emoji: "💻", label: "プログラミング",
      studyUrl: "https://atcoder.jp/",
      studyKeywords: "プログラミング, Python, JavaScript, アルゴリズム",
      units: [{ unit: "コード", counter: "行", perMinute: 2 }, { unit: "AtCoder の問題", counter: "問", perMinute: 0.1 }]
    },
    {
      id: "exercise", emoji: "💪", label: "運動",
      studyUrl: "https://www.mtgec.jp/wellness/sixpad/", // SIXPAD 公式サイト
      studyKeywords: "筋トレ, ストレッチ, トレーニング",
      units: [{ unit: "腕立て伏せ", counter: "回", perMinute: 15 }, { unit: "スクワット", counter: "回", perMinute: 20 }]
    },
    {
      id: "reading", emoji: "📖", label: "読書",
      studyUrl: "https://read.amazon.co.jp/",
      studyKeywords: "読書, 書評, 要約",
      units: [{ unit: "本", counter: "ページ", perMinute: 1 }]
    },
    {
      id: "other", emoji: "✏️", label: "その他",
      ask: "やりたいことを一言で 例：卒論、ギター",
      searchTemplate: "{q} やり方",
      studyKeywords: "",
      units: [] // 空なら counterfactualUnits を使う
    }
  ],

  defaultSettings: {
    enabled: true,
    onboarded: false,
    demoMode: false,
    goal: "",
    goalId: null, // 5秒オンボーディングで選んだ目標（goalPresets の id）
    studyUrl: "",
    idealText: "",
    pastEffort: "",
    studyKeywords: "", // 学習とみなすキーワード（動画タイトルと照合・カンマ区切り）
    dailyBudgetMin: 30, // 1日の自由視聴時間の初期値（分）。その日の値はサイトを開いたとき・視聴中に変えられる（usage.budget）
    pendingBudget: null, // 初期値を長くする変更は翌日から有効 { min, from: "YYYY-MM-DD" }
    hourlyWage: 1177, // 時間の明細書で、時間をお金に換算するときの時給（円）
    disabledSiteIds: [] // 監視しないサイトの id（targets の id）
  },

  // 昔の版（AI 連携があったころ）の設定項目と保存データ。API キーを含むので、読むときに捨て、更新時に端末からも消す
  legacySettings: ["apiKey", "aiProvider", "model", "shareActivity", "context"],
  legacyStorageKeys: ["dopa:pack"],

  // chrome.storage のキー
  storageKeys: {
    settings: "dopa:settings",
    usage: "dopa:usage", // 今日の集計（service worker だけが書き込む）
    history: "dopa:history", // 過去の日ごとの集計
    state: "dopa:state", // 劣化ポイントなど（content script が書き込む）
    demoState: "dopa:demoState" // デモ用倍速モード中の劣化ポイントなど。普段の state と混ぜない
  }
};

globalThis.DOPA_CONFIG = DOPA_CONFIG;
