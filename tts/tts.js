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
  // AIの声をつくる（鳴らさない）
  function make(text, opt) {
    opt = opt || {};
    return call({ type: 'speak', text: String(text || ''), voice: opt.voice || 'yamato', speed: opt.speed || 1 }).then((r) => { ready = true; return r; });
  }
  function play(r) {
    const buf = ctx.createBuffer(1, r.audio.length, r.sampleRate);
    if (buf.copyToChannel) buf.copyToChannel(r.audio, 0); else buf.getChannelData(0).set(r.audio);
    stop();
    const me = ctx.createBufferSource(); me.buffer = buf; me.connect(ctx.destination); me.start(0); src = me;
    return new Promise((res) => { me.onended = res; });
  }
  async function speak(text, opt) {
    opt = opt || {};
    unlock(); stop();
    const t0 = performance.now();
    const r = await make(text, opt);
    const done = play(r);
    return { makeMs: r.ms, totalMs: performance.now() - t0, sec: r.audio.length / r.sampleRate, build: r.build, done };
  }
  // スマホにもともと入っている日本語の声（AIの声が使えないときの代わり）
  let jaVoice = null;
  function pickJa() { try { const vs = speechSynthesis.getVoices(); jaVoice = vs.find((v) => /^ja/i.test(v.lang)) || null; } catch (e) { /* noop */ } }
  if (window.speechSynthesis) { pickJa(); speechSynthesis.addEventListener && speechSynthesis.addEventListener('voiceschanged', pickJa); }
  function osJa(text, opt) {
    return new Promise((res) => {
      if (!window.speechSynthesis) { res('none'); return; }
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.lang = 'ja-JP'; if (jaVoice) u.voice = jaVoice; u.rate = (opt && opt.speed) || 1;
      const to = setTimeout(() => res('os'), 20000);
      u.onend = u.onerror = () => { clearTimeout(to); res('os'); };
      speechSynthesis.speak(u);
    });
  }
  // 日本語を読む：まず AIの声（chibi-tts）。準備に時間がかかる・失敗したときは、スマホの声で読む。
  // 2回続けて失敗したら、その日はスマホの声だけにする（ボタンを押すたびに待たせないため）
  let turn = 0; let fails = 0; let primed = false;
  function primeOs() {
    if (primed || !window.speechSynthesis) return; primed = true;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) { /* noop */ }
  }
  async function sayJa(text, opt) {
    opt = opt || {};
    const my = ++turn;
    text = String(text || '').replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F]/gu, '').trim();
    if (!text) return 'none';
    unlock(); stop(); if (window.speechSynthesis) speechSynthesis.cancel();
    if (!supported() || fails >= 2) return osJa(text, opt);
    primeOs(); // あとでスマホの声に切りかえても鳴るように、押した瞬間に1回だけ声のしくみを起こしておく
    let timer = null;
    const wait = new Promise((res) => { timer = setTimeout(() => res('timeout'), opt.wait || 12000); });
    try {
      const r = await Promise.race([make(text, opt), wait]);
      clearTimeout(timer);
      if (my !== turn) return 'skip';
      if (r === 'timeout') return osJa(text, opt); // AIの声は裏で準備を続け、次から使う
      await play(r); return 'ai';
    } catch (e) {
      clearTimeout(timer); fails++;
      if (my !== turn) return 'skip';
      return osJa(text, opt);
    }
  }
  function stopAll() { turn++; stop(); try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { /* noop */ } }
  const canSpeak = () => supported() || !!window.speechSynthesis;
  window.HoopTTS = {
    supported, canSpeak, unlock, prepare, speak, sayJa, stop, stopAll,
    get voices() { return voices; },
    get ready() { return ready; },
    set onProgress(f) { progressFn = f; },
  };
})();
