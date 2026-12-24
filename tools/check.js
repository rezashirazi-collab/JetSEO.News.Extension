// node tools/check.js: the checks of api.js that need no browser. Exits 1 on the first failure.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// api.js is a plain script of top-level declarations, no module (the background loads it with importScripts): its
// functions become the context's own
const api = vm.createContext({ URL, setTimeout });
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "api.js"), "utf8"), api);
// lib.js: the panel's rules that need no page, on top of api.js as in panel.html
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "lib.js"), "utf8"), api);

// «ساعت سکوت»: from up to to, over midnight when from is the later hour; unset or both the same = none
const muted = (quietFrom, quietTo) => [0, 6, 7, 12, 21, 22, 23].filter((h) => api.newsMuted({ quietFrom, quietTo }, h)).join();
assert.strictEqual(muted(22, 7), "0,6,22,23");
assert.strictEqual(muted(7, 22), "7,12,21");
assert.strictEqual(muted(null, 7) + muted(9, 9), "");

// a setting storage.sync refused: a NewsPrefsError that says why (panel.js shows it as a toast)
const prefsError = (message) => api.newsPrefsError(new Error(message));
assert.strictEqual(prefsError("QUOTA_BYTES_PER_ITEM quota exceeded").name, "NewsPrefsError");
assert.match(prefsError("QUOTA_BYTES_PER_ITEM quota exceeded").message, /حذف کنید/);
assert.match(prefsError("MAX_WRITE_OPERATIONS_PER_HOUR quota exceeded").message, /کمی بعد/);
assert.match(prefsError("IO error").message, /^تنظیمات ذخیره نشد/);

// «مقایسه تیتر»: the words at least half the other headlines (and two) use and ours does not; folded, no stop words
assert.strictEqual(JSON.stringify(api.headlineGap("دلار گران شد", ["قیمت دلار در بازار", "قيمت دلار امروز", "بازار ارز و قیمت سکه"])), '[["قیمت",3],["بازار",2]]');

// «چندرسانه‌ای»: the kind from the headline's marker, else from the URL's section; a word inside a headline is no marker
const kind = (title, url = "https://a.ir/news/1") => api.mediaKind({ title, url });
assert.deepStrictEqual([kind("فیلم/ لحظه گل"), kind("بازدید وزیر + تصاویر"), kind("تولید فیلم تازه آغاز شد"), kind("خبر", "https://a.ir/video/1"), kind("خبر", "نشانی")],
  ["video", "photo", null, "video", null]);

// «کلمات پرجستجو»: a question word wins, then the server's informational or an informational word
assert.deepStrictEqual([api.keywordType("يارانه چيست", false), api.keywordType("علت قطعی برق", false), api.keywordType("خرید دلار", true), api.keywordType("خرید دلار", false)],
  ["question", "info", "info", "other"]);

// Google's rounded searches as a number, for the bars
assert.deepStrictEqual(["20K+", "۲ هزار+", "1.5M", ""].map(api.trafficNumber), [20000, 2000, 1500000, 0]);

// «ویکی‌پدیا»: an article is a trend when one holds the other's words whole, without the disambiguation
const trends = [{ title: "پرویز فلاحی پور" }, { title: "قیمت طلا امروز" }, { title: "یل" }];
assert.deepStrictEqual(["پرویز_فلاحی‌پور", "طلا", "سرزمین_مادری_(مجموعه_تلویزیونی)", "یل"].map((a) => api.wikiTrend(a, trends)?.title ?? null),
  ["پرویز فلاحی پور", "قیمت طلا امروز", null, null]);

// «برنامهٔ نوشتن امروز»: a story heating up that is also a trend before the competitors' story, a subject in two lists one row
// with both reasons, an explainer for a trend that is also a rising article, nothing of the team's own or marked, the
// occasions of tomorrow to prepare. The plan is made in api's context: compared as JSON, like the checks above.
const plan = api.writingPlan({
  gaps: [{ id: 1, title: "افزایش قیمت بنزین", sources: 6, competitors: ["الف", "ب"], items: [{ url: "https://a.ir/1" }] }],
  hot: [{ id: 2, title: "زلزله در کرمان", sources: 9, recent: 3, trend: { source: "گوگل", text: "زلزله کرمان" }, items: [] }, { id: 3, title: "ما زدیم", sources: 9, recent: 5, ours: true, items: [] },
    { id: 4, title: "گرفته شده", sources: 9, recent: 5, mark: { status: "taken" }, items: [] }],
  tgOnly: null,
  trends: [{ title: "پرویز فلاحی پور", traffic: "50K+" }, { title: "زلزله کرمان" }],
  rising: [{ article: "پرویز_فلاحی‌پور", views: 9000, base: 900 }],
  social: [{ title: "ویدئوی سیل", channels: 7, kind: "video", url: "https://t.me/a/1" }],
  today: { entries: [{ what: "انقلاب مشروطه", ago: 120 }, { what: "چیز دیگر", ago: 33 }], occasions: [] },
  tomorrow: { entries: [], occasions: ["روز جهانی کوه"] },
}, 10);
assert.strictEqual(JSON.stringify(plan.map((r) => [r.title, r.kind])), JSON.stringify([
  ["زلزله در کرمان", "news"], ["افزایش قیمت بنزین", "news"], ["پرویز فلاحی پور", "explain"], ["ویدئوی سیل", "video"],
  ["انقلاب مشروطه", "explain"], ["روز جهانی کوه", "prep"]]));
