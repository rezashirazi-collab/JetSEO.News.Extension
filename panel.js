// «جت‌سئو نیوز» side panel (JetSEO design doc 3-5 and 4): signed out → the jetseo.ir sign-in;
// signed in without the module → Google and Wikipedia trends, the day's occasions and the link to buy; with it → also
// hot stories, the coverage gap of the user's sites, our articles, Telegram and personal settings. Everything comes from
// CoreApi: the filtered sources (Google Trends, Wikipedia, Telegram) are read there through ai.jetseo.ir. Team settings (members, sites, competitors, team filters) are
// in the panel on jetseo.ir. All text from the server goes through esc(); links only through safeUrl().

const main = document.getElementById("main");
const tabsNav = document.getElementById("tabs");
const banner = document.getElementById("banner");
const who = document.getElementById("who");
let state = null;
let tab = "dash";
const FREE_TABS = ["dash", "trends", "social", "wiki", "days"];
let gapSite = null;
let loadId = 0;
// a page to check as «مطالب ما» opens (the right-click «بررسی سئو»)
let pendingCheck = null;

const safeUrl = (u) => (/^https?:\/\//i.test(String(u ?? "")) ? esc(u) : "#");

// Story topics from the state (CoreApi NewsTopics): offered = the team's «حوزه خبری» when the owner chose one, else all.
const topicName = (key) => state?.topics?.find((t) => t.key === key)?.name ?? null;
const offeredTopics = () => (state?.topics ?? []).filter((t) => !state.teamTopics?.length || state.teamTopics.includes(t.key));

// Chips of the user's own topics over a story list: «همه» or any of the offered; a click saves and calls redraw.
function topicBar(prefs, redraw) {
  const offered = offeredTopics();
  if (offered.length < 2) return null;
  const bar = document.createElement("div");
  bar.className = "chips topics";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "موضوع‌های من");
  const chip = (key, name) => `<button type="button" class="chip${(key ? prefs.topics.includes(key) : !prefs.topics.length) ? " on" : ""}"
    data-topic="${esc(key)}" aria-pressed="${key ? prefs.topics.includes(key) : !prefs.topics.length}">${esc(name)}</button>`;
  bar.innerHTML = chip("", "همه موضوع‌ها") + offered.map((t) => chip(t.key, t.name)).join("")
    + (state.teamTopics?.length ? `<span class="muted">حوزه تیم</span>` : "");
  bar.onclick = async (e) => {
    const key = e.target.closest("[data-topic]")?.dataset.topic;
    if (key === undefined) return;
    const topics = key ? (prefs.topics.includes(key) ? prefs.topics.filter((k) => k !== key) : [...prefs.topics, key]) : [];
    await saveNewsPrefs({ topics });
    redraw();
  };
  return bar;
}

// «۱۲ دقیقه پیش» from the server's own clock (both times are the server's local time, without a zone)
function ago(at, now) {
  const minutes = Math.max(0, Math.round((Date.parse(now) - Date.parse(at)) / 60000));
  if (!isFinite(minutes)) return "";
  if (minutes < 1) return "همین حالا";
  if (minutes < 60) return `${fa(minutes)} دقیقه پیش`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${fa(hours)} ساعت پیش` : `${fa(Math.floor(hours / 24))} روز پیش`;
}

// The server's news loop stores headlines every few minutes; none for 90 minutes means it stopped. 2026-11-01: a server
// build without the loop left every story tab empty for days, and «no stories» looked like a quiet news day. Empty when
// the data is fresh, or when CoreApi is older than the updatedAt field.
function staleNote(data) {
  if (!data || !("updatedAt" in data)) return "";
  const minutes = data.updatedAt ? (Date.parse(data.now) - Date.parse(data.updatedAt)) / 60000 : Infinity;
  if (minutes < 90) return "";
  return `<div class="stale">${data.updatedAt ? `آخرین خبر ${ago(data.updatedAt, data.now)} روی سرور ثبت شد` : "هنوز خبری روی سرور ثبت نشده است"}؛
    خواندن خبرها در سرور جت‌سئو متوقف شده و خالی بودن فهرست به معنی نبودن سوژه نیست. لطفاً به پشتیبانی خبر دهید.</div>`;
}

// Signed out, or no state: the export of the last list, the «فقط کلیدواژه‌های من» line and the height held for a redraw go.
function clearList() {
  setExport(null);
  focusBox.hidden = true;
  toldBox.hidden = true;
  main.style.minHeight = "";
}

// JetSEO's rocket (mascot/, panel.css): over a list with nothing in it, unless a search or a filter emptied it.
// filtered: also the count of what the server sent, for the filters that leave no mark on the list (muted sites, excluded
// words, topics, «رد شد»): «جا نمانده‌اید» with a cheering rocket over gaps the user only hid would be wrong.
const emptyClass = (filtered, pose = "sleep") => (filtered ? "empty" : `empty jetti-${pose}`);

// A list that did not load. Status 0 is the network (newsApi), and the text says so: «بارگذاری نشد» alone reads as a
// fault of JetSEO's. Such a list is read again by itself once the browser is back online.
const loadFailed = (res, what = "فهرست") => (res.status === 0
  ? `<div class="empty offline jetti-sad">اتصال به جت‌سئو برقرار نیست؛ اینترنت خود را بررسی کنید. با برگشتن اتصال، ${what} خودش دوباره خوانده می‌شود.</div>`
  : `<div class="empty jetti-sad">${what} بارگذاری نشد. <button class="btn ghost small" type="button" data-retry>دوباره</button></div>`);
window.addEventListener("online", () => { if (main.querySelector(".offline")) start(); });
main.addEventListener("click", (e) => { if (e.target.closest("[data-retry]")) start(); });

// A short word at the foot of the page on what a click just did («این منبع دیگر نشان داده نمی‌شود»), with its way back
// when there is one. It goes by itself; the next one takes its place.
const toastBox = document.getElementById("toast");
let toastTimer = 0;
function toast(text, undo) {
  toastBox.innerHTML = `${esc(text)}${undo ? ` <a href="#">برگردان</a>` : ""}`;
  toastBox.hidden = false;
  if (undo) toastBox.querySelector("a").onclick = (e) => { e.preventDefault(); toastBox.hidden = true; undo(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastBox.hidden = true; }, undo ? 8000 : 3000);
}

// A setting that could not be saved (api.js saveNewsPrefs): every caller is an event handler that awaits it unguarded,
// so the error ends here, and the user hears why instead of a «ذخیره شد» that never comes.
window.addEventListener("unhandledrejection", (e) => {
  if (e.reason?.name !== "NewsPrefsError") return;
  e.preventDefault();
  toast(e.reason.message);
});

// A list on its way: cards in the shape of the ones to come, under the bar of busy().
const GHOST_CARDS = `<div class="ghost-card" aria-hidden="true"><i class="skel"></i><i class="skel"></i><i class="skel"></i></div>`.repeat(4);
const loading = () => `<div class="loading" aria-busy="true">
  <p class="muted" role="status">${TAB_NAMES[tab] ? `در حال آماده‌کردن «${TAB_NAMES[tab]}»…` : "در حال بارگذاری…"}</p>${GHOST_CARDS}</div>`;

// The bar under the header, with the logo's rocket at its tip, while answers are on their way (every newsList, and the
// state). It goes as far as the share that has come; between two answers it creeps on, slower and slower, so that a
// single slow one does not look stuck. It never goes back, and is full only when all have come.
const loadBar = document.getElementById("loadbar");
let barAsked = 0, barCame = 0, barAt = 0, barTimer = 0;
function drawBar(at) {
  barAt = Math.max(barAt, at);
  loadBar.style.setProperty("--at", `${barAt * 100}%`);
  loadBar.setAttribute("aria-valuenow", Math.round(barAt * 100));
}
function busy(answer) {
  if (barCame === barAsked) {
    // the first one: an answer within 150 ms draws no bar
    clearInterval(barTimer);
    barAsked = barCame = barAt = 0;
    loadBar.hidden = true;
    const from = Date.now();
    barTimer = setInterval(() => {
      if (loadBar.hidden && Date.now() - from < 150) return;
      loadBar.hidden = false;
      drawBar(barAt + (Math.min(0.95, (barCame + 0.85) / barAsked) - barAt) * 0.06);
    }, 100);
  }
  barAsked++;
  const came = () => {
    barCame++;
    if (barCame < barAsked) return drawBar(barCame / barAsked * 0.95);
    clearInterval(barTimer);
    drawBar(1);
    // the full bar is seen before it goes
    barTimer = setTimeout(() => { loadBar.hidden = true; }, 450);
  };
  answer.then(came, came);
}
newsList.onAsk = busy;

function setBanner(html, bad = false) {
  banner.hidden = !html;
  banner.className = bad ? "bad" : "";
  banner.innerHTML = html ?? "";
}

// What the list that start() ends with will ask for, as { path, body }: what the one on screen asked (⟳), or, when the
// panel has just opened, the dashboard's of the last time.
async function expectedLists() {
  if (state) return [...newsKept.values()].filter((kept) => kept.used >= shownAt);
  if (tab !== "dash" || askedDraft) return [];
  // a notification's click opens another list (takeGo): that one must not wait for the dashboard's
  const { newsGo } = await chrome.storage.session.get("newsGo").catch(() => ({}));
  if (newsGo) return [];
  const { newsDashPaths = [] } = await chrome.storage.local.get("newsDashPaths").catch(() => ({}));
  return newsDashPaths.map((path) => ({ path }));
}

// The dashboard as the last opening left it (showDash keeps it), drawn at once while the new lists are on their way.
// Not one older than this: its lists are of the last few hours.
const LAST_MS = 12 * 60 * 60 * 1000;
// when the lists on the dashboard were read, while they are those of the last opening; 0 once the new ones have come
let dashFrom = 0;
async function showLast() {
  const { newsLast: last } = await chrome.storage.local.get("newsLast").catch(() => ({}));
  if (!last || Date.now() - last.at > LAST_MS) return;
  for (const [path, data] of Object.entries(last.lists)) dashCache.set(path, data);
  dashFrom = last.at;
  await useState(last.state);
  show("dash");
}

// A story of the last opening may have been taken since: a mark on it would go over the colleague's. Before the other
// listeners of the button (the mark, the plan's row).
main.addEventListener("click", (e) => {
  if (!dashFrom || tab !== "dash" || !e.target.closest("button[data-mark]")) return;
  e.stopImmediatePropagation();
  toast("فهرست‌ها در حال تازه‌سازی است؛ چند لحظه بعد دوباره بزنید.");
}, true);

// What the app shows around the lists, from api/News/state.
async function useState(next) {
  state = next;
  // «خروج» is in «تنظیمات»: used once in months, it does not earn a place in the header
  who.textContent = state.user?.name ?? "";
  const a = state.access;
  hiddenTabs = (await newsPrefs()).hiddenTabs;
  if (tab !== "settings" && !tabAvailable(tab)) tab = "dash";
  if (!a) {
    const ended = state.endedAt ? "اشتراک جت‌سئو نیوز شما تمام شده است." : "جت‌سئو نیوز برای حساب شما فعال نیست.";
    setBanner(`${ended} ترند گوگل و ویکی‌پدیا و مناسبت‌ها رایگان است؛ سوژه‌های داغ رسانه‌ها، «رقبا زده‌اند، ما نه» و تلگرام با اشتراک. <a href="${safeUrl(state.panelUrl)}" target="_blank" rel="noopener">${state.endedAt ? "تمدید" : "خرید یا ۷ روز رایگان"}</a>`, !!state.endedAt);
  } else if (a.daysLeft <= 7) {
    const text = a.role === "owner"
      ? `${a.trial ? "دوره آزمایشی" : "اشتراک"} شما ${fa(a.daysLeft)} روز دیگر تمام می‌شود. <a href="${safeUrl(state.panelUrl)}" target="_blank" rel="noopener">تمدید</a>`
      : `اشتراک تیم ${fa(a.daysLeft)} روز دیگر تمام می‌شود؛ به ${esc(a.ownerName || "صاحب اشتراک")} برای تمدید خبر دهید.`;
    setBanner(text, a.daysLeft <= 2);
  } else {
    setBanner(null);
  }
  gapSite = gapSite ?? state.sites?.[0]?.id ?? null;
}

async function start() {
  const account = await newsAccount();
  if (!account) return signedOut();
  // ⟳ over a list: it stays in sight while the state loads, so show() can keep its place
  if (!main.querySelector(".card")) main.innerHTML = loading();
  const asked = newsApi("state");
  busy(asked);
  // asked together with the state, not after it
  const lists = await expectedLists();
  newsForget();
  lists.forEach(({ path, body }) => newsList(path, body));
  // lists without a state: the dashboard's, on opening (expectedLists)
  if (!state && lists.length) await showLast();
  const res = await asked;
  if (res.status === 401) return signedOut();
  if (res.status !== 200) {
    state = null;
    renderNav();
    clearList();
    main.innerHTML = `<div class="center offline jetti-sad"><p>اتصال به جت‌سئو برقرار نشد.${res.status === 0 ? " اینترنت خود را بررسی کنید؛ با برگشتن اتصال، خودش دوباره امتحان می‌کند." : ""}</p><button class="btn ghost" id="retry" type="button">دوباره</button></div>`;
    document.getElementById("retry").onclick = start;
    return;
  }
  await useState(res.data);
  const a = state.access;
  // own topics the team no longer shows would hide everything: drop them (the background reads the same prefs)
  const prefs = await newsPrefs();
  const keep = prefs.topics.filter((k) => offeredTopics().some((t) => t.key === k));
  // a tidy-up the user did not ask for: one that fails must not stop the app from opening
  if (state.topics && keep.length !== prefs.topics.length) await saveNewsPrefs({ topics: keep }).catch(() => {});
  showWhatsNew();
  if (await takeGo()) return;
  // «پیش‌نویس در وردپرس» of the extension opens the WordPress plugin's copy of this page on that text
  // (also when the member switched that list off: the link asked for it)
  if (askedDraft && hasWrites()) {
    openDraft = cameDraft = askedDraft;
    askedDraft = null;
    return show("writes");
  }
  // the first time with the module (nothing of the member's own is stored yet): «what is your work here?» before the lists
  if (a && !(await newsPrefsStored())) {
    // the WordPress plugin knows it from what the user may do there; a setting that does not save asks instead
    const role = window.newsWordPress?.role;
    if (!ROLES[role] || !(await chooseRole(role).then(() => true, () => false))) return showRoles();
    renderNav();
    toast(`فهرست‌ها برای «${ROLES[role].name}» چیده شد؛ در «تنظیمات» عوض می‌شود.`);
  }
  show(tab);
}

// «نقش من»: what a member does in the newsroom decides which lists they see, so a reporter opens three lists and not
// twelve. A role only sets the lists and one alert, once, when it is chosen (here the first time, or in «تنظیمات»);
// every list can still be switched on and off there, and «همه امکانات» hides none. hidden: TAB_NAMES keys.
// simple: the dashboard begins with what to write and says its numbers in one line (showDash).
const ROLES = {
  reporter: { name: "خبرنگار", text: "سوژه پیدا می‌کنم و می‌نویسم.", hidden: ["telegram", "media", "global", "trends", "social", "keywords", "wiki", "days", "mine"], unclaimed: false, simple: true },
  desk: { name: "دبیر", text: "سوژه‌های یک میز را بین خبرنگارها تقسیم می‌کنم.", hidden: ["media", "wiki", "days"], unclaimed: true },
  chief: { name: "سردبیر", text: "می‌خواهم ببینم تحریریه کجا جلو و کجا عقب است.", hidden: [], unclaimed: true },
  media: { name: "چندرسانه‌ای", text: "برای سوژه‌ها ویدئو، عکس یا اینفوگرافیک می‌سازم.", hidden: ["gap", "global", "keywords", "wiki", "days", "mine"], unclaimed: false, simple: true },
  all: { name: "همه امکانات", text: "همه فهرست‌ها را می‌خواهم؛ خودم انتخاب می‌کنم.", hidden: [], unclaimed: null },
};
const roleButtons = (current) => Object.entries(ROLES).map(([key, r]) =>
  `<button type="button" class="role${key === current ? " on" : ""}" data-role="${key}" aria-pressed="${key === current}"><b>${r.name}</b><span class="muted">${r.text}</span></button>`).join("");
async function chooseRole(key) {
  const role = ROLES[key];
  // unclaimed null leaves «سوژه بی‌صاحب» as it was (on for the subscription's owner: background.js)
  await saveNewsPrefs({ role: key, hiddenTabs: role.hidden, ...(role.unclaimed == null ? {} : { notifyUnclaimed: role.unclaimed }) });
  hiddenTabs = role.hidden;
  if (!tabAvailable(tab)) tab = "dash";
}
function showRoles() {
  tabsNav.hidden = subtabsNav.hidden = true;
  clearList();
  main.innerHTML = `<section class="card roles jetti-think">
    <h3>کار شما در تحریریه چیست؟</h3>
    <p class="muted">فقط فهرست‌هایی را نشان می‌دهیم که به کارتان می‌آید. هر وقت خواستید در «تنظیمات» عوضش کنید.</p>
    <div class="role-list">${roleButtons()}</div></section>`;
  main.querySelector(".role-list").onclick = async (e) => {
    const key = e.target.closest("[data-role]")?.dataset.role;
    if (!key) return;
    await chooseRole(key);
    show("dash");
  };
}

// Where the background sent the app (a right-click or a notification's click): { tab, siteId, url }, url = a page to
// check. Taken once; false when there is none or its tab needs the module.
async function takeGo() {
  const { newsGo: go } = await chrome.storage.session.get("newsGo").catch(() => ({}));
  if (!go?.tab) return false;
  await chrome.storage.session.remove("newsGo");
  if (!TAB_NAMES[go.tab] || (!state?.access && !FREE_TABS.includes(go.tab)) || (go.tab === "global" && !("foreignNews" in state))) return false;
  let host = "";
  try { host = new URL(go.url).hostname.toLowerCase(); } catch (error) {}
  const site = (state.sites ?? []).find((s) => {
    const d = String(s.domain).toLowerCase().replace(/^www\./, "");
    return s.id === go.siteId || (host && (host === d || host.endsWith(`.${d}`)));
  });
  if (site) gapSite = site.id;
  pendingCheck = go.url ?? null;
  showTold(go);
  show(go.tab);
  return true;
}

// A notification's click: the stories it told, over the list that opens, so they are the first thing in sight and need
// no looking for. Each row is the dashboard's (headline, count, «من می‌نویسم»); it stays until closed or the next click.
// The headlines show at once, as the background told them; the buttons come with refreshTold.
const toldBox = document.getElementById("told");
// the clicked notification's go while its stories are in sight
let toldGo = null;
function showTold(go) {
  toldGo = go?.stories?.length ? go : null;
  toldBox.hidden = !toldGo;
  if (!toldGo) return;
  drawTold(toldGo.stories.map(unmarked));
  toldBox.scrollIntoView({ block: "nearest" });
  refreshTold();
}
// a story as the background saw it, without its mark: no «من می‌نویسم» on it (takeButton)
const unmarked = ({ mark, ...story }) => story;
function drawTold(stories, now) {
  toldBox.innerHTML = `<section class="card"><h3 class="head"><span>اعلان: ${esc(toldGo.title)}</span><a href="#" id="told-close">بستن</a></h3>
    <ul class="need">${stories.map((s) => dashStory(s, `${takenBadge(s, now)}${newsOnOurSite(s) ? `<span class="badge ok">در سایت شما</span>` : ""}`)).join("")}</ul></section>`;
}
// The rows were read when the notification was told, maybe an hour before its click, and api/News/mark overwrites: «من
// می‌نویسم» on a story a colleague took since would take it from them. So a row gets its button only from the story as
// the server has it now, read from the lists the background tells from (background.js poll; the foreign stories have
// ids of their own, so they are looked for only there). A story on none of them any more keeps its headline alone.
async function refreshTold() {
  const go = toldGo;
  if (!go || toldBox.hidden || !state?.access) return;
  const lists = await newsAlertLists(state, await newsPrefs());
  // closed, or another notification clicked, meanwhile; or no answer: the headlines stay as they are
  if (go !== toldGo || !lists) return;
  const stories = go.tab === "global" ? lists.foreign ?? [] : [...lists.gaps, ...lists.watch].flatMap((l) => l.stories ?? []);
  const fresh = new Map(stories.map((s) => [String(s.id), s]));
  drawTold(go.stories.map((s) => fresh.get(String(s.id)) ?? unmarked(s)), lists.now);
}
toldBox.addEventListener("click", (e) => {
  if (!e.target.closest("#told-close")) return;
  e.preventDefault();
  toldGo = null;
  toldBox.hidden = true;
});

function signedOut() {
  state = null;
  // another account may sign in to this panel: it must not see the last one's dashboard
  dashCache.clear();
  dashFrom = 0;
  newsForget();
  chrome.storage.local.remove(["newsDashPaths", "newsLast"]).catch(() => {});
  renderNav();
  clearList();
  who.textContent = "";
  setBanner(null);
  main.innerHTML = `<div class="center jetti-hello">
    <p>با حساب جت‌سئوی خود وارد شوید. بعد از ورود به همین‌جا برگردید.</p>
    <a class="btn" href="${safeUrl(newsLoginUrl())}" target="_blank" rel="noopener">ورود به جت‌سئو</a>
    <p class="muted" style="margin-top:14px"><a href="#" id="check">وارد شده‌ام؛ دوباره بررسی کن</a></p>
    <p class="muted" id="refused" hidden>این نسخه از اکستنشن را jetseo.ir نمی‌شناسد؛ با پشتیبانی تماس بگیرید.</p>
  </div>`;
  document.getElementById("check").onclick = async (e) => {
    e.preventDefault();
    if (await newsConnect()) return start();
    document.getElementById("refused").hidden = !newsConnect.refused;
  };
}

// The lists, in five sections. In the side panel the top row is the sections and the second the lists of the open one;
// the full page shows them all in one column (renderNav). The second row is hidden when the section has
// one). «تنظیمات» is the header's gear, not a list.
const TAB_NAMES = {
  dash: "داشبورد", topics: "سوژه‌های داغ", gap: "رقبا زده‌اند، ما نه", telegram: "تلگرام", media: "چندرسانه‌ای", global: "رسانه‌های خارجی",
  trends: "ترند گوگل", social: "شبکه‌های اجتماعی", keywords: "کلمات پرجستجو", wiki: "ویکی‌پدیا", days: "مناسبت‌ها", mine: "مطالب ما",
  writes: "نوشته‌های من",
};
const GROUPS = [
  { key: "today", name: "امروز", tabs: ["dash"] },
  { key: "stories", name: "سوژه‌ها", tabs: ["topics", "gap", "telegram", "media", "global"] },
  { key: "trends", name: "ترندها", tabs: ["trends", "social", "wiki", "days"] },
  // a tool the member types into, not a list of trends: a section of its own, one click from anywhere
  { key: "keywords", name: "کلمات پرجستجو", tabs: ["keywords"] },
  { key: "site", name: "سایت ما", tabs: ["mine"] },
  // what JetSEO wrote for the member (hasWrites)
  { key: "writes", name: "نوشته‌های من", tabs: ["writes"] },
];
const subtabsNav = document.getElementById("subtabs");
const settingsButton = document.getElementById("settings");
// the lists the user switched off in «تنظیمات» (prefs.hiddenTabs), read at start
let hiddenTabs = [];
// the list last open in each section, for the click on the section
const lastTab = {};

// «نوشته‌های من»: while JetSEO writes for this account, and after the module ended for the texts already paid for.
const hasWrites = () => !!(state?.writing || state?.written);

// A list this account may open now: the free ones without the module, «رسانه‌های خارجی» only when the server knows it
// (a tier without it still gets the list, which says what it is), and none the user switched off.
function tabAvailable(name) {
  if (!state || !TAB_NAMES[name] || hiddenTabs.includes(name)) return false;
  if (name === "writes") return hasWrites();
  if (!state.access && !FREE_TABS.includes(name)) return false;
  return name !== "global" || "foreignNews" in state;
}

function renderNav() {
  const groups = state ? GROUPS.map((g) => ({ ...g, alone: g.tabs.length === 1, tabs: g.tabs.filter(tabAvailable) })).filter((g) => g.tabs.length) : [];
  const open = groups.find((g) => g.tabs.includes(tab));
  tabsNav.hidden = !groups.length;
  settingsButton.hidden = !state;
  settingsButton.classList.toggle("on", tab === "settings");
  // The full page has the width for every list at once: one column beside the content, the sections as headings, each
  // list one click away. A section of one list is that one button, under the section's name.
  if (pageView === "tab") {
    subtabsNav.hidden = true;
    tabsNav.innerHTML = groups.map((g) => (g.alone ? "" : `<h4>${g.name}</h4>`) + g.tabs.map((t) =>
      `<button type="button" data-tab="${t}" class="${t === tab ? "on" : ""}" aria-pressed="${t === tab}"><span>${g.alone ? g.name : TAB_NAMES[t]}</span>${
        t === "gap" && gapBadge ? `<span class="count" title="سوژه‌های دیده‌نشده‌ای که رقبا زده‌اند">${fa(gapBadge)}</span>` : ""}</button>`).join("")).join("");
    return;
  }
  tabsNav.innerHTML = groups.map((g) => `<button type="button" data-group="${g.key}" class="${g === open ? "on" : ""}" aria-pressed="${g === open}">${g.name}${
    g.key === "stories" && gapBadge ? ` <span class="count" title="سوژه‌های دیده‌نشده‌ای که رقبا زده‌اند">${fa(gapBadge)}</span>` : ""}</button>`).join("");
  subtabsNav.hidden = !open || open.tabs.length < 2;
  subtabsNav.innerHTML = open ? open.tabs.map((t) => `<button type="button" data-tab="${t}" class="${t === tab ? "on" : ""}" aria-pressed="${t === tab}">${TAB_NAMES[t]}${
    t === "gap" && gapBadge ? ` <span class="count">${fa(gapBadge)}</span>` : ""}</button>`).join("") : "";
}

// the unseen coverage gaps from the background's last round (the icon's number), until «شکاف پوشش» is opened
let gapBadge = 0;
// when a list was last drawn (show): the refresh draws it again only once REFRESH_MS has passed since
let shownAt = 0;
const REFRESH_MS = 3 * 60 * 1000;

function show(name) {
  // The same list drawn again («من می‌نویسم», a filter, ⟳, the 3-minute refresh): it stays where the user was reading,
  // with the «جزئیات» they had opened. main keeps its height while the list loads, so the page does not jump to the top.
  const keep = name === tab && name !== "settings" && main.querySelector(".card")
    ? { open: new Set([...main.querySelectorAll("details.more[open]")].map((d) => d.closest(".card")?.querySelector("h3")?.textContent)),
      // the card the keyboard is on (J/K, then W draws the list again): its headline gets the focus back
      focus: document.activeElement?.closest?.("#main article.card")?.querySelector("h3")?.textContent }
    : null;
  main.style.minHeight = keep ? `${main.offsetHeight}px` : "";
  tab = name;
  const group = GROUPS.find((g) => g.tabs.includes(name));
  if (group) lastTab[group.key] = name;
  if (name === "gap") gapBadge = 0;
  renderNav();
  // for JetSEO's use report: which module tabs a member opens (once a half hour each; «رسانه‌های خارجی» counts itself, by category)
  if (state?.access && PERSIAN_TABS.includes(name)) countOnce(`${name}-open`);
  // «شبکه‌های اجتماعی» is free: counted for every signed-in user
  if (name === "social") countOnce("social-open");
  const id = ++loadId;
  shownAt = Date.now();
  renderFocus(name);
  // the list that opens says what it has to save, once it has drawn its rows
  setExport(null);
  const drawn = ({ dash: showDash, topics: showTopics, gap: showGap, global: showGlobal, mine: showMine, writes: showWrites, trends: showTrends, keywords: showKeywords, wiki: showWiki, days: showDays, telegram: showTelegram, social: showSocial, media: showMedia, settings: showSettings })[name](id);
  if (keep) Promise.resolve(drawn).catch(() => {}).then(() => {
    if (id !== loadId) return;
    for (const d of main.querySelectorAll("details.more")) if (keep.open.has(d.closest(".card")?.querySelector("h3")?.textContent)) d.open = true;
    if (keep.focus) [...main.querySelectorAll("article.card h3")].find((h) => h.textContent === keep.focus)?.querySelector("a")?.focus({ preventScroll: true });
    main.style.minHeight = "";
  });
}

// «فقط کلیدواژه‌های من» (prefs.watchOnly, set in «تنظیمات»): the story lists keep only the stories with a watched word
// (api.js newsFocused). Over each of those lists a line says so, with the words and the way back: a list that is short
// or empty for no reason in sight reads as «no news».
const FOCUS_TABS = ["dash", "topics", "gap", "telegram", "media", "global"];
const focusBox = document.getElementById("focus");
// While it is on, an empty list is empty because of the words, whatever the list's own reason would be.
const emptyText = (prefs, text) => (newsFocused(prefs) ? "در این چند ساعت سوژه‌ای با کلیدواژه‌های شما نیست." : text);
// While it is on, «سوژه‌های داغ» also lists what one site alone told: a followed subject is seldom a story of many sites.
const topicMinSources = (prefs) => (newsFocused(prefs) ? 1 : prefs.minSources);
async function renderFocus(name) {
  const prefs = await newsPrefs();
  if (name !== tab) return;
  focusBox.hidden = !(state?.access && FOCUS_TABS.includes(name) && newsFocused(prefs));
  if (focusBox.hidden) return;
  focusBox.innerHTML = `فقط سوژه‌های کلیدواژه‌های شما: <b>${esc(prefs.watch.slice(0, 6).join("، "))}${prefs.watch.length > 6 ? ` و ${fa(prefs.watch.length - 6)} کلمه دیگر` : ""}</b>
    · <a href="#" id="focus-off">نمایش همه سوژه‌ها</a> · <a href="#" id="focus-edit">ویرایش کلمه‌ها</a>`;
  document.getElementById("focus-off").onclick = async (e) => { e.preventDefault(); await saveNewsPrefs({ watchOnly: false }); show(tab); tabsNav.querySelector("button.on")?.focus(); };
  document.getElementById("focus-edit").onclick = (e) => { e.preventDefault(); show("settings"); };
}

// «خروجی» (the header's «⬇ اکسل»): the list on screen as a CSV file, UTF-8 with a BOM so that Excel reads the Persian. Each
// list calls setExport with the rows it shows (after its filters and order); the button is there only while it has any.
const exportButton = document.getElementById("export");
let exportData = null;
function setExport(name, header, rows) {
  exportData = rows?.length ? { name, header, rows } : null;
  exportButton.hidden = !exportData;
}
exportButton.onclick = () => {
  if (!exportData) return;
  saveFile(new Blob([newsCsv(exportData.header, exportData.rows)], { type: "text/csv;charset=utf-8" }), exportData.name, "csv");
};
function saveFile(blob, name, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `jetseo-news-${name.replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 80)}-${new Date().toISOString().slice(0, 10)}.${type}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// the server's local time, «2026-11-23T10:12:00», as a spreadsheet reads it
const csvTime = (at) => String(at ?? "").replace("T", " ").slice(0, 16);
// «کلیدواژه: تولید»: the watched word that marked a story or post (s.watchWord: the server's for the team's words, api.js
// newsWithWatch for the user's own); an older server sends none
const watchText = (s) => (s.watchWord ? `کلیدواژه: ${s.watchWord}` : "کلیدواژه تحت نظر");
const watchBadge = (s) => `<span class="badge watch" title="یکی از کلمه‌هایی که شما یا تیم دنبال می‌کنید در تیتر این سوژه هست">${esc(watchText(s))}</span>`;
// A Persian story as a row; `more` = the columns of the list it is in (a gap's competitors, the media made for it).
const STORY_HEADER = ["تیتر", "تعداد سایت", "تعداد کانال تلگرام", "اولین منبع", "اولین انتشار", "موضوع", "برچسب‌ها", "لینک", "منابع"];
const storyRow = (s, more = []) => [
  s.title, s.sources ?? 0, s.channels ?? 0, s.firstSource ?? "", csvTime(s.firstAt), topicName(s.topic) ?? "",
  [s.watch ? watchText(s) : "", s.ours ? "در سایت شما" : "", s.mark?.status === "taken" ? `می‌نویسد: ${s.mark.by || "یکی از اعضا"}` : "",
    s.telegramLead > 0 ? "اول در تلگرام" : "", s.trend ? `ترند ${s.trend.source}: ${s.trend.text}` : ""].filter(Boolean).join("، "),
  s.items?.[0]?.url ?? "", (s.items ?? []).map((i) => i.source).join("، "), ...more,
];

