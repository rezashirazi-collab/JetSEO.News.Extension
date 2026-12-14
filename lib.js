// «جت‌سئو نیوز»: the panel's rules that need no page (what a headline lacks, a headline's media kind, a phrase's type,
// a story's prompt). Loaded by panel.html after api.js (newsFold) and before panel.js; `node tools/check.js` runs them.
// Plain declarations at the top level, like api.js.

const fa = (n) => Number(n).toLocaleString("fa-IR");

// «20K+», «۲ هزار+» → a number for the bar's length; ponytail: Google's rounded buckets, good only for relative size
function trafficNumber(text) {
  const s = String(text ?? "").replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0).replace(/[,٬]/g, "");
  const m = s.match(/([\d.]+)\s*(k|m|هزار|میلیون)?/i);
  if (!m) return 0;
  return parseFloat(m[1]) * ({ k: 1e3, هزار: 1e3, m: 1e6, میلیون: 1e6 }[(m[2] ?? "").toLowerCase()] ?? 1);
}

const TITLE_STOP = new Set("از به در با که را و یا این آن برای تا بر هم نیز ها های می است شد شده شود کرد کرده کند خود یک بود دارد".split(" "));

// The words at least half the other headlines (and at least 2) use and ours does not, most used first: [word, count].
// Folded as the filters, so «ي»/«ی» and half-spaces do not split a word; short words, stop words and numbers left out.
function headlineGap(ourTitle, otherTitles) {
  const words = (t) => new Set(newsFold(t).split(" ").filter((w) => w.length > 1 && !TITLE_STOP.has(w) && !/^\d+$/.test(w)));
  const ours = words(ourTitle);
  const counts = new Map();
  for (const t of otherTitles) for (const w of words(t)) counts.set(w, (counts.get(w) ?? 0) + 1);
  const need = Math.max(2, Math.ceil(otherTitles.length / 2));
  return [...counts].filter(([w, c]) => c >= need && !ours.has(w)).sort((a, b) => b[1] - a[1]).slice(0, 8);
}

const KW_ASK = ["چیست", "چرا", "چگونه", "چطور", "کی", "کجا", "چقدر", "چند", "آیا", "کدام"];
const KW_INFO_ASK = ["علت", "معنی", "ماجرای", "زمان", "نتیجه", "آموزش", "تفاوت", "امروز"];
// how a phrase found is told apart (whole words of the folded phrase)
const KW_QUESTION = new Set([...KW_ASK, "چیه", "چطوری", "چه", "کیست", "کیه", "کجاست", "چندمه", "چنده", "مگر"].map(newsFold));
const KW_INFO = new Set([...KW_INFO_ASK, "دلیل", "یعنی", "ماجرا", "جزئیات", "تاریخ", "ساعت", "نتایج", "خبر", "اخبار", "آخرین", "جدید", "نحوه", "روش", "راهنمای", "فرق", "زندگینامه", "بیوگرافی", "خلاصه"].map(newsFold));
const KW_TYPES = { question: "پرسشی", info: "اطلاعاتی", other: "سایر" };

function keywordType(phrase, informational) {
  const words = newsFold(phrase).split(" ");
  return words.some((w) => KW_QUESTION.has(w)) ? "question" : informational || words.some((w) => KW_INFO.has(w)) ? "info" : "other";
}

