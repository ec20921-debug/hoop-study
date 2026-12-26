// HOOP STUDY service worker — アプリ本体をスマホに保存してオフラインでも開けるようにする
const CACHE = 'hoop-v53';
const IMG_CACHE = 'ekimg-v1';
const NET_WAIT = 3000;
const SHELL = ['./', './index.html', './style.css?v=53', './app.js?v=53', './data.js?v=53', './eiken.js?v=53', './config.js?v=53', './tts/tts.js?v=53', './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/coach.jpg', './icons/coach-full.jpg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((x) => new Request(x, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
// 古いキャッシュを消すのは HOOP のものだけ（同じサイトの STAR STUDY のキャッシュは消さない）
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('hoop-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// 同じサイトのファイル: ネット優先（更新をすぐ反映）→ 3秒待ってもだめ・圏外ならキャッシュ
// ?fresh= つき（保護者画面が毎回最新を読む設定・問題データ）はキャッシュに入れない（開くたびにたまるため）
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.searchParams.has('fresh')) return;
  // 英検の絵は版が変わっても同じなので、別のキャッシュに入れて先に見る（圏外でも出る）
  if (u.pathname.includes('/icons/ek/')) {
    e.respondWith(caches.open(IMG_CACHE).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }))));
    return;
  }
  const nav = e.request.mode === 'navigate';
  // 入口の html は、ここでは保存しない（新しい html だけ先に入って、中身の app.js が無いまま圏外になると開けなくなる）。入れ替えるのは install で全部そろった時だけ
  const entry = nav && /\/(index\.html)?$/.test(u.pathname);
  const net = () => (nav ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request)).then((r) => {
    if (r.status === 200 && !entry) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}); }
    return r;
  });
  e.respondWith((async () => {
    // 版の番号つき（?v=）は中身が変わらないので、保存してあればそれを使う（速い・html と app.js の版が食い違わない）
    if (u.searchParams.has('v')) return (await caches.match(e.request)) || net();
    const saved = await caches.match(e.request, { ignoreSearch: nav });
    // 保存してあるものがある時だけ、3秒待ってもつながらなければ保存版を出す（電波が弱い所で白い画面のままにしない）
    if (saved) {
      const n = net(); e.waitUntil(n.then(() => {}, () => {}));
      return Promise.race([n, new Promise((ok) => setTimeout(() => ok(saved), NET_WAIT))]).catch(() => saved);
    }
    // ページを開く時だけ、つながらなければ入口を出す（app.js の代わりに html を返さない）
    return nav ? net().catch(() => caches.match('./index.html').then((r) => r || Response.error())) : net();
  })());
});
