import { Story } from "./types";

export const kidsStories: Story[] = [
  // =========================================================================
  // A SEVİYESİ (A1-A2, ~100 kelime, 2-3 dk)
  // =========================================================================
  {
    id: "kids-01",
    title: "Sparky and the Red Balloon",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "A",
    cefr: "A1-A2",
    readTime: "2-3 dk",
    wordCount: 87,
    coverImage: "https://images.unsplash.com/photo-1518791841217-8f162f1e1131?auto=format&fit=crop&w=800&q=80",
    topic: "Macera & Dostluk",
    desc: "Neşeli tilki Sparky, rüzgarla uçan kırmızı bir balonu yakalamak için çiçekli tepede eğlenceli bir maceraya koşar.",
    content: "Sparky the friendly orange fox was playing in the sunny meadow. Suddenly, a bright red balloon floated across the blue sky. 'Look at that beautiful balloon!' shouted Sparky happily. A gentle summer wind carried the balloon toward the green hills. Sparky ran across the soft grass as fast as his little paws could go. Near the big oak tree, the balloon got caught on a low wooden branch. Sparky gently jumped up and untied the string. He smiled and shared the balloon with his rabbit friend Barnaby.",
    target_words: ["meadow", "gentle", "branch", "string"],
    target_vocabulary: [
      { word: "meadow", phonetic: "/ˈmed.əʊ/", turkish_meaning: "çayır, otlak", context_sentence: "Sparky ran across the green meadow." },
      { word: "gentle", phonetic: "/ˈdʒen.təl/", turkish_meaning: "nazik, ılık", context_sentence: "A gentle wind carried the balloon." },
      { word: "branch", phonetic: "/brɑːntʃ/", turkish_meaning: "ağaç dalı", context_sentence: "The balloon was stuck on a wooden branch." },
      { word: "string", phonetic: "/strɪŋ/", turkish_meaning: "ip, kordon", context_sentence: "Sparky carefully held the long string." },
    ],
    comprehension_questions: [
      {
        question: "What color was the balloon?",
        options: ["Blue", "Red", "Yellow", "Green"],
        correct_answer_index: 1,
        explanation: "The text states that a bright red balloon floated across the blue sky."
      },
      {
        question: "Where did the balloon get caught?",
        options: ["In a river", "On a car", "On a tree branch", "Under a rock"],
        correct_answer_index: 2,
        explanation: "The balloon got caught on a low wooden branch near the big oak tree."
      },
      {
        question: "Who did Sparky share the balloon with?",
        options: ["Barnaby the rabbit", "Oliver the owl", "Max the puppy", "Leo the lion"],
        correct_answer_index: 0,
        explanation: "Sparky smiled and shared the balloon with his rabbit friend Barnaby."
      },
    ],
  },
  {
    id: "kids-02",
    title: "Luna the Kitten's First Snow",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "A",
    cefr: "A1-A2",
    readTime: "2-3 dk",
    wordCount: 85,
    coverImage: "https://images.unsplash.com/photo-1543852786-1cf6624b9987?auto=format&fit=crop&w=800&q=80",
    topic: "Kış & Sevimli Keşif",
    desc: "Beyaz tüylü kedi Luna, bahçeye yağan ilk kar taneleriyle tanışır ve minik bir kızılgerdan kuşuyla arkadaş olur.",
    content: "Luna was a curious white kitten who loved sunny windows. One cold December morning, she opened her emerald eyes and looked outside. The green garden had vanished under a thick blanket of glittering white snow! Luna stepped out onto the porch cautiously. Her soft paws made tiny crunching sounds in the fresh snow. A friendly red-breasted robin perched on a wooden fence post and chirped cheerfully. Luna chased playful snowflakes dancing in the chilly breeze, discovering the pure wonder of her very first winter day.",
    target_words: ["curious", "vanished", "crunching", "perched"],
    target_vocabulary: [
      { word: "curious", phonetic: "/ˈkjʊə.ri.əs/", turkish_meaning: "meraklı", context_sentence: "Luna was a curious little kitten." },
      { word: "vanished", phonetic: "/ˈvæn.ɪʃt/", turkish_meaning: "gözden kayboldu", context_sentence: "The green grass vanished under the snow." },
      { word: "crunching", phonetic: "/ˈkrʌn.tʃɪŋ/", turkish_meaning: "çatırdayan, ezilme sesi çıkaran", context_sentence: "Her paws made crunching sounds in the snow." },
      { word: "perched", phonetic: "/pɜːtʃt/", turkish_meaning: "tünedi, kondu", context_sentence: "The little bird perched on the wooden fence." },
    ],
    comprehension_questions: [
      {
        question: "What color was Luna the kitten?",
        options: ["Black", "White", "Orange", "Spotted"],
        correct_answer_index: 1,
        explanation: "Luna was described as a curious white kitten."
      },
      {
        question: "What covered the garden in December?",
        options: ["Fallen leaves", "Glittering white snow", "Rain puddles", "Mud"],
        correct_answer_index: 1,
        explanation: "The garden was covered under a thick blanket of glittering white snow."
      },
      {
        question: "Which bird did Luna see on the fence post?",
        options: ["A red-breasted robin", "A black crow", "A blue jay", "An eagle"],
        correct_answer_index: 0,
        explanation: "A friendly red-breasted robin perched on the wooden fence post."
      },
    ],
  },
  {
    id: "kids-03",
    title: "The Magic Paintbrush",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "A",
    cefr: "A1-A2",
    readTime: "2-3 dk",
    wordCount: 88,
    coverImage: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=800&q=80",
    topic: "Büyülü Sanat",
    desc: "Tavan arasında eski bir fırça bulan küçük Leo'nun kağıda çizdiği elmalar ve kelebekler canlanır.",
    content: "While exploring the wooden attic of his grandmother's house, young Leo found an antique silver paintbrush inside a velvet box. He took out a sheet of white paper and painted a bright red apple. To his amazement, the painted fruit popped off the paper into his hand—sweet, crisp, and real! Next, Leo carefully painted a fluttering golden butterfly. It fluttered its delicate wings and flew around the sunlit room before landing gently on his shoulder. Leo smiled warmly, realizing his kind paintbrush could bring happiness to everyone.",
    target_words: ["antique", "amazement", "fluttering", "delicate"],
    target_vocabulary: [
      { word: "antique", phonetic: "/ænˈtiːk/", turkish_meaning: "antika, eski ve değerli", context_sentence: "He found an antique paintbrush in the attic." },
      { word: "amazement", phonetic: "/əˈmeɪz.mənt/", turkish_meaning: "şaşkınlık, hayret", context_sentence: "To his amazement, the apple became real." },
      { word: "fluttering", phonetic: "/ˈflʌt.ər.ɪŋ/", turkish_meaning: "kanat çırpan", context_sentence: "A fluttering butterfly flew through the air." },
      { word: "delicate", phonetic: "/ˈdel.ɪ.kət/", turkish_meaning: "narin, hassas", context_sentence: "The butterfly had delicate golden wings." },
    ],
    comprehension_questions: [
      {
        question: "Where did Leo discover the silver paintbrush?",
        options: ["In his school bag", "In his grandmother's attic", "By the garden pond", "In a bookshop"],
        correct_answer_index: 1,
        explanation: "Leo found the paintbrush while exploring the wooden attic of his grandmother's house."
      },
      {
        question: "What was the first thing Leo painted?",
        options: ["A red apple", "A racing car", "A blue bird", "A sailboat"],
        correct_answer_index: 0,
        explanation: "He first painted a bright red apple that popped off the paper."
      },
      {
        question: "Where did the golden butterfly land?",
        options: ["On the window", "On Leo's shoulder", "In a glass cup", "On the roof"],
        correct_answer_index: 1,
        explanation: "The butterfly flew around the room and landed gently on his shoulder."
      },
    ],
  },
  {
    id: "kids-04",
    title: "Oliver the Owl Who Loved Day",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "A",
    cefr: "A1-A2",
    readTime: "2-3 dk",
    wordCount: 85,
    coverImage: "https://images.unsplash.com/photo-1579202673506-ca3ce28943ef?auto=format&fit=crop&w=800&q=80",
    topic: "Gündüzü Seven Baykuş",
    desc: "Geceleri uyumayıp sabah güneşini ve rengarenk kelebekleri ilk kez gören sevimli yavru baykuş Oliver.",
    content: "All the owls in Whispering Wood slept during the sunny daytime and woke at dusk. But little Oliver was different. He was curious about what the world looked like when the sun was shining. One spring morning, Oliver refused to close his big round eyes. He sat on an oak branch and watched in awe as golden sunlight warmed the morning dew. Vibrant yellow daffodils blossomed across the grass, and honeybees hummed among wildflowers. 'Daytime is filled with magical colors!' hooted Oliver with great joy.",
    target_words: ["dusk", "refused", "daffodils", "vibrant"],
    target_vocabulary: [
      { word: "dusk", phonetic: "/dʌsk/", turkish_meaning: "alacakaranlık, gün batımı", context_sentence: "Owls usually wake up at dusk." },
      { word: "refused", phonetic: "/rɪˈfjuːzd/", turkish_meaning: "reddetti", context_sentence: "Oliver refused to sleep in the morning." },
      { word: "daffodils", phonetic: "/ˈdæf.ə.dɪlz/", turkish_meaning: "nergis çiçekleri", context_sentence: "Bright yellow daffodils grew in the meadow." },
      { word: "vibrant", phonetic: "/ˈvaɪ.brənt/", turkish_meaning: "canlı, parlak", context_sentence: "The meadow was filled with vibrant colors." },
    ],
    comprehension_questions: [
      {
        question: "When did other owls in the woods usually wake up?",
        options: ["At noon", "At dusk", "At sunrise", "At midnight"],
        correct_answer_index: 1,
        explanation: "The other owls in Whispering Wood slept during the day and woke at dusk."
      },
      {
        question: "What flower blossomed across the grass in the morning?",
        options: ["Red roses", "Yellow daffodils", "Blue waterlilies", "White daisies"],
        correct_answer_index: 1,
        explanation: "Vibrant yellow daffodils blossomed across the grass in the sunlight."
      },
      {
        question: "How did Oliver feel about daytime?",
        options: ["He thought it was scary", "He loved its magical colors", "He found it too hot", "He wished it was darker"],
        correct_answer_index: 1,
        explanation: "Oliver hooted happily that daytime was filled with magical colors."
      },
    ],
  },
  {
    id: "kids-05",
    title: "Barnaby's Golden Sunflower",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "A",
    cefr: "A1-A2",
    readTime: "2-3 dk",
    wordCount: 86,
    coverImage: "https://images.unsplash.com/photo-1597848212624-a19eb35e2651?auto=format&fit=crop&w=800&q=80",
    topic: "Sabır & Çiçek Büyütmek",
    desc: "Tavşan Barnaby'nin sabırla suladığı minik tohumun gökyüzüne uzanan dev bir ayçiçeğine dönüşmesi.",
    content: "Barnaby the rabbit received a tiny striped black seed from his grandmother. He dug a small hole in the garden and placed the seed inside rich brown soil. Every morning after breakfast, Barnaby carried a blue watering can to shower the earth with clean water. Days passed, and a tiny green sprout emerged. Barnaby sang cheerful songs to encourage it. Soon, the plant grew taller than Barnaby, then taller than his wooden burrow! A magnificent golden sunflower opened its petals, smiling brightly at the warm sun.",
    target_words: ["striped", "sprout", "emerged", "magnificent"],
    target_vocabulary: [
      { word: "striped", phonetic: "/straɪpt/", turkish_meaning: "çizgili", context_sentence: "He held a tiny striped black seed." },
      { word: "sprout", phonetic: "/spraʊt/", turkish_meaning: "filiz, taze sürgün", context_sentence: "A green sprout poked through the soil." },
      { word: "emerged", phonetic: "/ɪˈmɜːdʒd/", turkish_meaning: "ortaya çıktı, belirdi", context_sentence: "The baby plant emerged after rain." },
      { word: "magnificent", phonetic: "/mæɡˈnɪf.ɪ.sənt/", turkish_meaning: "muhteşem, görkemli", context_sentence: "A magnificent sunflower smiled at the sun." },
    ],
    comprehension_questions: [
      {
        question: "Who gave Barnaby the seed?",
        options: ["Sparky the fox", "His grandmother", "A farmer", "The wind"],
        correct_answer_index: 1,
        explanation: "Barnaby received the tiny seed from his grandmother."
      },
      {
        question: "What color was Barnaby's watering can?",
        options: ["Red", "Blue", "Green", "Yellow"],
        correct_answer_index: 1,
        explanation: "The story mentions that Barnaby carried a blue watering can."
      },
      {
        question: "How tall did the sunflower eventually grow?",
        options: ["As tall as a blade of grass", "Taller than Barnaby and his burrow", "Only up to Barnaby's ears", "It never grew"],
        correct_answer_index: 1,
        explanation: "The sunflower grew taller than Barnaby and taller than his wooden burrow."
      },
    ],
  },

  // =========================================================================
  // B SEVİYESİ (B1-B2, ~200 kelime, 4-5 dk)
  // =========================================================================
  {
    id: "kids-06",
    title: "The Whispering Brook of Green Valley",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "B",
    cefr: "B1-B2",
    readTime: "4-5 dk",
    wordCount: 183,
    coverImage: "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=800&q=80",
    topic: "Orman ve Dayanışma",
    desc: "Neşeli dere aniden susunca iki meraklı ayı yavrusu dağa tırmanıp yaşlı kunduzun tıkalı kanalını temizler.",
    content: "Deep inside Green Valley, the crystal-clear brook was the heart of the woodland community. Every morning, deer drank from its pebbles, and silver trout leaped in the sun. But one Tuesday morning, the cheerful gurgling sound suddenly stopped. The stream bed turned to damp sand, leaving the woodland animals perplexed and thirsty.\n\nTwo energetic bear cubs, Koda and Maya, decided to investigate. Following the dry stones uphill toward Whispering Ridge, they discovered that a massive fallen hemlock tree had crashed across the narrow gorge, creating an accidental barrier that trapped the water in a stagnant pool. Beside the blockage sat Old Barnaby Beaver, clutching his swollen paw.\n\n'I tried to gnaw through the trunk alone, but a heavy bough slipped,' explained the elderly beaver weakly. Working cooperatively, Koda and Maya used their sturdy paws and thick branches as levers to dislodge the trapped timber, while Old Barnaby directed them from a safe rock. With a triumphant creak, the great log shifted aside. A torrent of sparkling water rushed forward once again, filling the riverbed with laughing ripples that echoed throughout the joyous valley.",
    target_words: ["perplexed", "stagnant", "dislodge", "cooperatively"],
    target_vocabulary: [
      { word: "perplexed", phonetic: "/pəˈplekst/", turkish_meaning: "şaşkın, aklı karışmış", context_sentence: "The thirsty animals were perplexed by the dry riverbed." },
      { word: "stagnant", phonetic: "/ˈstæɡ.nənt/", turkish_meaning: "durgun, akmayan", context_sentence: "The blocked water formed a stagnant pool." },
      { word: "dislodge", phonetic: "/dɪsˈlɒdʒ/", turkish_meaning: "yerinden oynatmak, sökmek", context_sentence: "They used levers to dislodge the heavy trunk." },
      { word: "cooperatively", phonetic: "/kəʊˈɒp.ər.ə.tɪv.li/", turkish_meaning: "dayanışma içinde, el birliğiyle", context_sentence: "The animals worked cooperatively to solve the problem." },
    ],
    comprehension_questions: [
      {
        question: "Why did the brook stop flowing in Green Valley?",
        options: ["A severe drought evaporated the river", "A fallen hemlock tree blocked the gorge", "The fish drank all the water", "Farmers built a concrete dam"],
        correct_answer_index: 1,
        explanation: "A massive fallen hemlock tree crashed across the narrow gorge, blocking the water."
      },
      {
        question: "Why was Old Barnaby Beaver unable to clear the log himself?",
        options: ["He was too sleepy", "His paw was injured when a heavy branch slipped", "He lost his wooden tools", "He preferred swimming in the pool"],
        correct_answer_index: 1,
        explanation: "The old beaver had injured his paw when a bough slipped while trying to gnaw the trunk."
      },
      {
        question: "How did Koda and Maya move the heavy timber?",
        options: ["By setting it on fire", "By using thick branches as levers", "By calling a helicopter", "By pulling with a rope"],
        correct_answer_index: 1,
        explanation: "The bear cubs used their paws and sturdy branches as levers to dislodge the log."
      },
    ],
  },
  {
    id: "kids-07",
    title: "The Little Clockmaker's Dragon",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "B",
    cefr: "B1-B2",
    readTime: "4-5 dk",
    wordCount: 184,
    coverImage: "https://images.unsplash.com/photo-1563089145-599997674d42?auto=format&fit=crop&w=800&q=80",
    topic: "Mekanik Ejderha & Dostluk",
    desc: "Pirinç dişliler ve yaylarla küçük bir saat kulesi ejderhası inşa eden çırak Felix'in sıcak hikayesi.",
    content: "In the Alpine village of Tick-Tock Hollow, every resident was a master craftsman of mechanical clocks. Twelve-year-old apprentice Felix, however, dreamed of inventing something beyond conventional pendulums. In his grandfather's attic workshop, he spent months assembling discarded brass gears, coiled copper springs, and miniature rubies to build Ignis, a clockwork dragon the size of a tea kettle.\n\nUnlike ordinary wind-up toys, Ignis possessed an ingenious escapement mechanism powered by thermal air drafts. When Felix wound the silver key beneath its wings, the dragon flapped its brass feathers, clicked its tiny cogwheels, and breathed harmless lavender-scented sparks. The skeptical town council declared the mechanical pet a frivolous waste of precious brass.\n\nHowever, during the fierce midwinter Blizzard of 1888, gale-force winds blew out the oil lamps inside the town's central clock tower, freezing the monumental gears that coordinated the valley train timetable. Felix carefully carried Ignis up the perilous icy stairwell. With gentle clicks, Ignis crawled between the frozen iron escapements, exhaling warm copper sparks that thawed the ice crystals and set the town's heartbeat ticking again. Felix was promptly awarded the master horologist medal.",
    target_words: ["escapement", "cogwheels", "frivolous", "horologist"],
    target_vocabulary: [
      { word: "escapement", phonetic: "/ɪˈskeɪp.mənt/", turkish_meaning: "saat maşası mekanizması", context_sentence: "The clockwork dragon had a delicate escapement." },
      { word: "cogwheels", phonetic: "/ˈkɒɡ.wiːlz/", turkish_meaning: "dişli çarklar", context_sentence: "Polished brass cogwheels clicked inside its chest." },
      { word: "frivolous", phonetic: "/ˈfrɪv.əl.əs/", turkish_meaning: "boş, lüzumsuz, ciddiyetsiz", context_sentence: "The elders dismissed the invention as frivolous." },
      { word: "horologist", phonetic: "/hɒˈrɒl.ə.dʒɪst/", turkish_meaning: "saat ustası, saat bilimci", context_sentence: "Felix was honored as the youngest master horologist." },
    ],
    comprehension_questions: [
      {
        question: "What material did Felix use to construct Ignis the dragon?",
        options: ["Carved pine wood and clay", "Discarded brass gears, copper springs, and rubies", "Plastic and steel wire", "Melted silver coins only"],
        correct_answer_index: 1,
        explanation: "Felix assembled discarded brass gears, coiled copper springs, and miniature rubies."
      },
      {
        question: "What emergency occurred during the midwinter blizzard?",
        options: ["The village bakery burned down", "Ice froze the central clock tower gears that controlled the trains", "The bridge collapsed into the snow", "Wolves entered the hollow"],
        correct_answer_index: 1,
        explanation: "Gale winds blew out the lamps and ice froze the monumental gears coordinating train timetables."
      },
      {
        question: "How did Ignis save the village clock tower?",
        options: ["By sounding a loud whistle", "By exhaling warm sparks that thawed the frozen gear wheels", "By pulling the clock hands manually", "By bringing oil from the attic"],
        correct_answer_index: 1,
        explanation: "Ignis crawled between the frozen iron gears and exhaled warm sparks that thawed the ice."
      },
    ],
  },
  {
    id: "kids-08",
    title: "The Lighthouse of Firefly Island",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "B",
    cefr: "B1-B2",
    readTime: "2-3 dk",
    wordCount: 126,
    coverImage: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=800&q=80",
    topic: "Işık & Kurtarma",
    desc: "Deniz fenerinin dev lambası sönünce binlerce ateş böceğiyle cam kubbeyi aydınlatan ada çocukları.",
    content: "How do you guide a fishing boat home when the lighthouse goes completely dark? Ten-year-old Toby faced that exact question when lightning struck Beacon Rock, breaking the main glass lens and killing the gas lamp.\n\nOutside, thick fog swallowed the coastline while three small boats drifted straight toward sharp rocks below. \"The backup tank is empty,\" Toby shouted over the wind. His sister Clara looked toward the quiet marsh behind their house and grabbed two woven baskets.\n\nRunning together through the tall grass, they gently gathered hundreds of glowing fireflies. They carried the insects up the steep spiral stairs and released them inside the dark glass dome. Soon a bright pulse of green light cut through the fog, guiding every captain safely back to the harbor.",
    target_words: ["coastline", "backup", "marsh", "harbor"],
    target_vocabulary: [
      { word: "coastline", phonetic: "/ˈkəʊst.laɪn/", turkish_meaning: "kıyı şeridi", context_sentence: "Thick fog swallowed the coastline." },
      { word: "backup", phonetic: "/ˈbæk.ʌp/", turkish_meaning: "yedek", context_sentence: "The backup tank is empty!" },
      { word: "marsh", phonetic: "/mɑːʃ/", turkish_meaning: "bataklık, sulak alan", context_sentence: "His sister stared toward the quiet marsh behind their house." },
      { word: "harbor", phonetic: "/ˈhɑː.bər/", turkish_meaning: "liman", context_sentence: "The light guided every captain safely back to the harbor." },
    ],
    comprehension_questions: [
      {
        question: "What stopped the lighthouse lamp from working?",
        options: ["The keeper turned it off", "Lightning broke the lens and killed the gas lamp", "A wave flooded the roof", "The wiring rusted away"],
        correct_answer_index: 1,
        explanation: "A lightning strike broke the main glass lens and killed the gas lamp."
      },
      {
        question: "Where did Clara get the idea to make light?",
        options: ["From her school science book", "From the glowing fireflies in the marsh behind their house", "From car headlights in town", "From a box of birthday candles"],
        correct_answer_index: 1,
        explanation: "Clara looked at the quiet marsh where hundreds of glowing fireflies lived."
      },
      {
        question: "How did the children guide the fishing boats back safely?",
        options: ["By ringing a metal bell", "By releasing hundreds of fireflies inside the glass dome", "By flashing phone screens from the beach", "By rowing out with flares"],
        correct_answer_index: 1,
        explanation: "They carried the fireflies up the stairs and released them in the dark glass dome."
      },
    ],
  },
  {
    id: "kids-09",
    title: "Barnaby and the Lost Cloud",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "B",
    cefr: "B1-B2",
    readTime: "4-5 dk",
    wordCount: 189,
    coverImage: "https://images.unsplash.com/photo-1534088568595-a066f410bcda?auto=format&fit=crop&w=800&q=80",
    topic: "Gök Yüzü Dostluğu",
    desc: "Yeryüzüne düşen pamuk gibi bir yavru bulutu gökyüzüne geri zıplatmak için birleşen orman hayvanları.",
    content: "During a misty morning on the slopes of Bluebell Mountain, Barnaby the rabbit noticed something astonishing resting upon his clover patch. It looked like an enormous dollop of whipped cream, but it was cool, soft, and constantly shifting shape. It was Nimbus, a lost baby cumulus cloud that had drifted too low and snagged upon a prickly blackberry briar.\n\nNimbus whimpered with tiny mist droplets, desperate to rejoin its mother drifting across the high azure sky. Barnaby called for his woodland companions: Sparky the fox, Sammy the squirrel, and Oliver the owl. First, they tried blowing with all their breath, but Nimbus merely rolled across the grass like a cotton ball. Then, Sammy suggested a mechanical solution.\n\nGathering thousands of springy pine needles, dried birch bark, and elastic wild grapevines, the animals constructed a giant forest trampoline. Sparky, Barnaby, and Sammy climbed the tall branches of the grandmother spruce tree, holding Nimbus gently between their paws. With a collective countdown, they leaped onto the trampoline. The trampoline bent deeply and catapulted Nimbus high into the sky. Rejoicing, the little cloud formed a cheerful rainbow grin as it floated home.",
    target_words: ["cumulus", "briar", "elastic", "catapulted"],
    target_vocabulary: [
      { word: "cumulus", phonetic: "/ˈkjuː.mjʊ.ləs/", turkish_meaning: "kümülüs (beyaz kabarık bulut türü)", context_sentence: "Nimbus was a soft baby cumulus cloud." },
      { word: "briar", phonetic: "/ˈbraɪ.ər/", turkish_meaning: "dikenli çalı", context_sentence: "The cloud got tangled in a thorny briar." },
      { word: "elastic", phonetic: "/ɪˈlæs.tɪk/", turkish_meaning: "esnek, gerilebilir", context_sentence: "They tied the trampoline with elastic grapevines." },
      { word: "catapulted", phonetic: "/ˈkæt.ə.pʌl.tɪd/", turkish_meaning: "fırlattı, mancınık gibi attı", context_sentence: "The springy bed catapulted Nimbus into the sky." },
    ],
    comprehension_questions: [
      {
        question: "What did Barnaby find resting on his clover patch?",
        options: ["A sleeping polar bear", "A lost baby cumulus cloud named Nimbus", "A parachute", "A white sheep"],
        correct_answer_index: 1,
        explanation: "Barnaby found a soft, shape-shifting baby cumulus cloud named Nimbus."
      },
      {
        question: "What problem prevented Nimbus from floating back up?",
        options: ["It had become too heavy with rain", "It had snagged upon a prickly blackberry briar", "It lost its wings", "It fell asleep"],
        correct_answer_index: 1,
        explanation: "Nimbus had drifted too low and snagged its mist on a thorny blackberry briar."
      },
      {
        question: "How did the animals send Nimbus back to the azure sky?",
        options: ["They built a springy trampoline from vines and pine needles to launch it", "They tied balloons to it", "They used an airplane", "They climbed a mountain ladder"],
        correct_answer_index: 0,
        explanation: "They constructed a giant forest trampoline from flexible grapevines and catapulted the cloud."
      },
    ],
  },
  {
    id: "kids-10",
    title: "The Starlight Bakery",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "B",
    cefr: "B1-B2",
    readTime: "4-5 dk",
    wordCount: 187,
    coverImage: "https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=800&q=80",
    topic: "Yıldız Tozu Pastanesi",
    desc: "Meşe ağacının kovuğunda ay ışığı mayası ve tarçınlı yıldız tozuyla hayvanlara tatlı rüyalar pişiren baykuş fırıncı.",
    content: "Deep within the silver birch groves of Whispering Wood, a warm cinnamon scent drifted every evening from the root hollow of the Great Oak. This was the Starlight Bakery, operated by Master Barnaby Owl, the forest's most imaginative baker. While town bakeries used common wheat and tap water, Master Barnaby kneaded dough using midnight dewdrops, sweet blackberry nectar, and a pinch of stardust caught in silk butterfly nets.\n\nHis specialty was 'Dream Buns'—delicate crescent rolls that glowed with a faint violet luminescence. When an anxious badger or restless hedgehog took a bite before sleep, their worries melted into peaceful visions of flowing rivers and gentle meadows. One Friday night, however, the North Wind blew fiercely, freezing the stardust gathering nets and threatening to leave the animals sleepless during winter solstice.\n\nYoung Pippin the bluebird flew down into the bakery cellar with a clever plan. She brought glowing amber resin from the southern pines and candied bee pollen. Combining these warmth-giving ingredients with Master Barnaby's stone oven embers, they invented 'Golden Dawn Muffins.' The rich pastries warmed the animals' hearts, spreading joyful tranquility throughout the frosty forest.",
    target_words: ["kneaded", "luminescence", "solstice", "tranquility"],
    target_vocabulary: [
      { word: "kneaded", phonetic: "/niː.dɪd/", turkish_meaning: "yoğurdu (hamur)", context_sentence: "Master Barnaby kneaded the sweet dough with care." },
      { word: "luminescence", phonetic: "/ˌluː.mɪˈnes.əns/", turkish_meaning: "soğuk ışıma, parıldama", context_sentence: "The dream buns radiated soft violet luminescence." },
      { word: "solstice", phonetic: "/ˈsɒl.stɪs/", turkish_meaning: "gündönümü", context_sentence: "Winter solstice brought freezing northern winds." },
      { word: "tranquility", phonetic: "/træŋˈkwɪl.ə.ti/", turkish_meaning: "huzur, sükunet", context_sentence: "The warm muffins spread tranquility through the woods." },
    ],
    comprehension_questions: [
      {
        question: "What unique ingredients did Master Barnaby use to bake Dream Buns?",
        options: ["Chocolate chips and sea salt", "Midnight dewdrops, blackberry nectar, and stardust", "Flour and tap water", "Corn syrup and chili peppers"],
        correct_answer_index: 1,
        explanation: "He kneaded dough using midnight dewdrops, blackberry nectar, and celestial stardust."
      },
      {
        question: "What effect did eating a Dream Bun have on forest animals?",
        options: ["It made them run fast", "Their worries dissolved into peaceful dreams", "It turned them invisible", "They started singing songs"],
        correct_answer_index: 1,
        explanation: "Eating the buns melted animals' anxieties and brought peaceful visions of meadows."
      },
      {
        question: "How did Pippin the bluebird solve the winter solstice shortage?",
        options: ["By buying sugar from the city", "By combining pine amber resin and bee pollen to make Golden Dawn Muffins", "By hibernating until spring", "By turning off the oven"],
        correct_answer_index: 1,
        explanation: "Pippin suggested using pine amber resin and candied pollen to bake Golden Dawn Muffins."
      },
    ],
  },

  // =========================================================================
  // C SEVİYESİ (Klasik Halk Masalları, ~320 kelime, 5-6 dk)
  // =========================================================================
  {
    id: "kids-11",
    title: "The Weaver of the Northern Winds",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "C",
    cefr: "C1-C2",
    readTime: "2-3 dk",
    wordCount: 135,
    coverImage: "https://images.unsplash.com/photo-1517411032315-54ef2cb783bb?auto=format&fit=crop&w=800&q=80",
    topic: "Kuzey Rüzgarları & Dokuma Masalı",
    desc: "Kuzey Kutbu'nda gökyüzü auroralarını ahşap tezgahında dokuyarak kış fırtınasını dindiren cesur kız Freya.",
    content: "Nobody on the northern islands knew why winter storms lasted longer every year. Twelve-year-old Freya suspected the answer floated right above their frozen roofs. While everyone else boarded up their doors, she watched the bright green bands of the northern lights twist across the sky.\n\n\"Those lights look like torn fabric,\" she told her grandmother, pointing out the window. \"Maybe the sky is just leaking cold air.\"\n\nFreya spent weeks at her wooden loom, spinning thick silver wool and weaving the exact pattern of those waving ribbons. When the next harsh blizzard tore across the bay, she carried the heavy blanket straight onto the ice and spread it open against the wind. Almost immediately, the sharp gusts softened into a steady breeze. The villagers stepped outside in relief, staring up at a calm, clear sky.",
    target_words: ["suspected", "pattern", "blizzard", "gusts"],
    target_vocabulary: [
      { word: "suspected", phonetic: "/səˈspek.tɪd/", turkish_meaning: "şüphelendi, sezdi", context_sentence: "Freya suspected the answer floated above their roofs." },
      { word: "pattern", phonetic: "/ˈpæt.ən/", turkish_meaning: "desen, örüntü", context_sentence: "She wove the exact pattern of those waving ribbons." },
      { word: "blizzard", phonetic: "/ˈblɪz.əd/", turkish_meaning: "tipi, şiddetli kar fırtınası", context_sentence: "When the next harsh blizzard tore across the bay, she went outside." },
      { word: "gusts", phonetic: "/ɡʌsts/", turkish_meaning: "ani rüzgar hamleleri", context_sentence: "The sharp gusts softened into a steady breeze." },
    ],
    comprehension_questions: [
      {
        question: "What mystery puzzled the people living on the northern islands?",
        options: ["Fish disappeared from the bay", "Winter storms kept lasting longer every year", "The snow turned dark gray", "Boats refused to sail in summer"],
        correct_answer_index: 1,
        explanation: "Nobody knew why winter storms lasted longer every year."
      },
      {
        question: "What did Freya compare the northern lights to?",
        options: ["Burning candles", "Torn fabric leaking cold air", "Frozen waterfalls", "Broken mirrors"],
        correct_answer_index: 1,
        explanation: "She told her grandmother the lights looked like torn fabric leaking cold air."
      },
      {
        question: "What happened when Freya spread her woven blanket against the blizzard?",
        options: ["The wind ripped it away", "The sharp gusts softened into a steady breeze", "Heavy rain began to fall", "The ice melted under her feet"],
        correct_answer_index: 1,
        explanation: "Spreading the blanket softened the gusts into a steady breeze and calmed the sky."
      },
    ],
  },
  {
    id: "kids-12",
    title: "The Clockwork Nightingale of the Jade Forest",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "C",
    cefr: "C1-C2",
    readTime: "2-3 dk",
    wordCount: 132,
    coverImage: "https://images.unsplash.com/photo-1544717305-2782549b5136?auto=format&fit=crop&w=800&q=80",
    topic: "Bülbülün Şarkısı & Doğallık",
    desc: "Mücevherli mekanik bir oyuncağa aldanıp gerçek bülbülü unutan imparatorun bilgelik ve şifa dolu uyanışı.",
    content: "Why would an emperor trade a living songbird for a wind-up toy? The day a foreign guest delivered a gold mechanical nightingale, everyone in the palace cheered. The metal bird glittered under the lights and played the same tune thirty times without stopping.\n\n\"Listen how exact it is,\" the emperor boasted. Soon nobody walked into the bamboo garden to hear the real gray bird, and she quietly flew away.\n\nMonths later, a tiny gear snapped inside the gold bird, silencing it right when the emperor fell seriously ill. Resting alone in the quiet room, he suddenly heard a soft melody from the open window. The real nightingale had returned. Her warm, unpredictable voice gave the tired ruler strength to recover, reminding him that simple, real things last far longer than shiny copies.",
    target_words: ["foreign", "boasted", "snapped", "unpredictable"],
    target_vocabulary: [
      { word: "foreign", phonetic: "/ˈfɒr.ən/", turkish_meaning: "yabancı, dış ülkeden gelen", context_sentence: "A foreign guest delivered a gold mechanical nightingale." },
      { word: "boasted", phonetic: "/ˈbəʊ.stɪd/", turkish_meaning: "övündü", context_sentence: "Listen how exact it is, the emperor boasted." },
      { word: "snapped", phonetic: "/snæpt/", turkish_meaning: "çat diye kırıldı, koptu", context_sentence: "A tiny gear snapped inside the gold bird." },
      { word: "unpredictable", phonetic: "/ˌʌn.prɪˈdɪk.tə.bəl/", turkish_meaning: "öngörülemeyen, tekdüze olmayan", context_sentence: "Her warm, unpredictable voice gave the tired ruler strength." },
    ],
    comprehension_questions: [
      {
        question: "What impressed the palace crowd about the mechanical bird?",
        options: ["It could carry messages far away", "It glittered and repeated the same tune exactly", "It warned them about storms", "It built nests out of silk"],
        correct_answer_index: 1,
        explanation: "The metal bird glittered and played the same tune thirty times without stopping."
      },
      {
        question: "Why did the gold nightingale stop singing?",
        options: ["Someone stole its key", "A tiny gear snapped inside it", "It got wet in the rain", "The emperor dropped it"],
        correct_answer_index: 1,
        explanation: "Months later, a tiny gear snapped inside the mechanical bird."
      },
      {
        question: "What lesson did the real nightingale's return teach the emperor?",
        options: ["Gold toys need thicker oil", "Simple, real things last longer than shiny copies", "Palace gardens should stay locked", "Birds should live in cages"],
        correct_answer_index: 1,
        explanation: "Her return reminded him that simple, real things outlast shiny copies."
      },
    ],
  },
  {
    id: "kids-13",
    title: "The Selkie's Silver Sealcoat",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "C",
    cefr: "C1-C2",
    readTime: "2-3 dk",
    wordCount: 125,
    coverImage: "https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=800&q=80",
    topic: "Kelt Efsanesi & Selkie Fedakarlığı",
    desc: "İskoçya kıyılarında deniz kabilesiyle fırtınaya yakalanan balıkçıları kurtaran mühür kızı Mairead'in efsanesi.",
    content: "What would you do if you found a magic sealskin lying on a wet rock at midnight? Cormac, a young fisherman on the Scottish coast, spotted one gleaming beside the tide. A pale woman stepped from the shadows.\n\n\"Please don't hide it,\" she whispered. \"The sea is my only home.\"\n\nOld stories said sailors stole selkie coats to force them onto land, yet Cormac simply folded the coat and handed it back. Nobody owns the tide, he thought. Two winters later, a brutal storm trapped seven local boats among sharp coastal rocks. Before the waves could flip them, a silver seal swam cleanly ahead of the fleet, showing every crew the narrow channel back to safety. Locals still claim she watches quietly over Cormac's harbor.",
    target_words: ["tide", "brutal", "trapped", "channel"],
    target_vocabulary: [
      { word: "tide", phonetic: "/taɪd/", turkish_meaning: "gelgit, deniz akıntısı", context_sentence: "Cormac spotted the sealskin beside the tide." },
      { word: "brutal", phonetic: "/ˈbruː.təl/", turkish_meaning: "acımasız, çok sert", context_sentence: "A brutal storm trapped seven local boats." },
      { word: "trapped", phonetic: "/træpt/", turkish_meaning: "sıkıştırdı, mahsur bıraktı", context_sentence: "The storm trapped the boats among sharp coastal rocks." },
      { word: "channel", phonetic: "/ˈtʃæn.əl/", turkish_meaning: "geçit, su kanalı", context_sentence: "The silver seal showed every crew the narrow channel to safety." },
    ],
    comprehension_questions: [
      {
        question: "What did Cormac do when he found the sealskin?",
        options: ["He hid it inside his cabin", "He handed it back so the woman stayed free", "He sold it at the market", "He threw it into the deep sea"],
        correct_answer_index: 1,
        explanation: "He folded the coat and returned it instead of hiding it."
      },
      {
        question: "What danger faced the village boats two winters later?",
        options: ["Thick ice blocked the dock", "A brutal storm trapped them among sharp rocks", "A giant wave broke their sails", "Fuel ran out far from shore"],
        correct_answer_index: 1,
        explanation: "A brutal storm trapped seven local boats among sharp coastal rocks."
      },
      {
        question: "How did the silver seal rescue the fishermen?",
        options: ["She pushed each boat with her tail", "She guided them through the narrow safe channel", "She warned them before they left shore", "She pulled down a signal rope"],
        correct_answer_index: 1,
        explanation: "She swam ahead and showed every crew the narrow channel back to safety."
      },
    ],
  },
  {
    id: "kids-14",
    title: "The Garden of the Midnight Rainbow",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "C",
    cefr: "C1-C2",
    readTime: "2-3 dk",
    wordCount: 129,
    coverImage: "https://images.unsplash.com/photo-1509114397022-ed747cca3f65?auto=format&fit=crop&w=800&q=80",
    topic: "Gece Gökkuşağı & Botanik Mucizesi",
    desc: "Köyü kuraklıktan kurtarmak için sadece ay ışığında açan ve gökyüzüne gece gökkuşağı çizen nadir orkidelerin sırrı.",
    content: "By late July, every water tank in the mountain village of San Lorenzo had run dry. Twelve-year-old Paloma climbed up the dusty trail holding her grandfather's worn notebook. Inside, a simple sketch showed a rare white orchid that only opened under a full moon.\n\n\"Is that flower really worth the climb?\" her friend Mateo asked, catching his breath.\n\n\"If the legend is right, it's the only thing left,\" Paloma replied.\n\nNear midnight, they finally spotted three buds clinging to the steep cliff wall. As moonlight hit the fresh drops resting on the petals, a faint colored arch stretched silently across the dark valley. Cool mist rolled down the ridge almost at once, turning into a steady morning shower. By sunrise, the dry stone channels finally carried clear water again.",
    target_words: ["sketch", "legend", "clinging", "steady"],
    target_vocabulary: [
      { word: "sketch", phonetic: "/sketʃ/", turkish_meaning: "karalama çizim, taslak", context_sentence: "A simple sketch showed a rare white orchid." },
      { word: "legend", phonetic: "/ˈledʒ.ənd/", turkish_meaning: "efsane, söylence", context_sentence: "If the legend is right, it is the only thing left." },
      { word: "clinging", phonetic: "/ˈklɪŋ.ɪŋ/", turkish_meaning: "sıkıca tutunan", context_sentence: "Three buds were clinging to the steep cliff wall." },
      { word: "steady", phonetic: "/ˈsted.i/", turkish_meaning: "düzenli, kesintisiz", context_sentence: "Cool mist turned into a steady morning shower." },
    ],
    comprehension_questions: [
      {
        question: "Why did Paloma climb the mountain trail?",
        options: ["To map a shortcut to the city", "To find a rare orchid that might help end the drought", "To collect firewood before night", "To search for lost goats"],
        correct_answer_index: 1,
        explanation: "Every water tank in San Lorenzo was dry, so she looked for the orchid from her grandfather's notebook."
      },
      {
        question: "When did the rare white orchid bloom?",
        options: ["Only during winter storms", "Under a full moon at night", "Right after midday heat", "Once every sunny weekend"],
        correct_answer_index: 1,
        explanation: "The notebook described a flower that opened only under a full moon."
      },
      {
        question: "What changed in the valley by sunrise?",
        options: ["Snow covered the rooftops", "Steady rain refilled the dry stone water channels", "Tourists flooded the trail", "The fog never lifted"],
        correct_answer_index: 1,
        explanation: "A cool mist became a steady morning shower, and clear water ran through the channels."
      },
    ],
  },
  {
    id: "kids-15",
    title: "The Firebird's Golden Feather",
    category: "kids",
    categoryName: "Kids & Masallar",
    level: "C",
    cefr: "C1-C2",
    readTime: "2-3 dk",
    wordCount: 133,
    coverImage: "https://images.unsplash.com/photo-1579783900882-c0d3dad7b119?auto=format&fit=crop&w=800&q=80",
    topic: "Ateş Kuşu & Alçakgönüllülük",
    desc: "Slav halk masalında parıldayan ateş kuşunun tüyünü bularak kibir yerine bilgeliği seçen genç İvan'ın sınavı.",
    content: "Who kept stealing the apples from the king's orchard every night? Young Ivan stayed awake behind a wooden fence to find out. Around midnight, a sudden flash lit the whole garden. A huge bird with bright orange feathers landed on a low branch, grabbed one apple, and vanished—dropping a single glowing feather in the grass.\n\n\"Bring me that bird alive!\" the king ordered when Ivan showed him the feather. \"No excuses.\"\n\nIvan's older brothers laughed, sure he would fail or try to trap the creature for a reward. Instead, Ivan walked quietly back into the birch woods at dusk and laid the feather on a flat rock. \"You don't belong in a cage,\" he whispered. Moments later, warm light brushed the trees, and Ivan returned home knowing some wonders deserve their freedom.",
    target_words: ["orchard", "vanished", "reward", "deserve"],
    target_vocabulary: [
      { word: "orchard", phonetic: "/ˈɔː.tʃəd/", turkish_meaning: "meyve bahçesi", context_sentence: "Who kept stealing the apples from the king's orchard?" },
      { word: "vanished", phonetic: "/ˈvæn.ɪʃt/", turkish_meaning: "bir anda gözden kayboldu", context_sentence: "The bird grabbed one apple and vanished." },
      { word: "reward", phonetic: "/rɪˈwɔːd/", turkish_meaning: "ödül, karşılık", context_sentence: "His brothers thought he would trap it for a reward." },
      { word: "deserve", phonetic: "/dɪˈzɜːv/", turkish_meaning: "hak etmek", context_sentence: "Some wonders deserve their freedom." },
    ],
    comprehension_questions: [
      {
        question: "Why did Ivan hide behind the orchard fence at night?",
        options: ["To catch whoever was stealing the king's apples", "To meet his older brothers secretly", "To fix a broken gate", "To guard the horse stable"],
        correct_answer_index: 0,
        explanation: "He stayed awake to find out who kept stealing apples from the orchard."
      },
      {
        question: "What did the king demand after seeing the glowing feather?",
        options: ["He asked Ivan to sell it", "He ordered Ivan to bring the bird back alive", "He told Ivan to burn the feather", "He closed the orchard forever"],
        correct_answer_index: 1,
        explanation: "The king told Ivan to bring him the bird alive with no excuses."
      },
      {
        question: "What choice did Ivan make in the birch woods?",
        options: ["He built a hidden net", "He left the feather on a rock so the bird stayed free", "He followed the bird to another kingdom", "He gave the feather to his brothers"],
        correct_answer_index: 1,
        explanation: "Ivan refused to cage the bird and placed the feather back on a rock."
      },
    ],
  },
];

export const KIDS_STORIES = kidsStories;
