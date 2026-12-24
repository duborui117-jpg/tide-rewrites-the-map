// Tide system for "When the Tide Rewrites the Map".
// Manages the 12 tide states (-2.0m to +3.5m), live flooding/drying of streets and causeways,
// route gating between foot and boat modes, tide-aware A* pathfinding, consequence banners,
// and sluice decision cards.

import { MAP_SIZE, TILE_KIND, getQuarterAt, getTile } from './world-generator.js';

export const STRANGE_LAW_TEXT =
  'Water remembers every road: raise the tide and streets become canals; lower it and drowned causeways rise.';

/** Exact 12 named tide states spanning -2.0m (lowest ebb) to +3.5m (king surge). */
export const TIDE_STATES = Object.freeze([
  { index: 0, meters: -2.0, label: '-2.0m', name: 'Abyssal Ebb', summary: 'Every causeway & low street bone dry; only deep harbor cuts float boats.' },
  { index: 1, meters: -1.5, label: '-1.5m', name: 'Shoal Low', summary: 'Sunken stone causeways exposed; wide foot corridors across the archipelago.' },
  { index: 2, meters: -1.0, label: '-1.0m', name: 'Causeway Low', summary: 'All stone causeways & harbor steps walkable on foot.' },
  { index: 3, meters: -0.5, label: '-0.5m', name: 'Sunken Steps', summary: 'Outer causeways dry; perimeter canals deep for skiffs.' },
  { index: 4, meters: 0.0, label: '0.0m', name: 'Mean Harbor', summary: 'Deepened canals float boats; lowest shoal causeways begin to submerge.' },
  { index: 5, meters: 0.5, label: '+0.5m', name: 'Quay Lip', summary: 'Tidal causeways flood into boat shortcuts; market streets remain dry.' },
  { index: 6, meters: 1.0, label: '+1.0m', name: 'Cobble Wash', summary: 'Lighthouse causeway dries only at +0.5m; low harbor lanes turn navigable.' },
  { index: 7, meters: 1.5, label: '+1.5m', name: 'Low Quarter Flood', summary: 'Low quarter streets flood into canals; upper market terraces stay dry.' },
  { index: 8, meters: 2.0, label: '+2.0m', name: 'Market Flood', summary: 'Market street is a canal now; dry stepped quays border shimmering water.' },
  { index: 9, meters: 2.5, label: '+2.5m', name: 'Archway High', summary: 'Bridge arches fill with canal water; upper terraces remain dry walkways.' },
  { index: 10, meters: 3.0, label: '+3.0m', name: 'Lantern Spring', summary: 'Almost every low & mid street is a boat canal; only high ridges stay dry.' },
  { index: 11, meters: 3.5, label: '+3.5m', name: 'King Surge', summary: 'Full archipelago flood — lantern boats glide past upper balconies.' },
]);

/** Depth threshold (in meters) at which a traversable road becomes navigable by lantern boat. */
export const BOAT_FLOAT_DEPTH = 0.5;

/** Returns how deep the tide water stands over a tile's road surface (0 when dry). */
export function getWaterDepth(tile, tideMeters) {
  if (!tile) return 0;
  return Math.max(0, tideMeters - tile.floorElev);
}

/** True when a tile is flooded deeply enough to float the lantern boat. */
export function isTileBoatable(tile, tideMeters) {
  if (!tile) return false;
  if (tile.kind === TILE_KIND.BUILDING || tile.kind === TILE_KIND.LANDMARK) return false;
  if (tile.kind === TILE_KIND.BRIDGE) {
    // Boat can pass under a bridge arch when water is deep enough and arch is not swamped
    return tideMeters >= tile.floorElev + BOAT_FLOAT_DEPTH && tideMeters <= tile.deckElev + 0.6;
  }
  return tideMeters >= tile.floorElev + BOAT_FLOAT_DEPTH;
}

/** True when a tile is dry enough for the courier to walk on foot. */
export function isTileWalkable(tile, tideMeters) {
  if (!tile) return false;
  if (tile.kind === TILE_KIND.BUILDING || tile.kind === TILE_KIND.LANDMARK) return false;
  if (tile.kind === TILE_KIND.CANAL) return false;
  if (tile.kind === TILE_KIND.BRIDGE) {
    return tideMeters < tile.deckElev + BOAT_FLOAT_DEPTH;
  }
  return tideMeters < tile.floorElev + BOAT_FLOAT_DEPTH;
}

