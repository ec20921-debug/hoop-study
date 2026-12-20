// HOOP STUDY 読み上げ（試作・2026-12-20）
// chibi-tts（日本語だけの読み上げAI・Apache-2.0）を、画面がかたまらないよう別の作業場（Web Worker）で動かす。
// 文章はスマホの中だけで声にする。どこにも送らない。声のモデル（約10MB）は、はじめの1回だけ Hugging Face から読む。
const LIB = new URL('../vendor/chibi-runtime-0.1.0/js/', import.meta.url);
let speaker = null;
let loading = null;
let build = '';

function ensure(id) {
  if (speaker) return Promise.resolve(speaker);
  if (!loading) {
    loading = (async () => {
      const [tts, ld] = await Promise.all([import(new URL('tts.mjs', LIB).href), import(new URL('load.mjs', LIB).href)]);
      build = ld.build;
      speaker = await tts.load('chibi-tts', { progress: (f) => self.postMessage({ type: 'progress', id, f }) });
      return speaker;
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}

self.onmessage = async (e) => {
  const d = e.data || {};
  try {
    if (d.type === 'load') {
      const t0 = performance.now();
      const s = await ensure(d.id);
      self.postMessage({ type: 'ready', id: d.id, voices: s.voices, sampleRate: s.sampleRate, build, ms: performance.now() - t0 });
      return;
    }
    if (d.type === 'speak') {
      const s = await ensure(d.id);
      const t0 = performance.now();
      const r = s.speak(String(d.text || ''), { voice: d.voice || 0, speed: d.speed || 1 });
      const ms = performance.now() - t0;
      self.postMessage({ type: 'audio', id: d.id, audio: r.audio, sampleRate: r.sampleRate, ms, build }, [r.audio.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: d.id, msg: String((err && err.message) || err) });
  }
};
