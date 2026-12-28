chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(
    [
      "siteLimits",
      "focusMode",
      "aggregateLimit",
      "exceptionTabs",
      "sectionRules",
      "adBlockEnabled",
      "domainUsage",
      "breakLock",
      "lastBreakMinutes",
      "pomodoroState",
      "pomodoroSettings",
      "pomodoroStats",
      "pieGate",
      "scrollNudgeEnabled",
      "cooldownRules",
      "cooldownState",
    ],
    (data) => {
      if (!data.siteLimits) chrome.storage.local.set({ siteLimits: {} });
      if (!data.cooldownRules) chrome.storage.local.set({ cooldownRules: {} });
      if (!data.cooldownState) chrome.storage.local.set({ cooldownState: {} });
      if (!data.focusMode) chrome.storage.local.set({ focusMode: { active: false } });
      if (data.aggregateLimit === undefined) chrome.storage.local.set({ aggregateLimit: null });
      if (!data.exceptionTabs) chrome.storage.local.set({ exceptionTabs: [] });
      if (!data.sectionRules) chrome.storage.local.set({ sectionRules: {} });
      if (data.adBlockEnabled === undefined) chrome.storage.local.set({ adBlockEnabled: false });
      if (data.adBlockEnabled) setAdBlockEnabled(true);
      if (!data.domainUsage) chrome.storage.local.set({ domainUsage: {} });
      if (!data.breakLock) chrome.storage.local.set({ breakLock: { active: false } });
      if (!data.lastBreakMinutes) chrome.storage.local.set({ lastBreakMinutes: 10 });
      if (!data.pomodoroState) chrome.storage.local.set({ pomodoroState: { active: false } });
      if (!data.pomodoroSettings) chrome.storage.local.set({ pomodoroSettings: DEFAULT_POMODORO_SETTINGS });
      if (!data.pomodoroStats) chrome.storage.local.set({ pomodoroStats: {} });
      if (!data.pieGate) chrome.storage.local.set({ pieGate: { active: false } });
      if (data.scrollNudgeEnabled === undefined) chrome.storage.local.set({ scrollNudgeEnabled: true });
    }
  );
  checkBreakLockAlarm();
  checkPomodoroAlarm();
  checkCooldownAlarms();
});

chrome.runtime.onStartup.addListener(async () => {
  await checkBreakLockAlarm();
  await checkPomodoroAlarm();
  await checkCooldownAlarms();
});

// Keyboard shortcut (chrome://extensions/shortcuts): one key toggles a break
// on or off, so starting one doesn't require opening the popup at all.
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-break") return;
  const { breakLock, lastBreakMinutes } = await chrome.storage.local.get(["breakLock", "lastBreakMinutes"]);
  if (breakLock && breakLock.active) {
    await cancelBreakLock();
  } else {
    await startBreakLock(lastBreakMinutes || 10);
  }
});

/* ============ Feature E: ad blocking ============ */
/* A curated, best-effort list of well-known ad/tracking domains, blocked via
   Manifest V3's declarativeNetRequest dynamic rules. Only subresource loads
   (scripts, images, iframes, XHR, etc.) are blocked — never a top-level page
   navigation — so visiting an ad-serving domain directly never breaks. Dynamic
   rules persist on their own once set, so this only needs to run when the
   toggle actually changes.

   YouTube specifically needed two more things beyond the generic domain list:
   1. imasdk.googleapis.com — Google's IMA SDK, the actual library YouTube (and
      most other video sites) load to request and play video ads. This was the
      biggest gap: without it, doubleclick.net alone often isn't enough to stop
      an in-stream video ad from firing.
   2. Path-scoped rules on youtube.com itself (api/stats/ads, pagead/,
      ptracking) — these are ad-tracking/request endpoints on YouTube's own
      domain, so they can't go in the domain list (blocking youtube.com
      wholesale would break the site). declarativeNetRequest can match a path
      prefix on a specific domain instead of the whole domain.

   What this still can't do: the ad VIDEO STREAM itself is served from
   googlevideo.com, the same CDN real video content streams from — blocking
   that domain would break YouTube entirely, not just its ads. So for ads that
   do slip through the network layer, content.js also auto-clicks "Skip" the
   instant it appears, or mutes + fast-forwards an unskippable ad to its end. */
const AD_BLOCK_DOMAINS = [
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "adservice.google.com",
  "adnxs.com",
  "taboola.com",
  "outbrain.com",
  "criteo.com",
  "scorecardresearch.com",
  "quantserve.com",
  "moatads.com",
  "adsrvr.org",
  "rubiconproject.com",
  "pubmatic.com",
  "openx.net",
  "casalemedia.com",
  "media.net",
  "bidswitch.net",
  "smartadserver.com",
  "advertising.com",
  "imasdk.googleapis.com",
  "2mdn.net",
  "googletagservices.com",
];
const AD_BLOCK_RESOURCE_TYPES = ["script", "image", "sub_frame", "xmlhttprequest", "media", "font", "ping", "other"];

// Path-scoped — these live on youtube.com itself, so only the specific
// ad-request paths are blocked, never the domain as a whole.
const YOUTUBE_AD_PATH_PATTERNS = ["||youtube.com/api/stats/ads", "||youtube.com/pagead/", "||youtube.com/ptracking"];

function buildAdBlockRules() {
  const domainRules = AD_BLOCK_DOMAINS.map((domain, i) => ({
    id: 9000 + i,
    priority: 1,
    action: { type: "block" },
    condition: { urlFilter: `||${domain}^`, resourceTypes: AD_BLOCK_RESOURCE_TYPES },
  }));
  const pathRules = YOUTUBE_AD_PATH_PATTERNS.map((pattern, i) => ({
    id: 9500 + i,
    priority: 1,
    action: { type: "block" },
    condition: { urlFilter: pattern, resourceTypes: ["xmlhttprequest", "ping", "script", "sub_frame", "other"] },
  }));
  return [...domainRules, ...pathRules];
}

function allAdBlockRuleIds() {
  return [...AD_BLOCK_DOMAINS.map((_, i) => 9000 + i), ...YOUTUBE_AD_PATH_PATTERNS.map((_, i) => 9500 + i)];
}

async function setAdBlockEnabled(enabled) {
  const ruleIds = allAdBlockRuleIds();
  if (enabled) {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: ruleIds, addRules: buildAdBlockRules() });
  } else {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: ruleIds });
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.adBlockEnabled) {
    setAdBlockEnabled(!!changes.adBlockEnabled.newValue);
  }
});

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function getDomain(url) {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "");
  } catch (e) {
    return null;
  }
}

