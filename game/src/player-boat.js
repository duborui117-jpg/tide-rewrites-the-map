// Courier & lantern boat simulation for "When the Tide Rewrites the Map".
// Handles foot movement on dry streets/causeways, boat navigation on flooded canals,
// F-key mount/dismount transitions, tide-change auto-adaptation, waypoint route following,
// splash/wake effects, and ambient NPC/gull motion.

import { MAP_SIZE, getQuarterAt, getTile, findNearestSluice } from './world-generator.js';
import {
  findTideAwareRoute,
  isTileBoatable,
  isTileWalkable,
} from './tide-system.js';
import { getActiveObjectivePlace } from './contracts.js';

const FOOT_SPEED = 4.6;
const BOAT_MAX_SPEED = 6.2;
const BOAT_ACCEL = 9.5;
const BOAT_DRAG = 3.2;
const COLLISION_RADIUS = 0.28;

/** Checks if a continuous world position (wx, wy) is valid for foot or boat movement at current tide. */
export function canOccupyPosition(world, wx, wy, inBoat, tideMeters) {
  if (wx < 0.6 || wy < 0.6 || wx >= MAP_SIZE - 0.6 || wy >= MAP_SIZE - 0.6) return false;
  const offsets = [
    [0, 0],
    [COLLISION_RADIUS, 0],
    [-COLLISION_RADIUS, 0],
    [0, COLLISION_RADIUS],
    [0, -COLLISION_RADIUS],
  ];
  for (let i = 0; i < offsets.length; i++) {
    const tx = Math.floor(wx + offsets[i][0]);
    const ty = Math.floor(wy + offsets[i][1]);
    const tile = getTile(world, tx, ty);
    if (!tile) return false;
    if (inBoat) {
      if (!isTileBoatable(tile, tideMeters)) return false;
    } else {
      if (!isTileWalkable(tile, tideMeters)) return false;
    }
  }
  return true;
}

/** Finds the nearest adjacent tile matching `wantBoat` (true = flooded canal, false = dry quay). */
export function findAdjacentTransitionTile(world, wx, wy, wantBoat, tideMeters, maxRadius = 2) {
  const cx = Math.floor(wx);
  const cy = Math.floor(wy);
  let best = null;
  let bestDist = Infinity;

  for (let dy = -maxRadius; dy <= maxRadius; dy++) {
    for (let dx = -maxRadius; dx <= maxRadius; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      const tile = getTile(world, tx, ty);
      if (!tile) continue;
      const valid = wantBoat
        ? isTileBoatable(tile, tideMeters)
        : isTileWalkable(tile, tideMeters);
      if (!valid) continue;
      const d = Math.hypot(tx + 0.5 - wx, ty + 0.5 - wy);
      if (d < bestDist && d <= maxRadius + 0.45) {
        bestDist = d;
        best = { wx: tx + 0.5, wy: ty + 0.5, tx, ty, dist: d };
      }
    }
  }
  return best;
}

/** Creates initial courier + moored lantern boat state beside the Saffron Market Sluice Quay. */
export function createPlayerState(world, tideSystem) {
  const startQuay = world.namedLookups.startQuay;
  const startWx = startQuay ? startQuay.wx : 35.5;
  const startWy = startQuay ? startQuay.wy : 21.5;

  // Place moored lantern boat right beside the courier in the adjacent flooded Market Street canal
  const waterSpot = findAdjacentTransitionTile(world, startWx, startWy, true, tideSystem.targetMeters, 2)
    || { wx: startWx - 1.0, wy: startWy };

  return {
    wx: startWx,
    wy: startWy,
    vx: 0,
    vy: 0,
    facingAngle: Math.PI * 0.75,
    inBoat: false,
    boatWx: waterSpot.wx,
    boatWy: waterSpot.wy,
    boatAngle: Math.PI * 0.5,
    walkCycle: 0,
    oarCycle: 0,
    lanternSwing: 0,
    stepAccum: 0,
    waypoint: null,
    route: { path: [], reachable: true, footSteps: 0, boatSteps: 0 },
    routeRefreshTimer: 0,
    nearSluice: findNearestSluice(world, startWx, startWy),
    transitionTarget: waterSpot,
    canToggleBoat: true,
    currentQuarter: getQuarterAt(world, startWx, startWy),
    wakeTrail: [],
    splashes: [],
  };
}

