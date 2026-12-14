// «جت‌سئو نیوز»: the account, CoreApi calls and text folding, shared by the side panel and the background.
// Sign-in is the JetSEO extension's: the user signs in on jetseo.ir, which returns to /extension/connected;
// POST /extension/token, sent with the site's cookie, then gives this browser a token (the site accepts only
// this extension's id, fixed by the manifest key). CoreApi's api/News endpoints take it in X-JetSEO-User:
// 401 = signed out or revoked, 403 {reason: "no-module"} = no subscription (the free part still works).
// Plain declarations at the top level (no modules): the background loads this with importScripts, the panel with a script tag.

var NEWS_SITE = "https://www.jetseo.ir";
var NEWS_API = "https://coreapi.jetseo.ir/api/News";
var NEWS_ACCOUNT_KEY = "newsAccount";
var NEWS_PREFS_KEY = "newsPrefs";
// «سوژه بی‌صاحب» is told when a gap or a watched story stayed free this long (background.js poll; the settings name it)
var UNCLAIMED_MINUTES = 30;
// The lists a watched word is looked for in (background.js poll): the sites' stories and those only Telegram tells, and
// the foreign media's. The panel reads a clicked notification's stories from the same ones again (panel.js refreshTold).
// A server with api/News/alerts answers the same lists in one request and holds these hours itself (CoreApi
// NewsController AlertWatchHours, AlertForeignHours): a change here is a change there.
var NEWS_WATCH_PATHS = ["topics?hours=3&minSources=1", "telegram?mode=only&hours=3"];
var NEWS_FOREIGN_WATCH_PATH = "foreign?hours=6";

function newsLoginUrl() {
  return `${NEWS_SITE}/home/login?ReturnUrl=${encodeURIComponent("/extension/connected")}&utm_source=jetseo_news_extension&utm_medium=login`;
}

// { token, userName } or null.
async function newsAccount() {
  try {
    const { [NEWS_ACCOUNT_KEY]: account } = await chrome.storage.local.get(NEWS_ACCOUNT_KEY);
    return account?.token ? account : null;
  } catch (error) {
    return null;
  }
}

// Asks jetseo.ir for a token with the site's cookie. null when nobody is signed in there; newsConnect.refused
// is true on 403 (the site does not know this extension's id: signing in again cannot help).
async function newsConnect() {
  newsConnect.refused = false;
  try {
    const response = await fetch(`${NEWS_SITE}/extension/token`, { method: "POST", credentials: "include", headers: { Accept: "application/json" } });
    newsConnect.refused = response.status === 403;
    if (!response.ok) return null;
    const data = await response.json();
    if (!data?.token) return null;
    const account = { token: data.token, userName: data.userName ?? "" };
    await chrome.storage.local.set({ [NEWS_ACCOUNT_KEY]: account });
    return account;
  } catch (error) {
    return null;
  }
}

async function newsSignOut() {
  const account = await newsAccount();
  await chrome.storage.local.remove([NEWS_ACCOUNT_KEY, "newsSeen", "newsState", "newsTopicSeen", "newsGapSkip", "newsWaiting", "newsLast"]);
  chrome.contextMenus.removeAll(() => chrome.runtime.lastError);
  if (account) {
    // revokes the token on the server; signing out here works even if this fails
    fetch("https://coreapi.jetseo.ir/api/Extension/signout", { method: "POST", credentials: "omit", headers: { "X-JetSEO-User": account.token } }).catch(() => {});
  }
}

// JetSEO's web server refuses the sixth request at once of one address with a 403 page, before CoreApi sees it (seen
// 2026-12-14; a 403 of CoreApi is JSON), and the dashboard asks for a dozen: four at a time, the last one asked first, so
// that a list just opened does not wait for the rest of the dashboard. Not in the WordPress plugin, whose requests go
// together and are held to four there (host.js, jetseo_news_request_all).
var NEWS_PARALLEL = 4;
var newsRunning = 0;
var newsLine = [];
async function newsTurn(job) {
  if (globalThis.newsWordPress) return job();
  if (newsRunning >= NEWS_PARALLEL) await new Promise((go) => newsLine.push(go));
  else newsRunning++;
  try {
    return await job();
  } finally {
    // the turn is handed on, or given back
    const next = newsLine.pop();
    if (next) next(); else newsRunning--;
  }
}

