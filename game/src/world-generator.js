// World generator for "When the Tide Rewrites the Map".
// Produces a seeded 6x6 archipelago city: 36 quarters x 72 named places = 2,592 named places,
// 48 landmarks, 36 sluice gates, interconnected canals, tidal causeways, market streets, bridges,
// props, moored boats, NPC walkers, and circling harbor gulls.

export const WORLD_STATS = Object.freeze({
  quarters: 36,
  placesPerQuarter: 72,
  totalPlaces: 2592,
  landmarks: 48,
  contracts: 144,
  tideStates: 12,
});

export const QUARTER_GRID = 6;
export const QUARTER_SIZE = 14;
export const MAP_SIZE = QUARTER_GRID * QUARTER_SIZE; // 84 x 84 tiles = 7,056 tiles

export const TILE_KIND = Object.freeze({
  CANAL: 'canal',
  CAUSEWAY: 'causeway',
  STREET: 'street',
  TERRACE: 'terrace',
  BRIDGE: 'bridge',
  BUILDING: 'building',
  PLAZA: 'plaza',
  SLUICE: 'sluice',
  LANDMARK: 'landmark',
  DOCK: 'dock',
});

/** Deterministic Mulberry32 PRNG with utility samplers. */
export function createSeededRandom(seed) {
  let state = (Number(seed) >>> 0) || 1;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    range(min, max) {
      return min + next() * (max - min);
    },
    pick(list) {
      return list[Math.floor(next() * list.length)];
    },
    chance(probability) {
      return next() < probability;
    },
  };
}

/** Twelve distinct architectural district archetypes cycling across the 36 quarters. */
export const DISTRICT_ARCHETYPES = [
  {
    id: 'harbor',
    label: 'Harbor Quays',
    wallColors: ['#f2e2c2', '#e4ca9e', '#d9a482', '#cfd9ce', '#e6c58a'],
    roofColors: ['#c85434', '#a84228', '#387d73', '#ce773a', '#8c3e32'],
    trimColor: '#3f8578',
    awningPairs: [['#c64e32', '#f7ebd2'], ['#d28a38', '#f5e7ca'], ['#2e6f6a', '#f4e6ca']],
    elevBias: -0.5,
    treeDensity: 0.24,
    stallDensity: 0.38,
    roofStyle: 'gabled',
    roofPool: ['gabled', 'gabled', 'stepped', 'hipped', 'terrace', 'mansard'],
  },
  {
    id: 'market_dome',
    label: 'Market Dome',
    wallColors: ['#f6e6c4', '#ebd2a6', '#e6b78f', '#d5ded4', '#ecc87e'],
    roofColors: ['#cc5b36', '#b1482c', '#3c8679', '#d4823a', '#316a6c'],
    trimColor: '#d9a344',
    awningPairs: [['#ca4c30', '#f8ecd2'], ['#367a6e', '#f6e8cc'], ['#db8c36', '#f9edd4']],
    elevBias: 0.0,
    treeDensity: 0.28,
    stallDensity: 0.56,
    roofStyle: 'domed',
    roofPool: ['hipped', 'gabled', 'terrace', 'domed', 'stepped', 'terrace'],
  },
  {
    id: 'clocktower',
    label: 'Clocktower Ward',
    wallColors: ['#efe0c2', '#dfc8a2', '#d7b596', '#cbd6cf', '#e4c78c'],
    roofColors: ['#ad472e', '#923a26', '#3d7670', '#315d64', '#be6938'],
    trimColor: '#e0ae4e',
    awningPairs: [['#a8462e', '#f4e8cd'], ['#3f7068', '#f5e8ce'], ['#c78436', '#f4e7cb']],
    elevBias: 0.5,
    treeDensity: 0.30,
    stallDensity: 0.32,
    roofStyle: 'mansard',
    roofPool: ['mansard', 'stepped', 'gabled', 'hipped', 'terrace', 'domed'],
  },
  {
    id: 'lighthouse',
    label: 'Lighthouse Point',
    wallColors: ['#f6ead2', '#e7d5b4', '#e4bda0', '#cde0da', '#ebd098'],
    roofColors: ['#c24930', '#a03b28', '#33756d', '#2b5e66', '#cc733c'],
    trimColor: '#e8bc5c',
    awningPairs: [['#b8452e', '#f7ebd2'], ['#28636b', '#f3e6cb'], ['#d0843a', '#f6e9ce']],
    elevBias: 0.0,
    treeDensity: 0.32,
    stallDensity: 0.24,
    roofStyle: 'hipped',
    roofPool: ['hipped', 'gabled', 'terrace', 'mansard', 'stepped', 'domed'],
  },
  {
    id: 'terraced_gardens',
    label: 'Terraced Gardens',
    wallColors: ['#f4e6ca', '#e8d4af', '#e5bc96', '#d6e0ce', '#edd092'],
    roofColors: ['#d1663e', '#bc5232', '#47866f', '#c97b3a', '#9e4730'],
    trimColor: '#568f64',
    awningPairs: [['#548655', '#f7ebd2'], ['#cf793c', '#f7ead0'], ['#3c7a6e', '#f5e8cc']],
    elevBias: 1.0,
    treeDensity: 0.58,
    stallDensity: 0.26,
    roofStyle: 'terrace',
    roofPool: ['terrace', 'terrace', 'hipped', 'gabled', 'domed', 'stepped'],
  },
  {
    id: 'sluice_works',
    label: 'Sluice Works',
    wallColors: ['#e7d7b8', '#d6c29e', '#cfa78a', '#c4d2ce', '#dec088'],
    roofColors: ['#9b482f', '#3c706a', '#823b29', '#2f5a60', '#ba6b3a'],
    trimColor: '#d49d40',
    awningPairs: [['#96482f', '#f0e2c6'], ['#3c6f68', '#f1e4c9'], ['#c48138', '#f2e5ca']],
    elevBias: -0.5,
    treeDensity: 0.20,
    stallDensity: 0.30,
    roofStyle: 'stepped',
    roofPool: ['stepped', 'gabled', 'mansard', 'terrace', 'hipped', 'gabled'],
  },
  {
    id: 'observatory',
    label: 'Observatory Steps',
    wallColors: ['#f7ebd2', '#ead7b4', '#e2c09e', '#d2e2dc', '#eed294'],
    roofColors: ['#3f867b', '#2f6f68', '#c45b39', '#386d78', '#d1823c'],
    trimColor: '#e6b858',
    awningPairs: [['#37786e', '#f8ecd4'], ['#ce853a', '#f7ead0'], ['#b94e34', '#f6e9ce']],
    elevBias: 1.0,
    treeDensity: 0.38,
    stallDensity: 0.24,
    roofStyle: 'domed',
    roofPool: ['terrace', 'hipped', 'domed', 'gabled', 'mansard', 'terrace'],
  },
  {
    id: 'ferry_yards',
    label: 'Ferry Yards',
    wallColors: ['#ebd8b6', '#dcc59e', '#d6a584', '#c9d7d2', '#e4c184'],
    roofColors: ['#b84f32', '#9e4129', '#3b7470', '#c77239', '#2f5d66'],
    trimColor: '#d29a42',
    awningPairs: [['#b44c30', '#f4e6ca'], ['#356c70', '#f4e6cc'], ['#cb853a', '#f5e8ce']],
    elevBias: -1.0,
    treeDensity: 0.22,
    stallDensity: 0.34,
    roofStyle: 'gabled',
    roofPool: ['gabled', 'stepped', 'hipped', 'terrace', 'mansard', 'gabled'],
  },
  {
    id: 'bell_foundry',
    label: 'Bell Foundry',
    wallColors: ['#ecd9b8', '#ddc5a0', '#d8ae8d', '#cad5cd', '#e5c488'],
    roofColors: ['#a9462d', '#8e3824', '#4a7f74', '#be6836', '#336268'],
    trimColor: '#e2ab48',
    awningPairs: [['#a4442c', '#f5e7cc'], ['#c47e36', '#f6e8ce'], ['#3d7369', '#f4e6ca']],
    elevBias: 0.5,
    treeDensity: 0.24,
    stallDensity: 0.28,
    roofStyle: 'mansard',
    roofPool: ['mansard', 'gabled', 'stepped', 'hipped', 'terrace', 'domed'],
  },
  {
    id: 'lantern_guild',
    label: 'Lantern Guildhall',
    wallColors: ['#f6e7c8', '#ead4ae', '#e6b892', '#d2dfd8', '#efc980'],
    roofColors: ['#c95b37', '#3f8479', '#b24b2e', '#d48238', '#33696e'],
    trimColor: '#ebb958',
    awningPairs: [['#ce6b34', '#f8ecd4'], ['#37766d', '#f7ead0'], ['#be4c32', '#f6e8cd']],
    elevBias: 0.0,
    treeDensity: 0.30,
    stallDensity: 0.42,
    roofStyle: 'domed',
    roofPool: ['hipped', 'gabled', 'domed', 'terrace', 'stepped', 'mansard'],
  },
  {
    id: 'salt_arcades',
    label: 'Salt Arcades',
    wallColors: ['#f5ead4', '#e8d7b8', '#e2b995', '#cfe0d9', '#ebd094'],
    roofColors: ['#c8603c', '#b04e32', '#44827a', '#cf7d3b', '#32666d'],
    trimColor: '#d4a64e',
    awningPairs: [['#c25836', '#f8eed8'], ['#457f75', '#f7ecd4'], ['#d48a3a', '#f7ebd2']],
    elevBias: -0.5,
    treeDensity: 0.28,
    stallDensity: 0.48,
    roofStyle: 'terrace',
    roofPool: ['terrace', 'gabled', 'hipped', 'stepped', 'mansard', 'domed'],
  },
  {
    id: 'conservatory',
    label: 'Conservatory Isles',
    wallColors: ['#f4e8ce', '#e6d6b6', '#e0be9c', '#cfe2d6', '#ebd196'],
    roofColors: ['#438c80', '#36786e', '#c45d3b', '#4d8768', '#ce7c3a'],
    trimColor: '#deb052',
    awningPairs: [['#458578', '#f8eed6'], ['#ce7e3c', '#f7ebd2'], ['#5a8756', '#f6ead0']],
    elevBias: 0.5,
    treeDensity: 0.58,
    stallDensity: 0.28,
    roofStyle: 'terrace',
    roofPool: ['terrace', 'domed', 'hipped', 'gabled', 'terrace', 'mansard'],
  },
];