assert.strictEqual(plan[1].promptKind, "gap");
assert.strictEqual(plan[0].why.map((w) => w.text).join("|"), "۳ منبع تازه|ترند گوگل");
assert.strictEqual(plan[2].why.map((w) => w.text).join("|"), "ترند گوگل · 50K+|ویکی‌پدیا: ۱۰ برابر");
assert.strictEqual(api.writingPlan({}).length, 0);
// seven competitor stories, a trend and tomorrow's occasion: three stories, then the other kinds, then a fourth story
const many = api.writingPlan({ gaps: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, title: `سوژه ${id}`, sources: 9 - id, items: [] })),
  rising: [{ article: "مقاله", views: 900, base: 300 }], tomorrow: { occasions: ["روز کوه"] } });
assert.strictEqual(many.map((r) => r.kind).join(","), "news,news,news,news,explain,prep");
// a story this member took or wrote today stays (keep), with the rest of the marked ones out; the days after tomorrow
// add two rows at most, the nearest first
const kept = api.writingPlan({ hot: [{ id: 1, title: "سوژه برداشته", sources: 5, recent: 3, mark: { status: "taken" }, items: [] },
  { id: 2, title: "سوژه دیگران", sources: 5, recent: 3, mark: { status: "taken" }, items: [] }], keep: new Set([api.newsFold("سوژه برداشته")]),
  week: [{ offset: 3, occasions: ["روز مجلس"], entries: [{ what: "رویداد", ago: 50 }] }, { offset: 5, occasions: ["روز دور"], entries: [] }] });
assert.strictEqual(kept.map((r) => r.title).join("|"), "سوژه برداشته|روز مجلس|رویداد");
assert.strictEqual(kept[1].why[0].text, "۳ روز مانده · مناسبت");

// «منتشر شد»: the team's article by the row's words, all of a short subject, three of a long one
const items = [{ title: "قیمت طلا امروز ۱۸ آذر", lagMinutes: -5 }, { title: "زلزله ۵ ریشتری کرمان را لرزاند؛ خسارت جانی نداشت", lagMinutes: 20 }];
assert.strictEqual(api.planPublished({ angles: "قیمت طلا" }, items)?.lagMinutes, -5);
assert.strictEqual(api.planPublished({ angles: "قیمت دلار" }, items), null);
assert.strictEqual(api.planPublished({ angles: "زلزله شدید در کرمان خسارت جانی نداشت" }, items)?.lagMinutes, 20);
assert.strictEqual(api.planPublished({ angles: "زلزله در ترکیه با خسارت" }, items), null);

// «خلاصه صبح»: from its hour, for four hours, once a day, not in «ساعت سکوت», not when off
const at = (h) => new Date(2026, 11, 8, h, 5);
const brief = (more) => ({ briefHour: 8, quietFrom: null, quietTo: null, ...more });
assert.strictEqual([7, 8, 11, 12].map((h) => api.briefDue(brief(), at(h), "2026-12-07")).join(), "false,true,true,false");
assert.strictEqual(api.briefDue(brief(), at(9), "2026-12-08"), false);
assert.strictEqual(api.briefDue(brief({ briefHour: null }), at(9), ""), false);
assert.strictEqual(api.briefDue(brief({ quietFrom: 22, quietTo: 9 }), at(8), ""), false);

// «کارنامه این هفته»: seven days' counts, and the days in a row ending today, or yesterday while today has none
const log = { "2026-12-08": { done: [1, 2], first: ["a"] }, "2026-12-07": { done: [1] }, "2026-12-06": { done: [1, 2, 3], first: ["b", "c"] }, "2026-12-04": { done: [1] }, "2026-11-30": { done: [1] } };
const week = api.planWeek(log, "2026-12-08");
assert.strictEqual(JSON.stringify([week.done, week.first, week.streak, week.days.map((d) => d.done).join("")]), JSON.stringify([7, 3, 3, "0010312"]));
assert.strictEqual(api.planWeek({ "2026-12-07": { done: [1] }, "2026-12-06": { done: [1] } }, "2026-12-08").streak, 2);
assert.strictEqual(api.planWeek({}, "2026-12-08").streak, 0);

// «خروجی»: the BOM, quoting, and no cell that Excel would run as a formula
const csv = api.newsCsv(["تیتر", "تأخیر"], [
  ['=HYPERLINK("http://evil.example","خبر")', -12],
  ["+98 خبر، با «ویرگول», و\nخط دوم", 3],
  ["@channel گفت", null],
  ["تیتر ساده", 0],
]);
assert.strictEqual(csv, "﻿تیتر,تأخیر\r\n" +
  "\"'=HYPERLINK(\"\"http://evil.example\"\",\"\"خبر\"\")\",-12\r\n" +
  "\"'+98 خبر، با «ویرگول», و\nخط دوم\",3\r\n" +
  "'@channel گفت,\r\n" +
  "تیتر ساده,0");

// the folding the filters and «کلمات پرجستجو» share
assert.strictEqual(api.newsFold("آيا «دلارِ» ۱۴۰۵ گران مي‌شود؟"), "آیا دلار 1405 گران می شود");
assert.ok(api.newsMatches(api.newsFold("قیمت دلار امروز"), "دلار"));
assert.ok(!api.newsMatches(api.newsFold("ایرانسل"), "ایران"));

// «در سایت شما»: a foreign story's ours is a list of headlines, and an empty one is not «on our site»
assert.deepStrictEqual([{ ours: [] }, { ours: [{}] }, { ours: true }, { ours: false }, {}].map(api.newsOnOurSite), [false, true, true, false, false]);