/** True when standing water covers a non-building road surface. */
export function isTileFlooded(tile, tideMeters) {
  if (!tile) return false;
  if (tile.kind === TILE_KIND.BUILDING || tile.kind === TILE_KIND.LANDMARK) return false;
  if (tile.kind === TILE_KIND.CANAL) return true;
  return tideMeters >= tile.floorElev + BOAT_FLOAT_DEPTH;
}

/** Formats meter label concisely for banners (e.g. "+2m", "+1.5m", "-0.5m"). */
export function formatTideMetersShort(meters) {
  const sign = meters > 0 ? '+' : '';
  const rounded = Number.isInteger(meters) ? String(meters) : meters.toFixed(1);
  return `${sign}${rounded}m`;
}

/** Refreshes cached walkable/boatable/flooded booleans across all 7,056 tiles. */
export function refreshWorldFloodCache(world, tideMeters) {
  let dryStreets = 0;
  let floodedStreets = 0;
  let dryCauseways = 0;
  let floodedCauseways = 0;

  for (let i = 0; i < world.tiles.length; i++) {
    const tile = world.tiles[i];
    const flooded = isTileFlooded(tile, tideMeters);
    const walkable = isTileWalkable(tile, tideMeters);
    const boatable = isTileBoatable(tile, tideMeters);
    tile.floodedCache = flooded;
    tile.walkableCache = walkable;
    tile.boatableCache = boatable;

    if (tile.kind === TILE_KIND.STREET || tile.kind === TILE_KIND.PLAZA || tile.kind === TILE_KIND.TERRACE) {
      if (flooded) floodedStreets += 1;
      else dryStreets += 1;
    } else if (tile.kind === TILE_KIND.CAUSEWAY) {
      if (flooded) floodedCauseways += 1;
      else dryCauseways += 1;
    }
  }

  return { dryStreets, floodedStreets, dryCauseways, floodedCauseways };
}

/** Counts dry/flooded streets and causeways in one quarter at a candidate tide level. */
export function computeDistrictFloodMetrics(world, quarterIndex, tideMeters) {
  const quarter = world.quarters[quarterIndex] || world.quarters[0];
  let dryStreets = 0;
  let floodedCanals = 0;
  let dryCauseways = 0;
  let floodedCauseways = 0;
  let boatBridges = 0;

  for (let ly = 0; ly < quarter.size; ly++) {
    for (let lx = 0; lx < quarter.size; lx++) {
      const tile = getTile(world, quarter.x0 + lx, quarter.y0 + ly);
      if (!tile || tile.kind === TILE_KIND.BUILDING || tile.kind === TILE_KIND.LANDMARK) continue;
      const flooded = isTileFlooded(tile, tideMeters);
      if (tile.kind === TILE_KIND.CAUSEWAY) {
        if (flooded) floodedCauseways += 1;
        else dryCauseways += 1;
      } else if (tile.kind === TILE_KIND.BRIDGE) {
        if (isTileBoatable(tile, tideMeters)) boatBridges += 1;
      } else if (flooded) {
        floodedCanals += 1;
      } else {
        dryStreets += 1;
      }
    }
  }

  return { dryStreets, floodedCanals, dryCauseways, floodedCauseways, boatBridges };
}