/** 36 bespoke quarter names matching the 6x6 archipelago grid. */
const QUARTER_NAMES = [
  'Northwind Shoals', 'Gullwatch Harbor', 'Observatory Steps', 'Beacon Point', 'Saltwind Quays', 'Eastern Lantern Reach',
  'Rope Walk Yards', 'Clocktower Ward', 'Saffron Market', 'Brass Sluice Works', 'Amber Cisterns', 'Tidal Mill Basin',
  'Ferryman Locks', 'Copper Dome Arcade', 'Tidewater Market', 'Archway Crossing', 'Olive Terraces', 'Bell Foundry Quay',
  'Drydock Shallows', 'Lantern Guildhall', 'Sunken Causeway', 'Spice Canal Ward', 'Glass Conservatory', 'Sea-Glass Steps',
  'Oarwright Basin', 'Limestone Plazas', 'Low Quarter Arcade', 'Cypress Ridge', 'Mooring Point', 'Harbor Crane Yards',
  'Southern Breakwater', 'Driftwood Flats', 'Tidebell Pier', 'Saffron Viaduct', 'Old Customhouse', 'Dusklight Spit',
];

/** Archetype index assigned to each of the 36 quarters so neighbors contrast vividly. */
const QUARTER_ARCHETYPE_MAP = [
  0, 7, 6, 3, 10, 0,
  7, 2, 1, 5, 4, 8,
  5, 1, 10, 2, 4, 8,
  7, 9, 5, 1, 11, 6,
  0, 4, 10, 4, 7, 5,
  3, 0, 9, 2, 8, 3,
];

const PLACE_ADJECTIVES = [
  'Amber', 'Brass', 'Copper', 'Saffron', 'Tidal', 'Limestone', 'Lantern', 'Gilded',
  'Weathered', 'Salt', 'Arched', 'Sunlit', 'Mooring', 'Harbor', 'Quiet', 'Stepped',
  'Old', 'Upper', 'Lower', 'Flooded', 'Sunken', 'Windward', 'Leeward', 'Ochre',
  'Terracotta', 'Cypress', 'Olive', 'Sea-Glass', 'Beacon', 'Cobbled', 'Sluice', 'Ferry',
  'Clockwork', 'Spiced', 'Painted', 'Wrought', 'Mossy', 'Carved', 'Dusk', 'Silver',
  'Timber', 'Velvet', 'Linen', 'Canal', 'Reed', 'Gull', 'Bell', 'Cistern',
];

