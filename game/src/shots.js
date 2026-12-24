// Deterministic seeded screenshot presets for "When the Tide Rewrites the Map".
// Supports ?shot=cover, ?shot=map, ?shot=boat, and ?shot=night (plus aliases start/play/end).
// Every shot stages real world, tide, contract, route, and camera state with a frozen dusk clock.

import { getQuarterAt, findNearestSluice } from './world-generator.js';
import { setTideStateImmediate } from './tide-system.js';
import { refreshActiveRoute } from './player-boat.js';

const SHOT_ALIASES = Object.freeze({
  cover: 'cover',
  start: 'cover',
  map: 'map',
  boat: 'boat',
  play: 'boat',
  night: 'night',
  end: 'night',
});

/** Reads `?shot=` and `?seed=` query parameters from the current browser URL. */
export function parseShotParams(searchString = typeof window !== 'undefined' ? window.location.search : '') {
  const params = new URLSearchParams(searchString);
  const rawShot = (params.get('shot') || '').trim().toLowerCase();
  const shot = SHOT_ALIASES[rawShot] || null;
  const rawSeed = Number(params.get('seed'));
  const seed = Number.isFinite(rawSeed) && rawSeed > 0 ? Math.floor(rawSeed) : 1;
  return { shot, seed };
}

/** Stages a deterministic, frozen-timer gameplay frame for the requested shot mode. */
export function applyShotPreset(shotName, state) {
  const { world, tideSystem, player, contracts, camera } = state;

  state.shotMode = shotName;
  state.frozen = true;
  state.fixedRenderTime = 14.4;
  state.mapOpen = false;
  state.heroScaleBoost = 1.46;
  contracts.completionCard = null;
  contracts.completionTimer = 0;

  if (shotName === 'cover') {
    // COVER SHOT: Saffron Market Sluice Quay at Tide +2.0m
    // Flooded Market Street canal on the left + dry stepped quay & stalls on the right,
    // Brass Sluice Gate behind, large foreground courier + moored lantern boat lower-left/center,
    // Horizon landmarks above, banner "TIDE +2m — MARKET STREET IS A CANAL NOW",
    // Task card "Deliver the blue lantern to Observatory Steps — 2:41 to dusk", Decision card & Minimap.
    const startQuay = world.namedLookups.startQuay; // tx=35, ty=21 (Saffron Market Sluice)
    const obsSteps = world.namedLookups.observatorySteps;

    contracts.activeIndex = 0;
    contracts.activeContract = contracts.contracts[0];
    contracts.activeContract.deliveryPlace = obsSteps;
    contracts.phase = 'deliver';
    contracts.completedCount = 2;
    contracts.streak = 3;
    contracts.score = 1150;
    contracts.duskRemaining = 161; // 2:41 to dusk
    contracts.duskProgress = 0.34;
    contracts.status = 'playing';

    player.inBoat = false;
    player.wx = startQuay.wx + 0.15;
    player.wy = startQuay.wy + 1.15;
    player.boatWx = startQuay.wx - 1.05; // Floating right beside courier in flooded Market Street!
    player.boatWy = startQuay.wy + 1.25;
    player.facingAngle = Math.PI * 0.25;
    player.walkCycle = 0.4;
    player.waypoint = null;

    setTideStateImmediate(
      tideSystem,
      world,
      8, // +2.0m Market Flood
      8, // Saffron Market quarter
      contracts.activeContract,
      {
        headline: 'TIDE +2m — MARKET STREET IS A CANAL NOW',
        subline: 'Flooded cobbles float lantern boats · Upper terrace quay stays dry on foot',
        rising: true,
      },
    );

    camera.wx = player.wx - 0.1;
    camera.wy = player.wy - 0.85;
    camera.zoom = 1.02;
    camera.anchorX = 0.43;
    camera.anchorY = 0.72;
    camera.refElev = 1.6;
    state.heroScaleBoost = 1.52;
  } else if (shotName === 'boat') {
    // BOAT SHOT: Courier actively boating down the flooded Low Quarter Market street past striped stalls!
    // Banner: "LOW QUARTER FLOODED — BOAT ROUTE OPEN"
    const lowCanal = world.namedLookups.lowQuarterCanal; // tx=34, ty=37 (Tidewater Market)
    const lhQuay = world.namedLookups.lighthouseQuay;

    contracts.activeIndex = 2;
    contracts.activeContract = contracts.contracts[2];
    contracts.activeContract.deliveryPlace = lhQuay;
    contracts.phase = 'deliver';
    contracts.completedCount = 4;
    contracts.streak = 4;
    contracts.score = 2150;
    contracts.duskRemaining = 118; // 1:58 to dusk
    contracts.duskProgress = 0.51;
    contracts.status = 'playing';

    player.inBoat = true;
    player.wx = lowCanal.wx + 0.35;
    player.wy = lowCanal.wy - 0.3;
    player.boatWx = player.wx;
    player.boatWy = player.wy;
    player.facingAngle = -Math.PI * 0.45;
    player.boatAngle = -Math.PI * 0.45;
    player.oarCycle = 1.1;
    player.waypoint = null;
    player.wakeTrail = [
      { wx: player.wx + 0.05, wy: player.wy + 0.75, angle: player.boatAngle, life: 0.92, maxLife: 1.15 },
      { wx: player.wx + 0.1, wy: player.wy + 1.45, angle: player.boatAngle, life: 0.62, maxLife: 1.15 },
      { wx: player.wx + 0.12, wy: player.wy + 2.15, angle: player.boatAngle, life: 0.35, maxLife: 1.15 },
    ];

    setTideStateImmediate(
      tideSystem,
      world,
      8, // +2.0m Market Flood -> Low Quarter Market street is a vibrant navigable canal
      14, // Tidewater Market quarter
      contracts.activeContract,
      {
        headline: 'LOW QUARTER FLOODED — BOAT ROUTE OPEN',
        subline: 'Market stalls stand dry on plinths · Glide past awnings to reach Harbor Cut',
        rising: true,
      },
    );

    camera.wx = player.wx;
    camera.wy = player.wy - 0.85;
    camera.zoom = 1.04;
    camera.anchorX = 0.44;
    camera.anchorY = 0.72;
    camera.refElev = 1.6;
    state.heroScaleBoost = 1.48;
  } else if (shotName === 'map') {
    // MAP SHOT: Full 36-quarter archipelago map overlay open over the live dusk city,
    // showing all quarter names, tide flood overlay, 48 landmarks, and active route line.
    const startQuay = world.namedLookups.startQuay;
    contracts.activeIndex = 0;
    contracts.activeContract = contracts.contracts[0];
    contracts.phase = 'deliver';
    contracts.completedCount = 3;
    contracts.streak = 3;
    contracts.score = 1525;
    contracts.duskRemaining = 142;
    contracts.duskProgress = 0.41;
    contracts.status = 'playing';

    player.inBoat = false;
    player.wx = startQuay.wx;
    player.wy = startQuay.wy + 1.0;
    player.boatWx = startQuay.wx - 1.0;
    player.boatWy = startQuay.wy + 1.0;

    setTideStateImmediate(
      tideSystem,
      world,
      7, // +1.5m Low Quarter Flood (shows rich contrast of deep canals, flooded streets, tidal wash & dry ridges!)
      8,
      contracts.activeContract,
      {
        headline: 'TIDE +1.5m — LOW QUARTER FLOODED, RIDGE DRY',
        subline: 'Click any quarter to plot a tide-aware foot & boat route across 2,592 places',
        rising: true,
      },
    );

    camera.wx = player.wx;
    camera.wy = player.wy - 0.7;
    camera.zoom = 1.0;
    camera.anchorX = 0.44;
    camera.anchorY = 0.70;
    state.mapOpen = true;
  } else if (shotName === 'night') {
    // NIGHT SHOT: Starry night delivery at Lighthouse Quarter (Beacon Point),
    // sweeping lighthouse beam, blazing lanterns & water reflections, Contract Complete card visible!
    const lhQuay = world.namedLookups.lighthouseQuay; // tx=49, ty=6 (Beacon Point beside Great Lighthouse at tx=49, ty=4!)

    contracts.activeIndex = 3;
    contracts.activeContract = contracts.contracts[3];
    contracts.phase = 'deliver';
    contracts.completedCount = 6;
    contracts.streak = 5;
    contracts.score = 3425;
    contracts.duskRemaining = 34; // 0:34 before full dark
    contracts.duskProgress = 0.88; // Deep starry night!
    contracts.status = 'playing';
    contracts.completionCard = {
      title: 'BLUE LANTERN DELIVERED',
      placeName: 'Lighthouse Quay',
      quarterName: 'Beacon Point',
      reward: 525,
      streak: 5,
      bonusTime: 26,
      deliveriesDone: 6,
      deliveriesTarget: 7,
      lanternColor: '#6bc7e8',
    };
    contracts.completionTimer = 4.6;

    player.inBoat = false;
    player.wx = lhQuay.wx + 0.2;
    player.wy = lhQuay.wy + 0.55;
    player.boatWx = lhQuay.wx + 1.85; // Moored in Lighthouse Cove harbor water right beside the steps!
    player.boatWy = lhQuay.wy + 0.35;
    player.facingAngle = -Math.PI * 0.25;
    player.walkCycle = 0.2;

    setTideStateImmediate(
      tideSystem,
      world,
      5, // +0.5m Quay Lip -> Beacon Causeway is DRY stone while the harbor cove stays deep teal!
      3, // Beacon Point quarter
      contracts.activeContract,
      {
        headline: 'TIDE +0.5m — LIGHTHOUSE CAUSEWAY RISES DRY',
        subline: 'Night lanterns blaze across Beacon Point · Harbor cove stays deep for moorings',
        rising: false,
      },
    );

    camera.wx = lhQuay.wx + 0.1;
    camera.wy = lhQuay.wy - 0.65;
    camera.zoom = 1.02;
    camera.anchorX = 0.49;
    camera.anchorY = 0.72;
    camera.refElev = 1.4;
    state.heroScaleBoost = 1.42;
  }

  player.currentQuarter = getQuarterAt(world, player.wx, player.wy);
  player.nearSluice = findNearestSluice(world, player.wx, player.wy);
  refreshActiveRoute(player, world, tideSystem, contracts);
}