/** Builds a vivid, readable tide consequence banner describing what just changed in the city. */
export function computeTideConsequence(world, prevIndex, nextIndex, quarterIndex, activeContract) {
  const nextState = TIDE_STATES[nextIndex];
  const prevState = TIDE_STATES[prevIndex];
  const rising = nextIndex > prevIndex;
  const quarter = world.quarters[quarterIndex] || world.quarters[0];
  const before = computeDistrictFloodMetrics(world, quarter.index, prevState.meters);
  const after = computeDistrictFloodMetrics(world, quarter.index, nextState.meters);

  const newlyFlooded = Math.max(0, after.floodedCanals - before.floodedCanals);
  const newlyDried = Math.max(0, after.dryStreets - before.dryStreets);
  const causewaysDrowned = Math.max(0, after.floodedCauseways - before.floodedCauseways);
  const causewaysRisen = Math.max(0, after.dryCauseways - before.dryCauseways);
  const mShort = formatTideMetersShort(nextState.meters);

  let headline = `TIDE ${mShort} — ${nextState.name.toUpperCase()}`;
  let subline = nextState.summary;

  if (nextState.meters === 2.0 && (quarter.index === 8 || quarter.name.includes('Market'))) {
    headline = `TIDE +2m — MARKET STREET IS A CANAL NOW`;
    subline = 'Flooded cobbles float lantern boats · Upper terrace quay stays dry on foot';
  } else if (rising) {
    if (causewaysDrowned > 0 && newlyFlooded > 0) {
      headline = `TIDE ${mShort} — CAUSEWAY DROWNED, CANAL OPEN`;
      subline = `${newlyFlooded} street blocks flooded in ${quarter.name} · Boat routes unlocked`;
    } else if (newlyFlooded >= 4) {
      headline = `TIDE ${mShort} — ${quarter.name.toUpperCase()} STREETS FLOODED`;
      subline = `${newlyFlooded} lanes converted to boat canals · Terrace steps remain dry`;
    } else if (causewaysDrowned > 0) {
      headline = `TIDE ${mShort} — CAUSEWAY SUBMERGED, BOAT PASS OPEN`;
      subline = `Stone crossing underwater · Mount lantern boat (F) to cross`;
    } else {
      headline = `TIDE ${mShort} — CANALS DEEPENED FOR BOAT RUN`;
      subline = `${nextState.name}: ${after.floodedCanals} navigable canal tiles in ${quarter.name}`;
    }
  } else if (nextIndex < prevIndex) {
    if (causewaysRisen > 0 && newlyDried > 0) {
      headline = `TIDE ${mShort} — DROWNED CAUSEWAY RISES TO DRY STONE`;
      subline = `${newlyDried} market streets drained in ${quarter.name} · Foot crossings open`;
    } else if (causewaysRisen > 0) {
      headline = `TIDE ${mShort} — STONE CAUSEWAY EMERGES DRY`;
      subline = `Drowned crossing is walkable on foot again · Moor boat at quay edge`;
    } else if (newlyDried >= 4) {
      headline = `TIDE ${mShort} — MARKET COBBLES DRAINED DRY`;
      subline = `${newlyDried} canal lanes dry enough for foot courier · Lower decks exposed`;
    } else {
      headline = `TIDE ${mShort} — HARBOR EBB EXPOSES LOWER STEPS`;
      subline = `${nextState.name}: ${after.dryStreets} dry street tiles open in ${quarter.name}`;
    }
  }

  if (activeContract && activeContract.deliveryPlace) {
    const destElev = activeContract.deliveryPlace.floorElev;
    if (nextState.meters >= destElev + BOAT_FLOAT_DEPTH) {
      subline += ` · Boat approach to ${activeContract.deliveryPlace.name}`;
    }
  }

  return {
    headline,
    subline,
    meters: nextState.meters,
    label: nextState.label,
    stateName: nextState.name,
    rising,
  };
}