const PLACE_NOUNS_BY_KIND = {
  dock: ['Slipway', 'Landing', 'Pier', 'Quay', 'Jetty', 'Mooring'],
  street: ['Arcade', 'Lane', 'Walk', 'Row', 'Passage', 'Stall'],
  terrace: ['Steps', 'Terrace', 'Balcony', 'Court', 'Overlook', 'Promenade'],
  causeway: ['Causeway', 'Ford', 'Flagstones', 'Crossing', 'Stones', 'Spit'],
  bridge: ['Arch', 'Footbridge', 'Span', 'Viaduct', 'Bridgehead', 'Parapet'],
  plaza: ['Square', 'Market', 'Cistern', 'Well', 'Courtyard', 'Piazza'],
  sluice: ['Sluice Wheel', 'Lock Gate', 'Valve House', 'Tide Gauge', 'Weir', 'Spillway'],
  landmark: ['Spire Steps', 'Dome Porch', 'Tower Gate', 'Beacon Walk', 'Hall Steps', 'Portico'],
  canal: ['Canal Bend', 'Watergate', 'Boat Arch', 'Basin', 'Reach', 'Cut'],
};

const LANDMARK_TEMPLATES = [
  { kind: 'lighthouse', prefix: 'Great Lighthouse', height: 5.0, color: '#f5e8ce', accent: '#c94c2e', beacon: '#ffe28c', horizon: true },
  { kind: 'clocktower', prefix: 'Brass Clocktower', height: 4.6, color: '#ead8b8', accent: '#dfa948', beacon: '#ffd57a', horizon: true },
  { kind: 'market_dome', prefix: 'Copper Market Dome', height: 3.7, color: '#f2e0c2', accent: '#3d8a7e', beacon: '#ffcf6e', horizon: true },
  { kind: 'observatory', prefix: 'Grand Observatory', height: 4.3, color: '#f4e7cd', accent: '#3a8076', beacon: '#7ad8f0', horizon: true },
  { kind: 'sluice_tower', prefix: 'Tidewheel Lockhouse', height: 3.4, color: '#e2cfb4', accent: '#d29a40', beacon: '#ffbd5e', horizon: true },
  { kind: 'bell_spire', prefix: 'Harbor Bell Spire', height: 4.3, color: '#ecdac0', accent: '#be5033', beacon: '#ffda86', horizon: true },
  { kind: 'conservatory', prefix: 'Glass Conservatory', height: 3.2, color: '#ece2cd', accent: '#4c9487', beacon: '#f9e08f', horizon: false },
  { kind: 'crane', prefix: 'Harbor Gantry Crane', height: 4.1, color: '#8f5d38', accent: '#dba546', beacon: '#ffd276', horizon: true },
];

const LANTERN_COLORS = ['#ffd479', '#7ac7dc', '#ff9d5c', '#f4c45c', '#88d4b8', '#f5b27a'];

/** Safe tile lookup returning null outside the 84x84 archipelago bounds. */
export function getTile(world, tx, ty) {
  if (tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) return null;
  return world.tiles[ty * MAP_SIZE + tx];
}

/** Returns the quarter object containing world coordinates (wx, wy). */
export function getQuarterAt(world, wx, wy) {
  const qx = Math.max(0, Math.min(QUARTER_GRID - 1, Math.floor(wx / QUARTER_SIZE)));
  const qy = Math.max(0, Math.min(QUARTER_GRID - 1, Math.floor(wy / QUARTER_SIZE)));
  return world.quarters[qy * QUARTER_GRID + qx];
}

/** Finds the closest named place to (wx, wy). */
export function findNearestPlace(world, wx, wy) {
  const quarter = getQuarterAt(world, wx, wy);
  let best = quarter.places[0];
  let bestDist = Infinity;
  for (let i = 0; i < quarter.places.length; i++) {
    const place = quarter.places[i];
    const d = Math.hypot(place.wx - wx, place.wy - wy);
    if (d < bestDist) {
      bestDist = d;
      best = place;
    }
  }
  return best;
}

/** Finds the closest sluice gate across all 36 quarters. */
export function findNearestSluice(world, wx, wy) {
  let best = world.sluices[0];
  let bestDist = Infinity;
  for (let i = 0; i < world.sluices.length; i++) {
    const sluice = world.sluices[i];
    const d = Math.hypot(sluice.wx - wx, sluice.wy - wy);
    if (d < bestDist) {
      bestDist = d;
      best = sluice;
    }
  }
  return { sluice: best, distance: bestDist };
}

/** Constructs one tile record with defaults. */
function makeTile(tx, ty, quarterIndex) {
  return {
    tx,
    ty,
    quarterIndex,
    kind: TILE_KIND.STREET,
    floorElev: 1.5,
    deckElev: 1.5,
    buildingHeight: 0,
    buildingWidth: 0.44,
    wallColor: '#ead9bc',
    roofColor: '#b65336',
    trimColor: '#4c8478',
    roofStyle: 'gabled',
    windowsLit: 0,
    windowSeed: 0,
    windowPattern: 0,
    hasAwning: false,
    awningColors: null,
    awningSide: 0,
    hasBanner: false,
    bannerColor: '#c45234',
    hasBalcony: false,
    hasRoofGarden: false,
    hasLantern: false,
    lanternColor: '#ffd479',
    hasTree: false,
    treeVariant: 0,
    hasStall: false,
    stallColor: null,
    floodProp: null, // 'crates' | 'barrels' | 'signpost' | null
    bridgeAxis: null,
    landmarkId: null,
    sluiceId: null,
    placeId: null,
    floodedCache: false,
    walkableCache: true,
    boatableCache: false,
  };
}

