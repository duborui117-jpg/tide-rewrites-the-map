// Isometric 2.5D city renderer for "When the Tide Rewrites the Map".
// Draws the warm dusk-to-night sky, distant horizon landmarks (lighthouse, clocktower, market dome,
// observatory), flooded canals with shimmering vertical reflections, dry cobble terraces & causeways,
// multi-story buildings with lit windows & striped awnings, arched bridges, sluice waterwheels,
// market stalls, trees, lantern posts, NPCs, gulls, and the large foreground courier & lantern boat.

import { MAP_SIZE, TILE_KIND, getTile } from './world-generator.js';
import { getWaterDepth, isTileFlooded } from './tide-system.js';
import { getActiveObjectivePlace } from './contracts.js';

export const BASE_TILE_W = 88;
export const BASE_TILE_H = 44;
export const BASE_ELEV_PX = 18;

/** Computes responsive isometric projection metrics from viewport dimensions and camera zoom. */
export function getIsoMetrics(viewW, viewH, camera) {
  const responsive = Math.max(0.76, Math.min(1.25, Math.min(viewW / 1280, viewH / 720)));
  const zoom = (camera.zoom || 1.0) * responsive;
  const tileW = BASE_TILE_W * zoom;
  const tileH = BASE_TILE_H * zoom;
  const elevPx = BASE_ELEV_PX * zoom;
  const originX = viewW * (camera.anchorX ?? 0.43);
  const originY = viewH * (camera.anchorY ?? 0.72);
  return { zoom, tileW, tileH, elevPx, originX, originY };
}

/** Projects continuous world coordinates (wx, wy, elevMeters) to 2D canvas screen coordinates. */
export function worldToScreen(wx, wy, elevMeters, camera, viewW, viewH) {
  const m = getIsoMetrics(viewW, viewH, camera);
  const dx = wx - camera.wx;
  const dy = wy - camera.wy;
  const refElev = camera.refElev ?? 1.5;
  const sx = m.originX + (dx - dy) * (m.tileW * 0.5);
  const sy = m.originY + (dx + dy) * (m.tileH * 0.5) - (elevMeters - refElev) * m.elevPx;
  return { x: sx, y: sy, metrics: m };
}

/** Unprojects a canvas click (sx, sy) back into world coordinates (wx, wy) at reference elevation. */
export function screenToWorld(sx, sy, elevMeters, camera, viewW, viewH) {
  const m = getIsoMetrics(viewW, viewH, camera);
  const refElev = camera.refElev ?? 1.5;
  const adjX = (sx - m.originX) / (m.tileW * 0.5);
  const adjY = (sy - m.originY + (elevMeters - refElev) * m.elevPx) / (m.tileH * 0.5);
  const dx = (adjX + adjY) * 0.5;
  const dy = (adjY - adjX) * 0.5;
  return {
    wx: Math.max(0.5, Math.min(MAP_SIZE - 0.5, camera.wx + dx)),
    wy: Math.max(0.5, Math.min(MAP_SIZE - 0.5, camera.wy + dy)),
  };
}

/** Linearly interpolates between two hex colors `#rrggbb`. */
function lerpHex(hexA, hexB, t) {
  const clamped = Math.max(0, Math.min(1, t));
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(ar + (br - ar) * clamped);
  const g = Math.round(ag + (bg - ag) * clamped);
  const bl = Math.round(ab + (bb - ab) * clamped);
  return `rgb(${r},${g},${bl})`;
}

/** Shades a hex color by multiplying RGB channels by `factor` (e.g. 0.78 for shadow wall). */
function shadeHex(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
  return `rgb(${r},${g},${b})`;
}

