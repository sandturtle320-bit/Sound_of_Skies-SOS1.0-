/* =========================================================
   freemode.js　🎵 自由模式：和聲練習
   ---------------------------------------------------------
   什麼是和聲？
     歌曲的「主旋律」之外，同時唱出和弦裡的其他音，讓聲音更豐富。
     合唱團的不同聲部、樂團主唱旁邊的「和音」，都是在唱和聲。
   這個模式怎麼玩？
     1. 上傳一首伴奏（或用範例伴奏），系統抓出速度、調性、每一小節的和弦（analyzer.js）
     2. 依照和弦排出一條「和聲線」：每個和弦唱一個長音
          普通：唱和弦的三度或五度（會挑離上一個音最近的，換和弦時不用跳太遠）
          簡單：唱和弦的根音（像貝斯的低聲部，最穩）
     3. 音樂播放時，音符條從右邊流過來；用你的聲音讓艾莉亞的雲朵對準（首調唱名，忽略八度）
     4. 每個音開始時，會輕輕「叮」一聲給你起音（可以關掉）
     5. 每四個和弦後的換氣處會滾來石頭，喊「哈！」震碎它
   為什麼是和聲而不是主旋律？
     ‧ 正確答案來自和弦分析（實測可靠），不會出現「答案本身唱錯」的問題
     ‧ 主旋律由原曲負責，你唱和聲，不會跟原曲打架
     ‧ 在別人唱旋律時穩住自己的音，是合唱和樂團都需要的真功夫
   檔案只在瀏覽器裡分析，不會上傳。建議戴耳機，麥克風才不會聽到伴奏。
   ========================================================= */