/** Carves the architectural street/canal/terrace/building layout inside a single 14x14 quarter. */
function layoutQuarterTiles(world, quarter, rng) {
  const { x0, y0, size, index, archetype, qx, qy } = quarter;
  const isMarketHero = qx === 2 && qy === 1;       // Saffron Market (cover showcase)
  const isLowMarketHero = qx === 2 && qy === 2;    // Tidewater Market (boat showcase)
  const isLighthouseHero = qx === 3 && qy === 0;   // Beacon Point (night showcase)
  const isObservatoryHero = qx === 2 && qy === 0;  // Observatory Steps (cover target)

  const streetElev = isMarketHero
    ? 1.0
    : isLowMarketHero
      ? 1.0
      : isLighthouseHero
        ? 0.5
        : Math.max(-0.5, Math.min(2.0, 1.0 + archetype.elevBias));

  const terraceElev = isMarketHero
    ? 2.5
    : isObservatoryHero
      ? 3.0
      : Math.max(2.0, Math.min(3.5, 2.5 + Math.max(0, archetype.elevBias)));

  const causewayElev = isLighthouseHero ? 0.5 : (rng.chance(0.5) ? 0.0 : -0.5);

  for (let ly = 0; ly < size; ly++) {
    for (let lx = 0; lx < size; lx++) {
      const tx = x0 + lx;
      const ty = y0 + ly;
      const tile = getTile(world, tx, ty);
      tile.windowSeed = rng.int(1, 99999);
      tile.windowPattern = rng.int(0, 3);
      tile.buildingWidth = rng.range(0.39, 0.46);
      tile.wallColor = rng.pick(archetype.wallColors);
      tile.roofColor = rng.pick(archetype.roofColors);
      tile.trimColor = archetype.trimColor;
      tile.roofStyle = archetype.roofPool ? rng.pick(archetype.roofPool) : archetype.roofStyle;
      tile.hasBanner = rng.chance(0.28);
      tile.bannerColor = rng.pick(['#c84b31', '#2f7a70', '#d88c32', '#943c38', '#3c6e85']);
      tile.hasBalcony = rng.chance(0.32);
      tile.hasRoofGarden = tile.roofStyle === 'terrace' && rng.chance(0.68);

      // Perimeter canals frame every quarter so the archipelago is a true navigable canal network.
      const isNorthCanal = ly === 0;
      const isWestCanal = lx === 0;
      const isMainCrossCanal = lx === 6 || ly === 6;
      const isMarketAvenue = (lx === 7 || lx === 8) || (ly === 7 || ly === 8);
      const isUpperTerrace = (lx === 3 || lx === 11) || (ly === 3 || ly === 11);

      if (isNorthCanal || isWestCanal) {
        // Bridges connect adjacent quarters at midpoints (4, 10) and tidal causeways at (7)
        if ((isNorthCanal && (lx === 4 || lx === 10)) || (isWestCanal && (ly === 4 || ly === 10))) {
          tile.kind = TILE_KIND.BRIDGE;
          tile.floorElev = -2.0;
          tile.deckElev = 2.0;
          tile.bridgeAxis = isNorthCanal ? 'y' : 'x';
          tile.hasLantern = true;
        } else if ((isNorthCanal && lx === 7) || (isWestCanal && ly === 7)) {
          tile.kind = TILE_KIND.CAUSEWAY;
          tile.floorElev = causewayElev;
          tile.deckElev = causewayElev;
          tile.hasLantern = true;
        } else {
          tile.kind = TILE_KIND.CANAL;
          tile.floorElev = -2.5;
          tile.deckElev = -2.5;
        }
        continue;
      }

      // Hero Saffron Market quarter: wide 3-tile flooded market canal + spacious dry stepped quay promenade!
      if (isMarketHero) {
        if (lx >= 4 && lx <= 6) {
          // Wide Market Street that floods into a grand navigable canal at +2.0m!
          tile.kind = TILE_KIND.STREET;
          tile.floorElev = 1.0;
          tile.deckElev = 1.0;
          // Submerged street lamps poking out of floodwater
          if ((lx === 4 && (ly === 5 || ly === 9)) || (lx === 6 && (ly === 3 || ly === 6 || ly === 10))) {
            tile.hasLantern = true;
          }
          // Half-submerged market stalls & floating crates/barrels/signposts directly in the flooded street!
          if (lx === 4 && (ly === 4 || ly === 7 || ly === 10)) {
            tile.hasStall = true;
            tile.stallColor = rng.pick(archetype.awningPairs);
          } else if (lx === 6 && ly === 5) {
            tile.hasStall = true;
            tile.stallColor = ['#c84c30', '#f8ecd2'];
          } else if ((lx === 5 && (ly === 4 || ly === 6 || ly === 10)) || (lx === 4 && ly === 8)) {
            tile.floodProp = (ly % 3 === 0) ? 'barrels' : (ly % 2 === 0 ? 'crates' : 'signpost');
          } else if (lx === 6 && (ly === 4 || ly === 9)) {
            tile.floodProp = ly === 4 ? 'signpost' : 'barrels';
          }
        } else if (lx >= 7 && lx <= 9) {
          // Spacious dry stepped stone quay & market promenade directly beside the flooded canal!
          tile.kind = (lx === 7 && ly === 6) ? TILE_KIND.SLUICE : (lx === 8 ? TILE_KIND.PLAZA : TILE_KIND.TERRACE);
          tile.floorElev = lx === 7 ? 2.4 : 2.6;
          tile.deckElev = tile.floorElev;
          if ((lx === 7 && (ly === 4 || ly === 8 || ly === 11)) || (lx === 9 && (ly === 5 || ly === 9))) {
            tile.hasLantern = true;
          }
          if (lx === 8 && (ly === 5 || ly === 8 || ly === 10)) {
            tile.hasStall = true;
            tile.stallColor = rng.pick(archetype.awningPairs);
          }
          if (lx === 9 && (ly === 4 || ly === 7 || ly === 11)) {
            tile.hasTree = true;
            tile.treeVariant = (ly % 2);
          }
        } else if (ly === 5 && lx >= 2 && lx <= 3) {
          // Tidal causeway branch
          tile.kind = TILE_KIND.CAUSEWAY;
          tile.floorElev = 0.0;
          tile.deckElev = 0.0;
        } else if (ly === 6 && (lx === 2 || lx === 3)) {
          tile.kind = TILE_KIND.CANAL;
          tile.floorElev = -2.0;
          tile.deckElev = -2.0;
        } else if (lx === 3 && ly === 7) {
          tile.kind = TILE_KIND.BRIDGE;
          tile.floorElev = -1.5;
          tile.deckElev = 2.5;
          tile.bridgeAxis = 'x';
          tile.hasLantern = true;
        } else if (lx === 10 && ly >= 8 && ly <= 12) {
          // Keep lower-right foreground open terrace with trees so hero & quay stay 100% unobstructed
          tile.kind = TILE_KIND.TERRACE;
          tile.floorElev = 2.6;
          tile.deckElev = 2.6;
          if (ly === 9 || ly === 11) {
            tile.hasTree = true;
            tile.treeVariant = ly === 9 ? 1 : 0;
          }
          if (ly === 10) tile.hasLantern = true;
        } else if (lx === 1 || lx === 12 || ly === 2 || ly === 12) {
          tile.kind = TILE_KIND.TERRACE;
          tile.floorElev = 2.6;
          tile.deckElev = 2.6;
          if (rng.chance(0.36)) {
            tile.hasTree = true;
            tile.treeVariant = rng.int(0, 1);
          }
          if (rng.chance(0.24)) tile.hasLantern = true;
        } else {
          tile.kind = TILE_KIND.BUILDING;
          tile.floorElev = 2.6;
          tile.deckElev = 2.6;
          tile.buildingHeight = rng.range(1.4, 2.9);
          tile.windowsLit = rng.int(3, 7);
          tile.hasAwning = rng.chance(0.68);
          tile.awningColors = rng.pick(archetype.awningPairs);
          tile.awningSide = lx < 5 ? 1 : 0;
        }
        continue;
      }

      // Hero Low Quarter Market (boat shot): wide 3-tile flooded market street with water-level stalls & arches!
      if (isLowMarketHero) {
        if (lx >= 5 && lx <= 7) {
          if (ly === 3 && lx === 6) {
            tile.kind = TILE_KIND.BRIDGE;
            tile.floorElev = 0.0;
            tile.deckElev = 2.6;
            tile.bridgeAxis = 'x';
            tile.hasLantern = true;
          } else {
            tile.kind = TILE_KIND.STREET;
            tile.floorElev = 1.0;
            tile.deckElev = 1.0;
            if ((lx === 5 && (ly === 5 || ly === 7 || ly === 9)) || (lx === 7 && (ly === 4 || ly === 6 || ly === 8))) {
              tile.hasStall = true;
              tile.stallColor = rng.pick(archetype.awningPairs);
            }
            if ((lx === 5 && (ly === 6 || ly === 10)) || (lx === 7 && (ly === 5 || ly === 9))) {
              tile.hasLantern = true;
            }
            if ((lx === 5 && ly === 8) || (lx === 7 && ly === 7) || (lx === 6 && ly === 5)) {
              tile.floodProp = lx === 6 ? 'crates' : (ly % 2 === 0 ? 'barrels' : 'signpost');
            }
          }
        } else if (lx === 4 || lx === 8) {
          tile.kind = TILE_KIND.TERRACE;
          tile.floorElev = 2.5;
          tile.deckElev = 2.5;
          if (ly >= 2 && ly <= 11 && ly % 3 === 1) {
            tile.hasStall = true;
            tile.stallColor = rng.pick(archetype.awningPairs);
          }
          if (ly % 3 === 0) tile.hasLantern = true;
          if (ly === 4 || ly === 10) {
            tile.hasTree = true;
            tile.treeVariant = ly === 4 ? 0 : 1;
          }
        } else if (lx === 9 && ly >= 8 && ly <= 12) {
          // Keep foreground right open so hero boat + foaming wake are completely clear!
          tile.kind = TILE_KIND.TERRACE;
          tile.floorElev = 2.5;
          tile.deckElev = 2.5;
          if (ly === 9) {
            tile.hasTree = true;
            tile.treeVariant = 1;
          }
        } else if (lx === 3 || lx === 11 || ly === 3 || ly === 11) {
          tile.kind = TILE_KIND.STREET;
          tile.floorElev = 1.0;
          tile.deckElev = 1.0;
        } else {
          tile.kind = TILE_KIND.BUILDING;
          tile.floorElev = 2.5;
          tile.deckElev = 2.5;
          tile.buildingHeight = rng.range(1.5, 3.0);
          tile.windowsLit = rng.int(3, 7);
          tile.hasAwning = rng.chance(0.76);
          tile.awningColors = rng.pick(archetype.awningPairs);
          tile.awningSide = lx < 6 ? 1 : 0;
        }
        continue;
      }

      // Hero Lighthouse Quarter (night shot): deep harbor channel beside a risen dry lantern-lined causeway!
      if (isLighthouseHero) {
        if ((lx >= 9 && ly >= 3 && ly <= 11) || (lx === 8 && ly >= 7 && ly <= 11)) {
          tile.kind = TILE_KIND.CANAL;
          tile.floorElev = -2.5;
          tile.deckElev = -2.5;
        } else if ((ly === 7 && lx >= 4 && lx <= 7) || (lx === 7 && ly >= 7 && ly <= 10)) {
          // Prominent risen dry stone causeway lined with glowing lanterns!
          tile.kind = TILE_KIND.CAUSEWAY;
          tile.floorElev = 0.5;
          tile.deckElev = 0.5;
          if (lx === 4 || lx === 6 || ly === 8 || ly === 10) tile.hasLantern = true;
        } else if (lx >= 5 && lx <= 8 && ly >= 4 && ly <= 6) {
          tile.kind = TILE_KIND.PLAZA;
          tile.floorElev = 2.0;
          tile.deckElev = 2.0;
          if ((lx === 6 && ly === 5) || (lx === 8 && ly === 5) || (lx === 8 && ly === 6)) tile.hasLantern = true;
        } else if (lx === 6 && ly >= 8 && ly <= 10) {
          // Low terrace step beside causeway keeping foreground open and bright
          tile.kind = TILE_KIND.TERRACE;
          tile.floorElev = 1.6;
          tile.deckElev = 1.6;
          if (ly === 9) {
            tile.hasTree = true;
            tile.treeVariant = 0;
          }
        } else if (lx === 4 || ly === 4 || lx === 10 || ly === 11) {
          tile.kind = TILE_KIND.TERRACE;
          tile.floorElev = 2.0;
          tile.deckElev = 2.0;
          if (rng.chance(0.36)) tile.hasLantern = true;
          if (rng.chance(0.32)) {
            tile.hasTree = true;
            tile.treeVariant = rng.int(0, 1);
          }
        } else if (lx >= 1 && lx <= 3 && ly >= 8 && ly <= 10) {
          tile.kind = TILE_KIND.CANAL;
          tile.floorElev = -2.0;
          tile.deckElev = -2.0;
        } else {
          tile.kind = TILE_KIND.BUILDING;
          tile.floorElev = 2.0;
          tile.deckElev = 2.0;
          tile.buildingHeight = rng.range(1.4, 2.8);
          tile.windowsLit = rng.int(4, 8);
          tile.hasAwning = rng.chance(0.5);
          tile.awningColors = rng.pick(archetype.awningPairs);
          tile.awningSide = rng.int(0, 1);
        }
        continue;
      }

      // General procedural quarter layout with rich mix of canals, tidal streets, terraces, and buildings
      if (isMainCrossCanal && ((lx === 6 && ly >= 2 && ly <= 12) || (ly === 6 && lx >= 2 && lx <= 12))) {
        if ((lx === 6 && ly === 9) || (ly === 6 && lx === 9)) {
          tile.kind = TILE_KIND.BRIDGE;
          tile.floorElev = -1.5;
          tile.deckElev = 2.0;
          tile.bridgeAxis = lx === 6 ? 'x' : 'y';
          tile.hasLantern = true;
        } else if ((lx === 6 && ly === 3) || (ly === 6 && lx === 3)) {
          tile.kind = TILE_KIND.CAUSEWAY;
          tile.floorElev = causewayElev;
          tile.deckElev = causewayElev;
          tile.hasLantern = true;
        } else {
          tile.kind = TILE_KIND.STREET;
          tile.floorElev = streetElev;
          tile.deckElev = streetElev;
          if (rng.chance(0.24)) tile.hasLantern = true;
          if (streetElev <= 1.0 && rng.chance(0.22)) {
            tile.floodProp = rng.pick(['crates', 'barrels', 'signpost']);
          }
        }
      } else if (isMarketAvenue && (lx === 7 || ly === 7)) {
        tile.kind = rng.chance(0.35) ? TILE_KIND.PLAZA : TILE_KIND.STREET;
        tile.floorElev = streetElev + 0.5;
        tile.deckElev = tile.floorElev;
        if (rng.chance(archetype.stallDensity * 0.55)) {
          tile.hasStall = true;
          tile.stallColor = rng.pick(archetype.awningPairs);
        }
        if (rng.chance(0.24)) tile.hasLantern = true;
      } else if (isUpperTerrace) {
        tile.kind = TILE_KIND.TERRACE;
        tile.floorElev = terraceElev;
        tile.deckElev = terraceElev;
        if (rng.chance(archetype.treeDensity * 0.65)) {
          tile.hasTree = true;
          tile.treeVariant = rng.int(0, 1);
        }
        if (rng.chance(0.20)) tile.hasLantern = true;
      } else if ((lx === 1 && ly === 8) || (lx === 8 && ly === 1)) {
        tile.kind = TILE_KIND.DOCK;
        tile.floorElev = 1.0;
        tile.deckElev = 1.0;
        tile.hasLantern = true;
      } else {
        // Varied isometric building blocks
        tile.kind = TILE_KIND.BUILDING;
        tile.floorElev = terraceElev;
        tile.deckElev = terraceElev;
        tile.buildingHeight = rng.range(1.4, 3.4);
        tile.windowsLit = rng.int(2, 7);
        if (rng.chance(0.46 + archetype.stallDensity * 0.28)) {
          tile.hasAwning = true;
          tile.awningColors = rng.pick(archetype.awningPairs);
          tile.awningSide = rng.int(0, 1);
        }
      }
    }
  }

  // Place this quarter's dedicated Sluice Gate beside a canal/street junction
  const sluiceLx = isMarketHero ? 7 : isLowMarketHero ? 8 : isLighthouseHero ? 5 : 5;
  const sluiceLy = isMarketHero ? 6 : isLowMarketHero ? 6 : isLighthouseHero ? 6 : 5;
  const sluiceTile = getTile(world, x0 + sluiceLx, y0 + sluiceLy);
  sluiceTile.kind = TILE_KIND.SLUICE;
  sluiceTile.floorElev = Math.max(2.0, sluiceTile.floorElev);
  sluiceTile.deckElev = sluiceTile.floorElev;
  sluiceTile.buildingHeight = 0;
  sluiceTile.hasStall = false;
  sluiceTile.hasTree = false;
  sluiceTile.hasLantern = true;
  const sluice = {
    id: `sluice_${index}`,
    name: `${quarter.name} Sluice`,
    quarterIndex: index,
    quarterName: quarter.name,
    wx: x0 + sluiceLx + 0.5,
    wy: y0 + sluiceLy + 0.5,
    tx: x0 + sluiceLx,
    ty: y0 + sluiceLy,
    wheelAngle: rng.range(0, Math.PI * 2),
  };
  sluiceTile.sluiceId = sluice.id;
  quarter.sluiceGate = sluice;
  world.sluices.push(sluice);
}

