// Keyboard and mouse input controller for "When the Tide Rewrites the Map".
// Handles WASD/Arrows movement, Q/E tide control, F boat mount/dismount, M full map toggle,
// R restart, 1/2/3/H sluice decision shortcuts, and mouse clicks on HUD panels or the isometric city.

export function createInputController(canvas, onPointerClick) {
  const keysDown = new Set();
  const pendingActions = [];
  const pointer = {
    x: 0,
    y: 0,
    inside: false,
  };

  const toCanvasCoords = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  };

  const onKeyDown = (event) => {
    const code = event.code;
    if (
      code === 'ArrowUp' || code === 'ArrowDown' ||
      code === 'ArrowLeft' || code === 'ArrowRight' ||
      code === 'Space'
    ) {
      event.preventDefault();
    }

    const firstPress = !keysDown.has(code);
    keysDown.add(code);

    if (!firstPress) return;

    if (code === 'KeyE' || code === 'Digit1') {
      pendingActions.push({ type: 'tide_raise' });
    } else if (code === 'KeyQ' || code === 'Digit2') {
      pendingActions.push({ type: 'tide_lower' });
    } else if (code === 'KeyH' || code === 'Digit3') {
      pendingActions.push({ type: 'tide_hold' });
    } else if (code === 'KeyF' || code === 'Space') {
      pendingActions.push({ type: 'toggle_boat' });
    } else if (code === 'KeyM' || code === 'Tab') {
      event.preventDefault();
      pendingActions.push({ type: 'toggle_map' });
    } else if (code === 'Escape') {
      pendingActions.push({ type: 'close_map' });
    } else if (code === 'KeyR') {
      pendingActions.push({ type: 'restart' });
    }
  };

  const onKeyUp = (event) => {
    keysDown.delete(event.code);
  };

  const onBlur = () => {
    keysDown.clear();
  };

  const onPointerMove = (event) => {
    const pos = toCanvasCoords(event);
    pointer.x = pos.x;
    pointer.y = pos.y;
    pointer.inside = true;
  };

  const onPointerLeave = () => {
    pointer.inside = false;
  };

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    const pos = toCanvasCoords(event);
    pointer.x = pos.x;
    pointer.y = pos.y;
    pointer.inside = true;
    if (onPointerClick) {
      onPointerClick(pos.x, pos.y);
    }
  };

  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('pointerdown', onPointerDown);

  return {
    keysDown,
    pointer,
    getMoveVector() {
      let sx = 0;
      let sy = 0;
      if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) sx -= 1;
      if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) sx += 1;
      if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) sy -= 1;
      if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) sy += 1;
      const len = Math.hypot(sx, sy);
      if (len > 1) {
        sx /= len;
        sy /= len;
      }
      return { sx, sy };
    },
    consumeActions() {
      if (pendingActions.length === 0) return [];
      return pendingActions.splice(0, pendingActions.length);
    },
    dispose() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointerdown', onPointerDown);
    },
  };
}