tabsNav.addEventListener("click", (e) => {
  // the full page's column has the lists themselves
  const list = e.target.closest("button[data-tab]");
  if (list) return show(list.dataset.tab);
  const group = GROUPS.find((g) => g.key === e.target.closest("button[data-group]")?.dataset.group);
  if (!group) return;
  const open = group.tabs.filter(tabAvailable);
  show(open.includes(lastTab[group.key]) ? lastTab[group.key] : open[0]);
});
subtabsNav.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) show(b.dataset.tab);
});
settingsButton.onclick = () => show("settings");
document.getElementById("refresh").onclick = () => start();

// This page is the full-page view (opened as panel.html?view=tab) or the side panel. The header switch moves to the
// other view and keeps it as the icon's default. One button, named for the view it goes to: the side panel's header
// has no width for both names.
const pageView = new URLSearchParams(location.search).get("view") === "tab" ? "tab" : "panel";
document.body.classList.toggle("page", pageView === "tab");
// inside the WordPress plugin (its host.js): what only a browser extension does is out of sight (.chrome-only)
document.body.classList.toggle("host", !!window.newsWordPress);
tabsNav.classList.toggle("side", pageView === "tab");
let windowId = null;
chrome.windows.getCurrent().then((w) => { windowId = w.id; });
const viewButton = document.getElementById("view");
viewButton.textContent = pageView === "tab" ? "پنل کناری" : "صفحه کامل";
viewButton.title = pageView === "tab" ? "جت‌سئو نیوز کنار صفحه‌ای که می‌خوانید باز می‌شود" : "جت‌سئو نیوز در یک صفحه کامل باز می‌شود، با جای بیشتر برای داشبورد";
viewButton.onclick = async () => {
  const view = pageView === "tab" ? "panel" : "tab";
  if (view === "panel") {
    // sidePanel.open needs the click's user gesture: called before anything is awaited
    const opened = chrome.sidePanel.open({ windowId }).then(() => true, () => false);
    await newsSetView("panel");
    // this tab closes only once the panel is there, so a failed open does not leave the user with nothing
    const self = await chrome.tabs.getCurrent();
    if (self && (await opened)) chrome.tabs.remove(self.id);
  } else {
    await newsSetView("tab");
    await newsOpenPage();
    window.close();
  }
};

// A badge says what it means when it is clicked: its title (the tooltip a mouse gets by waiting) is written under its
// line, and goes with a second click. The meaning is where the question is, not on a page of the settings.
document.addEventListener("click", (e) => {
  const badge = e.target.closest(".badge[title]");
  if (!badge) return;
  const old = badge.parentElement.querySelector(":scope > .hint");
  const same = old?.textContent === badge.title;
  old?.remove();
  if (same) return;
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = badge.title;
  badge.parentElement.append(hint);
});

// s.trend: the Google trend or rising Wikipedia article in its headlines; s.channels: Telegram channels that told it
// (s.sources counts sites); s.telegramLead: minutes the first channel was ahead of the first site. All from the server.
// s.fresh: not on the list the last time it was in sight (markFresh). body: shown under the meta line, before the headlines.
// s.mark, s.ours, s.recent: the team's «من می‌نویسم», a story one of its own sites tells, and the sources that joined in the
// last risingMinutes (the server's News.RisingMinutes, kept from the last list). A server without them sends none: the
// card then shows neither the badges nor the «من می‌نویسم» button.
let risingMinutes = 60;
// ---------------------------------------------------------------- shared by every list

// «من می‌نویسم», «رد برای تیم» and their undo on a story: the team's mark (api/News/mark), then the list again, as every
// member now sees it.
async function onMark(e) {
  const b = e.target.closest("button[data-mark]");
  if (!b) return;
  b.disabled = true;
  const res = await newsApi(`mark?storyId=${encodeURIComponent(b.dataset.story)}&status=${encodeURIComponent(b.dataset.mark)}`, "POST");
  if (res.status === 200) {
    newsForget(NEWS_MARKED);
    // the notification's stories show the new mark too, wherever it was set
    refreshTold();
    return show(tab);
  }
  b.disabled = false;
  b.textContent = "ذخیره نشد";
}
main.addEventListener("click", onMark);
toldBox.addEventListener("click", onMark);

// The keyboard on a list of cards: J and K go to the next and the last card (its headline gets the focus, so Enter opens
// the article), W is the card's «من می‌نویسم» or «منصرف شدم», and / goes to the list's search box. By the key's place
// on the keyboard (code), not its letter: with the Persian layout on, J types «ت».
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.("input, textarea, select")) return;
  const cards = [...main.querySelectorAll("article.card:not([hidden])")];
  const at = cards.indexOf(document.activeElement?.closest?.("article.card"));
  if (e.code === "KeyJ" || e.code === "KeyK") {
    const card = cards[e.code === "KeyJ" ? Math.min(at + 1, cards.length - 1) : Math.max(at - 1, 0)];
    const link = card?.querySelector("h3 a, button");
    if (!link) return;
    e.preventDefault();
    link.focus();
    card.scrollIntoView({ block: "nearest" });
  } else if (e.code === "KeyW" && at >= 0) {
    cards[at].querySelector("button[data-take]")?.click();
  } else if (e.code === "Slash") {
    const search = main.querySelector("input[type=search]");
    if (!search) return;
    e.preventDefault();
    search.focus();
  }
});

// for JetSEO's use report (newsUsed): the category on screen, and when the open was last counted (one a half hour:
// every filter change and mark draws the list again)
let globalCategory = "";
const counted = {};
function countOnce(what, category = "") {
  const key = `${what}|${category}`;
  if (Date.now() - (counted[key] ?? 0) < 30 * 60 * 1000) return;
  counted[key] = Date.now();
  newsUsed(what, category);
}

const PERSIAN_TABS = ["topics", "gap", "mine", "telegram", "media"];

// a foreign article opened or sent to Google Translate from a «رسانه‌های خارجی» card (the Persian headlines found are
// not counted), or a headline opened from a card of the Persian module tabs
main.addEventListener("click", (e) => {
  const a = e.target.closest(".card a[href]");
  if (!a || !/^https?:/.test(a.href)) return;
  if (a.closest(".global")) {
    if (!a.closest("ul[lang=fa]")) newsUsed(a.href.startsWith("https://translate.google.com/") ? "translate" : "read", globalCategory);
  } else if (PERSIAN_TABS.includes(tab)) {
    newsUsed("persian-read");
  }
});

// The controls of a list: `primary` always in sight (the period and the order), the rest behind «فیلتر», whose number
// says how many of them are on. The panel stays open across the list's redraws (a change of a filter draws it again).
// «بازه»: one period for the Persian story lists (hot stories, coverage gap, Telegram, multimedia) and the dashboard:
// chosen on any of them, kept for all (prefs.hours; the server takes 1 to 24). «رسانه‌های خارجی» keeps its own, up to 72.
const hoursHtml = (prefs) => `<label title="برای همه فهرست‌های سوژه و داشبورد یکی است">خبرهای <select id="hours">${[1, 3, 6, 12, 24].map((h) => `<option value="${h}" ${h === prefs.hours ? "selected" : ""}>${fa(h)} ساعت اخیر</option>`).join("")}</select></label>`;
const wireHours = (name) => { document.getElementById("hours").onchange = async (e) => { await saveNewsPrefs({ hours: +e.target.value }); show(name); }; };

const filtersOpen = {};
function controlsHtml(primary, filters = "", active = 0) {
  const open = !!filtersOpen[tab];
  return `<div class="controls">${primary}${filters ? `<button id="ftoggle" class="btn ghost small" type="button" aria-expanded="${open}" aria-controls="fpanel">فیلتر${active ? ` <span class="count">${fa(active)}</span>` : ""}</button>` : ""}</div>
    ${filters ? `<div id="fpanel" class="controls filters"${open ? "" : " hidden"}>${filters}</div>` : ""}`;
}
function wireControls() {
  const toggle = document.getElementById("ftoggle");
  if (!toggle) return;
  toggle.onclick = () => {
    filtersOpen[tab] = !filtersOpen[tab];
    document.getElementById("fpanel").hidden = !filtersOpen[tab];
    toggle.setAttribute("aria-expanded", String(filtersOpen[tab]));
  };
}

// One layout for every story card (Persian and foreign), so a list reads at a glance:
//   the headline, a link to the first source's article (ltr: an English headline);
//   the count badge, then at most two of `badges` (most important first; the rest go under «جزئیات»);
//   `meta` (more of the line: who told it first), then the main button and the other actions (`menu`), all in sight.
// badges, meta, main and menu are HTML already escaped by the caller.
// side: a box beside the card's text, where a video card has its picture (a channel story's growth chart), also the
// caller's own HTML. Without one the card is as it always was, with no wrapper.
function cardShell({ title, url, ltr = false, count, badges = [], meta = "", main: mainButton = "", menu = [], body = "", details = "", className = "", side = "" }) {
  const shown = badges.filter(Boolean);
  return `<article class="card ${className}${side ? " with-poster" : ""}">${side ? `${side}<div>` : ""}
    <h3${ltr ? ` dir="ltr" lang="en"` : ""}>${url ? `<a href="${safeUrl(url)}" target="_blank" rel="noopener">${esc(title)}</a>` : esc(title)}</h3>
    <div class="meta">
      ${count}
      ${shown.slice(0, 2).join("")}
      ${meta}
      <span class="acts">${mainButton}${menu.filter(Boolean).join("")}</span>
    </div>
    ${body}
    <div class="angles"></div>
    <details class="more"><summary>جزئیات</summary>${shown.length > 2 ? `<div class="meta">${shown.slice(2).join("")}</div>` : ""}${details}
      <div class="follow"><input type="text" aria-label="کلمه‌ای از این خبر برای دنبال کردن" placeholder="کلمه‌ای از این خبر، مثل نام یک شخص یا شرکت" />
        <button class="btn ghost small" type="button" data-follow title="سوژه‌هایی که این کلمه در تیترشان باشد برچسب می‌گیرند و هشدار می‌دهند">دنبال کن</button></div></details>
  ${side ? "</div>" : ""}</article>`;
}

// «دنبال کن» under a story's «جزئیات»: the word joins «کلیدواژه‌های تحت نظر من» without a visit to the settings.
// «نشان نده» beside a source there: its site joins «منابع بی‌صدا», and the list is drawn again without it.
const WORDS_MAX = 100;
// a full list takes no more: said, not dropped while the line at the foot says it was added
function listFull(list) {
  if (list.length < WORDS_MAX) return false;
  toast(`فهرست شما پر است (${fa(WORDS_MAX)} مورد)؛ در «تنظیمات» چیزی را بردارید.`);
  return true;
}
async function muteSource(domain, name) {
  const prefs = await newsPrefs();
  if (listFull(prefs.muted)) return;
  await saveNewsPrefs({ muted: [...new Set([...prefs.muted, domain])] });
  show(tab);
  toast(`خبرهای ${name} دیگر نشان داده نمی‌شود.`, async () => {
    await saveNewsPrefs({ muted: (await newsPrefs()).muted.filter((d) => d !== domain) });
    show(tab);
  });
}
function followWord(input) {
  const word = input.value.trim();
  if (!word) return input.focus();
  input.value = "";
  return followText(word);
}
// the word itself, for a button that already knows it («دنبال کن» on a line of «کلمه‌های روز»)
async function followText(word) {
  const prefs = await newsPrefs();
  // followed before: its «برگردان» would take away a word this click did not add
  if (prefs.watch.some((w) => newsFold(w) === newsFold(word))) return toast(`«${word}» را از قبل دنبال می‌کنید.`);
  if (listFull(prefs.watch)) return;
  await saveNewsPrefs({ watch: [...prefs.watch, word] });
  toast(`«${word}» دنبال می‌شود: سوژه‌هایش برچسب می‌گیرند و هشدار می‌دهند.`, async () => {
    await saveNewsPrefs({ watch: (await newsPrefs()).watch.filter((w) => w !== word) });
  });
}
main.addEventListener("click", (e) => {
  const mute = e.target.closest("a[data-mute]");
  if (mute) {
    e.preventDefault();
    return muteSource(mute.dataset.mute.toLowerCase(), mute.dataset.name);
  }
  const follow = e.target.closest("button[data-follow]");
  if (follow) followWord(follow.parentElement.querySelector("input"));
});
// Enter in the box is the button
main.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches?.(".follow input")) e.target.parentElement.querySelector("button").click();
});

// the team's «من می‌نویسم» on a story (s.mark from the server; a server without marks sends none, and no button shows)
const takeButton = (s) => ("mark" in s
  // the one filled button of a card: what the member is here to do. Its undo is quiet, like the other actions.
  ? `<button class="btn ${s.mark?.status === "taken" ? "ghost " : ""}small" type="button" data-take data-mark="${s.mark?.status === "taken" ? "none" : "taken"}" data-story="${esc(s.id)}" title="${s.mark?.status === "taken" ? "سوژه برای تیم آزاد می‌شود" : "به تیم می‌گوید شما روی این سوژه کار می‌کنید"}">${s.mark?.status === "taken" ? "منصرف شدم" : "من می‌نویسم"}</button>`
  : "");
const takenBadge = (s, now) => (s.mark?.status === "taken"
  ? `<span class="badge tg" title="یکی از اعضای تیم روی این سوژه کار می‌کند">می‌نویسد: ${esc(s.mark.by || "یکی از اعضا")} · ${ago(s.mark.at, now)}</span>` : "");

// A Persian story. extra: { meta, menu, body } of the list it is in (the competitors and «رد شد» of a gap, the media of «چندرسانه‌ای»).
function storyCard(s, now, extra = {}) {
  const items = (s.items ?? []).map((i) =>
    `<li><a href="${safeUrl(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a> <span class="muted">${i.telegram ? "تلگرام · " : ""}${esc(i.source)} · ${ago(i.at, now)}${
      // a site only: every channel's domain is t.me
      i.domain && !i.telegram ? ` · <a href="#" data-mute="${esc(i.domain)}" data-name="${esc(i.source)}" title="خبرهای این منبع دیگر در فهرست‌های شما نمی‌آید؛ در «تنظیمات» برمی‌گردد">نشان نده</a>` : ""}</span></li>`).join("");
  return cardShell({
    title: s.title, url: s.items?.[0]?.url, className: s.fresh ? "fresh" : "",
    count: s.sources ? `<span class="badge" title="${fa(s.sources)} سایت خبری این سوژه را منتشر کرده‌اند">${fa(s.sources)} منبع</span>`
      : s.channels ? `<span class="badge" title="${fa(s.channels)} کانال تلگرام این خبر را گفته‌اند و هنوز هیچ سایتی نه">${fa(s.channels)} کانال</span>` : "",
    badges: [
      takenBadge(s, now),
      s.watch ? watchBadge(s) : "",
      s.ours ? `<span class="badge ok" title="یکی از سایت‌های تیم این سوژه را منتشر کرده است">در سایت شما</span>` : "",
      s.recent >= 2 ? `<span class="badge new" title="${fa(s.recent)} سایت در ${fa(risingMinutes)} دقیقه اخیر به این سوژه پیوسته‌اند؛ یعنی دارد داغ می‌شود">${fa(s.recent)} منبع تازه</span>` : "",
      s.fresh ? `<span class="badge new" title="از آخرین باری که این فهرست را دیدید اضافه شده است">جدید</span>` : "",
      s.telegramLead > 0 ? `<span class="badge tg" title="کانال‌های تلگرام زودتر از سایت‌ها این خبر را گفته‌اند">اول در تلگرام · ${duration(s.telegramLead)} زودتر</span>` : "",
      s.trend ? `<span class="badge trend" title="مردم همین حالا این را در ${esc(s.trend.source)} جستجو می‌کنند">ترند ${esc(s.trend.source)}: ${esc(s.trend.text)}</span>` : "",
      s.sources && s.channels ? `<span class="badge" title="${fa(s.channels)} کانال تلگرام هم این خبر را گفته‌اند">${fa(s.channels)} کانال</span>` : "",
      topicName(s.topic) ? `<span class="badge topic" title="موضوع این سوژه">${esc(topicName(s.topic))}</span>` : "",
    ],
    meta: `<span>اولین: ${esc(s.firstSource)} · ${ago(s.firstAt, now)}</span>${extra.meta ?? ""}`,
    main: takeButton(s),
    menu: [
      `<button class="btn ghost small" type="button" data-angles="${esc(s.trend?.text ?? s.title)}" title="آنچه مخاطب همراه این سوژه جستجو می‌کند">مردم چه می‌پرسند؟</button>`,
      promptButton(s, s.ours ? "update" : s.competitors?.length ? "gap" : "new"),
      extra.menu,
    ],
    body: extra.body ?? "",
    details: `<div class="sub">تیترها (${fa(s.items?.length ?? 0)})</div><ul>${items}</ul>`,
  });
}

// «جدید» on the stories not on the list the last time it was in sight: what a hidden page renders (the 3-minute
// refresh) stays new until it is seen. The first time, the list is the baseline.
async function markFresh(stories) {
  const { newsTopicSeen: seen } = await chrome.storage.local.get("newsTopicSeen").catch(() => ({}));
  const known = new Set(seen ?? stories.map((s) => String(s.id)));
  const fresh = stories.filter((s) => !known.has(String(s.id)));
  if (!seen || !document.hidden) await chrome.storage.local.set({ newsTopicSeen: [...known, ...fresh.map((s) => String(s.id))].slice(-800) });
  return stories.map((s) => (fresh.includes(s) ? { ...s, fresh: true } : s));
}