/** Generates the 3 Sluice Decision Card options (Raise / Lower / Hold) with exact route consequences. */
export function buildSluiceDecisionOptions(world, tideSystem, quarterIndex, activeContract) {
  const curIdx = tideSystem.stateIndex;
  const curState = TIDE_STATES[curIdx];
  const quarter = world.quarters[quarterIndex] || world.quarters[0];
  const curMetrics = computeDistrictFloodMetrics(world, quarter.index, curState.meters);

  const options = [];

  // Option 1: Raise Tide [E]
  if (curIdx < TIDE_STATES.length - 1) {
    const upState = TIDE_STATES[curIdx + 1];
    const upMetrics = computeDistrictFloodMetrics(world, quarter.index, upState.meters);
    const floodGain = Math.max(0, upMetrics.floodedCanals - curMetrics.floodedCanals);
    const causewayLoss = Math.max(0, upMetrics.floodedCauseways - curMetrics.floodedCauseways);
    let effect = floodGain > 0
      ? `Floods ${floodGain} more lanes into boat canals`
      : causewayLoss > 0
        ? `Drowns ${causewayLoss} causeways · Opens boat shortcut`
        : `Deepens bridge arches for high-tide boat run`;
    if (upState.meters === 2.5 && quarter.index === 8) {
      effect = 'Submerges mid-quays · Opens upper ferry cut';
    }
    options.push({
      id: 'raise',
      key: 'E',
      actionLabel: `RAISE TO ${formatTideMetersShort(upState.meters)}`,
      stateName: upState.name,
      consequence: effect,
      delta: +1,
      enabled: true,
    });
  } else {
    options.push({
      id: 'raise',
      key: 'E',
      actionLabel: 'MAX SURGE (+3.5m)',
      stateName: 'King Surge',
      consequence: 'Sluice at peak crest — city canals full',
      delta: 0,
      enabled: false,
    });
  }

  // Option 2: Lower Tide [Q]
  if (curIdx > 0) {
    const dnState = TIDE_STATES[curIdx - 1];
    const dnMetrics = computeDistrictFloodMetrics(world, quarter.index, dnState.meters);
    const dryGain = Math.max(0, dnMetrics.dryStreets - curMetrics.dryStreets);
    const causewayGain = Math.max(0, dnMetrics.dryCauseways - curMetrics.dryCauseways);
    let effect = dryGain > 0
      ? `Drains ${dryGain} market lanes dry for foot run`
      : causewayGain > 0
        ? `Raises ${causewayGain} drowned stone causeways`
        : `Lowers canals · Exposes stone landings`;
    if (dnState.meters === 1.5 && quarter.index === 8) {
      effect = 'Drains market cobbles dry · Causeway rises';
    }
    options.push({
      id: 'lower',
      key: 'Q',
      actionLabel: `LOWER TO ${formatTideMetersShort(dnState.meters)}`,
      stateName: dnState.name,
      consequence: effect,
      delta: -1,
      enabled: true,
    });
  } else {
    options.push({
      id: 'lower',
      key: 'Q',
      actionLabel: 'LOWEST EBB (-2.0m)',
      stateName: 'Abyssal Ebb',
      consequence: 'Harbor drained to deepest shoals',
      delta: 0,
      enabled: false,
    });
  }

  // Option 3: Hold Current Tide [H]
  const destName = activeContract && activeContract.deliveryPlace
    ? activeContract.deliveryPlace.name
    : 'next quay';
  options.push({
    id: 'hold',
    key: 'H',
    actionLabel: `HOLD AT ${formatTideMetersShort(curState.meters)}`,
    stateName: curState.name,
    consequence: curMetrics.floodedCanals > 12
      ? `Keep canals flooded for boat run toward ${destName}`
      : `Keep cobbles dry for foot sprint toward ${destName}`,
    delta: 0,
    enabled: true,
  });

  return options;
}

/** Creates the live tide system state initialized to a starting tide state index (default +2.0m). */
export function createTideSystem(world, initialStateIndex = 8) {
  const clamped = Math.max(0, Math.min(TIDE_STATES.length - 1, initialStateIndex));
  const initialState = TIDE_STATES[clamped];
  const tideSystem = {
    stateIndex: clamped,
    targetMeters: initialState.meters,
    displayMeters: initialState.meters,
    stateName: initialState.name,
    waveTime: 0,
    surgePulse: 0,
    shiftCount: 0,
    banner: {
      headline: 'TIDE +2m — MARKET STREET IS A CANAL NOW',
      subline: 'Flooded cobbles float lantern boats · Upper terrace quay stays dry on foot',
      meters: initialState.meters,
      label: initialState.label,
      stateName: initialState.name,
      rising: true,
      age: 0,
      pinned: true,
    },
    decisionOptions: [],
    worldFloodSummary: refreshWorldFloodCache(world, initialState.meters),
  };

  tideSystem.decisionOptions = buildSluiceDecisionOptions(world, tideSystem, 8, null);
  return tideSystem;
}

/** Changes the city-wide tide by `delta` states (-1 or +1) and recalculates flooding + consequence banner. */
export function changeTideLevel(tideSystem, world, delta, quarterIndex, activeContract) {
  const prevIndex = tideSystem.stateIndex;
  const nextIndex = Math.max(0, Math.min(TIDE_STATES.length - 1, prevIndex + delta));
  if (nextIndex === prevIndex) {
    return { changed: false, prevIndex, nextIndex, banner: tideSystem.banner };
  }

  const nextState = TIDE_STATES[nextIndex];
  tideSystem.stateIndex = nextIndex;
  tideSystem.targetMeters = nextState.meters;
  tideSystem.stateName = nextState.name;
  tideSystem.surgePulse = 1.0;
  tideSystem.shiftCount += 1;

  tideSystem.worldFloodSummary = refreshWorldFloodCache(world, nextState.meters);
  const banner = computeTideConsequence(world, prevIndex, nextIndex, quarterIndex, activeContract);
  tideSystem.banner = { ...banner, age: 0, pinned: true };
  tideSystem.decisionOptions = buildSluiceDecisionOptions(world, tideSystem, quarterIndex, activeContract);

  return { changed: true, prevIndex, nextIndex, banner: tideSystem.banner };
}

