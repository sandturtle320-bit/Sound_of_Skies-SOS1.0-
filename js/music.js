/* =========================================================
   music.js　🎼 背景音樂（全部用程式即時合成，沒有音檔、沒有版權問題）
   ---------------------------------------------------------
   每個場景一首主題曲：和弦進行＋鋪底＋琶音＋旋律（旋律用固定種子產生，每次聽都一樣）
     標題／大廳：F 大調，溫暖的音樂盒
     開嗓草原：G 大調，輕快的田園風
     氣息峽谷：D 大調，長笛＋風聲
     音階神殿：C 大調（Do 就是 C），鐘聲和木琴
     迴聲高塔：A 小調，帶回音的鐘聲
     結局：F 大調，明亮
   規則：
     ‧ 節奏模式、和聲練習有自己的歌 → 不放背景音樂
     ‧ 麥克風模式時，需要發聲的關卡預設不放（麥克風會聽到音樂，音高會判斷錯）
       戴耳機的話，可以在 ⚙ 設定裡打開
     ‧ 艾莉亞在唱的時候，音樂自動變小聲
   ========================================================= */

const Music = (() => {

  const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10];
  // prog：每小節的和弦（音階第幾級，0 = I），8 小節一輪
  const THEMES = {
    title: { bpm: 76, root: 53, scale: MAJOR, prog: [0, 4, 5, 3, 0, 4, 3, 4], lead: 'musicbox', arp: 'musicbox', arpPat: [0, 1, 2, 1], echo: 0.25, gain: 1 },
    level0: { bpm: 92, root: 55, scale: MAJOR, prog: [0, 3, 0, 4, 5, 3, 4, 0], lead: 'flute', arp: 'pluck', arpPat: [0, 2, 1, 2], shaker: true, echo: 0.15, gain: 0.8 },
    level1: { bpm: 84, root: 50, scale: MAJOR, prog: [0, 3, 5, 4, 0, 3, 1, 4], lead: 'flute', arp: 'musicbox', arpPat: [0, 1, 2, 3], wind: true, echo: 0.3, gain: 0.8 },
    level2: { bpm: 88, root: 48, scale: MAJOR, prog: [0, 5, 3, 4, 0, 5, 1, 4], lead: 'bell', arp: 'marimba', arpPat: [0, 1, 2, 1], echo: 0.25, gain: 1 },
    level3: { bpm: 72, root: 45, scale: MINOR, prog: [0, 5, 2, 6, 0, 5, 3, 4], lead: 'bell', arp: 'musicbox', arpPat: [0, 2, 1, 2], echo: 0.5, gain: 1 },
    ending: { bpm: 96, root: 53, scale: MAJOR, prog: [3, 4, 2, 5, 3, 4, 0, 0], lead: 'bell', arp: 'pluck', arpPat: [0, 1, 2, 3], shaker: true, echo: 0.25, gain: 1 },
    fail: { bpm: 60, root: 48, scale: MAJOR, prog: [3, 0, 3, 4, 3, 0, 1, 4], lead: 'musicbox', arp: null, echo: 0.35, gain: 1 }
  };
  // 場景 → 主題曲（null = 不放）
  const SCENE_THEME = { title: 'title', select: 'title', practice: 'title', level0: 'level0', level1: 'level1', level2: 'level2', level3: 'level3', ending: 'ending', fail: 'fail', freemode: null, rhythm: null };

  /* ---------- 設定（存在瀏覽器裡） ---------- */
  const settings = { bgm: true, vol: 0.6, withMic: false, aria: true, blip: true };
  try { Object.assign(settings, JSON.parse(localStorage.getItem('soundSettings') || '{}')); } catch (e) { }
  function save() { try { localStorage.setItem('soundSettings', JSON.stringify(settings)); } catch (e) { } }

  /* ---------- 小工具 ---------- */
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  function rng(seed) {                         // 固定種子的亂數：同一首歌每次都長一樣
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const hash = s => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
  // 音階第 d 級（可以超過 7、可以是負的）→ 相對主音的半音數
  const degSemi = (scale, d) => scale[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
  const chordDegs = c => [c, c + 2, c + 4];

  let noiseBuf = null;
  function noise(ctx) {
    if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  /* ---------- 樂器（每個音建立一組節點，播完自動消失） ---------- */
  function env(ctx, t, a, peak, decay, dest, hold = 0) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    if (hold) g.gain.setValueAtTime(peak, t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + decay);
    g.connect(dest);
    return g;
  }
  function osc(ctx, type, f, t, end, dest, detune = 0) {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = f; o.detune.value = detune;
    o.connect(dest); o.start(t); o.stop(end);
    return o;
  }
  const INST = {
    musicbox(ctx, d, t, m, dur, v) {
      const g = env(ctx, t, 0.004, 0.22 * v, 1.1, d);
      osc(ctx, 'sine', hz(m), t, t + 1.3, g);
      const g2 = env(ctx, t, 0.002, 0.05 * v, 0.35, d);
      osc(ctx, 'sine', hz(m) * 3, t, t + 0.5, g2);
    },
    bell(ctx, d, t, m, dur, v) {             // 簡單的 FM 鐘聲
      const g = env(ctx, t, 0.005, 0.2 * v, 1.6, d);
      const c = osc(ctx, 'sine', hz(m), t, t + 1.8, g);
      const mod = ctx.createOscillator(), mg = ctx.createGain();
      mod.frequency.value = hz(m) * 3.5;
      mg.gain.setValueAtTime(hz(m) * 1.2, t);
      mg.gain.exponentialRampToValueAtTime(1, t + 1.2);
      mod.connect(mg); mg.connect(c.frequency); mod.start(t); mod.stop(t + 1.8);
    },
    flute(ctx, d, t, m, dur, v) {
      const len = Math.max(0.2, dur * 0.95);
      const g = env(ctx, t, 0.07, 0.16 * v, 0.25, d, len);
      const o = osc(ctx, 'sine', hz(m), t, t + len + 0.4, g);
      osc(ctx, 'triangle', hz(m) * 2, t, t + len + 0.4, env(ctx, t, 0.07, 0.02 * v, 0.2, d, len));
      const lfo = ctx.createOscillator(), lg = ctx.createGain();      // 顫音
      lfo.frequency.value = 5; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(7, t + 0.35);
      lfo.connect(lg); lg.connect(o.detune); lfo.start(t); lfo.stop(t + len + 0.4);
    },
    marimba(ctx, d, t, m, dur, v) {
      osc(ctx, 'sine', hz(m), t, t + 0.6, env(ctx, t, 0.003, 0.22 * v, 0.45, d));
      osc(ctx, 'sine', hz(m) * 4, t, t + 0.2, env(ctx, t, 0.002, 0.04 * v, 0.08, d));
    },
    pluck(ctx, d, t, m, dur, v) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(hz(m) * 6, t);
      f.frequency.exponentialRampToValueAtTime(hz(m) * 1.2, t + 0.3);
      f.connect(env(ctx, t, 0.004, 0.2 * v, 0.5, d));
      osc(ctx, 'triangle', hz(m), t, t + 0.6, f);
    },
    pad(ctx, d, t, m, dur, v) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 1100;
      f.connect(env(ctx, t, 0.6, 0.07 * v, 1.0, d, Math.max(0, dur - 0.6)));
      osc(ctx, 'triangle', hz(m), t, t + dur + 1.1, f, -7);
      osc(ctx, 'triangle', hz(m), t, t + dur + 1.1, f, 7);
    },
    bass(ctx, d, t, m, dur, v) {
      const g = env(ctx, t, 0.01, 0.3 * v, Math.max(0.3, dur), d);
      osc(ctx, 'sine', hz(m), t, t + dur + 0.4, g);
      osc(ctx, 'triangle', hz(m), t, t + dur + 0.4, env(ctx, t, 0.01, 0.05 * v, Math.max(0.2, dur * 0.6), d));
    },
    shaker(ctx, d, t, m, dur, v) {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
      s.buffer = noise(ctx);
      f.type = 'highpass'; f.frequency.value = 6500;
      s.connect(f); f.connect(env(ctx, t, 0.005, 0.05 * v, 0.05, d));
      s.start(t, Math.random()); s.stop(t + 0.1);
    },
    wind(ctx, d, t, m, dur, v) {             // 一陣風：濾波的噪音，慢慢變大再變小
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noise(ctx); s.loop = true;
      f.type = 'bandpass'; f.Q.value = 1.5;
      f.frequency.setValueAtTime(400, t); f.frequency.linearRampToValueAtTime(900, t + dur / 2); f.frequency.linearRampToValueAtTime(450, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06 * v, t + dur / 2); g.gain.linearRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(d);
      s.start(t); s.stop(t + dur + 0.1);
    }
  };

  /* ---------- 編曲：把一首主題變成「第幾個八分音符要播什麼」 ---------- */
  function compose(name) {
    const T = THEMES[name], R = rng(hash(name));
    // 旋律：兩小節一句（16 個八分音符），A A' B A 的結構
    const rhythms = [
      [1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      [1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0],
      [1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0],
      [1, 0, 1, 1, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0]
    ];
    const phrase = () => {
      const r = rhythms[Math.floor(R() * rhythms.length)];
      let d = 7 + Math.floor(R() * 5);
      return r.map(on => {
        if (!on) return null;
        const step = [-2, -1, -1, 1, 1, 2, 0, 3][Math.floor(R() * 8)];
        d = Math.max(5, Math.min(14, d + step));
        return d;
      });
    };
    const A = phrase(), B = phrase();
    const melody = [...A, ...A, ...B, ...A];      // 8 小節 × 8 個八分音符
    // 每一句的最後一個音落在主音上，聽起來才會「結束」
    for (const i of [63]) melody[i] = null;
    melody[60] = 7;
    return { T, melody };
  }

  // 排程第 step 個八分音符（step 從 0 開始，一輪 64 個）
  function scheduleStep(ctx, dest, song, step, t) {
    const { T, melody } = song;
    const e = 60 / T.bpm / 2;                    // 八分音符的長度
    const s = step % 64, bar = Math.floor(s / 8), pos = s % 8;
    const chord = T.prog[bar], cd = chordDegs(chord);
    const note = deg => T.root + 12 + degSemi(T.scale, deg);
    // 鋪底：每小節一個和弦
    if (pos === 0) for (const deg of cd) INST.pad(ctx, dest.pad, t, T.root + degSemi(T.scale, deg), e * 8, 1);
    // 低音：第 1、3 拍
    if (pos === 0 || pos === 4) INST.bass(ctx, dest.dry, t, T.root - 12 + degSemi(T.scale, chord) - (degSemi(T.scale, chord) > 7 ? 12 : 0), e * 3.5, pos === 0 ? 1 : 0.7);
    // 琶音：每個八分音符一個和弦音（比較輕）
    if (T.arp && T.arpPat) {
      const k = T.arpPat[pos % T.arpPat.length];
      const deg = k < 3 ? cd[k] : cd[0] + 7;
      INST[T.arp](ctx, dest.dry, t, T.root + 12 + degSemi(T.scale, deg), e, pos % 2 ? 0.35 : 0.5);
    }
    // 旋律：強拍（第 1、3 拍）對齊到最近的和弦音，才不會不和諧
    let d = melody[s];
    if (d !== null && d !== undefined) {
      if (pos === 0 || pos === 4) {
        const opts = [];
        for (const c of cd) for (let o = -7; o <= 14; o += 7) opts.push(c + o);
        d = opts.reduce((a, b) => Math.abs(b - d) < Math.abs(a - d) ? b : a);
      }
      let len = 1;
      while (s + len < 64 && (melody[s + len] === null) && len < 4) len++;
      INST[T.lead](ctx, dest.lead, t, note(d), e * len, 0.9);
    }
    if (T.shaker && pos % 2 === 1) INST.shaker(ctx, dest.dry, t, 0, e, pos === 3 || pos === 7 ? 1 : 0.6);
    if (T.wind && s % 16 === 0) INST.wind(ctx, dest.dry, t, 0, e * 16, 1);
  }

  // 一組輸出：乾聲＋回音（迴聲高塔回音比較多）
  function makeBus(ctx, out, T) {
    const bus = ctx.createGain();
    bus.connect(out);
    const delay = ctx.createDelay(1), fb = ctx.createGain(), lp = ctx.createBiquadFilter(), wet = ctx.createGain();
    delay.delayTime.value = 60 / T.bpm * 0.75;
    fb.gain.value = T.echo;
    lp.type = 'lowpass'; lp.frequency.value = 2500;
    wet.gain.value = 0.35;
    delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(wet); wet.connect(bus);
    const pad = ctx.createGain(); pad.gain.value = 1; pad.connect(bus);
    const lead = ctx.createGain(); lead.gain.value = 1; lead.connect(bus); lead.connect(delay);
    const dry = ctx.createGain(); dry.gain.value = 1; dry.connect(bus); dry.connect(delay);
    return { bus, pad, lead, dry };
  }

  /* ---------- 即時播放：一邊播一邊往前排程 ---------- */
  let master = null, current = null, wantName = undefined, duck = 1;

  function start(name) {
    const ctx = getAudioContext();
    if (!master) { master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination); }
    const song = compose(name);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(song.T.gain, ctx.currentTime + 1.5);    // 淡入
    g.connect(master);
    const dest = makeBus(ctx, g, song.T);
    const p = { name, song, g, dest, step: 0, next: ctx.currentTime + 0.1 };
    p.timer = setInterval(() => pump(p), 40);
    return p;
  }
  function pump(p) {
    const ctx = getAudioContext();
    if (ctx.state !== 'running') { p.next = ctx.currentTime + 0.1; return; }
    if (p.next < ctx.currentTime - 0.5) p.next = ctx.currentTime + 0.05;      // 分頁在背景時跳過，不要一次補一堆
    const e = 60 / p.song.T.bpm / 2;
    while (p.next < ctx.currentTime + 0.3) {
      scheduleStep(ctx, p.dest, p.song, p.step, p.next);
      p.step++; p.next += e;
    }
  }
  function stopPlayer(p) {
    if (!p) return;
    const ctx = getAudioContext();
    clearInterval(p.timer);
    p.g.gain.cancelScheduledValues(ctx.currentTime);
    p.g.gain.setValueAtTime(Math.max(0.0001, p.g.gain.value), ctx.currentTime);
    p.g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);      // 淡出
    setTimeout(() => p.g.disconnect(), 1200);
  }

  // 現在該放哪一首（null = 不放）
  function desired() {
    if (!settings.bgm || !Game.sceneName) return null;
    const name = SCENE_THEME[Game.sceneName];
    if (!name) return null;
    if (Voice.state.mode === 'mic' && Game.scene && Game.scene.usesVoice && !settings.withMic) return null;
    if (Voice.state.mode === 'mic' && Game.sceneName === 'practice' && !settings.withMic) return null;
    return name;
  }

  // 每一格呼叫：換場景、改設定時自動切換，艾莉亞唱歌時變小聲
  function update() {
    if (!started) return;
    const ctx = getAudioContext();
    if (ctx.state !== 'running') return;
    const name = desired();
    if (name !== wantName) {
      wantName = name;
      if (!current || current.name !== name) {
        stopPlayer(current);
        current = name ? start(name) : null;
      }
    }
    if (master) {
      const singing = Voice.state.mode === 'keyboard' && Voice.state.active && settings.aria;
      duck += ((singing ? 0.5 : 1) - duck) * 0.1;
      master.gain.setTargetAtTime(0.4 * settings.vol * duck, ctx.currentTime, 0.05);
    }
  }
  let started = false;
  function begin() { started = true; }        // 按下「開始」之後才放（瀏覽器規定要先有點擊）

  // 測試用：離線把某一首合成成音訊，量音量
  async function render(name, seconds = 12) {
    const sr = 22050, ctx = new OfflineAudioContext(1, sr * seconds, sr);
    const song = compose(name), dest = makeBus(ctx, ctx.destination, song.T);
    const e = 60 / song.T.bpm / 2;
    for (let i = 0, t = 0.05; t < seconds - 1; i++, t += e) scheduleStep(ctx, dest, song, i, t);
    const buf = await ctx.startRendering();
    return buf.getChannelData(0);
  }

  return { update, begin, settings, save, render, THEMES, debug: () => ({ want: wantName, playing: current && current.name, duck }) };
})();