// An api/News path, GET unless method says POST (the team's marks), with body as its JSON when given (the phrases of
// «کلمات پرجستجو»): { status, data }. status 0 = no network; a 401 forgets the account.
async function newsApi(path, method = "GET", body) {
  const account = await newsAccount();
  if (!account) return { status: 401, data: null };
  const ask = () => fetch(`${NEWS_API}/${path}`, {
    method, credentials: "omit",
    headers: { "X-JetSEO-User": account.token, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  try {
    return await newsTurn(async () => {
      let response = await ask();
      const json = () => response.headers.get("content-type")?.includes("json");
      // refused by the web server all the same (NEWS_PARALLEL): others ask from this address too. Asked again a little later.
      for (let wait = 300; response.status === 403 && !json() && wait <= 1200; wait *= 2) {
        await new Promise((done) => setTimeout(done, wait + Math.random() * 200));
        response = await ask();
      }
      if (response.status === 401) await chrome.storage.local.remove([NEWS_ACCOUNT_KEY, "newsLast"]);
      const data = json() ? await response.json() : null;
      return { status: response.status, data };
    });
  } catch (error) {
    return { status: 0, data: null };
  }
}

// A list for the panel: newsApi, whose answer is kept for NEWS_KEEP_MS, so that a list opened from the dashboard (which
// has just read it) or opened again is drawn at once, and one asked for twice at the same time is asked once. Shorter
// than the panel's refresh (REFRESH_MS), which must get a new one. Only good answers are kept. body: a list asked with
// POST (the watched words). The data is shared: read it, never change it.
// The background never uses it: an alert, or a mark on a story, needs the story as it is now.
var NEWS_KEEP_MS = 2 * 60 * 1000;
var newsKept = new Map();
function newsList(path, body) {
  const key = body === undefined ? path : `${path} ${JSON.stringify(body)}`;
  const kept = newsKept.get(key);
  if (kept && Date.now() - kept.at < NEWS_KEEP_MS) { kept.used = Date.now(); return kept.answer; }
  const answer = newsApi(path, body === undefined ? "GET" : "POST", body);
  // used: when it was last asked for (panel.js start)
  const entry = { path, body, at: Date.now(), used: Date.now(), answer };
  newsKept.set(key, entry);
  answer.then((res) => { if (res.status !== 200 && newsKept.get(key) === entry) newsKept.delete(key); });
  // the panel's progress bar
  newsList.onAsk?.(answer);
  return answer;
}

// The kept lists are old: all of them, or those whose path matches (what a mark of the team changes: NEWS_MARKED).
var NEWS_MARKED = /^(topics|gap|telegram|foreign|watched|social)\b/;
function newsForget(which = /^/) {
  for (const key of newsKept.keys()) if (which.test(key)) newsKept.delete(key);
}

// Counts one use of the foreign stories for JetSEO's own report (api/News/used: opening the list, reading or translating
// an article, the angles; only the action and the category, never the story). Not waited for: a count that fails is lost.
function newsUsed(what, category = "") {
  newsApi(`used?what=${encodeURIComponent(what)}${category ? `&category=${encodeURIComponent(category)}` : ""}`, "POST");
}

// How the toolbar icon opens the app: "tab", a full page (the default), or "panel", Chrome's side panel.
async function newsView() {
  const { newsView: view } = await chrome.storage.sync.get("newsView").catch(() => ({}));
  return view === "panel" ? "panel" : "tab";
}

async function newsSetView(view) {
  await chrome.storage.sync.set({ newsView: view });
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: view === "panel" }).catch(() => {});
}

// The full page: brings back the tab already open, or opens one.
async function newsOpenPage() {
  const [page] = await chrome.runtime.getContexts({ contextTypes: ["TAB"] }).catch(() => []);
  if (!page) return chrome.tabs.create({ url: "panel.html?view=tab" });
  await chrome.tabs.update(page.tabId, { active: true });
  await chrome.windows.update(page.windowId, { focused: true });
}

// Personal settings (chrome.storage.sync): excluded and watched words, muted source domains, own topics, notifications.
async function newsPrefs() {
  const { [NEWS_PREFS_KEY]: prefs = {} } = await chrome.storage.sync.get(NEWS_PREFS_KEY).catch(() => ({}));
  return {
    excluded: prefs.excluded ?? [],
    watch: prefs.watch ?? [],
    // «فقط کلیدواژه‌های من»: the lists keep only the stories with a watched word (newsFocused)
    watchOnly: prefs.watchOnly ?? false,
    muted: prefs.muted ?? [],
    topics: prefs.topics ?? [],
    notifyGap: prefs.notifyGap ?? true,
    notifyWatch: prefs.notifyWatch ?? true,
    // «شبکه‌های اجتماعی» (background.js): off until the member asks for it, one more notification is one more to ignore
    notifySocial: prefs.notifySocial ?? false,
    // stories nobody took after a while; unset = on for the subscription's owner, off for a member (background.js)
    notifyUnclaimed: prefs.notifyUnclaimed,
    // «ساعت سکوت»: hours 0-23 of this computer's clock between which nothing is notified (newsMuted); null = none
    quietFrom: prefs.quietFrom ?? null,
    quietTo: prefs.quietTo ?? null,
    // «خلاصه صبح» (background.js, lib.js briefDue): the hour of the day's plan as a notification; null = off
    briefHour: prefs.briefHour === undefined ? 8 : prefs.briefHour,
    // one period for the Persian story lists; before 0.10 each list had its own, and the hot stories' is kept
    hours: prefs.hours ?? prefs.topicHours ?? 6,
    topicSort: prefs.topicSort ?? "top",
    topicHideOurs: prefs.topicHideOurs ?? false,
    minSources: prefs.minSources ?? 2,
    globalHours: prefs.globalHours ?? 24,
    globalCategory: prefs.globalCategory ?? "",
    globalSort: prefs.globalSort ?? "top",
    // lists the user switched off in «تنظیمات» (panel.js TAB_NAMES keys)
    hiddenTabs: prefs.hiddenTabs ?? [],
    // dashboard cards the user switched off in «تنظیمات» (panel.js DASH_CARDS ids)
    hiddenCards: prefs.hiddenCards ?? [],
    // «نقش من» (panel.js ROLES): chosen the first time, it set hiddenTabs then; null = never asked (an older version's user)
    role: prefs.role ?? null,
    // off by default: «seen in Persian media» is a match on Latin names only, too weak to hide a story unasked
    globalHideSeen: prefs.globalHideSeen ?? false,
  };
}

// «ساعت سکوت» holds at this hour (0-23): from quietFrom up to quietTo, over midnight when from is the later one
// (22 to 7). Unset, or both the same hour: none.
function newsMuted(prefs, hour) {
  const { quietFrom: from, quietTo: to } = prefs;
  if (from == null || to == null || from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

// The lists a round of alerts is made of (background.js pollOnce; a clicked notification's stories are read from them
// again): { now, gaps: [{ site: { id, domain }, stories }], watch: [{ tab, stories }], foreign: stories or null }.
// One request to a server with api/News/alerts. One without it (404), or whose alerts fails (a 5xx must not silence
// every alert while the lists themselves answer), is asked list by list, where a list that fails is left out.
// null when nothing answers (no network, signed out, or every list failed): the round then changes nothing.
async function newsAlertLists(state, prefs) {
  const all = await newsApi(`alerts?hours=${prefs.hours}`);
  if (all.status === 200) {
    return {
      now: all.data.now,
      gaps: (all.data.gaps ?? []).map((g) => ({ site: { id: g.siteId, domain: g.domain }, stories: g.stories })),
      watch: [{ tab: "topics", stories: all.data.topics }, { tab: "telegram", stories: all.data.telegram }],
      foreign: all.data.foreign ?? null,
    };
  }
  if ([0, 401, 403].includes(all.status)) return null;
  const lists = { now: null, gaps: [], watch: [], foreign: null };
  let answered = false;
  const read = async (path) => {
    const res = await newsApi(path);
    if (res.status !== 200) return null;
    answered = true;
    lists.now ??= res.data.now;
    return res.data.stories ?? [];
  };
  for (const site of (state.sites ?? []).filter((s) => s.hasFeed && s.competitors)) {
    const stories = await read(`gap?siteId=${site.id}&hours=${prefs.hours}`);
    if (stories) lists.gaps.push({ site, stories });
  }
  for (const path of NEWS_WATCH_PATHS) {
    const stories = await read(path);
    if (stories) lists.watch.push({ tab: path.startsWith("telegram") ? "telegram" : "topics", stories });
  }
  if (state.foreignNews) lists.foreign = await read(NEWS_FOREIGN_WATCH_PATH);
  return answered ? lists : null;
}

// The member has settings of their own: false only until the first one is saved, which is when the panel asks their role.
async function newsPrefsStored() {
  // a storage that does not answer must not ask the role again at every opening
  const stored = await chrome.storage.sync.get(NEWS_PREFS_KEY).catch(() => null);
  return !stored || NEWS_PREFS_KEY in stored;
}

// Throws a NewsPrefsError whose message says, in Persian, why nothing was saved; panel.js shows it (unhandledrejection).
// storage.sync holds at most 8 KB a key (QUOTA_BYTES_PER_ITEM) and every setting is in this one key: a few hundred
// Persian watched or excluded words fill it. It also takes at most 120 writes a minute and 1800 an hour.
async function saveNewsPrefs(changes) {
  const prefs = { ...(await newsPrefs()), ...changes };
  try {
    await chrome.storage.sync.set({ [NEWS_PREFS_KEY]: prefs });
  } catch (error) {
    throw newsPrefsError(error);
  }
  return prefs;
}

function newsPrefsError(error) {
  const why = String(error?.message ?? error);
  const e = new Error(/QUOTA_BYTES/.test(why) ? "ذخیره نشد: فهرست کلمه‌ها و سایت‌ها برای Chrome بیش از حد بلند شده؛ چند کلمه را حذف کنید."
    : /MAX_WRITE_OPERATIONS/.test(why) ? "ذخیره نشد: تغییرها زیادی پشت سر هم بود؛ کمی بعد دوباره امتحان کنید."
    : "تنظیمات ذخیره نشد؛ دوباره امتحان کنید.");
  e.name = "NewsPrefsError";
  return e;
}

// As the server compares filters (CoreApi NewsData.Fold): Arabic ي/ى/ك/ة, ZWNJ as a space, lower case,
// Persian and Arabic digits as 0-9, every other non-letter as a space.
function newsFold(text) {
  let s = String(text ?? "").replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/ة/g, "ه").replace(/‌/g, " ").toLowerCase();
  s = s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  return s.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// Whole words only, as the team filters' default: «ایران» does not hide «ایرانسل».
function newsMatches(foldedText, word) {
  const w = newsFold(word);
  return w.length > 0 && ` ${foldedText} `.includes(` ${w} `);
}

// The user's own watched word that marks a story, null for none: one in its main headline, or in the headlines of at least
// two of its sources (items: one headline a source). Any one headline of a dozen was too loose: «تولید» marked a missile
// story because one source wrote «تولید موشک». The server marks the team's words by the same rule (CoreApi
// NewsData.WatchedWordOf).
function newsWatchWord(title, items, prefs) {
  const main = newsFold(title);
  const folded = (items ?? []).map((i) => newsFold(i.title));
  return prefs.watch.find((w) => newsMatches(main, w) || folded.filter((t) => newsMatches(t, w)).length >= 2) ?? null;
}

// A story or post with watch and watchWord for one of the user's own words; one the server marked for the team's keeps its word.
const newsWithWatch = (s, prefs) => {
  const word = s.watch ? null : newsWatchWord(s.title, s.items, prefs);
  return word ? { ...s, watch: true, watchWord: word } : s;
};

// «فقط کلیدواژه‌های من» is on: only with words of the user's own, or every list would be empty.
const newsFocused = (prefs) => !!prefs.watchOnly && prefs.watch.length > 0;

// Of the user's own topics; while «فقط کلیدواژه‌های من» is on, the words choose the stories and the topics do not.
const newsOnDesk = (s, prefs) => newsFocused(prefs) || !prefs.topics.length || !("topic" in s) || prefs.topics.includes(s.topic);

// Every followed word of a story, for the word chips of «کلیدواژه‌های من»: all the user's own that mark it (watchWord is
// only the first), then the one the server marked it by when that is a word of the team's.
function newsWordsOf(s, prefs) {
  const own = prefs.watch.filter((word) => newsWatchWord(s.title, s.items, { watch: [word] }));
  const team = s.watchWord && !prefs.watch.some((word) => newsFold(word) === newsFold(s.watchWord)) ? [s.watchWord] : [];
  return [...own, ...team];
}

// «رسانه‌های خارجی» stories as the user sees them: watch also for one of the user's own watched words (a Latin one, «openai»,
// matches the English headlines as it is; the server set watch for the team's), and without the stories the team
// dismissed unless showDismissed. The Persian filters (excluded words, topics, muted sources) do not apply.
function newsGlobal(stories, prefs, showDismissed = false) {
  return (stories ?? [])
    .filter((s) => showDismissed || s.mark?.status !== "dismissed")
    .map((s) => newsWithWatch(s, prefs))
    .filter((s) => !newsFocused(prefs) || s.watch);
}

// The stories the user's own filters leave: none of their words in any headline, none only from muted sources, and of
// their own topics (prefs.topics, a desk of the newsroom; none = all the team shows). A story with a personal watched
// word gets watch, as the team's watched words give it on the server. In the alerts and on the dashboard a watched story
// stays whatever its topic; with strict (the lists the topic chips are over) it does not: a «سهام عدالت» story under
// «ورزشی» reads as a mistake, and the watched stories have a view of their own («کلیدواژه‌های من»).
// s.topic: CoreApi NewsTopics key or null; a server without topics sends no key: kept.
function newsPersonal(stories, prefs, strict = false) {
  const muted = new Set(prefs.muted.map((d) => d.toLowerCase()));
  return (stories ?? [])
    .map((s) => ({ ...s, items: (s.items ?? []).filter((i) => !muted.has(String(i.domain).toLowerCase())) }))
    .filter((s) => s.items.length > 0)
    .filter((s) => !s.items.some((i) => prefs.excluded.some((w) => newsMatches(newsFold(i.title), w))))
    .map((s) => newsWithWatch(s, prefs))
    .filter((s) => newsOnDesk(s, prefs) || (!strict && s.watch))
    // watch: one of the user's own words, or of the team's (set by the server)
    .filter((s) => !newsFocused(prefs) || s.watch);
}

// One of the team's sites tells the story. s.ours is true or false on a Persian story and, on a foreign one, the Persian
// headlines found for it on the team's sites: a list, empty when there are none (and an empty list is truthy).
function newsOnOurSite(s) {
  return Array.isArray(s.ours) ? s.ours.length > 0 : !!s.ours;
}

const newsHost = (domain) => String(domain ?? "").toLowerCase().replace(/^www\./, "");

// «مقایسه با رسانه‌های دیگر»: of the hot stories, how many each site told and how many it told first (among the sites; a
// Telegram channel that was ahead is not counted). The team's own sites (ownDomains) are one row, ours: its covered is
// the server's s.ours, and its first is null when none of its headlines is listed (a feed outside JetSEO's catalog is
// in no story's items, so who was first cannot be told). Most covered first, then most often first.
// ponytail: a story lists its 12 earliest sites only, so a site that came later to a story of more (cut counts those
// stories) is not counted for it, and only the 60 hottest stories are sent; an api/News endpoint that counts on the
// server would be exact and could go back days.
function newsMediaRank(stories, ownDomains) {
  const own = new Set((ownDomains ?? []).map(newsHost));
  const rows = new Map();
  const row = (key, name) => rows.get(key) ?? rows.set(key, { name, ours: key === "", covered: 0, first: 0, stories: [] }).get(key);
  let ownListed = false, cut = 0;
  for (const s of stories ?? []) {
    if (s.sources > 12) cut++;
    const told = new Set();
    (s.items ?? []).filter((i) => !i.telegram).forEach((i, n) => {
      const key = own.has(newsHost(i.domain)) ? "" : newsHost(i.domain);
      if (told.has(key)) return;
      told.add(key);
      const r = row(key, i.source);
      r.covered++;
      r.stories.push(s);
      if (n === 0) r.first++;
      if (!key) ownListed = true;
    });
    if (s.ours && !told.has("")) row("", "").covered++;
  }
  const ours = rows.get("");
  if (ours && !ownListed) ours.first = null;
  return { cut, rows: [...rows.values()].sort((a, b) => b.covered - a.covered || (b.first ?? 0) - (a.first ?? 0)) };
}

// A list as the text of a CSV file («خروجی»): a BOM so that Excel reads the Persian, CRLF rows, quotes doubled.
// Text that begins with = + - or @ would run as a formula in Excel, and the headlines come from the web: such a cell
// gets a leading apostrophe. Numbers are passed as numbers and stay as they are (a negative lag is «-12»).
function newsCsv(header, rows) {
  const cell = (value) => {
    const s = typeof value === "string" ? value.replace(/^([=+\-@\t\r])/, "'$1") : String(value ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
}

// Gap stories the user set aside («رد شد»), as `${siteId}:${storyId}`: neither listed nor alerted again.
async function newsSkipped() {
  const { newsGapSkip = [] } = await chrome.storage.local.get("newsGapSkip").catch(() => ({}));
  return new Set(newsGapSkip);
}

async function newsSetSkipped(key, skip) {
  const skipped = await newsSkipped();
  if (skip) skipped.add(key);
  else skipped.delete(key);
  await chrome.storage.local.set({ newsGapSkip: [...skipped].slice(-800) });
}