// «فقط کلیدواژه‌های من»: only the stories with a watched word (the user's own, or the server's watch for the team's);
// off, or with no word of the user's own, every story stays
const stories = [
  { id: 1, title: "قیمت دلار امروز", items: [{ title: "قیمت دلار امروز", domain: "a.ir" }] },
  { id: 2, title: "نتیجه بازی", items: [{ title: "نتیجه بازی", domain: "a.ir" }] },
  { id: 3, title: "خبر تیم", watch: true, items: [{ title: "خبر تیم", domain: "a.ir" }] },
];
const prefs = (more) => ({ excluded: [], muted: [], topics: [], watch: ["دلار"], watchOnly: true, ...more });
const ids = (list) => JSON.stringify(list.map((s) => s.id));
assert.strictEqual(ids(api.newsPersonal(stories, prefs())), "[1,3]");
assert.strictEqual(ids(api.newsGlobal(stories, prefs())), "[1,3]");
assert.strictEqual(ids(api.newsPersonal(stories, prefs({ watchOnly: false }))), "[1,2,3]");
assert.strictEqual(ids(api.newsPersonal(stories, prefs({ watch: [] }))), "[1,2,3]");

// the topic chips are strict over the lists: a followed word's story of another topic is only in the alerts, on the
// dashboard and under «کلیدواژه‌های من»; while «فقط کلیدواژه‌های من» is on, the words choose and the topics do not
const shares = [{ id: 1, topic: "economy", title: "سود سهام عدالت واریز شد", items: [{ title: "سود سهام عدالت واریز شد", domain: "a.ir" }] },
  { id: 2, topic: "sport", title: "نتیجه بازی", items: [{ title: "نتیجه بازی", domain: "a.ir" }] }, { id: 3, topic: null, title: "خبر", items: [{ title: "خبر", domain: "a.ir" }] }];
const sportDesk = (more) => prefs({ topics: ["sport"], watch: ["سهام عدالت", "سود"], watchOnly: false, ...more });
assert.strictEqual(ids(api.newsPersonal(shares, sportDesk(), true)), "[2]");
assert.strictEqual(ids(api.newsPersonal(shares, sportDesk())), "[1,2]");
assert.strictEqual(ids(api.newsPersonal(shares, sportDesk({ watchOnly: true }), true)), "[1]");
// every followed word of a story, and the team's when it is none of the user's
assert.strictEqual(api.newsWordsOf(shares[0], sportDesk()).join("|"), "سهام عدالت|سود");
assert.strictEqual(api.newsWordsOf({ ...shares[0], watch: true, watchWord: "سهام عدالت" }, sportDesk()).join("|"), "سهام عدالت|سود");
assert.strictEqual(api.newsWordsOf({ ...shares[1], watch: true, watchWord: "بازی" }, sportDesk()).join("|"), "بازی");

// a watched word marks a story in its main headline or in two sources' headlines, not in one other source's alone,
// and the word comes along for the badge
const told2 = (title, ...others) => ({ title, items: [title, ...others].map((t, i) => ({ title: t, domain: `${i}.ir` })) });
const watchWord = (s) => api.newsPersonal([s], prefs({ watch: ["تولید", "کالابرگ"], watchOnly: false }))[0].watchWord ?? null;
assert.strictEqual(watchWord(told2("کالابرگ گروه سوم شارژ شد")), "کالابرگ");
assert.strictEqual(watchWord(told2("قدرت تخریب موشک‌ها را بالا می‌بریم", "تولید موشک افزایش یافت")), null);
assert.strictEqual(watchWord(told2("رکورد گندم", "تولید گندم بالا رفت", "رکورد تولید")), "تولید");
assert.strictEqual(api.newsPersonal([{ ...told2("خبر"), watch: true, watchWord: "تیم" }], prefs())[0].watchWord, "تیم");

