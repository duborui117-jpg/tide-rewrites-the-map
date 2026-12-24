// Bootloader and main simulation/render loop for "When the Tide Rewrites the Map".
// Initializes the seeded 36-quarter archipelago world, tide system, 144 contracts,
// foreground courier & lantern boat, procedural WebAudio soundscape, keyboard/mouse input,
// and deterministic ?shot= modes (cover, map, boat, night).

import { MAP_SIZE, createSeededRandom, generateArchipelagoWorld, getQuarterAt } from './world-generator.js';
import {
  buildSluiceDecisionOptions,
  changeTideLevel,
  createTideSystem,
  setTideStateImmediate,
  stepTideSystem,
} from './tide-system.js';
import {
  createContractManager,
  resetContractManager,
  stepContracts,
} from './contracts.js';
import {
  adaptPlayerToTideShift,
  createPlayerState,
  refreshActiveRoute,
  toggleBoatMount,
  updatePlayerAndWorldActors,
} from './player-boat.js';
import { createInputController } from './input.js';
import { createSoundEngine } from './audio.js';
import { renderCityScene, screenToWorld } from './render-city.js';
import { renderHud } from './render-hud.js';
import { applyShotPreset, parseShotParams } from './shots.js';

const FIXED_STEP = 1 / 60;

/** Builds a fresh live game state for the given seed. */
function buildInitialGameState(seed, shotName) {
  const world = generateArchipelagoWorld(seed);
  const contractRng = createSeededRandom(seed * 7919 + 17);
  const tideSystem = createTideSystem(world, 8); // Start at +2.0m Market Flood (flooded & dry streets side-by-side!)
  const contracts = createContractManager(world, contractRng);
  const player = createPlayerState(world, tideSystem);

  // Sync decision options with the opening Saffron Market quarter & Blue Lantern contract
  const qIdx = player.currentQuarter ? player.currentQuarter.index : 8;
  tideSystem.decisionOptions = buildSluiceDecisionOptions(world, tideSystem, qIdx, contracts.activeContract);
  refreshActiveRoute(player, world, tideSystem, contracts);

  const state = {
    seed,
    shotMode: shotName,
    frozen: Boolean(shotName),
    fixedRenderTime: 14.4,
    elapsedTime: 14.4,
    mapOpen: false,
    heroScaleBoost: 1.44,
    lastVisibleElementCount: 0,
    world,
    tideSystem,
    contracts,
    player,
    camera: {
      wx: player.wx,
      wy: player.wy - 0.75,
      zoom: 1.0,
      anchorX: 0.43,
      anchorY: 0.72,
      refElev: 1.6,
    },
    hudRegions: {
      minimap: null,
      decisions: [],
      fullMapChart: null,
      mapTideButtons: [],
      restartButton: null,
    },
  };

  if (shotName) {
    applyShotPreset(shotName, state);
  }
  return state;
}

/** Updates screen-reader accessible live status line without rendering visible DOM clutter. */
function announceStatus(statusEl, message) {
  if (statusEl) statusEl.textContent = message;
}

/** Resets gameplay cleanly to the opening dusk run on the current seed. */
function restartNightRun(state, audio, statusEl) {
  state.frozen = false;
  state.shotMode = null;
  state.mapOpen = false;
  resetContractManager(state.contracts);
  setTideStateImmediate(
    state.tideSystem,
    state.world,
    8,
    8,
    state.contracts.activeContract,
    {
      headline: 'TIDE +2m — MARKET STREET IS A CANAL NOW',
      subline: 'Flooded cobbles float lantern boats · Upper terrace quay stays dry on foot',
      rising: true,
    },
  );
  const freshPlayer = createPlayerState(state.world, state.tideSystem);
  Object.assign(state.player, freshPlayer);
  state.camera.wx = state.player.wx;
  state.camera.wy = state.player.wy - 0.75;
  refreshActiveRoute(state.player, state.world, state.tideSystem, state.contracts);
  audio.playTideShift(true);
  announceStatus(statusEl, 'New dusk run begun. Deliver 7 lanterns before full dark.');
}

/** Triggers a city-wide tide shift (+1 raise or -1 lower), adapts courier/boat, recalculates routes & plays water audio. */
function executeTideAction(state, delta, audio, statusEl) {
  if (state.contracts.status !== 'playing') return;
  const qIdx = state.player.currentQuarter ? state.player.currentQuarter.index : 8;
  const result = changeTideLevel(
    state.tideSystem,
    state.world,
    delta,
    qIdx,
    state.contracts.activeContract,
  );
  if (!result.changed) return;

  adaptPlayerToTideShift(state.player, state.world, state.tideSystem);
  refreshActiveRoute(state.player, state.world, state.tideSystem, state.contracts);
  audio.playTideShift(delta > 0);
  announceStatus(statusEl, result.banner.headline);
}

