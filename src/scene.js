import * as THREE from "three";
import {
  TERRAIN_WIDTH,
  TERRAIN_DEPTH,
  HALF_W,
  HALF_D,
  LANDMARKS,
  PATH_VALLEY_TO_FOOTHILL,
  PATH_FOOTHILL_TO_PEAKC,
  heightAt,
  formatScore,
  sampleTerrainPath,
  buildContourSegments,
} from "./terrain.js";

function dampAlpha(lambda, dt) {
  return 1 - Math.exp(-lambda * dt);
}

function makeTextSprite(text, options = {}) {
  const {
    fontSize = 34,
    color = "#EEF3FB",
    bg = "rgba(14, 21, 38, 0.90)",
    border = "rgba(99, 210, 198, 0.62)",
    padX = 22,
    padY = 12,
    scale = 0.0056,
  } = options;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const font = "600 " + fontSize + "px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.font = font;
  const metrics = ctx.measureText(text);
  const w = Math.ceil(metrics.width + padX * 2);
  const h = Math.ceil(fontSize * 1.32 + padY * 2);
  canvas.width = w;
  canvas.height = h;

  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const r = Math.min(h / 2, 16);
  ctx.beginPath();
  ctx.moveTo(r, 2);
  ctx.lineTo(w - r, 2);
  ctx.quadraticCurveTo(w - 2, 2, w - 2, r);
  ctx.lineTo(w - 2, h - r);
  ctx.quadraticCurveTo(w - 2, h - 2, w - r, h - 2);
  ctx.lineTo(r, h - 2);
  ctx.quadraticCurveTo(2, h - 2, 2, h - r);
  ctx.lineTo(2, r);
  ctx.quadraticCurveTo(2, 2, r, 2);
  ctx.closePath();

  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = border;
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(w * scale, h * scale, 1);
  sprite.renderOrder = 12;
  return sprite;
}

function makeSoftDiscTexture(innerRgba, outerRgba) {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.55, innerRgba);
  g.addColorStop(1, outerRgba);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function heightToColor(y, target) {
  // Colour-blind-friendly luminance + hue ramp (dark warm valley -> cool slate -> luminous teal-gold peaks)
  if (y < -0.35) {
    const t = Math.max(0, Math.min(1, (y + 2.05) / 1.7));
    target.setRGB(
      0.34 + (0.15 - 0.34) * t,
      0.15 + (0.20 - 0.15) * t,
      0.20 + (0.32 - 0.20) * t
    );
  } else if (y < 0.85) {
    const t = Math.max(0, Math.min(1, (y + 0.35) / 1.2));
    target.setRGB(
      0.15 + (0.18 - 0.15) * t,
      0.20 + (0.38 - 0.20) * t,
      0.32 + (0.50 - 0.32) * t
    );
  } else if (y < 1.75) {
    const t = Math.max(0, Math.min(1, (y - 0.85) / 0.9));
    target.setRGB(
      0.18 + (0.34 - 0.18) * t,
      0.38 + (0.72 - 0.38) * t,
      0.50 + (0.69 - 0.50) * t
    );
  } else {
    const t = Math.max(0, Math.min(1, (y - 1.75) / 0.72));
    target.setRGB(
      0.34 + (0.93 - 0.34) * t,
      0.72 + (0.85 - 0.72) * t,
      0.69 + (0.58 - 0.69) * t
    );
  }
}