// «داشبورد»: one look at everything, from the same endpoints as the tabs (the module ones only with access). Each part
// shows on its own, so a source that fails does not hide the rest; its tile shows «—». Tiles and «همه» open the tab.
// The cards are drawn at once and each fills when its own answer comes (draw runs again per answer, and patch touches
// only the cards that changed), so the slowest source holds back its own card only.
// the dashboard's last answers by path, for this panel's lifetime: coming back to it draws them at once, then the fresh ones
const dashCache = new Map();
// a card or a number whose answer is not here yet
const SKELETON = `<div aria-busy="true"><i class="skel"></i><i class="skel"></i><i class="skel"></i></div>`;
// a section's «همه» tab → the answer it waits for
const DASH_WAITS = { topics: "topics", gap: "gap", mine: "mine", global: "foreign", trends: "google", social: "social", wiki: "wiki", days: "days" };
async function showDash(id) {
  const prefs = await newsPrefs();
  const a = state?.access;
  const sites = state?.sites ?? [];
  const pick = (ok) => sites.find((s) => s.id === gapSite && ok(s)) ?? sites.find(ok);
  const gapS = pick((s) => s.hasFeed && s.competitors);
  const mineS = pick((s) => s.hasFeed);
  const skipped = await newsSkipped();
  const account = await newsAccount();
  const simple = !!ROLES[prefs.role]?.simple;
  const log = await planLog();
  const { newsPlanGuide: guided } = await chrome.storage.local.get("newsPlanGuide").catch(() => ({}));
  // after the last await: a list opened meanwhile must not be drawn over
  if (id !== loadId) return;
  if (!account) return signedOut();
  // id: the card's in DASH_CARDS; a card switched off in «تنظیمات» is not drawn
  const off = new Set(prefs.hiddenCards);
  // a list switched off in the settings is not asked for
  const paths = {
    topics: a && tabAvailable("topics") && `topics?hours=${prefs.hours}&minSources=${topicMinSources(prefs)}`,
    gap: a && tabAvailable("gap") && gapS && `gap?siteId=${gapS.id}&hours=${prefs.hours}`,
    tg: a && tabAvailable("telegram") && `telegram?mode=only&hours=${prefs.hours}`,
    mine: a && tabAvailable("mine") && mineS && `mine?siteId=${mineS.id}&hours=24`,
    foreign: a && tabAvailable("global") && state.foreignNews && `foreign?hours=${prefs.globalHours}`,
    google: "google", wiki: "wiki?mode=rising", days: "days?offset=0", daysNext: "days?offset=1",
    social: tabAvailable("social") && `social?hours=${prefs.hours}`,
    // «کارنامه تیم»: a server before it, or before its table, answers 404 or 503 and the card is not drawn
    teamWeek: a && !off.has("team") && "team-week",
  };
  // the answers by name. undefined: asked and not here yet (and no last answer); null: not asked, or it failed
  const d = Object.fromEntries(Object.entries(paths).map(([name, path]) => [name, path ? dashCache.get(path) : null]));
  d.week = dashCache.get("week");
  const wait = (...names) => names.some((name) => d[name] === undefined);
  let settled = false;
  // a section that waits for its answer is drawn as a skeleton; one without a «همه» tab, or with skeleton false, is not
  // id: the card's in DASH_CARDS
  const section = (id, title, go, body, skeleton = true) => (off.has(id) ? "" : dashSection(title, go, body || (skeleton && go && wait(DASH_WAITS[go]) && SKELETON)));
  const draw = () => {
  const { topics, gap, tg, mine, foreign, google, wiki, days, daysNext, social, teamWeek } = d;
  // «شبکه‌های اجتماعی»: the three stories most channels told, with media and without (Telegram; the videos are on the list)
  const socialTop = social ? ["media", "plain"].flatMap((mode) => socialRows(social, prefs, mode, "channels").telegram.slice(0, 3)) : null;
  const socialNote = (r) => `${r.kind === "text" ? "متن" : MEDIA_KINDS[r.kind]} · ${fa(r.channels)} کانال`;
  const hot = topics ? newsPersonal(topics.stories, prefs) : null;
  const gaps = gap ? newsPersonal(gap.stories, prefs).filter((s) => !skipped.has(`${gapS.id}:${s.id}`)) : null;
  const tgOnly = tg ? newsPersonal(tg.stories, prefs) : null;
  const global = foreign ? newsGlobal(foreign.stories, prefs) : null;
  const trends = google?.trends ?? null;
  const rising = wiki ? wikiRising(wiki.items) : null;
  const round = days ? (days.entries ?? []).filter((e) => e.ago % 5 === 0) : null;
  const mineItems = mine?.items ?? [];
  const first = mineItems.filter((i) => i.lagMinutes != null && i.lagMinutes <= 0).length;
  const late = mineItems.filter((i) => i.lagMinutes > 0);
  const none = mineItems.length - first - late.length;
  const dots = `<i class="skel n"></i>`;
  const count = (list, name) => (list ? fa(list.length) : wait(name) ? dots : "—");

  // the stories that wait for someone (the export's «الان باید دید»), each once: a watched word, then what the
  // competitors told, then what is heating up. Not those a team's site has or a member took.
  const now = topics?.now ?? gap?.now ?? tg?.now;
  risingMinutes = topics?.risingMinutes ?? risingMinutes;
  const needStories = [], needIds = new Set();
  const addNeed = (list, ok) => (list || []).forEach((s) => {
    // any mark: taken, or dismissed for the team («رد شد» on its gap card)
    if (needIds.has(s.id) || s.ours || s.mark || !ok(s)) return;
    needIds.add(s.id);
    needStories.push(s);
  });
  addNeed(hot, (s) => s.watch);
  addNeed(tgOnly, (s) => s.watch);
  addNeed(gaps, () => true);
  addNeed(hot && [...hot].sort((x, y) => (y.recent ?? 0) - (x.recent ?? 0)), (s) => s.recent >= 2);
  // «تیم الان چه می‌نویسد»: the stories a member took, on any list, so nobody starts one twice. The foreign stories
  // have ids of their own, so they are not folded in with the Persian ones.
  const taken = [...new Map([...(hot || []), ...(gaps || []), ...(tgOnly || [])].map((s) => [s.id, s])).values(), ...(global || [])]
    .filter((s) => s.mark?.status === "taken");
  // «معطل»: taken that long ago and still on none of the team's sites; those first, the longest wait on top
  const waited = (s) => Math.max(0, Math.round((Date.parse(now) - Date.parse(s.mark.at)) / 60000)) || 0;
  const stalled = (s) => !newsOnOurSite(s) && waited(s) >= STALLED_MINUTES;
  taken.sort((x, y) => stalled(y) - stalled(x) || waited(y) - waited(x));
  const stalledCount = taken.filter(stalled).length;
  // «پوشش به تفکیک میز»: of each topic's hot stories, how many a team's site has; the desk furthest behind first
  const desks = hot && mineS ? Object.values(hot.reduce((d, s) => {
    const name = topicName(s.topic) ?? "سایر";
    d[name] ??= { name, all: 0, ours: 0, missing: [] };
    d[name].all++;
    if (s.ours) d[name].ours++;
    else d[name].missing.push(s);
    return d;
  }, {})).sort((x, y) => (y.all - y.ours) - (x.all - x.ours) || y.all - x.all) : [];
  // how much of what the media tell the team's sites have, and how much is heating up now
  const covered = hot ? hot.filter((s) => s.ours).length : 0;
  const heating = hot ? hot.filter((s) => s.recent >= 2) : null;

  // «برنامهٔ نوشتن امروز» (lib.js writingPlan): drawn with what has come so far, a skeleton until the first rows. The
  // rows written today stay, the ones whose lists moved on at the end, as they were when written.
  const today = log[dayKey()] ?? {};
  const done = new Map((today.done ?? []).map((r) => [r.key, r]));
  const listed = writingPlan({ gaps, hot, tgOnly, trends, rising, social: socialTop, today: days, tomorrow: daysNext, week: d.week,
    keep: new Set([...done.keys(), ...(today.started ?? [])]) });
  const plan = [...listed, ...[...done.values()].filter((r) => !listed.some((x) => x.key === r.key))];
  planRows = new Map(listed.map((r) => [r.key, r]));
  // a written row published before the competitors goes into the log once, for the week's «اول منتشر کردید»
  const status = (r) => {
    const item = mine ? planPublished(r, mineItems) : null;
    if (item && item.lagMinutes != null && item.lagMinutes <= 0 && !(today.first ?? []).includes(r.key)) {
      (today.first ??= []).push(r.key);
      changePlanDay((day) => { if (!day.first.includes(r.key)) day.first.push(r.key); });
      if (a) newsApi(`written?key=${encodeURIComponent(r.key)}&first=true`, "POST");
    }
    return planStatus(item, r.story?.ours ?? r.ours, !!mine);
  };
  // the subjects' monthly searches, asked once for the phrases not asked yet; the answer draws the plan again. Not before
  // every list has come: each one changes the plan, and would ask for its few phrases on its own
  const ask = a && settled ? [...new Set(plan.map((r) => r.angles))].filter((p) => p && !planVolumes.has(p)) : [];
  if (ask.length) {
    ask.forEach((p) => planVolumes.set(p, 0));
    newsApi("keywords", "POST", ask).then((res) => {
      (res.data?.keywords ?? []).forEach((k) => planVolumes.set(k.keyword, k.volume ?? 0));
      if (id === loadId && res.data?.keywords?.length) draw();
    });
  }
  const guide = !guided && plan.length ? plan.findIndex((r) => !done.has(r.key)) : -1;
  const week = planWeek(log, dayKey());
  const planned = plan.filter((r) => done.has(r.key)).length;
  // closed until the member opens it, and so are its rows (openDesks, after patch below): only the headlines are in sight
  const planHtml = `<details class="card plan-card" data-desk="plan"><summary><h3 class="head"><span>برنامه نوشتن امروز</span>
      <span class="plan-note">${planned ? `${fa(planned)} از ${fa(plan.length)} نوشته شد` : plan.length ? `${fa(plan.length)} مطلب` : ""}</span></h3></summary>
    ${week.done ? `<div class="plan-week" title="از روی «نوشتم»‌های همین مرورگر"><span>این هفته: <b>${fa(week.done)}</b> مطلب از برنامه${
      week.first ? ` · <b>${fa(week.first)}</b> بار اول منتشر کردید` : ""}${week.streak > 1 ? ` · <b>${fa(week.streak)}</b> روز پشت سر هم` : ""}</span>
      <span class="week-bars" aria-hidden="true">${week.days.map((x) => `<i style="height:${Math.min(100, 20 + 16 * x.done)}%" class="${x.done ? "on" : ""}" title="${new Date(`${x.day}T12:00:00`).toLocaleDateString("fa-IR", { weekday: "long" })}: ${fa(x.done)}"></i>`).join("")}</span></div>` : ""}
    ${plan.length ? `${guide >= 0 ? `<div class="plan-guide hint">بار اول است؟ ردیف‌ها به ترتیب اولویت‌اند. روی ردیف ${fa(guide + 1)} قدم‌ها را به ترتیب بزنید: ببینید مردم چه می‌پرسند، پیش‌نویس بگیرید، به تیم بگویید و بعد از انتشار «نوشتم» را بزنید. <button class="btn ghost small" type="button" data-plan-guide>فهمیدم</button></div>`
      : `<p class="muted plan-intro">از بالا شروع کنید. روی هر ردیف بزنید تا دلیل پیشنهاد و دکمه‌های نوشتن باز شود.</p>`}
      <ol class="plan">${plan.map((r, n) => planRow(r, n, { done: done.has(r.key), taken: r.story ? takenBadge(r.story, now) : "", guide: n === guide,
        volume: planVolumes.get(r.angles), status: done.has(r.key) && status(r) })).join("")}</ol>`
      : wait("google", "wiki", "days", "topics", "gap", "tg", "social") ? SKELETON : `<p class="muted" style="margin:0">فعلاً پیشنهادی نیست؛ چند دقیقه دیگر دوباره سر بزنید.</p>`}
    ${a ? "" : `<p class="muted plan-more">با اشتراک، سوژه‌هایی که رقبا زده‌اند و شما نه، سوژه‌های داغ رسانه‌ها و آنچه فقط در تلگرام آمده هم وارد این برنامه می‌شوند. <a href="${safeUrl(state?.panelUrl)}" target="_blank" rel="noopener">خرید یا ۷ روز رایگان</a></p>`}</details>`;

  // «جا مانده‌ها»: the three lists that answer «what did I miss?», as one block: what the competitors told, what the
  // foreign media told, and what only Telegram channels told so far. A list switched off in the settings has no tile.
  const on = (name) => tabAvailable(name);
  const missed = a ? [
    // not set up yet (no site, feed or competitors): the tile says so and opens the three steps
    on("gap") ? (gapS ? tile("gap", count(gaps, "gap"), "رقبا زده‌اند، شما نه", gaps?.length ? "bad" : wait("gap") || newsFocused(prefs) ? "" : "ok") : tile("gap", "؟", "رقبا هنوز تعیین نشده‌اند؛ راه‌اندازی")) : "",
    on("global") && state.foreignNews ? tile("global", count(global, "foreign"), `رسانه‌های خارجی (${fa(prefs.globalHours)} ساعت)`) : "",
    on("telegram") ? tile("telegram", count(tgOnly, "tg"), "فقط در تلگرام") : "",
  ].join("") : "";
  const tiles = (a ? [
    // without a site that has a feed nothing can be «در سایت شما»: the plain count then
    on("topics") ? (hot?.length && mineS
      ? tile("topics", `${fa(covered)} از ${fa(hot.length)}`, `سوژه داغ را زده‌اید (${fa(prefs.hours)} ساعت)`)
      : tile("topics", count(hot, "topics"), `سوژه داغ (${fa(prefs.hours)} ساعت)`)) : "",
    on("topics") ? tile("topics", count(heating, "topics"), `رو به رشد (${fa(risingMinutes)} دقیقه اخیر)`) : "",
    on("mine") ? tile("mine", mine && first + late.length ? `${fa(Math.round((100 * first) / (first + late.length)))}٪` : wait("mine") ? dots : "—", "اول منتشر کردید") : "",
  ] : []).concat([
    tile("trends", count(trends, "google"), "ترند گوگل"),
    tile("wiki", count(rising, "wiki"), "ویکی رو به رشد"),
    tile("days", count(round, "days"), "سالگرد رُند امروز"),
  ]).join("");

  // «مقایسه با رسانه‌های دیگر»: the sites by how many of the hot stories each told and how many it told first
  // (api.js newsMediaRank). The 8 that told most, and the team's own row wherever it stands.
  const rank = hot?.length ? newsMediaRank(hot, sites.filter((s) => s.hasFeed).map((s) => s.domain)) : null;
  const rankShown = rank ? rank.rows.map((r, n) => ({ ...r, place: n + 1 })).filter((r) => r.place <= 8 || r.ours) : [];
  const firstText = (r) => (r.first == null ? "" : ` · ${fa(r.first)} بار اول`);
  // a medium's row opens the stories it told and the team's sites did not (the same <details> as the desks' rows)
  const rankHtml = rankShown.length > 1 && `<div class="bars">${rankShown.map((r) => {
    const row = `<span class="bar-label">${fa(r.place)}. ${r.ours ? "شما" : esc(r.name)}</span><span class="bar"><i style="width:${Math.max(4, Math.round((100 * r.covered) / hot.length))}%"></i></span>
      <span class="bar-val"${r.first == null ? ` title="خبرهای سایت شما در فهرست منابع سوژه‌ها نیست؛ سرعت شما در «سرعت انتشار ما» آمده است"` : ""}>${fa(r.covered)} از ${fa(hot.length)}${firstText(r)}</span>`;
    const missing = r.ours ? [] : r.stories.filter((s) => !s.ours);
    const key = `rank:${r.name}`;
    return missing.length ? `<details class="desk" data-desk="${esc(key)}"${openDesks.has(key) ? " open" : ""}>
      <summary class="bar-row" title="${fa(missing.length)} سوژه که این رسانه زده و شما نه">${row}</summary>
      <ul class="need">${missing.map((s) => dashStory(s, s.mark?.status === "taken" ? takenBadge(s, now) : "")).join("")}</ul></details>`
      : `<div class="bar-row${r.ours ? " ours" : ""}">${row}</div>`;
  }).join("")}</div>
    <p class="muted" style="margin:4px 0 0">از ${fa(hot.length)} سوژه داغ این چند ساعت: چند تا را پوشش داده و چند بار اولین سایت بوده است.${
      rank.cut ? ` در ${fa(rank.cut)} سوژه پرمنبع فقط ۱۲ سایت اول شمرده شده‌اند.` : ""}</p>`;

  const median = late.length ? late.map((i) => i.lagMinutes).sort((x, y) => x - y)[Math.floor(late.length / 2)] : 0;
  const speed = mineItems.length ? `<div class="stack"><i class="s-ok" style="flex:${first}"></i><i class="s-late" style="flex:${late.length}"></i><i class="s-none" style="flex:${none}"></i></div>
    <div class="legend"><span><i class="s-ok"></i>اول شما ${fa(first)}</span><span><i class="s-late"></i>بعد از رقبا ${fa(late.length)}</span><span><i class="s-none"></i>رقیبی نزده ${fa(none)}</span></div>
    ${late.length ? `<p class="muted" style="margin:4px 0 0">تأخیر میانه: ${duration(median)}</p>` : ""}` : "";

  // «کپی گزارش شیفت»: the dashboard as text for the newsroom's group, what an editor hands over at the end of a shift
  // not while an answer is still on its way: half a report would be copied
  const report = a && !wait(...Object.keys(d)) ? [
    `گزارش جت‌سئو نیوز${mineS ? ` · ${mineS.domain}` : ""} · ${new Date(now ?? Date.now()).toLocaleString("fa-IR", { dateStyle: "medium", timeStyle: "short" })}`,
    hot?.length && mineS ? `پوشش سوژه‌های داغ (${fa(prefs.hours)} ساعت اخیر): ${fa(covered)} از ${fa(hot.length)} (${fa(Math.round((100 * covered) / hot.length))}٪)` : "",
    desks.length > 1 ? `به تفکیک میز: ${desks.map((d) => `${d.name} ${fa(d.ours)} از ${fa(d.all)}`).join("، ")}` : "",
    rankShown.length > 1 ? `رتبه پوشش بین رسانه‌ها: ${rankShown.map((r) => `${fa(r.place)}. ${r.ours ? "ما" : r.name} (${fa(r.covered)}${firstText(r)})`).join("، ")}` : "",
    gaps ? `رقبا زده‌اند و ما نه: ${fa(gaps.length)}${gaps.slice(0, 5).map((s) => `\n- ${s.title} (رقبا: ${(s.competitors ?? []).join("، ")})`).join("")}` : "",
    first + late.length ? `سرعت انتشار (۲۴ ساعت): اول ما ${fa(first)}، بعد از رقبا ${fa(late.length)}${late.length ? `، تأخیر میانه ${duration(median)}` : ""}` : "",
    socialTop?.length ? `شبکه‌های اجتماعی (تلگرام):${socialTop.map((r) => `\n- ${r.title} (${socialNote(r)})`).join("")}` : "",
    taken.length ? `در دست تیم:${taken.map((s) => `\n- ${s.mark.by || "یکی از اعضا"}: ${s.title}${newsOnOurSite(s) ? " (منتشر شد)" : stalled(s) ? ` (${duration(waited(s))}، هنوز منتشر نشده)` : ""}`).join("")}` : "",
    needStories.length ? `بی‌صاحب (${fa(needStories.length)}):${needStories.slice(0, 5).map((s) => `\n- ${s.title}`).join("")}` : "",
  ].filter(Boolean).join("\n") : "";

  // «⬇ اکسل» on the dashboard: its numbers and lists as one sheet, a block per «بخش». The media ranking is whole here,
  // not only the 8 rows of the card. Numbers go as numbers, so Excel can sort and sum them.
  const sheet = [];
  const add = (part, title, value, note = "", link = "") => sheet.push([part, title, value ?? "", note, link]);
  if (hot) add("خلاصه", `سوژه داغ (${prefs.hours} ساعت)`, hot.length);
  if (hot && mineS) add("خلاصه", "سوژه داغی که زده‌ایم", covered, `از ${hot.length}`);
  if (heating) add("خلاصه", "سوژه رو به رشد", heating.length);
  if (gaps) add("خلاصه", "رقبا زده‌اند و ما نه", gaps.length, gapS.domain);
  if (tgOnly) add("خلاصه", "فقط در تلگرام", tgOnly.length);
  if (global) add("خلاصه", `سوژه رسانه‌های خارجی (${prefs.globalHours} ساعت)`, global.length);
  if (first + late.length) {
    add("سرعت انتشار (۲۴ ساعت)", "اول ما", first);
    add("سرعت انتشار (۲۴ ساعت)", "بعد از رقبا", late.length, late.length ? `تأخیر میانه ${duration(median)}` : "");
    add("سرعت انتشار (۲۴ ساعت)", "رقیبی نزده", none);
  }
  (rank?.rows ?? []).forEach((r, n) => add("مقایسه با رسانه‌های دیگر", r.ours ? "ما" : r.name, r.covered, `رتبه ${n + 1} · از ${hot.length} سوژه${r.first == null ? "" : ` · ${r.first} بار اول`}`));
  if (desks.length > 1) desks.forEach((d) => add("پوشش به تفکیک میز", d.name, d.ours, `از ${d.all}`));
  needStories.forEach((s) => add("الان باید دید", s.title, s.sources || s.channels || "", s.firstSource ?? "", s.items?.[0]?.url ?? ""));
  taken.forEach((s) => add("تیم الان چه می‌نویسد", s.title, s.mark.by || "یکی از اعضا", newsOnOurSite(s) ? "منتشر شد" : stalled(s) ? `${duration(waited(s))}، هنوز منتشر نشده` : "", s.items?.[0]?.url ?? ""));
  (gaps ?? []).forEach((s) => add("رقبا زده‌اند، ما نه", s.title, s.sources ?? "", `رقبا: ${(s.competitors ?? []).join("، ")}`, s.items?.[0]?.url ?? ""));
  (trends ?? []).forEach((t) => add("ترند گوگل", t.title, t.traffic ?? ""));
  (socialTop ?? []).forEach((r) => add("شبکه‌های اجتماعی", r.title, r.channels, socialNote(r), r.url));
  setExport("داشبورد", ["بخش", "عنوان", "مقدار", "توضیح", "لینک"], sheet);

  // A reporter's dashboard (ROLES simple) begins with what to write: the numbers are one line, each a way to its list,
  // and the editor's cards (the desks, the media ranking, the publishing speed, the shift report) are left out.
  const go = (name, text) => `<a href="#" data-go="${name}">${text}</a>`;
  const line = simple && a ? [
    hot && on("topics") ? go("topics", hot.length && mineS ? `${fa(covered)} از ${fa(hot.length)} سوژه داغ را زده‌اید` : `${fa(hot.length)} سوژه داغ`) : "",
    gaps?.length && on("gap") ? go("gap", `${fa(gaps.length)} سوژه را رقبا زده‌اند و شما نه`) : "",
    heating?.length && on("topics") ? go("topics", `${fa(heating.length)} سوژه دارد داغ می‌شود`) : "",
    tgOnly?.length && on("telegram") ? go("telegram", `${fa(tgOnly.length)} خبر فقط در تلگرام است`) : "",
  ].filter(Boolean).join(" · ") : "";
  // what a member opened on a plan row («مردم چه می‌پرسند؟», the copied prompt's outputs) moves to the row drawn anew
  const opened = new Map([...main.querySelectorAll(".plan-row")].filter((li) => li.querySelector(".angles")?.childElementCount).map((li) => [li.dataset.planKey, li]));
  const oldNote = dashFrom ? `<p class="muted" role="status">این فهرست‌ها مربوط به ${duration(Math.max(1, Math.round((Date.now() - dashFrom) / 60000)))} پیش است؛ در حال تازه‌سازی…</p>` : "";
  patch(main, oldNote + staleNote(topics) + (off.has("plan") ? "" : planHtml)
    + (simple ? (line ? `<p class="dash-line">${line}</p>` : "") : (missed && !off.has("missed") ? `<section class="card missed"><h3>جا مانده‌ها</h3><div class="tiles">${missed}</div></section>` : "")
    + (off.has("tiles") ? "" : `<div class="tiles">${tiles}</div>`)
    + (report ? `<p class="dash-acts"><button class="btn ghost small" type="button" data-copy="${esc(report)}" title="وضعیت همین لحظه (پوشش، میزها، آنچه رقبا زده‌اند، سرعت انتشار، کار اعضا) به صورت متن کپی می‌شود تا در گروه تحریریه بگذارید">کپی گزارش شیفت</button></p>` : ""))
    + `<div class="dash-grid"></div>`);
  patch(main.querySelector(".dash-grid"),
    section("team", "کارنامه تیم (۷ روز)", "", teamWeek?.members?.length > 1 && teamCard(teamWeek.members)) +
    // «nothing waits» is said only once all three lists are here
    section("taken", `تیم الان چه می‌نویسد${stalledCount ? ` <span class="badge late">${fa(stalledCount)} معطل</span>` : ""}`, "", taken.length && `<ul class="need">${taken.map((s) =>
      dashStory(s, `${takenBadge(s, now)}${newsOnOurSite(s) ? `<span class="badge ok">در سایت شما</span>`
        : stalled(s) ? `<span class="badge late" title="«من می‌نویسم» زده شده و هنوز روی هیچ‌کدام از سایت‌های تیم نیامده است">${duration(waited(s))}، هنوز منتشر نشده</span>` : ""}`)).join("")}</ul>`) +
    // a desk's row opens the stories it has not told yet (openDesks keeps it open across the redraws)
    section("desks", "پوشش به تفکیک میز", "topics", !simple && desks.length > 1 && `<div class="bars">${desks.map((d) => {
      const row = `<span class="bar-label">${esc(d.name)}</span><span class="bar"><i style="width:${Math.round((100 * d.ours) / d.all)}%"></i></span>
      <span class="bar-val">${fa(d.ours)} از ${fa(d.all)}</span>`;
      return d.missing.length ? `<details class="desk" data-desk="${esc(d.name)}"${openDesks.has(d.name) ? " open" : ""}>
      <summary class="bar-row" title="${fa(d.missing.length)} سوژه پوشش‌داده‌نشده">${row}</summary>
      <ul class="need">${d.missing.map((s) => dashStory(s, s.mark?.status === "taken" ? takenBadge(s, now) : "")).join("")}</ul></details>`
        : `<div class="bar-row">${row}</div>`;
    }).join("")}</div>`, !simple && !!mineS) +
    section("rank", `مقایسه با رسانه‌های دیگر (${fa(prefs.hours)} ساعت)`, "topics", !simple && rankHtml, !simple) +
    section("hot", `سوژه‌های داغ رسانه‌ها`, "topics", hot && bars(hot.slice(0, 5).map((s) => ({ label: s.title, href: s.items?.[0]?.url, value: s.sources,
      // beside the count, where the team stands on it: published, or a member writing it
      text: `${fa(s.sources)} منبع${s.ours ? ` <b class="has" title="در سایت شما">✓</b>` : s.mark?.status === "taken" ? ` <span title="می‌نویسد: ${esc(s.mark.by || "یکی از اعضا")}">✍</span>` : ""}` })))) +
    section("gap", `رقبا زده‌اند، ما نه ${gapS ? `<span class="muted" dir="ltr">${esc(gapS.domain)}</span>` : ""}`, "gap", gaps?.length && `<ul class="list">${gaps.slice(0, 3).map((s) =>
      `<li><a href="${safeUrl(s.items?.[0]?.url)}" target="_blank" rel="noopener">${esc(s.title)}</a> <span class="muted">رقبا: ${esc((s.competitors ?? []).join("، "))}</span></li>`).join("")}</ul>`) +
    section("speed", `سرعت انتشار ما (۲۴ ساعت)`, "mine", !simple && speed, !simple) +
    section("global", "سوژه‌های رسانه‌های خارجی", "global", global && bars(global.slice(0, 5).map((s) => ({ label: s.title, href: s.items?.[0]?.url, value: s.sources, text: `${fa(s.sources)} منبع` })))) +
    section("trends", "ترندهای گوگل", "trends", trends && bars(trends.slice(0, 6).map((t) => ({ label: t.title, href: newsUrl(t.title), value: trafficNumber(t.traffic), text: t.traffic ? esc(t.traffic) : "" })))) +
    section("social", "شبکه‌های اجتماعی", "social", socialTop?.length && `<ul class="list">${socialTop.map((r) =>
      `<li><a href="${safeUrl(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a> <span class="muted">${socialNote(r)}</span></li>`).join("")}</ul>`) +
    section("wiki", "ویکی‌پدیا: رو به رشد", "wiki", rising && bars(rising.slice(0, 5).map((x) => ({ label: x.article.replace(/_/g, " "), href: wikiLink(x.article), value: x.ratio, text: `${fa(Math.round(x.ratio))} برابر` })))) +
    section("days", `مناسبت‌های امروز${days?.solar ? ` (${esc(days.solar)})` : ""}`, "days", days && (round.length || days.occasions?.length) && `<ul class="list">${[
      ...(days.occasions ?? []).slice(0, 3).map((o) => `<li>${esc(o)}</li>`),
      ...round.slice(0, 4).map((e) => `<li>${esc(e.what)}: <span class="muted"><b>${fa(e.ago)}امین سالگرد</b></span></li>`)].join("")}</ul>`));
  // what is open is not in the plan's HTML: patch would take an opened row for a changed plan and draw all of it again
  for (const el of main.querySelectorAll(".plan-card, .plan-row > details")) if (openDesks.has(el.dataset.desk)) el.open = true;
  for (const li of main.querySelectorAll(".plan-row:not(.done)")) {
    const old = opened.get(li.dataset.planKey);
    if (!old || old === li) continue;
    old.querySelectorAll(".copied, .formats").forEach((x) => li.querySelector(".angles").before(x));
    li.querySelector(".angles").replaceWith(old.querySelector(".angles"));
    const asked = old.querySelector("button[data-angles]");
    if (asked?.hidden) li.querySelector("button[data-angles]").hidden = true;
    const copy = old.querySelector("button[data-copy]")?.dataset.copy;
    if (copy) li.querySelector("button[data-copy]").dataset.copy = copy;
  }
  };

  draw();
  // for the next opening (start)
  chrome.storage.local.set({ newsDashPaths: Object.values(paths).filter(Boolean) }).catch(() => {});
  await Promise.all([...Object.entries(paths).map(async ([name, path]) => {
    if (!path) return;
    const r = await newsList(path);
    if (id !== loadId) return;
    d[name] = r.status === 200 ? r.data : null;
    if (d[name]) dashCache.set(path, d[name]);
    draw();
  }), weekAhead().then((w) => {
    if (id !== loadId || !w) return;
    dashCache.set("week", d.week = w);
    draw();
  })]);
  // signed out while it loaded (newsApi drops the account on a 401)
  if (id === loadId && !(await newsAccount())) return signedOut();
  if (id !== loadId) return;
  settled = true;
  dashFrom = 0;
  draw();
  // for the next opening (showLast); without room for it, that one waits for its lists as the first did
  const lists = Object.fromEntries(Object.entries(paths).filter(([name, path]) => path && d[name]).map(([name, path]) => [path, d[name]]));
  chrome.storage.local.set({ newsLast: { at: Date.now(), state, lists: d.week ? { ...lists, week: d.week } : lists } }).catch(() => {});
}

// Draws html (a row of elements) into box and leaves alone the elements that are the same as last time: a card that did
// not change keeps its scroll, its hover and its open rows, and nothing flashes. Not keyed: an element is «the same»
// when its html is, so one that changed is put in anew and the old one goes.
function patch(box, html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const old = [...box.children];
  // what another tab drew (or loose text) goes first
  if (!old.some((el) => el.patched)) box.textContent = "";
  let at = 0;
  for (const el of [...template.content.children]) {
    const mark = el.outerHTML;
    const same = old.findIndex((o, n) => n >= at && o.patched === mark);
    if (same < 0) {
      el.patched = mark;
      if (old[at]?.isConnected) old[at].before(el); else box.append(el);
      continue;
    }
    for (; at < same; at++) old[at].remove();
    at++;
  }
  for (; at < old.length; at++) old[at].remove();
}

const tile = (go, value, label, tone = "") => `<button class="tile ${tone}" type="button" data-go="${go}"><b>${value}</b><span>${label}</span></button>`;
const dashSection = (title, go, body) => body ? `<section class="card"><h3 class="head"><span>${title}</span>${go ? `<a href="#" data-go="${go}">همه</a>` : ""}</h3>${body}</section>` : "";
// a member's «من می‌نویسم» that old with the story still on none of the team's sites is «معطل» on the dashboard
const STALLED_MINUTES = 45;
// A story on the dashboard, one row: the headline, why it is there, how many told it, and «من می‌نویسم» while it is free
// (the click marks it for the team and draws the dashboard again, where it moves to «تیم الان چه می‌نویسد»).
const dashStory = (s, badges) => `<li><a dir="auto" title="${esc(s.title)}" href="${safeUrl(s.items?.[0]?.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>${badges}
  <span class="muted">${s.sources ? `${fa(s.sources)} منبع` : s.channels ? `${fa(s.channels)} کانال` : ""}</span>${s.mark?.status === "taken" ? "" : takeButton(s)}</li>`;

// A row of «برنامهٔ نوشتن امروز» (lib.js writingPlan): its headline and what kind of piece; opened, why now, how to write
// it and its steps in order. A «.card», so the angles and copy handlers find its own buttons and «.angles». o: { done,
// taken (who writes it, as a badge), guide (open, with the first-run bubbles on its steps), volume (monthly searches of
// its subject), status (what became of a written one) }.
const planRow = (r, n, o) => {
  const g = (text) => (o.guide ? ` data-guide="${text}"` : "");
  return `<li class="card plan-row${o.done ? " done" : ""}${o.guide ? " guide" : ""}" data-plan-key="${esc(r.key)}">
  <details data-desk="plan:${esc(r.key)}"${o.guide ? " open" : ""}><summary class="plan-head"><span class="rank">${o.done ? "✓" : fa(n + 1)}</span>
    <b dir="auto">${esc(r.title)}</b>${o.done ? "" : o.taken}<span class="plan-note">${PLAN_KINDS[r.kind].name}</span></summary>
  <div class="plan-why">${(r.why ?? []).map((w) => `<span class="badge ${w.tone}">${esc(w.text)}</span>`).join("")}
    ${o.volume ? `<span class="badge" title="«${esc(r.angles)}» در گوگل">${fa(o.volume)} جستجو در ماه</span>` : ""}
    ${r.href ? `<a href="${safeUrl(r.href)}" target="_blank" rel="noopener">دیدن منبع</a>` : ""}</div>
  ${o.done ? "" : `<div class="muted plan-tip">${PLAN_KINDS[r.kind].tip}</div>`}
  <div class="actions">${o.done ? "" : `<button class="btn ghost small" type="button" data-angles="${esc(r.angles)}" title="آنچه مخاطب همراه این سوژه جستجو می‌کند"${g("ایده تیتر")}>مردم چه می‌پرسند؟</button>
    ${promptButton(r.story ?? { title: r.title, items: r.href ? [{ title: r.title, url: r.href, source: "" }] : [] }, r.promptKind ?? "new").replace("<button ", `<button${g("پیش‌نویس آماده")} `)}
    ${r.story ? takeButton(r.story).replace("<button ", `<button${g("به تیم بگویید")} `) : ""}`}
    <button class="btn ghost small" type="button" data-plan-done="${esc(r.key)}"${g("بعد از انتشار")}>${o.done ? "برگرداندن" : "نوشتم ✓"}</button></div>
  <div class="angles"></div></details>
  ${o.done && o.status ? `<div class="plan-status">${o.status}</div>` : ""}</li>`;
};
// What became of a written row, from the dashboard's «مطالب ما» (lib.js planPublished): published, and how it went
// against the competitors; or not on the site yet. item: the article, or null; known: «مطالب ما» was read.
function planStatus(item, ours, known) {
  if (item) return `<a href="${safeUrl(item.url)}" target="_blank" rel="noopener">منتشر شد</a> ${lagBadge(item)}`;
  if (ours) return `<span class="badge ok">منتشر شد</span>`;
  return known ? `<span class="muted">هنوز در سایت شما نیامده</span>` : "";
}

// The plan's log in this browser, by day: { done: [rows as written], first: [keys published before the competitors],
// started: [keys taken from the plan] }. Five weeks are kept, for «کارنامه این هفته».
async function planLog() {
  const { newsPlanLog: log } = await chrome.storage.local.get("newsPlanLog").catch(() => ({}));
  return log ?? {};
}
async function changePlanDay(change) {
  const log = await planLog();
  const day = dayKey();
  log[day] = { done: [], first: [], started: [], ...log[day] };
  change(log[day]);
  await chrome.storage.local.set({ newsPlanLog: Object.fromEntries(Object.entries(log).sort().slice(-35)) });
}
// the rows last drawn, by key: «نوشتم» keeps the row as it was, so it stays on the plan when its lists move on
let planRows = new Map();
main.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-plan-done]");
  if (!b) return;
  const key = b.dataset.planDone;
  let undo = false;
  await changePlanDay((day) => {
    const at = day.done.findIndex((r) => r.key === key);
    undo = at >= 0;
    if (undo) day.done.splice(at, 1);
    else if (planRows.has(key)) {
      const { title, kind, href, angles, why, story } = planRows.get(key);
      day.done.push({ key, title, kind, href, angles, why, ours: !!story?.ours });
    }
  });
  // for «کارنامه تیم» (with the module), before the dashboard asks for it again; a server without it changes nothing here
  if (state?.access) await newsApi(undo ? `written?key=${encodeURIComponent(key)}&undo=true`
    : `written?key=${encodeURIComponent(key)}&title=${encodeURIComponent(planRows.get(key)?.title ?? "")}&kind=${planRows.get(key)?.kind ?? ""}`, "POST");
  newsForget(/^team-week/);
  show("dash");
});
// «من می‌نویسم» on a row: the row stays on the plan (a taken story leaves the other lists for «تیم الان چه می‌نویسد»)
main.addEventListener("click", (e) => {
  const row = e.target.closest('.plan-row button[data-take][data-mark="taken"]')?.closest(".plan-row");
  if (row) changePlanDay((day) => { if (!day.started.includes(row.dataset.planKey)) day.started.push(row.dataset.planKey); });
});
// the first-run bubbles, gone for good with «فهمیدم»
main.addEventListener("click", async (e) => {
  if (!e.target.closest("button[data-plan-guide]")) return;
  await chrome.storage.local.set({ newsPlanGuide: true });
  show("dash");
});
// «کارنامه تیم» (api/News/team-week): each member's rows written from the plan in seven days and published first, the
// most written first, «شما» marked
function teamCard(members) {
  const max = Math.max(...members.map((m) => m.written), 1);
  return `<div class="bars team-week">${members.map((m) => `<div class="bar-row${m.me ? " me" : ""}">
      <span class="bar-label">${esc(m.name || "بی‌نام")}${m.me ? " (شما)" : ""}</span>
      <span class="bar"><i style="width:${Math.round((100 * m.written) / max)}%"></i></span>
      <span class="bar-val">${fa(m.written)} مطلب${m.first ? ` · ${fa(m.first)} اول` : ""}</span></div>`).join("")}</div>
    <p class="muted team-note">از «نوشتم»‌های «برنامه نوشتن امروز» هر عضو؛ «اول» یعنی سایت تیم آن را زودتر از رقبا منتشر کرد.</p>`;
}

// The dashboard's cards, for «تنظیمات ← کارت‌های داشبورد» (prefs.hiddenCards); free: drawn without the module too
// name: short, one line in the settings' columns; title: the card's heading on the dashboard, as the name's tooltip.
const DASH_CARDS = [
  { id: "plan", name: "برنامه نوشتن", title: "برنامه نوشتن امروز", free: true }, { id: "missed", name: "جا مانده‌ها" },
  { id: "tiles", name: "عددهای خلاصه", free: true }, { id: "team", name: "کارنامه تیم" },
  { id: "taken", name: "کار در دست تیم", title: "تیم الان چه می‌نویسد" }, { id: "desks", name: "پوشش میزها", title: "پوشش به تفکیک میز" },
  { id: "rank", name: "مقایسه رسانه‌ها", title: "مقایسه با رسانه‌های دیگر" }, { id: "hot", name: "سوژه‌های داغ", title: "سوژه‌های داغ رسانه‌ها" },
  { id: "gap", name: "رقبا زده‌اند", title: "رقبا زده‌اند، ما نه" }, { id: "speed", name: "سرعت انتشار", title: "سرعت انتشار ما" },
  { id: "global", name: "رسانه‌های خارجی", title: "سوژه‌های رسانه‌های خارجی" }, { id: "trends", name: "ترندهای گوگل", free: true },
  { id: "social", name: "شبکه‌های اجتماعی", free: true }, { id: "wiki", name: "ویکی‌پدیا", title: "ویکی‌پدیا: رو به رشد", free: true },
  { id: "days", name: "مناسبت‌ها", title: "مناسبت‌های امروز", free: true },
];

// monthly searches of the plan's subjects (api/News/keywords, with the module), asked once a phrase for the panel's life
const planVolumes = new Map();