/** Directly sets tide state (used by deterministic shot presets and reset). */
export function setTideStateImmediate(tideSystem, world, stateIndex, quarterIndex, activeContract, customBanner = null) {
  const clamped = Math.max(0, Math.min(TIDE_STATES.length - 1, stateIndex));
  const target = TIDE_STATES[clamped];
  tideSystem.stateIndex = clamped;
  tideSystem.targetMeters = target.meters;
  tideSystem.displayMeters = target.meters;
  tideSystem.stateName = target.name;
  tideSystem.surgePulse = 0;
  tideSystem.worldFloodSummary = refreshWorldFloodCache(world, target.meters);

  if (customBanner) {
    tideSystem.banner = {
      headline: customBanner.headline,
      subline: customBanner.subline,
      meters: target.meters,
      label: target.label,
      stateName: target.name,
      rising: customBanner.rising ?? true,
      age: 0,
      pinned: true,
    };
  } else {
    const computed = computeTideConsequence(world, Math.max(0, clamped - 1), clamped, quarterIndex, activeContract);
    tideSystem.banner = { ...computed, age: 0, pinned: true };
  }
  tideSystem.decisionOptions = buildSluiceDecisionOptions(world, tideSystem, quarterIndex, activeContract);
}

/** Smoothly interpolates visual water height, ripple phase, and surge pulse each frame. */
export function stepTideSystem(tideSystem, dt) {
  tideSystem.waveTime += dt;
  const diff = tideSystem.targetMeters - tideSystem.displayMeters;
  if (Math.abs(diff) > 0.002) {
    tideSystem.displayMeters += diff * Math.min(1, dt * 4.2);
  } else {
    tideSystem.displayMeters = tideSystem.targetMeters;
  }
  if (tideSystem.surgePulse > 0) {
    tideSystem.surgePulse = Math.max(0, tideSystem.surgePulse - dt * 1.1);
  }
  tideSystem.banner.age += dt;
}

/**
 * Tide-aware A* pathfinder across the 84x84 archipelago grid.
 * Finds the shortest path combining dry walkable streets (foot) and flooded canals (boat),
 * transitioning seamlessly at adjacent quay/dock edges.
 */
