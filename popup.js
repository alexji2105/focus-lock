const $ = (sel) => document.querySelector(sel);

/* Preset "distracting sections" for major sites — each is a domain + a URL path
   prefix, plus (where meaningful) a best-effort set of CSS selectors for the
   nav link/button that leads there, used by "Remove" mode. Site layouts change
   over time, so if a preset's path or selectors stop matching, use the custom
   section form with what you actually see in your address bar / inspector. */
const SECTION_PRESETS = {
  "youtube.com": [
    {
      key: "shorts",
      label: "Shorts",
      pattern: "/shorts",
      selectors: [
        'a[title="Shorts"]',
        'a[href^="/shorts"]',
        'ytd-reel-shelf-renderer',
        'ytd-rich-shelf-renderer[is-shorts]',
      ],
    },
    { key: "watch", label: "Videos (watch)", pattern: "/watch", selectors: [] },
    {
      key: "subscriptions",
      label: "Subscriptions feed",
      pattern: "/feed/subscriptions",
      selectors: ['a[href="/feed/subscriptions"]'],
    },
  ],
  "instagram.com": [
    {
      key: "reels",
      label: "Reels",
      pattern: "/reels",
      selectors: ['a[href="/reels/"]', 'svg[aria-label="Reels"]', 'a[aria-label="Reels"]'],
    },
    { key: "stories", label: "Stories", pattern: "/stories", selectors: ['a[href*="/stories/"]'] },
    {
      key: "explore",
      label: "Explore",
      pattern: "/explore",
      selectors: ['a[href="/explore/"]', 'svg[aria-label="Explore"]'],
    },
    {
      key: "direct",
      label: "Messages (DMs)",
      pattern: "/direct",
      selectors: ['a[href="/direct/inbox/"]', 'svg[aria-label="Messenger"]'],
    },
  ],
  "facebook.com": [
    { key: "reels", label: "Reels", pattern: "/reels", selectors: ['a[href*="/reels/"]'] },
    { key: "watch", label: "Watch (videos)", pattern: "/watch", selectors: ['a[href*="/watch/"]'] },
    { key: "marketplace", label: "Marketplace", pattern: "/marketplace", selectors: ['a[href*="/marketplace/"]'] },
    {
      key: "messages",
      label: "Messenger",
      pattern: "/messages",
      selectors: ['a[href*="/messages/"]', 'div[aria-label="Messenger"]'],
    },
  ],
  "twitter.com": [
    {
      key: "explore",
      label: "Explore / Trending",
      pattern: "/explore",
      selectors: ['a[href="/explore"]', 'a[data-testid="AppTabBar_Explore_Link"]'],
    },
    {
      key: "messages",
      label: "Messages",
      pattern: "/messages",
      selectors: ['a[href="/messages"]', 'a[data-testid="AppTabBar_DirectMessage_Link"]'],
    },
  ],
  "x.com": [
    {
      key: "explore",
      label: "Explore / Trending",
      pattern: "/explore",
      selectors: ['a[href="/explore"]', 'a[data-testid="AppTabBar_Explore_Link"]'],
    },
    {
      key: "messages",
      label: "Messages",
      pattern: "/messages",
      selectors: ['a[href="/messages"]', 'a[data-testid="AppTabBar_DirectMessage_Link"]'],
    },
  ],
  "reddit.com": [
    { key: "popular", label: "Popular feed", pattern: "/r/popular", selectors: ['a[href="/r/popular/"]'] },
    { key: "all", label: "All feed", pattern: "/r/all", selectors: ['a[href="/r/all/"]'] },
  ],
  "linkedin.com": [{ key: "feed", label: "Home feed", pattern: "/feed", selectors: [] }],
  "tiktok.com": [{ key: "foryou", label: "For You feed", pattern: "/foryou", selectors: [] }],
};

/* Predefined social/distracting sites, reusing the same icon set as the
   Sections panel — offered as one-tap chips anywhere a domain needs typing,
   so adding a common site never requires spelling it out. */
const QUICK_ADD_SITES = [
  "instagram.com",
  "youtube.com",
  "x.com",
  "facebook.com",
  "tiktok.com",
  "reddit.com",
  "linkedin.com",
];

/* ============ Icons: inject monochrome SVGs (feature grid + site chips) ============ */
function renderAllStaticIcons() {
  document.querySelectorAll(".grid-icon[data-icon]").forEach((el) => {
    el.innerHTML = getFeatureIconSvg(el.dataset.icon);
  });
}

function siteIconMarkup(domain) {
  return `<span class="site-icon-inline">${getSiteIconSvg(domain)}</span>`;
}

/* Renders QUICK_ADD_SITES as tappable chips into `containerSelector`.
   onPick(domain) decides what a tap does — fill a field, add instantly, etc.
   Kept generic so every panel that needs a domain can reuse the same chips
   instead of redefining its own list. */
function renderQuickAddChips(containerSelector, onPick) {
  const wrap = $(containerSelector);
  if (!wrap) return;
  wrap.innerHTML = QUICK_ADD_SITES.map(
    (domain) =>
      `<button type="button" class="site-chip" data-domain="${domain}">${getSiteIconSvg(domain)}<span>${domain}</span></button>`
  ).join("");
  wrap.querySelectorAll(".site-chip").forEach((chip) => {
    chip.addEventListener("click", () => onPick(chip.dataset.domain));
  });
}

async function getCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (e) {
    return null;
  }
}

async function renderFocusSection() {
  const { focusMode } = await chrome.storage.local.get("focusMode");
  const tab = await getCurrentTab();
  const domain = domainOf(tab.url);
  const circle = $("#focusCircle");
  const icon = $("#focusCircleIcon");
  const label = $("#focusCircleLabel");
  const status = $("#focusCircleStatus");

  if (focusMode && focusMode.active) {
    circle.classList.add("active");
    icon.textContent = "🔒";
    label.textContent = "Locked";
    status.textContent = `Only ${focusMode.allowedDomain} is allowed. Tap to unlock all tabs.`;
    circle.onclick = async () => {
      await chrome.storage.local.set({ focusMode: { active: false } });
      renderFocusSection();
    };
  } else {
    circle.classList.remove("active");
    icon.textContent = "🔓";
    label.textContent = "Focus Mode";
    status.textContent = domain ? `Tap to lock every tab to ${domain}` : "Tap to lock to this tab";
    circle.onclick = async () => {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      for (const t of tabs) {
        if (t.id !== tab.id) chrome.tabs.remove(t.id);
      }
      await chrome.storage.local.set({
        focusMode: { active: true, allowedTabId: tab.id, allowedDomain: domain },
      });
      renderFocusSection();
    };
  }
}

