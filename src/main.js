import { CHAPTERS, DURATION, evaluateState } from "./timeline.js";
import { MoralLandscapeScene } from "./scene.js";

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ":" + String(r).padStart(2, "0");
}

function boot() {
  const canvas = document.getElementById("stage-canvas");
  const playBtn = document.getElementById("btn-play");
  const restartBtn = document.getElementById("btn-restart");
  const scrubber = document.getElementById("scrubber");
  const timeReadout = document.getElementById("time-readout");
  const chapterList = document.getElementById("chapter-list");
  const captionTitle = document.getElementById("caption-title");
  const captionText = document.getElementById("caption-text");
  const eventBadge = document.getElementById("event-badge");

  const hudRegion = document.getElementById("hud-region");
  const hudElevation = document.getElementById("hud-elevation");
  const hudView = document.getElementById("hud-view");
  const gaugeFill = document.getElementById("gauge-fill");
  const gaugeNeedle = document.getElementById("gauge-needle");

  const modeStoryBtn = document.getElementById("mode-story");
  const modePeaksBtn = document.getElementById("mode-peaks");
  const modeFoothillBtn = document.getElementById("mode-foothill");
  const loadingOverlay = document.getElementById("stage-loading");

  const scene = new MoralLandscapeScene(canvas);
  scrubber.max = String(DURATION);
  if (loadingOverlay) loadingOverlay.hidden = true;

  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let currentTime = reducedMotion ? 42 : 0;
  let playing = !reducedMotion;
  let modeOverride = null; // null | "peaks" | "foothill"
  let lastTs = performance.now();
  scene.reducedMotion = reducedMotion;
  if (reducedMotion) scene.snapNextFrame();

  // Dirty-checked DOM writes so we only touch the DOM when values change.
  const lastShown = new Map();
  function setText(el, value) {
    if (lastShown.get(el) !== value) {
      lastShown.set(el, value);
      el.textContent = value;
    }
  }
  function setAttr(el, name, value) {
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  // Build 5 chapter pills
  const chapterButtons = CHAPTERS.map((ch) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chapter-pill";
    btn.textContent = ch.short;
    btn.dataset.chapterId = String(ch.id);
    btn.addEventListener("click", () => {
      currentTime = ch.start + 0.1;
      modeOverride = null;
      syncModeButtons();
      renderFrame(0.016);
    });
    chapterList.appendChild(btn);
    return btn;
  });

  function syncPlayButton() {
    playBtn.textContent = playing ? "Pause" : "Play";
    playBtn.setAttribute("aria-pressed", String(playing));
  }

  function syncModeButtons() {
    modeStoryBtn.setAttribute("aria-pressed", String(modeOverride === null));
    modePeaksBtn.setAttribute("aria-pressed", String(modeOverride === "peaks"));
    modeFoothillBtn.setAttribute("aria-pressed", String(modeOverride === "foothill"));
  }

  function renderFrame(dt) {
    const state = evaluateState(currentTime, modeOverride);
    scene.update(state, dt);

    const scrub = currentTime.toFixed(2);
    if (document.activeElement !== scrubber && scrubber.value !== scrub) {
      scrubber.value = scrub;
    }
    setText(timeReadout, formatTime(currentTime) + " / " + formatTime(DURATION));

    setText(captionTitle, "Chapter " + state.chapter.id + " · " + state.chapter.title);
    setText(captionText, state.chapter.caption);
    setText(eventBadge, state.eventBadge);

    setText(hudRegion, state.hudRegion);
    if (hudRegion.dataset.kind !== state.hudRegionKind) {
      hudRegion.dataset.kind = state.hudRegionKind;
    }
    setText(hudElevation, state.hudElevation);
    setText(hudView, state.hudView);

    // Elevation gauge spans -85 .. +95 mapped to 12..188 on the 200-wide SVG
    const norm = Math.max(0, Math.min(1, (state.hudElevationValue + 85) / 180));
    const xPos = (12 + norm * 176).toFixed(1);
    setAttr(gaugeFill, "width", Math.max(4, norm * 176).toFixed(1));
    setAttr(gaugeNeedle, "cx", xPos);

    for (const btn of chapterButtons) {
      const active = modeOverride === null && Number(btn.dataset.chapterId) === state.chapter.id;
      setAttr(btn, "aria-current", active ? "step" : "false");
    }
  }

  playBtn.addEventListener("click", () => {
    if (currentTime >= DURATION - 0.1) currentTime = 0;
    playing = !playing;
    syncPlayButton();
  });

  restartBtn.addEventListener("click", () => {
    currentTime = 0;
    modeOverride = null;
    playing = true;
    syncModeButtons();
    syncPlayButton();
    renderFrame(0.016);
  });

  scrubber.addEventListener("input", () => {
    currentTime = Number(scrubber.value);
    renderFrame(0.016);
  });

  modeStoryBtn.addEventListener("click", () => {
    modeOverride = null;
    syncModeButtons();
    renderFrame(0.016);
  });

  modePeaksBtn.addEventListener("click", () => {
    modeOverride = "peaks";
    syncModeButtons();
    renderFrame(0.016);
  });

  modeFoothillBtn.addEventListener("click", () => {
    modeOverride = "foothill";
    syncModeButtons();
    renderFrame(0.016);
  });

  window.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    if (e.code === "Space") {
      e.preventDefault();
      playBtn.click();
    } else if (e.key === "r" || e.key === "R") {
      restartBtn.click();
    } else if (e.key >= "1" && e.key <= "5") {
      const idx = Number(e.key) - 1;
      if (CHAPTERS[idx]) {
        currentTime = CHAPTERS[idx].start + 0.1;
        modeOverride = null;
        syncModeButtons();
        renderFrame(0.016);
      }
    }
  });

  window.addEventListener("resize", () => scene.resize());

  // Deterministic inspection hook for automated visual & smoothness checks
  window.__landscapeApp = {
    seek(sec, mode = null) {
      playing = false;
      scene.snapNextFrame();
      currentTime = sec;
      modeOverride = mode;
      syncPlayButton();
      syncModeButtons();
      renderFrame(0.016);
    },
    jumpSmooth(sec, mode = null) {
      playing = true;
      currentTime = sec;
      modeOverride = mode;
      syncPlayButton();
      syncModeButtons();
    },
    getState() {
      return evaluateState(currentTime, modeOverride);
    },
    getVisual() {
      return {
        cam: scene.smoothCamPos.toArray(),
        look: scene.smoothCamLook.toArray(),
        peaks: scene.smoothPeaks,
        foothill: scene.smoothFoothill,
      };
    },
  };

  syncPlayButton();
  syncModeButtons();
  renderFrame(0.016);

  function tick(now) {
    const dt = Math.min((now - lastTs) / 1000, 0.05);
    lastTs = now;
    if (playing) {
      currentTime += dt;
      if (currentTime >= DURATION) {
        currentTime = DURATION;
        playing = false;
        syncPlayButton();
      }
    }
    renderFrame(dt);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

try {
  boot();
} catch (err) {
  console.error("Failed to initialise 3D stage:", err);
}
