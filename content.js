(function () {
  function getDomain() {
    return location.hostname.replace(/^www\./, "");
  }

  // Minutes-only display: "1h 05m left today" / "45m left today" / "0m left today".
  // Internally everything still ticks and reports in whole seconds for accuracy —
  // only the on-screen text has been simplified to drop the seconds unit.
  function formatTime(totalSeconds) {
    totalSeconds = Math.max(Math.floor(totalSeconds), 0);
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    if (h > 0) {
      return `${h}h ${String(m).padStart(2, "0")}m left today`;
    }
    return `${m}m left today`;
  }

  // Checks whether `pathname` falls under the path-prefix `pattern`, on a segment
  // boundary — so "/shorts" matches "/shorts" and "/shorts/abc123" but not
  // "/shortsvideo". Pattern "/" only matches the bare root path.
  function pathMatches(pathname, pattern) {
    if (pattern === "/") return pathname === "/" || pathname === "";
    if (!pathname.startsWith(pattern)) return false;
    const rest = pathname.slice(pattern.length);
    return rest === "" || rest[0] === "/" || rest[0] === "?";
  }

  let tracked = false;
  let remainingSeconds = null;
  let pendingSecondsToFlush = 0;

  let aggEnabled = false;
  let aggRemainingSeconds = null;
  let pendingAggSecondsToFlush = 0;

  // Feature J (burst sessions): only ticks while phase === "active" — once
  // background.js flips a domain to "cooldown" it also redirects this tab to
  // blocked.html, so there's nothing left here to keep counting down.
  let cooldownTracked = false;
  let cooldownPhase = "active";
  let cooldownRemainingSessionSeconds = null;
  let pendingCooldownSecondsToFlush = 0;

  // Feature F (Time Tracker): unlike the trackers above, this always
  // accumulates for every domain — with a limit set or not — so the popup's
  // Time Tracker panel can show total usage across all of Chrome.
  let pendingDomainSecondsToFlush = 0;

  let sectionRulesForDomain = [];
  let activeSectionRule = null; // currently-matched "timer" mode rule, if any
  let sectionRemainingSeconds = null;
  let pendingSectionSecondsToFlush = 0;
  let lastPathname = location.pathname;

  // Feature I (Pie): only ever active on the ONE domain the mandatory gate
  // names — every other tab is being redirected by background.js already, so
  // this just needs to report active time on the matching tab and show how
  // much is left before the gate lifts.
  let pieGateActive = false;
  let pieGateRemainingSeconds = null;
  let pendingPieGateSecondsToFlush = 0;

  // Feature: 30-minute scroll nudge — a friendly toast, not a block. Fires
  // once per 30-minute block of ACTIVE time on this domain today (reusing the
  // same domainUsage total Feature F/Time Tracker already keeps).
  const SCROLL_NUDGE_INTERVAL_SECONDS = 30 * 60;
  let scrollNudgeEnabled = true;
  let lastNudgeMilestone = 0;

  function createBadge() {
    const badge = document.createElement("div");
    badge.id = "focus-lock-badge";
    Object.assign(badge.style, {
      position: "fixed",
      top: "12px",
      right: "12px",
      zIndex: 2147483647,
      background: "#151519",
      color: "#F5F5F7",
      fontFamily: "Inter, -apple-system, sans-serif",
      fontSize: "12.5px",
      fontWeight: "600",
      padding: "8px 12px",
      borderRadius: "10px",
      boxShadow: "0 4px 16px rgba(0,0,0,0.35)",
      border: "1px solid #26262C",
      display: "flex",
      flexDirection: "column",
      gap: "4px",
      pointerEvents: "none",
      opacity: "0.92",
      fontVariantNumeric: "tabular-nums",
    });
    badge.innerHTML =
      '<div id="focus-lock-row-site" style="display:flex;align-items:center;gap:8px;">' +
      '<span id="focus-lock-dot" style="width:7px;height:7px;border-radius:50%;background:#00D9A3;display:inline-block;flex-shrink:0;"></span>' +
      '<span id="focus-lock-text">--</span>' +
      "</div>" +
      '<div id="focus-lock-row-agg" style="display:flex;align-items:center;gap:8px;">' +
      '<span id="focus-lock-agg-dot" style="width:7px;height:7px;border-radius:50%;background:#7C5CFF;display:inline-block;flex-shrink:0;"></span>' +
      '<span id="focus-lock-agg-text">--</span>' +
      "</div>" +
      '<div id="focus-lock-row-section" style="display:flex;align-items:center;gap:8px;">' +
      '<span id="focus-lock-section-dot" style="width:7px;height:7px;border-radius:50%;background:#FFB020;display:inline-block;flex-shrink:0;"></span>' +
      '<span id="focus-lock-section-text">--</span>' +
      "</div>" +
      '<div id="focus-lock-row-pie" style="display:flex;align-items:center;gap:8px;">' +
      '<span id="focus-lock-pie-dot" style="width:7px;height:7px;border-radius:50%;background:#FFD060;display:inline-block;flex-shrink:0;"></span>' +
      '<span id="focus-lock-pie-text">--</span>' +
      "</div>" +
      '<div id="focus-lock-row-cooldown" style="display:flex;align-items:center;gap:8px;">' +
      '<span id="focus-lock-cooldown-dot" style="width:7px;height:7px;border-radius:50%;background:#00D9A3;display:inline-block;flex-shrink:0;"></span>' +
      '<span id="focus-lock-cooldown-text">--</span>' +
      "</div>";
    document.documentElement.appendChild(badge);
    return badge;
  }

  function removeBadge() {
    const el = document.getElementById("focus-lock-badge");
    if (el) el.remove();
  }

  function renderBadge() {
    const sectionActive = !!activeSectionRule && sectionRemainingSeconds !== null;
    const cooldownActive = cooldownTracked && cooldownPhase === "active" && cooldownRemainingSessionSeconds !== null;
    if (!tracked && !aggEnabled && !sectionActive && !pieGateActive && !cooldownActive) {
      removeBadge();
      return;
    }
    const badge = document.getElementById("focus-lock-badge") || createBadge();

    const siteRow = document.getElementById("focus-lock-row-site");
    if (tracked && remainingSeconds !== null) {
      siteRow.style.display = "flex";
      document.getElementById("focus-lock-text").textContent = formatTime(remainingSeconds);
      document.getElementById("focus-lock-dot").style.background =
        remainingSeconds <= 300 ? "#E0294B" : "#00D9A3"; // turns red under 5 minutes left
    } else {
      siteRow.style.display = "none";
    }

    const aggRow = document.getElementById("focus-lock-row-agg");
    if (aggEnabled && aggRemainingSeconds !== null) {
      aggRow.style.display = "flex";
      document.getElementById("focus-lock-agg-text").textContent =
        formatTime(aggRemainingSeconds).replace("left today", "left today (all sites)");
      document.getElementById("focus-lock-agg-dot").style.background =
        aggRemainingSeconds <= 300 ? "#E0294B" : "#7C5CFF";
    } else {
      aggRow.style.display = "none";
    }

    const sectionRow = document.getElementById("focus-lock-row-section");
    if (sectionActive) {
      sectionRow.style.display = "flex";
      document.getElementById("focus-lock-section-text").textContent =
        formatTime(sectionRemainingSeconds).replace("left today", `left today (${activeSectionRule.label})`);
      document.getElementById("focus-lock-section-dot").style.background =
        sectionRemainingSeconds <= 300 ? "#E0294B" : "#FFB020";
    } else {
      sectionRow.style.display = "none";
    }

    const pieRow = document.getElementById("focus-lock-row-pie");
    if (pieGateActive && pieGateRemainingSeconds !== null) {
      pieRow.style.display = "flex";
      const m = Math.ceil(pieGateRemainingSeconds / 60);
      document.getElementById("focus-lock-pie-text").textContent =
        pieGateRemainingSeconds <= 0 ? "Task done — unlocking…" : `${m}m left to unlock Chrome`;
    } else {
      pieRow.style.display = "none";
    }

    const cooldownRow = document.getElementById("focus-lock-row-cooldown");
    if (cooldownActive) {
      cooldownRow.style.display = "flex";
      document.getElementById("focus-lock-cooldown-text").textContent =
        formatTime(cooldownRemainingSessionSeconds).replace("left today", "left this session");
      document.getElementById("focus-lock-cooldown-dot").style.background =
        cooldownRemainingSessionSeconds <= 120 ? "#E0294B" : "#00D9A3"; // turns red under 2 minutes left
    } else {
      cooldownRow.style.display = "none";
    }
  }

  function syncFromBackground() {
    const domain = getDomain();
    chrome.runtime.sendMessage({ type: "getRemaining", domain }, (res) => {
      if (chrome.runtime.lastError || !res) return;
      tracked = !!res.tracked;
      if (tracked) remainingSeconds = res.remainingSeconds;
      renderBadge();
    });
    chrome.runtime.sendMessage({ type: "getAggregateRemaining", domain }, (res) => {
      if (chrome.runtime.lastError || !res) return;
      aggEnabled = !!res.enabled; // false for exempt/exception domains too
      if (aggEnabled) aggRemainingSeconds = res.remainingSeconds;
      renderBadge();
    });
    chrome.runtime.sendMessage({ type: "getPieGateStatus" }, (res) => {
      if (chrome.runtime.lastError || !res) return;
      pieGateActive = !!res.active && res.domain === domain;
      if (pieGateActive) pieGateRemainingSeconds = res.remainingSeconds;
      renderBadge();
    });
    chrome.runtime.sendMessage({ type: "getCooldownStatus", domain }, (res) => {
      if (chrome.runtime.lastError || !res) return;
      cooldownTracked = !!res.tracked;
      if (cooldownTracked) {
        cooldownPhase = res.phase;
        cooldownRemainingSessionSeconds = res.remainingSessionSeconds;
      }
      renderBadge();
    });
    chrome.runtime.sendMessage({ type: "getDomainUsageToday", domain }, (res) => {
      if (chrome.runtime.lastError || !res) return;
      scrollNudgeEnabled = res.nudgeEnabled !== false;
      // Baseline from what's already accrued today, so re-opening a tab after
      // crossing a milestone earlier doesn't immediately re-fire the nudge.
      lastNudgeMilestone = Math.floor((res.totalSecondsToday || 0) / SCROLL_NUDGE_INTERVAL_SECONDS);
    });
    loadSectionRules(() => evaluateSection());
  }

  function isPageActive() {
    return document.hasFocus() && document.visibilityState === "visible";
  }

  function flushUsage() {
    const domain = getDomain();
    if (pendingSecondsToFlush > 0) {
      const secondsToSend = pendingSecondsToFlush;
      pendingSecondsToFlush = 0;
      chrome.runtime.sendMessage({ type: "addUsage", domain, seconds: secondsToSend }, (res) => {
        if (chrome.runtime.lastError || !res || !res.tracked) return;
        remainingSeconds = res.remainingSeconds; // authoritative correction from storage
        renderBadge();
      });
    }
    if (pendingAggSecondsToFlush > 0) {
      const aggSecondsToSend = pendingAggSecondsToFlush;
      pendingAggSecondsToFlush = 0;
      chrome.runtime.sendMessage({ type: "addAggregateUsage", domain, seconds: aggSecondsToSend }, (res) => {
        if (chrome.runtime.lastError || !res || !res.enabled) return;
        aggRemainingSeconds = res.remainingSeconds; // authoritative correction from storage
        renderBadge();
      });
    }
    if (pendingDomainSecondsToFlush > 0) {
      const domainSecondsToSend = pendingDomainSecondsToFlush;
      pendingDomainSecondsToFlush = 0;
      chrome.runtime.sendMessage({ type: "addDomainUsage", domain, seconds: domainSecondsToSend }, (res) => {
        if (chrome.runtime.lastError || !res) return;
        if (typeof res.totalSecondsToday === "number") checkScrollNudge(res.totalSecondsToday);
      });
    }
    if (pendingCooldownSecondsToFlush > 0) {
      const cooldownSecondsToSend = pendingCooldownSecondsToFlush;
      pendingCooldownSecondsToFlush = 0;
      chrome.runtime.sendMessage({ type: "addCooldownUsage", domain, seconds: cooldownSecondsToSend }, (res) => {
        if (chrome.runtime.lastError || !res || !res.tracked) return;
        cooldownPhase = res.phase;
        if (res.phase === "active") {
          cooldownRemainingSessionSeconds = res.remainingSessionSeconds; // authoritative correction from storage
        }
        // If phase just flipped to "cooldown", background.js already redirected
        // this tab to blocked.html — nothing more to render here.
        renderBadge();
      });
    }
    if (pendingPieGateSecondsToFlush > 0) {
      const pieSecondsToSend = pendingPieGateSecondsToFlush;
      pendingPieGateSecondsToFlush = 0;
      chrome.runtime.sendMessage({ type: "addPieGateUsage", domain, seconds: pieSecondsToSend }, (res) => {
        if (chrome.runtime.lastError || !res) return;
        if (res.unlocked) {
          pieGateActive = false;
          pieGateRemainingSeconds = null;
          renderBadge();
          return;
        }
        pieGateActive = res.active;
        if (pieGateActive) pieGateRemainingSeconds = res.remainingSeconds; // authoritative correction from storage
        renderBadge();
      });
    }
    flushSectionUsage();
  }

  /* ============ Break lock: freeze this tab in place ============ */
  /* Unlike the redirect-based blocked.html used elsewhere, a break lock never
     navigates a tab that was already open — it only overlays a full-screen
     countdown on TOP of the existing page. The page underneath keeps running
     exactly as it was (unsaved form text, video position, app state, etc.),
     so everything is exactly where you left it once the break ends. Every tab
     picks this up independently by listening for the shared "breakLock"
     storage key changing, so the popup doesn't need to message every tab. */

  let breakLockTickTimer = null;
  const BREAK_RING_CIRCUMFERENCE = 2 * Math.PI * 52;

  // Only the tab the person is actually looking at plays a chime — otherwise
  // every frozen background tab would play it at once.
  function playBreakSound(kind) {
    if (document.visibilityState !== "visible") return;
    try {
      const audio = new Audio(chrome.runtime.getURL(`sounds/${kind}.wav`));
      audio.volume = 0.55;
      audio.play().catch(() => {});
    } catch (e) {}
  }

  function buildOverlay() {
    const overlay = document.createElement("div");
    overlay.id = "focus-lock-break-overlay";
    Object.assign(overlay.style, {
      position: "fixed",
      inset: "0",
      zIndex: "2147483647",
      background: "rgba(11,11,14,0.97)",
      color: "#F5F5F7",
      fontFamily: "'Segoe UI', Inter, -apple-system, sans-serif",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      backdropFilter: "blur(6px)",
    });
    overlay.innerHTML = `
      <div style="max-width:380px;text-align:center;padding:36px;background:#151519;border:1px solid #26262C;border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,0.5);">
        <div style="width:116px;height:116px;margin:0 auto 18px;position:relative;">
          <svg viewBox="0 0 120 120" style="width:100%;height:100%;transform:rotate(-90deg);overflow:visible;">
            <circle cx="60" cy="60" r="52" fill="none" stroke="#26262C" stroke-width="7"></circle>
            <circle id="fl-ov-ring" cx="60" cy="60" r="52" fill="none" stroke="#7C5CFF" stroke-width="7" stroke-linecap="round"
              stroke-dasharray="${BREAK_RING_CIRCUMFERENCE.toFixed(1)}" stroke-dashoffset="0"
              style="transition:stroke-dashoffset 0.9s linear;filter:drop-shadow(0 0 6px rgba(124,92,255,0.6));"></circle>
            <circle id="fl-ov-tick" cx="60" cy="8" r="5" fill="#F5F5F7"
              style="transform-origin:60px 60px;transition:transform 0.9s linear;filter:drop-shadow(0 0 4px rgba(245,245,247,0.8));"></circle>
          </svg>
          <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums;">
            <span id="fl-ov-countdown" style="font-size:23px;font-weight:700;">--:--</span>
          </div>
        </div>
        <div style="font-size:17px;font-weight:700;margin-bottom:8px;">
          <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#7C5CFF;margin-right:6px;animation:fl-ov-pulse 1.6s ease-in-out infinite;"></span>Tab on ice — go touch grass 🌿
        </div>
        <div style="font-size:13px;color:#8B8B93;line-height:1.55;margin-bottom:6px;">
          Relax bestie — your page is exactly as you left it, nothing closed, nothing lost. It's just chillin' under here until your break ends 🧊
        </div>
        <button id="fl-ov-cancel" style="margin-top:14px;background:#151519;color:#8B8B93;border:1px solid #26262C;border-radius:10px;padding:9px 18px;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit;">nah cancel the break 😮‍💨</button>
      </div>
      <style>
        @keyframes fl-ov-pulse{0%,100%{opacity:1}50%{opacity:.4}}
        @keyframes fl-ov-tickpulse{0%{opacity:1;} 60%{opacity:.55;} 100%{opacity:1;}}
        #fl-ov-tick.fl-ticking{ animation:fl-ov-tickpulse 1s ease-out; }
      </style>
    `;
    document.documentElement.appendChild(overlay);
    overlay.querySelector("#fl-ov-cancel").addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "cancelBreakLock" }, () => void chrome.runtime.lastError);
    });
    return overlay;
  }

  function showBreakOverlay(breakLock) {
    const overlay = document.getElementById("focus-lock-break-overlay") || buildOverlay();
    const totalSeconds = Math.max(breakLock.minutes * 60, 1);

    function tick() {
      const remaining = Math.max((breakLock.endsAt - Date.now()) / 1000, 0);
      const fraction = remaining / totalSeconds;
      const m = Math.floor(remaining / 60);
      const s = Math.floor(remaining % 60);
      const countdownEl = document.getElementById("fl-ov-countdown");
      if (countdownEl) countdownEl.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;

      const ring = document.getElementById("fl-ov-ring");
      if (ring) ring.style.strokeDashoffset = String(BREAK_RING_CIRCUMFERENCE * (1 - fraction));

      // The tick mark sweeps smoothly around the ring, meeting it back at the
      // top exactly when time runs out — a subtle "advancing clock hand" feel.
      const tickDot = document.getElementById("fl-ov-tick");
      if (tickDot) {
        tickDot.style.transform = `rotate(${360 * fraction}deg)`;
        tickDot.classList.remove("fl-ticking");
        void tickDot.offsetWidth; // restart the per-second pulse animation
        tickDot.classList.add("fl-ticking");
      }

      if (remaining <= 0) hideBreakOverlay();
    }
    tick();
    clearInterval(breakLockTickTimer);
    breakLockTickTimer = setInterval(tick, 1000);

    // Block keyboard input from reaching the frozen page underneath.
    document.addEventListener("keydown", swallowKeysDuringBreak, true);
  }

  function swallowKeysDuringBreak(e) {
    if (document.getElementById("focus-lock-break-overlay")) {
      e.stopPropagation();
      e.preventDefault();
    }
  }

  function hideBreakOverlay() {
    clearInterval(breakLockTickTimer);
    const overlay = document.getElementById("focus-lock-break-overlay");
    if (overlay) overlay.remove();
    document.removeEventListener("keydown", swallowKeysDuringBreak, true);
  }

  function syncBreakOverlayFromStorage() {
    chrome.storage.local.get("breakLock", ({ breakLock }) => {
      if (chrome.runtime.lastError) return;
      if (breakLock && breakLock.active && breakLock.endsAt > Date.now()) {
        showBreakOverlay(breakLock);
      } else {
        hideBreakOverlay();
      }
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.breakLock) {
      const wasActive = !!(changes.breakLock.oldValue && changes.breakLock.oldValue.active);
      const isActive = !!(changes.breakLock.newValue && changes.breakLock.newValue.active);
      if (!wasActive && isActive) playBreakSound("start");
      if (wasActive && !isActive) playBreakSound("end");
      syncBreakOverlayFromStorage();
    }
    if (area === "local" && changes.pieGate) {
      const gate = changes.pieGate.newValue;
      const stillMatches = !!(gate && gate.active && gate.domain === getDomain());
      pieGateActive = stillMatches;
      if (stillMatches) {
        pieGateRemainingSeconds = Math.max((gate.requiredSeconds || 0) - (gate.usedSeconds || 0), 0);
      } else {
        pieGateRemainingSeconds = null;
      }
      renderBadge();
    }
    if (area === "local" && changes.adBlockEnabled && isYouTubeDomain()) {
      if (changes.adBlockEnabled.newValue) startYouTubeAdSkipper();
      else stopYouTubeAdSkipper();
    }
  });

  /* ============ Section rules: block or time-limit one part of a site (e.g. YouTube
     Shorts, Instagram Reels) while leaving the rest of the site untouched. Because
     these sites are single-page apps, the URL can change without a full page
     reload, so the 1-second tick below also watches location.pathname and
     re-evaluates which section (if any) is currently active. ============ */

  function loadSectionRules(cb) {
    chrome.runtime.sendMessage({ type: "getSectionRules", domain: getDomain() }, (res) => {
      if (chrome.runtime.lastError || !res) return;
      sectionRulesForDomain = res.rules || [];
      applyRemoveModeCss();
      if (cb) cb();
    });
  }

  // "remove" mode rules ship CSS selectors for the nav links/buttons that lead to
  // that section (e.g. the Shorts icon, the Reels tab). Hiding them site-wide —
  // not just while on that path — means there's nothing to tempt a click at all.
  function applyRemoveModeCss() {
    let style = document.getElementById("focus-lock-remove-style");
    const removeRules = sectionRulesForDomain.filter(
      (r) => r.mode === "remove" && Array.isArray(r.selectors) && r.selectors.length > 0
    );
    if (removeRules.length === 0) {
      if (style) style.remove();
      return;
    }
    const allSelectors = removeRules.flatMap((r) => r.selectors);
    const css = allSelectors.map((sel) => `${sel} { display: none !important; }`).join("\n");
    if (!style) {
      style = document.createElement("style");
      style.id = "focus-lock-remove-style";
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = css;
  }

  function matchSectionRule(pathname) {
    const candidates = sectionRulesForDomain.filter((r) => pathMatches(pathname, r.pattern));
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.pattern.length - a.pattern.length); // most specific wins
    return candidates[0];
  }

  function evaluateSection() {
    const rule = matchSectionRule(location.pathname);

    // "remove" mode hides the entry points site-wide (see applyRemoveModeCss),
    // but if this exact path is reached anyway (typed URL, old bookmark, a link
    // the CSS didn't catch), it falls back to the same redirect as "block".
    if (rule && (rule.mode === "block" || rule.mode === "remove")) {
      location.replace(
        chrome.runtime.getURL("blocked.html") + `?reason=section-block&label=${encodeURIComponent(rule.label)}`
      );
      return;
    }

    if (rule && rule.mode === "timer") {
      if (!activeSectionRule || activeSectionRule.id !== rule.id) {
        flushSectionUsage();
        activeSectionRule = rule;
        sectionRemainingSeconds = null;
        chrome.runtime.sendMessage({ type: "getSectionRemaining", id: rule.id }, (res) => {
          if (chrome.runtime.lastError || !res || !res.tracked) return;
          if (!activeSectionRule || activeSectionRule.id !== rule.id) return; // navigated away already
          sectionRemainingSeconds = res.remainingSeconds;
          if (sectionRemainingSeconds <= 0) {
            location.replace(
              chrome.runtime.getURL("blocked.html") +
                `?reason=section-limit&label=${encodeURIComponent(rule.label)}`
            );
            return;
          }
          renderBadge();
        });
      }
    } else if (activeSectionRule) {
      flushSectionUsage();
      activeSectionRule = null;
      sectionRemainingSeconds = null;
      renderBadge();
    }
  }

  function flushSectionUsage() {
    if (pendingSectionSecondsToFlush <= 0 || !activeSectionRule) {
      pendingSectionSecondsToFlush = 0;
      return;
    }
    const rule = activeSectionRule;
    const secondsToSend = pendingSectionSecondsToFlush;
    pendingSectionSecondsToFlush = 0;
    chrome.runtime.sendMessage({ type: "addSectionUsage", id: rule.id, seconds: secondsToSend }, (res) => {
      if (chrome.runtime.lastError || !res || !res.tracked) return;
      if (!activeSectionRule || activeSectionRule.id !== rule.id) return;
      sectionRemainingSeconds = res.remainingSeconds;
      if (sectionRemainingSeconds <= 0) {
        location.replace(
          chrome.runtime.getURL("blocked.html") + `?reason=section-limit&label=${encodeURIComponent(rule.label)}`
        );
        return;
      }
      renderBadge();
    });
  }

  // Local 1-second tick: gives an immediately-visible decreasing countdown, while
  // batching the real usage back to the background every 5 seconds (or immediately
  // once a timer hits zero) so a limit is never missed. Every timer here — site,
  // aggregate, and section — is gated on isPageActive(): time only counts while
  // this tab is the one actually focused and visible, never just for being open
  // in the background.
  setInterval(() => {
    if (location.pathname !== lastPathname) {
      lastPathname = location.pathname;
      evaluateSection();
    }

    if (!isPageActive()) return;
    let shouldFlush = false;

    pendingDomainSecondsToFlush += 1;
    if (pendingDomainSecondsToFlush >= 5) shouldFlush = true;

    if (tracked && remainingSeconds !== null) {
      remainingSeconds = Math.max(remainingSeconds - 1, 0);
      pendingSecondsToFlush += 1;
      if (pendingSecondsToFlush >= 5 || remainingSeconds === 0) shouldFlush = true;
    }

    if (aggEnabled && aggRemainingSeconds !== null) {
      aggRemainingSeconds = Math.max(aggRemainingSeconds - 1, 0);
      pendingAggSecondsToFlush += 1;
      if (pendingAggSecondsToFlush >= 5 || aggRemainingSeconds === 0) shouldFlush = true;
    }

    if (activeSectionRule && sectionRemainingSeconds !== null) {
      sectionRemainingSeconds = Math.max(sectionRemainingSeconds - 1, 0);
      pendingSectionSecondsToFlush += 1;
      if (pendingSectionSecondsToFlush >= 5 || sectionRemainingSeconds === 0) shouldFlush = true;
    }

    if (pieGateActive && pieGateRemainingSeconds !== null) {
      pieGateRemainingSeconds = Math.max(pieGateRemainingSeconds - 1, 0);
      pendingPieGateSecondsToFlush += 1;
      if (pendingPieGateSecondsToFlush >= 5 || pieGateRemainingSeconds === 0) shouldFlush = true;
    }

    if (cooldownTracked && cooldownPhase === "active" && cooldownRemainingSessionSeconds !== null) {
      cooldownRemainingSessionSeconds = Math.max(cooldownRemainingSessionSeconds - 1, 0);
      pendingCooldownSecondsToFlush += 1;
      if (pendingCooldownSecondsToFlush >= 5 || cooldownRemainingSessionSeconds === 0) shouldFlush = true;
    }

    if (tracked || aggEnabled || activeSectionRule || pieGateActive || cooldownTracked) renderBadge();
    if (shouldFlush) flushUsage();
  }, 1000);

  // Full resync every 20s to correct drift and pick up limit/exception/section
  // changes made in the popup.
  setInterval(syncFromBackground, 20000);

  document.addEventListener("visibilitychange", () => {
    if (isPageActive()) syncFromBackground();
    else flushUsage();
  });
  window.addEventListener("blur", flushUsage);
  window.addEventListener("beforeunload", flushUsage);

  /* ============ Feature: 30-minute scroll nudge — FULL-SCREEN FREEZE ============ */
  /* Upgraded from a tiny side-toast to a full-screen overlay that freezes all
     interaction for 10 seconds, forcing a real pause before the choice to keep
     scrolling can even be made. The 10-second freeze is the point — it's not a
     block, it's a mandatory 10-second thought. */
  const SCROLL_NUDGE_LINES = [
    "bhai, 30 mins ho gaye scrolling mein 💀 thoda sochte hain",
    "yrr, itna scroll karega toh phone ki battery aur teri dono khatam ho jayengi 🔋",
    "the algorithm doesn't love you back bro. it literally gets paid when you stay 🙃",
    "POV: you opened this for '2 minutes' exactly 30 mins ago 🫠",
    "yaar, chai le le, phone nahi 🍵 you deserve a hot beverage not a hot take",
    "your FYP isn't going anywhere. it'll be here when you get back 🌱",
    "bestie your to-do list is literally crying rn 📝",
    "real ones close the tab right now — are you a real one? 👀",
    "bhai the scroll is infinite but your time isn't ⏳ sochlo",
    "not you still here after 30 mins 😭 the main character leaves the scene",
    "scrolling marathon complete 🏅 gold medal for procrastination goes to… you",
    "your brain called, it wants its dopamine back 🧠 take 10 seconds",
    "this content will still exist tomorrow. your focus window? shorter 💀",
    "fr fr, 30 mins of short-form content just rewired your attention span a little 🔄",
    "the app's job is to keep you here. your job is to leave. who's winning rn? 👁️",
  ];
  let lastNudgeLineIndex = -1;

  const SCROLL_NUDGE_FACTS = [
    { emoji: "🧠", title: "Your dopamine is being farmed", body: "Every scroll loads exactly one new reward — enough to keep you hunting, never enough to satisfy. That's the architecture, not an accident." },
    { emoji: "⏳", title: "Time distortion is literally real", body: "Fast content warps your perception of time. Your brain genuinely undercounts how long you've been here by 2-3x." },
    { emoji: "📉", title: "Attention span compounds", body: "Each short-form binge shortens the gap before you need the next hit. It gets harder over time, not easier." },
    { emoji: "🌙", title: "Sleep damage starts here", body: "Late-night scrolling suppresses melatonin even with night mode on. Same screen, same damage." },
    { emoji: "🔄", title: "Infinite feeds have no end by design", body: "There is no natural stopping point. Your brain has to manufacture one. That's what just happened — use it." },
    { emoji: "💰", title: "You are the product rn", body: "Every extra second is ad inventory. The app's job is to maximize your time here. Your job is to leave." },
    { emoji: "🎯", title: "Context switching costs", body: "Every 30-min scroll session adds ~20 min of recovery time before you can properly focus on something else." },
    { emoji: "📱", title: "The FYP knows your weak spots", body: "Recommendation algorithms are optimised for maximum watch time, not your wellbeing. It's not personal — it's a business model." },
  ];

  function pickNudgeLine() {
    let idx = Math.floor(Math.random() * SCROLL_NUDGE_LINES.length);
    if (idx === lastNudgeLineIndex) idx = (idx + 1) % SCROLL_NUDGE_LINES.length;
    lastNudgeLineIndex = idx;
    return SCROLL_NUDGE_LINES[idx];
  }

  function buildNudgeStyleOnce() {
    if (document.getElementById("focus-lock-nudge-style")) return;
    const style = document.createElement("style");
    style.id = "focus-lock-nudge-style";
    style.textContent = `
      @keyframes fl-nudge-in{ from{ opacity:0; transform:scale(1.03); } to{ opacity:1; transform:scale(1); } }
      @keyframes fl-nudge-out{ from{ opacity:1; transform:scale(1); } to{ opacity:0; transform:scale(0.97); } }
      @keyframes fl-nudge-shake{ 0%,100%{ transform:rotate(0deg); } 20%{ transform:rotate(-10deg); } 40%{ transform:rotate(10deg); } 60%{ transform:rotate(-7deg); } 80%{ transform:rotate(7deg); } }
      @keyframes fl-nudge-ring{ from{ stroke-dashoffset:0; } to{ stroke-dashoffset:251.3; } }
      @keyframes fl-nudge-pulse{ 0%,100%{ opacity:1; } 50%{ opacity:.45; } }
      @keyframes fl-nudge-slidein{ from{ opacity:0; transform:translateY(10px); } to{ opacity:1; transform:translateY(0); } }
      #focus-lock-nudge-overlay{ animation:fl-nudge-in .35s cubic-bezier(.2,.9,.3,1.1) forwards; }
      #focus-lock-nudge-overlay.fl-out{ animation:fl-nudge-out .3s ease forwards; }
      #focus-lock-nudge-overlay .fl-shake{ animation:fl-nudge-shake .7s ease-in-out .2s both; }
      #focus-lock-nudge-overlay .fl-ring-drain{ animation:fl-nudge-ring 10s linear forwards; }
      #focus-lock-nudge-overlay .fl-pulse{ animation:fl-nudge-pulse 1.4s ease-in-out infinite; }
      #focus-lock-nudge-overlay .fl-fact{ animation:fl-nudge-slidein .4s ease .1s both; }
      #focus-lock-nudge-overlay .fl-choice-btn{
        cursor:pointer; font-family:'Segoe UI',Inter,-apple-system,sans-serif;
        border-radius:12px; padding:13px 20px; font-size:14px; font-weight:700;
        transition:opacity .15s ease, transform .15s ease; border:none;
      }
      #focus-lock-nudge-overlay .fl-choice-btn:hover:not(.fl-locked){ opacity:.88; transform:translateY(-1px); }
      #focus-lock-nudge-overlay .fl-choice-btn:active:not(.fl-locked){ transform:scale(.96); }
      #focus-lock-nudge-overlay .fl-choice-btn.fl-locked{ opacity:.35; cursor:not-allowed; }
      #focus-lock-nudge-overlay .fl-primary{ background:linear-gradient(135deg,#7C5CFF,#00D9A3); color:#fff; }
      #focus-lock-nudge-overlay .fl-ghost{ background:rgba(245,245,247,0.06); color:#8B8B93; border:1px solid #26262C !important; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function showScrollNudge() {
    buildNudgeStyleOnce();
    const existing = document.getElementById("focus-lock-nudge-overlay");
    if (existing) existing.remove();

    const FREEZE_SECS = 10;
    const line = pickNudgeLine();
    const fact = SCROLL_NUDGE_FACTS[Math.floor(Math.random() * SCROLL_NUDGE_FACTS.length)];
    const CIRC = 2 * Math.PI * 40; // r=40 → ≈251.3

    const overlay = document.createElement("div");
    overlay.id = "focus-lock-nudge-overlay";
    Object.assign(overlay.style, {
      position: "fixed",
      inset: "0",
      zIndex: "2147483647",
      background: "rgba(11,11,14,0.96)",
      backdropFilter: "blur(12px)",
      WebkitBackdropFilter: "blur(12px)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      fontFamily: "'Segoe UI', Inter, -apple-system, sans-serif",
      color: "#F5F5F7",
    });

    overlay.innerHTML = `
      <div style="max-width:500px;width:92%;text-align:center;padding:40px 32px;background:#151519;border:1px solid #26262C;border-radius:24px;box-shadow:0 32px 80px rgba(0,0,0,0.7);">

        <!-- countdown ring -->
        <div style="position:relative;width:104px;height:104px;margin:0 auto 22px;">
          <svg viewBox="0 0 100 100" style="width:100%;height:100%;transform:rotate(-90deg);overflow:visible;">
            <circle cx="50" cy="50" r="40" fill="none" stroke="#26262C" stroke-width="5"></circle>
            <circle class="fl-ring-drain" cx="50" cy="50" r="40" fill="none" stroke="#7C5CFF" stroke-width="5"
              stroke-linecap="round" stroke-dasharray="${CIRC.toFixed(1)}" stroke-dashoffset="0"
              style="filter:drop-shadow(0 0 8px rgba(124,92,255,0.65));"></circle>
          </svg>
          <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;">
            <span class="fl-shake" style="font-size:30px;line-height:1;">📱</span>
            <span id="fl-freeze-sec" style="font-size:10px;font-weight:700;color:#8B8B93;margin-top:3px;letter-spacing:.04em;">${FREEZE_SECS}s</span>
          </div>
        </div>

        <!-- badge -->
        <div style="display:inline-flex;align-items:center;gap:6px;background:rgba(124,92,255,0.14);border:1px solid rgba(124,92,255,0.3);border-radius:20px;padding:4px 14px;margin-bottom:16px;">
          <span class="fl-pulse" style="width:6px;height:6px;border-radius:50%;background:#7C5CFF;display:inline-block;flex-shrink:0;"></span>
          <span style="font-size:10.5px;font-weight:700;color:#7C5CFF;letter-spacing:.06em;text-transform:uppercase;">30-min check-in</span>
        </div>

        <!-- main line -->
        <div style="font-size:19px;font-weight:800;line-height:1.35;margin-bottom:6px;">${line}</div>

        <!-- fact card -->
        <div class="fl-fact" style="background:#1D1D22;border:1px solid #26262C;border-radius:14px;padding:14px 16px;margin:16px 0 22px;text-align:left;">
          <div style="font-size:13px;font-weight:700;color:#F5F5F7;margin-bottom:5px;">${fact.emoji} ${fact.title}</div>
          <div style="font-size:12px;color:#8B8B93;line-height:1.6;">${fact.body}</div>
        </div>

        <!-- freeze message -->
        <div id="fl-freeze-msg" style="font-size:12.5px;color:#8B8B93;margin-bottom:18px;">
          Sit with it for <b id="fl-freeze-count" style="color:#F5F5F7;">${FREEZE_SECS}</b> seconds first — you can't skip this 🫠
        </div>

        <!-- action buttons -->
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          <button class="fl-choice-btn fl-primary fl-locked" id="fl-nudge-stop">I'm logging off ✌️</button>
          <button class="fl-choice-btn fl-ghost fl-locked" id="fl-nudge-continue">keep scrolling anyway</button>
        </div>

        <div style="font-size:10.5px;color:#8B8B93;opacity:.55;margin-top:14px;">you can't skip the countdown. that's the whole point.</div>
      </div>
    `;

    document.documentElement.appendChild(overlay);

    // --- Freeze: swallow all events so nothing on the page fires ---
    function swallowAll(e) {
      const t = e.target;
      if (t && (t.id === "fl-nudge-stop" || t.id === "fl-nudge-continue")) return;
      e.stopPropagation();
      if (e.type !== "mousemove" && e.type !== "mouseenter" && e.type !== "mouseleave") {
        e.preventDefault();
      }
    }
    const SWALLOW_EVENTS = ["click","mousedown","mouseup","keydown","keyup","keypress","touchstart","touchend","touchmove"];
    SWALLOW_EVENTS.forEach(ev => document.addEventListener(ev, swallowAll, true));

    function unfreeze() {
      SWALLOW_EVENTS.forEach(ev => document.removeEventListener(ev, swallowAll, true));
    }

    // --- 10-second countdown ---
    let secsLeft = FREEZE_SECS;
    const secEl  = document.getElementById("fl-freeze-sec");
    const cntEl  = document.getElementById("fl-freeze-count");
    const msgEl  = document.getElementById("fl-freeze-msg");
    const stopBtn = document.getElementById("fl-nudge-stop");
    const contBtn = document.getElementById("fl-nudge-continue");

    const ticker = setInterval(() => {
      secsLeft--;
      if (secEl)  secEl.textContent  = secsLeft + "s";
      if (cntEl)  cntEl.textContent  = secsLeft;
      if (secsLeft <= 0) {
        clearInterval(ticker);
        if (msgEl)  msgEl.textContent = "ok, now choose wisely 👇";
        if (stopBtn) stopBtn.classList.remove("fl-locked");
        if (contBtn) contBtn.classList.remove("fl-locked");
        unfreeze();
      }
    }, 1000);

    function dismiss() {
      clearInterval(ticker);
      unfreeze();
      overlay.classList.add("fl-out");
      setTimeout(() => overlay.remove(), 320);
    }

    if (stopBtn) stopBtn.addEventListener("click", () => {
      if (stopBtn.classList.contains("fl-locked")) return;
      dismiss();
      // small send-off toast
      const sendoff = document.createElement("div");
      sendoff.id = "focus-lock-sendoff";
      Object.assign(sendoff.style, {
        position:"fixed", bottom:"22px", right:"22px", zIndex:"2147483647",
        background:"#151519", border:"1px solid #7C5CFF", borderRadius:"14px",
        padding:"13px 18px", fontFamily:"'Segoe UI',Inter,-apple-system,sans-serif",
        color:"#F5F5F7", fontSize:"13.5px", fontWeight:"700",
        boxShadow:"0 8px 30px rgba(124,92,255,0.3)", opacity:"0",
        transition:"opacity .3s ease",
      });
      sendoff.textContent = "proud of you fr 🫡 go get stuff done";
      document.documentElement.appendChild(sendoff);
      requestAnimationFrame(() => { sendoff.style.opacity = "1"; });
      setTimeout(() => { sendoff.style.opacity = "0"; setTimeout(() => sendoff.remove(), 300); }, 3000);
    });

    if (contBtn) contBtn.addEventListener("click", () => {
      if (contBtn.classList.contains("fl-locked")) return;
      dismiss();
    });
  }

  function checkScrollNudge(totalSecondsToday) {
    if (!scrollNudgeEnabled) return;
    if (!isPageActive()) return; // only nudge the tab actually being looked at
    const milestone = Math.floor(totalSecondsToday / SCROLL_NUDGE_INTERVAL_SECONDS);
    if (milestone > lastNudgeMilestone) {
      lastNudgeMilestone = milestone;
      showScrollNudge();
    }
  }

  /* ============ Feature E (continued): YouTube-specific ad handling ============ */
  /* declarativeNetRequest (background.js) can't safely block the ad VIDEO
     STREAM itself — it comes from the same googlevideo.com CDN as real video
     content, so blocking that domain would break YouTube outright, not just
     its ads. This fills the gap at the DOM level instead: hide the in-feed /
     sidebar / masthead ad placements via CSS, and for whatever video ad does
     start playing, click "Skip" the instant it's available, or mute +
     fast-forward it to the end if it isn't skippable. Only runs on YouTube,
     and only while Feature E (ad blocking) is switched on. */

  let ytAdCheckTimer = null;
  let ytAdWasPlaying = false;
  let ytPreAdMuted = null;

  function isYouTubeDomain() {
    const d = getDomain();
    return d === "youtube.com" || d === "m.youtube.com";
  }

  function applyYouTubeAdBlockCss() {
    if (document.getElementById("focus-lock-yt-ad-style")) return;
    const style = document.createElement("style");
    style.id = "focus-lock-yt-ad-style";
    style.textContent = `
      ytd-display-ad-renderer, ytd-promoted-sparkles-web-renderer, ytd-promoted-video-renderer,
      ytd-in-feed-ad-layout-renderer, ytd-ad-slot-renderer, ytd-companion-slot-renderer,
      ytd-action-companion-ad-renderer, #masthead-ad, ytd-banner-promo-renderer,
      .ytp-ad-overlay-container, .ytp-ad-image-overlay, .ytp-ad-text, .ytp-ad-preview-container
        { display: none !important; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function removeYouTubeAdBlockCss() {
    const el = document.getElementById("focus-lock-yt-ad-style");
    if (el) el.remove();
  }

  function tryHandleVideoAd() {
    const player = document.querySelector(".html5-video-player");
    const adShowing = !!(
      player &&
      (player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting"))
    );

    if (!adShowing) {
      // Ad just ended — restore whatever mute state the viewer actually had.
      if (ytAdWasPlaying && ytPreAdMuted !== null) {
        const video = document.querySelector("video.html5-main-video, video");
        if (video) video.muted = ytPreAdMuted;
        ytPreAdMuted = null;
      }
      ytAdWasPlaying = false;
      return;
    }

    if (!ytAdWasPlaying) {
      const video = document.querySelector("video.html5-main-video, video");
      ytPreAdMuted = video ? video.muted : null;
    }
    ytAdWasPlaying = true;

    // 1) A visible, clickable skip button is the cleanest outcome — take it
    // the moment it appears rather than waiting out the skip countdown.
    const skipBtn = document.querySelector(
      ".ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-container button"
    );
    if (skipBtn) {
      skipBtn.click();
      return;
    }

    // 2) No skip button yet (or an unskippable ad) — mute it and jump straight
    // to the end instead of sitting through it in silence.
    const video = document.querySelector("video.html5-main-video, video");
    if (video && video.duration && isFinite(video.duration)) {
      video.muted = true;
      if (video.duration - video.currentTime > 0.3) {
        video.currentTime = video.duration;
      }
    }
  }

  function startYouTubeAdSkipper() {
    if (!isYouTubeDomain()) return;
    applyYouTubeAdBlockCss();
    if (ytAdCheckTimer) return;
    ytAdCheckTimer = setInterval(tryHandleVideoAd, 400);
  }

  function stopYouTubeAdSkipper() {
    if (ytAdCheckTimer) {
      clearInterval(ytAdCheckTimer);
      ytAdCheckTimer = null;
    }
    removeYouTubeAdBlockCss();
  }

  if (isYouTubeDomain()) {
    chrome.storage.local.get("adBlockEnabled", ({ adBlockEnabled }) => {
      if (chrome.runtime.lastError) return;
      if (adBlockEnabled) startYouTubeAdSkipper();
    });
  }



  // ─── Multi-Provider AI Chat Panel ────────────────────────────────────────────
  // Ghost button → click or Ctrl+Shift+Space → glass panel with 5 AI providers.
  // ChatGPT · Claude · Gemini · Perplexity · Google — all stream via API, inline.
  (function injectAIChat() {
    if (document.getElementById("fl-gpt-root")) return;

    // ── provider configs ──────────────────────────────────────────────────────────
    const PROVIDERS = [
      { id: "openai",     label: "ChatGPT",    model: "gpt-4o-mini",           storageKey: "openaiApiKey",     color: "#10A37F", keyHint: "sk-…",      keyUrl: "https://platform.openai.com/api-keys",           keyTest: k => k.startsWith("sk-") },
      { id: "claude",     label: "Claude",     model: "claude-3.5-haiku",       storageKey: "claudeApiKey",     color: "#D97706", keyHint: "sk-ant-…",  keyUrl: "https://console.anthropic.com/settings/keys",    keyTest: k => k.startsWith("sk-ant-") },
      { id: "gemini",     label: "Gemini",     model: "gemini-2.0-flash",       storageKey: "geminiApiKey",     color: "#4285F4", keyHint: "AIza…",     keyUrl: "https://aistudio.google.com/app/apikey",         keyTest: k => k.startsWith("AIza") },
      { id: "perplexity", label: "Perplexity", model: "sonar",                  storageKey: "perplexityApiKey", color: "#20B2AA", keyHint: "pplx-…",    keyUrl: "https://www.perplexity.ai/settings/api",         keyTest: k => k.startsWith("pplx-") },
      { id: "google",     label: "Google",     model: "gemini-1.5-pro",         storageKey: "geminiApiKey",     color: "#EA4335", keyHint: "AIza…",     keyUrl: "https://aistudio.google.com/app/apikey",         keyTest: k => k.startsWith("AIza") },
    ];
    let curP = PROVIDERS[0];

    // ── helpers ───────────────────────────────────────────────────────────────────
    const POS_KEY = "fl_gpt_btn_pos";
    function loadPos() {
      try { const r = localStorage.getItem(POS_KEY); if (r) return JSON.parse(r); } catch (_) {}
      return { right: 18, bottom: 80 };
    }
    function savePos(p) { try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch (_) {} }
    function esc(t) { return t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
    function hexRgb(hex) { const n=parseInt(hex.slice(1),16); return [(n>>16)&255,(n>>8)&255,n&255]; }

    function md(text) {
      let out = text.replace(/```(\w*)\n?([\s\S]*?)```/g, (_,l,c) => `<pre class="fl-pre"><code>${esc(c.trim())}</code></pre>`);
      out = out.replace(/`([^`\n]+)`/g, (_,c) => `<code class="fl-ic">${esc(c)}</code>`);
      out = out.replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>");
      out = out.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      out = out.replace(/\*(.+?)\*/g, "<em>$1</em>");
      out = out.replace(/^### (.+)$/gm, '<p class="fl-h3">$1</p>');
      out = out.replace(/^## (.+)$/gm,  '<p class="fl-h2">$1</p>');
      out = out.replace(/^# (.+)$/gm,   '<p class="fl-h1">$1</p>');
      out = out.replace(/^---+$/gm, '<hr class="fl-hr">');
      out = out.replace(/^[-*] (.+)$/gm, '<li class="fl-li">$1</li>');
      out = out.replace(/^\d+\. (.+)$/gm, '<li class="fl-li fl-oli">$1</li>');
      out = out.replace(/\n{2,}/g, '<div class="fl-br"></div>');
      out = out.replace(/\n/g, "<br>");
      return out;
    }

    function providerEmoji(id) {
      return { openai:"✦", claude:"🧡", gemini:"✨", perplexity:"🔍", google:"🌐" }[id] || "✦";
    }

    // ── shadow root ───────────────────────────────────────────────────────────────
    const host = document.createElement("div");
    host.id = "fl-gpt-root";
    Object.assign(host.style, { position: "fixed", inset: "0", zIndex: "2147483646", pointerEvents: "none" });
    document.documentElement.appendChild(host);
    const shadow = host.attachShadow({ mode: "closed" });

    // ── styles ────────────────────────────────────────────────────────────────────
    const style = document.createElement("style");
    style.textContent = `
      *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

      #fl-btn {
        position: fixed; width: 40px; height: 40px; border-radius: 50%;
        background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.12);
        backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
        box-shadow: 0 2px 16px rgba(0,0,0,0.22);
        cursor: pointer; pointer-events: all;
        display: flex; align-items: center; justify-content: center;
        opacity: 0.2; color: #fff;
        transition: opacity .2s, background .2s, box-shadow .2s, transform .15s;
        user-select: none; touch-action: none;
      }
      #fl-btn:hover { opacity:0.92; background:rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.28); box-shadow:0 4px 24px rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.4); transform:scale(1.1); }
      #fl-btn.open  { opacity:0.95; background:rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.3);  box-shadow:0 4px 24px rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.45); }

      #fl-panel {
        position: fixed; bottom: 80px; right: 18px; width: 420px;
        max-height: calc(100vh - 120px);
        background: rgba(9,10,14,0.93);
        backdrop-filter: blur(30px) saturate(160%); -webkit-backdrop-filter: blur(30px) saturate(160%);
        border: 1px solid rgba(255,255,255,0.1); border-radius: 20px;
        box-shadow: 0 32px 100px rgba(0,0,0,0.8), 0 0 0 1px rgba(255,255,255,0.04) inset;
        display: flex; flex-direction: column; overflow: hidden; pointer-events: all;
        opacity: 0; transform: translateY(10px) scale(0.97);
        transition: opacity .22s ease, transform .22s ease; visibility: hidden;
      }
      #fl-panel.open { opacity:1; transform:translateY(0) scale(1); visibility:visible; }

      #fl-hdr {
        display: flex; align-items: center; gap: 10px;
        padding: 13px 16px 12px; border-bottom: 1px solid rgba(255,255,255,0.07); flex-shrink: 0;
      }
      .fl-gpt-dot {
        width: 28px; height: 28px; border-radius: 8px; flex-shrink: 0;
        background: linear-gradient(135deg,rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.22),rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.44));
        border: 1px solid rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.3);
        display: flex; align-items: center; justify-content: center; font-size: 14px;
      }
      #fl-title {
        flex: 1; font-family: Inter,-apple-system,sans-serif;
        font-size: 13.5px; font-weight: 700; color: #f0f0f2; letter-spacing: -.01em;
      }
      #fl-title span { color:rgba(255,255,255,0.38); font-weight:500; font-size:11.5px; margin-left:5px; }
      .fl-hdr-btn {
        width:28px; height:28px; border-radius:7px; flex-shrink:0;
        background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.09);
        color:rgba(255,255,255,0.45); cursor:pointer;
        display:flex; align-items:center; justify-content:center;
        transition:background .15s,color .15s; pointer-events:all; font-size:13px;
      }
      .fl-hdr-btn:hover { background:rgba(255,255,255,0.12); color:#fff; }
      #fl-key-btn:hover  { background:rgba(250,200,0,0.15); color:#fac800; border-color:rgba(250,200,0,0.3); }
      #fl-close-btn:hover{ background:rgba(224,41,75,0.18);  color:#e0294b; border-color:rgba(224,41,75,0.3); }

      /* ── provider tabs ── */
      #fl-tabs {
        display: flex; gap: 3px; padding: 8px 10px 0; flex-shrink: 0;
        overflow-x: auto; scrollbar-width: none;
      }
      #fl-tabs::-webkit-scrollbar { display: none; }
      .fl-tab {
        flex: 1; min-width: 0; padding: 5px 3px; border-radius: 7px;
        background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.07);
        color: rgba(255,255,255,0.35); cursor: pointer;
        font-family: Inter,-apple-system,sans-serif; font-size: 10.5px; font-weight: 600;
        text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        transition: background .15s, color .15s, border-color .15s; pointer-events: all;
        line-height: 1.2;
      }
      .fl-tab:hover { background: rgba(255,255,255,0.09); color: rgba(255,255,255,0.65); }
      .fl-tab.active {
        background: rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.16);
        border-color: rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.45);
        color: rgb(var(--fl-r),var(--fl-g),var(--fl-b));
      }
      #fl-tab-div { height:1px; background:rgba(255,255,255,0.07); margin:8px 0 0; flex-shrink:0; }

      /* ── setup screen ── */
      #fl-setup {
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        gap: 13px; padding: 26px 24px; flex: 1;
        font-family: Inter,-apple-system,sans-serif;
      }
      #fl-setup.hidden { display: none; }
      .fl-setup-icon {
        width:50px; height:50px; border-radius:15px;
        background:linear-gradient(135deg,rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.13),rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.28));
        border:1px solid rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.3);
        display:flex; align-items:center; justify-content:center; font-size:22px;
      }
      .fl-setup-title { font-size:15px; font-weight:700; color:#f0f0f2; }
      .fl-setup-sub   { font-size:12px; color:rgba(255,255,255,0.35); text-align:center; line-height:1.6; }
      .fl-setup-sub a { color:rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.9); text-decoration:none; }
      .fl-setup-sub a:hover { text-decoration:underline; }
      .fl-key-row { display:flex; gap:8px; width:100%; }
      .fl-key-input {
        flex:1; min-width:0;
        background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12);
        border-radius:10px; padding:9px 12px;
        font-family:inherit; font-size:12.5px; color:#f0f0f2;
        outline:none; caret-color:rgb(var(--fl-r),var(--fl-g),var(--fl-b));
      }
      .fl-key-input:focus { border-color:rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.5); background:rgba(255,255,255,0.08); }
      .fl-key-input::placeholder { color:rgba(255,255,255,0.2); }
      .fl-save-btn {
        padding:9px 18px; border-radius:10px;
        background:rgb(var(--fl-r),var(--fl-g),var(--fl-b)); border:none; color:#fff;
        font-family:inherit; font-size:13px; font-weight:600; cursor:pointer;
        white-space:nowrap; transition:opacity .15s,transform .1s; pointer-events:all;
      }
      .fl-save-btn:hover { opacity:0.82; transform:translateY(-1px); }
      .fl-err { font-size:11.5px; color:#e0294b; text-align:center; min-height:16px; }

      /* ── chat area ── */
      #fl-chat {
        flex:1; overflow-y:auto; padding:14px 14px 8px;
        display:flex; flex-direction:column; gap:12px; scroll-behavior:smooth;
      }
      #fl-chat.hidden { display:none; }
      #fl-chat::-webkit-scrollbar { width:4px; }
      #fl-chat::-webkit-scrollbar-thumb { background:rgba(255,255,255,0.1); border-radius:2px; }

      .fl-msg { display:flex; gap:8px; animation:fl-fadein .2s ease; }
      @keyframes fl-fadein { from{opacity:0;transform:translateY(4px)} to{opacity:1;transform:none} }
      .fl-msg.user { flex-direction:row-reverse; }
      .fl-avatar {
        width:26px; height:26px; border-radius:7px; flex-shrink:0;
        display:flex; align-items:center; justify-content:center; font-size:13px; margin-top:2px;
      }
      .fl-msg.user .fl-avatar { background:rgba(124,92,255,0.25); }
      .fl-msg.bot  .fl-avatar { background:rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.2); }
      .fl-bubble {
        max-width:82%; padding:9px 13px; border-radius:14px;
        font-family:Inter,-apple-system,sans-serif; font-size:13.5px; line-height:1.65; word-break:break-word;
      }
      .fl-msg.user .fl-bubble { background:rgba(124,92,255,0.22); border:1px solid rgba(124,92,255,0.25); color:#f0f0f2; border-radius:14px 14px 4px 14px; }
      .fl-msg.bot  .fl-bubble { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); color:#e8e8ec; border-radius:14px 14px 14px 4px; }

      .fl-bubble .fl-h1 { font-size:15px; font-weight:700; color:#fff; margin:6px 0 2px; }
      .fl-bubble .fl-h2 { font-size:14px; font-weight:700; color:#f0f0f2; margin:5px 0 2px; }
      .fl-bubble .fl-h3 { font-size:13.5px; font-weight:600; color:#e8e8ec; margin:4px 0 1px; }
      .fl-bubble .fl-hr { border:none; border-top:1px solid rgba(255,255,255,0.12); margin:8px 0; }
      .fl-bubble .fl-li { margin-left:16px; margin-bottom:3px; display:list-item; list-style-type:disc; }
      .fl-bubble .fl-oli{ list-style-type:decimal; }
      .fl-bubble .fl-br { height:7px; }
      .fl-bubble .fl-pre {
        background:rgba(0,0,0,0.35); border:1px solid rgba(255,255,255,0.1);
        border-radius:8px; padding:10px 12px; margin:8px 0;
        overflow-x:auto; font-size:12px; font-family:'JetBrains Mono','Fira Code','Cascadia Code',monospace;
      }
      .fl-bubble .fl-pre code { color:#a8d8a8; }
      .fl-bubble .fl-ic {
        background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.1);
        border-radius:4px; padding:1px 5px; font-size:12px;
        font-family:'JetBrains Mono','Fira Code',monospace; color:#a8d8a8;
      }

      .fl-typing { display:flex; gap:4px; align-items:center; padding:4px 0; }
      .fl-typing span {
        width:6px; height:6px; border-radius:50%;
        background:rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.6);
        animation:fl-bounce .9s ease-in-out infinite;
      }
      .fl-typing span:nth-child(2){animation-delay:.15s}
      .fl-typing span:nth-child(3){animation-delay:.3s}
      @keyframes fl-bounce{0%,80%,100%{transform:translateY(0);opacity:.4}40%{transform:translateY(-5px);opacity:1}}

      .fl-err-msg {
        font-family:Inter,-apple-system,sans-serif; font-size:12.5px; color:#e0294b;
        background:rgba(224,41,75,0.1); border:1px solid rgba(224,41,75,0.2);
        border-radius:10px; padding:9px 13px;
      }

      #fl-input-bar {
        display:flex; align-items:flex-end; gap:8px; padding:10px 12px 12px;
        border-top:1px solid rgba(255,255,255,0.07); background:rgba(0,0,0,0.12); flex-shrink:0;
      }
      #fl-input-bar.hidden { display:none; }
      #fl-textarea {
        flex:1; min-width:0;
        background:rgba(255,255,255,0.06); border:1.5px solid rgba(255,255,255,0.1);
        border-radius:12px; padding:9px 12px;
        font-family:Inter,-apple-system,sans-serif; font-size:13.5px; color:#f0f0f2;
        outline:none; caret-color:rgb(var(--fl-r),var(--fl-g),var(--fl-b)); resize:none;
        line-height:1.5; max-height:120px; overflow-y:auto; transition:border-color .15s;
      }
      #fl-textarea:focus { border-color:rgba(var(--fl-r),var(--fl-g),var(--fl-b),0.5); background:rgba(255,255,255,0.08); }
      #fl-textarea::placeholder { color:rgba(255,255,255,0.22); }
      #fl-send {
        width:36px; height:36px; border-radius:10px; flex-shrink:0;
        background:rgb(var(--fl-r),var(--fl-g),var(--fl-b)); border:none; color:#fff;
        display:flex; align-items:center; justify-content:center;
        cursor:pointer; pointer-events:all; transition:opacity .15s,transform .1s; opacity:0.5;
      }
      #fl-send.ready { opacity:1; }
      #fl-send.ready:hover { opacity:0.82; transform:scale(1.08); }

      #fl-actions {
        display:flex; align-items:center; justify-content:space-between;
        padding:6px 14px 0; flex-shrink:0;
      }
      #fl-actions.hidden { display:none; }
      .fl-action-link {
        font-family:Inter,-apple-system,sans-serif; font-size:11px; font-weight:500;
        color:rgba(255,255,255,0.25); cursor:pointer; background:none; border:none;
        padding:4px 0; pointer-events:all; transition:color .15s;
      }
      .fl-action-link:hover { color:rgba(255,255,255,0.55); }
      #fl-model-label { font-family:Inter,-apple-system,sans-serif; font-size:10.5px; color:rgba(255,255,255,0.2); }
    `;
    shadow.appendChild(style);

    // ── ghost button ──────────────────────────────────────────────────────────────
    const btn = document.createElement("button");
    btn.id = "fl-btn";
    btn.title = "AI Chat  (Ctrl+Shift+Space)";
    btn.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;
    const savedPos = loadPos();
    btn.style.right  = savedPos.right  + "px";
    btn.style.bottom = savedPos.bottom + "px";
    shadow.appendChild(btn);

    // ── panel structure ────────────────────────────────────────────────────────────
    const panel = document.createElement("div");
    panel.id = "fl-panel";

    // header
    const hdr = document.createElement("div");
    hdr.id = "fl-hdr";
    hdr.innerHTML = `
      <div class="fl-gpt-dot" id="fl-dot"></div>
      <div id="fl-title">AI Chat <span id="fl-subtitle"></span></div>
      <button class="fl-hdr-btn" id="fl-key-btn" title="Change API key">🔑</button>
      <button class="fl-hdr-btn" id="fl-close-btn" title="Close (Esc)">
        <svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><line x1="1" y1="1" x2="13" y2="13"/><line x1="13" y1="1" x2="1" y2="13"/></svg>
      </button>
    `;
    panel.appendChild(hdr);

    // provider tabs
    const tabsWrap = document.createElement("div");
    tabsWrap.id = "fl-tabs";
    PROVIDERS.forEach(p => {
      const t = document.createElement("button");
      t.className = "fl-tab" + (p.id === curP.id ? " active" : "");
      t.dataset.pid = p.id;
      t.textContent = p.label;
      tabsWrap.appendChild(t);
    });
    panel.appendChild(tabsWrap);
    const tabDiv = document.createElement("div");
    tabDiv.id = "fl-tab-div";
    panel.appendChild(tabDiv);

    // setup screen (content rendered dynamically)
    const setup = document.createElement("div");
    setup.id = "fl-setup";
    panel.appendChild(setup);

    // chat area
    const chat = document.createElement("div");
    chat.id = "fl-chat";
    chat.className = "hidden";
    panel.appendChild(chat);

    // actions bar
    const actions = document.createElement("div");
    actions.id = "fl-actions";
    actions.className = "hidden";
    actions.innerHTML = `
      <button class="fl-action-link" id="fl-new-chat">+ New chat</button>
      <span id="fl-model-label"></span>
      <button class="fl-action-link" id="fl-change-key">Change key</button>
    `;
    panel.appendChild(actions);

    // input bar
    const inputBar = document.createElement("div");
    inputBar.id = "fl-input-bar";
    inputBar.className = "hidden";
    inputBar.innerHTML = `
      <textarea id="fl-textarea" rows="1" placeholder="Ask anything…" spellcheck="false"></textarea>
      <button id="fl-send" title="Send (Enter)">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
      </button>
    `;
    panel.appendChild(inputBar);
    shadow.appendChild(panel);

    // ── element refs ──────────────────────────────────────────────────────────────
    const subtitleEl   = shadow.getElementById("fl-subtitle");
    const dotEl        = shadow.getElementById("fl-dot");
    const keyBtn       = shadow.getElementById("fl-key-btn");
    const closeBtn     = shadow.getElementById("fl-close-btn");
    const newChatBtn   = shadow.getElementById("fl-new-chat");
    const changeKeyBtn = shadow.getElementById("fl-change-key");
    const modelLbl     = shadow.getElementById("fl-model-label");
    const textarea     = shadow.getElementById("fl-textarea");
    const sendBtn      = shadow.getElementById("fl-send");

    // ── state ─────────────────────────────────────────────────────────────────────
    let isOpen    = false;
    let hasKey    = false;
    let streaming = false;
    let port      = null;
    const histories = {};
    function history() { return histories[curP.id] || (histories[curP.id] = []); }

    function getPort() {
      if (!port || !port.name) {
        port = chrome.runtime.connect({ name: "gpt-stream" });
        port.onDisconnect.addListener(() => { port = null; });
      }
      return port;
    }

    // ── accent color ──────────────────────────────────────────────────────────────
    function setAccent(color) {
      const [r,g,b] = hexRgb(color);
      host.style.setProperty("--fl-r", r);
      host.style.setProperty("--fl-g", g);
      host.style.setProperty("--fl-b", b);
    }

    // ── apply current provider to UI ──────────────────────────────────────────────
    function applyProvider() {
      setAccent(curP.color);
      dotEl.textContent     = providerEmoji(curP.id);
      subtitleEl.textContent = curP.model;
      modelLbl.textContent   = curP.model;
      tabsWrap.querySelectorAll(".fl-tab").forEach(t =>
        t.classList.toggle("active", t.dataset.pid === curP.id));
    }

    // ── render setup screen for current provider ──────────────────────────────────
    function renderSetup(errMsg) {
      let hostname = "";
      try { hostname = new URL(curP.keyUrl).hostname; } catch (_) { hostname = curP.keyUrl; }
      setup.innerHTML = `
        <div class="fl-setup-icon">${providerEmoji(curP.id)}</div>
        <div class="fl-setup-title">Enter your ${curP.label} API key</div>
        <div class="fl-setup-sub">
          Saved locally in your browser — only sent directly to ${curP.label}.<br>
          <a href="${curP.keyUrl}" target="_blank">Get a key at ${hostname} →</a>
        </div>
        <div class="fl-key-row">
          <input class="fl-key-input" id="fl-key-input" type="password"
            placeholder="${curP.keyHint}" autocomplete="off" spellcheck="false"/>
          <button class="fl-save-btn" id="fl-save-key">Save</button>
        </div>
        <div class="fl-err" id="fl-key-err">${esc(errMsg || "")}</div>
      `;
      const ki = shadow.getElementById("fl-key-input");
      const sk = shadow.getElementById("fl-save-key");
      const ke = shadow.getElementById("fl-key-err");
      sk.addEventListener("click", () => {
        const k = ki.value.trim();
        if (!curP.keyTest(k)) {
          ke.textContent = `Key should start with "${curP.keyHint.replace("…","")}"`;
          return;
        }
        ke.textContent = "";
        getPort().postMessage({ type: "saveKey", key: k, provider: curP.id, storageKey: curP.storageKey });
      });
      ki.addEventListener("keydown", e => { if (e.key === "Enter") sk.click(); });
      setTimeout(() => ki && ki.focus(), 60);
    }

    // ── screen switching ──────────────────────────────────────────────────────────
    function showSetup(errMsg) {
      renderSetup(errMsg);
      setup.classList.remove("hidden");
      chat.classList.add("hidden");
      actions.classList.add("hidden");
      inputBar.classList.add("hidden");
    }
    function showChat() {
      setup.classList.add("hidden");
      chat.classList.remove("hidden");
      actions.classList.remove("hidden");
      inputBar.classList.remove("hidden");
      setTimeout(() => textarea && textarea.focus(), 60);
    }
    function checkKey() {
      getPort().postMessage({ type: "getKey", provider: curP.id, storageKey: curP.storageKey });
    }

    // ── tab switching ─────────────────────────────────────────────────────────────
    tabsWrap.addEventListener("click", e => {
      const tab = e.target.closest(".fl-tab");
      if (!tab || tab.dataset.pid === curP.id) return;
      curP = PROVIDERS.find(p => p.id === tab.dataset.pid);
      applyProvider();
      chat.innerHTML = "";
      hasKey = false;
      checkKey();
    });

    // ── message rendering ─────────────────────────────────────────────────────────
    function addMsg(role, htmlContent) {
      const wrap   = document.createElement("div");
      wrap.className = `fl-msg ${role}`;
      const avatar = document.createElement("div");
      avatar.className = "fl-avatar";
      avatar.textContent = role === "user" ? "👤" : providerEmoji(curP.id);
      const bubble = document.createElement("div");
      bubble.className = "fl-bubble";
      bubble.innerHTML = htmlContent;
      if (role === "user") { wrap.appendChild(bubble); wrap.appendChild(avatar); }
      else                 { wrap.appendChild(avatar);  wrap.appendChild(bubble); }
      chat.appendChild(wrap);
      chat.scrollTop = chat.scrollHeight;
      return bubble;
    }

    function showTyping() {
      const wrap   = document.createElement("div");
      wrap.className = "fl-msg bot";
      wrap.id = "fl-typing-wrap";
      const avatar = document.createElement("div");
      avatar.className = "fl-avatar";
      avatar.textContent = providerEmoji(curP.id);
      const bubble = document.createElement("div");
      bubble.className = "fl-bubble";
      bubble.innerHTML = `<div class="fl-typing"><span></span><span></span><span></span></div>`;
      wrap.appendChild(avatar); wrap.appendChild(bubble);
      chat.appendChild(wrap);
      chat.scrollTop = chat.scrollHeight;
      return { wrap, bubble };
    }

    // ── send message ──────────────────────────────────────────────────────────────
    function sendMessage() {
      const text = textarea.value.trim();
      if (!text || streaming) return;
      textarea.value = "";
      sendBtn.classList.remove("ready");
      autoResize();

      addMsg("user", esc(text));
      history().push({ role: "user", content: text });

      const { wrap: typingWrap } = showTyping();
      streaming = true;
      let botText = "", botBubble = null;

      const p = getPort();
      p.postMessage({
        type: "query",
        provider: curP.id,
        storageKey: curP.storageKey,
        messages: [
          { role: "system", content: "You are a helpful, concise assistant. Answer clearly and directly." },
          ...history(),
        ],
      });

      function onMsg(msg) {
        if (msg.type === "chunk") {
          if (!botBubble) { typingWrap.remove(); botBubble = addMsg("bot", ""); }
          botText += msg.text;
          botBubble.innerHTML = md(botText);
          chat.scrollTop = chat.scrollHeight;

        } else if (msg.type === "done") {
          streaming = false;
          if (!botBubble) { typingWrap.remove(); botBubble = addMsg("bot", md(botText)); }
          history().push({ role: "assistant", content: botText });
          p.onMessage.removeListener(onMsg);
          sendBtn.classList.add("ready");
          textarea.focus();

        } else if (msg.type === "error") {
          streaming = false;
          typingWrap.remove();
          if (msg.code === "NO_KEY" || msg.code === "BAD_KEY") {
            hasKey = false;
            showSetup(msg.code === "BAD_KEY" ? "Invalid API key — please re-enter." : "");
          } else {
            const errEl = document.createElement("div");
            errEl.className = "fl-err-msg";
            errEl.textContent = msg.text || "Something went wrong.";
            chat.appendChild(errEl);
            chat.scrollTop = chat.scrollHeight;
          }
          p.onMessage.removeListener(onMsg);
          sendBtn.classList.add("ready");
        }
      }
      p.onMessage.addListener(onMsg);
    }

    // ── textarea auto-resize ──────────────────────────────────────────────────────
    function autoResize() {
      textarea.style.height = "auto";
      textarea.style.height = Math.min(textarea.scrollHeight, 120) + "px";
    }
    textarea.addEventListener("input", () => {
      autoResize();
      sendBtn.classList.toggle("ready", !!textarea.value.trim() && !streaming);
    });
    textarea.addEventListener("keydown", e => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
      else if (e.key === "Escape") closePanel();
    });
    sendBtn.addEventListener("click", sendMessage);

    // ── key management controls ───────────────────────────────────────────────────
    changeKeyBtn.addEventListener("click", () => showSetup());
    keyBtn.addEventListener("click",       () => showSetup());
    newChatBtn.addEventListener("click", () => {
      histories[curP.id] = [];
      chat.innerHTML = "";
      textarea.value = "";
      autoResize();
    });

    // listen for key save/delete confirmations from background
    function globalPortMsg(msg) {
      if (msg.type === "keySaved")   { hasKey = true;  showChat(); }
      if (msg.type === "keyDeleted") { hasKey = false; showSetup(); }
      if (msg.type === "keyStatus")  {
        hasKey = msg.hasKey;
        if (hasKey) showChat(); else showSetup();
      }
    }

    // ── open / close ──────────────────────────────────────────────────────────────
    function openPanel() {
      isOpen = true;
      panel.classList.add("open");
      btn.classList.add("open");
      const bBottom = parseInt(btn.style.bottom) || 80;
      panel.style.bottom = (bBottom + 50) + "px";
      panel.style.right  = (parseInt(btn.style.right) || 18) + "px";
      getPort().onMessage.addListener(globalPortMsg);
      checkKey();
    }
    function closePanel() {
      isOpen = false;
      panel.classList.remove("open");
      btn.classList.remove("open");
      try { getPort().onMessage.removeListener(globalPortMsg); } catch (_) {}
    }

    btn.addEventListener("click", () => isOpen ? closePanel() : openPanel());
    closeBtn.addEventListener("click", closePanel);
    document.addEventListener("keydown", e => {
      if (e.ctrlKey && e.shiftKey && e.code === "Space") {
        e.preventDefault(); e.stopImmediatePropagation();
        isOpen ? closePanel() : openPanel();
      } else if (e.key === "Escape" && isOpen) {
        closePanel();
      }
    }, true);

    // ── drag to reposition ────────────────────────────────────────────────────────
    let drag = false, dsx, dsy, startR, startB;
    btn.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      drag = false;
      const r = btn.getBoundingClientRect();
      dsx = e.clientX; dsy = e.clientY;
      startR = window.innerWidth  - r.right;
      startB = window.innerHeight - r.bottom;
      btn.setPointerCapture(e.pointerId);
    });
    btn.addEventListener("pointermove", e => {
      if (!btn.hasPointerCapture(e.pointerId)) return;
      if (!drag && Math.abs(e.clientX-dsx) < 4 && Math.abs(e.clientY-dsy) < 4) return;
      drag = true;
      const nr = Math.max(4, Math.min(window.innerWidth  - 44, startR - (e.clientX - dsx)));
      const nb = Math.max(4, Math.min(window.innerHeight - 44, startB - (e.clientY - dsy)));
      btn.style.right  = nr + "px";
      btn.style.bottom = nb + "px";
      if (isOpen) { panel.style.right = nr + "px"; panel.style.bottom = (nb + 50) + "px"; }
    });
    btn.addEventListener("pointerup", e => {
      if (!drag) return;
      savePos({ right: parseInt(btn.style.right), bottom: parseInt(btn.style.bottom) });
      e.stopImmediatePropagation();
      drag = false;
    });

    // ── init ──────────────────────────────────────────────────────────────────────
    applyProvider();

  })();

  syncFromBackground();
  syncBreakOverlayFromStorage();
})();