// «شبکه‌های اجتماعی»: the Telegram entries of the mode and, with the media, the videos, by source; a video's views an
// hour since it came out; a muted channel's post leaves its story (the next post names it); the user's own words,
// topics and «فقط کلیدواژه‌های من» as on the story lists; the orders
const post = (domain, title, views) => ({ title, url: `https://${domain}/1`, domain, channel: domain, views });
const social = {
  now: "2026-11-29T12:00:00",
  media: [
    { id: 1, title: "لحظه زلزله", url: "https://t.me/a/1", kind: "video", duration: 42, channels: 2, sites: 0, views: 900, perHour: 300, relative: 4, lastAt: "2026-11-29T11:00:00", topic: "world",
      posts: [post("t.me/a", "لحظه زلزله", 600), post("t.me/b", "فیلم زلزله", 300)] },
    { id: 2, title: "گل دیدنی", url: "https://t.me/c/1", kind: "video", channels: 1, sites: 3, views: 5000, perHour: 100, relative: 1, lastAt: "2026-11-29T11:30:00", topic: "sport", posts: [post("t.me/c", "گل دیدنی", 5000)] },
  ],
  plain: [{ id: 3, title: "نرخ دلار امروز", url: "https://t.me/a/3", kind: "text", channels: 3, sites: 5, views: 100, lastAt: "2026-11-29T10:00:00", topic: "economy", posts: [post("t.me/a", "نرخ دلار امروز", 100)] }],
  videos: [
    { source: "aparat", title: "موتور جت روی دوچرخه", url: "https://www.aparat.com/v/x", at: "2026-11-29T02:00:00", channel: "فنی", views: 12000, duration: 1682, section: "داغ‌ترین‌ها", topic: "tech" },
    { source: "youtube", title: "قیمت دلار به کجا می‌رسد", url: "https://www.youtube.com/watch?v=x", at: null, channel: "اقتصاد", views: 700, section: "دلار", topic: "economy" },
  ],
};
const free = (more) => prefs({ watch: [], watchOnly: false, ...more });
const socialIds = (rows) => Object.entries(rows).map(([source, list]) => `${source}:${list.map((r) => r.id ?? r.title.slice(0, 5)).join()}`).join(" ");
assert.strictEqual(socialIds(api.socialRows(social, free(), "media", "channels")), "telegram:1,2 aparat:موتور youtube:قیمت ");
assert.strictEqual(socialIds(api.socialRows(social, free(), "plain", "channels")), "telegram:3 aparat: youtube:");
assert.strictEqual(socialIds(api.socialRows(social, free(), "media", "views")), "telegram:2,1 aparat:موتور youtube:قیمت ");
assert.strictEqual(socialIds(api.socialRows(social, free(), "media", "recent")), "telegram:2,1 aparat:موتور youtube:قیمت ");
// 12,000 views in the 10 hours since it came out; no time, no speed
assert.deepStrictEqual([api.socialRows(social, free(), "media", "speed").aparat[0].perHour, api.socialRows(social, free(), "media", "speed").youtube[0].perHour], [1200, null]);
const unmuted = api.socialRows(social, free({ muted: ["t.me/a"] }), "media", "channels").telegram;
assert.deepStrictEqual([unmuted[0].title, unmuted[0].url, unmuted[0].channels, unmuted.length], ["فیلم زلزله", "https://t.me/b/1", 1, 2]);
assert.strictEqual(socialIds(api.socialRows(social, free({ muted: ["t.me/a"] }), "plain", "channels")), "telegram: aparat: youtube:");
assert.strictEqual(socialIds(api.socialRows(social, free({ excluded: ["زلزله"] }), "media", "channels")), "telegram:2 aparat:موتور youtube:قیمت ");
// the user's desk is sport; a watched word keeps a row of another topic and gets its badge
const desk = api.socialRows(social, free({ topics: ["sport"], watch: ["دلار"] }), "media", "channels");
assert.strictEqual(socialIds(desk), "telegram:2 aparat: youtube:قیمت ");
assert.strictEqual(desk.youtube[0].watchWord, "دلار");
// on the lists themselves it does not
assert.strictEqual(socialIds(api.socialRows(social, free({ topics: ["sport"], watch: ["دلار"] }), "media", "channels", true)), "telegram:2 aparat: youtube:");
assert.strictEqual(socialIds(api.socialRows(social, prefs(), "media", "channels")), "telegram: aparat: youtube:قیمت ");
assert.deepStrictEqual([api.clock(42), api.clock(605), api.clock(3753)], ["۰:۴۲", "۱۰:۰۵", "۱:۰۲:۳۳"]);

// a row as a story, for «من می‌نویسم» and the prompt: its id, its posts as headlines, the mark only when the server sent one
const asStory = api.socialStory({ ...social.media[0], source: "telegram", firstChannel: "t.me/b", mark: null });
assert.deepStrictEqual([asStory.id, asStory.channels, asStory.sources, asStory.firstSource, asStory.items.length, asStory.items[0].telegram, "mark" in asStory],
  [1, 2, 0, "t.me/b", 2, true, true]);
assert.strictEqual("mark" in api.socialStory({ ...social.media[0], source: "telegram" }), false);

// «فرصت چندرسانه‌ای»: no site told it (1), or the sites that did made no media (2 with text headlines); not when a site
// has a video, when nothing is known of its sites, or for a video of Aparat
const mediaRows = api.socialRows(social, free(), "media", "channels");
const site = (title, url = "https://a.ir/news/1") => ({ title, url, domain: "a.ir", source: "الف" });
const chanceIds = (stories) => api.socialChance([...mediaRows.telegram, ...mediaRows.aparat], stories).filter((r) => r.chance).map((r) => r.id).join();
assert.strictEqual(chanceIds([{ id: 2, items: [site("گل دیدنی دقیقه نود")] }]), "1,2");
assert.strictEqual(chanceIds([{ id: 2, items: [site("فیلم/ گل دیدنی دقیقه نود")] }]), "1");
assert.strictEqual(chanceIds([{ id: 2, items: [{ ...site("گل"), telegram: true }] }]), "1");
assert.strictEqual(chanceIds([]), "1");

// the search box: a headline, a post's headline or the channel, folded
assert.deepStrictEqual([api.socialMatches(mediaRows.telegram[0], api.newsFold("فيلم")), api.socialMatches(mediaRows.telegram[0], api.newsFold("دلار"))], [true, false]);

// the growth line: the first read at the left and the bottom, the highest at the top; nothing to draw under two reads
assert.strictEqual(api.sparkPoints([100, 300, 200], 60, 20), "0.0,19.0 30.0,1.0 60.0,10.0");
assert.deepStrictEqual([api.sparkPoints([5], 60, 20), api.sparkPoints(null, 60, 20), api.sparkPoints([7, 7], 60, 20)], ["", "", "0.0,19.0 60.0,19.0"]);

// «هشدار شبکه‌های اجتماعی»: three channels and no site, once a story; a video with a watched word; nothing else
const alertData = { ...social, plain: [{ ...social.plain[0], sites: 0 }, { ...social.plain[0], id: 9, channels: 2, sites: 0 }], media: [{ ...social.media[0], id: 3, channels: 3 }, social.media[1]] };
assert.strictEqual(api.socialAlerts(alertData, free({ watch: ["دلار"] })).map((r) => r.key).join(), "s:3,v:https://www.youtube.com/watch?v=x");
assert.strictEqual(api.socialAlerts(social, free()).length, 0);

// «مرحله سوژه»: under an hour old it is fresh; then its speed now against its average since the first post
// (900 views in 3 hours = 300 an hour): faster, about the same, under half; no speed, no stage; a video of Aparat has none
const staged = (more) => api.socialStage({ source: "telegram", firstAt: "2026-11-29T09:00:00", views: 900, perHour: 300, ...more }, "2026-11-29T12:00:00");
assert.deepStrictEqual([staged({ firstAt: "2026-11-29T11:30:00" }), staged({ perHour: 400 }), staged({}), staged({ perHour: 100 }), staged({ perHour: null }), staged({ source: "aparat" })],
  ["fresh", "rising", "peak", "fading", null, null]);