/** Places exact 48 iconic landmarks across the 36 quarters (1 per quarter + 12 grand twin monuments). */
function placeLandmarks(world, rng) {
  let landmarkCounter = 0;

  const addLandmark = (quarter, lx, ly, template, customName) => {
    const tx = quarter.x0 + lx;
    const ty = quarter.y0 + ly;
    const tile = getTile(world, tx, ty);
    tile.kind = TILE_KIND.LANDMARK;
    tile.buildingHeight = template.height;
    tile.floorElev = Math.max(2.5, tile.floorElev);
    tile.deckElev = tile.floorElev;
    tile.wallColor = template.color;
    tile.roofColor = template.accent;
    tile.trimColor = template.beacon;
    tile.hasTree = false;
    tile.hasStall = false;
    tile.hasLantern = true;

    const id = `landmark_${landmarkCounter}`;
    const landmark = {
      id,
      index: landmarkCounter,
      name: customName || `${quarter.name.split(' ')[0]} ${template.prefix}`,
      kind: template.kind,
      quarterIndex: quarter.index,
      quarterName: quarter.name,
      wx: tx + 0.5,
      wy: ty + 0.5,
      tx,
      ty,
      height: template.height,
      color: template.color,
      accent: template.accent,
      beaconColor: template.beacon,
      horizonVisible: template.horizon,
    };
    tile.landmarkId = id;
    quarter.landmarks.push(landmark);
    world.landmarks.push(landmark);
    landmarkCounter += 1;
  };

  // Primary landmark in every one of the 36 quarters (36 landmarks)
  for (let qi = 0; qi < world.quarters.length; qi++) {
    const q = world.quarters[qi];
    let template = LANDMARK_TEMPLATES[qi % LANDMARK_TEMPLATES.length];
    let lx = 9;
    let ly = 4;
    let customName = null;

    if (q.qx === 3 && q.qy === 0) {
      template = LANDMARK_TEMPLATES[0]; // Great Lighthouse
      lx = 7;
      ly = 4;
      customName = 'Beacon Point Great Lighthouse';
    } else if (q.qx === 2 && q.qy === 0) {
      template = LANDMARK_TEMPLATES[3]; // Grand Observatory
      lx = 6;
      ly = 5;
      customName = 'Observatory Steps Dome';
    } else if (q.qx === 1 && q.qy === 1) {
      template = LANDMARK_TEMPLATES[1]; // Brass Clocktower
      lx = 9;
      ly = 4;
      customName = 'Ward Brass Clocktower';
    } else if (q.qx === 2 && q.qy === 1) {
      template = LANDMARK_TEMPLATES[2]; // Copper Market Dome
      lx = 10;
      ly = 4;
      customName = 'Saffron Copper Market Dome';
    } else if (q.qx === 3 && q.qy === 1) {
      template = LANDMARK_TEMPLATES[4]; // Tidewheel Lockhouse
      lx = 9;
      ly = 4;
      customName = 'Grand Tidewheel Lockhouse';
    } else if (q.qx === 5 && q.qy === 4) {
      template = LANDMARK_TEMPLATES[7]; // Harbor Gantry Crane
      lx = 9;
      ly = 4;
      customName = 'Harbor Yards Gantry Crane';
    }

    addLandmark(q, lx, ly, template, customName);
  }

  // 12 secondary grand landmarks in prominent harbor & central quarters (36 + 12 = 48 exact landmarks)
  const secondaryQuarters = [1, 2, 3, 7, 8, 9, 13, 14, 19, 20, 22, 26];
  for (let i = 0; i < secondaryQuarters.length; i++) {
    const q = world.quarters[secondaryQuarters[i]];
    const template = LANDMARK_TEMPLATES[(i + 2) % LANDMARK_TEMPLATES.length];
    const lx = i % 2 === 0 ? 2 : 12;
    const ly = i % 3 === 0 ? 10 : 9;
    addLandmark(q, lx, ly, template, `${q.name} ${template.prefix.split(' ').slice(-1)[0]}`);
  }
}

