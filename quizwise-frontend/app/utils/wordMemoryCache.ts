"use client";

/**
 * Hafıza Öncelikli (Memory-First) Çok Dilli Kelime Önbelleği
 *
 * Katman 1: Yerel yerleşik çok dilli sözlük havuzu (0ms — en, tr, de, es, fr, it, ru + çapraz dil ters indeksi)
 * Katman 2: Süreç içi RAM Map + tarayıcı localStorage kalıcı önbelleği (0ms — AI'dan dönen sonuçlar tekrar AI çağırmaz)
 *
 * Her kayıt kesinlikle `(targetLang, nativeLang, normalizedWord)` anahtarıyla saklanır;
 * farklı bir hedef dile (örn. ru) geçildiğinde önceki dilin anlamı asla karışmaz.
 */

export interface CachedWordEntry {
  word: string;
  targetLang: string;
  nativeLang: string;
  phonetic: string;
  translation: string;
  definition?: string;
  exampleTarget: string;
  exampleNative: string;
  source: string;
  updatedAt: number;
}

interface BuiltInMultiLangEntry {
  phonetic: string;
  definition_en: string;
  translations: Record<string, string>;
  example_en: string;
  example_translations: Record<string, string>;
}

const STORAGE_KEY = "vocaship_word_memory_cache_v2";
const MAX_LOCAL_ENTRIES = 500;
const CYRILLIC_RE = /[\u0400-\u04FF]/;