// The days after tomorrow (offsets 2..7) for the plan's «N روز مانده»: six requests one after the other, kept for the
// day once all have answered. A day that fails ends the list there, unkept, and is asked again on the next draw. A
// server that serves three days only sends its last one again for the rest, and those are dropped.
async function weekAhead() {
  const { newsWeekAhead: kept } = await chrome.storage.local.get("newsWeekAhead").catch(() => ({}));
  if (kept?.day === dayKey()) return kept.days;
  const days = [];
  const answers = await Promise.all([2, 3, 4, 5, 6, 7].map((offset) => newsList(`days?offset=${offset}`)));
  for (const [n, res] of answers.entries()) {
    const offset = n + 2;
    if (res.status !== 200) return days.length ? days : null;
    if (days.some((x) => x.solar === res.data.solar)) break;
    days.push({ offset, solar: res.data.solar, occasions: res.data.occasions ?? [], entries: (res.data.entries ?? []).filter((x) => x.ago % 5 === 0) });
  }
  await chrome.storage.local.set({ newsWeekAhead: { day: dayKey(), days } });
  return days;
}

// Horizontal bars, longest = the largest value. rows: { label, href, value, text }; text is already escaped.
function bars(rows) {
  if (!rows.length) return "";
  const max = Math.max(...rows.map((r) => r.value || 0), 1);
  return `<div class="bars">${rows.map((r) => `<div class="bar-row">
      <a class="bar-label" dir="auto" href="${safeUrl(r.href)}" target="_blank" rel="noopener" title="${esc(r.label)}">${esc(r.label)}</a>
      <span class="bar"><i style="width:${Math.max(4, Math.round((100 * (r.value || 0)) / max))}%"></i></span>
      <span class="bar-val">${r.text}</span></div>`).join("")}</div>`;
}

// the desks opened on «پوشش به تفکیک میز», and the writing plan («plan») and its rows («plan:<key>»), until the panel
// closes; toggle does not bubble, hence the capture
const openDesks = new Set();
main.addEventListener("toggle", (e) => {
  const name = e.target.dataset?.desk;
  if (name) openDesks[e.target.open ? "add" : "delete"](name);
}, true);

main.addEventListener("click", (e) => {
  const g = e.target.closest("[data-go]");
  if (!g) return;
  e.preventDefault();
  show(g.dataset.go);
});

// the search box's text, kept across the refreshes
let topicQuery = "";
// «کلیدواژه‌های من» over «سوژه‌های داغ»: null = the whole list, "" = the stories of every followed word, else of one word
let topicWord = null;
// «بیشترین منبع» is the server's order; «رو به رشد»: the stories most sites picked up in the last risingMinutes
const TOPIC_SORTS = {
  top: { name: "بیشترین منبع", by: () => 0 },
  rising: { name: "رو به رشد", by: (a, b) => (b.recent ?? 0) - (a.recent ?? 0) },
  newest: { name: "تازه‌ترین", by: (a, b) => Date.parse(b.firstAt) - Date.parse(a.firstAt) },
};

async function showTopics(id) {
  const prefs = await newsPrefs();
  // in sight: the period, the order and the search; behind «فیلتر»: the least sources, «بدون آنچه زده‌ایم» and own topics
  main.innerHTML = controlsHtml(
    `${hoursHtml(prefs)}
     <label>ترتیب <select id="tsort">${Object.entries(TOPIC_SORTS).map(([key, sort]) => `<option value="${key}" ${key === prefs.topicSort ? "selected" : ""}>${sort.name}</option>`).join("")}</select></label>
     <input id="q" type="search" placeholder="جستجو در تیترها" aria-label="جستجو در تیترها" value="${esc(topicQuery)}" style="flex:1;min-width:100px" />`,
    `<label>حداقل منبع <select id="min"${newsFocused(prefs) ? ` disabled title="با «فقط کلیدواژه‌های من»، سوژه‌های تک‌منبعی هم می‌آیند"` : ""}>${[2, 3, 5, 8].map((m) => `<option value="${m}" ${m === prefs.minSources ? "selected" : ""}>${fa(m)}</option>`).join("")}</select></label>
     <label><input id="tours" type="checkbox" ${prefs.topicHideOurs ? "checked" : ""} /> بدون آنچه زده‌ایم</label>`,
    (prefs.minSources !== 2 && !newsFocused(prefs) ? 1 : 0) + (prefs.topicHideOurs ? 1 : 0) + (prefs.topics.length ? 1 : 0))
    + `<div id="twords" class="chips topics" role="group" aria-label="کلیدواژه‌های من" hidden></div><div id="list">${loading()}</div>`;
  wireControls();
  const bar = topicBar(prefs, () => show("topics"));
  if (bar) document.getElementById("fpanel").append(bar);
  wireHours("topics");
  document.getElementById("min").onchange = async (e) => { await saveNewsPrefs({ minSources: +e.target.value }); show("topics"); };
  document.getElementById("tsort").onchange = async (e) => { await saveNewsPrefs({ topicSort: e.target.value }); show("topics"); };
  document.getElementById("tours").onchange = async (e) => { await saveNewsPrefs({ topicHideOurs: e.target.checked }); show("topics"); };
  let stories = null, now = null, note = "", hidden = "";
  // the stories of the followed words (the user's and the team's), from one site up and whatever the user's own topics;
  // the team's topics still hold for a word that is only the user's (the server's rule)
  let followed = [];
  const list = document.getElementById("list");
  const words = document.getElementById("twords");
  // while «فقط کلیدواژه‌های من» is on, the list is that view already
  const focused = newsFocused(prefs);
  const drawWords = () => {
    const counts = new Map(prefs.watch.map((w) => [w, 0]));
    followed.forEach((s) => newsWordsOf(s, prefs).forEach((w) => counts.set(w, (counts.get(w) ?? 0) + 1)));
    // the word was taken off the list, or its stories left the period
    if (topicWord && !counts.get(topicWord)) topicWord = "";
    words.hidden = !counts.size;
    const chosen = topicWord ?? (focused ? "" : null);
    const chip = (word, name, title = "") => `<button type="button" class="chip${word === chosen ? " on" : ""}" data-word="${word === null ? "" : esc(`=${word}`)}"
      aria-pressed="${word === chosen}"${title ? ` title="${title}"` : ""}>${name}</button>`;
    words.innerHTML = (focused ? "" : chip(null, "همه سوژه‌ها")) + chip("", `کلیدواژه‌های من <b>${fa(followed.length)}</b>`, "سوژه‌های کلمه‌هایی که شما یا تیم دنبال می‌کنید، از هر موضوعی و حتی با یک منبع")
      + (chosen === null ? "" : [...counts].filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([w, n]) => chip(w, `${esc(w)} ${fa(n)}`)).join(""));
  };
  words.onclick = (e) => {
    const b = e.target.closest("[data-word]");
    if (!b) return;
    topicWord = b.dataset.word ? b.dataset.word.slice(1) : null;
    render();
    words.querySelector(".on")?.focus();
  };
  // any part of any headline, folded as the filters (ی/ي, digits, half-spaces)
  const render = () => {
    const q = newsFold(topicQuery);
    drawWords();
    const byWord = focused || topicWord !== null;
    const source = byWord ? followed.filter((s) => !topicWord || newsWordsOf(s, prefs).includes(topicWord)) : stories;
    const shown = (q ? source.filter((s) => [s.title, ...s.items.map((i) => i.title)].some((t) => newsFold(t).includes(q))) : [...source])
      .filter((s) => !prefs.topicHideOurs || !s.ours)
      .sort((TOPIC_SORTS[prefs.topicSort] ?? TOPIC_SORTS.top).by);
    setExport("سوژه‌های داغ", STORY_HEADER, shown.map((s) => storyRow(s)));
    list.innerHTML = note + (shown.length ? shown.map((s) => storyCard(s, now)).join("")
      : `<div class="${emptyClass(q || byWord || stories.length || hidden)}">${q ? `سوژه‌ای با «${esc(topicQuery)}» نیست.` : byWord ? "در این چند ساعت سوژه‌ای با کلیدواژه‌های شما نیست؛ ساعت‌های بیشتری را انتخاب کنید." : `در این چند ساعت سوژه‌ای با این تعداد منبع${prefs.topics.length ? " در موضوع‌های انتخاب‌شده" : ""} نیست.`}</div>`) + (byWord ? "" : hidden);
  };
  document.getElementById("q").oninput = (e) => { topicQuery = e.target.value; if (stories) render(); };
  // The words go along because only this browser knows the user's own: a followed subject is seldom among the 60
  // stories with the most sites, which is all «topics» sends.
  const [res, byWords] = await Promise.all([newsList(`topics?hours=${prefs.hours}&minSources=${topicMinSources(prefs)}`), newsList(`watched?hours=${prefs.hours}`, prefs.watch)]);
  if (id !== loadId) return;
  if (res.status === 403) return start();
  if (res.status !== 200) { list.innerHTML = loadFailed(res); return; }
  const personal = newsPersonal(res.data.stories, prefs, true);
  // a server without api/News/watched: the watched stories of the list itself
  const watched = newsPersonal(byWords.status === 200 ? byWords.data.stories : res.data.stories, { ...prefs, topics: [] }).filter((s) => s.watch);
  // both lists in one go: «جدید» is told once
  const marked = new Map((await markFresh([...new Map([...personal, ...watched].map((s) => [s.id, s])).values()])).map((s) => [s.id, s]));
  stories = personal.map((s) => marked.get(s.id));
  followed = watched.map((s) => marked.get(s.id));
  hidden = hiddenNote(res.data.teamHidden ?? 0, (res.data.stories ?? []).length - personal.length);
  risingMinutes = res.data.risingMinutes ?? risingMinutes;
  now = res.data.now;
  note = staleNote(res.data);
  if (id === loadId) render();
}

// Why a story the user expects is not on the list: how many the team's filters (the server's count) and the user's own
// (counted here) left out. Empty when neither hides anything.
function hiddenNote(team, personal) {
  const parts = [team > 0 ? `${fa(team)} سوژه با فیلتر تیم` : "", personal > 0 ? `${fa(personal)} سوژه با فیلتر شما` : ""].filter(Boolean);
  return parts.length ? `<p class="muted hidden-note">${parts.join(" و ")} پنهان است. فیلترهای شما در «تنظیمات» است${state?.access?.role === "owner"
    ? `؛ <a href="${safeUrl((state?.panelUrl ?? "") + "?tab=filters")}" target="_blank" rel="noopener">فیلترهای تیم در پنل</a>` : " و فیلترهای تیم را صاحب اشتراک در پنل تعیین می‌کند"}.</p>` : "";
}

// What a coverage gap needs, as three steps with what is done ticked: a site of the team, that site's feed, and its
// competitors. All three are set in the panel by the subscription owner.
// forMine: «مطالب ما» needs the first two only.
function gapGuide(site, forMine = false) {
  const owner = state?.access?.role === "owner";
  const link = `<a class="btn" href="${safeUrl((state?.panelUrl ?? "") + "?tab=sites")}" target="_blank" rel="noopener">سایت و رقبا در پنل</a>`;
  const step = (done, title, text) => `<li class="${done ? "done" : ""}"><b>${done ? "✓ " : ""}${title}</b><span class="muted">${text}</span></li>`;
  return `<section class="card guide ${forMine ? "jetti-point" : "jetti-compare"}">
    <h3>${forMine ? "«مطالب ما» با دو قدم راه می‌افتد" : "«رقبا زده‌اند، ما نه» با سه قدم راه می‌افتد"}</h3>
    <ol>
      ${step(!!site, "سایت خود را انتخاب کنید", "از سایت‌هایی که در پنل جت‌سئو دارید.")}
      ${step(!!site?.hasFeed, "فید سایت ثبت شود", "فید (RSS) نشانی‌ای روی سایت شماست که تازه‌ترین خبرها را فهرست می‌کند؛ بدون آن معلوم نیست چه چیزی را منتشر کرده‌اید.")}
      ${forMine ? "" : step(!!site?.competitors, "۵ تا ۱۰ رقیب هم‌حوزه انتخاب کنید", "سوژه‌ای که دست‌کم دو رقیب زده‌اند و شما نه، این‌جا می‌آید و هشدار می‌دهد.")}
    </ol>
    ${owner ? link : `<p class="muted">این موارد را صاحب اشتراک${state?.access?.ownerName ? ` (${esc(state.access.ownerName)})` : ""} در پنل جت‌سئو تنظیم می‌کند.</p>`}
  </section>`;
}

async function showGap(id) {
  const sites = state?.sites ?? [];
  if (!sites.length) {
    main.innerHTML = gapGuide(null);
    return;
  }
  const prefs = await newsPrefs();
  main.innerHTML = controlsHtml(
    `${sites.length > 1 ? `<select id="site" aria-label="سایت">${sites.map((s) => `<option value="${s.id}" ${s.id === gapSite ? "selected" : ""}>${esc(s.domain)}</option>`).join("")}</select>` : `<strong dir="ltr">${esc(sites[0].domain)}</strong>`}
     ${hoursHtml(prefs)}`)
    + `<div id="list">${loading()}</div>`;
  const siteSelect = document.getElementById("site");
  if (siteSelect) siteSelect.onchange = (e) => { gapSite = +e.target.value; show("gap"); };
  wireHours("gap");
  const site = sites.find((s) => s.id === gapSite) ?? sites[0];
  const list = document.getElementById("list");
  if (!site.hasFeed || !site.competitors) { list.innerHTML = gapGuide(site); return; }
  const res = await newsList(`gap?siteId=${site.id}&hours=${prefs.hours}`);
  if (id !== loadId) return;
  if (res.status === 403) return start();
  if (res.status !== 200) { list.innerHTML = loadFailed(res); return; }
  const skipped = await newsSkipped();
  if (id !== loadId) return;
  const key = (s) => `${site.id}:${s.id}`;
  risingMinutes = res.data.risingMinutes ?? risingMinutes;
  const stories = newsPersonal(res.data.stories, prefs, true).filter((s) => !skipped.has(key(s)));
  const hiddenAll = !stories.length && res.data.stories?.length > 0;
  setExport(`رقبا زده‌اند ${site.domain}`, [...STORY_HEADER, "رقبایی که زده‌اند"], stories.map((s) => storyRow(s, [(s.competitors ?? []).join("، ")])));
  list.innerHTML = staleNote(res.data) + `<p class="muted">سوژه‌هایی که دست‌کم ${fa(res.data.minCompetitors)} رقیب از ${fa(res.data.competitors)} رقیب شما کار کرده‌اند و ${esc(res.data.site)} نه.</p>` +
    (stories.length ? stories.map((s) => storyCard(s, res.data.now, {
      meta: `<span>رقبا: ${esc((s.competitors ?? []).join("، "))}</span>`,
      menu: `<button class="btn ghost small" type="button" data-skip="${esc(key(s))}" title="کار نمی‌کنیم؛ برای همه تیم پنهان می‌شود و هشدار نمی‌دهد">رد شد</button>`,
    })).join("") : `<div class="${emptyClass(newsFocused(prefs) || hiddenAll, "happy")}">${emptyText(prefs, hiddenAll
      ? "همه سوژه‌های این فهرست پنهان‌اند: یا «رد شد» خورده‌اند یا فیلترهای شما در «تنظیمات» کنارشان گذاشته است."
      : "جا نمانده‌اید؛ هرچه رقبا زده‌اند، شما هم زده‌اید.")}</div>`);
  // Every gap the icon's number counts (background.js pollOnce), a watched story of another topic too: one left out here
  // would bring the number back at the next round, with nothing in this list to look at.
  const counted = newsPersonal(res.data.stories, prefs);
  chrome.runtime.sendMessage({ type: "news-gap-seen", ids: counted.map((s) => `${site.id}:${s.id}`) }).catch(() => {});
}

// «رسانه‌های خارجی»: stories several foreign (English) sources told, with the Persian headlines the server found for them,
// if any (api/News/foreign). The headlines are English and left to right; everything around them is Persian, like the
// rest of the app. JetSEO translates nothing: each headline links to its article and to Google Translate's page of it.
const translateUrl = (u) => (/^https?:\/\//i.test(String(u ?? "")) ? `https://translate.google.com/translate?sl=auto&tl=fa&u=${encodeURIComponent(u)}` : "#");
const CATEGORY_FA = { general: "خبر عمومی و جهان", agency: "خبرگزاری‌ها", economy: "اقتصاد و کریپتو", tech: "فناوری", science: "علم", health: "سلامت", auto: "خودرو", sport: "ورزش", culture: "فرهنگ و بازی" };

// s.covers: Persian headlines that hold the story's Latin names («GPT», «OpenAI»); s.ours: the same on the team's own
// sites. The server finds only those: a story without one may still be told in Persian with every name in Persian
// letters, so no card says «پوشش داده نشده». s.recent: sources that joined in the last risingHours; s.watch: a watched
// word (the team's, or the user's own: newsGlobal); s.key: its names, for «مردم چه می‌پرسند؟»; s.mark: the team's mark.
function globalCard(s, now, risingHours) {
  const items = s.items ?? [];
  const covers = s.covers ?? [];
  const ours = s.ours ?? [];
  const first = items[0];
  const dismissed = s.mark?.status === "dismissed";
  const translate = (url) => `<a href="${esc(translateUrl(url))}" target="_blank" rel="noopener" title="صفحه ترجمه فارسی این خبر در گوگل ترنسلیت">ترجمه</a>`;
  const headlines = items.map((i) => `<li><a href="${safeUrl(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a>
      <span class="muted" dir="rtl"><bdi>${esc(i.source)}</bdi> · ${ago(i.at, now)} · ${translate(i.url)}</span></li>`).join("");
  const persian = (list) => list.map((c) => `<li><a href="${safeUrl(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a> <span class="muted">${esc(c.source)}</span></li>`).join("");
  return cardShell({
    title: s.title, url: first?.url, ltr: true, className: dismissed ? "dismissed" : "",
    count: `<span class="badge"${s.core ? ` title="${fa(s.core)} تا از این منابع، رسانه‌های اصلی‌اند"` : ""}>${fa(s.sources)} منبع${s.core ? ` · ${fa(s.core)} اصلی` : ""}</span>`,
    badges: [
      takenBadge(s, now),
      dismissed ? `<span class="badge">رد شده: ${esc(s.mark.by || "یکی از اعضا")} · ${ago(s.mark.at, now)}</span>` : "",
      s.watch ? watchBadge(s) : "",
      ours.length ? `<span class="badge ok" title="نام‌های لاتین این سوژه در تیتر یکی از سایت‌های تیم هست">در سایت شما</span>`
        : covers.length ? `<span class="badge ok" title="نام‌های لاتین این سوژه در تیتر یک رسانه فارسی هست">در رسانه فارسی دیده شد</span>` : "",
      s.recent >= 2 ? `<span class="badge new" title="منابعی که در ${fa(risingHours)} ساعت اخیر این سوژه را زده‌اند">${fa(s.recent)} منبع تازه</span>` : "",
    ],
    meta: first ? `<span>اولین: <bdi>${esc(first.source)}</bdi> · ${ago(s.firstAt, now)}</span> ${translate(first.url)}` : "",
    main: takeButton(s),
    menu: [
      s.key ? `<button class="btn ghost small" type="button" data-gangles="${esc(s.key)}" title="آنچه مخاطب ایرانی همراه نام‌های این سوژه جستجو می‌کند">مردم چه می‌پرسند؟</button>` : "",
      promptButton(s, "foreign"),
      `<button class="btn ghost small" type="button" data-mark="${dismissed ? "none" : "dismissed"}" data-story="${esc(s.id)}" title="${dismissed ? "سوژه دوباره برای همه تیم نمایش داده می‌شود" : "سوژه برای همه اعضای تیم پنهان می‌شود"}">${dismissed ? "برگرداندن برای تیم" : "رد برای تیم"}</button>`,
    ],
    details: `<div class="sub">تیترها (${fa(items.length)})</div><ul dir="ltr" lang="en">${headlines}</ul>
      ${ours.length ? `<div class="sub">در سایت شما (${fa(ours.length)})</div><ul lang="fa">${persian(ours)}</ul>` : ""}
      ${covers.length ? `<div class="sub">تیترهای فارسی پیداشده (${fa(covers.length)})</div><ul lang="fa">${persian(covers)}</ul>` : ""}`,
  });
}

// «مردم چه می‌پرسند؟» of a foreign story: Google's suggestions in Iran for its names (s.key, «nvidia jensen huang»), then for
// fewer of them until Google knows the phrase. On the click only, like the Persian stories' «مردم چه می‌پرسند؟».
main.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-gangles]");
  if (!b) return;
  // in the click's user gesture, before anything is awaited; true at once when already granted
  const allowed = chrome.permissions.request({ origins: [SUGGEST_ORIGIN] }).catch(() => false);
  const out = b.closest(".card").querySelector(".angles");
  b.disabled = true;
  if (!(await allowed)) {
    b.disabled = false;
    out.innerHTML = permDenied("muted");
    return;
  }
  const words = b.dataset.gangles.split(/\s+/).filter(Boolean);
  let q = "", angles = [];
  for (q of new Set([words.length, 2, 1].map((n) => words.slice(0, n).join(" ")))) {
    angles = await suggestions(q);
    if (angles.length) break;
  }
  newsUsed("angles", globalCategory);
  out.innerHTML = angles.length ? angleChips(angles, q) : `<div class="muted">گوگل برای نام‌های این سوژه جستجوی مرتبطی پیشنهاد نمی‌دهد.</div>`;
  b.hidden = true;
  addAngles(b.closest(".card"), angles);
});

// «بیشترین منبع» is the server's order (a core outlet weighs double). «رو به رشد»: the stories most sources picked up
// in the last hours. «همه»: also the stories one source alone told (min 1), for the fields whose sites seldom tell the
// same story (science, health).
const GLOBAL_SORTS = {
  top: { name: "بیشترین منبع", by: () => 0 },
  rising: { name: "رو به رشد", by: (a, b) => b.recent - a.recent },
  newest: { name: "تازه‌ترین", by: (a, b) => Date.parse(b.firstAt) - Date.parse(a.firstAt) },
  all: { name: "همه، حتی تک‌منبعی", by: () => 0, min: 1 },
};
// until the panel closes: a look at what the team set aside, not a setting
let globalShowDismissed = false;