// Minutes-only formatting everywhere in the popup too: "1h 05m" / "45m".
function formatHM(totalSeconds) {
  totalSeconds = Math.max(Math.round(totalSeconds), 0);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m`;
}

function sumSiteLimitSeconds(siteLimits) {
  return Object.values(siteLimits).reduce((sum, mins) => sum + mins * 60, 0);
}

/* ============ Burst sessions (site cooldown lock) ============ */
/* A different shape from the daily site limit above: instead of one pool that
   resets at midnight, this caps each SITTING at a chosen number of minutes,
   then locks that domain out entirely until a cooldown passes — e.g. "15 min
   on, 60 min off". Lives in its own list/form, but in the same panel, since
   it's still about a single site's time usage. Storage: cooldownRules holds
   the {sessionMinutes, cooldownMinutes} the person configures; cooldownState
   (written by background.js) holds where each domain currently is in that
   cycle — used here only to render live status, never written to directly. */

function normalizeDomainInput(raw) {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
}

async function renderCooldowns() {
  const { cooldownRules = {}, cooldownState = {} } = await chrome.storage.local.get([
    "cooldownRules",
    "cooldownState",
  ]);
  const list = $("#cooldownList");
  if (!list) return;
  list.innerHTML = "";
  const domains = Object.keys(cooldownRules);

  if (domains.length === 0) {
    list.innerHTML = `<div class="empty">No burst sessions yet — add one below.</div>`;
  }

  domains.forEach((domain) => {
    const rule = cooldownRules[domain];
    const state = cooldownState[domain] || { phase: "active", usedSeconds: 0 };
    const inCooldown = state.phase === "cooldown" && state.cooldownEndsAt > Date.now();

    let statusLine, statusColor;
    if (inCooldown) {
      const secondsLeft = Math.max(Math.ceil((state.cooldownEndsAt - Date.now()) / 1000), 0);
      statusLine = `🔒 Locked — back in ${formatHM(secondsLeft)}`;
      statusColor = "var(--danger)";
    } else {
      const usedSeconds = Math.min(state.usedSeconds || 0, rule.sessionMinutes * 60);
      statusLine = `${formatHM(usedSeconds)} used this session / ${rule.sessionMinutes}m`;
      statusColor = "var(--muted)";
    }

    const row = document.createElement("div");
    row.className = "limit-row";
    row.innerHTML = `
      <div class="limit-top">
        <span class="limit-domain">${siteIconMarkup(domain)}${domain}</span>
        <span class="limit-time">${rule.sessionMinutes}m on / ${rule.cooldownMinutes}m off</span>
        <button class="remove-btn" data-domain="${domain}">✕</button>
      </div>
      <div class="cooldown-status" style="color:${statusColor};">${statusLine}</div>
    `;
    list.appendChild(row);
  });

  list.querySelectorAll(".remove-btn").forEach((btn) => {
    btn.onclick = async () => {
      const domain = btn.dataset.domain;
      const { cooldownRules = {}, cooldownState = {} } = await chrome.storage.local.get([
        "cooldownRules",
        "cooldownState",
      ]);
      delete cooldownRules[domain];
      delete cooldownState[domain];
      try {
        await chrome.alarms.clear(`cooldownEnd:${domain}`);
      } catch (e) {}
      await chrome.storage.local.set({ cooldownRules, cooldownState });
      renderCooldowns();
      renderGridDots();
    };
  });
}

function showCooldownError(msg) {
  const el = $("#cooldownError");
  el.textContent = msg;
  el.style.display = msg ? "block" : "none";
}

$("#addCooldownForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  showCooldownError("");
  const domainInput = $("#cooldownDomainInput");
  const sessionInput = $("#cooldownSessionInput");
  const cooldownInput = $("#cooldownMinutesInput");
  const domain = normalizeDomainInput(domainInput.value);
  const sessionMinutes = parseInt(sessionInput.value, 10);
  const cooldownMinutes = parseInt(cooldownInput.value, 10);
  if (!domain || !sessionMinutes || !cooldownMinutes) return;
  if (sessionMinutes <= 0 || cooldownMinutes <= 0) {
    showCooldownError("Both numbers need to be at least 1 minute.");
    return;
  }

  const { cooldownRules = {}, cooldownState = {} } = await chrome.storage.local.get([
    "cooldownRules",
    "cooldownState",
  ]);
  cooldownRules[domain] = { sessionMinutes, cooldownMinutes };
  // Changing the rule always starts the domain fresh in an active session,
  // even if it was mid-way through the old numbers.
  delete cooldownState[domain];
  try {
    await chrome.alarms.clear(`cooldownEnd:${domain}`);
  } catch (e) {}
  await chrome.storage.local.set({ cooldownRules, cooldownState });

  domainInput.value = "";
  sessionInput.value = "";
  cooldownInput.value = "";
  renderCooldowns();
  renderGridDots();
});

$("#addCooldownCurrentBtn").addEventListener("click", async () => {
  const tab = await getCurrentTab();
  const domain = domainOf(tab.url);
  if (domain) $("#cooldownDomainInput").value = domain;
});

renderQuickAddChips("#cooldownSiteChips", (domain) => {
  $("#cooldownDomainInput").value = domain;
});

// Cooldown rows show a live countdown ("back in 42m 10s") without needing the
// panel re-opened — cheap enough (one storage read + a DOM diff) to just run
// continuously while the popup is open, same spirit as the break/pomodoro ticks.
setInterval(renderCooldowns, 1000);

/* ============ Aggregate limit ============ */

async function renderAggregate() {
  const { aggregateLimit, aggregateUsage = {} } = await chrome.storage.local.get([
    "aggregateLimit",
    "aggregateUsage",
  ]);
  const day = new Date().toISOString().slice(0, 10);
  const usedSeconds = aggregateUsage[day] || 0;
  const status = $("#aggStatus");
  const fill = $("#aggBarFill");
  const removeBtn = $("#aggRemoveBtn");
  const input = $("#aggMinutesInput");

  if (aggregateLimit) {
    const limitSeconds = aggregateLimit * 60;
    const pct = Math.min((usedSeconds / limitSeconds) * 100, 100);
    status.textContent = `${formatHM(usedSeconds)} used of ${formatHM(limitSeconds)} today, across all tabs and sites.`;
    fill.style.width = pct + "%";
    fill.style.background = pct >= 100 ? "var(--danger)" : "var(--accent)";
    removeBtn.style.display = "block";
    input.value = aggregateLimit;
  } else {
    status.textContent = `${formatHM(usedSeconds)} used today. No total limit set — Chrome usage is unrestricted.`;
    fill.style.width = "0%";
    removeBtn.style.display = "none";
  }
}

function showAggError(msg) {
  const el = $("#aggError");
  el.textContent = msg;
  el.style.display = msg ? "block" : "none";
}

$("#aggLimitForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  showAggError("");
  const input = $("#aggMinutesInput");
  const minutes = parseInt(input.value, 10);
  if (!minutes) return;

  const { siteLimits = {} } = await chrome.storage.local.get("siteLimits");
  const sumSeconds = sumSiteLimitSeconds(siteLimits);
  if (minutes * 60 < sumSeconds) {
    showAggError(
      `Aggregate limit can't be less than the sum of your site limits (currently ${formatHM(sumSeconds)}). Lower a site limit first, or raise this number.`
    );
    return;
  }

  await chrome.storage.local.set({ aggregateLimit: minutes });
  renderAggregate();
  renderGridDots();
});