// «کوتاه»: a video of a minute or less; not a photo, and not a video whose length is not known
assert.deepStrictEqual([{ kind: "video", duration: 42 }, { kind: "video", duration: 60 }, { kind: "video", duration: 61 }, { kind: "video" }, { kind: "photo", duration: 5 }].map(api.socialShort),
  [true, true, false, false, false]);

// «سهم موضوع‌ها»: the rows of each topic, the most first, those of no topic together
assert.strictEqual(JSON.stringify(api.socialTopicShares([{ topic: "sport" }, { topic: null }, { topic: "sport" }, {}, { topic: "tech" }, { topic: "sport" }])),
  '[{"key":"sport","count":3},{"key":"","count":2},{"key":"tech","count":1}]');

// «کلمه‌های روز»: without the user's excluded words; one they follow is marked
const wordList = { words: [{ text: "مهران غفوریان", channels: 3 }, { text: "دلار", channels: 5 }, { text: "برف", channels: 4 }] };
assert.strictEqual(api.socialWords(wordList, free({ excluded: ["برف"], watch: ["دلار"] })).map((w) => `${w.text}:${w.watch}`).join(), "مهران غفوریان:false,دلار:true");
assert.strictEqual(api.socialWords({}, free()).length, 0);

// «کپی خلاصه دیروز» ends with the channels most often first, when the server sent them
assert.ok(api.socialDigest({ media: mediaRows.telegram, plain: [], channels: [{ channel: "ورزش سه", first: 4 }, { channel: "ایسنا", first: 0 }] }, "شنبه").endsWith("زودترین کانال‌ها: ورزش سه (۴ بار)"));

// «کپی خلاصه دیروز»: the day, then each list with its rank, channels and link; an empty list is left out
const digest = api.socialDigest({ media: mediaRows.telegram, plain: [] }, "شنبه ۸ آذر");
assert.ok(digest.startsWith("شبکه‌های اجتماعی، شنبه ۸ آذر\n\nچندرسانه‌ای:\n۱. لحظه زلزله (۲ کانال، ۹۰۰ بازدید)\n   https://t.me/a/1") && !digest.includes("عادی"));

// «مقایسه با رسانه‌های دیگر»: a site once per story, first = the earliest site (not the channel ahead of it), the team's
// sites one row whose covered is the server's ours, and no «first» for a team whose headlines are in no story
const told = (domain, more) => ({ source: domain, domain, ...more });
const hotStories = [
  { sources: 3, ours: true, items: [told("t.me/x", { telegram: true }), told("a.ir"), told("www.Ours.ir"), told("a.ir"), told("b.ir")] },
  { sources: 2, items: [told("b.ir"), told("a.ir")] },
  { sources: 13, ours: true, items: [told("a.ir")] },
];
const rank = api.newsMediaRank(hotStories, ["ours.ir"]);
assert.strictEqual(JSON.stringify(rank.rows.map((r) => [r.ours ? "ours" : r.name, r.covered, r.first])), '[["a.ir",3,2],["b.ir",2,1],["ours",2,0]]');
assert.strictEqual(rank.cut, 1);
// each row carries the stories it told (the dashboard's row opens those the team has not)
assert.ok(rank.rows.every((r) => r.ours || r.stories.length === r.covered));
assert.strictEqual(api.newsMediaRank(hotStories, ["other.ir"]).rows.find((r) => r.ours).first, null);

// The story prompts (lib.js). Each kind names its story and its links, says what only it says, and keeps one place for
// «مردم چه می‌پرسند؟».
const panel = fs.readFileSync(path.join(__dirname, "..", "panel.js"), "utf8");
const { storyPrompt, NO_ANGLES, PROMPT_OUTPUT, PROMPT_KINDS, PROMPT_FORMATS, promptAs } =
  vm.runInContext("({ storyPrompt, NO_ANGLES, PROMPT_OUTPUT, PROMPT_KINDS, PROMPT_FORMATS, promptAs })", api);
const story = { title: "قیمت دلار", sources: 4, firstSource: "ایسنا", items: [{ source: "ایسنا", title: "دلار گران شد", url: "https://a.example/1" }],
  competitors: ["رقیب یک", "رقیب دو"], covers: [{ source: "زومیت", title: "تیتر فارسی", url: "https://z.example/2" }] };
