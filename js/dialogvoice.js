/* =========================================================
   dialogvoice.js　💬 對話「嗶嗶聲」（從《星火奧德賽》的 dialog_voice.js 移植）
   ---------------------------------------------------------
   像 Undertale：字一個一個跑出來時，每隔幾個字發出一聲短音。
   每個角色一種聲音，符合形象；用 Web Audio 現場合成，不需要音檔。
   可以在 ⚙ 設定裡關掉（Music.settings.blip）。
   ========================================================= */

// 聲音設定：
//   wave：波形（square 方波＝清脆、triangle 三角波＝柔和、sine 正弦波＝純淨）
//   f：基本音高（Hz）；spread：每聲之間的音高起伏（半音數，用字的編碼決定，同一句每次聽起來都一樣）
//   len：一聲多長（秒）；every：每幾個字發一聲；vol：音量；bell：疊一個高八度的泛音；noise：打字機聲
const DIALOG_VOICES = {
  aria:     { wave: 'square',   f: 820,  spread: 3, len: 0.045, every: 2, vol: 0.055 },             // 艾莉亞：清亮、有活力（同星火奧德賽）
  leon:     { wave: 'square',   f: 520,  spread: 2, len: 0.05,  every: 2, vol: 0.055 },             // 萊昂：低沉一點（同星火奧德賽）
  spirit:   { wave: 'sine',     f: 1180, spread: 4, len: 0.09,  every: 2, vol: 0.06, bell: true },   // 音符精靈：鈴聲般閃亮（用星火的聲音）
  mami:     { wave: 'triangle', f: 700,  spread: 2, len: 0.065, every: 2, vol: 0.08 },              // 巴麻美：柔和、優雅
  reimu:    { wave: 'square',   f: 760,  spread: 2, len: 0.04,  every: 3, vol: 0.045 },             // 博麗靈夢：懶懶的，講話比較少聲
  villager: { wave: 'square',   f: 640,  spread: 3, len: 0.04,  every: 2, vol: 0.045 },
  narrator: { noise: true, len: 0.025, every: 2, vol: 0.05 }                                        // 旁白：輕輕的打字機聲
};

// 說話的人（對話裡的名字）→ 聲音
function getDialogVoiceKey(who) {
  if (!who || who === '旁白') return 'narrator';
  if (who.includes('音符精靈')) return 'spirit';
  if (who.includes('艾莉亞')) return 'aria';
  if (who.includes('萊昂')) return 'leon';
  if (who.includes('巴麻美')) return 'mami';
  if (who.includes('靈夢')) return 'reimu';
  return 'villager';
}

const DialogVoice = (() => {
  const S = { id: null, n: 0, count: 0, lastT: 0 };
  const played = {};                            // 測試用：每種聲音播了幾聲

  // 這個字要不要發聲：標點、空白、括號（動作描述）裡的字不發聲
  function isVoiceChar(text, i) {
    const ch = text[i];
    if (!ch || /[\s，。、！？…—「」『』：；,.!?~～*＊\-♪✨↑↓]/.test(ch)) return false;
    let open = 0;
    for (let k = 0; k < i; k++) { if (text[k] === '（' || text[k] === '(') open++; else if (text[k] === '）' || text[k] === ')') open--; }
    return !(open > 0 || '（）()'.includes(ch));
  }

  // 對話框每顯示新的字就呼叫：who 說話的人、lineId 這句的編號、shown 顯示到第幾個字
  function tick(who, lineId, shown, text) {
    if (S.id !== lineId) { S.id = lineId; S.n = 0; S.count = 0; }   // 新的一句
    if (shown <= S.n) return;
    const from = S.n;
    S.n = shown;
    if (shown - from > 6) return;                 // 一次跳出很多字（直接顯示整句）→ 不發聲
    const V = DIALOG_VOICES[getDialogVoiceKey(who)];
    if (!V) return;
    for (let i = from; i < shown; i++) {
      if (!isVoiceChar(text, i)) continue;
      S.count++;
      if ((S.count - 1) % V.every !== 0) continue;
      const now = millis();
      if (now - S.lastT < 40) continue;           // 太密就跳過
      S.lastT = now;
      blip(V, text.charCodeAt(i));
      const k = getDialogVoiceKey(who); played[k] = (played[k] || 0) + 1;
    }
  }

  function blip(V, code) {
    if (!Music.settings.blip) return;
    try {
      const ctx = getAudioContext();
      if (!ctx || ctx.state !== 'running') return;
      const now = ctx.currentTime, len = V.len;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(V.vol, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + len);
      g.connect(ctx.destination);
      if (V.noise) {                              // 打字機：一小段固定的雜訊
        const n = Math.floor(ctx.sampleRate * len), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
        let seed = 12345 + (code % 97);
        for (let i = 0; i < n; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; d[i] = (seed / 0x7fffffff * 2 - 1) * (1 - i / n); }
        const src = ctx.createBufferSource(); src.buffer = buf;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 1.2;
        src.connect(bp); bp.connect(g); src.start(now); src.stop(now + len + 0.01);
        return;
      }
      // 音高：基本音高 ± 幾個半音（由字的編碼決定）
      const semi = ((code * 7) % (V.spread * 2 + 1)) - V.spread;
      const f = V.f * Math.pow(2, semi / 12);
      const o = ctx.createOscillator(); o.type = V.wave;
      o.frequency.setValueAtTime(f, now);
      o.connect(g); o.start(now); o.stop(now + len + 0.01);
      if (V.bell) {                               // 高八度泛音，音量小一點
        const o2 = ctx.createOscillator(), g2 = ctx.createGain(); o2.type = 'sine';
        o2.frequency.setValueAtTime(f * 2.01, now);
        g2.gain.setValueAtTime(0.0001, now); g2.gain.linearRampToValueAtTime(V.vol * 0.45, now + 0.004); g2.gain.exponentialRampToValueAtTime(0.0001, now + len * 1.4);
        o2.connect(g2); g2.connect(ctx.destination); o2.start(now); o2.stop(now + len * 1.4 + 0.01);
      }
    } catch (e) { }
  }

  // 音符精靈的提示泡泡：不打字，冒出來時「叮叮叮」三聲
  function chirp() {
    const V = DIALOG_VOICES.spirit;
    [0, 90, 180].forEach((ms, i) => setTimeout(() => blip(V, 3 + i * 2), ms));
  }

  return { tick, chirp, played };
})();