$("#aggRemoveBtn").addEventListener("click", async () => {
  showAggError("");
  await chrome.storage.local.set({ aggregateLimit: null });
  $("#aggMinutesInput").value = "";
  renderAggregate();
  renderGridDots();
});

/* ============ Per-site limits ============ */

async function renderLimits() {
  const { siteLimits = {}, usage = {} } = await chrome.storage.local.get(["siteLimits", "usage"]);
  const day = new Date().toISOString().slice(0, 10);
  const list = $("#limitsList");
  list.innerHTML = "";
  const domains = Object.keys(siteLimits);

  if (domains.length === 0) {
    list.innerHTML = `<div class="empty">No site limits yet — add one below.</div>`;
  }

  domains.forEach((domain) => {
    const usedSeconds = (usage[day] && usage[day][domain]) || 0;
    const limitSeconds = siteLimits[domain] * 60;
    const pct = Math.min((usedSeconds / limitSeconds) * 100, 100);
    const row = document.createElement("div");
    row.className = "limit-row";
    row.innerHTML = `
      <div class="limit-top">
        <span class="limit-domain">${siteIconMarkup(domain)}${domain}</span>
        <span class="limit-time">${formatHM(usedSeconds)} / ${formatHM(limitSeconds)}</span>
        <button class="remove-btn" data-domain="${domain}">✕</button>
      </div>
      <div class="bar"><div class="bar-fill" style="width:${pct}%"></div></div>
    `;
    list.appendChild(row);
  });

  list.querySelectorAll(".remove-btn").forEach((btn) => {
    btn.onclick = async () => {
      const { siteLimits = {} } = await chrome.storage.local.get("siteLimits");
      delete siteLimits[btn.dataset.domain];
      await chrome.storage.local.set({ siteLimits });
      renderLimits();
      renderAggregate();
      renderGridDots();
    };
  });
}

function showLimitError(msg) {
  const el = $("#limitError");
  el.textContent = msg;
  el.style.display = msg ? "block" : "none";
}

$("#addLimitForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  showLimitError("");
  const domainInput = $("#domainInput");
  const minutesInput = $("#minutesInput");
  let domain = domainInput.value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
  const minutes = parseInt(minutesInput.value, 10);
  if (!domain || !minutes) return;

  const { siteLimits = {}, aggregateLimit } = await chrome.storage.local.get(["siteLimits", "aggregateLimit"]);

  if (aggregateLimit) {
    const prospective = { ...siteLimits, [domain]: minutes };
    const prospectiveSumSeconds = sumSiteLimitSeconds(prospective);
    if (prospectiveSumSeconds > aggregateLimit * 60) {
      showLimitError(
        `That would push your site limits to ${formatHM(prospectiveSumSeconds)}, over your ${formatHM(
          aggregateLimit * 60
        )} aggregate limit. Raise the aggregate limit or lower another site's minutes first.`
      );
      return;
    }
  }

  siteLimits[domain] = minutes;
  await chrome.storage.local.set({ siteLimits });
  domainInput.value = "";
  minutesInput.value = "";
  renderLimits();
  renderAggregate();
  renderGridDots();
});

$("#addCurrentBtn").addEventListener("click", async () => {
  const tab = await getCurrentTab();
  $("#domainInput").value = domainOf(tab.url) || "";
});

// Predefined social-site chips — tap fills the domain field so minutes can
// still be typed next; this form always needs both fields, so it can't add
// on a single tap the way Exceptions below does.
renderQuickAddChips("#limitSiteChips", (domain) => {
  $("#domainInput").value = domain;
  $("#minutesInput").focus();
});

/* ============ Exception tabs (excluded from aggregate limit) ============ */