function isExtensionOrInternalUrl(url) {
  if (!url) return true;
  return (
    url.startsWith(chrome.runtime.getURL("")) ||
    url.startsWith("chrome://") ||
    url.startsWith("chrome-extension://")
  );
}

/* ============ Feature B: per-site daily timer ============ */
/* Usage is tracked in SECONDS, but only ever accumulated while the tab is the
   active, visible, focused tab (the content script gates every tick on
   document.hasFocus() + visibilityState — merely having a tab open in the
   background never adds usage). The content script runs its own 1-second
   countdown for a live, decreasing on-screen timer, and periodically reports
   elapsed seconds here via "addUsage" so the real total stays authoritative
   even if the page is closed before the next report. */

/* Site limits share the aggregate daily pool: the aggregate limit can never be set
   below the sum of all individual site limits (enforced in the popup). Any leftover
   room in the aggregate pool (aggregate limit − sum of site limits) is the "buffer"
   available for browsing sites that have no limit of their own. Once time spent on
   those un-listed ("other") sites eats through the buffer, the overage is deducted
   equally from every listed site's remaining time — so the shared pool can never be
   exceeded no matter how the time is split between listed and un-listed sites. */

async function computeSiteRemaining(domain) {
  const { siteLimits = {}, usage = {}, aggregateLimit, aggregateUsage = {} } =
    await chrome.storage.local.get(["siteLimits", "usage", "aggregateLimit", "aggregateUsage"]);

  if (!(domain in siteLimits)) return null;

  const day = todayKey();
  const dayUsage = usage[day] || {};
  const ownLimitSeconds = siteLimits[domain] * 60;
  const ownUsedSeconds = dayUsage[domain] || 0;

  let overage = 0;
  if (aggregateLimit) {
    const aggregateLimitSeconds = aggregateLimit * 60;
    let sumSiteLimitsSeconds = 0;
    for (const d in siteLimits) sumSiteLimitsSeconds += siteLimits[d] * 60;
    const buffer = Math.max(aggregateLimitSeconds - sumSiteLimitsSeconds, 0);

    let totalTrackedUsedToday = 0;
    for (const d in siteLimits) totalTrackedUsedToday += dayUsage[d] || 0;
    const aggUsedToday = aggregateUsage[day] || 0;
    const unmentionedUsed = Math.max(aggUsedToday - totalTrackedUsedToday, 0);
    overage = Math.max(unmentionedUsed - buffer, 0);
  }

  const remainingSeconds = Math.max(ownLimitSeconds - ownUsedSeconds - overage, 0);
  return { limitSeconds: ownLimitSeconds, usedSeconds: ownUsedSeconds, remainingSeconds, overage };
}

/* Re-checks every listed site against the shared pool (called whenever aggregate
   usage changes) and blocks any open tab whose site has been pushed to zero by
   overage from un-listed browsing, even if that tab itself wasn't the one active. */
async function checkAndBlockOverLimitSites() {
  const { siteLimits = {} } = await chrome.storage.local.get("siteLimits");
  const domains = Object.keys(siteLimits);
  if (domains.length === 0) return;

  const tabs = await chrome.tabs.query({});
  for (const domain of domains) {
    const result = await computeSiteRemaining(domain);
    if (!result || result.remainingSeconds > 0) continue;
    for (const t of tabs) {
      if (!t.id || isExtensionOrInternalUrl(t.url)) continue;
      if (getDomain(t.url) === domain) {
        chrome.tabs.update(t.id, {
          url: chrome.runtime.getURL("blocked.html") + `?domain=${encodeURIComponent(domain)}&reason=limit`,
        });
      }
    }
  }
}

/* ============ Feature C: aggregate daily timer (all tabs, all sites combined) ============ */
/* Tracks total active browsing time per day across every tab/site, independent of
   the per-site limits above. Once the daily allowance is used up, every open tab
   (and any new tab) is redirected to the blocked page until the next day or until
   the limit is raised/removed in the popup. Domains on the exception list never
   count against this pool and are never blocked by it. */

async function getAggregateStatus(domain) {
  const { aggregateLimit, aggregateUsage = {}, exceptionTabs = [] } = await chrome.storage.local.get([
    "aggregateLimit",
    "aggregateUsage",
    "exceptionTabs",
  ]);
  const day = todayKey();

  if (domain && exceptionTabs.includes(domain)) {
    return { enabled: false, exempt: true, usedSeconds: aggregateUsage[day] || 0 };
  }
  if (!aggregateLimit) {
    return { enabled: false, usedSeconds: aggregateUsage[day] || 0 };
  }
  const limitSeconds = aggregateLimit * 60;
  const remainingSeconds = Math.max(limitSeconds - (aggregateUsage[day] || 0), 0);
  return { enabled: true, limitSeconds, usedSeconds: aggregateUsage[day] || 0, remainingSeconds };
}

async function blockAllTabsForAggregate() {
  const { exceptionTabs = [] } = await chrome.storage.local.get("exceptionTabs");
  const tabs = await chrome.tabs.query({});
  const blockedUrl = chrome.runtime.getURL("blocked.html") + "?reason=aggregate";
  for (const t of tabs) {
    if (!t.id || isExtensionOrInternalUrl(t.url)) continue;
    if (exceptionTabs.includes(getDomain(t.url))) continue;
    chrome.tabs.update(t.id, { url: blockedUrl });
  }
}

/* Applies to every tab — whether its site carries its own limit, sits on the
   exception list, or is neither — so the aggregate cap is enforced regardless of
   what page is open. Only exception-listed domains are skipped. */
async function enforceAggregateOnTab(tabId, url) {
  if (isExtensionOrInternalUrl(url)) return false;
  const domain = getDomain(url);
  const { exceptionTabs = [] } = await chrome.storage.local.get("exceptionTabs");
  if (domain && exceptionTabs.includes(domain)) return false;

  const status = await getAggregateStatus();
  if (status.enabled && status.remainingSeconds <= 0) {
    chrome.tabs.update(tabId, { url: chrome.runtime.getURL("blocked.html") + "?reason=aggregate" });
    return true;
  }
  return false;
}