/** Generates exact 72 unique named places per quarter = 2,592 named places total. */
function populateNamedPlaces(world, rng) {
  const usedNames = new Set();
  let placeCounter = 0;

  for (let qi = 0; qi < world.quarters.length; qi++) {
    const quarter = world.quarters[qi];
    const candidates = [];

    // Gather all traversable & quay-adjacent tiles inside this quarter
    for (let ly = 0; ly < quarter.size; ly++) {
      for (let lx = 0; lx < quarter.size; lx++) {
        const tx = quarter.x0 + lx;
        const ty = quarter.y0 + ly;
        const tile = getTile(world, tx, ty);
        if (tile.kind !== TILE_KIND.BUILDING && tile.kind !== TILE_KIND.LANDMARK) {
          candidates.push(tile);
        }
      }
    }

    // Prioritize curated hero landmark places first so contracts can reference them directly
    const curated = [];
    if (quarter.qx === 2 && quarter.qy === 0) {
      const obsTile = getTile(world, quarter.x0 + 6, quarter.y0 + 7);
      if (obsTile) curated.push({ tile: obsTile, name: 'Observatory Steps' });
    }
    if (quarter.qx === 3 && quarter.qy === 0) {
      const lhTile = getTile(world, quarter.x0 + 7, quarter.y0 + 6);
      if (lhTile) curated.push({ tile: lhTile, name: 'Lighthouse Quay' });
    }
    if (quarter.qx === 2 && quarter.qy === 1) {
      const mktTile = getTile(world, quarter.x0 + 7, quarter.y0 + 7);
      if (mktTile) curated.push({ tile: mktTile, name: 'Saffron Market Sluice Quay' });
    }
    if (quarter.qx === 2 && quarter.qy === 2) {
      const lowTile = getTile(world, quarter.x0 + 6, quarter.y0 + 9);
      if (lowTile) curated.push({ tile: lowTile, name: 'Low Quarter Market Canal' });
    }

    // Deterministic shuffle of remaining candidates
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      const tmp = candidates[i];
      candidates[i] = candidates[j];
      candidates[j] = tmp;
    }

    const quarterPrefix = quarter.name.split(' ')[0];
    let createdInQuarter = 0;

    const createPlaceOnTile = (tile, forcedName) => {
      const nounPool = PLACE_NOUNS_BY_KIND[tile.kind] || PLACE_NOUNS_BY_KIND.street;
      let name = forcedName;
      if (!name) {
        for (let attempt = 0; attempt < 24; attempt++) {
          const adj = PLACE_ADJECTIVES[(placeCounter * 7 + attempt * 13 + qi * 5) % PLACE_ADJECTIVES.length];
          const noun = nounPool[(placeCounter + attempt) % nounPool.length];
          const candidateName = attempt < 8
            ? `${adj} ${noun}`
            : `${quarterPrefix} ${adj} ${noun}`;
          if (!usedNames.has(candidateName)) {
            name = candidateName;
            break;
          }
        }
        if (!name) name = `${quarterPrefix} Lantern Post ${createdInQuarter + 1}`;
      }
      usedNames.add(name);

      const place = {
        id: `place_${placeCounter}`,
        index: placeCounter,
        name,
        quarterIndex: qi,
        quarterName: quarter.name,
        kind: tile.kind,
        wx: tile.tx + 0.5,
        wy: tile.ty + 0.5,
        tx: tile.tx,
        ty: tile.ty,
        floorElev: tile.floorElev,
        lanternColor: LANTERN_COLORS[placeCounter % LANTERN_COLORS.length],
        isDock: tile.kind === TILE_KIND.DOCK || tile.kind === TILE_KIND.SLUICE,
      };
      tile.placeId = place.id;
      quarter.places.push(place);
      world.places.push(place);
      world.placesById.set(place.id, place);
      placeCounter += 1;
      createdInQuarter += 1;
    };

    for (let i = 0; i < curated.length; i++) {
      createPlaceOnTile(curated[i].tile, curated[i].name);
    }

    let cursor = 0;
    while (createdInQuarter < WORLD_STATS.placesPerQuarter) {
      const tile = candidates[cursor % candidates.length];
      cursor += 1;
      createPlaceOnTile(tile, null);
    }
  }
}