Game.register('freemode', (() => {

  /* ---------- 版面與數值 ---------- */
  const PLAYER_X = 300;           // 艾莉亞的位置（「現在」）
  const SPEED = 200;              // 每秒捲動幾 px（長音為主，捲慢一點）
  const ROW_TOP = 250, ROW_BOTTOM = 590;
  const rowY = rel => ROW_BOTTOM - (rel / 11) * (ROW_BOTTOM - ROW_TOP);   // rel：相對首調 Do 的半音數
  const HA_WINDOW = 0.35;         // 喊「哈！」的判定範圍（前後幾秒）
  const VOICE_LAG = 0.15;         // 麥克風偵測音高需要的時間（判定時往回補）
  const MAX_NOTE = 4.2;           // 一個長音最多幾秒（太長會換不了氣）
  const BREATH = 0.3;             // 音和音之間留的換氣時間
  const MOVABLE = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];

  let state = 'menu';             // menu → analyzing → ready → play → result
  let t = 0, progress = 0, errorMsg = '';
  let buffer = null, songName = '', info = null;
  let notes = [], rocks = [];
  let easy = false;               // 簡單：唱根音；普通：唱三度／五度
  let cue = true;                 // 起音提示：每個音開始時輕輕叮一聲
  let src = null, startAt = 0, outLag = 0, cueNodes = [];
  let orbY = ROW_BOTTOM, lastOnsets = 0, popups = [];
  let stats = null;
  let btns = {};
  let fileInput = null;

  const relOf = midi => (((midi - info.doPc) % 12) + 12) % 12;
  const pcDist = (a, b) => { const d = Math.abs(a - b) % 12; return Math.min(d, 12 - d); };

  /* ---------- 讀檔與分析 ---------- */

  function initFileInput() {
    if (fileInput) return;
    fileInput = document.getElementById('freeFile');
    fileInput.addEventListener('change', async () => {
      const f = fileInput.files[0];
      if (!f) return;
      songName = f.name.replace(/\.[^.]+$/, '');
      try {
        state = 'analyzing'; progress = 0;
        buffer = await getAudioContext().decodeAudioData(await f.arrayBuffer());
        await runAnalysis();
      } catch (e) {
        state = 'menu';
        errorMsg = '這個檔案讀不出來，請換 mp3、wav 或 m4a 的伴奏試試看。';
      }
      fileInput.value = '';
    });
  }

  async function useDemo() {
    state = 'analyzing'; progress = 0;
    songName = '範例伴奏（C-G-Am-F，100 BPM）';
    buffer = await Analyzer.makeDemo();
    await runAnalysis();
  }

  async function runAnalysis() {
    info = await Analyzer.analyze(buffer, p => { progress = p; });
    if (!info.bars.some(b => b.root !== null)) {
      state = 'menu';
      errorMsg = '抓不到清楚的拍子和和弦，換一首節奏比較明顯的伴奏試試看。';
      return;
    }
    Game.song = { buffer, name: songName, info };       // 節奏模式也能用同一首
    harmonize();
    state = 'ready';
  }

  /* ---------- 排和聲線 ---------- */

  // 每個和弦唱一個長音：連續同一個和弦的小節合併（最長 MAX_NOTE 秒），音尾留換氣時間
  function harmonize() {
    notes = []; rocks = [];
    const segs = [];
    for (const bar of info.bars) {
      const last = segs[segs.length - 1];
      if (bar.root === null) { segs.push(null); continue; }
      if (last && last.root === bar.root && last.minor === bar.minor && bar.end - last.start <= MAX_NOTE) last.end = bar.end;
      else segs.push({ start: bar.start, end: bar.end, root: bar.root, minor: bar.minor, name: bar.name });
    }
    let prev = null, count = 0;
    for (const sg of segs) {
      if (!sg) { prev = null; continue; }
      const root = relOf(60 + sg.root);
      const third = (root + (sg.minor ? 3 : 4)) % 12, fifth = (root + 7) % 12;
      let rel, role;
      if (easy) { rel = root; role = '根音'; }
      else {
        // 三度和五度裡，挑離上一個音最近的（一樣近就選三度，三度最能聽出大調小調的味道）
        const opts = [{ rel: third, role: '三度' }, { rel: fifth, role: '五度' }];
        const pick = prev === null ? opts[0] : opts.reduce((a, b) => pcDist(prev, b.rel) < pcDist(prev, a.rel) ? b : a);
        rel = pick.rel; role = pick.role;
      }
      const end = sg.end - Math.min(BREATH, (sg.end - sg.start) * 0.2);
      notes.push({ start: sg.start, end, rel, role, chord: sg.name, hit: 0 });
      prev = rel;
      count++;
      if (count % 4 === 0) rocks.push({ time: end + (sg.end - end) / 2, state: 'coming' });   // 每四個和弦後的換氣處
    }
  }

  /* ---------- 播放 ---------- */

  function startPlay() {
    userStartAudio();
    const ctx = getAudioContext();
    stopMusic();
    src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    startAt = ctx.currentTime + 1.5;          // 1.5 秒倒數
    src.start(startAt);
    src.onended = () => { if (state === 'play') finish(); };
    outLag = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    if (cue) scheduleCues(ctx);
    notes.forEach(n => { n.hit = 0; n.judged = false; });
    rocks.forEach(r => r.state = 'coming');
    stats = { sing: 0, hit: 0, rocks: 0, rockHit: 0, combo: 0, maxCombo: 0, perfect: 0, good: 0, judged: 0 };
    popups = [];
    lastOnsets = Voice.state.onsets;
    state = 'play';
  }
  function stopMusic() {
    if (src) { try { src.onended = null; src.stop(); } catch (e) { } src = null; }
    for (const o of cueNodes) { try { o.stop(); } catch (e) { } }
    cueNodes = [];
  }
  // 「現在」：扣掉喇叭／耳機的輸出延遲，畫面才會和你「聽到」的音樂同步
  const now = () => getAudioContext().currentTime - startAt - outLag;

  // 起音提示：每個音開始前一點點，用很輕的音色「叮」一聲，告訴你要唱的音高
  function scheduleCues(ctx) {
    const out = ctx.createGain();
    out.gain.value = 0.1;
    out.connect(ctx.destination);
    const hz = m => 440 * Math.pow(2, (m - 69) / 12);
    const base = 60 + info.doPc - (info.doPc >= 6 ? 12 : 0);       // 讓 Do 落在中音區
    cueNodes = [];
    for (const n of notes) {
      const t0 = startAt + Math.max(0, n.start - 0.05);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = hz(base + n.rel);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(1, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6);
      o.connect(g); g.connect(out);
      o.start(t0); o.stop(t0 + 0.65);
      cueNodes.push(o);
    }
  }

  function addCombo(text, col) {
    stats.combo++;
    stats.maxCombo = Math.max(stats.maxCombo, stats.combo);
    popups.push({ text, col, life: 1, y: orbY - 140 });
    if (stats.combo % 10 === 0) {
      popups.push({ text: `${stats.combo} 連擊！`, col: [255, 120, 180], life: 1.4, y: orbY - 190, big: true });
      Game.burst(PLAYER_X, orbY - 60, [255, 200, 120], 50);
    }
  }

  function finish() {
    stopMusic();
    stats.rocks = rocks.filter(r => r.state !== 'coming').length;   // 提早結束時，還沒滾到的石頭不算
    state = 'result';
    Assets.correct.play();
  }

  /* ---------- 每一格 ---------- */

  function update(dt) {
    t += dt;
    if (state !== 'play') return;
    const tm = now();
    // 雲朵高度：跟著你唱的音（首調，忽略八度）
    const m = Voice.state.active ? Voice.state.midi : null;
    orbY += ((m != null ? rowY(relOf(m)) : ROW_BOTTOM + 40) - orbY) * Math.min(1, dt * 10);

    // 現在要唱的音：聲音要一點時間才偵測得到，所以拿「稍早一點」的時間來對
    const tv = tm - VOICE_LAG;
    const cur = notes.find(n => tv >= n.start && tv <= n.end + 0.1);
    if (cur) {
      stats.sing += dt;
      const d = Voice.pcDiff(m, 60 + info.doPc + cur.rel);
      const credit = !Voice.state.active || d === null ? 0 : Math.abs(d) <= 0.55 ? 1 : Math.abs(d) <= 1.1 ? 0.5 : 0;
      if (credit > 0) {
        stats.hit += dt * credit;
        cur.hit += dt * credit;
        const n = 1 + Math.min(4, Math.floor(stats.combo / 8));
        for (let i = 0; i < n; i++) if (Math.random() < 0.4) Game.particles.push({ x: PLAYER_X + 20, y: orbY - 20, vx: random(-60, 160), vy: random(-200, -40), life: 0.8, col: NOTE_COLORS[cur.rel] });
      }
    }
    // 音唱完 → 判定
    for (const n of notes) {
      if (n.judged || tv < n.end + 0.1) continue;
      n.judged = true;
      stats.judged++;
      const ratio = n.hit / Math.max(0.01, n.end - n.start);
      if (ratio >= 0.6) { stats.perfect++; addCombo('Perfect!', [255, 200, 80]); }
      else if (ratio >= 0.3) { stats.good++; addCombo('Good', [124, 214, 170]); }
      else { stats.combo = 0; popups.push({ text: '再接再厲～', col: [170, 160, 200], life: 1, y: orbY - 140 }); }
    }
    // 「哈！」石頭
    const shouted = Voice.state.onsets > lastOnsets;
    lastOnsets = Voice.state.onsets;
    for (const r of rocks) {
      if (r.state !== 'coming') continue;
      if (shouted && Math.abs(tm - 0.08 - r.time) < HA_WINDOW) {
        r.state = 'smashed';
        stats.rockHit++;
        addCombo('哈！', [255, 150, 90]);
        Game.burst(PLAYER_X + 40, ROW_BOTTOM + 70, [200, 150, 125], 40);
      } else if (tm > r.time + HA_WINDOW) { r.state = 'missed'; stats.combo = 0; }
    }
    if (tm > info.duration + 0.5) finish();
  }

  /* ---------- 畫面 ---------- */

  function draw() {
    gradientBg([200, 186, 255], [255, 214, 226]);
    if (state === 'play' && info) {
      const beat = 60 / info.bpm, tm = now();
      const ph = tm > 0 ? ((tm - info.beats[0]) / beat) % 1 : 1;
      noStroke();
      fill(255, 255, 255, 50 * Math.max(0, 1 - ph * 3));             // 跟著拍子輕輕閃
      rect(-1500, -1000, VW + 3000, VH + 2000);
    }
    drawClouds(t * 30, 160);
    btns = {};
    if (state === 'menu') drawMenu();
    if (state === 'analyzing') drawAnalyzing();
    if (state === 'ready') drawReady();
    if (state === 'play') drawPlay();
    if (state === 'result') drawResult();
  }

  function title(t1, sub, y = 90) {
    fill(80, 90, 140);
    textAlign(CENTER, CENTER);
    textSize(44);
    text(t1, VW / 2, y);
    if (sub) { textSize(20); fill(110, 120, 160); text(sub, VW / 2, y + 52); }
  }

  // 說明卡片：一行一行的文字
  function card(lines, x, y, w, size = 17, lh = 30) {
    noStroke();
    fill(255, 255, 255, 200);
    rect(x, y, w, lines.length * lh + 28, 18);
    textAlign(LEFT, TOP);
    textSize(size);
    lines.forEach((l, i) => {
      fill(l.startsWith('【') ? color(124, 140, 240) : color(80, 90, 140));
      text(l, x + 24, y + 14 + i * lh);
    });
  }

  function drawMenu() {
    title('🎵 自由模式：和聲練習', '上傳一首伴奏，你來當「和聲歌手」');
    card([
      '【什麼是和聲？】主旋律之外，同時唱出和弦裡的其他音，讓歌聲更豐富。',
      '　　　　　　　　合唱團的不同聲部、樂團主唱旁邊的「和音」，都是在唱和聲。',
      '【怎麼玩？】系統會抓出每一小節的和弦，幫你排一條和聲線：每個和弦唱一個長音。',
      '　　　　　　音符條上會寫要唱哪個音，以及它是和弦的「根音／三度／五度」。',
      '【普通】唱三度或五度（會挑離上一個音最近的，好唱）　【簡單】唱根音（像貝斯的低聲部）'
    ], 90, 170, 1100, 18, 34);
    btns.file = drawButton('📂 選擇伴奏檔', VW / 2 - 300, 390, 280, 66, true);
    btns.demo = drawButton('▶ 用範例伴奏', VW / 2 + 20, 390, 280, 66);
    btns.easy = drawButton(easy ? '難度：簡單（唱根音）' : '難度：普通（唱三度／五度）', VW / 2 - 210, 475, 420, 52);
    fill(110, 120, 160);
    textSize(16);
    textAlign(CENTER, TOP);
    text('🎧 請戴耳機：不然麥克風會聽到伴奏　　✓ 節奏清楚的伴奏最準　　🔒 檔案只在你的瀏覽器裡分析，不會上傳', VW / 2, 548);
    if (errorMsg) { fill(150, 110, 200); textSize(18); text(errorMsg, VW / 2, 590); }
    btns.back = drawButton('← 回到浮島', 30, 650, 180, 50);
  }

  function drawAnalyzing() {
    title('🔍 分析中…', songName, 110);
    const w = 600, x = VW / 2 - w / 2, y = 300;
    noStroke();
    fill(255, 255, 255, 200);
    rect(x, y, w, 26, 13);
    fill(124, 140, 240);
    rect(x, y, w * progress, 26, 13);
    fill(110, 120, 160);
    textSize(18);
    textAlign(CENTER, CENTER);
    text(progress < 0.75 ? '正在聽每一小段的頻譜…' : progress < 0.9 ? '正在找拍子…' : '正在辨認和弦和調性…', VW / 2, y + 70);
    drawSpirit(VW / 2, 470);
  }

  function drawReady() {
    title('分析完成！', songName, 60);
    fill(80, 90, 140);
    textSize(22);
    textAlign(CENTER, CENTER);
    text(`速度 ${Math.round(info.bpm)} BPM　　調性 ${info.key}　　首調 Do = ${Analyzer.LETTERS[info.doPc]}　　${info.bars.length} 小節`, VW / 2, 150);
    // 和聲線預覽：前 10 個和弦 → 要唱的音
    textSize(15);
    const list = notes.slice(0, 10);
    list.forEach((n, i) => {
      const x = VW / 2 - (list.length - 1) * 58 + i * 116, y = 215;
      const c = NOTE_COLORS[n.rel];
      noStroke();
      fill(255, 255, 255, 200);
      rect(x - 52, y - 30, 104, 84, 12);
      fill(110, 120, 160);
      text(n.chord, x, y - 12);
      fill(c[0], c[1], c[2]);
      rect(x - 42, y + 4, 84, 28, 14);
      fill(255);
      text(`${MOVABLE[n.rel]}`, x, y + 18);
      fill(130, 140, 170);
      textSize(12);
      text(n.role, x, y + 44);
      textSize(15);
    });
    card([
      `【你的和聲線】共 ${notes.length} 個長音，上面是前 ${list.length} 個：上排是和弦，下排是你要唱的音。`,
      '【唱法】用「嗚～」或「啊～」唱長音就好，不用唱歌詞。讓雲朵對準音符條，高低八度都可以。',
      cue ? '【起音提示】每個音開始時會輕輕「叮」一聲，告訴你要唱的音高。' : '【起音提示】已關閉：要自己從伴奏裡聽出和弦音（比較難）。',
      `【哈！】每四個和弦後的換氣處會滾來石頭（共 ${rocks.length} 顆），喊「哈！」震碎它。`
    ], 140, 330, 1000, 17, 32);
    btns.start = drawButton('▶ 開始！', VW / 2 - 140, 500, 280, 66, true);
    btns.easy2 = drawButton(easy ? '難度：簡單' : '難度：普通', VW / 2 - 330, 590, 200, 48);
    btns.cue = drawButton(cue ? '🔔 起音提示：開' : '🔕 起音提示：關', VW / 2 - 110, 590, 220, 48, cue);
    btns.again = drawButton('換一首', VW / 2 + 130, 590, 200, 48);
  }

  function drawPlay() {
    const tm = now();
    // 左邊的唱名軌道（首調）
    noStroke();
    for (let rel = 0; rel < 12; rel++) {
      if ([1, 3, 6, 8, 10].includes(rel)) continue;
      const c = NOTE_COLORS[rel], y = rowY(rel);
      fill(255, 255, 255, 60);
      rect(0, y - 2, VW, 4);
      fill(c[0], c[1], c[2]);
      circle(40, y, 34);
      fill(255);
      textAlign(CENTER, CENTER);
      textSize(12);
      text(MOVABLE[rel], 40, y);
    }
    stroke(255, 255, 255, 180);
    strokeWeight(3);
    line(PLAYER_X, ROW_TOP - 40, PLAYER_X, ROW_BOTTOM + 90);
    noStroke();
    // 音符條：寫著唱名和它在和弦裡的角色
    for (const n of notes) {
      const x1 = PLAYER_X + (n.start - tm) * SPEED, x2 = PLAYER_X + (n.end - tm) * SPEED;
      if (x2 < 0 || x1 > VW + 50) continue;
      const c = NOTE_COLORS[n.rel], y = rowY(n.rel);
      const good = n.hit > 0.4 * (n.end - n.start);
      fill(c[0], c[1], c[2], good ? 255 : 200);
      rect(x1, y - 16, Math.max(10, x2 - x1), 32, 16);
      if (good) { fill(255, 255, 255, 160); rect(x1 + 6, y - 10, Math.max(4, x2 - x1 - 12), 6, 3); }
      fill(255);
      textAlign(LEFT, CENTER);
      textSize(14);
      if (x2 - x1 > 90) text(`${MOVABLE[n.rel]}（${n.role}）`, x1 + 12, y);
      fill(110, 120, 160, 210);
      textSize(15);
      text(n.chord, x1, ROW_TOP - 40);
    }
    // 石頭
    for (const r of rocks) {
      const x = PLAYER_X + (r.time - tm) * SPEED;
      if (x < -80 || x > VW + 80 || r.state === 'smashed') continue;
      push();
      translate(x, ROW_BOTTOM + 70);
      rotate(-(r.time - tm) * 4);
      fill(r.state === 'missed' ? color(190, 170, 170) : color(176, 128, 112));
      ellipse(0, 0, 70, 62);
      fill(196, 150, 132);
      ellipse(-10, -10, 30, 20);
      pop();
      if (r.state === 'coming') { fill(255, 150, 90); textAlign(CENTER, CENTER); textSize(22); text('哈！', x, ROW_BOTTOM + 25); }
    }
    // 艾莉亞坐在雲上
    fill(255, 255, 255, 230);
    ellipse(PLAYER_X, orbY + 8, 120, 34);
    ellipse(PLAYER_X - 30, orbY + 2, 50, 30);
    ellipse(PLAYER_X + 30, orbY + 2, 56, 32);
    drawSpriteSet(Game.heroSet, 'stand', PLAYER_X, orbY, 1, 0, 110);
    Game.drawParticles(deltaTime / 1000);
    for (const p of popups) {
      p.life -= deltaTime / 1000 * 1.2;
      p.y -= deltaTime / 1000 * 40;
      fill(p.col[0], p.col[1], p.col[2], 255 * Math.max(0, p.life));
      textAlign(CENTER, CENTER);
      textStyle(BOLD);
      textSize(p.big ? 40 : 26);
      text(p.text, PLAYER_X + 80, p.y);
      textStyle(NORMAL);
    }
    popups = popups.filter(p => p.life > 0);
    // 上方：現在的和弦 → 你要唱的音
    const cur = notes.find(n => tm >= n.start - 0.3 && tm <= n.end) || notes.find(n => n.start > tm);
    fill(255, 255, 255, 225);
    rect(VW / 2 - 300, 16, 600, 54, 27);
    textAlign(CENTER, CENTER);
    textSize(22);
    if (cur) {
      const c = NOTE_COLORS[cur.rel];
      fill(80, 90, 140);
      text(`和弦 ${cur.chord}　→　你唱`, VW / 2 - 70, 43);
      fill(c[0], c[1], c[2]);
      textStyle(BOLD);
      text(`${MOVABLE[cur.rel]}（${cur.role}）`, VW / 2 + 140, 43);
      textStyle(NORMAL);
    }
    if (stats.combo >= 2) {
      fill(255, 120, 180);
      textAlign(RIGHT, CENTER);
      textStyle(BOLD);
      textSize(30 + Math.min(20, stats.combo));
      text(`${stats.combo} COMBO`, VW - 40, 110);
      textStyle(NORMAL);
    }
    if (tm < 0) { fill(80, 90, 140); textAlign(CENTER, CENTER); textSize(90); text(Math.ceil(-tm), VW / 2, VH / 2); }
    fill(124, 140, 240);
    rect(0, VH - 8, VW * constrain(tm / info.duration, 0, 1), 8);
    btns.stop = drawButton('■ 結束', 30, 650, 120, 46);
  }

  function drawResult() {
    const acc = stats.judged > 0 ? (stats.perfect + stats.good * 0.6) / stats.judged : 0;
    const rockRate = stats.rocks ? stats.rockHit / stats.rocks : 1;
    const stars = acc * 0.85 + rockRate * 0.15 >= 0.7 ? 3 : acc >= 0.45 ? 2 : 1;
    title('🎉 和聲練習完成！', songName, 70);
    textAlign(CENTER, CENTER);
    textSize(56);
    fill(255, 196, 60);
    text('★'.repeat(stars), VW / 2 - (3 - stars) * 28, 200);
    fill(210, 210, 225);
    text('★'.repeat(3 - stars), VW / 2 + stars * 28, 200);
    fill(80, 90, 140);
    textSize(24);
    text(`命中率 ${Math.round(acc * 100)}%　　Perfect ${stats.perfect}　Good ${stats.good}　/ ${stats.judged} 個長音　　最高連擊 ${stats.maxCombo}　　「哈！」${stats.rockHit} / ${stats.rocks}`, VW / 2, 280);
    const tip = acc < 0.4
      ? '和聲很難，因為伴奏一直在拉你的耳朵！先用「簡單」唱根音，或打開起音提示。'
      : acc < 0.7
        ? '很棒！換和弦的時候，先在心裡聽一下「叮」的音再開口，會更準。'
        : '太厲害了！你能在伴奏裡穩住自己的聲部，這就是合唱團的功夫 ✨';
    card([`【建議】${tip}`, `【這首歌學到的】${info.key}、首調 Do = ${Analyzer.LETTERS[info.doPc]}；常出現的和弦：${topChords().join('、')}`], 140, 330, 1000, 18, 36);
    drawSpriteSet(Game.heroSet, 'stand', VW / 2, 590, 1, 0, 110);
    btns.again2 = drawButton('↻ 再唱一次', VW / 2 - 330, 625, 200, 54, true);
    btns.change = drawButton('換一首', VW / 2 - 100, 625, 200, 54);
    btns.back = drawButton('回到浮島', VW / 2 + 130, 625, 200, 54);
  }
  // 出現最多次的和弦（結算時告訴你這首歌的和弦進行）
  function topChords() {
    const cnt = {};
    info.bars.forEach(b => { if (b.root !== null) cnt[b.name] = (cnt[b.name] || 0) + 1; });
    return Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 4).map(e => e[0]);
  }

  /* ---------- 點擊 ---------- */

  function pressed(x, y) {
    if (inRect(x, y, btns.file)) { errorMsg = ''; initFileInput(); fileInput.click(); }
    if (inRect(x, y, btns.demo)) { errorMsg = ''; useDemo(); }
    if (inRect(x, y, btns.easy)) easy = !easy;
    if (inRect(x, y, btns.easy2)) { easy = !easy; harmonize(); }
    if (inRect(x, y, btns.cue)) cue = !cue;
    if (inRect(x, y, btns.start) || inRect(x, y, btns.again2)) { harmonize(); startPlay(); }
    if (inRect(x, y, btns.again) || inRect(x, y, btns.change)) { stopMusic(); state = 'menu'; }
    if (inRect(x, y, btns.stop)) finish();
    if (inRect(x, y, btns.back)) { stopMusic(); Game.go('select'); }
  }

  return {
    virtual: true,
    usesVoice: true,
    enter() {
      t = 0;
      initFileInput();
      // 在節奏模式上傳過的歌，這裡直接拿來用
      if (Game.song && Game.song.buffer !== buffer && Game.song.info.bars.some(b => b.root !== null)) {
        buffer = Game.song.buffer; songName = Game.song.name; info = Game.song.info;
      }
      state = buffer ? 'ready' : 'menu';
      if (state === 'ready') harmonize();
      errorMsg = '';
      Game.hud(false);
      Game.spiritButton(false);
    },
    exit() { stopMusic(); },
    // 給測試用：看目前的狀態
    debug: () => ({ state, info, notes, rocks, stats, tm: state === 'play' ? now() : null }),
    update,
    draw,
    pressed
  };
})());