/* ============ Feature D: section rules (block, hide, or time-limit one part of a site) ============ */
/* A rule matches a domain + a URL-path prefix (e.g. youtube.com + "/shorts").
   mode "block" redirects the instant that path is visited — no timer involved.
   mode "remove" additionally ships CSS selectors that the content script uses to
   hide the section's own nav links/buttons everywhere on the site, so there's
   nothing to click in the first place; visiting the path directly still redirects
   away as a fallback, same as "block".
   mode "timer" behaves like a mini site-limit scoped to just that path, tracked
   in sectionUsage, and — same as every other timer here — only accumulates while
   the tab is actually the active, focused, visible one. */

async function getSectionRulesForDomain(domain) {
  const { sectionRules = {} } = await chrome.storage.local.get("sectionRules");
  return Object.values(sectionRules).filter((r) => r.domain === domain);
}

/* ============ Feature F: total Chrome time tracker (every domain, tab-wise) ============ */
/* Unlike siteLimits/usage above (which only exist for domains you've explicitly
   capped), domainUsage records active time for EVERY domain you visit, all the
   time — so the popup's Time Tracker panel can show where your day actually
   went even for sites you never set a limit on. Same active-tab-only gating as
   every other timer here (see content.js). */
async function addDomainUsage(domain, seconds) {
  if (!domain) return 0;
  const { domainUsage = {} } = await chrome.storage.local.get("domainUsage");
  const day = todayKey();
  domainUsage[day] = domainUsage[day] || {};
  domainUsage[day][domain] = (domainUsage[day][domain] || 0) + seconds;
  await chrome.storage.local.set({ domainUsage });
  return domainUsage[day][domain];
}

/* ============ Feature G: break lock (freeze every tab for a timer) ============ */
/* Honest scope: a Chrome extension cannot lock the operating system/PC — there
   is no such browser API. What this DOES do is lock the browser itself: every
   tab already open freezes in place under an overlay (see content.js) until
   the timer ends, and any brand-new tab or navigation during the break gets
   sent to a full-screen countdown page instead, the same mechanism Focus Mode
   already uses to keep a tab pinned. */

async function startBreakLock(minutes) {
  const endsAt = Date.now() + minutes * 60 * 1000;
  await chrome.storage.local.set({ breakLock: { active: true, minutes, endsAt }, lastBreakMinutes: minutes });
  await chrome.alarms.create("breakLockEnd", { when: endsAt });
  // Tabs already open freeze themselves via content.js reacting to the storage
  // change above (see the break-overlay code in content.js) — nothing here
  // navigates them away, so whatever was on the page/unsaved stays exactly as
  // it was. Only brand-new tabs and fresh navigations get redirected (below),
  // since those have no existing work to preserve.
  try {
    chrome.notifications.create("fl-break-start", {
      type: "basic",
      iconUrl: "icons/icon-128.png",
      title: "Focus Lock — tabs on ice 🧊",
      message: `Every tab frozen for ${minutes} min — go touch grass bestie 🌿`,
    });
  } catch (e) {}
}

async function cancelBreakLock() {
  await chrome.storage.local.set({ breakLock: { active: false } });
  await chrome.alarms.clear("breakLockEnd");
}

async function checkBreakLockAlarm() {
  const { breakLock } = await chrome.storage.local.get("breakLock");
  if (breakLock && breakLock.active) {
    if (breakLock.endsAt <= Date.now()) {
      await cancelBreakLock();
    } else {
      await chrome.alarms.create("breakLockEnd", { when: breakLock.endsAt });
    }
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "breakLockEnd") {
    await chrome.storage.local.set({ breakLock: { active: false } });
    try {
      chrome.notifications.create("fl-break-end", {
        type: "basic",
        iconUrl: "icons/icon-128.png",
        title: "Focus Lock — break's over, welcome back 🌱",
        message: "Tabs are unfrozen. Hope you touched some grass fr 🫡",
      });
    } catch (e) {}
  }

  if (alarm.name === "pomodoroPhaseEnd") {
    await advancePomodoroPhase();
  }

  if (alarm.name.startsWith("cooldownEnd:")) {
    const domain = alarm.name.slice("cooldownEnd:".length);
    await endCooldownLockout(domain);
  }
});

/* ============ Feature H: Pomodoro timer (custom work/break cycles) ============ */
/* Runs off one alarm ("pomodoroPhaseEnd") the same way break lock runs off
   "breakLockEnd" above — the alarm fires once per phase, advances the state
   machine, and reschedules itself for whatever phase comes next, so the cycle
   keeps going even with the popup and the full-screen pomodoro.html tab both
   closed. Sound/visual feedback is played by whichever Pomodoro UI happens to
   be open at the moment (popup panel and/or the full-screen page), same
   division of labor as the break timer's lock.html. A chrome.notifications
   alert also fires on every transition so a phase change is never silent even
   with nothing open at all. */

const DEFAULT_POMODORO_SETTINGS = {
  workMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
  soundEnabled: true,
};

const POMODORO_PHASE_LABELS = { work: "Focus session", short: "Short break", long: "Long break" };
const POMODORO_PHASE_SETTINGS_KEY = { work: "workMinutes", short: "shortBreakMinutes", long: "longBreakMinutes" };

function pomodoroPhaseMinutes(settings, phase) {
  const raw = settings[POMODORO_PHASE_SETTINGS_KEY[phase]];
  return raw && raw > 0 ? raw : DEFAULT_POMODORO_SETTINGS[POMODORO_PHASE_SETTINGS_KEY[phase]];
}

function notifyPomodoro(id, title, message) {
  try {
    chrome.notifications.create(id, { type: "basic", iconUrl: "icons/icon-128.png", title, message });
  } catch (e) {}
}

async function startPomodoro(rawSettings) {
  const settings = { ...DEFAULT_POMODORO_SETTINGS, ...rawSettings };
  await chrome.storage.local.set({ pomodoroSettings: settings });

  const phase = "work";
  const minutes = pomodoroPhaseMinutes(settings, phase);
  const endsAt = Date.now() + minutes * 60 * 1000;
  const pomodoroState = {
    active: true,
    paused: false,
    phase,
    phaseMinutes: minutes,
    endsAt,
    remainingMs: null,
    cyclesDone: 0,
  };
  await chrome.storage.local.set({ pomodoroState });
  await chrome.alarms.create("pomodoroPhaseEnd", { when: endsAt });
  notifyPomodoro(
    "fl-pomo-start",
    "Focus Lock — locked in 🔒",
    `Focus session started: ${minutes} min. No scrolling, main character mode 💅`
  );
}

