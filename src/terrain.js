// Deterministic, smooth topographic heightfield for The Moral Landscape.
// Domain: x in [-7, 7], z in [-5, 5].
// World Y roughly spans [-1.9, +2.45], mapped to an intuitive elevation score [-80, +95].

export const TERRAIN_WIDTH = 14;
export const TERRAIN_DEPTH = 10;
export const HALF_W = TERRAIN_WIDTH / 2;
export const HALF_D = TERRAIN_DEPTH / 2;

export const LANDMARKS = {
  valley: {
    id: "valley",
    label: "▼ Deep Valley",
    short: "Deep Valley",
    x: -3.2,
    z: 1.9,
    score: -80,
    kind: "valley",
  },
  foothill: {
    id: "foothill",
    label: "◆ Foothill",
    short: "Foothill",
    x: -0.2,
    z: 2.0,
    score: 35,
    kind: "foothill",
  },
  peakA: {
    id: "peakA",
    label: "▲ Peak A",
    short: "Peak A",
    x: -3.8,
    z: -2.0,
    score: 90,
    kind: "peak",
  },
  peakB: {
    id: "peakB",
    label: "▲ Peak B",
    short: "Peak B",
    x: 0.4,
    z: -2.2,
    score: 92,
    kind: "peak",
  },
  peakC: {
    id: "peakC",
    label: "▲ Peak C",
    short: "Peak C",
    x: 4.1,
    z: -0.5,
    score: 88,
    kind: "peak",
  },
};

function gaussian(x, z, cx, cz, rx, rz, amp) {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  return amp * Math.exp(-(dx * dx + dz * dz));
}

// Smooth rim taper so the cutaway diorama edges stay clean and architectural.
function edgeEnvelope(x, z) {
  const nx = Math.abs(x) / HALF_W;
  const nz = Math.abs(z) / HALF_D;
  const ex = nx > 0.82 ? Math.max(0, 1 - Math.pow((nx - 0.82) / 0.18, 2)) : 1;
  const ez = nz > 0.82 ? Math.max(0, 1 - Math.pow((nz - 0.82) / 0.18, 2)) : 1;
  return ex * ez;
}

export function heightAt(x, z) {
  let y = 0;

  // Deep Valley (-80): broad recessed basin in the front-left
  y += gaussian(x, z, -3.2, 1.9, 1.85, 1.65, -2.02);

  // Foothill (+35): modest local hill in front-centre
  y += gaussian(x, z, -0.2, 2.0, 1.45, 1.35, 0.96);

  // Peak A (+90): broad left-northern summit
  y += gaussian(x, z, -3.8, -2.0, 1.75, 1.55, 2.28);

  // Peak B (+92): central-northern summit
  y += gaussian(x, z, 0.4, -2.2, 1.7, 1.5, 2.34);

  // Peak C (+88): eastern summit across a gentle saddle from the foothill
  y += gaussian(x, z, 4.1, -0.5, 1.75, 1.65, 2.22);

  // Gentle connecting ridges and subtle natural undulation
  y += gaussian(x, z, -1.7, -2.1, 1.4, 1.1, 0.45);
  y += gaussian(x, z, 2.3, -1.35, 1.3, 1.0, 0.42);
  y += gaussian(x, z, 1.75, 0.9, 1.15, 0.95, 0.16); // soft saddle between Foothill and Peak C
  y += 0.06 * Math.sin(x * 0.55) * Math.cos(z * 0.65);

  return y * edgeEnvelope(x, z);
}

// Convert world Y to intuitive elevation score (-80 to +95)
export function elevationAt(x, z) {
  const y = heightAt(x, z);
  return Math.round(y * 39.5);
}

export function formatScore(score) {
  if (score > 0) return "+" + score;
  if (score < 0) return "−" + Math.abs(score);
  return "0";
}

// Smooth 2D Catmull-Rom interpolation clamped onto the 3D terrain surface.
function catmull1D(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1) +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

