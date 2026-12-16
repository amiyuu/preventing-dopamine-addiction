// 広告・通知に表示する文言。
// 選んだ目標と「もっと自分ごとにする」の入力から、テンプレートで作る。
// content script・service worker・options 共通。
const DOPA_COPY = (() => {
  const C = globalThis.DOPA_CONFIG;

  function build(s) {
    const goal = s.goal || "やりたいこと";
    const preset = C.goalPresets.find((p) => p.id === s.goalId);
    const past = s.pastEffort || "受験期に毎日机に向かっていた";
    return {
      personas: {
        future: {
          title: "あなたの理想の未来は、こんな姿ですか？",
          body: s.idealText || `「${goal}」にまっすぐ打ち込み、自信を持って前に進んでいる自分。`
        },
        past: {
          title: `${past}過去の自分が、今のあなたを見たら何と言いますか？`,
          body: `あの頃の自分は、今日の「${goal}」の続きを楽しみにしていたはずです。`
        },
        over: {
          title: "このまま見続けた、1年後のあなたです。",
          body: `「${goal}」は手つかずのまま。スクロールする指だけが速くなっています。`
        }
      },
      nudges: [
        `「${goal}」、今日はまだ始まっていません`,
        "次の動画、本当に今見たいですか？",
        "未来のあなたから、不在着信が1件あります",
        "5分だけ離れると、世界の色が戻ります",
        "過去のあなたが、少し心配しています"
      ],
      dismissLabels: ["いいえ、未来はいりません", "時間を差し出して見続ける", "理想は明日の自分に任せる", "あと1本だけ（本日12回目）"],
      nextSteps: [
        { text: `「${goal}」の教材を開くだけ`, minutes: 2 },
        { text: `「${goal}」を5分だけやる`, minutes: 5 },
        { text: "今日やることを1行メモする", minutes: 1 }
      ],
      // 選んだ目標に専用の単位があればそれを、なければ共通の単位を使う
      units: preset?.units?.length ? preset.units : C.counterfactualUnits
    };
  }

  return { build };
})();

globalThis.DOPA_COPY = DOPA_COPY;