async function pausePomodoro() {
  const { pomodoroState } = await chrome.storage.local.get("pomodoroState");
  if (!pomodoroState || !pomodoroState.active || pomodoroState.paused) return;
  const remainingMs = Math.max(pomodoroState.endsAt - Date.now(), 0);
  await chrome.storage.local.set({
    pomodoroState: { ...pomodoroState, paused: true, remainingMs, endsAt: null },
  });
  await chrome.alarms.clear("pomodoroPhaseEnd");
}

async function resumePomodoro() {
  const { pomodoroState } = await chrome.storage.local.get("pomodoroState");
  if (!pomodoroState || !pomodoroState.active || !pomodoroState.paused) return;
  const endsAt = Date.now() + Math.max(pomodoroState.remainingMs || 0, 0);
  await chrome.storage.local.set({
    pomodoroState: { ...pomodoroState, paused: false, remainingMs: null, endsAt },
  });
  await chrome.alarms.create("pomodoroPhaseEnd", { when: endsAt });
}

async function stopPomodoro() {
  await chrome.storage.local.set({ pomodoroState: { active: false } });
  await chrome.alarms.clear("pomodoroPhaseEnd");
}

// Fires when a phase's timer completes naturally (via the alarm) or is
// skipped early by the user — both cases move to the next phase the same way.
async function advancePomodoroPhase() {
  const { pomodoroState, pomodoroSettings } = await chrome.storage.local.get(["pomodoroState", "pomodoroSettings"]);
  if (!pomodoroState || !pomodoroState.active) return;
  const settings = { ...DEFAULT_POMODORO_SETTINGS, ...(pomodoroSettings || {}) };

  const finishedPhase = pomodoroState.phase;
  let cyclesDone = pomodoroState.cyclesDone || 0;
  let nextPhase;

  if (finishedPhase === "work") {
    cyclesDone += 1;
    const { pomodoroStats = {} } = await chrome.storage.local.get("pomodoroStats");
    const day = todayKey();
    pomodoroStats[day] = (pomodoroStats[day] || 0) + 1;
    await chrome.storage.local.set({ pomodoroStats });
    nextPhase = cyclesDone % settings.cyclesBeforeLongBreak === 0 ? "long" : "short";
  } else {
    nextPhase = "work";
  }

  const minutes = pomodoroPhaseMinutes(settings, nextPhase);
  const endsAt = Date.now() + minutes * 60 * 1000;
  await chrome.storage.local.set({
    pomodoroState: {
      active: true,
      paused: false,
      phase: nextPhase,
      phaseMinutes: minutes,
      endsAt,
      remainingMs: null,
      cyclesDone,
    },
  });
  await chrome.alarms.create("pomodoroPhaseEnd", { when: endsAt });

  notifyPomodoro(
    `fl-pomo-${nextPhase}-${Date.now()}`,
    `Focus Lock — ${POMODORO_PHASE_LABELS[finishedPhase]} done, slay 🙌`,
    `${POMODORO_PHASE_LABELS[nextPhase]} started: ${minutes} min. Keep the energy up fr 🔥`
  );
}

// Re-arms the alarm on browser/extension restart. If the service worker was
// asleep past the point the phase should have ended, it advances immediately
// instead of leaving a stale, already-expired countdown on screen.
async function checkPomodoroAlarm() {
  const { pomodoroState } = await chrome.storage.local.get("pomodoroState");
  if (!pomodoroState || !pomodoroState.active || pomodoroState.paused) return;
  if (pomodoroState.endsAt <= Date.now()) {
    await advancePomodoroPhase();
  } else {
    await chrome.alarms.create("pomodoroPhaseEnd", { when: pomodoroState.endsAt });
  }
}

/* ============ Feature I: Pie — mandatory-task gate ============ */
/* The idea: before the day's scrolling starts, pick ONE site and a required
   number of minutes. Once locked in, every tab except that site is blocked —
   new tabs and navigations get redirected the same way Feature C (aggregate
   limit) redirects them, and every tab already open gets redirected too, right
   away, since the whole point is removing the option to keep browsing
   elsewhere. Unlike every other timer in this file, there's no fixed end
   time and no alarm — the gate only lifts once enough ACTIVE time has
   actually been spent on the mandatory site, reported the same
   active-tab-only way domainUsage is (see content.js). Same honest scope as
   the rest of Focus Lock: this can't stop someone from disabling the
   extension outright — it works because it's self-imposed, not because it's
   unbreakable. */

function normalizePieDomain(raw) {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
}

function notifyPieGate(id, title, message) {
  try {
    chrome.notifications.create(id, { type: "basic", iconUrl: "icons/icon-128.png", title, message });
  } catch (e) {}
}

async function blockAllTabsForPieGate(domain) {
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) {
    if (!t.id || isExtensionOrInternalUrl(t.url)) continue;
    if (getDomain(t.url) === domain) continue; // the mandatory tab is left alone
    const blockedUrl =
      chrome.runtime.getURL("blocked.html") +
      `?reason=pie-gate&domain=${encodeURIComponent(domain)}&from=${encodeURIComponent(t.url || "")}`;
    chrome.tabs.update(t.id, { url: blockedUrl });
  }
}

async function startPieGate(rawDomain, minutes) {
  const domain = normalizePieDomain(rawDomain);
  const mins = parseFloat(minutes);
  if (!domain || !mins || mins <= 0) return { ok: false };

  const requiredSeconds = Math.round(mins * 60);
  await chrome.storage.local.set({
    pieGate: { active: true, domain, requiredSeconds, usedSeconds: 0, startedAt: Date.now() },
  });
  await blockAllTabsForPieGate(domain);
  notifyPieGate(
    "fl-pie-start",
    "Focus Lock — mandatory task, no skipping 🥧",
    `Every other tab blocked until you've put ${mins} min on ${domain}. Grind first, scroll after 💪`
  );
  return { ok: true };
}

async function cancelPieGate() {
  await chrome.storage.local.set({ pieGate: { active: false } });
}

// Called by content.js as active seconds accumulate on the gate's own domain.
// Returns the fresh status so content.js can update its on-page badge without
// a second round trip.
async function addPieGateUsage(domain, seconds) {
  const { pieGate } = await chrome.storage.local.get("pieGate");
  if (!pieGate || !pieGate.active || pieGate.domain !== domain) {
    return { active: false };
  }
  const usedSeconds = (pieGate.usedSeconds || 0) + seconds;

  if (usedSeconds >= pieGate.requiredSeconds) {
    await chrome.storage.local.set({ pieGate: { active: false } });
    notifyPieGate(
      "fl-pie-unlocked",
      "Focus Lock — you actually did it, slay 🎉",
      `Task done on ${domain} — you earned it fr 🫡 Every tab is open again, go off bestie`
    );
    return { active: false, unlocked: true };
  }

  await chrome.storage.local.set({ pieGate: { ...pieGate, usedSeconds } });
  return { active: true, remainingSeconds: pieGate.requiredSeconds - usedSeconds, usedSeconds, requiredSeconds: pieGate.requiredSeconds };
}

