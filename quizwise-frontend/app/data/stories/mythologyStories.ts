import { Story } from "./types";

export const mythologyStories: Story[] = [
  // ==========================================
  // LEVEL A (A1-A2, ~120-150 kelime, 2-3 dk)
  // ==========================================
  {
    id: "myth-01-sun-chariot",
    title: "The Legend of the Sun Chariot",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "A",
    cefr: "A1-A2",
    readTime: "2-3 dk",
    wordCount: 110,
    coverImage: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=800&q=80",
    topic: "Güneş Arabası",
    desc: "Her sabah gökyüzünü altın ışıklarla boyayan ve ateşten atlarıyla güneşi taşıyan Helios'un efsanesi.",
    content: "Long ago in ancient Greece, people believed that day began with a magical journey across the sky. High in an eastern palace, the sun titan Helios woke up before dawn. He walked toward his shining golden chariot, pulled by four swift horses with fiery manes. As the dawn goddess opened the sky gates, Helios took the reins and flew upward.\n\nHis fiery chariot brought warm light to mountains, green valleys, and coastal towns. Children played outside, and farmers tended their crops under his gentle glow. In the evening, the tired horses descended into the western sea, where a golden boat carried them back through underground waterways to start again tomorrow.",
    target_words: ["chariot", "dawn", "reins", "descended"],
    target_vocabulary: [
      { word: "chariot", phonetic: "/ˈtʃær.i.ət/", turkish_meaning: "atlı savaş/güneş arabası", context_sentence: "Helios guided his shining chariot across the sky." },
      { word: "dawn", phonetic: "/dɔːn/", turkish_meaning: "şafak vakti, tan", context_sentence: "He woke up each morning before dawn." },
      { word: "reins", phonetic: "/reɪnz/", turkish_meaning: "dizginler", context_sentence: "The rider held the leather reins firmly." },
      { word: "descended", phonetic: "/dɪˈsen.dɪd/", turkish_meaning: "alçaldı, indi", context_sentence: "The sun slowly descended toward the western ocean." },
    ],
    comprehension_questions: [
      {
        question: "What pulled Helios's golden chariot across the sky?",
        options: ["Two giant eagles", "Four fiery horses", "Winged white bulls", "Sea serpents"],
        correct_answer_index: 1,
        explanation: "The story mentions that the chariot was pulled by four swift horses with fiery manes."
      },
      {
        question: "What happened when the chariot flew across the land?",
        options: ["Snow fell on the cities", "It brought warm light to mountains and towns", "A storm flooded the rivers", "The world became completely dark"],
        correct_answer_index: 1,
        explanation: "The chariot brought warm light to mountains, green valleys, and coastal towns."
      },
      {
        question: "How did Helios return to the east every night?",
        options: ["Through an underground tunnel on foot", "In a golden boat across underground waterways", "By jumping over the stars", "He slept in the western mountains"],
        correct_answer_index: 1,
        explanation: "A golden boat carried Helios and his horses back through underground waterways."
      },
    ],
  },
  {
    id: "myth-02-trojan-horse",
    title: "The Trick of the Trojan Horse",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "A",
    cefr: "A1-A2",
    readTime: "2-3 dk",
    wordCount: 106,
    coverImage: "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/51/Mykonos_vase.jpg/960px-Mykonos_vase.jpg",
    topic: "Truva Atı Hilesi",
    desc: "Yıllar süren kuşatmayı tek bir zekice tahta at hilesiyle sona erdiren Yunan savaşçılarının hikayesi.",
    content: "The brave warriors of Greece had surrounded the city of Troy for ten long years. High stone walls protected the city, and neither side could win. One morning, clever Odysseus proposed a cunning plan. The Greeks gathered pine wood and built a colossal hollow wooden horse.\n\nInside the dark belly of the wooden horse, thirty brave soldiers hid quietly. The rest of the Greek army sailed their ships behind a nearby island, pretending to give up. The Trojans thought the statue was a sacred gift for peace and rolled it inside their gates. That midnight, the soldiers climbed down with ropes and opened the city doors.",
    target_words: ["warriors", "cunning", "colossal", "hollow"],
    target_vocabulary: [
      { word: "warriors", phonetic: "/ˈwɒr.i.ərz/", turkish_meaning: "savaşçılar", context_sentence: "Brave warriors protected the ancient castle." },
      { word: "cunning", phonetic: "/ˈkʌn.ɪŋ/", turkish_meaning: "kurnaz, zekice", context_sentence: "Odysseus invented a cunning plan to end the war." },
      { word: "colossal", phonetic: "/kəˈlɒs.əl/", turkish_meaning: "devasa, çok büyük", context_sentence: "They constructed a colossal wooden sculpture." },
      { word: "hollow", phonetic: "/ˈhɒl.əʊ/", turkish_meaning: "içi boş", context_sentence: "Soldiers hid inside the hollow horse." },
    ],
    comprehension_questions: [
      {
        question: "Why couldn't the Greeks defeat Troy for ten years?",
        options: ["They had no ships", "High stone walls protected the city", "The weather was too rainy", "They lost their weapons"],
        correct_answer_index: 1,
        explanation: "The story states that high stone walls protected the city of Troy."
      },
      {
        question: "Who hid inside the giant wooden horse?",
        options: ["Trojan farmers", "Thirty Greek soldiers", "Friendly merchants", "Wild animals"],
        correct_answer_index: 1,
        explanation: "Thirty brave Greek soldiers hid quietly inside the hollow wooden horse."
      },
      {
        question: "What did the Trojans believe the horse was?",
        options: ["A gift of peace", "A piece of firewood", "A merchant cart", "A trap"],
        correct_answer_index: 0,
        explanation: "The Trojans thought the statue was a sacred gift for peace."
      },
    ],
  },
  {
    id: "myth-03-mermaid-song",
    title: "The Mermaid's Whispering Song",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "A",
    cefr: "A1-A2",
    readTime: "2-3 dk",
    wordCount: 133,
    coverImage: "https://upload.wikimedia.org/wikipedia/commons/5/55/John_William_Waterhouse_A_Mermaid.jpg",
    topic: "Deniz Kızı Şarkısı",
    desc: "Fırtınalı ve sisli gecelerde kaybolan denizcilere şarkısıyla yol gösteren yardımsever deniz kızının hikâyesi.",
    content: "Every winter, thick fog covers the cliffs near Harbor Bay. One dark night, a young captain heard a soft voice across the water. \"Turn left before the rocks,\" it called gently. He could not see the harbor lights, so he followed the sound.\n\nOld fishermen say that voice belongs to Marina, a friendly mermaid who lives in a sea cave under the cliff. When storms hide the shoreline, she swims close to the surface and sings clear, steady notes. Her song helps tired crews steer safely away from sharp stones and back to the dock.\n\nNobody knows for sure if Marina is real. Still, local sailors never forget her help. \"Always leave a shell by the pier,\" the older crews tell new workers. Every morning, small gifts wait quietly on the wet rocks.",
    target_words: ["fog", "captain", "shoreline", "steer", "pier"],
    target_vocabulary: [
      { word: "fog", phonetic: "/fɒɡ/", turkish_meaning: "sis", context_sentence: "Every winter, thick fog covers the cliffs." },
      { word: "captain", phonetic: "/ˈkæp.tɪn/", turkish_meaning: "kaptan", context_sentence: "A young captain heard a soft voice across the water." },
      { word: "shoreline", phonetic: "/ˈʃɔː.laɪn/", turkish_meaning: "kıyı şeridi", context_sentence: "When storms hide the shoreline, she swims near the surface." },
      { word: "steer", phonetic: "/stɪər/", turkish_meaning: "dümen kırmak, yönlendirmek", context_sentence: "Her song helps crews steer safely away from sharp stones." },
      { word: "pier", phonetic: "/pɪər/", turkish_meaning: "iskele", context_sentence: "Always leave a shell by the pier." },
    ],
    comprehension_questions: [
      {
        question: "Why couldn't the young captain see the harbor lights?",
        options: ["The bulbs broke", "Thick fog covered the cliffs", "He forgot his glasses", "Rain flooded the deck"],
        correct_answer_index: 1,
        explanation: "Every winter, thick fog covers the cliffs near Harbor Bay."
      },
      {
        question: "How does Marina help sailors during storms?",
        options: ["She sends bright flares", "She swims near the surface and sings clear notes", "She pushes boats with her hands", "She rings a loud bell"],
        correct_answer_index: 1,
        explanation: "She sings clear, steady notes so crews can steer away from sharp stones."
      },
      {
        question: "What do older sailors tell new workers to leave by the pier?",
        options: ["Fresh bread", "A shell", "Old ropes", "Warm blankets"],
        correct_answer_index: 1,
        explanation: "The older crews tell new workers to leave a shell by the pier."
      },
    ],
  },
  {
    id: "myth-04-winged-pegasus",
    title: "Pegasus the Winged Steed",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "A",
    cefr: "A1-A2",
    readTime: "2-3 dk",
    wordCount: 106,
    coverImage: "https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=800&q=80",
    topic: "Kanatlı At Pegasus",
    desc: "Gökyüzünde bulutlar arasında kanat çırpan ve toynağıyla sihirli ilham pınarları yaratan bembeyaz efsanevi at.",
    content: "Among the highest mountain peaks of Greece lived Pegasus, a magnificent stallion with wide swan-like wings. His coat was as white as fresh mountain snow, and his hooves sparkled like polished silver. Whenever Pegasus touched the hard stone of Mount Helicon with his foot, fresh springs of crystal water burst forth, giving poetic inspiration to anyone who drank.\n\nThe young hero Bellerophon searched for this mythical creature. With the help of a golden bridle from the goddess Athena, he tamed Pegasus. Together, they soared above the clouds faster than the wind, defending peaceful villages from fearsome monsters before Pegasus flew up to live among the stars.",
    target_words: ["magnificent", "stallion", "bridle", "soared"],
    target_vocabulary: [
      { word: "magnificent", phonetic: "/mæɡˈnɪf.ɪ.sənt/", turkish_meaning: "muhteşem, görkemli", context_sentence: "Pegasus was a magnificent winged creature." },
      { word: "stallion", phonetic: "/ˈstæl.jən/", turkish_meaning: "aygır, erkek at", context_sentence: "The white stallion galloped through the clouds." },
      { word: "bridle", phonetic: "/ˈbraɪ.dəl/", turkish_meaning: "at yuları, gem", context_sentence: "The hero held a magical golden bridle." },
      { word: "soared", phonetic: "/sɔːd/", turkish_meaning: "gökyüzünde süzüldü, yükseldi", context_sentence: "They soared high into the cloudless blue sky." },
    ],
    comprehension_questions: [
      {
        question: "What happened when Pegasus struck Mount Helicon with his hoof?",
        options: ["Gold coins rained down", "A fresh spring of inspiring water burst forth", "The mountain collapsed", "A rainbow appeared in the lake"],
        correct_answer_index: 1,
        explanation: "Fresh springs of crystal water burst forth, giving poetic inspiration to all who drank."
      },
      {
        question: "Who helped the hero Bellerophon tame Pegasus?",
        options: ["Goddess Athena with a golden bridle", "Zeus with a lightning bolt", "Poseidon with a trident", "Apollo with a golden bow"],
        correct_answer_index: 0,
        explanation: "The goddess Athena gave Bellerophon a golden bridle to tame Pegasus."
      },
      {
        question: "Where did Pegasus eventually go to live?",
        options: ["In an underwater cavern", "Among the stars in the night sky", "In a farmer's stable", "In a dense pine forest"],
        correct_answer_index: 1,
        explanation: "The story concludes with Pegasus flying up to live among the stars."
      },
    ],
  },
  {
    id: "myth-05-irish-leprechaun",
    title: "The Leprechaun's Golden Rainbow",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "A",
    cefr: "A1-A2",
    readTime: "2-3 dk",
    wordCount: 107,
    coverImage: "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=800&q=80",
    topic: "İrlanda Gökkuşağı Cini",
    desc: "Zümrüt yeşili çayırlarda minik çekiç sesiyle ayakkabı tamir eden ve altın dolu çömleğini saklayan neşeli peri.",
    content: "In the rolling green hills of Ireland, folklore tells of the leprechauns, solitary fairy cobblers dressed in emerald coats and polished leather buckles. If you walk quietly through the morning clover, you might hear a tiny tapping sound: 'tap-tap-tap'. That is the fairy mending tiny leather shoes with his silver hammer.\n\nLegend says each leprechaun hides an iron pot brimming with sparkling gold coins at the end of a rainbow. Catching one is nearly impossible, for they are clever tricksters. If you blink your eyes for half a second, the tiny cobbler vanishes into the ferns with a merry laugh, leaving behind only sweet clover blossom scent.",
    target_words: ["folklore", "cobblers", "brimming", "tricksters"],
    target_vocabulary: [
      { word: "folklore", phonetic: "/ˈfəʊk.lɔːr/", turkish_meaning: "halk bilimi, efsaneler", context_sentence: "Irish folklore is rich with fairy tales." },
      { word: "cobblers", phonetic: "/ˈkɒb.lərz/", turkish_meaning: "ayakkabı tamircileri", context_sentence: "Fairy cobblers make tiny shoes for forest elves." },
      { word: "brimming", phonetic: "/ˈbrɪm.ɪŋ/", turkish_meaning: "ağzına kadar dolu", context_sentence: "The clay pot was brimming with gold coins." },
      { word: "tricksters", phonetic: "/ˈtrɪk.stərz/", turkish_meaning: "hilebazlar, muzip şakacılar", context_sentence: "The forest sprites were famous tricksters." },
    ],
    comprehension_questions: [
      {
        question: "What trade do Irish leprechauns practice according to the tale?",
        options: ["Blacksmiths", "Shoe cobblers", "Bakers", "Fishermen"],
        correct_answer_index: 1,
        explanation: "The story describes them as solitary fairy cobblers mending tiny leather shoes."
      },
      {
        question: "Where do leprechauns hide their pot of gold?",
        options: ["Under church towers", "At the end of a rainbow", "Inside wooden wells", "Beneath river waterfalls"],
        correct_answer_index: 1,
        explanation: "Legend says each leprechaun hides an iron pot brimming with gold coins at the end of a rainbow."
      },
      {
        question: "What happens if you blink while watching a leprechaun?",
        options: ["He turns into a toad", "He instantly vanishes into the ferns", "He gives you three wishes", "He asks for bread"],
        correct_answer_index: 1,
        explanation: "If you blink for half a second, the leprechaun vanishes with a merry laugh."
      },
    ],
  },

  // ==========================================
  // LEVEL B (B1-B2, ~230-280 kelime, 4-5 dk)
  // ==========================================
  {
    id: "myth-06-atlantis-mystery",
    title: "The Underwater Enigma of Atlantis",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "B",
    cefr: "B1-B2",
    readTime: "4-5 dk",
    wordCount: 194,
    coverImage: "https://thumb.wikimedia.org/wikipedia/commons/thumb/b/bf/2011_Dimos_Thiras.png/960px-2011_Dimos_Thiras.png",
    topic: "Kayıp Kıta Atlantis",
    desc: "Platon'un anlattığı, eşmerkezli su halkaları ve orikalkum kaplı saraylarıyla okyanusun derinliklerine batan efsanevi ada.",
    content: "More than two millennia ago, the Athenian philosopher Plato documented the captivating tale of Atlantis in his dialogues Timaeus and Critias. He recounted how this island empire, situated beyond the Pillars of Hercules, was founded by the sea god Poseidon for his mortal love Cleito. The city was constructed in brilliant concentric rings of navigable waterways and fertile land bridges, joined together by grand stone aqueducts and fortified harbors.\n\nWithin this prosperous maritime realm, palaces were clad in red, black, and white quarried stone, crowned with roofs of gleaming orichalcum—a legendary metal reflecting warm bronze hues. Ships from distant corners of the Mediterranean docked at its bustling quays, laden with rare timber, precious gems, and aromatic resins. For generations, Atlantean rulers governed with temperance, virtue, and profound scientific intellect.\n\nYet, as generations passed, divine virtue was overshadowed by human vanity and imperial hubris. The citizens built mighty fleets to conquer neighboring lands, abandoning their sacred reverence for harmony. Provoked by this boundless ambition, Zeus summoned violent earthquakes and massive ocean surges. In a single terrifying day and night, the monumental citadel collapsed and disappeared forever into the unfathomable depths of the Atlantic Ocean.",
    target_words: ["concentric", "orichalcum", "temperance", "hubris"],
    target_vocabulary: [
      { word: "concentric", phonetic: "/kənˈsen.trɪk/", turkish_meaning: "iç içe geçmiş, eşmerkezli", context_sentence: "Canals were arranged in concentric circles around the central hill." },
      { word: "orichalcum", phonetic: "/ˌɔː.rɪˈkæl.kəm/", turkish_meaning: "orikalkum (efsanevi kırmızımsı bronz alaşım)", context_sentence: "Temple towers flashed with sheets of polished orichalcum." },
      { word: "temperance", phonetic: "/ˈtem.pər.əns/", turkish_meaning: "ölçülülük, itidal", context_sentence: "Early kings ruled their kingdom with wisdom and temperance." },
      { word: "hubris", phonetic: "/ˈhjuː.brɪs/", turkish_meaning: "aşırı kibir, haddini aşma", context_sentence: "Their imperial hubris provoked inevitable devastation." },
    ],
    comprehension_questions: [
      {
        question: "How was the architectural layout of Atlantis arranged?",
        options: ["In a square grid pattern", "In concentric rings of waterways and land bridges", "Inside a hollow volcanic cone", "Along a single straight coastline"],
        correct_answer_index: 1,
        explanation: "Plato described the city as built in concentric rings of navigable waterways and land bridges."
      },
      {
        question: "What legendary metal was used to adorn the royal palaces?",
        options: ["Mithril", "Electrum", "Orichalcum", "Platinum"],
        correct_answer_index: 2,
        explanation: "Palace roofs were crowned with gleaming orichalcum, reflecting warm bronze hues."
      },
      {
        question: "What moral flaw brought about the destruction of Atlantis?",
        options: ["Poverty and famine", "Vanity and imperial hubris", "Ignorance of navigation", "Fierce civil war between farmers"],
        correct_answer_index: 1,
        explanation: "Human vanity and imperial hubris led the Atlanteans to conquer others, invoking cataclysmic punishment."
      },
    ],
  },
  {
    id: "myth-07-shahmaran-serpents",
    title: "The Legend of Shahmaran, Queen of Serpents",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "B",
    cefr: "B1-B2",
    readTime: "4-5 dk",
    wordCount: 205,
    coverImage: "https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2b/Old_Town_of_Tarsus%2C_Mersin.jpg/960px-Old_Town_of_Tarsus%2C_Mersin.jpg",
    topic: "Şahmeran Efsanesi",
    desc: "Anadolu ve Mezopotamya masallarında bilgeliğin, şifanın ve fedakarlığın simgesi yarı kadın yarı yılan Şahmeran.",
    content: "Deep beneath the rugged limestone plateaus of southeastern Anatolia lay a wondrous subterranean garden filled with crystalline streams and eternal blossoms. Here reigned Shahmaran, a mythical queen whose upper body was that of a graceful, compassionate woman, while her lower half was a shimmering serpent. She was the guardian of botanical wisdom and the secret cures for all earthly ailments.\n\nOne day, a poor young woodcutter named Camsab accidentally fell into a deep well while harvesting honey. Discovering the enchanted garden, he lived alongside Shahmaran for years, learning ancient philosophy and herbal medicine from her gentle lips. Though she treated him like family, Camsab grew homesick and pleaded to return to his village. Shahmaran granted his freedom on one condition: he must never reveal her secret dwelling nor enter a public bathhouse, as exposure to water would turn his skin into serpent scales.\n\nYears later, the kingdom's sultan fell mortally ill. The wicked grand vizier knew that only the broth of Shahmaran could save him. Recognizing the serpent scales on Camsab's body during an interrogation, soldiers forced him to lead them to the cavern. Understanding her fate with selfless grace, Shahmaran willingly sacrificed herself, leaving herbal wisdom that cured the sick and punished the greedy.",
    target_words: ["subterranean", "compassionate", "ailments", "selfless"],
    target_vocabulary: [
      { word: "subterranean", phonetic: "/ˌsʌb.təˈreɪ.ni.ən/", turkish_meaning: "yer altı, yer altındaki", context_sentence: "They discovered a subterranean cavern of radiant crystals." },
      { word: "compassionate", phonetic: "/kəmˈpæʃ.ən.ət/", turkish_meaning: "merhametli, şefkatli", context_sentence: "Shahmaran was a compassionate queen to all creatures." },
      { word: "ailments", phonetic: "/ˈeɪl.mənts/", turkish_meaning: "hastalıklar, dertler", context_sentence: "Her medicinal herbs cured serious physical ailments." },
      { word: "selfless", phonetic: "/ˈself.ləs/", turkish_meaning: "özverili, bencil olmayan", context_sentence: "Her selfless sacrifice protected the village and the youth." },
    ],
    comprehension_questions: [
      {
        question: "What physical form did the mythical queen Shahmaran possess?",
        options: ["Half woman and half bird", "Half woman and half serpent", "A golden winged lion", "A giant talking wolf"],
        correct_answer_index: 1,
        explanation: "Her upper body was that of a graceful woman, while her lower half was a shimmering serpent."
      },
      {
        question: "What would happen to Camsab if his skin came into contact with water?",
        options: ["He would turn into stone", "His skin would display serpent scales", "He would lose his memory", "He would become invisible"],
        correct_answer_index: 1,
        explanation: "Shahmaran warned him that contact with water would reveal serpent scales on his skin."
      },
      {
        question: "Why was the grand vizier desperately seeking Shahmaran?",
        options: ["To steal her gold treasures", "To brew a healing broth for the dying sultan", "To build an underground castle", "To capture her serpent army"],
        correct_answer_index: 1,
        explanation: "The vizier knew that only the broth of Shahmaran could cure the sultan's mortal illness."
      },
    ],
  },
  {
    id: "myth-08-thors-hammer-mjolnir",
    title: "Mjolnir: The Forge of Thor's Hammer",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "B",
    cefr: "B1-B2",
    readTime: "4-5 dk",
    wordCount: 214,
    coverImage: "https://thumb.wikimedia.org/wikipedia/commons/thumb/b/be/Claes_Kurck_Sk%C3%A5ne_hammer_-_HST_DIG55488_original_%28cropped%29.jpg/960px-Claes_Kurck_Sk%C3%A5ne_hammer_-_HST_DIG55488_original_%28cropped%29.jpg",
    topic: "Thor'un Çekici Mjolnir",
    desc: "Cüce ustalar Brokk ve Sindri'nin yeraltı ocağında dövdüğü, yıldırımları çağıran yıkılmaz çekiç Mjolnir'in doğuşu.",
    content: "In the fiery cavern smithies of Svartalfheim, the skilled dwarven craftsmen Brokk and Sindri accepted a daring wager against Loki, the trickster god of Asgard. Loki claimed the brothers could never forge treasures to rival the golden creations of other elven artisans. Determined to defend their blacksmithing pride, Sindri placed celestial iron and glowing coals into their roaring furnace, instructing Brokk to pump the bellows without pausing for a single heartbeat.\n\nJealous and desperate to win his wager, Loki transformed himself into a stinging black gadfly. He buzzed into the sweltering forge and bit Brokk on his hand, then on his neck. Despite the stinging agony, the stalwart dwarf continued pumping relentlessly. Finally, Loki stung Brokk squarely above his eyelid, causing blood to stream down into his eye. Brokk paused for a fraction of a second to wipe the blood away.\n\nWhen Sindri pulled the glowing metal from the hearth, the masterpiece was complete: Mjolnir, the mighty war hammer. Because of the brief interruption, its handle was slightly short. Yet the weapon held immense enchantments. When wielded by Thor, god of thunder, it could smash through granite mountains, summon blinding lightning storms, and always boomerang back faithfully to his iron gauntlet. The gods of Asgard proclaimed it the supreme protector against the frost giants.",
    target_words: ["craftsmen", "bellows", "stalwart", "enchantments"],
    target_vocabulary: [
      { word: "craftsmen", phonetic: "/ˈkrɑːfts.mən/", turkish_meaning: "zanaatkârlar, ustalar", context_sentence: "Dwarven craftsmen were renowned for their unmatched metalwork." },
      { word: "bellows", phonetic: "/ˈbel.əʊz/", turkish_meaning: "körük (ateşi harlamak için)", context_sentence: "He pumped the leather bellows to raise the furnace heat." },
      { word: "stalwart", phonetic: "/ˈstɔːl.wət/", turkish_meaning: "sağlam, boyun eğmez, vefakar", context_sentence: "The stalwart smith refused to drop his tools." },
      { word: "enchantments", phonetic: "/ɪnˈtʃɑːnt.mənts/", turkish_meaning: "büyüler, tılsımlar", context_sentence: "Powerful enchantments made the war hammer invincible." },
    ],
    comprehension_questions: [
      {
        question: "Who forged the magical war hammer Mjolnir?",
        options: ["Odin and Thor", "Brokk and Sindri", "Loki and Heimdall", "The giants of Jotunheim"],
        correct_answer_index: 1,
        explanation: "The dwarven brothers Brokk and Sindri forged the hammer in their underground workshop."
      },
      {
        question: "Why was the handle of Mjolnir slightly shorter than intended?",
        options: ["They ran out of celestial iron", "Loki stung Brokk above his eyelid, causing a brief pause", "Sindri dropped it in the water", "Thor requested a smaller grip"],
        correct_answer_index: 1,
        explanation: "Loki stung Brokk's eyelid as a gadfly, forcing him to pause the bellows for half a second."
      },
      {
        question: "What unique property did Mjolnir possess when thrown?",
        options: ["It vanished into mist", "It turned into gold", "It always returned to Thor's gauntlet", "It grew roots into the earth"],
        correct_answer_index: 2,
        explanation: "Whenever thrown, Mjolnir always boomeranged back faithfully to Thor's iron gauntlet."
      },
    ],
  },
  {
    id: "myth-09-anubis-temple",
    title: "The Temple of Anubis and the Weighing of Hearts",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "B",
    cefr: "B1-B2",
    readTime: "4-5 dk",
    wordCount: 186,
    coverImage: "https://images.unsplash.com/photo-1568605117036-5fe5e7bab0b7?auto=format&fit=crop&w=800&q=80",
    topic: "Mısır Anubis Tapınağı",
    desc: "Nil kıyısındaki antik tapınaklarda ruhun kaderini belirleyen altın terazi ve Ma'at tüyü töreni.",
    content: "In the shadow of the colossal limestone pyramids along the Nile River, ancient Egyptian priests conducted solemn ceremonies in honor of Anubis, the jackal-headed guardian of the necropolis and patron of embalming. According to sacred hieroglyphic texts, Anubis served as the divine guide escorting souls across the threshold of mortal life into the Hall of Two Truths.\n\nWithin this shadowy judgment hall stood a balance scale of gilded bronze. The deceased stood before the divine court as Anubis carefully extracted their heart and placed it upon one pan of the scale. On the opposing pan, he rested the pristine white ostrich feather of Ma'at, representing cosmic truth, harmony, and righteousness. Thoth, the ibis-headed scribe, stood nearby holding a reed pen to record the verdict.\n\nIf the departed had lived an honorable life free of cruelty and deceit, the heart balanced as light as the feather. Anubis would then usher the joyous soul into the paradisiacal Reed Fields of Osiris. However, if the heart was weighed down by misdeeds and wickedness, it plummeted heavily, where the monstrous chimera Ammit swallowed it, extinguishing the unworthy soul from eternity.",
    target_words: ["necropolis", "embalming", "pristine", "verdict"],
    target_vocabulary: [
      { word: "necropolis", phonetic: "/nəˈkrɒp.əl.ɪs/", turkish_meaning: "antik mezarlık, nekropol", context_sentence: "Priests guarded the tombs of the desert necropolis." },
      { word: "embalming", phonetic: "/ɪmˈbɑː.mɪŋ/", turkish_meaning: "mumyalama", context_sentence: "Anubis was the divine patron of embalming rituals." },
      { word: "pristine", phonetic: "/ˈprɪs.tiːn/", turkish_meaning: "kusursuz, lekesiz, el değmemiş", context_sentence: "The feather of Ma'at was pristine and weightless." },
      { word: "verdict", phonetic: "/ˈvɜː.dɪkt/", turkish_meaning: "hüküm, nihai karar", context_sentence: "Thoth inscribed the divine verdict on a scroll." },
    ],
    comprehension_questions: [
      {
        question: "What animal head did the Egyptian deity Anubis have?",
        options: ["Falcon", "Jackal", "Lion", "Crocodile"],
        correct_answer_index: 1,
        explanation: "Sacred texts describe Anubis as the jackal-headed guardian."
      },
      {
        question: "What was placed on the opposite side of the balance scale against the heart?",
        options: ["A silver scarab beetle", "A gold coin", "The ostrich feather of Ma'at", "A cup of Nile water"],
        correct_answer_index: 2,
        explanation: "Anubis placed the pristine white ostrich feather of Ma'at to test the soul's purity."
      },
      {
        question: "Where did souls go if their heart proved as light as the feather?",
        options: ["Into eternal sleep", "To the Reed Fields of Osiris", "Back to the mortal world", "Into the desert sands"],
        correct_answer_index: 1,
        explanation: "Pure souls were ushered into the paradisiacal Reed Fields of Osiris."
      },
    ],
  },
  {
    id: "myth-10-arthur-excalibur",
    title: "King Arthur and the Sword of Excalibur",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "B",
    cefr: "B1-B2",
    readTime: "4-5 dk",
    wordCount: 192,
    coverImage: "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/49/Tintagel_Castle_-_May_2026.jpg/960px-Tintagel_Castle_-_May_2026.jpg",
    topic: "Kral Arthur ve Excalibur",
    desc: "Gölün Hanımı'ndan alınan, adalet ve şövalyelik yeminiyle Britanya'yı birleştiren efsanevi kılıç Excalibur.",
    content: "When darkness and civil discord threatened ancient Britain, young Arthur showed his divine right to rule by pulling a mysterious broadsword from a granite anvil in London. Yet, during an arduous duel with a rebellious knight, that original steel shattered into fragments. Guiding the grieving monarch across the misty moors, the wizard Merlin led him to an enchanted glassy lake hidden within the whispering woods of Avalon.\n\nAs Arthur gazed out over the silent water, a breathtaking vision manifested: a slender arm draped in shimmering white samite rose from the lake, brandishing a magnificent broadsword. Its hilt was encrusted with sapphires and rubies, while two serpents of woven gold curled around the pommel. Merlin explained that this was Excalibur, forged in the fairy realms by the Lady of the Lake.\n\nArthur rowed across in a small skiff and received the blade with solemn reverence. Merlin reminded him that the magical scabbard was even more precious than the blade, for whoever wore it would never bleed from battle wounds. Armed with Excalibur, Arthur rallied the Knights of the Round Table, establishing the chivalric realm of Camelot where strength served justice rather than tyranny.",
    target_words: ["discord", "arduous", "samite", "scabbard"],
    target_vocabulary: [
      { word: "discord", phonetic: "/ˈdɪs.kɔːd/", turkish_meaning: "anlaşmazlık, nifak", context_sentence: "Civil discord divided the warring tribes of Britain." },
      { word: "arduous", phonetic: "/ˈɑː.dʒu.əs/", turkish_meaning: "çetin, çok zahmetli", context_sentence: "They survived an arduous battle in the misty valley." },
      { word: "samite", phonetic: "/ˈsæm.aɪt/", turkish_meaning: "samit (ipek ve altın işlemeli ağır kumaş)", context_sentence: "The mystic arm was clothed in white samite." },
      { word: "scabbard", phonetic: "/ˈskæb.əd/", turkish_meaning: "kılıç kını", context_sentence: "The enchanted scabbard prevented loss of blood." },
    ],
    comprehension_questions: [
      {
        question: "Where did Arthur receive the legendary sword Excalibur?",
        options: ["From a stone in a London courtyard", "From the Lady of the Lake in an enchanted lake", "From a dragon's cave", "From the high altar of Camelot"],
        correct_answer_index: 1,
        explanation: "Arthur received Excalibur from the mystic arm of the Lady of the Lake rising from the water."
      },
      {
        question: "Why was Excalibur's scabbard considered more valuable than the blade itself?",
        options: ["It could shoot golden arrows", "It prevented the wearer from bleeding from battle wounds", "It made the knight invisible", "It could talk and predict the future"],
        correct_answer_index: 1,
        explanation: "Merlin explained that whoever wore the scabbard would never bleed from battle wounds."
      },
      {
        question: "What core ideal did King Arthur establish with the Knights of the Round Table?",
        options: ["Accumulating great personal wealth", "Ruling through tyrannical force", "Using strength to uphold justice and chivalry", "Conquering all overseas lands"],
        correct_answer_index: 2,
        explanation: "Arthur established Camelot so that strength would serve justice and honor rather than tyranny."
      },
    ],
  },

  // ==========================================
  // LEVEL C (C1-C2, ~330-380 kelime, 5-6 dk)
  // ==========================================
  {
    id: "myth-11-yggdrasil-nine-realms",
    title: "Yggdrasil: Cosmic Axis and the Nine Realms",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "C",
    cefr: "C1-C2",
    readTime: "4-5 dk",
    wordCount: 287,
    coverImage: "https://upload.wikimedia.org/wikipedia/commons/b/b9/Yggdrasil.jpg",
    topic: "İskandinav Kozmolojisi & Yggdrasil",
    desc: "Dokuz diyarı birbirine bağlayan kadim dünya ağacı Yggdrasil, kaderin iplikleri ve evrensel denge.",
    content: "What holds an entire universe together without gears, engines, or complex gravity equations? Old Norse storytellers answered that question with a single unforgettable image: Yggdrasil, an enormous ash tree stretching across nine interconnected worlds.\n\nInstead of treating the cosmos as cold, empty space, they pictured reality as a living network whose branches supported the sky and whose three deep roots anchored completely different realms. One root connected Asgard, home of the gods, directly with Midgard, where ordinary humans lived and farmed. Another reached beneath the frozen lands of giants toward a hidden spring of wisdom where Odin reportedly traded his right eye for one drink. \"Real knowledge always demands a price,\" the old poets reminded every generation that heard the tale.\n\nThe third root rested above a dark northern spring where a massive dragon steadily chewed on the living wood. For modern readers, that ancient symbol feels surprisingly clear because every natural system faces constant wear, decay, and imbalance if people ignore it. Beside the trunk lived three sisters called the Norns, who represented past, present, and future while tending the tree every morning with fresh water and clay. Their quiet daily routine turned a dramatic myth into a practical warning about shared responsibility.\n\nAs scholars frequently note, \"Even a world tree survives only while someone cares for its roots.\" Although Norse legends also predicted Ragnarok—a final collapse when skies would split and old orders would fall—the story deliberately refused to end in total defeat. Deep inside Yggdrasil's hollow trunk, two human survivors waited safely until the storm passed and green shoots returned across the land. That steady balance between fragility and long-term renewal explains why the myth still feels surprisingly relevant to readers today.",
    target_words: ["interconnected", "demands", "imbalance", "responsibility", "renewal"],
    target_vocabulary: [
      { word: "interconnected", phonetic: "/ˌɪn.tə.kəˈnek.tɪd/", turkish_meaning: "birbirine bağlı", context_sentence: "A massive ash tree stretches across nine interconnected worlds." },
      { word: "demands", phonetic: "/dɪˈmɑːndz/", turkish_meaning: "gerektirir, talep eder", context_sentence: "Knowledge always demands a price." },
      { word: "imbalance", phonetic: "/ɪmˈbæl.əns/", turkish_meaning: "dengesizlik", context_sentence: "Every structure faces wear and imbalance if left unattended." },
      { word: "responsibility", phonetic: "/rɪˌspɒn.səˈbɪl.ə.ti/", turkish_meaning: "sorumluluk", context_sentence: "Their routine turns the myth into a lesson about responsibility." },
      { word: "renewal", phonetic: "/rɪˈnjuː.əl/", turkish_meaning: "yenilenme, yeniden doğuş", context_sentence: "That balance between fragility and renewal keeps it relevant." },
    ],
    comprehension_questions: [
      {
        question: "What did Odin trade to drink from the spring of wisdom?",
        options: ["His golden sword", "His right eye", "His royal crown", "Half of his memories"],
        correct_answer_index: 1,
        explanation: "According to legend, Odin traded his right eye just to drink one cup from the spring."
      },
      {
        question: "How do the three Norns keep Yggdrasil healthy?",
        options: ["They cut off old branches every winter", "They pour fresh water and clay over the trunk every morning", "They build stone walls around the dragon", "They move the tree closer to the sun"],
        correct_answer_index: 1,
        explanation: "Every morning, the Norns pour fresh water and clay over the trunk so the roots do not dry out."
      },
      {
        question: "Why does the myth remain hopeful even after Ragnarok?",
        options: ["The gods build a metal ship", "Two human survivors stay hidden inside the trunk so life grows back", "The dragon switches sides to help humans", "The oceans freeze into solid roads"],
        correct_answer_index: 1,
        explanation: "Two human survivors shelter inside the trunk, allowing life to grow back after the storm."
      },
    ],
  },
  {
    id: "myth-12-gilgamesh-immortality",
    title: "Gilgamesh and the Epic Quest for Immortality",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "C",
    cefr: "C1-C2",
    readTime: "5-6 dk",
    wordCount: 301,
    coverImage: "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7a/British_Museum_Flood_Tablet.jpg/960px-British_Museum_Flood_Tablet.jpg",
    topic: "Gılgamış'ın Ölümsüzlük Arayışı",
    desc: "Uruk kralı Gılgamış'ın Enkidu'nun ölümünün ardından fani varoluşun sınırlarını zorladığı antik Mezopotamya destanı.",
    content: "Inscribed upon twelve clay tablets excavated from the scorched ruins of Nineveh, the Epic of Gilgamesh stands as humanity's earliest surviving literary masterpiece. Gilgamesh, the formidable sovereign of Uruk—two-thirds divine and one-third mortal—initially ruled through absolute martial dominance. His life shifted dramatically when the gods fashioned Enkidu, a primal wild man whose companionship softened the monarch's tyrannical arrogance into steadfast brotherhood.\n\nWhen Enkidu succumbed to a lingering illness sent by vengeful deities, Gilgamesh confronted the unbearable existential abyss of mortality. Paralyzed by grief, he cast aside his royal robes and embarked on a harrowing pilgrimage across wild steppes toward the edge of the known world. Along the shadowed shoreline, the wise tavern-keeper Siduri urged him to abandon his quest and savor ordinary human joy. Unmoved, he enlisted the ferryman Urshanabi to cross the lethal Waters of Death using carved punt-poles.\n\nHe sought Utnapishtim, the sole mortal granted eternal life after surviving the primordial deluge. Challenged to conquer sleep for six days and seven nights to prove his readiness, the exhausted king immediately collapsed into slumber. Touched by the hero's tragic yearning, Utnapishtim quietly disclosed a final consolation. On the deep ocean floor grew a spiny botanical plant capable of restoring youth and helping the elderly rejuvenate.\n\nGilgamesh bound heavy basalt stones to his ankles, plunged into the abyss, and plucked the wondrous prize. Yet while he bathed beside a cool desert spring on the journey home, a water serpent caught the plant's sweet fragrance. It slithered from the reeds, devoured the stem, and immediately shed its aged skin in renewed youth. Weeping silently beside the pool, Gilgamesh finally accepted that bodily immortality lies beyond mortal grasp. Returning to Uruk, he surveyed its monumental baked-brick walls and recognized that enduring legacy lives in the cultural achievements left behind for posterity.",
    target_words: ["formidable", "deluge", "rejuvenate", "posterity"],
    target_vocabulary: [
      { word: "formidable", phonetic: "/fɔːˈmɪd.ə.bəl/", turkish_meaning: "korkutucu, yenilmez, heybetli", context_sentence: "Gilgamesh was a formidable king of ancient Mesopotamia." },
      { word: "deluge", phonetic: "/ˈdel.juːdʒ/", turkish_meaning: "büyük tufan, sel", context_sentence: "Utnapishtim survived the catastrophic primordial deluge." },
      { word: "rejuvenate", phonetic: "/rɪˈdʒuː.vən.eɪt/", turkish_meaning: "gençleştirmek, canlandırmak", context_sentence: "The underwater plant could rejuvenate old age into youth." },
      { word: "posterity", phonetic: "/pɒsˈter.ə.ti/", turkish_meaning: "gelecek nesiller, ahali", context_sentence: "He built monumental walls to preserve his legacy for posterity." },
    ],
    comprehension_questions: [
      {
        question: "What emotional crisis propelled Gilgamesh to embark on his quest?",
        options: ["The loss of his royal crown", "The tragic death of his companion Enkidu", "A famine striking the fields of Uruk", "An invasion by rival Babylonian kings"],
        correct_answer_index: 1,
        explanation: "The death of his beloved friend Enkidu forced Gilgamesh to confront his own mortality and fear of death."
      },
      {
        question: "What test did Utnapishtim give Gilgamesh to assess his readiness for immortality?",
        options: ["Slaving a seven-headed dragon", "Staying awake for six days and seven nights", "Swimming across the Persian Gulf", "Carving an epic poem on stone"],
        correct_answer_index: 1,
        explanation: "Utnapishtim tested him by challenging him to stay awake for six days and seven nights, which he failed."
      },
      {
        question: "How did Gilgamesh ultimately redefine the concept of immortality?",
        options: ["By drinking liquid mercury", "By accepting that human legacy lives through cultural works and achievements", "By becoming a god in the underworld", "By establishing a dynasty of long-lived descendants"],
        correct_answer_index: 1,
        explanation: "Gilgamesh recognized that true human immortality exists in the enduring creations and cultural monuments left for posterity."
      },
    ],
  },
  {
    id: "myth-13-prometheus-stolen-fire",
    title: "Prometheus and the Stolen Spark of Fire",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "C",
    cefr: "C1-C2",
    readTime: "5-6 dk",
    wordCount: 297,
    coverImage: "https://upload.wikimedia.org/wikipedia/commons/0/0f/Campfire_Pinecone.png",
    topic: "Prometheus ve Çalınan Ateş",
    desc: "İnsanlığa aklı, teknolojiyi ve ateşi hediye eden Titan Prometheus'un Kafkas dağlarındaki trajik fedakarlığı.",
    content: "In classical Hellenic mythology, Prometheus—whose very name signifies forethought—belonged to the archaic Titans who preceded Olympian hegemony. After the cataclysmic Titanomachy elevated Zeus to the throne of Mount Olympus, the new sovereign judged embryonic humanity feeble and crude. Deeming mortals unworthy of divine empathy, Zeus deliberately withheld sacred fire, leaving human tribes huddled inside damp subterranean caves, vulnerable to predatory beasts and primeval ignorance.\n\nMoved by profound benevolence for mortal suffering, Prometheus risked the ultimate transgression against Olympian orthodoxy. Under cover of gathering twilight, he scaled Olympus and brushed a dried fennel stalk against the blazing axle of the sun chariot. Concealing a smoldering ember within the hollow pith, he descended covertly toward the dark valleys below and placed that celestial spark inside mortal hands. Fire offered far more than winter warmth; it acted as the catalyst for civilization, unlocking metallurgy, agriculture, cookery, craft, and abstract scientific inquiry.\n\nZeus responded with swift and merciless retribution against the rebel Titan. He ordered the reluctant smith Hephaestus to forge unbreakable adamantine chains and rivet Prometheus against the windswept crags of Mount Caucasus. Though Hephaestus lamented binding a fellow craftsman, fear of Zeus compelled his heavy hammer to strike true. Each dawn, a colossal eagle plummeted from storm clouds to tear mercilessly into the prisoner's liver. Because Prometheus possessed immortal flesh, the damaged organ regenerated completely each freezing night, renewing the agonizing cycle every morning.\n\nThroughout centuries of desolate isolation, Prometheus gazed down upon fragile hearthfires flickering across distant valleys far below. He steadfastly refused to beg Zeus for royal clemency or surrender his prophetic secret regarding the ruler's eventual downfall. That unyielding defiance forged him into the enduring archetype of enlightenment—an emblem of rebel intellect, costly altruism, and the perilous price of lifting humanity beyond subjugation.",
    target_words: ["hegemony", "transgression", "adamantine", "clemency"],
    target_vocabulary: [
      { word: "hegemony", phonetic: "/hɪˈɡem.ə.ni/", turkish_meaning: "hegemonya, mutlak hakimiyet", context_sentence: "Zeus established unchallenged hegemony over gods and men." },
      { word: "transgression", phonetic: "/trænzˈɡreʃ.ən/", turkish_meaning: "haddi aşma, yasayı çiğneme", context_sentence: "Stealing sacred fire was deemed an unforgivable transgression." },
      { word: "adamantine", phonetic: "/ˌæd.əˈmæn.tiːn/", turkish_meaning: "elmas sertliğinde, kırılmaz", context_sentence: "He was bound to the rocks with adamantine chains." },
      { word: "clemency", phonetic: "/ˈklem.ən.si/", turkish_meaning: "af, merhamet", context_sentence: "The defiant Titan refused to beg the tyrant for clemency." },
    ],
    comprehension_questions: [
      {
        question: "How did Prometheus transport the divine ember to humanity?",
        options: ["Inside a bronze lamp", "Concealed within the pith of a dry fennel stalk", "Inside an iron helmet", "Wrapped in wet olive leaves"],
        correct_answer_index: 1,
        explanation: "He trapped the smoldering celestial spark within the hollow pith of a dried fennel stalk."
      },
      {
        question: "What deeper symbolic meaning did the gift of fire represent?",
        options: ["Only physical warmth during winter", "A divine curse on agriculture", "The catalytic foundation for technology, arts, and human intellect", "A weapon to overthrow Olympus"],
        correct_answer_index: 2,
        explanation: "Fire was the catalyst for human civilization, enabling metallurgy, cookery, science, and intellect."
      },
      {
        question: "Why did Prometheus's punishment repeat continuously every day?",
        options: ["He was reborn as a mortal every morning", "His immortal liver regenerated every night after the eagle ate it", "The chains broke and were reforged each sunset", "Zeus forgot what happened the day before"],
        correct_answer_index: 1,
        explanation: "Because he was an immortal Titan, his liver regenerated completely overnight, renewing the torment daily."
      },
    ],
  },
  {
    id: "myth-14-quetzalcoatl-cosmology",
    title: "Quetzalcoatl: The Feathered Serpent of Aztec Cosmology",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "C",
    cefr: "C1-C2",
    readTime: "5-6 dk",
    wordCount: 303,
    coverImage: "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a7/ZA77_Teotihuac%C3%A1n_edo_de_mex_Herberto_de_la_rosa.jpg/960px-ZA77_Teotihuac%C3%A1n_edo_de_mex_Herberto_de_la_rosa.jpg",
    topic: "Aztek Tüylü Yılanı Quetzalcoatl",
    desc: "Mesoamerika mitolojisinde gökyüzü ile yerin birliğini, rüzgarı, mısırı ve bilgiyi simgeleyen Tüylü Yılan.",
    content: "Within the intricate theological cosmos of pre-Columbian Mesoamerica, few deities wielded as commanding an ontological presence as Quetzalcoatl, the Feathered Serpent. Merging terrestrial reptilian strength with ethereal avian transcendence, this luminous figure symbolized the harmonious union of earth and sky, matter and spirit. Unlike darker gods who demanded human blood sacrifice to preserve solar motion, Quetzalcoatl stood as a benevolent patron of literature, astronomy, metallurgy, calendar calculation, and peaceful priesthood.\n\nAccording to the Aztec Legend of the Five Suns, earlier worlds had been erased across four turbulent epochs by devastating cataclysms. To inaugurate the Fifth Sun, Quetzalcoatl descended into the shadowed subterranean realm of Mictlan. Confronting Mictlantecuhtli, the skeletal sovereign of the dead, he claimed the fossilized bones of earlier ancestors and evaded perilous infernal traps along his escape route. At the sacred highland sanctuary of Tamoanchan, the goddess Cihuacoatl ground those ancient relics into fine flour. Quetzalcoatl then bled upon the vessel, instilling a spark of divine essence within mortal clay to shape modern humanity.\n\nTo sustain this newly formed race, the serpent god assumed the modest form of a black ant. Crawling through narrow fissures inside a granite mountain, he retrieved kernels of sacred maize and entrusted disciplined agriculture to human hands. Centuries later, however, cunning political rivalries engineered by his shadow counterpart Tezcatlipoca shattered his tranquil reign at the great city of Tula. Forced into exile, Quetzalcoatl abandoned his temple palaces and boarded a raft of woven serpents along the Gulf of Mexico.\n\nAs his silhouette vanished toward the eastern dawn, legend recounts that his spirit ignited into Venus, the luminous morning star. Mesoamerican astronomers closely tracked that bright celestial cycle as a living emblem of renewal. Their chronicles preserved a solemn prophecy: the exiled serpent would one day return across the sea to restore ethical harmony and cosmic equilibrium.",
    target_words: ["ontological", "transcendence", "cataclysms", "instilling"],
    target_vocabulary: [
      { word: "ontological", phonetic: "/ˌɒn.təˈlɒdʒ.ɪ.kəl/", turkish_meaning: "ontolojik, varoluşsal", context_sentence: "The deity represented a profound ontological mystery." },
      { word: "transcendence", phonetic: "/trænˈsen.dəns/", turkish_meaning: "aşkınlık, yücelik", context_sentence: "Avian feathers symbolized spiritual transcendence over earthly soil." },
      { word: "cataclysms", phonetic: "/ˈkæt.ə.klɪz.əmz/", turkish_meaning: "büyük felaketler, tufanlar", context_sentence: "Four past cosmic epochs ended in destructive cataclysms." },
      { word: "instilling", phonetic: "/ɪnˈstɪl.ɪŋ/", turkish_meaning: "aşılamak, yerleştirmek", context_sentence: "Divine sacrifice was responsible for instilling humanity with spirit." },
    ],
    comprehension_questions: [
      {
        question: "What two opposing concepts are symbolically united in the Feathered Serpent?",
        options: ["Fire and ice", "Terrestrial earth (reptile) and spiritual celestial sky (bird)", "Day and eternal night", "Youth and decrepit old age"],
        correct_answer_index: 1,
        explanation: "Quetzalcoatl unites the terrestrial snake of the earth with the transcendence of bird feathers."
      },
      {
        question: "How did Quetzalcoatl and Cihuacoatl create the people of the Fifth Sun?",
        options: ["From carved volcanic basalt", "By mixing ground ancestral bones from the underworld with divine blood", "From river mud and gold dust", "By weaving maize stalks"],
        correct_answer_index: 1,
        explanation: "They ground ancient ancestral bones retrieved from Mictlan and mixed them with Quetzalcoatl's divine blood."
      },
      {
        question: "Into what celestial body did Quetzalcoatl transform upon his departure into the eastern sea?",
        options: ["The North Star", "The Moon", "The morning star, Venus", "The constellation Orion"],
        correct_answer_index: 2,
        explanation: "According to myth, his spirit ignited into the morning star, Venus, as he sailed toward the dawn."
      },
    ],
  },
  {
    id: "myth-15-enuma-elish-babylon",
    title: "Enuma Elish: The Babylonian Genesis of Order and Chaos",
    category: "mythology",
    categoryName: "Mitoloji & Efsaneler",
    level: "C",
    cefr: "C1-C2",
    readTime: "5-6 dk",
    wordCount: 289,
    coverImage: "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1f/Berl%C3%ADn%2C_Museo_de_P%C3%A9rgamo_05.jpg/960px-Berl%C3%ADn%2C_Museo_de_P%C3%A9rgamo_05.jpg",
    topic: "Babil Enuma Eliş Destanı",
    desc: "Kozmik kaos ejderhası Tiamat ile Marduk arasındaki savaşın ardından evrenin ve gökkubbenin inşası.",
    content: "Recited annually during the Babylonian New Year festival of Akitu, the Enuma Elish ('When on high') recounts the cosmic drama through which unformed primordial chaos was conquered and structured into mathematical order. Before heaven had been named or the firm earth below existed, only primeval waters mingled together in absolute stillness: Apsu, the sweet freshwater abyss, and Tiamat, the tumultuous saltwater ocean of chaos.\n\nFrom their cosmic mingling emerged generations of younger deities. However, the energetic commotion of these youthful gods disturbed the ancient repose of Apsu and Tiamat. When Apsu plotted to exterminate the pantheon, he was outsmarted and slain by Ea, the god of incantations and wisdom. Enraged by the murder of her consort, Tiamat transformed into a gargantuan multi-headed dragon of wrath, birthing a horrifying brood of horned vipers, roaring sphinxes, and scorpion-men to annihilate the young gods.\n\nTerrified, the younger deities turned to Marduk, the champion of Babylon. Marduk agreed to confront the primordial leviathan on one condition: he must be granted sovereign supremacy over all celestial and earthly decrees. Astride his storm chariot, armed with a bow of thunder and a net of winds, Marduk rode into battle against Tiamat. When she opened her colossal jaws to swallow him, he drove a raging gale down her throat, immobilizing her lungs, and pierced her heart with an arrow.\n\nMarduk then split Tiamat's monumental carcass in two, like a dried shellfish. From one half, he arched the firmament of the sky, affixing the constellations to regulate days and months; from the other half, he established the terrestrial mountains and fertile basins of the Tigris and Euphrates rivers. Thus, civilization emerged not from peace, but as an ongoing victory of conscious geometric order over howling primordial entropy.",
    target_words: ["commotion", "repose", "annihilate", "firmament"],
    target_vocabulary: [
      { word: "commotion", phonetic: "/kəˈməʊ.ʃən/", turkish_meaning: "kargaşa, telaş, gürültü", context_sentence: "The commotion of the young gods disturbed their elders." },
      { word: "repose", phonetic: "/rɪˈpəʊz/", turkish_meaning: "dinginlik, sükunet, istirahat", context_sentence: "Tiamat desired to return to her ancient primordial repose." },
      { word: "annihilate", phonetic: "/əˈnaɪ.ə.leɪt/", turkish_meaning: "tamamen yok etmek, imha etmek", context_sentence: "Monstrous serpents were summoned to annihilate the pantheon." },
      { word: "firmament", phonetic: "/ˈfɜː.mə.mənt/", turkish_meaning: "gökkubbe, sema", context_sentence: "He crafted the starry firmament from the split body of the dragon." },
    ],
    comprehension_questions: [
      {
        question: "What two primordial waters existed before the creation of the universe in Enuma Elish?",
        options: ["Rain and glacial frost", "Apsu (freshwater) and Tiamat (saltwater chaos)", "River Nile and the Red Sea", "Mercury and sulfur"],
        correct_answer_index: 1,
        explanation: "Before creation, only Apsu (sweet freshwater) and Tiamat (saltwater chaos) mingled together."
      },
      {
        question: "How did Marduk incapacitate Tiamat before delivering the fatal arrow strike?",
        options: ["He turned her into stone with a mirror", "He drove an overpowering gale into her open jaws", "He poisoned her water with hemlock", "He sang a lullaby to put her to sleep"],
        correct_answer_index: 1,
        explanation: "Marduk drove a raging gale down her open throat, immobilizing her lungs before piercing her heart."
      },
      {
        question: "What did Marduk construct from the two halves of Tiamat's body?",
        options: ["Two giant bronze gates for Babylon", "The heavenly firmament above and the earth with its rivers below", "A subterranean labyrinth for prisoners", "Two golden war chariots"],
        correct_answer_index: 1,
        explanation: "He fashioned the sky's firmament from one half and the terrestrial earth and rivers from the other."
      },
    ],
  },
];

export const MYTHOLOGY_STORIES = mythologyStories;