async function showGlobal(id) {
  if (!state?.foreignNews) {
    main.innerHTML = `<div class="center">
      <p><strong>رسانه‌های خارجی</strong></p>
      <p>سوژه‌هایی که رسانه‌های خارجی همین حالا کار می‌کنند، پیش از آن‌که به رسانه‌های فارسی برسند؛ هرکدام با لینک خبر و ترجمه فارسی آن.</p>
      <p class="muted">این بخش در اشتراک فعلی جت‌سئو نیوز شما نیست. ${state?.access?.role === "owner" ? `<a href="${safeUrl(state?.panelUrl)}" target="_blank" rel="noopener">دیدن پله‌های اشتراک</a>` : "از صاحب اشتراک بخواهید آن را ارتقا دهد."}</p>
    </div>`;
    return;
  }
  const prefs = await newsPrefs();
  const categories = state.foreignCategories ?? [];
  const category = categories.includes(prefs.globalCategory) ? prefs.globalCategory : "";
  const sort = GLOBAL_SORTS[prefs.globalSort] ?? GLOBAL_SORTS.top;
  const select = (idName, options, current) => `<select id="${idName}">${options.map(([value, name]) => `<option value="${esc(value)}" ${String(value) === String(current) ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>`;
  main.innerHTML = `<div class="global">` + controlsHtml(
    `<label>خبرهای ${select("glhours", [6, 24, 72].map((h) => [h, `${fa(h)} ساعت اخیر`]), prefs.globalHours)}</label>
     <label>ترتیب ${select("glsort", Object.entries(GLOBAL_SORTS).map(([key, x]) => [key, x.name]), prefs.globalSort)}</label>`,
    `${categories.length > 1 ? `<label>حوزه ${select("glcat", [["", "همه"], ...categories.map((c) => [c, CATEGORY_FA[c] ?? c])], category)}</label>` : ""}
     <label><input id="glseen" type="checkbox" ${prefs.globalHideSeen ? "checked" : ""} /> بدون آنچه در رسانه فارسی دیده شده</label>
     <label><input id="gldismissed" type="checkbox" ${globalShowDismissed ? "checked" : ""} /> نمایش ردشده‌های تیم</label>`,
    (category ? 1 : 0) + (prefs.globalHideSeen ? 1 : 0) + (globalShowDismissed ? 1 : 0)) +
    `<div id="list">${loading()}</div></div>`;
  wireControls();
  document.getElementById("glhours").onchange = async (e) => { await saveNewsPrefs({ globalHours: +e.target.value }); show("global"); };
  document.getElementById("glsort").onchange = async (e) => { await saveNewsPrefs({ globalSort: e.target.value }); show("global"); };
  document.getElementById("gldismissed").onchange = (e) => { globalShowDismissed = e.target.checked; show("global"); };
  document.getElementById("glseen").onchange = async (e) => { await saveNewsPrefs({ globalHideSeen: e.target.checked }); show("global"); };
  const cat = document.getElementById("glcat");
  if (cat) cat.onchange = async (e) => { await saveNewsPrefs({ globalCategory: e.target.value }); show("global"); };
  const list = document.getElementById("list");
  const res = await newsList(`foreign?hours=${prefs.globalHours}${category ? `&category=${encodeURIComponent(category)}` : ""}${sort.min ? `&minSources=${sort.min}` : ""}`);
  if (id !== loadId) return;
  if (res.status === 403) return start();
  if (res.status !== 200) { list.innerHTML = loadFailed(res); return; }
  globalCategory = category;
  countOnce("global-open", category);
  const all = newsGlobal(res.data.stories, prefs, globalShowDismissed);
  // the server's order is «بیشترین منبع»; a sort that leaves two stories equal keeps it between them
  const stories = (prefs.globalHideSeen ? all.filter((s) => !s.covers?.length && !s.ours?.length) : all).sort(sort.by);
  setExport("رسانه‌های خارجی", ["تیتر", "تعداد منبع", "اولین منبع", "اولین انتشار", "در رسانه فارسی", "وضعیت تیم", "لینک", "ترجمه", "منابع"], stories.map((s) => [
    s.title, s.sources ?? 0, s.items?.[0]?.source ?? "", csvTime(s.firstAt), s.ours?.length ? "در سایت شما" : s.covers?.length ? "دیده شد" : "",
    s.mark?.status === "taken" ? `می‌نویسد: ${s.mark.by || "یکی از اعضا"}` : s.mark?.status === "dismissed" ? "رد شده" : "",
    s.items?.[0]?.url ?? "", s.items?.[0] ? translateUrl(s.items[0].url) : "", (s.items ?? []).map((i) => i.source).join(", ")]));
  list.innerHTML = staleNote(res.data) +
    `<details class="about muted"><summary>سوژه‌هایی که دست‌کم ${fa(res.data.minSources)} رسانه خارجی گفته‌اند. <u>بیشتر</u></summary>«در رسانه فارسی دیده شد» یعنی نام‌های لاتین سوژه (شرکت، محصول) در تیتر یک رسانه فارسی هست؛ سوژه بدون این برچسب هم ممکن است به فارسی کار شده باشد، پس پیش از نوشتن بررسی کنید.</details>` +
    (stories.length ? stories.map((s) => globalCard(s, res.data.now, res.data.risingHours)).join("")
      : `<div class="${emptyClass(newsFocused(prefs) || res.data.stories?.length)}">${all.length ? "همه سوژه‌های این چند ساعت در رسانه‌های فارسی دیده شده‌اند." : emptyText(prefs, "در این چند ساعت سوژه‌ای با این تعداد منبع نیست.")}</div>`);
}

// «۲ ساعت و ۵ دقیقه»
function duration(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h ? `${fa(h)} ساعت${m ? ` و ${fa(m)} دقیقه` : ""}` : `${fa(m)} دقیقه`;
}

function lagBadge(item) {
  if (item.lagMinutes == null) return `<span class="badge">رقیبی کار نکرده</span>`;
  if (item.lagMinutes <= 0) return `<span class="badge ok">اول شما منتشر کردید</span>`;
  return `<span class="badge ${item.lagMinutes >= 60 ? "late" : "watch"}">${duration(item.lagMinutes)} بعد از ${esc(item.firstCompetitor)}</span>`;
}

// «مطالب ما»: the site's own articles of the window, how far behind its competitors each was, and the news SEO check
// (CoreApi api/News/check: only URLs on the team's own sites).
async function showMine(id) {
  const check = pendingCheck;
  pendingCheck = null;
  const sites = state?.sites ?? [];
  if (!sites.length) {
    main.innerHTML = gapGuide(null, true);
    return;
  }
  const site = sites.find((s) => s.id === gapSite) ?? sites[0];
  main.innerHTML = `<div class="controls">
      ${sites.length > 1 ? `<select id="msite" aria-label="سایت">${sites.map((s) => `<option value="${s.id}" ${s.id === site.id ? "selected" : ""}>${esc(s.domain)}</option>`).join("")}</select>` : `<strong dir="ltr">${esc(site.domain)}</strong>`}
    </div>
    <form id="checkform" class="controls">
      <input id="checkurl" type="url" dir="ltr" placeholder="آدرس یک خبر سایت شما" style="flex:1;min-width:0" aria-label="آدرس خبر" required />
      <button class="btn ghost" type="submit">بررسی سئو</button>
    </form>
    <div id="checkout"></div>
    <div id="list">${loading()}</div>`;
  const msite = document.getElementById("msite");
  if (msite) msite.onchange = (e) => { gapSite = +e.target.value; show("mine"); };
  document.getElementById("checkform").onsubmit = (e) => {
    e.preventDefault();
    runCheck(document.getElementById("checkurl").value.trim(), document.getElementById("checkout"));
  };
  if (check) {
    document.getElementById("checkurl").value = check;
    runCheck(check, document.getElementById("checkout"));
  }
  const list = document.getElementById("list");
  if (!site.hasFeed) { list.innerHTML = gapGuide(site, true); return; }
  const res = await newsList(`mine?siteId=${site.id}&hours=24`);
  if (id !== loadId) return;
  if (res.status === 403) return start();
  if (res.status !== 200) { list.innerHTML = loadFailed(res); return; }
  const items = res.data.items ?? [];
  const covered = items.filter((i) => i.lagMinutes != null);
  const late = covered.filter((i) => i.lagMinutes > 0);
  const summary = covered.length
    ? `در ${fa(covered.length)} خبر که رقبا هم کار کردند، ${fa(covered.length - late.length)} بار اول شما بودید` +
      (late.length ? `؛ بقیه به‌طور میانه ${duration(late.map((i) => i.lagMinutes).sort((a, b) => a - b)[Math.floor(late.length / 2)])} دیرتر.` : ".")
    : "";
  setExport(`مطالب ما ${site.domain}`, ["تیتر", "زمان انتشار", "دقیقه بعد از اولین رقیب", "اولین رقیب", "تعداد رقبایی که زده‌اند", "لینک"],
    items.map((i) => [i.title, csvTime(i.at), i.lagMinutes ?? "", i.firstCompetitor ?? "", i.competitors ?? 0, i.url]));
  list.innerHTML = staleNote(res.data) + `<p class="muted">خبرهای ۲۴ ساعت اخیر ${esc(res.data.site)}. ${summary}</p>` + (items.length ? items.map((i, n) => `<article class="card">
      <h3><a href="${safeUrl(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a></h3>
      <div class="meta">${lagBadge(i)} <span>${ago(i.at, res.data.now)}</span>
        ${i.lagMinutes != null ? `<button class="btn ghost small" type="button" data-compare="${n}">مقایسه تیتر</button>` : ""}
        <button class="btn ghost small" type="button" data-check="${n}">بررسی سئو</button></div>
      <div data-cmp="${n}"></div>
      <div data-out="${n}"></div>
    </article>`).join("") : `<div class="empty jetti-sleep">در ۲۴ ساعت اخیر خبری از این سایت خوانده نشده است.</div>`);
  list.onclick = (e) => {
    const b = e.target.closest("button[data-check]");
    if (b) runCheck(items[+b.dataset.check].url, list.querySelector(`[data-out="${b.dataset.check}"]`));
    const c = e.target.closest("button[data-compare]");
    if (c) compareTitles(items[+c.dataset.compare], site.domain, res.data.now, list.querySelector(`[data-cmp="${c.dataset.compare}"]`));
  };
}

// «مقایسه تیتر»: the headlines other sites gave the same story, from «سوژه‌های داغ» (api/News/topics with minSources=1)
// over the smallest window back to the story's first headline. ponytail: topics returns the 60 stories with the most
// sites, 12 headlines each; a story outside them is not found (an api/News endpoint by URL would find any).
async function compareTitles(item, domain, now, out) {
  out.innerHTML = `<div class="muted">در حال یافتن تیترهای دیگر…</div>`;
  const from = Math.min(Date.parse(item.at), Date.parse(item.at) - item.lagMinutes * 60000);
  const hours = Math.min(24, Math.max(1, Math.ceil((Date.parse(now) - from) / 3600000 + 0.05)));
  const res = await newsList(`topics?hours=${hours}&minSources=1`);
  if (res.status !== 200) { out.innerHTML = `<div class="muted">تیترها بارگذاری نشد.</div>`; return; }
  const ours = (i) => i.url === item.url || newsHost(i.domain) === newsHost(domain);
  const story = (res.data.stories ?? []).find((s) => s.items?.some((i) => i.url === item.url || (ours(i) && newsFold(i.title) === newsFold(item.title))));
  const others = (story?.items ?? []).filter((i) => !i.telegram && !ours(i));
  if (!others.length) { out.innerHTML = `<div class="muted">تیتر سایت‌های دیگر برای این خبر پیدا نشد؛ شاید جزو ۶۰ سوژه پرمنبع این چند ساعت نیست.</div>`; return; }
  const len = (t) => `${fa([...String(t)].length)} حرف`;
  const when = (at) => {
    const m = Math.round((Date.parse(at) - Date.parse(item.at)) / 60000);
    return m === 0 ? "هم‌زمان با ما" : `${duration(Math.abs(m))} ${m < 0 ? "قبل" : "بعد"} از ما`;
  };
  const missing = headlineGap(item.title, others.map((i) => i.title));
  out.innerHTML = `<div class="checks"><div class="muted">تیتر همین خبر در ${fa(others.length)} سایت دیگر:</div>
    <ul class="list"><li class="ours"><b>${esc(item.title)}</b> <span class="muted">ما · ${len(item.title)}</span></li>${others.map((i) =>
      `<li><a href="${safeUrl(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a> <span class="muted">${esc(i.source)} · ${len(i.title)} · ${when(i.at)}</span></li>`).join("")}</ul>
    ${missing.length ? `<div class="sub">در تیتر بیشتر سایت‌ها هست و در تیتر ما نه</div><div class="chips">${missing.map(([w, c]) =>
      `<span class="chip">${esc(w)} <span class="muted">${fa(c)}</span></span>`).join("")}</div>` : ""}</div>`;
}

async function runCheck(url, out) {
  out.innerHTML = `<div class="muted">در حال بررسی…</div>`;
  const res = await newsApi(`check?url=${encodeURIComponent(url)}`);
  const reasons = { "not-your-site": "فقط خبرهای سایت‌های تیم شما بررسی می‌شوند.", "bad-url": "آدرس معتبر نیست.", "too-many": "در این ساعت بیش از حد بررسی شده است؛ کمی بعد." };
  if (res.status !== 200) { out.innerHTML = `<div class="muted">${esc(reasons[res.data?.reason] ?? "بررسی انجام نشد.")}</div>`; return; }
  const r = res.data;
  if (r.error) { out.innerHTML = `<div class="muted">${esc(r.error)}</div>`; return; }
  const icon = { ok: "✓", warn: "!", bad: "✕" };
  out.innerHTML = `<div class="checks"><div class="muted">${fa(r.ok)} از ${fa(r.total)} مورد درست است.</div>` +
    r.checks.map((c) => `<div class="check ${esc(c.level)}"><b>${icon[c.level] ?? ""} ${esc(c.title)}</b> <span>${esc(c.message)}</span></div>`).join("") + `</div>`;
}

// The free tabs: Google Trends, Persian Wikipedia and the occasions, from CoreApi (api/News/google, wiki, days), which
// reads them through ai.jetseo.ir: Google Trends, Wikipedia and Wikimedia are filtered in Iran. 502 = not readable now.
// out: where the loading and error text go, so the mode buttons above it stay usable when a list fails
async function freeApi(id, path, what, out = main) {
  out.innerHTML = loading();
  const res = await newsList(path);
  if (id !== loadId) return null;
  if (res.status === 401) { signedOut(); return null; }
  if (res.status !== 200) { out.innerHTML = loadFailed(res, what); return null; }
  return res.data;
}

// The modes of a tab as always-visible buttons above #list; extra: more controls beside them.
function modeBar(modes, current, pick, extra = "") {
  main.innerHTML = `<div class="controls"><div class="seg" role="group" aria-label="نوع فهرست">${Object.entries(modes).map(([v, t]) =>
    `<button type="button" data-mode="${v}" class="${v === current ? "on" : ""}" aria-pressed="${v === current}">${t}</button>`).join("")}</div>${extra}</div>
    <div id="list">${loading()}</div>`;
  main.querySelector(".seg").onclick = (e) => {
    const b = e.target.closest("button[data-mode]");
    if (b && b.dataset.mode !== current) pick(b.dataset.mode);
  };
}

// The suggestions as links, each without base, the phrase they were asked for: «گنو پتریاشویلی خداحافظی» → «خداحافظی»
// volumes: monthly searches by phrase (api/News/keywords, with the module); the most searched is offered for the headline
function angleChips(angles, base, heading = "مردم این‌ها را هم جستجو می‌کنند", volumes = null) {
  const short = (s) => s.replace(base, "").trim() || s;
  const best = volumes?.size ? [...volumes].sort((x, y) => y[1] - x[1])[0] : null;
  return `${best ? `<div class="sub">پرجستجوترین برای تیتر: <b>${esc(best[0])}</b> (${fa(best[1])} جستجو در ماه)</div>` : ""}<div class="sub">${heading}</div><div class="chips">${angles.map((s) =>
    `<a class="chip" href="https://www.google.com/search?q=${encodeURIComponent(s)}&hl=fa" target="_blank" rel="noopener" title="${esc(s)}">${esc(short(s))}${
      volumes?.get(s) ? ` <small class="muted">${fa(volumes.get(s))}</small>` : ""}</a>`).join("")}</div>`;
}

// Google's autocomplete for a phrase: what readers search along with it, i.e. the angles worth writing.
// Google Search is not filtered in Iran, so it is read directly. The host permission is optional (a new required one
// would disable the extension on update until the user approves it): asked on the first «مردم چه می‌پرسند؟» click.
const SUGGEST_ORIGIN = "https://suggestqueries.google.com/*";
// Chrome's prompt was closed or refused: what it was for, in a member's words, and a button that asks again, so the
// subject need not be typed or the story looked for a second time. The button's click is the user gesture Chrome's
// prompt needs: it submits the search or clicks the card's «مردم چه می‌پرسند؟» at once, with nothing awaited before.
const permDenied = (className) => `<div class="${className}">برای این کار، کروم یک بار اجازه خواندن پیشنهادهای جستجوی گوگل را می‌خواهد. در پنجره‌ای که باز می‌شود «Allow» را بزنید.
  <button class="btn small" type="button" data-allow>اجازه می‌دهم</button></div>`;
main.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-allow]");
  if (!b) return;
  const again = b.closest(".card")?.querySelector("button[data-angles], button[data-gangles]");
  if (again) again.click(); else document.getElementById("kwform")?.requestSubmit();
});
async function suggestions(q) {
  try {
    const r = await fetch(`https://suggestqueries.google.com/complete/search?client=chrome&hl=fa&gl=ir&ie=UTF-8&oe=UTF-8&q=${encodeURIComponent(q)}`, { credentials: "omit" });
    const [, list] = await r.json();
    return (list ?? []).filter((s) => s !== q).slice(0, 8);
  } catch (error) {
    return [];
  }
}

async function showTrends(id) {
  const data = await freeApi(id, "google", "ترندهای گوگل");
  if (!data) return;
  const items = data.trends ?? [];
  // the brief for the team; «مردم چه می‌پرسند؟» adds the angles to it
  const brief = (t) => [`ترند گوگل: ${t.title}${t.traffic ? ` (${t.traffic} جستجو)` : ""}`,
    ...(t.news ?? []).slice(0, 3).map((x) => `خبر: ${x.title} ${x.url}`)].join("\n");
  setExport("ترند گوگل", ["ترند", "جستجو", "جستجو در گوگل", "خبرهای مرتبط"], items.map((t) =>
    [t.title, t.traffic ?? "", `https://www.google.com/search?q=${encodeURIComponent(t.title)}&hl=fa`, (t.news ?? []).map((x) => `${x.title} ${x.url}`).join(" | ")]));
  main.innerHTML = `<p class="muted">جستجوهای داغ امروز گوگل در ایران، با خبرهایی که گوگل به هرکدام وصل کرده. «مردم چه می‌پرسند؟» چیزهایی را می‌آورد که مخاطب همراه آن جستجو می‌کند؛ هرکدام می‌تواند تیتر یا میان‌تیتر یک مطلب باشد.</p>` +
    (items.length ? items.map((t) => `<article class="card">
      <h3><a href="https://www.google.com/search?q=${encodeURIComponent(t.title)}&hl=fa" target="_blank" rel="noopener">${esc(t.title)}</a></h3>
      <div class="meta">${t.traffic ? `<span class="badge">${esc(t.traffic)} جستجو</span>` : ""}
        <a href="${newsUrl(t.title)}" target="_blank" rel="noopener">خبرهای فارسی</a>
        <button class="btn ghost small" type="button" data-angles="${esc(t.title)}" title="آنچه مخاطب همراه این ترند جستجو می‌کند">مردم چه می‌پرسند؟</button>
        <button class="btn ghost small" type="button" data-copy="${esc(brief(t))}" title="نام ترند و خبرهایش کپی می‌شود تا برای همکارتان بفرستید">کپی برای همکار</button></div>
      ${t.news?.length ? `<div class="sub">خبرهای مرتبط</div><ul class="muted" style="margin:0;padding-inline-start:16px">${t.news.map((x) => `<li><a href="${safeUrl(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a></li>`).join("")}</ul>` : ""}
      <div class="angles"></div>
    </article>`).join("") : `<div class="empty jetti-sleep">ترندی نیست.</div>`);
}

// «کلمات پرجستجو» (with the module): what readers search about a subject, like the panel's «کلمات کلیدی پرجستجو» but
// for a newsroom: the questions and the informational searches first. The phrases are Google's autocomplete for the
// subject alone and with each question or informational word before or after it, read in this browser (as the panel's
// tool does: Google blocks a server that asks this often); their monthly searches are JetSEO's (api/News/keywords).
// the last search, kept while the app is open: coming back to the list does not ask Google again
let kwSeed = "", kwRows = null, kwMode = "focus", kwNote = "";

// Google's suggestions for the subject and its question and informational forms, four requests at a time (a burst of
// thirty earns Google's «unusual traffic» page). Only phrases that hold every word of the subject, at most 300.
// Google answers some subjects only when written as one word («زنبورعسل», nothing for «زنبور عسل»): a subject of
// several words that finds fewer than KW_FEW phrases is asked again joined, and both answers are shown.
const KW_FEW = 10;
async function keywordIdeas(seed, progress) {
  const ideas = await keywordIdeasOf(seed, progress);
  const joined = seed.replace(/ /g, "");
  if (ideas.length >= KW_FEW || joined === seed) return ideas;
  // without the joined subject itself: the caller reads «more than the seed» as «Google answered»
  return [...new Set([...ideas, ...(await keywordIdeasOf(joined, progress)).filter((s) => s !== joined)])].slice(0, 300);
}

async function keywordIdeasOf(seed, progress) {
  const queries = [seed, ...KW_ASK.flatMap((w) => [`${w} ${seed}`, `${seed} ${w}`]), ...KW_INFO_ASK.map((w) => `${w} ${seed}`)];
  const found = new Set([seed]);
  for (let i = 0; i < queries.length; i += 4) {
    for (const s of (await Promise.all(queries.slice(i, i + 4).map(suggestions))).flat()) found.add(s.trim());
    progress(Math.min(i + 4, queries.length), queries.length);
  }
  const words = newsFold(seed).split(" ");
  return [...found].filter((s) => { const folded = ` ${newsFold(s)} `; return words.every((w) => folded.includes(` ${w} `)); }).slice(0, 300);
}

async function showKeywords(id) {
  main.innerHTML = `<p class="muted">موضوع، نام یا رویدادی را بنویسید (مثل «یارانه» یا «لیگ برتر») تا ببینید مخاطب درباره آن چه می‌پرسد و هر عبارت در ماه چند بار در گوگل جستجو می‌شود. عبارت‌های پرسشی و اطلاعاتی همان‌هایی‌اند که یک خبر، گزارش یا «هرآنچه باید بدانید» جوابشان را می‌دهد.</p>
    <p class="hint" id="kwperm" hidden>فقط بار اول: کروم پنجره کوچکی باز می‌کند و اجازه می‌خواهد. دکمه «Allow» را بزنید. این اجازه فقط برای خواندن پیشنهادهای جستجوی گوگل است.</p>
    <form id="kwform" class="controls">
      <input id="kwq" type="search" placeholder="موضوع یا کلمه" aria-label="موضوع یا کلمه" value="${esc(kwSeed)}" maxlength="80" required style="flex:1;min-width:120px" />
      <button class="btn" type="submit">جستجو</button>
      <div class="seg" id="kwmode" role="group" aria-label="نوع عبارت">${Object.entries({ focus: "پرسشی و اطلاعاتی", all: "همه" }).map(([v, t]) =>
        `<button type="button" data-mode="${v}" class="${v === kwMode ? "on" : ""}" aria-pressed="${v === kwMode}">${t}</button>`).join("")}</div>
    </form>
    <div id="list"><div class="empty jetti-search"></div></div>`;
  const list = document.getElementById("list");
  // Chrome's permission prompt is in English and names a host the user never heard of: said beforehand, until granted
  chrome.permissions.contains({ origins: [SUGGEST_ORIGIN] }).then((granted) => {
    const note = document.getElementById("kwperm");
    if (note) note.hidden = granted;
  }).catch(() => {});
  const render = () => {
    const shown = kwRows.filter((r) => kwMode === "all" || r.type !== "other");
    setExport(`کلمات پرجستجو ${kwSeed}`, ["عبارت", "نوع", "جستجوی ماهانه"], shown.map((r) => [r.keyword, KW_TYPES[r.type], r.volume ?? ""]));
    list.innerHTML = kwNote + (shown.length ? `<p class="muted">${fa(shown.length)} عبارت از ${fa(kwRows.length)} عبارتی که گوگل برای «${esc(kwSeed)}» پیشنهاد می‌دهد، پرجستجوترین اول. «—» یعنی جت‌سئو هنوز حجم جستجوی آن عبارت را ندارد (عبارت تازه یا کم‌جستجو).</p>
      <section class="card"><table class="kw"><thead><tr><th>عبارت</th><th>نوع</th><th class="num">جستجوی ماهانه</th><th aria-label="خبرهای این عبارت"></th></tr></thead><tbody>${shown.map((r) => `<tr>
        <td><a href="https://www.google.com/search?q=${encodeURIComponent(r.keyword)}&hl=fa" target="_blank" rel="noopener" dir="auto">${esc(r.keyword)}</a></td>
        <td><span class="badge ${r.type === "question" ? "watch" : r.type === "info" ? "tg" : ""}">${KW_TYPES[r.type]}</span></td>
        <td class="num">${r.volume == null ? "—" : fa(r.volume)}</td>
        <td><a href="${newsUrl(r.keyword)}" target="_blank" rel="noopener">خبرها</a></td></tr>`).join("")}</tbody></table></section>`
      : `<div class="${emptyClass(kwRows.length, "think")}">${kwRows.length ? `برای «${esc(kwSeed)}» عبارت پرسشی یا اطلاعاتی پیدا نشد؛ «همه» را ببینید.` : `گوگل برای «${esc(kwSeed)}» عبارتی پیشنهاد نمی‌دهد. املای آن را بررسی کنید یا کلمه کوتاه‌تر و کلی‌تری بنویسید.`}</div>`);
  };
  document.getElementById("kwmode").onclick = (e) => {
    const b = e.target.closest("button[data-mode]");
    if (!b || b.dataset.mode === kwMode) return;
    kwMode = b.dataset.mode;
    for (const x of e.currentTarget.children) { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); }
    if (kwRows) render();
  };
  document.getElementById("kwform").onsubmit = async (e) => {
    e.preventDefault();
    const seed = document.getElementById("kwq").value.replace(/\s+/g, " ").trim();
    // at least a letter or digit: punctuation alone folds to nothing, which every phrase «holds»
    if (newsFold(seed).length < 2) return;
    // in the submit's user gesture, before anything is awaited; true at once when already granted
    const allowed = chrome.permissions.request({ origins: [SUGGEST_ORIGIN] }).catch(() => false);
    const button = e.target.querySelector("button[type=submit]");
    button.disabled = true;
    setExport(null);
    if (!(await allowed)) {
      button.disabled = false;
      list.innerHTML = permDenied("empty");
      return;
    }
    document.getElementById("kwperm").hidden = true;
    list.innerHTML = `<div class="empty jetti-fly" id="kwwait">در حال خواندن پیشنهادهای گوگل…</div>`;
    const ideas = await keywordIdeas(seed, (done, all) => {
      const wait = document.getElementById("kwwait");
      if (wait && id === loadId) wait.textContent = `در حال خواندن پیشنهادهای گوگل… ${fa(done)} از ${fa(all)}`;
    });
    // the seed alone is always there: more than it means Google answered
    const res = ideas.length > 1 ? await newsApi("keywords", "POST", ideas) : { status: 200, data: { keywords: [] } };
    if (res.status === 401) return signedOut();
    // a search left behind (another list is open now) must not load the app again over it
    if (res.status === 403) {
      if (id === loadId) start();
      return;
    }
    const known = new Map((res.data?.keywords ?? []).map((k) => [k.keyword, k]));
    kwSeed = seed;
    // an older server has no api/News/keywords: the phrases still show, without their searches
    kwNote = res.status === 200 ? "" : `<div class="stale">حجم جستجوی عبارت‌ها از سرور جت‌سئو خوانده نشد؛ فهرست بدون آن نمایش داده می‌شود. کمی بعد دوباره جستجو کنید.</div>`;
    kwRows = (ideas.length > 1 ? ideas : []).map((keyword) => ({ keyword, volume: known.get(keyword)?.volume ?? null, type: keywordType(keyword, known.get(keyword)?.informational) }))
      // the most searched first; a phrase without a known volume after those with one, questions before the rest
      .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1) || (a.type === "question" ? 0 : 1) - (b.type === "question" ? 0 : 1));
    // the view was drawn again while Google answered (⟳, or away and back): it draws once more, with these rows
    if (id !== loadId) { if (tab === "keywords") show("keywords"); return; }
    button.disabled = false;
    render();
  };
  if (kwRows) render();
}

// «رو به رشد»: read at least twice as much as the day before and the week before; «ویرایش داغ»: articles several people
// edited in the last 3 hours, where a death or an event shows before it shows in the reads.
let wikiMode = "rising";
const wikiLink = (title) => `https://fa.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
// Google News has no Iran edition (hl=fa&gl=IR falls back to US English), so the news tab of Google Search, last week
const newsUrl = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}&tbm=nws&hl=fa&gl=ir&tbs=qdr:w`;
const newsLink = (q) => `<a href="${newsUrl(q)}" target="_blank" rel="noopener">چرا؟ خبرها</a>`;
// «مردم چه می‌پرسند؟» of an article: its title without the disambiguation («سرزمین مادری (مجموعه تلویزیونی)»), which
// nobody types into Google. Only a trailing one: brackets inside a name are part of it. The card needs an empty .angles
// for the answers.
const wikiAngles = (title) => `<button class="btn ghost small" type="button" data-angles="${esc(wikiName(title))}" title="آنچه مخاطب همراه این مقاله جستجو می‌کند">مردم چه می‌پرسند؟</button>`;

// A ranked article's head: its place, its name, and the disambiguation («(مجموعه تلویزیونی)») in grey after it.
const wikiHead = (place, href, title, ltr) => {
  const [, name, kind] = title.match(/^(.*?)(\s+\([^()]*\))?$/);
  return `<h3 class="wiki-h"${ltr ? ' dir="ltr" lang="en"' : ""}><span class="rank">${fa(place)}</span>
    <a href="${href}" target="_blank" rel="noopener">${esc(name)}${kind ? `<span class="muted">${esc(kind)}</span>` : ""}</a></h3>`;
};
// A Persian article's card with its picture and first sentence when the server sent them (api/News/wiki, from Wikipedia).
// boxed (the list has a picture or a first sentence somewhere: the server sends them): every card has the picture's box,
// an article without one an empty grey box, so the rows line up. An older server sends neither, and no card has a box.
// The picture is on a Wikimedia host (thumb. or upload.wikimedia.org), filtered in Iran: one that does not load leaves
// its empty box (main's "error" listener). Lazy and with no referrer, like a video's.
const wikiBoxed = (items) => items.some((a) => a.thumb || a.summary);
const wikiCard = (a, href, head, body, boxed) => `<article class="card${boxed ? " with-poster" : ""}">
    ${boxed ? `<a class="poster wiki${a.thumb ? "" : " empty"}" href="${href}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${a.thumb ? `<img src="${safeUrl(a.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" width="64" height="64" />` : ""}</a>` : ""}
    <div>${head}${a.summary ? `<p class="wiki-sum">${esc(a.summary)}</p>` : ""}${body}</div></article>`;
// error does not bubble, hence the capture
main.addEventListener("error", (e) => {
  if (!e.target.matches?.(".poster.wiki img")) return;
  e.target.parentElement.classList.add("empty");
  e.target.remove();
}, true);
// the article's reads against the list's most read, as a thin bar under the card
const wikiBar = (views, max) => `<span class="bar wiki-bar"><i style="width:${Math.max(2, Math.round((100 * views) / max))}%"></i></span>`;

async function showWiki(id) {
  const modes = { rising: "رو به رشد", top: "پربازدیدترین", edits: "ویرایش داغ", missing: "انگلیسی، بدون فارسی" };
  const mode = wikiMode;
  modeBar(modes, mode, (v) => { wikiMode = v; show("wiki"); });
  const list = document.getElementById("list");
  // Google's trends beside the Persian lists: an article people also search for gets «ترند گوگل» (lib.js wikiTrend)
  const google = mode === "rising" || mode === "top" ? newsList("google").then((res) => (res.status === 200 ? res.data.trends : null), () => null) : null;
  const asked = freeApi(id, `wiki?mode=${mode}`, "آمار ویکی‌پدیا", list);
  // the other modes with it, so that they open at once: in the WordPress plugin each would make a connection of its own,
  // which takes longer than these small lists
  Object.keys(modes).forEach((m) => newsList(`wiki?mode=${m}`));
  const data = await asked;
  if (!data) return;
  const trends = await google;
  if (id !== loadId) return;
  if (mode === "missing") {
    countOnce("wiki-missing");
    // English Wikipedia's most-read articles with no Persian one: what the world reads about and Persian has not caught up with
    const items = data.items ?? [];
    const date = new Date(data.day).toLocaleDateString("fa-IR", { timeZone: "UTC" });
    const enLink = (article) => `https://en.wikipedia.org/wiki/${encodeURIComponent(article)}`;
    setExport("ویکی‌پدیا انگلیسی بدون فارسی", ["مقاله", "بازدید", "لینک"], items.map((a) => [a.article.replace(/_/g, " "), a.views, enLink(a.article)]));
    list.innerHTML = `<p class="muted">پربازدیدترین مقاله‌های ویکی‌پدیای انگلیسی در ${esc(date)} که مقاله فارسی ندارند: فیلم، آدم یا رویدادی که دنیا درباره‌اش می‌خواند و هنوز به فارسی نیامده است.</p>` +
      (items.length ? items.map((a, n) => `<article class="card">
      ${wikiHead(n + 1, enLink(a.article), a.article.replace(/_/g, " "), true)}
      <div class="meta"><span class="badge">${fa(a.views)} بازدید</span>
        <a href="${esc(translateUrl(enLink(a.article)))}" target="_blank" rel="noopener">ترجمه مقاله</a>
        ${newsLink(a.article.replace(/_/g, " "))}</div>
      ${wikiBar(a.views, items[0].views)}
    </article>`).join("") : `<div class="empty jetti-happy">همه مقاله‌های پربازدید انگلیسی این روز، مقاله فارسی دارند.</div>`);
  } else if (mode === "edits") {
    const edits = data.edits ?? [];
    const boxed = wikiBoxed(edits);
    setExport("ویکی‌پدیا ویرایش داغ", ["مقاله", "ویرایشگر", "ویرایش", "لینک"], edits.map((p) => [p.title, p.editors, p.edits, wikiLink(p.title)]));
    list.innerHTML = `<p class="muted">مقاله‌هایی از ویکی‌پدیای فارسی که در ۳ ساعت اخیر چند نفر ویرایششان کرده‌اند (بدون ربات‌ها).</p>` +
      (edits.length ? edits.map((p) => wikiCard(p, wikiLink(p.title), `
      <h3><a href="${wikiLink(p.title)}" target="_blank" rel="noopener">${esc(p.title)}</a></h3>`, `
      <div class="meta"><span class="badge ${p.editors >= 4 ? "late" : "watch"}">${fa(p.editors)} ویرایشگر</span><span>${fa(p.edits)} ویرایش</span>
        <a href="${wikiLink(p.title)}?action=history" target="_blank" rel="noopener">تاریخچه</a> ${newsLink(p.title)} ${wikiAngles(p.title)}</div>
      <div class="angles"></div>`, boxed)).join("") : `<div class="empty jetti-sleep">در ۳ ساعت اخیر مقاله‌ای ویرایش همزمان نداشته است.</div>`);
  } else {
    const items = data.items ?? [];
    const date = new Date(data.day).toLocaleDateString("fa-IR", { timeZone: "UTC" });
    setExport(mode === "top" ? "ویکی‌پدیا پربازدیدترین" : "ویکی‌پدیا رو به رشد", ["مقاله", "بازدید", "بازدید روز قبل یا هفته قبل", "لینک"],
      items.map((a) => [a.article.replace(/_/g, " "), a.views, a.base ?? "", wikiLink(a.article)]));
    const max = Math.max(...items.map((a) => a.views), 1);
    const boxed = wikiBoxed(items);
    list.innerHTML = `<p class="muted">${mode === "top" ? "پربازدیدترین" : "مقاله‌هایی از ویکی‌پدیای فارسی که بازدیدشان دست‌کم دو برابر دیروز و هفته پیش شده،"} در ${esc(date)}.</p>` +
      (items.length ? items.map((a, n) => {
        const title = a.article.replace(/_/g, " ");
        const jump = a.base ? a.views / a.base : 0;
        const trend = wikiTrend(a.article, trends);
        // ten times the usual reads or more: something happened today, red like «دیر شده»
        return wikiCard(a, wikiLink(a.article), `
      ${wikiHead(n + 1, wikiLink(a.article), title)}`, `
      <div class="meta"><span class="badge">${fa(a.views)} بازدید</span>
        ${jump >= 2 ? `<span class="badge ${jump >= 10 ? "late" : "watch"}" title="در برابر ${fa(a.base)} بازدید روز قبل یا هفته قبل">${fa(Math.round(jump))} برابر</span>` : ""}
        ${trend ? `<span class="badge trend" title="مردم همین حالا «${esc(trend.title)}» را در گوگل جستجو می‌کنند">ترند گوگل هم هست</span>` : ""}
        ${newsLink(title)} ${wikiAngles(title)}</div>
      ${wikiBar(a.views, max)}
      <div class="angles"></div>`, boxed);
      }).join("") : `<div class="empty jetti-sleep">مقاله‌ای با جهش بازدید نیست.</div>`);
  }
}

