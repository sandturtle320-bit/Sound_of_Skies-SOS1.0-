/* =========================================================
   voice.js　音訊偵測模組
   ---------------------------------------------------------
   負責所有「聲音進來」的事情，其他檔案只要讀 Voice.state：
     Voice.state.active   有沒有在發聲（超過噪音門檻）
     Voice.state.level    音量 0～1（已乘上靈敏度、平滑過）
     Voice.state.midi     音高（MIDI 數值，例如 60 = C4 的 Do），沒聲音時是 null
     Voice.state.hz       頻率（Hz）
     Voice.state.mode     'mic'（麥克風）或 'keyboard'（鍵盤／觸控備援）
   判斷唱得準不準時，用 Voice.pcDiff()：會「忽略八度」，男生女生都能過關。
   ========================================================= */

const Voice = (() => {

  /* ---------- 1. 唱名與設定 ---------- */

  // 12 個半音的唱名（index 0 = Do）
  const NOTE_NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
  const LETTERS    = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  // 可調整的設定：靈敏度（音量放大倍率）、噪音門檻（低於這個音量當作沒聲音）
  const settings = { gain: 4, gate: 0.06 };

  // 讀取上次存的設定（瀏覽器不允許時就用預設值）
  try {
    const saved = JSON.parse(localStorage.getItem('voiceSettings') || 'null');
    if (saved && saved.gain > 0) Object.assign(settings, saved);
  } catch (e) { /* 不能存就算了 */ }

  function saveSettings() {
    try { localStorage.setItem('voiceSettings', JSON.stringify(settings)); } catch (e) { }
  }

  /* ---------- 2. 對外公開的狀態 ---------- */

  const state = {
    ready: false,      // 麥克風或鍵盤模式已經準備好
    mode: 'mic',       // 'mic' 或 'keyboard'
    rawLevel: 0,       // 麥克風原始音量（getLevel 的值，還沒放大）
    level: 0,          // 放大＋平滑後的音量 0～1
    active: false,     // 音量超過噪音門檻 = 正在發聲
    hz: 0,             // 偵測到的頻率
    midi: null,        // 偵測到的音高（有小數，例如 64.3）
    breathy: false,    // 正在發「嘶～」這種氣音（有聲音、沒有音高、高頻多）
    onsets: 0,         // 聲音「開始」的次數（每喊一聲「哈！」加 1，關卡拿來判斷斷音）
    error: ''          // 麥克風開不起來時的原因
  };
  let prevActive = false, quietSince = 0;   // 斷音偵測用
  let freqBuf = null, centroid = 0;         // 頻譜重心（判斷氣音用）

  /* ---------- 3. 麥克風 ---------- */

  let mic = null;          // p5.AudioIn
  let analyser = null;     // Web Audio 的分析器，用來拿到「聲波」做音高偵測
  let waveBuf = null;      // 放聲波資料的陣列
  let ignoreUntil = 0;     // 播參考音時暫停偵測（避免麥克風聽到喇叭的聲音）

  // 開啟麥克風：一定要在「使用者點擊」裡呼叫（瀏覽器規定）
  function startMic(onDone) {
    userStartAudio();                      // 喚醒瀏覽器的音訊功能
    if (!window.isSecureContext) {
      state.error = '麥克風只能在 Live Server（http://127.0.0.1）或 https 網址使用，請不要直接點兩下開檔案。';
      onDone && onDone(false);
      return;
    }
    mic = new p5.AudioIn((err) => {
      state.error = '沒有取得麥克風權限：請按網址列左邊的鎖頭圖示，允許使用麥克風後重新整理。';
      onDone && onDone(false);
    });
    mic.start(() => {
      // 建立分析器：fftSize 2048 → 一次拿 2048 個聲波取樣（約 0.04 秒），低沉的男聲也抓得到
      const ctx = getAudioContext();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      mic.connect(analyser);               // 麥克風 → 分析器（不會接到喇叭，不會回音）
      waveBuf = new Float32Array(analyser.fftSize);
      freqBuf = new Float32Array(analyser.frequencyBinCount);
      state.mode = 'mic';
      state.ready = true;
      state.error = '';
      onDone && onDone(true);
    }, () => {
      state.error = '沒有取得麥克風權限：請按網址列左邊的鎖頭圖示，允許使用麥克風後重新整理。';
      onDone && onDone(false);
    });
  }

  /* ---------- 4. 鍵盤／觸控備援（Demo 防翻車） ---------- */

  // 模擬發聲：按住空白鍵（或觸控「按住發聲」）= 穩定發聲；上下鍵調整音高
  const sim = { voicing: false, up: false, down: false, loud: false, hiss: false, midi: 60 };

  function setKeyboardMode(on) {
    state.mode = on ? 'keyboard' : 'mic';
    if (on) state.ready = true;
    if (!on && !mic) state.ready = false;   // 還沒開過麥克風，要回開始畫面開
  }

  /* ---------- 5. 音高偵測：自相關（NSDF，McLeod 音高法的簡化版） ---------- */

  // 原理：把聲波和「往後挪一點的自己」比較，挪到剛好一個週期時最像，
  // 這個挪動的距離（lag）就是週期，頻率 = 取樣率 ÷ 週期
  const MIN_HZ = 65, MAX_HZ = 1100;   // 人聲大約在這個範圍（男低音到女高音）
  let nsdf = null;

  function detectPitch(buf, sampleRate) {
    const N = buf.length;
    const minLag = Math.floor(sampleRate / MAX_HZ);
    const maxLag = Math.min(Math.floor(sampleRate / MIN_HZ), Math.floor(N / 2));
    const W = N - maxLag;                         // 每個 lag 都用同樣長的比較窗
    if (!nsdf || nsdf.length !== maxLag + 1) nsdf = new Float32Array(maxLag + 1);

    // 算出每個 lag 的「相似度」（-1～1，1 = 一模一樣）
    for (let lag = 0; lag <= maxLag; lag++) {
      let acf = 0, energy = 0;
      for (let j = 0; j < W; j++) {
        const a = buf[j], b = buf[j + lag];
        acf += a * b;
        energy += a * a + b * b;
      }
      nsdf[lag] = energy > 0 ? (2 * acf) / energy : 0;
    }

    // 找每一段「正值區間」裡的最高點（候選週期）
    const peaks = [];
    let lag = minLag;
    while (lag < maxLag && nsdf[lag] > 0) lag++;          // 先跳過一開始的正值（lag=0 附近）
    while (lag < maxLag) {
      while (lag < maxLag && nsdf[lag] <= 0) lag++;       // 等它變回正值
      let best = lag;
      while (lag < maxLag && nsdf[lag] > 0) {             // 在這段正值裡找最高點
        if (nsdf[lag] > nsdf[best]) best = lag;
        lag++;
      }
      if (best < maxLag) peaks.push(best);
    }
    if (peaks.length === 0) return 0;

    // 選「第一個夠高的峰」（≥ 最高峰的 90%），可以避免把聲音誤判低一個八度
    let highest = 0;
    for (const p of peaks) highest = Math.max(highest, nsdf[p]);
    if (highest < 0.6) return 0;                          // 太不像週期性的聲音（雜音、氣音）
    let pick = peaks.find(p => nsdf[p] >= highest * 0.9);

    // 拋物線內插：讓週期更精準（不只整數格）
    const x1 = nsdf[pick - 1], x2 = nsdf[pick], x3 = nsdf[pick + 1];
    const a = (x1 + x3 - 2 * x2) / 2, b = (x3 - x1) / 2;
    const period = a ? pick - b / (2 * a) : pick;
    return sampleRate / period;
  }

  // 頻率 ↔ MIDI 換算（A4 = 440Hz = MIDI 69）
  const hzToMidi = hz => 69 + 12 * Math.log2(hz / 440);
  const midiToHz = m => 440 * Math.pow(2, (m - 69) / 12);

  /* ---------- 6. 每一格更新（請在 draw() 開頭呼叫 Voice.update()） ---------- */

  const recentMidi = [];     // 最近幾次的音高，用來取中位數，去掉偶發的跳動
  let lastVoicedTime = 0;    // 最後一次偵測到音高的時間
  let frameCount_ = 0;

  function update() {
    frameCount_++;
    const now = millis();

    // --- 鍵盤／觸控模式：直接用模擬值 ---
    if (state.mode === 'keyboard') {
      const speed = 5 / 60;                          // 按住上下鍵：每秒滑 5 個半音
      if (sim.up) sim.midi = Math.min(84, sim.midi + speed);
      if (sim.down) sim.midi = Math.max(43, sim.midi - speed);
      // 穩定發聲 → 綠區中間；同時按「大聲」（Shift）→ ff
      // 按 H：「嘶～」氣音（有音量、沒有音高）
      const on = sim.voicing || sim.hiss;
      const target = on ? (sim.loud ? 0.92 : sim.hiss && !sim.voicing ? 0.4 : 0.52 + Math.sin(now / 300) * 0.02) : 0;
      state.level += (target - state.level) * 0.2;
      state.rawLevel = state.level / settings.gain;
      state.active = on;
      state.breathy = sim.hiss && !sim.voicing;
      state.midi = sim.voicing ? sim.midi : null;
      state.hz = sim.voicing ? midiToHz(sim.midi) : 0;
      detectOnset(now);
      return;
    }

    if (!mic || !state.ready) return;

    // --- 音量：getLevel() 拿原始音量，乘上靈敏度，再用 lerp 平滑 ---
    state.rawLevel = mic.getLevel();
    const boosted = Math.min(1, state.rawLevel * settings.gain);
    state.level += (boosted - state.level) * 0.25;
    state.active = state.level > settings.gate && now > ignoreUntil;

    // --- 音高：每 2 格算一次（省電，手機也跑得動） ---
    if (state.active && frameCount_ % 2 === 0) {
      analyser.getFloatTimeDomainData(waveBuf);
      const hz = detectPitch(waveBuf, getAudioContext().sampleRate);
      if (hz > 0) {
        recentMidi.push(hzToMidi(hz));
        if (recentMidi.length > 5) recentMidi.shift();
        const sorted = [...recentMidi].sort((p, q) => p - q);
        state.midi = sorted[Math.floor(sorted.length / 2)];   // 中位數
        state.hz = midiToHz(state.midi);
        lastVoicedTime = now;
      }
    }
    // 超過 0.2 秒沒有可靠的音高 → 當作沒聲音
    if (now - lastVoicedTime > 200) {
      state.midi = null;
      state.hz = 0;
      recentMidi.length = 0;
    }
    // 氣音：有聲音、沒有音高、而且高頻比較多（「嘶～」的頻譜重心通常在 2500Hz 以上）
    if (state.active && frameCount_ % 3 === 0) {
      analyser.getFloatFrequencyData(freqBuf);
      const binHz = getAudioContext().sampleRate / analyser.fftSize;
      let sum = 0, wsum = 0;
      for (let i = 2; i < freqBuf.length; i++) {
        const mag = Math.pow(10, freqBuf[i] / 20);
        sum += mag;
        wsum += mag * i * binHz;
      }
      centroid = sum > 0 ? wsum / sum : 0;
    }
    state.breathy = state.active && state.midi == null && centroid > 2200;
    detectOnset(now);
  }

  // 斷音偵測：安靜超過 0.06 秒之後又出現聲音 → 算一次「哈！」
  function detectOnset(now) {
    if (state.active && !prevActive && now - quietSince > 60) state.onsets++;
    if (!state.active && prevActive) quietSince = now;
    prevActive = state.active;
  }

  /* ---------- 7. 唱名工具（忽略八度） ---------- */

  // MIDI → 唱名，例如 64 → 'Mi'
  function noteName(midi) {
    if (midi == null) return '—';
    return NOTE_NAMES[((Math.round(midi) % 12) + 12) % 12];
  }
  // MIDI → 音名＋八度，例如 64 → 'E4'
  function letterName(midi) {
    if (midi == null) return '';
    const r = Math.round(midi);
    return LETTERS[((r % 12) + 12) % 12] + (Math.floor(r / 12) - 1);
  }
  // 和目標音的差距（半音，-6～+6），忽略八度：
  // 唱 E3（52）對 E4（64）→ 差 0；正數 = 唱太高，負數 = 唱太低
  function pcDiff(midi, targetMidi) {
    if (midi == null) return null;
    return ((((midi - targetMidi) % 12) + 18) % 12) - 6;
  }
  // 有沒有唱在目標音的容許範圍內（預設 ± 半個半音）
  function isOnTarget(targetMidi, tolerance = 0.5) {
    const d = pcDiff(state.midi, targetMidi);
    return state.active && d !== null && Math.abs(d) <= tolerance;
  }

  /* ---------- 8. 參考音：用正弦波播出目標音 ---------- */

  let osc = null;
  function playReference(midi, seconds = 1) {
    userStartAudio();
    if (!osc) {
      osc = new p5.Oscillator('sine');
      osc.amp(0);
      osc.start();
    }
    osc.freq(midiToHz(midi));
    osc.amp(0.3, 0.05);                         // 0.05 秒淡入
    osc.amp(0, 0.15, seconds);                  // 播完淡出
    ignoreUntil = millis() + seconds * 1000 + 250;  // 播放時不偵測，避免聽到自己的參考音
  }

  /* ---------- 9. 5 秒快速環境校準 ---------- */

  // 安靜 2 秒量底噪 → 發聲 3 秒量常用音量 → 自動算出靈敏度和噪音門檻
  const calib = { running: false, phase: '', start: 0, noise: [], voice: [], onUpdate: null, onDone: null };

  function startCalibration(onUpdate, onDone) {
    if (state.mode !== 'mic' || !mic) {
      onDone && onDone(false, '鍵盤模式不需要校準；要用麥克風請先切回麥克風模式。');
      return;
    }
    Object.assign(calib, { running: true, phase: 'silence', start: millis(), noise: [], voice: [], onUpdate, onDone });
  }

  // 每一格收集資料（Voice.update 之後呼叫）
  function updateCalibration() {
    if (!calib.running) return;
    const t = (millis() - calib.start) / 1000;
    const raw = mic.getLevel();
    if (t < 2) {
      calib.noise.push(raw);
      calib.onUpdate && calib.onUpdate('silence', t / 5);
    } else if (t < 5) {
      if (t > 2.3) calib.voice.push(raw);        // 給 0.3 秒反應時間
      calib.onUpdate && calib.onUpdate('voice', t / 5);
    } else {
      calib.running = false;
      finishCalibration();
    }
  }

  function finishCalibration() {
    const sorted = arr => [...arr].sort((a, b) => a - b);
    const ns = sorted(calib.noise);
    const noise = ns[Math.floor(ns.length * 0.9)] || 0.001;   // 底噪：取 90% 位置（排除偶發的大聲）
    const vs = sorted(calib.voice.filter(v => v > noise * 2));
    if (vs.length < 20) {
      calib.onDone && calib.onDone(false, '沒有聽到夠清楚的「啊～」，請靠近麥克風再試一次，或在電腦的音效設定把麥克風音量調高。');
      return;
    }
    const voice = vs[Math.floor(vs.length / 2)];               // 常用音量：取中位數
    // 讓常用音量放大後剛好在 0.5（綠區中間）
    settings.gain = Math.min(40, Math.max(1, 0.5 / voice));
    // 門檻：底噪放大後的 2 倍再加一點點，但不能高過常用音量的一半
    settings.gate = Math.min(0.25, Math.max(0.02, noise * settings.gain * 2 + 0.02));
    saveSettings();
    calib.onDone && calib.onDone(true,
      `校準完成！靈敏度 ${settings.gain.toFixed(1)} 倍，噪音門檻 ${settings.gate.toFixed(2)}`);
  }

  /* ---------- 10. 公開給其他檔案用的東西 ---------- */
  return {
    state, settings, sim, NOTE_NAMES,
    startMic, setKeyboardMode, update, updateCalibration, startCalibration,
    isCalibrating: () => calib.running,
    saveSettings, noteName, letterName, pcDiff, isOnTarget, playReference, midiToHz
  };
})();
