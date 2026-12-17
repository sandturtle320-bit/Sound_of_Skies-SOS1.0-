/* =========================================================
   ui.js　介面：開始畫面、上方工具列、⚙ 麥克風設定面板、鍵盤／觸控備援
   （純 HTML 按鈕，手機和電腦都好按；遊戲畫面本身由 p5.js 畫）
   ========================================================= */

const UI = (() => {
  const $ = id => document.getElementById(id);

  /* ---------- 1. 開始畫面 ---------- */

  // 點「開始」才開麥克風（瀏覽器規定：要有使用者點擊才能開音訊）
  function initStartScreen(onStarted) {
    $('btnStartMic').addEventListener('click', () => {
      $('startMsg').textContent = '正在開啟麥克風…請在跳出的視窗按「允許」';
      Voice.startMic(ok => {
        if (ok) {
          hideStart();
          onStarted && onStarted();
        } else {
          // 開不起來：顯示原因，並建議改用鍵盤模式
          $('startMsg').textContent = Voice.state.error + '（也可以先用鍵盤模式開始）';
        }
      });
    });
    $('btnStartKeyboard').addEventListener('click', () => {
      userStartAudio();                 // 鍵盤模式也要喚醒音訊，參考音才播得出來
      setKeyboardMode(true);
      hideStart();
      onStarted && onStarted();
    });
  }
  function hideStart() { $('startScreen').classList.add('hidden'); }

  /* ---------- 2. 上方工具列：鍵盤模式切換、⚙ 設定 ---------- */

  function setKeyboardMode(on) {
    Voice.setKeyboardMode(on);
    document.body.classList.toggle('keyboard-mode', on);
    $('btnMode').textContent = on ? '🎤 改回麥克風模式' : '⌨ 切換為鍵盤模式';
    // 從鍵盤模式切回麥克風，但還沒開過麥克風 → 現在開
    if (!on && !Voice.state.ready) {
      Voice.startMic(ok => {
        if (!ok) {
          toast(Voice.state.error);
          setKeyboardMode(true);
        }
      });
    }
  }

  let startedCallback = null;   // 開始後要通知 sketch.js（兩種開始方式都會用到）

  function initToolbar() {
    $('btnMode').addEventListener('click', () => setKeyboardMode(Voice.state.mode !== 'keyboard'));
    $('btnGear').addEventListener('click', openPanel);
    $('btnOpenPanelFromStart').addEventListener('click', () => {
      // 從開始畫面直接去校準：先開麥克風，成功後打開面板
      Voice.startMic(ok => {
        if (ok) { hideStart(); openPanel(); startedCallback && startedCallback(); }
        else $('startMsg').textContent = Voice.state.error;
      });
    });
  }

  /* ---------- 3. ⚙ 麥克風設定面板 ---------- */

  function openPanel() {
    $('panel').classList.remove('hidden');
    syncSliders();
  }
  function closePanel() { $('panel').classList.add('hidden'); }

  // 把目前的設定值顯示在拉桿上
  function syncSliders() {
    $('gainSlider').value = Voice.settings.gain;
    $('gateSlider').value = Voice.settings.gate;
    $('gainValue').textContent = Number(Voice.settings.gain).toFixed(1) + ' 倍';
    $('gateValue').textContent = Number(Voice.settings.gate).toFixed(2);
    $('gateMark').style.left = (Voice.settings.gate * 100) + '%';
  }

  function initPanel() {
    $('btnClosePanel').addEventListener('click', closePanel);
    // 聲音設定
    const S = Music.settings;
    $('optBgm').checked = S.bgm; $('bgmVol').value = S.vol; $('optBgmMic').checked = S.withMic; $('optAria').checked = S.aria;
    $('optBgm').addEventListener('change', e => { S.bgm = e.target.checked; Music.save(); });
    $('bgmVol').addEventListener('input', e => { S.vol = Number(e.target.value); Music.save(); });
    $('optBgmMic').addEventListener('change', e => { S.withMic = e.target.checked; Music.save(); });
    $('optAria').addEventListener('change', e => { S.aria = e.target.checked; Music.save(); });
    $('optBlip').checked = S.blip;
    $('optBlip').addEventListener('change', e => { S.blip = e.target.checked; Music.save(); });
    // 拉桿一動就改設定、存起來
    $('gainSlider').addEventListener('input', e => {
      Voice.settings.gain = Number(e.target.value);
      Voice.saveSettings();
      syncSliders();
    });
    $('gateSlider').addEventListener('input', e => {
      Voice.settings.gate = Number(e.target.value);
      Voice.saveSettings();
      syncSliders();
    });
    // 5 秒快速校準
    $('btnCalibrate').addEventListener('click', () => {
      $('btnCalibrate').disabled = true;
      Voice.startCalibration(
        (phase, progress) => {
          $('calibBar').style.width = (progress * 100) + '%';
          $('calibMsg').textContent = phase === 'silence'
            ? '🤫 請保持安靜 2 秒…正在聽環境的底噪'
            : '🎵 請用平常的音量發出「啊～」3 秒';
        },
        (ok, msg) => {
          $('btnCalibrate').disabled = false;
          $('calibBar').style.width = ok ? '100%' : '0%';
          $('calibMsg').textContent = msg;
          syncSliders();
        });
    });
  }

  // 面板開著時，每一格更新即時音量條
  function updatePanelMeter() {
    if ($('panel').classList.contains('hidden')) return;
    $('meterFill').style.width = (Voice.state.level * 100) + '%';
    $('meterFill').classList.toggle('on', Voice.state.active);
  }

  /* ---------- 4. 鍵盤備援：空白鍵發聲、上下鍵調音高 ---------- */

  function initKeyboard() {
    window.addEventListener('keydown', e => {
      if (Voice.state.mode !== 'keyboard') return;
      if (e.code === 'Space') { Voice.sim.voicing = true; e.preventDefault(); }
      if (e.code === 'ArrowUp') { Voice.sim.up = true; e.preventDefault(); }
      if (e.code === 'ArrowDown') { Voice.sim.down = true; e.preventDefault(); }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') Voice.sim.loud = true;
      if (e.code === 'KeyH') Voice.sim.hiss = true;
    });
    window.addEventListener('keyup', e => {
      if (e.code === 'Space') Voice.sim.voicing = false;
      if (e.code === 'ArrowUp') Voice.sim.up = false;
      if (e.code === 'ArrowDown') Voice.sim.down = false;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') Voice.sim.loud = false;
      if (e.code === 'KeyH') Voice.sim.hiss = false;
    });
    // 切到別的視窗時全部放開，避免一直「發聲」
    window.addEventListener('blur', () => { Voice.sim.voicing = Voice.sim.up = Voice.sim.down = Voice.sim.loud = Voice.sim.hiss = false; });
  }

  /* ---------- 5. 手機觸控備援：畫面下方「按住發聲」與 ▲▼ ---------- */

  function holdButton(id, key) {
    const btn = $(id);
    const set = down => e => {
      e.preventDefault();
      Voice.sim[key] = down;
      btn.classList.toggle('down', down);
    };
    btn.addEventListener('pointerdown', set(true));
    btn.addEventListener('pointerup', set(false));
    btn.addEventListener('pointercancel', set(false));
    btn.addEventListener('pointerleave', set(false));
    btn.addEventListener('contextmenu', e => e.preventDefault());   // 長按不要跳出選單
  }

  /* ---------- 6. 小提示訊息 ---------- */

  let toastTimer = null;
  function toast(text, seconds = 3) {
    $('toast').textContent = text;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('show'), seconds * 1000);
  }

  /* ---------- 7. 初始化 ---------- */

  function init(onStarted) {
    startedCallback = onStarted;
    initStartScreen(onStarted);
    initToolbar();
    initPanel();
    initKeyboard();
    holdButton('touchVoice', 'voicing');
    holdButton('touchUp', 'up');
    holdButton('touchDown', 'down');
    holdButton('touchLoud', 'loud');
    holdButton('touchHiss', 'hiss');
  }

  return { init, updatePanelMeter, toast, setKeyboardMode };
})();