const only = { new: "مطلب تازه و مستقل", update: "[نشانی یا متن مطلب خودتان را این‌جا بگذارید]", gap: "رقیب یک، رقیب دو", foreign: "https://z.example/2" };
for (const kind of Object.keys(PROMPT_KINDS)) {
  const text = storyPrompt(story, kind);
  assert.strictEqual(text.split(NO_ANGLES).length, 2, kind);
  for (const part of ["سوژه: قیمت دلار", "https://a.example/1", only[kind]]) assert.ok(text.includes(part), `${kind}: ${part}`);
  assert.ok(!/undefined|\[object/.test(text), kind);
  // another output: the story and the angles' place stay, the article's own output goes
  for (const [format, f] of Object.entries(PROMPT_FORMATS)) {
    const other = promptAs(text, format);
    const [before, output, ...rest] = other.split(PROMPT_OUTPUT);
    assert.strictEqual(rest.length, 0, `${kind}/${format}`);
    assert.strictEqual(before, text.split(PROMPT_OUTPUT)[0], `${kind}/${format}`);
    assert.ok(output.includes(f.output[0]) && !output.includes(PROMPT_KINDS[kind].output[0]), `${kind}/${format}`);
  }
}
// a story with neither count (the card shows no count badge then) says nothing of one
assert.ok(storyPrompt({ title: "t", firstSource: "ایسنا", items: [] }, "new").includes("سوژه: t\nاولین: ایسنا\n\n"));
// a foreign story has no firstSource and may have no Persian headline
assert.ok(storyPrompt({ title: "Nvidia", sources: 2, items: [{ source: "Reuters", title: "t", url: "https://r.example" }] }, "foreign").includes("اولین: Reuters"));

// What JetSEO wrote (lib.js draftHtml, draftText, draftChecks): headings as headings, and nothing of the text as markup.
{
  const { draftHtml, draftText, draftChecks } = vm.runInContext("({ draftHtml, draftText, draftChecks })", api);
  const r = { titles: ["t"], lead: "لید <b>", body: "اول\n\n## میان‌تیتر\n\nدوم <script>", meta: "متا", tags: ["الف", "ب"], notes: ["نکته"],
    sources: [{ name: "ایسنا", url: "https://a.example/1" }], warnings: { numbers: ["35"], quotes: ["نقل ساختگی"], names: [], similar: 40 } };
  const html = draftHtml(r, "تیتر & دو");
  assert.ok(html.includes("<h1>تیتر &amp; دو</h1>") && html.includes("<h2>میان‌تیتر</h2>") && html.includes("<p>دوم &lt;script&gt;</p>") && !html.includes("متا"));
  assert.ok(["متا", "الف، ب", "https://a.example/1", "نقل ساختگی"].every((x) => draftHtml(r, "t", true).includes(x)));
  assert.strictEqual(draftText(r, "تیتر"), "تیتر\n\nلید <b>\n\nاول\n\nمیان‌تیتر\n\nدوم <script>");
  assert.strictEqual(draftChecks(r).length, 4);
  assert.strictEqual(draftChecks({ warnings: { similar: 15 } }).length, 0);
}

// patch (panel.js, the dashboard's cards): a card that did not change stays the same element, one that changed is put
// in anew, and what another tab drew goes. The DOM here is just big enough for it: a box of <section> elements.
{
  class El {
    constructor(html) { this.outerHTML = html; this.parent = null; }
    get isConnected() { return !!this.parent; }
    remove() { if (this.parent) { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; } }
    before(el) { el.remove(); const p = this.parent; p.children.splice(p.children.indexOf(this), 0, el); el.parent = p; }
  }
  class Box {
    constructor() { this.children = []; }
    append(el) { el.remove(); this.children.push(el); el.parent = this; }
    set textContent(v) { this.children.forEach((c) => (c.parent = null)); this.children = []; }
    get html() { return this.children.map((c) => c.outerHTML).join(""); }
  }
  const document = { createElement: () => ({ set innerHTML(h) { const b = new Box(); (h.match(/<section>.*?<\/section>/g) || []).forEach((x) => b.append(new El(x))); this.content = b; } }) };
  const text = panel.replace(/\r\n/g, "\n"), from = text.indexOf("function patch(box, html)");
  const patch = new Function("document", text.slice(from, text.indexOf("\n}\n", from) + 3) + ";return patch")(document);
  const box = new Box(), [A, B, C, B2] = ["a", "b", "c", "b2"].map((x) => `<section>${x}</section>`);
  box.append(new El("<section>another tab</section>"));
  patch(box, A + B + C);
  assert.strictEqual(box.html, A + B + C);
  const [a, b, c] = box.children;
  patch(box, A + B2 + C);
  assert.ok(box.html === A + B2 + C && box.children[0] === a && box.children[1] !== b && box.children[2] === c);
  patch(box, A + C);
  assert.ok(box.html === A + C && box.children[1] === c);
  patch(box, B + A + C + B2);
  assert.ok(box.html === B + A + C + B2 && box.children[1] === a && box.children[2] === c);
  patch(box, "");
  assert.strictEqual(box.html, "");
}

// The clicked notification's stories (panel.js showTold … refreshTold): no «من می‌نویسم» from the mark the background
// saw, only from the story as the server has it now. The lists are api.js newsAlertLists: one request to a server with
// api/News/alerts, list by list to one without it (404), and nothing from a server that does not answer.
(async () => {
  const text = panel.replace(/\r\n/g, "\n");
  const asked = [];
  const lists = { "topics?hours=3&minSources=1": [{ id: 1, title: "a", mark: { status: "taken", by: "همکار" } }], "gap?siteId=7&hours=6": [{ id: 2, title: "b", mark: null }], "foreign?hours=6": [{ id: 3, title: "c", mark: null }] };
  let alerts = { status: 404 }, down = false;
  api.newsApi = async (p) => (asked.push(p), p.startsWith("alerts") ? alerts : lists[p] && !down ? { status: 200, data: { now: "n", stories: lists[p] } } : { status: 500 });
  const sites = [{ id: 7, domain: "a.ir", hasFeed: true, competitors: 2 }, { id: 8 }];
  const old = await api.newsAlertLists({ sites, foreignNews: true }, { hours: 6 });
  assert.strictEqual(JSON.stringify([old.now, old.gaps.map((g) => [g.site.id, g.stories.length]), old.watch.map((w) => w.tab), old.foreign.length]), '["n",[[7,1]],["topics"],1]');
  assert.ok(!asked.some((p) => p.includes("siteId=8")));
  alerts = { status: 200, data: { now: "n", gaps: [{ siteId: 7, domain: "a.ir", stories: [] }], topics: lists["topics?hours=3&minSources=1"], telegram: [], foreign: null } };
  asked.length = 0;
  const one = await api.newsAlertLists({ sites }, { hours: 6 });
  assert.deepStrictEqual(asked, ["alerts?hours=6"]);
  assert.strictEqual(JSON.stringify([one.gaps[0].site, one.watch.map((w) => [w.tab, w.stories.length]), one.foreign]), '[{"id":7,"domain":"a.ir"},[["topics",1],["telegram",0]],null]');
  alerts = { status: 0 };
  assert.strictEqual(await api.newsAlertLists({ sites }, { hours: 6 }), null);
  // an alerts that fails on the server does not silence the lists that answer; with none answering, nothing
  alerts = { status: 500 };
  assert.strictEqual((await api.newsAlertLists({ sites }, { hours: 6 })).gaps.length, 1);
  down = true;
  assert.strictEqual(await api.newsAlertLists({ sites }, { hours: 6 }), null);
  down = false;
  alerts = { status: 404 };
  asked.length = 0;

  // background.js, on a chrome that does nothing but keep the storage and the notifications told. One story is in the
  // gap of site 7. Two rounds asked at once are one round and one notification, with «من می‌نویسم» on it; a gap the
  // panel marks seen while a round reads is still seen after it; and in «ساعت سکوت» a new story is told neither then
  // nor later.
  {
    const areas = { local: { newsSeen: { started: true, gap: [], watch: [], notified: [] } }, sync: {}, session: {} };
    const area = (data) => ({
      get: async (keys) => Object.fromEntries([keys].flat().filter((k) => k in data).map((k) => [k, structuredClone(data[k])])),
      set: async (values) => { Object.assign(data, structuredClone(values)); },
      remove: async (keys) => { [keys].flat().forEach((k) => delete data[k]); },
    });
    const notes = [], badge = [];
    // any other chrome.x.y(...): calls a callback it is given (not a listener) and answers nothing
    const idle = (called) => new Proxy(function () {}, {
      get: (_, name) => (name === "then" ? undefined : idle(name)),
      apply: (_, __, args) => { if (called !== "addListener") args.findLast((a) => typeof a === "function")?.(); return Promise.resolve(undefined); },
    });
    const chrome = new Proxy({
      storage: { local: area(areas.local), sync: area(areas.sync), session: area(areas.session), onChanged: idle() },
      notifications: { create: (id, options) => notes.push(options), clear() {}, onClicked: idle(), onButtonClicked: idle() },
      action: { setBadgeText: async ({ text }) => { badge.push(text); }, setBadgeBackgroundColor: async () => {}, onClicked: idle() },
    }, { get: (target, name) => target[name] ?? idle() });
    const bg = vm.createContext({ chrome, console, importScripts() {}, structuredClone });
    for (const file of ["api.js", "lib.js", "background.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), bg);
    let gapStories = [{ id: 1, title: "x", mark: null, items: [{ title: "x", domain: "b.ir" }] }], hold = Promise.resolve();
    bg.newsApi = async (p) => {
      if (p === "state") return { status: 200, data: { access: { role: "member" }, sites } };
      await hold;
      return { status: 200, data: { now: "n", gaps: [{ siteId: 7, domain: "a.ir", stories: gapStories }], topics: [], telegram: [], foreign: null } };
    };
    await Promise.all([bg.poll(false), bg.poll(false)]);
    assert.strictEqual(notes.length, 1);
    assert.strictEqual(notes[0].buttons?.[0].title, "من می‌نویسم");
    assert.strictEqual(badge.at(-1), "1");
    let release;
    hold = new Promise((done) => { release = done; });
    const round = bg.poll(false);
    await new Promise((done) => setTimeout(done, 5));
    await bg.markGapSeen(["7:1"]);
    release();
    await round;
    assert.ok(areas.local.newsSeen.gap.includes("7:1") && badge.at(-1) === "");
    const hour = new Date().getHours();
    areas.sync.newsPrefs = { quietFrom: hour, quietTo: (hour + 1) % 24 };
    gapStories = [...gapStories, { id: 2, title: "y", mark: null, items: [{ title: "y", domain: "b.ir" }] }];
    await bg.poll(false);
    areas.sync.newsPrefs = {};
    await bg.poll(false);
    assert.strictEqual(notes.length, 1);
    assert.ok(areas.local.newsSeen.notified.includes("7:2") && badge.at(-1) === "1");
    // «خلاصه صبح»: at its hour, once a day, the plan's top three (the alerts' gap first); tomorrow's occasion is not told twice
    areas.sync.newsPrefs = { briefHour: new Date().getHours() };
    areas.local.newsAccount = { token: "t" };
    let alertsDown = true;
    bg.newsApi = async (p) => ({
      google: { status: 200, data: { trends: [{ title: "قیمت طلا" }] } },
      "days?offset=1": { status: 200, data: { occasions: ["روز کوه"], entries: [] } },
    })[p] ?? (p.startsWith("alerts") ? alertsDown ? { status: 0 } : { status: 200, data: { now: "n", gaps: [{ siteId: 7, domain: "a.ir", stories: [{ id: 5, title: "سوژه رقبا", sources: 3, competitors: ["الف"], mark: null, items: [{ title: "سوژه رقبا", domain: "b.ir" }] }] }], topics: [], telegram: [], foreign: null } } : { status: 500 });
    const told = notes.length;
    // a subscriber's alerts that do not answer: no brief yet, the day not spent
    await bg.brief();
    assert.ok(notes.length === told && !areas.local.newsBriefDay);
    alertsDown = false;
    await bg.brief();
    await bg.brief();
    assert.strictEqual(notes.length, told + 1);
    assert.strictEqual(notes.at(-1).message, ["۱. سوژه رقبا", "۲. قیمت طلا", "۳. روز کوه"].join("\n"));
  }
  const box = { hidden: true, innerHTML: "", scrollIntoView() {} };
  const ctx = vm.createContext({
    toldBox: box, esc: String, newsOnOurSite: api.newsOnOurSite, newsAlertLists: api.newsAlertLists, takenBadge: () => "", state: { access: {}, sites, foreignNews: true },
    newsPrefs: async () => ({ hours: 6 }),
    // a row: the story's id, and «+» when it would carry the button
    dashStory: (s) => `${s.id}${"mark" in s && s.mark?.status !== "taken" ? "+" : ""},`,
  });
  vm.runInContext(text.slice(text.indexOf("let toldGo = null;"), text.indexOf('toldBox.addEventListener("click", (e) => {\n  if (!e.target.closest("#told-close")')) + "this.out = { showTold, refreshTold };", ctx);
  const rows = () => box.innerHTML.match(/<ul class="need">(.*)<\/ul>/)[1];
  const stale = [1, 2, 3].map((id) => ({ id, title: "t", mark: null }));
  ctx.out.showTold({ tab: "dash", title: "t", stories: stale });
  assert.strictEqual(rows(), "1,2,3,");
  await new Promise((done) => setTimeout(done, 10));
  // 1 was taken since, 2 is still free, 3 is on no list any more
  assert.strictEqual(rows(), "1,2+,3,");
  assert.ok(asked.includes("gap?siteId=7&hours=6"));
  // a foreign notification's stories are looked for in the foreign list only: 3 is there, free
  ctx.out.showTold({ tab: "global", title: "t", stories: stale });
  await new Promise((done) => setTimeout(done, 10));
  assert.strictEqual(rows(), "1,2,3+,");

  // a list is asked once while its answer is kept, and again after a mark, when it is old, and when it failed; the web
  // server's own 403 (a page: too many at once) is asked again, CoreApi's (JSON) is not
  {
    let calls = 0, answers = [];
    const reply = (status, type, body) => ({ status, headers: { get: () => type }, json: async () => JSON.parse(body) });
    const ctx = vm.createContext({ URL, setTimeout: (f) => setTimeout(f, 0), chrome: { storage: { local: { get: async () => ({ newsAccount: { token: "t" } }) } } },
      fetch: async () => { calls++; return answers.shift() ?? reply(200, "application/json", '{"n":1}'); } });
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "api.js"), "utf8"), ctx);
    const [a, b] = await Promise.all([ctx.newsList("topics?hours=6"), ctx.newsList("topics?hours=6")]);
    assert.ok(a === b && calls === 1);
    await ctx.newsList("days?offset=0");
    ctx.newsForget(ctx.NEWS_MARKED);
    await ctx.newsList("days?offset=0");
    assert.strictEqual(calls, 2);
    await ctx.newsList("topics?hours=6");
    assert.strictEqual(calls, 3);
    ctx.newsKept.get("topics?hours=6").at -= ctx.NEWS_KEEP_MS;
    await ctx.newsList("topics?hours=6");
    assert.strictEqual(calls, 4);
    answers = [reply(403, "text/html", ""), reply(403, "text/html", "")];
    assert.strictEqual((await ctx.newsList("google")).status, 200);
    assert.strictEqual(calls, 7);
    answers = [reply(403, "application/json", '{"reason":"no-module"}')];
    assert.strictEqual((await ctx.newsList("gap?siteId=1")).data.reason, "no-module");
    await ctx.newsList("gap?siteId=1");
    assert.strictEqual(calls, 9);
    // a mark is on every list that has «من می‌نویسم»
    assert.deepStrictEqual(["topics?hours=6", "gap?siteId=1", "telegram?mode=only", "foreign?hours=24", "watched?hours=6 []", "social?hours=6", "google", "days?offset=0", "mine?siteId=1"].filter((p) => !ctx.NEWS_MARKED.test(p)), ["google", "days?offset=0", "mine?siteId=1"]);
    // four at a time, the last asked first of those that wait, and every turn is given back, after an error too; in the
    // WordPress plugin all go at once
    let running = 0, most = 0;
    const order = [];
    ctx.fetch = async (url) => {
      most = Math.max(most, ++running);
      order.push(url.split("/").pop());
      await new Promise((done) => setTimeout(done, 2));
      running--;
      if (url.endsWith("p1")) throw new TypeError("no network");
      return reply(200, "application/json", "{}");
    };
    const all = () => Promise.all([0, 1, 2, 3, 4, 5, 6].map((n) => ctx.newsApi(`p${n}`)));
    assert.strictEqual((await all())[1].status, 0);
    assert.ok(most === 4 && order[4] === "p6" && ctx.newsRunning === 0 && !ctx.newsLine.length);
    ctx.newsWordPress = {};
    await all();
    assert.strictEqual(most, 7);
  }
  // the rocket: a pose panel.js names without its rule or its file shows nothing and reports no error
  {
    const read = (file) => require("fs").readFileSync(require("path").join(__dirname, "..", file), "utf8");
    const css = read("panel.css"), js = read("panel.js");
    const poses = new Set([...js.matchAll(/jetti-(\w+)|emptyClass\([^`]*, "(\w+)"\)/g)].map((m) => m[1] ?? m[2]));
    assert.ok(poses.size >= 9);
    for (const pose of poses) {
      assert.ok(css.includes(`.jetti-${pose}::before { background-image: url("mascot/${pose}.svg") }`), pose);
      assert.ok(read(`mascot/${pose}.svg`).includes("<svg"), pose);
    }
  }
  console.log("ok");
})().catch((error) => { console.error(error); process.exit(1); });