/** Spawns soft teal/cream water droplets around (wx, wy). */
export function spawnWaterSplash(player, wx, wy, count = 8) {
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (i % 2) * 0.2;
    const speed = 0.8 + (i % 3) * 0.45;
    player.splashes.push({
      wx,
      wy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.55,
      maxLife: 0.55,
      size: 2.5 + (i % 3),
    });
  }
}

/** Attempts to mount (foot -> boat) or dismount (boat -> foot) using the F key. */
export function toggleBoatMount(player, world, tideSystem) {
  const tideMeters = tideSystem.targetMeters;
  if (!player.inBoat) {
    // Prefer boarding the boat if nearby, otherwise launch at adjacent canal edge
    const boatDist = Math.hypot(player.boatWx - player.wx, player.boatWy - player.wy);
    const boatTile = getTile(world, Math.floor(player.boatWx), Math.floor(player.boatWy));
    if (boatDist <= 2.3 && boatTile && isTileBoatable(boatTile, tideMeters)) {
      player.inBoat = true;
      player.wx = player.boatWx;
      player.wy = player.boatWy;
      player.vx = 0;
      player.vy = 0;
      spawnWaterSplash(player, player.wx, player.wy, 10);
      return { toggled: true, inBoat: true };
    }
    const targetWater = findAdjacentTransitionTile(world, player.wx, player.wy, true, tideMeters, 2);
    if (targetWater) {
      player.inBoat = true;
      player.wx = targetWater.wx;
      player.wy = targetWater.wy;
      player.boatWx = targetWater.wx;
      player.boatWy = targetWater.wy;
      player.vx = 0;
      player.vy = 0;
      spawnWaterSplash(player, player.wx, player.wy, 10);
      return { toggled: true, inBoat: true };
    }
    return { toggled: false, inBoat: false, reason: 'Move beside a flooded street or canal to launch boat' };
  }

  // Currently in boat -> step ashore onto an adjacent dry street, terrace, or causeway
  const targetLand = findAdjacentTransitionTile(world, player.wx, player.wy, false, tideMeters, 2);
  if (targetLand) {
    player.boatWx = player.wx;
    player.boatWy = player.wy;
    player.inBoat = false;
    player.wx = targetLand.wx;
    player.wy = targetLand.wy;
    player.vx = 0;
    player.vy = 0;
    spawnWaterSplash(player, player.boatWx, player.boatWy, 6);
    return { toggled: true, inBoat: false };
  }
  return { toggled: false, inBoat: true, reason: 'Steer beside a dry quay or step to dismount' };
}

/** Safely adapts courier/boat state if a tide shift floods dry feet or drains water under the boat. */
export function adaptPlayerToTideShift(player, world, tideSystem) {
  const tideMeters = tideSystem.targetMeters;
  const tile = getTile(world, Math.floor(player.wx), Math.floor(player.wy));
  if (!tile) return null;

  if (!player.inBoat && !isTileWalkable(tile, tideMeters) && isTileBoatable(tile, tideMeters)) {
    // Street just flooded under the courier -> step smoothly into the lantern boat
    player.inBoat = true;
    player.boatWx = player.wx;
    player.boatWy = player.wy;
    spawnWaterSplash(player, player.wx, player.wy, 14);
    return 'auto_board';
  }

  if (player.inBoat && !isTileBoatable(tile, tideMeters) && isTileWalkable(tile, tideMeters)) {
    // Canal just drained under the boat -> step onto newly emerged stone
    player.inBoat = false;
    const nearbyCanal = findAdjacentTransitionTile(world, player.wx, player.wy, true, tideMeters, 3);
    if (nearbyCanal) {
      player.boatWx = nearbyCanal.wx;
      player.boatWy = nearbyCanal.wy;
    } else {
      player.boatWx = player.wx;
      player.boatWy = player.wy;
    }
    spawnWaterSplash(player, player.wx, player.wy, 10);
    return 'auto_land';
  }

  // Keep moored boat floating in water when nearby
  if (!player.inBoat) {
    const bt = getTile(world, Math.floor(player.boatWx), Math.floor(player.boatWy));
    if (!bt || !isTileBoatable(bt, tideMeters)) {
      const nearbyWater = findAdjacentTransitionTile(world, player.wx, player.wy, true, tideMeters, 3);
      if (nearbyWater) {
        player.boatWx = nearbyWater.wx;
        player.boatWy = nearbyWater.wy;
      }
    }
  }
  return null;
}

