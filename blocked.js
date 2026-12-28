const params = new URLSearchParams(location.search);
const reason = params.get("reason");
const domain = params.get("domain");
const label = params.get("label");
const from = params.get("from");

const title = document.getElementById("title");
const message = document.getElementById("message");
const icon = document.getElementById("icon");
const actionRow = document.getElementById("actionRow");
const scrollAnim = document.getElementById("scrollAnim");
const factCard = document.getElementById("factCard");

function describePieSlice(cx, cy, r, percent) {
  percent = Math.min(Math.max(percent, 0), 1);
  if (percent <= 0.0005) return "";
  if (percent >= 0.9995) {
    // A single 360° arc is degenerate in SVG, so draw it as two halves instead.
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

// GenZ/desi one-liner + a short "why" fact — shown together on any block page
// caused by an actual timer running out (per-site limit, total daily limit,
// or a section limit like Shorts/Reels), since those are the ones where
// "you've been endlessly scrolling" is literally the reason you're here.
const SCROLL_HARM_FACTS = [
  {
    line: "Bhai, itna scroll karne se dopamine bhi bore ho gaya hoga 🧠",
    fact: "Endless scrolling trains your brain to crave constant novelty — that's exactly why '5 minutes' always turns into 50.",
  },
  {
    line: "Plot twist: the algorithm was never going to run out of content 🔄",
    fact: "Infinite feeds are built with no natural stopping point, so your brain has to make one instead — that's what this limit just did for you.",
  },
  {
    line: "Yrr, your future self is judging this scroll session 👀",
    fact: "Heavy short-form scrolling is linked to shorter attention spans and a same-day mood dip in a lot of research.",
  },
  {
    line: "Real talk: that 'just 5 more mins' is now way deeper, bro 💀",
    fact: "Fast, rewarding content distorts time perception — your brain genuinely undercounts how long you've been at it.",
  },
  {
    line: "Bhai the FYP is a bottomless pit, not a to-do list ⛏️",
    fact: "Autoplay and infinite scroll remove every natural stopping cue your brain used to rely on to say 'okay, done.'",
  },
  {
    line: "Dude, blue light + doomscroll + midnight = bad sleep combo 🌙",
    fact: "Late-night scrolling is one of the biggest disruptors of sleep quality, even with night mode on.",
  },
  {
    line: "Not the app farming your attention span for ad revenue 📉",
    fact: "Every extra minute of scroll time is the actual business model — it's not an accident that it's hard to stop.",
  },
  {
    line: "Bas bhai, ab toh thumb ko bhi rest chahiye 🖐️",
    fact: "Short breaks away from scrolling measurably improve focus on whatever you switch to next.",
  },
];

function pickHarmFact() {
  return SCROLL_HARM_FACTS[Math.floor(Math.random() * SCROLL_HARM_FACTS.length)];
}

function showScrollAnimation(headline, footerText) {
  icon.style.display = "none";
  scrollAnim.style.display = "flex";
  title.textContent = headline;
  const { line, fact } = pickHarmFact();
  factCard.style.display = "block";
  factCard.innerHTML = `<b>${line}</b>${fact}`;
  message.textContent = footerText;
}

if (reason === "limit") {
  showScrollAnimation(
    `Bhai, time's up on ${domain || "this site"} 🛑`,
    "Open the Focus Lock icon in your toolbar to adjust your limit, or catch it tomorrow."
  );
} else if (reason === "aggregate") {
  showScrollAnimation(
    "Yrr, Chrome quota khatam 🔋",
    "You've used your total daily allowance across every site. Open the Focus Lock icon to raise it, or come back tomorrow."
  );
} else if (reason === "section-block") {
  icon.textContent = "🚫";
  title.textContent = "This section is blocked";
  message.textContent = `${label || "This part of the site"} is on your block list. Open the Focus Lock icon in your toolbar if you want to remove that rule.`;
} else if (reason === "section-limit") {
  showScrollAnimation(
    `Bro, ${label || "this section"} time's up ⏳`,
    `You've used your full daily allowance for ${label || "this section"}. Open the Focus Lock icon to adjust it, or come back tomorrow.`
  );
} else if (reason === "cooldown") {
  icon.textContent = "⏸️";
  title.textContent = `On cooldown — ${domain || "this site"} 🧊`;
  message.textContent =
    "You hit your session cap. This tab unlocks itself automatically the moment the cooldown ends — no need to keep refreshing.";

  const cooldownTimer = document.getElementById("cooldownTimer");
  const cooldownSub = document.getElementById("cooldownSub");
  cooldownTimer.style.display = "block";
  cooldownSub.style.display = "block";

  actionRow.innerHTML = "";
  const closeBtn = document.createElement("button");
  closeBtn.textContent = "Close this tab";
  closeBtn.onclick = () => window.close();
  actionRow.appendChild(closeBtn);

  function pollCooldown() {
    chrome.storage.local.get("cooldownState", ({ cooldownState = {} }) => {
      if (chrome.runtime.lastError) return;
      const state = cooldownState[domain];
      const cooldownEndsAt = state && state.phase === "cooldown" ? state.cooldownEndsAt : 0;

      if (!cooldownEndsAt || cooldownEndsAt <= Date.now()) {
        cooldownTimer.textContent = "00:00";
        cooldownSub.textContent = "unlocked — heading back now";
        icon.textContent = "✅";
        title.textContent = "Cooldown's over";
        message.textContent = "You're unlocked again.";
        setTimeout(() => {
          location.href = domain ? `https://${domain}` : "https://www.google.com";
        }, 900);
        return;
      }

      const totalSeconds = Math.max(Math.ceil((cooldownEndsAt - Date.now()) / 1000), 0);
      const h = Math.floor(totalSeconds / 3600);
      const m = Math.floor((totalSeconds % 3600) / 60);
      const s = totalSeconds % 60;
      cooldownTimer.textContent = h > 0
        ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
        : `${m}:${String(s).padStart(2, "0")}`;
      setTimeout(pollCooldown, 1000);
    });
  }
  pollCooldown();
} else if (reason === "pie-gate") {
  icon.textContent = "🥧";
  title.textContent = "Mandatory task first";
  message.textContent = domain
    ? `Every tab is on hold until you've spent the required time on ${domain}. Finish that first — this page updates itself the moment you're done.`
    : "Every tab is on hold until your mandatory task is done.";

  const pieProgress = document.getElementById("pieProgress");
  pieProgress.style.display = "block";
  const pieSlice = document.getElementById("pieSlice");
  const piePct = document.getElementById("piePct");
  const pieTimeLine = document.getElementById("pieTimeLine");

  actionRow.innerHTML = "";
  if (domain) {
    const goBtn = document.createElement("a");
    goBtn.className = "btn";
    goBtn.href = `https://${domain}`;
    goBtn.textContent = `Go to ${domain} now`;
    actionRow.appendChild(goBtn);
  }
  const closeBtn = document.createElement("button");
  closeBtn.className = "btn-secondary";
  closeBtn.textContent = "Close this tab";
  closeBtn.onclick = () => window.close();
  actionRow.appendChild(closeBtn);

  function paint(gate) {
    const required = (gate && gate.requiredSeconds) || 0;
    const used = (gate && gate.usedSeconds) || 0;
    const fraction = required > 0 ? Math.min(used / required, 1) : 0;
    pieSlice.setAttribute("d", describePieSlice(60, 60, 52, fraction));
    piePct.textContent = `${Math.round(fraction * 100)}%`;
    const requiredMin = Math.round(required / 60);
    const usedMin = Math.floor(used / 60);
    pieTimeLine.textContent = `${usedMin} / ${requiredMin} min done`;
  }

  function poll() {
    chrome.storage.local.get("pieGate", ({ pieGate }) => {
      if (chrome.runtime.lastError) return;
      if (!pieGate || !pieGate.active || pieGate.domain !== domain) {
        // The gate lifted (task finished, or cancelled from the popup) — this
        // tab no longer needs to be held here.
        icon.textContent = "✅";
        title.textContent = "Chrome unlocked";
        message.textContent = "Your mandatory task is done — every tab is open again.";
        pieTimeLine.textContent = "";
        setTimeout(() => {
          location.href = from || "https://www.google.com";
        }, 1200);
        return;
      }
      paint(pieGate);
      setTimeout(poll, 1000);
    });
  }
  poll();
} else {
  icon.textContent = "🔒";
  title.textContent = "Focus mode is on — this ain't it 😤";
  message.textContent =
    "Only your locked tab is allowed rn bestie. Click the Focus Lock icon in your toolbar and hit \"Unlock all tabs\" if you genuinely need to leave focus mode 🫡";
}
