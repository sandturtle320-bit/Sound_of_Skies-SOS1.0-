/* =========================================================
   controls.js　移動操作：鍵盤＋手機觸控按鈕
   ---------------------------------------------------------
   Controls.left / Controls.right：有沒有按著左右
   Controls.consumeJump()：這一格有沒有按跳（按一次只會跳一次）
   鍵盤：←→ 或 A/D 走路，W 跳（麥克風模式時 ↑ 也可以跳）
   鍵盤模式（沒有麥克風）：空白鍵＝發聲、↑↓＝調音高，所以跳躍只用 W
   ========================================================= */

const Controls = (() => {
  const c = { left: false, right: false, jumpQueued: 0 };

  function setKey(code, down) {
    if (code === 'ArrowLeft' || code === 'KeyA') c.left = down;
    if (code === 'ArrowRight' || code === 'KeyD') c.right = down;
    const jumpKey = code === 'KeyW' || (code === 'ArrowUp' && Voice.state.mode !== 'keyboard');
    if (jumpKey && down) c.jumpQueued = 0.12;   // 記住 0.12 秒：快落地時先按也跳得起來
  }

  window.addEventListener('keydown', e => {
    if (e.repeat) return;
    setKey(e.code, true);
    if (e.code.startsWith('Arrow')) e.preventDefault();
  });
  window.addEventListener('keyup', e => setKey(e.code, false));
  window.addEventListener('blur', () => { c.left = c.right = false; });

  // 手機按鈕：按住 ◀ ▶ 走路，按 ⤒ 跳
  function hold(id, key) {
    const btn = document.getElementById(id);
    const set = down => e => {
      e.preventDefault();
      if (key === 'jump') { if (down) c.jumpQueued = 0.12; }
      else c[key] = down;
      btn.classList.toggle('down', down);
    };
    btn.addEventListener('pointerdown', set(true));
    btn.addEventListener('pointerup', set(false));
    btn.addEventListener('pointercancel', set(false));
    btn.addEventListener('pointerleave', set(false));
    btn.addEventListener('contextmenu', e => e.preventDefault());
  }
  window.addEventListener('DOMContentLoaded', () => {
    // 觸控裝置：顯示手機按鈕（F12 切換成手機模式後要重新整理）
    if (window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window) document.body.classList.add('touch');
    hold('moveLeft', 'left');
    hold('moveRight', 'right');
    hold('moveJump', 'jump');
  });

  return {
    get left() { return c.left; },
    get right() { return c.right; },
    tick(dt) { c.jumpQueued = Math.max(0, c.jumpQueued - dt); },
    jumpWanted() { return c.jumpQueued > 0; },
    clearJump() { c.jumpQueued = 0; },
    reset() { c.left = c.right = false; c.jumpQueued = 0; }
  };
})();
