export type CefrLevelCode = "A1" | "A2" | "B1" | "B2" | "C1" | "C2";

export interface SpeakingTargetWordItem {
  word: string;
  meaning?: string;
  turkish_meaning?: string;
  definition_en?: string;
  meanings?: Partial<Record<"tr" | "en" | "de" | "es" | "fr" | "it" | "ru", string>>;
  source?: "story" | "deck" | "level";
}

export interface LevelWordSeed {
  word: string;
  en: string;
  tr: string;
}

/**
 * Kullanıcının henüz hiç destesi/kelimesi yoksa aktif CEFR seviyesine
 * (`vocaship_target_level`) göre dinamik hedef kelime havuzu.
 */
export const LEVEL_SPEAKING_WORD_POOLS: Record<CefrLevelCode, LevelWordSeed[]> = {
  A1: [
    { word: "breakfast", en: "the first meal of the day", tr: "kahvaltı" },
    { word: "weather", en: "the condition of the sky and air", tr: "hava durumu" },
    { word: "neighbor", en: "a person who lives near you", tr: "komşu" },
    { word: "weekend", en: "Saturday and Sunday", tr: "hafta sonu" },
    { word: "morning", en: "the early part of the day", tr: "sabah" },
    { word: "kitchen", en: "the room where you cook food", tr: "mutfak" },
    { word: "market", en: "a place where you buy food or goods", tr: "pazar, market" },
    { word: "friend", en: "a person you like and know well", tr: "arkadaş" },
    { word: "travel", en: "to go from one place to another", tr: "seyahat etmek" },
    { word: "music", en: "pleasant sounds made by instruments or voices", tr: "müzik" },
    { word: "library", en: "a place where you borrow books", tr: "kütüphane" },
    { word: "holiday", en: "a special day or time away from work", tr: "tatil" },
    { word: "healthy", en: "feeling well and not sick", tr: "sağlıklı" },
    { word: "movie", en: "a story shown on a screen", tr: "film" },
    { word: "ticket", en: "a card or paper to enter a bus, train, or event", tr: "bilet" },
    { word: "dinner", en: "the main meal eaten in the evening", tr: "akşam yemeği" },
    { word: "garden", en: "an area with flowers, grass, or trees", tr: "bahçe" },
    { word: "picture", en: "a photo or drawing", tr: "resim, fotoğraf" },
    { word: "window", en: "an opening in a wall with glass", tr: "pencere" },
    { word: "favorite", en: "liked more than all others", tr: "en sevilen" },
  ],
  A2: [
    { word: "schedule", en: "a plan of times and activities", tr: "program, çizelge" },
    { word: "promise", en: "to say you will definitely do something", tr: "söz vermek" },
    { word: "journey", en: "a long trip from one place to another", tr: "yolculuk" },
    { word: "explain", en: "to make something clear and easy to understand", tr: "açıklamak" },
    { word: "opinion", en: "what you think or feel about something", tr: "fikir, görüş" },
    { word: "comfortable", en: "relaxed and pleasant to use or wear", tr: "rahat" },
    { word: "invite", en: "to ask someone to come to an event", tr: "davet etmek" },
    { word: "advice", en: "helpful suggestions about what to do", tr: "tavsiye" },
    { word: "improve", en: "to become better than before", tr: "geliştirmek, iyileştirmek" },
    { word: "remember", en: "to keep something in your memory", tr: "hatırlamak" },
    { word: "crowd", en: "a large group of people together", tr: "kalabalık" },
    { word: "prepare", en: "to get ready for something", tr: "hazırlamak, hazırlanmak" },
    { word: "curious", en: "wanting to know or learn more", tr: "meraklı" },
    { word: "polite", en: "showing good manners and respect", tr: "kibar" },
    { word: "mistake", en: "something done wrongly by accident", tr: "hata" },
    { word: "borrow", en: "to take something for a short time and return it", tr: "ödünç almak" },
    { word: "discover", en: "to find something for the first time", tr: "keşfetmek" },
    { word: "season", en: "one of the four parts of the year", tr: "mevsim" },
    { word: "recipe", en: "instructions for cooking a dish", tr: "yemek tarifi" },
    { word: "peaceful", en: "calm, quiet, and free from worry", tr: "huzurlu" },
  ],
  B1: [
    { word: "challenge", en: "a difficult task that tests your ability", tr: "zorluk, meydan okuma" },
    { word: "confidence", en: "belief in your own abilities", tr: "özgüven" },
    { word: "opportunity", en: "a chance to do something good or useful", tr: "fırsat" },
    { word: "manage", en: "to handle or succeed in doing something", tr: "yönetmek, başarmak" },
    { word: "creative", en: "able to produce original and new ideas", tr: "yaratıcı" },
    { word: "balance", en: "keeping different parts equal and steady", tr: "denge" },
    { word: "experience", en: "knowledge gained from doing things", tr: "deneyim" },
    { word: "encourage", en: "to give support and hope to someone", tr: "cesaretlendirmek" },
    { word: "solution", en: "a way to solve a problem", tr: "çözüm" },
    { word: "habit", en: "something you do regularly without thinking", tr: "alışkanlık" },
    { word: "explore", en: "to travel around or examine carefully", tr: "keşfetmek, araştırmak" },
    { word: "flexible", en: "able to change easily to fit new situations", tr: "esnek" },
    { word: "benefit", en: "a good or helpful effect", tr: "fayda, yarar" },
    { word: "effort", en: "energy and hard work put into something", tr: "çaba" },
    { word: "influence", en: "to affect how someone thinks or acts", tr: "etkilemek" },
    { word: "recommend", en: "to suggest something as good or suitable", tr: "önermek, tavsiye etmek" },
    { word: "achieve", en: "to successfully reach a goal", tr: "başarmak, ulaşmak" },
    { word: "grateful", en: "feeling thankful for something", tr: "minnettar" },
    { word: "focus", en: "to give full attention to one thing", tr: "odaklanmak" },
    { word: "priority", en: "something more important than other things", tr: "öncelik" },
  ],
  B2: [
    { word: "perspective", en: "a particular way of viewing a situation", tr: "bakış açısı" },
    { word: "consistent", en: "acting or happening in the same way over time", tr: "tutarlı" },
    { word: "compromise", en: "an agreement where each side gives up something", tr: "uzlaşma, ödün verme" },
    { word: "efficient", en: "working well without wasting time or energy", tr: "verimli" },
    { word: "approach", en: "a method or way of dealing with something", tr: "yaklaşım" },
    { word: "evaluate", en: "to judge the quality or value of something", tr: "değerlendirmek" },
    { word: "adapt", en: "to adjust to new conditions or changes", tr: "uyum sağlamak" },
    { word: "reliable", en: "consistently good and able to be trusted", tr: "güvenilir" },
    { word: "significant", en: "important or large enough to matter", tr: "önemli, belirgin" },
    { word: "collaborate", en: "to work together on a shared goal", tr: "iş birliği yapmak" },
    { word: "assume", en: "to accept something as true without proof", tr: "varsaymak" },
    { word: "maintain", en: "to keep something at the same level or condition", tr: "sürdürmek, korumak" },
    { word: "outcome", en: "the final result of an action or process", tr: "sonuç" },
    { word: "resolve", en: "to settle a problem or disagreement", tr: "çözüme kavuşturmak" },
    { word: "essential", en: "absolutely necessary and extremely important", tr: "temel, vazgeçilmez" },
    { word: "controversial", en: "causing strong public disagreement", tr: "tartışmalı" },
    { word: "curiosity", en: "a strong desire to know or learn something", tr: "merak" },
    { word: "strategy", en: "a careful plan to achieve a long-term goal", tr: "strateji" },
    { word: "overcome", en: "to succeed in dealing with a difficulty", tr: "üstesinden gelmek" },
    { word: "relevant", en: "closely connected to the current topic", tr: "ilgili, alakalı" },
  ],
  C1: [
    { word: "resilience", en: "the capacity to recover quickly from difficulties", tr: "dayanıklılık, esneklik" },
    { word: "nuance", en: "a subtle difference in meaning or tone", tr: "ince ayrıntı, nüans" },
    { word: "pragmatic", en: "dealing with things sensibly and realistically", tr: "pragmatik, faydacı" },
    { word: "ambiguity", en: "the quality of being open to more than one meaning", tr: "belirsizlik, muğlaklık" },
    { word: "allocate", en: "to distribute resources for a specific purpose", tr: "tahsis etmek" },
    { word: "coherent", en: "logical, clear, and well-structured", tr: "tutarlı, bütünlüklü" },
    { word: "scrutinize", en: "to examine something very carefully and closely", tr: "titizlikle incelemek" },
    { word: "sustainable", en: "able to continue over time without harm", tr: "sürdürülebilir" },
    { word: "articulate", en: "able to express ideas clearly and fluently", tr: "açık ve akıcı ifade etmek" },
    { word: "paradox", en: "a statement that seems contradictory yet may be true", tr: "çelişki, paradoks" },
    { word: "compelling", en: "evoking strong interest, attention, or belief", tr: "ikna edici, sürükleyici" },
    { word: "mitigate", en: "to make something less severe or painful", tr: "hafifletmek, azaltmak" },
    { word: "incentive", en: "something that motivates a person to act", tr: "teşvik" },
    { word: "consensus", en: "general agreement among a group of people", tr: "görüş birliği, uzlaşı" },
    { word: "perspective", en: "a thoughtful mental viewpoint shaped by context", tr: "perspektif, bakış açısı" },
    { word: "implicit", en: "suggested though not directly expressed", tr: "örtülü, dolaylı" },
    { word: "versatile", en: "able to adapt to many different functions", tr: "çok yönlü" },
    { word: "precedent", en: "an earlier example guiding later decisions", tr: "emsal, örnek" },
    { word: "trajectory", en: "the path followed by a process or development", tr: "yörünge, gidişat" },
    { word: "integrity", en: "the quality of being honest and principled", tr: "dürüstlük, bütünlük" },
  ],
  C2: [
    { word: "ubiquitous", en: "present, appearing, or found everywhere", tr: "her yerde bulunan" },
    { word: "quintessential", en: "representing the purest example of a quality", tr: "özünü yansıtan, kusursuz örnek" },
    { word: "ephemeral", en: "lasting for a very short period of time", tr: "geçici, kısa ömürlü" },
    { word: "equivocal", en: "open to multiple interpretations; uncertain", tr: "ikircikli, muğlak" },
    { word: "ameliorate", en: "to make a bad situation better", tr: "iyileştirmek, düzeltmek" },
    { word: "discrepancy", en: "an unexpected difference between facts or claims", tr: "tutarsızlık, uyuşmazlık" },
    { word: "catalyst", en: "something that triggers rapid change or action", tr: "katalizör, hızlandırıcı" },
    { word: "juxtapose", en: "to place contrasting things close together", tr: "yan yana koymak, karşılaştırmak" },
    { word: "dichotomy", en: "a sharp division between two opposing things", tr: "ikilik, zıtlık" },
    { word: "cogent", en: "clear, logical, and strongly convincing", tr: "ikna edici, güçlü" },
    { word: "salient", en: "most noticeable, prominent, or important", tr: "en belirgin, öne çıkan" },
    { word: "circumvent", en: "to find a clever way around a rule or obstacle", tr: "etrafından dolaşmak, aşmak" },
    { word: "proliferate", en: "to increase rapidly in number or spread", tr: "hızla yayılmak, çoğalmak" },
    { word: "temperament", en: "a person's natural character and mood", tr: "mizaç, karakter" },
    { word: "reconcile", en: "to make two conflicting ideas compatible", tr: "uzlaştırmak, bağdaştırmak" },
    { word: "autonomous", en: "having the freedom to act independently", tr: "özerk, bağımsız" },
    { word: "idiosyncratic", en: "peculiar or unique to an individual", tr: "kendine özgü" },
    { word: "pragmatism", en: "a practical focus on results over theory", tr: "pragmatizm, gerçekçilik" },
    { word: "corroborate", en: "to confirm or support with evidence", tr: "doğrulamak, teyit etmek" },
    { word: "magnanimous", en: "generous or forgiving, especially toward a rival", tr: "cömert, yüce gönüllü" },
  ],
};