// «مناسبت‌ها»: events, births and deaths of the solar day with how many years ago, round anniversaries (every 5 years)
// first, and the occasions of the Gregorian day; from Wikipedia's day pages. «هفته آینده»: the round anniversaries and
// the occasions of the next seven days, for the pieces to prepare ahead.
let dayOffset = 1;
async function showDays(id) {
  modeBar({ 0: "امروز", 1: "فردا", 2: "پس‌فردا", week: "هفته آینده" }, String(dayOffset), (v) => { dayOffset = v === "week" ? v : +v; show("days"); });
  const list = document.getElementById("list");
  if (dayOffset === "week") return showWeek(id, list);
  const data = await freeApi(id, `days?offset=${dayOffset}`, "مناسبت‌های این روز", list);
  if (!data) return;
  const label = { "رویدادها": "رویداد", "زادروزها": "زادروز", "درگذشت‌ها": "درگذشت" };
  const row = (e) => `<li>${esc(e.what)} <span class="muted">· ${label[e.section] ?? ""} · ${e.ago % 5 ? `${fa(e.ago)} سال پیش` : `<b>${fa(e.ago)}امین سالگرد</b>`}</span></li>`;
  const entries = data.entries ?? [];
  const card = (title, body) => body ? `<section class="card"><h3>${title}</h3><ul style="margin:0;padding-inline-start:16px">${body}</ul></section>` : "";
  setExport(`مناسبت‌ها ${data.solar ?? ""}`, ["مناسبت", "نوع", "چند سال پیش"], [
    ...(data.occasions ?? []).map((o) => [o, "مناسبت جهانی", ""]),
    ...[...entries].sort((a, b) => (a.ago % 5 ? 1 : 0) - (b.ago % 5 ? 1 : 0)).map((e) => [e.what, label[e.section] ?? "", e.ago])]);
  list.innerHTML = `<p class="muted">${esc(data.solar)} (${esc(data.gregorian)}) از ویکی‌پدیای فارسی:
      <a href="${wikiLink(data.solar)}" target="_blank" rel="noopener">${esc(data.solar)}</a> و <a href="${wikiLink(data.gregorian)}" target="_blank" rel="noopener">${esc(data.gregorian)}</a></p>` +
    card("سالگردهای رُند", entries.filter((e) => e.ago % 5 === 0).map(row).join("")) +
    card("مناسبت‌های جهانی", (data.occasions ?? []).map((o) => `<li>${esc(o)}</li>`).join("")) +
    ["رویدادها", "زادروزها", "درگذشت‌ها"].map((s) => card(s, entries.filter((e) => e.section === s && e.ago % 5).map(row).join(""))).join("");
}

// The next seven days one after the other (Wikipedia's API refuses bursts, and the server asks it per day). A server
// before hotfix 2026-12-08d serves offsets 0..2 only and sends its last day again for the rest: the list stops at the
// first repeat.
async function showWeek(id, list) {
  const days = [];
  for (let n = 1; n <= 7; n++) {
    const data = await freeApi(id, `days?offset=${n}`, "مناسبت‌های هفته آینده", n === 1 ? list : document.createElement("div"));
    if (!data) { if (n === 1) return; break; }
    if (days.some((d) => d.solar === data.solar)) break;
    days.push(data);
  }
  if (id !== loadId) return;
  const rows = days.map((d) => [d, (d.entries ?? []).filter((e) => e.ago % 5 === 0), d.occasions ?? []]);
  setExport("مناسبت‌های هفته آینده", ["روز", "مناسبت", "نوع"], rows.flatMap(([d, round, occ]) => [
    ...occ.map((o) => [d.solar, o, "مناسبت جهانی"]), ...round.map((e) => [d.solar, e.what, `${e.ago}امین سالگرد`])]));
  list.innerHTML = `<p class="muted">سالگردهای رُند و مناسبت‌های جهانی هفت روز آینده، تا مطلبشان را از قبل آماده کنید.</p>` +
    rows.map(([d, round, occ], n) => `<section class="card"><h3 class="head"><span>${n === 0 ? "فردا، " : ""}${esc(d.solar)} <span class="muted">(${esc(d.gregorian)})</span></span></h3>${
      round.length || occ.length ? `<ul style="margin:0;padding-inline-start:16px">${occ.map((o) => `<li>${esc(o)} <span class="badge ok">مناسبت</span></li>`).join("")}${
        round.map((e) => `<li>${esc(e.what)} <span class="muted">· <b>${fa(e.ago)}امین سالگرد</b></span></li>`).join("")}</ul>`
      : `<p class="muted" style="margin:0">مناسبت یا سالگرد رُندی ندارد.</p>`}</section>`).join("")
    + (days.length < 7 ? `<p class="muted">سرور فعلاً ${fa(days.length)} روز آینده را می‌دهد.</p>` : "");
}

// «تلگرام» (with the module): the stories only Telegram channels have told so far (api/News/telegram?mode=only). The
// channels are read on the server, through ai.jetseo.ir. The posts spreading fastest («ترند تلگرام» until 0.10) are in
// «شبکه‌های اجتماعی» under «ترندها», with the stories every channel tells, with media and without.
async function showTelegram(id) {
  const prefs = await newsPrefs();
  main.innerHTML = `<div class="controls">${hoursHtml(prefs)}</div><div id="list">${loading()}</div>`;
  wireHours("telegram");
  const res = await newsList(`telegram?mode=only&hours=${prefs.hours}`);
  if (id !== loadId) return;
  const list = document.getElementById("list");
  if (res.status === 403) return start();
  if (res.status !== 200) { list.innerHTML = loadFailed(res); return; }
  const stories = newsPersonal(res.data.stories, prefs, true);
  const hiddenAll = !stories.length && res.data.stories?.length > 0;
  setExport("فقط در تلگرام", STORY_HEADER, stories.map((s) => storyRow(s)));
  // the owner asks for the channels of the team's field in the panel («سایت و رقبا»); JetSEO adds them after a look
  const own = state?.access?.role === "owner" ? ` <a href="${safeUrl((state?.panelUrl ?? "") + "?tab=sites")}" target="_blank" rel="noopener">پیشنهاد کانال تلگرام حوزه خودتان در پنل</a>` : "";
  list.innerHTML = staleNote(res.data) + `<p class="muted">سوژه‌هایی که دست‌کم ${fa(res.data.minChannels)} کانال تلگرام گفته‌اند و هنوز هیچ سایتی نه. پست‌های رو به رشد کانال‌ها حالا در «ترندها ← شبکه‌های اجتماعی» است.${own}</p>` +
    (stories.length ? stories.map((s) => storyCard(s, res.data.now)).join("") : `<div class="${emptyClass(newsFocused(prefs) || hiddenAll)}">${emptyText(prefs, hiddenAll
      ? "همه سوژه‌های این فهرست با فیلترهای شما در «تنظیمات» پنهان‌اند."
      : "در این چند ساعت سوژه‌ای فقط در تلگرام نیست.")}</div>`);
}

// «شبکه‌های اجتماعی» (free): what spreads on the social networks (lib.js socialRows), in four views.
//   «چندرسانه‌ای»: the stories the channels told with a video or a photo, and Aparat's and YouTube's videos;
//   «عادی»: the stories the channels told in text; «کلمه‌های روز»: the phrases rising in the channels;
//   «دیروز»: yesterday's ten of each list and which channels were first (api/News/social/day).
// Everything the server sends goes into the page through esc and safeUrl; a bar's text and a badge's hint are this
// file's own words.
// A channel story is a story card (cardShell): one a story, with how many channels told it, who was first, how fast its
// views grow and its growth line; for a team also «من می‌نویسم» and «نوشتن با هوش مصنوعی», since the row's id is its
// story's. With every source on the page each shows its first SOCIAL_SHOWN; one source alone shows up to SOCIAL_MAX.
// The period is the channel posts'; Aparat's home rows and YouTube's two days have their own.
const SOCIAL_SHOWN = 12, SOCIAL_MAX = 60;
let socialMode = "media", socialSort = "channels", socialSource = "", socialQuery = "", socialChanceOnly = false, socialShortOnly = false;

// «کوتاه» beside a video's length (lib.js socialShort)
const shortBadge = (r) => (socialShort(r) ? `<span class="badge new" title="زیر یک دقیقه: مناسب ریلز و شورتز">کوتاه</span>` : "");
// a channel story's stage (lib.js socialStage): a falling one is plain, the others stand out
function stageBadge(r, now) {
  const stage = socialStage(r, now);
  return stage ? `<span class="badge${stage === "fading" ? "" : " new"}" title="${SOCIAL_STAGES[stage].hint}">${SOCIAL_STAGES[stage].name}</span>` : "";
}

// The growth chart (lib.js sparkPoints): the views of the naming post at each read, in a box where a video card has
// its picture and of the same size, so the cards of a list line up. Every channel card has the box: one whose post
// was read fewer than three times says so in it, since an empty frame would look like a chart that did not load.
// Decoration beside the numbers that say the same, so it is hidden from a screen reader.
const SPARK_W = 80, SPARK_H = 34;
function sparkBox(values) {
  const points = sparkPoints(values, SPARK_W, SPARK_H);
  return `<div class="poster chart" aria-hidden="true" title="${points ? "رشد بازدید پست اصلی این سوژه در خوانش‌های اخیر" : "نمودار رشد بعد از سه بار خوانده شدن پست ساخته می‌شود"}">${
    points ? `<svg class="spark" width="${SPARK_W}" height="${SPARK_H}" viewBox="0 0 ${SPARK_W} ${SPARK_H}"><polyline points="${points}" /></svg>` : `<span>هنوز نمودار ندارد</span>`}</div>`;
}

// day: a row of «دیروز», where the sites that told a story are not counted (no «هنوز هیچ سایتی», no lead).
function socialCard(r, now, day = false) {
  if (r.source !== "telegram") return videoCard(r, now);
  const media = r.kind !== "text";
  const story = socialStory(r);
  const posts = r.posts.map((p) =>
    `<li><a href="${safeUrl(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a> <span class="muted">${p.kind === "text" ? "" : `${MEDIA_KINDS[p.kind]}${p.duration ? ` ${clock(p.duration)}` : ""} · `}${esc(p.channel)}${
      p.views ? ` · ${fa(p.views)} بازدید` : ""}${p.perHour ? ` · ${fa(p.perHour)} در ساعت` : ""} · ${ago(p.at, now)} · <a href="#" data-mute="${esc(p.domain)}" data-name="${esc(p.channel)}" title="پست‌های این کانال دیگر در فهرست‌های شما نمی‌آید؛ در «تنظیمات» برمی‌گردد">نشان نده</a></span></li>`).join("");
  return cardShell({
    title: r.title, url: r.url,
    count: (media ? `<span class="badge media" title="این سوژه در کانال‌ها با ویدئو یا عکس آمده است">${MEDIA_KINDS[r.kind]}${r.duration ? ` ${clock(r.duration)}` : ""}</span>${shortBadge(r)}` : "")
      + `<span class="badge${r.channels > 1 ? " late" : ""}" title="این تعداد کانال همین سوژه را ${media ? "با ویدئو یا عکس گذاشته‌اند" : "نوشته‌اند"}">${r.channels > 1 ? "در " : ""}${fa(r.channels)} کانال</span>`,
    badges: [
      state?.access ? takenBadge(story, now) : "",
      r.watch ? watchBadge(r) : "",
      // yesterday's stories are over: no stage
      day ? "" : stageBadge(r, now),
      r.chance ? `<span class="badge ok" title="کانال‌ها برای این سوژه ویدئو یا عکس گذاشته‌اند و هیچ سایتی هنوز چندرسانه‌ای آن را کار نکرده است">فرصت چندرسانه‌ای</span>` : "",
      r.trend ? `<span class="badge trend" title="این سوژه هم در کانال‌ها بالا آمده و هم مردم همین حالا آن را در ${esc(r.trend.source)} جستجو می‌کنند">چند منبع · ترند ${esc(r.trend.source)}: ${esc(r.trend.text)}</span>` : "",
      day ? "" : r.sites ? `<span class="badge" title="سایت‌های خبری که در همین چند ساعت این سوژه را گفته‌اند">${fa(r.sites)} سایت هم گفته‌اند</span>`
        : `<span class="badge ok" title="در این چند ساعت هیچ سایت خبری این سوژه را نگفته است">هنوز هیچ سایتی</span>`,
      // yesterday's speed is of a post's last two reads, long over: not shown
      !day && r.relative >= 2 ? `<span class="badge late" title="بازدیدش از معمولِ همان کانال تندتر بالا می‌رود">${fa(r.relative)} برابر معمول کانال</span>` : "",
      !day && r.perHour ? `<span class="badge" title="بازدیدی که بین دو خوانش آخر، در هر ساعت گرفته است">${fa(r.perHour)} بازدید در ساعت</span>` : "",
      topicName(r.topic) ? `<span class="badge topic" title="موضوع این سوژه">${esc(topicName(r.topic))}</span>` : "",
    ],
    meta: `<span>اول: ${esc(r.firstChannel || r.channel)}${r.leadMinutes > 0 ? ` · ${duration(r.leadMinutes)} زودتر از سایت‌ها` : ""}${r.views ? ` · ${fa(r.views)} بازدید` : ""}${
      r.reactions ? ` · <span title="واکنش‌های زیر پست‌های این سوژه در کانال‌ها${r.reactionTop ? "؛ بیشترینش این است" : ""}">${fa(r.reactions)} واکنش${r.reactionTop ? ` ${esc(r.reactionTop)}` : ""}</span>` : ""} · ${ago(r.at, now)}</span>`,
    side: sparkBox(r.spark),
    // the team's actions only with the module: api/News/mark and the story prompts are the module's
    main: state?.access ? takeButton(story) : "",
    menu: [
      `<button class="btn ghost small" type="button" data-angles="${esc(r.trend?.text ?? r.title)}" title="آنچه مخاطب همراه این سوژه جستجو می‌کند">مردم چه می‌پرسند؟</button>`,
      state?.access ? promptButton(story, "new") : "",
    ],
    details: `<div class="sub">پست‌ها (${fa(r.posts.length)})</div><ul>${posts}</ul>`,
  });
}

// A video of Aparat or YouTube. Aparat's has its small picture, loaded from Aparat's own host (the server sends no
// other address): the one request this panel makes to a third party for a list, so it is lazy and sends no referrer.
function videoCard(r, now) {
  const youtube = r.source === "youtube";
  const brief = [r.title, r.url, `${SOCIAL_SOURCES[r.source]}: ${r.channel}، ${fa(r.views)} بازدید`].join("\n");
  return `<article class="card${r.poster ? " with-poster" : ""}">
    ${r.poster ? `<a class="poster" href="${safeUrl(r.url)}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true"><img src="${safeUrl(r.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer" width="96" height="54" /></a>` : ""}
    <div><h3><a href="${safeUrl(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a></h3>
    <div class="meta"><span class="badge media" title="ویدئو">${MEDIA_KINDS.video}${r.duration ? ` ${clock(r.duration)}` : ""}</span>${shortBadge(r)}
      <span class="badge tg" title="جایی که این ویدئو منتشر شده است">${SOCIAL_SOURCES[r.source]}</span>
      ${r.perHour ? `<span class="badge" title="میانگین بازدید در هر ساعت، از زمان انتشار">${fa(r.perHour)} بازدید در ساعت</span>` : ""}
      ${r.section ? `<span class="badge trend" title="${youtube ? "این ویدئو برای یکی از جستجوهای داغ امروز گوگل پیدا شده است" : "ردیفی از صفحه اول آپارات که این ویدئو در آن است"}">${youtube ? "ترند گوگل: " : ""}${esc(r.section)}</span>` : ""}
      ${r.watch ? watchBadge(r) : ""}
      ${topicName(r.topic) ? `<span class="badge topic" title="موضوع این ویدئو">${esc(topicName(r.topic))}</span>` : ""}
      <span>${esc(r.channel)} · ${fa(r.views)} بازدید${r.at ? ` · ${ago(r.at, now)}` : ""}</span>
      <span class="acts"><button class="btn ghost small" type="button" data-copy="${esc(brief)}" title="تیتر و لینک کپی می‌شود تا برای همکارتان بفرستید">کپی برای همکار</button></span></div></div>
  </article>`;
}

const SOCIAL_EXPORT = ["عنوان", "منبع", "نوع", "کانال", "اولین کانال", "تعداد کانال", "تعداد سایت", "بازدید", "بازدید در ساعت", "برابر معمول کانال", "مدت (ثانیه)", "موضوع", "برچسب‌ها", "زمان", "لینک", "مرحله", "واکنش"];
// now: the server's clock, for a row's stage; without it (and for «دیروز») the stage is left empty
const socialExportRow = (r, day = false, now = null) => [r.title, SOCIAL_SOURCES[r.source], r.kind === "text" ? "متن" : MEDIA_KINDS[r.kind], r.channel, r.firstChannel ?? "",
  r.source === "telegram" ? r.channels : "", r.source === "telegram" && !day ? r.sites : "", r.views, r.perHour ?? "", r.relative ?? "", r.duration ?? "", topicName(r.topic) ?? "",
  [r.watch ? watchText(r) : "", r.chance ? "فرصت چندرسانه‌ای" : "", r.trend ? `ترند ${r.trend.source}: ${r.trend.text}` : "", r.section ?? "", socialShort(r) ? "کوتاه" : ""].filter(Boolean).join("، "), csvTime(r.at), r.url,
  SOCIAL_STAGES[!day && now ? socialStage(r, now) : null]?.name ?? "", r.reactions ?? ""];

async function showSocial(id) {
  const prefs = await newsPrefs();
  const mode = socialMode;
  // names: { key: label }
  const options = (names, current) => Object.entries(names).map(([key, name]) => `<option value="${key}" ${key === current ? "selected" : ""}>${name}</option>`).join("");
  const sortNames = Object.fromEntries(Object.entries(SOCIAL_SORTS).map(([key, sort]) => [key, sort.name]));
  const again = () => show("social");
  const lists = mode === "media" || mode === "plain";
  modeBar({ media: "چندرسانه‌ای", plain: "عادی", words: "کلمه‌های روز", day: "دیروز" }, mode, (v) => { socialMode = v; again(); },
    // «دیروز» is one day and one order, and the words have their own order: only the two lists are sorted here
    (mode === "day" ? "" : hoursHtml(prefs))
    + (lists ? `<label>ترتیب <select id="ssort">${options(sortNames, socialSort)}</select></label>` : "")
    + (mode === "media" ? `<label>منبع <select id="ssource"><option value="">همه</option>${options(SOCIAL_SOURCES, socialSource)}</select></label>
      <label title="ویدئوهای زیر یک دقیقه، مناسب ریلز و شورتز. ویدئویی که مدتش معلوم نیست نمی‌آید."><input type="checkbox" id="sshort" ${socialShortOnly ? "checked" : ""}/> فقط کوتاه</label>` : "")
    // the sites' headlines are the module's (api/News/topics): without it a chance cannot be told
    + (mode === "media" && state?.access ? `<label title="سوژه‌هایی که کانال‌ها با ویدئو یا عکس گذاشته‌اند و هیچ سایتی هنوز چندرسانه‌ای آن را کار نکرده است"><input type="checkbox" id="schance" ${socialChanceOnly ? "checked" : ""}/> فقط فرصت‌ها</label>` : "")
    + `<input id="sq" type="search" placeholder="جستجو در تیترها" aria-label="جستجو در تیترها" value="${esc(socialQuery)}" style="flex:1;min-width:100px" />`);
  const list = document.getElementById("list");
  if (mode === "day") return showSocialDay(id, prefs, list);
  wireHours("social");
  if (mode === "words") return showSocialWords(id, prefs, list);
  document.getElementById("ssort").onchange = (e) => { socialSort = e.target.value; again(); };
  if (mode === "media") {
    document.getElementById("ssource").onchange = (e) => { socialSource = e.target.value; again(); };
    document.getElementById("sshort").onchange = (e) => { socialShortOnly = e.target.checked; again(); };
  }
  const chanceBox = document.getElementById("schance");
  if (chanceBox) chanceBox.onchange = (e) => { socialChanceOnly = e.target.checked; again(); };
  // the user's own topics, as over the hot stories (kept for both lists)
  const bar = topicBar(prefs, again);
  if (bar) list.before(bar);

  const chances = mode === "media" && !!state?.access;
  const [res, hot] = await Promise.all([newsList(`social?hours=${prefs.hours}`), chances ? newsList(`topics?hours=${prefs.hours}&minSources=1`) : null]);
  if (id !== loadId) return;
  if (res.status === 401) return signedOut();
  if (res.status !== 200) { list.innerHTML = loadFailed(res); return; }
  const now = res.data.now;
  const rows = socialRows(res.data, prefs, mode, socialSort, true);
  // the hot stories that did not answer leave the list without its «فرصت» badges, not without its rows
  if (hot?.status === 200) rows.telegram = socialChance(rows.telegram, hot.data.stories);
  const sources = mode === "plain" ? ["telegram"] : socialSource ? [socialSource] : Object.keys(SOCIAL_SOURCES);
  // what the server sent for this view: a list empty in spite of it was emptied by a filter
  const sent = [...(res.data[mode] ?? []), ...(mode === "media" ? res.data.videos ?? [] : [])].length;
  const intro = mode === "media"
    ? "آنچه در شبکه‌های اجتماعی با ویدئو یا عکس دست‌به‌دست می‌شود: سوژه‌های کانال‌ها (هر سوژه یک کارت، با تعداد کانال‌هایی که آن را گذاشته‌اند)، ویدئوهای صفحه اول آپارات و ویدئوهای یوتیوب (کانال‌های منتخب، و ویدئوهای فارسی برای ترندهای امروز گوگل)."
    : "سوژه‌هایی که کانال‌ها به صورت متن نوشته‌اند: هر سوژه یک کارت، با تعداد کانال‌هایی که آن را گفته‌اند و سرعت بالا رفتن بازدیدش.";
  const empty = mode === "media" ? "در این چند ساعت ویدئو یا عکسی از شبکه‌های اجتماعی خوانده نشده است." : "در این چند ساعت پست متنی از کانال‌ها خوانده نشده است.";
  // the search box draws again from what is here: any part of a headline or of a post's, folded as the filters
  const render = () => {
    const q = newsFold(socialQuery);
    const short = mode === "media" && socialShortOnly;
    const narrowed = q || socialChanceOnly || short;
    const keep = (r) => (!q || socialMatches(r, q)) && (!socialChanceOnly || !chances || r.chance) && (!short || socialShort(r));
    const parts = sources.map((source) => {
      const all = rows[source].filter(keep);
      return { source, all, shown: all.slice(0, sources.length > 1 ? SOCIAL_SHOWN : SOCIAL_MAX) };
    }).filter((p) => p.all.length);
    setExport(`شبکه‌های اجتماعی ${mode === "media" ? "چندرسانه‌ای" : "عادی"}`, SOCIAL_EXPORT, parts.flatMap((p) => p.shown).map((r) => socialExportRow(r, false, now)));
    list.innerHTML = staleNote(res.data) + `<p class="muted">${intro}</p>` + topicShares(parts.flatMap((p) => p.all)) + (parts.length ? parts.map((p) =>
      (sources.length > 1 ? `<h4 class="part">${SOCIAL_SOURCES[p.source]} <span class="muted">${fa(p.all.length)}</span>${
        p.all.length > p.shown.length ? ` <a href="#" data-source="${p.source}">همه</a>` : ""}</h4>` : "")
      + p.shown.map((r) => socialCard(r, now)).join("")).join("")
      : `<div class="${emptyClass(narrowed || newsFocused(prefs) || sent)}">${narrowed ? "با این جستجو و فیلتر چیزی در فهرست نیست." : emptyText(prefs, empty)}</div>`);
  };
  document.getElementById("sq").oninput = (e) => { socialQuery = e.target.value; render(); };
  list.onclick = (e) => {
    const more = e.target.closest("a[data-source]");
    if (!more) return;
    e.preventDefault();
    socialSource = more.dataset.source;
    again();
  };
  render();
}

// «سهم موضوع‌ها» over a list: how many of its rows are of each topic, closed until asked for. Nothing under two topics.
function topicShares(rows) {
  const shares = socialTopicShares(rows);
  if (shares.length < 2) return "";
  return `<details class="more shares"><summary>سهم موضوع‌ها</summary>${plainBars(shares.map((s) =>
    ({ label: s.key ? topicName(s.key) ?? s.key : "بدون موضوع", value: s.count, text: `${fa(s.count)} از ${fa(rows.length)}` })))}</details>`;
}

// Bars whose labels are names, not links (bars() is for rows that open something). rows: [{ label, value, text }];
// label is escaped here, text is the caller's own words and numbers.
function plainBars(rows) {
  const max = Math.max(...rows.map((r) => r.value || 0), 1);
  return `<div class="bars">${rows.map((r) => `<div class="bar-row"><span class="bar-label" title="${esc(r.label)}">${esc(r.label)}</span>
    <span class="bar"><i style="width:${Math.max(4, Math.round((100 * (r.value || 0)) / max))}%"></i></span>
    <span class="bar-val">${r.text}</span></div>`).join("")}</div>`;
}

// «کلمه‌های روز»: the phrases (one to three words, a name whole) whose use in the channels jumped in the period (the
// server's Rising), each written as its most viewed post writes it and with
// the most viewed post that has it. «سوژه‌هایش» looks for the word in «عادی»; «دنبال کن» adds it to the watched words.
async function showSocialWords(id, prefs, list) {
  const res = await newsList(`social?hours=${prefs.hours}`);
  if (id !== loadId) return;
  if (res.status === 401) return signedOut();
  if (res.status !== 200) { list.innerHTML = loadFailed(res); return; }
  const words = socialWords(res.data, prefs);
  const render = () => {
    const q = newsFold(socialQuery);
    const shown = q ? words.filter((w) => newsFold(`${w.text} ${w.title}`).includes(q)) : words;
    setExport("کلمه‌های روز", ["کلمه", "تعداد کانال", "تعداد پست", "برابر معمول", "پربازدیدترین پست", "لینک"], shown.map((w) => [w.text, w.channels, w.posts, w.ratio, w.title, w.url]));
    list.innerHTML = staleNote(res.data) + `<p class="muted">کلمه‌ها و نام‌هایی که در این چند ساعت ناگهان در کانال‌ها زیاد شده‌اند، در مقایسه با دو روز قبلش. هر سطر یک عبارت کامل است (تا سه کلمه)، همان‌طور که در پربازدیدترین پستش آمده.</p>`
      + (shown.length ? shown.map((w) => `<article class="card">
        <h3><a href="${newsUrl(w.text)}" target="_blank" rel="noopener" title="خبرهای فارسی این کلمه در گوگل">${esc(w.text)}</a></h3>
        <div class="meta"><span class="badge late" title="این تعداد کانال در این چند ساعت این کلمه را در پست‌هایشان آورده‌اند">در ${fa(w.channels)} کانال</span>
          <span class="badge" title="تعداد پست‌هایش در ساعت، نسبت به دو روز قبل">${fa(w.ratio)} برابر معمول</span>
          ${w.watch ? `<span class="badge watch" title="این کلمه را دنبال می‌کنید">دنبال می‌کنید</span>` : ""}
          <span class="acts"><button class="btn small" type="button" data-word="${esc(w.text)}" title="سوژه‌های کانال‌ها که این کلمه در تیترشان هست">سوژه‌هایش</button>
            <button class="btn ghost small" type="button" data-angles="${esc(w.text)}" title="آنچه مخاطب همراه این کلمه جستجو می‌کند">مردم چه می‌پرسند؟</button>
            ${w.watch ? "" : `<button class="btn ghost small" type="button" data-watchword="${esc(w.text)}" title="سوژه‌هایی که این کلمه در تیترشان باشد برچسب می‌گیرند و هشدار می‌دهند">دنبال کن</button>`}</span></div>
        <div class="sub">پربازدیدترین پست</div><a href="${safeUrl(w.url)}" target="_blank" rel="noopener">${esc(w.title)}</a>
        <div class="angles"></div>
      </article>`).join("") : `<div class="${emptyClass(q || res.data.words?.length)}">${q ? "با این جستجو کلمه‌ای در فهرست نیست." : "در این چند ساعت کلمه‌ای ناگهان زیاد نشده است."}</div>`);
  };
  document.getElementById("sq").oninput = (e) => { socialQuery = e.target.value; render(); };
  list.onclick = (e) => {
    const find = e.target.closest("button[data-word]");
    if (find) {
      // one word of the phrase: its words need not stand together in every headline of the story
      socialQuery = find.dataset.word.split(" ")[0];
      // to the list that has it: «عادی», or «چندرسانه‌ای» when the channels told it only with media
      const found = (mode) => socialRows(res.data, prefs, mode, "channels", true).telegram.some((r) => socialMatches(r, newsFold(socialQuery)));
      socialMode = found("plain") || !found("media") ? "plain" : "media";
      return show("social");
    }
    const follow = e.target.closest("button[data-watchword]");
    if (!follow) return;
    followText(follow.dataset.watchword);
    follow.remove();
  };
  render();
}

// «دیروز»: the ten stories most channels told yesterday, with media and without, and «کپی خلاصه» for the newsroom's group.
async function showSocialDay(id, prefs, list) {
  const res = await newsList("social/day");
  if (id !== loadId) return;
  if (res.status === 401) return signedOut();
  if (res.status !== 200) { list.innerHTML = loadFailed(res); return; }
  const now = res.data.now;
  // the user's own words and topics, as on the two lists; yesterday's order is the server's (channels, then views)
  const day = { media: socialRows(res.data, prefs, "media", "channels", true).telegram, plain: socialRows(res.data, prefs, "plain", "channels", true).telegram,
    // which channel told the stories several channels told, first (the server's count, without the user's muted channels)
    channels: (res.data.channels ?? []).filter((c) => !prefs.muted.includes(String(c.domain).toLowerCase())) };
  const ranking = day.channels.length > 1 ? `<h4 class="part">کدام کانال زودتر گفت</h4>
    <section class="card"><p class="muted" style="margin:0 0 6px">از سوژه‌هایی که دیروز دست‌کم دو کانال گفتند: هر کانال چند بار اولین بود.</p>${
      plainBars(day.channels.map((c) => ({ label: c.channel, value: c.first, text: `${fa(c.first)} بار اول از ${fa(c.stories)} سوژه` })))}</section>` : "";
  const dayName = new Date(res.data.day).toLocaleDateString("fa-IR", { weekday: "long", day: "numeric", month: "long" });
  const render = () => {
    const q = newsFold(socialQuery);
    const parts = [["چندرسانه‌ای", day.media], ["عادی", day.plain]].map(([name, rows]) => ({ name, rows: q ? rows.filter((r) => socialMatches(r, q)) : rows })).filter((p) => p.rows.length);
    setExport("شبکه‌های اجتماعی دیروز", SOCIAL_EXPORT, parts.flatMap((p) => p.rows).map((r) => socialExportRow(r, true)));
    list.innerHTML = `<p class="muted">ده سوژه‌ای که ${esc(dayName)} بیشترین کانال‌ها گفتند، با ویدئو یا عکس و به صورت متن.
        ${day.media.length + day.plain.length ? `<button class="btn ghost small" type="button" data-copy="${esc(socialDigest(day, dayName))}" title="فهرست دیروز با لینک‌ها به صورت متن کپی می‌شود تا در گروه تحریریه بگذارید">کپی خلاصه دیروز</button>` : ""}</p>`
      + (parts.length ? parts.map((p) => `<h4 class="part">${p.name} <span class="muted">${fa(p.rows.length)}</span></h4>` + p.rows.map((r) => socialCard(r, now, true)).join("")).join("")
        : `<div class="${emptyClass(q || newsFocused(prefs) || res.data.media?.length || res.data.plain?.length)}">${q ? "با این جستجو چیزی در فهرست نیست." : emptyText(prefs, "از دیروز پستی از کانال‌ها در دست نیست.")}</div>`)
      // the ranking is of the whole day, whatever is searched for
      + ranking;
  };
  document.getElementById("sq").oninput = (e) => { socialQuery = e.target.value; render(); };
  list.onclick = null;
  render();
}

