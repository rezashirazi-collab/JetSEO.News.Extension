// Sample data for the store screenshots and the smoke check (tools/shots.ps1): stubs chrome.* and fetch so panel.html
// draws without an account or a server. Every outlet, site and headline here is made up. ?shot=<tab> opens that list.
(() => {
  // shots.ps1 writes manifest.json's version here, so «چه چیزی تازه است» stays shut
  const VERSION = "__VERSION__";
  // The smoke check (shots.ps1 -Check) reads the drawn page: an error of the panel's is written on <html data-errors>.
  const errors = [];
  const fail = (what) => { errors.push(String(what).slice(0, 300)); document.documentElement.dataset.errors = errors.join(" | "); };
  window.addEventListener("error", (e) => fail(e.message));
  // after the panel's own listener has had its turn: a rejection it handles (a NewsPrefsError's toast) is no failure
  window.addEventListener("unhandledrejection", (e) => setTimeout(() => { if (!e.defaultPrevented) fail(e.reason?.stack ?? e.reason); }));
  const consoleError = console.error;
  console.error = (...args) => { fail(args.join(" ")); consoleError(...args); };
  const shot = new URLSearchParams(location.search).get("shot") || "dash";
  const NOW = "2026-11-25T10:30:00";
  const at = (minutes) => new Date(Date.parse(NOW) - minutes * 60000 + 3.5 * 3600000).toISOString().slice(0, 19);
  const SRC = {
    a: ["خبرگزاری الف", "alef-news.example"], b: ["روزنامه ب", "roozname-b.example"], p: ["پایگاه خبری پ", "paygah-p.example"],
    t: ["خبرگزاری ت", "te-news.example"], s: ["سایت خبری ث", "se-khabar.example"], j: ["اقتصاد روز ج", "eghtesad-j.example"],
    c: ["ورزش‌نامه چ", "varzesh-ch.example"], h: ["فناوری‌نگار ح", "fanavari-h.example"], o: ["خبر نمونه", "yournews.example"],
  };
  const TG = ["کانال خبر فوری", "کانال اقتصاد امروز", "کانال ورزش ۳۶۵", "کانال شهر ما", "کانال فناوری"];
  const item = (key, title, minutes, n) => ({ title, source: SRC[key][0], domain: SRC[key][1], url: `https://${SRC[key][1]}/news/${n}`, at: at(minutes) });
  // order = the sites in the order they told it (o = the team's own site)
  const story = (id, title, topic, order, first, more = {}) => {
    const items = [...order].map((k, n) => item(k, n % 3 === 1 && more.alt ? more.alt : title, Math.max(2, first - n * Math.ceil(first / (order.length + 1))), id * 100 + n));
    return { id, title, topic, sources: more.sources ?? items.length, channels: 0, recent: 0, ours: order.includes("o"), watch: false, telegramLead: 0, trend: null,
      mark: null, firstSource: items[0].source, firstAt: items[0].at, items, ...more, alt: undefined };
  };
  const taken = (by, minutes) => ({ status: "taken", by, at: at(minutes) });
  const stories = [
    story(1, "پیش‌بینی بارش نخستین برف پاییزی در تهران و ۱۲ استان", "society", "abptosjch", 96, { sources: 11, channels: 6, recent: 4, telegramLead: 14, alt: "هشدار هواشناسی: برف و کولاک در راه ۱۲ استان" }),
    story(2, "آغاز ثبت‌نام آزمون سراسری ۱۴۰۶ از هفته آینده", "society", "tabpsjh", 74, { sources: 9, recent: 3, watch: true, alt: "جزئیات ثبت‌نام آزمون سراسری ۱۴۰۶ اعلام شد" }),
    story(3, "قیمت طلا و سکه امروز ۴ آذر؛ ثبات در بازار", "economy", "jaobpts", 150, { sources: 8, trend: { source: "گوگل", text: "قیمت طلا" } }),
    story(4, "رونمایی از نخستین خودروی برقی تولید داخل در نمایشگاه خودرو", "economy", "ajbhpts", 58, { recent: 2, mark: taken("مریم احمدی", 20), alt: "خودروی برقی تولید داخل رونمایی شد؛ قیمت و زمان عرضه" }),
    story(5, "افزایش پروازهای فوق‌العاده برای تعطیلات پایان آذر", "society", "btapsj", 41, { recent: 3 }),
    story(6, "برنامه هفته دوازدهم لیگ برتر فوتبال اعلام شد", "sport", "caobts", 130, {}),
    story(7, "تمدید مهلت ثبت‌نام وام ازدواج تا پایان آذر", "economy", "jabps", 115, { mark: taken("علی رضایی", 72) }),
    story(8, "عرضه نسخه جدید سیستم‌عامل گوشی‌های هوشمند با قابلیت‌های هوش مصنوعی", "tech", "hapbt", 88, { channels: 3 }),
    story(9, "قرعه‌کشی مرحله حذفی جام باشگاه‌های آسیا انجام شد", "sport", "octab", 170, {}),
    story(10, "نرخ بلیت قطار برای سفرهای زمستانی اعلام شد", "economy", "pjab", 64, {}),
    story(11, "برگزیدگان جشنواره فیلم کوتاه تهران معرفی شدند", "culture", "boas", 200, {}),
    story(12, "رصدخانه ملی نخستین تصویر خود از یک کهکشان دوردست را منتشر کرد", "tech", "hbo", 185, {}),
  ];
  const rivals = (s) => s.items.filter((i) => i.domain !== SRC.o[1]).slice(0, 4).map((i) => i.source);
  const gapStories = [stories[4], stories[7], stories[9]].map((s) => ({ ...s, competitors: rivals(s) }));
  const tgStory = (id, title, channels, first, more = {}) => ({ id, title, sources: 0, channels, mark: null, watch: false, ours: false,
    firstSource: TG[id % TG.length], firstAt: at(first),
    items: TG.slice(0, Math.min(channels, TG.length)).map((c, n) => ({ title, source: c, domain: "t.me", telegram: true, url: `https://t.me/s/sample/${id}${n}`, at: at(first - n * 3) })), ...more });
  const tgOnly = [
    tgStory(201, "ویدئوی لحظه بارش تگرگ در شیراز", 5, 22),
    tgStory(202, "اطلاعیه تعطیلی مدارس نوبت عصر در سه استان", 4, 17, { watch: true }),
    tgStory(203, "تغییر ساعت کاری مترو در روز جمعه", 3, 35),
    tgStory(204, "صف طولانی خرید بلیت دیدار پایانی جام حذفی", 3, 48),
  ];
  const F = { g: "Global Wire", l: "The Daily Ledger", t: "Tech Courier", w: "World Desk", s: "Science Brief", m: "Market Post" };
  const foreign = (id, title, order, first, more = {}) => {
    const items = [...order].map((k, n) => ({ title: n === 1 && more.alt ? more.alt : title, source: F[k], url: `https://example.org/${k}/${id}${n}`, at: at(first - n * Math.ceil(first / (order.length + 1))) }));
    return { id: `f${id}`, title, sources: items.length, core: 0, recent: 0, mark: null, watch: false, covers: [], ours: [], firstAt: items[0].at, items, ...more, alt: undefined };
  };
  const foreignStories = [
    foreign(1, "Chipmaker unveils new AI processor aimed at thin laptops", "tglwm", 320, { core: 3, recent: 3, key: "ai processor laptop", alt: "New laptop AI chip promises all-day battery life",
      covers: [{ title: "پردازنده جدید AI برای لپ‌تاپ‌های باریک معرفی شد", url: "https://fanavari-h.example/news/9001", source: "فناوری‌نگار ح" }] }),
    foreign(2, "Central banks signal slower pace of rate cuts in 2027", "mlgw", 410, { core: 2, key: "rate cuts 2027" }),
    foreign(3, "Space agency confirms launch window for lunar cargo mission", "sgwt", 250, { core: 2, recent: 2, key: "lunar cargo mission", mark: taken("سارا کریمی", 35) }),
    foreign(4, "Automakers agree on a common fast-charging standard", "tlm", 520, { core: 1, key: "fast charging standard" }),
    foreign(5, "Large study links regular sleep schedule to heart health", "sgl", 600, { core: 1, key: "sleep heart health" }),
    foreign(6, "Streaming platforms raise subscription prices across Europe", "lwm", 700, { core: 1, key: "streaming prices" }),
  ];
  const mine = [-6, 12, 0, 35, null, 48, -3, 9, null, 21, 64, -10].map((lag, n) => ({ title: stories[n % stories.length].title, url: `https://yournews.example/news/${n}`, at: at(60 + n * 55),
    lagMinutes: lag, firstCompetitor: lag == null ? null : SRC["abptsj"[n % 6]][0] }));
  const KW = {
    "قیمت طلا": 201000, "خودروی برقی": 33100, "ثبت نام آزمون سراسری": 90500,
    "زمان واریز یارانه آذر": 135000, "یارانه آذر کی واریز میشود": 90500, "یارانه چیست": 6600, "چرا یارانه من قطع شد": 40500, "علت قطع یارانه": 33100,
    "یارانه نقدی چقدر است": 27100, "آیا یارانه افزایش می یابد": 14800, "چگونه یارانه بگیریم": 9900, "نتیجه اعتراض به قطع یارانه": 12100, "یارانه امروز": 74000,
    "آخرین اخبار یارانه": 49500, "مبلغ یارانه دهک ها چقدر است": 18100, "کالابرگ یارانه چیست": 22200, "یارانه معیشتی کی واریز میشود": 60500, "استعلام یارانه با کد ملی": 110000,
    "ثبت نام یارانه": 8100, "یارانه نان": 5400, "تفاوت یارانه نقدی و معیشتی": 2900, "معنی دهک بندی یارانه": 1900, "کدام دهک ها یارانه میگیرند": 16500,
    "یارانه چند دهک حذف میشود": null, "ماجرای حذف یارانه سه دهک": 4400,
  };
  const DRAFT = {
    id: "d1", storyId: 1, kind: "new", story: "پیش‌بینی بارش نخستین برف پاییزی در تهران و ۱۲ استان", at: at(12), credits: 21, message: null, status: "done",
    result: {
      titles: ["نخستین برف پاییزی در راه تهران و ۱۲ استان", "برف کی به تهران می‌رسد؟", "هشدار برف در ۱۲ استان؛ چه کنیم؟"],
      lead: "سازمان هواشناسی از آغاز بارش نخستین برف پاییزی در تهران و ۱۲ استان دیگر از فردا خبر داد.",
      body: "## زمان بارش\n\nبارش از بامداد فردا در ارتفاعات آغاز می‌شود و تا پایان هفته ادامه دارد. به گزارش خبرگزاری الف، بیشترین بارش در نیمه شمالی است.\n\n## توصیه به رانندگان\n\nپلیس راه از رانندگان خواسته است زنجیر چرخ همراه داشته باشند.",
      meta: "نخستین برف پاییزی از فردا در تهران و ۱۲ استان می‌بارد؛ زمان بارش و توصیه‌های پلیس راه.", tags: ["برف", "هواشناسی", "تهران"],
      notes: ["دو منبع درباره ساعت شروع بارش اختلاف دارند."], sources: [{ name: SRC.a[0], url: `https://${SRC.a[1]}/news/1` }, { name: SRC.b[0], url: `https://${SRC.b[1]}/news/1` }],
      warnings: { numbers: ["35"], quotes: [], names: [], similar: 4 }, words: 520,
    },
  };
  const DATA = {
    writes: { now: NOW, drafts: [DRAFT, { ...DRAFT, id: "d0", status: "failed", credits: 0, at: at(400), story: "برنامه هفته دوازدهم لیگ برتر فوتبال اعلام شد", message: "متن هیچ‌کدام از منابع این خبر خوانده نشد. اعتباری کم نشد.", result: null }] },
    state: { user: { name: "سردبیر نمونه" }, access: { role: "owner", daysLeft: 24, trial: false, ownerName: "سردبیر نمونه" }, panelUrl: "https://www.jetseo.ir/panel/NewsModule", writing: { maxCredits: 32, left: null }, wordpress: null,
      sites: [{ id: 1, domain: "yournews.example", hasFeed: true, competitors: 6 }], teamTopics: [], foreignNews: true, foreignCategories: ["general", "economy", "tech", "science"],
      topics: [{ key: "politics", name: "سیاسی" }, { key: "economy", name: "اقتصادی" }, { key: "society", name: "اجتماعی" }, { key: "sport", name: "ورزشی" }, { key: "tech", name: "علم و فناوری" }, { key: "culture", name: "فرهنگی" }] },
    topics: { now: NOW, updatedAt: at(2), risingMinutes: 60, teamHidden: 2, stories },
    // POST watched: the stories of the followed words (newsPrefs.watch below, and the team's), also of one site alone
    watched: { now: NOW, stories: [stories[1], stories[2], stories[5],
      story(13, "سود سهام عدالت دو دهک دیگر واریز شد", "economy", "j", 52, { watch: true, watchWord: "سهام عدالت" })].map((s) => ({ ...s, watch: true })) },
    gap: { now: NOW, updatedAt: at(2), risingMinutes: 60, minCompetitors: 2, competitors: 6, site: "yournews.example", stories: gapStories },
    telegram: { now: NOW, updatedAt: at(2), minChannels: 2, stories: tgOnly, posts: [] },
    mine: { now: NOW, items: mine },
    foreign: { now: NOW, updatedAt: at(5), minSources: 2, risingHours: 6, stories: foreignStories },
    google: { trends: [["قیمت طلا", "200K+"], ["ثبت نام آزمون سراسری", "100K+"], ["پیش بینی هوای تهران", "100K+"], ["خودروی برقی", "50K+"], ["وام ازدواج", "20K+"], ["بلیت قطار", "20K+"], ["لیگ برتر", "10K+"]].map(([title, traffic]) => ({ title, traffic, news: [] })) },
    // Wikipedia's own pictures and first sentences; the second picture does not exist, as one filtered in Iran: its card is
    // drawn without it
    wiki: { day: "2026-11-24", items: [
      ["برف", 8400, 1200, "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/CargoNet_Di_12_Euro_4000_L%C3%B8nsdal_-_Bolna.jpg/250px-CargoNet_Di_12_Euro_4000_L%C3%B8nsdal_-_Bolna.jpg",
        "بَرف یکی از ریزش‌های آسمانی و نیز نام پوششی است که از آن بر زمین تشکیل می‌گردد."],
      ["آزمون_سراسری", 12600, 2100, "https://thumb.wikimedia.org/wikipedia/commons/thumb/0/00/missing.jpg/250px-missing.jpg",
        "آزمون سراسری آزمونی است که هر سال برای پذیرش دانشجو در دانشگاه‌های ایران برگزار می‌شود."],
      ["خودروی_برقی", 5200, 1040, "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Tesla_Model_3_%282023%29_Autofr%C3%BChling_Ulm_IMG_9282.jpg/250px-Tesla_Model_3_%282023%29_Autofr%C3%BChling_Ulm_IMG_9282.jpg",
        "خودروی برقی یا خودروی الکتریکی به خودرویی گفته می‌شود که نیروی محرکهٔ آن به‌طور کامل یا اصلی از یک یا چند موتور الکتریکی تأمین می‌شود و انرژی مورد نیاز خود را معمولاً از باتری قابل‌شارژ دریافت می‌کند."],
      ["کهکشان", 3600, 900, "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c3/NGC_4414_%28NASA-med%29.jpg/250px-NGC_4414_%28NASA-med%29.jpg",
        "کهکشان‌ها سامانه‌هایی بزرگ و با اندازه و مرز مشخصی هستند که از ستاره‌ها، ماده تاریک و غبار کیهانی تشکیل شده‌اند."],
      ["سرزمین_مادری_(مجموعه_تلویزیونی)", 2700, 900]].map(([article, views, base, thumb, summary]) => ({ article, views, base, thumb, summary })) },
    // «شبکه‌های اجتماعی»: the channels' stories with media and in text, videos, the rising phrases
    social: (() => {
      const post = (n, title, views, min, perHour, kind, duration) => ({ title, url: `https://t.me/s/sample/s${n}`, at: at(min), channel: TG[n % TG.length], domain: `t.me/sample${n % TG.length}`, views, perHour, relative: perHour ? 2.6 : null, kind, duration, reactions: Math.round(views / 40) });
      const entry = (id, kind, title, channels, sites, first, perHour, topic, more = {}) => {
        const posts = Array.from({ length: channels }, (_, n) => post(id + n, title, Math.round(42000 / (n + 1)), first - n * 6, n < 2 ? Math.round(perHour / (n + 1)) : null, kind, kind === "video" ? 48 : null));
        return { id, title, url: posts[0].url, kind, duration: kind === "video" ? 48 : null, channels, sites, views: posts.reduce((s, p) => s + p.views, 0), perHour, relative: 3.4,
          firstAt: at(first), lastAt: at(first - (channels - 1) * 6), topic, watch: false, watchWord: null, firstChannel: posts[0].channel, leadMinutes: sites ? 18 : null, trend: null, mark: null,
          spark: [900, 2400, 6100, 12800, 21000, 30500, 38000], reactions: posts.reduce((s, p) => s + p.reactions, 0), reactionTop: "👍", posts, ...more };
      };
      return { now: NOW, updatedAt: at(2),
        media: [
          entry(301, "video", "ویدئوی لحظه بارش تگرگ در شیراز", 5, 0, 38, 16400, "society"),
          entry(311, "video", "گل دقیقه نود در دیدار حساس هفته", 4, 6, 150, 9200, "sport", { mark: { status: "taken", by: "سارا", at: at(25) } }),
          entry(321, "photo", "تصاویر نخستین برف پاییزی در ارتفاعات", 3, 2, 95, 3100, "society", { trend: { source: "گوگل", text: "پیش بینی هوای تهران" } }),
        ],
        plain: [
          entry(331, "text", "اطلاعیه تعطیلی مدارس نوبت عصر در سه استان", 5, 0, 30, 7400, "society", { watch: true, watchWord: "مدارس" }),
          entry(341, "text", "نرخ تازه طلا و سکه اعلام شد", 4, 8, 140, 5200, "economy", { trend: { source: "گوگل", text: "قیمت طلا" } }),
          entry(351, "text", "زمان ثبت نام آزمون سراسری مشخص شد", 3, 3, 200, 1800, "society"),
        ],
        videos: [
          { source: "aparat", title: "ده ترفند ساده برای عکاسی با گوشی", url: "https://www.aparat.com/v/sample1", at: at(600), channel: "کانال نمونه فنی", views: 18400, duration: 412, section: "داغ‌ترین‌ها", poster: null, topic: "tech", watch: false },
          { source: "aparat", title: "سفر یک‌روزه به روستای پلکانی", url: "https://www.aparat.com/v/sample2", at: at(1300), channel: "سفرنامه نمونه", views: 9600, duration: 55, section: "جذاب‌ترین‌ها", poster: null, topic: "culture", watch: false },
          { source: "youtube", title: "خودروی برقی در زمستان چقدر شارژ نگه می‌دارد؟", url: "https://www.youtube.com/watch?v=sample00001", at: at(900), channel: "فناوری‌نگار نمونه", views: 64200, duration: 780, section: "خودروی برقی", topic: "tech", watch: false },
          { source: "youtube", title: "تحلیل بازار طلا در هفته پیش رو", url: "https://www.youtube.com/watch?v=sample00002", at: at(300), channel: "اقتصاد روز نمونه", views: 21300, duration: null, section: null, topic: "economy", watch: false },
        ],
        words: [
          { text: "بارش تگرگ در شیراز", channels: 5, posts: 9, ratio: 41.5, title: "ویدئوی لحظه بارش تگرگ در شیراز", url: "https://t.me/s/sample/s301", story: 301 },
          { text: "تعطیلی مدارس", channels: 5, posts: 8, ratio: 18, title: "اطلاعیه تعطیلی مدارس نوبت عصر در سه استان", url: "https://t.me/s/sample/s331", story: 331 },
          { text: "آزمون سراسری", channels: 3, posts: 4, ratio: 6.2, title: "زمان ثبت نام آزمون سراسری مشخص شد", url: "https://t.me/s/sample/s351", story: 351 },
        ] };
    })(),
    // «کارنامه تیم»: the team's week of «نوشتم», the most written first; a member with none at the end
    "team-week": { members: [
      { name: "مریم احمدی", me: false, written: 14, first: 5, days: [2, 3, 1, 2, 3, 2, 1] },
      { name: "سردبیر نمونه", me: true, written: 7, first: 1, days: [0, 0, 1, 0, 3, 2, 1] },
      { name: "علی رضایی", me: false, written: 4, first: 0, days: [1, 0, 0, 2, 0, 1, 0] },
      { name: "سارا کریمی", me: false, written: 0, first: 0, days: [0, 0, 0, 0, 0, 0, 0] }] },
    days: { solar: "۴ آذر", gregorian: "25 November", occasions: ["روز جهانی مبارزه با خشونت علیه زنان"], entries: [{ what: "درگذشت فیدل کاسترو، رهبر پیشین کوبا", ago: 10 }, { what: "امضای پیمان ضد کمینترن میان آلمان و ژاپن", ago: 90 }] },
  };

  const DAYS = [DATA.days,
    { solar: "۵ آذر", gregorian: "26 November", occasions: ["روز مقاومت بسیج"], entries: [{ what: "تأسیس دانشگاه تهران", ago: 90 }, { what: "انتشار نخستین شماره روزنامه اطلاعات", ago: 99 }] },
    { solar: "۶ آذر", gregorian: "27 November", occasions: [], entries: [{ what: "درگذشت ژرژ پمپیدو", ago: 52 }] },
    { solar: "۷ آذر", gregorian: "28 November", occasions: ["روز نیروی دریایی"], entries: [] },
    { solar: "۸ آذر", gregorian: "29 November", occasions: [], entries: [{ what: "تصویب طرح تقسیم فلسطین در سازمان ملل", ago: 79 }] },
    { solar: "۹ آذر", gregorian: "30 November", occasions: ["روز جهانی یادبود قربانیان جنگ شیمیایی"], entries: [{ what: "تولد مارک تواین", ago: 191 }] },
    { solar: "۱۰ آذر", gregorian: "1 December", occasions: ["روز مجلس", "روز جهانی ایدز"], entries: [{ what: "شهادت آیت‌الله سید حسن مدرس", ago: 89 }] },
    { solar: "۱۱ آذر", gregorian: "2 December", occasions: [], entries: [{ what: "تاجگذاری ناپلئون", ago: 222 }] }];
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  window.fetch = async (url, options = {}) => {
    const u = new URL(url);
    if (u.hostname === "suggestqueries.google.com") {
      const q = u.searchParams.get("q");
      const extra = q.split(" ").filter((w) => w !== "یارانه");
      return json([q, Object.keys(KW).filter((p) => extra.every((w) => ` ${p} `.includes(` ${w} `))).slice(0, 9)]);
    }
    const name = u.pathname.split("/").pop();
    // «نوشتن با هوش مصنوعی»: a run that is written by the second question
    if (name === "write") {
      DATA.writes.drafts.unshift({ ...DRAFT, id: "d2", status: "reading", story: "سوژه تازه", at: NOW, result: undefined });
      return new Response(JSON.stringify({ id: "d2" }), { status: 202, headers: { "Content-Type": "application/json" } });
    }
    if (u.pathname.includes("/write/")) {
      const d = DATA.writes.drafts.find((x) => x.id === name);
      if (d.status !== "done") d.status = d.status === "reading" ? "writing" : "done";
      return json(d.status === "done" ? { ...d, result: DRAFT.result } : d);
    }
    if (name === "keywords") return json({ keywords: JSON.parse(options.body).filter((k) => KW[k] != null).map((keyword) => ({ keyword, volume: KW[keyword], informational: false })) });
    // days?offset=n: a day of its own for each n (the dashboard's tomorrow, the week ahead)
    if (name === "days") return json(DAYS[+(u.searchParams.get("offset") ?? 0)] ?? DAYS[0]);
    return json(DATA[name] ?? {});
  };

  const area = (seed = {}) => {
    const store = { ...seed };
    const pick = (keys) => (keys == null ? { ...store } : Object.fromEntries([].concat(typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys)).filter((k) => k in store).map((k) => [k, store[k]])));
    return { get: async (keys) => pick(keys), set: async (values) => { Object.assign(store, values); }, remove: async (keys) => { [].concat(keys).forEach((k) => delete store[k]); } };
  };
  const ok = async () => true;
  window.chrome = {
    storage: {
      local: area({ newsAccount: { token: "sample", userName: "سردبیر نمونه" }, newsVersionSeen: VERSION, newsSeen: { started: true },
        // «برنامه نوشتن امروز»: a week of «نوشتم», today's one published (its article is in «مطالب ما»)
        newsPlanLog: (() => {
          const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toLocaleDateString("en-CA"); };
          const row = (key) => ({ key, title: key, kind: "explain", angles: key, why: [{ text: "ترند گوگل", tone: "trend" }] });
          return { [day(4)]: { done: [row("a")] }, [day(2)]: { done: [row("a"), row("b"), row("c")], first: ["a"] }, [day(1)]: { done: [row("a"), row("b")] },
            [day(0)]: { done: [row("خودروی برقی")], first: [] } };
        })(),
        newsTopicSeen: stories.filter((s) => s.id !== 5 && s.id !== 10).map((s) => String(s.id)) }),
      // a role already chosen: an empty area is a first run, and the dashboard shot would be the «نقش من» question
      sync: area({ newsPrefs: { role: "chief", watch: ["سهام عدالت", "قیمت طلا", "لیگ برتر"] } }),
      session: area(shot === "dash" ? {} : { newsGo: { tab: shot } }),
    },
    runtime: { getManifest: () => ({ version: VERSION }), sendMessage: async () => {}, onMessage: { addListener() {} }, getContexts: async () => [], lastError: null },
    permissions: { request: ok, contains: ok },
    windows: { getCurrent: async () => ({ id: 1 }), update: ok },
    tabs: { getCurrent: async () => null, create: ok, update: ok, remove: ok },
    sidePanel: { open: ok, setPanelBehavior: ok },
    commands: { getAll: async () => [] },
    contextMenus: { removeAll() {} },
    action: { getBadgeText: async () => (shot === "gap" ? "" : "3") },
  };

  // ?to=<part of a card's heading>: the shot starts at that card (the lower half of the dashboard)
  const to = new URLSearchParams(location.search).get("to");
  // (headless --screenshot draws a scrolled page wrongly, so the list is moved up under the sticky header instead)
  if (to) setTimeout(() => {
    const main = document.getElementById("main");
    const card = [...main.querySelectorAll("h3")].find((h) => h.textContent.includes(to))?.closest(".card");
    if (card) main.style.marginTop = `${main.getBoundingClientRect().top - card.getBoundingClientRect().top + 14}px`;
  }, 1500);

  // «تنظیمات» is a button, not a list a notification opens: clicked once it is there (for the smoke check)
  if (shot === "settings") {
    const wait = setInterval(() => {
      const b = document.getElementById("settings");
      if (!b || b.hidden) return;
      clearInterval(wait);
      b.click();
    }, 50);
  }

  // «کلمات پرجستجو» is a tool the member types into: the sample search is typed and sent once the form is there
  if (shot === "keywords") {
    const wait = setInterval(() => {
      const q = document.getElementById("kwq");
      if (!q) return;
      clearInterval(wait);
      q.value = "یارانه";
      document.getElementById("kwform").requestSubmit();
    }, 50);
  }
})();