export function findTideAwareRoute(world, startWx, startWy, goalWx, goalWy, tideMeters) {
  const sx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(startWx)));
  const sy = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(startWy)));
  let gx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(goalWx)));
  let gy = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(goalWy)));

  // If goal tile is solid building/landmark, snap to nearest traversable neighbor
  const goalTile = getTile(world, gx, gy);
  if (!goalTile || (!isTileWalkable(goalTile, tideMeters) && !isTileBoatable(goalTile, tideMeters))) {
    const offsets = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    for (let i = 0; i < offsets.length; i++) {
      const nt = getTile(world, gx + offsets[i][0], gy + offsets[i][1]);
      if (nt && (isTileWalkable(nt, tideMeters) || isTileBoatable(nt, tideMeters))) {
        gx = nt.tx;
        gy = nt.ty;
        break;
      }
    }
  }

  const totalNodes = MAP_SIZE * MAP_SIZE;
  const gScore = new Float32Array(totalNodes);
  gScore.fill(1e9);
  const cameFrom = new Int32Array(totalNodes);
  cameFrom.fill(-1);
  const nodeMode = new Uint8Array(totalNodes); // 1 = foot, 2 = boat
  const closed = new Uint8Array(totalNodes);

  // Binary min-heap storing [fScore, nodeIndex]
  const heapF = [];
  const heapIdx = [];
  const pushHeap = (f, idx) => {
    heapF.push(f);
    heapIdx.push(idx);
    let pos = heapF.length - 1;
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      if (heapF[parent] <= heapF[pos]) break;
      const tf = heapF[parent]; heapF[parent] = heapF[pos]; heapF[pos] = tf;
      const ti = heapIdx[parent]; heapIdx[parent] = heapIdx[pos]; heapIdx[pos] = ti;
      pos = parent;
    }
  };
  const popHeap = () => {
    const top = heapIdx[0];
    const lastF = heapF.pop();
    const lastI = heapIdx.pop();
    if (heapF.length > 0) {
      heapF[0] = lastF;
      heapIdx[0] = lastI;
      let pos = 0;
      const len = heapF.length;
      while (true) {
        const l = (pos << 1) + 1;
        const r = l + 1;
        let smallest = pos;
        if (l < len && heapF[l] < heapF[smallest]) smallest = l;
        if (r < len && heapF[r] < heapF[smallest]) smallest = r;
        if (smallest === pos) break;
        const tf = heapF[pos]; heapF[pos] = heapF[smallest]; heapF[smallest] = tf;
        const ti = heapIdx[pos]; heapIdx[pos] = heapIdx[smallest]; heapIdx[smallest] = ti;
        pos = smallest;
      }
    }
    return top;
  };

  const startIdx = sy * MAP_SIZE + sx;
  const goalIdx = gy * MAP_SIZE + gx;
  const startTile = getTile(world, sx, sy);
  gScore[startIdx] = 0;
  nodeMode[startIdx] = startTile && isTileBoatable(startTile, tideMeters) && !isTileWalkable(startTile, tideMeters) ? 2 : 1;
  pushHeap(Math.abs(gx - sx) + Math.abs(gy - sy), startIdx);

  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let bestFallbackIdx = startIdx;
  let bestFallbackDist = Math.abs(gx - sx) + Math.abs(gy - sy);
  let expanded = 0;
  let pops = 0;
  const MAX_EXPAND = 3600;
  const MAX_POPS = MAX_EXPAND * 4;

  while (heapIdx.length > 0 && expanded < MAX_EXPAND && pops < MAX_POPS) {
    const current = popHeap();
    pops += 1;
    if (closed[current]) continue;
    closed[current] = 1;
    expanded += 1;

    if (current === goalIdx) {
      bestFallbackIdx = goalIdx;
      break;
    }

    const cx = current % MAP_SIZE;
    const cy = (current - cx) / MAP_SIZE;
    const hNow = Math.abs(gx - cx) + Math.abs(gy - cy);
    if (hNow < bestFallbackDist) {
      bestFallbackDist = hNow;
      bestFallbackIdx = current;
    }

    const curMode = nodeMode[current];

    for (let d = 0; d < 4; d++) {
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nIdx = ny * MAP_SIZE + nx;
      if (closed[nIdx]) continue;

      const tile = world.tiles[nIdx];
      const walkOk = isTileWalkable(tile, tideMeters);
      const boatOk = isTileBoatable(tile, tideMeters);
      if (!walkOk && !boatOk) continue;

      let nextMode = curMode;
      let stepCost = 1.0;

      if (curMode === 2) {
        if (boatOk) {
          nextMode = 2;
          stepCost = 0.88; // Boats glide slightly faster along open canals
        } else {
          nextMode = 1;
          stepCost = 1.9; // Step ashore onto dry quay
        }
      } else {
        if (walkOk) {
          nextMode = 1;
          stepCost = 1.0;
        } else {
          nextMode = 2;
          stepCost = 1.9; // Launch boat into canal
        }
      }

      const tentativeG = gScore[current] + stepCost;
      if (tentativeG < gScore[nIdx]) {
        gScore[nIdx] = tentativeG;
        cameFrom[nIdx] = current;
        nodeMode[nIdx] = nextMode;
        const h = Math.abs(gx - nx) + Math.abs(gy - ny);
        pushHeap(tentativeG + h * 1.05, nIdx);
      }
    }
  }

  // Reconstruct path from goal (or closest reachable tile)
  const path = [];
  let cursor = bestFallbackIdx;
  let footSteps = 0;
  let boatSteps = 0;
  while (cursor !== -1 && path.length < totalNodes) {
    const px = cursor % MAP_SIZE;
    const py = (cursor - px) / MAP_SIZE;
    const mode = nodeMode[cursor] === 2 ? 'boat' : 'foot';
    if (mode === 'boat') boatSteps += 1;
    else footSteps += 1;
    path.push({ wx: px + 0.5, wy: py + 0.5, mode });
    if (cursor === startIdx) break;
    cursor = cameFrom[cursor];
  }
  path.reverse();

  return {
    path,
    reachable: bestFallbackIdx === goalIdx,
    footSteps,
    boatSteps,
    goalQuarter: getQuarterAt(world, goalWx, goalWy).name,
  };
}