/** Populates ambient moored skiffs, NPC walkers, and circling gulls for a bustling archipelago. */
function populateLivingWorld(world, rng) {
  const cloakColors = ['#9c4734', '#4d6f67', '#b88240', '#5a5047', '#7b4c3b', '#3b5c63'];
  const hullColors = ['#6e462d', '#5d3b26', '#7b5033', '#4f3322'];

  // Moored wooden lantern boats along canals and market edges (108 boats across 36 quarters)
  for (let qi = 0; qi < world.quarters.length; qi++) {
    const q = world.quarters[qi];
    let placed = 0;
    for (let attempt = 0; attempt < 40 && placed < 3; attempt++) {
      const tx = q.x0 + rng.int(0, q.size - 1);
      const ty = q.y0 + rng.int(0, q.size - 1);
      const tile = getTile(world, tx, ty);
      if (tile && (tile.kind === TILE_KIND.CANAL || (tile.kind === TILE_KIND.STREET && tile.floorElev <= 1.0))) {
        world.mooredBoats.push({
          wx: tx + 0.5 + rng.range(-0.18, 0.18),
          wy: ty + 0.5 + rng.range(-0.18, 0.18),
          tx,
          ty,
          angle: rng.pick([0, Math.PI / 2, Math.PI, -Math.PI / 2]),
          hullColor: rng.pick(hullColors),
          lanternColor: rng.pick(LANTERN_COLORS),
          bobPhase: rng.range(0, Math.PI * 2),
        });
        placed += 1;
      }
    }
  }

  // Ensure vibrant extra moored boats in the hero quarters for rich framing
  const heroBoatSpots = [
    { wx: 33.4, wy: 21.6, angle: Math.PI * 0.5 }, // Saffron Market flooded street
    { wx: 33.6, wy: 18.2, angle: Math.PI * 0.5 },
    { wx: 34.4, wy: 35.4, angle: Math.PI * 0.5 }, // Low Quarter canal
    { wx: 34.6, wy: 37.8, angle: -Math.PI * 0.5 },
    { wx: 51.4, wy: 6.8, angle: 0.2 },            // Lighthouse cove
  ];
  for (let i = 0; i < heroBoatSpots.length; i++) {
    const spot = heroBoatSpots[i];
    world.mooredBoats.push({
      wx: spot.wx,
      wy: spot.wy,
      tx: Math.floor(spot.wx),
      ty: Math.floor(spot.wy),
      angle: spot.angle,
      hullColor: hullColors[i % hullColors.length],
      lanternColor: LANTERN_COLORS[i % LANTERN_COLORS.length],
      bobPhase: i * 1.1,
    });
  }

  // NPC walkers strolling dry terraces and market quays (144 citizens across 36 quarters)
  for (let qi = 0; qi < world.quarters.length; qi++) {
    const q = world.quarters[qi];
    let placed = 0;
    for (let attempt = 0; attempt < 50 && placed < 4; attempt++) {
      const tx = q.x0 + rng.int(1, q.size - 2);
      const ty = q.y0 + rng.int(1, q.size - 2);
      const tile = getTile(world, tx, ty);
      if (tile && (tile.kind === TILE_KIND.TERRACE || tile.kind === TILE_KIND.PLAZA || tile.kind === TILE_KIND.STREET)) {
        world.npcs.push({
          wx: tx + 0.5,
          wy: ty + 0.5,
          homeWx: tx + 0.5,
          homeWy: ty + 0.5,
          vx: 0,
          vy: 0,
          dir: rng.int(0, 3),
          walkPhase: rng.range(0, Math.PI * 2),
          speed: rng.range(0.45, 0.85),
          cloakColor: rng.pick(cloakColors),
          hasLantern: rng.chance(0.65),
          pauseTimer: rng.range(0, 2),
        });
        placed += 1;
      }
    }
  }

  // Extra lively citizens on the Saffron Market dry quay promenade, Low Quarter plinths, and Lighthouse causeway
  const heroNpcSpots = [
    { wx: 36.2, wy: 19.6 },
    { wx: 36.6, wy: 21.8 },
    { wx: 36.4, wy: 23.2 },
    { wx: 37.3, wy: 20.8 },
    { wx: 37.1, wy: 22.6 },
    { wx: 32.4, wy: 36.2 },
    { wx: 36.4, wy: 35.6 },
    { wx: 36.2, wy: 37.2 },
    { wx: 47.6, wy: 5.5 },
    { wx: 48.6, wy: 6.2 },
  ];
  for (let i = 0; i < heroNpcSpots.length; i++) {
    const spot = heroNpcSpots[i];
    world.npcs.push({
      wx: spot.wx,
      wy: spot.wy,
      homeWx: spot.wx,
      homeWy: spot.wy,
      vx: 0,
      vy: 0,
      dir: i % 4,
      walkPhase: i * 1.3,
      speed: 0.55,
      cloakColor: cloakColors[i % cloakColors.length],
      hasLantern: true,
      pauseTimer: 0.4,
    });
  }

  // Harbor gulls gliding in circular thermal arcs across the archipelago
  for (let i = 0; i < 36; i++) {
    const q = world.quarters[i];
    world.gulls.push({
      centerWx: q.x0 + 7 + rng.range(-3, 3),
      centerWy: q.y0 + 7 + rng.range(-3, 3),
      radius: rng.range(3.2, 6.4),
      angle: rng.range(0, Math.PI * 2),
      angularSpeed: rng.range(0.18, 0.36) * (rng.chance(0.5) ? 1 : -1),
      altitude: rng.range(5.2, 7.8),
      wingPhase: rng.range(0, Math.PI * 2),
    });
  }
}

