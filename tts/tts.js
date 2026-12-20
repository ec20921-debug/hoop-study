// HOOP STUDY 読み上げ（試作・2026-12-20）
// 使い方: HoopTTS.speak('今日はいい天気ですね。') をボタンを押した中で呼ぶ（iPhone は押した瞬間でないと音が出ないため）。
// ふつうに読み込むだけでは何もしない。読み上げボタンを押したときに、はじめて声の準備（約10MB）を始める。
(function () {
  const here = document.currentScript && document.currentScript.src ? new URL('.', document.currentScript.src) : new URL('tts/', location.href);
  let worker = null; let ctx = null; let seq = 0; let src = null; let voices = null; let ready = false; let progressFn = null;
  const pend = new Map();

  function supported() {
    return typeof WebAssembly === 'object' && typeof Worker === 'function' && !!window.isSecureContext && !!(window.crypto && crypto.subtle) && !!(window.AudioContext || window.webkitAudioContext);
  }
  function getWorker() {
    if (worker) return worker;
    worker = new Worker(new URL('chibi-worker.js', here), { type: 'module' });
    worker.onmessage = (e) => {
      const d = e.data || {};
      if (d.type === 'progress') { if (progressFn) progressFn(d.f); return; }
      const p = pend.get(d.id); if (!p) return; pend.delete(d.id);
      if (d.type === 'error') p.rej(new Error(d.msg)); else p.res(d);
    };
    worker.onerror = (e) => { for (const p of pend.values()) p.rej(new Error((e && e.message) || '読み上げの準備に失敗しました')); pend.clear(); worker = null; };
    return worker;
  }
  function call(msg) {
    return new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); getWorker().postMessage(Object.assign({}, msg, { id })); });
  }
  // ボタンを押した瞬間に呼ぶ（iPhone で音を出せるようにする。マナーモードでも鳴るようにたのむ）
  function unlock() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* noop */ }
    try {
      if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; ctx = new AC(); }
      if (ctx.state === 'suspended') ctx.resume();
      const b = ctx.createBuffer(1, 1, 22050); const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0);
    } catch (e) { /* noop */ }
  }
  function stop() { if (src) { try { src.stop(); } catch (e) { /* noop */ } src = null; } }
  async function prepare() {
    const r = await call({ type: 'load' }); voices = r.voices; ready = true; return r;
  }
  async function speak(text, opt) {
    opt = opt || {};
    unlock(); stop();
    const t0 = performance.now();
    const r = await call({ type: 'speak', text: String(text || ''), voice: opt.voice, speed: opt.speed || 1 });
    if (!voices) { ready = true; }
    const buf = ctx.createBuffer(1, r.audio.length, r.sampleRate);
    if (buf.copyToChannel) buf.copyToChannel(r.audio, 0); else buf.getChannelData(0).set(r.audio);
    stop();
    const me = ctx.createBufferSource(); me.buffer = buf; me.connect(ctx.destination); me.start(0); src = me;
    return { makeMs: r.ms, totalMs: performance.now() - t0, sec: r.audio.length / r.sampleRate, build: r.build, done: new Promise((res) => { me.onended = res; }) };
  }
  window.HoopTTS = {
    supported, unlock, prepare, speak, stop,
    get voices() { return voices; },
    get ready() { return ready; },
    set onProgress(f) { progressFn = f; },
  };
})();
