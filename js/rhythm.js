/* =========================================================
   rhythm.js　🥁 節奏模式（喵斯快跑風格）
   ---------------------------------------------------------
   怎麼玩？
     音符從右邊衝過來，碰到左邊的判定圈時按下：
       上排（空中）：F　　下排（地面）：J
       手機／平板：點畫面左半邊＝上排，右半邊＝下排
     兩排同時來的「雙押」要一起按；打開「哈！」音符時，紅色大石頭要用聲音喊「哈！」（鍵盤模式按空白鍵）
   譜從哪裡來？
     analyzer.js 找出拍子，再把每一拍切成四格（十六分音符），聽每一格有沒有鼓聲：
       低頻（大鼓、貝斯）→ 下排；中高頻（小鼓、鈸、樂器）→ 上排
   學什麼？音符的顏色＝它在拍子裡的位置
     藍 ♩ 正拍：腳打拍子的位置（1、2、3、4）
     橘 ♪ 反拍：兩拍中間的「&」
     粉 ♬ 十六分：一拍切成四份「1 e & a」裡的 e 和 a
     結算時會告訴你哪一種最常失誤，以及你平均按得太早還是太晚。
   ========================================================= */

Game.register('rhythm', (() => {

  /* ---------- 版面與數值 ---------- */
  const HIT_X = 300;                       // 判定圈的位置
  const LANE = { up: 350, down: 548 };     // 上排、下排的高度
  const GROUND = 600;                      // 地面
  const WIN = { perfect: 0.05, great: 0.09, good: 0.13 };   // 判定範圍（秒）
  const HA_WIN = 0.24, VOICE_LAG = 0.08;   // 喊「哈！」比較慢偵測到，範圍放寬
  const UP_KEYS = ['KeyF', 'KeyD', 'KeyS', 'ArrowUp'];
  const DOWN_KEYS = ['KeyJ', 'KeyK', 'KeyL', 'ArrowDown'];
  const DIFFS = {
    easy: { name: '簡單', perBeat: 0.7, slots: [0], minGap: 0.9, speed: 420, doubles: false },
    normal: { name: '普通', perBeat: 1.15, slots: [0, 2], minGap: 0.45, speed: 520, doubles: true },
    hard: { name: '困難', perBeat: 1.8, slots: [0, 1, 2, 3], minGap: 0.22, speed: 640, doubles: true }
  };
  const CAT = {
    beat: { name: '正拍', sym: '♩', col: [96, 140, 240], tip: '正拍就是腳打拍子的位置。先跟著大鼓點頭，讓身體抓到「1、2、3、4」。' },
    off: { name: '反拍', sym: '♪', col: [255, 150, 60], tip: '反拍在兩拍的正中間。心裡數「1 & 2 & 3 & 4 &」，在「&」的時候按下去。' },
    six: { name: '十六分', sym: '♬', col: [236, 96, 170], tip: '十六分音符是把一拍切成四份「1 e & a」。手指放輕、放鬆，跟著鈸的聲音走。' }
  };
  const SLOT_NAMES = ['', 'e', '&', 'a'];

  let state = 'menu';                      // menu → analyzing → ready → play → result；另外有 calib（延遲校正）
  let t = 0, progress = 0, errorMsg = '';
  let diff = 'normal', haOn = false;
  let notes = [], stats = null, popups = [], btns = {};
  let src = null, startAt = 0, outLag = 0, clickNodes = [];
  let offset = 0;                          // 延遲校正（秒）：正的代表你通常按得比較晚
  let lastOnsets = 0, attack = null, ariaY = GROUND, flash = { up: 0, down: 0 };
  let calib = null;
  let fileInput = null, listening = false;
  // 打擊音效：音量依照「這首歌本身有多大聲」自動調整，永遠比音樂小聲
  const HIT_LEVELS = [{ name: '關', ratio: 0 }, { name: '小', ratio: 0.35 }, { name: '中', ratio: 0.55 }, { name: '大', ratio: 0.8 }];
  let hitLevel = 2, hitBuf = null, hitGain = { up: 0, down: 0 };

  try {
    offset = (parseFloat(localStorage.getItem('rhythmOffset')) || 0) / 1000;
    const h = parseInt(localStorage.getItem('rhythmHit'));
    if (h >= 0 && h < HIT_LEVELS.length) hitLevel = h;
  } catch (e) { }

  const song = () => Game.song;            // 和聲練習共用同一首歌（只要上傳一次）
  const info = () => Game.song && Game.song.info;

  /* ---------- 讀檔與分析 ---------- */

  function initInput() {
    if (fileInput) return;
    fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'audio/*';
    fileInput.hidden = true;
    document.body.appendChild(fileInput);
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files[0];
      if (!f) return;
      try {
        state = 'analyzing'; progress = 0;
        const buffer = await getAudioContext().decodeAudioData(await f.arrayBuffer());
        await analyze(buffer, f.name.replace(/\.[^.]+$/, ''));
      } catch (e) {
        state = 'menu';
        errorMsg = '這個檔案讀不出來，請換 mp3、wav 或 m4a 試試看。';
      }
      fileInput.value = '';
    });
  }

  async function useDemo() {
    state = 'analyzing'; progress = 0;
    await analyze(await Analyzer.makeDemo(), '範例音樂（100 BPM）');
  }

  async function analyze(buffer, name) {
    const res = await Analyzer.analyze(buffer, p => { progress = p; });
    if (!res.beats || res.beats.length < 16) {
      state = 'menu';
      errorMsg = '抓不到清楚的拍子，換一首鼓聲比較明顯的歌試試看。';
      return;
    }
    Game.song = { buffer, name, info: res };
    buildChart();
    state = 'ready';
  }

  /* ---------- 自動排譜 ---------- */

  function buildChart() {
    const I = info(), O = I.onset, D = DIFFS[diff];
    const beatLen = 60 / I.bpm;
    // 某個時間點附近（前後一格）的起音強度
    const at = (arr, tm) => {
      const f = Math.round((tm - O.latency) * O.fr);
      let m = 0;
      for (let j = f - 1; j <= f + 1; j++) if (j >= 0 && j < arr.length) m = Math.max(m, arr[j]);
      return m;
    };
    // 1. 每一拍切成四格，量每一格的低、中、高頻起音
    const slots = [];
    I.beats.forEach((b, i) => {
      const bib = (((i - I.down) % 4) + 4) % 4;         // 這一拍是小節裡的第幾拍（0～3）
      const bar = Math.floor((i - I.down) / 4);
      for (let k = 0; k < 4; k++) {
        const tm = b + k * beatLen / 4;
        if (tm < 0.3 || tm > I.duration - 0.4) continue;
        slots.push({ time: tm, k, bib, bar, lo: at(O.low, tm), mi: at(O.mid, tm), hi: at(O.high, tm) });
      }
    });
    // 2. 各頻段除以自己的 90 百分位數，三組才比得起來
    for (const key of ['lo', 'mi', 'hi']) {
      const v = slots.map(s => s[key]).filter(x => x > 0).sort((a, b) => a - b);
      const p90 = v.length ? v[Math.floor(v.length * 0.9)] || 1 : 1;
      slots.forEach(s => { s[key] = Math.min(2, s[key] / p90); });
    }
    // 3. 分數：起音越強越好；正拍、重拍（每小節第一拍）比較重要
    for (const s of slots) {
      s.str = Math.max(s.lo, s.mi, s.hi * 0.85);
      const pos = s.k === 0 ? (s.bib === 0 ? 1.4 : s.bib === 2 ? 1.2 : 1.1) : s.k === 2 ? 0.85 : 0.6;
      s.score = s.str * pos;
      s.ok = s.str >= 0.3 && (D.slots.includes(s.k) || (diff === 'normal' && s.str > 1.75));   // 普通：特別明顯的十六分才排
    }
    // 4. 每小節依照音量決定音符數，挑分數最高的格子（和其他音符保持距離）
    const barEnergy = bar => {
      const a = I.beats[I.down + bar * 4], b = I.beats[I.down + bar * 4 + 4] || a + 4 * beatLen;
      if (a === undefined) return 1;
      let e = 0, n = 0;
      for (let f = Math.max(0, Math.floor((a - O.latency) * O.fr)); f < Math.min(O.rms.length, (b - O.latency) * O.fr); f++) { e += O.rms[f]; n++; }
      return n ? e / n / (O.avgRms || 1) : 1;
    };
    const byBar = {};
    slots.forEach(s => (byBar[s.bar] = byBar[s.bar] || []).push(s));
    const chosen = [];
    for (const bar of Object.keys(byBar).map(Number).sort((a, b) => a - b)) {
      const en = barEnergy(bar);
      if (en < 0.3) continue;                            // 太安靜（前奏、尾奏的空白）不排
      const target = Math.round(D.perBeat * 4 * Math.min(1.25, en));
      const picked = [];
      for (const s of byBar[bar].filter(s => s.ok).sort((a, b) => b.score - a.score)) {
        if (picked.length >= target) break;
        if (picked.some(p => Math.abs(p.time - s.time) < D.minGap * beatLen - 1e-3)) continue;
        if (chosen.length && s.time - chosen[chosen.length - 1].time < D.minGap * beatLen - 1e-3) continue;
        picked.push(s);
      }
      chosen.push(...picked.sort((a, b) => a.time - b.time));
    }
    // 5. 上排還是下排：低頻比較突出的放下排（地面），清脆的放上排（空中）
    //    用整首的中位數當分界，兩排的音符數量才會差不多
    const d = chosen.map(s => s.lo - Math.max(s.mi, s.hi)).sort((a, b) => a - b);
    const mid = d.length ? d[Math.floor(d.length / 2)] : 0;
    notes = [];
    let lastDouble = -9, lastHa = -9;
    for (const s of chosen) {
      const cat = s.k === 0 ? 'beat' : s.k === 2 ? 'off' : 'six';
      const base = { time: s.time, k: s.k, bib: s.bib, bar: s.bar, cat, state: 'coming' };
      if (haOn && s.k === 0 && s.bib === 0 && s.bar - lastHa >= 4) {
        notes.push({ ...base, lane: 'ha' });
        lastHa = s.bar;
        continue;
      }
      const lane = s.lo - Math.max(s.mi, s.hi) > mid ? 'down' : 'up';
      if (D.doubles && s.k === 0 && s.bib === 0 && Math.min(s.lo, Math.max(s.mi, s.hi)) > 0.8 && s.bar - lastDouble >= 2) {
        notes.push({ ...base, lane: 'up', double: true }, { ...base, lane: 'down', double: true });
        lastDouble = s.bar;
      } else notes.push({ ...base, lane });
    }
    // 「哈！」前後留一點空，喊完才有時間換回手指
    const has = notes.filter(n => n.lane === 'ha');
    notes = notes.filter(n => n.lane === 'ha' || !has.some(h => Math.abs(h.time - n.time) < 0.3));
  }

  /* ---------- 打擊音效 ---------- */

  // 用程式合成兩種短音：下排「咚」（像大鼓），上排「啪」（像拍手）
  function makeHitSounds(ctx) {
    const sr = ctx.sampleRate;
    const make = (len, fn) => {
      const b = ctx.createBuffer(1, Math.floor(sr * len), sr), d = b.getChannelData(0);
      let prev = 0, ph = 0;
      for (let i = 0; i < d.length; i++) { const r = fn(i / sr, () => { const n = Math.random() * 2 - 1, hp = n - prev; prev = n; return hp; }, f => (ph += 2 * Math.PI * f / sr, Math.sin(ph))); d[i] = r; }
      let pk = 0;
      for (const v of d) pk = Math.max(pk, Math.abs(v));
      for (let i = 0; i < d.length; i++) d[i] /= pk || 1;           // 峰值統一成 1
      return b;
    };
    return {
      down: make(0.18, (t, noise, sine) => sine(55 + 110 * Math.exp(-t / 0.025)) * Math.exp(-t / 0.06) + noise() * 0.5 * Math.exp(-t / 0.003)),
      up: make(0.12, (t, noise, sine) => noise() * Math.exp(-t / 0.022) * 0.9 + sine(1900) * 0.35 * Math.exp(-t / 0.03))
    };
  }
  // 音量：讓打擊音最響的 50 ms，等於歌曲常見大聲處（90 百分位）的 ratio 倍
  function setupHits() {
    const ctx = getAudioContext();
    if (!hitBuf) hitBuf = makeHitSounds(ctx);
    const O = info().onset;
    const r = Array.from(O.rms).filter(v => v > 0).sort((a, b) => a - b);
    const music = r.length ? r[Math.floor(r.length * 0.9)] : 0.1;
    const ratio = HIT_LEVELS[hitLevel].ratio;
    for (const k of ['up', 'down']) {
      const d = hitBuf[k].getChannelData(0), n = Math.min(d.length, Math.floor(ctx.sampleRate * 0.05));
      let e = 0;
      for (let i = 0; i < n; i++) e += d[i] * d[i];
      hitGain[k] = Math.min(0.9, ratio * music / Math.sqrt(e / n));
    }
  }
  function playHit(lane, strength = 1) {
    if (!hitBuf || !hitGain[lane]) return;
    const ctx = getAudioContext(), s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = hitBuf[lane];
    g.gain.value = hitGain[lane] * strength;
    s.connect(g); g.connect(ctx.destination);
    s.start();
  }

  /* ---------- 播放 ---------- */

  function startPlay() {
    userStartAudio();
    const ctx = getAudioContext();
    stopMusic();
    buildChart();
    src = ctx.createBufferSource();
    src.buffer = song().buffer;
    src.connect(ctx.destination);
    startAt = ctx.currentTime + 2.5;           // 倒數
    src.start(startAt);
    src.onended = () => { if (state === 'play') finish(); };
    outLag = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    stats = { score: 0, combo: 0, maxCombo: 0, perfect: 0, great: 0, good: 0, miss: 0, errs: [], cat: {} };
    for (const c of Object.keys(CAT)) stats.cat[c] = { n: 0, ok: 0 };
    stats.ha = { n: 0, ok: 0 };
    popups = []; attack = null; ariaY = GROUND;
    lastOnsets = Voice.state.onsets;
    setupHits();
    state = 'play';
  }
  function stopMusic() {
    if (src) { try { src.onended = null; src.stop(); } catch (e) { } src = null; }
    for (const o of clickNodes) { try { o.stop(); } catch (e) { } }
    clickNodes = [];
  }
  // 「現在」：扣掉喇叭／耳機的輸出延遲，畫面才會和你「聽到」的音樂同步
  const now = () => getAudioContext().currentTime - startAt - outLag;

  /* ---------- 判定 ---------- */

  // 按下某一排（lag：從按下到程式收到事件經過的時間）
  function hit(lane, lag) {
    if (state === 'calib') return calibTap(lag);
    if (state !== 'play') return;
    const tm = now() - lag - offset;
    flash[lane] = 1;
    attack = { lane, t: 0.2 };
    let best = null;
    for (const n of notes) {
      if (n.state !== 'coming' || n.lane !== lane) continue;
      if (n.time - tm > WIN.good) break;
      if (Math.abs(n.time - tm) <= WIN.good && (!best || Math.abs(n.time - tm) < Math.abs(best.time - tm))) best = n;
    }
    if (best) judge(best, tm - best.time);
    playHit(lane, best ? 1 : 0.4);                 // 空揮也有輕輕的聲音，手感才不會「空」
  }

  function judge(n, err) {
    const a = Math.abs(err);
    const g = n.lane === 'ha' ? (a <= HA_WIN * 0.5 ? 'perfect' : 'great') : a <= WIN.perfect ? 'perfect' : a <= WIN.great ? 'great' : 'good';
    n.state = 'hit';
    stats[g]++;
    stats.combo++;
    stats.maxCombo = Math.max(stats.maxCombo, stats.combo);
    stats.score += { perfect: 300, great: 200, good: 100 }[g] * (1 + Math.min(10, Math.floor(stats.combo / 10)) * 0.1);
    if (n.lane !== 'ha') stats.errs.push(err);
    count(n, true);
    const y = n.lane === 'ha' ? (LANE.up + LANE.down) / 2 : LANE[n.lane];
    const label = { perfect: 'Perfect', great: 'Great', good: 'Good' }[g];
    const col = { perfect: [255, 196, 60], great: [110, 200, 150], good: [120, 160, 240] }[g];
    const side = g !== 'perfect' && n.lane !== 'ha' ? (err < 0 ? '早' : '晚') : '';
    popups.push({ text: label, side, col, x: HIT_X, y: y - 70, life: 0.8 });
    Game.burst(HIT_X, y, CAT[n.cat].col, g === 'perfect' ? 26 : 14);
    if (stats.combo % 50 === 0) popups.push({ text: `${stats.combo} COMBO!`, col: [255, 120, 180], x: VW / 2, y: 200, life: 1.4, big: true });
  }

  function miss(n) {
    n.state = 'miss';
    stats.miss++;
    stats.combo = 0;
    count(n, false);
    popups.push({ text: 'Miss', col: [170, 160, 200], x: HIT_X, y: (n.lane === 'ha' ? 460 : LANE[n.lane]) - 70, life: 0.7 });
  }

  function count(n, ok) {
    const c = n.lane === 'ha' ? stats.ha : stats.cat[n.cat];
    c.n++;
    if (ok) c.ok++;
  }

  function finish() {
    stopMusic();
    // 提早結束：還沒到的音符不算
    state = 'result';
    Assets.correct.play();
  }

  /* ---------- 延遲校正：跟著節拍器按 ---------- */

  function startCalib() {
    userStartAudio();
    const ctx = getAudioContext();
    stopMusic();
    const beat = 0.6, N = 16;
    startAt = ctx.currentTime + 1;
    outLag = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    for (let i = 0; i < N; i++) {
      const t0 = startAt + i * beat;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = i % 4 === 0 ? 1320 : 990;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.35, t0 + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
      o.connect(g); g.connect(ctx.destination);
      o.start(t0); o.stop(t0 + 0.1);
      clickNodes.push(o);
    }
    calib = { beat, N, taps: [], done: false, result: null };
    state = 'calib';
  }
  function calibTap(lag) {
    if (!calib || calib.done) return;
    const tm = now() - lag;
    const i = Math.round(tm / calib.beat);
    if (i < 4 || i >= calib.N) return;                  // 前四下先聽，不算
    calib.taps.push(tm - i * calib.beat);
    flash.up = flash.down = 1;
  }
  function calibUpdate() {
    if (calib.done || now() < (calib.N - 1) * calib.beat + 0.5) return;
    calib.done = true;
    const v = calib.taps.filter(x => Math.abs(x) < 0.25).sort((a, b) => a - b);
    calib.result = v.length >= 5 ? v[Math.floor(v.length / 2)] : null;
  }
  function saveOffset(v) {
    offset = Math.max(-0.2, Math.min(0.3, v));
    try { localStorage.setItem('rhythmOffset', Math.round(offset * 1000)); } catch (e) { }
  }

  /* ---------- 輸入：鍵盤與觸控 ---------- */

  function listen() {
    if (listening) return;
    listening = true;
    window.addEventListener('keydown', e => {
      if (Game.sceneName !== 'rhythm' || e.repeat) return;
      const lane = UP_KEYS.includes(e.code) ? 'up' : DOWN_KEYS.includes(e.code) ? 'down' : null;
      if (!lane || (state !== 'play' && state !== 'calib')) return;
      e.preventDefault();
      hit(lane, Math.max(0, (performance.now() - e.timeStamp) / 1000));
    });
    window.addEventListener('pointerdown', e => {
      if (Game.sceneName !== 'rhythm' || (state !== 'play' && state !== 'calib')) return;
      if (!e.target || e.target.tagName !== 'CANVAS') return;
      const r = e.target.getBoundingClientRect();
      const v = toVirtual(e.clientX - r.left, e.clientY - r.top);
      if (inRect(v.x, v.y, btns.stop) || inRect(v.x, v.y, btns.calibBack)) return;
      hit(v.x < VW / 2 ? 'up' : 'down', Math.max(0, (performance.now() - e.timeStamp) / 1000));
    });
  }

  /* ---------- 每一格 ---------- */

  function update(dt) {
    t += dt;
    flash.up = Math.max(0, flash.up - dt * 5);
    flash.down = Math.max(0, flash.down - dt * 5);
    if (state === 'calib') return calibUpdate();
    if (state !== 'play') return;
    const tm = now() - offset;
    // 錯過的音符
    for (const n of notes) {
      if (n.time > tm) break;
      if (n.state === 'coming' && tm - n.time > (n.lane === 'ha' ? HA_WIN : WIN.good)) miss(n);
    }
    // 「哈！」：聲音的起音
    const shouted = Voice.state.onsets > lastOnsets;
    lastOnsets = Voice.state.onsets;
    if (shouted) {
      const tv = now() - VOICE_LAG;
      const h = notes.find(n => n.lane === 'ha' && n.state === 'coming' && Math.abs(n.time - tv) <= HA_WIN);
      if (h) { judge(h, tv - h.time); playHit('down', 1.2); Game.burst(HIT_X + 30, 460, [200, 150, 125], 40); }
    }
    // 艾莉亞：打上排時跳起來
    if (attack) attack.t -= dt;
    const targetY = attack && attack.t > 0 && attack.lane === 'up' ? LANE.up + 70 : GROUND;
    ariaY += (targetY - ariaY) * Math.min(1, dt * (targetY < ariaY ? 30 : 12));
    if (tm > info().duration + 0.5) finish();
  }

  /* ---------- 畫面 ---------- */

  function draw() {
    gradientBg([196, 212, 255], [255, 220, 232]);
    btns = {};
    if (state === 'play' || state === 'calib') { drawStage(); return state === 'play' ? drawPlay() : drawCalib(); }
    drawClouds(t * 30, 160);
    if (state === 'menu') drawMenu();
    if (state === 'analyzing') drawAnalyzing();
    if (state === 'ready') drawReady();
    if (state === 'result') drawResult();
  }

  function title(t1, sub, y = 80) {
    fill(80, 90, 140);
    textAlign(CENTER, CENTER);
    textSize(44);
    text(t1, VW / 2, y);
    if (sub) { textSize(20); fill(110, 120, 160); text(sub, VW / 2, y + 50); }
  }

  function card(lines, x, y, w, size = 17, lh = 30) {
    noStroke();
    fill(255, 255, 255, 205);
    rect(x, y, w, lines.length * lh + 26, 18);
    textAlign(LEFT, TOP);
    textSize(size);
    lines.forEach((l, i) => {
      fill(l.startsWith('【') ? color(124, 140, 240) : color(80, 90, 140));
      text(l, x + 24, y + 13 + i * lh);
    });
  }

  // 一顆音符（上排是會飛的音符鳥，下排是在地上滾的音符球）
  function drawNote(n, x) {
    const c = CAT[n.cat].col;
    push();
    if (n.lane === 'ha') {
      translate(x, 460);
      rotate(-x / 60);
      fill(200, 90, 80); ellipse(0, 0, 120, 110);
      fill(225, 120, 100); ellipse(-18, -18, 46, 32);
      pop();
      fill(255); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(30); text('哈！', x, 460); textStyle(NORMAL);
      return;
    }
    const y = LANE[n.lane] + (n.lane === 'up' ? Math.sin(t * 8 + n.time * 3) * 6 : 0);
    translate(x, y);
    noStroke();
    if (n.lane === 'up') {                                   // 翅膀
      fill(255, 255, 255, 230);
      const w = Math.sin(t * 18 + n.time) * 10;
      ellipse(-30, -8 - w, 34, 18);
      ellipse(30, -8 - w, 34, 18);
    }
    if (n.bib === 0 && n.k === 0) { fill(255, 255, 255, 140); circle(0, 0, 84); }   // 重拍：外圈
    fill(c[0], c[1], c[2]);
    circle(0, 0, 66);
    fill(255, 255, 255, 90);
    ellipse(-10, -14, 26, 16);
    fill(255);
    textAlign(CENTER, CENTER);
    textSize(30);
    text(CAT[n.cat].sym, 0, 2);
    pop();
  }

  // 舞台：地面、拍子刻度、判定圈、艾莉亞
  function drawStage() {
    const I = info(), sp = DIFFS[diff].speed;
    const tm = state === 'play' ? now() : now();
    const beatLen = state === 'play' ? 60 / I.bpm : calib.beat;
    // 地面
    noStroke();
    fill(150, 200, 140);
    rect(0, GROUND, VW, VH - GROUND);
    fill(130, 186, 124);
    const off = ((tm * sp) % 80 + 80) % 80;
    for (let x = -off; x < VW; x += 80) rect(x, GROUND + 8, 40, 6, 3);
    // 拍子刻度：數「1 & 2 & 3 & 4 &」（教你數拍）
    if (state === 'play') {
      textAlign(CENTER, CENTER);
      I.beats.forEach((b, i) => {
        const x = HIT_X + (b - tm) * sp;
        if (x < -40 || x > VW + 40) return;
        const bib = (((i - I.down) % 4) + 4) % 4;
        if (bib === 0) { stroke(255, 255, 255, 110); strokeWeight(2); line(x, 240, x, GROUND); noStroke(); }
        fill(255, 255, 255, bib === 0 ? 255 : 200);
        textSize(bib === 0 ? 30 : 24);
        text(bib + 1, x, GROUND + 52);
        const xh = x + beatLen / 2 * sp;
        fill(255, 255, 255, 150);
        textSize(18);
        text('&', xh, GROUND + 52);
      });
    }
    // 判定圈（跟著拍子輕輕跳）
    const ph = state === 'play' ? ((tm - I.beats[0]) / beatLen % 1 + 1) % 1 : ((tm / beatLen) % 1 + 1) % 1;
    const pulse = tm > 0 ? Math.max(0, 1 - ph * 4) : 0;
    for (const lane of ['up', 'down']) {
      const y = LANE[lane];
      noFill();
      stroke(255, 255, 255, 200);
      strokeWeight(5);
      circle(HIT_X, y, 78 + pulse * 10);
      noStroke();
      fill(255, 255, 255, 60 + flash[lane] * 150);
      circle(HIT_X, y, 70);
      fill(80, 90, 140, 120);
      textAlign(CENTER, CENTER);
      textSize(26);
      text(lane === 'up' ? 'F' : 'J', HIT_X, y + 1);
    }
    // 艾莉亞
    const jumping = ariaY < GROUND - 20;
    drawSpriteSet(Game.heroSet, jumping ? 'jump' : 'walk', HIT_X - 120, ariaY, 1, 0, 120, jumping ? 0.5 : null);
    if (attack && attack.t > 0) {                            // 揮擊的弧線
      noFill();
      stroke(255, 255, 255, 255 * attack.t / 0.2);
      strokeWeight(6);
      const y = LANE[attack.lane];
      arc(HIT_X - 10, y, 120, 120, -PI / 2.2, PI / 2.2);
      noStroke();
    }
  }

  function drawMenu() {
    title('🥁 節奏模式', '選一首歌，系統自動排出節奏譜');
    card([
      '【怎麼玩？】音符從右邊衝過來，碰到左邊的白色圓圈時按下去：',
      '　　　　　　上排（空中）按 F，下排（地面）按 J。手機或平板：點畫面左半邊＝上排、右半邊＝下排。',
      '【學什麼？】節奏！音符的顏色告訴你它在拍子的哪個位置（下面三種），地上還會幫你數「1 & 2 & 3 & 4 &」。',
      '【譜從哪來？】系統聽歌裡的鼓聲排譜：低沉的大鼓、貝斯在下排，清脆的小鼓、鈸在上排。'
    ], 70, 150, 1140, 17, 31);
    legend(VW / 2, 318);
    btns.file = drawButton('📂 選擇音樂檔', VW / 2 - 300, 370, 280, 64, true);
    btns.demo = drawButton('▶ 用範例音樂', VW / 2 + 20, 370, 280, 64);
    if (song()) btns.keep = drawButton(`↺ 繼續用《${song().name.slice(0, 14)}》`, VW / 2 - 300, 446, 600, 48);
    const y2 = song() ? 510 : 452;
    btns.diff = drawButton(`難度：${DIFFS[diff].name}`, 145, y2, 200, 50);
    btns.ha = drawButton(haOn ? '🎤「哈！」音符：開' : '🎤「哈！」音符：關', 365, y2, 270, 50, haOn);
    btns.hit = drawButton(`🔊 打擊音：${HIT_LEVELS[hitLevel].name}`, 655, y2, 200, 50);
    btns.calib = drawButton(`⏱ 延遲校正（${Math.round(offset * 1000)} ms）`, 875, y2, 260, 50);
    fill(110, 120, 160);
    textSize(15);
    textAlign(CENTER, TOP);
    text('有鼓聲的歌最準（原曲或伴奏都可以）　　「哈！」音符：紅色大石頭要用聲音喊（鍵盤模式按空白鍵）　　🔒 檔案只在你的瀏覽器裡分析', VW / 2, y2 + 64);
    if (errorMsg) { fill(150, 110, 200); textSize(18); text(errorMsg, VW / 2, y2 + 94); }
    btns.back = drawButton('← 回到浮島', 30, 650, 180, 50);
  }

  // 三種音符的圖例
  function legend(cx, y) {
    const items = [['beat', '腳打拍子的位置（1、2、3、4）'], ['off', '兩拍中間的「&」'], ['six', '一拍切成四份的 e、a']];
    textSize(17);
    const w = 370;
    items.forEach(([c, desc], i) => {
      const x = cx - w * 1.5 + i * w + 20;
      const col = CAT[c].col;
      noStroke();
      fill(col[0], col[1], col[2]);
      circle(x + 16, y, 34);
      fill(255);
      textAlign(CENTER, CENTER);
      text(CAT[c].sym, x + 16, y + 1);
      fill(80, 90, 140);
      textAlign(LEFT, CENTER);
      text(`${CAT[c].name}：${desc}`, x + 42, y);
    });
  }

  function drawAnalyzing() {
    title('🔍 分析中…', '', 110);
    const w = 600, x = VW / 2 - w / 2, y = 300;
    noStroke();
    fill(255, 255, 255, 200);
    rect(x, y, w, 26, 13);
    fill(124, 140, 240);
    rect(x, y, w * progress, 26, 13);
    fill(110, 120, 160);
    textSize(18);
    textAlign(CENTER, CENTER);
    text(progress < 0.75 ? '正在聽每一小段的鼓聲…' : progress < 0.9 ? '正在找拍子…' : '快好了…', VW / 2, y + 70);
    drawSpirit(VW / 2, 470);
  }

  function drawReady() {
    const I = info(), beatLen = 60 / I.bpm;
    title('排譜完成！', song().name, 56);
    fill(80, 90, 140);
    textSize(22);
    textAlign(CENTER, CENTER);
    const cnt = c => notes.filter(n => n.cat === c && n.lane !== 'ha').length;
    text(`速度 ${Math.round(I.bpm)} BPM（一拍 ${beatLen.toFixed(2)} 秒）　　難度 ${DIFFS[diff].name}　　共 ${notes.length} 個音符：正拍 ${cnt('beat')}、反拍 ${cnt('off')}、十六分 ${cnt('six')}`, VW / 2, 140);
    drawPattern(VW / 2, 190);
    card([
      '【BPM 是什麼？】每分鐘有幾拍。數字越大，歌越快；跟著大鼓點頭，點頭的地方就是「拍」。',
      '【小節】這首歌以四拍為一小節：「1 2 3 4」，每小節的第一拍（重拍）音符外面有一圈白光。',
      haOn ? '【哈！】每四小節的第一拍有一顆紅色大石頭，用聲音喊「哈！」打碎它（鍵盤模式按空白鍵）。' : '【小提醒】按得太早或太晚，判定字旁邊會寫「早」或「晚」，可以用來修正手感。'
    ], 120, 372, 1040, 17, 31);
    btns.start = drawButton('▶ 開始！', VW / 2 - 140, 500, 280, 66, true);
    btns.diff2 = drawButton(`難度：${DIFFS[diff].name}`, 120, 590, 170, 48);
    btns.ha2 = drawButton(haOn ? '🎤 哈：開' : '🎤 哈：關', 310, 590, 140, 48, haOn);
    btns.hit = drawButton(`🔊 打擊音：${HIT_LEVELS[hitLevel].name}`, 470, 590, 190, 48);
    btns.calib = drawButton(`⏱ 校正 ${Math.round(offset * 1000)} ms`, 680, 590, 180, 48);
    btns.again = drawButton('換一首', 880, 590, 130, 48);
    btns.back = drawButton('回到浮島', 1030, 590, 130, 48);
  }

  // 把第一個有好幾個音符的小節畫成格子：一拍四格「1 e & a」
  function drawPattern(cx, y) {
    const counts = {};
    notes.forEach(n => { counts[n.bar] = (counts[n.bar] || 0) + 1; });
    const bar = Object.keys(counts).map(Number).sort((a, b) => a - b).find(b => counts[b] >= 4) ?? notes[0]?.bar;
    const inBar = notes.filter(n => n.bar === bar);
    const cw = 52, x0 = cx - cw * 8;
    noStroke();
    fill(255, 255, 255, 205);
    rect(x0 - 150, y, cw * 16 + 180, 168, 16);
    fill(110, 120, 160);
    textSize(15);
    textAlign(LEFT, CENTER);
    text('譜的樣子', x0 - 130, y + 22);
    text('（第一段）', x0 - 130, y + 44);
    text('上排 F', x0 - 130, y + 88);
    text('下排 J', x0 - 130, y + 134);
    textAlign(CENTER, CENTER);
    for (let i = 0; i < 16; i++) {
      const x = x0 + i * cw + cw / 2, k = i % 4;
      fill(k === 0 ? color(80, 90, 140) : color(150, 160, 190));
      textSize(k === 0 ? 20 : 16);
      text(k === 0 ? i / 4 + 1 : SLOT_NAMES[k], x, y + 36);
      for (const lane of ['up', 'down']) {
        const yy = lane === 'up' ? y + 88 : y + 134;
        fill(k === 0 ? color(230, 232, 245) : color(242, 243, 250));
        rect(x - cw / 2 + 2, yy - 20, cw - 4, 40, 8);
        const n = inBar.find(n => n.bib * 4 + n.k === i && (n.lane === lane || n.lane === 'ha'));
        if (n) {
          const c = n.lane === 'ha' ? [200, 90, 80] : CAT[n.cat].col;
          fill(c[0], c[1], c[2]);
          circle(x, yy, 32);
          fill(255);
          textSize(n.lane === 'ha' ? 13 : 18);
          text(n.lane === 'ha' ? '哈' : CAT[n.cat].sym, x, yy + 1);
        }
      }
    }
  }

  function drawPlay() {
    const tm = now(), sp = DIFFS[diff].speed, I = info();
    // 音符：從最遠的開始畫，近的蓋在上面
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      if (n.state === 'hit') continue;
      const x = HIT_X + (n.time - tm + offset * 0) * sp;
      if (x < -80 || x > VW + 80) continue;
      if (n.double && n.lane === 'up') { stroke(255, 255, 255, 160); strokeWeight(4); line(x, LANE.up, x, LANE.down); noStroke(); }
      if (n.state === 'miss') { push(); drawingContext.globalAlpha = 0.35; drawNote(n, x); pop(); }
      else drawNote(n, x);
    }
    Game.drawParticles(deltaTime / 1000);
    for (const p of popups) {
      p.life -= deltaTime / 1000 * 1.3;
      p.y -= deltaTime / 1000 * 50;
      fill(p.col[0], p.col[1], p.col[2], 255 * Math.max(0, p.life));
      textAlign(CENTER, CENTER);
      textStyle(BOLD);
      textSize(p.big ? 44 : 28);
      text(p.text, p.x, p.y);
      if (p.side) { textSize(18); fill(120, 120, 160, 255 * Math.max(0, p.life)); text(p.side, p.x + 70, p.y + 2); }
      textStyle(NORMAL);
    }
    popups = popups.filter(p => p.life > 0);
    // 上方資訊
    noStroke();
    fill(255, 255, 255, 215);
    rect(20, 16, 420, 50, 25);
    textAlign(LEFT, CENTER);
    textSize(16);
    let x = 40;
    for (const c of Object.keys(CAT)) {
      const col = CAT[c].col;
      fill(col[0], col[1], col[2]);
      circle(x + 10, 41, 22);
      fill(255);
      textAlign(CENTER, CENTER);
      text(CAT[c].sym, x + 10, 42);
      fill(80, 90, 140);
      textAlign(LEFT, CENTER);
      text(CAT[c].name, x + 26, 41);
      x += c === 'six' ? 0 : 110;
    }
    fill(80, 90, 140);
    text(`♩ = ${Math.round(I.bpm)}`, 360, 41);
    fill(255, 255, 255, 215);
    rect(VW / 2 - 110, 16, 220, 50, 25);
    fill(80, 90, 140);
    textAlign(CENTER, CENTER);
    textSize(28);
    textStyle(BOLD);
    text(Math.round(stats.score).toLocaleString(), VW / 2, 42);
    textStyle(NORMAL);
    if (stats.combo >= 3) {
      fill(255, 120, 180);
      textAlign(CENTER, CENTER);
      textStyle(BOLD);
      textSize(36 + Math.min(24, stats.combo / 4));
      text(stats.combo, VW / 2 + 140, 140);
      textSize(18);
      text('COMBO', VW / 2 + 140, 182);
      textStyle(NORMAL);
    }
    if (tm < 0) { fill(80, 90, 140); textAlign(CENTER, CENTER); textSize(90); text(Math.ceil(-tm), VW / 2, 200); }
    fill(124, 140, 240);
    rect(0, VH - 8, VW * constrain(tm / I.duration, 0, 1), 8);
    btns.stop = drawButton('■ 結束', VW - 150, 80, 120, 44);
  }

  function drawCalib() {
    const tm = now();
    noStroke();
    fill(255, 255, 255, 215);
    rect(140, 30, 1000, 170, 20);
    fill(80, 90, 140);
    textAlign(CENTER, CENTER);
    textSize(30);
    text('⏱ 延遲校正', VW / 2, 66);
    textSize(18);
    if (!calib.done) {
      const i = Math.floor(tm / calib.beat);
      text(i < 4 ? '先聽四下節拍器……' : '跟著「嗒」的聲音按 F 或 J（或點畫面），按 12 下', VW / 2, 110);
      text(`已按 ${calib.taps.length} 下`, VW / 2, 150);
      // 跟著節拍閃的大圓
      const ph = ((tm / calib.beat) % 1 + 1) % 1;
      if (tm > -0.1) { fill(124, 140, 240, 220 * Math.max(0, 1 - ph * 3)); circle(VW / 2, 330, 120 + 40 * Math.max(0, 1 - ph * 3)); }
    } else if (calib.result === null) {
      text('按的次數不夠，或離節拍太遠，再試一次吧！', VW / 2, 120);
      btns.retry = drawButton('再測一次', VW / 2 - 100, 260, 200, 54, true);
    } else {
      const ms = Math.round(calib.result * 1000);
      text(`你平均比節拍${ms >= 0 ? '晚' : '早'} ${Math.abs(ms)} ms。套用後，判定會自動幫你扣掉這段時間。`, VW / 2, 110);
      text('（這段時間大多來自耳機、喇叭和鍵盤，不是你的節奏感問題）', VW / 2, 150);
      btns.apply = drawButton(`✓ 套用 ${ms} ms`, VW / 2 - 230, 260, 220, 54, true);
      btns.retry = drawButton('再測一次', VW / 2 + 10, 260, 220, 54);
    }
    btns.calibBack = drawButton('← 返回', 30, 650, 150, 50);
  }

  function drawResult() {
    const total = stats.perfect + stats.great + stats.good + stats.miss;
    const acc = total ? (stats.perfect + stats.great * 0.7 + stats.good * 0.4) / total : 0;
    const stars = acc >= 0.85 ? 3 : acc >= 0.6 ? 2 : 1;
    title('🎉 演奏完成！', song().name, 56);
    textAlign(CENTER, CENTER);
    textSize(52);
    fill(255, 196, 60);
    text('★'.repeat(stars), VW / 2 - (3 - stars) * 26, 160);
    fill(210, 210, 225);
    text('★'.repeat(3 - stars), VW / 2 + stars * 26, 160);
    fill(80, 90, 140);
    textSize(22);
    text(`分數 ${Math.round(stats.score).toLocaleString()}　　準確率 ${Math.round(acc * 100)}%　　Perfect ${stats.perfect}　Great ${stats.great}　Good ${stats.good}　Miss ${stats.miss}　　最高連擊 ${stats.maxCombo}`, VW / 2, 226);
    // 三種節奏的命中率
    const cats = Object.keys(CAT).filter(c => stats.cat[c].n > 0);
    const bw = 300, x0 = VW / 2 - cats.length * (bw + 30) / 2 + 15;
    cats.forEach((c, i) => {
      const s = stats.cat[c], r = s.ok / s.n, x = x0 + i * (bw + 30), col = CAT[c].col;
      noStroke();
      fill(255, 255, 255, 205);
      rect(x, 262, bw, 72, 14);
      fill(col[0], col[1], col[2]);
      circle(x + 30, 298, 36);
      fill(255);
      textSize(20);
      text(CAT[c].sym, x + 30, 299);
      fill(80, 90, 140);
      textAlign(LEFT, CENTER);
      textSize(18);
      text(`${CAT[c].name}　${s.ok} / ${s.n}`, x + 58, 284);
      fill(230, 232, 245);
      rect(x + 58, 304, bw - 80, 12, 6);
      fill(col[0], col[1], col[2]);
      rect(x + 58, 304, (bw - 80) * r, 12, 6);
      textAlign(CENTER, CENTER);
    });
    // 建議：最弱的那一種＋早晚
    const weakest = cats.filter(c => stats.cat[c].n >= 3).sort((a, b) => stats.cat[a].ok / stats.cat[a].n - stats.cat[b].ok / stats.cat[b].n)[0];
    const lines = [];
    if (weakest && stats.cat[weakest].ok / stats.cat[weakest].n < 0.95) lines.push(`【最需要練的：${CAT[weakest].name}】${CAT[weakest].tip}`);
    else lines.push('【太強了】三種節奏都很穩！試試更高的難度，或換一首更快的歌。');
    if (stats.errs.length >= 8) {
      const avg = Math.round(stats.errs.reduce((a, b) => a + b, 0) / stats.errs.length * 1000);
      lines.push(Math.abs(avg) <= 20 ? `【時間感】平均只差 ${Math.abs(avg)} ms，非常準！`
        : `【時間感】你平均按得比較${avg < 0 ? '早' : '晚'}（${Math.abs(avg)} ms）。${Math.abs(avg) > 40 ? '如果每首歌都這樣，可以做一次延遲校正。' : avg < 0 ? '聽到聲音再按，不要急。' : '試著提早一點點，跟著大鼓「預備」。'}`);
    }
    const I = info();
    lines.push(`【這首歌】${Math.round(I.bpm)} BPM＝每分鐘 ${Math.round(I.bpm)} 拍，一拍 ${(60 / I.bpm).toFixed(2)} 秒；${I.bpm >= 120 ? '算是輕快的速度' : I.bpm >= 90 ? '中等的速度' : '偏慢的速度'}。`);
    card(lines, 110, 354, 1060, 17, 34);
    btns.again2 = drawButton('↻ 再玩一次', VW / 2 - 330, 625, 200, 54, true);
    btns.change = drawButton('換一首', VW / 2 - 100, 625, 200, 54);
    btns.back = drawButton('回到浮島', VW / 2 + 130, 625, 200, 54);
  }

  /* ---------- 點擊 ---------- */

  function pressed(x, y) {
    if (inRect(x, y, btns.file)) { errorMsg = ''; initInput(); fileInput.click(); }
    if (inRect(x, y, btns.demo)) { errorMsg = ''; useDemo(); }
    if (inRect(x, y, btns.keep)) { buildChart(); state = 'ready'; }
    if (inRect(x, y, btns.diff) || inRect(x, y, btns.diff2)) {
      diff = { easy: 'normal', normal: 'hard', hard: 'easy' }[diff];
      if (state === 'ready') buildChart();
    }
    if (inRect(x, y, btns.hit)) {
      hitLevel = (hitLevel + 1) % HIT_LEVELS.length;
      try { localStorage.setItem('rhythmHit', hitLevel); } catch (e) { }
      if (info()) { setupHits(); playHit('down'); setTimeout(() => playHit('up'), 180); }   // 試聽
    }
    if (inRect(x, y, btns.ha) || inRect(x, y, btns.ha2)) { haOn = !haOn; if (state === 'ready') buildChart(); }
    if (inRect(x, y, btns.calib)) { const from = state; startCalib(); calib.from = from; }
    if (inRect(x, y, btns.retry)) { const from = calib.from; startCalib(); calib.from = from; }
    if (inRect(x, y, btns.apply)) { saveOffset(calib.result); stopMusic(); state = calib.from; }
    if (inRect(x, y, btns.calibBack)) { stopMusic(); state = calib.from; }
    if (inRect(x, y, btns.start) || inRect(x, y, btns.again2)) startPlay();
    if (inRect(x, y, btns.again) || inRect(x, y, btns.change)) { stopMusic(); state = 'menu'; }
    if (inRect(x, y, btns.stop)) finish();
    if (inRect(x, y, btns.back)) { stopMusic(); Game.go('select'); }
  }

  return {
    virtual: true,
    enter() {
      t = 0;
      initInput();
      listen();
      errorMsg = '';
      if (song()) { buildChart(); state = 'ready'; } else state = 'menu';
      Game.hud(false);
      Game.spiritButton(false);
    },
    exit() { stopMusic(); if (state === 'play' || state === 'calib') state = song() ? 'ready' : 'menu'; },
    // 給測試用
    debug: () => ({ state, info: info(), notes, stats, tm: state === 'play' || state === 'calib' ? now() : null, offset, calib, hitGain, hitLevel }),
    setDiff(d) { diff = d; if (song()) buildChart(); },
    setHa(v) { haOn = v; if (song()) buildChart(); },
    update,
    draw,
    pressed
  };
})());
