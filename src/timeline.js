import {
  PATH_VALLEY_TO_FOOTHILL,
  PATH_FOOTHILL_TO_PEAKC,
  sampleTerrainPath,
  elevationAt,
  formatScore,
} from "./terrain.js";

export const DURATION = 90;

export const CHAPTERS = [
  {
    id: 1,
    short: "1. The Terrain",
    title: "The Terrain",
    start: 0,
    end: 18,
    caption:
      "Morality isn’t a flat sheet of arbitrary opinions. Imagine a landscape of real and possible outcomes, where peaks represent heights of well-being and valleys represent suffering.",
  },
  {
    id: 2,
    short: "2. Finding “Up”",
    title: "Finding “Up”",
    start: 18,
    end: 36,
    caption:
      "You don’t need a final definition of perfection to know which way is uphill. Just as medicine starts by avoiding illness, the deepest valley of avoidable misery gives us a clear direction away from the bottom.",
  },
  {
    id: 3,
    short: "3. Many Peaks",
    title: "Many Peaks",
    start: 36,
    end: 54,
    caption:
      "Sam Harris compares morality to food: there is no single ‘one right food’, yet there is still an objective difference between nourishing food and poison. In the same way, the landscape has multiple peaks — many valid ways to flourish, alongside valleys to avoid.",
  },
  {
    id: 4,
    short: "4. Paths & Foothills",
    title: "Paths & Foothills",
    start: 54,
    end: 72,
    caption:
      "Our choices, habits, and social rules trace paths across the terrain. Some paths settle on a small local foothill while higher peaks sit nearby — and real-world trade-offs are usually about navigating between peaks, not debating whether valleys are bad.",
  },
  {
    id: 5,
    short: "5. Unfinished Map",
    title: "An Unfinished Map",
    start: 72,
    end: 90,
    caption:
      "We haven’t mapped the whole landscape yet, which is why thoughtful people still disagree on the heights — just as we keep learning about physical health without abandoning the idea that health is real.",
  },
];

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

// Piecewise quintic Hermite interpolation for C2-continuous camera paths.
function hermiteVec3(keys, t) {
  if (t <= keys[0][0]) return keys[0][1].slice();
  const last = keys[keys.length - 1];
  if (t >= last[0]) return last[1].slice();
  let i = 0;
  while (i < keys.length - 2 && t >= keys[i + 1][0]) i++;
  const [t0, v0] = keys[i];
  const [t1, v1] = keys[i + 1];
  const u = (t - t0) / (t1 - t0);
  const e = u * u * u * (u * (u * 6 - 15) + 10);
  return [
    v0[0] + (v1[0] - v0[0]) * e,
    v0[1] + (v1[1] - v0[1]) * e,
    v0[2] + (v1[2] - v0[2]) * e,
  ];
}

// Continuous camera choreography across all 5 chapters (zero abrupt cuts).
const CAM_POS_KEYS = [
  [0, [0.4, 9.2, 13.8]],
  [10, [3.2, 8.6, 12.6]],
  [18, [-1.5, 7.2, 11.4]],
  [27, [-4.8, 5.4, 9.6]],
  [36, [-1.8, 7.5, 11.8]],
  [45, [0.6, 7.6, 11.2]],
  [54, [3.9, 7.6, 11.8]],
  [64, [4.8, 7.3, 11.5]],
  [72, [2.4, 8.2, 12.2]],
  [82, [-0.8, 9.6, 14.0]],
  [90, [0.4, 9.2, 13.8]],
];

const CAM_LOOK_KEYS = [
  [0, [0.0, 0.35, -0.2]],
  [10, [0.2, 0.4, -0.2]],
  [18, [-1.8, -0.1, 1.2]],
  [27, [-2.4, -0.35, 1.6]],
  [36, [-0.2, 0.9, -1.2]],
  [45, [0.3, 1.15, -1.4]],
  [54, [1.6, 0.85, 0.5]],
  [64, [2.2, 1.0, 0.2]],
  [72, [0.6, 0.55, -0.2]],
  [82, [0.0, 0.4, -0.3]],
  [90, [0.0, 0.35, -0.2]],
];

export function chapterAt(t) {
  const ct = clamp(t, 0, DURATION);
  for (let i = CHAPTERS.length - 1; i >= 0; i--) {
    if (ct >= CHAPTERS[i].start) return CHAPTERS[i];
  }
  return CHAPTERS[0];
}