export function normalizeSpeakingCefrLevel(raw?: string | null): CefrLevelCode {
  const up = String(raw || "").toUpperCase().trim();
  if (up.includes("C2")) return "C2";
  if (up.includes("C1")) return "C1";
  if (up.includes("B2")) return "B2";
  if (up.includes("B1")) return "B1";
  if (up.includes("A2")) return "A2";
  if (up.includes("A1")) return "A1";
  return "B1";
}

export function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Havuzdan rastgele `count` adet benzersiz hedef kelime seçer.
 * `excludeWords` verildiğinde önce mevcut ekranda olmayan kelimeleri tercih eder.
 */
export function pickRandomTargetWords(
  pool: SpeakingTargetWordItem[],
  count: number = 6,
  excludeWords?: Set<string>
): SpeakingTargetWordItem[] {
  const seen = new Set<string>();
  const unique: SpeakingTargetWordItem[] = [];
  for (const item of pool) {
    const w = (item?.word || "").trim();
    const key = w.toLowerCase();
    if (!w || seen.has(key)) continue;
    seen.add(key);
    unique.push({ ...item, word: w });
  }
  if (unique.length === 0) return [];

  const fresh = excludeWords
    ? unique.filter((item) => !excludeWords.has(item.word.toLowerCase()))
    : unique;

  if (fresh.length >= count) {
    return shuffleArray(fresh).slice(0, count);
  }

  const pickedFresh = shuffleArray(fresh);
  const pickedKeys = new Set(pickedFresh.map((i) => i.word.toLowerCase()));
  const remainder = shuffleArray(
    unique.filter((item) => !pickedKeys.has(item.word.toLowerCase()))
  );
  return [...pickedFresh, ...remainder].slice(0, count);
}

export function getLevelWordPool(level?: string | null): SpeakingTargetWordItem[] {
  const code = normalizeSpeakingCefrLevel(level);
  const seeds = LEVEL_SPEAKING_WORD_POOLS[code] || LEVEL_SPEAKING_WORD_POOLS.B1;
  return seeds.map((s) => ({
    word: s.word,
    definition_en: s.en,
    turkish_meaning: s.tr,
    meanings: { en: s.en, tr: s.tr },
    source: "level",
  }));
}
