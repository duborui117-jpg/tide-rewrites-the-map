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
  const horizonY = Math.round(viewH * 0.28);
  const grad = ctx.createLinearGradient(0, 0, 0, viewH);
  grad.addColorStop(0, lerpHex('#1d3543', '#09151e', duskProgress));
  grad.addColorStop(0.16, lerpHex('#325360', '#102430', duskProgress));
  grad.addColorStop(0.28, lerpHex('#c47448', '#1d3745', duskProgress));
  grad.addColorStop(0.36, lerpHex('#e29a5e', '#163542', duskProgress));
  grad.addColorStop(0.55, lerpHex('#1c4c5a', '#0c2732', duskProgress));
  grad.addColorStop(1, lerpHex('#113542', '#071b24', duskProgress));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewW, viewH);

  // Warm sunset atmospheric glow hugging the horizon at dusk
  const sunAlpha = Math.max(0.08, (1 - duskProgress) * 0.65);
  const sunGrad = ctx.createRadialGradient(
    viewW * 0.52, horizonY * 0.98, 12,
    viewW * 0.52, horizonY * 0.98, viewW * 0.42,
  );
  sunGrad.addColorStop(0, `rgba(255, 206, 128, ${sunAlpha.toFixed(3)})`);
  sunGrad.addColorStop(0.45, `rgba(224, 129, 72, ${(sunAlpha * 0.45).toFixed(3)})`);
  sunGrad.addColorStop(1, 'rgba(224, 129, 72, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, viewW, horizonY + 120);

  // Twinkling twilight & night stars
  if (duskProgress > 0.2) {
    const starAlphaBase = Math.min(0.95, (duskProgress - 0.2) * 1.25);
    for (let i = 0; i < 64; i++) {
      const sx = ((i * 197 + 43) % 1000) / 1000 * viewW;
      const sy = ((i * 89 + 17) % 1000) / 1000 * (horizonY * 0.84);
      const twinkle = 0.55 + 0.45 * Math.sin(time * 2.1 + i * 1.7);
      ctx.fillStyle = `rgba(255, 242, 208, ${(starAlphaBase * twinkle).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, i % 7 === 0 ? 1.8 : 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Warm crescent moon emerging in upper-right dusk sky
  if (duskProgress > 0.18) {
    const moonX = viewW * 0.72;
    const moonY = Math.max(66, viewH * 0.14);
    const moonAlpha = Math.min(0.92, (duskProgress - 0.12) * 1.2);
    ctx.save();
    ctx.globalAlpha = moonAlpha;
    const halo = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, 46);
    halo.addColorStop(0, 'rgba(255, 232, 178, 0.42)');
    halo.addColorStop(1, 'rgba(255, 232, 178, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 46, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fae8be';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = lerpHex('#2b4b58', '#0d1f2a', duskProgress);
    ctx.beginPath();
    ctx.arc(moonX - 5, moonY - 3, 11.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft warm dusk cloud bands
  ctx.save();
  const cloudAlpha = Math.max(0.08, (1 - duskProgress * 0.7) * 0.34);
  ctx.fillStyle = `rgba(244, 175, 114, ${cloudAlpha.toFixed(3)})`;
  for (let i = 0; i < 6; i++) {
    const cx = ((i * 270 + time * (4 + i * 0.7)) % (viewW + 260)) - 130;
    const cy = horizonY * (0.42 + (i % 3) * 0.18);
    ctx.beginPath();
    ctx.ellipse(cx, cy, 88 + (i % 3) * 32, 13 + (i % 2) * 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Draws the distant archipelago bay and iconic horizon landmarks (Lighthouse, Clocktower, Market Dome, Observatory). */
function drawHorizonSkyline(ctx, viewW, viewH, camera, duskProgress, time) {
  const horizonY = Math.round(viewH * 0.295);
  const parallax = (camera.wx - camera.wy) * 2.2;
  const distSilhouette = lerpHex('#334e59', '#12242e', duskProgress);
  const midSilhouette = lerpHex('#415d67', '#182d38', duskProgress);
  const rimLight = lerpHex('#df9c62', '#8e6c45', duskProgress);

  // Distant bay water band below horizon
  const bayGrad = ctx.createLinearGradient(0, horizonY, 0, horizonY + 115);
  bayGrad.addColorStop(0, lerpHex('#285b69', '#0e2834', duskProgress));
  bayGrad.addColorStop(1, lerpHex('#184856', '#0a212c', duskProgress));
  ctx.fillStyle = bayGrad;
  ctx.fillRect(0, horizonY, viewW, 130);

  // Distant terraced islands
  ctx.fillStyle = distSilhouette;
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 2);
  for (let x = 0; x <= viewW + 40; x += 36) {
    const h = 14 + Math.sin((x + parallax * 0.3) * 0.008) * 11 + Math.cos((x + parallax * 0.2) * 0.022) * 6;
    ctx.lineTo(x, horizonY - h);
  }
  ctx.lineTo(viewW, horizonY + 2);
  ctx.closePath();
  ctx.fill();

  // Midground archipelago ridge with distant city roofs
  ctx.fillStyle = midSilhouette;
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 4);
  for (let x = 0; x <= viewW + 30; x += 28) {
    const step = ((Math.floor((x + parallax * 0.5) / 28) * 17) % 13) + 10;
    ctx.lineTo(x, horizonY - step);
    ctx.lineTo(x + 22, horizonY - step);
  }
  ctx.lineTo(viewW, horizonY + 4);
  ctx.closePath();
  ctx.fill();

  // Helper to anchor four unmistakable horizon landmarks cleanly between the minimap and task card
  const landmarkAnchor = (ratioX) => {
    const shift = Math.max(-45, Math.min(45, -parallax * 0.14));
    return viewW * ratioX + shift;
  };

  // 1. GREAT LIGHTHOUSE (left-of-center horizon, with rotating golden searchlight beam!)
  const lhX = landmarkAnchor(0.26);
  const lhBaseY = horizonY + 2;
  ctx.save();
  // Sweeping beacon cone
  const sweep = Math.sin(time * 0.75) * 0.22;
  const beamLen = viewW * 0.26;
  const beamAlpha = 0.20 + duskProgress * 0.28;
  const beamGrad = ctx.createLinearGradient(lhX, lhBaseY - 76, lhX + beamLen, lhBaseY - 76 + sweep * 90);
  beamGrad.addColorStop(0, `rgba(255, 224, 132, ${beamAlpha.toFixed(3)})`);
  beamGrad.addColorStop(1, 'rgba(255, 224, 132, 0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(lhX, lhBaseY - 76);
  ctx.lineTo(lhX + beamLen, lhBaseY - 108 + sweep * 100);
  ctx.lineTo(lhX + beamLen, lhBaseY - 46 + sweep * 100);
  ctx.closePath();
  ctx.fill();
  // Opposite dim back-beam
  const backGrad = ctx.createLinearGradient(lhX, lhBaseY - 76, lhX - beamLen * 0.55, lhBaseY - 76);
  backGrad.addColorStop(0, `rgba(255, 220, 128, ${(beamAlpha * 0.55).toFixed(3)})`);
  backGrad.addColorStop(1, 'rgba(255, 220, 128, 0)');
  ctx.fillStyle = backGrad;
  ctx.beginPath();
  ctx.moveTo(lhX, lhBaseY - 76);
  ctx.lineTo(lhX - beamLen * 0.55, lhBaseY - 94 - sweep * 40);
  ctx.lineTo(lhX - beamLen * 0.55, lhBaseY - 60 - sweep * 40);
  ctx.closePath();
  ctx.fill();

  // Lighthouse tower body with warm terracotta stripes
  ctx.fillStyle = lerpHex('#6a5b52', '#263943', duskProgress);
  ctx.beginPath();
  ctx.moveTo(lhX - 11, lhBaseY);
  ctx.lineTo(lhX - 6, lhBaseY - 72);
  ctx.lineTo(lhX + 6, lhBaseY - 72);
  ctx.lineTo(lhX + 11, lhBaseY);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = lerpHex('#b8593a', '#4f352f', duskProgress);
  ctx.fillRect(lhX - 8, lhBaseY - 48, 16, 12);
  ctx.fillRect(lhX - 7, lhBaseY - 24, 14, 10);
  // Lantern room & brass cupola
  ctx.fillStyle = '#ffe596';
  ctx.fillRect(lhX - 5, lhBaseY - 82, 10, 10);
  ctx.fillStyle = rimLight;
  ctx.beginPath();
  ctx.moveTo(lhX - 7, lhBaseY - 82);
  ctx.lineTo(lhX, lhBaseY - 94);
  ctx.lineTo(lhX + 7, lhBaseY - 82);
  ctx.closePath();
  ctx.fill();
  // Golden reflection in bay water
  ctx.fillStyle = `rgba(255, 214, 122, ${(0.28 + duskProgress * 0.25).toFixed(2)})`;
  for (let r = 0; r < 6; r++) {
    ctx.fillRect(lhX - 7 + r, lhBaseY + 6 + r * 6, 14 - r * 2, 2);
  }
  ctx.restore();

  // 2. COPPER MARKET DOME (center-left horizon)
  const dmX = landmarkAnchor(0.45);
  const dmBaseY = horizonY + 2;
  ctx.save();
  ctx.fillStyle = lerpHex('#566c6d', '#1c333b', duskProgress);
  ctx.fillRect(dmX - 34, dmBaseY - 26, 68, 26);
  ctx.fillStyle = lerpHex('#4a8277', '#214846', duskProgress);
  ctx.beginPath();
  ctx.arc(dmX, dmBaseY - 26, 30, Math.PI, 0);
  ctx.fill();
  // Dome ribs & golden lantern cupola
  ctx.strokeStyle = rimLight;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(dmX, dmBaseY - 26, 30, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = '#ffd57a';
  ctx.fillRect(dmX - 5, dmBaseY - 62, 10, 7);
  ctx.fillStyle = rimLight;
  ctx.fillRect(dmX - 1.5, dmBaseY - 72, 3, 10);
  // Lit arcade windows
  ctx.fillStyle = '#ffd985';
  for (let w = -22; w <= 22; w += 11) {
    ctx.fillRect(dmX + w - 2, dmBaseY - 17, 4, 8);
  }
  ctx.restore();

  // 3. GRAND OBSERVATORY DOME (center-right horizon — active destination landmark!)
  const obX = landmarkAnchor(0.61);
  const obBaseY = horizonY + 2;
  ctx.save();
  ctx.fillStyle = lerpHex('#5c6c70', '#1d323a', duskProgress);
  ctx.fillRect(obX - 24, obBaseY - 34, 48, 34);
  ctx.fillStyle = lerpHex('#52887d', '#244b4a', duskProgress);
  ctx.beginPath();
  ctx.arc(obX, obBaseY - 34, 22, Math.PI, 0);
  ctx.fill();
  // Telescope slit & blue beacon
  ctx.fillStyle = '#75cce8';
  ctx.fillRect(obX - 2, obBaseY - 56, 4, 22);
  const obGlow = ctx.createRadialGradient(obX, obBaseY - 58, 2, obX, obBaseY - 58, 22);
  obGlow.addColorStop(0, 'rgba(117, 204, 232, 0.78)');
  obGlow.addColorStop(1, 'rgba(117, 204, 232, 0)');
  ctx.fillStyle = obGlow;
  ctx.beginPath();
  ctx.arc(obX, obBaseY - 58, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 4. BRASS CLOCKTOWER (right-of-center horizon)
  const ctX = landmarkAnchor(0.76);
  const ctBaseY = horizonY + 2;
  ctx.save();
  ctx.fillStyle = lerpHex('#5d5853', '#1d2d35', duskProgress);
  ctx.fillRect(ctX - 12, ctBaseY - 76, 24, 76);
  // Steeple spire
  ctx.fillStyle = lerpHex('#46756d', '#1c3e3d', duskProgress);
  ctx.beginPath();
  ctx.moveTo(ctX - 15, ctBaseY - 76);
  ctx.lineTo(ctX, ctBaseY - 106);
  ctx.lineTo(ctX + 15, ctBaseY - 76);
  ctx.closePath();
  ctx.fill();
  // Glowing golden clock dial
  ctx.fillStyle = '#ffe294';
  ctx.beginPath();
  ctx.arc(ctX, ctBaseY - 58, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3a2a1c';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(ctX, ctBaseY - 58);
  ctx.lineTo(ctX, ctBaseY - 64);
  ctx.moveTo(ctX, ctBaseY - 58);
  ctx.lineTo(ctX + 4.5, ctBaseY - 56);
  ctx.stroke();
  // Golden tower reflection in bay
  ctx.fillStyle = `rgba(255, 210, 120, ${(0.22 + duskProgress * 0.22).toFixed(2)})`;
  for (let r = 0; r < 5; r++) {
    ctx.fillRect(ctX - 6 + r, ctBaseY + 8 + r * 6, 12 - r * 2, 2);
  }
  ctx.restore();

  // Subtle horizontal golden shimmer ripples across the distant harbor bay
  ctx.save();
  ctx.fillStyle = `rgba(255, 206, 134, ${(0.16 + (1 - duskProgress) * 0.14).toFixed(3)})`;
  for (let i = 0; i < 24; i++) {
    const rx = ((i * 73 + time * 14) % (viewW + 80)) - 40;
    const ry = horizonY + 8 + (i % 7) * 11;
    const rw = 16 + (i % 4) * 11;
    ctx.fillRect(rx, ry, rw, 1.5);
  }
  ctx.restore();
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

/** Draws one isometric ground/canal/causeway tile with quay walls, tide marks, cobbles, and water reflections. */
function drawGroundTile(ctx, tile, world, tideMeters, camera, viewW, viewH, duskProgress, time) {
  const flooded = isTileFlooded(tile, tideMeters);
  const waterDepth = getWaterDepth(tile, tideMeters);
  const displayElev = flooded ? tideMeters : tile.floorElev;

  const p = worldToScreen(tile.tx + 0.5, tile.ty + 0.5, displayElev, camera, viewW, viewH);
  const m = p.metrics;
  const hw = m.tileW * 0.506;
  const hh = m.tileH * 0.506;

  // Quick offscreen cull
  if (p.x < -m.tileW * 2 || p.x > viewW + m.tileW * 2 || p.y < viewH * 0.21 || p.y > viewH + m.tileH * 5) {
    return null;
  }

  const nightTint = 1 - duskProgress * 0.34;

  if (flooded) {
    // Deep teal harbor water vs translucent shallow flooded street water
    const shallowFactor = Math.max(0, Math.min(1, 1 - (waterDepth - 0.5) / 2.2));
    const baseWater = shallowFactor > 0.35
      ? lerpHex('#1f616f', '#113b47', duskProgress)
      : lerpHex('#154756', '#0a2531', duskProgress);

    traceDiamond(ctx, p.x, p.y, hw, hh);
    ctx.fillStyle = baseWater;
    ctx.fill();

    // Subtle submerged cobble/causeway pattern showing "water remembers every road"!
    if (tile.kind === TILE_KIND.STREET || tile.kind === TILE_KIND.CAUSEWAY || tile.kind === TILE_KIND.PLAZA) {
      ctx.save();
      ctx.globalAlpha = 0.20 + shallowFactor * 0.16;
      traceDiamond(ctx, p.x, p.y, hw * 0.84, hh * 0.84);
      ctx.strokeStyle = tile.kind === TILE_KIND.CAUSEWAY ? '#8ec0b8' : '#75aeb5';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      // Faint submerged flagstone lines
      ctx.beginPath();
      ctx.moveTo(p.x - hw * 0.45, p.y - hh * 0.18);
      ctx.lineTo(p.x + hw * 0.45, p.y + hh * 0.18);
      ctx.moveTo(p.x - hw * 0.45, p.y + hh * 0.18);
      ctx.lineTo(p.x + hw * 0.45, p.y - hh * 0.18);
      ctx.stroke();
      ctx.restore();
    }

    // Check neighboring buildings/lanterns to paint shimmering vertical reflections in flood water!
    const northTile = getTile(world, tile.tx, tile.ty - 1);
    const westTile = getTile(world, tile.tx - 1, tile.ty);
    const eastTile = getTile(world, tile.tx + 1, tile.ty);
    const hasWarmNeighbor =
      (northTile && (northTile.kind === TILE_KIND.BUILDING || northTile.hasLantern || northTile.hasStall)) ||
      (westTile && (westTile.kind === TILE_KIND.BUILDING || westTile.hasLantern || westTile.hasStall)) ||
      (eastTile && (eastTile.kind === TILE_KIND.BUILDING || eastTile.hasLantern));

    if (hasWarmNeighbor) {
      const shimmer = Math.sin(time * 2.4 + tile.tx * 1.3 + tile.ty * 0.9) * 3.5;
      ctx.save();
      traceDiamond(ctx, p.x, p.y, hw * 0.94, hh * 0.94);
      ctx.clip();
      // Inverted terracotta/plaster building reflection streaks
      ctx.fillStyle = `rgba(210, 128, 82, ${(0.18 + duskProgress * 0.10).toFixed(2)})`;
      ctx.fillRect(p.x - hw * 0.55 + shimmer * 0.5, p.y - hh * 0.5, hw * 0.5, hh * 0.9);
      // Shimmering golden lit-window reflection bands
      ctx.fillStyle = `rgba(255, 212, 118, ${(0.24 + duskProgress * 0.28).toFixed(2)})`;
      for (let b = 0; b < 4; b++) {
        const wyOff = -hh * 0.35 + b * (hh * 0.24);
        const wxOff = Math.sin(time * 3.1 + b * 1.8 + tile.tx) * 4;
        ctx.fillRect(p.x - 10 + wxOff, p.y + wyOff, 20 - b * 2, 2.2 * m.zoom);
      }
      ctx.restore();
    }

    // Animated water surface shimmer highlights
    const wave = Math.sin(time * 2.2 + tile.tx * 0.85 + tile.ty * 1.15);
    ctx.strokeStyle = `rgba(176, 224, 226, ${(0.16 + 0.08 * wave).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, 1.2 * m.zoom);
    ctx.beginPath();
    ctx.moveTo(p.x - hw * 0.36 + wave * 3, p.y - hh * 0.08);
    ctx.lineTo(p.x + hw * 0.18 + wave * 3, p.y - hh * 0.08);
    ctx.moveTo(p.x - hw * 0.12 - wave * 2.5, p.y + hh * 0.24);
    ctx.lineTo(p.x + hw * 0.34 - wave * 2.5, p.y + hh * 0.24);
    ctx.stroke();

    // Shoreline foam where flooded tile meets a dry raised quay
    const southTile = getTile(world, tile.tx, tile.ty + 1);
    if (northTile && !isTileFlooded(northTile, tideMeters)) {
      ctx.strokeStyle = 'rgba(235, 240, 226, 0.38)';
      ctx.lineWidth = 1.6 * m.zoom;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - hh);
      ctx.lineTo(p.x + hw, p.y);
      ctx.stroke();
    }
    if (westTile && !isTileFlooded(westTile, tideMeters)) {
      ctx.strokeStyle = 'rgba(235, 240, 226, 0.36)';
      ctx.lineWidth = 1.6 * m.zoom;
      ctx.beginPath();
      ctx.moveTo(p.x - hw, p.y);
      ctx.lineTo(p.x, p.y - hh);
      ctx.stroke();
    }
    if (southTile && !isTileFlooded(southTile, tideMeters)) {
      ctx.strokeStyle = 'rgba(220, 232, 222, 0.25)';
      ctx.lineWidth = 1.2 * m.zoom;
      ctx.beginPath();
      ctx.moveTo(p.x - hw, p.y);
      ctx.lineTo(p.x, p.y + hh);
      ctx.stroke();
    }
  } else {
    // Dry stone street, causeway, terrace, plaza, sluice, or building foundation
    const dropMeters = Math.max(0.55, tile.floorElev - Math.min(tideMeters, tile.floorElev - 0.55));
    const wallPx = Math.min(52 * m.zoom, dropMeters * m.elevPx + 10 * m.zoom);

    let topBase = '#dfd0b3';
    if (tile.kind === TILE_KIND.CAUSEWAY) topBase = '#c9bda4';
    else if (tile.kind === TILE_KIND.PLAZA) topBase = '#e8d9bd';
    else if (tile.kind === TILE_KIND.SLUICE) topBase = '#d6c6a8';
    else if (tile.kind === TILE_KIND.DOCK) topBase = '#c39c6b';
    else if (tile.kind === TILE_KIND.STREET) topBase = '#d8c8aa';

    const topColor = shadeHex(topBase, nightTint);
    const leftWall = shadeHex('#9a8970', nightTint);
    const rightWall = shadeHex('#7a6b56', nightTint);
    const borderColor = shadeHex('#b3a286', nightTint);

    drawIsoBox(ctx, p.x, p.y + wallPx, hw, hh, wallPx, topColor, leftWall, rightWall, borderColor);

    // Mossy damp tide-mark band along lower stone embankment facing canals
    if (wallPx > 14 * m.zoom) {
      const mossH = Math.min(wallPx * 0.36, 10 * m.zoom);
      ctx.fillStyle = `rgba(42, 88, 78, ${(0.52 * nightTint).toFixed(2)})`;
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

    // Paving details: cobble cross-lines, wooden dock planks, or causeway stepping stones
    ctx.save();
    ctx.strokeStyle = `rgba(98, 82, 62, ${(0.28 * nightTint).toFixed(2)})`;
    ctx.lineWidth = 0.9 * m.zoom;
    if (tile.kind === TILE_KIND.DOCK) {
      for (let k = -2; k <= 2; k++) {
        ctx.beginPath();
        ctx.moveTo(p.x - hw * 0.4 + k * 6 * m.zoom, p.y - hh * 0.35 + k * 2.5 * m.zoom);
        ctx.lineTo(p.x + hw * 0.4 + k * 6 * m.zoom, p.y + hh * 0.35 + k * 2.5 * m.zoom);
        ctx.stroke();
      }
    } else if (tile.kind === TILE_KIND.CAUSEWAY) {
      traceDiamond(ctx, p.x, p.y, hw * 0.62, hh * 0.62);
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

/** Draws a multi-story isometric archipelago building with lit windows, terracotta/copper roof, and striped awning. */
function drawIsometricBuilding(ctx, tile, screenPt, duskProgress) {
  const m = screenPt.metrics;
  const hw = m.tileW * 0.44;
  const hh = m.tileH * 0.44;
  const heightPx = tile.buildingHeight * 34 * m.zoom;
  const nightShade = 1 - duskProgress * 0.38;

  const wallTop = shadeHex(tile.wallColor, nightShade);
  const wallLeft = shadeHex(tile.wallColor, nightShade * 0.88);
  const wallRight = shadeHex(tile.wallColor, nightShade * 0.72);
  const strokeCol = `rgba(48, 35, 25, ${(0.42 + duskProgress * 0.15).toFixed(2)})`;

  drawIsoBox(ctx, screenPt.x, screenPt.y, hw, hh, heightPx, wallTop, wallLeft, wallRight, strokeCol);

  // Warm lit arched windows on both visible facades
  const windowGlow = 0.72 + duskProgress * 0.28;
  const stories = Math.max(1, Math.min(4, Math.floor(tile.buildingHeight)));
  const winW = 5.5 * m.zoom;
  const winH = 8.5 * m.zoom;

  for (let s = 0; s < stories; s++) {
    const wyOff = heightPx - (s + 0.65) * (heightPx / (stories + 0.35));
    // Left facade windows (2 per story)
    for (let w = 0; w < 2; w++) {
      const lit = ((tile.windowSeed + s * 5 + w * 3) % 4) !== 0;
      const fx = screenPt.x - hw * (0.68 - w * 0.38);
      const fy = screenPt.y + hh * (0.28 + w * 0.34) - wyOff;
      ctx.fillStyle = lit ? `rgba(255, 214, 120, ${windowGlow.toFixed(2)})` : 'rgba(40, 52, 58, 0.75)';
      ctx.fillRect(fx - winW * 0.5, fy - winH * 0.5, winW, winH);
      if (lit) {
        ctx.fillStyle = 'rgba(255, 245, 200, 0.65)';
        ctx.fillRect(fx - winW * 0.28, fy - winH * 0.32, winW * 0.56, winH * 0.45);
      }
      // Shutter frame
      ctx.strokeStyle = 'rgba(72, 48, 34, 0.75)';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(fx - winW * 0.5, fy - winH * 0.5, winW, winH);
    }
    // Right facade windows
    for (let w = 0; w < 2; w++) {
      const lit = ((tile.windowSeed + s * 7 + w * 5 + 1) % 3) !== 0;
      const fx = screenPt.x + hw * (0.30 + w * 0.38);
      const fy = screenPt.y + hh * (0.62 - w * 0.34) - wyOff;
      ctx.fillStyle = lit ? `rgba(255, 204, 108, ${windowGlow.toFixed(2)})` : 'rgba(34, 45, 52, 0.78)';
      ctx.fillRect(fx - winW * 0.5, fy - winH * 0.5, winW, winH);
      ctx.strokeStyle = 'rgba(65, 42, 28, 0.75)';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(fx - winW * 0.5, fy - winH * 0.5, winW, winH);
    }
  }

  // Timber arched front doorway on ground level
  ctx.fillStyle = shadeHex('#583a27', nightShade);
  const doorX = screenPt.x - hw * 0.45;
  const doorY = screenPt.y + hh * 0.52;
  ctx.beginPath();
  ctx.arc(doorX, doorY - 8 * m.zoom, 4.5 * m.zoom, Math.PI, 0);
  ctx.lineTo(doorX + 4.5 * m.zoom, doorY + 2 * m.zoom);
  ctx.lineTo(doorX - 4.5 * m.zoom, doorY + 2 * m.zoom);
  ctx.closePath();
  ctx.fill();

  // Sloped terracotta roof or oxidized copper dome
  const roofBaseY = screenPt.y - heightPx;
  const roofL = shadeHex(tile.roofColor, nightShade * 0.95);
  const roofR = shadeHex(tile.roofColor, nightShade * 0.74);

  if (tile.roofStyle === 'domed') {
    // Copper cupola dome on parapet
    ctx.fillStyle = shadeHex(tile.trimColor, nightShade * 0.95);
    ctx.beginPath();
    ctx.ellipse(screenPt.x, roofBaseY - 2 * m.zoom, hw * 0.68, hh * 0.78, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 192, 114, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    // Brass finial
    ctx.fillStyle = '#e5b85c';
    ctx.fillRect(screenPt.x - 1.5 * m.zoom, roofBaseY - hh * 1.15, 3 * m.zoom, 10 * m.zoom);
  } else {
    // Pitched hipped terracotta tiled roof
    const peakH = (16 + (tile.windowSeed % 10)) * m.zoom;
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

    // Small terracotta chimney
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

  // Striped cloth street awning overhanging the facade
  if (tile.hasAwning && tile.awningColors) {
    const [colA, colB] = tile.awningColors;
    const side = tile.awningSide === 1 ? 1 : -1;
    const ax = screenPt.x + side * hw * 0.52;
    const ay = screenPt.y + hh * 0.56 - 14 * m.zoom;
    const aw = hw * 0.48;
    const ah = 9 * m.zoom;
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
    // Octagonal stone base + striped tapering lighthouse tower + glass lantern room + sweeping beam
    drawIsoBox(
      ctx,
      screenPt.x,
      screenPt.y,
      hw,
      hh,
      24 * m.zoom,
      shadeHex('#dfd0b3', nightShade),
      shadeHex('#b4a285', nightShade),
      shadeHex('#8d7d64', nightShade),
    );
    const towerBaseY = screenPt.y - 24 * m.zoom;
    const towerH = totalH * 0.88;
    const rBot = 20 * m.zoom;
    const rTop = 11 * m.zoom;

    // Tapered lighthouse shaft with terracotta bands
    for (let band = 0; band < 5; band++) {
      const y0 = towerBaseY - (band / 5) * towerH;
      const y1 = towerBaseY - ((band + 1) / 5) * towerH;
      const w0 = rBot + (rTop - rBot) * (band / 5);
      const w1 = rBot + (rTop - rBot) * ((band + 1) / 5);
      ctx.fillStyle = shadeHex(band % 2 === 0 ? '#f0e2c6' : '#bd5236', nightShade);
      ctx.beginPath();
      ctx.moveTo(screenPt.x - w0, y0);
      ctx.lineTo(screenPt.x + w0, y0);
      ctx.lineTo(screenPt.x + w1, y1);
      ctx.lineTo(screenPt.x - w1, y1);
      ctx.closePath();
      ctx.fill();
    }

    // Gallery rail & bright lantern glass house
    const lanternY = towerBaseY - towerH;
    ctx.fillStyle = '#3c332b';
    ctx.fillRect(screenPt.x - rTop * 1.35, lanternY - 3 * m.zoom, rTop * 2.7, 4 * m.zoom);

    // Sweeping golden lighthouse searchlight beams (dramatic in ?shot=night!)
    const beamAngle = Math.sin(time * 0.65) * 0.28 - 0.12;
    const beamLen = 360 * m.zoom;
    const beamAlpha = 0.24 + duskProgress * 0.34;
    ctx.save();
    ctx.translate(screenPt.x, lanternY - 12 * m.zoom);
    ctx.rotate(beamAngle);
    const bGrad = ctx.createLinearGradient(0, 0, beamLen, 0);
    bGrad.addColorStop(0, `rgba(255, 228, 140, ${beamAlpha.toFixed(3)})`);
    bGrad.addColorStop(1, 'rgba(255, 228, 140, 0)');
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(beamLen, -62 * m.zoom);
    ctx.lineTo(beamLen, 42 * m.zoom);
    ctx.closePath();
    ctx.fill();

    const bGrad2 = ctx.createLinearGradient(0, 0, -beamLen * 0.72, 0);
    bGrad2.addColorStop(0, `rgba(255, 228, 140, ${(beamAlpha * 0.72).toFixed(3)})`);
    bGrad2.addColorStop(1, 'rgba(255, 228, 140, 0)');
    ctx.fillStyle = bGrad2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-beamLen * 0.72, -44 * m.zoom);
    ctx.lineTo(-beamLen * 0.72, 32 * m.zoom);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Glowing lantern chamber + copper roof cone
    ctx.fillStyle = '#fff0ae';
    ctx.fillRect(screenPt.x - rTop * 0.9, lanternY - 21 * m.zoom, rTop * 1.8, 18 * m.zoom);
    ctx.fillStyle = shadeHex('#457b72', nightShade);
    ctx.beginPath();
    ctx.moveTo(screenPt.x - rTop * 1.2, lanternY - 21 * m.zoom);
    ctx.lineTo(screenPt.x, lanternY - 40 * m.zoom);
    ctx.lineTo(screenPt.x + rTop * 1.2, lanternY - 21 * m.zoom);
    ctx.closePath();
    ctx.fill();

    // Radiant golden halo around lighthouse top
    const halo = ctx.createRadialGradient(screenPt.x, lanternY - 12 * m.zoom, 4, screenPt.x, lanternY - 12 * m.zoom, 68 * m.zoom);
    halo.addColorStop(0, 'rgba(255, 236, 152, 0.85)');
    halo.addColorStop(0.4, 'rgba(255, 198, 102, 0.32)');
    halo.addColorStop(1, 'rgba(255, 198, 102, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(screenPt.x, lanternY - 12 * m.zoom, 68 * m.zoom, 0, Math.PI * 2);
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
      totalH * 0.75,
      shadeHex(landmark.color, nightShade),
      shadeHex(landmark.color, nightShade * 0.86),
      shadeHex(landmark.color, nightShade * 0.7),
      'rgba(46, 32, 22, 0.45)',
    );
    const topY = screenPt.y - totalH * 0.75;
    // Glowing clock face
    ctx.fillStyle = '#ffe598';
    ctx.beginPath();
    ctx.arc(screenPt.x - hw * 0.36, topY + 24 * m.zoom, 10 * m.zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b291c';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw * 0.36, topY + 24 * m.zoom);
    ctx.lineTo(screenPt.x - hw * 0.36, topY + 17 * m.zoom);
    ctx.moveTo(screenPt.x - hw * 0.36, topY + 24 * m.zoom);
    ctx.lineTo(screenPt.x - hw * 0.36 + 5 * m.zoom, topY + 26 * m.zoom);
    ctx.stroke();
    // Copper spire
    ctx.fillStyle = shadeHex('#467c72', nightShade);
    ctx.beginPath();
    ctx.moveTo(screenPt.x - hw * 0.88, topY);
    ctx.lineTo(screenPt.x, topY - 46 * m.zoom);
    ctx.lineTo(screenPt.x + hw * 0.88, topY);
    ctx.closePath();
    ctx.fill();
    return;
  }

  // Market Dome / Observatory / Conservatory / Lockhouse
  drawIsoBox(
    ctx,
    screenPt.x,
    screenPt.y,
    hw,
    hh,
    totalH * 0.56,
    shadeHex(landmark.color, nightShade),
    shadeHex(landmark.color, nightShade * 0.88),
    shadeHex(landmark.color, nightShade * 0.72),
    'rgba(46, 32, 22, 0.42)',
  );
  const topY = screenPt.y - totalH * 0.56;
  ctx.fillStyle = shadeHex(landmark.accent, nightShade);
  ctx.beginPath();
  ctx.ellipse(screenPt.x, topY, hw * 0.84, hh * 1.25, 0, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#dfb25c';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Beacon cupola lantern
  ctx.fillStyle = landmark.beaconColor;
  ctx.beginPath();
  ctx.arc(screenPt.x, topY - hh * 1.32, 5.5 * m.zoom, 0, Math.PI * 2);
  ctx.fill();
}

/** Draws an interactive Brass Sluice Gate with rotating waterwheel, churning foam, and meter gauge. */
function drawSluiceGate(ctx, sluice, screenPt, tideSystem, duskProgress, isNearby) {
  const m = screenPt.metrics;
  const nightShade = 1 - duskProgress * 0.3;

  // Twin carved stone lock pillars
  drawIsoBox(
    ctx,
    screenPt.x - 16 * m.zoom,
    screenPt.y + 4 * m.zoom,
    10 * m.zoom,
    6 * m.zoom,
    30 * m.zoom,
    shadeHex('#d6c6a8', nightShade),
    shadeHex('#9e8e74', nightShade),
    shadeHex('#7d6f59', nightShade),
  );
  drawIsoBox(
    ctx,
    screenPt.x + 16 * m.zoom,
    screenPt.y - 4 * m.zoom,
    10 * m.zoom,
    6 * m.zoom,
    30 * m.zoom,
    shadeHex('#d6c6a8', nightShade),
    shadeHex('#9e8e74', nightShade),
    shadeHex('#7d6f59', nightShade),
  );

  // Brass crossbar & rotating spoked tide wheel
  const wheelX = screenPt.x;
  const wheelY = screenPt.y - 16 * m.zoom;
  const wheelR = 16 * m.zoom;

  ctx.save();
  ctx.translate(wheelX, wheelY);
  ctx.strokeStyle = '#d9a446';
  ctx.lineWidth = 3.2 * m.zoom;
  ctx.beginPath();
  ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#8b5c29';
  ctx.lineWidth = 2.0 * m.zoom;
  for (let s = 0; s < 8; s++) {
    const a = sluice.wheelAngle + (s * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * wheelR, Math.sin(a) * wheelR);
    ctx.stroke();
  }
  ctx.fillStyle = '#f2cc72';
  ctx.beginPath();
  ctx.arc(0, 0, 4.5 * m.zoom, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Sluice lantern glow + interactive brass ring if courier is near
  if (isNearby) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 212, 114, 0.85)';
    ctx.lineWidth = 2.2 * m.zoom;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.ellipse(screenPt.x, screenPt.y + 4 * m.zoom, 30 * m.zoom, 15 * m.zoom, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Painted tide gauge post reading current height
  const gx = screenPt.x + 22 * m.zoom;
  const gy = screenPt.y - 4 * m.zoom;
  ctx.fillStyle = '#2d3b42';
  ctx.fillRect(gx - 2.5 * m.zoom, gy - 28 * m.zoom, 5 * m.zoom, 28 * m.zoom);
  ctx.fillStyle = '#f3e5c8';
  for (let tick = 0; tick < 5; tick++) {
    ctx.fillRect(gx - 2.5 * m.zoom, gy - 5 * m.zoom - tick * 5 * m.zoom, 5 * m.zoom, 1.5 * m.zoom);
  }
  // Golden marker at current tide
  const pct = tideSystem.stateIndex / 11;
  ctx.fillStyle = '#ffb952';
  ctx.fillRect(gx - 4 * m.zoom, gy - 4 * m.zoom - pct * 22 * m.zoom, 8 * m.zoom, 3 * m.zoom);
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

/** Draws a striped market stall with wooden counter, crates, and warm hanging lantern. */
function drawMarketStall(ctx, tile, screenPt, duskProgress) {
  const m = screenPt.metrics;
  const nightShade = 1 - duskProgress * 0.32;
  const [colA, colB] = tile.stallColor || ['#b84f34', '#f2e3c6'];
  const sx = screenPt.x;
  const sy = screenPt.y - 2 * m.zoom;

  // Wooden counter + colorful spice/fruit crates
  drawIsoBox(
    ctx,
    sx,
    sy + 3 * m.zoom,
    16 * m.zoom,
    8 * m.zoom,
    9 * m.zoom,
    shadeHex('#9e6c42', nightShade),
    shadeHex('#7d5231', nightShade),
    shadeHex('#643f24', nightShade),
  );
  // Crates of saffron/oranges/cloth
  ctx.fillStyle = shadeHex('#e08a3c', nightShade);
  ctx.fillRect(sx - 8 * m.zoom, sy - 9 * m.zoom, 6 * m.zoom, 4 * m.zoom);
  ctx.fillStyle = shadeHex('#4f8b77', nightShade);
  ctx.fillRect(sx + 1 * m.zoom, sy - 8 * m.zoom, 6 * m.zoom, 4 * m.zoom);

  // Four wooden posts
  ctx.strokeStyle = '#5a3a24';
  ctx.lineWidth = 1.6 * m.zoom;
  const postTop = sy - 23 * m.zoom;
  ctx.beginPath();
  ctx.moveTo(sx - 13 * m.zoom, sy - 4 * m.zoom);
  ctx.lineTo(sx - 13 * m.zoom, postTop);
  ctx.moveTo(sx + 13 * m.zoom, sy - 4 * m.zoom);
  ctx.lineTo(sx + 13 * m.zoom, postTop);
  ctx.stroke();

  // Striped canvas canopy roof
  const stripes = 5;
  const cw = 32 * m.zoom;
  const ch = 12 * m.zoom;
  for (let i = 0; i < stripes; i++) {
    const x0 = sx - cw * 0.5 + (i / stripes) * cw;
    const x1 = sx - cw * 0.5 + ((i + 1) / stripes) * cw;
    ctx.fillStyle = shadeHex(i % 2 === 0 ? colA : colB, nightShade);
    ctx.beginPath();
    ctx.moveTo(x0, postTop - 4 * m.zoom);
    ctx.lineTo(x1, postTop - 4 * m.zoom);
    ctx.lineTo(x1, postTop + ch * 0.55);
    ctx.lineTo(x0, postTop + ch * 0.55);
    ctx.closePath();
    ctx.fill();
  }

  // Hanging brass stall lantern
  ctx.fillStyle = '#ffda82';
  ctx.beginPath();
  ctx.arc(sx, postTop + 6 * m.zoom, 2.8 * m.zoom, 0, Math.PI * 2);
  ctx.fill();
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

/** Draws a wrought-iron street lantern post and registers its warm glow for the lighting pass. */
function drawStreetLantern(ctx, screenPt, color, duskProgress, lanternGlows) {
  const m = screenPt.metrics;
  const x = screenPt.x + 14 * m.zoom;
  const y = screenPt.y;

  ctx.strokeStyle = '#2d2824';
  ctx.lineWidth = 2.0 * m.zoom;
  ctx.beginPath();
  ctx.moveTo(x, y + 2 * m.zoom);
  ctx.lineTo(x, y - 28 * m.zoom);
  ctx.lineTo(x - 6 * m.zoom, y - 28 * m.zoom);
  ctx.stroke();

  const lx = x - 6 * m.zoom;
  const ly = y - 25 * m.zoom;
  ctx.fillStyle = color || '#ffd67a';
  ctx.beginPath();
  ctx.arc(lx, ly, 3.2 * m.zoom, 0, Math.PI * 2);
  ctx.fill();

  lanternGlows.push({
    x: lx,
    y: ly,
    radius: (28 + duskProgress * 28) * m.zoom,
    color: color || '#ffd67a',
    alpha: 0.24 + duskProgress * 0.34,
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
 * Intentionally crafted at large hero foreground scale (occupying >= 1/4 of frame height!)
 * with ornate wooden boat ribs, prow brass lantern, glowing cargo lantern, carved oar,
 * fluttering courier scarf, tall curved brass lantern staff, and shimmering water reflection.
 */
function drawHeroCourierAndBoat(ctx, state, camera, viewW, viewH, duskProgress, time, lanternGlows) {
  const { player, tideSystem, contracts, world } = state;
  const tideMeters = tideSystem.displayMeters;
  const activeLantern = contracts.activeContract ? contracts.activeContract.lantern : null;
  const parcelGlass = activeLantern ? activeLantern.glassColor : '#6bc7e8';
  const parcelFrame = activeLantern ? activeLantern.frameColor : '#d9a84e';

  const heroScale = Math.max(1.05, (viewH / 720) * (state.heroScaleBoost || 1.38));

  // Helper to paint the detailed Lantern Boat at screen coordinates (bx, by)
  const paintLanternBoat = (bx, by, scale, facingRight, bobOffset, withReflection) => {
    const dir = facingRight ? 1 : -1;
    ctx.save();
    ctx.translate(bx, by + bobOffset);

    // Inverted shimmering water reflection beneath the boat!
    if (withReflection) {
      ctx.save();
      ctx.globalAlpha = 0.28 + duskProgress * 0.16;
      ctx.fillStyle = '#102f3a';
      ctx.beginPath();
      ctx.ellipse(0, 26 * scale, 58 * scale, 18 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd67c';
      for (let i = 0; i < 4; i++) {
        const wave = Math.sin(time * 3.1 + i * 1.4) * 5;
        ctx.fillRect(dir * 34 * scale - 10 * scale + wave, 18 * scale + i * 8 * scale, 22 * scale - i * 3 * scale, 2.5 * scale);
      }
      ctx.fillStyle = parcelGlass;
      for (let i = 0; i < 4; i++) {
        const wave = Math.cos(time * 2.8 + i * 1.7) * 5;
        ctx.fillRect(-14 * scale + wave, 22 * scale + i * 7 * scale, 26 * scale - i * 4 * scale, 2.4 * scale);
      }
      ctx.restore();
    }

    // Concentric water ripple rings around hull
    ctx.strokeStyle = 'rgba(210, 236, 232, 0.45)';
    ctx.lineWidth = 1.8 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 12 * scale, 64 * scale, 20 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(210, 236, 232, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 14 * scale, 78 * scale, 25 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Boat outer wooden hull (warm mahogany & brass gunwale)
    ctx.fillStyle = '#5e3922';
    ctx.beginPath();
    ctx.moveTo(-58 * scale * dir, -6 * scale);
    ctx.quadraticCurveTo(-48 * scale * dir, 18 * scale, 0, 20 * scale);
    ctx.quadraticCurveTo(50 * scale * dir, 18 * scale, 64 * scale * dir, -12 * scale);
    ctx.lineTo(48 * scale * dir, -14 * scale);
    ctx.quadraticCurveTo(0, 4 * scale, -46 * scale * dir, -10 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#28170d';
    ctx.lineWidth = 2.0 * scale;
    ctx.stroke();

    // Boat deck interior planks & benches
    ctx.fillStyle = '#8b5c37';
    ctx.beginPath();
    ctx.ellipse(0, -5 * scale, 48 * scale, 12 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d4a149'; // Brass rim trim
    ctx.lineWidth = 2.4 * scale;
    ctx.stroke();

    // Wooden ribs & cross-benches
    ctx.strokeStyle = '#4f301c';
    ctx.lineWidth = 2.0 * scale;
    for (let r = -28; r <= 28; r += 14) {
      ctx.beginPath();
      ctx.moveTo(r * scale, -14 * scale);
      ctx.lineTo(r * scale, 4 * scale);
      ctx.stroke();
    }

    // Stacked brass-bound lantern parcel crate in boat belly
    ctx.fillStyle = '#a46f3f';
    ctx.fillRect(-30 * scale * dir - 9 * scale, -16 * scale, 18 * scale, 13 * scale);
    ctx.strokeStyle = '#dfb158';
    ctx.lineWidth = 1.5 * scale;
    ctx.strokeRect(-30 * scale * dir - 9 * scale, -16 * scale, 18 * scale, 13 * scale);

    // Tall curved brass prow lantern hook + glowing amber prow lantern
    const prowX = 56 * scale * dir;
    const prowY = -12 * scale;
    ctx.strokeStyle = '#dfa94c';
    ctx.lineWidth = 3.0 * scale;
    ctx.beginPath();
    ctx.moveTo(prowX, prowY);
    ctx.quadraticCurveTo(prowX + 12 * scale * dir, prowY - 26 * scale, prowX - 2 * scale * dir, prowY - 34 * scale);
    ctx.stroke();

    // Hanging prow lantern glass
    const plx = prowX - 2 * scale * dir;
    const ply = prowY - 24 * scale;
    ctx.fillStyle = '#ffe088';
    ctx.beginPath();
    ctx.roundRect(plx - 5 * scale, ply - 7 * scale, 10 * scale, 13 * scale, 3 * scale);
    ctx.fill();
    ctx.strokeStyle = '#5a3d1c';
    ctx.lineWidth = 1.4 * scale;
    ctx.stroke();

    lanternGlows.push({
      x: bx + plx,
      y: by + bobOffset + ply,
      radius: (46 + duskProgress * 32) * scale,
      color: '#ffcf70',
      alpha: 0.34 + duskProgress * 0.28,
    });

    // Oar dipping into water (animated when boating)
    const oarSwing = player.inBoat ? Math.sin(player.oarCycle) * 12 * scale : 0;
    ctx.strokeStyle = '#b4804a';
    ctx.lineWidth = 3.2 * scale;
    ctx.beginPath();
    ctx.moveTo(6 * scale * dir, -6 * scale);
    ctx.lineTo(-10 * scale * dir + oarSwing, 26 * scale);
    ctx.stroke();
    ctx.fillStyle = '#8b5d34';
    ctx.beginPath();
    ctx.ellipse(-12 * scale * dir + oarSwing, 28 * scale, 7 * scale, 3.2 * scale, 0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  // Helper to paint the large detailed Lantern Courier figure
  const paintCourierFigure = (cx, cy, scale, facingRight, inBoatMode) => {
    const dir = facingRight ? 1 : -1;
    const stride = inBoatMode ? 0 : Math.sin(player.walkCycle) * 8 * scale;
    const bob = inBoatMode ? 0 : Math.abs(Math.cos(player.walkCycle)) * 3 * scale;
    const scarfWave = Math.sin(time * 3.6 + player.walkCycle * 0.5) * 6 * scale;

    ctx.save();
    ctx.translate(cx, cy - bob);

    if (!inBoatMode) {
      // Ground shadow
      ctx.fillStyle = 'rgba(18, 22, 26, 0.38)';
      ctx.beginPath();
      ctx.ellipse(0, 4 * scale, 20 * scale, 9 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Boots & striding legs
      ctx.strokeStyle = '#33231a';
      ctx.lineWidth = 5.5 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-6 * scale, -24 * scale);
      ctx.lineTo(-8 * scale - stride, 1 * scale);
      ctx.moveTo(6 * scale, -24 * scale);
      ctx.lineTo(8 * scale + stride, 1 * scale);
      ctx.stroke();
    }

    // Long weathered cream-and-teal courier coat with terracotta hem trim
    ctx.fillStyle = '#294c56';
    ctx.beginPath();
    ctx.moveTo(-11 * scale, -66 * scale);
    ctx.lineTo(12 * scale, -66 * scale);
    ctx.lineTo(19 * scale, -18 * scale);
    ctx.lineTo(-18 * scale, -18 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#14262c';
    ctx.lineWidth = 2.0 * scale;
    ctx.stroke();

    // Brass courier belt & leather satchel carrying spare oil flasks
    ctx.fillStyle = '#c88f3d';
    ctx.fillRect(-14 * scale, -44 * scale, 28 * scale, 5 * scale);
    ctx.fillStyle = '#7b4928';
    ctx.beginPath();
    ctx.roundRect(-17 * scale * dir - 5 * scale, -43 * scale, 13 * scale, 15 * scale, 3 * scale);
    ctx.fill();
    ctx.strokeStyle = '#d9a84e';
    ctx.lineWidth = 1.4 * scale;
    ctx.stroke();

    // Fluttering warm saffron/terracotta courier scarf
    ctx.fillStyle = '#cf623a';
    ctx.beginPath();
    ctx.moveTo(-10 * scale, -66 * scale);
    ctx.lineTo(10 * scale, -66 * scale);
    ctx.lineTo(12 * scale, -56 * scale);
    ctx.lineTo(-12 * scale, -56 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-8 * scale * dir, -62 * scale);
    ctx.quadraticCurveTo(-24 * scale * dir, -58 * scale + scarfWave * 0.5, -34 * scale * dir, -48 * scale + scarfWave);
    ctx.lineTo(-27 * scale * dir, -41 * scale + scarfWave);
    ctx.quadraticCurveTo(-18 * scale * dir, -51 * scale + scarfWave * 0.4, -5 * scale * dir, -56 * scale);
    ctx.closePath();
    ctx.fill();

    // Head & wide-brimmed rain/harbor courier hat
    ctx.fillStyle = '#f0cfa8';
    ctx.beginPath();
    ctx.arc(0, -75 * scale, 10 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b281c';
    ctx.lineWidth = 1.6 * scale;
    ctx.stroke();

    // Hat brim + brass lantern badge
    ctx.fillStyle = '#473326';
    ctx.beginPath();
    ctx.ellipse(0, -82 * scale, 19 * scale, 5.5 * scale, -0.06 * dir, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -84 * scale, 11 * scale, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#e5b656';
    ctx.fillRect(-10 * scale, -84 * scale, 20 * scale, 2.8 * scale);

    // Tall curved brass courier lantern staff held forward!
    const staffBaseX = 16 * scale * dir;
    const staffBaseY = -8 * scale;
    const staffTopX = 28 * scale * dir;
    const staffTopY = -114 * scale;

    ctx.strokeStyle = '#d9a446';
    ctx.lineWidth = 3.8 * scale;
    ctx.beginPath();
    ctx.moveTo(staffBaseX, staffBaseY);
    ctx.lineTo(staffTopX, staffTopY + 12 * scale);
    ctx.quadraticCurveTo(staffTopX + 8 * scale * dir, staffTopY - 6 * scale, staffTopX + 20 * scale * dir, staffTopY + 4 * scale);
    ctx.stroke();

    // Forward arm gripping the staff
    ctx.strokeStyle = '#294c56';
    ctx.lineWidth = 6.5 * scale;
    ctx.beginPath();
    ctx.moveTo(8 * scale * dir, -58 * scale);
    ctx.lineTo(22 * scale * dir, -54 * scale);
    ctx.stroke();

    // THE RADIANT PARCEL LANTERN hanging from the staff crook (e.g. Blue Lantern!)
    const swingX = Math.sin(time * 2.8 + player.lanternSwing * 4) * 3.5 * scale;
    const lanX = staffTopX + 20 * scale * dir + swingX;
    const lanY = staffTopY + 21 * scale;

    // Brass chain & cap
    ctx.strokeStyle = parcelFrame;
    ctx.lineWidth = 2.0 * scale;
    ctx.beginPath();
    ctx.moveTo(staffTopX + 20 * scale * dir, staffTopY + 4 * scale);
    ctx.lineTo(lanX, lanY - 12 * scale);
    ctx.stroke();

    // Outer radiant halo around the parcel lantern
    const lanHalo = ctx.createRadialGradient(lanX, lanY, 3 * scale, lanX, lanY, 44 * scale);
    lanHalo.addColorStop(0, parcelGlass);
    lanHalo.addColorStop(0.42, activeLantern ? activeLantern.glowColor : 'rgba(107, 199, 232, 0.5)');
    lanHalo.addColorStop(1, 'rgba(107, 199, 232, 0)');
    ctx.fillStyle = lanHalo;
    ctx.beginPath();
    ctx.arc(lanX, lanY, 44 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Hexagonal brass-framed glass lantern body
    ctx.fillStyle = parcelGlass;
    ctx.beginPath();
    ctx.roundRect(lanX - 9 * scale, lanY - 11 * scale, 18 * scale, 22 * scale, 4 * scale);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.ellipse(lanX, lanY, 4 * scale, 7 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = parcelFrame;
    ctx.lineWidth = 2.4 * scale;
    ctx.strokeRect(lanX - 9 * scale, lanY - 11 * scale, 18 * scale, 22 * scale);
    // Brass crown roof of lantern
    ctx.fillStyle = parcelFrame;
    ctx.beginPath();
    ctx.moveTo(lanX - 11 * scale, lanY - 11 * scale);
    ctx.lineTo(lanX, lanY - 19 * scale);
    ctx.lineTo(lanX + 11 * scale, lanY - 11 * scale);
    ctx.closePath();
    ctx.fill();

    lanternGlows.push({
      x: cx + lanX,
      y: cy - bob + lanY,
      radius: (88 + duskProgress * 45) * scale,
      color: parcelGlass,
      alpha: 0.36 + duskProgress * 0.25,
    });

    ctx.restore();
  };

  const bob = Math.sin(time * 2.4) * 3.0 * heroScale;
  const facingRight = Math.cos(player.facingAngle - Math.PI * 0.25) >= -0.15;

  if (player.inBoat) {
    const pt = worldToScreen(player.wx, player.wy, tideMeters, camera, viewW, viewH);
    paintLanternBoat(pt.x, pt.y, heroScale, facingRight, bob, true);
    paintCourierFigure(pt.x - 4 * heroScale, pt.y - 4 * heroScale + bob, heroScale * 0.94, facingRight, true);
  } else {
    // Draw moored Lantern Boat at its water tile + Courier standing heroically on dry quay
    const boatTile = getTile(world, Math.floor(player.boatWx), Math.floor(player.boatWy));
    const boatElev = boatTile && isTileFlooded(boatTile, tideMeters) ? tideMeters : (boatTile ? boatTile.floorElev : tideMeters);
    const boatPt = worldToScreen(player.boatWx, player.boatWy, boatElev, camera, viewW, viewH);

    const playerTile = getTile(world, Math.floor(player.wx), Math.floor(player.wy));
    const playerElev = playerTile ? Math.max(playerTile.floorElev, tideMeters) : 2.5;
    const playerPt = worldToScreen(player.wx, player.wy, playerElev, camera, viewW, viewH);

    // Painter's depth order between moored boat and courier
    if (player.boatWx + player.boatWy <= player.wx + player.wy) {
      paintLanternBoat(boatPt.x, boatPt.y, heroScale, true, bob, true);
      paintCourierFigure(playerPt.x, playerPt.y, heroScale, facingRight, false);
    } else {
      paintCourierFigure(playerPt.x, playerPt.y, heroScale, facingRight, false);
      paintLanternBoat(boatPt.x, boatPt.y, heroScale, true, bob, true);
    }
  }
}

/** Draws the glowing route line (foot = warm gold dashes, boat = sea-foam wake ribbon) + objective beacon. */
function drawWorldRouteAndObjective(ctx, state, camera, viewW, viewH, time) {
  const { player, tideSystem, contracts, world } = state;
  const route = player.route;
  const tideMeters = tideSystem.displayMeters;

  if (route && route.path.length > 1) {
    ctx.save();
    for (let i = 0; i < route.path.length - 1; i++) {
      const a = route.path[i];
      const b = route.path[i + 1];
      const ta = getTile(world, Math.floor(a.wx), Math.floor(a.wy));
      const tb = getTile(world, Math.floor(b.wx), Math.floor(b.wy));
      const ea = ta ? Math.max(ta.floorElev, tideMeters) + 0.12 : tideMeters + 0.12;
      const eb = tb ? Math.max(tb.floorElev, tideMeters) + 0.12 : tideMeters + 0.12;
      const pa = worldToScreen(a.wx, a.wy, ea, camera, viewW, viewH);
      const pb = worldToScreen(b.wx, b.wy, eb, camera, viewW, viewH);

      if (pa.y < viewH * 0.22 && pb.y < viewH * 0.22) continue;
      const isBoatLeg = b.mode === 'boat';

      ctx.strokeStyle = isBoatLeg ? 'rgba(130, 224, 220, 0.88)' : 'rgba(255, 212, 116, 0.90)';
      ctx.lineWidth = isBoatLeg ? 4.2 : 3.6;
      ctx.setLineDash(isBoatLeg ? [10, 6] : [6, 5]);
      ctx.lineDashOffset = -time * 24;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Clicked manual waypoint brass compass ring
  if (player.waypoint) {
    const wt = getTile(world, Math.floor(player.waypoint.wx), Math.floor(player.waypoint.wy));
    const we = wt ? Math.max(wt.floorElev, tideMeters) + 0.1 : tideMeters + 0.1;
    const wp = worldToScreen(player.waypoint.wx, player.waypoint.wy, we, camera, viewW, viewH);
    const pulse = 1 + Math.sin(time * 5) * 0.18;
    ctx.save();
    ctx.strokeStyle = '#ffda7d';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(wp.x, wp.y, 18 * pulse, 9 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Active delivery/pickup objective beacon pillar in world space
  const obj = getActiveObjectivePlace(contracts);
  if (obj) {
    const ot = getTile(world, obj.tx, obj.ty);
    const oe = ot ? Math.max(ot.floorElev, tideMeters) : 2.0;
    const op = worldToScreen(obj.wx, obj.wy, oe, camera, viewW, viewH);
    if (op.x > -80 && op.x < viewW + 80 && op.y > viewH * 0.22 && op.y < viewH + 80) {
      const glass = contracts.activeContract ? contracts.activeContract.lantern.glassColor : '#6bc7e8';
      const pulse = 0.85 + Math.sin(time * 4.2) * 0.15;
      ctx.save();
      const colGrad = ctx.createLinearGradient(op.x, op.y, op.x, op.y - 120);
      colGrad.addColorStop(0, glass);
      colGrad.addColorStop(1, 'rgba(107, 199, 232, 0)');
      ctx.globalAlpha = 0.45 * pulse;
      ctx.fillStyle = colGrad;
      ctx.fillRect(op.x - 10, op.y - 120, 20, 120);
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = glass;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(op.x, op.y, 22 * pulse, 11 * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/** Draws boat wake chevrons & water splash droplets. */
function drawWakesAndSplashes(ctx, player, tideMeters, camera, viewW, viewH) {
  ctx.save();
  for (let i = 0; i < player.wakeTrail.length; i++) {
    const w = player.wakeTrail[i];
    const alpha = Math.max(0, w.life / w.maxLife);
    const pt = worldToScreen(w.wx, w.wy, tideMeters, camera, viewW, viewH);
    const expand = (1 - alpha) * 26 + 10;
    ctx.strokeStyle = `rgba(218, 240, 236, ${(alpha * 0.48).toFixed(3)})`;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y + 4, expand * 1.4, expand * 0.55, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < player.splashes.length; i++) {
    const s = player.splashes[i];
    const alpha = Math.max(0, s.life / s.maxLife);
    const pt = worldToScreen(s.wx, s.wy, tideMeters + 0.25 * alpha, camera, viewW, viewH);
    ctx.fillStyle = `rgba(232, 244, 240, ${(alpha * 0.78).toFixed(3)})`;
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

  // 2. Distant archipelago horizon with Lighthouse, Market Dome, Observatory & Clocktower
  drawHorizonSkyline(ctx, viewW, viewH, camera, duskProgress, time);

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
        drawables.push({ depth: depth + 0.18, kind: 'stall', tile, pt });
      }
      if (tile.hasTree) {
        drawables.push({ depth: depth + 0.2, kind: 'tree', tile, pt });
      }
      if (tile.hasLantern && tile.kind !== TILE_KIND.BUILDING && tile.kind !== TILE_KIND.LANDMARK) {
        drawables.push({ depth: depth + 0.22, kind: 'lantern', tile, pt });
      }
    }
  }

  // Pass B: Route line, waypoint ring, objective beacon, wakes & splashes over ground/water
  drawWorldRouteAndObjective(ctx, state, camera, viewW, viewH, time);
  drawWakesAndSplashes(ctx, player, tideMeters, camera, viewW, viewH);

  // Add visible moored boats & NPC walkers into the depth-sorted draw queue
  for (let i = 0; i < world.mooredBoats.length; i++) {
    const b = world.mooredBoats[i];
    if (b.tx < minTx || b.tx > maxTx || b.ty < minTy || b.ty > maxTy) continue;
    const tile = getTile(world, b.tx, b.ty);
    if (!tile || !isTileFlooded(tile, tideMeters)) continue;
    const pt = worldToScreen(b.wx, b.wy, tideMeters, camera, viewW, viewH);
    if (pt.y < viewH * 0.23) continue;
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
    if (pt.y < viewH * 0.23) continue;
    drawables.push({ depth: npc.wx + npc.wy + 0.05, kind: 'npc', npc, pt });
  }

  // Insert hero courier & lantern boat into depth queue so bridges/buildings naturally layer around them
  const heroDepth = Math.max(player.wx + player.wy, player.boatWx + player.boatWy) + 0.35;
  drawables.push({ depth: heroDepth, kind: 'hero' });

  drawables.sort((a, b) => a.depth - b.depth);

  // Pass C: Render all depth-sorted 2.5D buildings, landmarks, bridges, stalls, trees, NPCs & hero
  let visibleElementCount = 0;
  for (let i = 0; i < drawables.length; i++) {
    const item = drawables[i];
    visibleElementCount += 1;
    if (item.kind === 'building') {
      drawIsometricBuilding(ctx, item.tile, item.pt, duskProgress);
    } else if (item.kind === 'landmark') {
      drawLandmarkMonument(ctx, item.lm, item.pt, duskProgress, time);
    } else if (item.kind === 'sluice') {
      const nearby = player.nearSluice && player.nearSluice.sluice && player.nearSluice.sluice.id === item.sl.id && player.nearSluice.distance < 4.5;
      drawSluiceGate(ctx, item.sl, item.pt, tideSystem, duskProgress, nearby);
    } else if (item.kind === 'bridge') {
      drawStoneBridge(ctx, item.tile, item.pt, tideMeters, duskProgress);
    } else if (item.kind === 'stall') {
      drawMarketStall(ctx, item.tile, item.pt, duskProgress);
    } else if (item.kind === 'tree') {
      drawTree(ctx, item.tile, item.pt, duskProgress, time);
    } else if (item.kind === 'lantern') {
      drawStreetLantern(ctx, item.pt, item.tile.lanternColor, duskProgress, lanternGlows);
    } else if (item.kind === 'moored_boat') {
      drawMooredBoat(ctx, item.b, item.pt, duskProgress, time, lanternGlows);
    } else if (item.kind === 'npc') {
      drawNpcWalker(ctx, item.npc, item.pt, duskProgress, lanternGlows);
    } else if (item.kind === 'hero') {
      drawHeroCourierAndBoat(ctx, state, camera, viewW, viewH, duskProgress, time, lanternGlows);
    }
  }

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

  // Pass F: Subtle warm harbor twilight vignette around viewport corners
  const vig = ctx.createRadialGradient(
    viewW * 0.5, viewH * 0.52, Math.min(viewW, viewH) * 0.36,
    viewW * 0.5, viewH * 0.52, Math.max(viewW, viewH) * 0.78,
  );
  vig.addColorStop(0, 'rgba(10, 24, 30, 0)');
  vig.addColorStop(1, `rgba(9, 22, 29, ${(0.28 + duskProgress * 0.16).toFixed(2)})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, viewW, viewH);

  state.lastVisibleElementCount = visibleElementCount;
}