async function renderExceptions() {
  const { exceptionTabs = [] } = await chrome.storage.local.get("exceptionTabs");
  const list = $("#exceptionsList");
  list.innerHTML = "";

  if (exceptionTabs.length === 0) {
    list.innerHTML = `<div class="empty">No exceptions yet — add a site below.</div>`;
  }

  exceptionTabs.forEach((domain) => {
    const row = document.createElement("div");
    row.className = "exception-row";
    row.innerHTML = `
      <span class="exception-domain">${siteIconMarkup(domain)}${domain}</span>
      <button class="remove-btn" data-domain="${domain}">✕</button>
    `;
    list.appendChild(row);
  });

  list.querySelectorAll(".remove-btn").forEach((btn) => {
    btn.onclick = async () => {
      const { exceptionTabs = [] } = await chrome.storage.local.get("exceptionTabs");
      const next = exceptionTabs.filter((d) => d !== btn.dataset.domain);
      await chrome.storage.local.set({ exceptionTabs: next });
      renderExceptions();
      renderGridDots();
    };
  });
}

async function addExceptionDomain(domain) {
  if (!domain) return;
  const { exceptionTabs = [] } = await chrome.storage.local.get("exceptionTabs");
  if (!exceptionTabs.includes(domain)) exceptionTabs.push(domain);
  await chrome.storage.local.set({ exceptionTabs });
  renderExceptions();
  renderGridDots();
}

$("#addExceptionForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#exceptionDomainInput");
  const domain = input.value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
  await addExceptionDomain(domain);
  input.value = "";
});

$("#addCurrentExceptionBtn").addEventListener("click", async () => {
  const tab = await getCurrentTab();
  $("#exceptionDomainInput").value = domainOf(tab.url) || "";
});

// Predefined social-site chips — this form only needs a domain, so a tap
// adds it straight away instead of just filling the input.
renderQuickAddChips("#exceptionSiteChips", (domain) => addExceptionDomain(domain));

/* ============ Section rules (block, remove, or time-limit one part of a site) ============ */

let selectedPresetDomain = Object.keys(SECTION_PRESETS)[0];

function populatePresetSiteSelect() {
  const wrap = $("#presetSiteChips");
  wrap.innerHTML = Object.keys(SECTION_PRESETS)
    .map(
      (domain) =>
        `<button type="button" class="site-chip${domain === selectedPresetDomain ? " selected" : ""}" data-domain="${domain}">${getSiteIconSvg(
          domain
        )}<span>${domain}</span></button>`
    )
    .join("");
  wrap.querySelectorAll(".site-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      selectedPresetDomain = chip.dataset.domain;
      wrap.querySelectorAll(".site-chip").forEach((c) => c.classList.toggle("selected", c === chip));
      populatePresetSectionSelect();
    });
  });
  populatePresetSectionSelect();
}

function populatePresetSectionSelect() {
  const sections = SECTION_PRESETS[selectedPresetDomain] || [];
  $("#presetSectionSelect").innerHTML = sections
    .map((s) => `<option value="${s.key}">${s.label}</option>`)
    .join("");
}

// The custom-site form stays hidden until explicitly opened.
const toggleCustomBtn = $("#toggleCustomBtn");
const customSectionForm = $("#customSectionForm");
toggleCustomBtn.addEventListener("click", () => {
  const isHidden = customSectionForm.style.display === "none";
  customSectionForm.style.display = isHidden ? "block" : "none";
  toggleCustomBtn.textContent = isHidden ? "− Hide custom site form" : "+ Add custom site";
});

function wireModeToggle(modeSelectSel, minutesInputSel, selectorsWrapSel) {
  const modeSelect = $(modeSelectSel);
  const minutesInput = $(minutesInputSel);
  const selectorsWrap = selectorsWrapSel ? $(selectorsWrapSel) : null;
  const toggle = () => {
    minutesInput.style.display = modeSelect.value === "timer" ? "block" : "none";
    if (selectorsWrap) selectorsWrap.style.display = modeSelect.value === "remove" ? "block" : "none";
  };
  modeSelect.addEventListener("change", toggle);
  toggle();
}
wireModeToggle("#presetModeSelect", "#presetMinutesInput");
wireModeToggle("#customModeSelect", "#customMinutesInput", "#customSelectorsWrap");

function showPresetError(msg) {
  const el = $("#presetError");
  el.textContent = msg;
  el.style.display = msg ? "block" : "none";
}
function showCustomError(msg) {
  const el = $("#customError");
  el.textContent = msg;
  el.style.display = msg ? "block" : "none";
}

async function addSectionRule({ domain, key, label, pattern, mode, limitMinutes, selectors }) {
  const { sectionRules = {} } = await chrome.storage.local.get("sectionRules");
  const id = `${domain}::${key}`;
  sectionRules[id] = {
    id,
    domain,
    label,
    pattern,
    mode,
    limitMinutes: mode === "timer" ? limitMinutes : null,
    selectors: mode === "remove" ? selectors || [] : [],
  };
  await chrome.storage.local.set({ sectionRules });
  renderSectionRules();
  renderGridDots();
}

$("#presetAddBtn").addEventListener("click", async () => {
  showPresetError("");
  const domain = selectedPresetDomain;
  const sections = SECTION_PRESETS[domain] || [];
  const key = $("#presetSectionSelect").value;
  const section = sections.find((s) => s.key === key);
  if (!section) return;
  const mode = $("#presetModeSelect").value;
  const minutes = parseInt($("#presetMinutesInput").value, 10);

  if (mode === "timer" && !minutes) {
    showPresetError("Enter minutes/day for a timer rule.");
    return;
  }
  if (mode === "remove" && section.selectors.length === 0) {
    showPresetError(
      `No hide-selectors are defined for "${section.label}" yet — it'll still block direct visits, but the nav link/button itself won't be hidden. Use "Block completely" instead, or add a custom rule with your own selector.`
    );
  }

  await addSectionRule({
    domain,
    key: section.key,
    label: section.label,
    pattern: section.pattern,
    mode,
    limitMinutes: minutes,
    selectors: section.selectors,
  });
  $("#presetMinutesInput").value = "";
});