/** Draws the warm dusk-to-night sky gradient, clouds, stars, and crescent moon. */
function drawDuskSky(ctx, viewW, viewH, duskProgress, time) {
  const horizonY = Math.round(viewH * 0.315);
  const grad = ctx.createLinearGradient(0, 0, 0, viewH);
  grad.addColorStop(0, lerpHex('#1a3b4e', '#0f2334', duskProgress));
  grad.addColorStop(0.14, lerpHex('#2c5c6e', '#173447', duskProgress));
  grad.addColorStop(0.26, lerpHex('#d27d46', '#1e4255', duskProgress));
  grad.addColorStop(0.34, lerpHex('#f0a85b', '#1c4456', duskProgress));
  grad.addColorStop(0.54, lerpHex('#1c5a6c', '#123848', duskProgress));
  grad.addColorStop(1, lerpHex('#124050', '#0c2a38', duskProgress));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewW, viewH);

  // Warm sunset atmospheric glow hugging the horizon at dusk (or cool moonlit mist at night)
  const sunAlpha = Math.max(0.14, (1 - duskProgress) * 0.72);
  const sunGrad = ctx.createRadialGradient(
    viewW * 0.50, horizonY * 0.96, 12,
    viewW * 0.50, horizonY * 0.96, viewW * 0.45,
  );
  sunGrad.addColorStop(0, duskProgress > 0.7
    ? `rgba(148, 210, 228, ${(0.22 + duskProgress * 0.08).toFixed(3)})`
    : `rgba(255, 214, 134, ${sunAlpha.toFixed(3)})`);
  sunGrad.addColorStop(0.45, duskProgress > 0.7
    ? 'rgba(54, 124, 150, 0.16)'
    : `rgba(232, 134, 68, ${(sunAlpha * 0.48).toFixed(3)})`);
  sunGrad.addColorStop(1, 'rgba(224, 129, 72, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, viewW, horizonY + 140);

  // Twinkling twilight & night stars
  if (duskProgress > 0.18) {
    const starAlphaBase = Math.min(0.96, (duskProgress - 0.16) * 1.25);
    for (let i = 0; i < 72; i++) {
      const sx = ((i * 197 + 43) % 1000) / 1000 * viewW;
      const sy = 44 + ((i * 89 + 17) % 1000) / 1000 * Math.max(40, horizonY * 0.74 - 44);
      const twinkle = 0.55 + 0.45 * Math.sin(time * 2.1 + i * 1.7);
      ctx.fillStyle = `rgba(255, 244, 214, ${(starAlphaBase * twinkle).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, i % 7 === 0 ? 1.9 : 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Warm crescent moon emerging in upper-right dusk sky
  if (duskProgress > 0.16) {
    const moonX = viewW * 0.76;
    const moonY = Math.max(134, viewH * 0.195);
    const moonAlpha = Math.min(0.95, (duskProgress - 0.10) * 1.25);
    ctx.save();
    ctx.globalAlpha = moonAlpha;
    const halo = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, 54);
    halo.addColorStop(0, 'rgba(255, 236, 184, 0.50)');
    halo.addColorStop(1, 'rgba(255, 236, 184, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 54, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fdf0ca';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 13.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = lerpHex('#2b5263', '#153143', duskProgress);
    ctx.beginPath();
    ctx.arc(moonX - 5, moonY - 3, 11.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft warm dusk cloud bands
  ctx.save();
  const cloudAlpha = Math.max(0.10, (1 - duskProgress * 0.65) * 0.38);
  ctx.fillStyle = duskProgress > 0.72
    ? `rgba(120, 178, 198, ${(cloudAlpha * 0.75).toFixed(3)})`
    : `rgba(252, 188, 122, ${cloudAlpha.toFixed(3)})`;
  for (let i = 0; i < 6; i++) {
    const cx = ((i * 270 + time * (4 + i * 0.7)) % (viewW + 260)) - 130;
    const cy = 122 + (i % 3) * 24;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 92 + (i % 3) * 34, 13 + (i % 2) * 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Draws the distant archipelago bay and iconic horizon landmarks (Lighthouse, Crane, Observatory Dome, Clocktower). */
function drawHorizonSkyline(ctx, viewW, viewH, state, duskProgress, time) {
  const { camera, contracts } = state;
  const horizonY = Math.round(viewH * 0.315);
  const parallax = (camera.wx - camera.wy) * 2.0;
  const distSilhouette = lerpHex('#3d5d6b', '#1b3545', duskProgress);
  const midSilhouette = lerpHex('#4d6d78', '#224252', duskProgress);
  const rimLight = lerpHex('#f0ae68', '#b8945c', duskProgress);
  const activeGoal = getActiveObjectivePlace(contracts);
  const goalName = activeGoal ? activeGoal.name.toLowerCase() : '';
  const highlightObservatory = goalName.includes('observatory');
  const highlightLighthouse = goalName.includes('lighthouse') || state.shotMode === 'boat';

  // Distant bay water band below horizon
  const bayGrad = ctx.createLinearGradient(0, horizonY, 0, horizonY + 135);
  bayGrad.addColorStop(0, lerpHex('#2b6b7d', '#163f50', duskProgress));
  bayGrad.addColorStop(1, lerpHex('#1a5567', '#103140', duskProgress));
  ctx.fillStyle = bayGrad;
  ctx.fillRect(0, horizonY, viewW, 140);

  // Distant hazy archipelago hills
  ctx.fillStyle = distSilhouette;
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 2);
  for (let x = 0; x <= viewW + 40; x += 36) {
    const h = 15 + Math.sin((x + parallax * 0.3) * 0.008) * 12 + Math.cos((x + parallax * 0.2) * 0.022) * 6;
    ctx.lineTo(x, horizonY - h);
  }
  ctx.lineTo(viewW, horizonY + 2);
  ctx.closePath();
  ctx.fill();

  // Midground stepped archipelago skyline silhouette
  ctx.fillStyle = midSilhouette;
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 4);
  for (let x = 0; x <= viewW + 30; x += 26) {
    const step = ((Math.floor((x + parallax * 0.5) / 26) * 17) % 14) + 10;
    ctx.lineTo(x, horizonY - step);
    ctx.lineTo(x + 20, horizonY - step);
  }
  ctx.lineTo(viewW, horizonY + 4);
  ctx.closePath();
  ctx.fill();

  const landmarkAnchor = (ratioX) => {
    const shift = Math.max(-36, Math.min(36, -parallax * 0.12));
    return viewW * ratioX + shift;
  };

  // 1. GREAT LIGHTHOUSE (left-center horizon, with bold stripes & rotating golden searchlight beam!)
  const lhX = landmarkAnchor(0.27);
  const lhBaseY = horizonY + 2;
  ctx.save();
  const sweep = Math.sin(time * 0.72) * 0.20;
  const beamLen = viewW * (highlightLighthouse ? 0.34 : 0.28);
  const beamAlpha = (highlightLighthouse ? 0.34 : 0.24) + duskProgress * 0.30;
  const beamGrad = ctx.createLinearGradient(lhX, lhBaseY - 78, lhX + beamLen, lhBaseY - 78 + sweep * 85);
  beamGrad.addColorStop(0, `rgba(255, 230, 140, ${beamAlpha.toFixed(3)})`);
  beamGrad.addColorStop(1, 'rgba(255, 230, 140, 0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(lhX, lhBaseY - 78);
  ctx.lineTo(lhX + beamLen, lhBaseY - 114 + sweep * 95);
  ctx.lineTo(lhX + beamLen, lhBaseY - 46 + sweep * 95);
  ctx.closePath();
  ctx.fill();
  const backGrad = ctx.createLinearGradient(lhX, lhBaseY - 78, lhX - beamLen * 0.55, lhBaseY - 78);
  backGrad.addColorStop(0, `rgba(255, 224, 132, ${(beamAlpha * 0.6).toFixed(3)})`);
  backGrad.addColorStop(1, 'rgba(255, 224, 132, 0)');
  ctx.fillStyle = backGrad;
  ctx.beginPath();
  ctx.moveTo(lhX, lhBaseY - 78);
  ctx.lineTo(lhX - beamLen * 0.55, lhBaseY - 96 - sweep * 40);
  ctx.lineTo(lhX - beamLen * 0.55, lhBaseY - 60 - sweep * 40);
  ctx.closePath();
  ctx.fill();

  // Lighthouse body with cream & terracotta stripes
  ctx.fillStyle = lerpHex('#9c8b79', '#3a5563', duskProgress);
  ctx.beginPath();
  ctx.moveTo(lhX - 12, lhBaseY);
  ctx.lineTo(lhX - 6.5, lhBaseY - 74);
  ctx.lineTo(lhX + 6.5, lhBaseY - 74);
  ctx.lineTo(lhX + 12, lhBaseY);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = lerpHex('#c85a3a', '#6b3f36', duskProgress);
  ctx.fillRect(lhX - 9, lhBaseY - 54, 18, 12);
  ctx.fillRect(lhX - 10, lhBaseY - 28, 20, 11);
  // Lantern room & spire
  ctx.fillStyle = '#fff0aa';
  ctx.fillRect(lhX - 5.5, lhBaseY - 84, 11, 10);
  ctx.fillStyle = rimLight;
  ctx.beginPath();
  ctx.moveTo(lhX - 8, lhBaseY - 84);
  ctx.lineTo(lhX, lhBaseY - 97);
  ctx.lineTo(lhX + 8, lhBaseY - 84);
  ctx.closePath();
  ctx.fill();
  // Golden halo + water reflection
  const lhHalo = ctx.createRadialGradient(lhX, lhBaseY - 79, 2, lhX, lhBaseY - 79, highlightLighthouse ? 34 : 22);
  lhHalo.addColorStop(0, 'rgba(255, 238, 160, 0.85)');
  lhHalo.addColorStop(1, 'rgba(255, 238, 160, 0)');
  ctx.fillStyle = lhHalo;
  ctx.beginPath();
  ctx.arc(lhX, lhBaseY - 79, highlightLighthouse ? 34 : 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(255, 220, 128, ${(0.34 + duskProgress * 0.28).toFixed(2)})`;
  for (let r = 0; r < 6; r++) {
    ctx.fillRect(lhX - 8 + r, lhBaseY + 6 + r * 6, 16 - r * 2, 2.2);
  }
  ctx.restore();

  // 2. HARBOR GANTRY CRANE (mid-left horizon — unmistakable angled lattice jib silhouette!)
  const crX = landmarkAnchor(0.41);
  const crBaseY = horizonY + 2;
  ctx.save();
  const craneCol = lerpHex('#4e5d64', '#233b48', duskProgress);
  ctx.strokeStyle = craneCol;
  ctx.lineWidth = 2.6;
  // A-frame lattice legs
  ctx.beginPath();
  ctx.moveTo(crX - 14, crBaseY);
  ctx.lineTo(crX - 4, crBaseY - 56);
  ctx.lineTo(crX + 6, crBaseY - 56);
  ctx.lineTo(crX + 14, crBaseY);
  ctx.moveTo(crX - 10, crBaseY - 22);
  ctx.lineTo(crX + 10, crBaseY - 22);
  ctx.moveTo(crX - 8, crBaseY - 40);
  ctx.lineTo(crX + 8, crBaseY - 40);
  // Long angled jib boom + counterweight tail
  ctx.moveTo(crX - 18, crBaseY - 48);
  ctx.lineTo(crX + 38, crBaseY - 82);
  ctx.moveTo(crX + 2, crBaseY - 56);
  ctx.lineTo(crX + 38, crBaseY - 82);
  ctx.stroke();
  // Counterweight block & hanging cargo lantern
  ctx.fillStyle = craneCol;
  ctx.fillRect(crX - 24, crBaseY - 52, 10, 9);
  ctx.strokeStyle = rimLight;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(crX + 36, crBaseY - 81);
  ctx.lineTo(crX + 36, crBaseY - 50);
  ctx.stroke();
  ctx.fillStyle = '#ffda80';
  ctx.beginPath();
  ctx.arc(crX + 36, crBaseY - 48, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 3. GRAND OBSERVATORY DOME (center-right horizon — active destination landmark in Cover Shot!)
  const obX = landmarkAnchor(0.57);
  const obBaseY = horizonY + 2;
  ctx.save();
  // Stepped stone rotunda & columns
  ctx.fillStyle = lerpHex('#6a7b7e', '#26424e', duskProgress);
  ctx.fillRect(obX - 30, obBaseY - 34, 60, 34);
  ctx.fillStyle = lerpHex('#596b70', '#1f3640', duskProgress);
  ctx.fillRect(obX - 36, obBaseY - 12, 72, 12);
  // Ribbed verdigris copper observatory dome
  ctx.fillStyle = lerpHex('#468c80', '#275956', duskProgress);
  ctx.beginPath();
  ctx.arc(obX, obBaseY - 34, 27, Math.PI, 0);
  ctx.fill();
  ctx.strokeStyle = rimLight;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(obX, obBaseY - 34, 27, Math.PI, 0);
  ctx.stroke();
  // Telescope slit + protruding brass telescope tube
  ctx.fillStyle = '#1b353e';
  ctx.fillRect(obX - 3, obBaseY - 61, 6, 26);
  ctx.strokeStyle = '#e8bd62';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(obX, obBaseY - 48);
  ctx.lineTo(obX + 18, obBaseY - 68);
  ctx.stroke();
  // Lit rotunda windows
  ctx.fillStyle = '#ffe092';
  for (let w = -20; w <= 20; w += 10) {
    ctx.fillRect(obX + w - 2, obBaseY - 24, 4, 8);
  }
  // Radiant blue destination beacon beam if Observatory is active goal!
  const beaconPulse = 0.84 + Math.sin(time * 3.2) * 0.16;
  const obGlow = ctx.createRadialGradient(obX, obBaseY - 62, 2, obX, obBaseY - 62, highlightObservatory ? 38 : 22);
  obGlow.addColorStop(0, `rgba(128, 224, 250, ${(0.90 * beaconPulse).toFixed(2)})`);
  obGlow.addColorStop(0.5, 'rgba(92, 198, 232, 0.35)');
  obGlow.addColorStop(1, 'rgba(92, 198, 232, 0)');
  ctx.fillStyle = obGlow;
  ctx.beginPath();
  ctx.arc(obX, obBaseY - 62, highlightObservatory ? 38 : 22, 0, Math.PI * 2);
  ctx.fill();
  if (highlightObservatory) {
    const skyBeam = ctx.createLinearGradient(obX, obBaseY - 60, obX, obBaseY - 122);
    skyBeam.addColorStop(0, 'rgba(122, 222, 250, 0.48)');
    skyBeam.addColorStop(1, 'rgba(122, 222, 250, 0)');
    ctx.fillStyle = skyBeam;
    ctx.beginPath();
    ctx.moveTo(obX - 8, obBaseY - 60);
    ctx.lineTo(obX - 18, obBaseY - 122);
    ctx.lineTo(obX + 18, obBaseY - 122);
    ctx.lineTo(obX + 8, obBaseY - 60);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 4. BRASS CLOCKTOWER (right-of-center horizon)
  const ctX = landmarkAnchor(0.73);
  const ctBaseY = horizonY + 2;
  ctx.save();
  ctx.fillStyle = lerpHex('#696058', '#253b46', duskProgress);
  ctx.fillRect(ctX - 13, ctBaseY - 76, 26, 76);
  // Belfry eaves & steep verdigris spire
  ctx.fillStyle = lerpHex('#418176', '#214c4a', duskProgress);
  ctx.beginPath();
  ctx.moveTo(ctX - 17, ctBaseY - 76);
  ctx.lineTo(ctX, ctBaseY - 108);
  ctx.lineTo(ctX + 17, ctBaseY - 76);
  ctx.closePath();
  ctx.fill();
  // Glowing golden clock dial
  ctx.fillStyle = '#ffe89c';
  ctx.beginPath();
  ctx.arc(ctX, ctBaseY - 58, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3a2a1c';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ctX, ctBaseY - 58);
  ctx.lineTo(ctX, ctBaseY - 64.5);
  ctx.moveTo(ctX, ctBaseY - 58);
  ctx.lineTo(ctX + 5, ctBaseY - 56);
  ctx.stroke();
  // Golden reflection in bay
  ctx.fillStyle = `rgba(255, 214, 126, ${(0.28 + duskProgress * 0.25).toFixed(2)})`;
  for (let r = 0; r < 5; r++) {
    ctx.fillRect(ctX - 6 + r, ctBaseY + 8 + r * 6, 12 - r * 2, 2);
  }
  ctx.restore();

  // Subtle horizontal golden shimmer ripples across the distant harbor bay
  ctx.save();
  ctx.fillStyle = `rgba(255, 214, 138, ${(0.20 + (1 - duskProgress) * 0.16).toFixed(3)})`;
  for (let i = 0; i < 26; i++) {
    const rx = ((i * 73 + time * 14) % (viewW + 80)) - 40;
    const ry = horizonY + 8 + (i % 7) * 11;
    const rw = 18 + (i % 4) * 12;
    ctx.fillRect(rx, ry, rw, 1.6);
  }
  ctx.restore();

  // Return horizon destination anchor coordinates for route-to-horizon beacon linkage
  return {
    horizonY,
    observatory: { x: obX, y: obBaseY - 62 },
    lighthouse: { x: lhX, y: lhBaseY - 79 },
    clocktower: { x: ctX, y: ctBaseY - 58 },
  };
}

/** Soft atmospheric haze band blending the far city edge seamlessly into the horizon bay. */
function drawHorizonAtmosphericHaze(ctx, viewW, viewH, duskProgress) {
  const hazeTop = Math.round(viewH * 0.27);
  const hazeBot = Math.round(viewH * 0.45);
  const grad = ctx.createLinearGradient(0, hazeTop, 0, hazeBot);
  const hazeRgb = duskProgress > 0.65 ? '30, 68, 86' : '232, 168, 114';
  grad.addColorStop(0, `rgba(${hazeRgb}, 0)`);
  grad.addColorStop(0.38, `rgba(${hazeRgb}, ${(duskProgress > 0.65 ? 0.26 : 0.34).toFixed(2)})`);
  grad.addColorStop(0.72, `rgba(${hazeRgb}, ${(duskProgress > 0.65 ? 0.14 : 0.18).toFixed(2)})`);
  grad.addColorStop(1, `rgba(${hazeRgb}, 0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, hazeTop, viewW, hazeBot - hazeTop);
}

/** Draws an isometric diamond centered at `(cx, cy)` with half-widths `hw`, `hh`. */
function traceDiamond(ctx, cx, cy, hw, hh) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx - hw, cy);
  ctx.closePath();
}

/** Draws an isometric extruded prism (stone quay block, building story, causeway stone). */
function drawIsoBox(ctx, cx, cy, hw, hh, heightPx, topColor, leftColor, rightColor, strokeColor = null) {
  // Left face
  ctx.fillStyle = leftColor;
  ctx.beginPath();
  ctx.moveTo(cx - hw, cy - heightPx);
  ctx.lineTo(cx, cy + hh - heightPx);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx - hw, cy);
  ctx.closePath();
  ctx.fill();

  // Right face
  ctx.fillStyle = rightColor;
  ctx.beginPath();
  ctx.moveTo(cx + hw, cy - heightPx);
  ctx.lineTo(cx, cy + hh - heightPx);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx + hw, cy);
  ctx.closePath();
  ctx.fill();

  // Top face
  ctx.fillStyle = topColor;
  traceDiamond(ctx, cx, cy - heightPx, hw, hh);
  ctx.fill();

  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }
}

/** Draws one isometric ground/canal/causeway tile with quay walls, stepped curbs, tide marks, and reflections. */
function drawGroundTile(ctx, tile, world, tideMeters, camera, viewW, viewH, duskProgress, time) {
  const flooded = isTileFlooded(tile, tideMeters);
  const waterDepth = getWaterDepth(tile, tideMeters);
  const displayElev = flooded ? tideMeters : tile.floorElev;

  const p = worldToScreen(tile.tx + 0.5, tile.ty + 0.5, displayElev, camera, viewW, viewH);
  const m = p.metrics;
  const hw = m.tileW * 0.508;
  const hh = m.tileH * 0.508;

  // Far horizon cutoff keeps the distant skyline & bay unobstructed at the top of frame
  if (p.x < -m.tileW * 2 || p.x > viewW + m.tileW * 2 || p.y < viewH * 0.365 || p.y > viewH + m.tileH * 5) {
    return null;
  }

  const nightTint = 1 - duskProgress * 0.24;

  if (flooded) {
    // Rich cerulean-teal flooded street vs deep harbor canal water
    const shallowFactor = Math.max(0, Math.min(1, 1 - (waterDepth - 0.45) / 2.2));
    const baseWater = shallowFactor > 0.32
      ? lerpHex('#1c7388', '#154e61', duskProgress)
      : lerpHex('#125468', '#0e3a4b', duskProgress);

    traceDiamond(ctx, p.x, p.y, hw, hh);
    ctx.fillStyle = baseWater;
    ctx.fill();

    // Unmistakable submerged cobblestone / causeway flagstones showing "water remembers every road"!
    if (tile.kind === TILE_KIND.STREET || tile.kind === TILE_KIND.CAUSEWAY || tile.kind === TILE_KIND.PLAZA) {
      ctx.save();
      ctx.globalAlpha = 0.24 + shallowFactor * 0.20;
      traceDiamond(ctx, p.x, p.y, hw * 0.85, hh * 0.85);
      ctx.strokeStyle = tile.kind === TILE_KIND.CAUSEWAY ? '#9ed8cc' : '#85c6cc';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - hw * 0.46, p.y - hh * 0.18);
      ctx.lineTo(p.x + hw * 0.46, p.y + hh * 0.18);
      ctx.moveTo(p.x - hw * 0.46, p.y + hh * 0.18);
      ctx.lineTo(p.x + hw * 0.46, p.y - hh * 0.18);
      ctx.stroke();
      ctx.restore();
    }

    // Neighbor checks for warm reflections and shoreline foam
    const northTile = getTile(world, tile.tx, tile.ty - 1);
    const westTile = getTile(world, tile.tx - 1, tile.ty);
    const eastTile = getTile(world, tile.tx + 1, tile.ty);
    const southTile = getTile(world, tile.tx, tile.ty + 1);
    const hasWarmNeighbor =
      tile.hasLantern || tile.hasStall ||
      (northTile && (northTile.kind === TILE_KIND.BUILDING || northTile.hasLantern || northTile.hasStall)) ||
      (westTile && (westTile.kind === TILE_KIND.BUILDING || westTile.hasLantern || westTile.hasStall)) ||
      (eastTile && (eastTile.kind === TILE_KIND.BUILDING || eastTile.hasLantern || eastTile.hasStall));

    if (hasWarmNeighbor) {
      const shimmer = Math.sin(time * 2.4 + tile.tx * 1.3 + tile.ty * 0.9) * 3.8;
      ctx.save();
      traceDiamond(ctx, p.x, p.y, hw * 0.94, hh * 0.94);
      ctx.clip();
      // Warm terracotta/plaster reflection wash
      ctx.fillStyle = `rgba(226, 138, 84, ${(0.20 + duskProgress * 0.12).toFixed(2)})`;
      ctx.fillRect(p.x - hw * 0.55 + shimmer * 0.5, p.y - hh * 0.5, hw * 0.56, hh * 0.92);
      // Shimmering golden lantern & window reflection ribbons
      ctx.fillStyle = `rgba(255, 222, 126, ${(0.30 + duskProgress * 0.30).toFixed(2)})`;
      for (let b = 0; b < 4; b++) {
        const wyOff = -hh * 0.36 + b * (hh * 0.24);
        const wxOff = Math.sin(time * 3.1 + b * 1.8 + tile.tx) * 4.2;
        ctx.fillRect(p.x - 11 + wxOff, p.y + wyOff, 22 - b * 2, 2.4 * m.zoom);
      }
      ctx.restore();
    }

    // Animated water surface shimmer & ripple highlights
    const wave = Math.sin(time * 2.2 + tile.tx * 0.85 + tile.ty * 1.15);
    ctx.strokeStyle = `rgba(196, 238, 240, ${(0.22 + 0.10 * wave).toFixed(3)})`;
    ctx.lineWidth = Math.max(1.1, 1.35 * m.zoom);
    ctx.beginPath();
    ctx.moveTo(p.x - hw * 0.38 + wave * 3, p.y - hh * 0.08);
    ctx.lineTo(p.x + hw * 0.20 + wave * 3, p.y - hh * 0.08);
    ctx.moveTo(p.x - hw * 0.14 - wave * 2.5, p.y + hh * 0.24);
    ctx.lineTo(p.x + hw * 0.36 - wave * 2.5, p.y + hh * 0.24);
    ctx.stroke();

    // Crisp shoreline lapping foam where flooded tile meets any dry raised quay
    if (northTile && !isTileFlooded(northTile, tideMeters)) {
      ctx.strokeStyle = 'rgba(242, 248, 238, 0.52)';
      ctx.lineWidth = 2.0 * m.zoom;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - hh);
      ctx.lineTo(p.x + hw, p.y);
      ctx.stroke();
    }
    if (westTile && !isTileFlooded(westTile, tideMeters)) {
      ctx.strokeStyle = 'rgba(242, 248, 238, 0.48)';
      ctx.lineWidth = 2.0 * m.zoom;
      ctx.beginPath();
      ctx.moveTo(p.x - hw, p.y);
      ctx.lineTo(p.x, p.y - hh);
      ctx.stroke();
    }
    if (eastTile && !isTileFlooded(eastTile, tideMeters)) {
      ctx.strokeStyle = 'rgba(235, 245, 236, 0.44)';
      ctx.lineWidth = 1.8 * m.zoom;
      ctx.beginPath();
      ctx.moveTo(p.x + hw, p.y);
      ctx.lineTo(p.x, p.y + hh);
      ctx.stroke();
    }
    if (southTile && !isTileFlooded(southTile, tideMeters)) {
      ctx.strokeStyle = 'rgba(225, 238, 232, 0.36)';
      ctx.lineWidth = 1.5 * m.zoom;
      ctx.beginPath();
      ctx.moveTo(p.x - hw, p.y);
      ctx.lineTo(p.x, p.y + hh);
      ctx.stroke();
    }
  } else {
    // Dry stone street, causeway, terrace, plaza, sluice, or building foundation
    const dropMeters = Math.max(0.55, tile.floorElev - Math.min(tideMeters, tile.floorElev - 0.55));
    const wallPx = Math.min(54 * m.zoom, dropMeters * m.elevPx + 11 * m.zoom);

    let topBase = '#e8d8b6';
    if (tile.kind === TILE_KIND.CAUSEWAY) topBase = '#dfd2b4';
    else if (tile.kind === TILE_KIND.PLAZA) topBase = '#f0e2c4';
    else if (tile.kind === TILE_KIND.SLUICE) topBase = '#dfd0b0';
    else if (tile.kind === TILE_KIND.DOCK) topBase = '#c99f6c';
    else if (tile.kind === TILE_KIND.STREET) topBase = '#e2d1ae';

    const topColor = shadeHex(topBase, nightTint);
    const leftWall = shadeHex('#a59276', nightTint);
    const rightWall = shadeHex('#83725b', nightTint);
    const borderColor = shadeHex('#bba889', nightTint);

    drawIsoBox(ctx, p.x, p.y + wallPx, hw, hh, wallPx, topColor, leftWall, rightWall, borderColor);

    // Mossy damp tide-mark band along lower stone embankment facing canals
    if (wallPx > 14 * m.zoom) {
      const mossH = Math.min(wallPx * 0.38, 11 * m.zoom);
      ctx.fillStyle = `rgba(38, 96, 86, ${(0.58 * nightTint).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(p.x - hw, p.y + wallPx - mossH);
      ctx.lineTo(p.x, p.y + hh + wallPx - mossH);
      ctx.lineTo(p.x, p.y + hh + wallPx);
      ctx.lineTo(p.x - hw, p.y + wallPx);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(p.x + hw, p.y + wallPx - mossH);
      ctx.lineTo(p.x, p.y + hh + wallPx - mossH);
      ctx.lineTo(p.x, p.y + hh + wallPx);
      ctx.lineTo(p.x + hw, p.y + wallPx);
      ctx.closePath();
      ctx.fill();
    }

    // Stepped stone quay stairs leading down into adjacent flooded water on the west edge!
    const westN = getTile(world, tile.tx - 1, tile.ty);
    if (westN && isTileFlooded(westN, tideMeters) && tile.kind !== TILE_KIND.BUILDING && tile.kind !== TILE_KIND.LANDMARK) {
      ctx.strokeStyle = `rgba(244, 232, 206, ${(0.55 * nightTint).toFixed(2)})`;
      ctx.lineWidth = 1.6 * m.zoom;
      for (let st = 1; st <= 3; st++) {
        const yOff = st * (wallPx * 0.25);
        ctx.beginPath();
        ctx.moveTo(p.x - hw * 0.88, p.y + yOff);
        ctx.lineTo(p.x - hw * 0.14, p.y + hh * 0.78 + yOff);
        ctx.stroke();
      }
    }

    // Paving details: cobble flagstones, wooden dock planks, or bright causeway stepping stones
    ctx.save();
    ctx.strokeStyle = `rgba(104, 86, 64, ${(0.30 * nightTint).toFixed(2)})`;
    ctx.lineWidth = 0.95 * m.zoom;
    if (tile.kind === TILE_KIND.DOCK) {
      for (let k = -2; k <= 2; k++) {
        ctx.beginPath();
        ctx.moveTo(p.x - hw * 0.4 + k * 6 * m.zoom, p.y - hh * 0.35 + k * 2.5 * m.zoom);
        ctx.lineTo(p.x + hw * 0.4 + k * 6 * m.zoom, p.y + hh * 0.35 + k * 2.5 * m.zoom);
        ctx.stroke();
      }
    } else if (tile.kind === TILE_KIND.CAUSEWAY) {
      traceDiamond(ctx, p.x, p.y, hw * 0.68, hh * 0.68);
      ctx.stroke();
      // Subtle wet glint on newly risen causeway stones
      ctx.strokeStyle = `rgba(255, 240, 200, ${(0.28 + duskProgress * 0.16).toFixed(2)})`;
      traceDiamond(ctx, p.x, p.y, hw * 0.46, hh * 0.46);
      ctx.stroke();
    } else if (tile.kind === TILE_KIND.TERRACE || tile.kind === TILE_KIND.PLAZA || tile.kind === TILE_KIND.STREET) {
      ctx.beginPath();
      ctx.moveTo(p.x - hw * 0.48, p.y);
      ctx.lineTo(p.x + hw * 0.48, p.y);
      ctx.moveTo(p.x, p.y - hh * 0.48);
      ctx.lineTo(p.x, p.y + hh * 0.48);
      ctx.stroke();
    }
    ctx.restore();
  }

  return p;
}

/** Draws a multi-story archipelago building with 6 distinct roof forms, varied facades, awnings, banners, and balconies. */
function drawIsometricBuilding(ctx, tile, screenPt, viewH, duskProgress) {
  const m = screenPt.metrics;
  const wRatio = tile.buildingWidth || 0.43;
  const hw = m.tileW * wRatio;
  const hh = m.tileH * wRatio;
  // Gently step down building height near the far horizon seam so distant skyline landmarks always breathe above!
  const horizonTaper = Math.max(0.46, Math.min(1.0, (screenPt.y - viewH * 0.35) / (viewH * 0.13)));
  const heightPx = tile.buildingHeight * 32 * m.zoom * horizonTaper;
  const nightShade = 1 - duskProgress * 0.28;

  const wallTop = shadeHex(tile.wallColor, nightShade);
  const wallLeft = shadeHex(tile.wallColor, nightShade * 0.90);
  const wallRight = shadeHex(tile.wallColor, nightShade * 0.74);
  const strokeCol = `rgba(48, 34, 24, ${(0.44 + duskProgress * 0.12).toFixed(2)})`;

  drawIsoBox(ctx, screenPt.x, screenPt.y, hw, hh, heightPx, wallTop, wallLeft, wallRight, strokeCol);

  // Subtle horizontal stone stringcourse molding between stories
  const stories = Math.max(1, Math.min(4, Math.floor(tile.buildingHeight)));
  if (stories >= 2) {
    const midY = screenPt.y - heightPx * 0.52;
    ctx.strokeStyle = shadeHex(tile.wallColor, nightShade * 0.65);
    ctx.lineWidth = 1.2 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw, midY);
    ctx.lineTo(screenPt.x, midY + hh);
    ctx.lineTo(screenPt.x + hw, midY);
    ctx.stroke();
  }

  // Warm lit windows with 4 distinct architectural patterns (shuttered, arched, balcony, porthole)
  const windowGlow = 0.78 + duskProgress * 0.22;
  const pattern = tile.windowPattern || 0;
  const winW = (pattern === 2 ? 7.2 : 5.4) * m.zoom;
  const winH = (pattern === 1 ? 10.0 : 8.2) * m.zoom;
  const shutterCol = shadeHex(tile.trimColor || '#3c7a6e', nightShade * 0.85);

  for (let s = 0; s < stories; s++) {
    const wyOff = heightPx - (s + 0.65) * (heightPx / (stories + 0.35));
    const perFace = (pattern === 2 && s === 0) ? 1 : 2;
    // Left facade windows
    for (let w = 0; w < perFace; w++) {
      const lit = ((tile.windowSeed + s * 5 + w * 3) % 4) !== 0;
      const fx = perFace === 1 ? screenPt.x - hw * 0.48 : screenPt.x - hw * (0.68 - w * 0.38);
      const fy = perFace === 1 ? screenPt.y + hh * 0.46 - wyOff : screenPt.y + hh * (0.28 + w * 0.34) - wyOff;
      if (pattern === 3 && s === 0) {
        // Circular nautical porthole window
        ctx.fillStyle = lit ? `rgba(255, 222, 134, ${windowGlow.toFixed(2)})` : 'rgba(38, 52, 60, 0.8)';
        ctx.beginPath();
        ctx.arc(fx, fy, 3.8 * m.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#6b4d2b';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      } else {
        // Shutters on pattern 0
        if (pattern === 0) {
          ctx.fillStyle = shutterCol;
          ctx.fillRect(fx - winW * 0.85, fy - winH * 0.5, winW * 0.32, winH);
          ctx.fillRect(fx + winW * 0.53, fy - winH * 0.5, winW * 0.32, winH);
        }
        ctx.fillStyle = lit ? `rgba(255, 220, 128, ${windowGlow.toFixed(2)})` : 'rgba(38, 50, 58, 0.78)';
        ctx.beginPath();
        if (pattern === 0 || pattern === 2) {
          ctx.arc(fx, fy - winH * 0.16, winW * 0.5, Math.PI, 0);
          ctx.lineTo(fx + winW * 0.5, fy + winH * 0.5);
          ctx.lineTo(fx - winW * 0.5, fy + winH * 0.5);
          ctx.closePath();
        } else {
          ctx.rect(fx - winW * 0.5, fy - winH * 0.5, winW, winH);
        }
        ctx.fill();
        if (lit) {
          ctx.fillStyle = 'rgba(255, 248, 212, 0.70)';
          ctx.fillRect(fx - winW * 0.25, fy - winH * 0.28, winW * 0.5, winH * 0.44);
        }
        ctx.strokeStyle = 'rgba(72, 48, 34, 0.75)';
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
      // Small iron Juliet balcony + flower box on upper story
      if (tile.hasBalcony && s === 0 && w === 0) {
        ctx.strokeStyle = '#2d2926';
        ctx.lineWidth = 1.2 * m.zoom;
        ctx.strokeRect(fx - winW * 0.8, fy + winH * 0.36, winW * 1.6, 3.8 * m.zoom);
        ctx.fillStyle = shadeHex('#c85234', nightShade);
        ctx.fillRect(fx - winW * 0.55, fy + winH * 0.26, winW * 1.1, 2.5 * m.zoom);
      }
    }
    // Right facade windows
    for (let w = 0; w < 2; w++) {
      const lit = ((tile.windowSeed + s * 7 + w * 5 + 1) % 3) !== 0;
      const fx = screenPt.x + hw * (0.30 + w * 0.38);
      const fy = screenPt.y + hh * (0.62 - w * 0.34) - wyOff;
      ctx.fillStyle = lit ? `rgba(255, 210, 114, ${windowGlow.toFixed(2)})` : 'rgba(34, 46, 54, 0.80)';
      ctx.fillRect(fx - winW * 0.46, fy - winH * 0.48, winW * 0.92, winH * 0.96);
      ctx.strokeStyle = 'rgba(65, 42, 28, 0.75)';
      ctx.lineWidth = 0.85;
      ctx.strokeRect(fx - winW * 0.46, fy - winH * 0.48, winW * 0.92, winH * 0.96);
    }
  }

  // Ground-level arched timber doorway or twin shopfront arcade
  ctx.fillStyle = shadeHex('#583924', nightShade);
  const doorX = screenPt.x - hw * 0.45;
  const doorY = screenPt.y + hh * 0.52;
  ctx.beginPath();
  ctx.arc(doorX, doorY - 8 * m.zoom, 4.8 * m.zoom, Math.PI, 0);
  ctx.lineTo(doorX + 4.8 * m.zoom, doorY + 2 * m.zoom);
  ctx.lineTo(doorX - 4.8 * m.zoom, doorY + 2 * m.zoom);
  ctx.closePath();
  ctx.fill();

  // SIX genuinely distinct roof silhouettes (eliminating the copy-paste look!)
  const roofBaseY = screenPt.y - heightPx;
  const roofL = shadeHex(tile.roofColor, nightShade * 0.98);
  const roofR = shadeHex(tile.roofColor, nightShade * 0.75);
  const style = tile.roofStyle || 'hipped';

  if (style === 'domed') {
    // Stepped limestone parapet + ribbed verdigris/ochre cupola dome + brass finial
    drawIsoBox(
      ctx,
      screenPt.x,
      roofBaseY,
      hw * 0.96,
      hh * 0.96,
      5 * m.zoom,
      shadeHex(tile.wallColor, nightShade * 0.95),
      shadeHex(tile.wallColor, nightShade * 0.84),
      shadeHex(tile.wallColor, nightShade * 0.70),
    );
    ctx.fillStyle = shadeHex(tile.trimColor || '#3f8578', nightShade * 0.98);
    ctx.beginPath();
    ctx.ellipse(screenPt.x, roofBaseY - 4 * m.zoom, hw * 0.68, hh * 0.90, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(242, 202, 122, 0.62)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.fillStyle = '#efc05e';
    ctx.fillRect(screenPt.x - 1.5 * m.zoom, roofBaseY - hh * 1.32, 3 * m.zoom, 11 * m.zoom);
  } else if (style === 'terrace') {
    // Flat sunlit Mediterranean parapet terrace with pergola beams & lush rooftop garden!
    drawIsoBox(
      ctx,
      screenPt.x,
      roofBaseY,
      hw * 1.02,
      hh * 1.02,
      6.5 * m.zoom,
      shadeHex('#d9c7a4', nightShade),
      shadeHex(tile.wallColor, nightShade * 0.82),
      shadeHex(tile.wallColor, nightShade * 0.66),
      strokeCol,
    );
    // Wooden pergola crossbeams
    ctx.strokeStyle = shadeHex('#6e482b', nightShade);
    ctx.lineWidth = 1.6 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw * 0.55, roofBaseY - 12 * m.zoom);
    ctx.lineTo(screenPt.x + hw * 0.45, roofBaseY - 12 * m.zoom);
    ctx.moveTo(screenPt.x - hw * 0.42, roofBaseY - 6 * m.zoom);
    ctx.lineTo(screenPt.x - hw * 0.42, roofBaseY - 15 * m.zoom);
    ctx.moveTo(screenPt.x + hw * 0.32, roofBaseY - 6 * m.zoom);
    ctx.lineTo(screenPt.x + hw * 0.32, roofBaseY - 15 * m.zoom);
    ctx.stroke();
    // Lush rooftop garden shrubs / terracotta planters
    if (tile.hasRoofGarden || tile.windowSeed % 2 === 0) {
      ctx.fillStyle = shadeHex('#4c8054', nightShade);
      ctx.beginPath();
      ctx.arc(screenPt.x - hw * 0.24, roofBaseY - 10 * m.zoom, 7.5 * m.zoom, 0, Math.PI * 2);
      ctx.arc(screenPt.x + hw * 0.16, roofBaseY - 11 * m.zoom, 6.2 * m.zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shadeHex('#72a25d', nightShade);
      ctx.beginPath();
      ctx.arc(screenPt.x - hw * 0.26, roofBaseY - 12 * m.zoom, 4.2 * m.zoom, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (style === 'gabled') {
    // True pitched ridge roof (ridge running NW-SE) with warm plaster gable triangle & chimney
    const ridgeH = (17 + (tile.windowSeed % 7)) * m.zoom;
    // Left roof slope
    ctx.fillStyle = roofL;
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw * 0.52, roofBaseY - hh * 0.52 - ridgeH);
    ctx.lineTo(screenPt.x + hw * 0.52, roofBaseY + hh * 0.52 - ridgeH);
    ctx.lineTo(screenPt.x, roofBaseY + hh * 1.06);
    ctx.lineTo(screenPt.x - hw * 1.06, roofBaseY);
    ctx.closePath();
    ctx.fill();
    // Right roof slope
    ctx.fillStyle = roofR;
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw * 0.52, roofBaseY - hh * 0.52 - ridgeH);
    ctx.lineTo(screenPt.x + hw * 0.52, roofBaseY + hh * 0.52 - ridgeH);
    ctx.lineTo(screenPt.x + hw * 1.06, roofBaseY);
    ctx.lineTo(screenPt.x, roofBaseY - hh * 1.06);
    ctx.closePath();
    ctx.fill();
    // Exposed plaster front gable triangle
    ctx.fillStyle = wallRight;
    ctx.beginPath();
    ctx.moveTo(screenPt.x + hw * 0.52, roofBaseY + hh * 0.52 - ridgeH);
    ctx.lineTo(screenPt.x + hw * 1.02, roofBaseY);
    ctx.lineTo(screenPt.x, roofBaseY + hh * 1.02);
    ctx.closePath();
    ctx.fill();
    // Ridge beam
    ctx.strokeStyle = shadeHex('#f0dfc0', nightShade * 0.85);
    ctx.lineWidth = 1.6 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw * 0.52, roofBaseY - hh * 0.52 - ridgeH);
    ctx.lineTo(screenPt.x + hw * 0.52, roofBaseY + hh * 0.52 - ridgeH);
    ctx.stroke();
    // Brick chimney
    drawIsoBox(
      ctx,
      screenPt.x - hw * 0.12,
      roofBaseY - ridgeH * 0.72,
      4.5 * m.zoom,
      2.5 * m.zoom,
      11 * m.zoom,
      shadeHex('#cf7b52', nightShade),
      shadeHex('#a65938', nightShade),
      shadeHex('#80432a', nightShade),
    );
  } else if (style === 'stepped') {
    // Harbor merchant stepped gable + projecting hoist beam!
    const peakH = 22 * m.zoom;
    // Sloped roof body behind stepped parapet
    ctx.fillStyle = roofL;
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw * 0.45, roofBaseY - hh * 0.45 - peakH * 0.8);
    ctx.lineTo(screenPt.x + hw * 0.45, roofBaseY + hh * 0.45 - peakH * 0.8);
    ctx.lineTo(screenPt.x, roofBaseY + hh * 1.04);
    ctx.lineTo(screenPt.x - hw * 1.04, roofBaseY);
    ctx.closePath();
    ctx.fill();
    // Three-tier stepped front parapet
    for (let tier = 0; tier < 3; tier++) {
      const frac = 1 - tier * 0.28;
      drawIsoBox(
        ctx,
        screenPt.x + hw * 0.46,
        roofBaseY + hh * 0.48 - tier * 6.5 * m.zoom,
        hw * 0.50 * frac,
        hh * 0.50 * frac,
        6.5 * m.zoom,
        wallTop,
        wallLeft,
        wallRight,
      );
    }
    // Timber merchant hoist beam & hook
    ctx.strokeStyle = '#5a3922';
    ctx.lineWidth = 2.0 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(screenPt.x + hw * 0.46, roofBaseY + hh * 0.48 - 19 * m.zoom);
    ctx.lineTo(screenPt.x + hw * 0.78, roofBaseY + hh * 0.62 - 21 * m.zoom);
    ctx.stroke();
  } else if (style === 'mansard') {
    // Double-pitched slate/teal mansard roof with flat crown & glowing dormer window
    const mH = 18 * m.zoom;
    ctx.fillStyle = roofL;
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw * 1.04, roofBaseY);
    ctx.lineTo(screenPt.x - hw * 0.64, roofBaseY - mH);
    ctx.lineTo(screenPt.x, roofBaseY + hh * 0.64 - mH);
    ctx.lineTo(screenPt.x, roofBaseY + hh * 1.04);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = roofR;
    ctx.beginPath();
    ctx.moveTo(screenPt.x + hw * 1.04, roofBaseY);
    ctx.lineTo(screenPt.x + hw * 0.64, roofBaseY - mH);
    ctx.lineTo(screenPt.x, roofBaseY + hh * 0.64 - mH);
    ctx.lineTo(screenPt.x, roofBaseY + hh * 1.04);
    ctx.closePath();
    ctx.fill();
    // Flat upper mansard deck
    ctx.fillStyle = shadeHex(tile.roofColor, nightShade * 0.65);
    traceDiamond(ctx, screenPt.x, roofBaseY - mH, hw * 0.64, hh * 0.64);
    ctx.fill();
    ctx.strokeStyle = '#d9ae58';
    ctx.lineWidth = 1.0;
    ctx.stroke();
    // Glowing attic dormer window
    ctx.fillStyle = '#ffe092';
    ctx.fillRect(screenPt.x - hw * 0.56, roofBaseY - mH * 0.62, 5.5 * m.zoom, 6.5 * m.zoom);
  } else {
    // Classic hipped terracotta roof with short ridge cap, eaves & occasional chimney
    const peakH = (15 + (tile.windowSeed % 8)) * m.zoom;
    ctx.fillStyle = roofL;
    ctx.beginPath();
    ctx.moveTo(screenPt.x, roofBaseY - hh - peakH);
    ctx.lineTo(screenPt.x - hw * 1.08, roofBaseY);
    ctx.lineTo(screenPt.x, roofBaseY + hh * 1.06);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = roofR;
    ctx.beginPath();
    ctx.moveTo(screenPt.x, roofBaseY - hh - peakH);
    ctx.lineTo(screenPt.x + hw * 1.08, roofBaseY);
    ctx.lineTo(screenPt.x, roofBaseY + hh * 1.06);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(58, 32, 22, 0.45)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(screenPt.x, roofBaseY - hh - peakH);
    ctx.lineTo(screenPt.x, roofBaseY + hh * 1.06);
    ctx.stroke();

    if (tile.windowSeed % 3 === 0) {
      drawIsoBox(
        ctx,
        screenPt.x + hw * 0.25,
        roofBaseY - peakH * 0.45,
        4.5 * m.zoom,
        2.5 * m.zoom,
        10 * m.zoom,
        shadeHex('#c67b56', nightShade),
        shadeHex('#9e593a', nightShade),
        shadeHex('#7c442c', nightShade),
      );
    }
  }

  // Hanging vertical guild cloth banner or shop sign projecting over street!
  if (tile.hasBanner && heightPx > 32 * m.zoom) {
    const bx = screenPt.x - hw * 0.94;
    const by = screenPt.y - heightPx * 0.52;
    ctx.strokeStyle = '#3b281a';
    ctx.lineWidth = 1.5 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(bx + 4 * m.zoom, by);
    ctx.lineTo(bx - 7 * m.zoom, by);
    ctx.stroke();
    ctx.fillStyle = shadeHex(tile.bannerColor || '#c84b31', nightShade);
    ctx.beginPath();
    ctx.moveTo(bx - 6 * m.zoom, by + 1 * m.zoom);
    ctx.lineTo(bx - 0.5 * m.zoom, by + 1 * m.zoom);
    ctx.lineTo(bx - 0.5 * m.zoom, by + 15 * m.zoom);
    ctx.lineTo(bx - 3.2 * m.zoom, by + 12 * m.zoom);
    ctx.lineTo(bx - 6 * m.zoom, by + 15 * m.zoom);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f5d27a';
    ctx.beginPath();
    ctx.arc(bx - 3.2 * m.zoom, by + 6.5 * m.zoom, 1.5 * m.zoom, 0, Math.PI * 2);
    ctx.fill();
  }

  // Striped cloth street awning overhanging the facade
  if (tile.hasAwning && tile.awningColors) {
    const [colA, colB] = tile.awningColors;
    const side = tile.awningSide === 1 ? 1 : -1;
    const ax = screenPt.x + side * hw * 0.52;
    const ay = screenPt.y + hh * 0.56 - 14 * m.zoom;
    const aw = hw * 0.50;
    const ah = 9.5 * m.zoom;
    const stripes = 5;
    for (let i = 0; i < stripes; i++) {
      const t0 = i / stripes;
      const t1 = (i + 1) / stripes;
      ctx.fillStyle = shadeHex(i % 2 === 0 ? colA : colB, nightShade);
      ctx.beginPath();
      ctx.moveTo(ax - aw * 0.5 + aw * t0, ay - ah * 0.4);
      ctx.lineTo(ax - aw * 0.5 + aw * t1, ay - ah * 0.4);
      ctx.lineTo(ax - aw * 0.5 + aw * t1 + side * 4 * m.zoom, ay + ah * 0.6);
      ctx.lineTo(ax - aw * 0.5 + aw * t0 + side * 4 * m.zoom, ay + ah * 0.6);
      ctx.closePath();
      ctx.fill();
    }
  }
}

/** Draws bespoke monumental isometric geometry for the 48 archipelago landmarks. */
function drawLandmarkMonument(ctx, landmark, screenPt, duskProgress, time) {
  const m = screenPt.metrics;
  const hw = m.tileW * 0.48;
  const hh = m.tileH * 0.48;
  const nightShade = 1 - duskProgress * 0.34;
  const totalH = landmark.height * 34 * m.zoom;

  if (landmark.kind === 'lighthouse') {
    // Octagonal stone base + bold striped tapering lighthouse tower + glowing lantern room + sweeping beams
    drawIsoBox(
      ctx,
      screenPt.x,
      screenPt.y,
      hw * 1.06,
      hh * 1.06,
      26 * m.zoom,
      shadeHex('#efe2c6', nightShade),
      shadeHex('#c4b090', nightShade),
      shadeHex('#9a886e', nightShade),
    );
    const towerBaseY = screenPt.y - 26 * m.zoom;
    const towerH = totalH * 0.94;
    const rBot = 22 * m.zoom;
    const rTop = 12 * m.zoom;

    // Tapered lighthouse shaft with crisp cream & terracotta bands
    for (let band = 0; band < 6; band++) {
      const y0 = towerBaseY - (band / 6) * towerH;
      const y1 = towerBaseY - ((band + 1) / 6) * towerH;
      const w0 = rBot + (rTop - rBot) * (band / 6);
      const w1 = rBot + (rTop - rBot) * ((band + 1) / 6);
      ctx.fillStyle = shadeHex(band % 2 === 0 ? '#f7ead0' : '#c84b2e', nightShade);
      ctx.beginPath();
      ctx.moveTo(screenPt.x - w0, y0);
      ctx.lineTo(screenPt.x + w0, y0);
      ctx.lineTo(screenPt.x + w1, y1);
      ctx.lineTo(screenPt.x - w1, y1);
      ctx.closePath();
      ctx.fill();
    }
    // Tower outline & small slit windows
    ctx.strokeStyle = 'rgba(42, 28, 18, 0.45)';
    ctx.lineWidth = 1.2 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(screenPt.x - rBot, towerBaseY);
    ctx.lineTo(screenPt.x - rTop, towerBaseY - towerH);
    ctx.moveTo(screenPt.x + rBot, towerBaseY);
    ctx.lineTo(screenPt.x + rTop, towerBaseY - towerH);
    ctx.stroke();
    ctx.fillStyle = '#ffe594';
    ctx.fillRect(screenPt.x - 2.5 * m.zoom, towerBaseY - towerH * 0.36, 5 * m.zoom, 9 * m.zoom);
    ctx.fillRect(screenPt.x - 2.2 * m.zoom, towerBaseY - towerH * 0.68, 4.4 * m.zoom, 8 * m.zoom);

    // Gallery rail & bright lantern glass house
    const lanternY = towerBaseY - towerH;
    ctx.fillStyle = '#2d2722';
    ctx.fillRect(screenPt.x - rTop * 1.45, lanternY - 4 * m.zoom, rTop * 2.9, 5 * m.zoom);

    // Dramatic sweeping golden lighthouse searchlight beams (extra luminous at night!)
    const beamAngle = Math.sin(time * 0.65) * 0.25 - 0.14;
    const beamLen = 440 * m.zoom;
    const beamAlpha = 0.30 + duskProgress * 0.42;
    ctx.save();
    ctx.translate(screenPt.x, lanternY - 14 * m.zoom);
    ctx.rotate(beamAngle);
    const bGrad = ctx.createLinearGradient(0, 0, beamLen, 0);
    bGrad.addColorStop(0, `rgba(255, 236, 154, ${beamAlpha.toFixed(3)})`);
    bGrad.addColorStop(0.55, `rgba(255, 224, 134, ${(beamAlpha * 0.42).toFixed(3)})`);
    bGrad.addColorStop(1, 'rgba(255, 224, 134, 0)');
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(beamLen, -74 * m.zoom);
    ctx.lineTo(beamLen, 50 * m.zoom);
    ctx.closePath();
    ctx.fill();

    const bGrad2 = ctx.createLinearGradient(0, 0, -beamLen * 0.80, 0);
    bGrad2.addColorStop(0, `rgba(255, 232, 148, ${(beamAlpha * 0.78).toFixed(3)})`);
    bGrad2.addColorStop(1, 'rgba(255, 232, 148, 0)');
    ctx.fillStyle = bGrad2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-beamLen * 0.80, -52 * m.zoom);
    ctx.lineTo(-beamLen * 0.80, 36 * m.zoom);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Glowing lantern chamber + copper roof cone
    ctx.fillStyle = '#fff5be';
    ctx.fillRect(screenPt.x - rTop * 0.95, lanternY - 23 * m.zoom, rTop * 1.9, 20 * m.zoom);
    ctx.fillStyle = shadeHex('#3a7d72', nightShade);
    ctx.beginPath();
    ctx.moveTo(screenPt.x - rTop * 1.3, lanternY - 23 * m.zoom);
    ctx.lineTo(screenPt.x, lanternY - 44 * m.zoom);
    ctx.lineTo(screenPt.x + rTop * 1.3, lanternY - 23 * m.zoom);
    ctx.closePath();
    ctx.fill();

    // Radiant golden halo around lighthouse top
    const halo = ctx.createRadialGradient(screenPt.x, lanternY - 14 * m.zoom, 4, screenPt.x, lanternY - 14 * m.zoom, 84 * m.zoom);
    halo.addColorStop(0, 'rgba(255, 242, 168, 0.92)');
    halo.addColorStop(0.4, 'rgba(255, 206, 108, 0.38)');
    halo.addColorStop(1, 'rgba(255, 206, 108, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(screenPt.x, lanternY - 14 * m.zoom, 84 * m.zoom, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (landmark.kind === 'crane') {
    // Timber & brass Harbor Gantry Crane with lattice A-frame, jib boom, counterweight & hanging cargo lantern!
    drawIsoBox(
      ctx,
      screenPt.x,
      screenPt.y,
      hw * 0.88,
      hh * 0.88,
      18 * m.zoom,
      shadeHex('#c6b496', nightShade),
      shadeHex('#9a896e', nightShade),
      shadeHex('#7b6d57', nightShade),
    );
    const baseY = screenPt.y - 18 * m.zoom;
    const mastH = totalH * 0.72;
    ctx.save();
    ctx.strokeStyle = shadeHex('#6e4427', nightShade);
    ctx.lineWidth = 4.2 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(screenPt.x - 16 * m.zoom, baseY);
    ctx.lineTo(screenPt.x - 5 * m.zoom, baseY - mastH);
    ctx.lineTo(screenPt.x + 5 * m.zoom, baseY - mastH);
    ctx.lineTo(screenPt.x + 16 * m.zoom, baseY);
    ctx.stroke();
    // Cross-bracing
    ctx.lineWidth = 2.0 * m.zoom;
    ctx.strokeStyle = '#c89642';
    for (let k = 1; k <= 3; k++) {
      const yy = baseY - (mastH * k) / 4;
      const ww = (16 - k * 2.8) * m.zoom;
      ctx.beginPath();
      ctx.moveTo(screenPt.x - ww, yy);
      ctx.lineTo(screenPt.x + ww, yy);
      ctx.stroke();
    }
    // Long angled crane jib boom
    ctx.strokeStyle = shadeHex('#8b5630', nightShade);
    ctx.lineWidth = 4.6 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(screenPt.x - 24 * m.zoom, baseY - mastH + 10 * m.zoom);
    ctx.lineTo(screenPt.x + 52 * m.zoom, baseY - mastH - 36 * m.zoom);
    ctx.stroke();
    // Guy cable & counterweight box
    ctx.strokeStyle = '#dfc076';
    ctx.lineWidth = 1.6 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(screenPt.x, baseY - mastH);
    ctx.lineTo(screenPt.x + 52 * m.zoom, baseY - mastH - 36 * m.zoom);
    ctx.moveTo(screenPt.x + 48 * m.zoom, baseY - mastH - 34 * m.zoom);
    ctx.lineTo(screenPt.x + 48 * m.zoom, baseY - mastH + 14 * m.zoom);
    ctx.stroke();
    ctx.fillStyle = shadeHex('#4f4a45', nightShade);
    ctx.fillRect(screenPt.x - 32 * m.zoom, baseY - mastH + 4 * m.zoom, 14 * m.zoom, 12 * m.zoom);
    // Hanging cargo lantern
    ctx.fillStyle = '#ffe088';
    ctx.beginPath();
    ctx.arc(screenPt.x + 48 * m.zoom, baseY - mastH + 18 * m.zoom, 5.2 * m.zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (landmark.kind === 'observatory') {
    // Grand Observatory: circular limestone drum + ribbed copper dome + open telescope slit + protruding brass telescope!
    drawIsoBox(
      ctx,
      screenPt.x,
      screenPt.y,
      hw * 1.04,
      hh * 1.04,
      totalH * 0.48,
      shadeHex(landmark.color, nightShade),
      shadeHex(landmark.color, nightShade * 0.88),
      shadeHex(landmark.color, nightShade * 0.72),
      'rgba(46, 32, 22, 0.42)',
    );
    const topY = screenPt.y - totalH * 0.48;
    // Arched windows around rotunda
    ctx.fillStyle = '#ffe292';
    for (let i = -1; i <= 1; i++) {
      ctx.fillRect(screenPt.x + i * 12 * m.zoom - 2.5 * m.zoom, topY + 14 * m.zoom, 5 * m.zoom, 10 * m.zoom);
    }
    // Ribbed verdigris hemisphere dome
    ctx.fillStyle = shadeHex('#3b857a', nightShade);
    ctx.beginPath();
    ctx.ellipse(screenPt.x, topY, hw * 0.92, hh * 1.55, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#e8bd62';
    ctx.lineWidth = 1.5 * m.zoom;
    ctx.stroke();
    // Open dark telescope slit + gleaming brass telescope barrel
    ctx.fillStyle = '#182f38';
    ctx.fillRect(screenPt.x - 4 * m.zoom, topY - hh * 1.52, 8 * m.zoom, hh * 1.4);
    ctx.strokeStyle = '#efc464';
    ctx.lineWidth = 4.2 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(screenPt.x, topY - hh * 0.85);
    ctx.lineTo(screenPt.x + 24 * m.zoom, topY - hh * 2.05);
    ctx.stroke();
    // Blue observatory star beacon
    ctx.fillStyle = '#7ad8f0';
    ctx.beginPath();
    ctx.arc(screenPt.x, topY - hh * 1.66, 6 * m.zoom, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (landmark.kind === 'clocktower' || landmark.kind === 'bell_spire') {
    drawIsoBox(
      ctx,
      screenPt.x,
      screenPt.y,
      hw * 0.82,
      hh * 0.82,
      totalH * 0.78,
      shadeHex(landmark.color, nightShade),
      shadeHex(landmark.color, nightShade * 0.88),
      shadeHex(landmark.color, nightShade * 0.72),
      'rgba(46, 32, 22, 0.45)',
    );
    const topY = screenPt.y - totalH * 0.78;
    // Glowing golden clock dial on left facade + twin dial on right facade
    ctx.fillStyle = '#ffeb9e';
    ctx.beginPath();
    ctx.arc(screenPt.x - hw * 0.36, topY + 24 * m.zoom, 11 * m.zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b291c';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw * 0.36, topY + 24 * m.zoom);
    ctx.lineTo(screenPt.x - hw * 0.36, topY + 16 * m.zoom);
    ctx.moveTo(screenPt.x - hw * 0.36, topY + 24 * m.zoom);
    ctx.lineTo(screenPt.x - hw * 0.36 + 6 * m.zoom, topY + 26 * m.zoom);
    ctx.stroke();
    // Open belfry lantern & copper spire
    ctx.fillStyle = '#ffd57a';
    ctx.fillRect(screenPt.x - 5 * m.zoom, topY - 12 * m.zoom, 10 * m.zoom, 12 * m.zoom);
    ctx.fillStyle = shadeHex('#3e7e73', nightShade);
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw * 0.90, topY - 8 * m.zoom);
    ctx.lineTo(screenPt.x, topY - 56 * m.zoom);
    ctx.lineTo(screenPt.x + hw * 0.90, topY - 8 * m.zoom);
    ctx.closePath();
    ctx.fill();
    return;
  }

  // Market Dome / Conservatory / Tidewheel Lockhouse
  drawIsoBox(
    ctx,
    screenPt.x,
    screenPt.y,
    hw * 1.04,
    hh * 1.04,
    totalH * 0.56,
    shadeHex(landmark.color, nightShade),
    shadeHex(landmark.color, nightShade * 0.88),
    shadeHex(landmark.color, nightShade * 0.72),
    'rgba(46, 32, 22, 0.42)',
  );
  const topY = screenPt.y - totalH * 0.56;
  ctx.fillStyle = shadeHex(landmark.accent, nightShade);
  ctx.beginPath();
  ctx.ellipse(screenPt.x, topY, hw * 0.88, hh * 1.35, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#e5b85c';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Beacon cupola lantern
  ctx.fillStyle = landmark.beaconColor;
  ctx.beginPath();
  ctx.arc(screenPt.x, topY - hh * 1.42, 6 * m.zoom, 0, Math.PI * 2);
  ctx.fill();
}

/** Draws an interactive Brass Sluice Gate with twin stone lock towers, dual spoked brass wheels, foam, and tide gauge. */
function drawSluiceGate(ctx, sluice, screenPt, tideSystem, duskProgress, isNearby) {
  const m = screenPt.metrics;
  const nightShade = 1 - duskProgress * 0.24;

  // Twin carved stone lock towers
  drawIsoBox(
    ctx,
    screenPt.x - 19 * m.zoom,
    screenPt.y + 5 * m.zoom,
    11 * m.zoom,
    6.5 * m.zoom,
    38 * m.zoom,
    shadeHex('#e4d4b4', nightShade),
    shadeHex('#b09d80', nightShade),
    shadeHex('#8d7c63', nightShade),
  );
  drawIsoBox(
    ctx,
    screenPt.x + 19 * m.zoom,
    screenPt.y - 5 * m.zoom,
    11 * m.zoom,
    6.5 * m.zoom,
    38 * m.zoom,
    shadeHex('#e4d4b4', nightShade),
    shadeHex('#b09d80', nightShade),
    shadeHex('#8d7c63', nightShade),
  );

  // Overhead brass gantry beam connecting the twin lock pillars
  ctx.strokeStyle = '#dfa948';
  ctx.lineWidth = 4.2 * m.zoom;
  ctx.beginPath();
  ctx.moveTo(screenPt.x - 19 * m.zoom, screenPt.y - 31 * m.zoom);
  ctx.lineTo(screenPt.x + 19 * m.zoom, screenPt.y - 41 * m.zoom);
  ctx.stroke();

  // Dual rotating spoked brass tide wheels (big primary wheel + upper gear wheel)
  const paintWheel = (wx, wy, wr, angle) => {
    ctx.save();
    ctx.translate(wx, wy);
    ctx.strokeStyle = '#e5b24d';
    ctx.lineWidth = 3.4 * m.zoom;
    ctx.beginPath();
    ctx.arc(0, 0, wr, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#8b5c26';
    ctx.lineWidth = 2.0 * m.zoom;
    for (let s = 0; s < 8; s++) {
      const a = angle + (s * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * wr, Math.sin(a) * wr);
      ctx.stroke();
    }
    ctx.fillStyle = '#fae08c';
    ctx.beginPath();
    ctx.arc(0, 0, wr * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  paintWheel(screenPt.x - 4 * m.zoom, screenPt.y - 17 * m.zoom, 17 * m.zoom, sluice.wheelAngle);
  paintWheel(screenPt.x + 12 * m.zoom, screenPt.y - 29 * m.zoom, 10 * m.zoom, -sluice.wheelAngle * 1.4);

  // Churning white spillway foam beneath wheel
  ctx.fillStyle = 'rgba(232, 246, 242, 0.55)';
  ctx.beginPath();
  ctx.ellipse(screenPt.x - 4 * m.zoom, screenPt.y + 4 * m.zoom, 16 * m.zoom, 5.5 * m.zoom, 0, 0, Math.PI * 2);
  ctx.fill();

  // Interactive brass ring if courier is near
  if (isNearby) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 216, 118, 0.88)';
    ctx.lineWidth = 2.4 * m.zoom;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.ellipse(screenPt.x, screenPt.y + 5 * m.zoom, 34 * m.zoom, 17 * m.zoom, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Painted tide gauge post reading current height
  const gx = screenPt.x + 26 * m.zoom;
  const gy = screenPt.y - 4 * m.zoom;
  ctx.fillStyle = '#253842';
  ctx.fillRect(gx - 3 * m.zoom, gy - 32 * m.zoom, 6 * m.zoom, 32 * m.zoom);
  ctx.fillStyle = '#f8ecd4';
  for (let tick = 0; tick < 5; tick++) {
    ctx.fillRect(gx - 3 * m.zoom, gy - 6 * m.zoom - tick * 5.5 * m.zoom, 6 * m.zoom, 1.8 * m.zoom);
  }
  const pct = tideSystem.stateIndex / 11;
  ctx.fillStyle = '#ffbe55';
  ctx.fillRect(gx - 5 * m.zoom, gy - 5 * m.zoom - pct * 24 * m.zoom, 10 * m.zoom, 3.5 * m.zoom);
}

/** Draws a stone arched bridge spanning a canal (walkable on deck, boatable under the arch!). */
function drawStoneBridge(ctx, tile, screenPt, tideMeters, duskProgress) {
  const m = screenPt.metrics;
  const hw = m.tileW * 0.52;
  const hh = m.tileH * 0.52;
  const nightShade = 1 - duskProgress * 0.34;
  const archLift = Math.max(4, (tile.deckElev - Math.max(tideMeters, tile.floorElev)) * m.elevPx * 0.55);

  const deckY = screenPt.y - archLift;
  ctx.save();
  // Bridge stone arch shadow underneath
  ctx.fillStyle = 'rgba(12, 34, 42, 0.42)';
  ctx.beginPath();
  ctx.ellipse(screenPt.x, screenPt.y + 4 * m.zoom, hw * 0.55, hh * 0.45, 0, 0, Math.PI * 2);
  ctx.fill();

  // Masonry side arch body
  ctx.fillStyle = shadeHex('#b8a88d', nightShade);
  ctx.beginPath();
  ctx.moveTo(screenPt.x - hw, screenPt.y);
  ctx.quadraticCurveTo(screenPt.x, deckY - hh * 0.55, screenPt.x + hw, screenPt.y);
  ctx.lineTo(screenPt.x + hw, screenPt.y + 10 * m.zoom);
  ctx.quadraticCurveTo(screenPt.x, deckY + 6 * m.zoom, screenPt.x - hw, screenPt.y + 10 * m.zoom);
  ctx.closePath();
  ctx.fill();

  // Bridge stone deck
  ctx.fillStyle = shadeHex('#e2d3b7', nightShade);
  traceDiamond(ctx, screenPt.x, deckY, hw * 0.92, hh * 0.72);
  ctx.fill();
  ctx.strokeStyle = shadeHex('#8f7e64', nightShade);
  ctx.lineWidth = 1.2 * m.zoom;
  ctx.stroke();

  // Twin low stone parapets + brass bridge lanterns
  ctx.fillStyle = shadeHex('#c7b89c', nightShade);
  ctx.fillRect(screenPt.x - hw * 0.55, deckY - hh * 0.35 - 7 * m.zoom, hw * 1.1, 4.5 * m.zoom);
  ctx.fillStyle = '#ffd57b';
  ctx.beginPath();
  ctx.arc(screenPt.x - hw * 0.46, deckY - hh * 0.35 - 11 * m.zoom, 3.2 * m.zoom, 0, Math.PI * 2);
  ctx.arc(screenPt.x + hw * 0.46, deckY - hh * 0.35 - 11 * m.zoom, 3.2 * m.zoom, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Draws a striped market stall — dry on quay OR half-submerged at water level when its street floods! */
function drawMarketStall(ctx, tile, screenPt, flooded, duskProgress, time, lanternGlows) {
  const m = screenPt.metrics;
  const nightShade = 1 - duskProgress * 0.26;
  const [colA, colB] = tile.stallColor || ['#c64e32', '#f7ebd2'];
  const bob = flooded ? Math.sin(time * 2.2 + tile.tx * 1.4 + tile.ty) * 1.8 * m.zoom : 0;
  const sx = screenPt.x;
  const sy = screenPt.y - 2 * m.zoom + bob;

  if (flooded) {
    // Flooded market stall: striped awning sitting right near water level + ripple rings + floating crates!
    ctx.save();
    ctx.strokeStyle = 'rgba(218, 244, 244, 0.55)';
    ctx.lineWidth = 1.6 * m.zoom;
    ctx.beginPath();
    ctx.ellipse(sx, screenPt.y + 4 * m.zoom, 24 * m.zoom, 10 * m.zoom, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Short submerged wooden posts disappearing into water ripples
    ctx.strokeStyle = '#4a2e1b';
    ctx.lineWidth = 2.0 * m.zoom;
    const canopyY = sy - 11 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(sx - 14 * m.zoom, screenPt.y + 3 * m.zoom);
    ctx.lineTo(sx - 14 * m.zoom, canopyY);
    ctx.moveTo(sx + 14 * m.zoom, screenPt.y + 3 * m.zoom);
    ctx.lineTo(sx + 14 * m.zoom, canopyY);
    ctx.stroke();

    // Striped canopy roof right at water level (visually unmistakable flood!)
    const stripes = 6;
    const cw = 36 * m.zoom;
    const ch = 13 * m.zoom;
    for (let i = 0; i < stripes; i++) {
      const x0 = sx - cw * 0.5 + (i / stripes) * cw;
      const x1 = sx - cw * 0.5 + ((i + 1) / stripes) * cw;
      ctx.fillStyle = shadeHex(i % 2 === 0 ? colA : colB, nightShade);
      ctx.beginPath();
      ctx.moveTo(x0, canopyY - 4 * m.zoom);
      ctx.lineTo(x1, canopyY - 4 * m.zoom);
      ctx.lineTo(x1, canopyY + ch * 0.58);
      ctx.lineTo(x0, canopyY + ch * 0.58);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(42, 26, 16, 0.55)';
    ctx.lineWidth = 1.0;
    ctx.strokeRect(sx - cw * 0.5, canopyY - 4 * m.zoom, cw, ch * 0.88);

    // Floating wooden crate drifting beside the flooded stall
    ctx.fillStyle = shadeHex('#b57c47', nightShade);
    ctx.fillRect(sx + 13 * m.zoom, screenPt.y + 1 * m.zoom + bob, 9 * m.zoom, 6.5 * m.zoom);
    ctx.strokeStyle = '#5a381d';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + 13 * m.zoom, screenPt.y + 1 * m.zoom + bob, 9 * m.zoom, 6.5 * m.zoom);

    // Glowing stall lantern + shimmering reflection in water
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    ctx.arc(sx, canopyY + 6 * m.zoom, 3.0 * m.zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 224, 130, 0.45)';
    ctx.fillRect(sx - 5 * m.zoom, screenPt.y + 6 * m.zoom, 10 * m.zoom, 2.2 * m.zoom);
    ctx.fillRect(sx - 3 * m.zoom, screenPt.y + 10 * m.zoom, 6 * m.zoom, 1.8 * m.zoom);
    ctx.restore();

    if (lanternGlows) {
      lanternGlows.push({
        x: sx,
        y: canopyY + 6 * m.zoom,
        radius: (24 + duskProgress * 22) * m.zoom,
        color: '#ffd878',
        alpha: 0.24 + duskProgress * 0.25,
      });
    }
    return;
  }

  // Dry raised-quay wooden market stall with colorful spices/fruit baskets
  drawIsoBox(
    ctx,
    sx,
    sy + 3 * m.zoom,
    17 * m.zoom,
    8.5 * m.zoom,
    10 * m.zoom,
    shadeHex('#a87245', nightShade),
    shadeHex('#855733', nightShade),
    shadeHex('#694326', nightShade),
  );
  ctx.fillStyle = shadeHex('#ea903c', nightShade);
  ctx.fillRect(sx - 9 * m.zoom, sy - 10 * m.zoom, 6.5 * m.zoom, 4.5 * m.zoom);
  ctx.fillStyle = shadeHex('#428b77', nightShade);
  ctx.fillRect(sx + 1 * m.zoom, sy - 9 * m.zoom, 6.5 * m.zoom, 4.5 * m.zoom);

  ctx.strokeStyle = '#5a3a24';
  ctx.lineWidth = 1.7 * m.zoom;
  const postTop = sy - 24 * m.zoom;
  ctx.beginPath();
  ctx.moveTo(sx - 14 * m.zoom, sy - 4 * m.zoom);
  ctx.lineTo(sx - 14 * m.zoom, postTop);
  ctx.moveTo(sx + 14 * m.zoom, sy - 4 * m.zoom);
  ctx.lineTo(sx + 14 * m.zoom, postTop);
  ctx.stroke();

  const stripes = 5;
  const cw = 34 * m.zoom;
  const ch = 12.5 * m.zoom;
  for (let i = 0; i < stripes; i++) {
    const x0 = sx - cw * 0.5 + (i / stripes) * cw;
    const x1 = sx - cw * 0.5 + ((i + 1) / stripes) * cw;
    ctx.fillStyle = shadeHex(i % 2 === 0 ? colA : colB, nightShade);
    ctx.beginPath();
    ctx.moveTo(x0, postTop - 4 * m.zoom);
    ctx.lineTo(x1, postTop - 4 * m.zoom);
    ctx.lineTo(x1, postTop + ch * 0.58);
    ctx.lineTo(x0, postTop + ch * 0.58);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#ffe088';
  ctx.beginPath();
  ctx.arc(sx, postTop + 6 * m.zoom, 3.0 * m.zoom, 0, Math.PI * 2);
  ctx.fill();
}

/** Draws floating crates, bobbing barrels, or tilted submerged street signposts when a street floods! */
function drawFloodProp(ctx, tile, screenPt, flooded, duskProgress, time) {
  const m = screenPt.metrics;
  const nightShade = 1 - duskProgress * 0.25;
  const x = screenPt.x;
  const y = screenPt.y;
  const bob = flooded ? Math.sin(time * 2.5 + tile.tx * 1.7 + tile.ty * 0.8) * 2.0 * m.zoom : 0;

  ctx.save();
  if (tile.floodProp === 'signpost') {
    // Street signpost poking out of the flooded street with ripple ring around the submerged pole!
    if (flooded) {
      ctx.strokeStyle = 'rgba(220, 246, 246, 0.62)';
      ctx.lineWidth = 1.5 * m.zoom;
      ctx.beginPath();
      ctx.ellipse(x, y + 2 * m.zoom, 13 * m.zoom, 5.5 * m.zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    const postH = flooded ? 22 * m.zoom : 30 * m.zoom;
    ctx.strokeStyle = shadeHex('#4f3521', nightShade);
    ctx.lineWidth = 2.8 * m.zoom;
    ctx.beginPath();
    ctx.moveTo(x, y + 2 * m.zoom);
    ctx.lineTo(x + (flooded ? 3 * m.zoom : 0), y - postH);
    ctx.stroke();
    // Wooden street direction arrow boards
    const topX = x + (flooded ? 3 * m.zoom : 0);
    const topY = y - postH;
    ctx.fillStyle = shadeHex('#ebd8b0', nightShade);
    ctx.strokeStyle = '#5c3c22';
    ctx.lineWidth = 1.1;
    // Right-pointing arrow plank
    ctx.beginPath();
    ctx.moveTo(topX - 4 * m.zoom, topY + 2 * m.zoom);
    ctx.lineTo(topX + 14 * m.zoom, topY + 2 * m.zoom);
    ctx.lineTo(topX + 18 * m.zoom, topY + 5.5 * m.zoom);
    ctx.lineTo(topX + 14 * m.zoom, topY + 9 * m.zoom);
    ctx.lineTo(topX - 4 * m.zoom, topY + 9 * m.zoom);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Left-pointing lower plank
    ctx.fillStyle = shadeHex('#d48e48', nightShade);
    ctx.beginPath();
    ctx.moveTo(topX + 5 * m.zoom, topY + 10 * m.zoom);
    ctx.lineTo(topX - 12 * m.zoom, topY + 10 * m.zoom);
    ctx.lineTo(topX - 16 * m.zoom, topY + 13 * m.zoom);
    ctx.lineTo(topX - 12 * m.zoom, topY + 16 * m.zoom);
    ctx.lineTo(topX + 5 * m.zoom, topY + 16 * m.zoom);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (tile.floodProp === 'barrels') {
    if (flooded) {
      ctx.strokeStyle = 'rgba(218, 244, 244, 0.56)';
      ctx.lineWidth = 1.4 * m.zoom;
      ctx.beginPath();
      ctx.ellipse(x, y + 3 * m.zoom, 17 * m.zoom, 7 * m.zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    const drawBarrel = (bx, by, tilt) => {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(tilt);
      ctx.fillStyle = shadeHex('#9c5f36', nightShade);
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.2 * m.zoom, 7.5 * m.zoom, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3b2416';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.strokeStyle = '#cfa04c';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-5.5 * m.zoom, -2.5 * m.zoom);
      ctx.lineTo(5.5 * m.zoom, -2.5 * m.zoom);
      ctx.moveTo(-5.5 * m.zoom, 2.5 * m.zoom);
      ctx.lineTo(5.5 * m.zoom, 2.5 * m.zoom);
      ctx.stroke();
      ctx.restore();
    };
    drawBarrel(x - 6 * m.zoom, y - 2 * m.zoom + bob, flooded ? 0.35 : 0);
    drawBarrel(x + 7 * m.zoom, y + 1 * m.zoom - bob * 0.7, flooded ? -0.45 : 0);
  } else if (tile.floodProp === 'crates') {
    if (flooded) {
      ctx.strokeStyle = 'rgba(218, 244, 244, 0.55)';
      ctx.lineWidth = 1.4 * m.zoom;
      ctx.beginPath();
      ctx.ellipse(x, y + 3 * m.zoom, 18 * m.zoom, 7.5 * m.zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawIsoBox(
      ctx,
      x - 5 * m.zoom,
      y + 1 * m.zoom + bob,
      8 * m.zoom,
      4.5 * m.zoom,
      flooded ? 6 * m.zoom : 9 * m.zoom,
      shadeHex('#c68c50', nightShade),
      shadeHex('#9e6a37', nightShade),
      shadeHex('#7d5027', nightShade),
      '#4a2e16',
    );
    drawIsoBox(
      ctx,
      x + 8 * m.zoom,
      y + 4 * m.zoom - bob * 0.6,
      6.5 * m.zoom,
      3.5 * m.zoom,
      flooded ? 5 * m.zoom : 7 * m.zoom,
      shadeHex('#d99a48', nightShade),
      shadeHex('#b07732', nightShade),
      shadeHex('#8a5a24', nightShade),
      '#4a2e16',
    );
  }
  ctx.restore();
}

/** Draws Mediterranean cypress, olive, or coastal pine trees on terraces. */
function drawTree(ctx, tile, screenPt, duskProgress, time) {
  const m = screenPt.metrics;
  const nightShade = 1 - duskProgress * 0.36;
  const sway = Math.sin(time * 1.6 + tile.tx * 0.9 + tile.ty * 1.1) * 1.8 * m.zoom;
  const x = screenPt.x;
  const y = screenPt.y;

  // Trunk
  ctx.fillStyle = shadeHex('#5a3d28', nightShade);
  ctx.fillRect(x - 2 * m.zoom, y - 14 * m.zoom, 4 * m.zoom, 15 * m.zoom);

  if (tile.treeVariant === 0) {
    // Tall slender Tuscan/harbor cypress
    ctx.fillStyle = shadeHex('#3e644b', nightShade);
    ctx.beginPath();
    ctx.moveTo(x + sway, y - 42 * m.zoom);
    ctx.quadraticCurveTo(x + 11 * m.zoom, y - 22 * m.zoom, x + 6 * m.zoom, y - 10 * m.zoom);
    ctx.lineTo(x - 6 * m.zoom, y - 10 * m.zoom);
    ctx.quadraticCurveTo(x - 11 * m.zoom, y - 22 * m.zoom, x + sway, y - 42 * m.zoom);
    ctx.closePath();
    ctx.fill();
    // Sunlit warm edge
    ctx.fillStyle = shadeHex('#598258', nightShade);
    ctx.beginPath();
    ctx.ellipse(x - 2 * m.zoom + sway * 0.5, y - 26 * m.zoom, 3.5 * m.zoom, 10 * m.zoom, -0.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Broad warm-green olive/pine crown
    ctx.fillStyle = shadeHex('#456d50', nightShade);
    ctx.beginPath();
    ctx.arc(x + sway * 0.6, y - 23 * m.zoom, 13 * m.zoom, 0, Math.PI * 2);
    ctx.arc(x - 8 * m.zoom + sway * 0.4, y - 19 * m.zoom, 9 * m.zoom, 0, Math.PI * 2);
    ctx.arc(x + 8 * m.zoom + sway * 0.4, y - 19 * m.zoom, 9 * m.zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shadeHex('#688f5c', nightShade);
    ctx.beginPath();
    ctx.arc(x - 3 * m.zoom + sway * 0.6, y - 26 * m.zoom, 7 * m.zoom, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Draws a wrought-iron street lantern post (dry OR half-submerged in floodwater with ripple & reflection!). */
function drawStreetLantern(ctx, screenPt, color, flooded, duskProgress, lanternGlows) {
  const m = screenPt.metrics;
  const x = screenPt.x + 12 * m.zoom;
  const y = screenPt.y;
  const postH = flooded ? 20 * m.zoom : 30 * m.zoom;

  if (flooded) {
    // Water ripple collar around submerged streetlamp shaft!
    ctx.strokeStyle = 'rgba(220, 246, 246, 0.65)';
    ctx.lineWidth = 1.5 * m.zoom;
    ctx.beginPath();
    ctx.ellipse(x, y + 2 * m.zoom, 11 * m.zoom, 4.5 * m.zoom, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = '#252320';
  ctx.lineWidth = 2.3 * m.zoom;
  ctx.beginPath();
  ctx.moveTo(x, y + 2 * m.zoom);
  ctx.lineTo(x, y - postH);
  ctx.lineTo(x - 6.5 * m.zoom, y - postH);
  ctx.stroke();

  const lx = x - 6.5 * m.zoom;
  const ly = y - postH + 3.5 * m.zoom;
  ctx.fillStyle = color || '#ffe082';
  ctx.beginPath();
  ctx.arc(lx, ly, 3.8 * m.zoom, 0, Math.PI * 2);
  ctx.fill();

  // Bright vertical shimmering reflection on floodwater beneath submerged lamp
  if (flooded) {
    ctx.fillStyle = 'rgba(255, 224, 130, 0.52)';
    for (let r = 0; r < 4; r++) {
      ctx.fillRect(lx - (5 - r) * m.zoom, y + (4 + r * 4) * m.zoom, (10 - r * 2) * m.zoom, 2.0 * m.zoom);
    }
  }

  lanternGlows.push({
    x: lx,
    y: ly,
    radius: (34 + duskProgress * 32) * m.zoom,
    color: color || '#ffd87a',
    alpha: 0.28 + duskProgress * 0.36,
  });
}

/** Draws a gently bobbing moored wooden skiff in a flooded canal. */
function drawMooredBoat(ctx, boat, screenPt, duskProgress, time, lanternGlows) {
  const m = screenPt.metrics;
  const bob = Math.sin(time * 2.1 + boat.bobPhase) * 2.2 * m.zoom;
  const x = screenPt.x;
  const y = screenPt.y + bob;

  ctx.save();
  // Soft water ripple ring
  ctx.strokeStyle = 'rgba(182, 224, 226, 0.32)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(x, y + 6 * m.zoom, 21 * m.zoom, 9 * m.zoom, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Wooden boat hull
  ctx.fillStyle = shadeHex(boat.hullColor, 1 - duskProgress * 0.3);
  ctx.beginPath();
  ctx.moveTo(x - 19 * m.zoom, y + 1 * m.zoom);
  ctx.quadraticCurveTo(x, y + 12 * m.zoom, x + 19 * m.zoom, y + 1 * m.zoom);
  ctx.lineTo(x + 14 * m.zoom, y - 5 * m.zoom);
  ctx.quadraticCurveTo(x, y + 2 * m.zoom, x - 14 * m.zoom, y - 5 * m.zoom);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#382215';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Prow lantern
  ctx.fillStyle = boat.lanternColor;
  ctx.beginPath();
  ctx.arc(x + 14 * m.zoom, y - 9 * m.zoom, 2.8 * m.zoom, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  lanternGlows.push({
    x: x + 14 * m.zoom,
    y: y - 9 * m.zoom,
    radius: (20 + duskProgress * 18) * m.zoom,
    color: boat.lanternColor,
    alpha: 0.20 + duskProgress * 0.24,
  });
}

/** Draws an animated harbor NPC citizen walking dry streets or standing with a hand lantern. */
function drawNpcWalker(ctx, npc, screenPt, duskProgress, lanternGlows) {
  const m = screenPt.metrics;
  const nightShade = 1 - duskProgress * 0.28;
  const x = screenPt.x;
  const y = screenPt.y;
  const stride = Math.sin(npc.walkPhase) * 2.5 * m.zoom;

  // Ground shadow
  ctx.fillStyle = 'rgba(20, 26, 30, 0.32)';
  ctx.beginPath();
  ctx.ellipse(x, y + 2 * m.zoom, 7 * m.zoom, 3.5 * m.zoom, 0, 0, Math.PI * 2);
  ctx.fill();

  // Legs
  ctx.strokeStyle = '#2d2420';
  ctx.lineWidth = 2.0 * m.zoom;
  ctx.beginPath();
  ctx.moveTo(x - 2 * m.zoom, y - 5 * m.zoom);
  ctx.lineTo(x - 2 * m.zoom - stride, y + 2 * m.zoom);
  ctx.moveTo(x + 2 * m.zoom, y - 5 * m.zoom);
  ctx.lineTo(x + 2 * m.zoom + stride, y + 2 * m.zoom);
  ctx.stroke();

  // Cloak body
  ctx.fillStyle = shadeHex(npc.cloakColor, nightShade);
  ctx.beginPath();
  ctx.moveTo(x, y - 20 * m.zoom);
  ctx.lineTo(x + 6 * m.zoom, y - 5 * m.zoom);
  ctx.lineTo(x - 6 * m.zoom, y - 5 * m.zoom);
  ctx.closePath();
  ctx.fill();

  // Head & brimmed harbor cap
  ctx.fillStyle = '#e7c6a0';
  ctx.beginPath();
  ctx.arc(x, y - 22 * m.zoom, 3.5 * m.zoom, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#47362b';
  ctx.beginPath();
  ctx.ellipse(x, y - 24.5 * m.zoom, 5.5 * m.zoom, 2 * m.zoom, 0, 0, Math.PI * 2);
  ctx.fill();

  if (npc.hasLantern) {
    const lx = x + 7 * m.zoom;
    const ly = y - 13 * m.zoom;
    ctx.fillStyle = '#ffda82';
    ctx.beginPath();
    ctx.arc(lx, ly, 2.3 * m.zoom, 0, Math.PI * 2);
    ctx.fill();
    lanternGlows.push({
      x: lx,
      y: ly,
      radius: (16 + duskProgress * 16) * m.zoom,
      color: '#ffda82',
      alpha: 0.18 + duskProgress * 0.22,
    });
  }
}

/**
 * Draws the HERO FOREGROUND COURIER AND LANTERN BOAT.
 * Crafted at large hero foreground scale (>= 1/3 of frame height!)
 * with clinker-built mahogany hull, painted waterline stripe, brass gunwale, prow brass lantern,
 * coiled mooring rope, carved oar, layered oilskin courier cloak & capelet, billowing fringed scarf,
 * weathered satchel, wide-brimmed maritime hat, ornate scrolled brass lantern staff, and water reflections.
 */
function drawHeroCourierAndBoat(ctx, state, camera, viewW, viewH, duskProgress, time, lanternGlows) {
  const { player, tideSystem, contracts, world } = state;
  const tideMeters = tideSystem.displayMeters;
  const activeLantern = contracts.activeContract ? contracts.activeContract.lantern : null;
  const parcelGlass = activeLantern ? activeLantern.glassColor : '#6bc7e8';
  const parcelFrame = activeLantern ? activeLantern.frameColor : '#d9a84e';

  const heroScale = Math.max(1.12, (viewH / 720) * (state.heroScaleBoost || 1.54));

  // Helper to paint the detailed Lantern Boat at screen coordinates (bx, by)
  const paintLanternBoat = (bx, by, scale, facingRight, bobOffset, withReflection) => {
    const dir = facingRight ? 1 : -1;
    ctx.save();
    ctx.translate(bx, by + bobOffset);

    // Rich shimmering vertical reflections beneath the boat!
    if (withReflection) {
      ctx.save();
      ctx.globalAlpha = 0.34 + duskProgress * 0.20;
      ctx.fillStyle = '#0c2c38';
      ctx.beginPath();
      ctx.ellipse(0, 29 * scale, 66 * scale, 20 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe088';
      for (let i = 0; i < 5; i++) {
        const wave = Math.sin(time * 3.1 + i * 1.4) * 5;
        ctx.fillRect(dir * 38 * scale - 11 * scale + wave, 18 * scale + i * 7.5 * scale, 24 * scale - i * 3 * scale, 2.8 * scale);
      }
      ctx.fillStyle = parcelGlass;
      for (let i = 0; i < 5; i++) {
        const wave = Math.cos(time * 2.8 + i * 1.7) * 5.5;
        ctx.fillRect(-16 * scale + wave, 22 * scale + i * 7 * scale, 30 * scale - i * 4 * scale, 2.8 * scale);
      }
      ctx.restore();
    }

    // Concentric water ripple rings & foam wake collar around hull
    ctx.strokeStyle = 'rgba(224, 248, 246, 0.56)';
    ctx.lineWidth = 2.0 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 14 * scale, 70 * scale, 22 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(218, 244, 242, 0.28)';
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 16 * scale, 86 * scale, 28 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Boat outer clinker-built mahogany hull
    const hullGrad = ctx.createLinearGradient(0, -14 * scale, 0, 24 * scale);
    hullGrad.addColorStop(0, '#7c4b2b');
    hullGrad.addColorStop(0.55, '#59331c');
    hullGrad.addColorStop(1, '#3b2112');
    ctx.fillStyle = hullGrad;
    ctx.beginPath();
    ctx.moveTo(-64 * scale * dir, -7 * scale);
    ctx.quadraticCurveTo(-54 * scale * dir, 20 * scale, 0, 22 * scale);
    ctx.quadraticCurveTo(56 * scale * dir, 20 * scale, 72 * scale * dir, -15 * scale);
    ctx.lineTo(54 * scale * dir, -16 * scale);
    ctx.quadraticCurveTo(0, 5 * scale, -50 * scale * dir, -11 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#24140a';
    ctx.lineWidth = 2.2 * scale;
    ctx.stroke();

    // Painted teal-and-cream harbor waterline stripe along hull side
    ctx.strokeStyle = '#4ea69a';
    ctx.lineWidth = 2.8 * scale;
    ctx.beginPath();
    ctx.moveTo(-54 * scale * dir, 4 * scale);
    ctx.quadraticCurveTo(0, 16 * scale, 58 * scale * dir, -2 * scale);
    ctx.stroke();
    ctx.strokeStyle = '#f2deb6';
    ctx.lineWidth = 1.2 * scale;
    ctx.beginPath();
    ctx.moveTo(-56 * scale * dir, 1 * scale);
    ctx.quadraticCurveTo(0, 13 * scale, 60 * scale * dir, -5 * scale);
    ctx.stroke();

    // Boat deck interior planks & gleaming brass gunwale rim
    ctx.fillStyle = '#9a663d';
    ctx.beginPath();
    ctx.ellipse(0, -5 * scale, 53 * scale, 13 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e5b454';
    ctx.lineWidth = 2.6 * scale;
    ctx.stroke();

    // Wooden ribs & slatted benches
    ctx.strokeStyle = '#4e2f1b';
    ctx.lineWidth = 2.0 * scale;
    for (let r = -32; r <= 32; r += 16) {
      ctx.beginPath();
      ctx.moveTo(r * scale, -15 * scale);
      ctx.lineTo(r * scale, 5 * scale);
      ctx.stroke();
    }

    // Coiled mooring rope & brass-bound spare lantern parcel crate inside boat
    ctx.strokeStyle = '#d9bf8c';
    ctx.lineWidth = 2.0 * scale;
    ctx.beginPath();
    ctx.ellipse(-40 * scale * dir, -6 * scale, 7 * scale, 4 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#b47b44';
    ctx.fillRect(-30 * scale * dir - 10 * scale, -17 * scale, 20 * scale, 14 * scale);
    ctx.strokeStyle = '#e5b858';
    ctx.lineWidth = 1.6 * scale;
    ctx.strokeRect(-30 * scale * dir - 10 * scale, -17 * scale, 20 * scale, 14 * scale);

    // Tall curved brass prow scroll hook + blazing amber prow lantern
    const prowX = 63 * scale * dir;
    const prowY = -14 * scale;
    ctx.strokeStyle = '#eab54f';
    ctx.lineWidth = 3.2 * scale;
    ctx.beginPath();
    ctx.moveTo(prowX, prowY);
    ctx.quadraticCurveTo(prowX + 14 * scale * dir, prowY - 28 * scale, prowX - 2 * scale * dir, prowY - 38 * scale);
    ctx.stroke();

    const plx = prowX - 2 * scale * dir;
    const ply = prowY - 26 * scale;
    ctx.fillStyle = '#ffe896';
    ctx.beginPath();
    ctx.roundRect(plx - 5.5 * scale, ply - 8 * scale, 11 * scale, 15 * scale, 3 * scale);
    ctx.fill();
    ctx.strokeStyle = '#5a3d1c';
    ctx.lineWidth = 1.5 * scale;
    ctx.stroke();

    lanternGlows.push({
      x: bx + plx,
      y: by + bobOffset + ply,
      radius: (56 + duskProgress * 36) * scale,
      color: '#ffd478',
      alpha: 0.38 + duskProgress * 0.30,
    });

    // Carved wooden oar dipping into water with foam splash
    const oarSwing = player.inBoat ? Math.sin(player.oarCycle) * 14 * scale : 0;
    ctx.strokeStyle = '#c48d52';
    ctx.lineWidth = 3.5 * scale;
    ctx.beginPath();
    ctx.moveTo(8 * scale * dir, -6 * scale);
    ctx.lineTo(-12 * scale * dir + oarSwing, 28 * scale);
    ctx.stroke();
    ctx.fillStyle = '#996436';
    ctx.beginPath();
    ctx.ellipse(-14 * scale * dir + oarSwing, 30 * scale, 8 * scale, 3.6 * scale, 0.5, 0, Math.PI * 2);
    ctx.fill();
    if (player.inBoat) {
      ctx.strokeStyle = 'rgba(235, 250, 248, 0.65)';
      ctx.lineWidth = 1.6 * scale;
      ctx.beginPath();
      ctx.ellipse(-14 * scale * dir + oarSwing, 31 * scale, 13 * scale, 5 * scale, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  };

  // Helper to paint the large storybook-illustrated Lantern Courier figure
  const paintCourierFigure = (cx, cy, scale, facingRight, inBoatMode, boardingPose = false) => {
    const dir = facingRight ? 1 : -1;
    const stride = inBoatMode ? 0 : (boardingPose ? 9 * scale : Math.sin(player.walkCycle) * 8 * scale);
    const bob = inBoatMode ? 0 : Math.abs(Math.cos(player.walkCycle)) * 2.5 * scale;
    const scarfWave = Math.sin(time * 3.6 + player.walkCycle * 0.5) * 6 * scale;

    ctx.save();
    ctx.translate(cx, cy - bob);

    if (!inBoatMode) {
      // Ground / boarding-plank shadow
      ctx.fillStyle = 'rgba(16, 22, 26, 0.42)';
      ctx.beginPath();
      ctx.ellipse(0, 4 * scale, 22 * scale, 9.5 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cuffed harbor boots & striding legs (stepping toward boat if boardingPose)
      ctx.strokeStyle = '#312016';
      ctx.lineWidth = 6.2 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-6 * scale, -24 * scale);
      ctx.lineTo(-9 * scale - stride * 0.7, 2 * scale);
      ctx.moveTo(6 * scale, -24 * scale);
      ctx.lineTo(9 * scale + stride * 0.7, 1 * scale);
      ctx.stroke();
      // Boot cuffs
      ctx.fillStyle = '#5a3922';
      ctx.fillRect(-13 * scale - stride * 0.7, -5 * scale, 8 * scale, 4 * scale);
      ctx.fillRect(5 * scale + stride * 0.7, -6 * scale, 8 * scale, 4 * scale);
    }

    // Long weathered marine-teal oilskin courier coat with brass buttons & warm rim highlight
    const coatGrad = ctx.createLinearGradient(-18 * scale, -68 * scale, 20 * scale, -18 * scale);
    coatGrad.addColorStop(0, '#224752');
    coatGrad.addColorStop(0.65, '#2e5d6a');
    coatGrad.addColorStop(1, '#3e737f');
    ctx.fillStyle = coatGrad;
    ctx.beginPath();
    ctx.moveTo(-12 * scale, -68 * scale);
    ctx.lineTo(13 * scale, -68 * scale);
    ctx.lineTo(22 * scale, -17 * scale);
    ctx.lineTo(-20 * scale, -17 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#13252c';
    ctx.lineWidth = 2.0 * scale;
    ctx.stroke();

    // Terracotta coat hem trim & brass buttons
    ctx.fillStyle = '#c85b35';
    ctx.fillRect(-19 * scale, -21 * scale, 39 * scale, 3.8 * scale);
    ctx.fillStyle = '#ecc05c';
    for (let b = 0; b < 3; b++) {
      ctx.beginPath();
      ctx.arc(3 * scale * dir, (-54 + b * 10) * scale, 1.8 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Layered rain capelet over shoulders (adds rich silhouette depth!)
    ctx.fillStyle = '#1e3e48';
    ctx.beginPath();
    ctx.moveTo(-14 * scale, -67 * scale);
    ctx.lineTo(14 * scale, -67 * scale);
    ctx.lineTo(21 * scale, -48 * scale);
    ctx.quadraticCurveTo(0, -43 * scale, -20 * scale, -48 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#4d8a94';
    ctx.lineWidth = 1.2 * scale;
    ctx.stroke();

    // Brass courier belt & weathered leather oil-satchel
    ctx.fillStyle = '#d49a40';
    ctx.fillRect(-15 * scale, -43 * scale, 30 * scale, 5 * scale);
    ctx.fillStyle = '#7e4825';
    ctx.beginPath();
    ctx.roundRect(-19 * scale * dir - 5 * scale, -42 * scale, 14 * scale, 16 * scale, 3 * scale);
    ctx.fill();
    ctx.strokeStyle = '#e5b858';
    ctx.lineWidth = 1.5 * scale;
    ctx.stroke();
    // Small glowing oil vial peeking from satchel
    ctx.fillStyle = '#ffdf88';
    ctx.fillRect(-19 * scale * dir - 1 * scale, -46 * scale, 4.5 * scale, 5 * scale);

    // Billowing warm saffron/terracotta courier scarf with golden fringed tail
    ctx.fillStyle = '#db6236';
    ctx.beginPath();
    ctx.moveTo(-11 * scale, -69 * scale);
    ctx.lineTo(11 * scale, -69 * scale);
    ctx.lineTo(13 * scale, -58 * scale);
    ctx.lineTo(-13 * scale, -58 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-9 * scale * dir, -64 * scale);
    ctx.quadraticCurveTo(-26 * scale * dir, -60 * scale + scarfWave * 0.5, -39 * scale * dir, -49 * scale + scarfWave);
    ctx.lineTo(-32 * scale * dir, -41 * scale + scarfWave);
    ctx.quadraticCurveTo(-20 * scale * dir, -52 * scale + scarfWave * 0.4, -6 * scale * dir, -57 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#f2bc5a';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.moveTo(-36 * scale * dir, -45 * scale + scarfWave);
    ctx.lineTo(-42 * scale * dir, -43 * scale + scarfWave);
    ctx.moveTo(-34 * scale * dir, -43 * scale + scarfWave);
    ctx.lineTo(-39 * scale * dir, -39 * scale + scarfWave);
    ctx.stroke();

    // Head with subtle face lighting under hat brim
    ctx.fillStyle = '#f4d3aa';
    ctx.beginPath();
    ctx.arc(0, -78 * scale, 10.5 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b281c';
    ctx.lineWidth = 1.6 * scale;
    ctx.stroke();
    // Subtle dark eyes looking toward the glowing lantern
    ctx.fillStyle = '#2b1e16';
    ctx.beginPath();
    ctx.arc(3.5 * scale * dir, -78 * scale, 1.4 * scale, 0, Math.PI * 2);
    ctx.arc(7.0 * scale * dir, -78 * scale, 1.3 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Wide-brimmed maritime courier hat + brass lantern crest + lantern rim highlight
    ctx.fillStyle = '#473224';
    ctx.beginPath();
    ctx.ellipse(0, -85 * scale, 21 * scale, 6 * scale, -0.06 * dir, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#251810';
    ctx.lineWidth = 1.4 * scale;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -87 * scale, 12 * scale, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#ecc05a';
    ctx.fillRect(-11 * scale, -87 * scale, 22 * scale, 3.2 * scale);

    // Tall ornate scrolled brass courier lantern staff held forward!
    const staffBaseX = 17 * scale * dir;
    const staffBaseY = -6 * scale;
    const staffTopX = 31 * scale * dir;
    const staffTopY = -120 * scale;

    ctx.strokeStyle = '#e5b048';
    ctx.lineWidth = 4.2 * scale;
    ctx.beginPath();
    ctx.moveTo(staffBaseX, staffBaseY);
    ctx.lineTo(staffTopX, staffTopY + 12 * scale);
    ctx.quadraticCurveTo(staffTopX + 9 * scale * dir, staffTopY - 8 * scale, staffTopX + 22 * scale * dir, staffTopY + 4 * scale);
    ctx.stroke();

    // Forward arm & gloved hand gripping the staff
    ctx.strokeStyle = '#28525e';
    ctx.lineWidth = 7.0 * scale;
    ctx.beginPath();
    ctx.moveTo(8 * scale * dir, -60 * scale);
    ctx.lineTo(24 * scale * dir, -55 * scale);
    ctx.stroke();
    ctx.fillStyle = '#4f3320';
    ctx.beginPath();
    ctx.arc(24 * scale * dir, -55 * scale, 4.0 * scale, 0, Math.PI * 2);
    ctx.fill();

    // THE RADIANT PARCEL LANTERN hanging from the staff crook (e.g. Blue Lantern!)
    const swingX = Math.sin(time * 2.8 + player.lanternSwing * 4) * 3.5 * scale;
    const lanX = staffTopX + 22 * scale * dir + swingX;
    const lanY = staffTopY + 23 * scale;

    ctx.strokeStyle = parcelFrame;
    ctx.lineWidth = 2.2 * scale;
    ctx.beginPath();
    ctx.moveTo(staffTopX + 22 * scale * dir, staffTopY + 4 * scale);
    ctx.lineTo(lanX, lanY - 13 * scale);
    ctx.stroke();

    // Outer radiant halo around the parcel lantern
    const lanHalo = ctx.createRadialGradient(lanX, lanY, 3 * scale, lanX, lanY, 52 * scale);
    lanHalo.addColorStop(0, parcelGlass);
    lanHalo.addColorStop(0.42, activeLantern ? activeLantern.glowColor : 'rgba(107, 199, 232, 0.55)');
    lanHalo.addColorStop(1, 'rgba(107, 199, 232, 0)');
    ctx.fillStyle = lanHalo;
    ctx.beginPath();
    ctx.arc(lanX, lanY, 52 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Faceted brass-framed glass lantern body
    ctx.fillStyle = parcelGlass;
    ctx.beginPath();
    ctx.roundRect(lanX - 10 * scale, lanY - 12 * scale, 20 * scale, 24 * scale, 4 * scale);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.78;
    ctx.beginPath();
    ctx.ellipse(lanX, lanY, 4.5 * scale, 8 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = parcelFrame;
    ctx.lineWidth = 2.6 * scale;
    ctx.strokeRect(lanX - 10 * scale, lanY - 12 * scale, 20 * scale, 24 * scale);
    ctx.fillStyle = parcelFrame;
    ctx.beginPath();
    ctx.moveTo(lanX - 12 * scale, lanY - 12 * scale);
    ctx.lineTo(lanX, lanY - 21 * scale);
    ctx.lineTo(lanX + 12 * scale, lanY - 12 * scale);
    ctx.closePath();
    ctx.fill();

    lanternGlows.push({
      x: cx + lanX,
      y: cy - bob + lanY,
      radius: (102 + duskProgress * 48) * scale,
      color: parcelGlass,
      alpha: 0.40 + duskProgress * 0.28,
    });

    ctx.restore();
  };

  const bob = Math.sin(time * 2.4) * 3.0 * heroScale;
  const facingRight = Math.cos(player.facingAngle - Math.PI * 0.25) >= -0.15;

  if (player.inBoat) {
    const pt = worldToScreen(player.wx, player.wy, tideMeters, camera, viewW, viewH);
    paintLanternBoat(pt.x, pt.y, heroScale, facingRight, bob, true);
    paintCourierFigure(pt.x - 4 * heroScale, pt.y - 4 * heroScale + bob, heroScale * 0.96, facingRight, true, false);
  } else {
    // Draw moored Lantern Boat at its water tile + Courier standing/boarding right beside it!
    const boatTile = getTile(world, Math.floor(player.boatWx), Math.floor(player.boatWy));
    const boatElev = boatTile && isTileFlooded(boatTile, tideMeters) ? tideMeters : (boatTile ? boatTile.floorElev : tideMeters);
    const boatPt = worldToScreen(player.boatWx, player.boatWy, boatElev, camera, viewW, viewH);

    const playerTile = getTile(world, Math.floor(player.wx), Math.floor(player.wy));
    const playerElev = playerTile ? Math.max(playerTile.floorElev, tideMeters) : 2.4;
    const playerPt = worldToScreen(player.wx, player.wy, playerElev, camera, viewW, viewH);
    const isCoverBoarding = state.shotMode === 'cover';

    // In cover shot, draw a sturdy timber boarding gangplank connecting quay & boat in the flooded street!
    if (isCoverBoarding) {
      ctx.save();
      ctx.strokeStyle = '#6c4223';
      ctx.lineWidth = 9 * heroScale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(playerPt.x + 12 * heroScale, playerPt.y + 4 * heroScale);
      ctx.lineTo(boatPt.x + 14 * heroScale, boatPt.y - 2 * heroScale + bob);
      ctx.stroke();
      ctx.strokeStyle = '#b68049';
      ctx.lineWidth = 5 * heroScale;
      ctx.stroke();
      ctx.restore();
    }

    if (player.boatWx + player.boatWy <= player.wx + player.wy) {
      paintLanternBoat(boatPt.x, boatPt.y, heroScale, true, bob, true);
      paintCourierFigure(playerPt.x, playerPt.y, heroScale, facingRight, false, isCoverBoarding);
    } else {
      paintCourierFigure(playerPt.x, playerPt.y, heroScale, facingRight, false, isCoverBoarding);
      paintLanternBoat(boatPt.x, boatPt.y, heroScale, true, bob, true);
    }
  }
}

/** Draws the glowing dotted route line (foot = warm gold dots, boat = bright turquoise dots) + objective beacon. */
function drawWorldRouteAndObjective(ctx, state, camera, viewW, viewH, time, horizonAnchors, isOverlayPass = false) {
  const { player, tideSystem, contracts, world } = state;
  const route = player.route;
  const tideMeters = tideSystem.displayMeters;
  const clipTopY = viewH * 0.34;
  let lastVisiblePt = null;

  if (route && route.path.length > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = isOverlayPass ? 0.58 : 0.96;

    for (let i = 0; i < route.path.length - 1; i++) {
      const a = route.path[i];
      const b = route.path[i + 1];
      const ta = getTile(world, Math.floor(a.wx), Math.floor(a.wy));
      const tb = getTile(world, Math.floor(b.wx), Math.floor(b.wy));
      const ea = ta ? Math.max(ta.floorElev, tideMeters) + 0.14 : tideMeters + 0.14;
      const eb = tb ? Math.max(tb.floorElev, tideMeters) + 0.14 : tideMeters + 0.14;
      const pa = worldToScreen(a.wx, a.wy, ea, camera, viewW, viewH);
      const pb = worldToScreen(b.wx, b.wy, eb, camera, viewW, viewH);

      if (pa.y < clipTopY && pb.y < clipTopY) continue;
      const isBoatLeg = b.mode === 'boat';

      // Dark casing underneath so dotted route pops vividly on both bright limestone and teal water!
      ctx.strokeStyle = 'rgba(10, 26, 34, 0.72)';
      ctx.lineWidth = isBoatLeg ? 8.0 : 7.2;
      ctx.setLineDash(isBoatLeg ? [2, 13] : [2, 11]);
      ctx.lineDashOffset = -time * 24;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();

      // Luminous inner route dots
      ctx.strokeStyle = isBoatLeg ? '#7ff7ee' : '#ffe278';
      ctx.lineWidth = isBoatLeg ? 5.0 : 4.4;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();

      if (pb.y >= clipTopY && pb.y < viewH) {
        lastVisiblePt = pb;
      }
    }
    ctx.restore();
  }

  if (isOverlayPass) return;

  // Clicked manual waypoint brass compass ring
  if (player.waypoint) {
    const wt = getTile(world, Math.floor(player.waypoint.wx), Math.floor(player.waypoint.wy));
    const we = wt ? Math.max(wt.floorElev, tideMeters) + 0.1 : tideMeters + 0.1;
    const wp = worldToScreen(player.waypoint.wx, player.waypoint.wy, we, camera, viewW, viewH);
    const pulse = 1 + Math.sin(time * 5) * 0.18;
    ctx.save();
    ctx.strokeStyle = '#ffda7d';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(wp.x, wp.y, 19 * pulse, 9.5 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Active delivery/pickup objective beacon pillar in world space OR linked to the distant horizon landmark!
  const obj = getActiveObjectivePlace(contracts);
  if (obj) {
    const ot = getTile(world, obj.tx, obj.ty);
    const oe = ot ? Math.max(ot.floorElev, tideMeters) : 2.0;
    const op = worldToScreen(obj.wx, obj.wy, oe, camera, viewW, viewH);
    const glass = contracts.activeContract ? contracts.activeContract.lantern.glassColor : '#6bc7e8';
    const pulse = 0.85 + Math.sin(time * 4.2) * 0.15;

    if (op.x > -40 && op.x < viewW + 40 && op.y >= viewH * 0.35 && op.y < viewH + 40) {
      ctx.save();
      const colGrad = ctx.createLinearGradient(op.x, op.y, op.x, op.y - 140);
      colGrad.addColorStop(0, glass);
      colGrad.addColorStop(1, 'rgba(107, 199, 232, 0)');
      ctx.globalAlpha = 0.56 * pulse;
      ctx.fillStyle = colGrad;
      ctx.fillRect(op.x - 12, op.y - 140, 24, 140);
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = glass;
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.ellipse(op.x, op.y, 24 * pulse, 12 * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (horizonAnchors && state.shotMode !== 'night') {
      // Objective lies north across the bay -> guide the eye with a subtle horizon dotted arc + glowing beacon badge!
      const goalLower = obj.name.toLowerCase();
      const targetAnchor = goalLower.includes('lighthouse')
        ? horizonAnchors.lighthouse
        : horizonAnchors.observatory;
      ctx.save();
      if (lastVisiblePt) {
        ctx.strokeStyle = 'rgba(128, 244, 240, 0.55)';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.setLineDash([2, 10]);
        ctx.beginPath();
        ctx.moveTo(lastVisiblePt.x, Math.max(viewH * 0.36, lastVisiblePt.y));
        ctx.quadraticCurveTo(
          (lastVisiblePt.x + targetAnchor.x) * 0.5,
          horizonAnchors.horizonY + 14,
          targetAnchor.x,
          targetAnchor.y + 18,
        );
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Pulsing destination ring on the horizon landmark
      ctx.strokeStyle = glass;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(targetAnchor.x, targetAnchor.y, 14 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(targetAnchor.x, targetAnchor.y, 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Compact brass-parchment destination tag next to the horizon beacon
      const label = obj.name.toUpperCase();
      ctx.font = '700 10px "Courier New", Courier, monospace';
      const lw = ctx.measureText(label).width + 14;
      const lx = Math.round(targetAnchor.x - lw * 0.5);
      const ly = Math.max(122, Math.round(targetAnchor.y - 31));
      ctx.fillStyle = 'rgba(14, 34, 44, 0.86)';
      ctx.fillRect(lx, ly, lw, 16);
      ctx.strokeStyle = glass;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(lx, ly, lw, 16);
      ctx.fillStyle = '#f8f0d8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, targetAnchor.x, ly + 8.5);
      ctx.restore();
    }
  }
}

/** Draws crisp boat wake chevrons & water splash droplets. */
function drawWakesAndSplashes(ctx, player, tideMeters, camera, viewW, viewH) {
  ctx.save();
  for (let i = 0; i < player.wakeTrail.length; i++) {
    const w = player.wakeTrail[i];
    const alpha = Math.max(0, w.life / w.maxLife);
    const pt = worldToScreen(w.wx, w.wy, tideMeters, camera, viewW, viewH);
    const expand = (1 - alpha) * 32 + 14;
    ctx.strokeStyle = `rgba(226, 248, 246, ${(alpha * 0.65).toFixed(3)})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y + 4, expand * 1.55, expand * 0.60, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Inner V-foam highlight
    ctx.strokeStyle = `rgba(255, 255, 255, ${(alpha * 0.40).toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y + 4, expand * 1.05, expand * 0.40, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < player.splashes.length; i++) {
    const s = player.splashes[i];
    const alpha = Math.max(0, s.life / s.maxLife);
    const pt = worldToScreen(s.wx, s.wy, tideMeters + 0.25 * alpha, camera, viewW, viewH);
    ctx.fillStyle = `rgba(232, 244, 240, ${(alpha * 0.82).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, s.size * alpha, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Draws circling harbor gulls across the dusk sky and mid-air over canals. */
function drawHarborGulls(ctx, world, camera, viewW, viewH, duskProgress, time) {
  ctx.save();
  ctx.strokeStyle = lerpHex('#f3e7d0', '#9ab0b8', duskProgress);
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';

  for (let i = 0; i < world.gulls.length; i++) {
    const g = world.gulls[i];
    const gx = g.centerWx + Math.cos(g.angle) * g.radius;
    const gy = g.centerWy + Math.sin(g.angle) * g.radius;
    const pt = worldToScreen(gx, gy, g.altitude, camera, viewW, viewH);
    if (pt.x < -30 || pt.x > viewW + 30 || pt.y < 40 || pt.y > viewH * 0.72) continue;

    const flap = Math.sin(g.wingPhase + time * 0.5) * 4.2;
    ctx.beginPath();
    ctx.moveTo(pt.x - 9, pt.y + flap);
    ctx.quadraticCurveTo(pt.x - 4, pt.y - 4 - flap * 0.3, pt.x, pt.y);
    ctx.quadraticCurveTo(pt.x + 4, pt.y - 4 - flap * 0.3, pt.x + 9, pt.y + flap);
    ctx.stroke();
  }
  ctx.restore();
}

/** Master scene renderer: draws sky, horizon landmarks, depth-sorted 2.5D city, hero courier/boat, and lantern lighting. */
export function renderCityScene(ctx, state, viewW, viewH, time) {
  const { world, tideSystem, player, contracts, camera } = state;
  const tideMeters = tideSystem.displayMeters;
  const duskProgress = contracts.duskProgress;
  const lanternGlows = [];

  // 1. Warm dusk-to-night sky + stars + crescent moon
  drawDuskSky(ctx, viewW, viewH, duskProgress, time);

  // 2. Distant archipelago horizon with Lighthouse, Gantry Crane, Observatory Dome & Clocktower
  const horizonAnchors = drawHorizonSkyline(ctx, viewW, viewH, state, duskProgress, time);

  // 3. Determine visible world tile bounds around camera for fast 60fps isometric culling
  const span = 18;
  const minTx = Math.max(0, Math.floor(camera.wx - span));
  const maxTx = Math.min(MAP_SIZE - 1, Math.ceil(camera.wx + span));
  const minTy = Math.max(0, Math.floor(camera.wy - span));
  const maxTy = Math.min(MAP_SIZE - 1, Math.ceil(camera.wy + span));

  // Pass A: Ground tiles, stone quays, flooded streets, and reflections in strict isometric depth order
  const tileScreenCache = new Map();
  const drawables = [];

  for (let sum = minTx + minTy; sum <= maxTx + maxTy; sum++) {
    const startX = Math.max(minTx, sum - maxTy);
    const endX = Math.min(maxTx, sum - minTy);
    for (let tx = startX; tx <= endX; tx++) {
      const ty = sum - tx;
      const tile = getTile(world, tx, ty);
      if (!tile) continue;

      const pt = drawGroundTile(ctx, tile, world, tideMeters, camera, viewW, viewH, duskProgress, time);
      if (!pt) continue;
      tileScreenCache.set(ty * MAP_SIZE + tx, pt);

      const flooded = isTileFlooded(tile, tideMeters);
      const depth = tx + ty + 0.5;
      if (tile.kind === TILE_KIND.BUILDING) {
        drawables.push({ depth, kind: 'building', tile, pt });
      } else if (tile.kind === TILE_KIND.LANDMARK) {
        const lm = world.landmarks.find((l) => l.id === tile.landmarkId);
        if (lm) drawables.push({ depth: depth + 0.1, kind: 'landmark', tile, lm, pt });
      } else if (tile.kind === TILE_KIND.SLUICE) {
        const sl = world.sluices.find((s) => s.id === tile.sluiceId);
        if (sl) drawables.push({ depth: depth + 0.15, kind: 'sluice', tile, sl, pt });
      } else if (tile.kind === TILE_KIND.BRIDGE) {
        drawables.push({ depth: depth + 0.25, kind: 'bridge', tile, pt });
      }
      if (tile.hasStall) {
        drawables.push({ depth: depth + 0.18, kind: 'stall', tile, pt, flooded });
      }
      if (tile.floodProp) {
        drawables.push({ depth: depth + 0.17, kind: 'flood_prop', tile, pt, flooded });
      }
      if (tile.hasTree) {
        drawables.push({ depth: depth + 0.2, kind: 'tree', tile, pt });
      }
      if (tile.hasLantern && tile.kind !== TILE_KIND.BUILDING && tile.kind !== TILE_KIND.LANDMARK) {
        drawables.push({ depth: depth + 0.22, kind: 'lantern', tile, pt, flooded });
      }
    }
  }

  // Pass B: Route line, waypoint ring, objective beacon, wakes & splashes over ground/water
  drawWorldRouteAndObjective(ctx, state, camera, viewW, viewH, time, horizonAnchors, false);
  drawWakesAndSplashes(ctx, player, tideMeters, camera, viewW, viewH);

  // Add visible moored boats & NPC walkers into the depth-sorted draw queue
  for (let i = 0; i < world.mooredBoats.length; i++) {
    const b = world.mooredBoats[i];
    if (b.tx < minTx || b.tx > maxTx || b.ty < minTy || b.ty > maxTy) continue;
    const tile = getTile(world, b.tx, b.ty);
    if (!tile || !isTileFlooded(tile, tideMeters)) continue;
    const pt = worldToScreen(b.wx, b.wy, tideMeters, camera, viewW, viewH);
    if (pt.y < viewH * 0.37) continue;
    drawables.push({ depth: b.wx + b.wy, kind: 'moored_boat', b, pt });
  }

  for (let i = 0; i < world.npcs.length; i++) {
    const npc = world.npcs[i];
    const ntx = Math.floor(npc.wx);
    const nty = Math.floor(npc.wy);
    if (ntx < minTx || ntx > maxTx || nty < minTy || nty > maxTy) continue;
    const tile = getTile(world, ntx, nty);
    if (!tile || isTileFlooded(tile, tideMeters)) continue;
    const pt = worldToScreen(npc.wx, npc.wy, tile.floorElev, camera, viewW, viewH);
    if (pt.y < viewH * 0.37) continue;
    drawables.push({ depth: npc.wx + npc.wy + 0.05, kind: 'npc', npc, pt });
  }

  // Insert hero courier & lantern boat into depth queue (boosted slightly forward in cover/boat shots so never clipped)
  const heroDepth = Math.max(player.wx + player.wy, player.boatWx + player.boatWy) + (state.shotMode ? 1.1 : 0.45);
  drawables.push({ depth: heroDepth, kind: 'hero' });

  drawables.sort((a, b) => a.depth - b.depth);

  // Pass C: Render all depth-sorted 2.5D buildings, landmarks, bridges, stalls, flood props, trees, NPCs & hero
  let visibleElementCount = 0;
  for (let i = 0; i < drawables.length; i++) {
    const item = drawables[i];
    visibleElementCount += 1;
    if (item.kind === 'building') {
      drawIsometricBuilding(ctx, item.tile, item.pt, viewH, duskProgress);
    } else if (item.kind === 'landmark') {
      drawLandmarkMonument(ctx, item.lm, item.pt, duskProgress, time);
    } else if (item.kind === 'sluice') {
      const nearby = player.nearSluice && player.nearSluice.sluice && player.nearSluice.sluice.id === item.sl.id && player.nearSluice.distance < 4.5;
      drawSluiceGate(ctx, item.sl, item.pt, tideSystem, duskProgress, nearby);
    } else if (item.kind === 'bridge') {
      drawStoneBridge(ctx, item.tile, item.pt, tideMeters, duskProgress);
    } else if (item.kind === 'stall') {
      drawMarketStall(ctx, item.tile, item.pt, item.flooded, duskProgress, time, lanternGlows);
    } else if (item.kind === 'flood_prop') {
      drawFloodProp(ctx, item.tile, item.pt, item.flooded, duskProgress, time);
    } else if (item.kind === 'tree') {
      drawTree(ctx, item.tile, item.pt, duskProgress, time);
    } else if (item.kind === 'lantern') {
      drawStreetLantern(ctx, item.pt, item.tile.lanternColor, item.flooded, duskProgress, lanternGlows);
    } else if (item.kind === 'moored_boat') {
      drawMooredBoat(ctx, item.b, item.pt, duskProgress, time, lanternGlows);
    } else if (item.kind === 'npc') {
      drawNpcWalker(ctx, item.npc, item.pt, duskProgress, lanternGlows);
    } else if (item.kind === 'hero') {
      drawHeroCourierAndBoat(ctx, state, camera, viewW, viewH, duskProgress, time, lanternGlows);
    }
  }

  // Subtle translucent route readability pass so route dots remain traceable even near eaves
  drawWorldRouteAndObjective(ctx, state, camera, viewW, viewH, time, horizonAnchors, true);

  // Soft atmospheric distance haze blending the far city edge into the horizon bay
  drawHorizonAtmosphericHaze(ctx, viewW, viewH, duskProgress);

  // Pass D: Gliding harbor gulls
  drawHarborGulls(ctx, world, camera, viewW, viewH, duskProgress, time);

  // Pass E: Soft additive warm lantern light pools (brightening organically from dusk to night)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < lanternGlows.length; i++) {
    const g = lanternGlows[i];
    const rg = ctx.createRadialGradient(g.x, g.y, 2, g.x, g.y, g.radius);
    rg.addColorStop(0, g.color);
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = g.alpha;
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(g.x, g.y, g.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Pass F: Gentle harbor twilight vignette around viewport corners (lighter at night for clarity!)
  const vig = ctx.createRadialGradient(
    viewW * 0.5, viewH * 0.52, Math.min(viewW, viewH) * 0.40,
    viewW * 0.5, viewH * 0.52, Math.max(viewW, viewH) * 0.80,
  );
  vig.addColorStop(0, 'rgba(10, 24, 30, 0)');
  vig.addColorStop(1, `rgba(9, 24, 32, ${(0.22 + duskProgress * 0.10).toFixed(2)})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, viewW, viewH);

  state.lastVisibleElementCount = visibleElementCount;
}