export class MoralLandscapeScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.reducedMotion = false;
    this._snapNext = false;
    this._elapsed = 0;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1222);
    this.scene.fog = new THREE.FogExp2(0x0c1222, 0.02);

    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.2, 90);
    this.smoothCamPos = new THREE.Vector3(0.4, 9.2, 13.8);
    this.smoothCamLook = new THREE.Vector3(0, 0.35, -0.2);

    // Drag-to-tilt state
    this.dragYaw = 0;
    this.dragPitch = 0;
    this.targetDragYaw = 0;
    this.targetDragPitch = 0;
    this._dragging = false;
    this._lastPtrX = 0;
    this._lastPtrY = 0;

    // Smoothed animation weights
    this.smoothValley = 0;
    this.smoothPeaks = 0;
    this.smoothFoothill = 0;
    this.smoothFrontier = 0;
    this.smoothPath1 = 0;
    this.smoothPath2 = 0;
    this.smoothPeakLinks = 0;
    this.smoothTravellerAlpha = 0;
    this.smoothTravellerPos = new THREE.Vector3(-3.2, heightAt(-3.2, 1.9) + 0.08, 1.9);

    // Reusable scratch vectors (zero per-frame allocations)
    this._targetCam = new THREE.Vector3();
    this._targetLook = new THREE.Vector3();
    this._offset = new THREE.Vector3();
    this._targetTrav = new THREE.Vector3();

    this._setupLights();
    this._buildDioramaBase();
    this._buildTerrainMesh();
    this._buildContours();
    this._buildLandmarks();
    this._buildValleyMist();
    this._buildPaths();
    this._buildTraveller();
    this._buildFrontierHorizon();
    this._bindPointerDrag();
    this.resize();
  }

  snapNextFrame() {
    this._snapNext = true;
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xbcd8ff, 0x10182d, 0.85);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff1d8, 1.45);
    key.position.set(9, 15, 8);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x63d2c6, 0.65);
    rim.position.set(-11, 8, -9);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight(0x6d93d6, 0.35);
    fill.position.set(-4, 5, 12);
    this.scene.add(fill);
  }

  _buildDioramaBase() {
    const baseY = -2.32;

    // Sleek plinth slab beneath the cutaway terrain
    const plinthGeo = new THREE.BoxGeometry(TERRAIN_WIDTH + 0.65, 0.32, TERRAIN_DEPTH + 0.65);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x10192e,
      roughness: 0.72,
      metalness: 0.25,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.set(0, baseY - 0.16, 0);
    this.scene.add(plinth);

    // Subtle glowing rim outline on the plinth
    const rimPts = [
      new THREE.Vector3(-HALF_W - 0.33, baseY + 0.01, -HALF_D - 0.33),
      new THREE.Vector3(HALF_W + 0.33, baseY + 0.01, -HALF_D - 0.33),
      new THREE.Vector3(HALF_W + 0.33, baseY + 0.01, HALF_D + 0.33),
      new THREE.Vector3(-HALF_W - 0.33, baseY + 0.01, HALF_D + 0.33),
      new THREE.Vector3(-HALF_W - 0.33, baseY + 0.01, -HALF_D - 0.33),
    ];
    const rimGeo = new THREE.BufferGeometry().setFromPoints(rimPts);
    const rimMat = new THREE.LineBasicMaterial({
      color: 0x63d2c6,
      transparent: true,
      opacity: 0.38,
    });
    this.scene.add(new THREE.Line(rimGeo, rimMat));

    // Cutaway skirt walls closing the 4 edges from terrain rim down to baseY
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0x14203a,
      roughness: 0.82,
      metalness: 0.15,
      side: THREE.DoubleSide,
    });

    const addSkirtSide = (x0, z0, x1, z1, steps) => {
      const positions = [];
      const indices = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const x = x0 + (x1 - x0) * u;
        const z = z0 + (z1 - z0) * u;
        const topY = heightAt(x, z);
        positions.push(x, topY, z, x, baseY, z);
        if (i < steps) {
          const a = i * 2;
          const b = a + 1;
          const c = a + 2;
          const d = a + 3;
          indices.push(a, b, c, b, d, c);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      g.setIndex(indices);
      g.computeVertexNormals();
      this.scene.add(new THREE.Mesh(g, skirtMat));
    };

    addSkirtSide(-HALF_W, HALF_D, HALF_W, HALF_D, 64);
    addSkirtSide(HALF_W, HALF_D, HALF_W, -HALF_D, 48);
    addSkirtSide(HALF_W, -HALF_D, -HALF_W, -HALF_D, 64);
    addSkirtSide(-HALF_W, -HALF_D, -HALF_W, HALF_D, 48);

    // Subtle studio floor grid far below
    const grid = new THREE.GridHelper(34, 34, 0x22365c, 0x15223d);
    grid.position.y = baseY - 0.34;
    grid.material.transparent = true;
    grid.material.opacity = 0.35;
    this.scene.add(grid);
  }

  _buildTerrainMesh() {
    const segX = 152;
    const segZ = 112;
    const geo = new THREE.PlaneGeometry(TERRAIN_WIDTH, TERRAIN_DEPTH, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = heightAt(x, z);
      pos.setY(i, y);
      heightToColor(y, col);
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.08,
    });

    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.scene.add(this.terrainMesh);
  }

  _buildContours() {
    const levels = [
      { y: -1.65, color: 0xe88b5a, opacity: 0.68 },
      { y: -1.2, color: 0xe88b5a, opacity: 0.56 },
      { y: -0.75, color: 0xd6967a, opacity: 0.44 },
      { y: -0.3, color: 0x7da2d4, opacity: 0.28 },
      { y: 0.15, color: 0x7da2d4, opacity: 0.24 },
      { y: 0.55, color: 0x89c4d6, opacity: 0.34 },
      { y: 0.95, color: 0x63d2c6, opacity: 0.46 },
      { y: 1.35, color: 0x63d2c6, opacity: 0.55 },
      { y: 1.75, color: 0x9ce8db, opacity: 0.64 },
      { y: 2.08, color: 0xf4d898, opacity: 0.78 },
    ];

    this.contourGroup = new THREE.Group();
    for (const lvl of levels) {
      const segs = buildContourSegments(lvl.y, 92, 66, 0.022);
      if (segs.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(segs, 3));
      const mat = new THREE.LineBasicMaterial({
        color: lvl.color,
        transparent: true,
        opacity: lvl.opacity,
      });
      this.contourGroup.add(new THREE.LineSegments(geo, mat));
    }
    this.scene.add(this.contourGroup);
  }

  _buildLandmarks() {
    this.landmarkNodes = {};
    this.peakHalos = [];

    for (const lm of Object.values(LANDMARKS)) {
      const y = heightAt(lm.x, lm.z);
      const group = new THREE.Group();
      group.position.set(lm.x, y, lm.z);

      const isValley = lm.kind === "valley";
      const isFoothill = lm.kind === "foothill";
      const isPeak = lm.kind === "peak";

      const pinHeight = isValley ? 1.55 : isFoothill ? 1.1 : 1.05;
      const accent = isValley ? 0xe88b5a : isFoothill ? 0xf2a93b : 0x63d2c6;

      // Vertical elevation pin stem
      const stemGeo = new THREE.CylinderGeometry(0.024, 0.024, pinHeight, 10);
      const stemMat = new THREE.MeshStandardMaterial({
        color: accent,
        emissive: accent,
        emissiveIntensity: 0.35,
        roughness: 0.4,
      });
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = pinHeight / 2;
      group.add(stem);

      // Shape-coded 3D marker cap (colour-blind accessible geometry)
      let capGeo;
      if (isValley) {
        capGeo = new THREE.ConeGeometry(0.18, 0.32, 6);
        capGeo.rotateX(Math.PI); // downward arrow for valley
      } else if (isFoothill) {
        capGeo = new THREE.OctahedronGeometry(0.16, 0); // diamond for foothill
      } else {
        capGeo = new THREE.ConeGeometry(0.17, 0.32, 6); // upward crown for peak
      }
      const capMat = new THREE.MeshStandardMaterial({
        color: accent,
        emissive: accent,
        emissiveIntensity: 0.55,
        roughness: 0.3,
        metalness: 0.2,
      });
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.y = pinHeight + 0.12;
      group.add(cap);

      // Surface beacon ring
      const ringGeo = new THREE.RingGeometry(0.28, 0.42, 32);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: isPeak ? 0.55 : 0.42,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.05;
      group.add(ring);

      if (isPeak) {
        // Extra luminous altitude halo ring for Chapter 3 & Multiple Peaks mode
        const haloGeo = new THREE.RingGeometry(0.68, 0.86, 40);
        haloGeo.rotateX(-Math.PI / 2);
        const haloMat = new THREE.MeshBasicMaterial({
          color: 0xf4d898,
          transparent: true,
          opacity: 0.18,
          side: THREE.DoubleSide,
        });
        const halo = new THREE.Mesh(haloGeo, haloMat);
        halo.position.y = 0.08;
        group.add(halo);
        this.peakHalos.push(halo);
      }

      // Floating pill label with icon + name + numeric elevation
      const borderCol = isValley
        ? "rgba(232, 139, 90, 0.78)"
        : isFoothill
          ? "rgba(242, 169, 59, 0.78)"
          : "rgba(99, 210, 198, 0.78)";
      const labelText = lm.label + " (" + formatScore(lm.score) + ")";
      const sprite = makeTextSprite(labelText, { border: borderCol });
      sprite.position.set(0, pinHeight + 0.68, 0);
      group.add(sprite);

      this.scene.add(group);
      this.landmarkNodes[lm.id] = { group, cap, capMat, ring, ringMat, sprite };
    }
  }

  _buildValleyMist() {
    const tex = makeSoftDiscTexture("rgba(232, 139, 90, 0.24)", "rgba(232, 139, 90, 0.0)");
    this.mistLayers = [];
    const base = LANDMARKS.valley;
    const baseY = heightAt(base.x, base.z);

    for (let i = 0; i < 3; i++) {
      const geo = new THREE.PlaneGeometry(3.8 + i * 0.8, 3.3 + i * 0.7);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.48 - i * 0.1,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(base.x, baseY + 0.45 + i * 0.34, base.z);
      this.scene.add(mesh);
      this.mistLayers.push(mesh);
    }
  }

  _buildTubeFromWaypoints(waypoints, samples, radius, color) {
    const pts = [];
    for (let i = 0; i <= samples; i++) {
      const p = sampleTerrainPath(waypoints, i / samples, 0.065);
      pts.push(new THREE.Vector3(p[0], p[1], p[2]));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, samples, radius, 8, false);
    const totalIndices = geo.index ? geo.index.count : geo.attributes.position.count;
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.55,
      roughness: 0.3,
      transparent: true,
      opacity: 0.92,
    });
    const mesh = new THREE.Mesh(geo, mat);
    this.scene.add(mesh);
    return { mesh, geo, mat, totalIndices };
  }

  _buildPeakArc(lmA, lmB) {
    const yA = heightAt(lmA.x, lmA.z) + 0.25;
    const yB = heightAt(lmB.x, lmB.z) + 0.25;
    const midX = (lmA.x + lmB.x) / 2;
    const midZ = (lmA.z + lmB.z) / 2;
    const midY = Math.max(yA, yB) + 0.68;

    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(lmA.x, yA, lmA.z),
      new THREE.Vector3(midX, midY, midZ),
      new THREE.Vector3(lmB.x, yB, lmB.z)
    );
    const pts = curve.getPoints(48);
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineDashedMaterial({
      color: 0xf4d898,
      dashSize: 0.28,
      gapSize: 0.16,
      transparent: true,
      opacity: 0,
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    this.scene.add(line);
    return { line, mat };
  }

  _buildPaths() {
    this.path1 = this._buildTubeFromWaypoints(PATH_VALLEY_TO_FOOTHILL, 64, 0.055, 0xf2a93b);
    this.path2 = this._buildTubeFromWaypoints(PATH_FOOTHILL_TO_PEAKC, 80, 0.06, 0x63d2c6);
    this.peakArcs = [
      this._buildPeakArc(LANDMARKS.peakA, LANDMARKS.peakB),
      this._buildPeakArc(LANDMARKS.peakB, LANDMARKS.peakC),
    ];
  }

  _buildTraveller() {
    this.travellerGroup = new THREE.Group();

    const coreGeo = new THREE.SphereGeometry(0.19, 20, 16);
    this.travellerCoreMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xf2a93b,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      transparent: true,
      opacity: 0,
    });
    this.travellerCore = new THREE.Mesh(coreGeo, this.travellerCoreMat);
    this.travellerCore.position.y = 0.28;
    this.travellerGroup.add(this.travellerCore);

    const ringGeo = new THREE.TorusGeometry(0.32, 0.032, 12, 32);
    ringGeo.rotateX(Math.PI / 2);
    this.travellerRingMat = new THREE.MeshBasicMaterial({
      color: 0x63d2c6,
      transparent: true,
      opacity: 0,
    });
    this.travellerRing = new THREE.Mesh(ringGeo, this.travellerRingMat);
    this.travellerRing.position.y = 0.26;
    this.travellerGroup.add(this.travellerRing);

    const footGeo = new THREE.RingGeometry(0.18, 0.29, 28);
    footGeo.rotateX(-Math.PI / 2);
    this.travellerFootMat = new THREE.MeshBasicMaterial({
      color: 0xf4d898,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    const foot = new THREE.Mesh(footGeo, this.travellerFootMat);
    foot.position.y = 0.02;
    this.travellerGroup.add(foot);

    this.travellerLight = new THREE.PointLight(0xf4d898, 0, 4.5, 1.5);
    this.travellerLight.position.y = 0.45;
    this.travellerGroup.add(this.travellerLight);

    this.scene.add(this.travellerGroup);
  }

  _buildFrontierHorizon() {
    this.frontierGroup = new THREE.Group();

    // Expanding outer survey rings for Chapter 5 ("An Unfinished Map")
    this.frontierRings = [];
    for (let i = 0; i < 2; i++) {
      const rx = HALF_W + 1.35 + i * 1.15;
      const rz = HALF_D + 1.15 + i * 0.95;
      const pts = [];
      const steps = 96;
      for (let s = 0; s <= steps; s++) {
        const a = (s / steps) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * rx, -0.3 + i * 0.12, Math.sin(a) * rz));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineDashedMaterial({
        color: 0x63d2c6,
        dashSize: 0.45,
        gapSize: 0.35,
        transparent: true,
        opacity: 0,
      });
      const line = new THREE.Line(geo, mat);
      line.computeLineDistances();
      this.frontierGroup.add(line);
      this.frontierRings.push({ line, mat });
    }

    this.frontierLabel = makeTextSprite("? Uncharted Horizon · Still Mapping", {
      border: "rgba(166, 183, 212, 0.65)",
      bg: "rgba(14, 21, 38, 0.86)",
      fontSize: 30,
      scale: 0.0052,
    });
    this.frontierLabel.position.set(0, 1.65, -HALF_D - 1.35);
    this.frontierLabel.material.opacity = 0;
    this.frontierGroup.add(this.frontierLabel);

    this.scene.add(this.frontierGroup);
  }

  _bindPointerDrag() {
    const el = this.canvas;
    el.addEventListener("pointerdown", (e) => {
      this._dragging = true;
      this._lastPtrX = e.clientX;
      this._lastPtrY = e.clientY;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!this._dragging) return;
      const dx = e.clientX - this._lastPtrX;
      const dy = e.clientY - this._lastPtrY;
      this._lastPtrX = e.clientX;
      this._lastPtrY = e.clientY;
      this.targetDragYaw = Math.max(-0.72, Math.min(0.72, this.targetDragYaw - dx * 0.0055));
      this.targetDragPitch = Math.max(-0.28, Math.min(0.32, this.targetDragPitch + dy * 0.0045));
    });
    const endDrag = () => {
      this._dragging = false;
    };
    el.addEventListener("pointerup", endDrag);
    el.addEventListener("pointercancel", endDrag);
    el.addEventListener("dblclick", () => {
      this.targetDragYaw = 0;
      this.targetDragPitch = 0;
    });
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(200, Math.floor(rect.height));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  update(state, dt) {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    if (!this.reducedMotion) this._elapsed += safeDt;

    const snap = this._snapNext || this.reducedMotion;
    this._snapNext = false;

    const camAlpha = snap ? 1 : dampAlpha(4.8, safeDt);
    const fastAlpha = snap ? 1 : dampAlpha(7.5, safeDt);

    // Smooth camera pos & lookAt
    this._targetCam.set(state.camPos[0], state.camPos[1], state.camPos[2]);
    this._targetLook.set(state.camLook[0], state.camLook[1], state.camLook[2]);
    this.smoothCamPos.lerp(this._targetCam, camAlpha);
    this.smoothCamLook.lerp(this._targetLook, camAlpha);

    // Smooth drag-to-tilt orbit offset around smoothCamLook
    this.dragYaw += (this.targetDragYaw - this.dragYaw) * fastAlpha;
    this.dragPitch += (this.targetDragPitch - this.dragPitch) * fastAlpha;

    this._offset.copy(this.smoothCamPos).sub(this.smoothCamLook);
    const radius = this._offset.length();
    const baseTheta = Math.atan2(this._offset.x, this._offset.z);
    const basePhi = Math.acos(Math.max(-0.98, Math.min(0.98, this._offset.y / Math.max(0.001, radius))));

    const theta = baseTheta + this.dragYaw;
    const phi = Math.max(0.32, Math.min(1.32, basePhi - this.dragPitch));

    this.camera.position.set(
      this.smoothCamLook.x + radius * Math.sin(phi) * Math.sin(theta),
      this.smoothCamLook.y + radius * Math.cos(phi),
      this.smoothCamLook.z + radius * Math.sin(phi) * Math.cos(theta)
    );
    this.camera.lookAt(this.smoothCamLook);

    // Smooth feature weights
    this.smoothValley += (state.valleyFocus - this.smoothValley) * fastAlpha;
    this.smoothPeaks += (state.peaksFocus - this.smoothPeaks) * fastAlpha;
    this.smoothFoothill += (state.foothillFocus - this.smoothFoothill) * fastAlpha;
    this.smoothFrontier += (state.frontierFocus - this.smoothFrontier) * fastAlpha;
    this.smoothPath1 += (state.path1Progress - this.smoothPath1) * fastAlpha;
    this.smoothPath2 += (state.path2Progress - this.smoothPath2) * fastAlpha;
    this.smoothPeakLinks += (state.peakLinksAlpha - this.smoothPeakLinks) * fastAlpha;
    this.smoothTravellerAlpha += (state.travellerAlpha - this.smoothTravellerAlpha) * fastAlpha;

    // Update progressive path draw ranges (zero allocation)
    const count1 = Math.floor(this.path1.totalIndices * Math.max(0, Math.min(1, this.smoothPath1)));
    this.path1.geo.setDrawRange(0, count1);
    this.path1.mesh.visible = count1 > 12;

    const count2 = Math.floor(this.path2.totalIndices * Math.max(0, Math.min(1, this.smoothPath2)));
    this.path2.geo.setDrawRange(0, count2);
    this.path2.mesh.visible = count2 > 12;

    // Peak connecting arcs
    for (const arc of this.peakArcs) {
      arc.mat.opacity = this.smoothPeakLinks * 0.85;
      arc.line.visible = arc.mat.opacity > 0.02;
    }

    // Peak altitude halos gentle pulse
    const pulse = this.reducedMotion ? 1 : 1 + 0.06 * Math.sin(this._elapsed * 2.2);
    for (const halo of this.peakHalos) {
      const s = 0.88 + 0.28 * this.smoothPeaks * pulse;
      halo.scale.set(s, s, 1);
      halo.material.opacity = 0.16 + 0.62 * this.smoothPeaks;
    }

    // Landmark cap emphasis
    const vNode = this.landmarkNodes.valley;
    vNode.capMat.emissiveIntensity = 0.45 + 0.75 * this.smoothValley;
    vNode.ringMat.opacity = 0.35 + 0.5 * this.smoothValley;

    const fNode = this.landmarkNodes.foothill;
    fNode.capMat.emissiveIntensity = 0.45 + 0.8 * this.smoothFoothill;
    fNode.ringMat.opacity = 0.38 + 0.52 * this.smoothFoothill;

    for (const pid of ["peakA", "peakB", "peakC"]) {
      const pNode = this.landmarkNodes[pid];
      pNode.capMat.emissiveIntensity = 0.45 + 0.75 * this.smoothPeaks;
      pNode.ringMat.opacity = 0.45 + 0.45 * this.smoothPeaks;
    }

    // Valley mist gentle drift
    for (let i = 0; i < this.mistLayers.length; i++) {
      const m = this.mistLayers[i];
      if (!this.reducedMotion) {
        m.rotation.z = this._elapsed * (0.08 + i * 0.03) * (i % 2 === 0 ? 1 : -1);
      }
      m.material.opacity = (0.34 - i * 0.07) * (0.75 + 0.5 * this.smoothValley);
    }

    // Traveller beacon
    this._targetTrav.set(state.travellerPos[0], state.travellerPos[1], state.travellerPos[2]);
    if (snap) {
      this.smoothTravellerPos.copy(this._targetTrav);
    } else {
      this.smoothTravellerPos.lerp(this._targetTrav, dampAlpha(10, safeDt));
    }
    const bob = this.reducedMotion ? 0 : 0.055 * Math.sin(this._elapsed * 3.4);
    this.travellerGroup.position.copy(this.smoothTravellerPos);
    this.travellerCore.position.y = 0.28 + bob;
    this.travellerRing.position.y = 0.26 + bob * 0.6;
    if (!this.reducedMotion) {
      this.travellerRing.rotation.z = this._elapsed * 1.3;
    }

    const ta = this.smoothTravellerAlpha;
    this.travellerGroup.visible = ta > 0.02;
    this.travellerCoreMat.opacity = ta;
    this.travellerRingMat.opacity = ta * 0.85;
    this.travellerFootMat.opacity = ta * 0.7;
    this.travellerLight.intensity = ta * 1.6;

    // Unfinished map horizon (Chapter 5)
    for (let i = 0; i < this.frontierRings.length; i++) {
      const fr = this.frontierRings[i];
      const wave = this.reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(this._elapsed * 1.6 + i * 1.4);
      fr.mat.opacity = this.smoothFrontier * (0.48 - i * 0.14) * wave;
      fr.line.visible = fr.mat.opacity > 0.015;
    }
    this.frontierLabel.material.opacity = this.smoothFrontier * 0.95;
    this.frontierLabel.visible = this.smoothFrontier > 0.03;

    this.renderer.render(this.scene, this.camera);
  }
}