// «چندرسانه‌ای» (with the module): the server keeps no media type, so an item's is read from its headline's marker,
// «فیلم/ …», «… + تصاویر», «(ویدئو)», or from its URL's section, /video/, /photo/, /media/. ponytail: the stories are
// «سوژه‌های داغ»'s, with each site's first headline only; a video a site posted after its text is missed, and a
// headline without a marker too.
const MEDIA_KINDS = { video: "ویدئو", photo: "عکس", graphic: "اینفوگرافیک", audio: "صوت", media: "چندرسانه‌ای" };
const MEDIA_WORDS = {
  video: "فیلم|ویدئو|ویدیو|ویدئوی|ویدیوی|کلیپ|موشن ?گرافیک",
  photo: "عکس|عکس ها|تصاویر|تصویر|گزارش تصویری|گالری",
  graphic: "اینفوگرافیک|اینفوگرافی",
  audio: "پادکست|صوت|فایل صوتی",
};
// the marker words begin or end the headline, set off by | / : - or +, or stand in parentheses
const MEDIA_MARKS = [
  ["photo", /گزارش تصویری/], ["graphic", /اینفوگرافی/], ["audio", /پادکست/], ["video", /موشن ?گرافیک/],
  ...Object.entries(MEDIA_WORDS).map(([kind, w]) =>
    [kind, new RegExp(`^(?:${w})\\s*[|/:،\\-–]|[+＋]\\s*(?:${w})(?![\\p{L}])|\\(\\s*(?:${w})\\s*\\)|[|/\\-–]\\s*(?:${w})\\s*$`, "u")]),
];
const MEDIA_PATHS = [
  ["video", /\/(videos?|films?|clips?)\//i], ["photo", /\/(photos?|gallery|galleries|pictures?)\//i],
  ["graphic", /\/infographics?\//i], ["audio", /\/(podcasts?|audios?)\//i], ["media", /\/(multimedia|media)\//i],
];

// "video", "photo", "graphic", "audio", "media" (a multimedia section, kind unknown) or null
function mediaKind(item) {
  const title = String(item.title ?? "").replace(/‌/g, " ").replace(/[يى]/g, "ی").replace(/ك/g, "ک").trim();
  for (const [kind, re] of MEDIA_MARKS) if (re.test(title)) return kind;
  let url = null;
  try { url = new URL(item.url); } catch (error) { return null; }
  if (/(^|\.)(aparat\.com|youtube\.com|youtu\.be)$/i.test(url.hostname)) return "video";
  for (const [kind, re] of MEDIA_PATHS) if (re.test(url.pathname)) return kind;
  return null;
}

// The prompt of a story: what the card knows (headlines, sources, links, the trend), written as a prompt the user pastes
// into an AI assistant. One kind a card, by what the story is to the team:
//   new: a story to write; update: one of the team's sites already tells it («در سایت شما»); gap: its competitors told
//   it and the site did not (s.competitors); foreign: a story of «رسانه‌های خارجی», to be told in Persian.
// NO_ANGLES stands where the answers of «مردم چه می‌پرسند؟» go once the user asks for them (addAngles).
const NO_ANGLES = "(فهرستی در دست نیست؛ خودت پرسش‌ها و جستجوهای رایج مخاطب درباره این سوژه را پیدا کن.)";
const promptLinks = (items) => items.slice(0, 8).map((i) => `- ${i.source}: ${i.title}\n  ${i.url}`).join("\n");
// the last part of every prompt: what the assistant is to hand back
const PROMPT_OUTPUT = "خروجی را به همین ترتیب بده:";
const promptOutput = (list) => `${PROMPT_OUTPUT}\n${[...list, "در پایان: منابعی که استفاده کردی، و نکته‌هایی که تأیید نشده یا منابع درباره‌شان اختلاف دارند."].map((t) => `- ${t}`).join("\n")}`;
const PROMPT_ARTICLE = [
  "سه تیتر پیشنهادی: یکی خبری، یکی بر پایه پرسش مخاطب و یکی تحلیلی؛ هر کدام حداکثر ۶۵ نویسه. بگو کدام را پیشنهاد می‌کنی و چرا.",
  "لید: دو تا سه جمله که مهم‌ترین واقعیت خبر را بگوید.",
  "متن مطلب: ۴۰۰ تا ۷۰۰ کلمه، به سبک هرم وارونه، با میان‌تیتر و پاراگراف‌های کوتاه.",
];
const PROMPT_KINDS = {
  new: {
    hint: "متن آماده برای هوش مصنوعی کپی می‌شود: خبرها را می‌خواند، پرسش‌های مردم را در نظر می‌گیرد و تیتر، لید و متن می‌نویسد",
    task: "درباره سوژه زیر یک مطلب تازه و مستقل بنویس.",
    steps: [
      "واقعیت‌ها، عددها و نقل‌قول‌ها را از خبرها بیرون بکش و جایی را که منابع با هم اختلاف دارند مشخص کن.",
      "مطلب را طوری بچین که به پرسش‌های مردم پاسخ بدهد؛ پرسش‌های مهم‌تر میان‌تیتر شوند.",
      "زاویه‌ای پیدا کن که در خبرهای بالا کم‌رنگ است (پیامد برای مخاطب، پیشینه، قدم بعدی) تا مطلب تکرار آن‌ها نباشد.",
    ],
    output: PROMPT_ARTICLE,
  },
  update: {
    hint: "این سوژه در سایت شما هست: متنی کپی می‌شود که مطلب شما را با خبرهای تازه مقایسه می‌کند و می‌گوید چه چیزی اضافه یا اصلاح شود",
    task: "ما این سوژه را قبلاً منتشر کرده‌ایم. مطلب ما را با خبرهای زیر مقایسه کن و بگو چطور به‌روز شود.",
    extra: () => "مطلب ما:\n[نشانی یا متن مطلب خودتان را این‌جا بگذارید]",
    steps: [
      "مطلب ما و خبرها را بخوان و فهرست کن: چه چیز تازه‌ای آمده که در مطلب ما نیست، و چه چیزی در مطلب ما کهنه یا نادرست شده است.",
      "ببین کدام پرسش‌های مردم در مطلب ما بی‌پاسخ مانده است.",
      "مطلب را از نو ننویس؛ فقط همان بخش‌هایی را تغییر بده که لازم است.",
    ],
    output: [
      "فهرست تغییرها: چه چیزی اضافه، اصلاح یا حذف شود و هر کدام بر پایه کدام منبع.",
      "تیتر: اگر خبر تازه تیتر را کهنه کرده، یک تیتر تازه (حداکثر ۶۵ نویسه)؛ وگرنه بگو همان بماند.",
      "لید به‌روزشده.",
      "پاراگراف‌های تازه یا بازنویسی‌شده، با ذکر این‌که هر کدام کجای مطلب قرار می‌گیرد.",
    ],
  },
  gap: {
    hint: "رقبا این سوژه را زده‌اند: متنی کپی می‌شود که مطلب آن‌ها را می‌خواند و زاویه‌ای پیدا می‌کند که هیچ‌کدام نگفته‌اند",
    task: "رقبای ما این سوژه را منتشر کرده‌اند و ما نه. مطلبی بنویس که تکرار آن‌ها نباشد و چیزی بگوید که هیچ‌کدام نگفته‌اند.",
    extra: (s) => `رقبایی که این سوژه را زده‌اند: ${s.competitors.join("، ")}`,
    steps: [
      "خبرها را بخوان و برای هر کدام کوتاه بنویس چه گفته است؛ بعد فهرست کن چه چیزی را هیچ‌کدام نگفته‌اند (پیامد برای مخاطب، پیشینه، عدد و مقایسه، پرسش بی‌پاسخ مردم).",
      "از میان این جاهای خالی دو یا سه زاویه پیشنهاد بده و بهترین را برگزین؛ زاویه‌ای که بتوان با همین منابع از آن دفاع کرد.",
      "مطلب را با همان زاویه بنویس و پرسش‌های مهم‌تر مردم را میان‌تیتر کن.",
    ],
    output: [
      "هر منبع در یک خط: چه گفته است.",
      "زاویه‌های پیشنهادی، با دلیل انتخاب بهترین.",
      ...PROMPT_ARTICLE,
    ],
  },
  foreign: {
    hint: "متن آماده برای هوش مصنوعی کپی می‌شود: خبرهای انگلیسی را می‌خواند و برای مخاطب ایرانی تیتر، لید و متن فارسی می‌نویسد",
    task: "خبرهای انگلیسی زیر را بخوان و درباره این سوژه برای مخاطب ایرانی یک مطلب فارسی مستقل بنویس؛ ترجمه کلمه‌به‌کلمه نمی‌خواهم.",
    extra: (s) => {
      const persian = [...(s.ours ?? []), ...(s.covers ?? [])];
      return `تیترهای فارسی که تا حالا درباره این سوژه پیدا شده (مطلب تو نباید تکرار این‌ها باشد):\n${persian.length ? promptLinks(persian) : "(موردی پیدا نشد.)"}`;
    },
    steps: [
      "واقعیت‌ها، عددها و نقل‌قول‌ها را از خبرها بیرون بکش و جایی را که منابع با هم اختلاف دارند مشخص کن.",
      "روشن کن این خبر برای مخاطب ایرانی چه اهمیتی دارد و مطلب را طوری بچین که به پرسش‌های مردم پاسخ بدهد.",
      "نام‌ها و اصطلاح‌ها را با املای رایج فارسی بنویس و بار اول صورت لاتین را در پرانتز بیاور؛ واحدها و مبلغ‌ها را برای مخاطب ایرانی قابل‌فهم کن.",
    ],
    output: PROMPT_ARTICLE,
  },
};
function storyPrompt(s, kind) {
  const k = PROMPT_KINDS[kind];
  const first = s.firstSource ?? s.items?.[0]?.source;
  const steps = [...k.steps, "فقط از آنچه در منابع هست استفاده کن و چیزی از خودت نساز. جمله‌های منابع را کپی نکن؛ با بیان خودت بنویس و عدد و نقل‌قول را با نام منبع بیاور."];
  return [
    `تو خبرنگار و دبیر باتجربه یک رسانه فارسی‌زبان هستی و سئوی خبری را هم خوب می‌شناسی. ${k.task}`,
    [`سوژه: ${s.title}`,
      // like the card's count badge: a story may come with neither number
      [s.sources ? `${fa(s.sources)} منبع آن را پوشش داده‌اند` : s.channels ? `${fa(s.channels)} کانال آن را پوشش داده‌اند` : "", first ? `اولین: ${first}` : ""].filter(Boolean).join(" · "),
      s.trend ? `ترند ${s.trend.source}: ${s.trend.text}` : ""].filter(Boolean).join("\n"),
    k.extra?.(s),
    `خبرهای منتشرشده (همه را باز کن و کامل بخوان؛ اگر به وب دسترسی نداری، همین را بگو و متن خبرها را از من بخواه):\n${promptLinks(s.items ?? [])}`,
    `پرسش‌های مردم (آنچه مخاطب همراه این سوژه در گوگل جستجو می‌کند):\n${NO_ANGLES}`,
    `روش کار:\n${steps.map((t, i) => `${fa(i + 1)}. ${t}`).join("\n")}`,
    promptOutput(k.output),
  ].filter(Boolean).join("\n\n");
}

// The same prompt asking for something else than an article: offered under the card once its prompt is copied (not on
// an update: that one is about the article already published). promptAs swaps the last part of the prompt as it is
// then, so the answers of «مردم چه می‌پرسند؟» stay in.
const PROMPT_FORMATS = {
  telegram: {
    label: "پست تلگرام",
    output: [
      "پست تلگرام: حداکثر ۸۰۰ نویسه. خط اول یک تیتر کوتاه، بعد سه تا پنج جمله کوتاه با مهم‌ترین واقعیت‌ها؛ بدون مقدمه‌چینی و بدون تکرار تیتر.",
      "یک نسخه کوتاه‌تر از همان پست: حداکثر ۳۰۰ نویسه.",
      "دو یا سه هشتگ مرتبط، و در خط آخر جای لینک مطلب: [نشانی مطلب].",
    ],
  },
  discover: {
    label: "گوگل دیسکاور",
    output: [
      "پنج تیتر برای گوگل دیسکاور: هر کدام حداکثر ۷۰ نویسه، روشن و کنجکاوی‌برانگیز، ولی بدون طعمه کلیک؛ تیتر چیزی وعده ندهد که در خبر نیست.",
      "برای هر تیتر یک توضیح متا: ۱۲۰ تا ۱۵۵ نویسه.",
      "پیشنهاد عکس شاخص: چه تصویری با این تیترها جور است (افقی، دست‌کم ۱۲۰۰ پیکسل عرض).",
      "بگو کدام تیتر را پیشنهاد می‌کنی و چرا.",
    ],
  },
  faq: {
    label: "پرسش و پاسخ",
    output: [
      "پنج تا هشت پرسش که مخاطب واقعاً درباره این سوژه می‌پرسد (از پرسش‌های مردم شروع کن)، هر کدام به شکل یک میان‌تیتر.",
      "پاسخ هر پرسش در دو تا چهار جمله؛ پاسخ مستقیم در جمله اول بیاید.",
      "اگر منابع برای پرسشی پاسخ ندارند، همین را بگو («هنوز روشن نیست») و حدس نزن.",
    ],
  },
};
const promptAs = (text, format) => text.slice(0, text.lastIndexOf(PROMPT_OUTPUT)) + promptOutput(PROMPT_FORMATS[format].output);

// What JetSEO wrote (api/News/write/{id}, its result), for the member's own editor. body is plain text: a paragraph a
// line, «## » before a subheading. draftHtml: what «کپی» puts on the clipboard, so a CMS takes the headings as
// headings; with full, the Word file's extras too (the meta description, the tags, the sources, what to check).
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const draftBlocks = (body) => String(body ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean)
  .map((l) => (l.startsWith("## ") ? { h: true, text: l.slice(3) } : { h: false, text: l }));
const draftHtml = (r, title, full = false) => [
  `<h1>${esc(title)}</h1>`, `<p><strong>${esc(r.lead)}</strong></p>`,
  ...draftBlocks(r.body).map((b) => (b.h ? `<h2>${esc(b.text)}</h2>` : `<p>${esc(b.text)}</p>`)),
  ...(full ? [
    r.meta ? `<h2>توضیح متا</h2><p>${esc(r.meta)}</p>` : "",
    r.tags?.length ? `<h2>برچسب‌ها</h2><p>${esc(r.tags.join("، "))}</p>` : "",
    draftChecks(r).length ? `<h2>پیش از انتشار بررسی کنید</h2><ul>${draftChecks(r).map((c) => `<li>${esc(c)}</li>`).join("")}</ul>` : "",
    r.sources?.length ? `<h2>منابع</h2><ul>${r.sources.map((s) => `<li>${esc(s.name)}: <span dir="ltr">${esc(s.url)}</span></li>`).join("")}</ul>` : "",
  ] : []),
].filter(Boolean).join("\n");
const draftText = (r, title) => [title, r.lead, ...draftBlocks(r.body).map((b) => b.text)].join("\n\n");
// What the member has to look at first: the server's check of the text against its sources (no AI), then the AI's own
// doubts. Some likeness is in every news text (names, titles, quotes); over this share it is worth a second writing.
// The WordPress plugin says the same beside the draft (jetseo_news_checks of its draft.php): change both, the share too.
const DRAFT_SIMILAR_MAX = 15;
const draftChecks = (r) => {
  const w = r.warnings ?? {};
  return [
    w.numbers?.length ? `این عددها در منابع پیدا نشد: ${w.numbers.map(fa).join("، ")}` : "",
    ...(w.quotes ?? []).map((q) => `این نقل‌قول عیناً در منابع نیست: «${q}»`),
    w.names?.length ? `این نام‌های لاتین در منابع پیدا نشد: ${w.names.join("، ")}` : "",
    w.similar > DRAFT_SIMILAR_MAX ? `${fa(w.similar)}٪ متن عین جمله‌های منابع است؛ آن جمله‌ها را بازنویسی کنید.` : "",
    ...(r.notes ?? []),
  ].filter(Boolean);
};

// «شبکه‌های اجتماعی» (under «ترندها», free): what api/News/social answers, as the user sees it. mode "media": the stories
// the Telegram channels told with a video or a photo, and Aparat's and YouTube's videos; "plain": the stories the
// channels told in text. One row a story or video, by source; the user's own filters apply as on the story lists
// (excluded words, muted channels, own topics, watched words, «فقط کلیدواژه‌های من»).
const SOCIAL_SOURCES = { telegram: "تلگرام", aparat: "آپارات", youtube: "یوتیوب" };
const SOCIAL_SORTS = {
  // the server's order: what most channels told, then the fastest for its channel
  channels: { name: "پرتکرار در کانال‌ها", by: (a, b) => b.channels - a.channels || (b.relative ?? 0) - (a.relative ?? 0) || b.views - a.views },
  speed: { name: "رو به رشد", by: (a, b) => (b.perHour ?? 0) - (a.perHour ?? 0) || b.views - a.views },
  views: { name: "پربازدید", by: (a, b) => b.views - a.views },
  // the server's local time, «2026-11-29T10:12:00»: the later one is the greater text
  recent: { name: "تازه‌ترین", by: (a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")) },
};

// a video's length: 42 → «۰:۴۲», 3753 → «۱:۰۲:۳۳»
function clock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const two = (n) => String(n).padStart(2, "0");
  const text = s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
  return text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
}

// strict: the user's topics hold for a watched row too, as on the story lists (api.js newsPersonal).
function socialRows(data, prefs, mode, sort, strict = false) {
  const muted = new Set(prefs.muted.map((d) => d.toLowerCase()));
  const telegram = ((mode === "media" ? data.media : data.plain) ?? []).map((e) => {
    const isMuted = (p) => muted.has(String(p.domain).toLowerCase());
    const posts = (e.posts ?? []).filter((p) => !isMuted(p));
    if (posts.length === (e.posts ?? []).length) return { ...e, posts };
    // a muted channel's post named the story: the first of the others does. The story has that many channels fewer
    // (of the posts the server sent: a muted channel beyond them is still counted).
    const lead = posts.some((p) => p.url === e.url) ? e : posts[0];
    const gone = new Set(e.posts.filter(isMuted).map((p) => p.domain)).size;
    return { ...e, posts, title: lead?.title, url: lead?.url, channels: Math.max(1, e.channels - gone) };
  }).filter((e) => e.posts.length)
    .map((e) => ({ ...e, source: "telegram", at: e.lastAt, channel: e.posts[0].channel, items: e.posts }));
  // a video has no second read: its views an hour since it was published, by the server's clock
  const hours = (at) => Math.max(1, (new Date(data.now) - new Date(at)) / 3600000);
  const videos = mode === "media" ? (data.videos ?? []).map((v) => ({
    ...v, kind: "video", channels: 0, items: [], perHour: v.at && data.now && v.views ? Math.round(v.views / hours(v.at)) : null,
  })) : [];
  const mine = [...telegram, ...videos]
    .filter((r) => !prefs.excluded.some((w) => newsMatches(newsFold(r.title), w)))
    .map((r) => newsWithWatch(r, prefs))
    // a row of no known topic (some have no topic key at all) is not of the user's desks
    .filter((r) => newsOnDesk({ topic: null, ...r }, prefs) || (!strict && r.watch))
    .filter((r) => !newsFocused(prefs) || r.watch)
    .sort((SOCIAL_SORTS[sort] ?? SOCIAL_SORTS.channels).by);
  return Object.fromEntries(Object.keys(SOCIAL_SOURCES).map((source) => [source, mine.filter((r) => r.source === source)]));
}

// A Telegram row of «شبکه‌های اجتماعی» as a story, for what the story cards know how to do with one: «من می‌نویسم» (the
// row's id is its story's), «نوشتن با هوش مصنوعی», a notification's row. Its posts are the story's headlines.
function socialStory(r) {
  return {
    id: r.id, title: r.title, sources: r.sites || 0, channels: r.channels, firstSource: r.firstChannel || r.channel, firstAt: r.firstAt, topic: r.topic,
    trend: r.trend ?? null, watch: r.watch, watchWord: r.watchWord,
    items: (r.posts ?? []).map((p) => ({ source: p.channel, domain: p.domain, title: p.title, url: p.url, at: p.at, telegram: true })),
    ...("mark" in r ? { mark: r.mark } : {}),
  };
}

// «فرصت چندرسانه‌ای»: a story the channels show with a video or a photo, for which no site has made one: either no
// site told it at all, or the sites that did have no media item (mediaKind of their headlines, as «چندرسانه‌ای» reads
// it). stories: the hot stories of the same period from one source up (api/News/topics), where a site's headlines
// are; a row whose story is not among them is not called a chance, since nothing is known of its sites.
function socialChance(rows, stories) {
  const byId = new Map((stories ?? []).map((s) => [String(s.id), s]));
  return rows.map((r) => {
    if (r.source !== "telegram" || r.kind === "text") return r;
    const sites = (byId.get(String(r.id))?.items ?? []).filter((i) => !i.telegram);
    const chance = !r.sites || (sites.length > 0 && !sites.some((i) => mediaKind(i)));
    return chance ? { ...r, chance: true } : r;
  });
}

// A row's headline and its posts', folded, for the list's search box.
function socialMatches(r, foldedQuery) {
  return [r.title, r.channel, ...(r.posts ?? []).map((p) => p.title)].some((t) => newsFold(t ?? "").includes(foldedQuery));
}

// The growth line of a card: the views at each read as the points of an SVG polyline in a w by h box, the first read at
// the left (the page is RTL, the line is not: time runs left to right as on every chart). "" under two points.
function sparkPoints(values, w, h) {
  if (!Array.isArray(values) || values.length < 2) return "";
  const min = Math.min(...values), span = Math.max(...values) - min || 1;
  return values.map((v, i) => `${((i * w) / (values.length - 1)).toFixed(1)},${(h - 1 - ((v - min) * (h - 2)) / span).toFixed(1)}`).join(" ");
}

// «هشدار شبکه‌های اجتماعی» (background.js, prefs.notifySocial): what is worth a notification in an api/News/social
// answer. A story SOCIAL_HOT_CHANNELS channels told, with media or in text, and no site yet; and a video of Aparat or
// YouTube with a watched word (a watched Telegram story is told by the watched-word alert already). Each has a key the
// background remembers it by, and an id for the notification's row.
const SOCIAL_HOT_CHANNELS = 3;
function socialAlerts(data, prefs) {
  const media = socialRows(data, prefs, "media", "channels"), plain = socialRows(data, prefs, "plain", "channels");
  const hot = [...media.telegram, ...plain.telegram].filter((r) => r.channels >= SOCIAL_HOT_CHANNELS && !r.sites).map((r) => ({ ...r, key: `s:${r.id}` }));
  const videos = [...media.aparat, ...media.youtube].filter((r) => r.watch).map((r) => ({ ...r, key: `v:${r.url}`, id: r.url, items: [{ url: r.url }] }));
  const keys = new Set();
  // a story's media side and its text side are one story
  return [...hot, ...videos].filter((r) => !keys.has(r.key) && keys.add(r.key));
}

// «دیروز» as text for the newsroom's group: the day and the ten stories of each list, each with its channels and link.
function socialDigest(day, dayName) {
  const part = (name, rows) => (rows?.length ? `${name}:\n${rows.map((r, i) => `${fa(i + 1)}. ${r.title} (${fa(r.channels)} کانال، ${fa(r.views)} بازدید)\n   ${r.url}`).join("\n")}` : "");
  // day.channels: who told the shared stories first (the server's ranking), the three most often first
  const early = (day.channels ?? []).filter((c) => c.first > 0).slice(0, 3).map((c) => `${c.channel} (${fa(c.first)} بار)`).join("، ");
  return [`شبکه‌های اجتماعی، ${dayName}`, part("چندرسانه‌ای", day.media), part("عادی", day.plain), early ? `زودترین کانال‌ها: ${early}` : ""].filter(Boolean).join("\n\n");
}

// «مرحله سوژه»: where a channel story is on its way, from numbers the row already has. Its speed now (the views an
// hour between its posts' last two reads) against its average speed since its first post (all its views over its age):
// "fresh" under an hour old, "rising" when it is now faster than its average, "peak" while near it, "fading" under
// half of it. null when there is no speed to compare (read once, or nothing gained), and for a video of Aparat or
// YouTube. ponytail: two numbers, not the curve; fit the reads of news_ItemView if «در اوج» turns out too wide.
const SOCIAL_STAGES = {
  fresh: { name: "تازه", hint: "کمتر از یک ساعت از اولین پستش گذشته است" },
  rising: { name: "شتاب گرفته", hint: "بازدیدش الان تندتر از میانگین خودش بالا می‌رود" },
  peak: { name: "در اوج", hint: "بازدیدش با همان سرعت میانگین خودش بالا می‌رود" },
  fading: { name: "رو به افول", hint: "سرعت بازدیدش به کمتر از نصف میانگین خودش رسیده است" },
};
function socialStage(r, now) {
  if (r.source !== "telegram" || !r.firstAt || !now) return null;
  const age = (new Date(now) - new Date(r.firstAt)) / 3600000;
  if (!(age >= 0)) return null;
  if (age < 1) return "fresh";
  if (!r.perHour || !r.views) return null;
  const pace = r.perHour / (r.views / age);
  return pace >= 1.2 ? "rising" : pace >= 0.5 ? "peak" : "fading";
}

// A video short enough for Reels and Shorts. A video without a known length (a YouTube channel's feed has none) is not.
const SOCIAL_SHORT_SECONDS = 60;
function socialShort(r) {
  return r.kind === "video" && r.duration > 0 && r.duration <= SOCIAL_SHORT_SECONDS;
}

// «سهم موضوع‌ها»: how many of the rows are of each topic, the most first; "" is the rows of no known topic.
function socialTopicShares(rows) {
  const counts = new Map();
  for (const r of rows) counts.set(r.topic ?? "", (counts.get(r.topic ?? "") ?? 0) + 1);
  return [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
}

// «کلمه‌های روز» as the user sees them: without their own excluded words, and marked when it is one they already follow.
function socialWords(data, prefs) {
  return (data.words ?? [])
    .filter((w) => !prefs.excluded.some((x) => newsMatches(newsFold(w.text), x)))
    .map((w) => ({ ...w, watch: prefs.watch.some((x) => newsMatches(newsFold(w.text), x)) }));
}

// A local day as "2026-12-08": the key of the plan's log, the brief's day and what is kept a day.
const dayKey = (date = new Date()) => date.toLocaleDateString("en-CA");

// A Wikipedia article's name as people write it: spaces for underscores, without the disambiguation («(مجموعه تلویزیونی)»).
const wikiName = (article) => String(article).replace(/_/g, " ").replace(/\s+\([^()]*\)$/, "");

// «رو به رشد» (api/News/wiki?mode=rising items), the most jumped first, each with ratio: its reads against the day's or
// the week's before. An article with no reads before has no ratio and is left out.
const wikiRising = (items) => (items ?? []).filter((x) => x.base > 0).map((x) => ({ ...x, ratio: x.views / x.base })).sort((x, y) => y.ratio - x.ratio);

// «ویکی‌پدیا»: the Google trend an article is, if any. Its name (wikiName), folded, and a trend whose words hold it
// whole or that it holds whole; names under 3 letters match nothing.
function wikiTrend(article, trends) {
  const name = newsFold(wikiName(article));
  if (name.length < 3) return null;
  return (trends ?? []).find((t) => {
    const f = newsFold(t.title);
    return f.length >= 3 && (` ${f} `.includes(` ${name} `) || ` ${name} `.includes(` ${f} `));
  }) ?? null;
}

// «برنامهٔ نوشتن امروز», the dashboard's first card: what to write now, the most pressing first, from every list the
// member has, each with why it is here and what kind of piece it asks for. A subject in several lists is one row,
// higher, with every reason (a story the server matched to a trend: s.trend; an article that is a trend: wikiTrend).
// A story on a team's site or that someone marked is left out («تیم الان چه می‌نویسد» has those), unless its row is in
// keep (folded titles: the rows this member took or wrote today, which stay to show how they went). week: the days
// after tomorrow ({ offset, occasions, entries }), two rows at most, to prepare ahead. A list that is null
// (not asked, or the member has no module) adds nothing, so the free plan is the trends, Wikipedia, the social
// networks and the occasions. ponytail: fixed weights, an order a person can follow; tune them here.
const PLAN_KINDS = {
  news: { name: "خبر فوری", tip: "کوتاه و زود: تیتر، لید و دو سه پاراگراف با مهم‌ترین واقعیت‌ها." },
  explain: { name: "مطلب توضیحی", tip: "ماندگار: «چه کسی، چه چیزی، چرا حالا؟» با پاسخ پرسش‌هایی که مردم جستجو می‌کنند." },
  video: { name: "ویدئو یا عکس", tip: "کانال‌ها با تصویر گفته‌اند: نسخه تصویری یا گالری بسازید." },
  prep: { name: "از امروز آماده کنید", tip: "مناسبت پیش روست: از امروز بنویسید و صبح همان روز منتشر کنید." },
};
function writingPlan({ gaps, hot, tgOnly, trends, rising, social, today, tomorrow, week, keep }, max = 6) {
  const rows = new Map(), alias = new Map();
  const add = (title, keys, row) => {
    const folded = keys.map(newsFold).filter(Boolean);
    const at = folded.map((k) => alias.get(k)).find(Boolean);
    if (at) {
      at.score = Math.max(at.score, row.score) + 10;
      row.why.forEach((w) => { if (!at.why.some((x) => x.text === w.text)) at.why.push(w); });
      at.story ??= row.story;
      folded.forEach((k) => alias.set(k, at));
      return;
    }
    const r = { key: folded[0], title, ...row };
    rows.set(r.key, r);
    folded.forEach((k) => alias.set(k, r));
  };
  const trendWhy = (s) => (s.trend ? [{ text: `ترند ${s.trend.source}`, tone: "trend" }] : []);
  const story = (s, score, why, promptKind = "new") => {
    if ((s.ours || s.mark) && !keep?.has(newsFold(s.title))) return;
    add(s.title, [s.title, s.trend?.text ?? ""], { score: score + (s.trend ? 15 : 0), why: [why, ...trendWhy(s)], kind: "news",
      href: s.items?.[0]?.url, angles: s.trend?.text ?? s.title, story: s, promptKind });
  };
  (gaps ?? []).forEach((s) => story(s, 100 + Math.min(s.sources ?? 0, 10), { text: `رقبا زده‌اند: ${(s.competitors ?? []).join("، ")}`, tone: "late" }, "gap"));
  (hot ?? []).forEach((s) => {
    if (s.watch) story(s, 95, { text: s.watchWord ? `کلیدواژه: ${s.watchWord}` : "کلیدواژه تحت نظر", tone: "watch" });
    else if (s.recent >= 2) story(s, 85 + Math.min(s.recent, 10), { text: `${fa(s.recent)} منبع تازه`, tone: "new" });
    else if (s.trend) story(s, 70, { text: `${fa(s.sources)} منبع`, tone: "" });
  });
  (tgOnly ?? []).forEach((s) => story(s, 80, { text: "فقط در تلگرام", tone: "tg" }));
  (trends ?? []).slice(0, 8).forEach((t, n) => add(t.title, [t.title], { score: 70 - 2 * n, kind: "news",
    why: [{ text: `ترند گوگل${t.traffic ? ` · ${t.traffic}` : ""}`, tone: "trend" }],
    href: `https://www.google.com/search?q=${encodeURIComponent(t.title)}&hl=fa`, angles: t.title }));
  (rising ?? []).slice(0, 5).forEach((a) => {
    const name = wikiName(a.article);
    const trend = wikiTrend(a.article, trends);
    const jump = Math.round(a.views / a.base);
    add(a.article.replace(/_/g, " "), [name, trend?.title ?? ""], { score: 60 + Math.min(jump, 20), kind: "explain",
      why: [{ text: `ویکی‌پدیا: ${fa(jump)} برابر`, tone: "trend" }],
      href: `https://fa.wikipedia.org/wiki/${encodeURIComponent(a.article)}`, angles: name });
    // a trend and a rising article: the reader wants the background, so the piece is the explainer
    const row = alias.get(newsFold(name));
    if (trend && row) row.kind = "explain";
  });
  (social ?? []).slice(0, 4).forEach((r) => add(r.title, [r.title], { score: 65 + Math.min(r.channels ?? 0, 15),
    kind: r.kind && r.kind !== "text" ? "video" : "news", why: [{ text: `${fa(r.channels)} کانال`, tone: "tg" }], href: r.url, angles: r.title }));
  const round = (day) => (day?.entries ?? []).filter((e) => e.ago % 5 === 0);
  round(today).slice(0, 2).forEach((e) => add(e.what, [e.what], { score: 55, kind: "explain",
    why: [{ text: `${fa(e.ago)}امین سالگرد`, tone: "" }], angles: e.what }));
  (today?.occasions ?? []).slice(0, 1).forEach((o) => add(o, [o], { score: 52, kind: "explain", why: [{ text: "مناسبت امروز", tone: "" }], angles: o }));
  round(tomorrow).slice(0, 2).forEach((e) => add(e.what, [e.what], { score: 50, kind: "prep",
    why: [{ text: `فردا: ${fa(e.ago)}امین سالگرد`, tone: "" }], angles: e.what }));
  (tomorrow?.occasions ?? []).slice(0, 2).forEach((o) => add(o, [o], { score: 48, kind: "prep", why: [{ text: "مناسبت فردا", tone: "" }], angles: o }));
  (week ?? []).flatMap((d) => [...(d.occasions ?? []).map((o) => [o, "مناسبت"]), ...round(d).map((e) => [e.what, `${fa(e.ago)}امین سالگرد`])]
    .map(([what, why]) => [what, why, d.offset])).slice(0, 2)
    .forEach(([what, why, offset]) => add(what, [what], { score: 46 - offset, kind: "prep", why: [{ text: `${fa(offset)} روز مانده · ${why}`, tone: "" }], angles: what }));
  // half the rows at most of one kind while other kinds wait: a path through the day, not six breaking stories; the
  // rest of the room goes to the next best of any kind
  const cap = Math.ceil(max / 2), picked = [], left = [];
  [...rows.values()].sort((x, y) => y.score - x.score)
    .forEach((r) => (picked.filter((p) => p.kind === r.kind).length < cap ? picked : left).push(r));
  return [...picked, ...left].slice(0, max).sort((x, y) => y.score - x.score);
}

// A plan row's article on the team's site, from the dashboard's «مطالب ما» items ({ title, url, lagMinutes,
// firstCompetitor }): the newest whose headline has the row's words, all of them for a short subject («قیمت طلا»), three
// of a long one (a story's headline and the article's are worded apart). null when none has.
// ponytail: words, not meaning; a story's own «در سایت شما» (s.ours) still says «منتشر شد» when the words miss.
function planPublished(row, items) {
  const words = [...new Set(newsFold(row.angles || row.title).split(" ").filter((w) => w.length >= 3))];
  if (!words.length) return null;
  const need = Math.min(words.length, 3);
  return (items ?? []).find((i) => {
    const t = ` ${newsFold(i.title)} `;
    return words.filter((w) => t.includes(` ${w} `)).length >= need;
  }) ?? null;
}

// «خلاصه صبح» (background.js): due on the first round from prefs.briefHour on, for four hours (a computer turned on at
// 10 still gets the 8 o'clock one, not one at 6 pm), once a day (lastDay: the day it was last told), not in «ساعت سکوت».
function briefDue(prefs, now, lastDay) {
  const h = now.getHours();
  return prefs.briefHour != null && h >= prefs.briefHour && h < prefs.briefHour + 4 && !newsMuted(prefs, h)
    && lastDay !== dayKey(now);
}

// «کارنامه این هفته» from the plan's log ({ "2026-12-08": { done: [rows], first: [keys] } }): the last seven days' rows
// written and published first, the days in a row with one written or more (ending today, or yesterday while today has
// none yet), and each day's counts (done, first) for the little chart, the oldest first.
function planWeek(log, today) {
  const day = (n) => { const d = new Date(`${today}T12:00:00`); d.setDate(d.getDate() - n); return dayKey(d); };
  const count = (key) => log?.[key]?.done?.length ?? 0;
  const days = [6, 5, 4, 3, 2, 1, 0].map((n) => ({ day: day(n), done: count(day(n)), first: log?.[day(n)]?.first?.length ?? 0 }));
  let streak = 0;
  for (let n = count(today) ? 0 : 1; count(day(n)); n++) streak++;
  const sum = (field) => days.reduce((t, d) => t + d[field], 0);
  return { done: sum("done"), first: sum("first"), streak, days };
}
