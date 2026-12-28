const RING_R = 122;
const CIRCUMFERENCE = 2 * Math.PI * RING_R;
const PHASE_LABEL = { work: "Focus", short: "Short break", long: "Long break" };
const DEFAULT_SETTINGS = {
  workMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
  soundEnabled: true,
};

let soundEnabled = true;
let lastPhase = null; // null = no baseline yet, so the very first paint never plays a sound
let tickHandle = null;

function formatMMSS(ms) {
  const totalSec = Math.max(Math.ceil(ms / 1000), 0);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function playSound(kind) {
  if (!soundEnabled) return;
  if (document.visibilityState !== "visible") return;
  try {
    const audio = new Audio(chrome.runtime.getURL(`sounds/${kind}.wav`));
    audio.volume = 0.6;
    audio.play().catch(() => {});
  } catch (e) {}
}

function pomoRemainingMs(state) {
  if (!state || !state.active) return 0;
  if (state.paused) return Math.max(state.remainingMs || 0, 0);
  return Math.max(state.endsAt - Date.now(), 0);
}

function paintRing(state) {
  const totalMs = Math.max((state.phaseMinutes || 1) * 60 * 1000, 1);
  const remainingMs = pomoRemainingMs(state);
  const fraction = Math.min(Math.max(remainingMs / totalMs, 0), 1);

  const ring = document.getElementById("ringFg");
  ring.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - fraction));
  ring.classList.remove("phase-short", "phase-long");
  if (state.phase === "short") ring.classList.add("phase-short");
  if (state.phase === "long") ring.classList.add("phase-long");

  const tick = document.getElementById("ringTick");
  tick.style.transform = `rotate(${360 * fraction}deg)`;
  tick.classList.remove("ticking");
  void tick.offsetWidth; // restart the per-second pulse
  tick.classList.add("ticking");

  document.getElementById("countdown").textContent = formatMMSS(remainingMs);
  document.getElementById("phaseLabel").textContent =
    (state.paused ? "Paused — " : "") + (PHASE_LABEL[state.phase] || "");

  document.body.classList.remove("phase-work", "phase-short", "phase-long");
  document.body.classList.add(`phase-${state.phase}`);

  document.title = `${formatMMSS(remainingMs)} · ${PHASE_LABEL[state.phase]} — Focus Lock`;
  document.getElementById("pauseBtn").textContent = state.paused ? "Resume" : "Pause";
}

function renderDots(state, settings) {
  const cycles = Math.max(settings.cyclesBeforeLongBreak || 4, 1);
  const doneInCycle = (state.cyclesDone || 0) % cycles;
  document.getElementById("dots").innerHTML = Array.from({ length: cycles })
    .map((_, i) => `<span class="dot${i < doneInCycle ? " filled" : ""}"></span>`)
    .join("");
}

function stopTick() {
  if (tickHandle) {
    clearInterval(tickHandle);
    tickHandle = null;
  }
}

function startTick() {
  if (tickHandle) return;
  tickHandle = setInterval(async () => {
    const { pomodoroState } = await chrome.storage.local.get("pomodoroState");
    if (!pomodoroState || !pomodoroState.active) {
      stopTick();
      render();
      return;
    }
    if (lastPhase !== null && lastPhase !== pomodoroState.phase) {
      render(); // phase just changed — full re-render handles the sound + dots
      return;
    }
    paintRing(pomodoroState);
  }, 1000);
}