/** Bootstraps canvas, input, audio, and animation loop on page load. */
function bootGame() {
  const canvas = document.getElementById('game');
  const statusEl = document.getElementById('status');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { shot, seed } = parseShotParams();
  const state = buildInitialGameState(seed, shot);
  const audio = createSoundEngine(Boolean(shot));

  let viewW = window.innerWidth || 1280;
  let viewH = window.innerHeight || 720;

  const resizeCanvas = () => {
    viewW = Math.max(320, window.innerWidth || 1280);
    viewH = Math.max(240, window.innerHeight || 720);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resizeCanvas();
  window.addEventListener('resize', () => {
    resizeCanvas();
    if (state.frozen) renderFrame();
  });

  let rafId = 0;
  let lastTs = performance.now();
  let accum = 0;
  const ensureLoopRunning = () => {
    if (!rafId) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  };

  /** Handles mouse clicks across HUD decision cards, minimap, full map, or the isometric city. */
  const handlePointerClick = (x, y) => {
    audio.unlock();
    if (state.frozen && state.shotMode) {
      // Clicking in a shot preview unfreezes live play cleanly if a human interacts
      state.frozen = false;
      ensureLoopRunning();
    }

    const regions = state.hudRegions;

    // 1. Restart button on win/lose ledger
    if (state.contracts.status !== 'playing' && regions.restartButton) {
      const b = regions.restartButton;
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        restartNightRun(state, audio, statusEl);
        return;
      }
    }

    // 2. Full Map overlay clicks (set waypoint or jump tide state on the 12-state ladder)
    if (state.mapOpen) {
      for (let i = 0; i < regions.mapTideButtons.length; i++) {
        const btn = regions.mapTideButtons[i];
        if (x >= btn.x && x <= btn.x + btn.w && y >= btn.y && y <= btn.y + btn.h) {
          const delta = btn.stateIndex - state.tideSystem.stateIndex;
          if (delta !== 0) {
            const qIdx = state.player.currentQuarter ? state.player.currentQuarter.index : 8;
            setTideStateImmediate(state.tideSystem, state.world, btn.stateIndex, qIdx, state.contracts.activeContract);
            adaptPlayerToTideShift(state.player, state.world, state.tideSystem);
            refreshActiveRoute(state.player, state.world, state.tideSystem, state.contracts);
            audio.playTideShift(delta > 0);
          }
          return;
        }
      }
      if (regions.fullMapChart) {
        const c = regions.fullMapChart;
        if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
          const wx = ((x - c.x) / c.w) * MAP_SIZE;
          const wy = ((y - c.y) / c.h) * MAP_SIZE;
          state.player.waypoint = { wx, wy };
          refreshActiveRoute(state.player, state.world, state.tideSystem, state.contracts);
          audio.playWaypointSet();
          return;
        }
      }
      return;
    }

    // 3. Sluice Decision Card choices (Raise / Lower / Hold)
    for (let i = 0; i < regions.decisions.length; i++) {
      const d = regions.decisions[i];
      if (d.enabled && x >= d.x && x <= d.x + d.w && y >= d.y && y <= d.y + d.h) {
        if (d.id === 'raise') executeTideAction(state, +1, audio, statusEl);
        else if (d.id === 'lower') executeTideAction(state, -1, audio, statusEl);
        else audio.playWaypointSet();
        return;
      }
    }

    // 4. Corner Minimap click -> set waypoint on world chart
    if (regions.minimap) {
      const m = regions.minimap;
      if (x >= m.x && x <= m.x + m.w && y >= m.y && y <= m.y + m.h) {
        const wx = ((x - m.x) / m.w) * MAP_SIZE;
        const wy = ((y - m.y) / m.h) * MAP_SIZE;
        state.player.waypoint = { wx, wy };
        refreshActiveRoute(state.player, state.world, state.tideSystem, state.contracts);
        audio.playWaypointSet();
        return;
      }
    }

    // 5. Isometric city world click -> unproject and plot a tide-aware route waypoint
    if (y > 122 && y < viewH - 30) {
      const target = screenToWorld(x, y, state.tideSystem.targetMeters, state.camera, viewW, viewH);
      state.player.waypoint = target;
      refreshActiveRoute(state.player, state.world, state.tideSystem, state.contracts);
      audio.playWaypointSet();
      const q = getQuarterAt(state.world, target.wx, target.wy);
      announceStatus(statusEl, `Route plotted to ${q.name}.`);
    }
  };

  const input = createInputController(canvas, handlePointerClick);

  /** Processes one fixed simulation tick. */
  const stepSimulation = (dt) => {
    const actions = input.consumeActions();
    for (let i = 0; i < actions.length; i++) {
      const act = actions[i];
      audio.unlock();
      if (act.type === 'restart') {
        restartNightRun(state, audio, statusEl);
        continue;
      }
      if (act.type === 'toggle_map') {
        state.mapOpen = !state.mapOpen;
        audio.playWaypointSet();
        continue;
      }
      if (act.type === 'close_map') {
        state.mapOpen = false;
        continue;
      }
      if (state.contracts.status !== 'playing') continue;

      if (act.type === 'tide_raise') {
        state.frozen = false;
        executeTideAction(state, +1, audio, statusEl);
      } else if (act.type === 'tide_lower') {
        state.frozen = false;
        executeTideAction(state, -1, audio, statusEl);
      } else if (act.type === 'tide_hold') {
        audio.playWaypointSet();
      } else if (act.type === 'toggle_boat') {
        state.frozen = false;
        const res = toggleBoatMount(state.player, state.world, state.tideSystem);
        if (res.toggled) {
          audio.playBoatToggle(res.inBoat);
          refreshActiveRoute(state.player, state.world, state.tideSystem, state.contracts);
          announceStatus(statusEl, res.inBoat ? 'Boarded lantern boat.' : 'Stepped ashore onto dry quay.');
        }
      }
    }

    if (state.frozen) return;

    state.elapsedTime += dt;
    stepTideSystem(state.tideSystem, dt);

    const moveVec = state.mapOpen || state.contracts.status !== 'playing'
      ? { sx: 0, sy: 0 }
      : input.getMoveVector();

    updatePlayerAndWorldActors(
      state.player,
      moveVec,
      state.world,
      state.tideSystem,
      state.contracts,
      dt,
      audio,
      false,
    );

    const prevQ = state.player.currentQuarter ? state.player.currentQuarter.index : 8;
    const contractEvents = stepContracts(state.contracts, state.player, state.world, dt, false);
    for (let i = 0; i < contractEvents.length; i++) {
      const ev = contractEvents[i];
      if (ev === 'pickup') {
        audio.playLanternPickup();
        refreshActiveRoute(state.player, state.world, state.tideSystem, state.contracts);
        announceStatus(statusEl, `Picked up ${state.contracts.activeContract.lantern.title}.`);
      } else if (ev === 'delivered') {
        audio.playDeliveryComplete();
        refreshActiveRoute(state.player, state.world, state.tideSystem, state.contracts);
        announceStatus(statusEl, `Delivered lantern! ${state.contracts.completedCount} of 7 complete.`);
      } else if (ev === 'won') {
        audio.playDeliveryComplete();
        announceStatus(statusEl, 'Night won! All 7 lanterns delivered before full dark.');
      } else if (ev === 'lost') {
        announceStatus(statusEl, 'Full dark descended. Press R to sail a new night.');
      }
    }

    // Keep Sluice Decision Card synchronized with current quarter & active delivery
    state.tideSystem.decisionOptions = buildSluiceDecisionOptions(
      state.world,
      state.tideSystem,
      prevQ,
      state.contracts.activeContract,
    );

    // Smooth camera follow anchoring the foreground courier/boat in lower-left/center
    const camTargetX = state.player.wx;
    const camTargetY = state.player.wy - 0.78;
    const follow = Math.min(1, dt * 5.8);
    state.camera.wx += (camTargetX - state.camera.wx) * follow;
    state.camera.wy += (camTargetY - state.camera.wy) * follow;
  };

  /** Draws one complete frame of the isometric archipelago city and nautical HUD. */
  const renderFrame = () => {
    const t = state.frozen ? state.fixedRenderTime : state.elapsedTime;
    renderCityScene(ctx, state, viewW, viewH, t);
    renderHud(ctx, state, viewW, viewH, input.pointer, t);
  };

  // Expose read-only inspection reference for automated QA if needed
  window.__TIDE_GAME__ = state;

  window.addEventListener('keydown', () => {
    if (state.frozen) ensureLoopRunning();
  });

  const loop = (now) => {
    rafId = 0;
    const rawDt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
    lastTs = now;
    accum += rawDt;
    while (accum >= FIXED_STEP) {
      stepSimulation(FIXED_STEP);
      accum -= FIXED_STEP;
    }
    renderFrame();
    if (!state.frozen) {
      rafId = requestAnimationFrame(loop);
    }
  };

  // Render first frame synchronously immediately so zero blank frame ever flashes
  renderFrame();
  if (!state.frozen) {
    ensureLoopRunning();
  }
}

bootGame();
