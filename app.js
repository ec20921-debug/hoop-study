// HOOP STUDY — 本体
// eiken.js が読めなかった時の代わり（古い index.html が残っている間など）。日付が過去なので英検の入口は出ない
if (typeof EIKEN === 'undefined') {
  Object.assign(window, { EIKEN: { date: '2000-01-01', goal: 0.8, counts: {}, speed: 0.85, reward: '' }, EK_PARTS: {}, EK_PHASES: [{ title: '', until: '2000-01-01', read: [], listen: [], words: 0 }], EK_MOCKS: [], EK_MINI: {}, EK_SCOUT: {}, EK_MOCK_ONLY: {}, EK_INTERVAL: [1], EK_MASTERED_BOX: 3, EK_WORD_GOAL: 1, EK_DAY_CHECKS: [], EK_NOT_TOGETHER: [], EK_WORD_GROUPS: [], EK_R1: [], EK_R2: [], EK_R3: [], EK_R4: [], EK_L1: [], EK_L2: [], EK_L3: [] });
}
// 「勉強した日」の数え方（cfg.minStudyFrom の日から）：ゲームで問題を解いていた時間（x.st 秒）＋紙の勉強タイマー（x.tm 分）が
// 合計 cfg.minStudyMin 分以上。それより前の日は今までどおり（1点でも入れば勉強した日）。parent.html と Apps Script にも同じものがある
function dayCounts(x, ds, cfg) {
  if (cfg && cfg.freeDays && cfg.freeDays.indexOf(ds) >= 0) return true; // おうちで「やった日」にした日
  if (!x) return false;
  if (!cfg || !cfg.minStudyMin || !cfg.minStudyFrom || ds < cfg.minStudyFrom) return x.pts > 0;
  return (x.st || 0) + (x.tm || 0) * 60 >= cfg.minStudyMin * 60;
}
function calcAllowance(st, ym, today, cfg) {
  var A = cfg; var days = (st && st.days) || {};
  var p = ym.split('-').map(Number);
  var monthStart = ym + '-01';
  var monthEnd = new Date(Date.UTC(p[0], p[1], 0)).toISOString().slice(0, 10);
  var add = function (ds, n) { var q = ds.split('-').map(Number); return new Date(Date.UTC(q[0], q[1] - 1, q[2] + n)).toISOString().slice(0, 10); };
  var dow = function (ds) { return new Date(ds + 'T00:00:00Z').getUTCDay(); };
  var std = A.stdMissions || [];
  var isBig = function (x) { return !!x && (x.m || []).filter(function (id) { return std.indexOf(id) >= 0; }).length >= A.bigWinMissions; };
  var start = (st && st.startDate) || monthStart;
  var from = start > monthStart ? start : monthStart;
  var lastDone = today > monthEnd ? monthEnd : add(today, -1);
  var missed = 0, studied = 0, bigs = 0, perfect = 0, ranks = 0, mvp = 0;
  for (var d = monthStart; d <= monthEnd && d <= today; d = add(d, 1)) {
    var x = days[d];
    if (dayCounts(x, d, A)) studied++;
    else if (d >= from && d <= lastDone) missed++;
    if (x) {
      if (isBig(x)) bigs++;
      perfect += Math.min(A.perfectPerDay, x.cp || 0);
      ranks += x.ru2 || 0;
    }
    // 週間MVP：日曜日（週の終わり）がこの月にあり、終わった週だけ数える
    if (dow(d) === 0 && d < today) {
      var n = 0;
      for (var k = 0; k < 7; k++) if (isBig(days[add(d, -k)])) n++;
      if (n >= A.mvpDays) mvp++;
    }
  }
  var over = Math.max(0, missed - A.restDays);
  var base = Math.max(0, A.base - over * A.missPenalty);
  var bonus = Math.min(A.bonusMax, bigs * A.bigWin + mvp * A.mvp + perfect * A.perfect + ranks * A.rankUp);
  return { ym: ym, studied: studied, missed: missed, restLeft: Math.max(0, A.restDays - missed), over: over, base: base, bigs: bigs, mvp: mvp, perfect: perfect, ranks: ranks, bonus: bonus, total: Math.min(A.max, base + bonus) };
}

(() => {
  'use strict';

  const CFG = window.HOOP_CONFIG || {};
  const LS_KEY = 'hoop_v1';
  const Q_KEY = 'hoop_queue_v1';
  const QUIZ_LEN = 10;
  const SHOT_CLOCK = 24;

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- 日付（日本時間） ----------
  const todayStr = (d = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(d);
  const addDays = (ds, n) => { const [y, m, d] = ds.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

  // ---------- 状態 ----------
  const rid = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => (b % 36).toString(36)).join('');
  function freshState() {
    return {
      v: 1, nick: '', sound: true, xp: 0, tickets: 1, days: {}, cards: {}, pulls: 0, pity: 0,
      weak: { spell: {}, plural: {}, kanji: {}, qa: {}, past: {}, third: {}, hkanji: {}, speak: {}, listen: {}, kwrite: {}, swrite: {}, exam: {} }, best: {}, lastPlay: {},
      wsr: {}, ex: {}, wy: {}, whyLv: {}, bld: {}, grad: 0, // 書いて答える練習（2026-12-13）：苦手の間隔復習・書いて正解した数・記述・英作文の段階・卒業した数
      missions: DEFAULT_MISSIONS.map((m) => ({ ...m })),
      test: { name: '後期期末テスト', date: '', checks: {} },
      goals: {}, dream: { text: '', next: '' }, fun: {}, voices: [], voiceDays: {}, voiceWeek: '', cheerLog: [], startDate: todayStr(),
      milestones: {}, cheersSeen: [], lastCheer: null, lastSync: 0, syncError: null,
      timer: null, moneySeen: null, complete: '', beat: {}, badges: {}, chal: 0, recapSeen: '', boss: 0, fans: 0,
      ek: { g: EIKEN.grade || '', sr: {}, rc: {}, st: {}, mocks: {}, past: {}, checks: {}, scout: '', menus: 0, pass: '' },
      device: rid(20), created: Date.now(), updated: Date.now(),
    };
  }
  function migrate(s) {
    const f = freshState();
    for (const k in f) if (s[k] === undefined) s[k] = f[k];
    for (const k of ['spell', 'plural', 'kanji', 'qa', 'past', 'third', 'hkanji', 'speak', 'listen', 'kwrite', 'swrite', 'exam']) if (!s.weak[k]) s.weak[k] = {};
    // 2026-11-21：問題タブの「遗跡」（中国の漢字）を「遺跡」に直した。苦手リストのキーも合わせる
    for (const k of Object.keys(s.weak.qa)) if (k.includes('遗')) { const nk = k.replace(/遗/g, '遺'); s.weak.qa[nk] = (s.weak.qa[nk] || 0) + s.weak.qa[k]; delete s.weak.qa[k]; }
    if (s.ek && EIKEN.grade && s.ek.g !== EIKEN.grade) {
      // 受ける級が変わった（2026-11-06 5級 → 4級）：形式ごとの正答率・模試・過去問・実力チェック・当日チェックを新しくする。
      // おぼえ直しの記録は単語だけ残す（同じ単語は4級にも出る）。メニューのクリア日数はそのまま。合格の記録は別の級なので消す
      const keep = {};
      Object.keys(s.ek.sr || {}).forEach((id) => { if (id.startsWith('w:')) keep[id] = s.ek.sr[id]; });
      s.ek = { ...s.ek, g: EIKEN.grade, sr: keep, rc: {}, st: {}, mocks: {}, past: {}, checks: {}, scout: '', pass: '' };
      // 今日の前の級のメニューが途中なら作り直す（今日から実力チェックが出るように。終わっていれば残す）
      const td = s.days && s.days[todayStr()]; const tm = td && td.ek;
      if (tm && !(tm.m && tm.m.length && (tm.done || []).length >= tm.m.length)) delete td.ek;
    }
    for (const k in f.ek) if (s.ek[k] === undefined) s.ek[k] = f.ek[k];
    // 次のテスト（data.js の NEXT_TEST）に日付が入ったら、まだ入れていない・過ぎている時だけ取りこむ（本人が入れた先の日付は上書きしない）
    if (typeof NEXT_TEST !== 'undefined' && NEXT_TEST.date && NEXT_TEST.date >= todayStr() && (!s.test.date || s.test.date < todayStr())) s.test = { name: NEXT_TEST.name, date: NEXT_TEST.date, checks: s.test.date ? {} : (s.test.checks || {}) };
    const firstDay = Object.keys(s.days || {}).sort()[0];
    if (firstDay && firstDay < s.startDate) s.startDate = firstDay;
    return s;
  }
  function loadLocal() {
    try { const raw = localStorage.getItem(LS_KEY); if (raw) return migrate(JSON.parse(raw)); } catch (e) { /* 読めない時は新規 */ }
    return null;
  }
  let S = loadLocal();
  function save() { S.updated = Date.now(); try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { /* 容量不足など */ } }

  function day(ds = todayStr()) {
    if (!S.days[ds]) S.days[ds] = { m: [], pts: 0, win: false, perfect: 0 };
    return S.days[ds];
  }
  const played = (ds) => dayCounts(S.days[ds], ds, ALLOWANCE);
  function streak() {
    const t = todayStr();
    let cur = played(t) ? t : addDays(t, -1);
    let n = 0;
    while (played(cur)) { n++; cur = addDays(cur, -1); }
    return n;
  }
  // これまでで いちばん長い連続日数（ベスト記録）。連続が切れた日に「ベスト◯日」を見せるため
  function bestStreak() {
    let best = 0; let run = 0; let prev = '';
    Object.keys(S.days).filter(played).sort().forEach((k) => { run = prev && addDays(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; });
    return best;
  }
  // 日がわりのライバル（名前と絵文字だけ変わる。強さ＝RIVAL.score はいつも同じ）
  const dayNum = (ds = todayStr()) => Math.floor(Date.parse(ds + 'T00:00:00Z') / 86400000);
  const todayRival = () => RIVALS[dayNum() % RIVALS.length];
  function rankIdx(xp) { let i = 0; RANKS.forEach((r, j) => { if (xp >= r[0]) i = j; }); return i; }
  // 紙の勉強をした日か（ミッション1本・試合前チェック・タイマー10分以上のどれか）
  const paperDone = (d) => !!d && ((d.m || []).length > 0 || d.ck > 0 || (d.tm || 0) >= TIMER.winMin);

  // ---------- 記録の送信（Google スプレッドシート） ----------
  let LIVE = null; // 試合中だけ入る（下の「試合モード」の節）
  function loadQueue() { try { return JSON.parse(localStorage.getItem(Q_KEY) || '[]'); } catch (e) { return []; } }
  // 500件を超えたら、まず「アプリを使った時間」の記録から古い順に捨てる（声やミッションを残すため）
  function saveQueue(q) {
    q = q.slice();
    for (let i = 0; q.length > 500 && i < q.length; ) { if (q[i].type === 'session') q.splice(i, 1); else i++; }
    try { localStorage.setItem(Q_KEY, JSON.stringify(q.slice(-500))); } catch (e) { /* noop */ }
  }
  function logEvent(type, item, subject, points, detail) {
    const q = loadQueue();
    q.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), ts: new Date().toISOString(), date: todayStr(), type, item, subject: subject || '', points: points || 0, detail: detail || {} });
    saveQueue(q);
    flushSoon();
    if (LIVE && type === 'quiz') liveSong(detail || {});
  }
  function snapshot() {
    const r = RANKS[rankIdx(S.xp)];
    return { ...S, summary: { rank: r[1], streak: streak(), cardKinds: Object.keys(S.cards).length, cardTotal: CARDS.length + CARDS2.length + (s3Open() ? CARDS3.length : 0) + (s4Open() ? CARDS4.length : 0), allowanceCfg: ALLOWANCE, ek: { name: EIKEN.name, date: EIKEN.date, goal: EIKEN.goal, rTotal: ekTotal('r'), lTotal: ekTotal('l'), url: EIKEN.officialUrl, words: ekMastered(), wordGoal: EK_WORD_GOAL, wordTotal: ekBank('w').length, phase: EK_PHASES[ekPhaseIdx()].title, reward: EIKEN.reward } } };
  }
  let flushTimer = null;
  let flushing = false;
  function flushSoon() { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 1500); }
  async function flush() {
    if (!CFG.GAS_URL || flushing || !navigator.onLine) return;
    const q = loadQueue();
    const batch = q.slice(0, 50);
    flushing = true;
    // 画面を閉じる瞬間の送信が決着しないまま止まっても、次の送信が詰まらないように15秒で打ち切る
    const ctl = new AbortController();
    const tmo = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(CFG.GAS_URL, { method: 'POST', body: JSON.stringify({ action: 'log', key: CFG.APP_KEY, dev: S.device, events: batch, state: snapshot() }), signal: ctl.signal });
      const j = await res.json();
      if (j.ok) {
        const sent = new Set(batch.map((e) => e.id));
        const rest = loadQueue().filter((e) => !sent.has(e.id));
        saveQueue(rest);
        S.lastSync = Date.now(); S.syncError = null; S.everSynced = true; save();
        if (rest.length) setTimeout(flush, 300);
      } else if (j.error === 'device') { S.syncError = 'device'; save(); }
      updateSyncLabel();
    } catch (e) { /* オフライン時は次回まとめて送る */ } finally { clearTimeout(tmo); flushing = false; }
  }
  async function api(params, withDev) {
    if (!CFG.GAS_URL) return null;
    const dev = S && (withDev || S.everSynced) ? S.device : '';
    const url = CFG.GAS_URL + '?' + new URLSearchParams({ key: CFG.APP_KEY, dev, ...params });
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 9000);
    try { const r = await fetch(url, { signal: ctl.signal }); return await r.json(); } catch (e) { return null; } finally { clearTimeout(t); }
  }
  async function apiPost(body) {
    if (!CFG.GAS_URL) return null;
    try { const r = await fetch(CFG.GAS_URL, { method: 'POST', body: JSON.stringify({ key: CFG.APP_KEY, dev: S.device, ...body }) }); return await r.json(); } catch (e) { return null; }
  }

  // ---------- 使った時間（アプリを開いていた時間）の記録 ----------
  // 20秒未満のちょっとした出し入れは記録にせず、同じ日の次の記録に足す（記録が増えすぎないように）
  const SESS_KEY = 'hoop_sess_carry';
  let sessStart = 0;
  function sessionBegin() { if (!sessStart) sessStart = Date.now(); }
  function sessionEnd() {
    if (!sessStart || !S) return;
    const from = sessStart; sessStart = 0;
    const sec = Math.min(90 * 60, Math.round((Date.now() - from) / 1000));
    let carry = { date: '', sec: 0 };
    try { carry = JSON.parse(localStorage.getItem(SESS_KEY) || 'null') || carry; } catch (e) { /* noop */ }
    const total = sec + (carry.date === todayStr() ? carry.sec : 0);
    if (total < 20) { try { localStorage.setItem(SESS_KEY, JSON.stringify({ date: todayStr(), sec: total })); } catch (e) { /* noop */ } return; }
    try { localStorage.removeItem(SESS_KEY); } catch (e) { /* noop */ }
    logEvent('session', 'アプリを使った', '', 0, { sec: total, from: new Date(from).toISOString() });
  }

  // ---------- 今日の5分（勉強している時間。2026-11-13〜 Daisuke 決定） ----------
  // 数えるのは「ゲームの画面を開いて問題を解いている時間」と「紙の勉強タイマー」だけ。ホームやガチャを開いているだけの時間は数えない。
  // ゲームを開いたまま90秒さわらなかったら止まる（置きっぱなしで5分にならないように）
  const MIN_SEC = (ALLOWANCE.minStudyMin || 0) * 60;
  const minRuleOn = (ds = todayStr()) => MIN_SEC > 0 && !!ALLOWANCE.minStudyFrom && ds >= ALLOWANCE.minStudyFrom;
  const studySec = (d) => (d ? (d.st || 0) + (d.tm || 0) * 60 : 0);
  const STUDY_SEL = '.ov .quiz, .ov.kw, .ov.hs'; // .ov.hs＝ストーリー（2026-12-18）
  let lastTouch = Date.now(); let studyDirty = 0;
  ['pointerdown', 'keydown', 'input'].forEach((ev) => addEventListener(ev, () => { lastTouch = Date.now(); }, true));
  function streakBonusCheck() {
    const st = streak(); const bonus = STREAK_BONUS[st];
    const mkey = st + '@' + addDays(todayStr(), -(st - 1));
    if (bonus && !S.milestones[mkey]) { S.milestones[mkey] = true; S.tickets += bonus; return bonus; }
    return 0;
  }
  // 5分に届いた瞬間（ゲーム中でも、タイマーを止めた時でも）
  function minClear() {
    const b = streakBonusCheck(); save();
    sfx.coin();
    toast(`✅ 今日の${ALLOWANCE.minStudyMin}分クリア！ 🔥 ${streak()}日連続` + (b ? `\n🎟️ 連続ボーナス チケット +${b}` : ''), 3200);
    flushSoon();
    if (!document.querySelector('.ov')) render();
  }
  function studyTick() {
    if (!S || document.visibilityState !== 'visible' || !document.querySelector(STUDY_SEL)) return;
    if (Date.now() - lastTouch > 90000) return;
    if (S.timer) return; // 紙のタイマーが動いている間は、ゲームの時間を重ねて数えない
    const d = day(); const before = studySec(d);
    d.st = (d.st || 0) + 1;
    if (++studyDirty >= 10) { studyDirty = 0; save(); }
    if (minRuleOn() && before < MIN_SEC && before + 1 >= MIN_SEC) minClear();
    tierCheck(before, before + 1);
  }
  // 今日の時間の節目（10分・15分・30分）。見た目のお祝いだけで、おこづかい・チケット・ポイントは変わらない
  const TIME_TIERS = [[10, '🏀', '1試合クリア'], [15, '⭐', '延長戦クリア'], [30, '👑', 'MVP級の30分']];
  const tierOf = (sec) => { let t = null; TIME_TIERS.forEach((x) => { if (sec >= x[0] * 60) t = x; }); return t; };
  function tierCheck(before, after) {
    const t = TIME_TIERS.filter((x) => before < x[0] * 60 && after >= x[0] * 60).pop(); if (!t) return;
    save(); sfx.fanfare(); confetti(200); emojiRain([t[1], '🔥', '✨', '🎉'], 26);
    toast(`${t[1]} 今日 ${t[0]}分！ ${t[2]}！`, 3600);
    logEvent('tier', `今日の ${t[0]}分`, '', 0, { min: t[0] });
    if (!document.querySelector('.ov')) render();
  }
  setInterval(studyTick, 1000);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  // ホームの「今日の時間」：5分（連続にカウント）→ 10分 → 15分 → 30分。直近7日の印も出す
  function minLine() {
    const t = todayStr(); const s = studySec(S.days[t]); const M = ALLOWANCE.minStudyMin || 5;
    const goals = [[M, '🔥', '連続にカウント'], ...TIME_TIERS];
    const nx = goals.find((g) => s < g[0] * 60);
    const top = goals[goals.length - 1][0] * 60;
    const C = 2 * Math.PI * 34;
    const week = Array.from({ length: 7 }, (_, i) => {
      const ds = addDays(t, i - 6); const sec = studySec(S.days[ds]); const tr = tierOf(sec);
      const cls = tr ? 'g' : sec >= M * 60 ? 'o' : sec > 0 ? 'l' : '';
      return `<span class="wk ${cls} ${ds === t ? 'td' : ''}"><i>${tr ? tr[1] : sec >= M * 60 ? '🔥' : sec > 0 ? Math.floor(sec / 60) + '分' : ''}</i><small>${'日月火水木金土'[new Date(ds + 'T00:00:00Z').getUTCDay()]}</small></span>`;
    }).join('');
    return `<div class="ringcard"><div class="rg-ring"><svg width="84" height="84"><circle cx="42" cy="42" r="34" stroke="#26324f" stroke-width="9" fill="none"/><circle cx="42" cy="42" r="34" stroke="url(#rgg)" stroke-width="9" fill="none" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - Math.min(1, s / top))).toFixed(1)}" transform="rotate(-90 42 42)"/><defs><linearGradient id="rgg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6a00"/><stop offset="1" stop-color="#ffd400"/></linearGradient></defs></svg><b>${mmss(s)}</b></div>
      <div class="rg-t"><div class="rg-h">⏱ 今日の勉強時間<small>ゲーム＋紙のタイマー</small></div>
        <div class="rg-g">${goals.map((g) => `<span class="${s >= g[0] * 60 ? 'on' : nx === g ? 'nx' : ''}">${g[1]}<small>${g[0]}分</small></span>`).join('')}</div>
        <div class="rg-n">${nx ? `あと <b>${mmss(nx[0] * 60 - s)}</b> で ${nx[1]} ${nx[2]}` : '👑 今日は最高の試合！'}</div></div>
      <div class="rg-w">${week}</div>
      ${S.timer ? '<span class="ml-run">⏱ タイマー計測中（「終わった！」で足されるよ）</span>' : ''}</div>`;
  }

  // ---------- 紙の勉強タイマー（紙で勉強した時間を記録する） ----------
  const timerMin = () => (S.timer ? Math.floor((Date.now() - S.timer.start) / 60000) : 0);
  const timerLabel = () => (timerMin() > TIMER.maxMin ? `${TIMER.maxMin}+` : String(timerMin()));
  function timerCard() {
    const tm = (S.days[todayStr()] || {}).tm || 0;
    if (S.timer) {
      const over = timerMin() > TIMER.maxMin || (S.timer.date && S.timer.date !== todayStr());
      const tmM = S.timer.mid && S.missions.find((x) => x.id === S.timer.mid);
      return `<div class="timer on"><div class="tm-l">⏱ ${tmM ? esc(tmM.label) : '紙の勉強タイマー'} <span class="tm-live">計測中</span></div>
        <div class="tm-n"><b id="tmr">${timerLabel()}</b>分</div>
        ${over ? '<div class="tm-s">止め忘れてない？ 押すと、やった分だけ入力できるよ</div>' : ''}
        <button class="btn big" data-act="tstop">⏹ 終わった！</button></div>`;
    }
    return `<div class="timer mini"><div class="grow"><div class="tm-l">⏱ 紙の勉強タイマー${tm ? `<span class="tm-today">今日 ${tm}分</span>` : ''}</div>
      <div class="tm-s">${TIMER.winMin}分で WIN の条件クリア ・ ${TIMER.perPts}分ごとに +1P</div></div>
      <button class="btn" data-act="tstart">▶ スタート</button></div>`;
  }
  function startTimer() { S.timer = { start: Date.now(), date: todayStr() }; save(); sfx.buzzer(); toast('⏱ スタート！ 終わったら「終わった！」を押してね'); render(); }
  async function stopTimer() {
    if (!S.timer) return;
    const mid = !S.timer.date || S.timer.date === todayStr() ? S.timer.mid : null; // 日をまたいだ タイマーは ミッションと つなげない
    const start = S.timer.start; const sameDay = !S.timer.date || S.timer.date === todayStr();
    let min = Math.floor((Date.now() - start) / 60000);
    // 止め忘れ（日またぎ・上限超え）は自動で入れず、本人に「何分やったか」を入れてもらう
    if (!sameDay || min > TIMER.maxMin) {
      const ans = prompt(`止め忘れかも？ 今日、紙で勉強したのは何分？（最大${TIMER.manualMax}分・0なら記録しない）`, '0');
      if (ans === null) return;
      min = Math.max(0, Math.min(TIMER.manualMax, parseInt(String(ans).replace(/[^0-9]/g, ''), 10) || 0));
    }
    S.timer = null;
    if (min < 1) { save(); toast(mid ? '1分より短かったので、時間は入らなかったよ' : '記録しなかったよ'); render(); if (mid && !day().m.includes(mid)) await onMission(mid, true); return; }
    const d = day();
    const before = d.tm || 0; const secBefore = studySec(d);
    d.tm = before + min;
    const crossed = minRuleOn() && secBefore < MIN_SEC && studySec(d) >= MIN_SEC;
    const earned = Math.min(TIMER.maxPts, Math.floor(d.tm / TIMER.perPts)) - Math.min(TIMER.maxPts, Math.floor(before / TIMER.perPts));
    const detail = { min, from: new Date(start).toISOString(), total: d.tm };
    if (earned > 0) {
      const r = addPoints(earned, 'timer', `紙の勉強 ${min}分`, '全教科', detail);
      render();
      await shootOv(earned + (r.tipoff ? 1 : 0), `⏱ ${min}分 集中！ 今日の合計 ${d.tm}分`);
      await afterEffects(r);
    } else {
      save(); logEvent('timer', `紙の勉強 ${min}分`, '全教科', 0, detail);
      toast(`⏱ ${min}分 記録したよ（今日の合計 ${d.tm}分）`); render();
    }
    if (crossed) minClear();
    tierCheck(secBefore, studySec(d));
    // ミッションから始めたタイマーは、止めたらそのミッションも IN にする
    if (mid && !day().m.includes(mid)) await onMission(mid, true);
    await ekNudge(min);
  }
  // 紙の勉強タイマーを止めたあと、英検の今日のメニューがまだなら、その場で1タップでつなぐ（1日1回）
  // 2026-12-04：12/1 のお知らせ（次は英検4級）のあとも英検メニュー 直近7日 0日。毎日タイマーで15分以上やっているので、止めた直後に誘う
  // おこづかい・チケット・ポイントの決まりは変えない。見た／押したは その日の記録 ekn に残す（分析用）
  // 2026-12-06：12/4・12/6 にタイマーを止めたのに記録 0 件。押した時だけ記録していたので、押さずに閉じると何も残らなかった
  // → 出した時点で 'seen' を残して送る。7分が重い日のために「単語だけ 10問（約2分）」も選べるようにした（押したら 'w'）
  async function ekNudge(min) {
    const d = day();
    if (d.ekn || ekLeft() <= 0 || document.querySelector('.ov')) return;
    if (d.ek && d.ek.m.length && d.ek.done.length >= d.ek.m.length) return;
    d.ekn = 'seen'; save(); flushSoon();
    let go = '';
    await overlay(`<div class="tut"><div class="tut-e">🏆</div><div class="tut-t">⏱ ${min}分 ナイス集中！</div>
      <p style="margin:6px 0 14px;line-height:1.7">${esc(EIKEN.name)} まで あと <b>${ekLeft()}日</b>。<br>勢いのまま、英検の今日のメニュー（約7分）もいく？<br><small>🍣 合格したら ${esc(EIKEN.reward)}！</small></p>
      <button class="btn big" style="width:100%" data-nx="go">🏆 英検メニュー START</button>
      <button class="btn" style="width:100%;margin-top:10px" data-nx="w">🃏 単語だけ 10問（約2分）</button>
      <button class="btn ghost" style="width:100%;margin-top:12px" data-nx="x">今日はここまで</button></div>`, {
      closeOnTap: false, cls: 'solid',
      onMount: (el, close) => el.addEventListener('click', (e) => { const b = e.target.closest('[data-nx]'); if (!b) return; go = b.dataset.nx; sfx.tap(); close(); }),
    });
    d.ekn = go || 'x'; save(); flushSoon();
    if (go === 'go') ekStartMenu();
    else if (go === 'w') ekStartPart('w');
  }
  setInterval(() => { const el = $('#tmr'); if (el && S && S.timer) el.textContent = timerLabel(); }, 15000);

  // ---------- 問題（スプレッドシート「問題」タブが正本。圏外では最後に読んだ問題を使う） ----------
  const BANK_KEY = 'hoop_bank_v1';
  function builtinBank() {
    return {
      spell: SPELL_WORDS.map((w) => ({ q: w[1], a: w[0], f: false })),
      plural: PLURAL_WORDS.map((w) => ({ q: w[0], a: w[1], h: w[2], f: false })),
      kanji: KANJI_WORDS.map((w) => ({ q: w[0], a: w[1], f: false })),
      qa: QA_WORDS.map((w) => ({ s: w[0], q: w[1], a: w[2], f: false })),
    };
  }
  function loadBank() {
    try { const b = JSON.parse(localStorage.getItem(BANK_KEY) || 'null'); if (b && b.spell && b.qa) return b; } catch (e) { /* 読めない時は内蔵の問題 */ }
    return builtinBank();
  }
  let BANK = loadBank();
  let seeded = false;
  async function syncBank() {
    const j = await api({ action: 'questions' });
    if (!j || !j.ok) return;
    if (j.empty) { if (seeded) return; seeded = true; const r = await apiPost({ action: 'seed', bank: builtinBank() }); if (r && r.ok) return syncBank(); return; }
    const b = { spell: [], plural: [], kanji: [], qa: [] };
    (j.questions || []).forEach((r) => {
      const f = !!r.focus;
      for (const x of ['q', 'a', 'hint']) if (typeof r[x] === 'string') r[x] = r[x].replace(/遗/g, '遺');
      if (!r.q || !r.a) return;
      if (r.type === '英単語') b.spell.push({ q: r.q, a: r.a, f });
      else if (r.type === '複数形') b.plural.push({ q: r.q, a: r.a, h: r.hint || '', f });
      else if (r.type === '漢字') b.kanji.push({ q: r.q, a: r.a, f });
      else if (r.type === '一問一答') { const c = /[／｜]/.test(r.hint || '') ? String(r.hint).split(/[／｜]/).map((x) => x.trim()).filter((x) => x && x !== r.a) : null; b.qa.push(c && c.length ? { s: r.sub || 'その他', q: r.q, a: r.a, f, c } : { s: r.sub || 'その他', q: r.q, a: r.a, f }); }
    });
    const base = builtinBank();
    for (const k of ['spell', 'plural', 'kanji']) if (b[k].length < 4) b[k] = base[k];
    BANK = b;
    try { localStorage.setItem(BANK_KEY, JSON.stringify(b)); } catch (e) { /* noop */ }
    if (tab === 'game') render();
  }

  // ---------- 効果音（その場で合成） ----------
  let AC = null;
  function ac() {
    if (!S || !S.sound) return null;
    try {
      if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
    } catch (e) { return null; }
    return AC;
  }
  function tone(freq, dur, type = 'sine', vol = 0.15, when = 0, slideTo) {
    const c = ac(); if (!c) return;
    const t = c.currentTime + when;
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol = 0.3, when = 0, f1 = 3000, f2 = 800) {
    const c = ac(); if (!c) return;
    const t = c.currentTime + when;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(f1, t); f.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(c.destination); src.start(t);
  }
  const sfx = {
    tap: () => tone(880, 0.05, 'triangle', 0.06),
    shoot: () => { noise(0.25, 0.12, 0, 600, 2000); noise(0.35, 0.35, 0.6, 4000, 900); tone(1046, 0.12, 'sine', 0.12, 0.8); tone(1568, 0.25, 'sine', 0.12, 0.88); },
    ok: () => { tone(880, 0.08, 'square', 0.07); tone(1320, 0.14, 'square', 0.07, 0.07); },
    ng: () => tone(220, 0.25, 'sawtooth', 0.08, 0, 140),
    buzzer: () => { tone(330, 0.6, 'square', 0.1); tone(336, 0.6, 'square', 0.08); },
    coin: () => { tone(988, 0.08, 'square', 0.08); tone(1319, 0.3, 'square', 0.08, 0.08); },
    fanfare: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'square', 0.08, i * 0.12)); tone(1046, 0.6, 'triangle', 0.12, 0.5); tone(1318, 0.6, 'triangle', 0.08, 0.5); },
    drum: () => { for (let i = 0; i < 10; i++) noise(0.06, 0.18, i * 0.1, 300, 200); },
    // 連続正解で音がどんどん上がる（ドレミ…の順）
    combo: (n) => { const st = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24]; const f = 660 * Math.pow(2, st[Math.min(Math.max(n, 1) - 1, st.length - 1)] / 12); tone(f, 0.08, 'square', 0.07); tone(f * 1.5, 0.14, 'square', 0.07, 0.07); if (n >= 5) tone(f * 2, 0.18, 'triangle', 0.07, 0.12); },
    reveal: (r) => {
      const base = { N: 523, R: 659, SR: 784, SSR: 880, UR: 1046 }[r] || 523;
      tone(base, 0.15, 'square', 0.08); tone(base * 1.5, 0.3, 'square', 0.08, 0.12);
      if (r === 'SSR' || r === 'UR') { tone(base * 2, 0.5, 'triangle', 0.1, 0.3); noise(0.6, 0.15, 0.3, 6000, 3000); }
    },
  };

  // ---------- 紙吹雪 ----------
  function confetti(n = 120) {
    if (calmFx()) return;
    const cv = document.createElement('canvas'); cv.className = 'confetti';
    const dpr = window.devicePixelRatio || 1;
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    document.body.appendChild(cv);
    const x = cv.getContext('2d'); x.scale(dpr, dpr);
    const cols = ['#ff7a1a', '#ffd400', '#22d3ee', '#ff3d7f', '#2ee59d', '#a855f7', '#ffffff'];
    const ps = Array.from({ length: n }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * 80, y: innerHeight * 0.38,
      vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 15 - 4, s: Math.random() * 7 + 4,
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: pick(cols),
    }));
    const start = performance.now();
    (function loop(now) {
      const t = now - start;
      x.clearRect(0, 0, innerWidth, innerHeight);
      ps.forEach((p) => {
        p.vy += 0.42; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.globalAlpha = Math.max(0, 1 - t / 2200);
        x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore();
      });
      if (t < 2200) requestAnimationFrame(loop); else cv.remove();
    })(start);
  }

  // ---------- ドパミン演出（2026-11-05「長女のアプリもドパガキ風に」。見せ方だけで、ポイント・チケット・おこづかいは変えない） ----------
  // 全画面の点滅は使わない（ZONE もゆっくり色が変わるだけ）。端末で「視差効果を減らす」を選んでいる時は飛び散る演出を出さない
  const FEVER_AT = 5;
  const calmFx = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  function buzz(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* noop */ } }
  function fxNode(cls, html, css) {
    const n = document.createElement('span'); n.className = 'fx ' + cls; n.innerHTML = html;
    Object.keys(css).forEach((k) => n.style.setProperty(k, css[k]));
    n.addEventListener('animationend', () => n.remove());
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 2600);
    return n;
  }
  // 押したところから絵文字がはじける
  function burst(x, y, list, n = 10) {
    if (calmFx()) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2; const d = 50 + Math.random() * 90;
      fxNode('fx-p', pick(list), { left: x + 'px', top: y + 'px', '--dx': Math.cos(a) * d + 'px', '--dy': Math.sin(a) * d + 'px', '--r': (Math.random() * 300 - 150) + 'deg', 'font-size': 14 + Math.random() * 14 + 'px' });
    }
  }
  function floatText(x, y, text, cls = '') { fxNode('fx-t ' + cls, esc(text), { left: x + 'px', top: y + 'px' }); }
  function emojiRain(list, n = 20) {
    if (calmFx()) return;
    for (let i = 0; i < n; i++) fxNode('fx-rain', pick(list), { left: Math.random() * 100 + 'vw', 'animation-delay': Math.random() * 0.7 + 's', 'font-size': 18 + Math.random() * 20 + 'px', '--r': (Math.random() * 500 - 250) + 'deg' });
  }
  // 正解の手ごたえ（連続するほど派手に。ms はその問題にかかった時間）
  const COMBO_WORDS = { 2: 'ナイッシュー！', 3: 'SWISH!', 5: 'ZONE IN!!', 7: '3 POINT!', 10: 'BUZZER BEATER!!', 15: 'LEGEND!!' };
  function juiceHit(btn, combo, ms) {
    const r = btn ? btn.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
    const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    burst(x, y, combo >= FEVER_AT ? ['🔥', '🏀', '⭐', '🏆'] : combo >= 3 ? ['🔥', '✨', '🏀'] : ['✨', '🏀', '⭐'], 8 + Math.min(combo, 6) * 2);
    floatText(x, y - 14, '+1', 'plus');
    if (COMBO_WORDS[combo]) floatText(innerWidth / 2, innerHeight * 0.1, COMBO_WORDS[combo], 'word');
    else if (ms < 2500) floatText(innerWidth / 2, innerHeight * 0.1, '⚡ はやい！', 'fast');
    buzz(combo >= FEVER_AT ? [15, 30, 15] : 15);
  }
  // 数字がぐんぐん増える
  function countUp(node, to, suffix = '') {
    if (!node) return;
    const t0 = performance.now(); const dur = Math.min(1000, 180 + to * 70); let last = -1;
    (function step(now) {
      if (!node.isConnected) return;
      const v = Math.round(Math.min(1, (now - t0) / dur) * to);
      if (v !== last) { node.textContent = v + suffix; if (v > 0) tone(620 + v * 26, 0.04, 'square', 0.04); last = v; }
      if (v < to) requestAnimationFrame(step);
      else node.classList.add('done');
    })(t0);
  }
  // 結果の星（3つまで順番に落ちてくる）
  const resultStars = (ok, n) => { const k = !n ? 0 : ok >= n ? 3 : ok / n >= 0.7 ? 2 : ok > 0 ? 1 : 0; return `<div class="res-stars">${[1, 2, 3].map((i) => `<i class="${i <= k ? 'on' : ''}" style="animation-delay:${0.15 + i * 0.22}s">★</i>`).join('')}</div>`; };

  // ---------- オーバーレイ ----------
  function overlay(html, opt = {}) {
    return new Promise((res) => {
      const el = document.createElement('div');
      el.className = 'ov' + (opt.cls ? ' ' + opt.cls : '');
      el.innerHTML = html + (opt.closeOnTap === false ? '' : '<div class="tap-close">タップで閉じる</div>');
      document.body.appendChild(el);
      let done = false;
      const close = () => { if (done) return; done = true; el.remove(); res(); };
      if (opt.closeOnTap !== false) setTimeout(() => el.addEventListener('click', close), opt.lockMs || 600);
      if (opt.autoClose) setTimeout(close, opt.autoClose);
      if (opt.onMount) opt.onMount(el, close);
    });
  }
  function toast(msg, ms = 2200) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
    // すでに出ているお知らせがあれば、その上に積む（重ならないように）
    const up = [...document.querySelectorAll('.toast')].reduce((a, x) => a + x.offsetHeight + 8, 0);
    if (up) t.style.bottom = `calc(${96 + up}px + var(--safe-b))`;
    document.body.appendChild(t); setTimeout(() => t.remove(), ms);
  }
  const HOOP_SVG = `<svg class="hoop" viewBox="0 0 150 130">
    <rect x="15" y="0" width="120" height="74" rx="6" fill="#f4f6fb" opacity=".95"/>
    <rect x="50" y="26" width="50" height="36" fill="none" stroke="#ff3d3d" stroke-width="4"/>
    <g class="net"><path d="M42 80 L52 122 M58 80 L62 124 M75 80 L75 125 M92 80 L88 124 M108 80 L98 122 M46 96 L104 96 M50 110 L100 110" stroke="#fff" stroke-width="2" fill="none" opacity=".85"/></g>
    <ellipse cx="75" cy="80" rx="36" ry="7" fill="none" stroke="#ff6a00" stroke-width="5"/>
  </svg>`;
  function shootOv(pts, sub) {
    sfx.shoot();
    setTimeout(() => { confetti(90); emojiRain(['🏀', '🔥', '✨', '⭐'], 18); buzz(30); document.body.classList.add('shake-screen'); setTimeout(() => document.body.classList.remove('shake-screen'), 400); }, 620);
    return overlay(`<div class="court">${HOOP_SVG}<div class="ball">🏀</div></div>
      <div class="shot-word">${esc(pick(SHOT_WORDS))}</div>
      <div class="shot-pts">+${pts} PTS</div>
      ${sub ? `<div class="shot-sub">${esc(sub)}</div>` : ''}`, { autoClose: 2200, lockMs: 900 });
  }
  function winOv() {
    sfx.buzzer(); setTimeout(() => { sfx.fanfare(); confetti(160); emojiRain(['🏆', '🎟️', '🏀', '⭐'], 24); }, 500);
    return overlay(`<div class="lvup-title">WIN!!</div><div class="lvup-rank">🏆</div>
      <div class="lvup-name">${todayRival().e} ${esc(todayRival().name)}に勝った！</div>
      <div class="shot-sub" style="opacity:1">ガチャチケット +1 🎟️</div>`, { lockMs: 1200 });
  }
  function bigWinOv() {
    sfx.fanfare(); setTimeout(() => { confetti(220); emojiRain(['💰', '🔥', '🏆', '🏀'], 30); buzz([30, 40, 30]); }, 200);
    return overlay(`<div class="lvup-title" style="font-size:56px">BIG WIN!!</div><div class="lvup-rank">🔥🏆🔥</div>
      <div class="lvup-name">基本ミッション${ALLOWANCE.bigWinMissions}本クリア！</div>
      <div class="reward-big">💰 おこづかい +${ALLOWANCE.bigWin}円 アップ！</div>${mvpNote()}`, { lockMs: 1200 });
  }
  // BIG WIN の画面に出す、今週の週間MVPまでの残り
  function mvpNote() {
    const A = ALLOWANCE; if (A.on === false || !A.mvp) return '';
    const wb = weekBigs(todayStr()); const need = A.mvpDays - wb;
    const idx = (new Date(todayStr() + 'T00:00:00Z').getUTCDay() + 6) % 7;
    if (need <= 0) return `<div class="shot-sub" style="opacity:1">🏅 今週 BIG WIN ${wb}日！ 週間MVP 達成 +${A.mvp}円</div>`;
    if (need <= 6 - idx) return `<div class="shot-sub" style="opacity:1">🏅 今週 BIG WIN ${wb}日 → あと${need}日で 週間MVP +${A.mvp}円</div>`;
    return '';
  }
  function levelUpOv(i) {
    sfx.fanfare(); confetti(200); emojiRain(['⭐', '🏀', '🏆', '🔥'], 26);
    const r = RANKS[i];
    return overlay(`<div class="lvup-title">LEVEL UP!</div><div class="lvup-rank">${r[2]}</div>
      <div class="lvup-name">${esc(r[1])} に昇格！</div>
      ${REWARDS[r[1]] ? `<div class="reward-big">🎁 ごほうび：${esc(REWARDS[r[1]])}<br><small>この画面をおうちの人に見せてね</small></div>` : ''}
      <div class="shot-sub" style="opacity:1">${i + 1 < RANKS.length ? `次は「${esc(RANKS[i + 1][1])}」まで あと ${RANKS[i + 1][0] - S.xp} XP` : '最高ランク到達！'}</div>`, { lockMs: 1400 });
  }

  // ---------- ポイント加算（全ての得点はここを通る） ----------
  function addPoints(pts, type, item, subject, detail) {
    const before = rankIdx(S.xp);
    const d = day();
    const r = { pts, tipoff: false, win: false, levelUp: false, newRank: before, streakBonus: 0 };
    if (d.pts <= 0 && pts > 0) { r.tipoff = true; d.pts += 1; S.xp += 1; }
    d.pts += pts; S.xp = Math.max(0, S.xp + pts);
    if (!d.win && d.pts > RIVAL.score && paperDone(d)) { d.win = true; S.tickets++; r.win = true; d.rv = todayRival().name; S.beat[d.rv] = 1; }
    const stdDone = d.m.filter((id) => ALLOWANCE.stdMissions.includes(id)).length;
    if (!d.big && stdDone >= ALLOWANCE.bigWinMissions) { d.big = true; r.big = true; }
    r.streakBonus = streakBonusCheck();
    const after = rankIdx(S.xp);
    if (after > before) { r.levelUp = true; r.newRank = after; d.ru = (d.ru || 0) + (after - before); for (let k = before + 1; k <= after; k++) if (k >= ALLOWANCE.rankUpFrom) d.ru2 = (d.ru2 || 0) + 1; }
    save();
    logEvent(type, item, subject, pts + (r.tipoff ? 1 : 0), { ...(detail || {}), win: r.win || undefined, levelUp: r.levelUp ? RANKS[after][1] : undefined });
    return r;
  }
  async function afterEffects(r) {
    render();
    if (r.win) await winOv();
    if (r.big) await bigWinOv();
    if (r.streakBonus) { sfx.coin(); toast(`🔥 ${streak()}日連続ボーナス！ チケット +${r.streakBonus}`); }
    if (r.levelUp) await levelUpOv(r.newRank);
    render();
  }

  // ---------- 画面 ----------
  let tab = 'home';
  const TABS = [['home', '🏠', 'ホーム'], ['game', '🎮', 'ゲーム'], ['test', '🏆', '試合前'], ['voice', '💬', '声'], ['gacha', '🎰', 'ガチャ']];
  function renderTabs() {
    const dot = (id) => (id === 'gacha' && S.tickets > 0) || (id === 'voice' && !S.voiceDays[todayStr()]);
    $('#tabbar').innerHTML = TABS.map(([id, ic, lb]) => `<button class="tab ${tab === id ? 'on' : ''}" data-tab="${id}"><span class="ti">${ic}</span>${lb}${dot(id) ? '<i class="dot"></i>' : ''}</button>`).join('');
  }
  function header() {
    const i = rankIdx(S.xp); const r = RANKS[i]; const nx = RANKS[i + 1];
    const pct = nx ? Math.min(100, ((S.xp - r[0]) / (nx[0] - r[0])) * 100) : 100;
    return `<div class="top"><div class="rank-badge" data-tab="ranks">${r[2]}</div>
      <div class="top-info" data-tab="ranks"><div class="top-name">${esc(S.nick || 'PLAYER')} ・ Lv.${i + 1}</div><div class="top-rank">${esc(r[1])}</div>
      <div class="xpbar"><i style="width:${pct}%"></i></div><div class="xpnum">${S.xp} XP${nx ? ` ／ 次の「${esc(nx[1])}」まで ${nx[0] - S.xp}` : ''} <span class="ranklink">ランク・バッジ ›</span></div></div>
      <div class="top-side"><div class="tickets">🎟️ ${S.tickets}</div><button class="gear" data-tab="set" aria-label="設定">⚙️</button></div></div>`;
  }
  // 2026-12-16：シーズン4 が解放されたのに1回も引かれず、チケットが 14枚たまっていた → まだ出ていないカードがあって 3枚以上たまっている時だけ、ホームからガチャへ1タップ
  // （表示だけ。チケットの配り方・排出率は変えない）
  function gachaCall() {
    const rest = tradable().length;
    if (S.tickets < 3 || !rest) return '';
    const name = s4Open() ? CARDS4_NAME : s3Open() ? CARDS3_NAME : s2Open() ? CARDS2_NAME : 'シーズン1';
    return `<button class="gachacall" data-tab="gacha"><span class="gc-e">🎟️</span><span class="gc-t"><b>ガチャが ${S.tickets}回 まわせる！</b><small>${esc(name)} ・ まだ出ていないカード ${rest}種</small></span><span class="gc-a">›</span></button>`;
  }
  // 2026-12-16：英検メニューが 11/12 から開かれていなかった（本番 1/17）→ 本番の前の日まで、今日のメニューが残っている間は
  // ホームのいちばん上に「まず英検」を出す。ガチャへの1タップは英検のあと（表示だけ。点・チケット・おこづかいは変えない）
  const ekFirstOn = () => ekLeft() >= 1 && ekMenuLeft().length > 0;
  // 2日以上あいて もどってきた日だけ、メニューの下に「単語だけ 10問（約2分）」を出す（2026-12-25 案）
  // （表示だけ。その日にゲームかミッションを1つでもやったら消える。点・チケット・おこづかいは変えない）
  function backDay() {
    const t = todayStr(); const d = S.days[t] || {};
    if ((d.m || []).length || (d.qk || []).length || d.tm || (d.ek && d.ek.done && d.ek.done.length)) return false;
    const did = (ds) => { const x = S.days[ds]; return !!x && ((x.m || []).length > 0 || (x.qk || []).length > 0 || x.tm > 0 || x.pts > 0); };
    return Object.keys(S.days).some((k) => k < t && did(k)) && !did(addDays(t, -1)) && !did(addDays(t, -2));
  }
  // 時間のかかる1本（公式の過去問 → 模試 の順）。1つだけ出す
  // 2026-12-26：ミニ模試が残っていると過去問の日が出ず、メニューを終えると両方消えていた → 過去問を先にし、メニューのあとも残す
  function ekHeavy() {
    const p = ekPastDue(); if (p) return { icon: '📄', name: `公式の過去問 ${p.n}`, today: p.from === todayStr(), at: 'data-tab="eiken"', sub: '英検カップの「公式の過去問」から' };
    const m = ekMockDue(); return m ? { icon: '🏟️', name: m.name, today: m.from === todayStr(), at: `data-act="ekmock" data-id="${m.id}"`, sub: '約20分' } : null;
  }
  function ekHeavyCard() {
    const h = ekHeavy(); if (!h || ekFirstOn()) return '';
    return `<button class="gachacall" ${h.at}><span class="gc-e">${h.icon}</span><span class="gc-t"><b>${h.today ? '今日は' : '次は'} ${esc(h.name)}</b><small>本番まで あと${ekLeft()}日 ・ ${esc(h.sub)}</small></span><span class="gc-a">›</span></button>`;
  }
  function ekFirst() {
    if (!ekFirstOn()) return '';
    const left = ekLeft(); const m = ekMenu(); const heavy = ekHeavy();
    const items = m.m.map((s, i) => `${m.done.includes(i) ? '✓' : '①②③'[i]}${ekSlotName(s)}`).join(' ');
    return `<div class="ek-first"><div class="ekf-h">🏆 きょうは まず英検<span>本番まで あと <b>${left}</b> 日</span></div>
      <div class="ekf-s">${S.ek.scout ? `${esc(items)}（${m.done.length}/${m.m.length}）・ 約7分` : `まず今の力をチェック ・ ${ekScoutN()}問・約6分`}</div>
      <button class="btn big" data-act="ekgo">${m.done.length ? '▶ つづきから' : '▶ 英検 START'}</button>
      ${S.ek.scout && backDay() ? '<button class="btn ekf-mock" data-act="ekmore" data-kind="w">🃏 おかえり！ まず単語だけ 10問（約2分）</button>' : ''}
      ${heavy ? `<button class="btn ghost ekf-mock" ${heavy.at}>${heavy.icon} ${heavy.today ? '今日は' : '次は'} ${esc(heavy.name)}（${esc(heavy.sub)}）</button>` : ''}
      <small class="ekf-n">終わったら、いつものミッションとガチャへ 🏀</small></div>`;
  }
  function viewHome() {
    const t = todayStr(); const d = S.days[t] || { m: [], pts: 0, win: false, ck: 0 };
    const st = streak(); const today = played(t); const best = bestStreak();
    const cheer = S.lastCheer && diffDays(S.lastCheer.date, t) <= 3
      ? `<div class="cheer">📣 <b>おうちからのエール</b><br>${esc(S.lastCheer.text)}</div>` : '';
    const left = RIVAL.score + 1 - d.pts;
    // 上から「今日の教科 → 今の状態 → 紙のミッション」の順（2026-11-08 曜日割）。くわしい数字はタップした先に置く
    const pl = planFor(t);
    const planIds = pl.steps.filter((k) => k.startsWith('m:')).map((k) => k.slice(2));
    const mine = (m) => planIds.includes(m.id) || m.sub === pl.sub || m.sub === '全教科';
    const front = S.missions.filter(mine); const rest = S.missions.filter((m) => !mine(m));
    const restDone = rest.filter((m) => d.m.includes(m.id)).length;
    const big = stdCount(d) >= ALLOWANCE.bigWinMissions;
    // 今日の教科のミッションが終わって BIG WIN がまだの時、または1本でもやった時は開いておく
    const restOpen = restDone > 0 || (!big && front.every((m) => d.m.includes(m.id)));
    const missionRow = (m) => {
      const done = d.m.includes(m.id);
      return `<div class="mission ${done ? 'done' : ''}"><div class="ic">${m.icon || '🏀'}</div>
          <div class="tx"><div class="lb">${esc(m.label)}</div><div class="mt">${esc(m.sub)} ・ ${m.pts}P${ALLOWANCE.stdMissions.includes(m.id) ? '' : ' ・ おこづかい対象外'}</div>${m.id === 'kanji' && !done ? `<button class="kw-go" data-act="quiz" data-kind="kwrite">✍️ 漢字かき取り（アプリが${KANJI_WRITE_LEN}問出す）›</button>` : ''}</div>
          <button class="shoot-btn" data-act="mission" data-id="${esc(m.id)}">${done ? '✓ IN' : 'SHOOT'}</button></div>`;
    };
    return header() + dreamCard() + ekFirst() + ekHeavyCard() + funCard() + (S.timer ? timerCard() : '') + coachBox() + (ekFirstOn() ? '' : gachaCall()) + histCall() + dayCard() + prepCard() + minLine() + liveHero() + `
      <div class="status">
        <div class="st-streak"><span class="flame ${today ? '' : 'cold'}">🔥</span><b>${st}</b><small>日連続</small>${best > st && best >= 3 ? `<small class="st-best">ベスト${best}日</small>` : ''}</div>
        <div class="st-score"><span class="lbl">YOU</span><b class="sc">${d.pts}</b><span class="vs">VS</span><b class="sc away">${RIVAL.score}</b><span class="lbl"><i class="rv-e">${todayRival().e}</i>${esc(todayRival().name)}</span></div>
      </div>
      ${winLine(d, left)}
      ${cheer}
      ${ekCard()}
      ${allowanceCard()}
      ${mvpRow(true)}
      <div class="sec-title"><h2>今日のミッション</h2><span>${bigProgress(d)}</span></div>
      <div class="missions">${front.map(missionRow).join('')}</div>
      ${rest.length ? `<details class="more-box"${restOpen ? ' open' : ''}><summary>ほかのミッション（${rest.length}本${restDone ? `・${restDone}本IN` : ''}）<small>${big ? '' : 'BIG WIN にはここからもOK'}</small></summary>
        <div class="missions">${rest.map(missionRow).join('')}</div></details>` : ''}
      ${S.timer ? '' : timerCard()}
      ${chalRow()}
      <div class="sync" id="sync"></div>`;
  }
  // ---------- おまかせ（今やるといいゲームを1つ選ぶ。迷わずすぐ始められるように） ----------
  function gameKinds() { return ['speak', 'listen', 'spell', 'plural', 'verb', 'kanji', ...qaSubjects().map((x) => 'qa:' + x), 'challenge']; }
  const playedToday = (k) => ((S.days[todayStr()] || {}).qk || []).includes(k);
  function autoPick() {
    // 今日の教科のゲームで、まだやっていないものを先に
    // 2026-12-16：本番まで英検を先に（今日のメニューが残っている間だけ）
    const ek = ekAutoPick(); if (ek) return ek;
    const pl = planFor(todayStr());
    const ps = planSteps(pl).find((s) => !s.done && s.act.includes('omakase'));
    if (ps) return { kind: ps.k, why: `今日は${pl.name}！` };
    const d = S.days[todayStr()] || {};
    const n = weakTotal();
    const vw = PAST_FORMS.filter((w) => S.weak.past[w[0]]).length + THIRD_FORMS.filter((w) => S.weak.third[w[0]]).length;
    const rushLeft = (d.rush || 0) < RUSH.rounds;
    if (rushLeft && vw >= 3 && !playedToday('rush:verb')) return { kind: 'rush:verb', why: `過去形・3単現の苦手が${vw}個。まず${RUSH.sec}秒で形に慣れよう` };
    const mathLast = [S.lastPlay['qa:数学'], S.lastPlay['rush:qa:数学']].filter(Boolean).sort().pop();
    if (rushLeft && qaSubjects().includes('数学') && (!mathLast || diffDays(mathLast, todayStr()) >= 3)) return { kind: 'rush:qa:数学', why: `目標は数学90点！ まず${RUSH.sec}秒だけ` };
    if (n >= WEAK_BONUS_MIN && !d.wkt) return { kind: 'weak', why: `苦手が${n}問。${WEAK_SET}問ぜんぶ正解で 🎟️ +1` };
    // 社会は重点教科（前期の通知表から）。その日まだなら英語より先に出す
    if (qaSubjects().includes(FOCUS_SUBJECT) && !playedToday('qa:' + FOCUS_SUBJECT)) return { kind: 'qa:' + FOCUS_SUBJECT, why: `今日の${FOCUS_SUBJECT}、まだだよ（10問・3分）` };
    if (!playedToday('speak')) return { kind: 'speak', why: '今日はまだ英語を声に出してないよ（5問・2分）' };
    // まだ今日やっていないものの中で、いちばん長くやっていないもの（チャレンジは上級なので最後）
    const c = gameKinds().filter((k) => !playedToday(k));
    const pool = c.length ? c : gameKinds();
    const oldest = pool.reduce((a, k) => ((S.lastPlay[k] || '') < (S.lastPlay[a] || '') ? k : a), pool[0]);
    const last = S.lastPlay[oldest];
    return { kind: oldest, why: !last ? 'まだやったことがないゲーム！' : c.length ? `${diffDays(last, todayStr())}日ぶりのゲーム` : 'もう1回、自己ベストに挑戦！' };
  }
  const KIND_ICON = { speak: '🎤', listen: '🎧', spell: '🔤', plural: '📦', kanji: '漢', weak: '🎯', challenge: '👑', verb: '🧩', third: '🅢', kwrite: '✍️', swrite: '🖊️' };
  const kindIcon = (k) => (k === 'exam:weak' ? '🎯' : k.startsWith('exam') ? '📝' : k.startsWith('why') ? '💭' : k.startsWith('build:') ? '🧱' : k.startsWith('ek:') ? '🏆' : k.startsWith('rush:') ? '⚡' : KIND_ICON[k]) || ({ 理科: '🧪', 社会: '🗾', 数学: '📐', 国語: '✍️' }[k.slice(3)] || '📚');
  // ---------- 今日の教科（曜日割・2026-11-08）。ホームの一番上で ①②③ を順に進める ----------
  // 点数・WIN・おこづかいの数え方は変えない。見せる順番と量を絞るだけ
  function wdIdx(ds) { return (new Date(ds + 'T00:00:00Z').getUTCDay() + 6) % 7; }
  const testPlanOn = (ds = todayStr()) => typeof TEST_PLAN !== 'undefined' && !!TEST_PLAN[ds];
  const activeChecks = () => { const t = todayStr(); const now = TEST_CHECKS.filter((c) => c.until && t <= c.until); return now.length ? now : TEST_CHECKS.filter((c) => !c.until); };
  function planFor(ds) {
    // 学校のテスト日程が出ている間（data.js の TEST_PLAN）は、その日の計画をそのまま出す
    if (testPlanOn(ds)) {
      const tp = TEST_PLAN[ds]; const T = TESTS.find((x) => x.id === tp.t);
      return { sub: tp.sub, e: tp.e || '📋', name: tp.name, why: tp.why || '', steps: tp.steps, test: T ? Math.max(0, diffDays(ds, T.date)) : null, head: T ? T.short : '' };
    }
    const left = S.test.date ? diffDays(ds, S.test.date) : null;
    // テスト前の3週間（data.js の TEST_PHASES・2026-12-13）：1週目＝苦手を書いて消す → 2週目＝テスト形式 → 3週目＝本番形式の通し
    const ph = left == null ? null : PHASES.find((p) => left <= p.from && left >= p.to);
    if (ph || (left != null && left >= 0 && left <= DAY_PLAN_TEST_DAYS)) {
      // 試合前モード：試合前チェックの進みが少ない3教科を、日ごとに順番に出す（毎日同じ教科にならないように）
      const subs = Object.keys(SUBJECT_STEPS);
      const rate = (s) => { const cs = activeChecks().filter((c) => c.sub === s); return cs.length ? cs.filter((c) => S.test.checks[c.id]).length / cs.length : 1; };
      const low = subs.map((x, i) => [x, rate(x), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).slice(0, 3);
      const s = low[Math.floor(Date.parse(ds + 'T00:00:00Z') / 86400000) % low.length][0];
      const base = SUBJECT_STEPS[s]; const ex = examPool(s).length >= 5;
      // 書いて答える問題がまだ無い教科（数学）は、今までの3本
      const steps = !ph || !ex ? [...base.slice(0, 2), ph ? 'exam:weak' : 'tab:test'] : ph.id === 'weak' ? ['exam:weak', s === '社会' ? 'swrite' : 'exam:' + s, base[0]] : ph.id === 'exam' ? ['exam:' + s, base[0], 'exam:weak'] : ['examfull:' + s, 'exam:weak', 'tab:test'];
      return { sub: s, e: '📋', name: `${s}の仕上げ`, why: (ph && ph.why) || SUBJECT_WHY[s] || '', steps, test: left };
    }
    return DAY_PLAN[wdIdx(ds)];
  }
  // 1本ぶんの中身。使えないもの（消したミッション・英検後の英検メニュー等）は null
  function stepInfo(k) {
    const d = S.days[todayStr()] || {};
    if (k.startsWith('m:')) {
      const m = S.missions.find((x) => x.id === k.slice(2)); if (!m) return null;
      return { k, icon: m.icon || '🏀', name: m.label, sub: `紙のミッション ・ ${m.pts}P`, done: (d.m || []).includes(m.id), act: `data-act="mission" data-id="${esc(m.id)}"` };
    }
    if (k === 'sum:社会') { if (!socSumOn()) return null; return { k, icon: '📖', name: '社会まとめを読む（3分）', sub: '読むだけ ・ 流れとセットで覚える', done: !!d.socsum, opt: true, act: 'data-act="socsum"' }; }
    if (k === 'tab:test') return { k, icon: '📋', name: '試合前チェックに印をつける', sub: 'できたものをタップ', done: false, opt: true, act: 'data-tab="test"' };
    if (k === 'ek:menu') { if (ekLeft() <= 0) return null; return { k, icon: '🏆', name: '英検カップ 今日のメニュー', sub: 'ゲーム ・ 約7分', done: !ekMenuLeft().length, act: `data-act="omakase" data-kind="ek:menu"` }; }
    if (isWriteKind(k)) { const x = writeInfo(k); return x ? { k, icon: kindIcon(k), name: x.name, sub: x.sub, done: x.done, act: `data-act="omakase" data-kind="${esc(k)}"` } : null; }
    if (k.startsWith('rush:') && !rushModes().some((x) => 'rush:' + x[0] === k)) return null;
    if (k.startsWith('qa:') && !qaSubjects().includes(k.slice(3))) return null;
    if (k === 'weak' && weakTotal() < 1) return stepInfo('challenge');
    return { k, icon: kindIcon(k), name: quizName(k), sub: k.startsWith('rush:') ? `ゲーム ・ ${RUSH.sec}秒` : 'ゲーム', done: playedToday(k), act: `data-act="omakase" data-kind="${esc(k)}"` };
  }
  function planSteps(p) {
    const seen = new Set(); const ok = (s) => s && !seen.has(s.k) && seen.add(s.k);
    const out = p.steps.map(stepInfo).filter(ok);
    // 問題がまだ届いていない等で3本に足りない時は、全教科の定番でうめる
    for (const k of ['m:redo', 'm:review', 'weak', 'challenge']) { if (out.length >= 3) break; const s = stepInfo(k); if (ok(s)) out.push(s); }
    return out;
  }
  function planProgress() {
    const core = planSteps(planFor(todayStr())).filter((s) => !s.opt);
    const done = core.filter((s) => s.done).length;
    return { done, total: core.length, all: core.length > 0 && done >= core.length };
  }
  function dayCard() {
    const t = todayStr(); const p = planFor(t); const tm = planFor(addDays(t, 1));
    const steps = planSteps(p); const { done, total, all } = planProgress();
    const next = steps.find((s) => !s.done);
    // 今日の教科が終わって BIG WIN がまだの時だけ、紙の残り本数を1行出す（2026-11-10・表示だけ。数え方は同じ）
    const bigLeft = ALLOWANCE.on !== false ? ALLOWANCE.bigWinMissions - stdCount(S.days[t] || { m: [] }) : 0;
    const bigLine = all && bigLeft > 0 ? `<button class="dp-big" data-act="money">💰 BIG WIN まで 紙あと <b>${bigLeft}本</b>（+${ALLOWANCE.bigWin}円）<small>下の「ほかのミッション」からでもOK</small></button>` : '';
    const row = (s, i) => (s.done
      ? `<div class="dp-step done"><span class="dp-i">✓</span><span class="dp-x"><b>${s.icon} ${esc(s.name)}</b><small>${esc(s.sub)}</small></span></div>`
      : `<button class="dp-step ${s === next ? 'next' : ''}" ${s.act}><span class="dp-i">${'①②③④'[i]}</span><span class="dp-x"><b>${s.icon} ${esc(s.name)}</b><small>${esc(s.sub)}</small></span><span class="dp-go">${s === next ? (s.k.startsWith('m:') ? 'SHOOT' : s.k.startsWith('tab:') ? 'OPEN' : 'START') : '›'}</span></button>`);
    return `<div class="dayplan ${all ? 'done' : ''}">
      <div class="dp-h"><span class="dp-e">${p.e}</span><span class="dp-t"><small>${p.test != null ? (p.head ? (p.test === 0 ? `${esc(p.head)} 今日が本番！` : `${esc(p.head)}まで あと${p.test}日`) : `試合前モード ・ テストまで あと${p.test}日`) : '今日の教科'}</small><b>${all ? `${esc(p.name)} クリア！` : `今日は ${esc(p.name)}！`}</b></span><span class="dp-n">${done}/${total}</span></div>
      ${p.why && !all ? `<div class="dp-why">💡 ${esc(p.why)}</div>` : ''}
      ${steps.map(row).join('')}
      ${bigLine}
      <div class="dp-tmr">${all ? '🔥 ナイス！' : '📅'} 明日は <b>${tm.e} ${esc(tm.name)}</b>${all ? ' でいこう！' : ''}</div></div>`;
  }
  // 教科ごとのゲーム（ゲーム画面の「今日の教科」に出す）
  function subjectGames(sub) {
    const tOn = testPlanOn();
    const map = { 英語: tOn ? ['speak', 'third', 'qa:英語', 'spell', 'rush:third', 'rush:qa:英語', 'listen', 'plural'] : ['speak', 'verb', 'listen', 'spell', 'plural', 'rush:verb', 'rush:ek'], 国語: tOn ? ['qa:国語', 'kanji', 'kwrite', 'rush:qa:国語', 'rush:kanji'] : ['kanji', 'kwrite', 'rush:kanji'], 社会: ['qa:社会', 'swrite', 'rush:qa:社会'], 全教科: ['weak', 'challenge'] };
    const ks = map[sub] || ['qa:' + sub, 'rush:qa:' + sub];
    const out = ks.filter((k) => (k === 'kwrite' || k === 'swrite' ? true : !!stepInfo(k) && (k !== 'weak' || weakTotal() > 0)));
    return out.length ? out : sub === '全教科' ? ['challenge'] : subjectGames('全教科');
  }
  function playKind(kind) { if (kind === 'ek:menu') ekStartMenu(); else if (/^ek:[rl]\d$/.test(kind)) ekStartPart(kind.slice(3)); else if (kind === 'speak') startSpeak(); else if (kind.startsWith('rush:')) startRush(kind.slice(5)); else startQuiz(kind); }
  function markPlayed(kind, ok, combo) {
    const d = day(); d.qk = d.qk || [];
    if (!d.qk.includes(kind)) d.qk.push(kind);
    d.qb = d.qb || {}; d.qb[kind] = Math.max(d.qb[kind] || 0, ok || 0);
    if (combo) d.mc = Math.max(d.mc || 0, combo);
    S.lastPlay[kind] = todayStr();
  }
  // ---------- コーチの挑戦状（1日1つ）とバッジ。どちらも楽しむためのもので、ポイント・チケット・おこづかいは増えない ----------
  const todayChal = () => CHALLENGES[(dayNum() + 3) % CHALLENGES.length];
  function chalValue(c, d) {
    if (!d) return 0;
    if (c.k === 'm') return (d.m || []).length;
    if (c.k === 'tm') return d.tm || 0;
    if (c.k === 'mc') return d.mc || 0;
    if (c.k.startsWith('qb:')) return (d.qb || {})[c.k.slice(3)] || 0;
    return 0;
  }
  function chalRow() {
    const c = todayChal(); const d = S.days[todayStr()];
    const done = d && d.chal;
    const v = Math.min(c.n, chalValue(c, d));
    return `<button class="chal ${done ? 'done' : ''}" data-act="chal"><span class="ch-e">${done ? '🏅' : '📜'}</span>
      <span class="ch-t"><small>冨樫コーチの挑戦状</small>${esc(c.text)}</span><span class="ch-v">${done ? 'クリア！' : `${v}/${c.n}`}</span></button>`;
  }
  function badgeValue(b) {
    const [t, x] = [b.t.split(':')[0], b.t.split(':').slice(1).join(':')];
    if (t === 'play') return S.lastPlay[x] ? 1 : 0;
    if (t === 'best') return S.best[x] || 0;
    if (t === 'streak') return streak();
    if (t === 'chal') return S.chal || 0;
    if (t === 'rivals') return Object.keys(S.beat || {}).length;
    if (t === 'big') return Object.values(S.days).filter((d) => d.big).length;
    if (t === 'timer') return Object.values(S.days).reduce((a, d) => a + (d.tm || 0), 0);
    if (t === 'cards') return Object.keys(S.cards).length;
    if (t === 'allgames') return gameKinds().every((k) => S.lastPlay[k]) ? 1 : 0;
    if (t === 'boss') return S.boss || 0;
    if (t === 'ekscout') return S.ek.scout ? 1 : 0;
    if (t === 'ekmenu') return S.ek.menus || 0;
    if (t === 'ekwords') return ekMastered();
    if (t === 'ekmock') return ['full1', 'full2'].map((id) => S.ek.mocks[id]).some((v) => v && v.r && v.l && (v.r.ok + v.l.ok) / (v.r.n + v.l.n) >= EIKEN.goal) ? 1 : 0;
    if (t === 'ekpass') return S.ek.pass ? 1 : 0;
    if (t === 'rushbest') return Math.max(0, ...Object.keys(S.best).filter((k) => k.startsWith('rush:')).map((k) => S.best[k]));
    return 0;
  }
  // 新しくクリアしたもの（挑戦状・バッジ）を見つけて、画面があいた時に1つずつお祝いする
  const celebQ = [];
  let celebTimer = null;
  function checkUnlocks() {
    const t = todayStr(); const d = S.days[t];
    const c = todayChal();
    let changed = false;
    if (d && !d.chal && chalValue(c, d) >= c.n) { d.chal = 1; S.chal = (S.chal || 0) + 1; changed = true; celebQ.push({ type: 'chal', c }); logEvent('challenge', c.text, '', 0, { id: c.id }); }
    const fresh = BADGES.filter((b) => !S.badges[b.id] && badgeValue(b) >= b.n);
    if (fresh.length) { fresh.forEach((b) => { S.badges[b.id] = t; logEvent('badge', b.name, '', 0, { id: b.id }); }); celebQ.push({ type: 'badge', list: fresh }); changed = true; }
    // ガチャ シーズン2 の解放（シーズン1 の UR 以外がそろった時。1回だけ）
    if (s2Open() && !S.s2) { S.s2 = t; changed = true; celebQ.push({ type: 's2' }); logEvent('season2', 'ガチャ シーズン2 解放', '', 0, { kinds: own1(), pulls: S.pulls }); }
    if (s3Open() && !S.s3) { S.s3 = t; changed = true; celebQ.push({ type: 's3' }); logEvent('season3', 'ガチャ シーズン3 解放', '', 0, { kinds: own1() + own2(), pulls: S.pulls }); }
    if (s4Open() && !S.s4) { S.s4 = t; changed = true; celebQ.push({ type: 's4' }); logEvent('season4', 'ガチャ シーズン4 解放', '', 0, { kinds: own1() + own2() + own3(), pulls: S.pulls }); }
    if (changed) save();
    if (celebQ.length) { clearTimeout(celebTimer); celebTimer = setTimeout(showCelebs, 700); }
  }
  async function showCelebs() {
    if (document.querySelector('.ov')) { celebTimer = setTimeout(showCelebs, 1500); return; }
    const x = celebQ.shift(); if (!x) return;
    sfx.fanfare(); confetti(160);
    if (x.type === 'chal') {
      await overlay(`<div class="stamp">挑戦状<br>クリア</div><div class="lvup-name" style="font-size:22px;margin-top:12px">📜 ${esc(x.c.text)}</div>
        <div class="coach-mini" style="max-width:340px">${coachFace('fire')}<span>${esc(pick(['さすがだ！ 明日の挑戦状も楽しみにしてろよ', 'ナイス！ その集中力、本物だ 🔥', 'やりきったな！ これがエースの1日だ']))}</span></div>
        <div class="note">挑戦状クリア 通算 ${S.chal}回</div>`, { lockMs: 1000, cls: 'solid' });
    } else if (x.type === 's4') {
      await overlay(`<div class="lvup-title rainbow" style="font-size:38px">新シリーズ解放！</div><div class="lvup-rank">🏀🗣️</div>
        <div class="lvup-name" style="font-size:22px">${esc(CARDS4_NAME)}</div>
        <div class="badge-d">試合で使う 英語のかけ声カード ${CARDS4.length}種が ガチャに登場！<br>トレードでも まだ持っていないシーズン4 のカードがもらえるよ</div>
        <div class="note" style="margin-top:10px">シーズン1 の UR は、これからもガチャで出るよ 👑</div>`, { lockMs: 1200, cls: 'solid' });
    } else if (x.type === 's3') {
      await overlay(`<div class="lvup-title rainbow" style="font-size:38px">新シリーズ解放！</div><div class="lvup-rank">🏀🗾</div>
        <div class="lvup-name" style="font-size:22px">${esc(CARDS3_NAME)}</div>
        <div class="badge-d">新しいカード ${CARDS3.length}種が ガチャに登場！<br>トレードでも まだ持っていないシーズン3 のカードがもらえるよ</div>
        <div class="note" style="margin-top:10px">シーズン1 の UR は、これからもガチャで出るよ 👑</div>`, { lockMs: 1200, cls: 'solid' });
    } else if (x.type === 's2') {
      await overlay(`<div class="lvup-title rainbow" style="font-size:38px">新シリーズ解放！</div><div class="lvup-rank">🏀✨</div>
        <div class="lvup-name" style="font-size:22px">${esc(CARDS2_NAME)}</div>
        <div class="badge-d">新しいカード ${CARDS2.length}種が ガチャに登場！<br>トレードでも まだ持っていないシーズン2 のカードがもらえるよ</div>
        <div class="note" style="margin-top:10px">シーズン1 の UR は、これからもガチャで出るよ 👑</div>`, { lockMs: 1200, cls: 'solid' });
    } else {
      const one = x.list.length === 1;
      await overlay(`<div class="lvup-title" style="font-size:40px">BADGE GET!</div>
        ${one ? `<div class="badge-big">${x.list[0].e}</div><div class="lvup-name" style="font-size:24px">${esc(x.list[0].name)}</div><div class="badge-d">${esc(x.list[0].d)}</div>`
          : `<div class="badge-list">${x.list.map((b) => `<div><span>${b.e}</span>${esc(b.name)}</div>`).join('')}</div><div class="badge-d">バッジを ${x.list.length}個 ゲット！</div>`}
        <div class="note" style="margin-top:10px">ランク表でバッジを全部見られるよ（${Object.keys(S.badges).length}/${BADGES.length}）</div>`, { lockMs: 1000, cls: 'solid' });
    }
    render();
    if (celebQ.length) celebTimer = setTimeout(showCelebs, 500);
  }
  // ---------- コーチ（キャラクターが吹き出しで話す） ----------
  function coachSvg(mood = 'happy') {
    const eyes = mood === 'wink' ? '<path d="M37 47 q5 -5 10 0" stroke="#3a1a05" stroke-width="3.5" fill="none" stroke-linecap="round"/><circle cx="68" cy="47" r="5" fill="#3a1a05"/>'
      : mood === 'think' ? '<circle cx="42" cy="49" r="4.5" fill="#3a1a05"/><circle cx="68" cy="49" r="4.5" fill="#3a1a05"/><path d="M35 39 q7 -6 14 -2 M61 36 q7 -4 14 1" stroke="#3a1a05" stroke-width="3" fill="none" stroke-linecap="round"/>'
      : '<circle cx="42" cy="47" r="5" fill="#3a1a05"/><circle cx="68" cy="47" r="5" fill="#3a1a05"/><circle cx="44" cy="45" r="1.6" fill="#fff"/><circle cx="70" cy="45" r="1.6" fill="#fff"/>';
    const mouth = mood === 'think' ? '<path d="M46 66 q9 -4 18 0" stroke="#3a1a05" stroke-width="3.5" fill="none" stroke-linecap="round"/>'
      : mood === 'fire' ? '<path d="M42 60 q13 16 26 0 z" fill="#3a1a05"/><path d="M48 64 q7 6 14 0" fill="#ff6b6b"/>'
      : '<path d="M43 61 q12 11 24 0" stroke="#3a1a05" stroke-width="3.5" fill="none" stroke-linecap="round"/>';
    return `<svg class="coach-svg" viewBox="0 0 110 110" aria-hidden="true">
      <circle cx="55" cy="58" r="44" fill="#ff7a1a"/><circle cx="55" cy="58" r="44" fill="url(#cg)"/>
      <defs><radialGradient id="cg" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffb066" stop-opacity=".9"/><stop offset="1" stop-color="#c2410c" stop-opacity="0"/></radialGradient></defs>
      <path d="M11 58 h88 M55 14 v88 M24 26 q22 32 0 64 M86 26 q-22 32 0 64" stroke="#7a2a05" stroke-width="2.4" fill="none" opacity=".55"/>
      <rect x="14" y="22" width="82" height="11" rx="5.5" fill="#22d3ee"/><rect x="14" y="26" width="82" height="3" fill="#fff" opacity=".7"/>
      <ellipse cx="33" cy="60" rx="6" ry="4" fill="#ff3d7f" opacity=".45"/><ellipse cx="77" cy="60" rx="6" ry="4" fill="#ff3d7f" opacity=".45"/>
      ${eyes}${mouth}
      <path d="M90 74 l12 8" stroke="#ffd400" stroke-width="3"/><circle cx="104" cy="84" r="5" fill="#ffd400"/>
    </svg>`;
  }
  // コーチの絵（data.js の COACH.img があればアニメの絵、読み込めない時はいつものボールのキャラ）
  function coachFace(mood = 'happy') {
    if (!COACH.img) return coachSvg(mood);
    return `<i class="coach-face"><img class="coach-img" src="${esc(COACH.img)}" alt="" onerror="this.parentNode.classList.add('noimg')">${coachSvg(mood)}</i>`;
  }
  const fillLine = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m));
  let coachIdx = 0;
  function coachCandidates() {
    const t = todayStr(); const d = S.days[t] || { m: [], pts: 0 };
    const st = streak(); const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', hour: 'numeric', hour12: false }).format(new Date())) % 24;
    const left = ALLOWANCE.bigWinMissions - stdCount(d);
    const wb = weekBigs(t); const idx = (new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7;
    const mvpLeft = ALLOWANCE.mvpDays - wb; const bigToday = stdCount(d) >= ALLOWANCE.bigWinMissions;
    const winLeft = RIVAL.score + 1 - (d.pts || 0);
    const best = bestStreak(); const weekend = idx >= 5;
    const owned = own1(); const ms = COLLECTION_MILESTONES.find((m) => m > owned);
    const vw = PAST_FORMS.filter((w) => S.weak.past[w[0]]).length + THIRD_FORMS.filter((w) => S.weak.third[w[0]]).length;
    const v = { rush: RUSH.sec, name: S.nick || 'キミ', streak: st, next: st + 1, left, weak: weakTotal(), days: S.test.date ? diffDays(t, S.test.date) : '', min: timerMin(), wb, mvpLeft, mvp: ALLOWANCE.mvp, winLeft, best, vw, tk: S.tickets, ms, colLeft: ms ? ms - owned : 0, ekDays: ekLeft(), ekMock: (ekMockDue() || {}).name || '', ekReward: EIKEN.reward };
    const pl = planFor(t); const pp = planProgress();
    v.plan = pl.name; v.tmr = planFor(addDays(t, 1)).name;
    if (pl.test != null) v.days = pl.test;
    const L = COACH_LINES; const out = [];
    const add = (k, mood) => (L[k] || []).forEach((s) => out.push({ text: fillLine(s, v), mood }));
    if (S.timer) add('timer', 'happy');
    const needMin = minRuleOn(t) && !played(t) && d.pts > 0;
    v.minLeft = Math.max(1, Math.ceil((MIN_SEC - studySec(d)) / 60));
    if (needMin && !S.timer) add('needMin', 'think');
    // 連続が切れた日（今日はまだ0本）：ベスト記録を見せて、今日を「新しい1日目」にする
    const broke = !played(t) && st === 0 && best >= 3;
    if (broke) add('restart', 'fire');
    // 2026-12-16：英検のメニューが残っている日は、英検をいちばん先に言う
    const ekFirstNow = v.ekDays > 1 && (!S.ek.scout || ekMenuLeft().length);
    if (ekFirstNow) add(S.ek.scout ? 'ekMenu' : 'ekScout', 'fire');
    // 今日の教科（曜日割）。まず何をやるかを言い切る。3本終わったら明日の教科を予告
    if (pp.all) add('dayDone', 'fire');
    else if (pl.test != null) add('testMode', 'think');
    else if (!pp.done) add('dayStart', 'fire');
    // 英検（本番まで）。今日のメニューが残っていれば先に言う
    if (v.ekDays === 0) add('ekToday', 'fire');
    else if (v.ekDays === 1) add('ekEve', 'wink');
    else if (v.ekDays > 1) {
      if (ekFirstNow) { /* 上で言った */ }
      else if (v.ekMock) add('ekMock', 'think');
      else if (v.ekDays <= 14) add('ekFinal', 'wink');
    }
    // 週間MVPが今週ねらえる時は、いちばん先に言う（あと1〜2日・今日はまだ BIG WIN していない）
    if (ALLOWANCE.on !== false && ALLOWANCE.mvp && !bigToday && mvpLeft >= 1 && mvpLeft <= 2 && mvpLeft <= 7 - idx) add('mvpNear', 'fire');
    // 平日で、週間MVPが金曜までの BIG WIN だけで届く時（あと3〜5日）
    if (ALLOWANCE.on !== false && ALLOWANCE.mvp && !bigToday && idx <= 4 && mvpLeft >= 3 && mvpLeft <= 5 - idx) add('mvpWeek', 'fire');
    // 日曜は記録が切れやすい（10/18・10/25・11/1）ので、短いラッシュ1回を先にすすめる
    if (idx === 6 && !played(t)) add('sunday', 'fire');
    // 土日は記録が落ちやすいので、紙の勉強がまだなら先に言う
    if (weekend && !paperDone(d)) add('weekend', 'wink');
    if (ALLOWANCE.on !== false && ALLOWANCE.mvp && mvpLeft <= 0 && bigToday) add('mvpDone', 'fire');
    // 紙の勉強はできていて、点だけ足りない時
    if (paperDone(d) && !d.win && winLeft > 0) add('nearWin', 'wink');
    if (d.pts > 0 && !paperDone(d)) add('gameOnly', 'think');
    if (played(t) && !(d.qk || []).includes('qa:' + FOCUS_SUBJECT)) add('socialToday', 'think');
    if (played(t) && !(d.qk || []).includes('speak')) add('speakNotYet', 'wink');
    if (stdCount(d) >= ALLOWANCE.bigWinMissions) add('bigDone', 'fire');
    else if (left > 0 && left <= 2 && stdCount(d) > 0) add('nearBig', 'fire');
    if (!played(t)) { if (!broke && !needMin) add('notYet', 'think'); }
    else if (d.win) add('winDone', 'wink');
    if (STREAK_BONUS[st] || [3, 5, 7, 10, 14, 21, 30, 50, 100].includes(st)) add('streakUp', 'fire');
    if (v.weak >= 5) add('weak', 'think');
    const rushLeft = (d.rush || 0) < RUSH.rounds;
    if (rushLeft && vw >= 3 && !playedToday('rush:verb')) add('rushVerb', 'fire');
    if (vw >= 3) add('verbTip', 'think');
    if (rushLeft && qaSubjects().includes('数学') && !playedToday('qa:数学') && !playedToday('rush:qa:数学')) add('mathGoal', 'think');
    // チケットが残っている時は、コレクションの次の節目までの残りを見せる
    if (S.tickets > 0 && ms) add('gacha', 'wink');
    if (!(d.m || []).includes('kanji') && S.missions.some((m) => m.id === 'kanji') && !playedToday('kwrite')) add('kwrite', 'wink');
    if (v.days !== '' && v.days > 0 && v.days <= 21) add('test', 'think');
    if (S.lastCheer && diffDays(S.lastCheer.date, t) <= 1) add('cheer', 'wink');
    if (!pp.all && played(t) && (h >= 20 || h < 5)) add('tomorrow', 'happy');
    add(h >= 5 && h < 11 ? 'morning' : h < 17 && h >= 11 ? 'day' : h >= 17 && h < 21 ? 'evening' : 'late', 'happy');
    add('tips', 'wink');
    return out;
  }
  function coachBox() {
    const c = coachCandidates(); if (!c.length) return '';
    // いちばん大事なひとことから。タップするたびに次のひとこと
    const x = c[coachIdx % c.length];
    return `<button class="coach-box" data-act="coach"><span class="coach-av">${coachFace(x.mood)}</span>
      <span class="coach-bub"><span class="coach-nm">${esc(COACH.role)} ${esc(COACH.name)}</span>${esc(x.text)}<span class="coach-more">タップで次のひとこと ›</span></span></button>`;
  }
  function coachQuizLine(perfect, ok, n) {
    const k = perfect ? 'quizPerfect' : n && ok / n >= 0.7 ? 'quizGood' : 'quizLow';
    return `<div class="coach-mini">${coachFace(perfect ? 'fire' : k === 'quizGood' ? 'wink' : 'think')}<span>${esc(pick(COACH_LINES[k] || ['ナイスゲーム！']))}</span></div>`;
  }
  const stdCount = (d) => ((d && d.m) || []).filter((id) => ALLOWANCE.stdMissions.includes(id)).length;
  function bigProgress(d) {
    const n = stdCount(d); const A = ALLOWANCE;
    return n >= A.bigWinMissions ? `🔥 BIG WIN 達成！ +${A.bigWin}円` : `基本 <b class="bp">${n}/${A.bigWinMissions}本</b> → BIG WIN +${A.bigWin}円`;
  }
  const weakTotal = () => weakPool().length;
  function weakCall() {
    const n = weakTotal();
    if (n < 3) return '';
    const done = (S.days[todayStr()] || {}).wkt;
    return `<button class="weakcall" data-act="quiz" data-kind="weak"><span class="wc-e">🎯</span><span class="wc-t"><b>苦手つぶし ${n}問 たまってるよ</b><br>${WEAK_SET}問で1セット。${done ? '今日のボーナスはゲットずみ ✓' : n >= WEAK_BONUS_MIN ? `${WEAK_SET}問ぜんぶ正解で 🎟️ +1（1日1回）` : `「今日やる苦手」で書いて3回正解すると卒業だよ`}</span><span class="wc-a">›</span></button>`;
  }
  // ゲームだけで紙の勉強がまだの日に出す一押し
  function paperNudge() {
    const d = S.days[todayStr()];
    if (!d || d.pts <= 0 || paperDone(d)) return '';
    return `<div class="nudge">✍️ 今日はまだ紙の勉強が0本。<b>ミッション1本</b>（または⏱タイマー${TIMER.winMin}分）で今日も <b>WIN</b> → 🎟️！<button class="btn" data-q="home" data-tab="home">ミッションへ ›</button></div>`;
  }
  function qaSubjects() { return [...new Set(BANK.qa.map((x) => x.s))]; }
  function viewGame() {
    const weakN = weakTotal();
    const best = (k, n = QUIZ_LEN) => (S.best[k] != null ? `ベスト ${S.best[k]}/${n}` : 'NEW');
    const tile = (k, cls, sub) => `<button class="tile ${cls}" data-act="quiz" data-kind="${esc(k)}"><span class="t-e">${kindIcon(k)}</span><span class="t-n">${esc(quizName(k))}</span><span class="t-b">${sub}</span></button>`;
    const qaTiles = qaSubjects().map((s, i) => tile('qa:' + s, i % 2 ? 'gc-qa2' : 'gc-qa', best('qa:' + s))).join('');
    const speakCard = `<button class="speakcard" data-act="speak"><span class="sp-e">🎤</span><span class="sp-t"><b>スピーキング</b><small>お手本を聞いて、英語で話そう ・ 5問</small></span><span class="sp-b">${best('speak', SPEAK_LEN)}</span></button>`;
    // 今日の教科のゲームだけを上に。ほかは下にたたむ（2026-11-08 曜日割）
    const pl = planFor(todayStr());
    const GC = { speak: 'gc-listen', listen: 'gc-listen', spell: 'gc-spell', plural: 'gc-plural', verb: 'gc-verb', kanji: 'gc-kanji', kwrite: 'gc-kanji', swrite: 'gc-kanji', weak: 'gc-weak', challenge: 'gc-challenge' };
    const todayTiles = subjectGames(pl.sub).map((k) => `<button class="tile ${GC[k] || (k.startsWith('rush:') ? 'gc-rush' : 'gc-qa')}" data-act="${k === 'kwrite' || k === 'swrite' ? 'quiz' : 'omakase'}" data-kind="${esc(k)}"><span class="t-e">${kindIcon(k)}</span><span class="t-n">${esc(quizName(k))}</span><span class="t-b">${playedToday(k) ? '✓ 今日やった' : k === 'weak' ? `👾 苦手 ${weakN}問` : S.best[k] != null ? `ベスト ${S.best[k]}` : 'NEW'}</span></button>`).join('');
    return header() + paperNudge() + ekCard() + `
      <div class="sec-title"><h2>${pl.e} 今日は ${esc(pl.name)}</h2><span>まずはここから</span></div>
      <div class="tiles">${todayTiles}</div>
      ${writeTiles()}
      <details class="more-box more-games"><summary>ほかの教科のゲーム<small>いつでもOK・点数は同じ</small></summary>
      ${speakCard}
      <div class="sec-title"><h2>⚡ ${RUSH.sec}秒ラッシュ</h2><span>2択をどんどん</span></div>
      <div class="rush-tiles">${rushTiles()}</div>
      <div class="sec-title"><h2>ゲームをえらぶ</h2><span>1問 1P</span></div>
      <div class="tiles">
        ${tile('listen', 'gc-listen', best('listen'))}
        ${tile('challenge', 'gc-challenge', `全問正解 +${ALLOWANCE.perfect}円`)}
        ${tile('weak', 'gc-weak', `👾 ボス戦 ・ 苦手 ${weakN}問`)}
        ${tile('spell', 'gc-spell', best('spell'))}
        ${tile('plural', 'gc-plural', best('plural'))}
        ${tile('verb', 'gc-verb', S.best.verb != null ? best('verb') : 'NEW ・ 4択で練習')}
        ${tile('third', 'gc-verb', S.best.third != null ? best('third') : 'NEW ・ 書いて練習')}
        ${tile('kanji', 'gc-kanji', best('kanji'))}
        ${tile('kwrite', 'gc-kanji', '紙に書く ・ 漢字ミッション')}
        ${tile('swrite', 'gc-kanji', '紙に書く ・ 社会の言葉を漢字で')}
        ${qaTiles}
      </div></details>
      <p class="note" style="margin-top:14px">全問正解で +2P ＆ 🎟️（1日2枚まで）。今日の WIN には紙のミッション1本か ⏱タイマー10分が必要だよ ✍️</p>`;
  }
  // ---------- 社会まとめ（data.js の SOC_SUMMARY・2026-11-21） ----------
  function socSumOn() { return typeof SOC_SUMMARY !== 'undefined' && todayStr() <= SOC_SUMMARY.until; }
  function openSocSum() {
    if (typeof SOC_SUMMARY === 'undefined') return;
    const d = day(); if (!d.socsum) { d.socsum = 1; save(); }
    const sec = (x) => `<div class="ss-sec"><h4>${x.e} ${esc(x.h)}</h4>${x.rows ? x.rows.map((r) => `<div class="ss-row"><b>${esc(r[0])}</b><span>${esc(r[1])}</span></div>`).join('') : ''}${x.table ? `<div class="ss-tw"><table class="ss-t">${x.table.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('')}</table></div>` : ''}${x.note ? `<div class="ss-note">💡 ${esc(x.note)}</div>` : ''}</div>`;
    return overlay(`<div class="tut ss"><div class="tut-t">📖 ${esc(SOC_SUMMARY.title)}</div>
      <div class="coach-mini" style="margin:0 0 10px">${coachFace('wink')}<span>社会は「流れ」と「なぜ？」で覚えると一気にラクになるぞ。3分で読んでから一問一答だ！</span></div>
      ${SOC_SUMMARY.sections.map(sec).join('')}
      <button class="btn big" style="width:100%;margin-top:12px" data-ss="go">🗾 社会の一問一答へ ▶</button>
      <button class="btn ghost" style="width:100%;margin-top:8px" data-ss="close">とじる</button></div>`, {
      closeOnTap: false, cls: 'solid scroll',
      onMount: (o, close) => { o.addEventListener('click', (e) => { const b = e.target.closest('[data-ss]'); if (!b) return; sfx.tap(); close(); if (b.dataset.ss === 'go') startQuiz('qa:社会'); else render(); }); },
    });
  }
  // ---------- ストーリー（2026-12-18 Daisuke「ワクワク楽しく覚えやすく」「小ネタ大事」・data.js の HIST_STORIES / SUBJ_STORIES） ----------
  // 「だれが困った → どうした → どうなった」を1話3分で。先を予想するクイズと小ネタクイズつき。
  // 英検の今日のメニューが終わったあとのおまけ。点・チケット・おこづかいは増やさない（読んでいる時間はほかの練習と同じく勉強時間に入る）
  const storyOn = () => typeof HIST_STORIES !== 'undefined' && HIST_STORIES.length > 0;
  const subjStories = () => (typeof SUBJ_STORIES !== 'undefined' ? SUBJ_STORIES : []);
  function hsState() { if (!S.hs || typeof S.hs !== 'object') S.hs = { done: {} }; if (!S.hs.done) S.hs.done = {}; return S.hs; }
  function histNext() {
    const d = hsState().done;
    return HIST_STORIES.find((x) => !d[x.id]) || HIST_STORIES.slice().sort((a, b) => (d[a.id] < d[b.id] ? -1 : d[a.id] > d[b.id] ? 1 : 0))[0];
  }
  // ---------- 目指す姿（2026-12-22）：書いた姿から逆算して「きょうの1歩」を見せる。点・おこづかいは変えない ----------
  const md = (ds) => `${+ds.slice(5, 7)}/${+ds.slice(8, 10)}`;
  function dreamSteps() {
    const t = todayStr(); const steps = [];
    const menuLeft = ekFirstOn();
    steps.push({ ic: '🏀', t: menuLeft ? '英検のきょうのメニュー（約7分）' : 'きょうのミッション', w: 'きょう', now: true });
    const nx = (typeof EK_PAST_PLAN !== 'undefined' ? EK_PAST_PLAN : []).find((p) => p.from >= t && !ekPastDone(p.id));
    if (nx) steps.push({ ic: '📝', t: `公式の過去問 ${EK_PAST_PLAN.indexOf(nx) + 1}回目`, w: md(nx.from) });
    const left = ekLeft();
    if (left >= 0) steps.push({ ic: '🎯', t: `${EIKEN.name} 本番`, w: `${md(EIKEN.date)}（${left ? `あと${left}日` : 'きょう！'}）` });
    if (S.dream.next) steps.push({ ic: '💬', t: S.dream.next, w: 'つぎの目標' });
    steps.push({ ic: '🌟', t: S.dream.text, w: '目指す姿' });
    return steps;
  }
  function dreamCard() {
    if (!S.dream || !S.dream.text) {
      return `<button class="dr-empty" data-act="dream">🌟 <b>目指す姿</b>を書こう <small>どんな人になりたい？ おうちの人といっしょに ✏️</small></button>`;
    }
    const stepDone = ekFirstOn() ? false : (day().m || []).length > 0 || (ekLeft() >= 1 && ekMenuLeft().length === 0);
    return `<div class="dr-card"><div class="dr-h">🌟 わたしの目指す姿<button class="dr-edit" data-act="dream" aria-label="書きかえる">✏️</button></div>
      <div class="dr-big">${esc(S.dream.text)}</div>
      <ul class="dr-ladder">${dreamSteps().map((x) => `<li class="${x.now ? 'now' : ''}"><i>${x.ic}</i><b>${esc(x.t)}</b><small>${esc(x.w)}</small></li>`).join('')}</ul>
      <div class="dr-near">${stepDone ? '✅ きょうの1歩、できたね！ 目指す姿に近づいたよ' : '👣 きょうのメニューをやると、目指す姿に <b>1歩</b> 近づくよ'}</div></div>`;
  }
  function editDream() {
    const t = prompt('目指す姿を書こう（例：英語で、海外の友だちとバスケの話ができる人）', S.dream.text || '');
    if (t === null) return;
    const n = prompt('目指す姿までの「つぎの目標」があれば（なくてもOK・例：春に海外の子とオンラインで話す）', S.dream.next || '');
    S.dream = { text: String(t).trim().slice(0, 60), next: n === null ? (S.dream.next || '') : String(n).trim().slice(0, 40) };
    save(); logEvent('dream', S.dream.text ? '目指す姿を書いた' : '目指す姿を消した', '', 0, {});
    toast(S.dream.text ? '🌟 目指す姿をセットしたよ！' : '目指す姿を消したよ'); render();
  }
  // ---------- 今日は何が出るかな（2026-12-22）：日付で1つ。答えても点・チケット・おこづかいは変わらない ----------
  function funToday() {
    const t = todayStr(); const k = t.slice(5);
    if (DAILY_FUN.byDate[k]) return DAILY_FUN.byDate[k];
    const n = Math.floor(Date.parse(t + 'T00:00:00Z') / 864e5);
    return DAILY_FUN.pool[((n % DAILY_FUN.pool.length) + DAILY_FUN.pool.length) % DAILY_FUN.pool.length];
  }
  function funCard() {
    if (typeof DAILY_FUN === 'undefined') return '';
    const f = funToday(); const pick = (S.fun || {})[todayStr()];
    const opts = f.o.map((x, i) => {
      const cls = pick == null ? '' : x === f.a ? 'ok' : i === pick ? 'ng' : 'dim';
      return `<button class="fn-o ${cls}" data-act="fun" data-i="${i}"${pick == null ? '' : ' disabled'}>${esc(x)}</button>`;
    }).join('');
    const res = pick == null ? '' : `<div class="fn-m">${f.o[pick] === f.a ? '⭕ 正解！' : `正解は <b>${esc(f.a)}</b>。`} ${esc(f.m)}</div>`;
    return `<div class="fn-card"><div class="fn-t">🎁 今日は何が出るかな？</div><div class="fn-h">${esc(f.h)}</div><div class="fn-q">${esc(f.q)}</div><div class="fn-os">${opts}</div>${res}</div>`;
  }
  function answerFun(i) {
    const t = todayStr(); S.fun = S.fun || {}; if (S.fun[t] != null) return;
    const f = funToday(); S.fun[t] = i; const ok = f.o[i] === f.a;
    for (const k of Object.keys(S.fun)) if (diffDays(k, t) > 40) delete S.fun[k]; // 古い答えは消す（記録が大きくならないように）
    save(); if (ok) { sfx.fanfare && sfx.fanfare(); } else { sfx.tap(); }
    logEvent('fun', `今日は何が出るかな：${f.q}`, '', 0, { ok }); render();
  }
  function histCall() {
    if (!storyOn() || ekFirstOn()) return '';
    const st = histNext(); const n = HIST_STORIES.indexOf(st) + 1; const d = hsState().done;
    const got = HIST_STORIES.filter((x) => d[x.id]).length;
    const chips = subjStories().map((x) => `<button class="hs-chip${d[x.id] ? ' done' : ''}" data-act="story" data-id="${x.id}">${x.e} ${esc(x.subj)}</button>`).join('');
    return `<div class="hs-call"><button class="hs-main" data-act="story" data-id="${st.id}"><span class="hs-e">📜</span><span class="hs-t"><b>${day().hs ? 'もう1話！' : '今日の'}歴史ストーリー 第${n}話</b><small>${st.e} ${esc(st.title)}</small><small class="hs-sub">約3分・おまけ ・ ${got}/${HIST_STORIES.length}話クリア</small></span><span class="gc-a">›</span></button>
      ${chips ? `<div class="hs-chips"><small>ほかの教科もお試し</small>${chips}</div>` : ''}</div>`;
  }
  // 日本語の読み上げ（2026-12-20）: 歴史ストーリーの文に「🔊 読む」。声は AIの声（chibi-tts）、だめなときはスマホの声（tts/tts.js）。
  // 点・チケット・おこづかい・記録は変えない。英検の英語は今までどおりスマホの英語の声。
  function ttsOn() {
    try { return typeof HoopTTS !== 'undefined' && HoopTTS.canSpeak(); } catch (e) { return false; }
  }
  const ttsBtn = () => (ttsOn() ? '<button class="hs-say" data-hs="say" aria-label="読み上げる">🔊 読む</button>' : '');
  function openStory(id) {
    if (!storyOn()) return;
    const st = HIST_STORIES.concat(subjStories()).find((x) => x.id === id); if (!st) return;
    const idx = HIST_STORIES.indexOf(st); const hs = hsState();
    const beats = [];
    if (st.hook) beats.push({ t: 'hook', e: st.e, s: st.hook });
    // 前の話の小ネタを、思い出しクイズで最初に（思い出すときの手がかりを育てる）
    if (idx > 0 && hs.done[HIST_STORIES[idx - 1].id]) { const pv = HIST_STORIES[idx - 1]; const nq = pv.s.find((b) => b.neta && b.t === 'q'); if (nq) beats.push({ ...nq, recall: pv.title }); }
    beats.push(...st.s);
    let i = 0; let answered = false; let right = 0; let asked = 0; let finished = false;
    const label = esc(st.subj || '歴史') + ' ・ ' + esc(st.era) + (st.yr ? ' ・ ' + esc(st.yr) : '');
    const head = () => `<div class="hs-head"><span class="hs-era">${label}</span><div class="hs-title">${st.e} ${esc(st.title)}</div>
      <div class="hs-dots">${beats.map((_, k) => `<i class="${k < i ? 'on' : k === i ? 'now' : ''}"></i>`).join('')}<i class="${i >= beats.length ? 'now' : ''}">🏁</i></div></div>`;
    const nextBtn = (txt) => `<button class="btn big hs-next" data-hs="next">${txt || 'つぎへ ▶'}</button>`;
    let opts = [];
    const beatHtml = (b) => {
      if (b.t === 'hook') return `<div class="hs-card hs-hook"><div class="hs-big">${b.e}</div><p>${esc(b.s)}</p>${ttsBtn()}</div>${nextBtn('はじめる ▶')}`;
      if (b.t === 'say' || b.t === 'neta') return `<div class="hs-card${b.t === 'neta' ? ' hs-neta' : ''}">${b.t === 'neta' ? '<div class="hs-tag">💡 小ネタ</div>' : ''}<div class="hs-big">${b.e}</div><p>${esc(b.s)}</p>${ttsBtn()}</div>${nextBtn()}`;
      const tag = b.recall ? `🔁 前の話「${esc(b.recall)}」の小ネタ、おぼえてる？` : b.neta ? '💡 小ネタクイズ' : '🤔 どうなった？ 予想してみよう';
      return `<div class="hs-card hs-q"><div class="hs-tag">${tag}</div><p class="hs-qs">${esc(b.s)}</p>${ttsBtn()}
        <div class="hs-opts">${opts.map((o, k) => `<button class="hs-opt" data-hs="ans" data-k="${k}">${esc(o)}</button>`).join('')}</div><div class="hs-res"></div></div>`;
    };
    const endHtml = () => {
      const nx = idx >= 0 ? HIST_STORIES[idx + 1] : null;
      return `<div class="hs-card hs-end"><div class="hs-tag">🏁 ${idx >= 0 ? `第${idx + 1}話 クリア！` : 'クリア！'}　クイズ ${right}/${asked}</div>
        <div class="hs-ft">この話の「流れ」</div>
        <div class="hs-flow">${st.flow.map((f) => `<div class="hs-step">${esc(f)}</div>`).join('<div class="hs-arrow">↓</div>')}</div>
        <div class="hs-keys">${st.key.map((k) => `<span>${esc(k)}</span>`).join('')}</div>
        ${nx ? `<div class="hs-teaser">📜 次回 第${idx + 2}話：${esc(st.next || nx.title)}</div>` : ''}</div>
        <div class="coach-mini" style="margin:8px 0">${coachFace('wink')}<span>${asked && right === asked ? 'パーフェクト！ 流れで覚えると、テストで思い出せるぞ。' : (idx >= 0 ? '名前より先に「だれが何に困ったか」を思い出すのがコツだ！' : '小ネタから思い出すと、答えがスルッと出てくるぞ。')}</span></div>
        <button class="btn big hs-next" data-hs="close">とじる</button>`;
    };
    const finish = () => {
      if (finished) return; finished = true;
      hs.done[st.id] = todayStr();
      const d = day(); d.hs = (d.hs || 0) + 1; save();
      logEvent('story', st.title, ['歴史', '地理'].includes(st.subj || '歴史') ? '社会' : st.subj, 0, { id: st.id, right, asked });
      sfx.ok(); confetti(30);
    };
    overlay(`<div class="tut hs-box"></div>`, {
      closeOnTap: false, cls: 'hs solid',
      onMount: (o, close) => {
        const box = o.querySelector('.hs-box');
        const draw = () => {
          if (i >= beats.length) { finish(); box.innerHTML = head() + endHtml(); }
          else { const b = beats[i]; answered = false; if (b.t === 'q') opts = shuffle(b.c); box.innerHTML = head() + beatHtml(b) + `<button class="btn ghost hs-quit" data-hs="close">あとで</button>`; }
          o.scrollTop = 0;
        };
        o.addEventListener('click', (e) => {
          const t = e.target.closest('[data-hs]'); if (!t) return;
          const k = t.dataset.hs;
          if (k === 'say') {
            const b = beats[i]; if (!b || typeof HoopTTS === 'undefined') return;
            t.disabled = true; t.textContent = '🔊 じゅんび中…';
            HoopTTS.sayJa(b.s, { voice: 'yamato' }).catch(() => 'none').then((by) => { t.textContent = by === 'none' ? '🔇 読めなかった' : '🔊 もう一回'; t.disabled = false; });
            return;
          }
          if (typeof HoopTTS !== 'undefined' && (k === 'close' || k === 'next')) HoopTTS.stopAll();
          if (k === 'close') { sfx.tap(); close(); render(); return; }
          if (k === 'next') { sfx.tap(); i++; draw(); return; }
          if (k === 'ans' && !answered) {
            answered = true; const b = beats[i]; const pick = opts[+t.dataset.k]; const ok = pick === b.c[0];
            asked++; if (ok) { right++; sfx.ok(); } else { sfx.ng(); buzz(30); }
            box.querySelectorAll('.hs-opt').forEach((x) => { const o2 = opts[+x.dataset.k]; x.disabled = true; if (o2 === b.c[0]) x.classList.add('ok'); else if (x === t) x.classList.add('ng'); });
            box.querySelector('.hs-res').innerHTML = `<div class="hs-ok ${ok ? 'good' : 'bad'}">${ok ? '⭕ 正解！' : `❌ 正解は「${esc(b.c[0])}」`}<br>${esc(b.ok)}</div>${nextBtn()}`;
          }
        });
        draw();
      },
    });
  }
  function phaseOf(left) { return left == null ? null : ROADMAP.findIndex((p) => left <= p.from && left >= p.to); }
  function viewTest() {
    const t = todayStr(); const T = S.test;
    const left = T.date ? diffDays(t, T.date) : null;
    const CK = activeChecks();
    const done = CK.filter((c) => T.checks[c.id]).length;
    const groups = [...new Set(CK.map((c) => c.sub))];
    const ph = phaseOf(left);
    const goalRows = ['国語', '数学', '英語', '理科', '社会'].map((s) => {
      const g = S.goals[s] || {};
      return `<div class="goalrow"><span>${s}</span><input class="inp" inputmode="numeric" id="gp-${s}" value="${esc(g.prev || '')}" placeholder="前回"><span class="arrow">→</span><input class="inp goal" inputmode="numeric" id="gg-${s}" value="${esc(g.goal || '')}" placeholder="目標"></div>`;
    }).join('');
    const SUBS5 = ['国語', '数学', '英語', '理科', '社会'];
    const gSum = SUBS5.reduce((n, x) => n + (Number((S.goals[x] || {}).goal) || 0), 0);
    const pSum = SUBS5.reduce((n, x) => n + (Number((S.goals[x] || {}).prev) || 0), 0);
    const gSet = SUBS5.every((x) => (S.goals[x] || {}).goal);
    const target = `<div class="target">
        <div class="tg-l">🎯 家族の目標</div>
        <div class="tg-n">${esc(TEST_TARGET.name)}で <b>5科 ${TEST_TARGET.total}点</b></div>
        ${pSum ? `<div class="tg-s">前回 ${pSum}点 → あと <b>+${Math.max(0, TEST_TARGET.total - pSum)}点</b></div>` : '<div class="tg-s">下の「目標スコア」に前回の点数を入れてね</div>'}
        <div class="tg-bar"><i style="width:${Math.min(100, (pSum / TEST_TARGET.total) * 100)}%"></i><span style="left:${Math.min(100, (gSum / TEST_TARGET.total) * 100)}%"></span></div>
        <div class="tg-s">${gSet ? (gSum >= TEST_TARGET.total ? `✅ 目標の合計 ${gSum}点 — ${TEST_TARGET.total}点プラン完成！` : `目標の合計 ${gSum}点 — あと${TEST_TARGET.total - gSum}点ぶん、どの教科で上げる？`) : '教科ごとの目標を入れて、400点プランを作ろう'}</div>
      </div>`;
    const sched = testSchedule();
    return header() + sched + ekCard() + target + `
      <div class="testhead">
        <div style="font-size:13px;color:var(--sub)">次の試合（テスト）</div>
        <div style="font-family:var(--display);font-weight:800;font-size:22px;margin:4px 0 6px">${esc(T.name)}</div>
        <div class="countdown">${left == null ? '<small>日付が決まったら入れてね ↓</small>' : left > 0 ? `あと ${left}<small>日</small>` : left === 0 ? '<small>今日が本番！ がんばれ！</small>' : '<small>おつかれさま！ 次のテストを登録しよう</small>'}</div>
        ${testPhaseLine()}
        <div class="row" style="margin-top:10px"><input class="inp" id="tname" value="${esc(T.name)}" style="flex:1"><input class="inp" type="date" id="tdate" value="${esc(T.date)}"></div>
        <div class="row" style="margin-top:8px"><button class="btn" data-act="tsave">保存</button><button class="btn ghost" data-act="treset">次のテストにする</button></div>
        <div class="progress"><i style="width:${(done / CK.length) * 100}%"></i></div>
        <div class="note" style="margin-top:6px">準備度 ${done}/${CK.length} ・ チェック1つ 3P</div>
      </div>
      <div class="sec-title"><h2>試合までの作戦</h2><span>${ph != null && ph >= 0 ? '今ここ ▶' : ''}</span></div>
      <div class="roadmap">${ROADMAP.map((p, i) => `<div class="phase ${i === ph ? 'now' : ph != null && ph >= 0 && i < ph ? 'past' : ''}"><div class="pt">${i === ph ? '▶ ' : ''}${esc(p.title)}<span>${p.from >= 999 ? `${p.to}日前まで` : p.to === 0 ? '前日〜当日' : `${p.from}〜${p.to}日前`}</span></div><div class="px">${esc(p.text)}</div></div>`).join('')}</div>
      <div class="sec-title"><h2>目標スコア</h2><span>自分で決めよう</span></div>
      <div class="goals">${goalRows}<div class="note" style="text-align:right;margin:4px 2px">前回 合計 <b>${pSum || '—'}</b> → 目標 合計 <b style="color:var(--yellow)">${gSum || '—'}</b> / ${TEST_TARGET.total}</div><button class="btn" data-act="gsave" style="width:100%;margin-top:8px">目標を保存</button></div>
      <div class="sec-title"><h2>試合前チェック</h2><span>オール5は3つの観点すべてA</span></div>
      ${groups.map((g) => `<div class="subgroup"><h4>${esc(g)}</h4>${CK.filter((c) => c.sub === g).map((c) => `
        <button class="check ${T.checks[c.id] ? 'on' : ''}" data-act="check" data-id="${c.id}"><span class="bx">${T.checks[c.id] ? '✓' : ''}</span><span>${esc(c.label)}</span></button>`).join('')}</div>`).join('')}`;
  }
  // 学校のテスト日程（data.js の TESTS）。終わったテストは出さない。範囲・ポイント・提出物と、その範囲のゲームへの入口
  function testSchedule() {
    if (typeof TESTS === 'undefined') return '';
    const t = todayStr(); const up = TESTS.filter((x) => (x.date2 || x.date) >= t);
    if (!up.length) return '';
    const li = (a) => a.map((x) => `<li>${esc(x)}</li>`).join('');
    return `<div class="sec-title"><h2>🗓 ${esc(TESTS_TITLE)}</h2><span>タップで範囲</span></div>` + up.map((x, i) => {
      const left = diffDays(t, x.date);
      const games = (x.games || []).map(stepInfo).filter(Boolean);
      return `<details class="tcard"${i === 0 ? ' open' : ''}><summary><span class="tc-e">${x.e}</span><span class="tc-n"><b>${esc(x.name)}</b><small>${esc(x.when)}</small></span><span class="tc-d ${left <= 3 ? 'hot' : ''}">${left > 0 ? `あと${left}日` : left === 0 ? '今日！' : '実施中'}</span></summary>
        <div class="tc-b"><h5>範囲</h5><ul>${li(x.range)}</ul><h5>ここを押さえる</h5><ul>${li(x.tips)}</ul>${x.submit && x.submit.length ? `<h5>📮 提出物</h5><ul class="tc-sub">${li(x.submit)}</ul>` : ''}
        ${games.length ? `<div class="tc-go">${games.map((g) => `<button class="tc-btn" ${g.act}>${g.icon} ${esc(g.name)}</button>`).join('')}</div>` : ''}</div></details>`;
    }).join('');
  }
  // ---------- 声（要望・わからない・苦手を伝える） ----------
  let voiceCat = 'dunno';
  let voiceQ = '';
  function coachQuestion() { const n = Math.floor(Date.parse(todayStr() + 'T00:00:00Z') / 86400000); return COACH_QUESTIONS[n % COACH_QUESTIONS.length]; }
  function viewVoice() {
    const cq = coachQuestion();
    const doneToday = !!S.voiceDays[todayStr()];
    const catName = Object.fromEntries(VOICE_CATS.map((c) => [c.id, c.label]));
    const sent = new Set(loadQueue().filter((e) => e.type === 'voice').map((e) => e.detail && e.detail.vid));
    return header() + `
      <div class="coach">
        <div class="coach-l">🏀 コーチから今日の質問</div>
        <div class="coach-q">${esc(cq)}</div>
        <button class="btn" data-act="vanswer">この質問に答える</button>
      </div>
      <div class="sec-title"><h2>おうちの人に伝える</h2><span>${doneToday ? '今日のボーナス獲得ずみ ✓' : '送ると +2P（1日1回）'}</span></div>
      <div class="vbox">
        <div class="chips">${VOICE_CATS.map((c) => `<button class="chip ${c.id === voiceCat ? 'on' : ''}" data-act="vcat" data-id="${c.id}">${c.label}</button>`).join('')}</div>
        <div class="vq ${voiceQ ? '' : 'hidden'}" id="vq">📝 ${esc(voiceQ)} <button data-act="vqclear">✕</button></div>
        <textarea class="inp vtext" id="vtext" maxlength="400" placeholder="例：理科の「力」のところがよくわからない／ゲームに歴史の問題を増やしてほしい"></textarea>
        <div class="row" style="margin-top:8px">
          <button class="btn mic" data-act="vmic" id="vmic">🎤 話して入力</button>
          <button class="btn" data-act="vsend" style="flex:1">送る 📨</button>
        </div>
        <p class="note" style="margin:8px 2px 0">🎤 が使えない時は、キーボードのマイクボタンでも話して入力できるよ。週に1回、声を送るとガチャチケット +1！</p>
      </div>
      ${S.cheerLog.length ? `<div class="sec-title"><h2>おうちからの返事・エール</h2></div>
        <div class="vlist">${S.cheerLog.slice(-10).reverse().map((c) => `<div class="vitem reply"><div class="vm">${esc(c.date.slice(5).replace('-', '/'))} 📣</div>${esc(c.text)}</div>`).join('')}</div>` : ''}
      ${S.voices.length ? `<div class="sec-title"><h2>送った声</h2></div>
        <div class="vlist">${S.voices.slice(-10).reverse().map((v) => `<div class="vitem"><div class="vm">${esc(v.date.slice(5).replace('-', '/'))} ${esc(catName[v.cat] || '')} <span>${sent.has(v.id) ? '送信待ち' : '届いたよ ✓'}</span></div>${v.q ? `<div class="vqq">Q. ${esc(v.q)}</div>` : ''}${esc(v.text)}</div>`).join('')}</div>` : ''}`;
  }
  const extraCards = () => Object.values(S.cards).reduce((a, n) => a + Math.max(0, n - 1), 0);
  function viewGacha() {
    const owned = own1();
    const s2 = s2Open(); const o2 = own2();
    const ccHtml = (list) => list.slice().sort((a, b) => RARITY_ORDER.indexOf(b.r) - RARITY_ORDER.indexOf(a.r)).map((c) => {
      const n = S.cards[c.id] || 0;
      return `<div class="cc r-${c.r} ${n ? '' : 'locked'}"><span class="r">${c.r}</span>${n > 1 ? `<span class="cnt">×${n}</span>` : ''}<div class="e">${c.e}</div><div class="n">${n ? esc(c.name) : '？？？'}</div></div>`;
    }).join('');
    // シーズン2（解放後だけ出す）。コンプリートしてもチケットは増えない（カードの追加だけ）
    const s2Html = s2 ? `<div class="sec-title"><h2>🆕 ${esc(CARDS2_NAME)}</h2><span>${o2}/${CARDS2.length}${o2 >= CARDS2.length ? ' 👑' : ''}</span></div>
      ${S.complete2 ? `<div class="complete-banner">👑 シーズン2 コンプリート！（${esc(S.complete2.slice(5).replace('-', '/'))}）</div>` : `<div class="colgoal">🆕 シーズン2 あと <b class="cg-n">${CARDS2.length - o2}種</b>でコンプリート！</div>`}
      <div class="collection">${ccHtml(CARDS2)}</div>` : '';
    const s3 = s3Open(); const o3 = own3();
    const s3Html = s3 ? `<div class="sec-title"><h2>🆕 ${esc(CARDS3_NAME)}</h2><span>${o3}/${CARDS3.length}${o3 >= CARDS3.length ? ' 👑' : ''}</span></div>
      ${S.complete3 ? `<div class="complete-banner">👑 シーズン3 コンプリート！（${esc(S.complete3.slice(5).replace('-', '/'))}）</div>` : `<div class="colgoal">🆕 シーズン3 あと <b class="cg-n">${CARDS3.length - o3}種</b>でコンプリート！</div>`}
      <div class="collection">${ccHtml(CARDS3)}</div>` : '';
    const s4 = s4Open(); const o4 = own4();
    const s4Html = s4 ? `<div class="sec-title"><h2>🆕 ${esc(CARDS4_NAME)}</h2><span>${o4}/${CARDS4.length}${o4 >= CARDS4.length ? ' 👑' : ''}</span></div>
      ${S.complete4 ? `<div class="complete-banner">👑 シーズン4 コンプリート！（${esc(S.complete4.slice(5).replace('-', '/'))}）</div>` : `<div class="colgoal">🆕 シーズン4 あと <b class="cg-n">${CARDS4.length - o4}種</b>でコンプリート！</div>`}
      <div class="collection">${ccHtml(CARDS4)}</div>` : '';
    const ex = extraCards();
    const canTrade = ex >= TRADE_COST && tradable().length > 0;
    const nextMs = COLLECTION_MILESTONES.find((m) => m > owned);
    const tradeN = Math.min(tradable().length, Math.floor(ex / TRADE_COST));
    // 次の節目（チケットがもらえる種類数）まであと何種か・いまトレードが何回できるか を上に出す
    const goal = nextMs ? `<div class="colgoal">📚 コレクション <b>${owned}/${CARDS.length}</b> → <b>${nextMs}種</b>まで あと <b class="cg-n">${nextMs - owned}種</b>で 🎟️ +1${nextMs >= CARDS.length ? ' ＆ 👑' : ''}
        ${tradeN ? `<small>🔄 いまトレード <b>${tradeN}回</b> できる（まだ持っていないカードが かならずもらえる！）</small>` : ''}</div>` : '';
    return header() + `
      ${S.complete ? `<div class="complete-banner">👑 コンプリート達成！（${esc(S.complete.slice(5).replace('-', '/'))}）<br><small>34種類ぜんぶ集めた殿堂入りプレーヤー</small></div>` : ''}
      ${goal}
      <div class="gacha-machine"><div class="gacha-ball">🏀</div>
        <p>チケット1枚で1回。ダブったら +5XP！</p>
        <button class="btn big" data-act="pull" ${S.tickets > 0 ? '' : 'disabled style="opacity:.4"'}>🎟️ ガチャを回す（残り ${S.tickets}）</button>
        <div class="pity">あと ${Math.max(1, 10 - S.pity)} 回以内に SR 以上 確定！</div></div>
      <div class="trade">
        <div class="tr-t">🔄 トレード <span>ダブり ${ex}枚</span></div>
        <div class="tr-s">ダブり${TRADE_COST}枚で、<b>まだ持っていないカード</b>が1枚もらえる！（レア度はガチャと同じ確率・UR はガチャだけ）</div>
        <button class="btn" data-act="trade" ${canTrade ? '' : 'disabled style="opacity:.4"'}>${owned >= CARDS.length && (!s2 || o2 >= CARDS2.length) && (!s3 || o3 >= CARDS3.length) && (!s4 || o4 >= CARDS4.length) ? 'もう全部持ってる！' : !tradable().length ? '残りは UR だけ！ UR はガチャでしか出ないよ' : canTrade ? `ダブり${TRADE_COST}枚でトレード` : `あと${TRADE_COST - ex}枚ダブったらトレードできる`}</button>
      </div>
      <p class="note" style="margin:12px 2px">チケットのもらい方：今日のWIN ／ ミニゲーム全問正解 ／ 苦手つぶし全問正解 ／ 連続日数ボーナス（3・7・14・21・30日…）／ コレクション${COLLECTION_MILESTONES.join('・')}種 ／ おうちからのエール</p>
      ${s4Html}
      ${s3Html}
      ${s2Html}
      <div class="sec-title"><h2>コレクション${s2 ? '（シーズン1）' : ''}</h2><span>${owned}/${CARDS.length}${nextMs ? `（${nextMs}種で 🎟️${nextMs >= CARDS.length ? ' ＋👑' : ''}）` : ''}</span></div>
      <div class="collection">${ccHtml(CARDS)}</div>`;
  }
  function viewSet() {
    return header() + `
      <div class="sec-title"><h2>プレーヤー</h2><button class="btn ghost" data-tab="home">← もどる</button></div>
      <div class="set-item"><span>選手名</span><input class="inp grow" id="nick" value="${esc(S.nick)}" maxlength="12"><button class="btn" data-act="nick">保存</button></div>
      <div class="set-item"><span>🌟</span><div class="grow">目指す姿<div class="note">${S.dream && S.dream.text ? esc(S.dream.text) : 'まだ書いていないよ'}</div></div><button class="btn ghost" data-act="dream">書く</button></div>
      <div class="set-item"><span class="grow">あそびかた・ランクのしくみ</span><button class="btn ghost" data-act="howto">見る</button></div>
      <div class="set-item"><span class="grow">効果音</span><button class="btn ghost" data-act="sound">${S.sound ? '🔊 ON' : '🔇 OFF'}</button></div>
      <div class="sec-title"><h2>ミッションの編集</h2><span>自分で決めてOK</span></div>
      ${S.missions.map((m) => `<div class="set-item"><span>${m.icon || '🏀'}</span><div class="grow">${esc(m.label)}<div class="note">${esc(m.sub)}・${m.pts}P${ALLOWANCE.stdMissions.includes(m.id) ? '・基本' : '・おこづかい対象外'}</div></div><button class="del" data-act="mdel" data-id="${esc(m.id)}">削除</button></div>`).join('')}
      <div class="set-item" style="flex-wrap:wrap">
        <input class="inp" id="mlabel" placeholder="例：理科ワーク1ページ" style="flex:1 1 100%">
        <select class="inp" id="msub">${SUBJECTS.map((s) => `<option>${s}</option>`).join('')}</select>
        <select class="inp" id="mpts"><option value="2">2P</option><option value="3">3P</option></select>
        <button class="btn" data-act="madd">追加</button></div>
      <div class="sec-title"><h2>データ</h2></div>
      ${S.syncError === 'device' ? `<div class="warn">⚠️ おうちのスプレッドシートに記録が届いていません。<br>おうちの人に「保護者画面 → スマホの登録をリセット」を押してもらってから、下のボタンを押してね。<br><button class="btn" data-act="restore" style="margin-top:8px">もう一度つなぐ</button></div>` : ''}
      <p class="note">記録は${CFG.GAS_URL ? 'おうちの人のスプレッドシートにも自動で保存されます。' : 'このスマホの中にだけ保存されています（送信先が未設定）。'}<br>
      ${S.lastSync ? '最終送信：' + new Date(S.lastSync).toLocaleString('ja-JP') : ''}</p>
      <button class="btn ghost" data-act="wipe" style="margin-top:8px">全部リセットする</button>`;
  }
  function updateSyncLabel() {
    const el = $('#sync'); if (!el) return;
    const q = loadQueue().length;
    el.textContent = !CFG.GAS_URL ? '' : S.syncError === 'device' ? '⚠️ 送信できていません（⚙️設定を見てね）' : q ? `送信待ち ${q} 件（電波のある所で自動送信）` : S.lastSync ? '✓ おうちに送信ずみ' : '';
  }
  function render() {
    const v = { home: viewHome, game: viewGame, test: viewTest, voice: viewVoice, gacha: viewGacha, set: viewSet, ranks: viewRanks, eiken: viewEiken }[tab] || viewHome;
    $('#app').innerHTML = v();
    renderTabs();
    updateSyncLabel();
    checkUnlocks();
  }

  // ---------- 操作 ----------
  // 紙の勉強の時間はタイマーでしか数えられない → SHOOT の時に「今からやる」を選べるようにする
  function missionAsk(m) {
    let how = '';
    return overlay(`<div class="tut"><div class="tut-e">${m.icon || '🏀'}</div><div class="tut-t">${esc(m.label)}</div>
      <button class="bigbtn live" data-ma="timer">⏱ 今からやる<small>タイマーで「今日の勉強時間」に入る</small></button>
      <button class="bigbtn done2" data-ma="done">✓ もう終わった（SHOOT）</button>
      <button class="btn ghost" style="width:100%;margin-top:12px" data-ma="x">やめる</button></div>`, {
      closeOnTap: false, cls: 'solid',
      onMount: (el, close) => el.addEventListener('click', (e) => { const b = e.target.closest('[data-ma]'); if (!b) return; how = b.dataset.ma === 'x' ? '' : b.dataset.ma; sfx.tap(); close(); }),
    }).then(() => how);
  }
  async function onMission(id, skipAsk) {
    const m = S.missions.find((x) => x.id === id); if (!m) return;
    const d = day();
    if (!d.m.includes(id) && !skipAsk && !S.timer) {
      const how = await missionAsk(m);
      if (!how) return;
      if (how === 'timer') { S.timer = { start: Date.now(), date: todayStr(), mid: id }; save(); sfx.buzzer(); toast('⏱ スタート！ 終わったら「終わった！」を押してね', 3000); render(); scrollTo(0, 0); return; }
    }
    if (d.m.includes(id)) {
      if (!confirm(`「${m.label}」を取り消す？`)) return;
      d.m = d.m.filter((x) => x !== id);
      d.pts -= m.pts; S.xp = Math.max(0, S.xp - m.pts); save();
      logEvent('undo', m.label, m.sub, -m.pts, { mission: id });
      render(); return;
    }
    d.m.push(id);
    const r = addPoints(m.pts, 'mission', m.label, m.sub, { mission: id });
    render();
    await shootOv(m.pts + (r.tipoff ? 1 : 0), r.tipoff ? '🏀 TIP OFF！ 今日の1本目ボーナス +1' : null);
    await afterEffects(r);
    // 手応え：WIN まであと何点か・BIG WIN まであと何本か を1つのお知らせで出す
    const msgs = [];
    const winLeft = RIVAL.score + 1 - d.pts;
    if (!d.win && winLeft > 0) msgs.push(`🏆 WIN まで あと${winLeft}点（ゲーム1回で届くよ 🎮）`);
    const left = ALLOWANCE.bigWinMissions - stdCount(d);
    if (ALLOWANCE.on !== false && ALLOWANCE.stdMissions.includes(id) && left > 0) msgs.push(left === 1 ? `💰 あと1本で BIG WIN！ おこづかい +${ALLOWANCE.bigWin}円` : `💰 BIG WIN まで あと${left}本（+${ALLOWANCE.bigWin}円）`);
    if (msgs.length) { sfx.coin(); toast(msgs.join('\n'), 3000); }
  }
  async function onCheck(id) {
    const c = TEST_CHECKS.find((x) => x.id === id); if (!c) return;
    if (S.test.checks[id]) {
      delete S.test.checks[id];
      const d = day(); d.pts -= 3; S.xp = Math.max(0, S.xp - 3); save();
      logEvent('undo', c.label, c.sub, -3, { check: id });
      render(); return;
    }
    S.test.checks[id] = todayStr();
    { const d = day(); d.ck = (d.ck || 0) + 1; }
    const r = addPoints(3, 'check', c.label, SUBJECTS.includes(c.sub) ? c.sub : '全教科', { check: id, test: S.test.name });
    sfx.ok(); confetti(50); toast(`✅ +${3 + (r.tipoff ? 1 : 0)}P  準備OK！`);
    await afterEffects(r);
  }
  function pullCard() {
    if (S.tickets < 1) return;
    S.tickets--; S.pulls++; S.pity++;
    let roll = Math.random() * 100; let rar = 'N';
    let acc = 0;
    for (const k of RARITY_ORDER) { acc += RARITY_RATE[k]; if (roll < acc) { rar = k; break; } }
    if (S.pity >= 10 && (rar === 'N' || rar === 'R')) {
      const hi = ['SR', 'SSR', 'UR']; const tot = hi.reduce((a, k) => a + RARITY_RATE[k], 0);
      roll = Math.random() * tot; acc = 0;
      for (const k of hi) { acc += RARITY_RATE[k]; if (roll < acc) { rar = k; break; } }
    }
    if (['SR', 'SSR', 'UR'].includes(rar)) S.pity = 0;
    // シーズン2 が解放されたら、UR 以外はシーズン2 から出る（排出率はそのまま）
    const pool = rar === 'UR' ? CARDS : s4Open() ? CARDS4 : s3Open() ? CARDS3 : s2Open() ? CARDS2 : CARDS;
    const cands = pool.filter((c) => c.r === rar);
    const card = pick(cands.length ? cands : CARDS.filter((c) => c.r === rar));
    const dup = !!S.cards[card.id];
    S.cards[card.id] = (S.cards[card.id] || 0) + 1;
    const before = rankIdx(S.xp);
    if (dup) S.xp += 5;
    if (rankIdx(S.xp) > before) { const d = day(); d.ru = (d.ru || 0) + 1; if (rankIdx(S.xp) >= ALLOWANCE.rankUpFrom) d.ru2 = (d.ru2 || 0) + 1; }
    const col = dup ? null : collectionCheck();
    save();
    logEvent('gacha', card.name, '', 0, { card: card.id, rarity: rar, dup });
    return { card, dup, col, levelUp: rankIdx(S.xp) > before ? rankIdx(S.xp) : null };
  }
  // コレクションの節目（20・30種でチケット、全種そろったらコンプリート）
  function collectionCheck() {
    // 節目のチケットはシーズン1 の種類数だけで数える（シーズン2 のカードでチケットは増えない）
    const owned = own1();
    const r = { ticket: 0, complete: false, owned };
    COLLECTION_MILESTONES.forEach((m) => { const k = 'col' + m; if (owned >= m && !S.milestones[k]) { S.milestones[k] = true; S.tickets++; r.ticket++; } });
    if (owned >= CARDS.length && !S.complete) { S.complete = todayStr(); r.complete = true; logEvent('complete', 'コレクション コンプリート', '', 0, { kinds: owned, pulls: S.pulls }); }
    if (s4Open() && own4() >= CARDS4.length && !S.complete4) { S.complete4 = todayStr(); r.complete4 = true; logEvent('complete4', 'シーズン4 コンプリート', '', 0, { kinds: own4(), pulls: S.pulls }); }
    if (s3Open() && own3() >= CARDS3.length && !S.complete3) { S.complete3 = todayStr(); r.complete3 = true; logEvent('complete3', 'シーズン3 コンプリート', '', 0, { kinds: own3(), pulls: S.pulls }); }
    if (own2() >= CARDS2.length && !S.complete2) { S.complete2 = todayStr(); r.complete2 = true; logEvent('complete2', 'シーズン2 コンプリート', '', 0, { kinds: own2(), pulls: S.pulls }); }
    return r;
  }
  async function collectionOv(col) {
    if (!col) return;
    if (col.complete) {
      sfx.fanfare(); confetti(260);
      await overlay(`<div class="lvup-title" style="font-size:46px">COMPLETE!!</div><div class="lvup-rank">👑</div>
        <div class="lvup-name">バスケ技カード ${CARDS.length}種類 コンプリート！</div>
        <div class="reward-big">🏅 殿堂入り！${col.ticket ? `　🎟️ +${col.ticket}` : ''}${COMPLETE_REWARD ? `<br>🎁 ごほうび：${esc(COMPLETE_REWARD)}<br><small>この画面をおうちの人に見せてね</small>` : ''}</div>`, { lockMs: 1400 });
    } else if (col.complete4) {
      sfx.fanfare(); confetti(220);
      await overlay(`<div class="lvup-title" style="font-size:40px">COMPLETE!!</div><div class="lvup-rank">👑🗣️</div>
        <div class="lvup-name">${esc(CARDS4_NAME)} ${CARDS4.length}種 コンプリート！</div>`, { lockMs: 1200 });
    } else if (col.complete3) {
      sfx.fanfare(); confetti(220);
      await overlay(`<div class="lvup-title" style="font-size:40px">COMPLETE!!</div><div class="lvup-rank">👑🗾</div>
        <div class="lvup-name">${esc(CARDS3_NAME)} ${CARDS3.length}種 コンプリート！</div>`, { lockMs: 1200 });
    } else if (col.complete2) {
      sfx.fanfare(); confetti(220);
      await overlay(`<div class="lvup-title" style="font-size:40px">COMPLETE!!</div><div class="lvup-rank">👑🤝</div>
        <div class="lvup-name">${esc(CARDS2_NAME)} ${CARDS2.length}種 コンプリート！</div>`, { lockMs: 1200 });
    } else if (col.ticket) { sfx.coin(); toast(`📚 コレクション ${col.owned}種たっせい！ 🎟️ +${col.ticket}`, 3000); }
  }
  // ダブり（2枚目以降）を TRADE_COST 枚使って、まだ持っていないカードを1枚もらう（シーズン2 解放後はシーズン2 から）
  const tradable = () => (s4Open() ? CARDS4 : s3Open() ? CARDS3 : s2Open() ? CARDS2 : CARDS).filter((c) => !S.cards[c.id] && c.r !== 'UR');
  const own3 = () => CARDS3.filter((c) => S.cards[c.id]).length;
  const own4 = () => CARDS4.filter((c) => S.cards[c.id]).length;
  // シーズン4 の解放：シーズン3 が全部そろった時（2026-12-13〜）
  const s4Open = () => s3Open() && CARDS3.every((c) => S.cards[c.id]);
  // シーズン3 の解放：シーズン2 が全部そろった時
  const s3Open = () => s2Open() && CARDS2.every((c) => S.cards[c.id]);
  const own1 = () => CARDS.filter((c) => S.cards[c.id]).length;
  const own2 = () => CARDS2.filter((c) => S.cards[c.id]).length;
  // シーズン2 の解放：シーズン1 の UR 以外が全部そろった時（UR はガチャでしか出ないので、そこで止まらないように）
  const s2Open = () => CARDS.every((c) => c.r === 'UR' || S.cards[c.id]);
  function tradeCard() {
    if (extraCards() < TRADE_COST || !tradable().length) return null;
    let left = TRADE_COST; const used = [];
    Object.keys(S.cards).sort((a, b) => S.cards[b] - S.cards[a]).forEach((id) => { while (left > 0 && S.cards[id] > 1) { S.cards[id]--; left--; used.push(id); } });
    const missing = tradable();
    const rars = RARITY_ORDER.filter((r) => missing.some((c) => c.r === r));
    let roll = Math.random() * rars.reduce((a, r) => a + RARITY_RATE[r], 0); let rar = rars[rars.length - 1];
    for (const r of rars) { if (roll < RARITY_RATE[r]) { rar = r; break; } roll -= RARITY_RATE[r]; }
    const card = pick(missing.filter((c) => c.r === rar));
    S.cards[card.id] = 1;
    const col = collectionCheck();
    save();
    logEvent('trade', card.name, '', 0, { card: card.id, rarity: rar, used });
    return { card, col };
  }
  const RCOL = { N: '#b8c0d6', R: '#2f7de1', SR: '#a855f7', SSR: '#ffc400', UR: 'linear-gradient(135deg,#ff3d7f,#ffd400,#2ee59d,#22d3ee,#a855f7)' };
  async function revealOv(card, tag, wait) {
    await new Promise((res) => {
      overlay(`<div class="pack a-${card.r}">${wait}</div><div class="pack-tap">タップ連打！</div><div class="pack-dots"><i></i><i></i><i></i></div>`, {
        closeOnTap: false,
        onMount: (el, close) => {
          const p = el.querySelector('.pack'); let n = 0; let done = false;
          const open = () => { if (done) return; done = true; close(); res(); };
          // 2回目から光の色でレアリティがちらっと分かる。押さなくても5秒で開く
          el.addEventListener('click', (e) => {
            n++; sfx.combo(n * 3); buzz(20 + n * 10);
            p.classList.remove('hit'); void p.offsetWidth; p.classList.add('hit', 't' + Math.min(n, 3));
            el.querySelectorAll('.pack-dots i').forEach((d, i) => d.classList.toggle('on', i < n));
            burst(e.clientX, e.clientY, ['✨', '⭐', '🏀'], 8 + n * 3);
            if (n >= 3) setTimeout(open, 180);
          });
          setTimeout(open, 5000);
        },
      });
    });
    const fl = document.createElement('div'); fl.className = 'flash'; fl.style.background = RCOL[card.r]; document.body.appendChild(fl); setTimeout(() => fl.remove(), 700);
    sfx.reveal(card.r); confetti(card.r === 'N' ? 40 : card.r === 'R' ? 90 : 200);
    if (card.r !== 'N') emojiRain(card.r === 'R' ? ['⭐', '✨'] : ['🔥', '💎', '⭐', '🏆'], card.r === 'R' ? 12 : 30);
    if (['SR', 'SSR', 'UR'].includes(card.r)) { buzz([40, 40, 80]); document.body.classList.add('shake-screen'); setTimeout(() => document.body.classList.remove('shake-screen'), 400); }
    await overlay(`${{ SR: '<div class="rare-call rainbow">SUPER RARE!</div>', SSR: '<div class="rare-call rainbow">SSR!!!</div>', UR: '<div class="rare-call rainbow">ULTRA RARE!!!!</div>' }[card.r] || ''}<div class="reveal cc r-${card.r}" style="aspect-ratio:3/4"><div class="rr" style="color:${card.r === 'UR' ? '#ffd400' : RCOL[card.r]}">${card.r}</div><div class="e">${card.e}</div><div class="n">${esc(card.name)}</div><div class="d">${esc(card.d)}</div></div>
      <div class="newtag" style="margin-top:16px">${tag}</div>`, { lockMs: 900 });
  }
  async function onPull() {
    const res = pullCard(); if (!res) return;
    const { card, dup } = res;
    render();
    await revealOv(card, dup ? 'ダブり！ +5 XP' : 'NEW!! コレクションに追加', '🏀');
    if (res.levelUp != null) await levelUpOv(res.levelUp);
    await collectionOv(res.col);
    render();
  }
  async function onTrade() {
    if (!confirm(`ダブり${TRADE_COST}枚を、持っていないカード1枚とトレードする？`)) return;
    const res = tradeCard(); if (!res) return;
    render();
    await revealOv(res.card, '🔄 トレード成功！ NEW!!', '🔄');
    await collectionOv(res.col);
    render();
  }

  // ---------- ミニゲーム ----------
  // 重点（f）の問題は3倍出やすく、苦手リストの問題は最大3問まで優先して出す
  function sampleItems(items, n, kind, keyOf) {
    const wk = S.weak[kind] || {};
    const weak = shuffle(items.filter((it) => wk[keyOf(it)])).slice(0, 3);
    const pool = [];
    items.forEach((it) => { if (!weak.includes(it)) { pool.push(it); if (it.f) pool.push(it, it); } });
    const out = weak.slice();
    for (const it of shuffle(pool)) { if (out.length >= n) break; if (!out.includes(it)) out.push(it); }
    return shuffle(out);
  }
  function choicesFor(answer, pool) {
    const ds = [];
    const near = shuffle(pool.filter((a) => a !== answer && Math.abs(a.length - answer.length) <= 2));
    for (const a of near.concat(shuffle(pool))) { if (a !== answer && !ds.includes(a)) ds.push(a); if (ds.length === 3) break; }
    return shuffle([answer, ...ds]);
  }
  const mkSpell = (it) => ({ type: 'spell', key: it.a, sub: '英語', prompt: '英語で書くと？', main: esc(it.q), hint: it.a[0] + ' ' + '_ '.repeat(it.a.length - 1).trim(), answer: it.a });
  const mkPlural = (it) => ({ type: 'plural', key: it.q, sub: '英語', prompt: '複数形にすると？', main: `${esc(it.q)}${it.h ? `<div style="font-size:16px;color:var(--sub);font-family:var(--body)">（${esc(it.h)}）</div>` : ''}`, hint: `${it.a.length}文字`, answer: it.a });
  const mkKanji = (it) => ({ type: 'kanji', key: it.q, sub: '国語', prompt: '読みは？', main: esc(it.q), answer: it.a, choices: choicesFor(it.a, [...new Set(BANK.kanji.map((k) => k.a))]) });
  // 一問一答の「なぜ？」（data.js の QA_WHY。いまは社会だけ・2026-11-21）
  function whyOf(q) {
    if (!q || q.type !== 'qa' || typeof QA_WHY === 'undefined') return '';
    const m = QA_WHY[q.sub]; return (m && m[q.answer]) || '';
  }
  function mkQa(it) {
    const same = [...new Set(BANK.qa.filter((x) => x.s === it.s).map((x) => x.a))];
    const pool = same.length >= 4 ? same : [...new Set(BANK.qa.map((x) => x.a))];
    // it.c（シートの「ヒント・意味」欄や、数学の自動問題が持つ まちがいの選択肢）があればそれだけを使う（2択・3択の問題もある）
    let choices;
    if (it.c && it.c.length) choices = shuffle([it.a, ...[...new Set(it.c)].filter((x) => x !== it.a).slice(0, 3)]);
    else choices = choicesFor(it.a, pool);
    return { type: 'qa', key: it.q, sub: it.s, prompt: `${it.s}・答えは？`, main: it.html || esc(it.q), long: true, answer: it.a, choices, gen: !!it.g };
  }
  // ---------- 数学：比例・反比例の問題をその場で作る（啓林館 4章「変化と対応」。数字が毎回変わる） ----------
  // 作った問題は苦手リストに入れない（数字が毎回ちがうので、あとで出し直せないため）
  const mNum = (n) => (n < 0 ? '−' + (-n) : String(n));
  const rInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const rNz = (a, b) => { let v = 0; while (!v) v = rInt(a, b); return v; };
  const eqP = (a) => `y＝${a === 1 ? '' : a === -1 ? '−' : mNum(a)}x`;
  const eqI = (a) => `y＝${a < 0 ? '−' : ''}${Math.abs(a)}/x`;
  const eqF = (n, d) => { const g = (a, b) => (b ? g(b, a % b) : a); const k = g(Math.abs(n), d) || 1; n /= k; d /= k; return d === 1 ? eqP(n) : `y＝${n < 0 ? '−' : ''}(${Math.abs(n)}/${d})x`; }; // 約分してから書く（(2/2)x などを出さない）
  const mPt = (x, y) => `(${mNum(x)}, ${mNum(y)})`;
  function mathGraph(kind, a, d = 1) {
    const R = 6; const U = 16; const W = R * 2 * U; const X = (x) => (x + R) * U; const Y = (y) => (R - y) * U;
    let g = '';
    for (let i = -R; i <= R; i++) g += `<path d="M${X(i)} 0V${W}M0 ${Y(i)}H${W}" stroke="#3a4668" stroke-width="${i === 0 ? 0 : 1}"/>`;
    g += `<path d="M${X(0)} 0V${W}M0 ${Y(0)}H${W}" stroke="#cfd6ea" stroke-width="1.6"/>`;
    g += `<text x="${W - 4}" y="${Y(0) - 5}" fill="#cfd6ea" font-size="12" text-anchor="end">x</text><text x="${X(0) + 6}" y="12" fill="#cfd6ea" font-size="12">y</text><text x="${X(0) - 5}" y="${Y(0) + 13}" fill="#cfd6ea" font-size="11" text-anchor="end">O</text>`;
    [-5, 5].forEach((v) => { g += `<text x="${X(v)}" y="${Y(0) + 13}" fill="#9aa6c4" font-size="10" text-anchor="middle">${mNum(v)}</text><text x="${X(0) - 5}" y="${Y(v) + 4}" fill="#9aa6c4" font-size="10" text-anchor="end">${mNum(v)}</text>`; });
    const f = kind === 'p' ? (x) => (a / d) * x : (x) => a / x;
    const seg = (from, to) => { let dd = ''; for (let x = from; x <= to + 1e-9; x += 0.05) { const y = f(x); if (Math.abs(y) > R + 0.5) continue; dd += `${dd ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`; } return dd ? `<path d="${dd}" fill="none" stroke="#ffd400" stroke-width="2.6" stroke-linecap="round"/>` : ''; };
    g += kind === 'p' ? seg(-R, R) : seg(-R, -0.05) + seg(0.05, R);
    // 読み取りやすいように、マス目の交点を1つ ● で示す
    const pts = []; for (let x = -R + 1; x <= R - 1; x++) { if (!x) continue; const y = f(x); if (Number.isInteger(y) && Math.abs(y) <= R - 1) pts.push([x, y]); }
    const pt = pts.sort((u, v) => Math.abs(u[0]) - Math.abs(v[0]))[0];
    if (pt) g += `<circle cx="${X(pt[0])}" cy="${Y(pt[1])}" r="4.5" fill="#ff7a1a" stroke="#fff" stroke-width="1.5"/>`;
    return `<svg class="mgraph" viewBox="0 0 ${W} ${W}" width="${W}" height="${W}">${g}</svg>`;
  }
  const MATH_WORDS = [
    ['時速4kmで x時間歩いたときの道のりを y km とする。y を x の式で表すと？', 'y＝4x', ['y＝4/x', 'y＝x/4', 'y＝x＋4']],
    ['1個80円のおかしを x個買ったときの代金を y円とする。式は？', 'y＝80x', ['y＝80/x', 'y＝x＋80', 'y＝x/80']],
    ['面積が12cm²の長方形の、縦を x cm、横を y cm とする。式は？', 'y＝12/x', ['y＝12x', 'y＝x/12', 'y＝12−x']],
    ['60Lの水そうに毎分 xL ずつ水を入れると、y分でいっぱいになる。式は？', 'y＝60/x', ['y＝60x', 'y＝x/60', 'y＝60−x']],
    ['底辺が x cm、高さが6cmの三角形の面積を y cm² とする。式は？', 'y＝3x', ['y＝6x', 'y＝6/x', 'y＝3/x']],
    ['18kmの道のりを時速 x km で進むと y時間かかる。式は？', 'y＝18/x', ['y＝18x', 'y＝x/18', 'y＝18−x']],
    ['1辺が x cm の正方形のまわりの長さを y cm とする。式は？', 'y＝4x', ['y＝x²', 'y＝4/x', 'y＝x＋4']],
    ['1mの重さが30gの針金 x m の重さを y g とする。式は？', 'y＝30x', ['y＝30/x', 'y＝x/30', 'y＝x＋30']],
    ['24個のあめを x人で同じ数ずつ分けると、1人分は y個。式は？', 'y＝24/x', ['y＝24x', 'y＝x/24', 'y＝24−x']],
    ['毎分5Lずつ水を入れるとき、x分間に入る水の量を yL とする。式は？', 'y＝5x', ['y＝5/x', 'y＝x/5', 'y＝x＋5']],
    ['100ページの本を x ページ読んだときの残りを y ページとする。y は x に…？', 'どちらでもない', ['比例する', '反比例する']],
    ['1本120円のペンを x本買ったときの代金 y円。y は x に…？', '比例する', ['反比例する', 'どちらでもない']],
    ['面積20cm²の平行四辺形の底辺 x cm と高さ y cm。y は x に…？', '反比例する', ['比例する', 'どちらでもない']],
    ['300kmの道のりを時速 x km で走るとき、かかる時間 y時間。y は x に…？', '反比例する', ['比例する', 'どちらでもない']],
  ];
  const MATH_KINDS = [['y＝4x', 0], ['y＝−x', 0], ['y＝x/3', 0], ['y＝−2x', 0], ['y/x＝5', 0], ['y＝12/x', 1], ['xy＝8', 1], ['y＝−6/x', 1], ['xy＝−18', 1], ['y＝2x＋1', 2], ['y＝x−5', 2], ['y＝x²', 2], ['y＝10−x', 2]];
  function genMathOne() {
    const t = rInt(1, 15);
    const mk = (q, a, c, html) => ({ s: '数学', q, a, c, html, f: true, g: 1 });
    if (t === 1) { const a = rNz(-6, 6); const x = rNz(-6, 6); return mk(`${eqP(a)} で、x＝${mNum(x)} のときの y の値は？`, mNum(a * x), [mNum(-a * x), mNum(a + x), mNum(a * x + (a > 0 ? 1 : -1)), mNum(a - x)]); }
    if (t === 2) { const y = rNz(-6, 6); const x = rNz(-6, 6); const a = x * y; return mk(`${eqI(a)} で、x＝${mNum(x)} のときの y の値は？`, mNum(y), [mNum(-y), mNum(a * x), mNum(x), mNum(y + 1)]); }
    if (t === 3) { const a = rNz(-6, 6); const p = rNz(-5, 5); return mk(`y は x に比例し、x＝${mNum(p)} のとき y＝${mNum(a * p)}。y を x の式で表すと？`, eqP(a), [eqP(-a), eqI(a * p * p), eqP(a * p), eqP(a + 1 || 2), eqI(a)]); }
    if (t === 4) { const p = rNz(-6, 6); const q = rNz(-6, 6); const a = p * q; return mk(`y は x に反比例し、x＝${mNum(p)} のとき y＝${mNum(q)}。y を x の式で表すと？`, eqI(a), [eqI(-a), eqP(a), eqI(q), eqP(q), eqI(a + 1 || 2)]); }
    if (t === 5) { const a = rNz(-5, 5); const p = rNz(-4, 4); let r = rNz(-6, 6); if (r === p) r = -p; return mk(`y は x に比例し、x＝${mNum(p)} のとき y＝${mNum(a * p)}。x＝${mNum(r)} のときの y の値は？`, mNum(a * r), [mNum(-a * r), mNum(a * p + r), mNum(a * p * r), mNum(a * r + a), mNum(a + r)]); }
    if (t === 6) { const A = pick([12, 18, 24, 36, -12, -18, -24, -36]); const ds = [1, 2, 3, 4, 6, 12].filter((v) => A % v === 0); const p = pick(ds) * pick([1, -1]); let r = pick(ds) * pick([1, -1]); if (r === p) r = -p; return mk(`y は x に反比例し、x＝${mNum(p)} のとき y＝${mNum(A / p)}。x＝${mNum(r)} のときの y の値は？`, mNum(A / r), [mNum(-A / r), mNum(A * r), mNum(A / p), mNum(A / r + 1), mNum(r)]); }
    if (t === 7) { const k = pick(MATH_KINDS); const L = ['比例する', '反比例する', 'どちらでもない']; return mk(`「${k[0]}」のとき、y は x に…？`, L[k[1]], L.filter((x, i) => i !== k[1])); }
    if (t === 8 || t === 9) { const w = pick(MATH_WORDS); return mk(w[0], w[1], w[2]); }
    if (t === 10) { const a = rNz(-4, 4); const l = rInt(-5, 2); const u = l + rInt(2, 4); const lo = Math.min(a * l, a * u); const hi = Math.max(a * l, a * u); return mk(`${eqP(a)} で、x の変域が ${mNum(l)}≦x≦${mNum(u)} のとき、y の変域は？`, `${mNum(lo)}≦y≦${mNum(hi)}`, [`${mNum(-hi)}≦y≦${mNum(-lo)}`, `${mNum(l)}≦y≦${mNum(u)}`, `${mNum(lo + 1)}≦y≦${mNum(hi + 1)}`, `${mNum(lo)}≦y≦${mNum(hi + Math.abs(a))}`]); }
    if (t === 11) { const k = pick([[1, 1], [2, 1], [3, 1], [-1, 1], [-2, 1], [-3, 1], [1, 2], [-1, 2], [1, 3], [2, 3], [-2, 3], [3, 2], [-3, 2]]); const [n, d] = k; const ans = eqF(n, d); return { ...mk(`グラフの式は？（${ans}）`, ans, [eqF(-n, d), d === 1 ? eqF(1, Math.abs(n) === 1 ? 2 : Math.abs(n)) : eqF(d * Math.sign(n), Math.abs(n)), eqI(n * (d === 1 ? 1 : d)), eqF(n + (n > 0 ? 1 : -1), d)]), q: `比例のグラフ ${ans}`, html: `${mathGraph('p', n, d)}<div class="mg-q">このグラフの式は？<small>●はグラフが通る点</small></div>` }; }
    if (t === 12) { const a = pick([2, 3, 4, 6, 8, 12, -2, -3, -4, -6, -8, -12]); const ans = eqI(a); return { ...mk(`反比例のグラフ ${ans}`, ans, [eqI(-a), eqP(a), eqI(Math.abs(a) === 12 ? 6 * Math.sign(a) : a * 2), eqP(-a)]), html: `${mathGraph('i', a)}<div class="mg-q">このグラフの式は？<small>●はグラフが通る点</small></div>` }; }
    if (t === 13) { const p = rNz(-6, 6); let q = rNz(-6, 6); if (q === p) q = -p; return mk(`x座標が ${mNum(p)}、y座標が ${mNum(q)} の点の座標は？`, mPt(p, q), [mPt(q, p), mPt(-p, q), mPt(p, -q), mPt(-q, -p)]); }
    if (t === 14) { const a = rNz(-4, 4); const p = rNz(-4, 4); const on = ([x, y]) => y === a * x; return mk(`${eqP(a)} のグラフが通る点は？`, mPt(p, a * p), [[a * p, p], [p, -a * p], [p, a + p], [p, a * p + 1], [-p, a * p], [p + 1, a * p]].filter((v) => !on(v)).map((v) => mPt(v[0], v[1]))); }
    const y = rNz(-6, 6); const x = rNz(-6, 6); const a = x * y;
    return mk(`${eqI(a)} のグラフが通る点は？`, mPt(x, y), [[x, -y], [x, a * x], [-x, y], [x, y + 1], [y + 1, x], [x + 1, y]].filter((v) => v[0] * v[1] !== a).map((v) => mPt(v[0], v[1])));
  }
  function genMath(n) {
    const out = []; const seen = new Set(); let guard = 0;
    while (out.length < n && guard++ < n * 20) {
      const it = genMathOne();
      it.c = [...new Set(it.c)].filter((x) => x !== it.a);
      // まちがいの選択肢が足りない時や、見た目が同じ点・式になった時は作り直す
      if (it.c.length < (it.a.endsWith('ない') || it.a.endsWith('する') ? 2 : 3) || seen.has(it.q)) continue;
      seen.add(it.q); out.push(it);
    }
    return out;
  }
  const mathGenOn = () => typeof MATH_GEN_UNTIL !== 'undefined' && todayStr() <= MATH_GEN_UNTIL;
  // その教科の一問一答（数学は、シートの問題＋その場で作った計算・グラフの問題）
  function qaItems(sub) {
    const base = BANK.qa.filter((x) => x.s === sub);
    return sub === '数学' && mathGenOn() ? base.concat(genMath(Math.max(14, base.length))) : base;
  }
  const mkPast = (w) => ({ type: 'past', key: w[0], sub: '英語', prompt: '過去形にすると？', main: `${esc(w[0])}<div style="font-size:16px;color:var(--sub);font-family:var(--body)">（${esc(w[2])}）</div>`, hint: `${w[1].length}文字`, answer: w[1] });
  const mkThird = (w) => ({ type: 'third', key: w[0], sub: '英語', prompt: '( ) の動詞を正しい形に', main: `He ___ … (${esc(w[0])})`, hint: `${w[1].length}文字`, answer: w[1] });
  const mkHard = (w) => ({ type: 'hkanji', key: w[0], sub: '国語', prompt: '読みは？（上級）', main: esc(w[0]), answer: w[1], choices: choicesFor(w[1], [...new Set(HARD_KANJI.map((k) => k[1]))]) });
  // 文法ルールの種類（複数形・3単現・過去形）。まちがえた時のヒントと、ゲーム前のルールカードに使う
  const RULE_TEXT = {
    's-s': 'ふつうは s をつけるだけ',
    's-es': 's・x・ch・sh・o で終わる語は、es をつける',
    's-ies': '子音＋y で終わる語は、y を i にかえて es',
    's-ys': '母音＋y（ay・ey・oy・uy）は、s をつけるだけ',
    's-ves': 'f・fe で終わる語は、f を v にかえて es',
    's-irr': '形が変わる特別な語。そのまま覚えよう',
    'p-ed': 'ふつうは ed をつける（e で終わる語は d だけ）',
    'p-ied': '子音＋y で終わる動詞は、y を i にかえて ed',
    'p-dbl': '短い音＋子音1文字で終わる動詞は、最後の文字を重ねて ed',
    'p-irr': '不規則動詞。形ごと覚えよう',
  };
  function formCat(type, base, ans) {
    const b = String(base).toLowerCase(); const a = String(ans).toLowerCase();
    if (type === 'past') {
      if (/[^aeiou]y$/.test(b) && a === b.slice(0, -1) + 'ied') return 'p-ied';
      if (a === b + b.slice(-1) + 'ed') return 'p-dbl';
      if (a === b + 'd' || a === b + 'ed') return 'p-ed';
      return 'p-irr';
    }
    if (/[^aeiou]y$/.test(b) && a === b.slice(0, -1) + 'ies') return 's-ies';
    if (/[aeiou]y$/.test(b) && a === b + 's') return 's-ys';
    if (/(s|x|z|ch|sh|o)$/.test(b) && a === b + 'es') return 's-es';
    if (/(f|fe)$/.test(b) && a.endsWith('ves')) return 's-ves';
    if (a === b + 's') return 's-s';
    return 's-irr';
  }
  const GRAMMAR = ['plural', 'third', 'past'];
  // まちがえた時に出すヒント。規則どおりの s / ed だけの語は出さない
  function ruleTip(q) {
    if (!q || !GRAMMAR.includes(q.type)) return '';
    const c = formCat(q.type, q.key, q.answer);
    return c === 's-s' || c === 'p-ed' ? '' : `${RULE_TEXT[c]}（${q.key} → ${q.answer}）`;
  }
  // ゲーム前のルールカード：このラウンドに出るルールだけを、今回は出ない単語の例で見せる（答えそのものは見せない）
  // opt.types: 出す文法を絞る（ボス戦は過去形・3単現だけ・そのセットの分だけ＝1枚。2026-11-10）／opt.noBack: 「もどる」を出さない
  function ruleCard(qs, opt = {}) {
    const types = opt.types || GRAMMAR;
    const g = qs.filter((q) => types.includes(q.type));
    if (!g.length) return '';
    const pools = { plural: BANK.plural.map((x) => [x.q, x.a]), third: THIRD_FORMS, past: PAST_FORMS };
    const used = new Set(qs.flatMap((q) => [q.key, q.answer]).map((x) => String(x).toLowerCase()));
    const bad = (w) => used.has(String(w[0]).toLowerCase()) || used.has(String(w[1]).toLowerCase());
    const label = { plural: '📦 複数形', third: '🗣️ 3単現（He / She のとき）', past: '⏪ 過去形' };
    const rows = [];
    GRAMMAR.forEach((type) => {
      const cats = [...new Set(g.filter((q) => q.type === type).map((q) => formCat(type, q.key, q.answer)))];
      if (!cats.length) return;
      const order = Object.keys(RULE_TEXT);
      cats.sort((a, b) => order.indexOf(a) - order.indexOf(b));
      rows.push(`<div class="rc-h">${label[type]}</div>` + cats.map((c) => {
        const ex = shuffle(pools[type].filter((w) => !bad(w) && formCat(type, w[0], w[1]) === c)).slice(0, 2);
        return `<div class="rc-r"><b>${esc(RULE_TEXT[c])}</b>${ex.length ? `<span>例：${ex.map((w) => `${esc(w[0])} → ${esc(w[1])}`).join('　')}</span>` : ''}</div>`;
      }).join(''));
    });
    const boss = opt.boss ? `<div class="rc-boss">👾 このセットのボスの弱点：${GRAMMAR.filter((t) => types.includes(t) && g.some((q) => q.type === t)).map((t) => label[t].split('（')[0]).join('・')}<small>${g.length}問 出るよ</small></div>` : '';
    return `<div class="tut rulecard"><div class="tut-step">💡 ルールカード${opt.set ? `（セット${opt.set}）` : ''}</div>
      ${boss}
      <div class="coach-mini" style="margin:6px 0 10px">${coachFace('think')}<span>まずはルールをチェック！ 例とは別の単語が出るから、ルールを使って答えよう</span></div>
      <div class="tut-b">${rows.join('')}</div>
      <button class="btn big" data-rc="go">わかった！ スタート ▶</button>${opt.noBack ? '' : '<button class="btn ghost" data-rc="back" style="margin-top:10px">もどる</button>'}</div>`;
  }
  // 動詞の形トレーニング（過去形・3単現を4択で練習）。よくあるまちがいの形を選択肢に入れる
  function wrongForms(type, base, ans) {
    const b = base; const a = ans.toLowerCase(); const cy = /[^aeiou]y$/i.test(b);
    const c = type === 'past'
      ? [b + 'ed', /e$/.test(b) ? b + 'd' : '', /[^aeiou][aeiou][^aeiouwxy]$/i.test(b) ? b + b.slice(-1) + 'ed' : '', cy ? b.slice(0, -1) + 'ied' : '', /ed$/.test(a) ? '' : ans + 'ed', b + 's', b + 'ing', b + 'es', b + 'd']
      : [b + 's', b + 'es', /y$/i.test(b) ? b.slice(0, -1) + 'ies' : '', b + 'ed', b + 'ing', b + 'd'];
    return [...new Set(c.filter((x) => x && x.toLowerCase() !== a))].slice(0, 3);
  }
  const mkVerbPast = (w) => ({ type: 'past', drill: true, key: w[0], sub: '英語', prompt: '過去形はどれ？', main: `${esc(w[0])}<div style="font-size:16px;color:var(--sub);font-family:var(--body)">（${esc(w[2])}）</div>`, answer: w[1], choices: shuffle([w[1], ...wrongForms('past', w[0], w[1])]) });
  const mkVerbThird = (w) => ({ type: 'third', drill: true, key: w[0], sub: '英語', prompt: 'He / She のときの形はどれ？', main: `He ___ … (${esc(w[0])})`, answer: w[1], choices: shuffle([w[1], ...wrongForms('third', w[0], w[1])]) });
  // 苦手リストの単語を先に（過去形4・3単現2まで）、残りはランダムで 過去形6＋3単現4＝10問
  function buildVerb() {
    const take = (list, n, kind, cap) => { const wk = S.weak[kind] || {}; const weak = shuffle(list.filter((w) => wk[w[0]])).slice(0, cap); return weak.concat(shuffle(list.filter((w) => !weak.includes(w))).slice(0, n - weak.length)); };
    return shuffle([...take(PAST_FORMS, 6, 'past', 4).map(mkVerbPast), ...take(THIRD_FORMS, 4, 'third', 2).map(mkVerbThird)]);
  }
  // リスニング：英語を聞いて答える（意味を選ぶ／聞こえた単語を選ぶ／質問への返事を選ぶ）
  const listenMain = (extra) => `<div class="lsn"><button class="lsn-btn" data-listen="1">🔊</button><button class="lsn-slow" data-listen="slow">🐢 ゆっくり</button></div>${extra || ''}`;
  function mkListenMeaning(w) {
    return { type: 'listen', key: w[0], sub: '英語', prompt: '聞いて、意味は？', main: listenMain(), say: w[0], ja: w[1], answer: w[1], long: true, choices: choicesFor(w[1], SPEAK_SENTENCES.map((x) => x[1])) };
  }
  function mkListenWord(w) {
    const words = w[0].split(' ');
    const cand = words.map((x, i) => [x.replace(/[^A-Za-z']/g, ''), i]).filter(([x]) => x.length >= 3 && !/'/.test(x));
    if (!cand.length) return mkListenMeaning(w);
    const [ans, at] = pick(cand);
    const pool = [...new Set(SPEAK_SENTENCES.flatMap((x) => x[0].split(' ').map((y) => y.replace(/[^A-Za-z']/g, ''))).filter((y) => y.length >= 3 && !/'/.test(y) && y.toLowerCase() !== ans.toLowerCase()))];
    const blank = words.map((x, i) => (i === at ? x.replace(ans, '＿＿＿') : x)).join(' ');
    return { type: 'listen', key: w[0], sub: '英語', prompt: '聞こえた単語はどれ？', main: listenMain(`<div class="lsn-blank">${esc(blank)}</div>`), say: w[0], ja: w[1], answer: ans, choices: choicesFor(ans, pool) };
  }
  function mkListenReply(t) {
    return { type: 'listen', key: t[0], sub: '英語', prompt: '質問を聞いて、正しい返事は？', main: listenMain(), say: t[0], ja: t[1], reply: t[3], answer: t[3], long: true, choices: choicesFor(t[3], SPEAK_TALK.map((x) => x[3])) };
  }
  // 答え合わせのあとに出す「英文 ＝ 日本語の意味」（正解でも不正解でも出す）
  function listenLine(q) {
    if (!q.say) return '';
    return `<div class="rule">🔊 ${esc(q.say)} ＝ ${esc(q.ja || '')}${q.reply ? `<br>→ ${esc(q.reply)}` : ''}</div>`;
  }
  function mkListenFor(key) {
    const t = SPEAK_TALK.find((x) => x[0] === key); if (t) return mkListenReply(t);
    const w = SPEAK_SENTENCES.find((x) => x[0] === key); return w ? mkListenMeaning(w) : null;
  }
  function buildListen() {
    const wk = S.weak.listen;
    const sent = sampleItems(SPEAK_SENTENCES.map((w) => ({ w, f: false })), 7, 'listen', (x) => x.w[0]);
    const talk = sampleItems(SPEAK_TALK.map((w) => ({ w, f: false })), 3, 'listen', (x) => x.w[0]);
    return shuffle([...sent.map((x, i) => (i < 4 ? mkListenMeaning(x.w) : mkListenWord(x.w))), ...talk.map((x) => mkListenReply(x.w))]).map((q) => ({ ...q, weak: !!wk[q.key] }));
  }
  function pickW(list, n, kind) { const wk = S.weak[kind] || {}; const weak = shuffle(list.filter((w) => wk[w[0]])).slice(0, 1); return shuffle(weak.concat(shuffle(list.filter((w) => !weak.includes(w))).slice(0, n - weak.length))); }
  function buildQuestions(kind) {
    if (kind === 'challenge') {
      const qa = shuffle(BANK.qa).slice(0, 2).map(mkQa);
      return shuffle([...pickW(PAST_FORMS, 3, 'past').map(mkPast), ...pickW(THIRD_FORMS, 2, 'third').map(mkThird), ...pickW(HARD_KANJI, 3, 'hkanji').map(mkHard), ...qa]);
    }
    if (kind === 'listen') return buildListen();
    if (kind === 'verb') return buildVerb();
    if (kind === 'spell') return sampleItems(BANK.spell, QUIZ_LEN, 'spell', (x) => x.a).map(mkSpell);
    if (kind === 'plural') return sampleItems(BANK.plural, QUIZ_LEN, 'plural', (x) => x.q).map(mkPlural);
    if (kind === 'kanji') return sampleItems(BANK.kanji, QUIZ_LEN, 'kanji', (x) => x.q).map(mkKanji);
    if (kind.startsWith('qa:')) { const s = kind.slice(3); return sampleItems(qaItems(s), QUIZ_LEN, 'qa', (x) => x.q).map(mkQa); }
    if (kind === 'third') { const wk = S.weak.third || {}; const weak = shuffle(THIRD_FORMS.filter((w) => wk[w[0]])).slice(0, 4); return shuffle(weak.concat(shuffle(THIRD_FORMS.filter((w) => !weak.includes(w))).slice(0, QUIZ_LEN - weak.length)).map(mkThird)); }
    return buildWeak();
  }
  // 苦手つぶし：5問ずつのセットで最大10問。過去形・3単現の苦手を各セット3問まで先に入れ、残りはほかの苦手で埋める
  function buildWeak() {
    const isVerb = (q) => q.type === 'past' || q.type === 'third';
    const pool = weakPool(); const verb = shuffle(pool.filter(isVerb)); const other = recentFirst(pool.filter((q) => !isVerb(q)));
    const out = [];
    while (out.length < QUIZ_LEN && (verb.length || other.length)) {
      const set = verb.splice(0, 3);
      while (set.length < WEAK_SET && (other.length || verb.length)) set.push(other.length ? other.shift() : verb.shift());
      out.push(...shuffle(set));
    }
    return out.slice(0, QUIZ_LEN);
  }
  // 2026-11-28：苦手リスト（一問一答など）が60問ほどにふくらみ、まだ習っていない範囲の古い苦手もまざって、ボス戦の正答率が 46%・途中でやめた 6/12回だった
  // → 最近まちがえた問題（苦手リストに後から入ったもの）を QUIZ_LEN 問まで先に出す（その中は毎回まぜる）。古い苦手は消さず、そのあとに回す
  function recentFirst(list) {
    const rank = (q) => { const ks = Object.keys(S.weak[q.type] || {}); const i = ks.indexOf(q.key); return i < 0 ? 1e9 : ks.length - 1 - i; };
    const sorted = shuffle(list).sort((a, b) => rank(a) - rank(b));
    return shuffle(sorted.slice(0, QUIZ_LEN)).concat(shuffle(sorted.slice(QUIZ_LEN)));
  }
  // 苦手つぶしで実際に出せる問題（スプレッドシートで「お休み」にした問題などは入らない）
  function weakPool() {
    const qs = [];
    BANK.spell.filter((x) => S.weak.spell[x.a]).forEach((x) => qs.push(mkSpell(x)));
    BANK.plural.filter((x) => S.weak.plural[x.q]).forEach((x) => qs.push(mkPlural(x)));
    BANK.kanji.filter((x) => S.weak.kanji[x.q]).forEach((x) => qs.push(mkKanji(x)));
    BANK.qa.filter((x) => S.weak.qa[x.q]).forEach((x) => qs.push(mkQa(x)));
    PAST_FORMS.filter((w) => S.weak.past[w[0]]).forEach((w) => qs.push(mkPast(w)));
    THIRD_FORMS.filter((w) => S.weak.third[w[0]]).forEach((w) => qs.push(mkThird(w)));
    HARD_KANJI.filter((w) => S.weak.hkanji[w[0]]).forEach((w) => qs.push(mkHard(w)));
    Object.keys(S.weak.listen).map(mkListenFor).filter(Boolean).forEach((q) => qs.push(q));
    return qs;
  }
  function quizName(kind) {
    if (kind === 'ek:menu') return S.ek.scout ? '英検カップ 今日のメニュー' : `${EIKEN.name} 実力チェック`;
    if (kind.startsWith('rush:')) return `${RUSH.sec}秒ラッシュ ${rushName(kind.slice(5))}`;
    if (kind === 'exam:weak') return '今日やる苦手（書いて答える）';
    if (kind.startsWith('examfull:')) return kind.slice(9) + ' 本番形式の通し';
    if (kind.startsWith('exam:')) return kind.slice(5) + ' テスト形式';
    if (/^why[01]?:/.test(kind)) return kind.slice(kind.indexOf(':') + 1) + ' 理由を書く';
    if (kind.startsWith('build:')) return '英作文の段階練習';
    return { speak: 'スピーキング', listen: 'リスニング', spell: 'スペル・シュート', plural: '複数形チャレンジ', kanji: '漢字よみ速攻', weak: '苦手つぶし', challenge: 'チャレンジ（上級）', verb: '動詞の形トレーニング', third: '3単現の s（書く）', kwrite: '漢字かき取り', swrite: '社会の用語かき取り' }[kind] || (kind.startsWith('qa:') ? kind.slice(3) + ' 一問一答' : kind);
  }
  function quizSubject(kind) {
    return kind === 'kanji' ? '国語' : kind === 'weak' || kind === 'challenge' ? '全教科' : kind.startsWith('qa:') ? (SUBJECTS.includes(kind.slice(3)) ? kind.slice(3) : '全教科') : '英語';
  }
  // 2026-12-18 Daisuke「HOW を大文字で書いて×になった。どっちでもいけるように。細かいことも大事」
  // 答えが変わらないちがい（大文字・小文字、全角・半角、空白の多さ・前後の空白、最後の「.」「?」）は正解にして、ふつうの書き方をひとこと見せる
  const softW = (s) => String(s).replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/　/g, ' ');
  const softNorm = (s) => softW(s).replace(/[’‘`]/g, "'").trim().replace(/\s+/g, ' ').replace(/\s+([?.!,])/g, '$1').replace(/[.?!。？！]+$/, '').trim().toLowerCase();
  function softNote(ans, val) {
    const a = String(ans);
    // 大文字・小文字はそのままで、ちがうのが「!」「.」「?」や空白だけの時
    if (val != null && softW(val).trim().replace(/\s+/g, ' ').replace(/[.?!。？！]+$/, '') === a.replace(/[.?!]+$/, '')) return `正解！（ふつうは「${a}」と書くよ）`;
    if (/^[a-z][a-z' -]*[.?]?$/.test(a)) return `正解！（ふつうは小文字で ${a} と書くよ）`;
    if (/^[A-Z]/.test(a) && /[a-z]/.test(a) && / /.test(a)) return `正解！（文の最初は大文字で「${a}」と書くよ）`;
    return `正解！（ふつうは「${a}」と書くよ）`;
  }
  function judgeText(q, val) {
    const v = val.trim().replace(/\s+/g, ' ');
    if (v === q.answer) return 'ok';
    if (softNorm(v) === softNorm(q.answer)) return 'soft';
    return 'ng';
  }
  // ルールカードを出すゲーム：苦手つぶし（文法の問題が入っている時）と、まだ8問以上取れていない複数形・動詞の形
  // チャレンジ（おこづかいに関係する上級ゲーム）には出さない
  const BOSS_RC = (set, noBack) => ({ types: ['past', 'third'], boss: true, set, noBack });
  const needsRuleCard = (kind) => kind === 'weak' || ((kind === 'plural' || kind === 'verb' || kind === 'third') && (S.best[kind] || 0) < 8);
  function startQuiz(kind) {
    if (kind === 'kwrite' || kind === 'swrite') { startKwrite(kind === 'swrite'); return; }
    // 書いて答える練習（テスト形式・理由を書く・英作文）
    if (kind.startsWith('exam')) { startExam(kind); return; }
    if (/^why[01]?:/.test(kind)) { startWhy(kind.slice(kind.indexOf(':') + 1), kind[3] === ':' ? null : Number(kind[3])); return; }
    if (kind.startsWith('build:')) { startBuild(); return; }
    const qs = buildQuestions(kind);
    if (!qs.length) { toast('苦手リストは空っぽ！ すごい！'); return; }
    // ボス戦は、最初のセットに出る過去形・3単現だけを1枚で見せる（2セット目の前にもう1枚）
    const card = !needsRuleCard(kind) ? '' : kind === 'weak' ? ruleCard(qs.slice(0, WEAK_SET), BOSS_RC(1)) : ruleCard(qs);
    if (!card) { runQuiz(kind, qs); return; }
    overlay(card, { closeOnTap: false, cls: 'solid', onMount: (el, close) => { el.addEventListener('click', (e) => { const b = e.target.closest('[data-rc]'); if (!b) return; sfx.tap(); close(); if (b.dataset.rc === 'go') runQuiz(kind, qs); }); } });
  }
  function runQuiz(kind, qs) {
    const names = { [kind]: quizName(kind) };
    const CLOCK = kind === 'challenge' ? 15 : SHOT_CLOCK;
    const st = { i: 0, answered: 0, ok: 0, combo: 0, maxCombo: 0, pts: 0, miss: [], timer: null, left: CLOCK, locked: false, ended: false, t0: Date.now() };
    // 苦手つぶしは WEAK_SET 問ずつのセット。セットの区切りで「もう1セット？／ここで終わる」を聞く
    const setOf = kind === 'weak' && qs.length > WEAK_SET ? WEAK_SET : 0;
    const el = document.createElement('div'); el.className = 'ov';
    el.style.background = 'radial-gradient(circle at 50% 30%, #1b2a55, #05070d)';
    el.innerHTML = `<div class="quiz">
      <div class="qhead"><button class="qclose" data-q="quit">✕ やめる</button><div class="qprog"><i></i></div><div class="combo"></div></div>
      <div class="qbody">
        ${kind === 'weak' ? '<div class="boss"><span class="boss-e">👾</span><span class="boss-bar"><i></i></span><span class="boss-hp"></span></div>' : ''}
        <div class="shotclock"><svg width="76" height="76"><circle cx="38" cy="38" r="33" stroke="#26324f" stroke-width="7" fill="none"/><circle class="ring" cx="38" cy="38" r="33" stroke="#ff5a5a" stroke-width="7" fill="none" stroke-linecap="round" stroke-dasharray="207.3" stroke-dashoffset="0"/></svg><b>24</b></div>
        <div class="qprompt"></div><div class="qmain"></div><div class="qhint"></div>
        <form class="qform" style="width:100%" autocomplete="off"><input class="qinput" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" enterkeyhint="send"><button class="btn big" style="margin-top:10px">SHOOT 🏀</button></form>
        <div class="choices"></div>
        <div class="judge"></div><div class="answer"></div>
      </div></div>`;
    document.body.appendChild(el);
    const q$ = (s) => el.querySelector(s);
    const input = q$('.qinput');

    function tick() {
      clearInterval(st.timer);
      st.left = CLOCK;
      const ring = q$('.ring'); const num = q$('.shotclock b');
      let t0 = Date.now(); let last = t0;
      st.timer = setInterval(() => {
        // アプリを離れていた間・「やめる？」の窓が出ていた間は時計を止める（もどったら時間切れで✕、にしない）
        const now = Date.now(); if (document.hidden || now - last > 1000) t0 += now - last; last = now;
        const left = Math.max(0, CLOCK - (now - t0) / 1000);
        ring.style.strokeDashoffset = String(207.3 * (1 - left / CLOCK));
        num.textContent = Math.ceil(left);
        if (left <= 0) { clearInterval(st.timer); answer(null); }
      }, 100);
    }
    function show() {
      const q = qs[st.i];
      st.locked = false; st.qt0 = Date.now(); st.bossI = st.i;
      bossDraw();
      if (setOf) {
        const si = Math.floor(st.i / setOf); const sn = Math.min(setOf, qs.length - si * setOf);
        q$('.qprog i').style.width = ((st.i % setOf) / sn) * 100 + '%';
        q$('.qprompt').textContent = `セット${si + 1} ・ ${(st.i % setOf) + 1}/${sn} ・ ${q.prompt}`;
      } else {
        q$('.qprog i').style.width = (st.i / qs.length) * 100 + '%';
        q$('.qprompt').textContent = `${st.i + 1}/${qs.length} ・ ${q.prompt}`;
      }
      q$('.qmain').innerHTML = q.main; q$('.qmain').classList.toggle('long', !!q.long);
      if (q.say) sayEn(q.say);
      q$('.qhint').textContent = q.hint || '';
      q$('.judge').textContent = ''; q$('.judge').className = 'judge';
      q$('.answer').textContent = '';
      const isText = !q.choices;
      q$('.qform').classList.toggle('hidden', !isText);
      q$('.choices').classList.toggle('hidden', isText);
      if (isText) { input.value = ''; input.focus(); }
      else q$('.choices').innerHTML = q.choices.map((c) => `<button class="choice" data-c="${esc(c)}">${esc(c)}</button>`).join('');
      tick();
    }
    // 苦手つぶしはボス戦：正解でボスの HP が減る（見せ方だけ）。セットごとに1体
    function bossState() {
      const si = setOf ? Math.floor((st.bossI || 0) / setOf) : 0;
      const size = setOf ? Math.min(setOf, qs.length - si * setOf) : qs.length;
      return { size, left: Math.max(0, size - (st.ok - (st.setOk || 0))) };
    }
    function bossDraw(hit) {
      const b = q$('.boss'); if (!b) return;
      const { left, size } = bossState();
      b.querySelector('i').style.width = (left / size) * 100 + '%';
      b.querySelector('.boss-hp').textContent = `HP ${left}`;
      if (hit) { b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
    }
    function setCombo() {
      const c = q$('.combo');
      c.textContent = st.combo >= FEVER_AT ? `🔥 ZONE ×${st.combo}` : st.combo >= 3 ? `🔥 ON FIRE ×${st.combo}` : st.combo > 0 ? `${st.combo} COMBO` : '';
      c.className = 'combo' + (st.combo >= FEVER_AT ? ' fever-t' : st.combo >= 3 ? ' fire' : '');
      el.classList.toggle('fever', st.combo >= FEVER_AT);
    }
    function answer(val, btn) {
      if (st.locked || st.ended) return;
      st.locked = true;
      st.answered++;
      clearInterval(st.timer);
      const q = qs[st.i];
      let res = val == null ? 'time' : q.choices ? (val === q.answer ? 'ok' : 'ng') : judgeText(q, val);
      const soft = res === 'soft'; if (soft) res = 'ok';
      // 次の問題へ進む予約を先に入れる（このあとの演出や記録で何か起きても、画面が固まらないように）
      const wait = res === 'ok' ? (q.say ? 1800 : whyOf(q) ? 2000 : 550) : q.say ? 4200 : whyOf(q) ? 4500 : ruleTip(q) ? 3200 : 1500; // テンポよく次へ（「なぜ？」は読める長さ）
      setTimeout(() => { if (st.ended) return; st.i++; if (st.i >= qs.length) finish(false); else if (setOf && st.i % setOf === 0) setBreak(); else show(); }, wait);
      const j = q$('.judge');
      const wk = q.gen ? null : S.weak[q.type];
      if (res === 'ok') {
        st.ok++; st.combo++; st.maxCombo = Math.max(st.maxCombo, st.combo);
        const p = 1; st.pts += p;
        j.textContent = st.combo >= 3 ? `🔥 ${pick(SHOT_WORDS)}` : `NICE! +${p}`; j.className = 'judge ok';
        // 2026-12-13：4択の正解では苦手を消さない（「選べる」だけで消えて、テストで書けなかったため）。
        // 入力して正解した時だけ1段階進む → 1日後・3日後・7日後にも書けたら卒業（srsOk）。リスニングは今までどおり1つ減る
        if (wk && wk[q.key] && !q.drill) weakHit(q.type, q.key, !q.choices);
        sfx.combo(st.combo); if (st.combo >= 3) confetti(25);
        if (btn) btn.classList.add('ok');
        juiceHit(btn, st.combo, Date.now() - st.qt0);
        bossDraw(true);
        // リスニングは正解でも意味を見せる（聞いた英語と意味を結びつける）
        if (q.say) q$('.answer').innerHTML = listenLine(q);
        // 社会は正解でも「なぜ？」を見せる（理由とセットで覚える）
        else if (whyOf(q)) q$('.answer').innerHTML = `<div class="rule why">📖 ${esc(whyOf(q))}</div>`;
        if (soft) q$('.answer').innerHTML += `<div class="rule">✅ ${esc(softNote(q.answer, val))}</div>`;
      } else {
        st.combo = 0;
        // 自動で作る数学の問題（q.gen）は毎回数字が変わるので、苦手には入れない（wk が無い）
        if (wk) { wk[q.key] = (wk[q.key] || 0) + 1; srsMiss(q.type, q.key); }
        if (wk && q.type === 'calc') { const ks = Object.keys(wk); if (ks.length > 30) delete wk[ks[0]]; }
        st.miss.push(q);
        j.textContent = res === 'time' ? '⏰ ショットクロック！' : 'MISS…'; j.className = 'judge ng';
        const tip = ruleTip(q); const why = whyOf(q);
        q$('.answer').innerHTML = `正解：${esc(q.answer)}${listenLine(q)}${tip ? `<div class="rule">💡 ${esc(tip)}</div>` : ''}${why ? `<div class="rule why">📖 なぜ？ ${esc(why)}</div>` : ''}`;
        res === 'time' ? sfx.buzzer() : sfx.ng();
        if (btn) btn.classList.add('ng');
        buzz(60); q$('.qmain').classList.add('shake-x'); setTimeout(() => q$('.qmain') && q$('.qmain').classList.remove('shake-x'), 400);
        el.querySelectorAll('.choice').forEach((b) => { if (b.dataset.c === q.answer) b.classList.add('ok'); });
        // まちがえたら、ゆっくりもう一度読み上げる
        if (q.say) setTimeout(() => { if (!st.ended) sayEn(q.say, true); }, 600);
      }
      save();
      setCombo();
    }
    // セットの区切り。ここで終わっても「途中でやめた」にはならない（5問以上ぜんぶ正解ならチケットもそのまま）
    function setBreak() {
      if (document.activeElement) document.activeElement.blur(); // iPhone のキーボードを閉じる
      const d = day();
      const left = qs.length - st.i; const all = st.ok === st.i;
      // ここまで全問正解（5問以上）なら、チケットはこの時点で渡す（続けてまちがえても、やめても消えない）
      if (all && st.i >= WEAK_BONUS_MIN && !d.wkt) { d.wkt = 1; S.tickets++; st.weakTicket = true; save(); }
      sfx.coin(); if (all) confetti(60);
      overlay(`<div class="tut"><div class="tut-step">🎯 セット${st.i / setOf} クリア！</div>
        <div class="big" style="font-family:var(--display);font-weight:800;font-size:56px">${st.ok}<span style="font-size:24px">/${st.i}</span></div>
        <div class="coach-mini" style="margin:8px 0 14px">${coachFace(all ? 'fire' : 'wink')}<span>${all ? 'ぜんぶ正解！ いい流れだ 🔥' : 'ナイスファイト！ まちがえた問題は、また苦手つぶしに出るぞ'}</span></div>
        ${st.weakTicket ? '<div class="newtag">🎯 5問ぜんぶ正解！ 🎟️ +1</div>' : ''}
        <button class="btn big" data-set="next">もう1セット（あと${left}問）▶</button>
        <button class="btn ghost" data-set="end" style="margin-top:10px">ここで終わる</button></div>`, {
        closeOnTap: false, cls: 'solid',
        onMount: (o, close) => { o.addEventListener('click', (e) => { const b = e.target.closest('[data-set]'); if (!b) return; sfx.tap(); close(); if (b.dataset.set === 'next') { st.setOk = st.ok; nextSet(); } else finish(false, true); }); },
      });
    }
    // 次のセットの前に、そのセットに出る過去形・3単現のルールカードを1枚（なければすぐ始める）
    function nextSet() {
      const nc = ruleCard(qs.slice(st.i, st.i + setOf), BOSS_RC(Math.floor(st.i / setOf) + 1, true));
      if (!nc) { show(); return; }
      overlay(nc, { closeOnTap: false, cls: 'solid', onMount: (o, close) => { o.addEventListener('click', (e) => { if (!e.target.closest('[data-rc]')) return; sfx.tap(); close(); show(); }); } });
    }
    function finish(quit, early) {
      if (st.ended) return;
      st.ended = true;
      clearInterval(st.timer);
      el.classList.remove('fever'); // 結果は読みやすい背景で
      if (window.speechSynthesis) speechSynthesis.cancel();
      const n = quit || early ? st.answered : qs.length;
      if (quit && n === 0) { el.remove(); return; }
      const d = day();
      const perfect = !quit && n >= QUIZ_LEN && st.ok === n;
      let ticket = false;
      if (perfect) { st.pts += 2; if (d.perfect < 2) { d.perfect++; S.tickets++; ticket = true; } if (kind === 'challenge') d.cp = (d.cp || 0) + 1; }
      // 苦手つぶし：WEAK_BONUS_MIN 問以上を全問正解でチケット（1日1回。10問の全問正解チケットとは別枠）
      let weakTicket = !!st.weakTicket; // セットの区切りで先に渡した分
      if (kind === 'weak' && !quit && n >= WEAK_BONUS_MIN && st.ok === n && !d.wkt) { d.wkt = 1; S.tickets++; weakTicket = true; }
      const allOk = !quit && n > 0 && st.ok === n; // 見出し・コーチのことば用（チケットの判定には使わない）
      const bossDown = kind === 'weak' && !quit && bossState().left === 0;
      if (bossDown) S.boss = (S.boss || 0) + 1;
      if (kind !== 'weak') S.best[kind] = Math.max(S.best[kind] || 0, st.ok);
      markPlayed(kind, st.ok, st.maxCombo);
      const subject = quizSubject(kind);
      const sec = Math.round((Date.now() - st.t0) / 1000);
      const info = { kind, n, ok: st.ok, maxCombo: st.maxCombo, miss: st.miss.map((q) => q.key), sec, quit: quit || undefined, weakBonus: weakTicket || undefined };
      const r = st.pts > 0 ? addPoints(st.pts, 'quiz', names[kind], subject, info) : null;
      if (!r) { save(); logEvent('quiz', names[kind], subject, 0, info); }
      const tips = [...new Set(st.miss.map(ruleTip).filter(Boolean))];
      const tot = st.pts + (r && r.tipoff ? 1 : 0);
      if (perfect || allOk) { sfx.fanfare(); confetti(220); emojiRain(['🔥', '💯', '🏀', '🏆'], 28); } else if (st.ok >= n * 0.7) { sfx.coin(); confetti(80); } else sfx.tap();
      el.querySelector('.quiz').innerHTML = `<div class="qbody result">
        <div style="font-family:var(--display);font-weight:800;font-size:18px">${esc(names[kind])}</div>
        ${resultStars(st.ok, n)}
        <div class="big"><span class="count-up">0</span><span style="font-size:28px">/${n}</span></div>
        <div class="lvup-title ${perfect || allOk ? 'rainbow' : ''}" style="font-size:${perfect || allOk ? 40 : 30}px">${bossDown ? 'BOSS DOWN!!' : kind === 'weak' ? `👾 あと HP ${bossState().left}` : perfect || allOk ? 'PERFECT!!' : st.ok >= n * 0.7 ? 'GREAT!' : 'NICE TRY!'}</div>
        <div class="shot-pts" style="opacity:1">+${tot} PTS</div>
        ${st.maxCombo >= 3 ? `<div class="note">最大 ${st.maxCombo} 連続正解 🔥</div>` : ''}
        ${ticket ? '<div class="newtag">全問正解ボーナス 🎟️ +1</div>' : ''}
        ${weakTicket ? '<div class="newtag">🎯 苦手つぶしボーナス 🎟️ +1</div>' : ''}
        ${perfect && kind === 'challenge' && (d.cp || 0) <= ALLOWANCE.perfectPerDay ? `<div class="reward-big">💰 チャレンジ全問正解！ おこづかい +${ALLOWANCE.perfect}円</div>` : ''}
        ${st.miss.length ? `<ul>${st.miss.map((q) => `<li>${['kanji', 'qa', 'hkanji', 'past', 'third', 'listen', 'calc'].includes(q.type) ? esc(q.key) + ' → ' + esc(q.answer) : esc(q.answer)}${whyOf(q) ? `<div class="miss-why">📖 ${esc(whyOf(q))}</div>` : ''}</li>`).join('')}</ul><div class="note">↑ 紙に3回書いて覚えよう ✍️（苦手つぶしにも出るよ）</div>` : ''}
        ${coachQuizLine(perfect || allOk, st.ok, n)}
        ${tips.length ? `<div class="rulebox"><b>💡 ルールのおさらい</b>${tips.map((t) => `<div>・${esc(t)}</div>`).join('')}</div>` : ''}
        ${socSumOn() && (kind === 'qa:社会' || st.miss.some((q) => q.sub === '社会')) ? '<button class="btn ghost" style="width:100%;margin-top:10px" data-q="socsum">📖 社会まとめで流れを確認する ›</button>' : ''}
        ${kind !== 'verb' && PAST_FORMS.length && st.miss.some((q) => q.type === 'past' || q.type === 'third') ? '<button class="btn ghost" style="width:100%;margin-top:10px" data-q="verb">🧩 動詞の形トレーニング（4択）で練習する ›</button>' : ''}
        ${paperNudge()}
        <div class="row" style="width:100%;margin-top:14px"><button class="btn ghost" style="flex:1" data-q="again">${kind === 'weak' ? 'もう1セット' : 'もう1回'}</button><button class="btn" style="flex:1" data-q="close">とじる</button></div>
      </div>`;
      countUp(el.querySelector('.count-up'), st.ok);
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-q]'); if (!a) return;
        el.remove();
        if (r) await afterEffects(r); else render();
        if (a.dataset.q === 'again') startQuiz(kind);
        else if (a.dataset.q === 'verb') startQuiz('verb');
        else if (a.dataset.q === 'socsum') openSocSum();
      });
    }
    el.addEventListener('click', (e) => {
      const lb = e.target.closest('[data-listen]'); if (lb) { const q = qs[st.i]; if (q && q.say) sayEn(q.say, lb.dataset.listen === 'slow'); return; }
      const c = e.target.closest('.choice'); if (c) { answer(c.dataset.c, c); return; }
      const qz = e.target.closest('[data-q="quit"]');
      if (qz) { if (confirm('やめる？（ここまでの正解は得点になるよ）')) finish(true); }
    });
    q$('.qform').addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim()) answer(input.value); });
    sfx.buzzer();
    show();
  }

  // ---------- 漢字かき取り（紙に書く練習。アプリは読みと例文を出して、答え合わせを手伝うだけ） ----------
  // ① 読みを見て紙に書く → ② 答えを見て、書けなかった漢字をタップ → ③ 記録。終わると「漢字」ミッションが SHOOT される
  // （ミッションの点・BIG WIN の数え方はいつもと同じ。書けなかった漢字は次のかき取りで先に出る）
  const kwLine = (w) => esc(w[2]).replace(/〔(.+?)〕/, '<b class="kw-y">$1</b>');
  // soc＝社会の用語かき取り（SOC_WRITE から出す。苦手は S.weak.swrite に分けて持つ）
  function buildKwrite(soc) {
    const wk = (soc ? S.weak.swrite : S.weak.kwrite) || {};
    const SRC = soc ? SOC_WRITE : typeof KANJI_WRITE_TEST !== 'undefined' && KANJI_WRITE_TEST.list.length >= KANJI_WRITE_LEN && todayStr() <= KANJI_WRITE_TEST.until ? KANJI_WRITE_TEST.list : KANJI_WRITE;
    const weak = shuffle(SRC.filter((w) => wk[w[0]])).slice(0, 5);
    return shuffle(weak.concat(shuffle(SRC.filter((w) => !weak.includes(w))).slice(0, KANJI_WRITE_LEN - weak.length)));
  }
  function startKwrite(soc) {
    const qs = buildKwrite(soc); const t0 = Date.now(); const ng = new Set();
    const el = document.createElement('div'); el.className = 'ov solid kw';
    const step1 = () => {
      el.innerHTML = `<div class="tut kw-box"><div class="tut-step">${soc ? '🖊️ 社会の用語かき取り' : '✍️ 漢字かき取り'} ${qs.length}問</div>
        <div class="coach-mini" style="margin:6px 0 10px">${coachFace('wink')}<span>紙とえんぴつを用意！ <b class="kw-y">黄色の読み</b>を漢字にして、紙に書こう。全部書けたら答え合わせだ${soc ? '。頭に浮かんだら、手で書けるかが勝負！' : ''}</span></div>
        <ol class="kw-list">${qs.map((w) => `<li>${kwLine(w)}</li>`).join('')}</ol>
        <button class="btn big" data-kw="check">書けた！ 答え合わせ ▶</button><button class="btn ghost" data-kw="quit" style="margin-top:10px">やめる</button></div>`;
    };
    const step2 = () => {
      el.innerHTML = `<div class="tut kw-box"><div class="tut-step">✅ 答え合わせ</div>
        <p class="note" style="margin:0 0 8px">紙と見くらべて、<b>書けなかった・まちがえた${soc ? '言葉' : '漢字'}</b>をタップして ❌ にしてね</p>
        <div class="kw-ans">${qs.map((w, i) => `<button class="kw-a ${ng.has(i) ? 'ng' : ''}" data-kwi="${i}"><span class="kw-m">${ng.has(i) ? '❌' : '⭕'}</span><span class="kw-r">${esc(w[1])}</span><b class="kw-k">${esc(w[0])}</b></button>`).join('')}</div>
        <div class="kw-sum">⭕ <b>${qs.length - ng.size}</b> / ${qs.length}</div>
        <button class="btn big" data-kw="done">記録する ✍️</button><button class="btn ghost" data-kw="back" style="margin-top:10px">← 問題にもどる</button></div>`;
    };
    step1();
    document.body.appendChild(el);
    el.addEventListener('click', (e) => {
      const a = e.target.closest('[data-kwi]');
      if (a) { const i = Number(a.dataset.kwi); if (ng.has(i)) ng.delete(i); else ng.add(i); sfx.tap(); const y = el.scrollTop; step2(); el.scrollTop = y; return; }
      const b = e.target.closest('[data-kw]'); if (!b) return;
      sfx.tap();
      const k = b.dataset.kw;
      if (k === 'quit') { if (confirm('やめる？（記録はされないよ）')) el.remove(); }
      else if (k === 'check') { step2(); el.scrollTop = 0; }
      else if (k === 'back') { step1(); el.scrollTop = 0; }
      else if (k === 'done') { el.remove(); finishKwrite(qs, ng, t0, soc); }
    });
  }
  async function finishKwrite(qs, ng, t0, soc) {
    const kind = soc ? 'swrite' : 'kwrite';
    const wk = S.weak[kind];
    // 書けなかった → 明日もう一度。書けた → 1段階進む（出す日が来ているものだけ。3回で卒業）
    qs.forEach((w, i) => { if (ng.has(i)) { wk[w[0]] = (wk[w[0]] || 0) + 1; srsMiss(kind, w[0]); } else if (wk[w[0]]) srsOk(kind, w[0]); });
    const ok = qs.length - ng.size; const miss = qs.filter((w, i) => ng.has(i));
    markPlayed(kind, ok, 0);
    save();
    logEvent('quiz', quizName(kind), soc ? '社会' : '国語', 0, { kind, n: qs.length, ok, miss: miss.map((w) => w[0]), sec: Math.round((Date.now() - t0) / 1000) });
    const hasM = !soc && S.missions.some((m) => m.id === 'kanji'); const done = (S.days[todayStr()] || { m: [] }).m.includes('kanji');
    // 先にミッションを SHOOT（結果画面のまま閉じられても、ミッションは入るように）
    if (hasM && !done) await onMission('kanji', true); // 書き終わったあとなので「今からやる？」は聞かない
    if (ok === qs.length) { sfx.fanfare(); confetti(160); } else sfx.coin();
    let goBoss = false;
    await overlay(`<div class="qbody result" style="max-width:420px">
      <div style="font-family:var(--display);font-weight:800;font-size:18px">${soc ? '🖊️ 社会の用語かき取り' : '✍️ 漢字かき取り'}</div>
      <div class="big">${ok}<span style="font-size:28px">/${qs.length}</span></div>
      <div class="lvup-title" style="font-size:30px">${ok === qs.length ? 'PERFECT!!' : ok >= qs.length * 0.7 ? 'GREAT!' : 'NICE TRY!'}</div>
      ${miss.length ? `<ul>${miss.map((w) => `<li>${esc(w[1])} → ${esc(w[0])}</li>`).join('')}</ul><div class="note">↑ 紙にあと3回書いて覚えよう ✍️（次のかき取りで先に出るよ）</div>` : ''}
      <div class="coach-mini">${coachFace(ok === qs.length ? 'fire' : 'wink')}<span>${esc(ok === qs.length ? soc ? '全部書けた！ これでテストでも書けるぞ 🔥' : '全部書けた！ 漢字もエース級だ 🔥' : '書いた分だけ覚えるぞ。まちがえた字こそ宝物だ')}</span></div>
      <div class="newtag">${soc ? '🖊️ 記録したよ。書けた言葉は、テストでそのまま点になる！' : !hasM ? '漢字ミッションがリストにないので、記録だけしたよ' : done ? '今日の漢字ミッションは もう IN ✓ 練習ナイス！' : '✍️ 漢字ミッション IN！'}</div>
      ${weakTotal() ? `<button class="btn rush-next" data-kwnext="1">👾 つぎは ボス戦 ${WEAK_SET}問 ▶</button>` : ''}</div>`, { lockMs: 900, cls: 'solid kw', onMount: (o, close) => { o.addEventListener('click', (e) => { if (e.target.closest('[data-kwnext]')) { goBoss = true; close(); } }); } });
    render();
    if (goBoss) startQuiz('weak');
  }

  // =====================================================================
  // 書いて答える（テスト形式）・苦手の間隔復習・記述の型・英作文の段階練習（2026-12-13）
  // 11〜12月のテストで「4択では選べるのに、書けない」が点を落とした原因だった → 入力して答える練習を足す。
  // ポイント・チケット・おこづかいは増えない（0P。記録と「今日の勉強時間」には入る＝社会の用語かき取りと同じ扱い）
  // =====================================================================
  const XQ = typeof EXAM_Q !== 'undefined' ? EXAM_Q : [];
  const WQ = typeof WHY_Q !== 'undefined' ? WHY_Q : [];
  const BQ = typeof BUILD_Q !== 'undefined' ? BUILD_Q : [];
  const PHASES = typeof TEST_PHASES !== 'undefined' ? TEST_PHASES : [];
  const EXAM_LEN = 10; const EXAM_FULL = 20; const WK_DAY_MAX = 10; const WHY_LEN = 5; const BUILD_LEN = 6;
  const EXAM_SUBS = ['社会', '理科', '英語', '国語'];

  // ---- 苦手の間隔復習 ----
  // S.weak（まちがえた回数）はそのまま。S.wsr に「何回つづけて書けたか・次に出す日」を別に持つ（保護者画面や集計は S.weak を数字として読むため）
  // まちがえた → 1日後に出す → 書いて正解 → 3日後 → 書いて正解 → 7日後 → 書いて正解で卒業。4択の正解では進まない
  // S.wsr に無い苦手（この仕組みより前からあるもの）は「今日出してよい・0回」として扱う
  const SRS_GAP = [1, 3, 7];
  const SRS_KEEP = ['listen', 'speak', 'calc']; // 「今日やる苦手」に出ないものは今までどおり（正解で1つ減る）
  const srsId = (type, key) => type + '|' + key;
  const srsDue = (type, key) => { const e = S.wsr[srsId(type, key)]; return !e || !e.next || e.next <= todayStr(); };
  function srsMiss(type, key) { if (!SRS_KEEP.includes(type)) S.wsr[srsId(type, key)] = { ok: 0, next: addDays(todayStr(), SRS_GAP[0]) }; }
  // 書いて正解した時だけ呼ぶ。返り値：'grad'＝卒業／'up'＝1段階進んだ／'wait'＝まだ出す日ではない（進めない）／''＝苦手に無い
  function srsOk(type, key) {
    const wk = S.weak[type]; if (!wk || !wk[key]) return '';
    if (!srsDue(type, key)) return 'wait';
    const id = srsId(type, key); const e = S.wsr[id] || { ok: 0 };
    e.ok = (e.ok || 0) + 1;
    if (e.ok >= SRS_GAP.length) { delete wk[key]; delete S.wsr[id]; S.grad = (S.grad || 0) + 1; return 'grad'; }
    e.next = addDays(todayStr(), SRS_GAP[e.ok]); S.wsr[id] = e; return 'up';
  }
  // ふつうのゲームで正解した時。wrote＝入力して答えた（4択ではない）
  function weakHit(type, key, wrote) {
    const wk = S.weak[type]; if (!wk || !wk[key]) return '';
    if (SRS_KEEP.includes(type)) { wk[key]--; if (wk[key] <= 0) delete wk[key]; return 'old'; }
    return wrote ? srsOk(type, key) : '';
  }

  // ---- 出題の形にそろえる ----
  const HAS_KANJI = /[一-龠々]/;
  // 答えの読み（ひらがなで書いた時に △ にするため）。用語かき取り・テスト形式の問題・QA_WORDS の印から引く
  const yomiOf = (ans) => { const w = typeof SOC_WRITE !== 'undefined' && SOC_WRITE.find((x) => x[0] === ans); if (w) return w[1]; const q = XQ.find((x) => x.a === ans && x.y); if (q) return q.y; const f = QA_WORDS.find((x) => x[2] === ans && x[3] && x[3].y); return f ? f[3].y : ''; };
  // 別の正しい書き方（data.js の ALT_ANSWERS）を答えの文字で引く
  const altOf = (a, own) => { const extra = (typeof ALT_ANSWERS !== 'undefined' && ALT_ANSWERS[a]) || []; return [...(own || []), ...extra.filter((x) => !(own || []).includes(x))]; };
  const exFromQ = (x) => ({ ...x, alt: altOf(x.a, x.alt), wt: 'exam', key: x.id, stat: x.s });
  const exFromSoc = (w) => ({ wt: 'swrite', key: w[0], s: '社会', stat: '社会', k: 1, html: kwLine(w), a: w[0], alt: altOf(w[0]), y: w[1], why: (typeof QA_WHY !== 'undefined' && QA_WHY['社会'] && QA_WHY['社会'][w[0]]) || '' });
  function exFromQa(x, opt) {
    const o = opt && typeof opt === 'object' ? opt : {};
    const self = x.s === '数学' || x.a.length > 14 || /[＝=／\/]/.test(x.a);
    return { wt: 'qa', key: x.q, s: x.s, stat: x.s, q: x.q, a: x.a, self: self ? 1 : 0, k: !self && HAS_KANJI.test(x.a) ? 1 : 0, en: /^[A-Za-z0-9 .,'?!-]+$/.test(x.a) ? 1 : 0, alt: altOf(x.a, o.alt), y: o.y || yomiOf(x.a), why: (typeof QA_WHY !== 'undefined' && QA_WHY[x.s] && QA_WHY[x.s][x.a]) || '' };
  }
  // その教科の「書いて答える」問題：EXAM_Q ＋ QA_WORDS で w の印をつけた問題 ＋（社会は）用語かき取りの言葉
  function examPool(sub) {
    const out = XQ.filter((x) => x.s === sub).map(exFromQ);
    QA_WORDS.filter((w) => w[0] === sub && w[3]).forEach((w) => out.push(exFromQa({ s: w[0], q: w[1], a: w[2] }, w[3])));
    if (sub === '社会' && typeof SOC_WRITE !== 'undefined') SOC_WRITE.forEach((w) => out.push(exFromSoc(w)));
    return out;
  }
  const examSubs = () => EXAM_SUBS.filter((s) => examPool(s).length >= 5);
  // 苦手リストのうち、書いて答えられるもの全部
  function weakItems() {
    const out = [];
    const add = (type, key, mk) => { if (S.weak[type] && S.weak[type][key]) out.push({ ...mk(), wt: type, key }); };
    BANK.spell.forEach((x) => add('spell', x.a, () => ({ s: '英語', en: 1, q: `英語で書こう：「${x.q}」`, a: x.a })));
    BANK.plural.forEach((x) => add('plural', x.q, () => ({ s: '英語', en: 1, q: `複数形にしよう：${x.q}${x.h ? `（${x.h}）` : ''}`, a: x.a })));
    PAST_FORMS.forEach((w) => add('past', w[0], () => ({ s: '英語', en: 1, q: `過去形にしよう：${w[0]}（${w[2]}）`, a: w[1] })));
    THIRD_FORMS.forEach((w) => add('third', w[0], () => ({ s: '英語', en: 1, q: `He / She のときの形にしよう：${w[0]}`, a: w[1] })));
    BANK.kanji.forEach((x) => add('kanji', x.q, () => ({ s: '国語', q: `読みをひらがなで書こう：「${x.q}」`, a: x.a })));
    HARD_KANJI.forEach((w) => add('hkanji', w[0], () => ({ s: '国語', q: `読みをひらがなで書こう：「${w[0]}」`, a: w[1] })));
    BANK.qa.forEach((x) => add('qa', x.q, () => exFromQa(x)));
    if (typeof SOC_WRITE !== 'undefined') SOC_WRITE.forEach((w) => add('swrite', w[0], () => exFromSoc(w)));
    const kw = KANJI_WRITE.concat(typeof KANJI_WRITE_TEST !== 'undefined' ? KANJI_WRITE_TEST.list.filter((w) => !KANJI_WRITE.some((v) => v[0] === w[0])) : []);
    kw.forEach((w) => add('kwrite', w[0], () => ({ s: '国語', self: 1, html: `紙に漢字で書こう：${kwLine(w)}`, a: w[0] })));
    XQ.forEach((x) => add('exam', x.id, () => exFromQ(x)));
    return out.map((it) => ({ ...it, alt: altOf(it.a, it.alt), stat: it.stat || it.s }));
  }
  // 今日出す苦手（出す日が来たもの）。最近まちがえたものから。1日 WK_DAY_MAX 問まで
  function dueItems() {
    const rank = (it) => { const ks = Object.keys(S.weak[it.wt] || {}); return ks.length - ks.indexOf(it.key); };
    const due = weakItems().filter((it) => srsDue(it.wt, it.key));
    const hot = shuffle(due.filter((it) => S.wsr[srsId(it.wt, it.key)])); // 出す日を待っていたもの（先に）
    const old = shuffle(due.filter((it) => !S.wsr[srsId(it.wt, it.key)])).sort((a, b) => rank(a) - rank(b));
    return hot.concat(old);
  }
  function dueInfo() {
    const all = dueItems().length; const done = (S.days[todayStr()] || {}).wkd || 0;
    return { all, done, left: Math.min(all, Math.max(0, WK_DAY_MAX - done)) };
  }

  // ---- 答え合わせ ----
  const z2h = (s) => String(s).replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/　/g, ' ').replace(/[〜∼]/g, '~').replace(/−/g, '-');
  const normJa = (s) => z2h(s).replace(/[\s、,・。.「」]/g, '').replace(/ヶ/g, 'ケ').replace(/ヵ/g, 'カ').replace(/[-‐―ｰ]/g, 'ー').toLowerCase();
  const hira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const normEn = (s) => z2h(s).replace(/[’‘`]/g, "'").trim().replace(/\s+/g, ' ').replace(/\s+([?.!,])/g, '$1');
  const looseEn = (s) => normEn(s).toLowerCase().replace(/[?.!,']/g, '').replace(/\s+/g, ' ').trim();
  // 返り値 { r: 'ok' | 'tri' | 'ng', note }。tri＝△（読みは合っている・大文字や ? がちがう）
  function judgeEx(it, val) {
    const ans = [it.a, ...(it.alt || [])];
    const viaAlt = (hit) => (hit && hit !== it.a ? `正解！（「${it.a}」とも書くよ）` : '');
    if (it.en) {
      const v = normEn(val);
      const hit = ans.find((a) => normEn(a) === v);
      if (hit) return { r: 'ok', note: viaAlt(hit) || undefined };
      const sa = ans.find((a) => softNorm(a) === softNorm(val)); if (sa) return { r: 'ok', note: softNote(sa, val) };
      if (ans.some((a) => looseEn(a) === looseEn(val))) return { r: 'tri', note: 'おしい！ 大文字・ピリオド・「?」・「’」をもう一度見よう' };
      return { r: 'ng' };
    }
    const v = normJa(val);
    const hitJa = ans.find((a) => normJa(a) === v);
    if (hitJa) return { r: 'ok', note: viaAlt(hitJa) || undefined };
    const hv = hira(v);
    if ((it.y && hv === hira(normJa(it.y))) || ans.some((a) => hira(normJa(a)) === hv)) return { r: 'tri', note: HAS_KANJI.test(it.a) ? '読みは合ってる！ テストでは漢字で書こう' : /[ァ-ヶ]/.test(it.a) ? 'おしい！ カタカナで書こう' : 'おしい！ ひらがなで書こう' };
    return { r: 'ng', note: HAS_KANJI.test(it.a) && !HAS_KANJI.test(v) ? 'テストでは漢字で書けると点になるよ' : '' };
  }

  // ---- 1問ずつ出して、書いて答える画面（テスト形式・理由を書く・英作文で共通） ----
  // items の mode：なし＝入力して答える／self（it.self）＝紙に書いて自分で採点／'kw'＝記述（キーワードを自分でチェック）／'order'＝語のならべかえ
  function runExam(kind, title, subject, items, opt = {}) {
    if (!items.length) { toast('まだ問題がないよ'); return; }
    const st = { i: 0, res: [], t0: Date.now(), ended: false, grad: 0, composing: false, on: new Set(), picks: [], pool: [] };
    const el = document.createElement('div'); el.className = 'ov solid kw';
    document.body.appendChild(el);
    const clock = () => '⏱ ' + mmss(Math.round((Date.now() - st.t0) / 1000));
    const tmr = setInterval(() => { const t = el.querySelector('.ex-t'); if (t) t.textContent = clock(); }, 1000);
    const modeOf = (it) => it.mode || (it.self ? 'self' : 'text');
    const qHtml = (it) => it.html || esc(it.q).replace(/\n/g, '<br>');
    const head = (it) => `<div class="ex-h"><button class="ex-x" data-ex="quit">✕ やめる</button><span class="ex-n">${st.i + 1} / ${items.length}</span><span class="ex-t">${clock()}</span></div>
      <div class="ex-bar"><i style="width:${(st.i / items.length) * 100}%"></i></div>
      <div class="ex-tag">${esc(it.tag || it.s || '')}${it.k ? ' <b>【漢字で】</b>' : ''}${it.due ? ' ・ 🎯 苦手' : ''}</div>`;
    const kwMark = (it, fill) => { let h = esc(it.a); (it.kw || []).forEach((k, i) => { h = h.replace(esc(k), `<b class="kw-y">${fill ? esc(k) : `（${'①②③④'[i]}）`}</b>`); }); return h; };
    const endOf = (it) => (it.end === undefined ? 'から' : it.end);
    const mark = { ok: '⭕', tri: '△', ng: '❌' };

    function show() {
      const it = items[st.i]; const m = modeOf(it);
      st.on = new Set(); st.picks = []; st.composing = false;
      let body = '';
      if (m === 'text') {
        body = `<form class="ex-f" autocomplete="off"><input class="qinput ex-in" ${it.en ? 'autocapitalize="off" lang="en"' : 'lang="ja"'} autocorrect="off" spellcheck="false" autocomplete="off" enterkeyhint="done" placeholder="${it.en ? '英語で書く' : 'ここに書く'}"><button class="btn big" style="margin-top:10px">答える ✍️</button></form>
          <button class="btn ghost ex-pass" data-ex="pass">わからない（答えを見る）</button>`;
      } else if (m === 'self') {
        body = `<p class="note ex-paper">✍️ 紙に書いてから、答えを見よう</p><button class="btn big" data-ex="reveal">書けた！ 答えを見る ▶</button>`;
      } else if (m === 'kw') {
        body = (it.full
          ? `<p class="note ex-paper">✍️ 紙に <b>1つの文</b> で書こう${endOf(it) ? `。文の終わりは「〜${esc(endOf(it))}。」` : ''}</p>`
          : `<div class="ex-cloze">${kwMark(it, false)}</div><p class="note ex-paper">✍️ ${(it.kw || []).map((k, i) => '①②③④'[i]).join('')} に入る言葉を、紙に書こう</p>`)
          + '<button class="btn big" data-ex="reveal">書けた！ 答えを見る ▶</button>';
      } else if (m === 'order') {
        st.pool = shuffle(it.a.split(' ').map((w, i) => ({ w, i })));
        body = '<div class="bd-line"></div><div class="bd-pool"></div><button class="btn big" data-ex="order" style="margin-top:12px">できた！ ▶</button>';
      }
      el.innerHTML = `<div class="tut kw-box ex">${head(it)}<div class="ex-q">${qHtml(it)}</div>${body}</div>`;
      el.scrollTop = 0;
      if (m === 'order') drawOrder();
      const inp = el.querySelector('.ex-in');
      if (inp) {
        inp.addEventListener('compositionstart', () => { st.composing = true; });
        inp.addEventListener('compositionend', () => { setTimeout(() => { st.composing = false; }, 50); });
        const send = () => { if (items[st.i] !== it || st.res[st.i] || !inp.value.trim()) return; const j = judgeEx(it, inp.value); done(j.r, j.note, inp.value); };
        el.querySelector('.ex-f').addEventListener('submit', (e) => { e.preventDefault(); if (st.composing) { if (e.submitter) setTimeout(send, 120); return; } send(); });
        setTimeout(() => inp.focus(), 60);
      }
    }
    function drawOrder() {
      const line = el.querySelector('.bd-line'); const pool = el.querySelector('.bd-pool'); if (!line) return;
      line.innerHTML = st.picks.length ? st.picks.map((p, n) => `<button class="bd-w on" data-bdr="${n}">${esc(p.w)}</button>`).join('') : '<span class="note">下の語を、正しい順にタップ</span>';
      pool.innerHTML = st.pool.map((p) => `<button class="bd-w ${st.picks.includes(p) ? 'used' : ''}" data-bdp="${p.i}">${esc(p.w)}</button>`).join('');
    }
    // 答えたあと：正解・解説を見せる。self / kw は自分で採点してから次へ
    function done(res, note, val) {
      const it = items[st.i]; const m = modeOf(it);
      if (document.activeElement) document.activeElement.blur();
      const selfMark = m === 'self' && res == null; const kwCheck = m === 'kw';
      const chips = kwCheck ? (it.kw || []).map((k, i) => ({ id: 'k' + i, label: k })).concat(it.full && endOf(it) ? [{ id: 'end', label: `文の終わりが「〜${endOf(it)}。」` }] : []) : [];
      st.chips = chips;
      const resLine = res ? `<div class="ex-res ${res}">${mark[res]} ${res === 'ok' ? pick(['正解！', 'ナイス！', '書けた！']) : res === 'tri' ? 'おしい！' : val == null ? '答えを見て覚えよう' : 'ざんねん…'}</div>${val != null && res !== 'ok' ? `<div class="ex-your">あなたの答え：${esc(val)}</div>` : ''}` : '';
      el.innerHTML = `<div class="tut kw-box ex">${head(it)}<div class="ex-q small">${qHtml(it)}</div>
        ${resLine}
        <div class="ex-a"><small>${kwCheck || m === 'self' ? '模範解答' : '正解'}</small>${kwCheck ? kwMark(it, true) : esc(it.full2 || it.a)}</div>
        ${note ? `<div class="ex-note">💡 ${esc(note)}</div>` : ''}
        ${it.why ? `<div class="rule why ex-why">📖 ${esc(it.why)}</div>` : ''}
        ${selfMark ? `<p class="note">紙と見くらべて、自分で採点しよう</p><div class="ex-self"><button data-exs="ok">⭕<small>書けた</small></button><button data-exs="tri">△<small>おしい</small></button><button data-exs="ng">❌<small>書けなかった</small></button></div>` : ''}
        ${kwCheck ? `<p class="note">紙と見くらべて、<b>書けていたもの</b>をタップ</p><div class="ex-chips">${chips.map((c) => `<button class="ex-chip" data-exc="${c.id}">${esc(c.label)}</button>`).join('')}</div><button class="btn big" data-ex="kwnext">これで採点して 次へ ▶</button>` : ''}
        ${!selfMark && !kwCheck ? `<button class="btn big" data-ex="next">${st.i + 1 >= items.length ? '結果を見る ▶' : '次へ ▶'}</button>` : ''}</div>`;
      el.scrollTop = 0;
      if (res) { record(res); if (res === 'ok') { sfx.ok(); } else if (res === 'tri') sfx.tap(); else { sfx.ng(); buzz(40); } }
    }
    // 1問ぶんの記録（やめても残るように、その場で入れる）
    function record(res) {
      if (st.res[st.i]) return;
      const it = items[st.i]; const d = day();
      st.res[st.i] = res;
      if (it.stat) {
        const e = S.ex[it.stat] = S.ex[it.stat] || { n: 0, ok: 0, tri: 0 };
        e.n++; if (res === 'ok') e.ok++; else if (res === 'tri') e.tri++;
        d.ex = d.ex || {}; const de = d.ex[it.stat] = d.ex[it.stat] || [0, 0]; de[0]++; if (res === 'ok') de[1]++;
      }
      if (it.wt) {
        const wk = S.weak[it.wt] = S.weak[it.wt] || {};
        if (res === 'ok') { if (srsOk(it.wt, it.key) === 'grad') st.grad++; } else { if (res === 'ng' || !wk[it.key]) wk[it.key] = (wk[it.key] || 0) + 1; srsMiss(it.wt, it.key); }
      }
      if (it.due) d.wkd = (d.wkd || 0) + 1;
      if (it.after) it.after(res);
      save();
    }
    function next() { st.i++; if (st.i >= items.length) finish(false); else show(); }
    function finish(quit) {
      if (st.ended) return; st.ended = true; clearInterval(tmr);
      const n = st.res.filter(Boolean).length;
      if (quit && n === 0) { el.remove(); render(); return; }
      const cnt = (r) => st.res.filter((x) => x === r).length;
      const ok = cnt('ok'); const tri = cnt('tri'); const sec = Math.round((Date.now() - st.t0) / 1000);
      const miss = items.filter((it, i) => st.res[i] && st.res[i] !== 'ok');
      if (!quit) { S.best[kind] = Math.max(S.best[kind] || 0, ok); markPlayed(kind, ok, 0); }
      if (opt.onFinish) opt.onFinish({ n, ok, tri, quit });
      save();
      logEvent('quiz', title, subject, 0, { kind, n, ok, tri: tri || undefined, miss: miss.map((it) => it.key || it.id || it.a).slice(0, 20), sec, grad: st.grad || undefined, quit: quit || undefined });
      const all = !quit && ok === n;
      if (all) { sfx.fanfare(); confetti(160); } else sfx.coin();
      const due = dueInfo();
      el.innerHTML = `<div class="qbody result" style="max-width:420px">
        <div style="font-family:var(--display);font-weight:800;font-size:18px">${esc(title)}</div>
        <div class="big">${ok}<span style="font-size:28px">/${n}</span></div>
        <div class="lvup-title" style="font-size:30px">${all ? 'PERFECT!!' : ok >= n * 0.7 ? 'GREAT!' : 'NICE TRY!'}</div>
        <div class="note">⭕ ${ok} ・ △ ${tri} ・ ❌ ${n - ok - tri} ・ ${mmss(sec)}</div>
        ${st.grad ? `<div class="newtag">🎓 苦手を ${st.grad}問 卒業！</div>` : ''}
        ${miss.length ? `<ul>${miss.map((it) => `<li>${esc(it.full2 || it.a)}</li>`).join('')}</ul><div class="note">↑ 紙に3回書いて覚えよう ✍️${miss.some((it) => it.wt) ? '（明日「今日やる苦手」に出るよ）' : ''}</div>` : ''}
        <div class="coach-mini">${coachFace(all ? 'fire' : 'wink')}<span>${esc(all ? '全部書けた！ 書ける＝テストで点になる、だ 🔥' : opt.coach || '選べるより、書けるが強い。書けなかった言葉こそ宝物だ')}</span></div>
        <div class="newtag" style="font-size:14px">✍️ 記録したよ（ポイントは入らない練習。勉強時間には入る）</div>
        ${(opt.more || []).map((b) => `<button class="btn ghost" style="width:100%;margin-top:10px" data-exm="${esc(b[0])}">${esc(b[1])}</button>`).join('')}
        ${opt.due && due.left > 0 ? `<button class="btn rush-next" data-exm="exam:weak">🎯 苦手をあと ${due.left}問 ▶</button>` : ''}
        <div class="row" style="width:100%;margin-top:14px"><button class="btn ghost" style="flex:1" data-exm="${esc(kind)}">もう1回</button><button class="btn" style="flex:1" data-exm="">とじる</button></div></div>`;
      el.scrollTop = 0;
    }
    el.addEventListener('click', (e) => {
      const xm = e.target.closest('[data-exm]');
      if (xm) { sfx.tap(); el.remove(); render(); if (xm.dataset.exm) startQuiz(xm.dataset.exm); return; }
      const sm = e.target.closest('[data-exs]');
      if (sm) { const r = sm.dataset.exs; record(r); if (r === 'ok') sfx.ok(); else sfx.tap(); next(); return; }
      const ch = e.target.closest('[data-exc]');
      if (ch) { const id = ch.dataset.exc; if (st.on.has(id)) st.on.delete(id); else st.on.add(id); ch.classList.toggle('on', st.on.has(id)); sfx.tap(); return; }
      const bp = e.target.closest('[data-bdp]');
      if (bp) { const p = st.pool.find((x) => String(x.i) === bp.dataset.bdp); if (p && !st.picks.includes(p)) { st.picks.push(p); sfx.tap(); drawOrder(); } return; }
      const br = e.target.closest('[data-bdr]');
      if (br) { st.picks.splice(Number(br.dataset.bdr), 1); sfx.tap(); drawOrder(); return; }
      const b = e.target.closest('[data-ex]'); if (!b) return;
      const k = b.dataset.ex; const it = items[st.i];
      if (k === 'quit') { if (confirm('やめる？（ここまでの答えは記録されるよ）')) finish(true); }
      else if (k === 'pass') done('ng', '', null);
      else if (k === 'reveal') { sfx.tap(); done(null); }
      else if (k === 'order') { if (st.picks.length < st.pool.length) { toast('全部の語を使おう'); return; } const v = st.picks.map((p) => p.w).join(' '); done(v === it.a ? 'ok' : 'ng', '', v); }
      else if (k === 'kwnext') { const total = (st.chips || []).length; const got = st.on.size; const r = got >= total ? 'ok' : got > 0 ? 'tri' : 'ng'; record(r); if (r === 'ok') sfx.ok(); else sfx.tap(); next(); }
      else if (k === 'next') { sfx.tap(); next(); }
    });
    sfx.buzzer();
    show();
  }

  // ---- 入口 ----
  // exam:weak＝今日やる苦手／exam:<教科>＝テスト形式 10問／examfull:<教科>＝本番形式の通し 20問（時間をはかる）
  function startExam(kind) {
    if (kind === 'exam:weak') {
      const info = dueInfo();
      if (!info.all) { toast(weakItems().length ? '今日出す苦手はもうないよ。次は出す日が来たら出るよ 👍' : '苦手リストは空っぽ！ すごい！'); return; }
      if (!info.left) { toast(`今日の苦手 ${WK_DAY_MAX}問はクリアずみ！ つづきは明日 👍`); return; }
      runExam(kind, '今日やる苦手（書いて答える）', '全教科', dueItems().slice(0, info.left).map((it) => ({ ...it, due: 1 })), { due: true, coach: 'まちがえた問題は明日もう一度。3回書けたら卒業だ' });
      return;
    }
    const full = kind.startsWith('examfull:'); const sub = kind.slice(kind.indexOf(':') + 1);
    const pool = examPool(sub); const len = full ? EXAM_FULL : EXAM_LEN;
    const weak = shuffle(pool.filter((it) => (S.weak[it.wt] || {})[it.key] && srsDue(it.wt, it.key))).slice(0, full ? 8 : 4).map((it) => ({ ...it, due: 0 }));
    const out = weak.slice(); const seen = new Set(out.map((it) => it.a));
    // テストで落とした形（EXAM_Q）を中心に出す。用語かき取りの言葉（読みが見えていて、漢字にする練習）は 10問中3問まで
    const main = shuffle(pool.filter((it) => it.wt !== 'swrite')); const socs = shuffle(pool.filter((it) => it.wt === 'swrite'));
    const take = (list, max) => { for (const it of list) { if (out.length >= max) break; if (seen.has(it.a)) continue; seen.add(it.a); out.push(it); } };
    take(main, len - Math.min(full ? 6 : 3, socs.length)); take(socs, len); take(main, len);
    runExam(kind, quizName(kind), sub, shuffle(out), { coach: full ? '本番も同じだ。書けなかった問題を、今日のうちに紙に3回' : undefined });
  }
  // 記述の「型」：穴あき（キーワードだけ書く）→ 全文（1文で書く）。穴あきで 5問中4問そろったら、次から全文
  function startWhy(sub, force) {
    const lv = force != null ? force : (S.whyLv[sub] || 0);
    const pool = WQ.filter((x) => x.s === sub); if (!pool.length) { toast('まだ問題がないよ'); return; }
    const last = S.whySeen || {}; const t = todayStr();
    const list = shuffle(pool).sort((a, b) => (last[a.id] || '') < (last[b.id] || '') ? -1 : (last[a.id] || '') > (last[b.id] || '') ? 1 : 0).slice(0, WHY_LEN);
    const items = list.map((x) => ({ ...x, mode: 'kw', full: lv >= 1, tag: `${sub} ・ ${lv >= 1 ? '文で書く' : 'キーワードを書く'}`, after: (res) => { S.whySeen = S.whySeen || {}; S.whySeen[x.id] = t; const e = S.wy[sub] = S.wy[sub] || { n: 0, ok: 0, tri: 0 }; e.n++; if (res === 'ok') e.ok++; else if (res === 'tri') e.tri++; } }));
    const kind = 'why:' + sub;
    runExam(kind, quizName(kind), sub, items, {
      coach: lv >= 1 ? '記述は「キーワード＋文の終わり」で点が入る。型で書こう' : 'まずキーワード。これが入っていれば部分点がもらえる',
      onFinish: (r) => { if (!r.quit && lv === 0 && r.n >= WHY_LEN && r.ok >= WHY_LEN - 1) S.whyLv[sub] = 1; },
      more: lv === 0 ? [['why1:' + sub, '✍️ 文で書く に挑戦する ›']] : [['why0:' + sub, '🧩 キーワードだけ（穴あき）で練習する ›']],
    });
  }
  // 英作文：文ごとに ①ならべかえ → ②1語だけ書く → ③全文を書く。正解で次の段階へ、まちがえたら1つ戻る
  function startBuild() {
    if (!BQ.length) { toast('まだ問題がないよ'); return; }
    const lvOf = (x) => S.bld[x.en] || 0;
    // 途中の文（②・③まで来た文）を先に仕上げる → まだの文（BUILD_Q の上から＝テストで落とした文が先）→ 全部できた文の復習
    const rk = (x) => ({ 2: 0, 1: 1, 0: 2 }[lvOf(x)] ?? 3);
    const list = BQ.map((x, i) => [x, i]).sort((a, b) => rk(a[0]) - rk(b[0]) || a[1] - b[1]).slice(0, BUILD_LEN).map((p) => p[0]);
    const items = shuffle(list).map((x) => {
      const cur = lvOf(x); const lv = Math.min(2, cur);
      const after = (res) => { S.bld[x.en] = res === 'ok' ? Math.min(3, cur + 1) : Math.max(0, lv - (res === 'ng' ? 1 : 0)); };
      if (lv === 0) return { s: '英語', en: 1, mode: 'order', tag: '英作文 ① ならべかえ', q: x.ja, a: x.en, after };
      if (lv === 1) {
        let hit = false;
        const cloze = x.en.split(' ').map((w) => { if (!hit && w.replace(/[?.,!]/g, '') === x.b) { hit = true; return '<b class="kw-y">（　　）</b>' + esc(w.slice(x.b.length)); } return esc(w); }).join(' ');
        return { s: '英語', en: 1, tag: '英作文 ② 1語を書く', html: `${esc(x.ja)}<div class="ex-en">${cloze}</div>`, a: x.b, full2: x.en, after };
      }
      return { s: '英語', en: 1, stat: '英語', tag: '英作文 ③ 全文を書く', q: `英語で書こう：「${x.ja}」`, a: x.en, alt: altOf(x.en, x.alt), after };
    });
    runExam('build:英語', quizName('build:英語'), '英語', items, { coach: 'Does のあとは原形。疑問詞は文の最初。形で覚えよう' });
  }
  const buildDone = () => BQ.filter((x) => (S.bld[x.en] || 0) >= 3).length;
  // 一覧や「今日の教科」に出す時の名前と説明。出せない時は null
  function writeInfo(k) {
    if (k === 'exam:weak') { const i = dueInfo(); if (!i.all && !i.done) return null; return { name: `今日やる苦手${i.left ? ` ${i.left}問` : ''}`, sub: '書いて答える ・ 3回書けたら卒業', done: i.left === 0 }; }
    const sub = k.slice(k.indexOf(':') + 1);
    if (k.startsWith('examfull:')) return examPool(sub).length >= 10 ? { name: `${sub} 本番形式の通し`, sub: `書いて答える ・ ${EXAM_FULL}問 ・ 時間をはかる`, done: playedToday(k) } : null;
    if (k.startsWith('exam:')) return examPool(sub).length >= 5 ? { name: `${sub} テスト形式`, sub: `書いて答える ・ ${EXAM_LEN}問 ・ 約5分`, done: playedToday(k) } : null;
    if (k.startsWith('why:')) return WQ.some((x) => x.s === sub) ? { name: `${sub} 理由を書く`, sub: `記述の型 ・ ${WHY_LEN}問`, done: playedToday(k) } : null;
    if (k.startsWith('build:')) return BQ.length ? { name: '英作文の段階練習', sub: `ならべかえ → 1語 → 全文 ・ ${BUILD_LEN}文`, done: playedToday(k) } : null;
    return null;
  }
  const isWriteKind = (k) => /^(exam|examfull|why|why0|why1|build):/.test(k);
  // テスト前の3週間のどこにいるか（data.js の TEST_PHASES）
  const testLeft = (ds = todayStr()) => (S.test.date ? diffDays(ds, S.test.date) : null);
  const testPhase = (ds = todayStr()) => { const l = testLeft(ds); return l == null ? null : PHASES.find((p) => l <= p.from && l >= p.to) || null; };
  // ホームのカード：今日やる苦手 ＋ テスト形式への入口
  function prepCard() {
    const due = dueInfo(); const total = weakItems().length; const ph = testPhase();
    const subs = examSubs(); if (!subs.length && !total) return '';
    const main = due.left > 0
      ? `<button class="prep-go" data-act="quiz" data-kind="exam:weak"><span class="pg-e">🎯</span><span class="pg-t"><b>今日やる苦手：${due.left}問</b><small>書いて正解 → 1日後・3日後・7日後も書けたら卒業 🎓</small></span><span class="pg-a">▶</span></button>`
      : `<div class="prep-ok">${due.done ? '✅ 今日の苦手はクリア！ つづきは明日' : total ? '👍 今日出す苦手はなし（出す日が来たら出るよ）' : '🎉 苦手リストは空っぽ！'}</div>`;
    return `<div class="prep">
      <div class="prep-h"><b>📝 書いて答える</b><span>${ph ? esc(ph.title) : 'テストと同じ形で練習'}</span></div>
      ${main}
      <div class="prep-row">${subs.map((s) => `<button data-act="quiz" data-kind="${ph && ph.id === 'full' ? 'examfull' : 'exam'}:${esc(s)}">${playedToday('exam:' + s) || playedToday('examfull:' + s) ? '✓ ' : ''}${esc(s)}</button>`).join('')}<button data-tab="game">ほか ›</button></div>
      <div class="prep-f">🎓 卒業 <b>${S.grad || 0}</b>問 ・ 苦手 のこり <b>${total}</b>問</div></div>`;
  }
  // ゲーム画面の「テスト形式」の段
  function writeTiles() {
    const t = (k, cls) => { const x = writeInfo(k); return x ? `<button class="tile ${cls}" data-act="quiz" data-kind="${esc(k)}"><span class="t-e">${kindIcon(k)}</span><span class="t-n">${esc(x.name)}</span><span class="t-b">${x.done ? '✓ 今日やった' : esc(x.sub.split(' ・ ').slice(-1)[0])}</span></button>` : ''; };
    const html = t('exam:weak', 'gc-weak') + examSubs().map((s) => t('exam:' + s, 'gc-exam')).join('') + ['理科', '社会', '国語'].map((s) => t('why:' + s, 'gc-why')).join('') + t('build:英語', 'gc-why') + (testPhase() ? examSubs().map((s) => t('examfull:' + s, 'gc-exam')).join('') : '');
    return html ? `<div class="sec-title"><h2>📝 テスト形式（書いて答える）</h2><span>4択なし ・ 0P（記録と時間だけ）</span></div><div class="tiles">${html}</div>` : '';
  }

  function testPhaseLine() {
    const ph = testPhase(); const rg = typeof NEXT_TEST !== 'undefined' && NEXT_TEST.range ? Object.entries(NEXT_TEST.range) : [];
    return (ph ? `<div class="note" style="margin-top:6px">▶ ${esc(ph.title)}<br>${esc(ph.why)}</div>` : S.test.date ? '' : '<div class="note" style="margin-top:6px">日付を入れると、3週間前から「苦手を書いて消す → テスト形式 → 本番形式の通し」の順に出るよ</div>')
      + (rg.length ? `<div class="note" style="text-align:left;margin-top:8px">${rg.map(([s, x]) => `<b>${esc(s)}</b>：${esc(x)}`).join('<br>')}</div>` : '');
  }

  // ---------- 24秒ラッシュ：2択をどんどん。まちがえると2秒へる（2026-11-05） ----------
  // 点は 正解−まちがい（1回 10Pまで）。ポイントがつくのはラッシュ全部で1日2回まで（それ以降は記録だけ。ポイントの増え方をほかのゲームとそろえる）
  // まちがえた問題は苦手リストに入る。2択なので、正解しても苦手は消さない（消えるのは苦手つぶしで正解した時）
  const RUSH = { sec: 24, penalty: 2, maxPts: 10, rounds: 2 };
  const rushModes = () => [['verb', '🧩', '動詞の形'], ['third', '🅢', '3単現の s'], ...(ekLeft() >= 0 ? [['ek', '🏆', '英検単語']] : []), ['kanji', '漢', '漢字よみ'], ...qaSubjects().map((s) => ['qa:' + s, kindIcon('qa:' + s), s])];
  const rushName = (m) => (rushModes().find((x) => x[0] === m) || [m, '', m])[2];
  const rushSubject = (m) => (m === 'verb' || m === 'third' || m === 'ek' ? '英語' : m === 'kanji' ? '国語' : SUBJECTS.includes(m.slice(3)) ? m.slice(3) : '全教科');
  const rushTiles = () => rushModes().map(([m, e, n], i) => `<button class="rush-tile ${i === 0 ? 'main' : ''}" data-act="rush" data-mode="${esc(m)}"><span>${e}</span><b>${esc(n)}</b><small>${S.best['rush:' + m] != null ? `ベスト ${S.best['rush:' + m]}問` : 'NEW'}</small></button>`).join('');
  // 苦手をときどき混ぜる
  function rushPick(list, kind, keyOf) { const wk = S.weak[kind] || {}; const weak = list.filter((x) => wk[keyOf(x)]); return weak.length && Math.random() < 0.5 ? pick(weak) : pick(list); }
  function rushItem(mode) {
    let q;
    if (mode === 'verb') q = Math.random() < 0.6 ? mkVerbPast(rushPick(PAST_FORMS, 'past', (w) => w[0])) : mkVerbThird(rushPick(THIRD_FORMS, 'third', (w) => w[0]));
    else if (mode === 'ek') {
      // 英検の単語：まちがえた語を半分くらい混ぜる。2択なので正解しても「おぼえた」には進めない（まちがえたら復習に戻す）
      const all = ekBank('w'); const low = all.filter((w) => ekBox(w.id) === 0);
      const w = low.length && Math.random() < 0.5 ? pick(low) : pick(all.filter((x) => x.tier === 1));
      q = { type: 'ekw', ekid: w.id, key: w.en, sub: '英語', prompt: '意味は？', main: esc(w.en), answer: w.ja, choices: ekWordChoices(w, 'ja') };
    } else if (mode === 'kanji') q = mkKanji(rushPick(BANK.kanji, 'kanji', (x) => x.q));
    else if (mode === 'third') q = mkVerbThird(rushPick(THIRD_FORMS, 'third', (w) => w[0]));
    else q = mkQa(rushPick(qaItems(mode.slice(3)), 'qa', (x) => x.q));
    const others = q.choices.filter((c) => c !== q.answer);
    return { ...q, other: others.length ? pick(others) : '—' };
  }
  function startRush(mode) {
    if (!rushModes().some((x) => x[0] === mode)) { toast('問題が見つからなかったよ'); render(); return; }
    const kind = 'rush:' + mode;
    const st = { ok: 0, miss: [], combo: 0, maxCombo: 0, ended: false, locked: false, end: Date.now() + RUSH.sec * 1000, t0: Date.now(), q: null, lastSec: 99, timer: null };
    const el = document.createElement('div'); el.className = 'ov rush';
    el.innerHTML = `<div class="quiz"><div class="qhead"><button class="qclose" data-u="quit">✕ やめる</button><div class="qprog rush-bar"><i></i></div><div class="combo rush-sc">0</div></div>
      <div class="qbody"><div class="rush-t"></div><div class="rush-q"></div><div class="rush-c"></div><div class="rush-cb"></div></div></div>`;
    document.body.appendChild(el);
    const q$ = (x) => el.querySelector(x);
    function next() {
      let q; let tries = 0;
      do { q = rushItem(mode); tries++; } while (st.q && q.key === st.q.key && tries < 6);
      st.q = q; st.locked = false;
      q$('.rush-q').innerHTML = `<div class="rush-m ${q.long ? 'long' : ''}">${q.main}</div>`;
      q$('.rush-q').classList.remove('in'); void q$('.rush-q').offsetWidth; q$('.rush-q').classList.add('in');
      q$('.rush-c').innerHTML = shuffle([q.answer, q.other]).map((c) => `<button class="rush-b" data-u="a" data-c="${esc(c)}">${esc(c)}</button>`).join('');
    }
    function pick1(val, b) {
      if (st.locked || st.ended) return;
      st.locked = true;
      const q = st.q;
      if (val === q.answer) {
        st.ok++; st.combo++; st.maxCombo = Math.max(st.maxCombo, st.combo);
        b.classList.add('ok'); sfx.combo(st.combo); juiceHit(b, st.combo, 9999);
        el.classList.toggle('fever', st.combo >= FEVER_AT);
        q$('.rush-sc').textContent = st.ok;
        q$('.rush-cb').textContent = st.combo >= FEVER_AT ? `🔥 ZONE ×${st.combo}` : st.combo >= 2 ? `${st.combo} COMBO` : '';
        setTimeout(() => { if (!st.ended) next(); }, 180);
      } else {
        st.combo = 0; st.miss.push(q); st.end -= RUSH.penalty * 1000;
        if (q.ekid) { ekMark(q.ekid, false); save(); }
        const wk = q.gen ? null : S.weak[q.type];
        if (wk && (wk[q.key] || (st.added || 0) < 3)) { if (!wk[q.key]) st.added = (st.added || 0) + 1; wk[q.key] = (wk[q.key] || 0) + 1; srsMiss(q.type, q.key); }
        b.classList.add('ng'); sfx.ng(); buzz(60);
        el.classList.remove('fever'); q$('.rush-cb').textContent = '';
        el.querySelectorAll('.rush-b').forEach((x) => { if (x.dataset.c === q.answer) x.classList.add('ok'); });
        const r = b.getBoundingClientRect(); floatText(r.left + r.width / 2, r.top, `-${RUSH.penalty}秒`, 'minus');
        q$('.rush-q').classList.add('miss'); setTimeout(() => q$('.rush-q') && q$('.rush-q').classList.remove('miss'), 400);
        setTimeout(() => { if (!st.ended) next(); }, 650);
      }
    }
    function finish(quit) {
      if (st.ended) return; st.ended = true;
      clearInterval(st.timer);
      el.classList.remove('fever');
      if (quit && !st.ok && !st.miss.length) { save(); el.remove(); render(); return; }
      const d = day();
      // まちがいの分は引く（当てずっぽうで点が入らないように）。点がつかなかった回は回数に数えない
      const net = Math.min(RUSH.maxPts, Math.max(0, st.ok - st.miss.length));
      const over = (d.rush || 0) >= RUSH.rounds;
      const pts = net > 0 && !over ? net : 0;
      if (pts > 0) d.rush = (d.rush || 0) + 1;
      const record = !quit && st.ok > (S.best[kind] || 0);
      if (record) S.best[kind] = st.ok;
      markPlayed(kind, st.ok, st.maxCombo);
      const info = { kind, n: st.ok + st.miss.length, ok: st.ok, maxCombo: st.maxCombo, miss: st.miss.map((q) => q.key), sec: Math.round((Date.now() - st.t0) / 1000), quit: quit || undefined };
      const item = `${RUSH.sec}秒ラッシュ ${rushName(mode)}`;
      const r = pts > 0 ? addPoints(pts, 'quiz', item, rushSubject(mode), info) : null;
      if (!r) { save(); logEvent('quiz', item, rushSubject(mode), 0, info); }
      if (record) { sfx.fanfare(); confetti(220); emojiRain(['🔥', '🏀', '⭐', '🏆'], 26); } else { sfx.coin(); confetti(90); }
      q$('.quiz').innerHTML = `<div class="qbody result"><div style="font-family:var(--display);font-weight:800;font-size:18px">⚡ ${esc(item)}</div><div class="big count-up">0</div>
        <div class="lvup-title rainbow" style="font-size:${record ? 40 : 30}px">${record ? 'NEW RECORD!!' : st.ok >= 10 ? 'GREAT!' : 'NICE TRY!'}</div>
        <div class="shot-pts ${r ? '' : 'small'}" style="opacity:1">${r ? `+${pts + (r.tipoff ? 1 : 0)} PTS` : over && net > 0 ? '今日のポイントはゲットずみ（1日2回まで）' : '+0 PTS'}</div>
        <div class="note">正解 ${st.ok} − まちがい ${st.miss.length} ・ ベスト ${S.best[kind] || st.ok}問 ・ 最大 ${st.maxCombo} 連続 🔥</div>
        ${st.miss.length ? `<ul class="rush-ul">${[...new Map(st.miss.map((q) => [q.key, q])).values()].map((q) => `<li>${esc(q.key)} → ${esc(q.answer)}</li>`).join('')}</ul>` : ''}
        ${st.miss.length && weakTotal() ? '<button class="btn rush-next" data-u="boss">👾 まちがえた問題を ボス戦で倒す ▶</button>' : ''}
        ${paperNudge()}
        <div class="row" style="width:100%;margin-top:14px"><button class="btn ghost" style="flex:1" data-u="again">もう1回</button><button class="btn" style="flex:1" data-u="close">とじる</button></div></div>`;
      countUp(q$('.count-up'), st.ok);
      st.after = async (k) => { el.remove(); if (r) await afterEffects(r); else render(); if (k === 'again') startRush(mode); else if (k === 'boss') startQuiz('weak'); };
    }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-u]');
      // 結果画面の「ミッションへ」（画面の移動は共通の処理がする）
      if (!b) { if (st.after && e.target.closest('[data-tab]')) st.after('close'); return; }
      const k = b.dataset.u;
      if (k === 'a') pick1(b.dataset.c, b);
      else if (k === 'quit') { if (!st.ended && confirm('やめる？')) finish(true); }
      else if (st.after) st.after(k);
    });
    sfx.buzzer();
    next();
    let last = Date.now();
    st.timer = setInterval(() => {
      const now = Date.now(); if (document.hidden || now - last > 1000) st.end += now - last; last = now; // 離れていた間は止める
      const ms = st.end - now; const sec = Math.ceil(ms / 1000);
      if (ms <= 0) { q$('.rush-t').textContent = '0'; finish(false); return; }
      q$('.rush-t').textContent = sec;
      q$('.rush-bar i').style.width = Math.max(0, (ms / (RUSH.sec * 1000)) * 100) + '%';
      const low = sec <= 5; el.classList.toggle('low', low);
      if (low && sec !== st.lastSec) tone(1200, 0.05, 'square', 0.07);
      st.lastSec = sec;
    }, 100);
  }

  // ---------- 英検プログラム（2026-11-05 Daisuke「1/17 の英検に合格できるように」。11-06 受けるのは4級とわかり全面改訂） ----------
  // 毎日のメニュー（単語→大問→リスニング・約7分）＋ 模試 ＋ 公式の過去問の記録。級の中身は eiken.js
  // 点は他のゲームと同じ「1問 1P」で addPoints を通る（XP・その日の点には他のゲームと同じように入る）。
  // 全問正解チケットなど、英検だけの新しいごほうびは足していない。おこづかいの計算式も変えていない
  const ekHash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
  const ekLeft = () => diffDays(todayStr(), EIKEN.date);
  const ekDateLabel = () => { const [, m, d] = EIKEN.date.split('-').map(Number); return `${m}月${d}日（${'日月火水木金土'[new Date(EIKEN.date + 'T00:00:00Z').getUTCDay()]}）`; };
  const ekPhaseIdx = (ds = todayStr()) => { const i = EK_PHASES.findIndex((p) => ds <= p.until); return i < 0 ? EK_PHASES.length - 1 : i; };
  // リーディング（r…）とリスニング（l…）の大問の一覧と、本番の問題数（満点）
  const ekParts = (sec) => Object.keys(EIKEN.counts).filter((k) => k[0] === sec);
  const ekTotal = (sec) => ekParts(sec).reduce((a, k) => a + EIKEN.counts[k], 0);
  // 大問4の文章の見出し（Eメールは最初のメールの件名）
  const ekPassageKey = (p) => (p.k === 'B' ? (p.mails || []).map((m) => m.subject + m.text).join('|') : p.title + p.text);
  // 問題を共通の形にそろえる（id は本文から作るので、問題を足しても記録がずれない）
  let ekBanks = null;
  function ekBank(part) {
    if (!ekBanks) {
      const mock = (key, list, i) => ({ mockOnly: i >= list.length - EK_MOCK_ONLY[key], mockSet: i >= list.length - EK_MOCK_ONLY[key] / 2 ? 2 : 1 });
      const tag = (key, list, mk) => list.map((x, i) => ({ ...mk(x), part: key, ...mock(key, list, i) }));
      ekBanks = {
        w: EK_WORD_GROUPS.flatMap((g) => g.w.map((w) => ({ part: 'w', id: 'w:' + w[0], en: w[0], ja: w[1], group: g.id, tier: g.tier }))),
        r1: tag('r1', EK_R1, (x) => ({ id: 'r1:' + ekHash(x[0]), text: x[0], choices: x[1], ja: x[2], tip: x[3] })),
        r2: tag('r2', EK_R2, (x) => ({ id: 'r2:' + ekHash(JSON.stringify(x[0])), lines: x[0], choices: x[1], ja: x[2], tip: x[3] })),
        r3: tag('r3', EK_R3, (x) => ({ id: 'r3:' + ekHash(x[1] + x[2].join() + x[3]), ja: x[0], pre: x[1], chunks: x[2], post: x[3], tip: x[4] || '' })),
        // 大問4：1つの文章に2〜5問。問題ごとに記録し、出すときは文章ごとにまとめる（pid）
        r4: EK_R4.flatMap((p, pi) => { const pid = 'r4:' + ekHash(ekPassageKey(p)); return p.qs.map((x, qi) => ({ id: pid + ':' + qi, pid, passage: p, qi, qn: p.qs.length, question: x[0], choices: x[1], ja: x[2], part: 'r4', ...mock('r4', EK_R4, pi) })); }),
        l1: tag('l1', EK_L1, (x) => ({ id: 'l1:' + ekHash(x[0] + JSON.stringify(x[1])), pic: x[0], lines: x[1], choices: x[2], ja: x[3] })),
        l2: tag('l2', EK_L2, (x) => ({ id: 'l2:' + ekHash(JSON.stringify(x[0])), lines: x[0], question: x[1], choices: x[2], ja: x[3] })),
        l3: tag('l3', EK_L3, (x) => ({ id: 'l3:' + ekHash(x[0][1] + x[1]), who: x[0][0], text: x[0][1], question: x[1], choices: x[2], ja: x[3] })),
      };
    }
    return ekBanks[part] || [];
  }
  // ---------- おぼえ直し（箱の番号が大きいほど、次に出るまで間があく） ----------
  function ekMark(id, ok, fast) {
    const sr = S.ek.sr; const r = sr[id]; const t = dayNum();
    if (!ok) { sr[id] = [0, t + EK_INTERVAL[0]]; return; }
    if (r && r[1] > t) return; // 予定の日より前に正解しても箱は上げない（同じ日に何度やっても1つだけ）
    const box = Math.min(EK_INTERVAL.length - 1, r ? r[0] + 1 : fast ? 2 : 1);
    sr[id] = [box, t + EK_INTERVAL[box]];
  }
  const ekBox = (id) => { const r = S.ek.sr[id]; return r ? r[0] : -1; };
  const ekMastered = () => ekBank('w').filter((w) => ekBox(w.id) >= EK_MASTERED_BOX).length;
  function ekStat(part, ok) {
    const st = S.ek.st[part] || [0, 0]; st[0] += ok ? 1 : 0; st[1]++; S.ek.st[part] = st;
    S.ek.rc[part] = ((S.ek.rc[part] || '') + (ok ? '1' : '0')).slice(-20);
  }
  // 直近の正答率（問題数が少ないうちは、まだわからないので null）
  const ekRate = (part, min = 3) => { const r = S.ek.rc[part]; if (!r || r.length < min) return null; return r.split('').filter((c) => c === '1').length / r.length; };
  // 問題を選ぶ：予定の日が来たもの → まだやっていないもの → 間があいているもの の順
  function ekPick(part, n, type) {
    const t = dayNum();
    if (part === 'r4') return ekPickPassages(n, type, t);
    const pool = ekBank(part).filter((q) => !q.mockOnly);
    const due = shuffle(pool.filter((q) => { const r = S.ek.sr[q.id]; return r && r[1] <= t; })).sort((a, b) => ekBox(a.id) - ekBox(b.id));
    let fresh = shuffle(pool.filter((q) => !S.ek.sr[q.id]));
    if (part === 'w') fresh = fresh.sort((a, b) => a.tier - b.tier);
    const later = shuffle(pool.filter((q) => { const r = S.ek.sr[q.id]; return r && r[1] > t; })).sort((a, b) => S.ek.sr[a.id][1] - S.ek.sr[b.id][1]);
    // 単語は復習がたまっても、新しい語を毎回3つは入れる（進んでいる手ごたえが止まらないように）
    const keepNew = part === 'w' ? Math.min(3, fresh.length) : 0;
    const out = due.slice(0, n - keepNew);
    fresh.slice(0, n - out.length).forEach((q) => out.push(q));
    later.slice(0, n - out.length).forEach((q) => out.push(q));
    return shuffle(out);
  }
  // 大問4は文章ごと（n＝文章の数）。どれか1問でも予定の日が来た文章 → まだ読んでいない文章 → それ以外 の順。問題は文章の順のまま
  function ekPickPassages(n, type, t = dayNum()) {
    const groups = {};
    ekBank('r4').filter((q) => !q.mockOnly && (!type || q.passage.k === type)).forEach((q) => { (groups[q.pid] = groups[q.pid] || []).push(q); });
    const list = Object.values(groups);
    const seen = (g) => g.some((q) => S.ek.sr[q.id]);
    const dueAt = (g) => Math.min(...g.map((q) => (S.ek.sr[q.id] ? S.ek.sr[q.id][1] : Infinity)));
    const due = shuffle(list.filter((g) => seen(g) && dueAt(g) <= t));
    const fresh = shuffle(list.filter((g) => !seen(g)));
    const later = shuffle(list.filter((g) => seen(g) && dueAt(g) > t)).sort((a, b) => dueAt(a) - dueAt(b));
    return due.concat(fresh, later).slice(0, n).flat();
  }
  // ---------- 今日のメニュー ----------
  function ekWeakest(parts) {
    let worst = null; let low = 0.9; // 全部 9割以上なら「苦手なし」
    parts.forEach((p) => { const r = ekRate(p); if (r != null && r < low) { low = r; worst = p; } });
    return worst;
  }
  // 今やると本番の点がいちばん伸びる大問（本番の問題数 ×（9割 − 今の正答率））。前の日に出したものは続けない（2026-12-26）
  // それまでは「正答率がいちばん低い大問」だけを毎回出していたので、本番5問の大問2・3にかたより、問題数の多い大問1やリスニングが後回しになっていた
  function ekBest(parts, ds) {
    const prev = Object.keys(S.days).filter((k) => k < ds && S.days[k].ek).sort().pop();
    const last = prev ? S.days[prev].ek.m.map((s) => s.k) : [];
    let best = null; let top = -1;
    parts.forEach((p) => {
      if (last.includes(p) && parts.length > 1) return;
      const r = ekRate(p); const v = EIKEN.counts[p] * Math.max(0.02, 0.9 - (r == null ? 0.5 : r));
      if (v > top) { top = v; best = p; }
    });
    return best;
  }
  function ekBuildMenu(ds) {
    const left = diffDays(ds, EIKEN.date);
    if (left <= 0) return { m: [], done: [] };
    if (!S.ek.scout) return { m: [{ k: 'scout', n: ekScoutN() }], done: [] };
    const i = ekPhaseIdx(ds); const ph = EK_PHASES[i]; const num = dayNum(ds);
    // 基礎練・戦術練習は順番どおり（3日に1回だけ苦手を優先）。練習試合からは苦手を優先
    const useWeak = i >= 2 || num % 3 === 0;
    const pickOf = (list, parts) => (useWeak && ekWeakest(parts)) || list[num % list.length];
    const rk = i >= 2 ? ekBest(ekParts('r'), ds) : pickOf(ph.read, ekParts('r')); const lk = i >= 2 ? ekBest(ekParts('l'), ds) : pickOf(ph.listen, ekParts('l'));
    // 大問4（長文）は文章1つ（2〜5問）
    if (left === 1) return { m: [{ k: 'w', n: 5 }, { k: rk, n: rk === 'r4' ? 1 : 3 }, { k: lk, n: 2 }], done: [] };
    // 練習試合からは、本番の半分がリスニングなので 4問ずつにそろえる（大問4の日だけ全部で1問ふえる。ほかの日の合計は前と同じ）
    return { m: [{ k: 'w', n: ph.words }, { k: rk, n: rk === 'r4' ? 1 : i >= 2 ? 4 : 5 }, { k: lk, n: i >= 2 ? 4 : 3 }], done: [] };
  }
  // 実力チェックの問題数（大問4は短い掲示＝2問）
  const ekScoutN = () => Object.entries(EK_SCOUT).reduce((a, [k, n]) => a + (k === 'r4' ? n * 2 : n), 0);
  // メニューの1枠の問題数の表示（大問4は文章の数なので「文章1つ」）
  const ekSlotCount = (s) => (s.k === 'r4' ? `文章${s.n}つ` : `${s.n}問`);
  const ekMenu = () => (S.days[todayStr()] || {}).ek || ekBuildMenu(todayStr());
  const ekMenuLeft = () => { const m = ekMenu(); return m.m.filter((_, i) => !m.done.includes(i)); };
  const ekSlotName = (s) => (s.k === 'scout' ? '実力チェック' : EK_PARTS[s.k].name);
  // おまかせの一番目（今日のメニューが残っている間だけ）
  function ekAutoPick() {
    if (ekLeft() <= 0) return null;
    const m = ekMenu();
    if (!ekMenuLeft().length) return null;
    return { kind: 'ek:menu', why: S.ek.scout ? `${m.m.map((s, i) => `${'①②③'[i]}${ekSlotName(s)}`).join(' ')}（${m.done.length}/${m.m.length}）約7分` : `まず今の力をチェック！ ${ekScoutN()}問・約6分（本番まで あと${ekLeft()}日）` };
  }
  // 模試：予定の日が来ていて、まだ終わっていない最初の1つ
  const ekMockDone = (def) => { const r = S.ek.mocks[def.id]; return !!(r && r.r && r.l); };
  const ekMockDue = () => (ekLeft() > 0 ? EK_MOCKS.find((d) => todayStr() >= d.from && !ekMockDone(d)) || null : null);
  // 公式の過去問：目安の日が来て、まだ点が入っていない回（2026-12-16）
  const ekPastDone = (id) => { const x = (S.ek.past || {})[id]; return !!(x && (x.r != null || x.l != null)); };
  const ekPastDue = () => (ekLeft() > 0 ? EK_PAST_PLAN.find((p) => todayStr() >= p.from && !ekPastDone(p.id)) || null : null);
  // 大問ごとの点から「いちばん伸ばせる大問」（正答率がいちばん低いところ）
  function ekPastWeak(parts) {
    let worst = null; let low = 2;
    Object.keys(parts || {}).forEach((k) => { const v = parts[k]; if (v == null) return; const r = v / EIKEN.counts[k]; if (r < low) { low = r; worst = k; } });
    return worst && low < 0.9 ? worst : null;
  }
  // ---------- 予想スコア（本番の問題数で重みづけ。公式の合否判定ではない） ----------
  function ekEstimate() {
    const calc = (parts) => { let sum = 0; let known = 0; let tot = 0; parts.forEach((p) => { const c = EIKEN.counts[p]; const x = ekRate(p, 2); tot += c; if (x != null) { sum += x * c; known += c; } }); return known >= tot * 0.5 ? Math.round((sum / known) * tot) : null; };
    return { r: calc(ekParts('r')), l: calc(ekParts('l')) };
  }
  // 一番新しい「通しの結果」（公式の過去問 → 本番模試 の順に優先）
  function ekLatestReal() {
    const past = Object.values(S.ek.past || {}).filter((v) => v.r != null && v.l != null).sort((a, b) => String(a.date).localeCompare(String(b.date))).pop();
    if (past) return { label: '公式の過去問', r: past.r, l: past.l };
    const full = ['full2', 'full1'].map((id) => S.ek.mocks[id]).find((x) => x && x.r && x.l);
    return full ? { label: '本番模試', r: full.r.ok, l: full.l.ok } : null;
  }
  function ekGauge() {
    const real = ekLatestReal(); const est = ekEstimate();
    const R = real ? real.r : est.r; const L = real ? real.l : est.l;
    const RT = ekTotal('r'); const LT = ekTotal('l');
    const bar = (name, x, tot) => `<div class="ek-gb"><span>${name}</span><span class="ek-gt"><i style="width:${x == null ? 0 : Math.min(100, (x / tot) * 100)}%"></i><u style="left:${EIKEN.goal * 100}%"></u></span><b>${x == null ? '？' : x}<small>/${tot}</small></b></div>`;
    const both = R != null && L != null; const pct = both ? (R + L) / (RT + LT) : 0;
    const zone = !both ? (S.ek.scout ? '🏀 メニューを続けると、ここに予想が出るよ' : 'まず実力チェックをやってみよう') : pct >= EIKEN.goal ? '🟢 目標の8割クリア！ このままキープ' : pct >= 0.65 ? '🟡 あと少しで目標の8割' : '🔵 これから伸ばそう。毎日のメニューで上がるよ';
    return `<div class="ek-gauge">${bar('リーディング', R, RT)}${bar('リスニング', L, LT)}<div class="ek-zone">${zone}</div><div class="ek-gnote">${real ? real.label + 'の点数' : 'アプリの問題での予想'}。線＝目標8割（アプリの目標で、公式の合格点ではないよ）</div></div>`;
  }
  // ---------- 画面（ホームのカード・ゲーム／試合前の入口・英検カップ本体） ----------
  function ekDots() {
    const t = todayStr();
    return Array.from({ length: 7 }, (_, i) => { const ds = addDays(t, i - 6); const e = (S.days[ds] || {}).ek; const ok = e && e.m.length && e.done.length >= e.m.length; return `<i class="${ok ? 'on' : ds === t ? 'now' : ''}"></i>`; }).join('');
  }
  function ekCard() {
    const left = ekLeft();
    if (left < 0) {
      if (S.ek.pass) return `<button class="ek-card done" data-tab="eiken"><span class="ek-c-e">🏅</span><span class="ek-c-t"><b>${esc(EIKEN.name)} 合格！</b><small>おめでとう！ 🍣 ${esc(EIKEN.reward)}に行こう！</small></span></button>`;
      return left >= -60 ? `<button class="ek-card" data-tab="eiken"><span class="ek-c-e">🏆</span><span class="ek-c-t"><b>${esc(EIKEN.name)} おつかれさま！</b><small>結果がわかったら、ここから教えてね</small></span><span class="ek-c-a">›</span></button>` : '';
    }
    const rest = ekMenuLeft().length; const m = ekMenu();
    return `<button class="ek-card" data-tab="eiken"><span class="ek-c-e">🏆</span><span class="ek-c-t"><b>${esc(EIKEN.name)} ${left === 0 ? '今日が本番！' : `あと <em>${left}</em> 日`}<i class="ek-c-r">🍣合格で${esc(EIKEN.reward)}！</i></b><small>${left === 0 ? 'いつものシュートを打つだけ 🔥' : !S.ek.scout ? 'タップで作戦を見る' : rest ? `今日のメニュー ${m.done.length}/${m.m.length}` : '今日のメニュー クリア ✓'} ・ 単語 ${ekMastered()}/${EK_WORD_GOAL}</small><span class="ek-dots">${ekDots()}</span></span><span class="ek-c-a">›</span></button>`;
  }
  function ekMenuCard() {
    const left = ekLeft();
    if (left === 0) return `<div class="ek-today"><div class="ek-sec">🔥 今日が本番！</div><p class="note">えんぴつと消しゴムは持った？ 迷ったら印をつけて先へ。リスニングは2回読まれるよ。これまでのシュートを信じて！</p></div>`;
    if (left < 0) return '';
    const m = ekMenu(); const allDone = m.m.length && m.done.length >= m.m.length;
    return `<div class="ek-today"><div class="ek-sec">今日のメニュー<span>約7分</span></div>
      ${m.m.map((s, i) => { const done = m.done.includes(i); const p = EK_PARTS[s.k]; return `<div class="ek-slot ${done ? 'done' : ''}"><span class="ek-n">${done ? '✓' : '①②③'[i]}</span><span class="ek-sn"><b>${s.k === 'scout' ? '🔎 実力チェック' : p.icon + ' ' + esc(p.name)}</b><small>${s.k === 'scout' ? `${Object.keys(EK_SCOUT).length - 1}つの形式から${ekScoutN()}問。今の力を見るよ` : `${ekSlotCount(s)} ・ ${esc(p.how)}`}</small></span></div>`; }).join('')}
      ${allDone ? `<div class="ek-clear">🏆 今日のメニュー クリア！<button class="btn ghost" data-act="ekmore" data-kind="w">単語をもう1セット</button>${storyOn() ? `<button class="btn ghost" data-act="story" data-id="${histNext().id}">📜 おまけ：歴史ストーリー（約3分）</button>` : ''}</div>` : `<button class="btn big" data-act="ekgo">${m.done.length ? '▶ つづきから' : '▶ START'}</button>`}</div>`;
  }
  function viewEiken() {
    const left = ekLeft(); const i = ekPhaseIdx(); const due = ekMockDue();
    const mw = ekMastered();
    setTimeout(ekPreload, 1500);
    const passBtn = left < 0 && !S.ek.pass ? '<button class="btn big" data-act="ekpass" style="margin-top:10px">🎉 合格した！</button>' : '';
    const practice = ['w', ...ekParts('r'), ...ekParts('l')].map((k) => { const p = EK_PARTS[k]; const r = ekRate(k); return `<button class="tile ek-tile" data-act="ekmore" data-kind="${k}"><span class="t-e">${p.icon}</span><span class="t-n">${esc(p.name)}</span><span class="t-b">${r == null ? 'NEW' : `最近 ${Math.round(r * 100)}%`}</span></button>`; }).join('');
    const mockRow = (d) => { const x = S.ek.mocks[d.id]; const done = ekMockDone(d); const now = todayStr() >= d.from; return `<div class="ek-mock ${done ? 'done' : now ? 'now' : ''}"><span class="ek-sn"><b>${done ? '✓ ' : ''}${esc(d.name)}</b><small>${done ? `R ${x.r.ok}/${x.r.n} ・ L ${x.l.ok}/${x.l.n}` : x && (x.r || x.l) ? '後半が残っているよ' : `${d.kind === 'full' ? `${ekTotal('r') + ekTotal('l')}問・約${EIKEN.readingMin + EIKEN.listenMin}分（前半後半に分けてOK）` : `約20問・約${EIKEN.miniReadingMin + 10}分`} ・ ${Number(d.from.slice(5, 7))}/${Number(d.from.slice(8))}〜`}</small></span>${done ? '' : `<button class="btn ${now ? '' : 'ghost'}" data-act="ekmock" data-id="${d.id}">${x && (x.r || x.l) ? 'つづき' : 'やる'}</button>`}</div>`; };
    const pastRows = EK_PAST_PLAN.map((p, n) => {
      const x = (S.ek.past || {})[p.id] || {}; const pt = x.parts || {};
      const got = x.r != null || x.l != null; const weak = ekPastWeak(pt);
      const inp = (k) => `<label class="ekp-i"><small>${esc(EK_PARTS[k].name.replace(/ .*/, ''))}${k[0] === 'l' ? '(L)' : ''}</small><input class="inp" inputmode="numeric" id="ekp-${k}-${p.id}" value="${esc(pt[k] == null ? '' : pt[k])}" placeholder="/${EIKEN.counts[k]}"></label>`;
      return `<div class="ek-past2 ${got ? 'done' : ''}"><div class="ekp-h"><span>${'①②③'[n]} ${esc(p.n)}</span><small>${got ? `R ${x.r == null ? '？' : x.r}/${ekTotal('r')} ・ L ${x.l == null ? '？' : x.l}/${ekTotal('l')}` : `${Number(p.from.slice(5, 7))}/${Number(p.from.slice(8))}ごろ`}</small></div>
        ${weak ? `<div class="ekp-w">🎯 いちばん伸ばせるのは <b>${esc(EK_PARTS[weak].name)}</b>。毎日のメニューで先に出すよ</div>` : ''}
        <details ${got ? '' : 'open'}><summary>${got ? '点を直す' : '大問ごとに、正解した数を入れる'}</summary>
          <div class="ekp-g">${Object.keys(EIKEN.counts).map(inp).join('')}</div>
          <button class="btn ghost" data-act="ekpast" data-id="${p.id}">保存</button></details></div>`;
    }).join('');
    return header() + `
      <div class="ek-hero"><div class="ek-h-l">🏆 英検カップ</div>
        <div class="ek-h-t">${esc(EIKEN.name)} ${left > 0 ? `あと <b>${left}</b> 日` : left === 0 ? '<b>今日が本番！</b>' : 'おつかれさま！'}</div>
        <div class="ek-h-s">本番 ${ekDateLabel()} ・ リーディング${ekTotal('r')}問（${EIKEN.readingMin}分）＋リスニング${ekTotal('l')}問（約${EIKEN.listenMin}分）</div>
        ${S.ek.pass ? '' : `<div class="ek-reward">🍣 合格したら <b>${esc(EIKEN.reward)}</b>！</div>`}
        ${left >= 0 ? ekGauge() : ''}${passBtn}${S.ek.pass ? `<div class="reward-big">🏅 合格おめでとう！ よくがんばった！<br>🍣 ${esc(EIKEN.reward)}に行こう！<br><small>この画面をおうちの人に見せてね</small></div>` : ''}
      </div>
      ${ekMenuCard()}
      ${due ? `<div class="ek-due"><span>🏟️ 練習試合の時期だよ：<b>${esc(due.name)}</b></span><button class="btn" data-act="ekmock" data-id="${due.id}">やる ▶</button></div>` : ''}
      ${ekPastDue() ? `<div class="ek-due"><span>📄 公式の過去問の日だよ：<b>${esc(ekPastDue().n)}</b>（下の「公式の過去問」から）</span></div>` : ''}
      <div class="sec-title"><h2>📖 単語</h2><span>おぼえた ${mw} ／ 目標 ${EK_WORD_GOAL}</span></div>
      <div class="progress" style="margin-top:0"><i style="width:${Math.min(100, (mw / EK_WORD_GOAL) * 100)}%"></i></div>
      <p class="note">正解すると間をあけてまた出るよ。別の日にも正解できたら「おぼえた」。${left >= 0 ? `<button class="ek-link" data-act="rush" data-mode="ek">⚡ ${RUSH.sec}秒ラッシュ（単語）</button>` : ''}</p>
      <div class="sec-title"><h2>本番までの作戦</h2><span>今ここ ▶</span></div>
      <div class="roadmap">${EK_PHASES.map((p, n) => `<div class="phase ${n === i && left >= 0 ? 'now' : n < i ? 'past' : ''}"><div class="pt">${n === i && left >= 0 ? '▶ ' : ''}${esc(p.title)}<span>〜${Number(p.until.slice(5, 7))}/${Number(p.until.slice(8))}</span></div><div class="px">${esc(p.text)}</div></div>`).join('')}</div>
      <div class="sec-title"><h2>🎯 自主練</h2><span>好きな形式を少しだけ</span></div>
      <div class="tiles">${practice}</div>
      <div class="sec-title"><h2>🏟️ 模試</h2><span>時間を計って本番と同じ形で</span></div>
      <div class="ek-mocks">${EK_MOCKS.map(mockRow).join('')}</div>
      <div class="sec-title"><h2>📄 公式の過去問</h2><span>本物でいちばん力がわかる</span></div>
      <div class="ek-pastbox"><p class="note" style="margin-top:0">英検の公式サイトで3回分（問題・音声・解答）が見られるよ。紙に印刷して、本番みたいに解こう（リーディング35分・⏱タイマーも使ってね）。丸つけしたら、大問ごとに正解の数を入れてね。上のゲージに出て、弱い大問が毎日のメニューに先に出るよ。</p>
        <a class="btn ghost ek-a" href="${esc(EIKEN.officialUrl)}" target="_blank" rel="noopener">公式の過去問ページを開く ↗</a>
        ${pastRows}</div>
      <div class="sec-title"><h2>✅ 当日までのチェック</h2><span>${EK_DAY_CHECKS.filter((c) => S.ek.checks[c.id]).length}/${EK_DAY_CHECKS.length}</span></div>
      ${EK_DAY_CHECKS.map((c) => `<button class="check ${S.ek.checks[c.id] ? 'on' : ''}" data-act="ekcheck" data-id="${c.id}"><span class="bx">${S.ek.checks[c.id] ? '✓' : ''}</span><span>${esc(c.label)}</span></button>`).join('')}
      <p class="note" style="margin-top:12px">スピーキングテストは希望すれば受けられるけど、${esc(EIKEN.name)}の合否には関係ないよ。ここの問題はアプリ用に作ったもので、本物とは少しちがうよ。</p>`;
  }
  // ---------- 読み上げ（2人の声。男性の声が無い端末では高さを変える） ----------
  // 男の人の声は「聞きやすい順」に候補を並べ、ドリルの「🗣 声をかえる」で本人が選べる（S.ek.mv）。
  // 最後の候補はいつもの声（enVoice）を少し低くしたもの。声の高さを大きく変えると音がこもるので、変える幅は小さくする。
  const EK_MALE_NAMES = ['Aaron', 'Evan', 'Nathan', 'Tom', 'Alex', 'Google UK English Male', 'Daniel', 'Arthur', 'Oliver', 'Rishi', 'Gordon', 'Male'];
  let ekMales = [];
  function ekVoices() {
    if (!window.speechSynthesis) return;
    const vs = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
    const rank = (v) => EK_MALE_NAMES.findIndex((n) => new RegExp('\\b' + n + '\\b', 'i').test(v.name));
    const good = (v) => (/Premium|Enhanced/i.test(v.name) ? 0 : 1); // 高音質の声があれば先に
    const us = (v) => (/^en[-_]US/i.test(v.lang) ? 0 : 1);
    const seen = new Set();
    ekMales = vs.filter((v) => rank(v) >= 0).sort((x, y) => good(x) - good(y) || us(x) - us(y) || rank(x) - rank(y))
      .filter((v) => { const k = EK_MALE_NAMES[rank(v)]; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 3);
  }
  const ekMaleCount = () => { if (!ekMales.length) ekVoices(); return ekMales.length + 1; };
  const ekMaleIdx = () => (S.ek.mv || 0) % ekMaleCount();
  let ekPlayId = 0;
  let ekCur = null; // 再生中の読み上げを持っておく（持っていないと iPhone で終わりの知らせが来ないことがある）
  let ekMockAudio = false; // 模試のリスニング中は、裏に回っても放送を止めない（進行が止まるため）
  function ekStopAudio() { ekPlayId++; if (window.speechSynthesis) speechSynthesis.cancel(); }
  function ekSayLine(text, who, rate) {
    return new Promise((res) => {
      if (!window.speechSynthesis) { res(); return; }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.volume = 1;
      const male = who === 'b' || who === 'm';
      u.rate = male ? rate * 0.93 : rate; // 男の人の声は少しだけゆっくり（聞き取りやすく）
      const mi = male ? ekMaleIdx() : -1; // 先に候補を作ってから選ぶ
      const mv = mi >= 0 ? ekMales[mi] : null;
      if (mv) { u.voice = mv; u.pitch = who === 'b' ? 1.1 : 1; } else {
        if (enVoice) u.voice = enVoice;
        u.pitch = who === 'g' ? 1.25 : who === 'w' ? 1.05 : who === 'b' ? 0.92 : who === 'm' ? 0.8 : 1;
      }
      const to = setTimeout(res, Math.max(3500, text.length * 170)); // 終わりの知らせが来ない端末でも止まらないように
      u.onend = u.onerror = () => { clearTimeout(to); res(); };
      ekCur = u;
      if (speechSynthesis.paused) speechSynthesis.resume();
      speechSynthesis.speak(u);
    });
  }
  // lines: [{ t, who, gap }] を times 回読む。とちゅうで止めたら false
  async function ekPlay(lines, times = 2, slow) {
    ekStopAudio();
    const id = ekPlayId;
    await sleep(120);
    for (let k = 0; k < times; k++) {
      for (const ln of lines) {
        if (id !== ekPlayId) return false;
        await ekSayLine(ln.t, ln.who, slow ? 0.6 : EIKEN.speed);
        await sleep(ln.gap || 260);
      }
      if (k < times - 1) await sleep(900);
    }
    return id === ekPlayId;
  }
  // ---------- 問題 → 画面の部品 ----------
  const EK_NUM = '①②③④⑤';
  // 大問3で答える位置（0から数える。4級＝2番目と4番目、5級＝1番目と3番目）
  const ekKeys = () => EIKEN.r3Keys || [0, 2];
  const ekKeyLabel = () => ekKeys().map((k) => `${k + 1}番目`).join('と');
  const ekPicHtml = (pic) => {
    if (pic.startsWith('clock:')) return `<div class="ek-pic ek-pic-t"><span class="ek-clock">${esc(pic.slice(6))}</span></div>`;
    if (pic.startsWith('text:')) return `<div class="ek-pic ek-pic-t"><span class="ek-tag">${esc(pic.slice(5))}</span></div>`;
    return `<div class="ek-pic"><img src="icons/ek/${ekHash(pic)}.jpg" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ek-pic-x',textContent:'🖼️ 絵を読みこめなかったよ（通信を確かめてね）'}))"></div>`;
  };
  // 会話の声：女の子どうし・男の子どうしのように同じ記号の2人なら、2人目（B）を別の声にする（本番の「女性A・女性B」と同じ）
  const ekLineVoices = (lines) => { const a = lines[0][0]; const alt = { g: 'w', b: 'm', w: 'g', m: 'b' }; return lines.map((l, i) => (i % 2 === 1 && l[0] === a ? alt[l[0]] || l[0] : l[0])); };
  const ekBlank = (s) => esc(s).replace(/\(\s+\)/g, '<b class="ek-bl">(　　　)</b>');
  const ekSent = (s) => ekBlank(s).replace(/ ?\bB: /, '<br>B: ');
  const ekFull3 = (q) => { const s = [q.pre, q.chunks.join(' ')].filter(Boolean).join(' '); const full = s + (q.post ? (/^[.?]/.test(q.post) ? '' : ' ') + q.post : ''); return full.charAt(0).toUpperCase() + full.slice(1); };
  // 大問4の文章（掲示・Eメール・お話）。長いので枠の中でスクロールする
  function ekPassageHtml(p) {
    const para = (t) => esc(t).split(/\n{2,}/).map((x) => `<p>${x.replace(/\n/g, '<br>')}</p>`).join('');
    if (p.k === 'B') return `<div class="ek-psg ek-psg-b">${(p.mails || []).map((m) => `<div class="ek-mail"><div class="ek-mh">From: ${esc(m.from)}<br>To: ${esc(m.to)}<br>Date: ${esc(m.date)}<br>Subject: ${esc(m.subject)}</div>${para(m.text)}</div>`).join('')}</div>`;
    return `<div class="ek-psg ek-psg-${p.k === 'A' ? 'a' : 'c'}">${p.title ? `<div class="ek-pt">${esc(p.title)}</div>` : ''}${para(p.text)}</div>`;
  }
  function ekWordChoices(w, key) {
    // 同じ語・同じ訳・意味が近い組（EK_NOT_TOGETHER）は混ぜない（正解が2つに見えないように）
    const near = new Set(EK_NOT_TOGETHER.filter((g) => g.includes(w.en)).flat());
    const ok = (x) => x.en !== w.en && x.ja !== w.ja && !near.has(x.en);
    const same = shuffle(ekBank('w').filter((x) => x.group === w.group && ok(x)));
    const other = shuffle(ekBank('w').filter((x) => x.group !== w.group && ok(x)));
    const out = []; for (const x of same.concat(other)) { if (!out.includes(x[key])) out.push(x[key]); if (out.length === 3) break; }
    return shuffle([w[key], ...out]);
  }
  // 画面に出す形を作る（mock＝本番形式。語句を並べるかわりに、本番と同じ組み合わせの4択にする）
  function ekBuild(item, mock) {
    const p = item.part; const q = { item, part: p, id: item.id, label: '' };
    if (p === 'w') {
      const box = ekBox(item.id); const mode = box === 2 ? 'ja' : window.speechSynthesis && (box === 1 || (box >= 3 && dayNum() % 2 === 0)) ? 'audio' : 'en';
      q.label = item.en;
      if (mode === 'ja') { q.prompt = '英語でいうと？'; q.main = `<div class="ek-w ek-w-ja">${esc(item.ja)}</div>`; q.answer = item.en; q.choices = ekWordChoices(item, 'en'); } else {
        q.prompt = mode === 'audio' ? '聞いて、意味は？' : '意味は？'; q.answer = item.ja; q.choices = ekWordChoices(item, 'ja'); q.main = mode === 'audio' ? '<div class="ek-w">🎧</div>' : `<div class="ek-w">${esc(item.en)}</div>`;
        if (mode === 'audio') { q.audio = [{ t: item.en, who: 'w' }]; q.times = 1; }
      }
      q.after = `<b>${esc(item.en)}</b> ＝ ${esc(item.ja)}`;
      return q;
    }
    if (p === 'r1') { q.label = item.text; q.prompt = '（　）に入るものは？'; q.main = `<div class="ek-s">${ekSent(item.text)}</div>`; q.answer = item.choices[0]; q.choices = shuffle(item.choices); q.after = esc(item.ja); q.tip = item.tip; return q; }
    if (p === 'r2') { q.label = item.lines[0][1]; q.prompt = '（　）に入る文は？'; q.main = `<div class="ek-dlg">${item.lines.map((l) => `<div><i>${esc(l[0])}:</i> ${ekBlank(l[1])}</div>`).join('')}</div>`; q.answer = item.choices[0]; q.choices = shuffle(item.choices); q.list = true; q.after = esc(item.ja); q.tip = item.tip; return q; }
    if (p === 'r3') {
      const K = ekKeys();
      q.label = ekFull3(item); q.chunks = shuffle(item.chunks); q.after = `<b>${esc(ekFull3(item))}</b><br>${esc(item.ja)}`;
      q.tip = item.tip; q.tipAlways = true; q.tipHead = 'なぜこの順番？';
      const at = (t) => q.chunks.indexOf(t);
      q.correctOrder = item.chunks.map(at);
      q.combo = `${EK_NUM[at(item.chunks[K[0]])]} － ${EK_NUM[at(item.chunks[K[1]])]}`;
      const idx = q.chunks.map((_, i) => i); const pairs = [];
      idx.forEach((a) => idx.forEach((b) => { if (a !== b) { const s = `${EK_NUM[a]} － ${EK_NUM[b]}`; if (s !== q.combo) pairs.push(s); } }));
      q.answer = q.combo; q.prompt = mock ? `${ekKeyLabel()}は？` : '前から順番にタップ（1つずつ答え合わせ）';
      q.main = `<div class="ek-ja">${esc(item.ja)}</div>${mock ? `<div class="ek-chs">${q.chunks.map((c, i) => `<span>${EK_NUM[i]} ${esc(c)}</span>`).join('')}</div>` : ''}`;
      q.boxes = true; q.choices = shuffle([q.combo, ...shuffle(pairs).slice(0, 3)]);
      return q;
    }
    if (p === 'r4') {
      const kind = { A: '掲示', B: 'Eメール', C: 'お話' }[item.passage.k] || '文章';
      q.label = item.question; q.prompt = `${kind}（${item.qi + 1}/${item.qn}）答えはどれ？`;
      q.main = ekPassageHtml(item.passage) + `<div class="ek-q4">${esc(item.question)}</div>`;
      q.answer = item.choices[0]; q.choices = shuffle(item.choices); q.list = true;
      q.after = `${esc(item.ja)}${item.passage.ja ? `<details class="ek-tr"><summary>本文の日本語訳</summary>${esc(item.passage.ja).replace(/\n/g, '<br>')}</details>` : ''}`;
      return q;
    }
    if (p === 'l1') {
      // 第1部：A→B→A の会話のあと、B の返事を3つ読む（字は出さない）
      q.label = item.lines[item.lines.length - 1][1]; q.prompt = '返事はどれ？'; q.main = ekPicHtml(item.pic);
      const c = shuffle(item.choices); const vs = ekLineVoices(item.lines); const who = vs[1] || vs[0];
      q.audio = [...item.lines.map((l, i) => ({ t: l[1], who: vs[i], gap: i === item.lines.length - 1 ? 600 : 380 })), ...c.map((t, i) => ({ t: `${['One', 'Two', 'Three'][i]}. ${t}`, who, gap: 420 }))];
      q.numbers = c; q.answer = String(c.indexOf(item.choices[0]) + 1); q.choices = ['1', '2', '3'];
      q.after = `${item.lines.map((l) => `🔊 ${esc(l[1])}`).join('<br>')}<br>${c.map((t, i) => `${i + 1}. ${esc(t)}`).join('<br>')}<br><span class="ek-j">${esc(item.ja)}</span>`;
      return q;
    }
    if (p === 'l2') {
      q.label = item.question; q.prompt = '答えはどれ？'; q.main = '<div class="ek-w">👂</div>';
      const vs = ekLineVoices(item.lines);
      q.audio = [...item.lines.map((l, i) => ({ t: l[1], who: vs[i], gap: 420 })), { t: 'Question. ' + item.question, who: 'n', gap: 500 }];
      q.answer = item.choices[0]; q.choices = shuffle(item.choices); q.list = true;
      q.after = `${item.lines.map((l) => `🔊 ${esc(l[1])}`).join('<br>')}<br>❓ ${esc(item.question)}<br><span class="ek-j">${esc(item.ja)}</span>`;
      return q;
    }
    // l3：1人が話す英文と質問（質問は別の声）。答えは画面の4つから
    q.label = item.question; q.prompt = '答えはどれ？'; q.main = '<div class="ek-w">📻</div>';
    q.audio = [{ t: item.text, who: item.who, gap: 500 }, { t: 'Question. ' + item.question, who: item.who === 'w' || item.who === 'g' ? 'm' : 'n', gap: 500 }];
    q.answer = item.choices[0]; q.choices = shuffle(item.choices); q.list = true;
    q.after = `🔊 ${esc(item.text)}<br>❓ ${esc(item.question)}<br><span class="ek-j">${esc(item.ja)}</span>`;
    return q;
  }
  const ekResultRows = (parts) => Object.entries(parts).map(([k, v]) => `<div class="ek-rw"><span>${EK_PARTS[k].icon} ${esc(EK_PARTS[k].name)}</span><b>${v[0]}/${v[1]}</b></div>`).join('');
  const ekMissHtml = (miss) => (miss.length ? `<div class="ek-miss"><div class="ek-m-h">まちがえた問題（また出るよ）</div>${miss.map((q) => `<div class="ek-m-i"><div>${q.after}</div>${q.part !== 'w' && q.part !== 'r3' ? `<div class="ek-m-a">正解：${esc(q.answer)}</div>` : ''}${q.tip ? `<div class="ek-m-t">💡 ${esc(q.tip)}</div>` : ''}</div>`).join('')}</div>` : '');
  // ---------- ドリル（毎日のメニュー・自主練・実力チェック。その場で答え合わせ） ----------
  function ekRun(title, items, opt = {}) {
    const qs = items.map((it) => ekBuild(it, false));
    if (!qs.length) { toast('問題が見つからなかったよ'); render(); return; }
    const st = { i: 0, ok: 0, combo: 0, maxCombo: 0, answered: 0, miss: [], parts: {}, locked: false, ended: false, t0: Date.now(), pick3: [] };
    const el = document.createElement('div'); el.className = 'ov ek-ov';
    el.style.background = 'radial-gradient(circle at 50% 30%, #1b2a55, #05070d)';
    el.innerHTML = `<div class="quiz"><div class="qhead"><button class="qclose" data-e="quit">✕ やめる</button><div class="qprog"><i></i></div><div class="combo"></div></div>
      <div class="qbody ek-body"><div class="qprompt"></div><div class="ek-main"></div><div class="ek-au"></div><div class="ek-box3"></div><div class="choices"></div><div class="judge"></div><div class="answer ek-ans"></div><button class="btn big ek-next hidden" data-e="next">つぎへ ▶</button></div></div>`;
    document.body.appendChild(el);
    const q$ = (s) => el.querySelector(s);
    function ekBoxes(q, picked) {
      const it = q.item;
      const K = ekKeys();
      const cell = (n) => `<span class="ek-cell ${picked[n] != null ? 'on' : ''} ${K.includes(n) ? 'key' : ''}">${K.includes(n) ? `<small>${n + 1}番目</small>` : ''}${picked[n] != null ? `${EK_NUM[picked[n]]} ${esc(q.chunks[picked[n]])}` : ''}</span>`;
      return `<div class="ek-line">${it.pre ? `<span>${esc(it.pre)}</span>` : ''}${q.chunks.map((_, n) => cell(n)).join('')}<span>${esc(it.post)}</span></div>`;
    }
    function show() {
      const q = qs[st.i];
      st.locked = true; st.qt0 = Date.now(); st.pick3 = []; st.r3miss = 0;
      setTimeout(() => { st.locked = false; }, 250);
      q$('.qprog i').style.width = (st.i / qs.length) * 100 + '%';
      q$('.qprompt').textContent = `${st.i + 1}/${qs.length} ・ ${EK_PARTS[q.part].icon} ${EK_PARTS[q.part].name} ・ ${q.prompt}`;
      q$('.ek-main').innerHTML = q.main;
      q$('.judge').textContent = ''; q$('.judge').className = 'judge'; q$('.ek-ans').innerHTML = '';
      q$('.ek-next').classList.add('hidden');
      const hasMale = q.audio && q.audio.some((l) => l.who === 'b' || l.who === 'm');
      q$('.ek-au').innerHTML = q.audio ? '<button class="lsn-slow" data-e="again">🔊 もう1回</button><button class="lsn-slow" data-e="slow">🐢 ゆっくり</button>' + (hasMale ? '<button class="lsn-slow" data-e="mvoice">🗣 男の人の声をかえる</button>' : '') : '';
      const ch = q$('.choices');
      if (q.boxes) {
        // 大問3の練習：語句をタップして順番に並べる
        q$('.ek-box3').innerHTML = ekBoxes(q, []);
        ch.className = 'choices ek-3'; ch.innerHTML = q.chunks.map((c, i) => `<button class="choice" data-pick="${i}">${EK_NUM[i]} ${esc(c)}</button>`).join('');
      } else {
        q$('.ek-box3').innerHTML = '';
        ch.className = 'choices' + (q.list ? ' ek-list' : '') + (q.numbers ? ' ek-num' : '');
        ch.innerHTML = q.choices.map((c) => `<button class="choice" data-c="${esc(c)}">${esc(c)}</button>`).join('');
      }
      if (q.audio) ekPlay(q.audio, q.times || 2);
    }
    function setCombo() {
      const c = q$('.combo');
      c.textContent = st.combo >= FEVER_AT ? `🔥 ZONE ×${st.combo}` : st.combo >= 3 ? `🔥 ON FIRE ×${st.combo}` : st.combo > 0 ? `${st.combo} COMBO` : '';
      c.className = 'combo' + (st.combo >= FEVER_AT ? ' fever-t' : st.combo >= 3 ? ' fire' : '');
      el.classList.toggle('fever', st.combo >= FEVER_AT);
    }
    function judge(ok, btn) {
      if (st.locked || st.ended) return;
      st.locked = true; st.answered++;
      ekStopAudio();
      const q = qs[st.i]; const ms = Date.now() - st.qt0;
      ekMark(q.id, ok, q.part === 'w' && ms < 5000);
      ekStat(q.part, ok);
      const P = st.parts[q.part] || [0, 0]; P[0] += ok ? 1 : 0; P[1]++; st.parts[q.part] = P;
      const j = q$('.judge');
      if (ok) {
        st.ok++; st.combo++; st.maxCombo = Math.max(st.maxCombo, st.combo);
        j.textContent = st.combo >= 3 ? `🔥 ${pick(SHOT_WORDS)}` : 'NICE! +1'; j.className = 'judge ok';
        sfx.combo(st.combo); if (st.combo >= 3) confetti(25);
        if (btn) btn.classList.add('ok');
        juiceHit(btn, st.combo, ms);
      } else {
        st.combo = 0; st.miss.push(q);
        j.textContent = 'MISS…'; j.className = 'judge ng';
        sfx.ng(); if (btn) btn.classList.add('ng'); buzz(60);
        el.querySelectorAll('.choice').forEach((b) => { if (b.dataset.c === q.answer) b.classList.add('ok'); });
      }
      save(); setCombo();
      const showAns = ['r1', 'r2', 'r4'].includes(q.part) ? `<div class="ek-m-a">正解：${esc(q.answer)}</div>` : '';
      q$('.ek-ans').innerHTML = `<div class="ek-after">${ok ? '' : showAns}${q.after}${(!ok || q.tipAlways) && q.tip ? `<div class="ek-m-t">💡 ${q.tipHead ? `<b>${esc(q.tipHead)}</b> ` : ''}${esc(q.tip)}</div>` : ''}</div>`;
      q$('.ek-au').innerHTML = '';
      // 正解は短く見せて次へ。まちがいと、聞き取り・並べかえは読むので「つぎへ」を押すまで待つ
      const hold = !ok || ['l1', 'l2', 'l3', 'r3'].includes(q.part);
      if (hold) q$('.ek-next').classList.remove('hidden'); else st.auto = setTimeout(next, q.part === 'w' ? 650 : 1500);
    }
    function next() {
      clearTimeout(st.auto);
      if (st.ended) return;
      st.i++;
      if (st.i >= qs.length) finish(false); else show();
    }
    function finish(quit) {
      if (st.ended) return; st.ended = true;
      clearTimeout(st.auto); ekStopAudio(); el.classList.remove('fever');
      const n = quit ? st.answered : qs.length;
      if (quit && n === 0) { el.remove(); render(); return; }
      const key = opt.kind || 'ek:' + qs[0].part;
      markPlayed(key, st.ok, st.maxCombo);
      if (!quit && opt.onDone) opt.onDone();
      const info = { kind: key, n, ok: st.ok, maxCombo: st.maxCombo, parts: st.parts, miss: st.miss.map((q) => String(q.label).slice(0, 40)), sec: Math.round((Date.now() - st.t0) / 1000), quit: quit || undefined };
      const r = st.ok > 0 ? addPoints(st.ok, 'quiz', title, '英語', info) : null;
      if (!r) { save(); logEvent('quiz', title, '英語', 0, info); }
      const allOk = !quit && n > 0 && st.ok === n;
      if (allOk) { sfx.fanfare(); confetti(180); emojiRain(['🔥', '💯', '🏀', '🏆'], 24); } else if (st.ok >= n * 0.7) { sfx.coin(); confetti(80); } else sfx.tap();
      const nextLabel = !quit && opt.nextLabel ? opt.nextLabel() : '';
      q$('.quiz').innerHTML = `<div class="qbody result"><div style="font-family:var(--display);font-weight:800;font-size:18px">${esc(title)}</div>${resultStars(st.ok, n)}
        <div class="big"><span class="count-up">0</span><span style="font-size:28px">/${n}</span></div>
        <div class="lvup-title ${allOk ? 'rainbow' : ''}" style="font-size:${allOk ? 38 : 28}px">${allOk ? 'PERFECT!!' : st.ok >= n * 0.7 ? 'GREAT!' : 'NICE TRY!'}</div>
        <div class="shot-pts" style="opacity:1">+${st.ok + (r && r.tipoff ? 1 : 0)} PTS</div>
        ${opt.showParts ? `<div class="ek-table">${ekResultRows(st.parts)}</div>` : ''}
        ${ekMissHtml(st.miss)}
        ${coachQuizLine(allOk, st.ok, n)}
        ${paperNudge()}
        ${nextLabel ? `<button class="btn big" style="width:100%;margin-top:12px" data-e="go">${esc(nextLabel)} ▶</button>` : ''}
        <div class="row" style="width:100%;margin-top:10px">${opt.again ? '<button class="btn ghost" style="flex:1" data-e="again2">もう1セット</button>' : ''}<button class="btn ${nextLabel ? 'ghost' : ''}" style="flex:1" data-e="close">とじる</button></div></div>`;
      countUp(el.querySelector('.count-up'), st.ok);
      st.after = async (k) => {
        el.remove();
        if (r) await afterEffects(r); else render();
        if (k === 'go' && opt.onNext) opt.onNext();
        else if (k === 'again2' && opt.again) opt.again();
        else if (k === 'close' && opt.onClose) opt.onClose();
      };
    }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-e]');
      if (b) {
        const k = b.dataset.e;
        if (k === 'quit') { if (confirm('やめる？（ここまでの正解は得点になるよ）')) finish(true); return; }
        if (k === 'next') { next(); return; }
        const q = qs[st.i];
        if (k === 'again' && q && q.audio) { ekPlay(q.audio, 1); return; }
        if (k === 'slow' && q && q.audio) { ekPlay(q.audio, 1, true); return; }
        if (k === 'mvoice' && q && q.audio) {
          // 聞こえにくい時に、男の人の声をつぎの候補にかえて、もう1回流す（えらんだ声はおぼえておく）
          const n = ekMaleCount(); S.ek.mv = (ekMaleIdx() + 1) % n; save();
          toast(`男の人の声 ${S.ek.mv + 1}/${n} にしたよ。聞きやすい声をえらんでね`);
          ekPlay(q.audio, 1); return;
        }
        if (st.after && ['go', 'close', 'again2'].includes(k)) st.after(k);
        return;
      }
      // 結果画面の「ミッションへ」（画面の移動は共通の処理がする）
      if (e.target.closest('[data-tab]')) { if (st.after) st.after('tab'); return; }
      const pk = e.target.closest('[data-pick]');
      if (pk) {
        if (st.locked) return;
        // 大問3：タップで置く。もう一度タップで外す。全部そろったら答え合わせ
        // 2026-12-22：1つずつ答え合わせ。ちがう語句は置かずに赤く光らせ、正しい語句を緑で教える（最後まで並べて順番を体で覚える）。
        // 1回でもまちがえたら、その問題は不正解（今までと同じく「全部の順番が1回で合って正解」。1問1P は変えない）
        const i = Number(pk.dataset.pick); const q = qs[st.i];
        if (st.pick3.includes(i)) return;
        const want = q.correctOrder[st.pick3.length];
        if (i !== want) {
          st.r3miss++; sfx.ng(); buzz(40);
          pk.classList.add('ng'); setTimeout(() => pk.classList.remove('ng'), 600);
          const good = el.querySelector(`[data-pick="${want}"]`); if (good) good.classList.add('ok');
          const j = q$('.judge'); j.textContent = `${st.pick3.length + 1}番目は ちがうよ → 緑の語句`; j.className = 'judge ng';
          return;
        }
        st.pick3.push(i); sfx.tap();
        el.querySelectorAll('[data-pick]').forEach((b) => b.classList.remove('ok'));
        pk.classList.add('used');
        q$('.judge').textContent = ''; q$('.judge').className = 'judge';
        q$('.ek-box3').innerHTML = ekBoxes(q, st.pick3);
        if (st.pick3.length === q.chunks.length) {
          const ok = st.r3miss === 0;
          judge(ok, null);
          q$('.choices').innerHTML = `<div class="ek-combo">本番なら「${ekKeyLabel()}」＝ <b>${esc(q.combo)}</b></div>`;
        }
        return;
      }
      const c = e.target.closest('.choice');
      if (c && c.dataset.c != null) judge(c.dataset.c === qs[st.i].answer, c);
    });
    sfx.buzzer();
    show();
  }
  // ---------- 毎日のメニューを順番に進める ----------
  function ekSlotItems(s) {
    if (s.k === 'scout') { const out = []; Object.entries(EK_SCOUT).forEach(([k, n]) => ekPick(k, n, k === 'r4' ? 'A' : undefined).forEach((q) => out.push(q))); return out; }
    return ekPick(s.k, s.n);
  }
  function ekStartMenu() {
    ekPreload();
    const d = day();
    if (!d.ek) { d.ek = ekBuildMenu(todayStr()); save(); }
    const m = d.ek;
    const idx = m.m.findIndex((_, i) => !m.done.includes(i));
    if (idx < 0) { tab = 'eiken'; render(); return; }
    const s = m.m[idx];
    const isScout = s.k === 'scout';
    const nextSlot = () => m.m.findIndex((_, i) => !m.done.includes(i));
    ekRun(isScout ? `🔎 ${EIKEN.name} 実力チェック` : `🏆 英検カップ ${'①②③'[idx]} ${ekSlotName(s)}`, ekSlotItems(s), {
      kind: isScout ? 'ek:scout' : 'ek:' + s.k,
      showParts: isScout,
      onDone: () => {
        if (!m.done.includes(idx)) m.done.push(idx);
        if (isScout) {
          S.ek.scout = todayStr(); // 実力チェックはその日のメニューそのもの。ふつうのメニューは次の日から
        }
        if (m.done.length >= m.m.length) { S.ek.menus = (S.ek.menus || 0) + 1; ekCelebrate = true; setTimeout(ekShowClear, 300); }
        save();
      },
      nextLabel: () => { const n = nextSlot(); return n >= 0 ? `つぎは ${ekSlotName(m.m[n])}` : ''; },
      onNext: () => ekStartMenu(),
      onClose: () => { tab = 'eiken'; render(); },
    });
  }
  // メニュー全部クリアのお祝い（ポイント・チケットは増えない）
  let ekCelebrate = false;
  async function ekShowClear() {
    if (!ekCelebrate) return;
    if (document.querySelector('.ov')) { setTimeout(ekShowClear, 800); return; }
    ekCelebrate = false;
    sfx.fanfare(); confetti(200); emojiRain(['🏆', '🏀', '⭐', '🔥'], 26);
    await overlay(`<div class="lvup-title" style="font-size:38px">MENU CLEAR!</div><div class="lvup-rank">🏆</div>
      <div class="lvup-name">本番まで あと${ekLeft()}日</div>
      <div class="coach-mini" style="max-width:340px">${coachFace('fire')}<span>${esc(pick(COACH_LINES.ekClear))}</span></div>
      <div class="note">メニュークリア 通算 ${S.ek.menus}日</div>`, { lockMs: 900, cls: 'solid' });
  }
  function ekStartPart(k) {
    ekPreload();
    const n = k === 'w' ? 10 : k === 'r4' ? 2 : k[0] === 'l' ? 3 : 5;
    ekRun(`🎯 自主練 ${EK_PARTS[k].name}`, ekPick(k, n), { kind: 'ek:' + k, again: () => ekStartPart(k), onClose: () => { tab = 'eiken'; render(); } });
  }
  // ---------- 模試（本番と同じ形。その場で答え合わせをしない） ----------
  function ekMockItems(def, section) {
    const parts = ekParts(section);
    if (def.kind === 'mini') return parts.flatMap((k) => ekPick(k, EK_MINI[k]));
    const set = def.id === 'full1' ? 1 : 2;
    return parts.flatMap((k) => { const list = ekBank(k).filter((q) => q.mockOnly && q.mockSet === set); return k === 'r4' ? list.slice().sort((a, b) => a.passage.k.localeCompare(b.passage.k) || (a.pid === b.pid ? a.qi - b.qi : 0)) : shuffle(list); });
  }
  function ekStartMock(id) {
    const def = EK_MOCKS.find((d) => d.id === id); if (!def) return;
    ekPreload();
    const x = S.ek.mocks[id] || {};
    const section = !x.r ? 'r' : !x.l ? 'l' : null;
    if (!section) return;
    const items = ekMockItems(def, section);
    if (!items.length) { toast('問題が見つからなかったよ'); return; }
    const min = def.kind === 'full' ? EIKEN.readingMin : EIKEN.miniReadingMin || 10;
    overlay(`<div class="tut"><div class="tut-step">🏟️ ${esc(def.name)}</div><div class="tut-e">${section === 'r' ? '📝' : '🎧'}</div>
      <div class="tut-t">${section === 'r' ? `前半 リーディング ${items.length}問・${min}分` : `後半 リスニング ${items.length}問`}</div>
      <div class="tut-b">${section === 'r' ? `本番と同じで、答え合わせは最後にまとめて。もどって直してもOK。大問3は「${ekKeyLabel()}」の組み合わせを選ぶよ。長文（大問4）の時間をのこしてね。<br><b>紙とえんぴつを用意して、書きこみながら解こう。</b>` : `放送は2回。そのあと${EIKEN.listenAnswerSec}秒で答えるよ。もう1回は聞けないよ。<br><b>静かな場所で、音を大きめにしてね。</b>`}</div>
      <button class="btn big" data-mk="go">スタート ▶</button><button class="btn ghost" data-mk="back" style="margin-top:10px">あとで</button></div>`, {
      closeOnTap: false, cls: 'solid',
      onMount: (o, close) => { o.addEventListener('click', (e) => { const b = e.target.closest('[data-mk]'); if (!b) return; sfx.tap(); close(); if (b.dataset.mk === 'go') { if (section === 'r') ekMockReading(def, items, min); else ekMockListening(def, items); } }); },
    });
  }
  function ekMockSave(def, section, qs, picks, t0) {
    const parts = {}; let ok = 0; const miss = [];
    qs.forEach((q, i) => { const P = parts[q.part] || [0, 0]; const good = picks[i] === q.answer; P[0] += good ? 1 : 0; P[1]++; parts[q.part] = P; if (good) ok++; else miss.push(q); ekStat(q.part, good); if (!q.item.mockOnly) ekMark(q.id, good); });
    const x = S.ek.mocks[def.id] || { date: todayStr() };
    x[section] = { ok, n: qs.length, parts, sec: Math.round((Date.now() - t0) / 1000) };
    S.ek.mocks[def.id] = x;
    markPlayed('ek:mock', ok, 0);
    const title = `🏟️ ${def.name} ${section === 'r' ? 'リーディング' : 'リスニング'}`;
    const info = { kind: 'ek:mock', mock: def.id, section, n: qs.length, ok, parts, miss: miss.map((q) => String(q.label).slice(0, 40)), sec: x[section].sec };
    const r = ok > 0 ? addPoints(ok, 'quiz', title, '英語', info) : null;
    if (!r) { save(); logEvent('quiz', title, '英語', 0, info); }
    return { ok, n: qs.length, parts, miss, r, x, title };
  }
  function ekMockResult(def, section, res) {
    const nextSec = section === 'r' && !res.x.l;
    const done = res.x.r && res.x.l;
    const total = done ? res.x.r.ok + res.x.l.ok : 0; const totalN = done ? res.x.r.n + res.x.l.n : 0;
    const good = res.ok / res.n >= EIKEN.goal;
    if (good) { sfx.fanfare(); confetti(200); } else { sfx.coin(); confetti(70); }
    const el = document.createElement('div'); el.className = 'ov ek-ov';
    el.style.background = 'radial-gradient(circle at 50% 30%, #1b2a55, #05070d)';
    el.innerHTML = `<div class="quiz"><div class="qbody result"><div style="font-family:var(--display);font-weight:800;font-size:18px">${esc(res.title)}</div>
      <div class="big"><span class="count-up">0</span><span style="font-size:28px">/${res.n}</span></div>
      <div class="lvup-title" style="font-size:26px">${good ? '🟢 目標の8割クリア！' : '目標まで あと' + Math.max(1, Math.ceil(res.n * EIKEN.goal) - res.ok) + '問'}</div>
      <div class="shot-pts" style="opacity:1">+${res.ok + (res.r && res.r.tipoff ? 1 : 0)} PTS</div>
      <div class="ek-table">${ekResultRows(res.parts)}</div>
      ${done ? `<div class="reward-big">通算 ${total}/${totalN}（${Math.round((total / totalN) * 100)}%）<br><small>${total / totalN >= EIKEN.goal ? 'この調子！ 本番も同じように解こう' : 'まちがえた形式を自主練で固めよう'}</small></div>` : ''}
      ${ekMissHtml(res.miss)}
      ${nextSec ? '<button class="btn big" style="width:100%;margin-top:12px" data-e="next">続けて後半 リスニング ▶</button>' : ''}
      <button class="btn ${nextSec ? 'ghost' : ''}" style="width:100%;margin-top:10px" data-e="close">${nextSec ? 'あとで（後半はいつでもOK）' : 'とじる'}</button></div></div>`;
    document.body.appendChild(el);
    countUp(el.querySelector('.count-up'), res.ok);
    let busy = false;
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-e]'); if (!b || busy) return;
      busy = true;
      el.remove();
      if (res.r) await afterEffects(res.r); else render();
      if (b.dataset.e === 'next') ekStartMock(def.id); else { tab = 'eiken'; render(); }
    });
  }
  function ekMockReading(def, items, min) {
    const qs = items.map((it) => ekBuild(it, true));
    const picks = qs.map(() => null); let i = 0; const t0 = Date.now(); let end = t0 + min * 60000; let last = t0; let ended = false;
    const el = document.createElement('div'); el.className = 'ov ek-ov';
    el.style.background = 'radial-gradient(circle at 50% 30%, #1b2a55, #05070d)';
    el.innerHTML = `<div class="quiz"><div class="qhead"><button class="qclose" data-m="quit">✕ やめる</button><div class="qprog"><i></i></div><div class="combo ek-time"></div></div>
      <div class="qbody ek-body"><div class="qprompt"></div><div class="ek-main"></div><div class="choices"></div>
      <div class="row ek-nav"><button class="btn ghost" data-m="prev">◀ 前へ</button><button class="btn ghost" data-m="next">次へ ▶</button></div>
      <div class="ek-grid"></div><button class="btn big hidden ek-submit" data-m="submit">提出する</button></div></div>`;
    document.body.appendChild(el);
    const q$ = (s) => el.querySelector(s);
    function draw() {
      const q = qs[i];
      q$('.qprog i').style.width = (picks.filter((x) => x != null).length / qs.length) * 100 + '%';
      q$('.qprompt').textContent = `${i + 1}/${qs.length} ・ ${EK_PARTS[q.part].name} ・ ${q.prompt}`;
      const K = ekKeys();
      q$('.ek-main').innerHTML = q.main + (q.boxes ? `<div class="ek-line">${q.item.pre ? `<span>${esc(q.item.pre)}</span>` : ''}${q.chunks.map((_, n) => `<span class="ek-cell ${K.includes(n) ? 'key' : ''}">${K.includes(n) ? `<small>${n + 1}番目</small>` : ''}</span>`).join('')}<span>${esc(q.item.post)}</span></div>` : '');
      const ch = q$('.choices'); ch.className = 'choices' + (q.list ? ' ek-list' : '');
      ch.innerHTML = q.choices.map((c) => `<button class="choice ${picks[i] === c ? 'sel' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
      q$('.ek-grid').innerHTML = qs.map((_, n) => `<button class="ek-g ${picks[n] != null ? 'on' : ''} ${n === i ? 'cur' : ''}" data-go="${n}">${n + 1}</button>`).join('');
      q$('.ek-submit').classList.toggle('hidden', !(i === qs.length - 1 || picks.every((x) => x != null)));
    }
    function submit() {
      if (ended) return; ended = true; clearInterval(tm);
      const res = ekMockSave(def, 'r', qs, picks, t0);
      el.remove();
      ekMockResult(def, 'r', res);
    }
    const tm = setInterval(() => {
      // 模試の途中でアプリを離れた間は時計を止める（もどったら白紙のまま提出、にしない）
      const now = Date.now(); if (document.hidden || now - last > 2000) end += now - last; last = now;
      const left = Math.max(0, end - now); const s = Math.ceil(left / 1000);
      const box = q$('.ek-time'); if (box) box.textContent = `⏱ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      if (left <= 0) { toast('時間になったよ！ ここまでで採点するね'); submit(); }
    }, 500);
    el.addEventListener('click', (e) => {
      const m = e.target.closest('[data-m]');
      if (m) {
        const k = m.dataset.m;
        if (k === 'quit') { if (confirm('やめる？（この模試の記録は残らないよ）')) { ended = true; clearInterval(tm); el.remove(); render(); } return; }
        if (k === 'prev' && i > 0) { i--; draw(); }
        if (k === 'next' && i < qs.length - 1) { i++; draw(); }
        if (k === 'submit') { const blank = picks.filter((x) => x == null).length; if (!blank || confirm(`まだ ${blank}問 答えていないよ。提出する？`)) submit(); }
        return;
      }
      const g = e.target.closest('[data-go]'); if (g) { i = Number(g.dataset.go); draw(); return; }
      const c = e.target.closest('.choice');
      if (c) { picks[i] = c.dataset.c; sfx.tap(); if (i < qs.length - 1) i++; draw(); }
    });
    draw();
  }
  function ekMockListening(def, items) {
    // 本番と同じ順（第1部 → 第2部 → 第3部）
    const qs = items.map((it) => ekBuild(it, true));
    const picks = qs.map(() => null); let i = -1; const t0 = Date.now(); let ended = false; let timer = null;
    ekMockAudio = true;
    const el = document.createElement('div'); el.className = 'ov ek-ov';
    el.style.background = 'radial-gradient(circle at 50% 30%, #1b2a55, #05070d)';
    el.innerHTML = `<div class="quiz"><div class="qhead"><button class="qclose" data-m="quit">✕ やめる</button><div class="qprog"><i></i></div><div class="combo ek-time"></div></div>
      <div class="qbody ek-body"><div class="qprompt"></div><div class="ek-main"></div><div class="choices"></div><div class="ek-wait note"></div></div></div>`;
    document.body.appendChild(el);
    const q$ = (s) => el.querySelector(s);
    async function next() {
      clearInterval(timer);
      if (ended) return;
      i++;
      if (i >= qs.length) { finish(); return; }
      const q = qs[i]; const me = i;
      q$('.qprog i').style.width = (i / qs.length) * 100 + '%';
      q$('.qprompt').textContent = `No.${i + 1} ・ ${EK_PARTS[q.part].name} ・ ${q.prompt}`;
      q$('.ek-main').innerHTML = q.main;
      const ch = q$('.choices'); ch.className = 'choices' + (q.list ? ' ek-list' : '') + (q.numbers ? ' ek-num' : '');
      ch.innerHTML = q.choices.map((c) => `<button class="choice" data-c="${esc(c)}">${esc(c)}</button>`).join('');
      q$('.ek-wait').textContent = '🔊 放送中（2回読まれるよ）'; q$('.ek-time').textContent = '';
      const finished = await ekPlay(q.audio, 2);
      if (!finished || ended || me !== i) return;
      let s = EIKEN.listenAnswerSec;
      q$('.ek-wait').textContent = '答えをえらんでね'; q$('.ek-time').textContent = `⏱ ${s}`;
      timer = setInterval(() => { s--; q$('.ek-time').textContent = `⏱ ${s}`; if (s <= 0) { clearInterval(timer); next(); } }, 1000);
    }
    function finish() {
      if (ended) return; ended = true; clearInterval(timer); ekStopAudio(); ekMockAudio = false;
      const res = ekMockSave(def, 'l', qs, picks, t0);
      el.remove();
      ekMockResult(def, 'l', res);
    }
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-m="quit"]')) { if (confirm('やめる？（この模試の後半の記録は残らないよ）')) { ended = true; ekMockAudio = false; clearInterval(timer); ekStopAudio(); el.remove(); render(); } return; }
      const c = e.target.closest('.choice');
      if (c && i >= 0 && picks[i] == null) {
        picks[i] = c.dataset.c; c.classList.add('sel'); sfx.tap();
        ekStopAudio(); clearInterval(timer);
        setTimeout(next, 700);
      }
    });
    next();
  }
  // 絵を先に読みこんでおく（圏外でも出るように。sw.js がキャッシュに入れる）
  let ekPreloaded = false;
  function ekPreload() {
    if (ekPreloaded || !navigator.onLine) return; ekPreloaded = true;
    const pics = ['l1', 'l2', 'l3'].flatMap((k) => ekBank(k)).map((q) => q.pic).filter((p) => p && !/^(clock|text):/.test(p));
    let n = 0; let failed = 0;
    (function step() {
      if (n >= pics.length) { if (failed) ekPreloaded = false; return; }
      const im = new Image();
      im.onload = () => setTimeout(step, 60);
      im.onerror = () => { failed++; setTimeout(step, 60); };
      im.src = `icons/ek/${ekHash(pics[n++])}.jpg`;
    })();
  }

  // ---------- スピーキング（お手本を聞く → 英語で話す → 聞き取れた単語を色分け） ----------
  // 端末の音声認識（英語）で聞き取り、お手本の単語と順番どおりに照らし合わせる。
  // 音声認識が使えない端末では「録音 → 聞き比べ → 自分で判定」に切りかえる（このときは全問正解のチケットなし）
  const SPEAK_LEN = SPEAK_PLAN.length;
  const SPEAK_PASS = 0.8;
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let speakAuto = !!SpeechRec;
  const SPK_EXPAND = { "i'm": 'i am', "you're": 'you are', "he's": 'he is', "she's": 'she is', "it's": 'it is', "that's": 'that is', "we're": 'we are', "they're": 'they are', "what's": 'what is', "where's": 'where is', "let's": 'let us', "don't": 'do not', "doesn't": 'does not', "didn't": 'did not', "can't": 'can not', cannot: 'can not', "isn't": 'is not', "aren't": 'are not', "i'd": 'i would', okay: 'ok', "o'clock": 'oclock' };
  const SPK_NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  function spkWords(text) {
    return String(text).toLowerCase().replace(/[’‘]/g, "'").replace(/(\d+):00/g, '$1 oclock').replace(/\bo clock\b/g, 'oclock')
      .replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean)
      .flatMap((w) => (SPK_EXPAND[w] || (SPK_NUM[w] ? SPK_NUM[w] : w)).split(' '))
      .map((w) => w.replace(/'/g, '')).filter(Boolean);
  }
  // 1文字ちがいまでは同じ単語とみなす（practised / practiced など。短い単語は完全一致だけ）
  function sameWord(a, b) {
    if (a === b) return true;
    if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    return Math.max(a.length, b.length) - i - j <= 1;
  }
  // お手本の単語のうち、順番どおりに言えたものに印をつける（最長共通部分列）
  function matchWords(target, heard) {
    const n = target.length, m = heard.length;
    const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = sameWord(target[i], heard[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const ok = new Array(n).fill(false);
    for (let i = 0, j = 0; i < n && j < m; ) { if (sameWord(target[i], heard[j])) { ok[i] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
    return ok;
  }
  function gradeSpeak(item, alts) {
    let best = { score: 0, ok: [], heard: '' };
    for (const h of alts) {
      const hw = spkWords(h);
      if (item.mode === 'talk') {
        const need = spkWords(item.tpl.replace('___', ' '));
        const ok = matchWords(need, hw);
        const got = ok.filter(Boolean).length;
        const extra = hw.length > got; // ___ の部分に自分のことを言えたか
        const score = need.length ? (got / need.length) * (extra ? 1 : 0.7) : 0;
        if (score > best.score || !best.heard) best = { score, ok, heard: h, extra };
      } else {
        const tw = spkWords(item.en);
        const ok = matchWords(tw, hw);
        const score = tw.length ? ok.filter(Boolean).length / tw.length : 0;
        if (score > best.score || !best.heard) best = { score, ok, heard: h };
      }
    }
    return best;
  }
  // お手本の読み上げ（端末の英語の声）
  let enVoice = null;
  function pickVoice() {
    if (!window.speechSynthesis) return;
    const vs = speechSynthesis.getVoices();
    enVoice = vs.find((v) => /^en[-_]US/i.test(v.lang) && /Samantha|Ava|Allison|Google US/i.test(v.name)) || vs.find((v) => /^en[-_]US/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
  }
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function sayEn(text, slow) {
    return new Promise((res) => {
      if (!window.speechSynthesis) { res(); return; }
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      // ふつうの速さは data.js の SPEECH_RATE（無ければ 0.9）。小4版は少しゆっくり
      u.lang = 'en-US'; if (enVoice) u.voice = enVoice; u.rate = slow ? 0.6 : typeof SPEECH_RATE === 'number' ? SPEECH_RATE : 0.9;
      const to = setTimeout(res, 9000);
      u.onend = u.onerror = () => { clearTimeout(to); res(); };
      speechSynthesis.speak(u);
    });
  }
  // 英語を1回聞き取る。もう一度ボタンを押す・黙る・9秒たつ のどれかで終わる
  let spkRec = null;
  function hearEnglish(onInterim) {
    return new Promise((res) => {
      let r;
      try { r = new SpeechRec(); } catch (e) { res({ alts: [], error: 'init' }); return; }
      r.lang = 'en-US'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 3;
      let alts = []; let done = false;
      const fin = (x) => { if (done) return; done = true; clearTimeout(cap); spkRec = null; try { r.abort(); } catch (e) { /* noop */ } res(x); };
      r.onresult = (e) => {
        const k = Math.max(...Array.from(e.results, (x) => x.length));
        alts = Array.from({ length: k }, (_, a) => Array.from(e.results, (x) => x[Math.min(a, x.length - 1)].transcript).join(' ').trim()).filter(Boolean);
        if (onInterim && alts[0]) onInterim(alts[0]);
        if (e.results[e.results.length - 1].isFinal) fin({ alts });
      };
      r.onerror = (e) => fin({ alts, error: e.error });
      r.onend = () => fin({ alts });
      const cap = setTimeout(() => { try { r.stop(); } catch (e) { fin({ alts }); } setTimeout(() => fin({ alts }), 1200); }, 9000);
      try { r.start(); spkRec = r; } catch (e) { fin({ alts: [], error: 'start' }); }
    });
  }
  // 録音して自分の声を聞き比べる（音声認識が使えない時）
  let selfRec = null;
  async function recordStart() {
    if (!navigator.mediaDevices || !window.MediaRecorder) return false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream); const chunks = [];
      mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      selfRec = { mr, stream, chunks, done: new Promise((res) => { mr.onstop = () => { stream.getTracks().forEach((t) => t.stop()); res(chunks.length ? URL.createObjectURL(new Blob(chunks, { type: mr.mimeType || 'audio/mp4' })) : null); }; }) };
      mr.start();
      return true;
    } catch (e) { return false; }
  }
  async function recordStop() { if (!selfRec) return null; const r = selfRec; selfRec = null; try { r.mr.stop(); } catch (e) { /* noop */ } return r.done; }

  function buildSpeak() {
    const wk = S.weak.speak;
    const T = typeof SPEAK_TEST !== 'undefined' && todayStr() <= SPEAK_TEST.until ? SPEAK_TEST : null;
    const PLAN = T ? T.plan : SPEAK_PLAN;
    const sent = sampleItems((T ? T.ask : SPEAK_SENTENCES).map((w) => ({ en: w[0], ja: w[1] })), PLAN.filter((m) => m !== 'talk').length, 'speak', (x) => x.en);
    const talk = sampleItems((T ? T.talk : SPEAK_TALK).map((w) => ({ q: w[0], ja: w[1], tpl: w[2], ex: w[3] })), PLAN.filter((m) => m === 'talk').length, 'speak', (x) => x.q);
    let si = 0, ti = 0;
    return PLAN.map((mode) => (mode === 'talk' ? { mode, key: talk[ti].q, ...talk[ti++] } : { mode, key: sent[si].en, ...sent[si++] })).map((x) => ({ ...x, weak: !!wk[x.key] }));
  }
  const firstLetters = (en) => en.replace(/[A-Za-z']+/g, (w) => w[0] + '_'.repeat(Math.max(0, w.length - 1)));
  function startSpeak() {
    const items = buildSpeak();
    const st = { i: 0, ok: 0, pts: 0, miss: [], scores: [], tries: 0, best: 0, cleared: false, ended: false, busy: false, auto: speakAuto, t0: Date.now() };
    const el = document.createElement('div'); el.className = 'ov';
    el.style.background = 'radial-gradient(circle at 50% 30%, #0f3b4f, #05070d)';
    el.innerHTML = `<div class="quiz spk">
      <div class="qhead"><button class="qclose" data-s="quit">✕ やめる</button><div class="qprog"><i></i></div><div class="combo"></div></div>
      <div class="qbody">
        <div class="spk-mode"></div>
        <div class="spk-q"></div>
        <div class="spk-en"></div>
        <div class="spk-ja"></div>
        <div class="row spk-listen"><button class="btn ghost" data-s="play">🔊 お手本</button><button class="btn ghost" data-s="slow">🐢 ゆっくり</button></div>
        <button class="spk-mic" data-s="mic"><span class="mic-i">🎤</span><span class="mic-t">押して話す</span></button>
        <button class="spk-skip" data-s="skip">とばして次へ ▶</button>
        <div class="spk-heard"></div>
        <div class="judge"></div>
        <div class="row spk-next hidden" style="width:100%"><button class="btn ghost" style="flex:1" data-s="retry">もう1回</button><button class="btn" style="flex:1" data-s="next">次へ ▶</button></div>
      </div></div>`;
    document.body.appendChild(el);
    const q$ = (x) => el.querySelector(x);
    const cur = () => items[st.i];
    const modeLabel = { repeat: '🔁 リピート ・ お手本のとおりに言おう', say: '🇯🇵→🇺🇸 英語で言ってみよう', talk: '💬 会話 ・ コーチの質問に答えよう' };
    const spoken = (it) => (it.mode === 'talk' ? it.q : it.en);
    function wordsHtml(it, ok) {
      return it.en.split(/\s+/).map((w, i) => `<span class="w ${ok ? (ok[i] ? 'ok' : 'ng') : ''}" data-w="${esc(w.replace(/[^A-Za-z']/g, ''))}">${esc(w)}</span>`).join(' ');
    }
    // 句読点つきの単語と、照らし合わせ用の単語の数がずれないように、表示の単語ごとに判定し直す
    function okPerShown(it, heardAlts) {
      const shown = it.en.split(/\s+/);
      const flat = []; const owner = [];
      shown.forEach((w, i) => spkWords(w).forEach((x) => { flat.push(x); owner.push(i); }));
      let bestOk = null, bestN = -1;
      for (const h of heardAlts) { const ok = matchWords(flat, spkWords(h)); const n = ok.filter(Boolean).length; if (n > bestN) { bestN = n; bestOk = ok; } }
      const res = shown.map(() => true);
      owner.forEach((o, k) => { if (!bestOk || !bestOk[k]) res[o] = false; });
      return res;
    }
    function show() {
      const it = cur();
      st.tries = 0; st.best = 0; st.cleared = false; st.busy = false;
      q$('.qprog i').style.width = (st.i / items.length) * 100 + '%';
      q$('.combo').textContent = `${st.i + 1}/${items.length}`;
      q$('.spk-mode').textContent = modeLabel[it.mode] + (it.weak ? ' ・ 🎯前回の苦手' : '');
      q$('.judge').textContent = ''; q$('.judge').className = 'judge';
      q$('.spk-heard').textContent = st.auto ? '' : '自分の声を録音して、お手本と聞き比べよう';
      q$('.spk-next').classList.add('hidden');
      q$('.spk-mic').classList.remove('hidden', 'rec');
      q$('.mic-t').textContent = st.auto ? '押して話す' : '押して録音';
      // 聞き取ってもらえない時でも先に進めるように、いつでも「とばして次へ」を出す（とばした文は苦手に入って次回また出る）
      q$('.spk-skip').classList.remove('hidden');
      q$('.spk-skip').textContent = st.i + 1 < items.length ? 'とばして次へ ▶' : 'とばして結果へ 🏁';
      if (it.mode === 'talk') {
        q$('.spk-q').innerHTML = `${coachFace('happy')}<span><b>${esc(it.q)}</b><small>${esc(it.ja)}</small></span>`;
        q$('.spk-q').classList.remove('hidden');
        q$('.spk-en').innerHTML = `<span class="tpl">${esc(it.tpl).replace('___', '<i>＿＿＿</i>')}</span>`;
        q$('.spk-ja').textContent = '＿＿＿ に自分のことを入れて答えよう';
        q$('[data-s="play"]').textContent = '🔊 質問';
      } else {
        q$('.spk-q').classList.add('hidden');
        q$('.spk-en').innerHTML = it.mode === 'say' ? `<span class="hint">${esc(firstLetters(it.en))}</span>` : wordsHtml(it);
        q$('.spk-ja').textContent = it.ja;
        q$('[data-s="play"]').textContent = it.mode === 'say' ? '🔊 答えを聞く' : '🔊 お手本';
      }
      // リピートと会話は最初にお手本（質問）を読み上げる。「英語で言ってみよう」は自分で考えてから
      if (it.mode !== 'say' && S.sound) sayEn(spoken(it));
    }
    function judgeShow(g) {
      const it = cur();
      const pct = Math.round(g.score * 100);
      const pass = it.mode === 'talk' ? g.score >= 0.999 : g.score >= SPEAK_PASS;
      if (it.mode !== 'talk') q$('.spk-en').innerHTML = wordsHtml(it, okPerShown(it, g.alts));
      else q$('.spk-en').innerHTML = `<span class="tpl">${esc(it.tpl).replace('___', '<i>＿＿＿</i>')}</span><div class="ex">例：${esc(it.ex)}</div>`;
      q$('.spk-heard').textContent = g.heard ? `聞こえた：「${g.heard}」` : '';
      const j = q$('.judge');
      if (pass) { j.innerHTML = `${pct >= 95 ? 'PERFECT!' : 'NICE!'} <small>${pct}点</small>`; j.className = 'judge ok'; sfx.ok(); if (pct >= 95) confetti(40); }
      else {
        j.innerHTML = `おしい！ <small>${pct}点</small>`; j.className = 'judge ng'; sfx.ng();
        q$('.spk-heard').textContent += it.mode === 'talk' ? (g.extra ? '　→ 答えの型の単語を全部入れよう' : '　→ ＿＿＿ に自分のことも言おう') : '　→ 赤い単語をタップすると発音が聞けるよ';
      }
      return pass;
    }
    function settle(pass) {
      st.tries++;
      if (pass && !st.cleared) { st.cleared = true; st.ok++; st.pts += 1; }
      q$('.spk-next').classList.remove('hidden'); q$('.spk-skip').classList.add('hidden');
      q$('[data-s="retry"]').classList.toggle('hidden', st.cleared || st.tries >= 3);
      q$('.spk-mic').classList.add('hidden');
      if (st.cleared || st.tries >= 3) q$('[data-s="next"]').textContent = st.i + 1 < items.length ? '次へ ▶' : '結果を見る 🏁';
      else q$('[data-s="next"]').textContent = 'パス ▶';
    }
    async function onMic() {
      if (st.busy) {
        if (spkRec) { try { spkRec.stop(); } catch (e) { /* noop */ } } else if (selfRec) selfStop();
        return;
      }
      st.busy = true;
      const at = st.i;
      if (window.speechSynthesis) speechSynthesis.cancel();
      const mic = q$('.spk-mic');
      if (!st.auto) {
        if (!(await recordStart())) { st.busy = false; selfJudge(null); return; }
        mic.classList.add('rec'); q$('.mic-t').textContent = '話したら押して止める';
        return;
      }
      mic.classList.add('rec'); q$('.mic-t').textContent = '聞いてるよ…（終わったら押す）';
      q$('.spk-heard').textContent = '';
      const r = await hearEnglish((txt) => { q$('.spk-heard').textContent = `🎧 ${txt}`; });
      mic.classList.remove('rec'); q$('.mic-t').textContent = '押して話す';
      st.busy = false;
      if (st.ended || st.i !== at) return;
      if (r.error === 'not-allowed' || r.error === 'service-not-allowed' || r.error === 'init' || r.error === 'start' || r.error === 'audio-capture') {
        // この端末では聞き取りが使えない → 録音モードに切りかえ
        speakAuto = false; st.auto = false;
        q$('.mic-t').textContent = '押して録音';
        q$('.spk-heard').textContent = 'このスマホでは英語の聞き取りが使えなかったので、録音して聞き比べるモードにしたよ（マイクを許可すると聞き取りも使えることがあるよ）';
        return;
      }
      if (!r.alts.length) { q$('.spk-heard').textContent = r.error === 'network' ? '電波が弱くて聞き取れなかった… もう1回押してね' : '聞こえなかった… もう少し大きな声で、もう1回！'; return; }
      const g = { ...gradeSpeak(cur(), r.alts), alts: r.alts };
      settle(judgeShow(g));
    }
    async function selfStop() {
      const url = await recordStop();
      q$('.spk-mic').classList.remove('rec'); q$('.mic-t').textContent = '押して録音';
      st.busy = false;
      selfJudge(url);
    }
    function selfJudge(url) {
      const it = cur();
      if (it.mode === 'say') q$('.spk-en').innerHTML = wordsHtml(it);
      if (it.mode === 'talk') q$('.spk-en').innerHTML = `<span class="tpl">${esc(it.tpl).replace('___', '<i>＿＿＿</i>')}</span><div class="ex">例：${esc(it.ex)}</div>`;
      q$('.spk-heard').innerHTML = url ? `<button class="btn ghost" data-s="mine">▶ 自分の声</button> <button class="btn ghost" data-s="model">🔊 お手本</button><div style="margin-top:8px">お手本と聞き比べて、言えた？</div>` : '声に出して言えた？';
      if (url) { st.selfUrl = url; new Audio(url).play().catch(() => {}); }
      q$('.spk-mic').classList.add('hidden'); q$('.spk-skip').classList.add('hidden');
      q$('.spk-next').classList.remove('hidden');
      q$('[data-s="retry"]').classList.remove('hidden'); q$('[data-s="retry"]').textContent = 'もう1回';
      q$('[data-s="next"]').textContent = '言えた！ ✓';
      st.selfAsk = true;
    }
    // とばす：聞き取り・録音を止めて、言えなかった扱いで次へ（苦手に入るので次のスピーキングにもう一度出る）
    function skip() {
      if (spkRec) { try { spkRec.abort(); } catch (e) { /* noop */ } }
      if (selfRec) recordStop();
      if (window.speechSynthesis) speechSynthesis.cancel();
      st.busy = false; st.selfAsk = false; st.cleared = false;
      sfx.tap();
      next();
    }
    function next() {
      const it = cur();
      if (st.selfAsk) { st.selfAsk = false; if (!st.cleared) { st.cleared = true; st.ok++; st.pts += 1; } sfx.ok(); }
      const wk = S.weak.speak;
      if (st.cleared) { if (wk[it.key]) { wk[it.key]--; if (wk[it.key] <= 0) delete wk[it.key]; } }
      else { wk[it.key] = (wk[it.key] || 0) + 1; st.miss.push(it); }
      save();
      st.i++;
      if (st.i < items.length) show(); else finish(false);
    }
    function finish(quit) {
      if (st.ended) return;
      st.ended = true;
      if (window.speechSynthesis) speechSynthesis.cancel();
      if (spkRec) try { spkRec.abort(); } catch (e) { /* noop */ }
      recordStop();
      const n = quit ? st.i : items.length;
      if (quit && n === 0) { el.remove(); return; }
      const d = day();
      const perfect = !quit && st.auto && st.ok === n && n >= SPEAK_LEN;
      let ticket = false;
      if (perfect) { st.pts += 2; if (d.perfect < 2) { d.perfect++; S.tickets++; ticket = true; } }
      S.best.speak = Math.max(S.best.speak || 0, st.ok);
      markPlayed('speak', st.ok);
      const info = { kind: 'speak', n, ok: st.ok, miss: st.miss.map((x) => x.key), sec: Math.round((Date.now() - st.t0) / 1000), quit: quit || undefined, mode: st.auto ? 'auto' : 'self' };
      const r = st.pts > 0 ? addPoints(st.pts, 'quiz', 'スピーキング', '英語', info) : null;
      if (!r) { save(); logEvent('quiz', 'スピーキング', '英語', 0, info); }
      const tot = st.pts + (r && r.tipoff ? 1 : 0);
      if (perfect) { sfx.fanfare(); confetti(220); } else if (st.ok >= n * 0.6) { sfx.coin(); confetti(80); } else sfx.tap();
      el.querySelector('.quiz').innerHTML = `<div class="qbody result">
        <div style="font-family:var(--display);font-weight:800;font-size:18px">🎤 スピーキング</div>
        <div class="big">${st.ok}<span style="font-size:28px">/${n}</span></div>
        <div class="lvup-title" style="font-size:${perfect ? 40 : 30}px">${perfect ? 'PERFECT!!' : st.ok >= n * 0.6 ? 'GREAT!' : 'NICE TRY!'}</div>
        <div class="shot-pts" style="opacity:1">+${tot} PTS</div>
        ${ticket ? '<div class="newtag">全問クリア ボーナス 🎟️ +1</div>' : ''}
        ${st.miss.length ? `<ul>${st.miss.map((x) => `<li>${esc(x.mode === 'talk' ? x.ex : x.en)}</li>`).join('')}</ul><div class="note">↑ 次のスピーキングにもう一度出るよ。声に出して3回言ってみよう</div>` : ''}
        ${coachQuizLine(perfect, st.ok, n)}
        ${paperNudge()}
        <div class="row" style="width:100%;margin-top:14px"><button class="btn ghost" style="flex:1" data-s="again">もう1回</button><button class="btn" style="flex:1" data-s="close">とじる</button></div>
      </div>`;
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-s="again"],[data-s="close"],[data-tab]'); if (!a) return;
        el.remove();
        if (r) await afterEffects(r); else render();
        if (a.dataset.s === 'again') startSpeak();
      });
    }
    el.addEventListener('click', (e) => {
      if (st.ended) return;
      const w = e.target.closest('.w'); if (w && w.dataset.w) { sayEn(w.dataset.w, true); return; }
      const b = e.target.closest('[data-s]'); if (!b) return;
      const s = b.dataset.s; const it = cur();
      if (s === 'quit') { if (confirm('やめる？（ここまでのクリアは得点になるよ）')) finish(true); }
      else if (s === 'play' || s === 'model') sayEn(it.mode === 'talk' && s === 'play' ? it.q : it.mode === 'talk' ? it.ex : it.en);
      else if (s === 'slow') sayEn(it.mode === 'talk' ? it.q : it.en, true);
      else if (s === 'mine') { if (st.selfUrl) new Audio(st.selfUrl).play().catch(() => {}); }
      else if (s === 'mic') onMic();
      else if (s === 'retry') { st.selfAsk = false; q$('.spk-next').classList.add('hidden'); q$('.spk-mic').classList.remove('hidden'); q$('.spk-skip').classList.remove('hidden'); if (!st.auto) q$('.spk-heard').textContent = ''; onMic(); }
      else if (s === 'next') next();
      else if (s === 'skip') skip();
    });
    sfx.buzzer();
    show();
  }

  // ---------- おうちからのエール ----------
  async function checkCheers() {
    const j = await api({ action: 'cheers' });
    if (!j || !j.ok || !Array.isArray(j.cheers)) return;
    const fresh = j.cheers.filter((c) => !S.cheersSeen.includes(c.id));
    if (!fresh.length) return;
    for (const c of fresh) {
      S.cheersSeen.push(c.id);
      const tk = Math.max(0, Math.min(3, Number(c.tickets) || 0));
      S.tickets += tk;
      S.lastCheer = { text: c.text, date: todayStr() };
      S.cheerLog.push({ date: todayStr(), text: c.text });
      S.cheerLog = S.cheerLog.slice(-30);
      save();
      logEvent('cheer_read', c.text, '', 0, { id: c.id, tickets: tk });
      if (!typing()) render();
      sfx.fanfare(); confetti(120);
      await overlay(`<div style="font-size:64px">📣</div><div class="lvup-name" style="margin:10px 0">おうちからエール！</div>
        <div class="cheer" style="max-width:340px;font-size:16px">${esc(c.text)}</div>
        ${tk ? `<div class="newtag">ガチャチケット +${tk} 🎟️</div>` : ''}`, { lockMs: 1200 });
    }
    S.cheersSeen = S.cheersSeen.slice(-200); save(); if (!typing()) render();
  }

  // ---------- 声を送る ----------
  const weekKey = (ds) => addDays(ds, -((new Date(ds + 'T00:00:00Z').getUTCDay() + 6) % 7));
  let rec = null;
  function stopDictation() { if (rec) { try { rec.stop(); } catch (e) { /* noop */ } rec = null; } const b = $('#vmic'); if (b) { b.textContent = '🎤 話して入力'; b.classList.remove('rec'); } }
  function startDictation() {
    if (rec) { stopDictation(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const ta = $('#vtext');
    if (!SR) { toast('キーボードのマイク🎤ボタンで話してね', 3000); ta.focus(); return; }
    const r = new SR();
    r.lang = 'ja-JP'; r.interimResults = true; r.continuous = true;
    const base = ta.value ? ta.value + ' ' : '';
    r.onresult = (e) => { let txt = ''; for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript; ta.value = (base + txt).slice(0, 400); };
    r.onerror = () => { stopDictation(); toast('うまく聞き取れなかった… キーボードの🎤でもOK', 3000); };
    r.onend = () => stopDictation();
    try { r.start(); } catch (e) { toast('キーボードのマイク🎤ボタンで話してね', 3000); return; }
    rec = r;
    const b = $('#vmic'); b.textContent = '⏹ 止める'; b.classList.add('rec');
    sfx.tap();
  }
  async function sendVoice() {
    stopDictation();
    const text = ($('#vtext').value || '').trim();
    if (!text) { toast('話すか書いてから送ってね'); return; }
    const t = todayStr();
    const v = { id: rid(8), date: t, cat: voiceCat, q: voiceQ, text: text.slice(0, 400) };
    S.voices.push(v); S.voices = S.voices.slice(-50);
    const catLabel = (VOICE_CATS.find((c) => c.id === voiceCat) || {}).label || '';
    const detail = { vid: v.id, cat: catLabel, q: voiceQ };
    let r = null;
    let ticket = false;
    if (!S.voiceDays[t]) { S.voiceDays[t] = true; r = addPoints(2, 'voice', v.text, '', detail); }
    else { save(); logEvent('voice', v.text, '', 0, detail); }
    if (S.voiceWeek !== weekKey(t)) { S.voiceWeek = weekKey(t); S.tickets++; ticket = true; save(); }
    voiceQ = '';
    flush();
    render();
    sfx.coin(); confetti(90);
    await overlay(`<div style="font-size:72px">📨</div><div class="lvup-name" style="margin:10px 0">ナイスアシスト！</div>
      <div class="shot-sub" style="opacity:1">おうちの人に届けるね。${r ? '<br>+2P' : ''}${ticket ? '<br>今週はじめての声 🎟️ +1' : ''}</div>`, { lockMs: 900, autoClose: 2600 });
    if (r) await afterEffects(r);
  }

  // ---------- イベント ----------
  async function tryRestore() {
    const j = await api({ action: 'state' }, true);
    if (!j) { toast('通信できなかった…'); return; }
    if (!j.ok) { toast(j.error === 'device' ? 'まだリセットされていないみたい' : '失敗しちゃった'); return; }
    if (j.state && j.state.v && j.state.xp > S.xp && confirm('スプレッドシートのデータの方が進んでいるよ。そっちを使う？')) {
      const dev = S.device; S = migrate(j.state); S.device = dev; S.timer = null; delete S.summary;
    }
    S.syncError = null; S.everSynced = true; save(); flush(); checkCheers(); toast('つながったよ！'); render();
  }
  // ---------- 試合モード（10分つづく仕組み・2026-11-25） ----------
  // ねらい：ゲームを1回（1〜3分）やって閉じる日が多く、問題を解いている時間は1日5分前後だった。
  // 「クォーター（＝ゲーム1回）」を自動でつなげて、10分で1試合にする。今日の教科のゲームから順に出す。
  // 時間の数え方は「今日の5分」と同じ（studySec）。おこづかい・チケット・ポイントのルールは変えない。
  // 試合で増えるのは観客の数と会場の大きさ（見た目だけのごほうび）。
  const VENUES = [[0, '🏞️', '公園のコート'], [80, '🏫', '学校の体育館'], [250, '🏟️', '市民体育館'], [600, '🎪', 'アリーナ'], [1200, '🌃', 'ドーム'], [2500, '🌍', 'ワールドカップ']];
  const venueIdx = (f) => { let i = 0; VENUES.forEach((v, j) => { if (f >= v[0]) i = j; }); return i; };
  const liveSec = () => studySec(S.days[todayStr()]);
  const nextTier = (s) => TIME_TIERS.find((x) => s < x[0] * 60);
  const EK_DAILY_FROM = '2026-11-28'; // 11月のテスト（理科・社会・数学）が終わったら、試合の第1Qを英検の5分メニューにする
  const qName = (n) => (n <= 4 ? `第${n}Q` : `延長${n - 4}`);
  function liveHero() {
    const s = liveSec(); const v = VENUES[venueIdx(S.fans || 0)]; const nx = nextTier(s);
    const sub = !nx ? '今日は最高の試合！ まだいける？' : nx[0] === TIME_TIERS[0][0] && s < 60 ? '今日の教科のゲームが次々始まる。10分で1試合！' : `あと ${mmss(nx[0] * 60 - s)} で ${nx[1]} ${nx[2]}`;
    return `<button class="livebtn" data-live="start"><span class="lv-t">🏀 ${s >= TIME_TIERS[0][0] * 60 ? '延長戦に入る' : '試合開始（TIP OFF）'}</span><span class="lv-s">${sub}</span><span class="lv-v">${v[1]} ${v[2]} ・ 📣 観客 ${S.fans || 0}人</span><span class="lv-a">▶</span></button>`;
  }
  // クォーターの並び：今日の教科のゲーム → ほかの教科。声を使うゲーム・自己採点のかき取り・上級は入れない
  function liveSetlist(first) {
    const skip = (k) => k === 'speak' || k === 'kwrite' || k === 'swrite' || k === 'challenge' || k === 'weak' || k.startsWith('ek:') || k.startsWith('m:') || k.startsWith('sum:') || k.startsWith('tab:');
    const mk = (k) => { const s = stepInfo(k); return s && s.k === k ? [k, s.icon, s.name] : null; };
    const pl = planFor(todayStr());
    const seen = new Set();
    const uniq = (ks) => ks.filter((k) => !skip(k) && !seen.has(k) && seen.add(k)).map(mk).filter(Boolean);
    const mine = uniq([...pl.steps, ...subjectGames(pl.sub)]);
    const rest = uniq([...rushModes().map((x) => 'rush:' + x[0]), ...qaSubjects().map((x) => 'qa:' + x), 'kanji', 'verb', 'listen', 'spell']);
    const out = first ? mine.concat(shuffle(rest)) : shuffle(mine.concat(rest));
    // 英検まで日があり、今日のメニューが残っていれば、第1Qは英検の5分メニュー
    if (first && todayStr() >= EK_DAILY_FROM && ekLeft() > 0 && ekMenuLeft().length) out.unshift(['ek:menu', '🏆', '英検カップ 今日のメニュー']);
    return out;
  }
  function livePeek() {
    if (!LIVE.q.length) LIVE.q = liveSetlist(false);
    if (!LIVE.q.length) LIVE.q = [['kanji', '漢', '漢字よみ速攻']]; // 問題が1つも読めていない時の保険
    // 2Q 終わったら1回だけボス戦（苦手が1セット分たまっている時）
    if (LIVE.songs >= 2 && !LIVE.boss && weakTotal() >= WEAK_SET) { LIVE.boss = 1; LIVE.q.unshift(['weak', '👾', 'ボス戦（苦手つぶし）']); }
    // 2026-12-19：英検のメニューのあとの試合が教科のゲームばかりだった → 英検以外を3Qやったら、英検の弱い形式を1Q（1試合に2回まで・長文は入れない）
    if (LIVE.sinceEk >= 3 && LIVE.ekn < 2 && ekLeft() > 0 && S.ek.scout && !ekMenuLeft().length) {
      const p = ekWeakest(['r1', 'r2', 'r3', 'l1', 'l2', 'l3'].filter((k) => !playedToday('ek:' + k)));
      if (p) { LIVE.ekn++; LIVE.sinceEk = 0; LIVE.q.unshift(['ek:' + p, '🏆', '英検 ' + EK_PARTS[p].name]); }
    }
    if (LIVE.cur && LIVE.q[0][0] === LIVE.cur[0] && LIVE.q.length > 1) LIVE.q.push(LIVE.q.shift());
    return LIVE.q[0];
  }
  // iPhone は タップの 中で 1回 声を 出しておかないと、あとから 自動で 始まる ゲームの 読み上げが 鳴らないことがある
  function liveUnlock() { try { if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch (e) { /* noop */ } }
  async function liveStart() {
    if (LIVE || document.querySelector('.ov')) return;
    liveUnlock();
    // 紙のタイマーが動いている間はゲームの時間が入らない。止め忘れのまま試合をして0分にならないように、先に止める
    if (S.timer) {
      if (!confirm('紙の勉強タイマーが動いているよ。止めてから試合にする？')) return;
      await stopTimer();
      if (S.timer || LIVE || document.querySelector('.ov')) return;
    }
    sfx.buzzer();
    LIVE = { n: 0, songs: 0, fans: 0, gain: 0, q: liveSetlist(true), cur: null, pending: null, boss: 0, sinceEk: 0, ekn: 0, venueUp: null, t0: Date.now(), sec0: liveSec() };
    liveHud(); liveNext();
  }
  function liveNext() {
    if (!LIVE) return;
    const song = livePeek(); LIVE.q.shift();
    LIVE.cur = song; LIVE.n++;
    toast(`🏀 ${qName(LIVE.n)}：${song[2]}`, 1800);
    playKind(song[0]);
  }
  // 1クォーター終わるたび（ゲームの記録が入った時）に呼ばれる
  function liveSong(detail) {
    if (detail.quit && !detail.ok) return; // すぐ やめた回は 数えない
    const gain = 3 + (detail.ok || 0) * 2 + ((detail.maxCombo || 0) >= 5 ? 5 : 0);
    const v0 = venueIdx(S.fans || 0);
    S.fans = (S.fans || 0) + gain; LIVE.fans += gain; LIVE.songs++; LIVE.gain = gain;
    LIVE.sinceEk = String(detail.kind || '').startsWith('ek:') ? 0 : LIVE.sinceEk + 1;
    const d = day(); d.lv = (d.lv || 0) + 1;
    if (venueIdx(S.fans) > v0) LIVE.venueUp = VENUES[venueIdx(S.fans)];
    save();
  }
  // ゲームの結果の画面に「次のクォーター」を足す（どのゲームの結果にも同じ形で入る）
  function liveInject(r) {
    const s = liveSec(); const nx = nextTier(s);
    // 英検メニューの途中（次のパートがある）なら、そのまま次のパートへ進むボタンにする
    const go = r.querySelector('[data-e="go"]');
    const song = go ? ['', '🏆', go.textContent.replace('▶', '').trim()] : livePeek();
    const box = document.createElement('div'); box.className = 'live-res';
    box.innerHTML = `<div class="lr-f">📣 観客 <b>+${LIVE.gain || 0}</b>${LIVE.venueUp ? `<span class="lr-v">${LIVE.venueUp[1]} 会場が「${LIVE.venueUp[2]}」になった！</span>` : ''}</div>
      <div class="lr-t">⏱ ${mmss(s)}${nx ? ` ・ あと ${mmss(nx[0] * 60 - s)} で ${nx[1]} ${nx[2]}` : ' ・ 👑 最高の試合！'}</div>
      <button class="bigbtn live" data-live="next">▶ ${go ? '次へ' : qName(LIVE.n + 1) + ' へ'}<small>${song[1]} ${esc(song[2])}</small></button>
      <button class="live-end" data-live="end">今日の試合を終わる</button>`;
    r.insertBefore(box, r.firstChild);
    r.scrollTop = 0; const sc = r.closest('.quiz'); if (sc) sc.scrollTop = 0;
    LIVE.gain = 0; LIVE.venueUp = null;
  }
  new MutationObserver(() => {
    if (!LIVE) return;
    const r = document.querySelector('.ov .qbody.result');
    if (r && !r.querySelector('.live-res')) liveInject(r);
  }).observe(document.body, { childList: true, subtree: true });
  // 上に出す小さい帯（試合中ずっと）
  function liveHud() {
    let h = document.getElementById('livehud');
    if (!LIVE) { if (h) h.remove(); document.body.classList.remove('live-on'); return; }
    if (!h) { h = document.createElement('div'); h.id = 'livehud'; document.body.appendChild(h); document.body.classList.add('live-on'); }
    const s = liveSec(); const nx = nextTier(s);
    const html = `<b>🏀 ${qName(Math.max(1, LIVE.n))}</b><span>⏱ ${mmss(s)}${nx ? ` / ${nx[0]}:00` : ' 👑'}</span><i><u style="width:${nx ? Math.min(100, (s / (nx[0] * 60)) * 100).toFixed(1) : 100}%"></u></i><span>📣 ${LIVE.fans}</span>`;
    if (h.dataset.h !== html) { h.dataset.h = html; h.innerHTML = html; }
  }
  // クォーターを途中でやめた時などに出す「タイムアウト」
  function liveHub() {
    const song = livePeek(); const s = liveSec();
    const el = document.createElement('div'); el.className = 'ov solid live-hub';
    el.innerHTML = `<div class="tut"><div class="tut-e">⏸️</div><div class="tut-t">タイムアウト</div>
      <p class="note" style="text-align:center;margin:0 0 6px;font-size:15px">⏱ ${mmss(s)} ・ 📣 観客 +${LIVE.fans}</p>
      <button class="bigbtn live" data-live="next">▶ ${qName(LIVE.n + 1)} へ<small>${song[1]} ${esc(song[2])}</small></button>
      <button class="live-end" data-live="end">今日の試合を終わる</button></div>`;
    document.body.appendChild(el);
  }
  async function liveFinish() {
    const L = LIVE; LIVE = null; liveHud();
    const s = liveSec(); const v = venueIdx(S.fans || 0); const nv = VENUES[v + 1]; const nx = nextTier(s); const tr = tierOf(s);
    if (L.songs) logEvent('live', '試合', '', 0, { songs: L.songs, fans: L.fans, sec: Math.round((Date.now() - L.t0) / 1000), study: s - L.sec0, today: s });
    save();
    if (!L.songs) { render(); return; }
    sfx.fanfare(); confetti(160);
    let again = false;
    await overlay(`<div class="tut"><div class="tut-e">${tr ? tr[1] : '🏀'}</div><div class="tut-t">${tr ? tr[2] + '！' : 'ナイスゲーム！'}</div>
      <div class="tut-b" style="text-align:center">🏀 <b>${L.songs}クォーター</b> ・ ⏱ 今日 <b>${mmss(s)}</b><br>📣 観客 <b>+${L.fans}</b>（合計 ${S.fans}人）<br>${VENUES[v][1]} ${VENUES[v][2]}${nv ? `<br><small>次の「${nv[2]}」まで あと ${nv[0] - S.fans}人</small>` : ''}</div>
      ${nx ? `<button class="bigbtn live" data-lf="again">▶ もう少しやる<small>あと ${mmss(nx[0] * 60 - s)} で ${nx[1]} ${nx[2]}</small></button>` : ''}
      <button class="btn ghost" style="width:100%;margin-top:12px" data-lf="x">終わる</button></div>`, {
      closeOnTap: false, cls: 'solid',
      onMount: (el, close) => el.addEventListener('click', (e) => { const b = e.target.closest('[data-lf]'); if (!b) return; again = b.dataset.lf === 'again'; sfx.tap(); close(); }),
    });
    render(); scrollTo(0, 0);
    if (again) liveStart();
  }
  // 画面に何も出ていない時だけ次へ進む（WIN・ランクアップなどのお祝いが終わるのを待つ）
  let liveIdle = 0;
  setInterval(() => {
    if (!LIVE) return;
    liveHud();
    if (document.querySelector('.ov')) { liveIdle = 0; return; }
    if (++liveIdle < 2) return;
    liveIdle = 0;
    if (LIVE.pending === 'end') liveFinish();
    else if (LIVE.pending === 'next') { LIVE.pending = null; liveNext(); }
    else liveHub();
  }, 300);
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-live]'); if (!b) return;
    e.stopPropagation();
    const k = b.dataset.live;
    if (k === 'start') { liveStart(); return; }
    if (!LIVE) return;
    sfx.tap();
    const ov = b.closest('.ov');
    const go = k === 'next' && ov && ov.querySelector('[data-e="go"]');
    if (k === 'next') liveUnlock();
    if (go) { go.click(); return; }
    LIVE.pending = k;
    const c = ov && ov.querySelector('[data-q="close"], [data-u="close"], [data-e="close"]');
    if (c) c.click(); else if (ov) ov.remove();
  }, true);

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { stopDictation(); tab = t.dataset.tab; sfx.tap(); render(); scrollTo(0, 0); return; }
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'mission') onMission(a.dataset.id);
    else if (act === 'check') onCheck(a.dataset.id);
    else if (act === 'quiz') { sfx.tap(); startQuiz(a.dataset.kind); }
    else if (act === 'socsum') { sfx.tap(); openSocSum(); }
    else if (act === 'story') { sfx.tap(); openStory(a.dataset.id); }
    else if (act === 'dream') { sfx.tap(); editDream(); }
    else if (act === 'fun') { answerFun(Number(a.dataset.i)); }
    else if (act === 'speak') { sfx.tap(); startSpeak(); }
    else if (act === 'omakase') { sfx.tap(); playKind(a.dataset.kind); }
    else if (act === 'rush') { sfx.tap(); startRush(a.dataset.mode); }
    else if (act === 'ekgo') { sfx.tap(); ekStartMenu(); }
    else if (act === 'ekmore') { sfx.tap(); ekStartPart(a.dataset.kind); }
    else if (act === 'ekmock') { sfx.tap(); ekStartMock(a.dataset.id); }
    else if (act === 'ekcheck') { sfx.tap(); S.ek.checks[a.dataset.id] = !S.ek.checks[a.dataset.id]; save(); render(); }
    else if (act === 'ekpast') {
      // 2026-12-16：大問ごとに入れる。はじめて入れた回だけ、その結果を形式ごとの正答率に足す（弱い大問がメニューに先に出る）
      const num = (v, max) => { const n = parseInt(String(v == null ? '' : v).replace(/[^0-9]/g, ''), 10); return Number.isFinite(n) ? Math.min(max, n) : null; };
      const id = a.dataset.id; const parts = {};
      Object.keys(EIKEN.counts).forEach((k) => { const el = $('#ekp-' + k + '-' + id); const v = el ? num(el.value, EIKEN.counts[k]) : null; if (v != null) parts[k] = v; });
      const sum = (sec) => { const ks = ekParts(sec).filter((k) => parts[k] != null); return ks.length ? ks.reduce((t, k) => t + parts[k], 0) : null; };
      const r = sum('r'); const l = sum('l');
      if (r == null && l == null) { toast('点数を入れてね'); return; }
      const prev = (S.ek.past || {})[id] || {};
      if (!prev.fed) Object.keys(parts).forEach((k) => { const ok = parts[k]; for (let i = 0; i < EIKEN.counts[k]; i++) ekStat(k, i < ok); });
      S.ek.past[id] = { r, l, parts, date: todayStr(), fed: 1 }; save(); logEvent('eiken_past', `${EIKEN.name} 公式の過去問 ${id}`, '英語', 0, { r, l, parts }); sfx.coin();
      const w = ekPastWeak(parts); toast(w ? `記録したよ 📄 次は ${EK_PARTS[w].name} を重点に！` : '記録したよ 📄'); render();
    } else if (act === 'ekpass') {
      if (!confirm('合格おめでとう！ 記録していい？')) return;
      S.ek.pass = todayStr(); save(); logEvent('eiken_pass', `${EIKEN.name} 合格`, '英語', 0, {}); sfx.fanfare(); confetti(240); emojiRain(['🏅', '🍣', '🎉', '🏀'], 30); render();
    }
    else if (act === 'chal') {
      const c = todayChal(); sfx.tap();
      if ((S.days[todayStr()] || {}).chal) toast('今日の挑戦状はクリアずみ！ 明日もお楽しみに 🏅');
      else if (c.go) playKind(c.go === 'omakase' ? autoPick().kind : c.go);
      else toast(c.k === 'tm' ? '⏱ 下のタイマーをスタートしてね' : '✍️ 紙で勉強して、下のミッションを SHOOT！', 2600);
    }
    else if (act === 'pull') onPull();
    else if (act === 'trade') onTrade();
    else if (act === 'coach') { coachIdx++; sfx.tap(); const b = $('.coach-box'); if (b) b.outerHTML = coachBox(); }
    else if (act === 'tstart') startTimer();
    else if (act === 'tstop') stopTimer();
    else if (act === 'tsave') {
      S.test.name = ($('#tname').value || '').trim() || 'テスト'; S.test.date = $('#tdate').value || ''; save();
      logEvent('test_set', S.test.name, '', 0, { date: S.test.date }); toast('保存したよ'); render();
    } else if (act === 'treset') {
      if (!confirm('チェックを全部外して、次のテストにする？（ポイントはそのまま）')) return;
      S.test = { name: '次のテスト', date: '', checks: {} }; save(); render();
    } else if (act === 'gsave') {
      const num = (v) => { const n = parseInt(String(v).replace(/[^0-9]/g, ''), 10); return Number.isFinite(n) ? String(Math.min(100, n)) : ''; };
      ['国語', '数学', '英語', '理科', '社会'].forEach((s) => { S.goals[s] = { prev: num($('#gp-' + s).value), goal: num($('#gg-' + s).value) }; });
      save(); logEvent('goal_set', S.test.name, '', 0, { goals: S.goals }); sfx.coin(); toast('目標を保存したよ 🎯'); render();
    } else if (act === 'vcat') {
      voiceCat = a.dataset.id;
      document.querySelectorAll('[data-act="vcat"]').forEach((b) => b.classList.toggle('on', b === a));
    } else if (act === 'vanswer') {
      voiceQ = coachQuestion();
      const vq = $('#vq'); vq.classList.remove('hidden'); vq.firstChild.textContent = '📝 ' + voiceQ + ' ';
      $('#vtext').focus();
    } else if (act === 'vqclear') { voiceQ = ''; $('#vq').classList.add('hidden'); }
    else if (act === 'vmic') startDictation();
    else if (act === 'vsend') sendVoice();
    else if (act === 'restore') tryRestore();
    else if (act === 'howto') tutorial();
    else if (act === 'money') moneyRules();
    else if (act === 'nick') { S.nick = ($('#nick').value || '').trim().slice(0, 12); save(); toast('保存したよ'); render(); }
    else if (act === 'sound') { S.sound = !S.sound; save(); render(); sfx.tap(); }
    else if (act === 'mdel') {
      if (S.missions.length <= 1) { toast('ミッションは1つ以上残してね'); return; }
      if (!confirm('このミッションを削除する？')) return;
      S.missions = S.missions.filter((m) => m.id !== a.dataset.id); save(); render();
    } else if (act === 'madd') {
      const label = ($('#mlabel').value || '').trim(); if (!label) { toast('内容を入れてね'); return; }
      const icons = { 国語: '✍️', 数学: '📐', 英語: '🔤', 理科: '🧪', 社会: '🗾', 全教科: '📚' };
      const sub = $('#msub').value;
      S.missions.push({ id: 'c' + Date.now().toString(36), label: label.slice(0, 30), sub, pts: Number($('#mpts').value) || 2, icon: icons[sub] || '🏀' });
      save(); toast('追加したよ'); render();
    } else if (act === 'wipe') {
      if (!confirm('本当に全部リセットする？（元に戻せません）')) return;
      if (!confirm('ほんとうに？ ポイントもカードも消えるよ')) return;
      const keep = { nick: S.nick, device: S.device, seenUpdate: S.seenUpdate }; S = freshState(); Object.assign(S, keep); save(); logEvent('reset', 'リセット', '', 0, {}); render();
    }
  });
  // 画面に文字を入れている途中（公式の過去問の点・目標・ニックネームなど）は、もどった時に描き直さない（入力が消えるため）
  const typing = () => [...document.querySelectorAll('#app input, #app textarea, #app select')].some((x) => x === document.activeElement || (x.type === 'checkbox' || x.type === 'radio' ? x.checked !== x.defaultChecked : x.tagName !== 'SELECT' && x.value !== x.defaultValue));
  document.addEventListener('visibilitychange', () => {
    if (!S) return;
    if (document.visibilityState !== 'visible' && !ekMockAudio) ekStopAudio();
    if (document.visibilityState === 'visible') {
      sessionBegin(); if (tab !== 'voice' && !typing()) render(); flush(); checkCheers(); syncBank();
      // 開いたままで月がかわった時も、先月のふり返りを1回だけ出す
      const rc = recapDue(); if (rc && !document.querySelector('.ov')) monthRecap(rc);
    }
    // 勉強の秒数は10秒ごとの保存なので、離れる時にも保存する（まだ1回も保存していない時＝前のデータの復元を待っている間は保存しない）
    else { if (localStorage.getItem(LS_KEY)) save(); sessionEnd(); flush(); }
  });
  addEventListener('pagehide', () => { if (S) { sessionEnd(); flush(); } });
  addEventListener('online', flush);



  // ---------- おこづかい（その月の記録から計算） ----------
  function allowanceFor(ym) { return calcAllowance(S, ym, todayStr(), ALLOWANCE); }
  const yen = (n) => n.toLocaleString('ja-JP') + '円';
  function weekBigs(t) {
    const idx = (new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7; let n = 0;
    for (let k = 0; k <= idx; k++) { const x = S.days[addDays(t, -k)]; if (x && (x.m || []).filter((id) => ALLOWANCE.stdMissions.includes(id)).length >= ALLOWANCE.bigWinMissions) n++; }
    return n;
  }
  // おこづかいの今の額・見込み（計算は前と同じ。ホームには1行だけ出し、くわしくはタップした先に出す）
  function allowanceInfo() {
    const t = todayStr(); const a = allowanceFor(t.slice(0, 7)); const A = ALLOWANCE;
    const d = S.days[t] || { m: [] };
    const std = (d.m || []).filter((id) => A.stdMissions.includes(id)).length;
    const wb = weekBigs(t);
    const hint = std >= A.bigWinMissions ? `🔥 今日は BIG WIN！ +${A.bigWin}円` : `BIG WIN まで 基本ミッション あと<b>${A.bigWinMissions - std}本</b>（+${A.bigWin}円）`;
    // 前に見た時より増えていたら「+◯円 UP!」を数秒出す
    const ym = t.slice(0, 7); const seen = S.moneySeen;
    if (!seen || seen.ym !== ym) S.moneySeen = { ym, total: a.total, diff: 0, at: 0 };
    else if (a.total > seen.total) S.moneySeen = { ym, total: a.total, diff: a.total - seen.total, at: Date.now() };
    else if (a.total < seen.total) S.moneySeen = { ...seen, total: a.total };
    const up = S.moneySeen.diff > 0 && Date.now() - S.moneySeen.at < 20000 ? S.moneySeen.diff : 0;
    // このペースが月末まで続いた場合の見込み（使い始めてから3日たってから表示）
    // 日割りで伸ばすのは毎日の要素（BIG WIN・上級全問正解）だけ。週間MVP・ランクUPは今ある分だけ足す。今より下には出さない
    const from = S.startDate > ym + '-01' ? S.startDate : ym + '-01';
    const p = ym.split('-').map(Number); const monthEnd = new Date(Date.UTC(p[0], p[1], 0)).toISOString().slice(0, 10);
    const passed = diffDays(from, t) + (played(t) ? 1 : 0); const span = diffDays(from, monthEnd) + 1;
    const perDay = (a.bigs * A.bigWin + a.perfect * A.perfect) / Math.max(1, passed);
    const proj = passed >= 3 ? Math.max(a.total, Math.min(A.max, a.base + Math.min(A.bonusMax, Math.floor(perDay * span / 10) * 10 + a.mvp * A.mvp + a.ranks * A.rankUp))) : null;
    return { t, a, A, wb, hint, up, proj };
  }
  // 今日の WIN までの残り。紙の勉強は済んでいて点だけ足りない時は、タップですぐゲームを始められるボタンにする
  function winLine(d, left) {
    if (d.win) return '<div class="winmsg win">🏆 今日はWIN！ ナイスゲーム！</div>';
    if (left > 0 && paperDone(d)) {
      const p = autoPick(); const reach = p.kind === 'speak' ? 4 : p.kind.startsWith('rush:') ? 3 : 6;
      return `<button class="winmsg go" data-act="omakase" data-kind="${esc(p.kind)}">あと <b>${left}</b> 点で WIN！ ${left <= reach ? 'ゲーム1回で届くよ' : 'ゲームで点をかせごう'} 🎮<span class="wg-k">▶ ${kindIcon(p.kind)} ${esc(quizName(p.kind))}</span></button>`;
    }
    return `<div class="winmsg">${left > 0 ? `あと ${left} 点で WIN → ガチャチケット！` : '紙のミッション1本（または⏱タイマー10分）で WIN！'}</div>`;
  }
  // 週間MVPメーター（月〜日で BIG WIN の日に色がつく）。数え方はおこづかいと同じ（基本ミッションの本数）
  // onlyNear: ホームでは「あと1〜2日で届く」「今日達成した」時だけ出す（ふだんは💰の中で見られる）
  function mvpRow(onlyNear) {
    const A = ALLOWANCE; if (A.on === false || !A.mvp) return '';
    const t = todayStr(); const idx = (new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7; const mon = addDays(t, -idx);
    const big = (ds) => stdCount(S.days[ds]) >= A.bigWinMissions;
    const wb = weekBigs(t); const need = A.mvpDays - wb;
    const chances = 6 - idx + (big(t) ? 0 : 1); // 今週あと何日 BIG WIN をねらえるか（今日をふくむ）
    if (onlyNear && !((need > 0 && need <= 2 && need <= chances) || (need <= 0 && big(t)))) return '';
    const wdChances = idx <= 4 ? 4 - idx + (big(t) ? 0 : 1) : 0; // そのうち金曜まで（平日）の日数
    const dots = '月火水木金土日'.split('').map((w, k) => { const ds = addDays(mon, k); return `<i class="${big(ds) ? 'on' : ds === t ? 'now' : ds > t ? 'fut' : ''}">${w}</i>`; }).join('');
    const msg = need <= 0 ? `🏅 週間MVP 達成！ +${yen(A.mvp)}（日曜が終わったら おこづかいに入るよ）`
      : need <= chances ? (need === 1 ? `あと<b>1日</b>で 週間MVP +${yen(A.mvp)}！` : `あと${need}日 BIG WIN で 週間MVP +${yen(A.mvp)}`)
      : `今週の BIG WIN ${wb}日。来週は 月〜金の${A.mvpDays}日で 週間MVP +${yen(A.mvp)}`;
    // 数え方は月〜日のまま。平日だけで届く時は「土日は取りかえしのチャンス」と見せる
    const sub = need > 0 && need <= chances ? (need <= wdChances ? '月〜金で届く！ 土日は取りかえしのチャンス' : '土日も使って 取りかえそう！') : '';
    return `<button class="mvp ${need <= 0 ? 'done' : need === 1 && chances > 0 ? 'near' : ''}" data-act="money"><span class="mvp-l">🏅 週間MVP <b>${wb}/${A.mvpDays}</b><small>日</small></span><span class="mvp-d">${dots}</span><span class="mvp-m">${msg}${sub ? `<small class="mvp-s">${sub}</small>` : ''}</span></button>`;
  }
  function allowanceCard() {
    const { t, a, A, up, proj } = allowanceInfo();
    return `<button class="money mini" data-act="money">
      <span class="mo-l">💰 ${Number(t.slice(5, 7))}月</span><b class="mo-total">${yen(a.total)}</b>${up ? `<span class="mo-up">+${yen(up)} UP!</span>` : ''}
      <span class="mo-proj">${proj != null ? `見込み 約${yen(proj)}` : `MAX ${yen(A.max)}`}</span><span class="mo-a">›</span>
      <span class="mo-bar"><i style="width:${Math.min(100, (a.base / A.max) * 100)}%" class="b1"></i><i style="width:${Math.min(100, (a.bonus / A.max) * 100)}%" class="b2"></i></span>
      ${!A.missPenalty ? `<span class="mo-rest">🛌 勉強できない日があっても、おこづかいは減らないよ</span>` : `<span class="mo-rest ${a.over ? 'over' : a.restLeft <= 1 ? 'low' : ''}">${a.over ? `⚠️ お休み枠をこえた分 基本 −${yen(a.over * A.missPenalty)}` : `🛌 今月のお休み枠 のこり <b>${a.restLeft}日</b>${a.restLeft === 0 ? '（あと1日休むと −' + yen(A.missPenalty) + '）' : ''}`}</span>`}</button>`;
  }
  function moneyRules() {
    const { t, a, A, wb, hint, proj } = allowanceInfo();
    return overlay(`<div class="tut"><div class="tut-e">💰</div><div class="tut-t">${Number(t.slice(5, 7))}月のおこづかい ${yen(a.total)}</div><div class="tut-b">
      ${proj != null ? `📈 このペースなら月末 約 <b>${yen(proj)}</b><br>` : ''}
      基本 <b>${yen(a.base)}</b>${!A.missPenalty ? '' : `（${a.over ? `お休みしすぎ −${yen(a.over * A.missPenalty)}` : `お休み枠 あと${a.restLeft}日`}）`}<br>
      がんばりボーナス <b>+${yen(a.bonus)}</b>（BIG ${a.bigs}日・MVP ${a.mvp}週・上級全問 ${a.perfect}回・ランク ${a.ranks}）<br>
      ${hint}<br>今週の BIG WIN ${wb}/${A.mvpDays}日 ${wb >= A.mvpDays ? '→ 週間MVP達成！🏅' : `（${A.mvpDays}日で週間MVP +${yen(A.mvp)}）`}<br><br>
      <b>ルール</b><br>
      <b>基本 ${yen(A.base)}</b><br>${!A.missPenalty ? '勉強できない日があっても、基本は減らないよ。' : `1か月に <b>${A.restDays}日</b> までは、勉強しない日があっても大丈夫（大会・体調が悪い日用のお休み枠）。<br>それをこえて勉強しなかった日は、<b>1日 −${yen(A.missPenalty)}</b>。`}${A.minStudyMin ? `<br>「勉強した日」＝ゲームで問題を解いた時間＋紙の勉強タイマーが、合計 <b>${A.minStudyMin}分以上</b>の日（${Number(A.minStudyFrom.slice(5, 7))}月${Number(A.minStudyFrom.slice(8))}日から）。` : ''}<br><br>
      <b>がんばりボーナス 最大 +${yen(A.bonusMax)}</b><br>🔥 BIG WIN（基本ミッションを1日${A.bigWinMissions}本以上）：+${yen(A.bigWin)}<br>🏅 週間MVP（月〜日でBIG WIN ${A.mvpDays}日以上。月〜金だけでも届く！）：+${yen(A.mvp)}<br>👑 チャレンジ（上級ゲーム）全問正解：+${yen(A.perfect)}（1日${A.perfectPerDay}回まで）<br>⭐ スタメン以上にランクアップ：+${yen(A.rankUp)}<br><br>
      ※ ゲームの点数や、自分で追加したミッションはおこづかいには数えないよ。紙での勉強が勝負！<br><br>
      合計は <b>最大 ${yen(A.max)}</b>。毎日BIG WIN＋毎日チャレンジ全問正解の、完ぺきな月だけ届く金額！<br>月末にしめて、次の月のはじめにもらえるよ。</div></div>`, { lockMs: 400 });
  }
  // ---------- ランク表・あそびかた ----------
  function pacePerDay() {
    const t = todayStr();
    const days = Object.keys(S.days).filter((d) => S.days[d].pts > 0).sort();
    if (!days.length) return 10;
    const span = Math.min(14, diffDays(days[0], t) + 1);
    let sum = 0;
    for (let i = 0; i < span; i++) { const d = S.days[addDays(t, -i)]; if (d) sum += Math.max(0, d.pts); }
    const p = sum / span;
    return span < 3 ? Math.max(p, 10) : Math.max(p, 1);
  }
  function viewRanks() {
    const i = rankIdx(S.xp); const r = RANKS[i]; const nx = RANKS[i + 1];
    const pct = nx ? Math.min(100, ((S.xp - r[0]) / (nx[0] - r[0])) * 100) : 100;
    const pace = pacePerDay();
    const left = nx ? nx[0] - S.xp : 0;
    const t = todayStr();
    let testLine = '';
    if (S.test.date && diffDays(t, S.test.date) > 0) {
      const dl = diffDays(t, S.test.date);
      const proj = rankIdx(S.xp + Math.round(pace * dl));
      testLine = `<div class="fc-line">🏆 ${esc(S.test.name)}（${Number(S.test.date.slice(5, 7))}/${Number(S.test.date.slice(8))}）のころには<br><b class="fc-big">${RANKS[proj][2]} ${esc(RANKS[proj][1])}</b> になれそう！</div>`;
    }
    return `
      <div class="sec-title"><h2>ランク表</h2><button class="btn ghost" data-tab="home">← もどる</button></div>
      <div class="rank-now">
        <div class="rn-e">${r[2]}</div>
        <div class="rn-l">いまのランク ・ Lv.${i + 1}/${RANKS.length}</div>
        <div class="rn-n">${esc(r[1])}</div>
        <div class="xpbar" style="height:14px"><i style="width:${pct}%"></i></div>
        <div class="rn-x">${nx ? `次の <b>${nx[2]} ${esc(nx[1])}</b> まで あと <b>${left} XP</b>（ミッションなら約${Math.ceil(left / 2)}本）` : '最高ランク！ レジェンド！'}</div>
      </div>
      <div class="forecast">
        <div class="fc-line">📈 今のペース：1日 約<b>${Math.round(pace)}</b>ポイント</div>
        ${nx ? `<div class="fc-line">→ 「${esc(nx[1])}」まで あと約 <b>${Math.max(1, Math.ceil(left / pace))}日</b></div>` : ''}
        ${testLine}
      </div>
      <div class="sec-title"><h2>全${RANKS.length}ランク</h2><span>ポイントがたまると上がる</span></div>
      <div class="ladder">${RANKS.map((x, j) => {
        const st = j < i ? 'done' : j === i ? 'now' : 'lock';
        const rw = REWARDS[x[1]];
        return `<div class="rung ${st}"><span class="re">${x[2]}</span><div class="rt"><div class="rnm">${esc(x[1])}${j === i ? ' <span class="here">◀ いまここ</span>' : ''}</div>
          <div class="rxp">${x[0]} XP${st === 'done' ? ' ・ 達成 ✓' : st === 'lock' ? ` ・ あと ${x[0] - S.xp}` : ''}</div>${rw ? `<div class="rrw">🎁 ${esc(rw)}</div>` : ''}</div></div>`;
      }).join('')}</div>
      <div class="sec-title"><h2>バッジ</h2><span>${Object.keys(S.badges).length}/${BADGES.length} ・ 挑戦状クリア ${S.chal || 0}回</span></div>
      <div class="badges">${BADGES.map((b) => { const got = S.badges[b.id]; const v = Math.min(b.n, badgeValue(b));
        return `<div class="bd ${got ? 'got' : ''}"><span class="bd-e">${b.e}</span><span class="bd-n">${esc(b.name)}</span><span class="bd-d">${esc(b.d)}${got ? '' : b.n > 1 ? `（${v}/${b.n}）` : ''}</span></div>`; }).join('')}</div>
      <div class="sec-title"><h2>ポイントのもらい方</h2></div>
      <div class="howto">${HOWTO_POINTS.map((h) => `<div class="hrow"><span>${h[0]}</span><span class="hl">${esc(h[1])}</span><b>${esc(h[2])}</b></div>`).join('')}</div>
      <p class="note" style="margin-top:12px">最初の1か月は、どんどんランクが上がるよ。部活で疲れた日も「5分だけ」でOK。続けた人が一番強い！</p>`;
  }
  async function tutorial() {
    const slides = [
      { e: '🏀', t: '毎日5分、シュートを打とう', b: 'ミッションをタップするとシュートが決まる！<br>1日 <b>5分以上</b>（ゲームで問題を解いた時間＋紙の勉強タイマー）で <b>🔥連続記録</b> がのびるよ。<br>部活で疲れた日も「5分だけ」でOK。<br><br>「サボり虫（6点）」に勝つと <b>WIN</b> → ガチャチケット🎟️' },
      { e: '⭐', t: 'ポイントでランクアップ', b: `スタートは <b>🪑 ベンチ見習い</b>。<br>ポイントがたまると<br><span class="tl-ladder">🪑 → 6️⃣ → 🏀 スタメン → ⭐ エース → ©️ キャプテン → 🏅 → 🥉 → 🥈 → 🥇 → 🇯🇵 日本代表 → ✈️ → 🌎 → 👑 レジェンド</span><br>全${RANKS.length}ランク！ 最初の1か月はどんどん上がるよ。<br>上のランクのマークをタップすると<b>ランク表</b>が見られる。` },
      { e: '💰', t: 'おこづかいと連動！', b: `毎月のおこづかいは <b>基本${ALLOWANCE.base.toLocaleString()}円</b>。<br>${ALLOWANCE.missPenalty ? `勉強が5分に届かない日が月${ALLOWANCE.restDays}日をこえると 1日 −${ALLOWANCE.missPenalty}円。` : '勉強できない日があっても、基本は減らないよ。'}<br><br>がんばるとボーナス！<br>🔥 BIG WIN（基本ミッション${ALLOWANCE.bigWinMissions}本）+${ALLOWANCE.bigWin}円<br>🏅 週間MVP（BIG WIN 週${ALLOWANCE.mvpDays}日）+${ALLOWANCE.mvp}円<br>👑 チャレンジ全問正解 +${ALLOWANCE.perfect}円 ／ ⭐ スタメン以上にランクUP +${ALLOWANCE.rankUp}円<br><br>合計 <b>最大${ALLOWANCE.max.toLocaleString()}円</b>。完ぺきな月だけ届く本気の金額！` },
      { e: '💬', t: '声とガチャ', b: 'わからないこと・苦手なところ・「アプリこうしてほしい」は <b>💬声</b> へ。マイクで話すだけで送れるよ。<br>おうちの人から返事やエールが届く📣<br><br>チケットで <b>🎰ガチャ</b>。バスケ技カード34種類を集めよう！' },
    ];
    for (let k = 0; k < slides.length; k++) {
      const s = slides[k];
      await new Promise((res) => {
        overlay(`<div class="tut"><div class="tut-step">${k + 1} / ${slides.length}</div><div class="tut-e">${s.e}</div><div class="tut-t">${s.t}</div><div class="tut-b">${s.b}</div>
          <button class="btn big" data-tut="next">${k + 1 < slides.length ? '次へ ▶' : 'はじめる！ 🏀'}</button></div>`, {
          closeOnTap: false,
          onMount: (el, close) => { el.querySelector('[data-tut]').addEventListener('click', () => { sfx.tap(); close(); res(); }); },
        });
      });
    }
    sfx.buzzer();
  }

  // 月がかわって最初に開いた時に1回だけ、先月のふり返り（おこづかい・BIG WIN）と今月の作戦を見せる。数字の計算はおこづかいと同じ
  function recapDue() {
    const prev = addDays(todayStr().slice(0, 7) + '-01', -1).slice(0, 7);
    // おこづかいのルール（2026-10 から）より前の月は出さない
    if (prev < RECAP_FROM || S.recapSeen === prev || ALLOWANCE.on === false) return null;
    return Object.keys(S.days).some((k) => k.startsWith(prev) && S.days[k].pts > 0) ? prev : null;
  }
  function monthRecap(prev) {
    S.recapSeen = prev; save();
    const a = allowanceFor(prev); const A = ALLOWANCE;
    const pm = Number(prev.slice(5)); const nm = Number(todayStr().slice(5, 7));
    sfx.fanfare(); confetti(160);
    return overlay(`<div class="tut"><div class="tut-step">${nm}月 スタート！</div>${UPDATE_NOTE.img ? `<img class="wn-img" src="${esc(UPDATE_NOTE.img)}" alt="" onerror="this.remove()">` : ''}<div class="tut-t">${pm}月のふり返り</div>
      <div class="tut-b">💰 ${pm}月のおこづかい <b>${yen(a.total)}</b><br>（基本 ${yen(a.base)} ＋ がんばりボーナス <b>+${yen(a.bonus)}</b>）<br>
      🔥 BIG WIN <b>${a.bigs}日</b> ・ 勉強した日 ${a.studied}日${a.mvp ? ` ・ 🏅 週間MVP ${a.mvp}回` : ''}<br><br>
      <b>${nm}月の作戦</b><br>🔥 BIG WIN 1日で +${yen(A.bigWin)}。がんばった日の分だけ増えるよ<br>🏅 週間MVP（+${yen(A.mvp)}）は <b>月〜金の${A.mvpDays}日 BIG WIN</b> で届く！ 土日は取りかえしのチャンス</div></div>`, { lockMs: 900 });
  }
  // アップデートのお知らせ（UPDATE_NOTE.id が変わった時に1回だけ出す）
  function whatsNew() {
    sfx.fanfare(); confetti(120);
    return overlay(`<div class="tut"><div class="tut-step">NEW!</div>${UPDATE_NOTE.img ? `<img class="wn-img" src="${esc(UPDATE_NOTE.img)}" alt="" onerror="this.remove()">` : '<div class="tut-e">🆕</div>'}<div class="tut-t">${esc(UPDATE_NOTE.title)}</div>
      <div class="tut-b">${UPDATE_NOTE.items.map((x) => `<div class="wn-i">${x}</div>`).join('')}</div></div>`, { lockMs: 900 });
  }

  // ---------- 起動 ----------
  async function onboarding() {
    $('#app').innerHTML = '';
    await new Promise((res) => {
      overlay(`<div style="font-size:90px">🏀</div><div class="lvup-title" style="font-size:42px">HOOP STUDY</div>
        <p class="note" style="text-align:center;margin:10px 0 18px">毎日1本、勉強のシュートを打とう。<br>連続日数・ランクアップ・ガチャで強くなる！</p>
        <input class="inp" id="obnick" placeholder="選手名（ニックネーム）" maxlength="12" style="width:260px;text-align:center">
        <button class="btn big" id="obgo" style="width:260px;margin-top:12px">TIP OFF! 🏀</button>`, {
        closeOnTap: false,
        onMount: (el, close) => {
          el.querySelector('#obgo').addEventListener('click', () => {
            S.nick = (el.querySelector('#obnick').value || '').trim().slice(0, 12); save();
            sfx.buzzer(); close(); res();
          });
        },
      });
    });
  }
  function needsInstall() {
    const ua = navigator.userAgent || '';
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    return ios && !standalone;
  }
  function installGuide() {
    $('#tabbar').innerHTML = '';
    $('#app').innerHTML = `<div class="install">
      <div style="font-size:84px">🏀</div>
      <div class="lvup-title" style="font-size:38px">HOOP STUDY</div>
      <p class="ins-lead">まずは <b>ホーム画面に追加</b> してね！<br>ホーム画面のアイコンから開いたときだけ、記録がおうちに届くよ。</p>
      <ol class="ins-steps">
        <li>画面の下（または上）にある <b>共有ボタン</b> <span class="ins-ic">⬆︎</span> をタップ</li>
        <li>メニューを下にスクロールして <b>「ホーム画面に追加」</b> をタップ</li>
        <li>右上の <b>「追加」</b> をタップ</li>
        <li>ホーム画面にできた <b>🏀 HOOP STUDY</b> のアイコンから開く</li>
      </ol>
      <p class="note" style="text-align:center">※ このSafariの画面では使わないでね（記録が別々になっちゃうよ）</p></div>`;
  }
  // おうちの人の指示による、タイマー時間の1回だけの直し（data.js の TIME_FIXES）
  function applyTimeFixes() {
    if (typeof TIME_FIXES === 'undefined' || !S) return;
    S.fixes = S.fixes || {};
    TIME_FIXES.forEach((f) => {
      if (S.fixes[f.id]) return;
      const d = S.days && S.days[f.date];
      if (!d || !((d.tm || 0) >= f.minus)) return; // その日のタイマーが足りない端末では何もしない
      const ptsOf = (m) => Math.min(TIMER.maxPts, Math.floor(m / TIMER.perPts));
      const before = d.tm; const after = before - f.minus;
      const dp = Math.max(0, ptsOf(before) - ptsOf(after));
      d.tm = after; d.pts = Math.max(0, (d.pts || 0) - dp); S.xp = Math.max(0, S.xp - dp);
      S.fixes[f.id] = Date.now();
      save();
      logEvent('fix', `紙の勉強タイマーを直した（${f.date} ${before}分→${after}分）`, '全教科', 0, { date: f.date, minus: f.minus, before, after, ptsMinus: dp });
    });
  }
  async function boot() {
    if (needsInstall()) { installGuide(); return; }
    if (!S) {
      $('#app').innerHTML = '<p class="note" style="text-align:center;margin-top:40vh">準備中…</p>';
      const fresh = freshState();
      S = fresh; // api() が端末IDを使うので先に用意（保存はまだしない）
      const j = await api({ action: 'state' });
      if (j && j.ok && j.state && j.state.v) { S = migrate(j.state); S.device = fresh.device; S.timer = null; delete S.summary; save(); toast('前のデータを復元したよ'); }
      else { S = fresh; S.seenUpdate = UPDATE_NOTE.id; save(); await onboarding(); await tutorial(); }
    }
    applyTimeFixes();
    render();
    sessionBegin();
    // 先月のふり返り → アップデートのお知らせ の順に1つずつ出す
    (async () => {
      const rc = recapDue(); if (rc) await monthRecap(rc);
      if (S.seenUpdate !== UPDATE_NOTE.id) { S.seenUpdate = UPDATE_NOTE.id; save(); await whatsNew(); }
    })();
    flush();
    checkCheers();
    syncBank();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    setTimeout(ekPreload, 5000); // リスニングの絵は、開いた時に保存しておく（圏外でも出るように）
  }
  boot();
})();