const BUILT_IN_MULTI_LANG_WORDS: Record<string, BuiltInMultiLangEntry> = {
  good: {
    phonetic: "/ɡʊd/",
    definition_en: "Of high quality, pleasant, or satisfactory.",
    translations: { tr: "iyi, güzel", de: "gut, schön", es: "bueno, bien", fr: "bon, bien", it: "buono, bene", ru: "хороший, добрый" },
    example_en: "The soup is good and hot.",
    example_translations: {
      tr: "Çorba güzel ve sıcak.",
      de: "Die Suppe ist gut und heiß.",
      es: "La sopa está buena y caliente.",
      fr: "La soupe est bonne et chaude.",
      it: "La zuppa è buona e calda.",
      ru: "Суп вкусный и горячий.",
    },
  },
  apple: {
    phonetic: "/ˈæp.əl/",
    definition_en: "A round crisp fruit with red, green, or yellow skin.",
    translations: { tr: "elma", de: "Apfel", es: "manzana", fr: "pomme", it: "mela", ru: "яблоко" },
    example_en: "I eat a fresh green apple every morning.",
    example_translations: {
      tr: "Her sabah taze bir yeşil elma yerim.",
      de: "Ich esse jeden Morgen einen frischen grünen Apfel.",
      es: "Como una manzana verde fresca todas las mañanas.",
      fr: "Je mange une pomme verte fraîche chaque matin.",
      it: "Mangio una mela verde fresca ogni mattina.",
      ru: "Каждое утро я ем свежее зеленое яблоко.",
    },
  },
  book: {
    phonetic: "/bʊk/",
    definition_en: "A written or printed work consisting of pages bound together.",
    translations: { tr: "kitap", de: "Buch", es: "libro", fr: "livre", it: "libro", ru: "книга" },
    example_en: "She spent the afternoon reading an interesting book.",
    example_translations: {
      tr: "Bütün öğleden sonrayı ilginç bir kitap okuyarak geçirdi.",
      de: "Sie verbrachte den Nachmittag damit, ein interessantes Buch zu lesen.",
      es: "Pasó la tarde leyendo un libro interesante.",
      fr: "Elle a passé l'après-midi à lire un livre intéressant.",
      it: "Ha trascorso il pomeriggio leggendo un libro interessante.",
      ru: "Она провела день за чтением интересной книги.",
    },
  },
  water: {
    phonetic: "/ˈwɔː.tər/",
    definition_en: "A clear liquid essential for all forms of life.",
    translations: { tr: "su", de: "Wasser", es: "agua", fr: "eau", it: "acqua", ru: "вода" },
    example_en: "Drinking enough water is essential for your health.",
    example_translations: {
      tr: "Yeterince su içmek sağlığınız için gereklidir.",
      de: "Genug Wasser zu trinken ist wichtig für Ihre Gesundheit.",
      es: "Beber suficiente agua es fundamental para la salud.",
      fr: "Boire suffisamment d'eau est essentiel pour la santé.",
      it: "Bere abbastanza acqua è essenziale per la salute.",
      ru: "Пить достаточное количество воды необходимо для здоровья.",
    },
  },
  house: {
    phonetic: "/haʊs/",
    definition_en: "A building designed for people to live in.",
    translations: { tr: "ev", de: "Haus", es: "casa", fr: "maison", it: "casa", ru: "дом" },
    example_en: "They bought a small house with a lovely garden.",
    example_translations: {
      tr: "Güzel bir bahçesi olan küçük bir ev satın aldılar.",
      de: "Sie kauften ein kleines Haus mit einem schönen Garten.",
      es: "Compraron una casa pequeña con un hermoso jardín.",
      fr: "Ils ont acheté une petite maison avec un joli jardin.",
      it: "Hanno comprato una piccola casa con un bel giardino.",
      ru: "Они купили небольшой дом с прекрасным садом.",
    },
  },
  dog: {
    phonetic: "/dɒɡ/",
    definition_en: "A loyal domesticated mammal commonly kept as a pet.",
    translations: { tr: "köpek", de: "Hund", es: "perro", fr: "chien", it: "cane", ru: "собака" },
    example_en: "The dog barked happily when its owner came home.",
    example_translations: {
      tr: "Sahibi eve geldiğinde köpek sevinçle havladı.",
      de: "Der Hund bellte vor Freude, als sein Besitzer nach Hause kam.",
      es: "El perro ladró alegremente cuando su dueño llegó a casa.",
      fr: "Le chien a aboyé joyeusement quand son maître est rentré.",
      it: "Il cane ha abbaiato allegramente quando il padrone è tornato a casa.",
      ru: "Собака радостно залаяла, когда хозяин вернулся домой.",
    },
  },
  cat: {
    phonetic: "/kæt/",
    definition_en: "A small domesticated feline mammal with soft fur.",
    translations: { tr: "kedi", de: "Katze", es: "gato", fr: "chat", it: "gatto", ru: "кот, кошка" },
    example_en: "The cat was sleeping quietly on the sofa.",
    example_translations: {
      tr: "Kedi kanepenin üzerinde sessizce uyuyordu.",
      de: "Die Katze schlief friedlich auf dem Sofa.",
      es: "El gato dormía tranquilamente en el sofá.",
      fr: "Le chat dormait paisiblement sur le canapé.",
      it: "Il gatto dormiva tranquillamente sul divano.",
      ru: "Кошка спокойно спала на диване.",
    },
  },
  orange: {
    phonetic: "/ˈɒr.ɪndʒ/",
    definition_en: "A round juicy citrus fruit, or its reddish-yellow color.",
    translations: { tr: "portakal, turuncu", de: "Orange, Apfelsine", es: "naranja", fr: "orange", it: "arancia", ru: "апельсин, оранжевый" },
    example_en: "She peeled an orange and ate it slice by slice.",
    example_translations: {
      tr: "Bir portakal soydu ve dilim dilim yedi.",
      de: "Sie schälte eine Orange und aß sie Stück für Stück.",
      es: "Peló una naranja y se la comió gajo a gajo.",
      fr: "Elle a épluché une orange et l'a mangée quartier par quartier.",
      it: "Ha sbucciato un'arancia e l'ha mangiata spicchio per spicchio.",
      ru: "Она очистила апельсин и съела его долька за долькой.",
    },
  },
  animal: {
    phonetic: "/ˈæn.ɪ.məl/",
    definition_en: "A living organism that moves and feeds on organic matter.",
    translations: { tr: "hayvan", de: "Tier", es: "animal", fr: "animal", it: "animale", ru: "животное" },
    example_en: "The lion is a wild animal that lives in Africa.",
    example_translations: {
      tr: "Aslan, Afrika'da yaşayan vahşi bir hayvandır.",
      de: "Der Löwe ist ein wildes Tier, das in Afrika lebt.",
      es: "El león es un animal salvaje que vive en África.",
      fr: "Le lion est un animal sauvage qui vit en Afrique.",
      it: "Il leone è un animale selvatico che vive in Africa.",
      ru: "Лев — дикое животное, обитающее в Африке.",
    },
  },
  interest: {
    phonetic: "/ˈɪn.trəst/",
    definition_en: "The fee charged for borrowing money, or a feeling of curiosity.",
    translations: { tr: "faiz, ilgi, çıkar", de: "Zins, Interesse", es: "interés", fr: "intérêt", it: "interesse", ru: "процент, интерес" },
    example_en: "High interest rates make borrowing more expensive.",
    example_translations: {
      tr: "Yüksek faiz oranları borçlanmayı daha pahalı hale getirir.",
      de: "Hohe Zinsen machen die Kreditaufnahme teurer.",
      es: "Las altas tasas de interés encarecen los préstamos.",
      fr: "Des taux d'intérêt élevés rendent les emprunts plus chers.",
      it: "I tassi di interesse elevati rendono i prestiti più costosi.",
      ru: "Высокие процентные ставки делают заимствования дороже.",
    },
  },
  bucket: {
    phonetic: "/ˈbʌk.ɪt/",
    definition_en: "An open cylindrical container with a handle for carrying liquids.",
    translations: { tr: "kova", de: "Eimer", es: "cubo, balde", fr: "seau", it: "secchio", ru: "ведро" },
    example_en: "He filled the bucket with warm soapy water.",
    example_translations: {
      tr: "Kovayı ılık sabunlu suyla doldurdu.",
      de: "Er füllte den Eimer mit warmem Seifenwasser.",
      es: "Llenó el cubo con agua tibia y jabonosa.",
      fr: "Il a rempli le seau d'eau tiède savonneuse.",
      it: "Ha riempito il secchio con acqua calda e sapone.",
      ru: "Он наполнил ведро теплой мыльной водой.",
    },
  },
  bullet: {
    phonetic: "/ˈbʊl.ɪt/",
    definition_en: "A small metal projectile fired from a firearm.",
    translations: { tr: "mermi, kurşun", de: "Kugel, Geschoss", es: "bala", fr: "balle", it: "proiettile", ru: "пуля" },
    example_en: "The vest is designed to stop bullets.",
    example_translations: {
      tr: "Yelek, mermileri durdurmak için tasarlanmıştır.",
      de: "Die Weste wurde entwickelt, um Kugeln aufzuhalten.",
      es: "El chaleco está diseñado para detener balas.",
      fr: "Le gilet est conçu pour arrêter les balles.",
      it: "Il giubbotto è progettato per fermare i proiettili.",
      ru: "Жилет разработан для защиты от пуль.",
    },
  },
  car: {
    phonetic: "/kɑːr/",
    definition_en: "A four-wheeled motor vehicle used for road transport.",
    translations: { tr: "araba, otomobil", de: "Auto, Wagen", es: "coche, auto", fr: "voiture", it: "auto, macchina", ru: "машина, автомобиль" },
    example_en: "He parked his new car in front of the house.",
    example_translations: {
      tr: "Yeni arabasını evin önüne park etti.",
      de: "Er parkte sein neues Auto vor dem Haus.",
      es: "Aparcó su coche nuevo delante de la casa.",
      fr: "Il a garé sa nouvelle voiture devant la maison.",
      it: "Ha parcheggiato la sua nuova auto davanti a casa.",
      ru: "Он припарковал свою новую машину перед домом.",
    },
  },
  time: {
    phonetic: "/taɪm/",
    definition_en: "The indefinite continued progress of existence and events.",
    translations: { tr: "zaman, vakit", de: "Zeit", es: "tiempo, hora", fr: "temps, heure", it: "tempo, ora", ru: "время" },
    example_en: "We had a wonderful time at the concert.",
    example_translations: {
      tr: "Konserde harika vakit geçirdik.",
      de: "Wir hatten eine wundervolle Zeit beim Konzert.",
      es: "Nos lo pasamos genial en el concierto.",
      fr: "Nous avons passé un merveilleux moment au concert.",
      it: "Ci siamo divertiti molto al concerto.",
      ru: "Мы прекрасно провели время на концерте.",
    },
  },
  friend: {
    phonetic: "/frend/",
    definition_en: "A person with whom one has a bond of mutual affection.",
    translations: { tr: "arkadaş, dost", de: "Freund, Freundin", es: "amigo, amiga", fr: "ami, amie", it: "amico, amica", ru: "друг, подруга" },
    example_en: "A true friend is always there when you need help.",
    example_translations: {
      tr: "Gerçek bir arkadaş yardıma ihtiyacın olduğunda her zaman yanındadır.",
      de: "Ein wahrer Freund ist immer da, wenn man Hilfe braucht.",
      es: "Un verdadero amigo siempre está ahí cuando necesitas ayuda.",
      fr: "Un véritable ami est toujours là quand on a besoin d'aide.",
      it: "Un vero amico è sempre presente quando hai bisogno di aiuto.",
      ru: "Настоящий друг всегда рядом, когда нужна помощь.",
    },
  },
  city: {
    phonetic: "/ˈsɪt.i/",
    definition_en: "A large and densely populated urban area.",
    translations: { tr: "şehir, kent", de: "Stadt", es: "ciudad", fr: "ville", it: "città", ru: "город" },
    example_en: "Istanbul is a beautiful city with rich history.",
    example_translations: {
      tr: "İstanbul zengin bir tarihe sahip güzel bir şehirdir.",
      de: "Istanbul ist eine wunderschöne Stadt mit einer reichen Geschichte.",
      es: "Estambul es una hermosa ciudad con una rica historia.",
      fr: "Istanbul est une belle ville avec une histoire riche.",
      it: "Istanbul è una bellissima città ricca di storia.",
      ru: "Стамбул — красивый город с богатой историей.",
    },
  },
  treasure: {
    phonetic: "/ˈtreʒ.ər/",
    definition_en: "A collection of precious metals, gems, or valuable objects.",
    translations: { tr: "hazine, define", de: "Schatz", es: "tesoro", fr: "trésor", it: "tesoro", ru: "сокровище, клад" },
    example_en: "The pirates hid their gold treasure on the island.",
    example_translations: {
      tr: "Korsanlar altın hazinelerini adaya sakladılar.",
      de: "Die Piraten versteckten ihren Goldschatz auf der Insel.",
      es: "Los piratas escondieron su tesoro de oro en la isla.",
      fr: "Les pirates ont caché leur trésor d'or sur l'île.",
      it: "I pirati nascosero il loro tesoro d'oro sull'isola.",
      ru: "Пираты спрятали свое золотое сокровище на острове.",
    },
  },
  sunny: {
    phonetic: "/ˈsʌn.i/",
    definition_en: "Bright with abundant sunlight.",
    translations: { tr: "güneşli", de: "sonnig", es: "soleado", fr: "ensoleillé", it: "soleggiato", ru: "солнечный" },
    example_en: "It was a warm and sunny morning in the city.",
    example_translations: {
      tr: "Şehirde ılık ve güneşli bir sabahtı.",
      de: "Es war ein warmer und sonniger Morgen in der Stadt.",
      es: "Era una mañana cálida y soleada en la ciudad.",
      fr: "C'était un matin chaud et ensoleillé dans la ville.",
      it: "Era una mattina calda e soleggiata in città.",
      ru: "В городе было теплое и солнечное утро.",
    },
  },
  bench: {
    phonetic: "/bentʃ/",
    definition_en: "A long seat for several people, usually made of wood or stone.",
    translations: { tr: "bank, oturak", de: "Bank, Sitzbank", es: "banco", fr: "banc", it: "panchina, banco", ru: "скамейка, лавка" },
    example_en: "Leo sat on a wooden bench and opened his favorite book.",
    example_translations: {
      tr: "Leo ahşap bir banka oturdu ve en sevdiği kitabı açtı.",
      de: "Leo setzte sich auf eine Holzbank und öffnete sein Lieblingsbuch.",
      es: "Leo se sentó en un banco de madera y abrió su libro favorito.",
      fr: "Leo s'est assis sur un banc en bois et a ouvert son livre préféré.",
      it: "Leo si sedette su una panchina di legno e aprì il suo libro preferito.",
      ru: "Лео сел на деревянную скамейку и открыл свою любимую книгу.",
    },
  },
  squirrel: {
    phonetic: "/ˈskwɪr.əl/",
    definition_en: "An agile tree-dwelling rodent with a bushy tail.",
    translations: { tr: "sincap", de: "Eichhörnchen", es: "ardilla", fr: "écureuil", it: "scoiattolo", ru: "белка" },
    example_en: "The dog began to bark happily at a tiny squirrel.",
    example_translations: {
      tr: "Köpek küçük bir sincaba neşeyle havlamaya başladı.",
      de: "Der Hund begann fröhlich ein kleines Eichhörnchen anzubellen.",
      es: "El perro comenzó a ladrar alegremente a una pequeña ardilla.",
      fr: "Le chien s'est mis à aboyer joyeusement après un petit écureuil.",
      it: "Il cane iniziò ad abbaiare allegramente a un piccolo scoiattolo.",
      ru: "Собака начала радостно лаять на крошечную белку.",
    },
  },
  pocket: {
    phonetic: "/ˈpɒk.ɪt/",
    definition_en: "A small pouch sewn into clothing for carrying items.",
    translations: { tr: "cep", de: "Tasche, Hosentasche", es: "bolsillo", fr: "poche", it: "tasca", ru: "карман" },
    example_en: "Leo smiled and took an orange from his pocket to eat.",
    example_translations: {
      tr: "Leo gülümsedi ve yemek için cebinden bir portakal çıkardı.",
      de: "Leo lächelte und nahm eine Orange aus seiner Tasche zum Essen.",
      es: "Leo sonrió y sacó una naranja de su bolsillo para comer.",
      fr: "Leo a souri et a sorti une orange de sa poche pour la manger.",
      it: "Leo sorrise e prese un'arancia dalla tasca per mangiarla.",
      ru: "Лео улыбнулся и достал из кармана апельсин, чтобы съесть.",
    },
  },
  bakery: {
    phonetic: "/ˈbeɪ.kər.i/",
    definition_en: "A place where bread, cakes, and pastries are baked and sold.",
    translations: { tr: "fırın, pastane", de: "Bäckerei", es: "panadería", fr: "boulangerie", it: "panetteria", ru: "пекарня, булочная" },
    example_en: "Thomas starts baking fresh bread in his quiet bakery.",
    example_translations: {
      tr: "Thomas sessiz fırınında taze ekmek pişirmeye başlar.",
      de: "Thomas fängt in seiner ruhigen Bäckerei an, frisches Brot zu backen.",
      es: "Thomas empieza a hornear pan fresco en su tranquila panadería.",
      fr: "Thomas commence à cuire du pain frais dans sa boulangerie calme.",
      it: "Thomas inizia a cuocere il pane fresco nella sua tranquilla panetteria.",
      ru: "Томас начинает печь свежий хлеб в своей тихой пекарне.",
    },
  },
  flour: {
    phonetic: "/flaʊər/",
    definition_en: "A powder obtained by grinding grain, used to make bread and cakes.",
    translations: { tr: "un", de: "Mehl", es: "harina", fr: "farine", it: "farina", ru: "мука" },
    example_en: "The warm smell of flour and butter fills the street.",
    example_translations: {
      tr: "Un ve tereyağının sıcak kokusu sokağı doldurur.",
      de: "Der warme Duft von Mehl und Butter erfüllt die Straße.",
      es: "El cálido aroma a harina y mantequilla llena la calle.",
      fr: "La chaude odeur de farine et de beurre emplit la rue.",
      it: "Il caldo profumo di farina e burro riempie la strada.",
      ru: "Теплый запах муки и масла наполняет улицу.",
    },
  },
  honey: {
    phonetic: "/ˈhʌn.i/",
    definition_en: "A sweet golden fluid produced by bees from flower nectar.",
    translations: { tr: "bal", de: "Honig", es: "miel", fr: "miel", it: "miele", ru: "мёд" },
    example_en: "His secret ingredient is a tiny spoon of organic honey.",
    example_translations: {
      tr: "Onun gizli malzemesi küçük bir kaşık organik baldır.",
      de: "Seine Geheimzutat ist ein kleiner Löffel Bio-Honig.",
      es: "Su ingrediente secreto es una cucharadita de miel orgánica.",
      fr: "Son ingrédient secret est une petite cuillère de miel biologique.",
      it: "Il suo ingrediente segreto è un cucchiaino di miele biologico.",
      ru: "Его секретный ингредиент — маленькая ложка органического мёда.",
    },
  },
  crispy: {
    phonetic: "/ˈkrɪs.pi/",
    definition_en: "Pleasantly thin, dry, and easily broken with a crunch.",
    translations: { tr: "çıtır, gevrek", de: "knusprig", es: "crujiente", fr: "croustillant", it: "croccante", ru: "хрустящий" },
    example_en: "Maya visits to buy a warm crispy loaf of bread.",
    example_translations: {
      tr: "Maya sıcak ve çıtır bir somun ekmek almak için ziyaret eder.",
      de: "Maya kommt vorbei, um einen warmen, knusprigen Laib Brot zu kaufen.",
      es: "Maya va a comprar una barra de pan caliente y crujiente.",
      fr: "Maya vient acheter une miche de pain chaude et croustillante.",
      it: "Maya va a comprare una pagnotta di pane calda e croccante.",
      ru: "Майя заходит купить буханку теплого хрустящего хлеба.",
    },
  },
  school: {
    phonetic: "/skuːl/",
    definition_en: "An institution for educating children or students.",
    translations: { tr: "okul", de: "Schule", es: "escuela", fr: "école", it: "scuola", ru: "школа" },
    example_en: "The children walk to school together every morning.",
    example_translations: {
      tr: "Çocuklar her sabah birlikte okula yürürler.",
      de: "Die Kinder gehen jeden Morgen zusammen zur Schule.",
      es: "Los niños caminan juntos a la escuela todas las mañanas.",
      fr: "Les enfants vont ensemble à l'école tous les matins.",
      it: "I bambini vanno a scuola insieme ogni mattina.",
      ru: "Дети каждое утро вместе идут в школу.",
    },
  },
  money: {
    phonetic: "/ˈmʌn.i/",
    definition_en: "A medium of exchange in the form of coins and banknotes.",
    translations: { tr: "para", de: "Geld", es: "dinero", fr: "argent", it: "denaro, soldi", ru: "деньги" },
    example_en: "He saved money to buy a new bicycle.",
    example_translations: {
      tr: "Yeni bir bisiklet almak için para biriktirdi.",
      de: "Er sparte Geld, um ein neues Fahrrad zu kaufen.",
      es: "Ahorró dinero para comprar una bicicleta nueva.",
      fr: "Il a économisé de l'argent pour acheter un nouveau vélo.",
      it: "Ha risparmiato denaro per comprare una nuova bicicletta.",
      ru: "Он копил деньги, чтобы купить новый велосипед.",
    },
  },
  computer: {
    phonetic: "/kəmˈpjuː.tər/",
    definition_en: "An electronic device for storing and processing data.",
    translations: { tr: "bilgisayar", de: "Computer", es: "computadora", fr: "ordinateur", it: "computer", ru: "компьютер" },
    example_en: "She works on her computer from morning until evening.",
    example_translations: {
      tr: "Sabahtan akşama kadar bilgisayarında çalışıyor.",
      de: "Sie arbeitet von morgens bis abends an ihrem Computer.",
      es: "Ella trabaja en su computadora desde la mañana hasta la noche.",
      fr: "Elle travaille sur son ordinateur du matin au soir.",
      it: "Lavora al computer da mattina a sera.",
      ru: "Она работает за компьютером с утра до вечера.",
    },
  },
  family: {
    phonetic: "/ˈfæm.əl.i/",
    definition_en: "A group consisting of parents and children living together.",
    translations: { tr: "aile", de: "Familie", es: "familia", fr: "famille", it: "famiglia", ru: "семья" },
    example_en: "Her family gathers every Sunday for a big dinner.",
    example_translations: {
      tr: "Ailesi her pazar büyük bir akşam yemeği için toplanır.",
      de: "Ihre Familie versammelt sich jeden Sonntag zu einem großen Abendessen.",
      es: "Su familia se reúne todos los domingos para una gran cena.",
      fr: "Sa famille se réunit chaque dimanche pour un grand dîner.",
      it: "La sua famiglia si riunisce ogni domenica per una grande cena.",
      ru: "Её семья собирается каждое воскресенье за большим ужином.",
    },
  },
  world: {
    phonetic: "/wɜːld/",
    definition_en: "The earth together with all of its countries and peoples.",
    translations: { tr: "dünya", de: "Welt", es: "mundo", fr: "monde", it: "mondo", ru: "мир" },
    example_en: "They traveled around the world to discover new cultures.",
    example_translations: {
      tr: "Yeni kültürler keşfetmek için dünyayı dolaştılar.",
      de: "Sie reisten um die Welt, um neue Kulturen zu entdecken.",
      es: "Viajaron por todo el mundo para descubrir nuevas culturas.",
      fr: "Ils ont voyagé à travers le monde pour découvrir de nouvelles cultures.",
      it: "Hanno viaggiato in tutto il mondo per scoprire nuove culture.",
      ru: "Они путешествовали по всему миру, чтобы открыть для себя новые культуры.",
    },
  },
  resilient: {
    phonetic: "/rɪˈzɪl.jənt/",
    definition_en: "Able to withstand or recover quickly from difficult conditions.",
    translations: { tr: "dirençli, dayanıklı, esnek", de: "widerstandsfähig, belastbar", es: "resiliente, resistente", fr: "résilient, résistant", it: "resiliente, resistente", ru: "стойкий, жизнестойкий" },
    example_en: "Resilient teams adapt quickly when unexpected problems arise.",
    example_translations: {
      tr: "Dirençli ekipler beklenmedik sorunlar ortaya çıktığında hızla uyum sağlar.",
      de: "Widerstandsfähige Teams passen sich schnell an unerwartete Probleme an.",
      es: "Los equipos resilientes se adaptan rápido ante problemas inesperados.",
      fr: "Les équipes résilientes s'adaptent vite face aux imprévus.",
      it: "I team resilienti si adattano rapidamente ai problemi imprevisti.",
      ru: "Стойкие команды быстро адаптируются при возникновении неожиданных проблем.",
    },
  },
  deliberate: {
    phonetic: "/dɪˈlɪb.ər.ət/",
    definition_en: "Done consciously and intentionally; careful and unhurried.",
    translations: { tr: "kasıtlı, bilinçli, planlı", de: "absichtlich, bewusst", es: "deliberado, intencional", fr: "délibéré, intentionnel", it: "deliberato, intenzionale", ru: "намеренный, обдуманный" },
    example_en: "Every step in the plan was deliberate and carefully measured.",
    example_translations: {
      tr: "Plandaki her adım kasıtlı ve dikkatle ölçülmüştü.",
      de: "Jeder Schritt im Plan war bewusst und sorgfältig abgewogen.",
      es: "Cada paso del plan fue deliberado y cuidadosamente medido.",
      fr: "Chaque étape du plan était délibérée et soigneusement mesurée.",
      it: "Ogni passo del piano era deliberato e attentamente misurato.",
      ru: "Каждый шаг в плане был обдуманным и тщательно выверенным.",
    },
  },
  mitigate: {
    phonetic: "/ˈmɪt.ɪ.ɡeɪt/",
    definition_en: "To make something less severe, harmful, or painful.",
    translations: { tr: "hafifletmek, azaltmak", de: "mildern, abschwächen", es: "mitigar, reducir", fr: "atténuer, réduire", it: "mitigare, attenuare", ru: "смягчать, уменьшать" },
    example_en: "Early planning helps mitigate financial risks.",
    example_translations: {
      tr: "Erken planlama finansal riskleri azaltmaya yardımcı olur.",
      de: "Frühzeitige Planung hilft, finanzielle Risiken zu mindern.",
      es: "La planificación temprana ayuda a mitigar los riesgos financieros.",
      fr: "Une planification précoce aide à atténuer les risques financiers.",
      it: "La pianificazione tempestiva aiuta a mitigare i rischi finanziari.",
      ru: "Раннее планирование помогает смягчить финансовые риски.",
    },
  },
  ephemeral: {
    phonetic: "/ɪˈfem.ər.əl/",
    definition_en: "Lasting for a very short time.",
    translations: { tr: "kısa ömürlü, geçici", de: "vergänglich, flüchtig", es: "efímero, pasajero", fr: "éphémère, passager", it: "effimero, passeggero", ru: "мимолётный, недолговечный" },
    example_en: "Cherry blossoms are famous for their ephemeral beauty.",
    example_translations: {
      tr: "Kiraz çiçekleri kısa ömürlü güzellikleriyle ünlüdür.",
      de: "Kirschblüten sind berühmt für ihre vergängliche Schönheit.",
      es: "Las flores de cerezo son famosas por su belleza efímera.",
      fr: "Les fleurs de cerisier sont célèbres pour leur beauté éphémère.",
      it: "I fiori di ciliegio sono famosi per la loro bellezza effimera.",
      ru: "Цветы сакуры славятся своей мимолётной красотой.",
    },
  },
  ubiquitous: {
    phonetic: "/juːˈbɪk.wɪ.təs/",
    definition_en: "Present, appearing, or found everywhere.",
    translations: { tr: "her yerde bulunan, yaygın", de: "allgegenwärtig", es: "ubicuo, omnipresente", fr: "omniprésent", it: "onnipresente, ubiquo", ru: "вездесущий, повсеместный" },
    example_en: "Smartphones have become ubiquitous in modern daily life.",
    example_translations: {
      tr: "Akıllı telefonlar modern günlük yaşamda her yerde bulunur hale geldi.",
      de: "Smartphones sind im modernen Alltag allgegenwärtig geworden.",
      es: "Los teléfonos inteligentes se han vuelto omnipresentes en la vida moderna.",
      fr: "Les smartphones sont devenus omniprésents dans la vie quotidienne.",
      it: "Gli smartphone sono diventati onnipresenti nella vita quotidiana moderna.",
      ru: "Смартфоны стали повсеместными в современной повседневной жизни.",
    },
  },
  coherent: {
    phonetic: "/kəʊˈhɪə.rənt/",
    definition_en: "Logical, well-organized, and consistent.",
    translations: { tr: "tutarlı, uyumlu", de: "kohärent, schlüssig", es: "coherente, lógico", fr: "cohérent, logique", it: "coerente, logico", ru: "связный, последовательный" },
    example_en: "She presented a clear and coherent argument during the debate.",
    example_translations: {
      tr: "Tartışma sırasında açık ve tutarlı bir argüman sundu.",
      de: "Sie präsentierte während der Debatte ein klares und schlüssiges Argument.",
      es: "Presentó un argumento claro y coherente durante el debate.",
      fr: "Elle a présenté un argument clair et cohérent pendant le débat.",
      it: "Ha presentato un argomento chiaro e coerente durante il dibattito.",
      ru: "Она представила ясный и последовательный аргумент во время дебатов.",
    },
  },
  detrimental: {
    phonetic: "/ˌdet.rɪˈmen.təl/",
    definition_en: "Tending to cause harm or damage.",
    translations: { tr: "zararlı, hasar veren", de: "schädlich, nachteilig", es: "perjudicial, dañino", fr: "nuisible, préjudiciable", it: "dannoso, nocivo", ru: "вредный, пагубный" },
    example_en: "Lack of sleep can be detrimental to concentration.",
    example_translations: {
      tr: "Uyku eksikliği konsantrasyon için zararlı olabilir.",
      de: "Schlafmangel kann schädlich für die Konzentration sein.",
      es: "La falta de sueño puede ser perjudicial para la concentración.",
      fr: "Le manque de sommeil peut être nuisible à la concentration.",
      it: "La mancanza di sonno può essere dannosa per la concentrazione.",
      ru: "Недостаток сна может быть вредным для концентрации.",
    },
  },
  routine: {
    phonetic: "/ruːˈtiːn/",
    definition_en: "A regular sequence of actions followed habitually.",
    translations: { tr: "rutin, alışılmış düzen", de: "Routine, Alltag", es: "rutina", fr: "routine", it: "routine", ru: "рутина, распорядок" },
    example_en: "A simple morning routine helps you start the day calmly.",
    example_translations: {
      tr: "Basit bir sabah rutini güne sakin başlamanıza yardımcı olur.",
      de: "Eine einfache Morgenroutine hilft dir, ruhig in den Tag zu starten.",
      es: "Una rutina matutina sencilla te ayuda a empezar el día con calma.",
      fr: "Une routine matinale simple vous aide à commencer la journée calmement.",
      it: "Una semplice routine mattutina ti aiuta a iniziare la giornata con calma.",
      ru: "Простой утренний распорядок помогает спокойно начать день.",
    },
  },
  repair: {
    phonetic: "/rɪˈpeər/",
    definition_en: "To fix or restore something damaged to working condition.",
    translations: { tr: "tamir etmek, onarmak", de: "reparieren, instand setzen", es: "reparar, arreglar", fr: "réparer", it: "riparare", ru: "чинить, ремонтировать" },
    example_en: "He learned how to repair his bicycle by himself.",
    example_translations: {
      tr: "Bisikletini kendi başına nasıl tamir edeceğini öğrendi.",
      de: "Er lernte, wie man sein Fahrrad selbst repariert.",
      es: "Aprendió a reparar su bicicleta por sí mismo.",
      fr: "Il a appris à réparer son vélo lui-même.",
      it: "Ha imparato a riparare la sua bicicletta da solo.",
      ru: "Он научился самостоятельно чинить свой велосипед.",
    },
  },
  happy: {
    phonetic: "/ˈhæp.i/",
    definition_en: "Feeling or showing pleasure, joy, or contentment.",
    translations: { tr: "mutlu, neşeli", de: "glücklich, froh", es: "feliz, contento", fr: "heureux, joyeux", it: "felice, contento", ru: "счастливый, радостный" },
    example_en: "She was very happy to hear the good news.",
    example_translations: {
      tr: "İyi haberi duyduğuna çok mutlu oldu.",
      de: "Sie war sehr glücklich, die gute Nachricht zu hören.",
      es: "Estaba muy feliz de escuchar la buena noticia.",
      fr: "Elle était très heureuse d'apprendre la bonne nouvelle.",
      it: "Era molto felice di sentire la buona notizia.",
      ru: "Она была очень рада услышать хорошие новости.",
    },
  },
  love: {
    phonetic: "/lʌv/",
    definition_en: "A strong feeling of deep affection and care.",
    translations: { tr: "sevgi, aşk, sevmek", de: "Liebe, lieben", es: "amor, amar", fr: "amour, aimer", it: "amore, amare", ru: "любовь, любить" },
    example_en: "They share a deep love for music and travel.",
    example_translations: {
      tr: "Müzik ve seyahate karşı derin bir sevgi paylaşıyorlar.",
      de: "Sie teilen eine tiefe Liebe zur Musik und zum Reisen.",
      es: "Comparten un profundo amor por la música y los viajes.",
      fr: "Ils partagent un profond amour pour la musique et les voyages.",
      it: "Condividono un profondo amore per la musica e i viaggi.",
      ru: "Их объединяет глубокая любовь к музыке и путешествиям.",
    },
  },
  music: {
    phonetic: "/ˈmjuː.zɪk/",
    definition_en: "Vocal or instrumental sounds combined to produce harmony.",
    translations: { tr: "müzik", de: "Musik", es: "música", fr: "musique", it: "musica", ru: "музыка" },
    example_en: "Soft music helps me focus while studying.",
    example_translations: {
      tr: "Yumuşak müzik ders çalışırken odaklanmama yardımcı oluyor.",
      de: "Leise Musik hilft mir beim Lernen, mich zu konzentrieren.",
      es: "La música suave me ayuda a concentrarme mientras estudio.",
      fr: "La musique douce m'aide à me concentrer pendant que j'étudie.",
      it: "La musica soffusa mi aiuta a concentrarmi mentre studio.",
      ru: "Тихая музыка помогает мне сосредоточиться во время учёбы.",
    },
  },
  dream: {
    phonetic: "/driːm/",
    definition_en: "A cherished aspiration, ambition, or images seen during sleep.",
    translations: { tr: "rüya, hayal", de: "Traum", es: "sueño", fr: "rêve", it: "sogno", ru: "мечта, сон" },
    example_en: "Her biggest dream is to speak five languages fluently.",
    example_translations: {
      tr: "En büyük hayali beş dili akıcı bir şekilde konuşmak.",
      de: "Ihr größter Traum ist es, fünf Sprachen fließend zu sprechen.",
      es: "Su mayor sueño es hablar cinco idiomas con fluidez.",
      fr: "Son plus grand rêve est de parler cinq langues couramment.",
      it: "Il suo più grande sogno è parlare fluentemente cinque lingue.",
      ru: "Её самая большая мечта — свободно говорить на пяти языках.",
    },
  },
  coffee: {
    phonetic: "/ˈkɒf.i/",
    definition_en: "A hot drink made from roasted and ground coffee beans.",
    translations: { tr: "kahve", de: "Kaffee", es: "café", fr: "café", it: "caffè", ru: "кофе" },
    example_en: "He drinks a cup of black coffee before work.",
    example_translations: {
      tr: "İşten önce bir fincan sade kahve içer.",
      de: "Er trinkt vor der Arbeit eine Tasse schwarzen Kaffee.",
      es: "Bebe una taza de café negro antes del trabajo.",
      fr: "Il boit une tasse de café noir avant le travail.",
      it: "Beve una tazza di caffè nero prima del lavoro.",
      ru: "Он выпивает чашку чёрного кофе перед работой.",
    },
  },
  bread: {
    phonetic: "/bred/",
    definition_en: "A staple food made of flour, water, and yeast baked together.",
    translations: { tr: "ekmek", de: "Brot", es: "pan", fr: "pain", it: "pane", ru: "хлеб" },
    example_en: "Fresh bread smells wonderful in the morning.",
    example_translations: {
      tr: "Taze ekmek sabahları harika kokar.",
      de: "Frisches Brot riecht morgens wunderbar.",
      es: "El pan fresco huele maravillosamente por la mañana.",
      fr: "Le pain frais sent merveilleusement bon le matin.",
      it: "Il pane fresco profuma meravigliosamente al mattino.",
      ru: "Свежий хлеб чудесно пахнет по утрам.",
    },
  },
  table: {
    phonetic: "/ˈteɪ.bəl/",
    definition_en: "A piece of furniture with a flat top supported by legs.",
    translations: { tr: "masa, tablo", de: "Tisch, Tabelle", es: "mesa, tabla", fr: "table, tableau", it: "tavolo, tabella", ru: "стол, таблица" },
    example_en: "Please put the keys on the wooden table.",
    example_translations: {
      tr: "Lütfen anahtarları ahşap masanın üzerine koy.",
      de: "Bitte leg die Schlüssel auf den Holztisch.",
      es: "Por favor, pon las llaves sobre la mesa de madera.",
      fr: "S'il te plaît, pose les clés sur la table en bois.",
      it: "Per favore, metti le chiavi sul tavolo di legno.",
      ru: "Пожалуйста, положи ключи на деревянный стол.",
    },
  },
  window: {
    phonetic: "/ˈwɪn.dəʊ/",
    definition_en: "An opening in a wall fitted with glass to admit light or air.",
    translations: { tr: "pencere", de: "Fenster", es: "ventana", fr: "fenêtre", it: "finestra", ru: "окно" },
    example_en: "She opened the window to let in the cool breeze.",
    example_translations: {
      tr: "Serin esintiyi içeri almak için pencereyi açtı.",
      de: "Sie öffnete das Fenster, um die kühle Brise hereinzulassen.",
      es: "Abrió la ventana para dejar entrar la brisa fresca.",
      fr: "Elle a ouvert la fenêtre pour laisser entrer la brise fraîche.",
      it: "Ha aperto la finestra per far entrare la brezza fresca.",
      ru: "Она открыла окно, чтобы впустить прохладный ветерок.",
    },
  },
  teacher: {
    phonetic: "/ˈtiː.tʃər/",
    definition_en: "A person who teaches, especially in a school.",
    translations: { tr: "öğretmen", de: "Lehrer, Lehrerin", es: "profesor, maestra", fr: "professeur, enseignant", it: "insegnante, professore", ru: "учитель, преподаватель" },
    example_en: "Our teacher explained the grammar rule with clear examples.",
    example_translations: {
      tr: "Öğretmenimiz dilbilgisi kuralını net örneklerle açıkladı.",
      de: "Unser Lehrer erklärte die Grammatikregel mit klaren Beispielen.",
      es: "Nuestro profesor explicó la regla gramatical con ejemplos claros.",
      fr: "Notre professeur a expliqué la règle de grammaire avec des exemples clairs.",
      it: "Il nostro insegnante ha spiegato la regola grammaticale con esempi chiari.",
      ru: "Наш учитель объяснил грамматическое правило на понятных примерах.",
    },
  },
  student: {
    phonetic: "/ˈstjuː.dənt/",
    definition_en: "A person who is studying at a school or university.",
    translations: { tr: "öğrenci", de: "Schüler, Student", es: "estudiante, alumno", fr: "étudiant, élève", it: "studente, alunno", ru: "студент, ученик" },
    example_en: "Every student practiced new vocabulary before the quiz.",
    example_translations: {
      tr: "Her öğrenci sınavdan önce yeni kelimeleri çalıştı.",
      de: "Jeder Schüler übte vor dem Quiz neue Vokabeln.",
      es: "Cada estudiante practicó el nuevo vocabulario antes del examen.",
      fr: "Chaque étudiant a pratiqué le nouveau vocabulaire avant le quiz.",
      it: "Ogni studente ha ripassato il nuovo vocabolario prima del quiz.",
      ru: "Каждый ученик повторил новые слова перед тестом.",
    },
  },
  language: {
    phonetic: "/ˈlæŋ.ɡwɪdʒ/",
    definition_en: "The system of spoken or written words used for human communication.",
    translations: { tr: "dil, lisan", de: "Sprache", es: "idioma, lengua", fr: "langue, langage", it: "lingua, linguaggio", ru: "язык" },
    example_en: "Learning a new language opens doors to new friendships.",
    example_translations: {
      tr: "Yeni bir dil öğrenmek yeni dostluklara kapı açar.",
      de: "Eine neue Sprache zu lernen öffnet Türen zu neuen Freundschaften.",
      es: "Aprender un nuevo idioma abre puertas a nuevas amistades.",
      fr: "Apprendre une nouvelle langue ouvre des portes à de nouvelles amitiés.",
      it: "Imparare una nuova lingua apre le porte a nuove amicizie.",
      ru: "Изучение нового языка открывает двери к новым знакомствам.",
    },
  },
  future: {
    phonetic: "/ˈfjuː.tʃər/",
    definition_en: "The time that is yet to come.",
    translations: { tr: "gelecek, istikbal", de: "Zukunft", es: "futuro", fr: "futur, avenir", it: "futuro", ru: "будущее" },
    example_en: "Good habits today build a brighter future.",
    example_translations: {
      tr: "Bugünkü iyi alışkanlıklar daha parlak bir gelecek kurar.",
      de: "Gute Gewohnheiten heute bauen eine bessere Zukunft.",
      es: "Los buenos hábitos de hoy construyen un futuro más brillante.",
      fr: "Les bonnes habitudes d'aujourd'hui bâtissent un avenir meilleur.",
      it: "Le buone abitudini di oggi costruiscono un futuro più luminoso.",
      ru: "Хорошие привычки сегодня строят более светлое будущее.",
    },
  },
  success: {
    phonetic: "/səkˈses/",
    definition_en: "The accomplishment of an aim or purpose.",
    translations: { tr: "başarı", de: "Erfolg", es: "éxito", fr: "succès, réussite", it: "successo", ru: "успех" },
    example_en: "Consistent daily practice is the key to success.",
    example_translations: {
      tr: "Düzenli günlük pratik başarının anahtarıdır.",
      de: "Regelmäßiges tägliches Üben ist der Schlüssel zum Erfolg.",
      es: "La práctica diaria constante es la clave del éxito.",
      fr: "La pratique quotidienne régulière est la clé du succès.",
      it: "La pratica quotidiana costante è la chiave del successo.",
      ru: "Регулярная ежедневная практика — ключ к успеху.",
    },
  },
  knowledge: {
    phonetic: "/ˈnɒl.ɪdʒ/",
    definition_en: "Facts, information, and skills acquired through experience or education.",
    translations: { tr: "bilgi, birikim", de: "Wissen, Kenntnis", es: "conocimiento", fr: "connaissance, savoir", it: "conoscenza, sapere", ru: "знание, знания" },
    example_en: "Reading widely expands your knowledge of the world.",
    example_translations: {
      tr: "Geniş kapsamlı okumak dünya hakkındaki bilgini artırır.",
      de: "Viel zu lesen erweitert dein Wissen über die Welt.",
      es: "Leer ampliamente amplía tu conocimiento del mundo.",
      fr: "Lire largement enrichit votre connaissance du monde.",
      it: "Leggere molto amplia la tua conoscenza del mondo.",
      ru: "Широкое чтение расширяет твои знания о мире.",
    },
  },
  freedom: {
    phonetic: "/ˈfriː.dəm/",
    definition_en: "The power or right to act, speak, or think freely.",
    translations: { tr: "özgürlük, hürriyet", de: "Freiheit", es: "libertad", fr: "liberté", it: "libertà", ru: "свобода" },
    example_en: "Education gives people the freedom to choose their path.",
    example_translations: {
      tr: "Eğitim insanlara kendi yolunu seçme özgürlüğü verir.",
      de: "Bildung gibt den Menschen die Freiheit, ihren Weg zu wählen.",
      es: "La educación da a las personas la libertad de elegir su camino.",
      fr: "L'éducation donne aux gens la liberté de choisir leur voie.",
      it: "L'istruzione dà alle persone la libertà di scegliere la propria strada.",
      ru: "Образование даёт людям свободу выбирать свой путь.",
    },
  },
  health: {
    phonetic: "/helθ/",
    definition_en: "The state of being free from illness or injury.",
    translations: { tr: "sağlık", de: "Gesundheit", es: "salud", fr: "santé", it: "salute", ru: "здоровье" },
    example_en: "Regular exercise is essential for good health.",
    example_translations: {
      tr: "Düzenli egzersiz iyi bir sağlık için gereklidir.",
      de: "Regelmäßige Bewegung ist wichtig für eine gute Gesundheit.",
      es: "El ejercicio regular es esencial para una buena salud.",
      fr: "L'exercice régulier est essentiel pour une bonne santé.",
      it: "L'esercizio regolare è essenziale per una buona salute.",
      ru: "Регулярные упражнения необходимы для крепкого здоровья.",
    },
  },
  travel: {
    phonetic: "/ˈtræv.əl/",
    definition_en: "To make a journey from one place to another.",
    translations: { tr: "seyahat, seyahat etmek", de: "reisen, Reise", es: "viajar, viaje", fr: "voyager, voyage", it: "viaggiare, viaggio", ru: "путешествовать, путешествие" },
    example_en: "We plan to travel by train across Europe next summer.",
    example_translations: {
      tr: "Gelecek yaz Avrupa boyunca trenle seyahat etmeyi planlıyoruz.",
      de: "Wir planen, nächsten Sommer mit dem Zug durch Europa zu reisen.",
      es: "Planeamos viajar en tren por Europa el próximo verano.",
      fr: "Nous prévoyons de voyager en train à travers l'Europe l'été prochain.",
      it: "Pianifichiamo di viaggiare in treno attraverso l'Europa la prossima estate.",
      ru: "Следующим летом мы планируем путешествовать на поезде по Европе.",
    },
  },
  learn: {
    phonetic: "/lɜːn/",
    definition_en: "To gain knowledge or skill by studying or experience.",
    translations: { tr: "öğrenmek", de: "lernen", es: "aprender", fr: "apprendre", it: "imparare", ru: "учить, изучать" },
    example_en: "It is never too late to learn a new skill.",
    example_translations: {
      tr: "Yeni bir beceri öğrenmek için asla geç değildir.",
      de: "Es ist nie zu spät, eine neue Fähigkeit zu lernen.",
      es: "Nunca es demasiado tarde para aprender una nueva habilidad.",
      fr: "Il n'est jamais trop tard pour apprendre une nouvelle compétence.",
      it: "Non è mai troppo tardi per imparare una nuova abilità.",
      ru: "Никогда не поздно изучить новый навык.",
    },
  },
  remember: {
    phonetic: "/rɪˈmem.bər/",
    definition_en: "To recall something to one's mind from memory.",
    translations: { tr: "hatırlamak, anımsamak", de: "sich erinnern", es: "recordar", fr: "se souvenir, retenir", it: "ricordare", ru: "помнить, вспоминать" },
    example_en: "I still remember the first word I learned in German.",
    example_translations: {
      tr: "Almancada öğrendiğim ilk kelimeyi hâlâ hatırlıyorum.",
      de: "Ich erinnere mich noch an das erste Wort, das ich auf Deutsch gelernt habe.",
      es: "Todavía recuerdo la primera palabra que aprendí en alemán.",
      fr: "Je me souviens encore du premier mot que j'ai appris en allemand.",
      it: "Ricordo ancora la prima parola che ho imparato in tedesco.",
      ru: "Я до сих пор помню первое слово, которое выучил на немецком.",
    },
  },
  focus: {
    phonetic: "/ˈfəʊ.kəs/",
    definition_en: "The center of interest or concentrated attention.",
    translations: { tr: "odak, odaklanmak", de: "Fokus, sich konzentrieren", es: "enfoque, concentrarse", fr: "concentration, se concentrer", it: "attenzione, concentrarsi", ru: "фокус, сосредоточиться" },
    example_en: "Turn off notifications to keep your focus during study.",
    example_translations: {
      tr: "Çalışırken odağını korumak için bildirimleri kapat.",
      de: "Schalte Benachrichtigungen aus, um beim Lernen fokussiert zu bleiben.",
      es: "Desactiva las notificaciones para mantener tu enfoque al estudiar.",
      fr: "Désactivez les notifications pour rester concentré pendant l'étude.",
      it: "Disattiva le notifiche per mantenere la concentrazione durante lo studio.",
      ru: "Отключите уведомления, чтобы сохранять фокус во время учёбы.",
    },
  },
  challenge: {
    phonetic: "/ˈtʃæl.ɪndʒ/",
    definition_en: "A demanding task or situation that tests someone's abilities.",
    translations: { tr: "meydan okuma, zorluk", de: "Herausforderung", es: "desafío, reto", fr: "défi, challenge", it: "sfida", ru: "вызов, испытание" },
    example_en: "Learning Russian grammar was an exciting challenge for him.",
    example_translations: {
      tr: "Rusça dilbilgisi öğrenmek onun için heyecan verici bir zorluktu.",
      de: "Russische Grammatik zu lernen war eine spannende Herausforderung für ihn.",
      es: "Aprender gramática rusa fue un desafío emocionante para él.",
      fr: "Apprendre la grammaire russe était un défi passionnant pour lui.",
      it: "Imparare la grammatica russa è stata una sfida entusiasmante per lui.",
      ru: "Изучение русской грамматики стало для него увлекательным испытанием.",
    },
  },
  solution: {
    phonetic: "/səˈluː.ʃən/",
    definition_en: "A means of solving a problem or dealing with a difficult situation.",
    translations: { tr: "çözüm", de: "Lösung", es: "solución", fr: "solution", it: "soluzione", ru: "решение" },
    example_en: "The team worked together to find a practical solution.",
    example_translations: {
      tr: "Ekip pratik bir çözüm bulmak için birlikte çalıştı.",
      de: "Das Team arbeitete zusammen, um eine praktische Lösung zu finden.",
      es: "El equipo trabajó unido para encontrar una solución práctica.",
      fr: "L'équipe a travaillé ensemble pour trouver une solution pratique.",
      it: "Il team ha lavorato insieme per trovare una soluzione pratica.",
      ru: "Команда работала вместе, чтобы найти практическое решение.",
    },
  },
  experience: {
    phonetic: "/ɪkˈspɪə.ri.əns/",
    definition_en: "Practical contact with and observation of facts or events.",
    translations: { tr: "deneyim, tecrübe", de: "Erfahrung, Erlebnis", es: "experiencia", fr: "expérience", it: "esperienza", ru: "опыт, впечатление" },
    example_en: "Living abroad was an unforgettable experience for her.",
    example_translations: {
      tr: "Yurt dışında yaşamak onun için unutulmaz bir deneyimdi.",
      de: "Im Ausland zu leben war eine unvergessliche Erfahrung für sie.",
      es: "Vivir en el extranjero fue una experiencia inolvidable para ella.",
      fr: "Vivre à l'étranger a été une expérience inoubliable pour elle.",
      it: "Vivere all'estero è stata un'esperienza indimenticabile per lei.",
      ru: "Жизнь за границей стала для неё незабываемым опытом.",
    },
  },
  opportunity: {
    phonetic: "/ˌɒp.əˈtjuː.nə.ti/",
    definition_en: "A set of circumstances that makes it possible to do something.",
    translations: { tr: "fırsat, olanak", de: "Gelegenheit, Chance", es: "oportunidad", fr: "opportunité, occasion", it: "opportunità, occasione", ru: "возможность, шанс" },
    example_en: "This scholarship is a great opportunity for young researchers.",
    example_translations: {
      tr: "Bu burs genç araştırmacılar için harika bir fırsattır.",
      de: "Dieses Stipendium ist eine großartige Gelegenheit für junge Forscher.",
      es: "Esta beca es una gran oportunidad para jóvenes investigadores.",
      fr: "Cette bourse est une grande opportunité pour les jeunes chercheurs.",
      it: "Questa borsa di studio è una grande opportunità per i giovani ricercatori.",
      ru: "Эта стипендия — отличная возможность для молодых исследователей.",
    },
  },
  important: {
    phonetic: "/ɪmˈpɔː.tənt/",
    definition_en: "Of great significance or value.",
    translations: { tr: "önemli", de: "wichtig", es: "importante", fr: "important", it: "importante", ru: "важный" },
    example_en: "Clear communication is very important in any project.",
    example_translations: {
      tr: "Açık iletişim her projede çok önemlidir.",
      de: "Klare Kommunikation ist in jedem Projekt sehr wichtig.",
      es: "La comunicación clara es muy importante en cualquier proyecto.",
      fr: "Une communication claire est très importante dans tout projet.",
      it: "Una comunicazione chiara è molto importante in ogni progetto.",
      ru: "Чёткая коммуникация очень важна в любом проекте.",
    },
  },
  beautiful: {
    phonetic: "/ˈbjuː.tɪ.fəl/",
    definition_en: "Pleasing the senses or mind aesthetically.",
    translations: { tr: "güzel", de: "schön, wunderschön", es: "hermoso, bello", fr: "beau, magnifique", it: "bello, splendido", ru: "красивый, прекрасный" },
    example_en: "We watched a beautiful sunset over the mountains.",
    example_translations: {
      tr: "Dağların üzerinde güzel bir gün batımı izledik.",
      de: "Wir beobachteten einen wunderschönen Sonnenuntergang über den Bergen.",
      es: "Vimos una hermosa puesta de sol sobre las montañas.",
      fr: "Nous avons regardé un magnifique coucher de soleil sur les montagnes.",
      it: "Abbiamo guardato uno splendido tramonto sulle montagne.",
      ru: "Мы наблюдали красивый закат над горами.",
    },
  },
  strong: {
    phonetic: "/strɒŋ/",
    definition_en: "Having the power to resist force or endure difficulty.",
    translations: { tr: "güçlü, kuvvetli", de: "stark, kräftig", es: "fuerte", fr: "fort, solide", it: "forte", ru: "сильный, крепкий" },
    example_en: "A strong foundation makes advanced topics much easier.",
    example_translations: {
      tr: "Güçlü bir temel ileri düzey konuları çok daha kolay hale getirir.",
      de: "Ein starkes Fundament macht fortgeschrittene Themen viel einfacher.",
      es: "Una base fuerte hace que los temas avanzados sean mucho más fáciles.",
      fr: "Une base solide rend les sujets avancés beaucoup plus faciles.",
      it: "Una base forte rende gli argomenti avanzati molto più facili.",
      ru: "Крепкая основа делает сложные темы гораздо проще.",
    },
  },
  quality: {
    phonetic: "/ˈkwɒl.ə.ti/",
    definition_en: "The standard of something as measured against other things of a similar kind.",
    translations: { tr: "kalite, nitelik", de: "Qualität", es: "calidad", fr: "qualité", it: "qualità", ru: "качество" },
    example_en: "The company focuses on quality rather than speed alone.",
    example_translations: {
      tr: "Şirket yalnızca hıza değil kaliteye odaklanıyor.",
      de: "Das Unternehmen konzentriert sich auf Qualität statt nur auf Geschwindigkeit.",
      es: "La empresa se enfoca en la calidad en lugar de solo la velocidad.",
      fr: "L'entreprise privilégie la qualité plutôt que la seule vitesse.",
      it: "L'azienda punta sulla qualità piuttosto che sulla sola velocità.",
      ru: "Компания делает ставку на качество, а не только на скорость.",
    },
  },
  strategy: {
    phonetic: "/ˈstræt.ə.dʒi/",
    definition_en: "A careful plan of action designed to achieve a long-term goal.",
    translations: { tr: "strateji, plan", de: "Strategie", es: "estrategia", fr: "stratégie", it: "strategia", ru: "стратегия" },
    example_en: "Spaced repetition is an effective strategy for long-term memory.",
    example_translations: {
      tr: "Aralıklı tekrar uzun süreli hafıza için etkili bir stratejidir.",
      de: "Verteiltes Wiederholen ist eine wirksame Strategie für das Langzeitgedächtnis.",
      es: "La repetición espaciada es una estrategia eficaz para la memoria a largo plazo.",
      fr: "La répétition espacée est une stratégie efficace pour la mémoire à long terme.",
      it: "La ripetizione spaziata è una strategia efficace per la memoria a lungo termine.",
      ru: "Интервальное повторение — эффективная стратегия для долговременной памяти.",
    },
  },
  ok: {
    phonetic: "/ˌəʊˈkeɪ/",
    definition_en: "Satisfactory, acceptable, or used to express agreement.",
    translations: { tr: "tamam, peki, iyi", de: "in Ordnung, gut", es: "vale, de acuerdo, bien", fr: "d'accord, bien", it: "va bene, d'accordo", ru: "хорошо, ладно" },
    example_en: "Is everything ok with your new schedule?",
    example_translations: {
      tr: "Yeni programınla ilgili her şey yolunda mı?",
      de: "Ist mit deinem neuen Zeitplan alles in Ordnung?",
      es: "¿Todo está bien con tu nuevo horario?",
      fr: "Tout va bien avec ton nouvel emploi du temps ?",
      it: "Va tutto bene con il tuo nuovo programma?",
      ru: "Всё ли в порядке с твоим новым расписанием?",
    },
  },
  okay: {
    phonetic: "/ˌəʊˈkeɪ/",
    definition_en: "Used to express agreement, acceptance, or that something is satisfactory.",
    translations: { tr: "tamam, peki, yolunda", de: "in Ordnung, einverstanden", es: "de acuerdo, está bien", fr: "d'accord, entendu", it: "va bene, inteso", ru: "хорошо, ладно, всё в порядке" },
    example_en: "Okay, let's start the lesson right now.",
    example_translations: {
      tr: "Tamam, derse hemen şimdi başlayalım.",
      de: "Okay, lass uns jetzt sofort mit der Lektion beginnen.",
      es: "De acuerdo, empecemos la lección ahora mismo.",
      fr: "D'accord, commençons la leçon tout de suite.",
      it: "Va bene, iniziamo la lezione proprio adesso.",
      ru: "Хорошо, давай начнём урок прямо сейчас.",
    },
  },
  hello: {
    phonetic: "/həˈləʊ/",
    definition_en: "Used as a greeting or to begin a conversation.",
    translations: { tr: "merhaba, selam", de: "hallo, guten Tag", es: "hola", fr: "bonjour, salut", it: "ciao, salve", ru: "привет, здравствуйте" },
    example_en: "Hello, it is very nice to meet you today.",
    example_translations: {
      tr: "Merhaba, bugün seninle tanışmak çok güzel.",
      de: "Hallo, es freut mich sehr, dich heute kennenzulernen.",
      es: "Hola, es un placer conocerte hoy.",
      fr: "Bonjour, je suis ravi de te rencontrer aujourd'hui.",
      it: "Ciao, è un piacere conoscerti oggi.",
      ru: "Здравствуйте, очень приятно познакомиться с вами сегодня.",
    },
  },
  hi: {
    phonetic: "/haɪ/",
    definition_en: "Used as a friendly, informal greeting.",
    translations: { tr: "selam, merhaba", de: "hi, hallo", es: "hola", fr: "salut, coucou", it: "ciao", ru: "привет" },
    example_en: "Hi, how has your week been so far?",
    example_translations: {
      tr: "Selam, haftan şimdiye kadar nasıl geçti?",
      de: "Hi, wie war deine Woche bisher?",
      es: "Hola, ¿cómo ha ido tu semana hasta ahora?",
      fr: "Salut, comment s'est passée ta semaine jusqu'ici ?",
      it: "Ciao, com'è andata la tua settimana finora?",
      ru: "Привет, как проходит твоя неделя?",
    },
  },
  yes: {
    phonetic: "/jes/",
    definition_en: "Used to give an affirmative response or express agreement.",
    translations: { tr: "evet", de: "ja", es: "sí", fr: "oui", it: "sì", ru: "да" },
    example_en: "Yes, I would love to join the speaking club.",
    example_translations: {
      tr: "Evet, konuşma kulübüne katılmayı çok isterim.",
      de: "Ja, ich würde sehr gerne dem Sprachclub beitreten.",
      es: "Sí, me encantaría unirme al club de conversación.",
      fr: "Oui, j'adorerais rejoindre le club de conversation.",
      it: "Sì, mi piacerebbe molto unirmi al club di conversazione.",
      ru: "Да, я с удовольствием присоединюсь к разговорному клубу.",
    },
  },
  no: {
    phonetic: "/nəʊ/",
    definition_en: "Used to give a negative response or express refusal.",
    translations: { tr: "hayır, yok", de: "nein", es: "no", fr: "non", it: "no", ru: "нет" },
    example_en: "No, thank you, I already had coffee this morning.",
    example_translations: {
      tr: "Hayır, teşekkür ederim, bu sabah zaten kahve içtim.",
      de: "Nein, danke, ich habe heute Morgen schon Kaffee getrunken.",
      es: "No, gracias, ya tomé café esta mañana.",
      fr: "Non, merci, j'ai déjà bu du café ce matin.",
      it: "No, grazie, ho già preso il caffè stamattina.",
      ru: "Нет, спасибо, я уже пил кофе этим утром.",
    },
  },
  please: {
    phonetic: "/pliːz/",
    definition_en: "Used in polite requests or questions.",
    translations: { tr: "lütfen", de: "bitte", es: "por favor", fr: "s'il vous plaît", it: "per favore", ru: "пожалуйста" },
    example_en: "Could you please repeat that sentence more slowly?",
    example_translations: {
      tr: "Bu cümleyi lütfen daha yavaş tekrar edebilir misiniz?",
      de: "Könnten Sie diesen Satz bitte langsamer wiederholen?",
      es: "¿Podrías repetir esa frase más despacio, por favor?",
      fr: "Pourriez-vous répéter cette phrase plus lentement, s'il vous plaît ?",
      it: "Potresti ripetere quella frase più lentamente, per favore?",
      ru: "Не могли бы вы повторить это предложение помедленнее, пожалуйста?",
    },
  },
  sorry: {
    phonetic: "/ˈsɒr.i/",
    definition_en: "Feeling regret, apology, or sympathy.",
    translations: { tr: "üzgünüm, özür dilerim, pardon", de: "Entschuldigung, tut mir leid", es: "lo siento, perdón", fr: "désolé, pardon", it: "scusa, mi dispiace", ru: "извини, простите" },
    example_en: "Sorry for being a few minutes late to the meeting.",
    example_translations: {
      tr: "Toplantıya birkaç dakika geç kaldığım için özür dilerim.",
      de: "Entschuldigung, dass ich ein paar Minuten zu spät zum Treffen komme.",
      es: "Lo siento por llegar unos minutos tarde a la reunión.",
      fr: "Désolé d'être arrivé avec quelques minutes de retard à la réunion.",
      it: "Mi dispiace di essere arrivato con qualche minuto di ritardo alla riunione.",
      ru: "Извините, что опоздал на встречу на несколько минут.",
    },
  },
  thanks: {
    phonetic: "/θæŋks/",
    definition_en: "An expression of gratitude.",
    translations: { tr: "teşekkürler, sağ ol", de: "danke, vielen Dank", es: "gracias", fr: "merci", it: "grazie", ru: "спасибо" },
    example_en: "Thanks for helping me prepare for the exam.",
    example_translations: {
      tr: "Sınava hazırlanmama yardım ettiğin için teşekkürler.",
      de: "Danke, dass du mir bei der Prüfungsvorbereitung geholfen hast.",
      es: "Gracias por ayudarme a prepararme para el examen.",
      fr: "Merci de m'avoir aidé à préparer l'examen.",
      it: "Grazie per avermi aiutato a prepararmi per l'esame.",
      ru: "Спасибо, что помог мне подготовиться к экзамену.",
    },
  },
  goodbye: {
    phonetic: "/ˌɡʊdˈbaɪ/",
    definition_en: "Used to express good wishes when parting.",
    translations: { tr: "hoşça kal, güle güle", de: "auf Wiedersehen, tschüss", es: "adiós, hasta luego", fr: "au revoir", it: "arrivederci, addio", ru: "до свидания, пока" },
    example_en: "Goodbye everyone, see you in next week's session.",
    example_translations: {
      tr: "Herkese hoşça kalın, gelecek haftaki oturumda görüşürüz.",
      de: "Auf Wiedersehen zusammen, bis zur Sitzung nächste Woche.",
      es: "Adiós a todos, nos vemos en la sesión de la próxima semana.",
      fr: "Au revoir à tous, à la séance de la semaine prochaine.",
      it: "Arrivederci a tutti, ci vediamo alla sessione della prossima settimana.",
      ru: "До свидания всем, увидимся на занятии на следующей неделе.",
    },
  },
  welcome: {
    phonetic: "/ˈwel.kəm/",
    definition_en: "Gladly received; used to greet someone warmly.",
    translations: { tr: "hoş geldin, rica ederim", de: "willkommen, gern geschehen", es: "bienvenido, de nada", fr: "bienvenue, de rien", it: "benvenuto, prego", ru: "добро пожаловать, пожалуйста" },
    example_en: "Welcome to our global language club!",
    example_translations: {
      tr: "Küresel dil kulübümüze hoş geldiniz!",
      de: "Willkommen in unserem globalen Sprachclub!",
      es: "¡Bienvenido a nuestro club global de idiomas!",
      fr: "Bienvenue dans notre club de langues mondial !",
      it: "Benvenuto nel nostro club linguistico globale!",
      ru: "Добро пожаловать в наш глобальный языковой клуб!",
    },
  },
  help: {
    phonetic: "/help/",
    definition_en: "To assist or make it easier for someone to do something.",
    translations: { tr: "yardım, yardım etmek", de: "Hilfe, helfen", es: "ayuda, ayudar", fr: "aide, aider", it: "aiuto, aiutare", ru: "помощь, помогать" },
    example_en: "Can you help me understand this grammar rule?",
    example_translations: {
      tr: "Bu dilbilgisi kuralını anlamama yardım edebilir misin?",
      de: "Kannst du mir helfen, diese Grammatikregel zu verstehen?",
      es: "¿Puedes ayudarme a entender esta regla gramatical?",
      fr: "Peux-tu m'aider à comprendre cette règle de grammaire ?",
      it: "Puoi aiutarmi a capire questa regola grammaticale?",
      ru: "Можешь помочь мне понять это грамматическое правило?",
    },
  },
  today: {
    phonetic: "/təˈdeɪ/",
    definition_en: "On or in the course of this present day.",
    translations: { tr: "bugün", de: "heute", es: "hoy", fr: "aujourd'hui", it: "oggi", ru: "сегодня" },
    example_en: "We learned ten new words in class today.",
    example_translations: {
      tr: "Bugün derste on yeni kelime öğrendik.",
      de: "Wir haben heute im Unterricht zehn neue Wörter gelernt.",
      es: "Hoy aprendimos diez palabras nuevas en clase.",
      fr: "Nous avons appris dix nouveaux mots en classe aujourd'hui.",
      it: "Oggi abbiamo imparato dieci parole nuove in classe.",
      ru: "Сегодня на уроке мы выучили десять новых слов.",
    },
  },
  tomorrow: {
    phonetic: "/təˈmɒr.əʊ/",
    definition_en: "On the day after today.",
    translations: { tr: "yarın", de: "morgen", es: "mañana", fr: "demain", it: "domani", ru: "завтра" },
    example_en: "Our reading club meets tomorrow evening at eight.",
    example_translations: {
      tr: "Okuma kulübümüz yarın akşam saat sekizde buluşuyor.",
      de: "Unser Leseclub trifft sich morgen Abend um acht.",
      es: "Nuestro club de lectura se reúne mañana por la tarde a las ocho.",
      fr: "Notre club de lecture se réunit demain soir à vingt heures.",
      it: "Il nostro club di lettura si incontra domani sera alle otto.",
      ru: "Наш читательский клуб встречается завтра вечером в восемь.",
    },
  },
  morning: {
    phonetic: "/ˈmɔː.nɪŋ/",
    definition_en: "The period of time from sunrise to noon.",
    translations: { tr: "sabah", de: "Morgen", es: "mañana", fr: "matin", it: "mattina", ru: "утро" },
    example_en: "I review my flashcards for ten minutes every morning.",
    example_translations: {
      tr: "Her sabah on dakika boyunca kelime kartlarımı tekrar ederim.",
      de: "Ich wiederhole jeden Morgen zehn Minuten lang meine Lernkarten.",
      es: "Repaso mis tarjetas de vocabulario diez minutos cada mañana.",
      fr: "Je révise mes cartes mémoire pendant dix minutes chaque matin.",
      it: "Ripasso le mie flashcard per dieci minuti ogni mattina.",
      ru: "Каждое утро я повторяю карточки со словами по десять минут.",
    },
  },
  night: {
    phonetic: "/naɪt/",
    definition_en: "The period of darkness between sunset and sunrise.",
    translations: { tr: "gece", de: "Nacht", es: "noche", fr: "nuit", it: "notte", ru: "ночь" },
    example_en: "Good night, get plenty of rest before tomorrow.",
    example_translations: {
      tr: "İyi geceler, yarından önce bolca dinlen.",
      de: "Gute Nacht, ruh dich vor morgen gut aus.",
      es: "Buenas noches, descansa mucho antes de mañana.",
      fr: "Bonne nuit, repose-toi bien avant demain.",
      it: "Buonanotte, riposati bene prima di domani.",
      ru: "Спокойной ночи, хорошо отдохни перед завтрашним днём.",
    },
  },
};

