// Brass-and-parchment nautical HUD renderer for "When the Tide Rewrites the Map".
// Draws all interface panels directly on canvas (no generic HTML form controls or neon pills):
// top title + strange law + world magnitude bar, HUGE tide consequence banner (largest text),
// corner minimap with route & tide tinting, active task card, sluice decision card,
// contract completion ledger, full 36-quarter map overlay (M), and bottom controls hint.

import { MAP_SIZE, QUARTER_GRID, QUARTER_SIZE, TILE_KIND, WORLD_STATS, getTile } from './world-generator.js';
import {
  STRANGE_LAW_TEXT,
  TIDE_STATES,
  formatTideMetersShort,
  isTileFlooded,
} from './tide-system.js';
import { formatDuskClock, getActiveObjectivePlace, getTaskCardHeadline } from './contracts.js';

const FONT_SERIF = 'Georgia, "Palatino Linotype", "Book Antiqua", serif';
const FONT_MONO = '"Courier New", Courier, monospace';

/** Draws a crafted nautical parchment or deep-slate panel with brass double border and corner rivets. */
function drawNauticalPanel(ctx, x, y, w, h, variant = 'parchment') {
  ctx.save();
  // Soft drop shadow
  ctx.fillStyle = 'rgba(8, 18, 24, 0.42)';
  ctx.fillRect(x + 3, y + 4, w, h);

  if (variant === 'parchment') {
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#f5ead4');
    grad.addColorStop(1, '#e8d7b6');
    ctx.fillStyle = grad;
  } else if (variant === 'banner') {
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, '#18303b');
    grad.addColorStop(1, '#10222b');
    ctx.fillStyle = grad;
  } else {
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, 'rgba(18, 37, 46, 0.94)');
    grad.addColorStop(1, 'rgba(13, 28, 36, 0.94)');
    ctx.fillStyle = grad;
  }
  ctx.fillRect(x, y, w, h);

  // Outer brass frame
  ctx.strokeStyle = variant === 'parchment' ? '#8c6633' : '#cfa04c';
  ctx.lineWidth = 2.0;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  // Inner hairline cartography border
  ctx.strokeStyle = variant === 'parchment' ? 'rgba(140, 102, 51, 0.45)' : 'rgba(226, 185, 105, 0.42)';
  ctx.lineWidth = 1.0;
  ctx.strokeRect(x + 4.5, y + 4.5, w - 9, h - 9);

  // Four corner brass rivets
  const rivets = [
    [x + 7, y + 7],
    [x + w - 7, y + 7],
    [x + 7, y + h - 7],
    [x + w - 7, y + h - 7],
  ];
  ctx.fillStyle = variant === 'parchment' ? '#a67b3c' : '#e0b35a';
  for (let i = 0; i < rivets.length; i++) {
    ctx.beginPath();
    ctx.arc(rivets[i][0], rivets[i][1], 2.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Word-wraps text cleanly to fit `maxWidth` and returns array of lines. */
function wrapTextLines(ctx, text, maxWidth) {
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = words[i];
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Draws the top header strip with Game Title, World Magnitude counts, and the Strange Law. */
function drawTopHeaderStrip(ctx, viewW) {
  const h = 42;
  ctx.save();
  ctx.fillStyle = 'rgba(13, 28, 36, 0.90)';
  ctx.fillRect(0, 0, viewW, h);
  ctx.fillStyle = '#c89946';
  ctx.fillRect(0, h - 1.5, viewW, 1.5);

  // Game title left
  ctx.font = `700 14px ${FONT_SERIF}`;
  ctx.fillStyle = '#f7ecd6';
  ctx.textBaseline = 'top';
  ctx.fillText('WHEN THE TIDE REWRITES THE MAP', 16, 5);

  // Generator magnitude right
  const magText =
    `${WORLD_STATS.quarters} Quarters · ${WORLD_STATS.totalPlaces.toLocaleString('en-US')} Places · ` +
    `${WORLD_STATS.landmarks} Landmarks · ${WORLD_STATS.contracts} Contracts · ${WORLD_STATS.tideStates} Tides`;
  ctx.font = `600 11.5px ${FONT_MONO}`;
  ctx.fillStyle = '#e5bc6c';
  const magW = ctx.measureText(magText).width;
  ctx.fillText(magText, viewW - magW - 16, 7);

  // Strange law centered / left beneath title
  ctx.font = `italic 12px ${FONT_SERIF}`;
  ctx.fillStyle = '#e8d7b8';
  ctx.fillText(`“${STRANGE_LAW_TEXT}”`, 16, 23);
  ctx.restore();
}

/**
 * Draws the HUGE TIDE CONSEQUENCE BANNER — guaranteed to be the LARGEST text on screen!
 * Positioned cleanly in upper-center between the minimap and task card.
 */
function drawTideConsequenceBanner(ctx, tideSystem, viewW) {
  const banner = tideSystem.banner;
  if (!banner) return;

  const sideMargin = viewW >= 1180 ? 256 : Math.min(220, viewW * 0.20);
  const bw = Math.max(460, Math.min(744, viewW - sideMargin * 2));
  const bh = 68;
  const bx = Math.round((viewW - bw) * 0.5);
  const by = 46;

  drawNauticalPanel(ctx, bx, by, bw, bh, 'banner');

  // Subtle brass heraldic side notches
  ctx.save();
  ctx.fillStyle = '#d6a44b';
  ctx.fillRect(bx + 12, by + 11, 4, bh - 22);
  ctx.fillRect(bx + bw - 16, by + 11, 4, bh - 22);

  // Tide meter medallion on left of banner
  const meterStr = formatTideMetersShort(banner.meters);
  const badgeX = bx + 24;
  const badgeY = by + 11;
  const badgeW = 66;
  const badgeH = 46;
  ctx.fillStyle = banner.rising ? '#1b6478' : '#945633';
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.strokeStyle = '#e5ba62';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(badgeX, badgeY, badgeW, badgeH);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 10px ${FONT_MONO}`;
  ctx.fillStyle = '#f5e4c6';
  ctx.fillText(banner.rising ? 'TIDE ▲' : 'TIDE ▼', badgeX + badgeW * 0.5, badgeY + 12);
  ctx.font = `700 18px ${FONT_SERIF}`;
  ctx.fillStyle = '#ffe290';
  ctx.fillText(meterStr, badgeX + badgeW * 0.5, badgeY + 32);

  // LARGEST TEXT ON SCREEN: Tide Consequence Headline (auto-fitted from 34px down only if viewport is narrow)
  const textAreaX = badgeX + badgeW + 12;
  const textAreaW = bw - (textAreaX - bx) - 22;
  let fontSize = viewW >= 1200 ? 34 : 26;
  ctx.font = `700 ${fontSize}px ${FONT_SERIF}`;
  while (fontSize > 20 && ctx.measureText(banner.headline).width > textAreaW) {
    fontSize -= 1;
    ctx.font = `700 ${fontSize}px ${FONT_SERIF}`;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const textCenterX = textAreaX + textAreaW * 0.5;
  ctx.fillStyle = 'rgba(6, 14, 18, 0.85)';
  ctx.fillText(banner.headline, textCenterX + 1.5, by + 27.5);
  ctx.fillStyle = '#fff3d4';
  ctx.fillText(banner.headline, textCenterX, by + 26);

  // Consequence subline
  ctx.font = `italic 12.5px ${FONT_SERIF}`;
  ctx.fillStyle = '#ecc678';
  const sub = banner.subline.length > 84 ? `${banner.subline.slice(0, 81)}…` : banner.subline;
  ctx.fillText(sub, textCenterX, by + 52);
  ctx.restore();
}

/** Computes fraction of traversable streets/causeways flooded inside one quarter at `tideMeters`. */
function getQuarterFloodRatio(world, quarter, tideMeters) {
  let flooded = 0;
  let total = 0;
  for (let ly = 1; ly < quarter.size; ly++) {
    for (let lx = 1; lx < quarter.size; lx++) {
      const tile = getTile(world, quarter.x0 + lx, quarter.y0 + ly);
      if (!tile || tile.kind === TILE_KIND.BUILDING || tile.kind === TILE_KIND.LANDMARK) continue;
      total += 1;
      if (isTileFlooded(tile, tideMeters)) flooded += 1;
    }
  }
  return total > 0 ? flooded / total : 0;
}

/** Draws the compact corner minimap matching live world tide flooding, quarters, landmarks, route, player & objective. */
function drawCornerMinimap(ctx, state, hudRegions, time) {
  const { world, tideSystem, player, contracts } = state;
  const mx = 14;
  const my = 48;
  const mw = 172;
  const mh = 174;

  drawNauticalPanel(ctx, mx, my, mw, mh, 'parchment');

  // Header
  ctx.save();
  ctx.font = `700 10px ${FONT_MONO}`;
  ctx.fillStyle = '#47311b';
  ctx.textBaseline = 'top';
  ctx.fillText('TIDE CHART', mx + 11, my + 9);
  ctx.fillStyle = '#7c572b';
  ctx.fillText('[M] MAP', mx + mw - 53, my + 9);

  // Map canvas box
  const mapX = mx + 11;
  const mapY = my + 24;
  const mapW = mw - 22; // 150px
  const mapH = 124;
  const cellW = mapW / MAP_SIZE;
  const cellH = mapH / MAP_SIZE;
  const tideMeters = tideSystem.targetMeters;

  // Background deep harbor water
  ctx.fillStyle = '#0f4c62';
  ctx.fillRect(mapX, mapY, mapW, mapH);

  // Rasterize 84x84 world accurately at current tide with vibrant blue flood contrast
  for (let ty = 0; ty < MAP_SIZE; ty++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const tile = getTile(world, tx, ty);
      if (!tile) continue;
      const flooded = isTileFlooded(tile, tideMeters);
      if (tile.kind === TILE_KIND.BUILDING || tile.kind === TILE_KIND.LANDMARK) {
        ctx.fillStyle = tile.kind === TILE_KIND.LANDMARK ? '#c24d30' : '#c9996d';
      } else if (flooded) {
        ctx.fillStyle = tile.kind === TILE_KIND.CANAL ? '#0f4c62' : '#248db0';
      } else {
        ctx.fillStyle = tile.kind === TILE_KIND.CAUSEWAY ? '#f0e0ba' : '#e8d7b2';
      }
      ctx.fillRect(mapX + tx * cellW, mapY + ty * cellH, Math.ceil(cellW), Math.ceil(cellH));
    }
  }

  // Subtle cerulean flood tint on quarters whose streets are flooded so flood zones read blue at a glance
  for (let qi = 0; qi < world.quarters.length; qi++) {
    const q = world.quarters[qi];
    if (getQuarterFloodRatio(world, q, tideMeters) >= 0.42) {
      ctx.fillStyle = 'rgba(30, 140, 182, 0.24)';
      ctx.fillRect(mapX + q.x0 * cellW, mapY + q.y0 * cellH, q.size * cellW, q.size * cellH);
    }
  }

  // Quarter grid hairlines (6x6 = 36 quarters)
  ctx.strokeStyle = 'rgba(72, 48, 24, 0.38)';
  ctx.lineWidth = 0.8;
  for (let g = 1; g < QUARTER_GRID; g++) {
    const gx = mapX + g * QUARTER_SIZE * cellW;
    const gy = mapY + g * QUARTER_SIZE * cellH;
    ctx.beginPath();
    ctx.moveTo(gx, mapY);
    ctx.lineTo(gx, mapY + mapH);
    ctx.moveTo(mapX, gy);
    ctx.lineTo(mapX + mapW, gy);
    ctx.stroke();
  }

  // Landmark golden diamonds (48 landmarks)
  ctx.fillStyle = '#f8c858';
  for (let i = 0; i < world.landmarks.length; i++) {
    const lm = world.landmarks[i];
    const lx = mapX + lm.wx * cellW;
    const ly = mapY + lm.wy * cellH;
    ctx.fillRect(lx - 1.3, ly - 1.3, 2.6, 2.6);
  }

  // Active route line drawn prominently on minimap (dark casing + bright boat/foot colors)
  if (player.route && player.route.path.length > 1) {
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.lineWidth = pass === 0 ? 4.2 : 2.3;
      for (let i = 0; i < player.route.path.length - 1; i++) {
        const a = player.route.path[i];
        const b = player.route.path[i + 1];
        ctx.strokeStyle = pass === 0 ? 'rgba(10, 26, 36, 0.85)' : (b.mode === 'boat' ? '#6ef7f0' : '#ffe066');
        ctx.beginPath();
        ctx.moveTo(mapX + a.wx * cellW, mapY + a.wy * cellH);
        ctx.lineTo(mapX + b.wx * cellW, mapY + b.wy * cellH);
        ctx.stroke();
      }
    }
  }

  // Objective beacon dot
  const obj = getActiveObjectivePlace(contracts);
  if (obj) {
    const ox = mapX + obj.wx * cellW;
    const oy = mapY + obj.wy * cellH;
    const pulse = 3.4 + Math.sin(time * 4.5) * 1.2;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(ox, oy, pulse + 1.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = contracts.activeContract ? contracts.activeContract.lantern.glassColor : '#6bc7e8';
    ctx.beginPath();
    ctx.arc(ox, oy, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Player courier dot
  const px = mapX + player.wx * cellW;
  const py = mapY + player.wy * cellH;
  ctx.fillStyle = '#24170c';
  ctx.beginPath();
  ctx.arc(px, py, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffcf5c';
  ctx.beginPath();
  ctx.arc(px, py, 3.0, 0, Math.PI * 2);
  ctx.fill();

  // Inner brass bezel around minimap
  ctx.strokeStyle = '#7e5a2c';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(mapX, mapY, mapW, mapH);

  // Footer: current quarter name
  ctx.font = `700 11px ${FONT_SERIF}`;
  ctx.fillStyle = '#3f2a15';
  const qName = player.currentQuarter ? player.currentQuarter.name : 'Saffron Market';
  ctx.fillText(qName, mx + 11, my + 153);
  ctx.restore();

  hudRegions.minimap = { x: mapX, y: mapY, w: mapW, h: mapH };
}

/** Draws the top-right parchment Task Card ("Deliver the blue lantern to Observatory Steps — 2:41 to dusk"). */
function drawTaskCard(ctx, state, viewW) {
  const { contracts, player, tideSystem } = state;
  const cw = 238;
  const ch = 172;
  const cx = viewW - cw - 14;
  const cy = 48;

  drawNauticalPanel(ctx, cx, cy, cw, ch, 'parchment');

  ctx.save();
  const active = contracts.activeContract;
  const lantern = active ? active.lantern : { glassColor: '#6bc7e8', frameColor: '#d9a84e', title: 'Blue Lantern' };

  // Painted mini lantern emblem in top-left of card
  const ix = cx + 24;
  const iy = cy + 26;
  ctx.fillStyle = lantern.glassColor;
  ctx.beginPath();
  ctx.arc(ix, iy, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#6f4c22';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.beginPath();
  ctx.arc(ix - 3, iy - 3, 3.0, 0, Math.PI * 2);
  ctx.fill();

  // Header label
  ctx.textBaseline = 'top';
  ctx.font = `700 10px ${FONT_MONO}`;
  ctx.fillStyle = '#7b5528';
  ctx.fillText(contracts.phase === 'pickup' ? 'LANTERN PICKUP' : 'ACTIVE DELIVERY', cx + 40, cy + 11);

  // Dusk timer pill in warm terracotta/ink
  const clockStr = formatDuskClock(contracts.duskRemaining);
  ctx.font = `700 13.5px ${FONT_MONO}`;
  ctx.fillStyle = contracts.duskRemaining < 40 ? '#a83324' : '#1d515e';
  ctx.fillText(`${clockStr} dusk`, cx + cw - 84, cy + 10);

  // Contract Headline
  const headline = getTaskCardHeadline(contracts);
  ctx.font = `700 12.8px ${FONT_SERIF}`;
  ctx.fillStyle = '#261a0e';
  const lines = wrapTextLines(ctx, headline, cw - 52);
  for (let i = 0; i < Math.min(3, lines.length); i++) {
    ctx.fillText(lines[i], cx + 40, cy + 27 + i * 15);
  }

  // Dusk progress bar
  const barX = cx + 13;
  const barY = cy + 77;
  const barW = cw - 26;
  const barH = 7;
  ctx.fillStyle = '#cbb793';
  ctx.fillRect(barX, barY, barW, barH);
  const remFrac = Math.max(0, Math.min(1, contracts.duskRemaining / contracts.duskTotal));
  const barGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
  barGrad.addColorStop(0, '#c8643a');
  barGrad.addColorStop(1, '#e8b64e');
  ctx.fillStyle = barGrad;
  ctx.fillRect(barX, barY, barW * remFrac, barH);
  ctx.strokeStyle = '#7e5c2d';
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, barY, barW, barH);

  // Delivery stats strip
  ctx.font = `700 11px ${FONT_MONO}`;
  ctx.fillStyle = '#3b2816';
  ctx.fillText(`DELIVERIES ${contracts.completedCount}/${contracts.targetDeliveries}`, cx + 13, cy + 90);
  ctx.fillText(`STREAK x${contracts.streak}`, cx + cw - 78, cy + 90);
  ctx.fillStyle = '#6c4922';
  ctx.fillText(`SCORE ${contracts.score.toLocaleString('en-US')}`, cx + 13, cy + 105);
  ctx.fillText(`TIDE ${formatTideMetersShort(tideSystem.targetMeters)}`, cx + cw - 78, cy + 105);

  // Stance / Boat mode brass badge at bottom of card
  const modeY = cy + 125;
  ctx.fillStyle = player.inBoat ? '#175a6c' : '#5e4429';
  ctx.fillRect(cx + 11, modeY, cw - 22, 35);
  ctx.strokeStyle = '#d1a34b';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(cx + 11, modeY, cw - 22, 35);

  ctx.font = `700 11.5px ${FONT_MONO}`;
  ctx.fillStyle = '#fceec8';
  ctx.fillText(player.inBoat ? 'LANTERN BOAT · CANAL MODE' : 'ON FOOT · DRY QUAY MODE', cx + 18, modeY + 5);
  ctx.font = `10.8px ${FONT_SERIF}`;
  ctx.fillStyle = '#e8ce96';
  const toggleHint = player.canToggleBoat
    ? (player.inBoat ? '[F] Step ashore onto dry quay' : '[F] Board moored lantern boat')
    : (player.inBoat ? 'Steer to dry quay to dismount' : 'Walk to canal edge to launch boat');
  ctx.fillText(toggleHint, cx + 18, modeY + 19);
  ctx.restore();
}

/** Draws the bottom-right Sluice Decision Card offering Raise / Lower / Hold tide choices with route consequences. */
function drawSluiceDecisionCard(ctx, state, viewW, viewH, hudRegions, pointer) {
  const { tideSystem, player } = state;
  const cw = 286;
  const ch = 198;
  const cx = viewW - cw - 14;
  const cy = viewH - ch - 34;

  drawNauticalPanel(ctx, cx, cy, cw, ch, 'parchment');
  hudRegions.decisions = [];

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = `700 10.2px ${FONT_MONO}`;
  ctx.fillStyle = '#7c5426';
  const gateName = player.nearSluice && player.nearSluice.sluice
    ? player.nearSluice.sluice.name.toUpperCase()
    : 'SLUICE GATE';
  const headerStr = `SLUICE · ${gateName}`;
  ctx.fillText(headerStr.length > 34 ? `${headerStr.slice(0, 33)}…` : headerStr, cx + 13, cy + 10);

  ctx.font = `700 14px ${FONT_SERIF}`;
  ctx.fillStyle = '#23180d';
  ctx.fillText(`Tide Choice (${formatTideMetersShort(tideSystem.targetMeters)} · ${tideSystem.stateName})`, cx + 13, cy + 25);

  const options = tideSystem.decisionOptions || [];
  const rowStartY = cy + 48;
  const rowH = 44;
  const rowGap = 5;

  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    const rx = cx + 11;
    const ry = rowStartY + i * (rowH + rowGap);
    const rw = cw - 22;
    const hovered =
      pointer && pointer.inside &&
      pointer.x >= rx && pointer.x <= rx + rw &&
      pointer.y >= ry && pointer.y <= ry + rowH;

    // Crafted brass-bordered option strip
    ctx.fillStyle = !opt.enabled
      ? 'rgba(180, 166, 142, 0.45)'
      : hovered
        ? '#fff5df'
        : opt.id === 'raise'
          ? 'rgba(24, 96, 114, 0.14)'
          : opt.id === 'lower'
            ? 'rgba(168, 92, 52, 0.14)'
            : 'rgba(110, 88, 56, 0.10)';
    ctx.fillRect(rx, ry, rw, rowH);
    ctx.strokeStyle = hovered ? '#c78c2e' : '#94703c';
    ctx.lineWidth = hovered ? 1.8 : 1.1;
    ctx.strokeRect(rx, ry, rw, rowH);

    // Key square badge [E] / [Q] / [H]
    ctx.fillStyle = opt.id === 'raise' ? '#175a6c' : opt.id === 'lower' ? '#8c492e' : '#584733';
    ctx.fillRect(rx + 5, ry + 6, 25, 32);
    ctx.strokeStyle = '#dfaf54';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx + 5, ry + 6, 25, 32);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 13.5px ${FONT_MONO}`;
    ctx.fillStyle = '#fff0cb';
    ctx.fillText(opt.key, rx + 17.5, ry + 22);

    // Action title & consequence text
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `700 12px ${FONT_MONO}`;
    ctx.fillStyle = opt.enabled ? '#23170c' : '#7b6c58';
    ctx.fillText(opt.actionLabel, rx + 37, ry + 5);

    ctx.font = `11px ${FONT_SERIF}`;
    ctx.fillStyle = '#47341e';
    const consLines = wrapTextLines(ctx, opt.consequence, rw - 44);
    ctx.fillText(consLines[0] || '', rx + 37, ry + 21);
    if (consLines[1]) {
      ctx.fillText(consLines[1], rx + 37, ry + 32);
    }

    hudRegions.decisions.push({ id: opt.id, x: rx, y: ry, w: rw, h: rowH, enabled: opt.enabled });
  }
  ctx.restore();
}

/** Draws the parchment Contract Complete card (shown after a delivery & featured in ?shot=night). */
function drawContractCompleteCard(ctx, contracts, viewH) {
  const card = contracts.completionCard;
  if (!card) return;

  const cw = 336;
  const ch = 154;
  const cx = 18;
  const cy = viewH - ch - 40;

  drawNauticalPanel(ctx, cx, cy, cw, ch, 'parchment');

  ctx.save();
  // Wax & brass seal badge
  ctx.fillStyle = '#a4432b';
  ctx.beginPath();
  ctx.arc(cx + 32, cy + 36, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e5b75a';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#fff0c8';
  ctx.font = `700 15px ${FONT_SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', cx + 32, cy + 36);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `700 11px ${FONT_MONO}`;
  ctx.fillStyle = '#8b4628';
  ctx.fillText('CONTRACT COMPLETE · NIGHT LEDGER', cx + 58, cy + 14);

  ctx.font = `700 16px ${FONT_SERIF}`;
  ctx.fillStyle = '#22160b';
  ctx.fillText(card.title, cx + 58, cy + 30);

  ctx.font = `italic 13px ${FONT_SERIF}`;
  ctx.fillStyle = '#4e3820';
  ctx.fillText(`Delivered to ${card.placeName} (${card.quarterName})`, cx + 18, cy + 62);

  // Brass divider
  ctx.fillStyle = 'rgba(138, 102, 52, 0.45)';
  ctx.fillRect(cx + 16, cy + 86, cw - 32, 1.5);

  // Rewards & progress row
  ctx.font = `700 12.5px ${FONT_MONO}`;
  ctx.fillStyle = '#1e5460';
  ctx.fillText(`REWARD +${card.reward}`, cx + 18, cy + 96);
  ctx.fillStyle = '#8d4d2a';
  ctx.fillText(`DUSK OIL +${card.bonusTime}s`, cx + 128, cy + 96);
  ctx.fillStyle = '#3f2b16';
  ctx.fillText(`STREAK x${card.streak}`, cx + 242, cy + 96);

  // Progress bar toward 7 deliveries
  ctx.fillStyle = '#362514';
  ctx.font = `700 12px ${FONT_SERIF}`;
  ctx.fillText(
    `Night Progress: ${card.deliveriesDone} of ${card.deliveriesTarget} lanterns lit before full dark`,
    cx + 18,
    cy + 122,
  );
  ctx.restore();
}

/** Draws the expansive Full Map Overlay (M key & ?shot=map) with all 36 quarter names, tide overlay, 48 landmarks, and route. */
function drawFullMapOverlay(ctx, state, viewW, viewH, hudRegions, time) {
  const { world, tideSystem, player, contracts } = state;
  const padX = Math.max(36, Math.round(viewW * 0.045));
  const padY = 52;
  const mw = viewW - padX * 2;
  const mh = viewH - padY - 38;

  // Softly dim live city behind map so archipelago context still peeks around edges
  ctx.save();
  ctx.fillStyle = 'rgba(10, 22, 29, 0.62)';
  ctx.fillRect(0, 42, viewW, viewH - 42);
  ctx.restore();

  drawNauticalPanel(ctx, padX, padY, mw, mh, 'parchment');

  const tideMeters = tideSystem.targetMeters;
  const sidePanelW = 248;
  const chartX = padX + 20;
  const chartY = padY + 54;
  const chartW = mw - sidePanelW - 44;
  const chartH = mh - 78;
  const cellW = chartW / MAP_SIZE;
  const cellH = chartH / MAP_SIZE;

  ctx.save();
  // Map title & tide state header
  ctx.textBaseline = 'top';
  ctx.font = `700 22px ${FONT_SERIF}`;
  ctx.fillStyle = '#23170c';
  ctx.fillText('GRAND ARCHIPELAGO TIDE CHART — 36 QUARTERS', chartX, padY + 14);

  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.fillStyle = '#1b5563';
  ctx.fillText(
    `TIDE ${formatTideMetersShort(tideMeters)} (${tideSystem.stateName.toUpperCase()}) · CLICK ANY STREET OR CANAL TO PLOT ROUTE · [M] CLOSE`,
    chartX,
    padY + 38,
  );

  // Precompute flooded-quarter flags so flooded quarters read unmistakably BLUE at a glance!
  const quarterFloodFlags = world.quarters.map((q) => getQuarterFloodRatio(world, q, tideMeters) >= 0.40);

  // Rasterize 84x84 archipelago with vivid blue flooded-quarter contrast!
  ctx.fillStyle = '#0e4960';
  ctx.fillRect(chartX, chartY, chartW, chartH);

  for (let ty = 0; ty < MAP_SIZE; ty++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const tile = getTile(world, tx, ty);
      if (!tile) continue;
      const flooded = isTileFlooded(tile, tideMeters);
      const floodsNextStep = !flooded && isTileFlooded(tile, tideMeters + 0.5);
      const inFloodedQuarter = quarterFloodFlags[tile.quarterIndex];

      if (tile.kind === TILE_KIND.BUILDING) {
        // Flooded-quarter rooftops take a cool slate-blue cartographic cast while dry ridges stay warm terracotta!
        ctx.fillStyle = inFloodedQuarter ? '#628d9e' : '#c68d5e';
      } else if (tile.kind === TILE_KIND.LANDMARK) {
        ctx.fillStyle = '#c44a2c';
      } else if (flooded) {
        ctx.fillStyle = tile.kind === TILE_KIND.CANAL ? '#0e4d65' : '#2590b5';
      } else if (floodsNextStep) {
        // Tidal wash preview band showing exactly what floods on next +0.5m raise!
        ctx.fillStyle = '#6dbcb4';
      } else {
        ctx.fillStyle = tile.kind === TILE_KIND.CAUSEWAY ? '#f6e7c4' : '#eddcb6';
      }
      ctx.fillRect(chartX + tx * cellW, chartY + ty * cellH, Math.ceil(cellW), Math.ceil(cellH));
    }
  }

  // Translucent cerulean flood overlay wash + blue border over flooded quarters!
  for (let qi = 0; qi < world.quarters.length; qi++) {
    if (!quarterFloodFlags[qi]) continue;
    const q = world.quarters[qi];
    const qx0 = chartX + q.x0 * cellW;
    const qy0 = chartY + q.y0 * cellH;
    const qw = q.size * cellW;
    const qh = q.size * cellH;
    ctx.fillStyle = 'rgba(28, 146, 192, 0.28)';
    ctx.fillRect(qx0, qy0, qw, qh);
    ctx.strokeStyle = 'rgba(128, 224, 248, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(qx0 + 1, qy0 + 1, qw - 2, qh - 2);
  }

  // Quarter borders (6x6 = 36 quarters)
  ctx.strokeStyle = 'rgba(56, 38, 18, 0.58)';
  ctx.lineWidth = 1.2;
  for (let g = 0; g <= QUARTER_GRID; g++) {
    const gx = chartX + g * QUARTER_SIZE * cellW;
    const gy = chartY + g * QUARTER_SIZE * cellH;
    ctx.beginPath();
    ctx.moveTo(gx, chartY);
    ctx.lineTo(gx, chartY + chartH);
    ctx.moveTo(chartX, gy);
    ctx.lineTo(chartX + chartW, gy);
    ctx.stroke();
  }

  // 48 Landmark brass diamonds
  for (let i = 0; i < world.landmarks.length; i++) {
    const lm = world.landmarks[i];
    const lx = chartX + lm.wx * cellW;
    const ly = chartY + lm.wy * cellH;
    ctx.fillStyle = '#ffd96e';
    ctx.beginPath();
    ctx.moveTo(lx, ly - 4.2);
    ctx.lineTo(lx + 4.2, ly);
    ctx.lineTo(lx, ly + 4.2);
    ctx.lineTo(lx - 4.2, ly);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#3b2412';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Quarter nameplates over all 36 quarters (positioned slightly lower inside each cell so route lines pop cleanly)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 10px ${FONT_SERIF}`;
  for (let qi = 0; qi < world.quarters.length; qi++) {
    const q = world.quarters[qi];
    const isFloodedQ = quarterFloodFlags[qi];
    const qcx = chartX + (q.x0 + QUARTER_SIZE * 0.5) * cellW;
    const qcy = chartY + (q.y0 + QUARTER_SIZE * 0.78) * cellH;
    const displayName = isFloodedQ ? `≈ ${q.name}` : q.name;
    const labelW = ctx.measureText(displayName).width + 8;
    ctx.fillStyle = isFloodedQ ? 'rgba(11, 52, 72, 0.84)' : 'rgba(42, 30, 18, 0.78)';
    ctx.fillRect(qcx - labelW * 0.5, qcy - 7, labelW, 14);
    ctx.fillStyle = isFloodedQ ? '#cbf4ff' : '#fbf0d8';
    ctx.fillText(displayName, qcx, qcy + 0.5);
  }

  // PROMINENT PLOTTED ROUTE ON TOP OF MAP (distinct Cyan Boat Leg + Gold Foot Leg with dark casing & transfer rings!)
  if (player.route && player.route.path.length > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer dark navy casing so route leaps off the map
    ctx.strokeStyle = 'rgba(8, 22, 30, 0.92)';
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    for (let i = 0; i < player.route.path.length; i++) {
      const p = player.route.path[i];
      const rx = chartX + p.wx * cellW;
      const ry = chartY + p.wy * cellH;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.stroke();

    // Inner bright color-coded legs (Cyan = Lantern Boat Leg, Gold = Foot Courier Leg)
    const transitions = [];
    for (let i = 0; i < player.route.path.length - 1; i++) {
      const a = player.route.path[i];
      const b = player.route.path[i + 1];
      const isBoat = b.mode === 'boat';
      if (i > 0 && a.mode !== b.mode) {
        transitions.push({ x: chartX + a.wx * cellW, y: chartY + a.wy * cellH, toBoat: isBoat });
      }
      ctx.strokeStyle = isBoat ? '#5bf7f0' : '#ffcf48';
      ctx.lineWidth = 4.6;
      ctx.setLineDash(isBoat ? [] : [7, 4]);
      ctx.beginPath();
      ctx.moveTo(chartX + a.wx * cellW, chartY + a.wy * cellH);
      ctx.lineTo(chartX + b.wx * cellW, chartY + b.wy * cellH);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Highlight Boat <-> Foot transfer points along route
    for (let i = 0; i < transitions.length; i++) {
      const tr = transitions[i];
      ctx.fillStyle = '#102630';
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = tr.toBoat ? '#5bf7f0' : '#ffcf48';
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Objective lantern beacon + label
  const obj = getActiveObjectivePlace(contracts);
  if (obj) {
    const ox = chartX + obj.wx * cellW;
    const oy = chartY + obj.wy * cellH;
    const pulse = 9 + Math.sin(time * 4) * 2;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(ox, oy, pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = contracts.activeContract ? contracts.activeContract.lantern.glassColor : '#6bc7e8';
    ctx.beginPath();
    ctx.arc(ox, oy, 6.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Player courier position marker
  const px = chartX + player.wx * cellW;
  const py = chartY + player.wy * cellH;
  ctx.fillStyle = '#1b1209';
  ctx.beginPath();
  ctx.arc(px, py, 8.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffd24d';
  ctx.beginPath();
  ctx.arc(px, py, 5.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#795629';
  ctx.lineWidth = 2;
  ctx.strokeRect(chartX, chartY, chartW, chartH);

  // Right-side Tide Overlay Legend + 12-State Interactive Tide Gauge
  const sx = chartX + chartW + 16;
  const sy = chartY;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.fillStyle = '#3c2815';
  ctx.fillText('TIDE OVERLAY KEY', sx, sy);

  const legendItems = [
    { color: '#0e4d65', label: 'Deep Canal (Always Boat)' },
    { color: '#2590b5', label: 'Flooded Quarter / Street (Boat)' },
    { color: '#6dbcb4', label: 'Floods at Next +0.5m Tide' },
    { color: '#eddcb6', label: 'Dry Quarter / Ridge (Foot)' },
    { color: '#5bf7f0', label: 'Plotted Route: Boat Leg' },
    { color: '#ffcf48', label: 'Plotted Route: Foot Leg' },
  ];
  for (let i = 0; i < legendItems.length; i++) {
    const ly = sy + 20 + i * 21;
    ctx.fillStyle = legendItems[i].color;
    ctx.fillRect(sx, ly + 2, 16, 12);
    ctx.strokeStyle = '#5e4322';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx, ly + 2, 16, 12);
    ctx.font = `11.5px ${FONT_SERIF}`;
    ctx.fillStyle = '#2d1e10';
    ctx.fillText(legendItems[i].label, sx + 22, ly + 1);
  }

  // 12 Tide States Ladder (clickable, with bold highlight on active tide!)
  const ladderY = sy + 158;
  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.fillStyle = '#3c2815';
  ctx.fillText('12 TIDE STATES (Q / E)', sx, ladderY);

  hudRegions.mapTideButtons = [];
  const rowH = Math.min(25, Math.floor((chartH - 184) / 12));
  for (let idx = TIDE_STATES.length - 1; idx >= 0; idx--) {
    const st = TIDE_STATES[idx];
    const rowPos = TIDE_STATES.length - 1 - idx;
    const ry = ladderY + 18 + rowPos * (rowH + 1);
    const active = idx === tideSystem.stateIndex;

    ctx.fillStyle = active ? '#15627c' : 'rgba(130, 102, 62, 0.14)';
    ctx.fillRect(sx, ry, sidePanelW - 6, rowH);
    ctx.strokeStyle = active ? '#ffcf54' : 'rgba(122, 92, 48, 0.45)';
    ctx.lineWidth = active ? 2.4 : 0.9;
    ctx.strokeRect(sx, ry, sidePanelW - 6, rowH);

    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillStyle = active ? '#ffe278' : '#3a2715';
    const prefix = active ? '▶' : ' ';
    ctx.fillText(`${prefix}${st.label.padStart(5, ' ')}`, sx + 4, ry + 5);
    ctx.font = active ? `700 11.5px ${FONT_SERIF}` : `11.5px ${FONT_SERIF}`;
    ctx.fillStyle = active ? '#ffffff' : '#4a351e';
    ctx.fillText(st.name, sx + 56, ry + 5);

    hudRegions.mapTideButtons.push({
      stateIndex: idx,
      x: sx,
      y: ry,
      w: sidePanelW - 6,
      h: rowH,
    });
  }

  ctx.restore();
  hudRegions.fullMapChart = { x: chartX, y: chartY, w: chartW, h: chartH };
}

/** Draws the Win / Full-Dark end-of-night parchment summary ledger when the night finishes. */
function drawNightOutcomeOverlay(ctx, state, viewW, viewH, hudRegions) {
  const { contracts, tideSystem } = state;
  if (contracts.status === 'playing') return;

  const won = contracts.status === 'won';
  const cw = 460;
  const ch = 264;
  const cx = Math.round((viewW - cw) * 0.5);
  const cy = Math.round((viewH - ch) * 0.5);

  ctx.save();
  ctx.fillStyle = 'rgba(8, 19, 25, 0.64)';
  ctx.fillRect(0, 0, viewW, viewH);
  ctx.restore();

  drawNauticalPanel(ctx, cx, cy, cw, ch, 'parchment');

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.fillStyle = won ? '#1c5a63' : '#943c29';
  ctx.fillText(won ? 'ARCHIPELAGO ILLUMINATED' : 'FULL DARK DESCENDED', cx + cw * 0.5, cy + 20);

  ctx.font = `700 28px ${FONT_SERIF}`;
  ctx.fillStyle = '#24170b';
  ctx.fillText(won ? 'THE NIGHT IS WON' : 'THE LANTERNS FADE', cx + cw * 0.5, cy + 40);

  ctx.font = `italic 14px ${FONT_SERIF}`;
  ctx.fillStyle = '#4e3820';
  ctx.fillText(
    won
      ? 'Seven lanterns shine across the flooded archipelago before midnight.'
      : `Delivered ${contracts.completedCount} of ${contracts.targetDeliveries} lanterns before full dark.`,
    cx + cw * 0.5,
    cy + 78,
  );

  // Score ledger rows
  ctx.font = `700 13px ${FONT_MONO}`;
  ctx.fillStyle = '#2d1e10';
  ctx.fillText(`FINAL SCORE: ${contracts.score.toLocaleString('en-US')}   ·   BEST STREAK: x${contracts.bestStreak}`, cx + cw * 0.5, cy + 118);
  ctx.fillText(`TIDE SHIFTS: ${tideSystem.shiftCount}   ·   PLACES VISITED: ${contracts.visitedPlaces.size}`, cx + cw * 0.5, cy + 142);

  // Restart brass plaque button
  const bx = cx + cw * 0.5 - 110;
  const by = cy + 186;
  const bw = 220;
  const bh = 44;
  ctx.fillStyle = '#1b4f5c';
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = '#dfb256';
  ctx.lineWidth = 2;
  ctx.strokeRect(bx, by, bw, bh);

  ctx.font = `700 14px ${FONT_MONO}`;
  ctx.fillStyle = '#fff0cb';
  ctx.textBaseline = 'middle';
  ctx.fillText('[R] SAIL A NEW NIGHT', cx + cw * 0.5, by + bh * 0.5);
  ctx.restore();

  hudRegions.restartButton = { x: bx, y: by, w: bw, h: bh };
}

/** Draws the small, unobtrusive controls hint bar anchored at the bottom of the screen. */
function drawBottomControlsHint(ctx, viewW, viewH) {
  const text = 'WASD / Arrows: Move  ·  F: Boat / Ashore  ·  Q: Lower Tide  ·  E: Raise Tide  ·  Click: Set Route  ·  M: Full Map  ·  R: Restart';
  ctx.save();
  ctx.font = `600 11.5px ${FONT_MONO}`;
  const tw = ctx.measureText(text).width + 28;
  const x = Math.round((viewW - tw) * 0.5);
  const y = viewH - 27;

  ctx.fillStyle = 'rgba(13, 28, 36, 0.86)';
  ctx.fillRect(x, y, tw, 22);
  ctx.strokeStyle = 'rgba(208, 162, 76, 0.65)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, tw, 22);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#efe0c0';
  ctx.fillText(text, viewW * 0.5, y + 11.5);
  ctx.restore();
}

/** Master HUD entry point: computes clickable regions and paints all nautical brass/parchment overlays. */
export function renderHud(ctx, state, viewW, viewH, pointer, time) {
  const hudRegions = {
    minimap: null,
    decisions: [],
    fullMapChart: null,
    mapTideButtons: [],
    restartButton: null,
  };

  drawTopHeaderStrip(ctx, viewW);

  if (state.mapOpen) {
    drawFullMapOverlay(ctx, state, viewW, viewH, hudRegions, time);
    drawBottomControlsHint(ctx, viewW, viewH);
  } else {
    drawTideConsequenceBanner(ctx, state.tideSystem, viewW);
    drawCornerMinimap(ctx, state, hudRegions, time);
    drawTaskCard(ctx, state, viewW);
    drawSluiceDecisionCard(ctx, state, viewW, viewH, hudRegions, pointer);
    if (state.contracts.completionCard) {
      drawContractCompleteCard(ctx, state.contracts, viewH);
    }
    drawBottomControlsHint(ctx, viewW, viewH);
    drawNightOutcomeOverlay(ctx, state, viewW, viewH, hudRegions);
  }

  state.hudRegions = hudRegions;
}