$("#customAddBtn").addEventListener("click", async () => {
  showCustomError("");
  let domain = $("#customDomainInput").value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
  let path = $("#customPathInput").value.trim();
  const label = $("#customLabelInput").value.trim();
  const mode = $("#customModeSelect").value;
  const minutes = parseInt($("#customMinutesInput").value, 10);
  const selectorsRaw = $("#customSelectorsInput").value.trim();

  if (!domain || !path || !label) {
    showCustomError("Fill in domain, path, and a label.");
    return;
  }
  if (!path.startsWith("/")) path = "/" + path;
  if (mode === "timer" && !minutes) {
    showCustomError("Enter minutes/day for a timer rule.");
    return;
  }

  const selectors = selectorsRaw
    ? selectorsRaw.split(",").map((s) => s.trim()).filter(Boolean)
    : [];

  const key = "custom-" + path.replace(/[^a-z0-9]+/gi, "-").toLowerCase() + "-" + Date.now();
  await addSectionRule({ domain, key, label, pattern: path, mode, limitMinutes: minutes, selectors });

  $("#customDomainInput").value = "";
  $("#customPathInput").value = "";
  $("#customLabelInput").value = "";
  $("#customMinutesInput").value = "";
  $("#customSelectorsInput").value = "";
});

async function renderSectionRules() {
  const { sectionRules = {}, sectionUsage = {} } = await chrome.storage.local.get(["sectionRules", "sectionUsage"]);
  const day = new Date().toISOString().slice(0, 10);
  const list = $("#sectionRulesList");
  list.innerHTML = "";
  const rules = Object.values(sectionRules);

  if (rules.length === 0) {
    list.innerHTML = `<div class="empty">No section rules yet.</div>`;
  }

  rules.forEach((rule) => {
    const row = document.createElement("div");
    row.className = "section-rule-row";
    let statusHtml;
    if (rule.mode === "block") {
      statusHtml = `<span class="badge-block">Blocked</span>`;
    } else if (rule.mode === "remove") {
      statusHtml = `<span class="badge-block">Removed</span>`;
    } else {
      const usedSeconds = (sectionUsage[day] && sectionUsage[day][rule.id]) || 0;
      const limitSeconds = rule.limitMinutes * 60;
      statusHtml = `<span class="badge-timer">${formatHM(usedSeconds)} / ${formatHM(limitSeconds)}</span>`;
    }
    row.innerHTML = `
      <div class="section-rule-main">
        <div class="section-rule-title">${siteIconMarkup(rule.domain)}${rule.domain} — ${rule.label}</div>
        <div class="section-rule-sub">${rule.pattern}</div>
      </div>
      ${statusHtml}
      <button class="remove-btn" data-id="${rule.id}">✕</button>
    `;
    list.appendChild(row);
  });

  list.querySelectorAll(".remove-btn").forEach((btn) => {
    btn.onclick = async () => {
      const { sectionRules = {} } = await chrome.storage.local.get("sectionRules");
      delete sectionRules[btn.dataset.id];
      await chrome.storage.local.set({ sectionRules });
      renderSectionRules();
      renderGridDots();
    };
  });
}

/* ============ Ad blocking ============ */

async function renderAdBlock() {
  const { adBlockEnabled } = await chrome.storage.local.get("adBlockEnabled");
  const status = $("#adBlockStatus");
  const btn = $("#adBlockToggle");

  if (adBlockEnabled) {
    status.textContent = "On — common ad and tracker domains are being blocked across every site.";
    btn.textContent = "Turn off ad blocking";
  } else {
    status.textContent = "Off. Turning this on blocks a curated list of known ad/tracker domains site-wide.";
    btn.textContent = "Turn on ad blocking";
  }

  btn.onclick = async () => {
    await chrome.storage.local.set({ adBlockEnabled: !adBlockEnabled });
    renderAdBlock();
    renderGridDots();
  };
}

/* ============ Grid navigation: tap an icon to open just that panel ============ */

const mainView = $("#mainView");
const detailView = $("#detailView");

function openPanel(panelId) {
  mainView.classList.add("fl-leaving");
  setTimeout(() => {
    mainView.style.display = "none";
    mainView.classList.remove("fl-leaving");
    detailView.style.display = "block";
    detailView.classList.add("fl-entering");
    setTimeout(() => detailView.classList.remove("fl-entering"), 220);
    document.querySelectorAll(".panel").forEach((p) => {
      p.style.display = p.id === panelId ? "block" : "none";
    });
  }, 150);
}

function closePanel() {
  detailView.classList.add("fl-leaving");
  setTimeout(() => {
    detailView.style.display = "none";
    detailView.classList.remove("fl-leaving");
    mainView.style.display = "block";
    mainView.classList.add("fl-entering");
    setTimeout(() => mainView.classList.remove("fl-entering"), 220);
  }, 150);
}

document.querySelectorAll(".grid-btn").forEach((btn) => {
  btn.addEventListener("click", () => openPanel(btn.dataset.panel));
});
$("#backBtn").addEventListener("click", closePanel);

// Small dots on each grid icon hint at what's already configured, so you know
// at a glance without opening every panel.
async function renderGridDots() {
  const {
    siteLimits = {},
    cooldownRules = {},
    aggregateLimit,
    exceptionTabs = [],
    sectionRules = {},
    adBlockEnabled,
    breakLock,
    pomodoroState,
    pieGate,
  } = await chrome.storage.local.get([
    "siteLimits",
    "cooldownRules",
    "aggregateLimit",
    "exceptionTabs",
    "sectionRules",
    "adBlockEnabled",
    "breakLock",
    "pomodoroState",
    "pieGate",
  ]);
  $("#dot-sitelimits").classList.toggle(
    "show",
    Object.keys(siteLimits).length > 0 || Object.keys(cooldownRules).length > 0
  );
  $("#dot-aggregate").classList.toggle("show", !!aggregateLimit);
  $("#dot-exceptions").classList.toggle("show", exceptionTabs.length > 0);
  $("#dot-sections").classList.toggle("show", Object.keys(sectionRules).length > 0);
  $("#dot-adblock").classList.toggle("show", !!adBlockEnabled);
  $("#dot-timetracker").classList.toggle("show", false);
  $("#dot-break").classList.toggle("show", !!(breakLock && breakLock.active));
  $("#dot-pomodoro").classList.toggle("show", !!(pomodoroState && pomodoroState.active));
  $("#dot-piegate").classList.toggle("show", !!(pieGate && pieGate.active));
}