// «کار شده»: stories with a media item on some site, most media first; «فرصت»: stories at least MEDIA_CHANCE_SITES
// sites told with no media item yet, the ones a multimedia desk can still be first on.
const MEDIA_CHANCE_SITES = 3;
let mediaMode = "made";

async function showMedia(id) {
  const prefs = await newsPrefs();
  modeBar({ made: "کار شده", chance: "فرصت" }, mediaMode, (v) => { mediaMode = v; show("media"); },
    hoursHtml(prefs));
  wireHours("media");
  const mode = mediaMode;
  const res = await newsList(`topics?hours=${prefs.hours}&minSources=1`);
  if (id !== loadId) return;
  const list = document.getElementById("list");
  if (res.status === 403) return start();
  if (res.status !== 200) { list.innerHTML = loadFailed(res); return; }
  const now = res.data.now;
  const stories = newsPersonal(res.data.stories, prefs, true).map((s) => ({
    ...s, media: s.items.filter((i) => !i.telegram).map((i) => ({ ...i, kind: mediaKind(i) })).filter((i) => i.kind),
  }));
  const filtered = newsFocused(prefs) || stories.length < (res.data.stories ?? []).length;
  if (mode === "chance") {
    const open = stories.filter((s) => s.sources >= MEDIA_CHANCE_SITES && !s.media.length);
    setExport("چندرسانه‌ای فرصت", STORY_HEADER, open.map((s) => storyRow(s)));
    list.innerHTML = `<p class="muted">سوژه‌هایی که دست‌کم ${fa(MEDIA_CHANCE_SITES)} سایت کار کرده‌اند و در تیترهایشان هنوز ویدئو، عکس، اینفوگرافیک یا صوتی نیست.</p>` +
      (open.length ? open.map((s) => storyCard(s, now)).join("") : `<div class="${emptyClass(filtered)}">${emptyText(prefs, "در این چند ساعت سوژه پرمنبعی بی‌چندرسانه‌ای نیست.")}</div>`);
    return;
  }
  const made = stories.filter((s) => s.media.length).sort((a, b) => b.media.length - a.media.length || b.sources - a.sources);
  setExport("چندرسانه‌ای کار شده", [...STORY_HEADER, "چندرسانه‌ای‌ها"], made.map((s) => storyRow(s, [s.media.map((i) => `${MEDIA_KINDS[i.kind]}: ${i.source} ${i.url}`).join(" | ")])));
  const badges = (media) => Object.entries(media.reduce((n, i) => ({ ...n, [i.kind]: (n[i.kind] ?? 0) + 1 }), {}))
    .map(([kind, c]) => `<span class="badge media">${MEDIA_KINDS[kind]} ${fa(c)}</span>`).join("");
  const rows = (media) => `<ul class="list">${media.map((i) => `<li><span class="badge media">${MEDIA_KINDS[i.kind]}</span>
    <a href="${safeUrl(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a> <span class="muted">${esc(i.source)} · ${ago(i.at, now)}</span></li>`).join("")}</ul>`;
  list.innerHTML = `<p class="muted">سوژه‌هایی که رسانه‌ها برایشان ویدئو، عکس، اینفوگرافیک یا صوت منتشر کرده‌اند (از روی تیتر و آدرس هر مطلب).</p>` +
    (made.length ? made.map((s) => storyCard(s, now, { meta: badges(s.media), body: rows(s.media) })).join("") : `<div class="${emptyClass(filtered)}">${emptyText(prefs, "در این چند ساعت مطلب چندرسانه‌ای پیدا نشد.")}</div>`);
}

// JetSEO writes a story itself (api/News/write) when the server can (state.writing) and a site told it: one
// readable source is enough, under stricter rules, and the text then says it has to be confirmed. Not «update»: the team's
// own article is not among the sources.
const canWrite = (s, kind) => !!state?.writing && kind !== "update" && s.id != null && s.sources >= 1;
const promptButton = (s, kind) =>
  `<button class="btn ghost small" type="button" data-copy="${esc(storyPrompt(s, kind))}" data-prompt${kind === "update" ? "" : " data-formats"}${
    canWrite(s, kind) ? ` data-write="${esc(s.id)}" data-kind="${kind}" title="جت‌سئو متن خبر را می‌نویسد، یا متن آماده را برای هوش مصنوعی خودتان کپی می‌کنید"`
      : ` title="${PROMPT_KINDS[kind].hint}"`}>نوشتن با هوش مصنوعی</button>`;

// The box the button opens on its card: what a run takes and from whom, before anything is spent; and the prompt to
// copy, as it always was.
function writeBox(card, b) {
  const open = card.querySelector(".write-box");
  if (open) return open.remove();
  const { maxCredits, left, quotaLeft, quota } = state.writing;
  const payer = state.access.role === "owner" ? "حساب شما" : `حساب ${esc(state.access.ownerName || "صاحب اشتراک")}`;
  const short = left != null && left < maxCredits;
  card.querySelector(".angles").insertAdjacentHTML("beforebegin", `<div class="write-box">
    <p>جت‌سئو متن منابع این خبر را می‌خواند و تیتر، لید و متن تازه می‌نویسد. ${quotaLeft > 0
      ? `این خبر از سهمیه ماهانه تیم است: <b>${fa(quotaLeft)} خبر از ${fa(quota)}</b> مانده است و اعتباری کم نمی‌شود. اگر همکارانتان سهمیه را پیش از شما تمام کنند، حداکثر ${fa(maxCredits)} اعتبار از ${payer} کم می‌شود.`
      : `${quotaLeft === 0 ? "سهمیه خبر این ماه تیم تمام شده است. " : ""}<b>حداکثر ${fa(maxCredits)} اعتبار</b> از ${payer} کم می‌شود، به اندازه کلمه‌هایی که نوشته شود؛ اگر نوشته نشد، چیزی کم نمی‌شود.`}</p>
    <p class="muted host-only">اگر در «تنظیمات» لحن برند سایت را ساخته باشید، متن با همان لحن نوشته می‌شود.</p>
    ${left == null ? "" : `<p class="muted">از سقف این ماه شما ${fa(left)} اعتبار مانده است${short ? "؛ برای یک خبر کافی نیست. صاحب اشتراک می‌تواند سقف را در پنل بیشتر کند" : ""}.</p>`}
    <div class="actions"><button class="btn small" type="button" data-write-start data-story="${b.dataset.write}" data-kind="${b.dataset.kind}" ${short ? "disabled" : ""}>جت‌سئو بنویسد</button>
      <button class="btn ghost small" type="button" data-format="" data-prompt data-formats title="${PROMPT_KINDS[b.dataset.kind].hint}">کپی متن آماده برای ChatGPT</button></div></div>`);
}
main.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-write-start]");
  if (!b) return;
  b.disabled = true;
  const card = b.closest(".card");
  const res = await newsApi("write", "POST", { storyId: +b.dataset.story, kind: b.dataset.kind, angles: card.angles ?? [] });
  if (res.status === 401 || res.status === 403) return start();
  if (res.status === 202 || (res.status === 409 && res.data?.id)) {
    if (res.status === 409) toast("نوشته قبلی شما (خبر یا لحن برند) هنوز تمام نشده است؛ بعد از آن دوباره بزنید.");
    openDraft = res.data.id;
    return show("writes");
  }
  b.disabled = false;
  toast({ 402: "سقف اعتبار این ماه شما پر شده است.", 404: "منابع این خبر دیگر در فهرست نیست.", 503: "نوشتن خبر الان در دسترس نیست." }[res.status] ?? "شروع نشد و اعتباری کم نشد؛ دوباره امتحان کنید.");
});

// «نوشته‌های من»: the member's last runs; one is open at a time (openDraft), and stays open when the list is drawn again.
// Inside the WordPress plugin each text becomes a draft post by itself (toWordPress, and wpPosts knows its editor); in the
// browser «پیش‌نویس در وردپرس» opens that plugin's page on the text (state.wordpress), which does the same.
let askedDraft = new URLSearchParams(location.search).get("draft");
let openDraft = null;
// a text the address asked for: its post is made as it opens (showWrites)
let cameDraft = null;
// the read texts by id, and the headline chosen of each
const draftCache = new Map();
const draftTitle = new Map();
const titleIndex = (id) => draftTitle.get(id) ?? 0;
const chosenTitle = (d) => d.result.titles[titleIndex(d.id)];
const draftCard = (id) => [...main.querySelectorAll("[data-draft]")].find((c) => c.dataset.draft === id);
// { text's id: its post's editor }, of the WordPress plugin
let wpPosts = {};
const wpButton = (id) => (wpPosts[id]
  // the drawer stands beside a page that may hold a post being written: the editor opens in a tab of its own
  ? `<a class="btn small" href="${safeUrl(wpPosts[id])}" target="${pageView === "tab" ? "_top" : "_blank"}">ویرایش در وردپرس</a>`
  : `<button class="btn small" type="button" data-draft-wp>ساخت پیش‌نویس در وردپرس</button>`);
// makes the text's post with the headline chosen, or gives the one there that headline; its editor, or null with a word why
async function toWordPress(id) {
  const post = await window.newsWordPress.createDraft(id, titleIndex(id));
  if (post?.url) return (wpPosts[id] = post.url);
  toast(post?.message || "پیش‌نویس ساخته نشد؛ دوباره امتحان کنید.");
  return null;
}
const DRAFT_STATUS = { reading: "در حال خواندن متن منابع…", writing: "در حال نوشتن…", done: "آماده", failed: "نوشته نشد" };

async function showWrites(id) {
  if (!main.querySelector("[data-draft]")) main.innerHTML = loading();
  const [res, posts] = await Promise.all([newsApi("writes"), window.newsWordPress?.posts()]);
  if (id !== loadId) return;
  wpPosts = posts ?? {};
  if (res.status === 401) return start();
  if (res.status !== 200) { main.innerHTML = loadFailed(res); return; }
  const drafts = res.data.drafts ?? [];
  const running = drafts.find((d) => d.status === "reading" || d.status === "writing");
  if (running) followDraft(running.id);
  main.innerHTML = `<p class="muted">خبرهایی که جت‌سئو برای شما نوشته است؛ فقط خودتان می‌بینید. ${window.newsWordPress ? "هر متن خودش در وردپرس پیش‌نویس می‌شود. " : ""}هیچ‌کدام خودکار منتشر نمی‌شود: بخوانید، اصلاح کنید و بعد منتشر کنید.</p>`
    + (drafts.length ? drafts.map((d) => `<article class="card" data-draft="${esc(d.id)}">
      <h3 dir="auto">${esc(d.story)}</h3>
      <div class="meta"><span class="badge${d.status === "done" ? " ok" : d.status === "failed" ? " late" : " new"}">${DRAFT_STATUS[d.status] ?? ""}</span>
        <span>${ago(d.at, res.data.now)}</span>${d.status === "done" ? `<span>${d.fromQuota ? "از سهمیه ماهانه" : `${fa(d.credits)} اعتبار`}</span>
        <span class="acts"><button class="btn ghost small" type="button" data-draft-open aria-expanded="false">دیدن متن</button>${window.newsWordPress ? `<span data-wp>${wpButton(d.id)}</span>` : ""}</span>` : ""}</div>
      ${d.message ? `<p class="muted">${esc(d.message)}</p>` : ""}<div data-draft-out></div></article>`).join("")
      : `<div class="empty jetti-point">هنوز چیزی نوشته نشده است. روی یک سوژه «نوشتن با هوش مصنوعی» را بزنید.</div>`);
  if (!openDraft) return;
  await drawDraft(openDraft);
  // opened from the extension's «پیش‌نویس در وردپرس»: that was the click
  if (window.newsWordPress && cameDraft === openDraft && !wpPosts[openDraft]) await wpClick(openDraft);
  cameDraft = null;
}
async function wpClick(id) {
  const slot = draftCard(id)?.querySelector("[data-wp]");
  if (!slot) return;
  slot.firstElementChild.disabled = true;
  const url = await toWordPress(id);
  slot.innerHTML = wpButton(id);
  if (url) toast("پیش‌نویس در وردپرس ساخته شد.");
}

// Asks after a run until it ends, whichever list is on screen: the member goes on reading while it is written.
let followed = null;
async function followDraft(id) {
  if (followed === id) return;
  followed = id;
  let d = null;
  const ended = () => d?.status === "done" || d?.status === "failed";
  while (followed === id) {
    await new Promise((r) => setTimeout(r, 5000));
    const res = await newsApi(`write/${id}`);
    if (res.status === 401 || res.status === 404) break;
    d = res.data;
    if (ended()) break;
    // reading → writing
    const badge = draftCard(id)?.querySelector(".badge");
    if (badge && DRAFT_STATUS[d?.status]) badge.textContent = DRAFT_STATUS[d.status];
  }
  if (followed === id) followed = null;
  if (!ended()) return;
  if (state?.writing?.left != null) state.writing.left = Math.max(0, state.writing.left - d.credits);
  if (state?.writing && d.fromQuota && d.status === "done") state.writing.quotaLeft = Math.max(0, state.writing.quotaLeft - 1);
  const made = d.status === "done" && window.newsWordPress && await toWordPress(id);
  if (tab === "writes") return show("writes");
  if (made) return toast("خبر شما نوشته شد و در وردپرس پیش‌نویس است.");
  toast(d.status === "done" ? "خبر شما نوشته شد؛ در «نوشته‌های من» است." : "خبر نوشته نشد و اعتباری کم نشد؛ دلیلش در «نوشته‌های من» است.");
}

async function drawDraft(id) {
  const card = draftCard(id);
  const out = card?.querySelector("[data-draft-out]");
  const button = card?.querySelector("[data-draft-open]");
  if (!button) return;
  if (!draftCache.has(id)) {
    const res = await newsApi(`write/${encodeURIComponent(id)}`);
    if (!out.isConnected) return;
    if (!res.data?.result) { out.innerHTML = loadFailed(res, "متن"); return; }
    draftCache.set(id, res.data);
  }
  const d = draftCache.get(id);
  const r = d.result;
  const checks = draftChecks(r);
  button.textContent = "بستن";
  button.setAttribute("aria-expanded", "true");
  out.innerHTML = `<div class="draft">
    ${checks.length ? `<div class="draft-checks" role="note"><b>پیش از انتشار بررسی کنید</b><ul>${checks.map((c) => `<li dir="auto">${esc(c)}</li>`).join("")}</ul></div>` : ""}
    <fieldset><legend class="sub">تیتر را انتخاب کنید</legend>${r.titles.map((t, n) => `<label class="row"><input type="radio" name="t-${esc(id)}" value="${n}" ${n === titleIndex(id) ? "checked" : ""}/> <span>${esc(t)}</span></label>`).join("")}</fieldset>
    <div class="draft-body"><p><strong>${esc(r.lead)}</strong></p>${draftBlocks(r.body).map((b) => (b.h ? `<h4>${esc(b.text)}</h4>` : `<p>${esc(b.text)}</p>`)).join("")}</div>
    ${r.meta ? `<div class="sub">توضیح متا</div><p>${esc(r.meta)}</p>` : ""}
    ${r.tags?.length ? `<div class="sub">برچسب‌ها</div><p>${esc(r.tags.join("، "))}</p>` : ""}
    <div class="sub">از روی این منابع نوشته شد</div><ul class="list">${(r.sources ?? []).map((s) => `<li><a href="${safeUrl(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a></li>`).join("")}</ul>
    <div class="actions">${state.wordpress && !window.newsWordPress ? `<a class="btn small" href="${safeUrl(`${state.wordpress}&draft=${encodeURIComponent(id)}`)}" target="_blank" rel="noopener">پیش‌نویس در وردپرس</a>` : ""}
      <button class="btn ${window.newsWordPress || state.wordpress ? "ghost " : ""}small" type="button" data-draft-copy title="تیتر، لید و متن با میان‌تیترها؛ در ویرایشگر سایت بچسبانید">کپی متن</button>
      <button class="btn ghost small" type="button" data-draft-word title="متن، توضیح متا، برچسب‌ها و منابع در یک فایل">فایل Word</button></div>
    ${window.newsWordPress || state.wordpress ? "" : `<p class="muted">سایتتان وردپرسی است؟ با افزونه وردپرس «جت‌سئو نیوز» همین متن با یک کلیک پیش‌نویس می‌شود.</p>`}
  </div>`;
}
main.addEventListener("change", (e) => {
  const card = e.target.closest?.("[data-draft]");
  if (!card || e.target.type !== "radio") return;
  draftTitle.set(card.dataset.draft, +e.target.value);
  // the draft already made follows the choice, while its headline is still one of these (the plugin's draft.php)
  if (window.newsWordPress && wpPosts[card.dataset.draft]) toWordPress(card.dataset.draft).then((url) => url && toast("تیتر پیش‌نویس عوض شد."));
});
main.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-draft] button");
  if (!b) return;
  const card = b.closest("[data-draft]");
  const id = card.dataset.draft;
  if ("draftWp" in b.dataset) return wpClick(id);
  if ("draftOpen" in b.dataset) {
    const closing = b.getAttribute("aria-expanded") === "true";
    for (const o of main.querySelectorAll("[data-draft-open][aria-expanded=true]")) {
      o.textContent = "دیدن متن";
      o.setAttribute("aria-expanded", "false");
      o.closest("[data-draft]").querySelector("[data-draft-out]").innerHTML = "";
    }
    openDraft = closing ? null : id;
    if (openDraft) await drawDraft(id);
    return;
  }
  const d = draftCache.get(id);
  if (!d) return;
  const title = chosenTitle(d);
  if ("draftCopy" in b.dataset) {
    // both forms: an editor that takes formatting gets the headings, a plain box gets the text
    const blob = (type, text) => new Blob([text], { type });
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": blob("text/html", draftHtml(d.result, title)), "text/plain": blob("text/plain", draftText(d.result, title)) })]);
      toast("متن کپی شد؛ در ویرایشگر سایت خودتان بچسبانید.");
    } catch (error) {
      toast("کپی نشد؛ فایل Word را بگیرید.");
    }
  }
  if ("draftWord" in b.dataset) {
    // ponytail: HTML in a .doc, which Word and LibreOffice open as a document; a real .docx needs a zip writer
    saveFile(new Blob([`\ufeff<html dir="rtl" lang="fa"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body dir="rtl" style="font-family:Tahoma">${draftHtml(d.result, title, true)}</body></html>`], { type: "application/msword" }), title, "doc");
  }
});

// the card's copy carries the answers of «مردم چه می‌پرسند؟» too: in their place in a story's prompt, at the end of a
// trend's brief
function addAngles(card, angles) {
  const copy = card.querySelector("button[data-copy]");
  if (!copy || !angles.length) return;
  // for JetSEO's own writing of the story (data-write-start)
  card.angles = angles;
  const list = angles.map((s) => `- ${s}`).join("\n");
  copy.dataset.copy = copy.dataset.copy.includes(NO_ANGLES) ? copy.dataset.copy.replace(NO_ANGLES, () => list) : `${copy.dataset.copy}\nمردم این‌ها را هم جستجو می‌کنند:\n${list}`;
}

// A copy button (a story's prompt, a trend's brief), or one of the other outputs of a story's prompt (data-format).
// Those show under the card the first time its prompt is copied.
main.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-copy], button[data-format]");
  if (!b) return;
  const card = b.closest(".card");
  if ("write" in b.dataset) return writeBox(card, b);
  const label = (b.dataset.label ??= b.textContent);
  // the box of «نوشتن با هوش مصنوعی» (an empty data-format) and another output are made of the card's prompt as it is now
  // (the angles may have joined it since it was drawn)
  const prompt = b.dataset.copy ?? card.querySelector("button[data-copy]").dataset.copy;
  const text = b.dataset.format ? promptAs(prompt, b.dataset.format) : prompt;
  try {
    await navigator.clipboard.writeText(text);
    b.textContent = "کپی شد";
  } catch (error) {
    b.textContent = "کپی نشد";
  }
  setTimeout(() => { b.textContent = label; }, 2000);
  // «کپی شد» alone leaves the member with a clipboard and no next step: the card says where the text goes
  if ("prompt" in b.dataset && b.textContent === "کپی شد" && !card.querySelector(".copied")) {
    card.querySelector(".angles").insertAdjacentHTML("beforebegin", `<div class="copied hint">متن آماده کپی شد. حالا ChatGPT یا هر دستیار هوش مصنوعی دیگری را باز کنید و آن را بچسبانید (<kbd>Ctrl+V</kbd>).</div>`);
  }
  if ("formats" in b.dataset && !card.querySelector(".formats")) {
    card.querySelector(".angles").insertAdjacentHTML("beforebegin", `<div class="formats"><div class="sub">همین را برای خروجی دیگری کپی کنید</div><div class="chips">${
      Object.entries(PROMPT_FORMATS).map(([id, f]) => `<button class="chip" type="button" data-format="${id}" title="متن همین سوژه کپی می‌شود، با خروجی «${f.label}» به جای مطلب">${f.label}</button>`).join("")}</div></div>`);
  }
});

// «مردم چه می‌پرسند؟» of a story: Google's suggestions for its trend, or for its headline cut shorter until Google knows it
// (a whole headline rarely has any). Asked only on the click: a list of stories would be a burst of requests.
main.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-angles]");
  if (!b) return;
  // in the click's user gesture, before anything is awaited; true at once when already granted
  const allowed = chrome.permissions.request({ origins: [SUGGEST_ORIGIN] }).catch(() => false);
  const card = b.closest(".card");
  b.disabled = true;
  b.textContent = "در حال یافتن…";
  if (!(await allowed)) {
    b.disabled = false;
    b.textContent = "مردم چه می‌پرسند؟";
    card.querySelector(".angles").innerHTML = permDenied("muted");
    return;
  }
  const words = b.dataset.angles.split(/\s+/).filter(Boolean);
  let q = "", angles = [];
  for (q of new Set([words.length, 6, 4, 3].map((n) => words.slice(0, n).join(" ")))) {
    angles = await suggestions(q);
    if (angles.length) break;
  }
  card.querySelector(".angles").innerHTML = angles.length ? angleChips(angles, q) : `<div class="muted">گوگل برای این سوژه جستجوی مرتبطی پیشنهاد نمی‌دهد.</div>`;
  b.hidden = true;
  addAngles(card, angles);
  // with the module, how often each is searched a month, and the most searched for the headline
  if (!state?.access || !angles.length) return;
  const res = await newsApi("keywords", "POST", angles);
  const volumes = new Map((res.data?.keywords ?? []).filter((k) => k.volume).map((k) => [k.keyword, k.volume]));
  if (volumes.size && card.isConnected) card.querySelector(".angles").innerHTML = angleChips(angles, q, undefined, volumes);
});

// «رد شد» on a gap story: gone from the list and the alerts, with a way back until the list is drawn again.
main.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-skip]");
  if (!b) return;
  const card = b.closest(".card");
  const key = b.dataset.skip;
  // for the whole team too (api/News/mark; key = «site:story»): its other members stop seeing and being alerted of the
  // story. Not waited for: the local skip below already holds here, also with a server that has no marks yet.
  const mark = (status) => newsApi(`mark?storyId=${encodeURIComponent(key.split(":")[1])}&status=${status}`, "POST").then(() => newsForget(NEWS_MARKED));
  mark("dismissed");
  await newsSetSkipped(key, true);
  card.hidden = true;
  const undo = document.createElement("div");
  undo.className = "card muted";
  undo.innerHTML = `«${esc(card.querySelector("h3").textContent)}» کنار گذاشته شد. <a href="#">برگردان</a>`;
  undo.querySelector("a").onclick = async (ev) => {
    ev.preventDefault();
    mark("none");
    await newsSetSkipped(key, false);
    undo.remove();
    card.hidden = false;
  };
  card.after(undo);
  // the button was hidden with its card: keyboard focus goes to the way back
  undo.querySelector("a").focus();
});

// «چه چیزی تازه است»: once after an update, what the new version added, until «فهمیدم». Shown to someone who used an
// earlier version (the background has run before: newsSeen), not on a first install.
const WHATS_NEW = {
  "1.2.0": [
    "«لحن برند سایت» در «تنظیمات» افزونه وردپرس: جت‌سئو نوشته‌های منتشرشده سایت شما را می‌خواند و راهنمای لحن آن را می‌نویسد. ویرایشش کنید یا فایلش را بگیرید؛ خبرهای تازه با همین لحن نوشته می‌شوند.",
    "«واژه‌نامه» در همان لحن برند: به‌جای چه واژه‌ای چه نوشته شود و کدام واژه‌ها ممنوع است.",
    "در ویرایشگر وردپرس، پیش از انتشار: تصویر شاخص، تیتر، توضیح متا، نامک و واژه‌نامه بررسی می‌شود، خبرهای مرتبط سایت با یک کلیک لینک می‌شوند، و تیتر و تصویر منبع را همان‌جا انتخاب می‌کنید. کنار یوست، رنک مث و افزونه جت‌سئو هم کار می‌کند.",
    "خبری که فقط متن یک منبعش خوانده شود هم نوشته می‌شود: با ساختار تازه و نام رسانه، و با یادآوری اینکه پیش از انتشار با منبع دیگری تأییدش کنید.",
  ],
  "1.1.0": [
    "«نوشتن با هوش مصنوعی» حالا خودش می‌نویسد: جت‌سئو متن منابع خبر را می‌خواند و تیتر، لید و متن تازه می‌دهد، از اعتبار حساب صاحب اشتراک و با گفتن هزینه پیش از شروع. عددها و نقل‌قول‌هایی که در منابع نیست علامت می‌خورد. کپی متن آماده برای ChatGPT هم همان‌جا هست.",
    "«نوشته‌های من»: همه خبرهایی که برای شما نوشته شده، با کپی قالب‌دار و فایل Word. اگر افزونه وردپرس «جت‌سئو نیوز» را وصل کرده باشید، «پیش‌نویس در وردپرس».",
    "«کلیدواژه‌های من» بالای «سوژه‌های داغ»: خبرهای همه کلیدواژه‌ها یا هر کدام جداگانه.",
    "وقتی یک موضوع، مثلاً «ورزشی»، روشن است فقط خبرهای همان موضوع می‌آید؛ خبر کلیدواژه‌های شما از موضوع‌های دیگر قاطی آن نمی‌شود.",
  ],
  "1.0.1": [
    "«برنامه نوشتن امروز» اول داشبورد: از همه فهرست‌ها می‌گوید الان چه بنویسید، چرا، و چه نوع مطلبی (خبر فوری، توضیحی، ویدئو یا آماده‌سازی برای مناسبت). با «نوشتم» علامت بزنید؛ وقتی مطلب در سایت شما آمد، می‌گوید زودتر از رقبا بوده یا نه.",
    "«خلاصه صبح»: هر روز ساعتی که در تنظیمات انتخاب می‌کنید (پیش‌فرض ۸ صبح)، یک اعلان با سه ردیف اول برنامه و مناسبت فردا.",
    "«کارنامه تیم (۷ روز)» در داشبورد، با ماژول: هر عضو چند مطلب از برنامه نوشته و چند بار اول منتشر کرده.",
    "در «مناسبت‌ها»، «هفته آینده»: سالگردهای رُند و مناسبت‌های هفت روز آینده، تا مطلبشان را از قبل آماده کنید.",
    "«ویکی‌پدیا» رتبه، نوار بازدید، تصویر و جمله اول هر مقاله را نشان می‌دهد، و مقاله‌ای که در گوگل هم ترند است برچسب «ترند گوگل هم هست» می‌گیرد.",
    "در «تنظیمات ← کارت‌های داشبورد» کارت‌هایی را که نمی‌خواهید خاموش کنید.",
    "با ماژول، «مردم چه می‌پرسند؟» حالا تعداد جستجوی ماهانه هر عبارت را هم می‌گوید و پرجستجوترین را برای تیتر پیشنهاد می‌کند.",
  ],
  "1.0.0": [
    "در «شبکه‌های اجتماعی» خط رشد بازدید هر سوژه حالا در کادری کنار کارت است، هم‌اندازه تصویر ویدئوها، تا کارت‌ها هم‌تراز باشند.",
    "اگر تنظیمات ذخیره نشود، مثلاً چون فهرست کلمه‌ها زیادی بلند شده، همان‌جا دلیلش را می‌گوید.",
    "صفحه کامل وقتی در تبی پشت تب‌های دیگر است خبرها را بی‌دلیل دوباره نمی‌خواند؛ با برگشتن به آن تب، اگر فهرست کهنه شده باشد، همان لحظه تازه می‌شود.",
    "صفحه‌خوان‌ها دیگر با هر تازه‌سازی کل فهرست را از نو نمی‌خوانند.",
    "در «ویکی‌پدیا» هم روی هر مقاله «مردم چه می‌پرسند؟» هست: ببینید مخاطب همراه نام آن مقاله در گوگل چه جستجو می‌کند.",
  ],
  "0.11.0": [
    "«شبکه‌های اجتماعی» زیر «ترندها»: آنچه در کانال‌های تلگرام، آپارات و یوتیوب دست‌به‌دست می‌شود، در دو فهرست جدا: «چندرسانه‌ای» (ویدئو و عکس) و «عادی» (متن). هر سوژه یک کارت است، با تعداد کانال‌هایی که آن را گفته‌اند و سرعت بالا رفتن بازدیدش. رایگان است.",
    "«ترند تلگرام» به همین فهرست رفت؛ «تلگرام» زیر «سوژه‌ها» حالا فقط «فقط در تلگرام» است.",
    "روی کارت هر سوژه: اولین کانالی که آن را گذاشت، خط رشد بازدید، نشان «چند منبع» وقتی ترند گوگل یا ویکی‌پدیا هم هست، و برای تیم‌ها «من می‌نویسم» و «نوشتن با هوش مصنوعی». «فقط فرصت‌ها» سوژه‌هایی را نگه می‌دارد که کانال‌ها ویدئو دارند و سایت‌ها نه.",
    "«دیروز»: ده سوژه پرتکرار دیروز، با «کپی خلاصه دیروز» برای گروه تحریریه. جستجو و «موضوع‌های من» بالای فهرست هم هست.",
    "«کلمه‌های روز»: عبارت‌ها و نام‌هایی که ناگهان در کانال‌ها زیاد شده‌اند (نام کامل، نه تک‌کلمه). روی کارت‌ها هم مرحله سوژه («تازه»، «شتاب گرفته»، «در اوج»، «رو به افول»)، تعداد واکنش‌ها و برچسب «کوتاه» برای ویدئوهای زیر یک دقیقه آمده است؛ «فقط کوتاه» همان‌ها را نگه می‌دارد.",
    "«سهم موضوع‌ها» بالای هر فهرست، و در «دیروز»: کدام کانال سوژه‌ها را زودتر گفت.",
    "هشدار تازه در «تنظیمات»:سوژه‌ای که چند کانال گفته‌اند و هنوز هیچ سایتی نه. خاموش است تا خودتان روشنش کنید.",
    "خلاصه شبکه‌های اجتماعی در داشبورد، «کپی گزارش شیفت» و «ذخیره در اکسل» هم آمده است.",
  ],
  "0.10.0": [
    "چند نام ساده‌تر شد: «شکاف پوشش» حالا «رقبا زده‌اند، ما نه» است و «پرامپت» شده «نوشتن با هوش مصنوعی». دکمه‌های بالای صفحه هم نوشته دارند: «تازه‌سازی»، «تنظیمات» و «ذخیره در اکسل».",
    "«نقش من» در «تنظیمات»: خبرنگار، دبیر، سردبیر، چندرسانه‌ای یا همه امکانات. نقش تعیین می‌کند کدام فهرست‌ها را ببینید و هر وقت بخواهید عوض می‌شود.",
    "روی هر برچسب رنگی بزنید تا همان‌جا بگوید یعنی چه.",
    "زیر «جزئیات» هر سوژه: «دنبال کن» برای یک کلمه از آن خبر و «نشان نده» برای سایتی که نمی‌خواهید ببینید. در «تنظیمات» هم کلمه‌ها یکی‌یکی اضافه و حذف می‌شوند و هر تغییر همان لحظه ذخیره می‌شود.",
    "«خروج» به «تنظیمات» رفت.",
    "«ساعت سکوت» در «تنظیمات»: ساعت‌هایی که سر کار نیستید اعلانی نمی‌آید.",
    "اعلانِ یک سوژه دکمه «من می‌نویسم» دارد: بدون باز کردن برنامه سوژه را بردارید.",
    "صفحه‌کلید در فهرست سوژه‌ها: J و K بین سوژه‌ها، Enter باز کردن خبر، W «من می‌نویسم» و / جستجو.",
    "وقتی اینترنت قطع است فهرست همین را می‌گوید و با برگشتن اتصال خودش دوباره خوانده می‌شود.",
  ],
  "0.9.0": [
    "«کلمات پرجستجو» بخش تازه‌ای است: یک موضوع بنویسید و ببینید مخاطب درباره آن چه می‌پرسد و هر عبارت در ماه چند بار جستجو می‌شود؛ پرسشی‌ها و اطلاعاتی‌ها اول.",
    "«پرامپت» روی هر سوژه متنی آماده برای دستیار هوش مصنوعی کپی می‌کند: خواندن منابع، سه تیتر، لید و متن خبر. بعد از کپی، همان را برای پست تلگرام، تیتر دیسکاور یا پرسش و پاسخ هم می‌دهد.",
    "داشبورد کامل‌تر شد: «الان باید دید»، «تیم الان چه می‌نویسد»، پوشش به تفکیک میز و «مقایسه با رسانه‌های دیگر». «کپی گزارش شیفت» همه را به صورت متن برای گروه تحریریه کپی می‌کند.",
    "دکمه «⬇ اکسل» بالای صفحه، فهرستی را که می‌بینید (داشبورد، سوژه‌ها، شکاف پوشش، ترندها، کلمات پرجستجو و …) به صورت فایل CSV ذخیره می‌کند که در اکسل باز می‌شود.",
    "«بازه» برای داشبورد و همه فهرست‌های سوژه یکی شد، و در صفحه کامل همه فهرست‌ها در یک ستون کنار صفحه‌اند.",
    "کلیک روی هر اعلان، سوژه‌های همان اعلان را بالای فهرست نشان می‌دهد.",
    "«فقط سوژه‌های کلیدواژه‌های من» در ⚙ تنظیمات: موضوع‌هایی را که دنبال می‌کنید بنویسید تا همه فهرست‌های سوژه فقط همان‌ها را نشان دهند.",
    "نام چند دکمه روشن‌تر شد: «برداشتم» حالا «من می‌نویسم» است، «آزاد شد» شده «منصرف شدم» و «زاویه‌ها» شده «مردم چه می‌پرسند؟». راهنمای همه برچسب‌ها در ⚙ تنظیمات است.",
    "صاحب اشتراک می‌تواند در پنل جت‌سئو (سایت و رقبا) کانال‌های تلگرام حوزه خودش را هم، مثل سایت‌ها، به عنوان منبع پیشنهاد دهد.",
  ],
  "0.8.0": [
    "بخش‌ها چهار تا شدند: امروز، سوژه‌ها، ترندها و سایت ما. فهرست‌های هر بخش زیر آن است و تنظیمات به ⚙ بالای صفحه رفت.",
    "«رسانه‌های خارجی» در بخش سوژه‌ها: سوژه‌های داغ رسانه‌های انگلیسی‌زبان، با لینک خبر و ترجمه گوگل.",
    "«برداشتم» روی هر سوژه به تیم می‌گوید شما روی آن کار می‌کنید؛ «رد شد» برای همه تیم اعمال می‌شود.",
    "برچسب‌های «در سایت شما» و «منبع تازه»، و ترتیب «رو به رشد». کارهای دیگر هر سوژه (زاویه‌ها، کپی) زیر «⋯» است.",
    "فهرست‌هایی که لازم ندارید را در ⚙ تنظیمات بردارید.",
  ],
};
async function showWhatsNew() {
  const box = document.getElementById("whatsnew");
  const version = chrome.runtime.getManifest().version;
  const { newsVersionSeen, newsSeen } = await chrome.storage.local.get(["newsVersionSeen", "newsSeen"]).catch(() => ({}));
  const seen = () => chrome.storage.local.set({ newsVersionSeen: version }).catch(() => {});
  if (newsVersionSeen === version || !WHATS_NEW[version] || (!newsVersionSeen && !newsSeen?.started)) {
    box.hidden = true;
    if (newsVersionSeen !== version) seen();
    return;
  }
  box.hidden = false;
  box.innerHTML = `<strong>در این نسخه (${esc(version)}) چه چیزی تازه است</strong><ul>${WHATS_NEW[version].map((line) => `<li>${esc(line)}</li>`).join("")}</ul>
    <button class="btn ghost small" type="button" id="whatsnew-ok">فهمیدم</button>`;
  document.getElementById("whatsnew-ok").onclick = () => { box.hidden = true; seen(); };
}

// «لحن برند سایت» in the WordPress plugin's settings (its includes/voice.php): a Markdown guide to the site's own style, one
// for the site, which the plugin sends with every story to write. JetSEO makes it from the site's posts, on the owner's
// credits, and an editor may change it or write it by hand; the others read it. Its part «## واژه‌نامه» is the newsroom's own
// words: the plugin reads its lines (jetseo_news_glossary), looks for them before a post is published, and keeps them when
// the guide is made again.
const GLOSSARY = "## واژه‌نامه\n- به‌جای «…» بنویس «…»\n- ننویس: «…»، «…»";
async function showVoice(card) {
  if (!window.newsWordPress?.voice || !state?.writing) return;
  let v = await window.newsWordPress.voice();
  if (!card.isConnected || v.text == null) return;
  card.innerHTML = `<h3>لحن برند سایت</h3>
    <p class="muted" style="margin:0">جت‌سئو آخرین نوشته‌های منتشرشده همین سایت را می‌خواند و راهنمای لحن آن را می‌نویسد: خطاب به خواننده، تیتر، لید، واژه‌ها و نکات برند. «جت‌سئو بنویسد» خبرهای تازه را با همین راهنما می‌نویسد. برای همه کاربران این سایت یکی است. در بخش «واژه‌نامه» بنویسید به‌جای چه واژه‌ای چه بیاید و کدام واژه‌ها ممنوع است؛ پیش از انتشار هم در ویرایشگر وردپرس بررسی می‌شود و با ساختن دوباره پاک نمی‌شود.</p>
    <textarea id="voice-text" dir="auto" rows="10" maxlength="6000" aria-label="راهنمای لحن برند" placeholder="هنوز راهنمایی نیست. آن را از نوشته‌های سایت بسازید یا خودتان بنویسید."></textarea>
    <p class="muted" id="voice-note" role="status" style="margin:0"></p>
    <div class="actions"><button class="btn small" type="button" id="voice-build"></button>
      <button class="btn ghost small" type="button" id="voice-words">واژه‌نامه</button>
      <button class="btn ghost small" type="button" id="voice-file">فایل md</button></div>`;
  card.hidden = false;
  const [text, note, build, words, file] = ["text", "note", "build", "words", "file"].map((id) => document.getElementById(`voice-${id}`));
  const { maxCredits, left, quotaLeft } = state.writing;
  const short = left != null && left < maxCredits;
  // what a run costs stays in sight beside why the last one failed
  const hint = () => {
    if (v.running) return "جت‌سئو نوشته‌های سایت را می‌خواند؛ یکی دو دقیقه طول می‌کشد و می‌توانید این صفحه را ببندید.";
    if (!v.can) return "لحن برند را دبیر یا مدیر سایت تغییر می‌دهد.";
    const cost = quotaLeft > 0 ? `هر ساختن یکی از خبرهای سهمیه ماهانه تیم را کم می‌کند (${fa(quotaLeft)} مانده است)؛ اگر سهمیه تمام شده باشد، حداکثر ${fa(maxCredits)} اعتبار.` : `هر ساختن حداکثر ${fa(maxCredits)} اعتبار از حساب صاحب اشتراک کم می‌کند${short ? `، و از سقف این ماه شما ${fa(left)} اعتبار مانده است` : ""}.`;
    return [v.error, cost, "تغییر خودتان رایگان است و همان لحظه ذخیره می‌شود؛ متن خالی یعنی لحن خبری معمولی."].filter(Boolean).join(" ");
  };
  const draw = () => {
    text.value = v.text;
    text.readOnly = !v.can || v.running;
    build.hidden = !v.can;
    words.hidden = !v.can || v.running;
    build.disabled = v.running || short;
    build.textContent = v.running ? "در حال ساختن…" : v.text ? "ساختن دوباره از نوشته‌ها" : "ساختن از نوشته‌های سایت";
    delete build.dataset.sure;
    file.hidden = !v.text;
    note.textContent = hint();
  };
  // false when the plugin did not answer with the voice: said, and what is on the page stays
  const ask = async (op, value) => {
    const answer = await window.newsWordPress.voice(op, value);
    if (answer.text == null) { toast(answer.message || "پاسخی نیامد؛ دوباره امتحان کنید."); return false; }
    v = answer;
    return true;
  };
  const follow = async () => {
    while (v.running && card.isConnected) {
      await new Promise((r) => setTimeout(r, 5000));
      if (!card.isConnected) return;
      const answer = await window.newsWordPress.voice();
      if (answer.text != null) v = answer;
    }
    draw();
  };
  // a click on a button comes right after the change of the text it left: one after the other
  let saving = Promise.resolve();
  text.onchange = () => { saving = ask("save", text.value).then((ok) => { if (ok) { draw(); toast("ذخیره شد."); } }); };
  build.onclick = async () => {
    await saving;
    // a guide edited by hand is not replaced by one click
    if (v.text && !build.dataset.sure) {
      build.dataset.sure = "1";
      build.textContent = "متن فعلی عوض می‌شود؛ بساز";
      return;
    }
    build.disabled = true;
    await ask("build");
    draw();
    if (v.running) follow();
  };
  // to the glossary, made ready to fill in when there is none; it is saved with what is typed there
  words.onclick = async () => {
    await saving;
    if (!/^#{1,3}[ \t]*واژه[\u200c ]?نامه/m.test(text.value)) text.value = `${text.value.trim()}\n\n${GLOSSARY}`.trim();
    const at = text.value.search(/^#{1,3}[ \t]*واژه[\u200c ]?نامه/m);
    const blank = text.value.indexOf("…", at);
    text.focus();
    if (blank < 0) text.setSelectionRange(at, at); else text.setSelectionRange(blank, blank + 1);
  };
  file.onclick = async () => { await saving; saveFile(new Blob([v.text], { type: "text/markdown" }), "لحن برند", "md"); };
  draw();
  if (v.running) follow();
}

// the hours of «ساعت سکوت»
const hourOptions = (current) => Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === current ? "selected" : ""}>${fa(h)}</option>`).join("");

