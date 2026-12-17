/* =========================================================
   ariavoice.js　🗣 鍵盤模式時，艾莉亞會出聲
   ---------------------------------------------------------
   用麥克風時是「你」在唱；用鍵盤時就由艾莉亞替你唱：
     空白鍵（按住）→ 「啊～」，音高跟著 ↑↓ 走，唱久了會有一點顫音
     快速點空白鍵 → 開頭帶一點氣，聽起來像「哈！」
     Shift → 大聲、比較亮
     H → 「嘶～」的氣音
   做法：鋸齒波（像聲帶）→ 三個帶通濾波器（「啊」的共振峰）→ 喇叭
   麥克風模式不會出聲（不然麥克風會聽到艾莉亞自己的聲音）。
   ========================================================= */

const AriaVoice = (() => {
  let n = null, wasVoicing = false, voicedFor = 0;

  // 女聲「啊」的共振峰：頻率、寬窄、大小
  const FORMANTS = [[850, 6, 1], [1250, 8, 0.55], [2900, 10, 0.25]];

  function build(ctx) {
    const out = ctx.createGain();
    out.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 3200;
    lp.connect(out);
    out.connect(ctx.destination);

    // 聲帶：鋸齒波＋顫音
    const src = ctx.createOscillator();
    src.type = 'sawtooth';
    src.frequency.value = 262;
    const vib = ctx.createOscillator(), vibAmt = ctx.createGain();
    vib.frequency.value = 5.3; vibAmt.gain.value = 0;
    vib.connect(vibAmt); vibAmt.connect(src.detune);
    const pre = ctx.createGain(); pre.gain.value = 0.5;
    src.connect(pre);
    for (const [f, q, g] of FORMANTS) {
      const bp = ctx.createBiquadFilter(), gg = ctx.createGain();
      bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      gg.gain.value = g * 3;
      pre.connect(bp); bp.connect(gg); gg.connect(lp);
    }

    // 氣聲（「哈」的開頭、「嘶～」）
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true;
    const breathF = ctx.createBiquadFilter(); breathF.type = 'bandpass'; breathF.frequency.value = 1600; breathF.Q.value = 0.8;
    const breath = ctx.createGain(); breath.gain.value = 0;
    ns.connect(breathF); breathF.connect(breath); breath.connect(ctx.destination);
    const hissF = ctx.createBiquadFilter(); hissF.type = 'highpass'; hissF.frequency.value = 3500;
    const hiss = ctx.createGain(); hiss.gain.value = 0;
    ns.connect(hissF); hissF.connect(hiss); hiss.connect(ctx.destination);

    src.start(); vib.start(); ns.start();
    return { out, lp, src, vibAmt, breath, hiss };
  }

  // 每一格呼叫
  function update(dt) {
    const ctx = getAudioContext();
    if (ctx.state !== 'running') return;
    const on = Voice.state.mode === 'keyboard' && Music.settings.aria && !Game.busy;
    if (!n) { if (!on) return; n = build(ctx); }
    const t = ctx.currentTime, sim = Voice.sim;
    const voicing = on && sim.voicing;
    const hissing = on && sim.hiss && !sim.voicing;
    // 音高：跟著模擬的音高滑過去（↑↓ 按住時會滑音）
    n.src.frequency.setTargetAtTime(440 * Math.pow(2, (sim.midi - 69) / 12), t, 0.03);
    // 大小聲：一般 mf、Shift 是 f
    const level = voicing ? (sim.loud ? 0.28 : 0.15) : 0;
    n.out.gain.setTargetAtTime(level, t, voicing ? 0.015 : 0.05);
    n.lp.frequency.setTargetAtTime(sim.loud ? 5200 : 3200, t, 0.05);
    // 唱超過 0.35 秒才慢慢加顫音（像真人）
    voicedFor = voicing ? voicedFor + dt : 0;
    n.vibAmt.gain.setTargetAtTime(voicedFor > 0.35 ? 22 : 0, t, 0.25);
    // 剛開口：一小口氣（「哈」的 h）
    if (voicing && !wasVoicing) {
      n.breath.gain.cancelScheduledValues(t);
      n.breath.gain.setValueAtTime(0.18, t);
      n.breath.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    }
    wasVoicing = voicing;
    n.hiss.gain.setTargetAtTime(hissing ? 0.06 : 0, t, 0.03);
  }

  // 測試用：實際量艾莉亞的聲音（音量、音高）
  let an = null;
  function debug() {
    if (!n) return null;
    const ctx = getAudioContext();
    if (!an) { an = ctx.createAnalyser(); an.fftSize = 4096; n.out.connect(an); }
    const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d);
    let e = 0; for (const v of d) e += v * v;
    const f = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(f);
    let best = 0; for (let i = 5; i < f.length / 4; i++) if (f[i] > f[best]) best = i;
    return { rms: Math.sqrt(e / d.length), loudestHz: best * ctx.sampleRate / an.fftSize, pitchHz: n.src.frequency.value };
  }
  return { update, debug };
})();