// Same enforcement shape as enforceAggregateOnTab/enforceBreakLockOnTab above —
// checked in the tab listeners below, ahead of the aggregate limit and focus
// mode, since a mandatory task is meant to override the usual daily browsing
// allowance until it's satisfied.
async function enforcePieGateOnTab(tabId, url) {
  if (isExtensionOrInternalUrl(url)) return false;
  const { pieGate } = await chrome.storage.local.get("pieGate");
  if (!pieGate || !pieGate.active) return false;
  const domain = getDomain(url);
  if (domain === pieGate.domain) return false;
  chrome.tabs.update(tabId, {
    url:
      chrome.runtime.getURL("blocked.html") +
      `?reason=pie-gate&domain=${encodeURIComponent(pieGate.domain)}&from=${encodeURIComponent(url || "")}`,
  });
  return true;
}

// Only new tabs and fresh navigations get sent to the lock screen (they carry
// no existing work); tabs already open when the break started stay put and
// freeze in place instead — see content.js.
async function enforceBreakLockOnTab(tabId, url) {
  if (isExtensionOrInternalUrl(url)) return false;
  const { breakLock } = await chrome.storage.local.get("breakLock");
  if (!breakLock || !breakLock.active) return false;
  if (breakLock.endsAt <= Date.now()) {
    await cancelBreakLock();
    return false;
  }
  chrome.tabs.update(tabId, { url: chrome.runtime.getURL("lock.html") });
  return true;
}

/* ============ Feature J: burst sessions (session cap, then locked out) ============ */
/* A different shape from Feature B's daily site limit: instead of one pool that
   resets at midnight, a cooldown rule caps each SITTING at sessionMinutes, then
   locks that domain out entirely for cooldownMinutes before it's usable again —
   Pomodoro-style, but enforced rather than just suggested. The two live side by
   side and stack: a site can carry a daily limit, a cooldown rule, both, or
   neither. Same active-tab-only accumulation as every other timer here (see
   content.js). State is a simple two-phase machine per domain:
     "active"   — a session is running, usedSeconds ticking up toward sessionMinutes
     "cooldown" — locked out, cooldownEndsAt ticking down
   A named per-domain alarm (cooldownEnd:<domain>) flips it back to "active" the
   moment the lockout ends even with every tab closed, the same mechanism
   breakLockEnd uses above. */

function normalizeCooldownDomain(raw) {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
}

// Lazily resolves an expired cooldown back to "active" even if the alarm hasn't
// fired yet (e.g. the service worker was asleep) — every read goes through here
// so stale state is never trusted.
async function getCooldownState(domain) {
  const { cooldownState = {} } = await chrome.storage.local.get("cooldownState");
  const state = cooldownState[domain];
  if (!state) return { phase: "active", usedSeconds: 0, cooldownEndsAt: null };
  if (state.phase === "cooldown" && state.cooldownEndsAt && state.cooldownEndsAt <= Date.now()) {
    return { phase: "active", usedSeconds: 0, cooldownEndsAt: null };
  }
  return state;
}

async function computeCooldownStatus(domain) {
  const { cooldownRules = {} } = await chrome.storage.local.get("cooldownRules");
  const rule = cooldownRules[domain];
  if (!rule) return { tracked: false };

  const state = await getCooldownState(domain);
  const sessionSeconds = rule.sessionMinutes * 60;
  const cooldownSeconds = rule.cooldownMinutes * 60;

  if (state.phase === "cooldown") {
    const remainingCooldownSeconds = Math.max(Math.round((state.cooldownEndsAt - Date.now()) / 1000), 0);
    return {
      tracked: true,
      phase: "cooldown",
      sessionSeconds,
      cooldownSeconds,
      remainingCooldownSeconds,
      cooldownEndsAt: state.cooldownEndsAt,
      usedSeconds: 0,
      remainingSessionSeconds: 0,
    };
  }
  const usedSeconds = state.usedSeconds || 0;
  return {
    tracked: true,
    phase: "active",
    sessionSeconds,
    cooldownSeconds,
    usedSeconds,
    remainingSessionSeconds: Math.max(sessionSeconds - usedSeconds, 0),
    remainingCooldownSeconds: 0,
  };
}

function notifyCooldown(id, title, message) {
  try {
    chrome.notifications.create(id, { type: "basic", iconUrl: "icons/icon-128.png", title, message });
  } catch (e) {}
}

// Redirects every open tab on `domain` to the cooldown block screen right away,
// not just the tab that hit the cap — same sweep pattern as
// checkAndBlockOverLimitSites / blockAllTabsForAggregate above.
async function blockAllTabsForCooldown(domain) {
  const tabs = await chrome.tabs.query({});
  const blockedUrl = chrome.runtime.getURL("blocked.html") + `?domain=${encodeURIComponent(domain)}&reason=cooldown`;
  for (const t of tabs) {
    if (!t.id || isExtensionOrInternalUrl(t.url)) continue;
    if (getDomain(t.url) === domain) chrome.tabs.update(t.id, { url: blockedUrl });
  }
}

async function startCooldownLockout(domain, cooldownMinutes) {
  const cooldownEndsAt = Date.now() + cooldownMinutes * 60 * 1000;
  const { cooldownState = {} } = await chrome.storage.local.get("cooldownState");
  cooldownState[domain] = { phase: "cooldown", usedSeconds: 0, cooldownEndsAt };
  await chrome.storage.local.set({ cooldownState });
  await chrome.alarms.create(`cooldownEnd:${domain}`, { when: cooldownEndsAt });
  await blockAllTabsForCooldown(domain);
  notifyCooldown(
    `fl-cooldown-start-${domain}`,
    "Focus Lock — session's up ⏸️",
    `${domain} is locked for ${cooldownMinutes} min. Back at it after the break 🌱`
  );
}