/** Master seeded generator producing the entire 36-quarter archipelago city. */
export function generateArchipelagoWorld(seed = 1) {
  const rng = createSeededRandom(seed);
  const world = {
    seed,
    stats: WORLD_STATS,
    mapSize: MAP_SIZE,
    quarterSize: QUARTER_SIZE,
    quarterGrid: QUARTER_GRID,
    quarters: [],
    tiles: new Array(MAP_SIZE * MAP_SIZE),
    places: [],
    placesById: new Map(),
    landmarks: [],
    sluices: [],
    mooredBoats: [],
    npcs: [],
    gulls: [],
  };

  // Create the 36 quarters
  for (let qy = 0; qy < QUARTER_GRID; qy++) {
    for (let qx = 0; qx < QUARTER_GRID; qx++) {
      const index = qy * QUARTER_GRID + qx;
      const archetype = DISTRICT_ARCHETYPES[QUARTER_ARCHETYPE_MAP[index]];
      world.quarters.push({
        index,
        qx,
        qy,
        x0: qx * QUARTER_SIZE,
        y0: qy * QUARTER_SIZE,
        size: QUARTER_SIZE,
        name: QUARTER_NAMES[index],
        archetype,
        sluiceGate: null,
        places: [],
        landmarks: [],
      });
    }
  }

  // Initialize tile array
  for (let ty = 0; ty < MAP_SIZE; ty++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const qx = Math.floor(tx / QUARTER_SIZE);
      const qy = Math.floor(ty / QUARTER_SIZE);
      const qi = qy * QUARTER_GRID + qx;
      world.tiles[ty * MAP_SIZE + tx] = makeTile(tx, ty, qi);
    }
  }

  // Carve architecture & streets inside all 36 quarters
  for (let qi = 0; qi < world.quarters.length; qi++) {
    layoutQuarterTiles(world, world.quarters[qi], rng);
  }

  // Place exact 48 landmarks
  placeLandmarks(world, rng);

  // Place exact 2,592 named places (36 x 72)
  populateNamedPlaces(world, rng);

  // Spawn ambient boats, citizens, and gulls
  populateLivingWorld(world, rng);

  // Cache key showcase places for deterministic starts and shot presets
  world.namedLookups = {
    startQuay: world.places.find((p) => p.name === 'Saffron Market Sluice Quay') || world.places[0],
    observatorySteps: world.places.find((p) => p.name === 'Observatory Steps') || world.places[10],
    lighthouseQuay: world.places.find((p) => p.name === 'Lighthouse Quay') || world.places[20],
    lowQuarterCanal: world.places.find((p) => p.name === 'Low Quarter Market Canal') || world.places[30],
  };

  return world;
}
