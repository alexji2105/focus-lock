const CIRCUMFERENCE = 2 * Math.PI * 52;

function formatMMSS(totalSeconds) {
  totalSeconds = Math.max(Math.round(totalSeconds), 0);
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function playBreakSound(kind) {
  if (document.visibilityState !== "visible") return;
  try {
    const audio = new Audio(chrome.runtime.getURL(`sounds/${kind}.wav`));
    audio.volume = 0.55;
    audio.play().catch(() => {});
  } catch (e) {}
}

let totalSeconds = 1;
let wasActive = true; // this page only exists once a break is already active

function render(breakLock) {
  if (!breakLock || !breakLock.active) {
    if (wasActive) playBreakSound("end");
    wasActive = false;
    document.getElementById("message").textContent = "break's over bestie — redirecting you back 🌱";
    document.getElementById("countdown").textContent = "00:00";
    setTimeout(() => {
      window.location.replace("https://www.google.com");
    }, 600);
    return;
  }
  totalSeconds = Math.max(breakLock.minutes * 60, 1);
  const remainingSeconds = Math.max((breakLock.endsAt - Date.now()) / 1000, 0);
  document.getElementById("countdown").textContent = formatMMSS(remainingSeconds);
  const pct = remainingSeconds / totalSeconds;
  const ring = document.getElementById("ringFg");
  ring.setAttribute("stroke-dasharray", CIRCUMFERENCE);
  ring.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - pct));

  const tick = document.getElementById("ringTick");
  if (tick) {
    tick.style.transform = `rotate(${360 * pct}deg)`;
    tick.classList.remove("ticking");
    void tick.offsetWidth; // restart the per-second pulse
    tick.classList.add("ticking");
  }
}

function tick() {
  chrome.runtime.sendMessage({ type: "getBreakLockStatus" }, (res) => {
    if (chrome.runtime.lastError) return;
    render(res);
  });
}

document.getElementById("cancelBtn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "cancelBreakLock" }, () => {
    tick();
  });
});

tick();
setInterval(tick, 1000);
