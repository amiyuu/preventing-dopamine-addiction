// YouTube 通常動画を「学習 / 暇つぶし / 保留」に分ける判定器（端末内で完結。通信はしない）。
//   1. 登録した学習キーワードがタイトルにある → 学習
//   2. 概要欄にゲーム枠がある               → 暇つぶし
//   3. どちらもない → カテゴリ・タイトル・ハッシュタグの点数制。はっきりしなければ "unsure"（保留）
(() => {
  const RULES = {
    studyAt: 2, // この点以上なら学習
    wasteAt: -1, // この点以下なら暇つぶし。間は保留

    category: {
      Education: 3,
      "Science & Technology": 1,
      "Howto & Style": -1,
      "News & Politics": 1,
      "Nonprofits": 1,
      "Activism": 0,
      "People & Blogs": -1,
      "Travel & Events": -2,
      "Autos & Vehicles": -2,
      Entertainment: -2,
      "Film & Animation": -3,
      "Pets & Animals": -3,
      Music: -3,
      Sports: -3,
      Comedy: -4,
      Gaming: -4
    },

    // タイトル：同じ組の語が何個あっても1回だけ数える
    titleStudyStrong: { point: 3, re: /講義|授業|講座|入門|チュートリアル|演習|過去問|試験|検定|資格|簿記|宅建|基本情報|応用情報|toeic|toefl|ielts|英検|数学|物理|化学|統計学|古文|英文法|プログラミング|unity|tutorial|lecture|course/i },
    titleStudyWeak: { point: 1, re: /解説|勉強|対策|基礎|初心者|問題|攻略|わかる|わかりやすい|作り方|作る方法|how to|explained|learn/i },
    titleWaste: { point: -3, re: /実況|切り抜き|ドッキリ|歌ってみた|踊ってみた|雑談|大食い|モッパン|爆笑|コント|漫才|神回|ネタバレ|反応集|vlog|prank|funny|reaction/i },

    titleTrivia: { point: -2, re: /ゆっくり解説|雑学/ }, // 教養と娯楽の中間。学習に倒さず保留へ寄せる

    // ハッシュタグ：投稿者が自由に付けられるので弱めに見る（#vtuber は学習系 VTuber がいるので入れない）
    tagStudy: { point: 1, re: /^(勉強|数学|物理|化学|英語|プログラミング|python|簿記.*|toeic.*|資格|統計学|高校.*)$/i },
    tagWaste: { point: -2, re: /^(.*実況|.*切り抜き|雑談|お笑い|コント|漫才|ドッキリ|大食い|モッパン|.*vlog|歌ってみた|踊ってみた|shorts|apex.*|minecraft|マイクラ)$/i }
  };

  // タイトルと概要欄から # を拾う（関連動画のタグは混ぜない。「＃1～12」のような番号は除く）
  function hashtags(text) {
    const tags = text.match(/(?:^|\s)[#＃][^\s#＃、。,()（）【】]+/g) || [];
    return [...new Set(tags.map((t) => t.trim().slice(1).toLowerCase()))].filter((t) => !/^\d/.test(t) && !t.includes("/"));
  }

  // meta: { title, description, category, hasGameCard }
  // user: { studyKeywords: [] } 本人が「学習」と登録した語
  function classify(meta, user = {}) {
    const title = meta.title || "";
    const mine = (user.studyKeywords || []).find((w) => w && title.toLowerCase().includes(w.toLowerCase()));
    if (mine) return { label: "study", score: null, reasons: [`登録キーワード「${mine}」`] };

    if (meta.hasGameCard) return { label: "waste", score: null, reasons: ["ゲーム枠あり"] };

    let score = 0;
    const reasons = [];
    const add = (point, why) => {
      if (!point) return;
      score += point;
      reasons.push(`${why} ${point > 0 ? "+" : ""}${point}`);
    };

    add(RULES.category[meta.category], `カテゴリ ${meta.category}`);
    for (const key of ["titleStudyStrong", "titleStudyWeak", "titleWaste", "titleTrivia"]) {
      const hit = title.match(RULES[key].re);
      if (hit) add(RULES[key].point, `タイトル「${hit[0]}」`);
    }
    const tags = hashtags(`${title}\n${meta.description || ""}`);
    for (const key of ["tagStudy", "tagWaste"]) {
      const hit = tags.find((t) => RULES[key].re.test(t));
      if (hit) add(RULES[key].point, `#${hit}`);
    }

    const label = score >= RULES.studyAt ? "study" : score <= RULES.wasteAt ? "waste" : "unsure";
    return { label, score, reasons };
  }

  globalThis.DOPA_CLASSIFIER = { classify, RULES };
})();