async function endCooldownLockout(domain) {
  const { cooldownState = {}, cooldownRules = {} } = await chrome.storage.local.get(["cooldownState", "cooldownRules"]);
  if (!cooldownState[domain]) return;
  cooldownState[domain] = { phase: "active", usedSeconds: 0, cooldownEndsAt: null };
  await chrome.storage.local.set({ cooldownState });
  const rule = cooldownRules[domain];
  notifyCooldown(
    `fl-cooldown-end-${domain}`,
    "Focus Lock — you're back in ✅",
    rule ? `${domain} is unlocked — ${rule.sessionMinutes} min session available.` : `${domain} is unlocked again.`
  );
}

// Re-arms any pending cooldownEnd alarms on install/startup, and settles any
// cooldown that already expired while the service worker was asleep — same
// reconciliation shape as checkBreakLockAlarm/checkPomodoroAlarm.
async function checkCooldownAlarms() {
  const { cooldownState = {} } = await chrome.storage.local.get("cooldownState");
  let changed = false;
  for (const domain in cooldownState) {
    const state = cooldownState[domain];
    if (state.phase !== "cooldown" || !state.cooldownEndsAt) continue;
    if (state.cooldownEndsAt <= Date.now()) {
      cooldownState[domain] = { phase: "active", usedSeconds: 0, cooldownEndsAt: null };
      changed = true;
    } else {
      await chrome.alarms.create(`cooldownEnd:${domain}`, { when: state.cooldownEndsAt });
    }
  }
  if (changed) await chrome.storage.local.set({ cooldownState });
}

// Called by content.js as active seconds accumulate on a domain carrying a
// cooldown rule. Flips to "cooldown" and blocks the domain the instant the
// session cap is reached.
async function addCooldownUsage(domain, seconds) {
  const { cooldownRules = {} } = await chrome.storage.local.get("cooldownRules");
  const rule = cooldownRules[domain];
  if (!rule) return { tracked: false };

  const state = await getCooldownState(domain);
  if (state.phase === "cooldown") return computeCooldownStatus(domain); // already locked, nothing to add

  const usedSeconds = (state.usedSeconds || 0) + seconds;
  const sessionSeconds = rule.sessionMinutes * 60;

  if (usedSeconds >= sessionSeconds) {
    await startCooldownLockout(domain, rule.cooldownMinutes);
    return computeCooldownStatus(domain);
  }

  const { cooldownState = {} } = await chrome.storage.local.get("cooldownState");
  cooldownState[domain] = { phase: "active", usedSeconds, cooldownEndsAt: null };
  await chrome.storage.local.set({ cooldownState });
  return {
    tracked: true,
    phase: "active",
    usedSeconds,
    remainingSessionSeconds: Math.max(sessionSeconds - usedSeconds, 0),
  };
}

// Same enforcement shape as enforcePieGateOnTab/enforceBreakLockOnTab — checked
// in the tab listeners below, ahead of the daily aggregate/site limit, since a
// domain mid-cooldown should never load at all, regardless of how much of the
// daily allowance is left.
async function enforceCooldownOnTab(tabId, url) {
  if (isExtensionOrInternalUrl(url)) return false;
  const domain = getDomain(url);
  if (!domain) return false;
  const { cooldownRules = {} } = await chrome.storage.local.get("cooldownRules");
  if (!cooldownRules[domain]) return false;

  const state = await getCooldownState(domain);
  if (state.phase !== "cooldown") return false;

  chrome.tabs.update(tabId, {
    url: chrome.runtime.getURL("blocked.html") + `?domain=${encodeURIComponent(domain)}&reason=cooldown`,
  });
  return true;
}

/* ============ Feature A: focus mode (block all but one tab) ============ */

chrome.tabs.onCreated.addListener(async (tab) => {
  if (await enforceBreakLockOnTab(tab.id, tab.pendingUrl || tab.url)) return;
  if (await enforcePieGateOnTab(tab.id, tab.pendingUrl || tab.url)) return;
  if (await enforceCooldownOnTab(tab.id, tab.pendingUrl || tab.url)) return;
  if (await enforceAggregateOnTab(tab.id, tab.pendingUrl || tab.url)) return;
  const { focusMode } = await chrome.storage.local.get("focusMode");
  if (!focusMode || !focusMode.active) return;
  chrome.tabs.update(tab.id, { url: chrome.runtime.getURL("blocked.html") + "?reason=focus" });
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url) return;
  if (await enforceBreakLockOnTab(tabId, changeInfo.url)) return;
  if (await enforcePieGateOnTab(tabId, changeInfo.url)) return;
  if (await enforceCooldownOnTab(tabId, changeInfo.url)) return;
  if (await enforceAggregateOnTab(tabId, changeInfo.url)) return;

  const { focusMode } = await chrome.storage.local.get("focusMode");
  if (!focusMode || !focusMode.active) return;
  if (tabId === focusMode.allowedTabId) return;
  if (changeInfo.url.startsWith(chrome.runtime.getURL(""))) return;

  const domain = getDomain(changeInfo.url);
  if (domain === focusMode.allowedDomain) return;

  chrome.tabs.update(tabId, { url: chrome.runtime.getURL("blocked.html") + "?reason=focus" });
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { focusMode } = await chrome.storage.local.get("focusMode");
  if (focusMode && focusMode.active && tabId === focusMode.allowedTabId) {
    // The locked tab was closed — turn focus mode off automatically.
    chrome.storage.local.set({ focusMode: { active: false } });
  }
});