export function evaluateState(rawTime, modeOverride = null) {
  const t = clamp(rawTime, 0, DURATION);
  const chapter = chapterAt(t);

  // Base story values
  let camPos = hermiteVec3(CAM_POS_KEYS, t);
  let camLook = hermiteVec3(CAM_LOOK_KEYS, t);

  // Feature emphasis weights (0..1)
  let valleyFocus = smoothstep(16, 21, t) * (1 - smoothstep(34, 38, t));
  let peaksFocus = smoothstep(34, 39, t) * (1 - smoothstep(52, 56, t));
  let foothillFocus = smoothstep(52, 57, t) * (1 - smoothstep(70, 74, t));
  let frontierFocus = smoothstep(70, 76, t);

  // Path progress (0..1)
  let path1Progress = smoothstep(20, 34, t);
  let path2Progress = smoothstep(56, 69, t);
  let peakLinksAlpha = peaksFocus;

  // Traveller beacon position
  let travellerPos = sampleTerrainPath(PATH_VALLEY_TO_FOOTHILL, 0, 0.08);
  let travellerAlpha = 0;

  if (t >= 18 && t < 53) {
    // Chapter 2: climb out of Deep Valley onto Foothill
    travellerAlpha = smoothstep(18, 20.5, t) * (1 - smoothstep(36, 39, t));
    travellerPos = sampleTerrainPath(PATH_VALLEY_TO_FOOTHILL, path1Progress, 0.08);
  } else if (t >= 53) {
    // Chapter 4: move from Foothill across saddle up to Peak C
    travellerAlpha = smoothstep(53.5, 56, t) * (1 - smoothstep(72.5, 76, t));
    travellerPos = sampleTerrainPath(PATH_FOOTHILL_TO_PEAKC, path2Progress, 0.08);
  }

  // Telemetry HUD defaults (story mode)
  let hudRegion = "○ Full Landscape";
  let hudRegionKind = "neutral";
  let hudElevation = "−80 to +92";
  let hudElevationValue = 15; // for mini elevation bar (-80..+95)
  let hudView = "Peaks of well-being & valleys of suffering";
  let eventBadge = "Chapter 1 · Topographic view of well-being";

  if (chapter.id === 1) {
    hudRegion = "○ Full Landscape";
    hudRegionKind = "neutral";
    hudElevation = "−80 to +92";
    hudElevationValue = 25;
    hudView = "3 high peaks · 1 foothill · 1 deep valley";
    eventBadge = "Exploring the terrain of well-being";
  } else if (chapter.id === 2) {
    const score = elevationAt(travellerPos[0], travellerPos[2]);
    hudRegion = score < -20 ? "▼ Deep Valley" : "↗ Climbing Uphill";
    hudRegionKind = score < -20 ? "valley" : "neutral";
    hudElevation = formatScore(score);
    hudElevationValue = score;
    hudView = "Clear direction away from avoidable misery";
    eventBadge = score < -20 ? "Starting at Deep Valley (−80)" : "Climbing uphill toward +35";
  } else if (chapter.id === 3) {
    hudRegion = "▲ Peaks A, B & C";
    hudRegionKind = "peak";
    hudElevation = "+90 · +92 · +88";
    hudElevationValue = 90;
    hudView = "Many valid ways to flourish";
    eventBadge = "Multiple peaks of comparable height";
  } else if (chapter.id === 4) {
    const score = elevationAt(travellerPos[0], travellerPos[2]);
    if (path2Progress < 0.18) {
      hudRegion = "◆ Local Foothill";
      hudRegionKind = "foothill";
      eventBadge = "Paused on local Foothill (+35)";
    } else if (path2Progress < 0.68) {
      hudRegion = "↝ Crossing Saddle";
      hudRegionKind = "neutral";
      eventBadge = "Crossing the saddle toward a higher peak";
    } else {
      hudRegion = "▲ Peak C";
      hudRegionKind = "peak";
      eventBadge = "Reaching Peak C (+88)";
    }
    hudElevation = formatScore(score);
    hudElevationValue = score;
    hudView = "Foothill (+35) vs higher Peak C (+88)";
  } else {
    hudRegion = "○ Unfinished Map";
    hudRegionKind = "neutral";
    hudElevation = "−80 to +92+";
    hudElevationValue = 60;
    hudView = "Horizon open to new discovery";
    eventBadge = "Still mapping the heights of flourishing";
  }

  // Interactive mode overrides
  if (modeOverride === "peaks") {
    camPos = [0.2, 7.6, 11.4];
    camLook = [0.2, 1.05, -1.35];
    valleyFocus = 0.25;
    peaksFocus = 1.0;
    foothillFocus = 0.15;
    frontierFocus = 0.15;
    peakLinksAlpha = 1.0;
    path1Progress = 0.0;
    path2Progress = 0.0;
    travellerAlpha = 0.0;
    hudRegion = "▲ Multiple Peaks (A, B, C)";
    hudRegionKind = "peak";
    hudElevation = "+90 · +92 · +88";
    hudElevationValue = 90;
    hudView = "Three distinct, valid heights of flourishing";
    eventBadge = "Compare mode · Many peaks, not one single answer";
  } else if (modeOverride === "foothill") {
    camPos = [4.6, 7.3, 11.4];
    camLook = [1.85, 0.85, 0.65];
    valleyFocus = 0.15;
    peaksFocus = 0.25;
    foothillFocus = 1.0;
    frontierFocus = 0.0;
    peakLinksAlpha = 0.15;
    path1Progress = 1.0;
    // Gentle continuous cycle from Foothill across saddle to Peak C
    const cycle = (t % 12) / 12;
    const p = smoothstep(0.08, 0.86, cycle);
    path2Progress = 1.0;
    travellerPos = sampleTerrainPath(PATH_FOOTHILL_TO_PEAKC, p, 0.08);
    travellerAlpha = 1.0;
    const score = elevationAt(travellerPos[0], travellerPos[2]);
    hudRegion = p < 0.2 ? "◆ Foothill (+35)" : p < 0.7 ? "↝ Crossing Saddle" : "▲ Peak C (+88)";
    hudRegionKind = p < 0.2 ? "foothill" : p >= 0.7 ? "peak" : "neutral";
    hudElevation = formatScore(score);
    hudElevationValue = score;
    hudView = "Leaving a local hill (+35) for a higher peak (+88)";
    eventBadge = "Compare mode · Foothill (+35) vs Peak C (+88)";
  }

  return {
    t,
    chapter,
    modeOverride,
    camPos,
    camLook,
    valleyFocus,
    peaksFocus,
    foothillFocus,
    frontierFocus,
    path1Progress,
    path2Progress,
    peakLinksAlpha,
    travellerPos,
    travellerAlpha,
    hudRegion,
    hudRegionKind,
    hudElevation,
    hudElevationValue,
    hudView,
    eventBadge,
  };
}
