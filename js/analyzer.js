/* =========================================================
   analyzer.js　自由模式的伴奏分析（全部在瀏覽器裡做，檔案不會上傳）
   ---------------------------------------------------------
   Analyzer.analyze(AudioBuffer, 進度回呼) 會回傳：
     bpm      速度（每分鐘幾拍）
     beats    每一拍的時間（秒）
     bars     每一小節：{ start, end, root（0～11）, minor（是不是小調和弦）, name }
     key      調性，例如「C 大調」
   做法：
     1. 把聲音切成很多小段，用 FFT 算每一段的頻譜
     2. 頻譜突然變大的地方 = 音符或鼓的「起音」→ 用自相關找出最規律的間隔 = 拍子
     3. 把頻譜摺成 12 個半音（chroma），和大三、小三和弦的樣板比對 → 每小節的和弦
     4. 整首的 chroma 和大調、小調的音階分布比對 → 調性
   限制：拍子穩定的伴奏最準；沒有鼓、速度自由的曲子，拍點可能抓不準。
   ========================================================= */

const Analyzer = (() => {
  const N = 2048, HOP = 512;
  const LETTERS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

  /* ---------- FFT（快速傅立葉轉換，基數 2；可以指定大小） ---------- */
  const tables = {};
  function fftTables(n) {
    if (tables[n]) return tables[n];
    const rev = new Uint32Array(n);
    for (let i = 0, j = 0; i < n; i++) {
      rev[i] = j;
      let bit = n >> 1;
      while (j & bit) { j ^= bit; bit >>= 1; }
      j |= bit;
    }
    const cosT = new Float32Array(n / 2), sinT = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / n); sinT[i] = -Math.sin(2 * Math.PI * i / n); }
    const hann = new Float32Array(n);
    for (let i = 0; i < n; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1));
    return (tables[n] = { rev, cosT, sinT, hann });
  }
  const hann = fftTables(N).hann;

  function fft(re, im) {
    const n = re.length, { rev, cosT, sinT } = fftTables(n);
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0; j < half; j++) {
          const k = j * step;
          const tr = re[i + j + half] * cosT[k] - im[i + j + half] * sinT[k];
          const ti = re[i + j + half] * sinT[k] + im[i + j + half] * cosT[k];
          re[i + j + half] = re[i + j] - tr; im[i + j + half] = im[i + j] - ti;
          re[i + j] += tr; im[i + j] += ti;
        }
      }
    }
  }

  /* ---------- 主程式 ---------- */
  async function analyze(buffer, onProgress) {
    // 1. 轉成單聲道；取樣率太高就減半（加快速度，音樂資訊夠用）
    const maxSec = 240;                                   // 最多分析 4 分鐘
    let sr = buffer.sampleRate;
    const len = Math.min(buffer.length, Math.floor(sr * maxSec));
    let mono = new Float32Array(len);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < len; i++) mono[i] += d[i] / buffer.numberOfChannels;
    }
    if (sr > 30000) {
      const half = new Float32Array(Math.floor(len / 2));
      for (let i = 0; i < half.length; i++) half[i] = (mono[2 * i] + mono[2 * i + 1]) / 2;
      mono = half;
      sr /= 2;
    }

    // 2. 和弦用另一個比較長的分析窗（4096 點，頻率解析度是兩倍），
    //    只看 220～2200Hz：太低的音每個半音只差幾 Hz，很容易算錯成隔壁的音
    const NC = 4096;
    const reC = new Float32Array(NC), imC = new Float32Array(NC);
    const hannC = fftTables(NC).hann;

    // 2-1. 調音偏差：很多錄音不是剛好 A=440Hz，會讓音落在兩個半音中間。
    //      抽樣一些片段，找頻譜的尖峰，看它們平均偏離標準音高多少（-0.5～+0.5 個半音）
    let sx = 0, sy = 0;
    const stepC = Math.max(1, Math.floor((mono.length - NC) / NC / 120));   // 大約抽 120 段
    for (let off = 0; off + NC < mono.length; off += NC * stepC) {
      for (let i = 0; i < NC; i++) { reC[i] = mono[off + i] * hannC[i]; imC[i] = 0; }
      fft(reC, imC);
      const mags = new Float32Array(NC / 2);
      let mx = 0;
      for (let k = 1; k < NC / 2; k++) { mags[k] = Math.hypot(reC[k], imC[k]); mx = Math.max(mx, mags[k]); }
      for (let k = 2; k < NC / 2 - 1; k++) {
        const f = k * sr / NC;
        if (f < 125 || f > 2000 || mags[k] < mx * 0.1) continue;
        if (mags[k] <= mags[k - 1] || mags[k] < mags[k + 1]) continue;
        const a2 = mags[k - 1], b2 = mags[k], c2 = mags[k + 1];
        const d = 0.5 * (a2 - c2) / (a2 - 2 * b2 + c2 || 1);            // 尖峰的精確位置
        const st = 12 * Math.log2(((k + d) * sr / NC) / 440);
        const frac = st - Math.round(st);
        sx += b2 * Math.cos(2 * Math.PI * frac);
        sy += b2 * Math.sin(2 * Math.PI * frac);
      }
    }
    const tuning = Math.atan2(sy, sx) / (2 * Math.PI);                    // 單位：半音

    // 2-2. 每個頻率格對應到哪個半音（125～2200Hz；扣掉調音偏差）
    const binPc = new Int8Array(NC / 2).fill(-1);
    for (let k = 1; k < NC / 2; k++) {
      const f = k * sr / NC;
      if (f >= 125 && f <= 2200) binPc[k] = ((Math.round(12 * Math.log2(f / 440) - tuning + 69) % 12) + 12) % 12;
    }
    const maxBin = Math.min(N / 2, Math.floor(8000 / (sr / N)));

    const frames = Math.max(0, Math.floor((mono.length - N) / HOP));
    const flux = new Float32Array(frames);
    // 節奏模式用：分成低頻（大鼓、貝斯）、中頻（小鼓、人聲、樂器）、高頻（鈸、沙鈴）三組起音強度
    const fluxLow = new Float32Array(frames), fluxMid = new Float32Array(frames), fluxHigh = new Float32Array(frames);
    const kLow = Math.max(2, Math.round(180 / (sr / N))), kHigh = Math.round(2500 / (sr / N));
    const chroma = new Float32Array(frames * 12);
    const rms = new Float32Array(frames);
    let prevLog = new Float32Array(N / 2);
    const re = new Float32Array(N), im = new Float32Array(N);

    for (let f = 0; f < frames; f++) {
      const off = f * HOP;
      let e = 0;
      for (let i = 0; i < N; i++) { const v = mono[off + i]; re[i] = v * hann[i]; im[i] = 0; e += v * v; }
      rms[f] = Math.sqrt(e / N);
      fft(re, im);
      let fl = 0, fLo = 0, fMi = 0, fHi = 0;
      for (let k = 1; k < maxBin; k++) {
        const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
        const lg = Math.log(1 + 100 * mag);
        const d = lg - prevLog[k];
        if (d > 0) {                          // 只算「變大」的部分（起音）
          fl += d;
          if (k < kLow) fLo += d; else if (k < kHigh) fMi += d; else fHi += d;
        }
        prevLog[k] = lg;
      }
      flux[f] = fl;
      fluxLow[f] = fLo; fluxMid[f] = fMi; fluxHigh[f] = fHi;
      // 和弦用的 chroma：每兩格算一次長窗 FFT（中心對齊短窗）
      if (f % 2 === 0) {
        const offC = off + N / 2 - NC / 2;
        for (let i = 0; i < NC; i++) { const idx = offC + i; reC[i] = (idx >= 0 && idx < mono.length ? mono[idx] : 0) * hannC[i]; imC[i] = 0; }
        fft(reC, imC);
        for (let k = 1; k < NC / 2; k++) {
          if (binPc[k] < 0) continue;
          const mag = Math.sqrt(reC[k] * reC[k] + imC[k] * imC[k]);
          const v = Math.sqrt(mag);                         // 壓縮：不讓少數很大聲的音壓過其他音
          chroma[f * 12 + binPc[k]] += v;
          if (f + 1 < frames) chroma[(f + 1) * 12 + binPc[k]] += v;
        }
      }
      if (f % 300 === 0) {                    // 每做一段讓畫面喘口氣，進度條才會動
        onProgress && onProgress(0.75 * f / frames);
        await new Promise(r => setTimeout(r, 0));
      }
    }
    const fr = sr / HOP;                       // 每秒幾個分析格
    const duration = mono.length / sr;

    // 3. 起音強度：減掉附近的平均值，只留下突出的部分
    const W = 8;
    const peaky = src => {
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let s = 0, n = 0;
        for (let j = Math.max(0, i - W); j <= Math.min(frames - 1, i + W); j++) { s += src[j]; n++; }
        out[i] = Math.max(0, src[i] - s / n);
      }
      return out;
    };
    const env = peaky(flux);
    onProgress && onProgress(0.8);
    await new Promise(r => setTimeout(r, 0));

    // 4. 速度：起音強度的自相關，找 70～180 BPM 裡最規律的間隔（偏好 90～130 BPM）
    const lagMin = Math.floor(fr * 60 / 180), lagMax = Math.ceil(fr * 60 / 70);
    let bestLag = lagMin, bestScore = -1;
    const acf = lag => { let s = 0; for (let i = 0; i + lag < frames; i++) s += env[i] * env[i + lag]; return s; };
    const scores = [];
    for (let lag = lagMin; lag <= lagMax; lag++) {
      const bpm = 60 * fr / lag;
      const prefer = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115) / 0.6, 2));
      const sc = (acf(lag) + 0.5 * acf(lag * 2)) * (0.5 + prefer);
      scores[lag] = sc;
      if (sc > bestScore) { bestScore = sc; bestLag = lag; }
    }
    // 拋物線內插，讓 BPM 更精準
    let period = bestLag;
    const s0 = scores[bestLag - 1], s1 = scores[bestLag], s2 = scores[bestLag + 1];
    if (s0 !== undefined && s2 !== undefined) {
      const a = (s0 + s2 - 2 * s1) / 2, b = (s2 - s0) / 2;
      if (a < 0) period = bestLag - b / (2 * a);
    }
    const bpm = 60 * fr / period;

    // 5. 拍點：找一個起點，讓每一拍都剛好落在起音強的地方
    let bestPhase = 0, bestSum = -1;
    for (let ph = 0; ph < period; ph += 0.5) {
      let s = 0;
      for (let t = ph; t < frames; t += period) s += env[Math.round(t)] || 0;
      if (s > bestSum) { bestSum = s; bestPhase = ph; }
    }
    // 分析窗有長度，起音會被提早偵測到；補回大約一個窗的時間
    const LATENCY = N / sr * 0.9;
    const beatFrames = [];
    for (let t = bestPhase; t < frames; t += period) beatFrames.push(t);
    const beats = beatFrames.map(t => t / fr + LATENCY);

    // 6. 小節的第一拍：和弦通常在第一拍換，所以找「和聲變化最大」的位置，
    //    再加一點「第一拍通常比較重」的分數
    const beatChroma = beatFrames.map((t, i) => {
      const c = new Float32Array(12);
      const a = Math.floor(t + LATENCY * fr), b = Math.floor((beatFrames[i + 1] || t + period) + LATENCY * fr);
      for (let f = a; f < Math.min(frames, b); f++) for (let p = 0; p < 12; p++) c[p] += chroma[f * 12 + p];
      return c;
    });
    const cosSim = (x, y) => {
      let d = 0, nx = 0, ny = 0;
      for (let p = 0; p < 12; p++) { d += x[p] * y[p]; nx += x[p] * x[p]; ny += y[p] * y[p]; }
      return d / Math.sqrt(nx * ny || 1);
    };
    const sumBeats = (from, to) => {
      const c = new Float32Array(12);
      for (let i = Math.max(0, from); i < Math.min(beatChroma.length, to); i++) for (let p = 0; p < 12; p++) c[p] += beatChroma[i][p];
      return c;
    };
    const envMax = Math.max(...beatFrames.map(t => env[Math.round(t)] || 0), 1e-9);
    let down = 0, downBest = -1;
    for (let o = 0; o < 4; o++) {
      let s = 0, n = 0;
      for (let i = o + 4; i + 2 < beats.length; i += 4) {
        s += 1 - cosSim(sumBeats(i - 2, i), sumBeats(i, i + 2));     // 和聲變化
        s += 0.3 * (env[Math.round(beatFrames[i])] || 0) / envMax;     // 重拍
        n++;
      }
      s /= Math.max(1, n);
      if (s > downBest) { downBest = s; down = o; }
    }
    onProgress && onProgress(0.9);

    // 7. 調性：整首的 chroma 和大調、小調的音階分布比對
    const total = new Float32Array(12);
    for (let f = 0; f < frames; f++) for (let p = 0; p < 12; p++) total[p] += chroma[f * 12 + p];
    const keyInfo = bestKey(total);

    // 8. 每小節的和弦：chroma 加總後和 24 個三和弦樣板比對（調內的和弦稍微加分）
    const avgRms = rms.reduce((a, b) => a + b, 0) / Math.max(1, frames);
    const bars = [];
    for (let i = down; i + 4 <= beats.length; i += 4) {
      const start = beats[i], end = i + 4 < beats.length ? beats[i + 4] : beats[i + 3] + 60 / bpm;
      const c = new Float32Array(12);
      let energy = 0, n = 0;
      for (let f = Math.floor((start - LATENCY) * fr); f < Math.min(frames, Math.floor((end - LATENCY) * fr)); f++) {
        for (let p = 0; p < 12; p++) c[p] += chroma[f * 12 + p];
        energy += rms[f]; n++;
      }
      const quiet = n === 0 || energy / n < avgRms * 0.25;   // 太安靜的小節（前奏空白）不出題
      const ch = quiet ? null : bestChord(c, keyInfo);
      bars.push({ start, end, root: ch ? ch.root : null, minor: ch ? ch.minor : false, name: ch ? ch.name : '—' });
    }
    const key = keyInfo.name;
    onProgress && onProgress(1);
    // 首調的 Do：大調就是主音；小調用關係大調的主音（La 小調的唱法）
    const doPc = keyInfo.minor ? (keyInfo.root + 3) % 12 : keyInfo.root;
    // 節奏模式要用的起音資料（每一格的強度；時間 = 格數 / fr + latency）
    const onset = { fr, latency: LATENCY, low: peaky(fluxLow), mid: peaky(fluxMid), high: peaky(fluxHigh), rms, avgRms };
    return { bpm, beats, bars, key, duration, tuning, doPc, keyMinor: keyInfo.minor, down, onset };
  }

  // 和弦樣板：每個和弦音都會帶著泛音（第 2、4 泛音是同一個音，第 3 泛音是高五度），
  // 先算進樣板，才不會把 G 大三和弦（會帶出 F#、A 的泛音）誤認成 B 小三和弦
  const TEMPLATES = [];
  for (let r = 0; r < 12; r++) {
    for (const minor of [false, true]) {
      const t = new Float32Array(12);
      for (const iv of [0, minor ? 3 : 4, 7]) {
        const n = (r + iv) % 12;
        t[n] += 1 + 0.6 + 0.6 ** 3;     // 基音＋第 2、4 泛音
        t[(n + 7) % 12] += 0.6 ** 2;    // 第 3 泛音（高五度）
      }
      t[r] += 0.4;                      // 根音通常最清楚
      TEMPLATES.push({ root: r, minor, t, name: LETTERS[r] + (minor ? 'm' : '') });
    }
  }
  // 調內的和弦：大調 I ii iii IV V vi、小調 i III iv v VI VII（相對大調一樣）
  function diatonic(keyInfo) {
    const tonicMajor = keyInfo.minor ? (keyInfo.root + 3) % 12 : keyInfo.root;
    const set = new Set();
    [[0, false], [2, true], [4, true], [5, false], [7, false], [9, true], [7, true]].forEach(([d, m]) => set.add(((tonicMajor + d) % 12) + (m ? 'm' : '')));
    return set;
  }
  function bestChord(c, keyInfo) {
    const dia = keyInfo ? diatonic(keyInfo) : new Set();
    let nc = 0;
    for (let p = 0; p < 12; p++) nc += c[p] * c[p];
    nc = Math.sqrt(nc) || 1;
    let best = null, bestS = -1;
    for (const T of TEMPLATES) {
      let d = 0, nt = 0;
      for (let p = 0; p < 12; p++) { d += c[p] * T.t[p]; nt += T.t[p] * T.t[p]; }
      let sc = d / (nc * Math.sqrt(nt));
      if (dia.has(T.root + (T.minor ? 'm' : ''))) sc *= 1.08;   // 調內和弦加分
      if (sc > bestS) { bestS = sc; best = T; }
    }
    return { root: best.root, minor: best.minor, name: best.name };
  }

  // 調性：Krumhansl 的大調、小調音階分布
  function bestKey(total) {
    const major = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
    const minor = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
    const corr = (a, b) => {
      const ma = a.reduce((x, y) => x + y, 0) / 12, mb = b.reduce((x, y) => x + y, 0) / 12;
      let num = 0, da = 0, db = 0;
      for (let i = 0; i < 12; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
      return num / Math.sqrt(da * db || 1);
    };
    let best = { name: 'C 大調', root: 0, minor: false }, bestS = -2;
    for (let r = 0; r < 12; r++) {
      const rot = Array.from({ length: 12 }, (_, i) => total[(i + r) % 12]);
      const sM = corr(rot, major), sm = corr(rot, minor);
      if (sM > bestS) { bestS = sM; best = { name: `${LETTERS[r]} 大調`, root: r, minor: false }; }
      if (sm > bestS) { bestS = sm; best = { name: `${LETTERS[r]} 小調`, root: r, minor: true }; }
    }
    return best;
  }

  /* ---------- 內建範例伴奏：100 BPM、C - G - Am - F，鼓＋貝斯＋和弦 ---------- */
  async function makeDemo() {
    const sr = 22050, bpm = 100, beat = 60 / bpm;
    const prog = [[0, false], [7, false], [9, true], [5, false], [0, false], [7, false], [5, false], [0, false]];
    const barsN = 16, lenSec = barsN * 4 * beat + 1;
    const ctx = new OfflineAudioContext(1, Math.ceil(sr * lenSec), sr);
    const out = ctx.createGain();
    out.gain.value = 0.8;
    out.connect(ctx.destination);
    const hz = m => 440 * Math.pow(2, (m - 69) / 12);
    // 白噪音（給小鼓、鈸用）
    const noise = ctx.createBuffer(1, sr, sr);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < sr; i++) nd[i] = Math.random() * 2 - 1;

    for (let bar = 0; bar < barsN; bar++) {
      const [root, minor] = prog[bar % prog.length];
      const t0 = 0.5 + bar * 4 * beat;
      // 和弦：三個三角波，持續整個小節
      for (const iv of [0, minor ? 3 : 4, 7]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.value = hz(60 + root + iv - (root > 6 ? 12 : 0));
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.09, t0 + 0.05);
        g.gain.setValueAtTime(0.09, t0 + 4 * beat - 0.1);
        g.gain.linearRampToValueAtTime(0, t0 + 4 * beat);
        o.connect(g); g.connect(out);
        o.start(t0); o.stop(t0 + 4 * beat);
      }
      for (let b = 0; b < 4; b++) {
        const t = t0 + b * beat;
        // 大鼓（第 1、3 拍）
        if (b % 2 === 0) {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.frequency.setValueAtTime(140, t);
          o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
          g.gain.setValueAtTime(0.9, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
          o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.3);
        }
        // 小鼓（第 2、4 拍）
        if (b % 2 === 1) {
          const s = ctx.createBufferSource(), g = ctx.createGain();
          s.buffer = noise;
          g.gain.setValueAtTime(0.35, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
          s.connect(g); g.connect(out); s.start(t); s.stop(t + 0.2);
        }
        // 大鼓的切分：雙數小節第二拍的後半拍（反拍）多踩一下
        if (b === 1 && bar % 2 === 1) {
          const tk = t + beat / 2, o = ctx.createOscillator(), g = ctx.createGain();
          o.frequency.setValueAtTime(140, tk);
          o.frequency.exponentialRampToValueAtTime(45, tk + 0.15);
          g.gain.setValueAtTime(0.7, tk);
          g.gain.exponentialRampToValueAtTime(0.001, tk + 0.22);
          o.connect(g); g.connect(out); o.start(tk); o.stop(tk + 0.25);
        }
        // 鈸：每半拍一下（後半拍比較輕），最後兩拍加十六分音符
        for (let h = 0; h < (b === 3 && bar % 4 === 3 ? 4 : 2); h++) {
          const th = t + h * beat / (b === 3 && bar % 4 === 3 ? 4 : 2);
          const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
          s.buffer = noise;
          f.type = 'highpass'; f.frequency.value = 7000;
          g.gain.setValueAtTime(h % 2 === 0 ? 0.22 : 0.14, th);
          g.gain.exponentialRampToValueAtTime(0.001, th + 0.05);
          s.connect(f); f.connect(g); g.connect(out); s.start(th); s.stop(th + 0.06);
        }
        // 貝斯：每一拍彈根音
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = hz(36 + root);
        g.gain.setValueAtTime(0.35, t);
        g.gain.exponentialRampToValueAtTime(0.01, t + beat * 0.9);
        o.connect(g); g.connect(out); o.start(t); o.stop(t + beat);
      }
    }
    return ctx.startRendering();
  }

  return { analyze, makeDemo, LETTERS };
})();