async function showSettings() {
  const prefs = await newsPrefs();
  const owner = state?.access?.role === "owner";
  // The three lists of words, each word a chip with its ×; a new one is typed and added with Enter. Nothing is written
  // with commas, and nothing waits for a «ذخیره» button: every change on this page is saved as it is made.
  const words = { watch: [...prefs.watch], excluded: [...prefs.excluded], muted: [...prefs.muted] };
  const wordsField = (key, title, text, placeholder, ltr = false) => `<div class="words" data-words="${key}">
      <label for="w-${key}"><b>${title}</b></label>
      <p class="muted" style="margin:0">${text}</p>
      <div class="chips"></div>
      <div class="add"><input id="w-${key}" type="text" placeholder="${placeholder}"${ltr ? ` dir="ltr"` : ""} /><button class="btn ghost small" type="button">افزودن</button></div></div>`;
  main.innerHTML = `${state?.access ? `<section class="card">
      <h3>نقش من</h3>
      <p class="muted" style="margin:0">نقش فقط تعیین می‌کند کدام فهرست‌ها را ببینید؛ با عوض کردنش فهرست‌های پایین هم عوض می‌شوند. «همه امکانات» چیزی را برنمی‌دارد.</p>
      <div class="role-list">${roleButtons(prefs.role)}</div>
    </section>` : ""}
    <section class="card" id="voice" hidden></section>
    <section class="card">
      <h3>کلمه‌ها و منابع من</h3>
      <p class="muted" style="margin:0">فقط برای خودتان. فیلترهای تیم (برای همه اعضا) در پنل جت‌سئو هستند${owner ? `: <a href="${safeUrl((state?.panelUrl ?? "") + "?tab=filters")}" target="_blank" rel="noopener">فیلترهای تیم</a>` : ""}.</p>
      ${wordsField("watch", "کلمه‌هایی که دنبال می‌کنم", `سوژه‌ای که یکی از این‌ها در تیترش باشد برچسب می‌گیرد و هشدار می‌دهد. کلمه لاتین (مثل <span dir="ltr">OpenAI</span>) در «رسانه‌های خارجی» هم کار می‌کند.`, "مثلاً: یارانه")}
      <label class="row"><input type="checkbox" id="watchOnly" ${prefs.watchOnly ? "checked" : ""}/> فقط سوژه‌های همین کلمه‌ها را نشان بده</label>
      <p class="muted" style="margin:0">با این تیک، فهرست‌های سوژه و داشبورد فقط سوژه‌هایی را می‌آورند که یکی از کلمه‌های شما (یا تیم) در تیترشان هست. ترندها و «مطالب ما» تغییر نمی‌کنند.</p>
      ${wordsField("excluded", "کلمه‌هایی که نمی‌خواهم ببینم", "سوژه‌ای که یکی از این‌ها در تیترش باشد نشان داده نمی‌شود.", "مثلاً: فال")}
      ${wordsField("muted", "سایت‌هایی که نمی‌خواهم ببینم", "خبرهای این سایت‌ها در فهرست‌های شما نمی‌آید. از روی هر خبر هم می‌شود: «جزئیات»، سپس «نشان نده».", "example.ir", true)}
      ${offeredTopics().length > 1 ? `<fieldset class="topics-pick"><legend>موضوع‌های من (میز شما در تحریریه؛ هیچ = همه${state.teamTopics?.length ? " موضوع‌های تیم" : ""})</legend>
        ${offeredTopics().map((t) => `<label class="row"><input type="checkbox" name="topic" value="${esc(t.key)}" ${prefs.topics.includes(t.key) ? "checked" : ""}/> ${esc(t.name)}</label>`).join("")}
        <p class="muted" style="margin:0">فهرست‌ها فقط همین موضوع‌ها را نشان می‌دهند. سوژه‌ای با کلیدواژه تحت نظر، از هر موضوعی باشد، در «سوژه‌های داغ ← کلیدواژه‌های من» و داشبورد می‌آید و هشدار می‌دهد.</p></fieldset>` : ""}
    </section>
    <section class="card">
      <h3>فهرست‌ها</h3>
      <p class="muted" style="margin:0">فهرست‌هایی که به کارتان نمی‌آید را بردارید تا بالای صفحه خلوت شود. داشبورد همیشه هست.</p>
      <div class="picks">${Object.keys(TAB_NAMES).filter((t) => t !== "dash" && (t === "writes" ? hasWrites() : (state?.access || FREE_TABS.includes(t)) && (t !== "global" || "foreignNews" in (state ?? {}))))
        .map((t) => `<label class="row"><input type="checkbox" name="showtab" value="${t}" ${prefs.hiddenTabs.includes(t) ? "" : "checked"}/> ${TAB_NAMES[t]}</label>`).join("")}</div>
    </section>
    <section class="card">
      <h3>کارت‌های داشبورد</h3>
      <p class="muted" style="margin:0">کارت‌هایی که در «امروز» نمی‌خواهید ببینید را بردارید. کارت فهرستی که بالا برداشته‌اید خودش نمی‌آید.</p>
      <div class="picks cards">${DASH_CARDS.filter((c) => state?.access || c.free)
        .map((c) => `<label class="row"${c.title ? ` title="${c.title}"` : ""}><input type="checkbox" name="showcard" value="${c.id}" ${prefs.hiddenCards.includes(c.id) ? "" : "checked"}/> ${c.name}</label>`).join("")}</div>
    </section>
    <section class="card">
      <h3>هشدارها</h3>
      <label class="row"><input type="checkbox" id="notifyGap" ${prefs.notifyGap ? "checked" : ""}/> سوژه‌ای که رقبا زده‌اند و ما نه</label>
      <label class="row"><input type="checkbox" id="notifyWatch" ${prefs.notifyWatch ? "checked" : ""}/> سوژه‌ای با کلیدواژه تحت نظر (تیم یا خودم)</label>
      <label class="row"><input type="checkbox" id="notifyUnclaimed" ${prefs.notifyUnclaimed ?? owner ? "checked" : ""}/> سوژه بی‌صاحب: سوژه‌ای که رقبا زده‌اند یا کلمه‌ای که دنبال می‌کنید در آن هست و بعد از ${fa(UNCLAIMED_MINUTES)} دقیقه هنوز کسی «من می‌نویسم» نزده (برای سردبیر و دبیر)</label>
      <label class="row"><input type="checkbox" id="notifySocial" ${prefs.notifySocial ? "checked" : ""}/> شبکه‌های اجتماعی: سوژه‌ای که دست‌کم ${fa(SOCIAL_HOT_CHANNELS)} کانال گفته‌اند و هنوز هیچ سایتی نه، یا ویدئویی با کلیدواژه تحت نظر</label>
      <label class="row">ساعت سکوت: از
        <select id="quietFrom" aria-label="شروع ساعت سکوت"><option value="">خاموش</option>${hourOptions(prefs.quietFrom)}</select> تا
        <select id="quietTo" aria-label="پایان ساعت سکوت">${hourOptions(prefs.quietTo ?? 7)}</select></label>
      <label class="row">خلاصه صبح، ساعت
        <select id="briefHour" aria-label="ساعت خلاصه صبح"><option value="">خاموش</option>${hourOptions(prefs.briefHour)}</select></label>
      <p class="muted" style="margin:0">هر روز یک اعلان با سه ردیف اول «برنامه نوشتن امروز» و مناسبت فردا. اگر رایانه آن ساعت خاموش باشد، تا چهار ساعت بعد می‌آید.</p>
      <p class="muted" style="margin:0">در ساعت سکوت (به ساعت همین رایانه) اعلانی نمی‌آید و آنچه در آن فاصله آمده بعداً هم اعلان نمی‌شود؛ عدد روی آیکون و فهرست‌ها سر جایشان‌اند.<span class="chrome-only"> اعلانِ یک سوژه دکمه «من می‌نویسم» دارد.</span></p>
      <p class="muted" style="margin:0">هر ۵ دقیقه بررسی می‌شود، تا وقتی <span class="chrome-only">کروم</span><span class="host-only">یکی از صفحه‌های پیشخوان وردپرس</span> باز است.</p>
    </section>
    <section class="card">
      <h3>راهنمای دکمه‌ها</h3>
      <ul class="list legend-list">
        <li><b>برچسب‌های رنگی</b> (مثل <span class="badge new" title="سایت‌هایی که تازه به این سوژه پیوسته‌اند؛ یعنی دارد داغ می‌شود">۳ منبع تازه</span>): روی هرکدام بزنید تا همان‌جا بگوید یعنی چه.</li>
        <li><b>من می‌نویسم</b> به تیم می‌گوید این سوژه با شماست تا دو نفر یک خبر را ننویسند؛ <b>منصرف شدم</b> آن را آزاد می‌کند.</li>
        <li><b>مردم چه می‌پرسند؟</b> چیزهایی که مخاطب همراه این سوژه در گوگل جستجو می‌کند؛ ایده تیتر و میان‌تیتر.</li>
        <li><b>نوشتن با هوش مصنوعی</b> دو راه دارد. «جت‌سئو بنویسد»: جت‌سئو متن منابع را می‌خواند و خبر را می‌نویسد (با اعتبار حساب صاحب اشتراک)؛ نتیجه در «نوشته‌های من» است. «کپی متن آماده»: متنی کپی می‌شود که در ChatGPT یا هر دستیار دیگری می‌چسبانید؛ دستیار خبرها را می‌خواند و سه تیتر، لید و متن مطلب می‌نویسد. متن با سوژه جور می‌شود: روی سوژه‌ای که «در سایت شما» هست می‌گوید چه چیزی به مطلبتان اضافه یا اصلاح شود (نشانی یا متن مطلب خودتان را در جای مشخص‌شده بگذارید)؛ در «رقبا زده‌اند، ما نه» زاویه‌ای می‌خواهد که رقبا نگفته‌اند؛ و در «رسانه‌های خارجی» از خبرهای انگلیسی مطلب فارسی. اگر اول «مردم چه می‌پرسند؟» را بزنید، آن پرسش‌ها هم در متن می‌آیند.</li>
        <li>بعد از کپی (جز روی سوژه‌ای که «در سایت شما» هست)، زیر کارت سه خروجی دیگر برای همان سوژه می‌آید: <b>پست تلگرام</b>، <b>گوگل دیسکاور</b> (تیتر و توضیح) و <b>پرسش و پاسخ</b>.</li>
        <li><b>جزئیات</b> زیر هر سوژه: تیتر همه منابع، «دنبال کن» برای یک کلمه از آن خبر، و «نشان نده» برای سایتی که نمی‌خواهید ببینید.</li>
        <li><b>ذخیره در اکسل</b> (بالای صفحه) فهرستی را که می‌بینید به صورت فایل ذخیره می‌کند.</li>
      </ul>
    </section>
    <section class="card">
      <h3>میانبرها</h3>
      <p class="muted" style="margin:0">باز کردن جت‌سئو نیوز: <kbd id="shortcut">Alt+Shift+N</kbd><span class="chrome-only"> (<a href="#" id="shortcuts">تغییر</a>).
        روی صفحه یا لینکِ خبرهای سایت خودتان راست‌کلیک کنید: «بررسی سئوی این خبر».</span><span class="host-only"> در هر صفحه پیشخوان.
        «بررسی سئوی خبر» زیر هر نوشته منتشرشده در «همه نوشته‌ها» هم هست، و در نوار بالای خود خبر در سایت.</span></p>
      <p class="muted" style="margin:0">در فهرست سوژه‌ها: <kbd>J</kbd> سوژه بعدی، <kbd>K</kbd> سوژه قبلی، <kbd>Enter</kbd> باز کردن خبر، <kbd>W</kbd> «من می‌نویسم» یا «منصرف شدم»، <kbd>/</kbd> جستجو در تیترها. با صفحه‌کلید فارسی هم همان کلیدها کار می‌کنند.</p>
    </section>
    <section class="card">
      <h3>حساب</h3>
      <p style="margin:0">${esc(state?.user?.name)} · <a href="#" id="signout">خروج از حساب</a></p>
    </section>`;
  showVoice(document.getElementById("voice"));
  document.getElementById("signout").onclick = async (e) => {
    e.preventDefault();
    await newsSignOut();
    tab = "dash";
    signedOut();
  };
  // the shortcut actually set: the user may have changed it, and Chrome leaves the suggested one unset on a conflict
  chrome.commands.getAll().then((commands) => {
    document.getElementById("shortcut").textContent = commands.find((c) => c.name === "_execute_action")?.shortcut || "تعریف نشده";
  }).catch(() => {});
  // chrome:// pages open only through the tabs API
  document.getElementById("shortcuts").onclick = (e) => { e.preventDefault(); chrome.tabs.create({ url: "chrome://extensions/shortcuts" }); };

  // Every change is saved as it is made, the whole page at once, and «ذخیره شد» says so.
  const save = async () => {
    const quietFrom = document.getElementById("quietFrom").value;
    await saveNewsPrefs({
      ...words,
      watchOnly: document.getElementById("watchOnly").checked,
      ...(offeredTopics().length > 1 ? { topics: [...document.querySelectorAll("input[name=topic]:checked")].map((c) => c.value) } : {}),
      notifyGap: document.getElementById("notifyGap").checked,
      notifyWatch: document.getElementById("notifyWatch").checked,
      notifySocial: document.getElementById("notifySocial").checked,
      notifyUnclaimed: document.getElementById("notifyUnclaimed").checked,
      quietFrom: quietFrom === "" ? null : +quietFrom,
      quietTo: +document.getElementById("quietTo").value,
      briefHour: document.getElementById("briefHour").value === "" ? null : +document.getElementById("briefHour").value,
      hiddenTabs: [...document.querySelectorAll("input[name=showtab]:not(:checked)")].map((c) => c.value),
      hiddenCards: [...document.querySelectorAll("input[name=showcard]:not(:checked)")].map((c) => c.value),
    });
    hiddenTabs = (await newsPrefs()).hiddenTabs;
    renderNav();
    toast("ذخیره شد.");
  };
  for (const input of main.querySelectorAll("input[type=checkbox], select")) input.onchange = save;

  // a site as the filters compare it: «https://www.Example.ir/news» is «example.ir»
  const siteOf = (d) => d.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
  for (const box of main.querySelectorAll(".words")) {
    const key = box.dataset.words;
    const input = box.querySelector("input");
    const tidy = key === "muted" ? siteOf : (w) => w;
    const draw = () => {
      box.querySelector(".chips").innerHTML = words[key].length ? words[key].map((w, n) =>
        `<span class="chip word"${key === "muted" ? ` dir="ltr"` : ""}>${esc(w)}<button type="button" data-drop="${n}" aria-label="حذف ${esc(w)}" title="حذف">×</button></span>`).join("")
        : `<span class="muted">هنوز چیزی اضافه نکرده‌اید.</span>`;
    };
    // several at once, pasted with commas or lines, are taken too
    const add = () => {
      const fresh = input.value.split(/[,،\n]/).map((x) => tidy(x.trim())).filter(Boolean);
      if (!fresh.length) return input.focus();
      const all = [...new Set([...words[key], ...fresh])];
      words[key] = all.slice(0, WORDS_MAX);
      input.value = "";
      draw();
      // save's «ذخیره شد» comes after its await, so it would cover this: said once the save is done
      save().then(() => { if (all.length > WORDS_MAX) toast(`این فهرست بیش از ${fa(WORDS_MAX)} مورد نمی‌گیرد؛ بقیه اضافه نشد.`); });
    };
    box.querySelector(".add button").onclick = add;
    input.onkeydown = (e) => { if (e.key === "Enter") add(); };
    box.querySelector(".chips").onclick = (e) => {
      const drop = e.target.closest("[data-drop]");
      if (!drop) return;
      words[key].splice(+drop.dataset.drop, 1);
      draw();
      save();
      input.focus();
    };
    draw();
  }

  // a new role sets the lists again, and the page is drawn with them
  const roles = main.querySelector(".role-list");
  if (roles) roles.onclick = async (e) => {
    const key = e.target.closest("[data-role]")?.dataset.role;
    if (!key) return;
    await chooseRole(key);
    show("settings");
    toast(`نقش «${ROLES[key].name}» انتخاب شد؛ فهرست‌ها عوض شدند.`);
  };
}

// the background tells the panel when the sign-in hand-off finished, and where a click sent the app (before state,
// start() takes it)
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "news-account") start();
  if (message?.type === "news-go" && state) {
    // the background has just read a story the kept lists may not have yet
    newsForget(NEWS_MARKED);
    takeGo();
  }
});

// the gap count from the background's last round, until the tab is opened
chrome.action.getBadgeText({}).then((text) => {
  gapBadge = tab === "gap" ? 0 : parseInt(text, 10) || 0;
  renderNav();
});

start();
// The 3-minute refresh of the module's lists.
function refresh() {
  // Not while the page is hidden: a full page left in a tab behind others all day would ask CoreApi for the dashboard's
  // nine lists every 3 minutes for nobody. It is drawn again as soon as it is in sight, if stale.
  if (document.hidden || Date.now() - shownAt < REFRESH_MS) return;
  if (!state?.access || !["dash", "topics", "gap"].includes(tab)) return;
  // not while the user types in a field: the redraw would take the focus
  if (document.activeElement?.matches("input, textarea, select")) return;
  // nor while the answers of «مردم چه می‌پرسند؟» are open on a card: the redraw would take them away. The other outputs
  // of a prompt (.formats) do not hold it back: copying a prompt is what a card is for, and the list would stop
  // refreshing after the first one; they come back with the next copy. The open box of «نوشتن با هوش مصنوعی» holds it too:
  // it says what a run costs, and must not go from under the click that starts one.
  if (main.querySelector(".angles:not(:empty), .roles, .write-box")) return;
  show(tab);
}
// looked at every minute: a list a click drew again just before a 3-minute tick would otherwise wait for the next one
setInterval(refresh, 60 * 1000);
document.addEventListener("visibilitychange", refresh);