/* ============ Messaging: content script asks / reports timer state ============ */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "getRemaining") {
    (async () => {
      const result = await computeSiteRemaining(msg.domain);
      if (!result) {
        sendResponse({ tracked: false });
        return;
      }
      sendResponse({ tracked: true, ...result });
    })();
    return true;
  }

  if (msg.type === "addUsage") {
    (async () => {
      const { siteLimits = {}, usage = {} } = await chrome.storage.local.get(["siteLimits", "usage"]);
      const domain = msg.domain;
      if (!(domain in siteLimits)) {
        sendResponse({ tracked: false });
        return;
      }
      const day = todayKey();
      usage[day] = usage[day] || {};
      usage[day][domain] = (usage[day][domain] || 0) + msg.seconds;
      await chrome.storage.local.set({ usage });

      const result = await computeSiteRemaining(domain);
      if (result.remainingSeconds <= 0 && sender.tab && sender.tab.id) {
        chrome.tabs.update(sender.tab.id, {
          url: chrome.runtime.getURL("blocked.html") + `?domain=${encodeURIComponent(domain)}&reason=limit`,
        });
      }
      sendResponse({ tracked: true, remainingSeconds: result.remainingSeconds });
    })();
    return true;
  }

  if (msg.type === "getAggregateRemaining") {
    (async () => {
      const status = await getAggregateStatus(msg.domain);
      sendResponse(status);
    })();
    return true;
  }

  if (msg.type === "addAggregateUsage") {
    (async () => {
      const { exceptionTabs = [] } = await chrome.storage.local.get("exceptionTabs");
      if (msg.domain && exceptionTabs.includes(msg.domain)) {
        sendResponse({ enabled: false, exempt: true });
        return;
      }

      const { aggregateUsage = {} } = await chrome.storage.local.get("aggregateUsage");
      const day = todayKey();
      aggregateUsage[day] = (aggregateUsage[day] || 0) + msg.seconds;
      await chrome.storage.local.set({ aggregateUsage });

      const status = await getAggregateStatus();
      if (status.enabled && status.remainingSeconds <= 0) {
        blockAllTabsForAggregate();
      }
      // Un-listed browsing may have just pushed one or more listed sites' shared
      // budget to zero — recheck and block those tabs too.
      await checkAndBlockOverLimitSites();

      sendResponse(status);
    })();
    return true;
  }

  if (msg.type === "getSectionRules") {
    (async () => {
      const rules = await getSectionRulesForDomain(msg.domain);
      sendResponse({ rules });
    })();
    return true;
  }

  if (msg.type === "getSectionRemaining") {
    (async () => {
      const { sectionRules = {}, sectionUsage = {} } = await chrome.storage.local.get([
        "sectionRules",
        "sectionUsage",
      ]);
      const rule = sectionRules[msg.id];
      if (!rule || rule.mode !== "timer") {
        sendResponse({ tracked: false });
        return;
      }
      const day = todayKey();
      const usedSeconds = (sectionUsage[day] && sectionUsage[day][msg.id]) || 0;
      const limitSeconds = rule.limitMinutes * 60;
      const remainingSeconds = Math.max(limitSeconds - usedSeconds, 0);
      sendResponse({ tracked: true, limitSeconds, usedSeconds, remainingSeconds });
    })();
    return true;
  }

  if (msg.type === "addDomainUsage") {
    (async () => {
      const totalSecondsToday = await addDomainUsage(msg.domain, msg.seconds);
      sendResponse({ ok: true, totalSecondsToday });
    })();
    return true;
  }

  if (msg.type === "getDomainUsageToday") {
    (async () => {
      const { domainUsage = {}, scrollNudgeEnabled } = await chrome.storage.local.get([
        "domainUsage",
        "scrollNudgeEnabled",
      ]);
      const day = todayKey();
      sendResponse({
        totalSecondsToday: (domainUsage[day] && domainUsage[day][msg.domain]) || 0,
        nudgeEnabled: scrollNudgeEnabled !== false,
      });
    })();
    return true;
  }

  if (msg.type === "startBreakLock") {
    (async () => {
      const minutes = parseInt(msg.minutes, 10);
      if (minutes && minutes > 0) await startBreakLock(minutes);
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "cancelBreakLock") {
    (async () => {
      await cancelBreakLock();
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "getBreakLockStatus") {
    (async () => {
      const { breakLock } = await chrome.storage.local.get("breakLock");
      sendResponse(breakLock || { active: false });
    })();
    return true;
  }

  if (msg.type === "addSectionUsage") {
    (async () => {
      const { sectionRules = {}, sectionUsage = {} } = await chrome.storage.local.get([
        "sectionRules",
        "sectionUsage",
      ]);
      const rule = sectionRules[msg.id];
      if (!rule || rule.mode !== "timer") {
        sendResponse({ tracked: false });
        return;
      }
      const day = todayKey();
      sectionUsage[day] = sectionUsage[day] || {};
      sectionUsage[day][msg.id] = (sectionUsage[day][msg.id] || 0) + msg.seconds;
      await chrome.storage.local.set({ sectionUsage });

      const limitSeconds = rule.limitMinutes * 60;
      const usedSeconds = sectionUsage[day][msg.id];
      const remainingSeconds = Math.max(limitSeconds - usedSeconds, 0);

      if (remainingSeconds <= 0 && sender.tab && sender.tab.id) {
        chrome.tabs.update(sender.tab.id, {
          url:
            chrome.runtime.getURL("blocked.html") +
            `?reason=section-limit&label=${encodeURIComponent(rule.label)}`,
        });
      }
      sendResponse({ tracked: true, remainingSeconds });
    })();
    return true;
  }

  if (msg.type === "getPomodoroState") {
    (async () => {
      const { pomodoroState, pomodoroSettings, pomodoroStats = {} } = await chrome.storage.local.get([
        "pomodoroState",
        "pomodoroSettings",
        "pomodoroStats",
      ]);
      sendResponse({
        state: pomodoroState || { active: false },
        settings: { ...DEFAULT_POMODORO_SETTINGS, ...(pomodoroSettings || {}) },
        completedToday: pomodoroStats[todayKey()] || 0,
      });
    })();
    return true;
  }

  if (msg.type === "startPomodoro") {
    (async () => {
      await startPomodoro(msg.settings || {});
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "pausePomodoro") {
    (async () => {
      await pausePomodoro();
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "resumePomodoro") {
    (async () => {
      await resumePomodoro();
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "skipPomodoroPhase") {
    (async () => {
      await advancePomodoroPhase();
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "stopPomodoro") {
    (async () => {
      await stopPomodoro();
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "getCooldownStatus") {
    (async () => {
      const domain = normalizeCooldownDomain(msg.domain);
      const result = await computeCooldownStatus(domain);
      sendResponse(result);
    })();
    return true;
  }

  if (msg.type === "addCooldownUsage") {
    (async () => {
      const domain = normalizeCooldownDomain(msg.domain);
      const result = await addCooldownUsage(domain, msg.seconds);
      // If usage just tipped this domain into cooldown, startCooldownLockout()
      // already redirected every open tab on it — including this sender's tab —
      // so no extra tab.update is needed here.
      sendResponse(result);
    })();
    return true;
  }

  if (msg.type === "getPieGateStatus") {
    (async () => {
      const { pieGate } = await chrome.storage.local.get("pieGate");
      if (!pieGate || !pieGate.active) {
        sendResponse({ active: false });
        return;
      }
      sendResponse({
        active: true,
        domain: pieGate.domain,
        requiredSeconds: pieGate.requiredSeconds,
        usedSeconds: pieGate.usedSeconds || 0,
        remainingSeconds: Math.max(pieGate.requiredSeconds - (pieGate.usedSeconds || 0), 0),
      });
    })();
    return true;
  }

  if (msg.type === "startPieGate") {
    (async () => {
      const result = await startPieGate(msg.domain, msg.minutes);
      sendResponse(result);
    })();
    return true;
  }

  if (msg.type === "cancelPieGate") {
    (async () => {
      await cancelPieGate();
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === "addPieGateUsage") {
    (async () => {
      const result = await addPieGateUsage(msg.domain, msg.seconds);
      sendResponse(result);
    })();
    return true;
  }
});

/* ============ Multi-Provider AI Chat — streaming via long-lived port ============ */
/* Providers: openai (ChatGPT), claude (Anthropic), gemini (Google),
   perplexity, google (Gemini Pro).  Content script opens port "gpt-stream".    */

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "gpt-stream") return;

  port.onMessage.addListener(async (msg) => {

    // ── save / delete / get API key (per provider) ─────────────────────────────
    if (msg.type === "saveKey") {
      const obj = {}; obj[msg.storageKey] = msg.key;
      await chrome.storage.local.set(obj);
      port.postMessage({ type: "keySaved", provider: msg.provider });
      return;
    }
    if (msg.type === "deleteKey") {
      await chrome.storage.local.remove(msg.storageKey);
      port.postMessage({ type: "keyDeleted", provider: msg.provider });
      return;
    }
    if (msg.type === "getKey") {
      const data = await chrome.storage.local.get(msg.storageKey);
      port.postMessage({ type: "keyStatus", provider: msg.provider, hasKey: !!data[msg.storageKey] });
      return;
    }

    // ── stream a chat completion ───────────────────────────────────────────────
    if (msg.type !== "query") return;

    const provider = msg.provider || "openai";
    const storageData = await chrome.storage.local.get(msg.storageKey);
    const apiKey = storageData[msg.storageKey];
    if (!apiKey) {
      port.postMessage({ type: "error", code: "NO_KEY", text: "No API key saved.", provider });
      return;
    }

    try {
      if (provider === "openai") {
        await streamOpenAI(port, apiKey, msg.messages, "gpt-4o-mini");
      } else if (provider === "claude") {
        await streamClaude(port, apiKey, msg.messages, "claude-3-5-haiku-20241022");
      } else if (provider === "gemini") {
        await streamGemini(port, apiKey, msg.messages, "gemini-2.0-flash");
      } else if (provider === "perplexity") {
        await streamOpenAI(port, apiKey, msg.messages, "sonar", "https://api.perplexity.ai/chat/completions");
      } else if (provider === "google") {
        await streamGemini(port, apiKey, msg.messages, "gemini-1.5-pro");
      } else {
        port.postMessage({ type: "error", code: "UNKNOWN_PROVIDER", text: "Unknown provider.", provider });
      }
    } catch (e) {
      port.postMessage({ type: "error", code: "NETWORK", text: "Network error: " + e.message, provider });
    }
  });
});

/* ── OpenAI-compatible streaming (also used for Perplexity) ── */
async function streamOpenAI(port, apiKey, messages, model, url) {
  url = url || "https://api.openai.com/v1/chat/completions";
  let resp;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: true, messages }),
    });
  } catch (e) { port.postMessage({ type: "error", code: "NETWORK", text: "Network error: " + e.message }); return; }

  if (!resp.ok) {
    let e = ""; try { e = (await resp.json()).error?.message || ""; } catch (_) {}
    port.postMessage({ type: "error", code: resp.status === 401 ? "BAD_KEY" : "API_ERR", text: e || `API error ${resp.status}` });
    return;
  }
  await readSSE(port, resp, (d) => {
    if (d === "[DONE]") return { done: true };
    try { const t = JSON.parse(d).choices?.[0]?.delta?.content; if (t) return { text: t }; } catch (_) {}
    return {};
  });
}

/* ── Anthropic Claude streaming ── */
async function streamClaude(port, apiKey, messages, model) {
  const sys = messages.find(m => m.role === "system");
  const body = {
    model, max_tokens: 2048, stream: true,
    messages: messages.filter(m => m.role !== "system"),
    ...(sys ? { system: sys.content } : {}),
  };
  let resp;
  try {
    resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch (e) { port.postMessage({ type: "error", code: "NETWORK", text: "Network error: " + e.message }); return; }

  if (!resp.ok) {
    let e = ""; try { e = (await resp.json()).error?.message || ""; } catch (_) {}
    port.postMessage({ type: "error", code: resp.status === 401 ? "BAD_KEY" : "API_ERR", text: e || `API error ${resp.status}` });
    return;
  }
  await readSSE(port, resp, (d) => {
    try {
      const ev = JSON.parse(d);
      if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") return { text: ev.delta.text };
      if (ev.type === "message_stop") return { done: true };
    } catch (_) {}
    return {};
  });
}

/* ── Google Gemini streaming ── */
async function streamGemini(port, apiKey, messages, model) {
  const sys = messages.find(m => m.role === "system");
  const contents = messages
    .filter(m => m.role !== "system")
    .map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
  const body = {
    contents,
    ...(sys ? { systemInstruction: { parts: [{ text: sys.content }] } } : {}),
  };
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?key=${apiKey}&alt=sse`;
  let resp;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) { port.postMessage({ type: "error", code: "NETWORK", text: "Network error: " + e.message }); return; }

  if (!resp.ok) {
    let e = ""; try { e = (await resp.json()).error?.message || ""; } catch (_) {}
    port.postMessage({ type: "error", code: (resp.status === 400 || resp.status === 403) ? "BAD_KEY" : "API_ERR", text: e || `API error ${resp.status}` });
    return;
  }
  await readSSE(port, resp, (d) => {
    try {
      const c = JSON.parse(d);
      const text = c.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return { text };
      if (c.candidates?.[0]?.finishReason === "STOP") return { done: true };
    } catch (_) {}
    return {};
  });
}

/* ── Generic SSE reader ── */
async function readSSE(port, response, parseFn) {
  const reader = response.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const result = parseFn(line.slice(6).trim());
        if (result.text) port.postMessage({ type: "chunk", text: result.text });
        if (result.done) { port.postMessage({ type: "done" }); return; }
      }
    }
  } catch (e) {
    port.postMessage({ type: "error", code: "STREAM", text: "Stream interrupted." });
    return;
  }
  port.postMessage({ type: "done" });
}
