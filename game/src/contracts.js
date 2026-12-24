// Delivery contract system for "When the Tide Rewrites the Map".
// Generates 144 unique lantern delivery contracts across the 36 quarters and 2,592 named places,
// drives the dusk-to-night countdown clock, pickup & delivery scoring, streaks, and 7-delivery victory.

import { WORLD_STATS } from './world-generator.js';

export const DELIVERIES_TO_WIN = 7;
export const DUSK_DURATION_SECONDS = 240; // 4:00 until full dark

export const LANTERN_TYPES = Object.freeze([
  { id: 'blue', name: 'blue lantern', title: 'Blue Lantern', glassColor: '#6bc7e8', glowColor: 'rgba(107, 199, 232, 0.58)', frameColor: '#d9a84e' },
  { id: 'amber', name: 'amber lantern', title: 'Amber Lantern', glassColor: '#ffbe55', glowColor: 'rgba(255, 190, 85, 0.62)', frameColor: '#c98d3c' },
  { id: 'seaglass', name: 'sea-glass lantern', title: 'Sea-Glass Lantern', glassColor: '#77d4b3', glowColor: 'rgba(119, 212, 179, 0.55)', frameColor: '#cfa04c' },
  { id: 'saffron', name: 'saffron lantern', title: 'Saffron Lantern', glassColor: '#f59f47', glowColor: 'rgba(245, 159, 71, 0.60)', frameColor: '#bd7c35' },
  { id: 'copper', name: 'copper storm lantern', title: 'Copper Storm Lantern', glassColor: '#ffcf7a', glowColor: 'rgba(255, 207, 122, 0.62)', frameColor: '#c77041' },
  { id: 'ivory', name: 'harbor beacon lantern', title: 'Harbor Beacon Lantern', glassColor: '#fff0bd', glowColor: 'rgba(255, 240, 189, 0.60)', frameColor: '#d8aa54' },
]);