/* ============ Feature: total Chrome time tracker (tab-wise, all domains) ============ */

async function renderTimeTracker() {
  const { domainUsage = {}, siteLimits = {} } = await chrome.storage.local.get(["domainUsage", "siteLimits"]);
  const day = new Date().toISOString().slice(0, 10);
  const todayUsage = domainUsage[day] || {};
  const list = $("#timeTrackerList");
  const entries = Object.entries(todayUsage).sort((a, b) => b[1] - a[1]);

  // Total across every domain visited today — the sum of the same numbers
  // shown per-site below, so it always matches the breakdown underneath.
  const totalSeconds = entries.reduce((sum, [, seconds]) => sum + seconds, 0);
  $("#ttTotalTime").textContent = formatHM(totalSeconds);
  $("#ttTotalLabel").textContent =
    entries.length > 0
      ? `Total Chrome usage today, across ${entries.length} site${entries.length === 1 ? "" : "s"}`
      : "Total Chrome usage today";

  if (entries.length === 0) {
    list.innerHTML = `<div class="empty">No browsing time recorded yet today.</div>`;
    return;
  }

  const maxSeconds = entries[0][1];
  list.innerHTML = entries
    .map(([domain, seconds]) => {
      const pct = maxSeconds > 0 ? Math.round((seconds / maxSeconds) * 100) : 0;
      const hasLimit = domain in siteLimits;
      return `
        <div class="tt-row">
          <div class="tt-top">
            <span class="tt-domain">${siteIconMarkup(domain)}${domain}${
        hasLimit ? "" : '<span class="tt-tag">No limit</span>'
      }</span>
            <span class="tt-time">${formatHM(seconds)}</span>
          </div>
          <div class="tt-bar"><div class="tt-bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join("");
}

async function renderNudgeToggle() {
  const { scrollNudgeEnabled } = await chrome.storage.local.get("scrollNudgeEnabled");
  $("#nudgeToggle").checked = scrollNudgeEnabled !== false;
}

$("#nudgeToggle").addEventListener("change", async () => {
  await chrome.storage.local.set({ scrollNudgeEnabled: $("#nudgeToggle").checked });
});

/* ============ Feature: break lock (circular countdown + keyboard shortcut) ============ */

const BREAK_RING_CIRCUMFERENCE = 2 * Math.PI * 52;
let breakTickHandle = null;

function formatMMSS(ms) {
  const totalSec = Math.max(Math.ceil(ms / 1000), 0);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function paintBreakRing(breakLock) {
  const remainingMs = breakLock.endsAt - Date.now();
  const totalMs = Math.max(breakLock.minutes * 60 * 1000, 1);
  const fraction = Math.min(Math.max(remainingMs / totalMs, 0), 1);

  const ring = $("#breakRingProgress");
  if (ring) ring.style.strokeDashoffset = String(BREAK_RING_CIRCUMFERENCE * (1 - fraction));

  const tick = $("#breakRingTick");
  if (tick) {
    tick.style.transform = `rotate(${360 * fraction}deg)`;
    tick.classList.remove("fl-ticking");
    void tick.offsetWidth; // restart the per-second pulse
    tick.classList.add("fl-ticking");
  }

  const timeEl = $("#lockRingTime");
  if (timeEl) timeEl.textContent = formatMMSS(Math.max(remainingMs, 0));
}

function stopBreakTick() {
  if (breakTickHandle) {
    clearInterval(breakTickHandle);
    breakTickHandle = null;
  }
}

function startBreakTick() {
  if (breakTickHandle) return; // already ticking
  breakTickHandle = setInterval(async () => {
    const { breakLock } = await chrome.storage.local.get("breakLock");
    if (!breakLock || !breakLock.active || breakLock.endsAt <= Date.now()) {
      stopBreakTick();
      renderBreakPanel();
      return;
    }
    paintBreakRing(breakLock);
  }, 1000);
}

async function renderBreakPanel() {
  const { breakLock } = await chrome.storage.local.get(["breakLock"]);
  const card = $("#lockStatusCard");
  const cancelBtn = $("#cancelLockBtn");
  if (breakLock && breakLock.active && breakLock.endsAt > Date.now()) {
    card.classList.add("show");
    cancelBtn.style.display = "block";
    paintBreakRing(breakLock);
    startBreakTick();
  } else {
    card.classList.remove("show");
    cancelBtn.style.display = "none";
    stopBreakTick();
  }
}

async function startBreakLock(minutes) {
  await chrome.runtime.sendMessage({ type: "startBreakLock", minutes });
  renderBreakPanel();
  renderGridDots();
}

document.querySelectorAll(".quick-lock-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    btn.classList.remove("fl-pop");
    void btn.offsetWidth; // restart animation
    btn.classList.add("fl-pop");
    startBreakLock(parseInt(btn.dataset.min, 10));
  });
});

$("#customLockForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#customLockMinutes");
  const minutes = parseInt(input.value, 10);
  if (!minutes) return;
  input.value = "";
  await startBreakLock(minutes);
});

$("#cancelLockBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "cancelBreakLock" });
  renderBreakPanel();
  renderGridDots();
});

/* ============ Feature: Pomodoro timer (custom work/break cycles) ============ */
/* Mirrors the break-lock panel's pattern above: actions (start/pause/resume/
   skip/stop) go through background.js via sendMessage so state mutation and
   alarm scheduling stay in one place, while the ring/countdown just re-reads
   storage directly once a second for a smooth local tick. Sound playback is
   triggered client-side by noticing the phase changed between one tick and
   the next — the same trick the full-screen pomodoro.html page uses, so
   whichever of the two happens to be open plays the cue. */

const POMO_RING_CIRCUMFERENCE = 2 * Math.PI * 52;
const DEFAULT_POMODORO_SETTINGS_CLIENT = {
  workMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
  soundEnabled: true,
};
const POMO_PHASE_LABEL = { work: "Focus session", short: "Short break", long: "Long break" };
const POMO_PHASE_RING_LABEL = { work: "focus", short: "short break", long: "long break" };

let pomoTickHandle = null;
let pomoLastPhase = null; // null = no baseline yet (fresh load or just stopped); avoids a false sound on first paint

function playPomoSound(kind, soundEnabled) {
  if (soundEnabled === false) return;
  try {
    const audio = new Audio(chrome.runtime.getURL(`sounds/${kind}.wav`));
    audio.volume = 0.55;
    audio.play().catch(() => {});
  } catch (e) {}
}

function pomoRemainingMs(state) {
  if (!state || !state.active) return 0;
  if (state.paused) return Math.max(state.remainingMs || 0, 0);
  return Math.max(state.endsAt - Date.now(), 0);
}

function paintPomoRing(state) {
  const totalMs = Math.max((state.phaseMinutes || 1) * 60 * 1000, 1);
  const remainingMs = pomoRemainingMs(state);
  const fraction = Math.min(Math.max(remainingMs / totalMs, 0), 1);

  const ring = $("#pomoRingProgress");
  if (ring) ring.style.strokeDashoffset = String(POMO_RING_CIRCUMFERENCE * (1 - fraction));
  const tick = $("#pomoRingTick");
  if (tick) {
    tick.style.transform = `rotate(${360 * fraction}deg)`;
    tick.classList.remove("fl-ticking");
    void tick.offsetWidth; // restart the per-second pulse
    tick.classList.add("fl-ticking");
  }
  $("#pomoRingTime").textContent = formatMMSS(remainingMs);
  $("#pomoRingLabel").textContent = POMO_PHASE_RING_LABEL[state.phase] || "";
  $("#pomoPhaseTitle").textContent = (state.paused ? "Paused — " : "") + (POMO_PHASE_LABEL[state.phase] || "");
  $("#pomoPauseBtn").textContent = state.paused ? "Resume" : "Pause";

  const card = $("#pomoStatusCard");
  card.classList.remove("phase-work", "phase-short", "phase-long");
  card.classList.add(`phase-${state.phase}`);
}

function renderPomoDots(state, settings) {
  const cycles = Math.max(settings.cyclesBeforeLongBreak || 4, 1);
  const doneInCycle = (state.cyclesDone || 0) % cycles;
  $("#pomoDots").innerHTML = Array.from({ length: cycles })
    .map((_, i) => `<span class="pomo-dot${i < doneInCycle ? " filled" : ""}"></span>`)
    .join("");
}

function stopPomoTick() {
  if (pomoTickHandle) {
    clearInterval(pomoTickHandle);
    pomoTickHandle = null;
  }
}

function startPomoTick() {
  if (pomoTickHandle) return; // already ticking
  pomoTickHandle = setInterval(async () => {
    const { pomodoroState } = await chrome.storage.local.get("pomodoroState");
    if (!pomodoroState || !pomodoroState.active) {
      stopPomoTick();
      renderPomodoroPanel();
      return;
    }
    if (pomoLastPhase !== null && pomoLastPhase !== pomodoroState.phase) {
      renderPomodoroPanel(); // phase just changed — full re-render handles the sound + dots
      return;
    }
    paintPomoRing(pomodoroState);
  }, 1000);
}

async function renderPomodoroPanel() {
  const { pomodoroState, pomodoroSettings, pomodoroStats = {} } = await chrome.storage.local.get([
    "pomodoroState",
    "pomodoroSettings",
    "pomodoroStats",
  ]);
  const state = pomodoroState || { active: false };
  const settings = { ...DEFAULT_POMODORO_SETTINGS_CLIENT, ...(pomodoroSettings || {}) };
  const day = new Date().toISOString().slice(0, 10);
  const completedToday = pomodoroStats[day] || 0;
  $("#pomoStatLine").textContent = `${completedToday} focus session${completedToday === 1 ? "" : "s"} completed today`;

  if (state.active) {
    $("#pomoStatusCard").style.display = "block";
    $("#pomoSetupCard").style.display = "none";

    if (pomoLastPhase !== null && pomoLastPhase !== state.phase) {
      playPomoSound(state.phase === "work" ? "start" : "end", settings.soundEnabled);
    }
    pomoLastPhase = state.phase;

    paintPomoRing(state);
    renderPomoDots(state, settings);
    startPomoTick();
  } else {
    $("#pomoStatusCard").style.display = "none";
    $("#pomoSetupCard").style.display = "block";
    stopPomoTick();
    pomoLastPhase = null;

    // Keep the setup form pre-filled with whatever was last used.
    $("#pomoWorkMin").value = settings.workMinutes;
    $("#pomoShortMin").value = settings.shortBreakMinutes;
    $("#pomoLongMin").value = settings.longBreakMinutes;
    $("#pomoCycles").value = settings.cyclesBeforeLongBreak;
    $("#pomoSoundToggle").checked = settings.soundEnabled !== false;
  }
}

function readPomoSettingsForm() {
  return {
    workMinutes: parseInt($("#pomoWorkMin").value, 10) || DEFAULT_POMODORO_SETTINGS_CLIENT.workMinutes,
    shortBreakMinutes: parseInt($("#pomoShortMin").value, 10) || DEFAULT_POMODORO_SETTINGS_CLIENT.shortBreakMinutes,
    longBreakMinutes: parseInt($("#pomoLongMin").value, 10) || DEFAULT_POMODORO_SETTINGS_CLIENT.longBreakMinutes,
    cyclesBeforeLongBreak: parseInt($("#pomoCycles").value, 10) || DEFAULT_POMODORO_SETTINGS_CLIENT.cyclesBeforeLongBreak,
    soundEnabled: $("#pomoSoundToggle").checked,
  };
}

$("#pomoStartBtn").addEventListener("click", async () => {
  const settings = readPomoSettingsForm();
  await chrome.runtime.sendMessage({ type: "startPomodoro", settings });
  playPomoSound("start", settings.soundEnabled);
  pomoLastPhase = "work"; // baseline set now so the first tick doesn't re-trigger the sound
  renderPomodoroPanel();
  renderGridDots();
});

$("#pomoPauseBtn").addEventListener("click", async () => {
  const { pomodoroState } = await chrome.storage.local.get("pomodoroState");
  if (pomodoroState && pomodoroState.paused) {
    await chrome.runtime.sendMessage({ type: "resumePomodoro" });
  } else {
    await chrome.runtime.sendMessage({ type: "pausePomodoro" });
  }
  renderPomodoroPanel();
});

$("#pomoSkipBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "skipPomodoroPhase" });
  renderPomodoroPanel();
});

$("#pomoStopBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "stopPomodoro" });
  stopPomoTick();
  pomoLastPhase = null;
  renderPomodoroPanel();
  renderGridDots();
});

function openPomodoroFullscreen() {
  chrome.tabs.create({ url: chrome.runtime.getURL("pomodoro.html") });
}
$("#pomoFullscreenBtn").addEventListener("click", openPomodoroFullscreen);
$("#pomoFullscreenBtnIdle").addEventListener("click", openPomodoroFullscreen);

/* ============ Feature: Pie (mandatory-task gate) ============ */
/* Same action/display split as the panels above: Start/Cancel go through
   background.js via sendMessage (it owns blocking every other tab), while
   this panel just polls storage once a second for a live progress pie. The
   percentage only actually moves when content.js reports active seconds
   spent on the mandatory domain, so updates land in the same ~1-5s cadence
   as the on-page badge — this is a usage-driven gate, not a fixed countdown,
   so there's no local ticking-down of a number the way the other timers do. */

function describePieSlice(cx, cy, r, percent) {
  percent = Math.min(Math.max(percent, 0), 1);
  if (percent <= 0.0005) return "";
  if (percent >= 0.9995) {
    // A single 360° arc is degenerate in SVG, so draw a full circle as two halves.
    return `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`;
  }
  const angle = percent * 360;
  const startRad = -Math.PI / 2;
  const endRad = startRad + (Math.PI / 180) * angle;
  const x1 = cx + r * Math.cos(startRad);
  const y1 = cy + r * Math.sin(startRad);
  const x2 = cx + r * Math.cos(endRad);
  const y2 = cy + r * Math.sin(endRad);
  const largeArc = angle > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
}

let pieTickHandle = null;

function paintPieSlice(pieGate) {
  const required = pieGate.requiredSeconds || 0;
  const used = pieGate.usedSeconds || 0;
  const fraction = required > 0 ? Math.min(used / required, 1) : 0;
  $("#pieSlice").setAttribute("d", describePieSlice(60, 60, 52, fraction));
  $("#piePct").textContent = `${Math.round(fraction * 100)}%`;
  $("#pieDomainLabel").textContent = pieGate.domain || "—";
  const requiredMin = Math.round(required / 60);
  const usedMin = Math.floor(used / 60);
  $("#pieTimeLine").textContent = `${usedMin} / ${requiredMin} min done`;
}

function stopPieTick() {
  if (pieTickHandle) {
    clearInterval(pieTickHandle);
    pieTickHandle = null;
  }
}

function startPieTick() {
  if (pieTickHandle) return;
  pieTickHandle = setInterval(async () => {
    const { pieGate } = await chrome.storage.local.get("pieGate");
    if (!pieGate || !pieGate.active) {
      stopPieTick();
      renderPiePanel();
      return;
    }
    paintPieSlice(pieGate);
  }, 1000);
}

async function renderPiePanel() {
  const { pieGate } = await chrome.storage.local.get("pieGate");

  if (pieGate && pieGate.active) {
    $("#pieStatusCard").style.display = "block";
    $("#pieSetupCard").style.display = "none";
    paintPieSlice(pieGate);
    startPieTick();
  } else {
    $("#pieStatusCard").style.display = "none";
    $("#pieSetupCard").style.display = "block";
    stopPieTick();
  }
}

$("#pieUseCurrentBtn").addEventListener("click", async () => {
  const tab = await getCurrentTab();
  $("#pieDomainInput").value = domainOf(tab.url) || "";
});

$("#pieStartBtn").addEventListener("click", async () => {
  const domain = $("#pieDomainInput").value.trim();
  const minutes = parseInt($("#pieMinutesInput").value, 10);
  if (!domain) {
    $("#pieDomainInput").focus();
    return;
  }
  if (!minutes || minutes <= 0) {
    $("#pieMinutesInput").focus();
    return;
  }
  await chrome.runtime.sendMessage({ type: "startPieGate", domain, minutes });
  renderPiePanel();
  renderGridDots();
});

$("#pieCancelBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "cancelPieGate" });
  stopPieTick();
  renderPiePanel();
  renderGridDots();
});

// Reflect whatever key is actually assigned in chrome://extensions/shortcuts,
// so the hint never goes stale if the person changes it.
function formatShortcutKey(raw) {
  if (!raw) return "Not set";
  return raw.replace(/\+/g, " + ");
}

async function renderShortcutHint() {
  if (!chrome.commands || !chrome.commands.getAll) return;
  chrome.commands.getAll((commands) => {
    const cmd = (commands || []).find((c) => c.name === "toggle-break");
    const label = $("#shortcutKeyLabel");
    if (label) label.textContent = formatShortcutKey(cmd && cmd.shortcut);
  });
}

$("#editShortcutBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});

// Any external change (the keyboard shortcut, another tab's "Cancel break",
// or the timer running out in the background) reflects here immediately.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.breakLock) {
    renderBreakPanel();
    renderGridDots();
  }
  if (area === "local" && (changes.pomodoroState || changes.pomodoroSettings)) {
    renderPomodoroPanel();
    renderGridDots();
  }
  if (area === "local" && changes.pieGate) {
    renderPiePanel();
    renderGridDots();
  }
});

renderAllStaticIcons();
populatePresetSiteSelect();
renderFocusSection();
renderAggregate();
renderLimits();
renderCooldowns();
renderExceptions();
renderSectionRules();
renderAdBlock();
renderTimeTracker();
renderNudgeToggle();
renderBreakPanel();
renderPomodoroPanel();
renderPiePanel();
renderShortcutHint();
renderGridDots();