/** Recomputes the A* route to the active player waypoint or active contract objective. */
export function refreshActiveRoute(player, world, tideSystem, contracts) {
  const goal = player.waypoint || getActiveObjectivePlace(contracts);
  if (!goal) {
    player.route = { path: [], reachable: true, footSteps: 0, boatSteps: 0 };
    return;
  }
  player.route = findTideAwareRoute(
    world,
    player.wx,
    player.wy,
    goal.wx,
    goal.wy,
    tideSystem.targetMeters,
  );
}

/** Converts screen-space isometric arrow/WASD input into world-space direction vector. */
function screenMoveToWorldDir(sx, sy) {
  // In isometric projection: screenX ~ (wx - wy), screenY ~ (wx + wy)
  const wx = sy + sx;
  const wy = sy - sx;
  const len = Math.hypot(wx, wy);
  if (len < 1e-4) return { dx: 0, dy: 0 };
  return { dx: wx / len, dy: wy / len };
}

/** Steps courier, lantern boat, route following, wakes, NPC walkers, and gulls. */
export function updatePlayerAndWorldActors(player, moveVec, world, tideSystem, contracts, dt, audio, frozen = false) {
  const tideMeters = tideSystem.targetMeters;

  // Update sluice gears and harbor gulls even softly during live play
  if (!frozen) {
    const wheelSpeed = 0.65 + tideSystem.surgePulse * 4.5;
    for (let i = 0; i < world.sluices.length; i++) {
      world.sluices[i].wheelAngle += dt * wheelSpeed;
    }
    for (let i = 0; i < world.gulls.length; i++) {
      const g = world.gulls[i];
      g.angle += g.angularSpeed * dt;
      g.wingPhase += dt * 4.8;
    }
    for (let i = 0; i < world.mooredBoats.length; i++) {
      world.mooredBoats[i].bobPhase += dt * 1.9;
    }

    // Step NPC walkers gently along dry streets
    const dirVecs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let i = 0; i < world.npcs.length; i++) {
      const npc = world.npcs[i];
      if (npc.pauseTimer > 0) {
        npc.pauseTimer -= dt;
        continue;
      }
      const d = dirVecs[npc.dir];
      const nextWx = npc.wx + d[0] * npc.speed * dt;
      const nextWy = npc.wy + d[1] * npc.speed * dt;
      const nextTile = getTile(world, Math.floor(nextWx), Math.floor(nextWy));
      const withinHome = Math.hypot(nextWx - npc.homeWx, nextWy - npc.homeWy) < 4.5;
      if (nextTile && isTileWalkable(nextTile, tideMeters) && withinHome) {
        npc.wx = nextWx;
        npc.wy = nextWy;
        npc.walkPhase += dt * 6.5;
      } else {
        npc.dir = (npc.dir + 1 + (i % 2)) % 4;
        npc.pauseTimer = 0.45 + (i % 3) * 0.25;
      }
    }
  }

  // Update splash particles and boat wake ripples
  if (!frozen) {
    for (let i = player.splashes.length - 1; i >= 0; i--) {
      const p = player.splashes[i];
      p.wx += p.vx * dt;
      p.wy += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) player.splashes.splice(i, 1);
    }
    for (let i = player.wakeTrail.length - 1; i >= 0; i--) {
      player.wakeTrail[i].life -= dt;
      if (player.wakeTrail[i].life <= 0) player.wakeTrail.splice(i, 1);
    }
  }

  // Determine desired movement direction: manual keyboard overrides waypoint autopilot
  let desiredDx = 0;
  let desiredDy = 0;
  const hasManualInput = Math.abs(moveVec.sx) > 0.01 || Math.abs(moveVec.sy) > 0.01;

  if (hasManualInput && !frozen) {
    player.waypoint = null;
    const wDir = screenMoveToWorldDir(moveVec.sx, moveVec.sy);
    desiredDx = wDir.dx;
    desiredDy = wDir.dy;
  } else if (player.waypoint && !frozen && player.route.path.length > 1) {
    // Follow active route step-by-step
    let targetNode = player.route.path[1];
    const distToNode = Math.hypot(targetNode.wx - player.wx, targetNode.wy - player.wy);
    if (distToNode < 0.35 && player.route.path.length > 2) {
      player.route.path.shift();
      targetNode = player.route.path[1];
    }
    // Auto-mount/dismount cleanly at quay edges while following a clicked route
    if (targetNode.mode === 'boat' && !player.inBoat) {
      const nextTile = getTile(world, Math.floor(targetNode.wx), Math.floor(targetNode.wy));
      if (nextTile && isTileBoatable(nextTile, tideMeters) && distToNode < 1.35) {
        toggleBoatMount(player, world, tideSystem);
        if (audio) audio.playBoatToggle(true);
      }
    } else if (targetNode.mode === 'foot' && player.inBoat) {
      const nextTile = getTile(world, Math.floor(targetNode.wx), Math.floor(targetNode.wy));
      if (nextTile && isTileWalkable(nextTile, tideMeters) && distToNode < 1.35) {
        toggleBoatMount(player, world, tideSystem);
        if (audio) audio.playBoatToggle(false);
      }
    }
    const rx = targetNode.wx - player.wx;
    const ry = targetNode.wy - player.wy;
    const rLen = Math.hypot(rx, ry);
    if (rLen > 0.12) {
      desiredDx = rx / rLen;
      desiredDy = ry / rLen;
    }
    if (Math.hypot(player.waypoint.wx - player.wx, player.waypoint.wy - player.wy) < 0.45) {
      player.waypoint = null;
    }
  }

  // Apply locomotion & tide-gated collision
  if (!frozen) {
    if (player.inBoat) {
      player.vx += desiredDx * BOAT_ACCEL * dt;
      player.vy += desiredDy * BOAT_ACCEL * dt;
      const damp = Math.exp(-BOAT_DRAG * dt);
      player.vx *= damp;
      player.vy *= damp;
      const speed = Math.hypot(player.vx, player.vy);
      if (speed > BOAT_MAX_SPEED) {
        player.vx = (player.vx / speed) * BOAT_MAX_SPEED;
        player.vy = (player.vy / speed) * BOAT_MAX_SPEED;
      }
    } else {
      player.vx = desiredDx * FOOT_SPEED;
      player.vy = desiredDy * FOOT_SPEED;
    }

    const nextWx = player.wx + player.vx * dt;
    const nextWy = player.wy + player.vy * dt;

    if (canOccupyPosition(world, nextWx, player.wy, player.inBoat, tideMeters)) {
      player.wx = nextWx;
    } else {
      player.vx = 0;
    }
    if (canOccupyPosition(world, player.wx, nextWy, player.inBoat, tideMeters)) {
      player.wy = nextWy;
    } else {
      player.vy = 0;
    }

    const actualSpeed = Math.hypot(player.vx, player.vy);
    if (actualSpeed > 0.15) {
      const targetAngle = Math.atan2(player.vy, player.vx);
      player.facingAngle = targetAngle;
      if (player.inBoat) {
        player.boatAngle = targetAngle;
        player.boatWx = player.wx;
        player.boatWy = player.wy;
        player.oarCycle += dt * (4.2 + actualSpeed * 0.5);
        player.stepAccum += actualSpeed * dt;
        if (player.stepAccum > 0.55) {
          player.stepAccum = 0;
          player.wakeTrail.push({ wx: player.wx, wy: player.wy, angle: player.boatAngle, life: 1.15, maxLife: 1.15 });
          if (audio) audio.playOarStroke();
        }
      } else {
        player.walkCycle += dt * (7.2 + actualSpeed * 0.7);
        player.stepAccum += actualSpeed * dt;
        if (player.stepAccum > 1.25) {
          player.stepAccum = 0;
          if (audio) audio.playFootstep();
        }
      }
    } else if (player.inBoat) {
      player.boatWx = player.wx;
      player.boatWy = player.wy;
    }

    player.lanternSwing = Math.sin(player.walkCycle * 0.8 + player.oarCycle * 0.6) * 0.18;
  }

  // Refresh neighborhood telemetry (quarter, sluice proximity, mount availability, route)
  player.currentQuarter = getQuarterAt(world, player.wx, player.wy);
  player.nearSluice = findNearestSluice(world, player.wx, player.wy);
  player.transitionTarget = findAdjacentTransitionTile(world, player.wx, player.wy, !player.inBoat, tideMeters, 2);
  player.canToggleBoat = Boolean(player.transitionTarget);

  player.routeRefreshTimer -= dt;
  if (player.routeRefreshTimer <= 0 && !frozen) {
    player.routeRefreshTimer = 0.45;
    refreshActiveRoute(player, world, tideSystem, contracts);
  }
}