async function render() {
  const { pomodoroState, pomodoroSettings, pomodoroStats = {} } = await chrome.storage.local.get([
    "pomodoroState",
    "pomodoroSettings",
    "pomodoroStats",
  ]);
  const state = pomodoroState || { active: false };
  const settings = { ...DEFAULT_SETTINGS, ...(pomodoroSettings || {}) };
  soundEnabled = settings.soundEnabled !== false;
  document.getElementById("soundToggleBtn").textContent = soundEnabled ? "🔊 Sound on" : "🔇 Sound off";

  const day = new Date().toISOString().slice(0, 10);
  const completedToday = pomodoroStats[day] || 0;
  const statText = `${completedToday} focus session${completedToday === 1 ? "" : "s"} completed today`;
  document.getElementById("statLine").textContent = statText;
  document.getElementById("statLineIdle").textContent = statText;

  if (state.active) {
    document.getElementById("setupView").style.display = "none";
    document.getElementById("liveView").style.display = "block";

    if (lastPhase !== null && lastPhase !== state.phase) {
      playSound(state.phase === "work" ? "start" : "end");
    }
    lastPhase = state.phase;

    paintRing(state);
    renderDots(state, settings);
    startTick();
  } else {
    document.getElementById("setupView").style.display = "block";
    document.getElementById("liveView").style.display = "none";
    document.body.classList.remove("phase-work", "phase-short", "phase-long");
    document.title = "Pomodoro — Focus Lock";
    stopTick();
    lastPhase = null;

    document.getElementById("setWorkMin").value = settings.workMinutes;
    document.getElementById("setShortMin").value = settings.shortBreakMinutes;
    document.getElementById("setLongMin").value = settings.longBreakMinutes;
    document.getElementById("setCycles").value = settings.cyclesBeforeLongBreak;
    document.getElementById("setSound").checked = soundEnabled;
  }
}

document.getElementById("startBtn").addEventListener("click", async () => {
  const settings = {
    workMinutes: parseInt(document.getElementById("setWorkMin").value, 10) || DEFAULT_SETTINGS.workMinutes,
    shortBreakMinutes:
      parseInt(document.getElementById("setShortMin").value, 10) || DEFAULT_SETTINGS.shortBreakMinutes,
    longBreakMinutes: parseInt(document.getElementById("setLongMin").value, 10) || DEFAULT_SETTINGS.longBreakMinutes,
    cyclesBeforeLongBreak:
      parseInt(document.getElementById("setCycles").value, 10) || DEFAULT_SETTINGS.cyclesBeforeLongBreak,
    soundEnabled: document.getElementById("setSound").checked,
  };
  await chrome.runtime.sendMessage({ type: "startPomodoro", settings });
  soundEnabled = settings.soundEnabled;
  playSound("start");
  lastPhase = "work"; // baseline set now so the first tick doesn't re-trigger the sound
  render();
});

document.getElementById("pauseBtn").addEventListener("click", async () => {
  const { pomodoroState } = await chrome.storage.local.get("pomodoroState");
  if (pomodoroState && pomodoroState.paused) {
    await chrome.runtime.sendMessage({ type: "resumePomodoro" });
  } else {
    await chrome.runtime.sendMessage({ type: "pausePomodoro" });
  }
  render();
});

document.getElementById("skipBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "skipPomodoroPhase" });
  render();
});

document.getElementById("stopBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "stopPomodoro" });
  stopTick();
  lastPhase = null;
  render();
});

document.getElementById("soundToggleBtn").addEventListener("click", async () => {
  const { pomodoroSettings = {} } = await chrome.storage.local.get("pomodoroSettings");
  const settings = { ...DEFAULT_SETTINGS, ...pomodoroSettings };
  settings.soundEnabled = !soundEnabled;
  await chrome.storage.local.set({ pomodoroSettings: settings });
  soundEnabled = settings.soundEnabled;
  document.getElementById("soundToggleBtn").textContent = soundEnabled ? "🔊 Sound on" : "🔇 Sound off";
});

document.getElementById("fullscreenBtn").addEventListener("click", () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
});

document.addEventListener("fullscreenchange", () => {
  document.getElementById("fullscreenBtn").textContent = document.fullscreenElement
    ? "⤡ Exit full screen"
    : "⛶ Full screen";
});

document.addEventListener("keydown", (e) => {
  if (e.code !== "Space") return;
  if (document.getElementById("liveView").style.display === "none") return;
  if (document.activeElement && document.activeElement.tagName === "INPUT") return;
  e.preventDefault();
  document.getElementById("pauseBtn").click();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.pomodoroState || changes.pomodoroSettings || changes.pomodoroStats)) {
    render();
  }
});

render();