/** Formats remaining dusk seconds as M:SS (e.g. 161 -> "2:41"). */
export function formatDuskClock(seconds) {
  const clamped = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

/** Describes the best tide strategy for reaching a delivery destination. */
function buildTideAdviceForPlace(place) {
  if (place.floorElev <= 0.0) {
    return 'Raise tide (+1.0m+) for direct canal boat landing, or lower (-0.5m) for dry causeway';
  }
  if (place.floorElev <= 1.0) {
    return 'Market canal floats boats at +2.0m · Lower to +1.0m to walk dry cobbles';
  }
  return 'Approach canal edge by boat (+2.0m), then dismount (F) onto dry stone steps';
}

/** Generates exact 144 seeded delivery contracts spanning all 36 quarters and 2,592 named places. */
export function generateDeliveryContracts(world, rng) {
  const contracts = [];
  const total = WORLD_STATS.contracts; // 144

  // Contract #0: Curated flagship opening delivery — Blue Lantern to Observatory Steps
  const startQuay = world.namedLookups.startQuay;
  const obsSteps = world.namedLookups.observatorySteps;
  contracts.push({
    id: 'contract_0',
    index: 0,
    lantern: LANTERN_TYPES[0], // Blue Lantern
    pickupPlace: startQuay,
    deliveryPlace: obsSteps,
    tideAdvice: 'Canal open at +2.0m · Boat north along Market Canal, then step ashore at Observatory Steps',
    reward: 350,
    bonusTime: 22,
    distanceTiles: Math.round(Math.hypot(obsSteps.wx - startQuay.wx, obsSteps.wy - startQuay.wy)),
    alreadyCarried: true,
  });

  // Contract #1: Scenic Low Quarter boat delivery
  const lowCanal = world.namedLookups.lowQuarterCanal;
  const lhQuay = world.namedLookups.lighthouseQuay;
  contracts.push({
    id: 'contract_1',
    index: 1,
    lantern: LANTERN_TYPES[1], // Amber Lantern
    pickupPlace: obsSteps,
    deliveryPlace: lowCanal,
    tideAdvice: 'Keep tide +1.5m to +2.0m so Low Quarter Market floods into a fast boat canal',
    reward: 400,
    bonusTime: 24,
    distanceTiles: Math.round(Math.hypot(lowCanal.wx - obsSteps.wx, lowCanal.wy - obsSteps.wy)),
    alreadyCarried: false,
  });

  // Contract #2: Lighthouse Point delivery
  contracts.push({
    id: 'contract_2',
    index: 2,
    lantern: LANTERN_TYPES[2], // Sea-Glass Lantern
    pickupPlace: lowCanal,
    deliveryPlace: lhQuay,
    tideAdvice: 'Boat east at +2.0m or lower tide to +0.5m to cross Beacon Causeway dry',
    reward: 450,
    bonusTime: 26,
    distanceTiles: Math.round(Math.hypot(lhQuay.wx - lowCanal.wx, lhQuay.wy - lowCanal.wy)),
    alreadyCarried: false,
  });

  // Remaining 141 seeded contracts spanning all 36 quarters and 2,592 named places
  for (let i = 3; i < total; i++) {
    const originQ = world.quarters[(i * 5 + rng.int(0, 35)) % world.quarters.length];
    // Choose a neighboring or mid-range quarter (1 to 2 quarters away) so deliveries feel brisk and rewarding
    const dqX = rng.pick([-2, -1, 0, 1, 2]);
    const dqY = rng.pick([-2, -1, 0, 1, 2]);
    const destQx = Math.max(0, Math.min(world.quarterGrid - 1, originQ.qx + (dqX === 0 && dqY === 0 ? 1 : dqX)));
    const destQy = Math.max(0, Math.min(world.quarterGrid - 1, originQ.qy + dqY));
    const destQ = world.quarters[destQy * world.quarterGrid + destQx];

    const pickupPlace = rng.pick(originQ.places);
    let deliveryPlace = rng.pick(destQ.places);
    if (deliveryPlace.id === pickupPlace.id) {
      deliveryPlace = destQ.places[(deliveryPlace.index + 7) % destQ.places.length];
    }

    const dist = Math.max(8, Math.round(Math.hypot(deliveryPlace.wx - pickupPlace.wx, deliveryPlace.wy - pickupPlace.wy)));
    const lantern = LANTERN_TYPES[i % LANTERN_TYPES.length];

    contracts.push({
      id: `contract_${i}`,
      index: i,
      lantern,
      pickupPlace,
      deliveryPlace,
      tideAdvice: buildTideAdviceForPlace(deliveryPlace),
      reward: 250 + Math.min(350, dist * 9),
      bonusTime: 18 + Math.min(14, Math.floor(dist / 4)),
      distanceTiles: dist,
      alreadyCarried: false,
    });
  }

  return contracts;
}

/** Selects the next uncompleted contract closest to the player's current location for smooth open-world pacing. */
function pickNextContractIndex(manager, wx, wy) {
  let bestIdx = (manager.activeIndex + 1) % manager.contracts.length;
  let bestScore = Infinity;

  for (let i = 0; i < manager.contracts.length; i++) {
    if (manager.completedIds.has(manager.contracts[i].id)) continue;
    const c = manager.contracts[i];
    const pickupDist = Math.hypot(c.pickupPlace.wx - wx, c.pickupPlace.wy - wy);
    const routeLen = c.distanceTiles;
    // Prefer nearby pickup with a juicy 12-26 tile delivery run
    const score = pickupDist * 1.4 + Math.abs(routeLen - 18) * 0.6;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** Creates the live contract manager state. */
export function createContractManager(world, rng) {
  const contracts = generateDeliveryContracts(world, rng);
  const first = contracts[0];
  return {
    contracts,
    activeIndex: 0,
    activeContract: first,
    phase: first.alreadyCarried ? 'deliver' : 'pickup',
    completedCount: 0,
    targetDeliveries: DELIVERIES_TO_WIN,
    completedIds: new Set(),
    visitedPlaces: new Set([first.pickupPlace.id]),
    score: 0,
    streak: 1,
    bestStreak: 1,
    duskTotal: DUSK_DURATION_SECONDS,
    duskRemaining: 161, // Starts at 2:41 to dusk for dramatic golden-hour urgency
    duskProgress: 0.33, // 0 = bright amber dusk, 0.5 = deep dusk, 1.0 = full night
    status: 'playing', // 'playing' | 'won' | 'lost'
    completionCard: null,
    completionTimer: 0,
    pickupFlash: 0,
  };
}

/** Returns the current active target place (pickup post or delivery destination). */
export function getActiveObjectivePlace(manager) {
  if (!manager || !manager.activeContract) return null;
  return manager.phase === 'pickup'
    ? manager.activeContract.pickupPlace
    : manager.activeContract.deliveryPlace;
}

/** Builds the crisp Task Card headline (e.g. "Deliver the blue lantern to Observatory Steps — 2:41 to dusk"). */
export function getTaskCardHeadline(manager) {
  const contract = manager.activeContract;
  if (!contract) return 'Patrol the flooded archipelago';
  const clock = formatDuskClock(manager.duskRemaining);
  if (manager.phase === 'pickup') {
    return `Pick up the ${contract.lantern.name} at ${contract.pickupPlace.name} — ${clock} to dusk`;
  }
  return `Deliver the ${contract.lantern.name} to ${contract.deliveryPlace.name} — ${clock} to dusk`;
}

/** Advances dusk timer, checks pickup/delivery radii, updates score/streak/win-lose. */
export function stepContracts(manager, player, world, dt, frozen = false) {
  const events = [];

  if (manager.pickupFlash > 0) {
    manager.pickupFlash = Math.max(0, manager.pickupFlash - dt * 1.5);
  }
  if (manager.completionTimer > 0 && !frozen) {
    manager.completionTimer = Math.max(0, manager.completionTimer - dt);
    if (manager.completionTimer === 0) {
      manager.completionCard = null;
    }
  }

  if (manager.status !== 'playing' || frozen) {
    return events;
  }

  // Advance dusk -> night clock
  manager.duskRemaining = Math.max(0, manager.duskRemaining - dt);
  manager.duskProgress = Math.max(0, Math.min(1, 1 - manager.duskRemaining / manager.duskTotal));

  if (manager.duskRemaining <= 0) {
    manager.status = 'lost';
    events.push('lost');
    return events;
  }

  const target = getActiveObjectivePlace(manager);
  if (!target) return events;

  const dist = Math.hypot(player.wx - target.wx, player.wy - target.wy);
  if (dist <= 1.75) {
    manager.visitedPlaces.add(target.id);

    if (manager.phase === 'pickup') {
      manager.phase = 'deliver';
      manager.pickupFlash = 1.0;
      events.push('pickup');
    } else {
      const done = manager.activeContract;
      manager.completedIds.add(done.id);
      manager.completedCount += 1;
      manager.streak += 1;
      manager.bestStreak = Math.max(manager.bestStreak, manager.streak);
      const streakBonus = (manager.streak - 1) * 75;
      const totalEarned = done.reward + streakBonus;
      manager.score += totalEarned;
      manager.duskRemaining = Math.min(manager.duskTotal, manager.duskRemaining + done.bonusTime);
      manager.duskProgress = Math.max(0, Math.min(1, 1 - manager.duskRemaining / manager.duskTotal));

      manager.completionCard = {
        title: `${done.lantern.title.toUpperCase()} DELIVERED`,
        placeName: done.deliveryPlace.name,
        quarterName: done.deliveryPlace.quarterName,
        reward: totalEarned,
        streak: manager.streak,
        bonusTime: done.bonusTime,
        deliveriesDone: manager.completedCount,
        deliveriesTarget: manager.targetDeliveries,
        lanternColor: done.lantern.glassColor,
      };
      manager.completionTimer = 4.6;
      events.push('delivered');

      if (manager.completedCount >= manager.targetDeliveries) {
        manager.status = 'won';
        events.push('won');
      } else {
        const nextIdx = manager.completedCount < 3
          ? manager.completedCount
          : pickNextContractIndex(manager, player.wx, player.wy);
        manager.activeIndex = nextIdx;
        manager.activeContract = manager.contracts[nextIdx];
        // If courier is already standing right on the next pickup place, go straight to deliver
        const nextPickupDist = Math.hypot(
          player.wx - manager.activeContract.pickupPlace.wx,
          player.wy - manager.activeContract.pickupPlace.wy,
        );
        manager.phase = nextPickupDist <= 2.2 ? 'deliver' : 'pickup';
      }
    }
  }

  return events;
}

/** Resets contracts, dusk clock, streak, and score for a fresh night run. */
export function resetContractManager(manager) {
  const first = manager.contracts[0];
  manager.activeIndex = 0;
  manager.activeContract = first;
  manager.phase = 'deliver';
  manager.completedCount = 0;
  manager.completedIds.clear();
  manager.visitedPlaces.clear();
  manager.visitedPlaces.add(first.pickupPlace.id);
  manager.score = 0;
  manager.streak = 1;
  manager.bestStreak = 1;
  manager.duskRemaining = 161;
  manager.duskProgress = 0.33;
  manager.status = 'playing';
  manager.completionCard = null;
  manager.completionTimer = 0;
  manager.pickupFlash = 0;
}