export function sampleTerrainPath(waypoints, u, yOffset = 0.04) {
  const clamped = Math.max(0, Math.min(1, u));
  const segCount = waypoints.length - 1;
  const scaled = clamped * segCount;
  const i = Math.min(segCount - 1, Math.floor(scaled));
  const localT = scaled - i;

  const p0 = waypoints[Math.max(0, i - 1)];
  const p1 = waypoints[i];
  const p2 = waypoints[Math.min(segCount, i + 1)];
  const p3 = waypoints[Math.min(segCount, i + 2)];

  const x = catmull1D(p0[0], p1[0], p2[0], p3[0], localT);
  const z = catmull1D(p0[1], p1[1], p2[1], p3[1], localT);
  const y = heightAt(x, z) + yOffset;
  return [x, y, z];
}

// Path 1: Climbing out of Deep Valley up onto the Foothill
export const PATH_VALLEY_TO_FOOTHILL = [
  [-3.2, 1.9],
  [-2.35, 2.35],
  [-1.35, 2.35],
  [-0.2, 2.0],
];

// Path 2: Leaving the Foothill, dipping across the saddle, and climbing to Peak C
export const PATH_FOOTHILL_TO_PEAKC = [
  [-0.2, 2.0],
  [0.95, 1.55],
  [1.85, 0.95],
  [2.95, 0.35],
  [4.1, -0.5],
];

// Marching squares contour segment extractor on a grid of (nx x nz) cells.
// Returns an array of [x1, y1, z1, x2, y2, z2] world-space line segments.
export function buildContourSegments(levelY, nx = 96, nz = 68, yLift = 0.022) {
  const segments = [];
  const dx = TERRAIN_WIDTH / nx;
  const dz = TERRAIN_DEPTH / nz;

  // Precompute grid heights
  const grid = new Float32Array((nx + 1) * (nz + 1));
  for (let iz = 0; iz <= nz; iz++) {
    const z = -HALF_D + iz * dz;
    for (let ix = 0; ix <= nx; ix++) {
      const x = -HALF_W + ix * dx;
      grid[iz * (nx + 1) + ix] = heightAt(x, z);
    }
  }

  function interp(x1, z1, v1, x2, z2, v2) {
    const denom = v2 - v1;
    const t = Math.abs(denom) < 1e-6 ? 0.5 : (levelY - v1) / denom;
    const tc = Math.max(0, Math.min(1, t));
    const x = x1 + (x2 - x1) * tc;
    const z = z1 + (z2 - z1) * tc;
    return [x, heightAt(x, z) + yLift, z];
  }

  for (let iz = 0; iz < nz; iz++) {
    const z0 = -HALF_D + iz * dz;
    const z1 = z0 + dz;
    for (let ix = 0; ix < nx; ix++) {
      const x0 = -HALF_W + ix * dx;
      const x1 = x0 + dx;

      const v00 = grid[iz * (nx + 1) + ix];
      const v10 = grid[iz * (nx + 1) + ix + 1];
      const v11 = grid[(iz + 1) * (nx + 1) + ix + 1];
      const v01 = grid[(iz + 1) * (nx + 1) + ix];

      const crossings = [];
      if ((v00 < levelY) !== (v10 < levelY)) crossings.push(interp(x0, z0, v00, x1, z0, v10));
      if ((v10 < levelY) !== (v11 < levelY)) crossings.push(interp(x1, z0, v10, x1, z1, v11));
      if ((v11 < levelY) !== (v01 < levelY)) crossings.push(interp(x1, z1, v11, x0, z1, v01));
      if ((v01 < levelY) !== (v00 < levelY)) crossings.push(interp(x0, z1, v01, x0, z0, v00));

      if (crossings.length === 2) {
        segments.push(
          crossings[0][0], crossings[0][1], crossings[0][2],
          crossings[1][0], crossings[1][1], crossings[1][2]
        );
      } else if (crossings.length === 4) {
        segments.push(
          crossings[0][0], crossings[0][1], crossings[0][2],
          crossings[1][0], crossings[1][1], crossings[1][2],
          crossings[2][0], crossings[2][1], crossings[2][2],
          crossings[3][0], crossings[3][1], crossings[3][2]
        );
      }
    }
  }
  return segments;
}