// Ters indeks: `${lang}:${variant}` -> English headword
const REVERSE_INDEX = new Map<string, string>();
for (const [enWord, entry] of Object.entries(BUILT_IN_MULTI_LANG_WORDS)) {
  for (const [langCode, transStr] of Object.entries(entry.translations)) {
    for (const part of transStr.split(",")) {
      const norm = part.trim().toLowerCase().replace(/\s+/g, " ");
      const revKey = `${langCode}:${norm}`;
      if (norm && !REVERSE_INDEX.has(revKey)) {
        REVERSE_INDEX.set(revKey, enWord);
      }
    }
  }
}

const memoryMap = new Map<string, CachedWordEntry>();
let storageHydrated = false;

export function normalizeWordTerm(word: string): string {
  return (word || "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function buildWordCacheKey(
  word: string,
  targetLang: string,
  nativeLang: string
): string {
  const t = (targetLang || "en").trim().toLowerCase();
  const n = (nativeLang || "tr").trim().toLowerCase();
  return `${t}:${n}:${normalizeWordTerm(word)}`;
}

function isValidCachedEntry(entry: CachedWordEntry): boolean {
  const trans = (entry.translation || "").trim();
  if (!trans) return false;
  if (entry.nativeLang === "ru" && !CYRILLIC_RE.test(trans)) return false;
  if (
    entry.targetLang !== entry.nativeLang &&
    (entry.nativeLang === "tr" || entry.nativeLang === "ru") &&
    trans.toLowerCase() === normalizeWordTerm(entry.word)
  ) {
    return false;
  }
  return true;
}

export function deleteCachedWordEntry(
  word: string,
  targetLang: string,
  nativeLang: string
): void {
  const norm = normalizeWordTerm(word);
  if (!norm) return;
  hydrateFromLocalStorage();
  const key = buildWordCacheKey(norm, targetLang, nativeLang);
  if (memoryMap.delete(key)) {
    persistToLocalStorage();
  }
}

function hydrateFromLocalStorage() {
  if (storageHydrated || typeof window === "undefined") return;
  storageHydrated = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      for (const [key, val] of Object.entries(parsed)) {
        if (val && typeof val === "object") {
          const entry = val as CachedWordEntry;
          if (isValidCachedEntry(entry)) {
            memoryMap.set(key, entry);
          }
        }
      }
    }
  } catch {
    // Sessizce geç
  }
}

function persistToLocalStorage() {
  if (typeof window === "undefined") return;
  try {
    const entries = Array.from(memoryMap.entries())
      .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
      .slice(0, MAX_LOCAL_ENTRIES);
    const obj: Record<string, CachedWordEntry> = {};
    for (const [k, v] of entries) {
      obj[k] = v;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Kota aşımında sessizce geç
  }
}

function lookupBuiltInPool(
  word: string,
  targetLang: string,
  nativeLang: string
): CachedWordEntry | null {
  const norm = normalizeWordTerm(word);
  const t = (targetLang || "en").trim().toLowerCase();
  const n = (nativeLang || "tr").trim().toLowerCase();
  if (!norm) return null;

  // 1. İngilizce -> hedef dil doğrudan eşleşme
  if (t === "en" && BUILT_IN_MULTI_LANG_WORDS[norm]) {
    const item = BUILT_IN_MULTI_LANG_WORDS[norm];
    if (n === "en") {
      return {
        word: norm,
        targetLang: t,
        nativeLang: n,
        phonetic: item.phonetic,
        translation: item.definition_en,
        definition: item.definition_en,
        exampleTarget: item.example_en,
        exampleNative: "",
        source: "common_vocab",
        updatedAt: Date.now(),
      };
    }
    const trans = item.translations[n];
    if (!trans) return null;
    return {
      word: norm,
      targetLang: t,
      nativeLang: n,
      phonetic: item.phonetic,
      translation: trans,
      definition: item.definition_en,
      exampleTarget: item.example_en,
      exampleNative: item.example_translations[n] || "",
      source: "common_vocab",
      updatedAt: Date.now(),
    };
  }

  // 2. Çapraz dil ters eşleşme (örn. tr->ru, de->en, ru->tr)
  const enKey = REVERSE_INDEX.get(`${t}:${norm}`);
  if (enKey && BUILT_IN_MULTI_LANG_WORDS[enKey]) {
    const item = BUILT_IN_MULTI_LANG_WORDS[enKey];
    const exampleTarget = item.example_translations[t] || "";
    if (n === "en") {
      return {
        word: norm,
        targetLang: t,
        nativeLang: n,
        phonetic: "",
        translation: enKey,
        definition: item.definition_en,
        exampleTarget,
        exampleNative: exampleTarget ? item.example_en : "",
        source: "common_vocab",
        updatedAt: Date.now(),
      };
    }
    if (n === t) return null;
    const trans = item.translations[n];
    if (!trans) return null;
    return {
      word: norm,
      targetLang: t,
      nativeLang: n,
      phonetic: "",
      translation: trans,
      definition: "",
      exampleTarget,
      exampleNative: exampleTarget ? item.example_translations[n] || "" : "",
      source: "common_vocab",
      updatedAt: Date.now(),
    };
  }

  return null;
}

export function getCachedWordEntry(
  word: string,
  targetLang: string,
  nativeLang: string
): CachedWordEntry | null {
  const norm = normalizeWordTerm(word);
  if (!norm) return null;
  hydrateFromLocalStorage();

  const key = buildWordCacheKey(norm, targetLang, nativeLang);
  const memHit = memoryMap.get(key);
  if (memHit) {
    if (isValidCachedEntry(memHit)) {
      return memHit;
    }
    memoryMap.delete(key);
    persistToLocalStorage();
  }

  const builtInHit = lookupBuiltInPool(norm, targetLang, nativeLang);
  if (builtInHit && isValidCachedEntry(builtInHit)) {
    return builtInHit;
  }

  return null;
}

export function setCachedWordEntry(
  entry: Omit<CachedWordEntry, "updatedAt"> & { updatedAt?: number }
): void {
  const norm = normalizeWordTerm(entry.word);
  const t = (entry.targetLang || "en").trim().toLowerCase();
  const n = (entry.nativeLang || "tr").trim().toLowerCase();
  if (!norm) return;

  const normalizedEntry: CachedWordEntry = {
    word: norm,
    targetLang: t,
    nativeLang: n,
    phonetic: (entry.phonetic || "").trim(),
    translation: (entry.translation || "").trim(),
    definition: (entry.definition || "").trim(),
    exampleTarget: (entry.exampleTarget || "").trim(),
    exampleNative: (entry.exampleTarget || "").trim()
      ? (entry.exampleNative || "").trim()
      : "",
    source: entry.source === "gemini" ? "memory_cache" : entry.source || "memory_cache",
    updatedAt: entry.updatedAt || Date.now(),
  };

  if (!isValidCachedEntry(normalizedEntry)) return;

  hydrateFromLocalStorage();
  const key = buildWordCacheKey(norm, t, n);
  memoryMap.set(key, normalizedEntry);
  persistToLocalStorage();
}
