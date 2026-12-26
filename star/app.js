// STAR STUDY — 本体（HOOP STUDY をもとにした小学4年生向け。おこづかい連動なし・記録はこのスマホの中だけ）
// 「勉強した日」の数え方（cfg.minStudyFrom の日から）：ゲームで問題を解いていた時間（x.st 秒）＋紙の勉強タイマー（x.tm 分）が
// 合計 cfg.minStudyMin 分以上。それより前の日は今までどおり（1点でも入れば勉強した日）。parent.html と Apps Script にも同じものがある
function dayCounts(x, ds, cfg) {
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

  const CFG = window.STAR_CONFIG || {};
  const LS_KEY = 'star_v1';
  const Q_KEY = 'star_queue_v1';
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
      weak: { spell: {}, plural: {}, kanji: {}, qa: {}, past: {}, third: {}, hkanji: {}, speak: {}, listen: {}, calc: {}, kr: {} }, best: {}, lastPlay: {},
      kr: { w: {}, clear: {}, name: '', nameKana: '', letter: 0, intro: 0, matchBest: 0, rushBest: 0, lv: 0 },
      missions: DEFAULT_MISSIONS.map((m) => ({ ...m })),
      test: { name: 'テスト', date: '', checks: {} },
      goals: {}, voices: [], voiceDays: {}, voiceWeek: '', cheerLog: [], startDate: todayStr(),
      milestones: {}, cheersSeen: [], lastCheer: null, lastSync: 0, syncError: null,
      timer: null, moneySeen: null, complete: '', beat: {}, badges: {}, chal: 0, recapSeen: '', boss: 0,
      fans: 0, calcLv: 0, calcH: [], wear: {},
      device: rid(20), created: Date.now(), updated: Date.now(),
    };
  }
  function migrate(s) {
    const f = freshState();
    for (const k in f) if (s[k] === undefined) s[k] = f[k];
    for (const k of ['spell', 'plural', 'kanji', 'qa', 'past', 'third', 'hkanji', 'speak', 'listen', 'calc', 'kr']) if (!s.weak[k]) s.weak[k] = {};
    // 2026-10-26 会話の質問を言いかえた（What do you like? → What animal do you like?）。苦手の記録を引きつぐ
    for (const k of ['listen', 'speak']) {
      const w = s.weak[k]; const o = 'What do you like?'; const n = 'What animal do you like?';
      if (w[o]) { w[n] = (w[n] || 0) + w[o]; delete w[o]; }
    }
    if (!s.kr || typeof s.kr !== 'object') s.kr = f.kr;
    for (const k in f.kr) if (s.kr[k] === undefined) s.kr[k] = f.kr[k];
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
  // 日がわりのライバル（名前と絵文字だけ変わる。強さ＝RIVAL.score はいつも同じ）
  const dayNum = (ds = todayStr()) => Math.floor(Date.parse(ds + 'T00:00:00Z') / 86400000);
  const todayRival = () => RIVALS[dayNum() % RIVALS.length];
  function rankIdx(xp) { let i = 0; RANKS.forEach((r, j) => { if (xp >= r[0]) i = j; }); return i; }
  // 紙の勉強をした日か（ミッション1本・試合前チェック・タイマー10分以上のどれか）
  const paperDone = (d) => !!d && ((d.m || []).length > 0 || d.ck > 0 || (d.tm || 0) >= TIMER.winMin);

  // ---------- 記録の送信（Google スプレッドシート） ----------
  let LIVE = null; // ライブ中だけ 入る（下の「ライブ」の節）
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
    return { ...S, summary: { rank: r[1], streak: streak(), cardKinds: Object.keys(S.cards).length, cardTotal: CARDS.length + (s2Open() ? CARDS2.length : 0), krWords: krMastered(), krTotal: KR_WORDS.length, allowanceCfg: ALLOWANCE } };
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
  const SESS_KEY = 'star_sess_carry';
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
  const STUDY_SEL = '.ov .quiz, .ov.kr-reel-ov';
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
    toast(`✅ きょうの ${ALLOWANCE.minStudyMin}ふん クリア！ 🔥 ${streak()}日 れんぞく` + (b ? `\n🎟️ れんぞくボーナス チケット +${b}` : ''), 3200);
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
  // きょうの じかんの 節目（10ぷん・15ふん・30ぷん）。見た目の おいわい だけで、おこづかい・チケット・ポイントは かわらない
  const TIME_TIERS = [[10, '🎤', 'ライブ せいこう'], [15, '⭐', 'アンコール'], [30, '👑', 'ダブル アンコール']];
  const tierOf = (sec) => { let t = null; TIME_TIERS.forEach((x) => { if (sec >= x[0] * 60) t = x; }); return t; };
  function tierCheck(before, after) {
    const t = TIME_TIERS.filter((x) => before < x[0] * 60 && after >= x[0] * 60).pop(); if (!t) return;
    save(); sfx.fanfare(); confetti(200); emojiRain([t[1], '💖', '✨', '🎉'], 26);
    toast(`${t[1]} きょう ${t[0]}${t[0] === 15 ? 'ふん' : 'ぷん'}！ ${t[2]}！`, 3600);
    logEvent('tier', `きょうの ${t[0]}分`, '', 0, { min: t[0] });
    if (!document.querySelector('.ov')) render();
  }
  setInterval(studyTick, 1000);
  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  // ホームの「きょうの じかん」：5ふん（れんぞくに カウント）→ 10ぷん → 15ふん → 30ぷん。直近7日の しるしも 出す
  function minLine() {
    const t = todayStr(); const s = studySec(S.days[t]); const M = ALLOWANCE.minStudyMin || 5;
    const goals = [[M, '🔥', 'れんぞくに カウント'], ...TIME_TIERS];
    const nx = goals.find((g) => s < g[0] * 60);
    const top = goals[goals.length - 1][0] * 60;
    const C = 2 * Math.PI * 34;
    const week = Array.from({ length: 7 }, (_, i) => {
      const ds = addDays(t, i - 6); const sec = studySec(S.days[ds]); const tr = tierOf(sec);
      const cls = tr ? 'g' : sec >= M * 60 ? 'o' : sec > 0 ? 'l' : '';
      return `<span class="wk ${cls} ${ds === t ? 'td' : ''}"><i>${tr ? tr[1] : sec >= M * 60 ? '🔥' : sec > 0 ? '·' : ''}</i><small>${'日月火水木金土'[new Date(ds + 'T00:00:00Z').getUTCDay()]}</small></span>`;
    }).join('');
    return `<div class="ringcard"><div class="rg-ring"><svg width="84" height="84"><circle cx="42" cy="42" r="34" stroke="#3d2a5c" stroke-width="9" fill="none"/><circle cx="42" cy="42" r="34" stroke="url(#rgg)" stroke-width="9" fill="none" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - Math.min(1, s / top))).toFixed(1)}" transform="rotate(-90 42 42)"/><defs><linearGradient id="rgg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6fb5"/><stop offset="1" stop-color="#ffd400"/></linearGradient></defs></svg><b>${mmss(s)}</b></div>
      <div class="rg-t"><div class="rg-h">⏱ きょうの じかん</div>
        <div class="rg-g">${goals.map((g) => `<span class="${s >= g[0] * 60 ? 'on' : nx === g ? 'nx' : ''}">${g[1]}<small>${g[0]}</small></span>`).join('')}</div>
        <div class="rg-n">${nx ? `あと <b>${mmss(nx[0] * 60 - s)}</b> で ${nx[1]} ${nx[2]}` : '👑 きょうは さいこうの ステージ！'}</div></div>
      <div class="rg-w">${week}</div>
      ${S.timer ? '<span class="ml-run">⏱ タイマー けいそくちゅう（「おわった！」で たされるよ）</span>' : ''}</div>`;
  }

  // ---------- 紙の勉強タイマー（紙で勉強した時間を記録する） ----------
  const timerMin = () => (S.timer ? Math.floor((Date.now() - S.timer.start) / 60000) : 0);
  const timerLabel = () => (timerMin() > TIMER.maxMin ? `${TIMER.maxMin}+` : String(timerMin()));
  function timerCard() {
    const tm = (S.days[todayStr()] || {}).tm || 0;
    if (S.timer) {
      const over = timerMin() > TIMER.maxMin || (S.timer.date && S.timer.date !== todayStr());
      const tmM = S.timer.mid && S.missions.find((x) => x.id === S.timer.mid);
      return `<div class="timer on"><div class="tm-l">⏱ ${tmM ? esc((MISSION_LOOK[tmM.id] || [tmM.label])[0]) + ' を やっているよ' : '勉強タイマー'} <span class="tm-live">計測中</span></div>
        <div class="tm-n"><b id="tmr">${timerLabel()}</b>分</div>
        ${over ? '<div class="tm-s">止め忘れてない？ 押すと、やった分だけ入力できるよ</div>' : ''}
        <button class="btn big" data-act="tstop">⏹ おわった！</button></div>`;
    }
    return `<div class="timer mini"><div class="grow"><div class="tm-l">⏱ 勉強タイマー${tm ? `<span class="tm-today">今日 ${tm}分</span>` : ''}</div>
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
    if (min < 1) { save(); toast(mid ? '1ぷん より みじかかったので、じかんは 入らなかったよ' : '記録しなかったよ'); render(); if (mid && !day().m.includes(mid)) await onMission(mid, true); return; }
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
    // ミッションから はじめた タイマーは、止めたら その ミッションも「できた！」に する
    if (mid && !day().m.includes(mid)) await onMission(mid, true);
  }
  setInterval(() => { const el = $('#tmr'); if (el && S && S.timer) el.textContent = timerLabel(); }, 15000);

  // ---------- 問題（スプレッドシート「問題」タブが正本。圏外では最後に読んだ問題を使う） ----------
  const BANK_KEY = 'star_bank_v1';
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
      if (!r.q || !r.a) return;
      if (r.type === '英単語') b.spell.push({ q: r.q, a: r.a, f });
      else if (r.type === '複数形') b.plural.push({ q: r.q, a: r.a, h: r.hint || '', f });
      else if (r.type === '漢字') b.kanji.push({ q: r.q, a: r.a, f });
      else if (r.type === '一問一答') b.qa.push({ s: r.sub || 'その他', q: r.q, a: r.a, f });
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
    // 連続正解で 音が どんどん 上がる（ドレミ…の順）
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

  // ---------- ドパミン演出（2026-11-01「もっとドパガキ風に」。見せ方だけで、ポイント・チケット・おこづかいは変えない） ----------
  // 全画面の 点滅は 使わない（FEVER も ゆっくり 色が 変わるだけ）。端末で「視差効果を減らす」を 選んでいる時は 飛び散る 演出を 出さない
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
  // 押した ところから 絵文字が はじける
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
  // 正解の 手ごたえ（連続するほど 派手に。ms はその問題に かかった時間）
  const COMBO_WORDS = { 2: 'ナイス！', 3: 'すごい！', 5: 'FEVER!!', 7: '최고!', 10: '대박!!', 15: 'レジェンド!!' };
  function juiceHit(btn, combo, ms) {
    const r = btn ? btn.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
    const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    burst(x, y, combo >= FEVER_AT ? ['🌈', '💖', '⭐', '✨'] : combo >= 3 ? ['🔥', '✨', '⭐'] : ['✨', '💖', '⭐'], 8 + Math.min(combo, 6) * 2);
    floatText(x, y - 14, '+1', 'plus');
    if (COMBO_WORDS[combo]) floatText(innerWidth / 2, innerHeight * 0.1, COMBO_WORDS[combo], 'word');
    else if (ms < 2500) floatText(innerWidth / 2, innerHeight * 0.1, '⚡ はやい！', 'fast');
    buzz(combo >= FEVER_AT ? [15, 30, 15] : 15);
  }
  // 数字が ぐんぐん 増える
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
  // 結果の 星（3つ まで じゅんばんに 落ちてくる）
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
    setTimeout(() => { confetti(90); emojiRain(['🌟', '💖', '✨', '⭐'], 18); buzz(30); document.body.classList.add('shake-screen'); setTimeout(() => document.body.classList.remove('shake-screen'), 400); }, 620);
    return overlay(`<div class="starpop">🌟</div>
      <div class="shot-word">${esc(pick(SHOT_WORDS))}</div>
      <div class="shot-pts">+${pts} PTS</div>
      ${sub ? `<div class="shot-sub">${esc(sub)}</div>` : ''}`, { autoClose: 2200, lockMs: 900 });
  }
  function winOv() {
    sfx.buzzer(); setTimeout(() => { sfx.fanfare(); confetti(160); emojiRain(['🏆', '🎟️', '🎉', '⭐'], 24); }, 500);
    return overlay(`<div class="lvup-title">WIN!!</div><div class="lvup-rank">🏆</div>
      <div class="lvup-name">${todayRival().e} ${esc(todayRival().name)}に かった！</div>
      <div class="reward-big">🎟️ ガチャチケット ゲット！</div>`, { lockMs: 1200 });
  }
  // need（🔥まで あと何分）が ある時は、BIG WIN の 画面の 中に ライブの ボタンを 出す。返り値 true＝ライブを おした
  // 2026-12-16：さそいを BIG WIN の「つぎの 画面」に 出したら、BIG WIN を 見て アプリを とじた日に さそいまで とどかなかった → 同じ 画面に まとめる（数え方は かえない）
  function bigWinOv(need) {
    if (need) {
      liveNudgeDay = todayStr(); day().nz = 'seen'; save(); flushSoon();
      sfx.fanfare(); confetti(220); emojiRain(['💰', '🔥', '🏆', '💖'], 30);
      let go = false;
      return overlay(`<div class="tut"><div class="lvup-title" style="font-size:46px">BIG WIN!!</div>
        <div class="lvup-name">べんきょう ${ALLOWANCE.bigWinMissions}つ クリア！</div>
        <div class="reward-big">💰 おこづかい +${ALLOWANCE.bigWin}円！</div>
        <p style="margin:12px 0;line-height:1.7">あと <b>${need}ふん</b>で 🔥が ついて「べんきょうした 日」に なるよ</p>
        <button class="bigbtn live" data-nx="live">🎤 このまま ライブ<small>1きょくめは 🇰🇷 かんこくご ラッシュ（30びょう）</small></button>
        <button class="btn ghost" style="width:100%;margin-top:12px" data-nx="x">きょうは おわり</button></div>`, {
        closeOnTap: false, cls: 'solid',
        onMount: (el, close) => el.addEventListener('click', (e) => { const b = e.target.closest('[data-nx]'); if (!b) return; go = b.dataset.nx === 'live'; if (go) liveUnlock(); day().nz = go ? 'go' : 'x'; save(); flushSoon(); sfx.tap(); close(); }),
      }).then(() => go);
    }
    sfx.fanfare(); setTimeout(() => { confetti(220); emojiRain(['💰', '🔥', '🏆', '💖'], 30); buzz([30, 40, 30]); }, 200);
    return overlay(`<div class="lvup-title" style="font-size:56px">BIG WIN!!</div><div class="lvup-rank">🔥🏆🔥</div>
      <div class="lvup-name">べんきょう ${ALLOWANCE.bigWinMissions}つ クリア！</div>
      <div class="reward-big">💰 おこづかい +${ALLOWANCE.bigWin}円！</div>`, { lockMs: 1200 });
  }
  function levelUpOv(i) {
    sfx.fanfare(); confetti(200); emojiRain(['⭐', '🌟', '🎤', '💖'], 26);
    const r = RANKS[i];
    return overlay(`<div class="lvup-title">LEVEL UP!</div><div class="lvup-rank">${r[2]}</div>
      <div class="lvup-name">${esc(r[1])} に ランクアップ！</div>
      ${REWARDS[r[1]] ? `<div class="reward-big">🎁 ごほうび：${esc(REWARDS[r[1]])}<br><small>この画面をおうちの人に見せてね</small></div>` : ''}
      <div class="shot-sub" style="opacity:1">${i + 1 < RANKS.length ? `つぎは「${esc(RANKS[i + 1][1])}」を めざそう！` : 'いちばん 上の ランク！'}</div>`, { lockMs: 1400 });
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
    if (r.big) r.live = await bigWinOv(r.need);
    if (r.streakBonus) { sfx.coin(); toast(`🔥 ${streak()}日連続ボーナス！ チケット +${r.streakBonus}`); }
    if (r.levelUp) await levelUpOv(r.newRank);
    render();
  }

  // ---------- 画面 ----------
  let tab = 'home';
  const TABS = [['home', '🏠', 'ホーム'], ['game', '🎮', 'ゲーム'], ['korean', '<b class="ti-kr">한</b>', 'かんこくご'], ['ranks', '⭐', 'ランク'], ['gacha', '🎰', 'ガチャ']];
  function renderTabs() {
    const dot = (id) => (id === 'gacha' && S.tickets > 0) || (id === 'voice' && !S.voiceDays[todayStr()]) || (id === 'korean' && !(S.days[todayStr()] || {}).krc);
    $('#tabbar').innerHTML = TABS.map(([id, ic, lb]) => `<button class="tab ${tab === id ? 'on' : ''}" data-tab="${id}"><span class="ti">${ic}</span>${lb}${dot(id) ? '<i class="dot"></i>' : ''}</button>`).join('');
  }
  // 上の帯：ランク・れんぞく日数・チケット・設定だけ（くわしい数字はランク表に置く）
  function header() {
    const i = rankIdx(S.xp); const r = RANKS[i]; const nx = RANKS[i + 1];
    const pct = nx ? Math.min(100, ((S.xp - r[0]) / (nx[0] - r[0])) * 100) : 100;
    const st = streak();
    return `<div class="top2"><button class="tp-rank" data-tab="ranks"><span class="tp-e">${r[2]}</span><span class="tp-t"><b>${esc(r[1])}</b><span class="xpbar"><i style="width:${pct}%"></i></span></span></button>
      <span class="tp-chip fire ${played(todayStr()) ? 'hot' : ''}"><i>🔥</i><b>${st}</b><small>日</small></span>
      <button class="tp-chip" data-tab="gacha"><i>🎟️</i><b>${S.tickets}</b></button>
      <button class="gear" data-tab="set" aria-label="設定">⚙️</button></div>`;
  }
  // ---------- ホーム：「きょう やること」を ① → ② → ③ の順に大きく出す（小4でも、開いたらすぐ何をするか分かるように） ----------
  // ① べんきょう（基本ミッション3つ ＝ BIG WIN）② ゲーム1回 ③ ガチャ。ルール・計算は前と同じで、見せ方だけを変えている
  function stepInfo() {
    const t = todayStr(); const d = S.days[t] || { m: [], pts: 0 };
    const need = ALLOWANCE.bigWinMissions; const std = stdCount(d);
    const s1 = std >= need; const s2 = (d.qk || []).length > 0;
    const s3 = S.tickets === 0 && (d.gp || 0) > 0;
    const next = !s1 ? 1 : !s2 ? 2 : S.tickets > 0 ? 3 : 0;
    return { t, d, need, std, s1, s2, s3, next, done: (s1 ? 1 : 0) + (s2 ? 1 : 0) + (next === 0 ? 1 : 0) };
  }
  function missionTile(m, d) {
    const done = d.m.includes(m.id);
    const look = MISSION_LOOK[m.id] || [m.label, ALLOWANCE.stdMissions.includes(m.id) ? '' : 'おこづかいには 入らないよ'];
    return `<button class="mtile ${done ? 'done' : ''}" data-act="mission" data-id="${esc(m.id)}"><span class="mt-e">${m.icon || '⭐'}</span>
      <span class="mt-l">${esc(look[0])}</span><span class="mt-s">${done ? 'できた！ ✓' : esc(look[1])}</span></button>`;
  }
  function stepHead(n, x, title, sub) {
    const cls = x.next === n ? 'now' : (n === 1 ? x.s1 : n === 2 ? x.s2 : x.next === 0) ? 'done' : '';
    return { cls, html: `<div class="st-h"><span class="st-n">${cls === 'done' ? '✓' : n}</span><span class="st-tt"><b>${title}</b><small>${sub}</small></span>${cls === 'now' ? '<span class="st-now">いまここ！</span>' : ''}</div>` };
  }
  function viewHome() {
    const x = stepInfo(); const { t, d, need, std } = x;
    const st = streak();
    const cheer = S.lastCheer && diffDays(S.lastCheer.date, t) <= 3
      ? `<div class="cheer">📣 <b>おうちからの エール</b><br>${esc(S.lastCheer.text)}</div>` : '';
    const dots = Array.from({ length: need }, (_, i) => `<i class="${i < std ? 'on' : ''}">${i < std ? '★' : '☆'}</i>`).join('');
    const h1 = stepHead(1, x, 'べんきょう', 'おわったら おす！');
    const h2 = stepHead(2, x, 'ゲーム', `${SHORT_LEN}もん だけ！`);
    const h3 = stepHead(3, x, 'ガチャ', S.tickets > 0 ? `チケットが ${S.tickets}まい あるよ` : x.s3 ? 'きょうは まわしたよ' : `べんきょう ${need}つで チケットが もらえる`);
    return header() + (S.timer ? timerCard() : '') + coachBox() + cheer + minLine() + liveHero() + closetCard() + `
      <div class="today"><span class="td-h">きょう やること</span>${d.pts > 0 ? `<span class="td-pts">+${d.pts}P</span>` : ''}<span class="td-p"><b>${x.done}</b>/3</span></div>
      <section class="step ${h1.cls}">${h1.html}
        <div class="st-goal"><span class="dots">${dots}</span><span class="st-gt">${x.s1 ? `🎉 おこづかい +${ALLOWANCE.bigWin}円 ゲット！` : `${need}つで おこづかい <b>+${ALLOWANCE.bigWin}円</b>`}</span></div>
        <div class="mtiles">${S.missions.map((m) => missionTile(m, d)).join('')}</div>
      </section>
      <section class="step ${h2.cls}">${h2.html}${shortGames()}</section>
      <section class="step ${h3.cls}">${h3.html}
        ${S.tickets > 0 ? `<button class="bigbtn gacha" data-tab="gacha">🎁 ガチャを まわす</button>` : ''}
      </section>
      ${x.next === 0 ? `<div class="alldone">🎉 きょうは ぜんぶ クリア！<small>${st}日 れんぞく。また あしたね 🌙</small></div>` : ''}
      ${krHomeCard()}
      ${moodCard()}
      ${allowanceCard()}
      ${S.timer ? '' : `<button class="tmlink" data-act="tstart">⏱ べんきょうタイマーを つかう</button>`}
      <div class="sync" id="sync"></div>`;
  }
  // ② ゲームは「5もん だけ」。けいさんを いちばん大きく、リスニング・都道府県も えらべる（おわったら すぐ ③ ガチャへ）
  // 5もんの ゲームでは「ぜんぶ せいかいで 🎟️」はない（10問の時だけ。チケットの くばり方は前と同じ）
  // 2026-12-16：ゲームを 3つに しぼる期間か
  const focusOn = () => typeof FOCUS_GAMES !== 'undefined' && !!FOCUS_GAMES.until && todayStr() <= FOCUS_GAMES.until;
  function shortGames() {
    if (focusOn()) {
      // 漢字よみ（いちばん とくい）→ けいさん → さいごは かんこくご で おわる
      const k = (kind) => playedToday(kind) ? ' ✓' : '';
      return `<button class="bigbtn short" data-act="short" data-kind="kanji">漢 かんじ よみ ${SHORT_LEN}もん${k('kanji')}<small>いちばん とくいな ゲーム ・ さっと おわるよ ▶</small></button>
      <div class="shorts">${[['calc', '🧮', 'けいさん'], ['kr', '<b class="ti-kr">한</b>', 'かんこくご']].map(([kk, e, n]) => `<button class="sbtn" data-act="short" data-kind="${kk}">${e} ${n}${k(kk)}<small>${SHORT_LEN}もん</small></button>`).join('')}</div>
      <div class="focus-n">ふゆやすみは この 3つだけ ・ さいごは かんこくご で おわろう 🎤</div>`;
    }
    const more = [['kr', '<b class="ti-kr">한</b>', 'かんこくご'], ['listen', '🎧', 'リスニング'], ...(qaSubjects().includes('都道府県') ? [['qa:都道府県', '🗾', 'とどうふけん']] : [])];
    return `<button class="bigbtn short" data-act="short" data-kind="calc">🧮 けいさん ${SHORT_LEN}もん<small>レベル ${'★'.repeat(calcLv())}${'☆'.repeat(CALC_LV_MAX - calcLv())} ・ さっと おわるよ ▶</small></button>
      <button class="bigbtn rush" data-act="rushmenu">⚡ ${RUSH.sec}びょう ラッシュ<small>けいさん・とどうふけん・えいご・かんこくご</small></button>
      <div class="shorts three">${more.map(([k, e, n]) => `<button class="sbtn" data-act="short" data-kind="${esc(k)}">${e} ${n}<small>${SHORT_LEN}もん</small></button>`).join('')}</div>`;
  }
  // 「きょうの きもち」：ボタンを おすだけで おうちに とどく（1日1回）。ことばで 書きたい時は 声の ページへ
  const MOOD_Q = 'きょうの きもちは？';
  function moodCard() {
    const t = todayStr(); const m = S.voices.filter((v) => v.cat === 'mood' && v.date === t).pop();
    if (m) return `<div class="mood done">💌 きょうの きもち、とどいたよ！<b>${esc(m.text.replace(/^きょうの きもち：/, ''))}</b><button class="mlink" data-tab="voice">✏️ もっと おしえる ›</button></div>`;
    return `<div class="mood"><div class="md-h">💌 ${MOOD_Q}<small>おすだけで おうちの人に とどくよ</small></div>
      <div class="md-b">${MOODS.map(([e, w], i) => `<button class="md-c" data-act="mood" data-i="${i}"><span>${e}</span>${esc(w)}</button>`).join('')}</div>
      <button class="mlink" data-tab="voice">✏️ ことばで おしえる ›</button></div>`;
  }
  // ---------- おまかせ（今やるといいゲームを1つ選ぶ。迷わずすぐ始められるように） ----------
  function gameKinds() { return ['speak', 'listen', 'calc', 'kanji', 'kr', ...qaSubjects().map((x) => 'qa:' + x)]; }
  const playedToday = (k) => ((S.days[todayStr()] || {}).qk || []).includes(k);
  function autoPick() {
    if (focusOn()) {
      const k = FOCUS_GAMES.kinds.find((x) => !playedToday(x));
      if (k) return { kind: k, why: k === 'kr' ? 'さいごは かんこくご！' : `きょうの ${SHORT_LEN}もん` };
      return { kind: 'kr', why: 'もう1回 かんこくご！' };
    }
    const d = S.days[todayStr()] || {};
    const n = weakTotal();
    if (n >= WEAK_BONUS_MIN && !d.wkt) return { kind: 'weak', why: `まちがえた 問題が ${n}こ。ぜんぶ せいかいで 🎟️` };
    // 社会は重点教科（前期の通知表から）。その日まだなら英語より先に出す
    if (qaSubjects().includes(FOCUS_SUBJECT) && !playedToday('qa:' + FOCUS_SUBJECT)) return { kind: 'qa:' + FOCUS_SUBJECT, why: `きょうの ${FOCUS_SUBJECT}、まだだよ（10問・3分）` };
    if (!playedToday('speak')) return { kind: 'speak', why: 'えいごを 声に出して 言う（5問・2分）' };
    // まだ今日やっていないものの中で、いちばん長くやっていないもの（チャレンジは上級なので最後）
    const c = gameKinds().filter((k) => !playedToday(k));
    const pool = c.length ? c : gameKinds();
    const oldest = pool.reduce((a, k) => ((S.lastPlay[k] || '') < (S.lastPlay[a] || '') ? k : a), pool[0]);
    const last = S.lastPlay[oldest];
    return { kind: oldest, why: !last ? 'まだ やったことが ない ゲーム！' : c.length ? `${diffDays(last, todayStr())}日ぶりの ゲーム` : 'もう1回、じこベストに ちょうせん！' };
  }
  const KIND_ICON = { calc: '🧮', speak: '🎤', listen: '🎧', spell: '🔤', plural: '📦', kanji: '漢', weak: '🎯', challenge: '👑', kr: '한' };
  const kindIcon = (k) => KIND_ICON[k] || ({ 理科: '🧪', 社会: '🏘️', 都道府県: '🗾', 英語: '🔤', 国語: '✍️' }[k.slice(3)] || '📚');
  // 画面に出す名前（記録に残る名前＝quizName はそのまま）
  const kindLabel = (k) => KIND_LABEL[k] || (k.startsWith('qa:') ? k.slice(3) + ' クイズ' : quizName(k));
  const kindDesc = (k) => KIND_DESC[k.startsWith('qa:') ? 'qa' : k] || '';
  // おまかせ：押すだけで、今やるといいゲームが始まる大きいボタン
  function heroButton(inStep) {
    const p = autoPick();
    return `<button class="hero ${inStep ? 'in-step' : ''}" data-act="omakase" data-kind="${esc(p.kind)}"><span class="hero-k">${inStep ? 'おすすめは これ！' : '▶ まよったら これ！'}</span>
      <span class="hero-t">${kindIcon(p.kind)} ${esc(kindLabel(p.kind))}</span><span class="hero-s">${esc(p.why)}</span><span class="hero-a">▶ あそぶ</span></button>`;
  }
  function playKind(kind) { if (kind === 'speak') startSpeak(); else if (kind.startsWith('rush:')) startRush(kind.slice(5)); else startQuiz(kind); }
  function markPlayed(kind, ok, combo) {
    const d = day(); d.qk = d.qk || [];
    if (!d.qk.includes(kind)) d.qk.push(kind);
    d.qb = d.qb || {}; d.qb[kind] = Math.max(d.qb[kind] || 0, ok || 0);
    if (combo) d.mc = Math.max(d.mc || 0, combo);
    S.lastPlay[kind] = todayStr();
    // ステージの クイズも「かんこくご」を やった日として数える（挑戦状・バッジ・おまかせ用）
    if (kind.startsWith('kr:')) { S.lastPlay.kr = todayStr(); d.qb.kr = Math.max(d.qb.kr || 0, ok || 0); if (!d.qk.includes('kr')) d.qk.push('kr'); }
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
      <span class="ch-t"><small>${esc(COACH.name)}コーチの ちょうせん（できたら バッジ）</small>${esc(c.text)}</span><span class="ch-v">${done ? 'クリア！' : `${v}/${c.n}`}</span></button>`;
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
    if (t === 'cards') return own1();
    if (t === 'allgames') return gameKinds().every((k) => S.lastPlay[k]) ? 1 : 0;
    if (t === 'krwords') return krMastered();
    if (t === 'boss') return S.boss || 0;
    if (t === 'rushbest') return Math.max(S.kr.rushBest || 0, ...Object.keys(S.best).filter((k) => k.startsWith('rush:')).map((k) => S.best[k]));
    if (t === 'krstage') return Object.keys(S.kr.clear).length;
    if (t === 'krname') return S.kr.name ? 1 : 0;
    if (t === 'krletter') return S.kr.letter ? 1 : 0;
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
    // かんこくごの ステージの ことばを ぜんぶ おぼえた（お祝いだけ。チケット・ポイントは 増えない）
    KR_STAGES.forEach((s) => {
      const p = krProgress(s.id);
      if (!S.kr.clear[s.id] && p.done >= p.total) { S.kr.clear[s.id] = t; logEvent('krclear', s.name, '韓国語', 0, { id: s.id }); celebQ.push({ type: 'krclear', s }); changed = true; }
    });
    { const v = krLevel(); if (v.i > (S.kr.lv || 0)) { S.kr.lv = v.i; logEvent('krlevel', v.l[1], '韓国語', 0, { n: v.n }); celebQ.push({ type: 'krlevel', l: v.l, n: v.n }); changed = true; } }
    if (s2Open() && !S.s2) { S.s2 = t; changed = true; celebQ.push({ type: 's2' }); logEvent('season2', 'ガチャ シリーズ2 解放', '', 0, { kinds: own1(), pulls: S.pulls }); }
    if (changed) save();
    if (celebQ.length) { clearTimeout(celebTimer); celebTimer = setTimeout(showCelebs, 700); }
  }
  async function showCelebs() {
    if (document.querySelector('.ov')) { celebTimer = setTimeout(showCelebs, 1500); return; }
    const x = celebQ.shift(); if (!x) return;
    sfx.fanfare(); confetti(160);
    if (x.type === 'chal') {
      await overlay(`<div class="stamp">ちょうせん<br>クリア</div><div class="lvup-name" style="font-size:22px;margin-top:12px">📜 ${esc(x.c.text)}</div>
        <div class="coach-mini" style="max-width:340px">${coachFace('fire')}<span>${esc(pick(['すごい！ あしたの ちょうせんも たのしみに してね ✨', 'ナイス！ その 集中力、本物の スターだよ 🌟', 'やりきったね！ GO! FIGHT! WIN! 📣']))}</span></div>
        <div class="note">ちょうせん クリア ぜんぶで ${S.chal}回</div>`, { lockMs: 1000, cls: 'solid' });
    } else if (x.type === 's2') {
      emojiRain(['❄️', '⛄', '💖', '✨'], 26);
      await overlay(`<div class="lvup-title rainbow" style="font-size:36px">あたらしい カード！</div><div class="lvup-rank">❄️🎁</div>
        <div class="lvup-name" style="font-size:24px">${esc(CARDS2_NAME)}</div>
        <div class="badge-d">ふゆの カード ${CARDS2.length}しゅが ガチャに 出てくるよ！<br>ダブり ${TRADE_COST}まいの トレードでも もらえるよ</div>
        <div class="note" style="margin-top:10px">いままでの カードは そのまま。UR も ガチャで 出るよ 👑</div>`, { lockMs: 1200, cls: 'solid' });
    } else if (x.type === 'krlevel') {
      emojiRain(['🎤', '💖', '⭐', '🌈'], 26);
      await overlay(`<div class="lvup-title rainbow" style="font-size:40px">LEVEL UP!</div><div class="lvup-rank">${x.l[3]}</div><div class="lvup-name kr" style="font-size:44px">${esc(x.l[1])}</div>
        <div class="shot-sub" style="opacity:1">${esc(x.l[2])}<br>かんこくごを ${x.n}こ おぼえたよ！</div>`, { lockMs: 1000, cls: 'solid' });
    } else if (x.type === 'krclear') {
      await overlay(`<div class="stamp kr">스테이지<br>클리어</div><div class="lvup-name" style="font-size:22px;margin-top:12px">${x.s.e} ${esc(x.s.name)}</div>
        <div class="coach-mini" style="max-width:340px">${coachFace('fire')}<span>ことばを ぜんぶ おぼえたね！ 대박！ ほんものの カードでも 読んでみてね 📇</span></div>
        <div class="note">おぼえた ことば ${krMastered()}/${KR_WORDS.length}</div>`, { lockMs: 1000, cls: 'solid' });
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
      <circle cx="55" cy="58" r="44" fill="#ffb3d9"/><circle cx="55" cy="58" r="44" fill="url(#cg)"/>
      <defs><radialGradient id="cg" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffe0f0" stop-opacity=".9"/><stop offset="1" stop-color="#d6338c" stop-opacity="0"/></radialGradient></defs>
      <path d="M55 6 l6 12 13 2 -9 9 2 13 -12 -6 -12 6 2 -13 -9 -9 13 -2z" fill="#ffd400"/>
      <ellipse cx="33" cy="60" rx="6" ry="4" fill="#ff3d7f" opacity=".45"/><ellipse cx="77" cy="60" rx="6" ry="4" fill="#ff3d7f" opacity=".45"/>
      ${eyes}${mouth}
      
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
    const v = { almost: krAlmost().length, rush: RUSH.sec, name: S.nick || 'キミ', streak: st, next: st + 1, left, weak: weakTotal(), days: S.test.date ? diffDays(t, S.test.date) : '', min: timerMin(), bonus: ALLOWANCE.bigWin, need: ALLOWANCE.bigWinMissions };
    const L = COACH_LINES; const out = [];
    const add = (k, mood) => (L[k] || []).forEach((s) => out.push({ text: fillLine(s, v), mood }));
    // いちばん最初は「いま、なにをすればいいか」（ホームの ① ② ③ と同じ）
    const x = stepInfo();
    if (!S.timer) {
      if (x.next === 1) add(x.std > 0 ? 'step1near' : 'step1', x.std > 0 ? 'fire' : 'happy');
      else add(['allDone', 'step1', 'step2', 'step3'][x.next], x.next === 0 ? 'wink' : 'fire');
    }
    if (S.timer) add('timer', 'happy');
    const needMin = minRuleOn(t) && !played(t) && d.pts > 0;
    v.minLeft = Math.max(1, Math.ceil((MIN_SEC - studySec(d)) / 60));
    if (needMin && !S.timer) add('needMin', 'think');
    if (d.pts > 0 && !paperDone(d)) add('gameOnly', 'think');
    if (played(t) && !(d.qk || []).includes('qa:' + FOCUS_SUBJECT)) add('socialToday', 'think');
    if (krAlmost().length >= 3) add('krAlmost', 'wink');
    if (played(t) && !(d.qk || []).includes('speak')) add('speakNotYet', 'wink');
    if (stdCount(d) >= ALLOWANCE.bigWinMissions) add('bigDone', 'fire');
    else if (left > 0 && left <= 2 && stdCount(d) > 0) add('nearBig', 'fire');
    if (!played(t)) { if (!needMin) add('notYet', 'think'); }
    else if (d.win) add('winDone', 'wink');
    if (STREAK_BONUS[st] || [3, 5, 7, 10, 14, 21, 30, 50, 100].includes(st)) add('streakUp', 'fire');
    if (v.weak >= 5) add('weak', 'think');
    if (v.days !== '' && v.days > 0 && v.days <= 21) add('test', 'think');
    if (S.lastCheer && diffDays(S.lastCheer.date, t) <= 1) add('cheer', 'wink');
    add(h >= 5 && h < 11 ? 'morning' : h < 17 && h >= 11 ? 'day' : h >= 17 && h < 21 ? 'evening' : 'late', 'happy');
    add('tips', 'wink');
    return out;
  }
  function coachBox() {
    const c = coachCandidates(); if (!c.length) return '';
    // いちばん大事なひとことから。タップするたびに次のひとこと
    const x = c[coachIdx % c.length];
    return `<button class="coach-box" data-act="coach"><span class="coach-av">${coachFace(x.mood)}</span>
      <span class="coach-bub"><span class="coach-nm">${esc(COACH.name)}コーチ</span>${esc(x.text)}</span></button>`;
  }
  function coachQuizLine(perfect, ok, n) {
    const k = perfect ? 'quizPerfect' : n && ok / n >= 0.7 ? 'quizGood' : 'quizLow';
    return `<div class="coach-mini">${coachFace(perfect ? 'fire' : k === 'quizGood' ? 'wink' : 'think')}<span>${esc(pick(COACH_LINES[k] || ['ナイスゲーム！']))}</span></div>`;
  }
  const stdCount = (d) => ((d && d.m) || []).filter((id) => ALLOWANCE.stdMissions.includes(id)).length;
  const weakTotal = () => weakPool().length;
  function weakCall() {
    const n = weakTotal();
    if (n < 3) return '';
    const done = (S.days[todayStr()] || {}).wkt;
    return `<button class="weakcall" data-act="quiz" data-kind="weak"><span class="wc-e">🎯</span><span class="wc-t"><b>苦手つぶし ${n}問 たまってるよ</b><br>${done ? '今日のボーナスはゲットずみ ✓' : n >= WEAK_BONUS_MIN ? `全問正解で 🎟️ +1（1日1回）` : `正解すると苦手リストから消えるよ`}</span><span class="wc-a">›</span></button>`;
  }
  // ゲームだけで紙の勉強がまだの日に出す一押し
  function paperNudge() {
    const d = S.days[todayStr()];
    if (!d || d.pts <= 0 || paperDone(d)) return '';
    return `<div class="nudge">✍️ <b>べんきょうも わすれずに！</b><br>しゅくだいや ドリルが おわったら、ホームの ボタンを おしてね。<button class="btn" data-q="home" data-tab="home">ホームへ ›</button></div>`;
  }
  function qaSubjects() { return [...new Set(BANK.qa.map((x) => x.s))]; }
  function viewGame() {
    const weakN = weakTotal();
    const best = (k, n = QUIZ_LEN) => (S.best[k] != null ? `ベスト ${S.best[k]}/${n}` : 'NEW');
    const tile = (k, cls, sub, act = 'quiz') => `<button class="tile ${cls}" data-act="${act}" data-kind="${esc(k)}"><span class="t-e">${kindIcon(k)}</span><span class="t-n">${esc(kindLabel(k))}</span><span class="t-d">${esc(kindDesc(k))}</span><span class="t-b">${sub}</span></button>`;
    const qaTiles = qaSubjects().map((s, i) => tile('qa:' + s, i % 2 ? 'gc-qa2' : 'gc-qa', best('qa:' + s))).join('');
    return header() + paperNudge() + `
      <div class="pg-h">ゲームで あそぼう</div>
      <div class="pg-s">1問 せいかいで 1ポイント。ぜんぶ せいかいなら 🎟️！</div>
      ${heroButton()}
      ${focusOn() ? `<div class="sec-title"><h2>ふゆやすみの 3つ</h2></div>
      <div class="tiles">
        ${tile('kanji', 'gc-kanji', best('kanji'))}
        ${tile('calc', 'gc-plural', best('calc'))}
        ${tile('kr', 'gc-kr', best('kr'))}
      </div>
      <details class="more-box"><summary>おやすみ中の ゲーム<small>ふゆやすみの あいだは おやすみ</small></summary>
      <div class="rush-tiles">${rushTiles()}</div>
      <div class="tiles">
        ${tile('speak', 'gc-speak', best('speak', SPEAK_LEN), 'speak')}
        ${tile('listen', 'gc-listen', best('listen'))}
        ${tile('weak', 'gc-weak', `👾 ボス戦 ・ ${weakN}問`)}
        ${qaTiles}
      </div></details>` : `<div class="sec-title"><h2>⚡ ${RUSH.sec}びょう ラッシュ</h2><span>2たくを どんどん</span></div>
      <div class="rush-tiles">${rushTiles()}</div>
      <div class="sec-title"><h2>じぶんで えらぶ</h2></div>
      <div class="tiles">
        ${tile('speak', 'gc-speak', best('speak', SPEAK_LEN), 'speak')}
        ${tile('listen', 'gc-listen', best('listen'))}
        ${tile('calc', 'gc-plural', best('calc'))}
        ${tile('kanji', 'gc-kanji', best('kanji'))}
        ${tile('kr', 'gc-kr', best('kr'))}
        ${tile('weak', 'gc-weak', `👾 ボス戦 ・ ${weakN}問`)}
        ${qaTiles}
      </div>`}
      ${chalRow()}`;
  }
  function phaseOf(left) { return left == null ? null : ROADMAP.findIndex((p) => left <= p.from && left >= p.to); }
  function viewTest() {
    const t = todayStr(); const T = S.test;
    const left = T.date ? diffDays(t, T.date) : null;
    const done = TEST_CHECKS.filter((c) => T.checks[c.id]).length;
    const groups = [...new Set(TEST_CHECKS.map((c) => c.sub))];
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
    return header() + target + `
      <div class="testhead">
        <div style="font-size:13px;color:var(--sub)">次の試合（テスト）</div>
        <div style="font-family:var(--display);font-weight:800;font-size:22px;margin:4px 0 6px">${esc(T.name)}</div>
        <div class="countdown">${left == null ? '<small>日付が決まったら入れてね ↓</small>' : left > 0 ? `あと ${left}<small>日</small>` : left === 0 ? '<small>今日が本番！ がんばれ！</small>' : '<small>おつかれさま！ 次のテストを登録しよう</small>'}</div>
        <div class="row" style="margin-top:10px"><input class="inp" id="tname" value="${esc(T.name)}" style="flex:1"><input class="inp" type="date" id="tdate" value="${esc(T.date)}"></div>
        <div class="row" style="margin-top:8px"><button class="btn" data-act="tsave">保存</button><button class="btn ghost" data-act="treset">次のテストにする</button></div>
        <div class="progress"><i style="width:${(done / TEST_CHECKS.length) * 100}%"></i></div>
        <div class="note" style="margin-top:6px">準備度 ${done}/${TEST_CHECKS.length} ・ チェック1つ 3P</div>
      </div>
      <div class="sec-title"><h2>試合までの作戦</h2><span>${ph != null && ph >= 0 ? '今ここ ▶' : ''}</span></div>
      <div class="roadmap">${ROADMAP.map((p, i) => `<div class="phase ${i === ph ? 'now' : ph != null && ph >= 0 && i < ph ? 'past' : ''}"><div class="pt">${i === ph ? '▶ ' : ''}${esc(p.title)}<span>${p.from >= 999 ? `${p.to}日前まで` : p.to === 0 ? '前日〜当日' : `${p.from}〜${p.to}日前`}</span></div><div class="px">${esc(p.text)}</div></div>`).join('')}</div>
      <div class="sec-title"><h2>目標スコア</h2><span>自分で決めよう</span></div>
      <div class="goals">${goalRows}<div class="note" style="text-align:right;margin:4px 2px">前回 合計 <b>${pSum || '—'}</b> → 目標 合計 <b style="color:var(--yellow)">${gSum || '—'}</b> / ${TEST_TARGET.total}</div><button class="btn" data-act="gsave" style="width:100%;margin-top:8px">目標を保存</button></div>
      <div class="sec-title"><h2>試合前チェック</h2><span>オール5は3つの観点すべてA</span></div>
      ${groups.map((g) => `<div class="subgroup"><h4>${esc(g)}</h4>${TEST_CHECKS.filter((c) => c.sub === g).map((c) => `
        <button class="check ${T.checks[c.id] ? 'on' : ''}" data-act="check" data-id="${c.id}"><span class="bx">${T.checks[c.id] ? '✓' : ''}</span><span>${esc(c.label)}</span></button>`).join('')}</div>`).join('')}`;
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
        <div class="coach-l">🌟 ${esc(COACH.name)}コーチから きょうの しつもん</div>
        <div class="coach-q">${esc(cq)}</div>
        <button class="btn" data-act="vanswer">この質問に答える</button>
      </div>
      <div class="sec-title"><h2>おうちの人に つたえる</h2><span>${doneToday ? 'きょうの ボーナス ゲットずみ ✓' : 'おくると +2P（1日1回）'}</span></div>
      <div class="vbox">
        <div class="chips">${VOICE_CATS.map((c) => `<button class="chip ${c.id === voiceCat ? 'on' : ''}" data-act="vcat" data-id="${c.id}">${c.label}</button>`).join('')}</div>
        <div class="vq ${voiceQ ? '' : 'hidden'}" id="vq">📝 ${esc(voiceQ)} <button data-act="vqclear">✕</button></div>
        <textarea class="inp vtext" id="vtext" maxlength="400" placeholder="れい：あまりの ある わり算が よく わからない／チアの 練習が たのしかった"></textarea>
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
    const owned = own1(); const s2 = s2Open(); const o2 = own2();
    const ex = extraCards();
    const canTrade = ex >= TRADE_COST && tradable().length > 0;
    const nextMs = COLLECTION_MILESTONES.find((m) => m > owned);
    return header() + `
      ${S.complete ? `<div class="complete-banner">👑 コンプリート達成！（${esc(S.complete.slice(5).replace('-', '/'))}）<br><small>${CARDS.length}種類ぜんぶ集めた伝説のスター</small></div>` : ''}
      <div class="gacha-machine"><div class="gacha-ball">🎁</div>
        <p class="gm-big">${S.tickets > 0 ? `🎟️ チケット <b>${S.tickets}まい</b>` : 'チケットが ないよ'}</p>
        <button class="btn big" data-act="pull" ${S.tickets > 0 ? '' : 'disabled style="opacity:.4"'}>🎁 ガチャを まわす！</button>
        <div class="pity">あと ${Math.max(1, 10 - S.pity)}回 以内に SR いじょうが かならず 出る！</div></div>
      ${S.tickets > 0 ? '' : `<div class="howticket"><b>🎟️ チケットの もらいかた</b><br>・べんきょうを ${ALLOWANCE.bigWinMissions}つ やって ボタンを おす<br>・ゲームの ページで 10もん ぜんぶ せいかい<br>・れんぞく ボーナス（3日・7日・14日…）<br>・おうちからの エール</div>`}
      <div class="trade">
        <div class="tr-t">🔄 トレード <span>ダブり ${ex}まい</span></div>
        <div class="tr-s">ダブり ${TRADE_COST}まいで、<b>まだ もっていない カード</b>が 1まい もらえる！</div>
        <button class="btn" data-act="trade" ${canTrade ? '' : 'disabled style="opacity:.4"'}>${owned >= CARDS.length && (!s2 || o2 >= CARDS2.length) ? 'もう ぜんぶ もってる！' : !tradable().length ? 'のこりは UR だけ！ UR は ガチャでしか 出ないよ' : canTrade ? `ダブり ${TRADE_COST}まいで トレード` : `あと ${TRADE_COST - ex}まい ダブったら トレード できる`}</button>
      </div>
      ${s2 ? `<div class="sec-title"><h2>❄️ ${esc(CARDS2_NAME)}</h2><span>${o2}/${CARDS2.length}${o2 >= CARDS2.length ? ' 👑' : ''}</span></div>
      <div class="collection">${ccHtml(CARDS2)}</div>` : ''}
      <div class="sec-title"><h2>コレクション</h2><span>${owned}/${CARDS.length}${nextMs ? `（${nextMs}種で 🎟️${nextMs >= CARDS.length ? ' ＋👑' : ''}）` : ''}</span></div>
      <div class="collection">${ccHtml(CARDS)}</div>`;
  }
  const ccHtml = (list) => list.slice().sort((a, b) => RARITY_ORDER.indexOf(b.r) - RARITY_ORDER.indexOf(a.r)).map((c) => {
    const n = S.cards[c.id] || 0;
    return `<div class="cc r-${c.r} ${n ? '' : 'locked'}"><span class="r">${c.r}</span>${n > 1 ? `<span class="cnt">×${n}</span>` : ''}<div class="e">${c.e}</div><div class="n">${n ? esc(c.name) : '？？？'}</div></div>`;
  }).join('');
  const own1 = () => CARDS.filter((c) => S.cards[c.id]).length;
  const own2 = () => CARDS2.filter((c) => S.cards[c.id]).length;
  // シリーズ2 は、はじめの シリーズの UR いがいが そろったら 出てくる（UR は ガチャでしか 出ないので、そこで 止まらないように）
  const s2Open = () => CARDS.every((c) => c.r === 'UR' || S.cards[c.id]);
  function viewSet() {
    return header() + `
      <div class="sec-title"><h2>プロフィール</h2><button class="btn ghost" data-tab="home">← もどる</button></div>
      <div class="set-item"><span>ニックネーム</span><input class="inp grow" id="nick" value="${esc(S.nick)}" maxlength="12"><button class="btn" data-act="nick">保存</button></div>
      <div class="set-item"><span class="grow">あそびかた・ランクのしくみ</span><button class="btn ghost" data-act="howto">見る</button></div>
      <div class="set-item"><span class="grow">効果音</span><button class="btn ghost" data-act="sound">${S.sound ? '🔊 ON' : '🔇 OFF'}</button></div>
      <div class="sec-title"><h2>ミッションの編集</h2><span>自分で決めてOK</span></div>
      ${S.missions.map((m) => `<div class="set-item"><span>${m.icon || '⭐'}</span><div class="grow">${esc(m.label)}<div class="note">${esc(m.sub)}・${m.pts}P${!ALLOWANCE.on ? '' : ALLOWANCE.stdMissions.includes(m.id) ? '・基本' : '・おこづかい対象外'}</div></div><button class="del" data-act="mdel" data-id="${esc(m.id)}">削除</button></div>`).join('')}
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
    coachIdx = 0; // 画面が変わったら、コーチは「いま やること」から話す
    const v = { home: viewHome, game: viewGame, korean: viewKorean, test: viewTest, voice: viewVoice, gacha: viewGacha, set: viewSet, ranks: viewRanks }[tab] || viewHome;
    $('#app').innerHTML = v();
    renderTabs();
    updateSyncLabel();
    checkUnlocks();
  }

  // ---------- 操作 ----------
  // かみの べんきょうの じかんは タイマーでしか かぞえられない → おす時に「いまから やる」を えらべるように する
  function missionAsk(m) {
    let how = '';
    const name = (MISSION_LOOK[m.id] || [m.label])[0];
    // 2026-11-28：紙はやっているのに「もう おわった」だけで 分数が 0 の日が つづいた → 🔥まで あと何分かと、「もう おわった」は じかんに 入らないことを 見せる（数え方は かえない）
    const need = needMin();
    return overlay(`<div class="tut"><div class="tut-e">${m.icon || '⭐'}</div><div class="tut-t">${esc(name)}</div>
      <button class="bigbtn live" data-ma="timer">⏱ いまから やる<small>タイマーで「きょうの じかん」に 入るよ${need ? `（🔥まで あと ${need}ふん）` : ''}</small></button>
      <button class="bigbtn done2" data-ma="done">✓ もう おわった${need ? '<small>ポイントは 入るけど、じかんには 入らないよ</small>' : ''}</button>
      <button class="btn ghost" style="width:100%;margin-top:12px" data-ma="x">やめる</button></div>`, {
      closeOnTap: false, cls: 'solid',
      onMount: (el, close) => el.addEventListener('click', (e) => { const b = e.target.closest('[data-ma]'); if (!b) return; how = b.dataset.ma === 'x' ? '' : b.dataset.ma; sfx.tap(); close(); }),
    }).then(() => how);
  }
  async function onMission(id, skipAsk) {
    const m = S.missions.find((x) => x.id === id); if (!m) return;
    const d = day();
    let asked = '';
    if (!d.m.includes(id) && !skipAsk && !S.timer) {
      const how = await missionAsk(m); asked = how;
      if (!how) return;
      if (how === 'timer') { S.timer = { start: Date.now(), date: todayStr(), mid: id }; save(); sfx.buzzer(); toast('⏱ スタート！ おわったら「おわった！」を おしてね', 3000); render(); scrollTo(0, 0); return; }
    }
    if (d.m.includes(id)) {
      if (!confirm(`「${(MISSION_LOOK[id] || [m.label])[0]}」を まちがえて おした？ とりけす？`)) return;
      d.m = d.m.filter((x) => x !== id);
      d.pts -= m.pts; S.xp = Math.max(0, S.xp - m.pts); save();
      logEvent('undo', m.label, m.sub, -m.pts, { mission: id });
      render(); return;
    }
    d.m.push(id);
    const r = addPoints(m.pts, 'mission', m.label, m.sub, { mission: id });
    render();
    // 「もう おわった」で BIG WIN に なって、🔥が まだの 時は、BIG WIN の 画面で そのまま ライブに さそう
    if (r.big && asked === 'done') r.need = needMin();
    await shootOv(m.pts + (r.tipoff ? 1 : 0), r.tipoff ? '🌅 今日の1つ目ボーナス +1' : null);
    await afterEffects(r);
    // おこづかいの手応え：基本ミッションを決めるたびに BIG WIN までの残りを知らせる
    const left = ALLOWANCE.bigWinMissions - stdCount(d);
    if (ALLOWANCE.stdMissions.includes(id) && left > 0) { sfx.coin(); toast(`💰 あと ${left}つで おこづかい +${ALLOWANCE.bigWin}円！`, 2600); }
    // 「もう おわった」で おした時、きょうの 🔥（5ふん）が まだなら、その場で ライブに さそう（1日1回）
    // 2026-12-01：11/28 の しらせ（トースト）の あとも タイマー 0日・分数 0 → 紙の あとに アプリを ひらく 流れに 合わせて、「いま ライブで あと◯ふん」を 1タップに する（数え方は かえない）
    // 2026-12-13：さそいが 1つめの「もう おわった」の 直後に 出て、のこりの チェックの とちゅうで「また こんど」に なりがちだった（見た4日・おした1日）→ 基本ミッションが ぜんぶ おわった（BIG WIN の）あとに 出す（数え方は かえない）
    if (r.need) { if (r.live) { if (document.querySelector('.ov')) toast('🎤 ホームの「ライブ スタート」から はじめてね', 3000); else liveStart(); } return; }
    const need = asked === 'done' && left <= 0 ? needMin() : 0;
    if (need) await liveNudge(need, true);
  }
  // 紙の しゅくだいを「もう おわった」で つけた あとの さそい。ライブ（ゲームの じかんは 🔥に 入る）へ 1タップで つなぐ
  let liveNudgeDay = '';
  async function liveNudge(need, big) {
    if (liveNudgeDay === todayStr()) { toast(`🔥 きょうの じかんは あと ${need}ふん。🎤 ライブで つけよう`, 3600); return; }
    liveNudgeDay = todayStr();
    // 出した時点で 'seen' を残して送る（押さずに閉じた日も「見た」と分かるように・2026-12-06）
    day().nz = 'seen'; save(); flushSoon();
    let go = false;
    await overlay(`<div class="tut"><div class="tut-e">🔥</div><div class="tut-t">${big ? 'BIG WIN！ しゅくだい ぜんぶ おわったね！' : 'しゅくだい おつかれさま！'}</div>
      <p style="margin:6px 0 14px;line-height:1.7">きょうの 🔥まで あと <b>${need}ふん</b>。<br>「もう おわった」は じかんに 入らないから、<br>🎤 ライブで ${need}ふん うたうと 🔥が つくよ<br><small>🔥が つくと「べんきょうした 日」に なって、おこづかいの きほんが まもれるよ</small></p>
      <button class="bigbtn live" data-nx="live">🎤 いまから ライブ<small>1きょくめは 🇰🇷 かんこくご ラッシュ（あと ${need}ふん）</small></button>
      <button class="btn ghost" style="width:100%;margin-top:12px" data-nx="x">また こんど</button></div>`, {
      closeOnTap: false, cls: 'solid',
      onMount: (el, close) => el.addEventListener('click', (e) => { const b = e.target.closest('[data-nx]'); if (!b) return; go = b.dataset.nx === 'live'; if (go) liveUnlock(); sfx.tap(); close(); }),
    });
    // さそいを 見たか・おしたかを その日の きろくに のこす（2026-12-04〜・分析で 効いたか 見るため。ポイント・数え方には つかわない）
    day().nz = go ? 'go' : 'x'; save(); flushSoon();
    if (!go) return;
    if (document.querySelector('.ov')) { toast('🎤 ホームの「ライブ スタート」から はじめてね', 3000); return; }
    liveStart();
  }
  // きょうの 🔥（勉強した日・れんぞく）まで あと何分か。ルールが まだの日や、もう とどいた日は 0
  function needMin() {
    if (!minRuleOn()) return 0;
    const left = MIN_SEC - studySec(S.days[todayStr()]);
    return left > 0 ? Math.ceil(left / 60) : 0;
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
    const card = pick((rar !== 'UR' && s2Open() ? CARDS2 : CARDS).filter((c) => c.r === rar));
    { const d = day(); d.gp = (d.gp || 0) + 1; } // その日にガチャを回した回数（ホームの ③ を「できた」にする）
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
    const owned = own1();
    const r = { ticket: 0, complete: false, owned };
    COLLECTION_MILESTONES.forEach((m) => { const k = 'col' + m; if (owned >= m && !S.milestones[k]) { S.milestones[k] = true; S.tickets++; r.ticket++; } });
    if (owned >= CARDS.length && !S.complete) { S.complete = todayStr(); r.complete = true; logEvent('complete', 'コレクション コンプリート', '', 0, { kinds: owned, pulls: S.pulls }); }
    if (s2Open() && own2() >= CARDS2.length && !S.complete2) { S.complete2 = todayStr(); r.complete2 = true; logEvent('complete2', CARDS2_NAME + ' コンプリート', '', 0, { kinds: own2(), pulls: S.pulls }); }
    return r;
  }
  async function collectionOv(col) {
    if (!col) return;
    if (col.complete) {
      sfx.fanfare(); confetti(260);
      await overlay(`<div class="lvup-title" style="font-size:46px">COMPLETE!!</div><div class="lvup-rank">👑</div>
        <div class="lvup-name">スターカード ${CARDS.length}種類 コンプリート！</div>
        <div class="reward-big">🏅 殿堂入り！${col.ticket ? `　🎟️ +${col.ticket}` : ''}${COMPLETE_REWARD ? `<br>🎁 ごほうび：${esc(COMPLETE_REWARD)}<br><small>この画面をおうちの人に見せてね</small>` : ''}</div>`, { lockMs: 1400 });
    } else if (col.complete2) {
      sfx.fanfare(); confetti(220);
      await overlay(`<div class="lvup-title" style="font-size:40px">COMPLETE!!</div><div class="lvup-rank">👑❄️</div>
        <div class="lvup-name">${esc(CARDS2_NAME)} ${CARDS2.length}しゅ コンプリート！</div>`, { lockMs: 1200 });
    } else if (col.ticket) { sfx.coin(); toast(`📚 コレクション ${col.owned}種たっせい！ 🎟️ +${col.ticket}`, 3000); }
  }
  // ダブり（2枚目以降）を TRADE_COST 枚使って、まだ持っていないカードを1枚もらう
  const tradable = () => (s2Open() ? CARDS2 : CARDS).filter((c) => !S.cards[c.id] && c.r !== 'UR');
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
          // 2回目から 光の色で レアリティが ちらっと わかる。押さなくても 5秒で 開く
          const hit = (x, y) => {
            n++; sfx.combo(n * 3); buzz(20 + n * 10);
            p.classList.remove('hit'); void p.offsetWidth; p.classList.add('hit', 't' + Math.min(n, 3));
            el.querySelectorAll('.pack-dots i').forEach((d, i) => d.classList.toggle('on', i < n));
            burst(x, y, ['✨', '⭐', '💖'], 8 + n * 3);
            if (n >= 3) setTimeout(open, 180);
          };
          el.addEventListener('click', (e) => hit(e.clientX, e.clientY));
          setTimeout(open, 5000);
        },
      });
    });
    const fl = document.createElement('div'); fl.className = 'flash'; fl.style.background = RCOL[card.r]; document.body.appendChild(fl); setTimeout(() => fl.remove(), 700);
    sfx.reveal(card.r); confetti(card.r === 'N' ? 40 : card.r === 'R' ? 90 : 200);
    if (card.r !== 'N') emojiRain(card.r === 'R' ? ['⭐', '✨'] : ['🌈', '💎', '⭐', '💖'], card.r === 'R' ? 12 : 30);
    if (['SR', 'SSR', 'UR'].includes(card.r)) { buzz([40, 40, 80]); document.body.classList.add('shake-screen'); setTimeout(() => document.body.classList.remove('shake-screen'), 400); }
    await overlay(`${{ SR: '<div class="rare-call rainbow">SUPER RARE!</div>', SSR: '<div class="rare-call rainbow">SSR!!!</div>', UR: '<div class="rare-call rainbow">ULTRA RARE!!!!</div>' }[card.r] || ''}<div class="reveal cc r-${card.r}" style="aspect-ratio:3/4"><div class="rr" style="color:${card.r === 'UR' ? '#ffd400' : RCOL[card.r]}">${card.r}</div><div class="e">${card.e}</div><div class="n">${esc(card.name)}</div><div class="d">${esc(card.d)}</div></div>
      <div class="newtag" style="margin-top:16px">${tag}</div>`, { lockMs: 900 });
  }
  async function onPull() {
    const res = pullCard(); if (!res) return;
    const { card, dup } = res;
    render();
    await revealOv(card, dup ? 'ダブり！ +5 XP' : 'NEW!! コレクションに追加', '🎁');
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
  function sampleItems(items, n, kind, keyOf, cap = 3) {
    const wk = S.weak[kind] || {};
    const weak = shuffle(items.filter((it) => wk[keyOf(it)])).slice(0, cap);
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
  function mkQa(it) {
    const same = [...new Set(BANK.qa.filter((x) => x.s === it.s).map((x) => x.a))];
    const pool = same.length >= 4 ? same : [...new Set(BANK.qa.map((x) => x.a))];
    return { type: 'qa', key: it.q, sub: it.s, prompt: `${it.s}・答えは？`, main: esc(it.q), long: true, answer: it.a, choices: choicesFor(it.a, pool) };
  }
  const mkPast = (w) => ({ type: 'past', key: w[0], sub: '英語', prompt: '過去形にすると？', main: `${esc(w[0])}<div style="font-size:16px;color:var(--sub);font-family:var(--body)">（${esc(w[2])}）</div>`, hint: `${w[1].length}文字`, answer: w[1] });
  const mkThird = (w) => ({ type: 'third', key: w[0], sub: '英語', prompt: '( ) の動詞を正しい形に', main: `He ___ … (${esc(w[0])})`, hint: `${w[1].length}文字`, answer: w[1] });
  const mkHard = (w) => ({ type: 'hkanji', key: w[0], sub: '国語', prompt: '読みは？（上級）', main: esc(w[0]), answer: w[1], choices: choicesFor(w[1], [...new Set(HARD_KANJI.map((k) => k[1]))]) });
  // まちがえた時に出す文法ルールのヒント（複数形・3単現・過去形）。規則どおりの s / ed だけの語は出さない
  function sRule(base, ans) {
    const b = base.toLowerCase(); const a = ans.toLowerCase();
    if (/[^aeiou]y$/.test(b) && a === b.slice(0, -1) + 'ies') return `子音＋y で終わる語は、y を i にかえて es（${base} → ${ans}）`;
    if (/[aeiou]y$/.test(b) && a === b + 's') return `母音＋y（ay・ey・oy・uy）は、s をつけるだけ（${base} → ${ans}）`;
    if (/(s|x|z|ch|sh|o)$/.test(b) && a === b + 'es') return `s・x・ch・sh・o で終わる語は、es をつける（${base} → ${ans}）`;
    if (/(f|fe)$/.test(b) && a.endsWith('ves')) return `f・fe で終わる語は、f を v にかえて es（${base} → ${ans}）`;
    if (a === b + 's') return '';
    return `形が変わる特別な形。そのまま覚えよう（${base} → ${ans}）`;
  }
  function pastRule(base, ans) {
    const b = base.toLowerCase(); const a = ans.toLowerCase();
    if (/[^aeiou]y$/.test(b) && a === b.slice(0, -1) + 'ied') return `子音＋y で終わる動詞は、y を i にかえて ed（${base} → ${ans}）`;
    if (a === b + b.slice(-1) + 'ed') return `短い音＋子音1文字で終わる動詞は、最後の文字を重ねて ed（${base} → ${ans}）`;
    if (a === b + 'd' || a === b + 'ed') return '';
    return `不規則動詞。形ごと覚えよう（${base} → ${ans}）`;
  }
  function ruleTip(q) {
    if (!q) return '';
    if (q.type === 'plural' || q.type === 'third') return sRule(q.key, q.answer);
    if (q.type === 'past') return pastRule(q.key, q.answer);
    if (q.type === 'calc') return calcTip(q.key);
    return '';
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
  // ホームの「② リスニング 5もん」：まちがえた問題は1問まで。ほかは「聞いて いみを えらぶ」を中心に（できる問題を多めに）
  function buildListenShort() {
    const wk = S.weak.listen;
    const sent = sampleItems(SPEAK_SENTENCES.map((w) => ({ w, f: false })), SHORT_LEN, 'listen', (x) => x.w[0], 1);
    return shuffle(sent.map((x, i) => (i < SHORT_LEN - 1 ? mkListenMeaning(x.w) : mkListenWord(x.w)))).map((q) => ({ ...q, weak: !!wk[q.key] }));
  }
  // 算数「計算ダッシュ」：その場で問題を作る（わり算・あまりのあるわり算・かけ算・小数・大きな数）
  const ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  function mkCalc(kinds = CALC_KINDS) {
    const k = pick(kinds);
    let q, a;
    if (k === 'div') { const b = ri(2, 9); const c = ri(11, 99); q = `${b * c} ÷ ${b}`; a = String(c); }
    else if (k === 'divr') { const b = ri(3, 9); const c = ri(4, 30); const r = ri(1, b - 1); q = `${b * c + r} ÷ ${b}`; a = `${c}あまり${r}`; }
    else if (k === 'mul') { const b = ri(12, 99); const c = ri(3, 9); q = `${b} × ${c}`; a = String(b * c); }
    else if (k === 'deci') { const b = ri(11, 89), c = ri(11, 89); const plus = Math.random() < 0.5 || b < c; q = plus ? `${(b / 10).toFixed(1)} + ${(c / 10).toFixed(1)}` : `${(b / 10).toFixed(1)} − ${(c / 10).toFixed(1)}`; a = String(Math.round(plus ? b + c : b - c) / 10); }
    else { const m = ri(2, 9), n = ri(2, 9); q = `${m}億 ＋ ${n}億`; a = `${m + n}億`; }
    return calcQ(k, q, a);
  }
  // まちがえた計算（苦手リストに残っている式）から、同じ問題をもう一度作る
  function calcFromKey(key) {
    let m;
    if ((m = key.match(/^(\d+) ÷ (\d+)$/))) { const n = +m[1], b = +m[2]; return n % b ? calcQ('divr', key, `${Math.floor(n / b)}あまり${n % b}`) : calcQ('div', key, String(n / b)); }
    if ((m = key.match(/^(\d+) × (\d+)$/))) return calcQ('mul', key, String(+m[1] * +m[2]));
    if ((m = key.match(/^(\d+)\.(\d) ([+−]) (\d+)\.(\d)$/))) { const b = +m[1] * 10 + +m[2], c = +m[4] * 10 + +m[5]; return calcQ('deci', key, String(Math.round(m[3] === '+' ? b + c : b - c) / 10)); }
    if ((m = key.match(/^(\d+)億 ＋ (\d+)億$/))) return calcQ('big', key, `${+m[1] + +m[2]}億`);
    if ((m = key.match(/^(\d+) ([+−]) (\d+)$/))) return calcQ('int', key, String(m[2] === '+' ? +m[1] + +m[3] : +m[1] - +m[3]));
    return null;
  }
  // けいさんの レベル（1〜4）。「5もん」・ライブ・ラッシュで つかう（10問の 計算ダッシュは 今までどおり 小4の 内容）。
  // ねらい：正答率 42% は むずかしすぎ。8割くらい できる ところから はじめて、できたら 上がる
  const CALC_LV_MAX = 4;
  const calcLv = () => Math.min(CALC_LV_MAX, Math.max(1, S.calcLv || 2));
  function mkCalcLv() {
    const lv = calcLv();
    if (lv >= CALC_LV_MAX) return { ...mkCalc(SHORT_CALC_KINDS), lv };
    const k = pick(lv === 1 ? ['kuku', 'add1', 'sub1'] : lv === 2 ? ['add2', 'sub2', 'kdiv', 'tens'] : ['mul3', 'deci0', 'div0', 'add2', 'sub2']);
    let q, a, kk = 'int';
    if (k === 'kuku') { const m = ri(2, 9), n = ri(2, 9); q = `${m} × ${n}`; a = m * n; }
    else if (k === 'add1') { const m = ri(11, 89), n = ri(2, 9); q = `${m} + ${n}`; a = m + n; }
    else if (k === 'sub1') { const m = ri(11, 99), n = ri(2, 9); q = `${m} − ${n}`; a = m - n; }
    else if (k === 'add2') { const m = ri(12, 68), n = ri(11, 29); q = `${m} + ${n}`; a = m + n; }
    else if (k === 'sub2') { const n = ri(11, 39), m = n + ri(5, 55); q = `${m} − ${n}`; a = m - n; }
    else if (k === 'kdiv') { const b = ri(2, 9), c = ri(2, 9); q = `${b * c} ÷ ${b}`; a = c; }
    else if (k === 'tens') { const m = ri(2, 9) * 10, n = ri(2, 9); q = `${m} × ${n}`; a = m * n; }
    else if (k === 'mul3') { const m = ri(11, 29), n = ri(2, 5); q = `${m} × ${n}`; a = m * n; }
    else if (k === 'div0') { const b = ri(2, 9), c = ri(2, 9) * 10; q = `${b * c} ÷ ${b}`; a = c; }
    else { const x = ri(1, 5), y = ri(1, 4), p = ri(1, 4), r = ri(1, 5); q = `${x}.${p} + ${y}.${r}`; a = (x * 10 + p + y * 10 + r) / 10; kk = 'deci'; }
    return { ...calcQ(kk, q, String(a)), lv };
  }
  // 直近の できぐあいで レベルを 上げ下げ する（上がる：直近8問で 7問 正解／下がる：直近6問で 2問 以下）
  function calcHit(ok) {
    const h = (S.calcH || []).concat(ok ? 1 : 0).slice(-8); S.calcH = h;
    const sum = (a) => a.reduce((x, y) => x + y, 0);
    const lv = calcLv();
    if (h.length >= 8 && sum(h) >= 7 && lv < CALC_LV_MAX) { S.calcLv = lv + 1; S.calcH = []; sfx.fanfare(); toast(`🧮 けいさん レベル ${lv + 1} に アップ！ ${'★'.repeat(lv + 1)}`, 3200); logEvent('calclv', `けいさん レベル ${lv + 1}`, '算数', 0, { lv: lv + 1 }); }
    else if (h.length >= 6 && sum(h.slice(-6)) <= 2 && lv > 1) { S.calcLv = lv - 1; S.calcH = []; logEvent('calclv', `けいさん レベル ${lv - 1}`, '算数', 0, { lv: lv - 1 }); }
    else if (!S.calcLv) S.calcLv = lv;
  }
  // まちがえた時に 出す、その式の ときかた（1行）
  function calcTip(key) {
    let m;
    if ((m = key.match(/^(\d+) × (\d+)$/))) {
      const a = +m[1], b = +m[2];
      if (a < 10) return `${a}のだん：${a}×${b}＝${a * b}`;
      const t = Math.floor(a / 10) * 10, o = a % 10;
      return o ? `わけて かける：${t}×${b}＝${t * b} と ${o}×${b}＝${o * b} を たして ${a * b}` : `${t / 10}×${b}＝${(t / 10) * b} に 0を 1つ つけて ${a * b}`;
    }
    if ((m = key.match(/^(\d+) ÷ (\d+)$/))) { const n = +m[1], b = +m[2], c = Math.floor(n / b), r = n % b; return `かけ算で たしかめ：${b}×${c}＝${b * c}${r ? `、のこり ${r} が あまり` : ''}`; }
    if ((m = key.match(/^(\d+)\.(\d) ([+−]) (\d+)\.(\d)$/))) { const b = +m[1] * 10 + +m[2], c = +m[4] * 10 + +m[5]; const v = m[3] === '+' ? b + c : b - c; return `10ばいして かんがえる：${b} ${m[3]} ${c} ＝ ${v} → 小数点を もどして ${v / 10}`; }
    if ((m = key.match(/^(\d+) ([+−]) (\d+)$/))) {
      const a = +m[1], b = +m[3]; const t = Math.floor(b / 10) * 10, o = b % 10; const sg = m[2] === '+' ? 1 : -1;
      return t && o ? `2かいに わける：${a} ${m[2]} ${t} ＝ ${a + sg * t}、そこから ${m[2]} ${o} で ${a + sg * b}` : '';
    }
    if (/億/.test(key)) return '「億」は そのまま。数だけ たそう';
    return '';
  }
  function calcQ(k, q, a) {
    const near = new Set([a]);
    while (near.size < 4) {
      if (k === 'divr') { const [c, r] = a.split('あまり').map(Number); near.add(`${c + ri(-2, 2)}あまり${Math.max(1, r + ri(-1, 1))}`); }
      else if (k === 'big') near.add(`${Number(a.replace('億', '')) + ri(-3, 3)}億`);
      else if (k === 'deci') { const v = Number(a) + ri(-5, 5) / 10 * (Math.random() < 0.3 ? 10 : 1); if (v > 0) near.add(String(Math.round(v * 10) / 10)); }
      else { const v = Number(a) + pick([-10, -2, -1, 1, 2, 10, 9, -9]); if (v > 0) near.add(String(v)); }
    }
    return { type: 'calc', key: q, sub: '算数', prompt: '計算しよう', main: esc(q), answer: a, choices: shuffle([...near]) };
  }
  function pickW(list, n, kind) { const wk = S.weak[kind] || {}; const weak = shuffle(list.filter((w) => wk[w[0]])).slice(0, 1); return shuffle(weak.concat(shuffle(list.filter((w) => !weak.includes(w))).slice(0, n - weak.length))); }
  function buildQuestions(kind, short) {
    if (kind === 'kr' || kind.startsWith('kr:')) return buildKr(kind, short);
    // ホームの「② ゲーム 5もん」：まちがえた問題は1問まで（できる問題を多めに）
    if (short) {
      if (kind === 'listen') return buildListenShort();
      if (kind === 'calc') {
        const weak = shuffle(Object.keys(S.weak.calc || {})).slice(0, 1).map(calcFromKey).filter(Boolean);
        return shuffle(weak.concat(Array.from({ length: SHORT_LEN - weak.length }, () => mkCalcLv())));
      }
      if (kind.startsWith('qa:')) { const s = kind.slice(3); return sampleItems(BANK.qa.filter((x) => x.s === s), SHORT_LEN, 'qa', (x) => x.q, 1).map(mkQa); }
      return buildQuestions(kind).slice(0, SHORT_LEN);
    }
    if (kind === 'challenge') {
      const qa = shuffle(BANK.qa).slice(0, 2).map(mkQa);
      return shuffle([...pickW(PAST_FORMS, 3, 'past').map(mkPast), ...pickW(THIRD_FORMS, 2, 'third').map(mkThird), ...pickW(HARD_KANJI, 3, 'hkanji').map(mkHard), ...qa]);
    }
    if (kind === 'listen') return buildListen();
    if (kind === 'calc') {
      // 苦手リストの計算を3問まで先に入れて、残りはその場で作る
      const weak = shuffle(Object.keys(S.weak.calc || {})).slice(0, 3).map(calcFromKey).filter(Boolean);
      return shuffle(weak.concat(Array.from({ length: QUIZ_LEN - weak.length }, () => mkCalc())));
    }
    if (kind === 'spell') return sampleItems(BANK.spell, QUIZ_LEN, 'spell', (x) => x.a).map(mkSpell);
    if (kind === 'plural') return sampleItems(BANK.plural, QUIZ_LEN, 'plural', (x) => x.q).map(mkPlural);
    if (kind === 'kanji') return sampleItems(BANK.kanji, QUIZ_LEN, 'kanji', (x) => x.q).map(mkKanji);
    if (kind.startsWith('qa:')) { const s = kind.slice(3); return sampleItems(BANK.qa.filter((x) => x.s === s), QUIZ_LEN, 'qa', (x) => x.q).map(mkQa); }
    const wc = (q) => (S.weak[q.type] || {})[q.key] || 0;
    return shuffle(shuffle(weakPool()).sort((a, b) => wc(a) - wc(b)).slice(0, BOSS_LEN));
  }
  const BOSS_LEN = 5;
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
    Object.keys(S.weak.calc || {}).map(calcFromKey).filter(Boolean).forEach((q) => qs.push(q));
    return qs;
  }
  function quizName(kind) {
    if (kind.startsWith('kr:')) { const s = krStageById(kind.slice(3)); return 'かんこくご ' + (s ? s.name : ''); }
    return { kr: 'かんこくご', calc: '計算ダッシュ', speak: 'スピーキング', listen: 'リスニング', spell: 'スペル・シュート', plural: '複数形チャレンジ', kanji: '漢字よみ速攻', weak: '苦手つぶし', challenge: 'チャレンジ（上級）' }[kind] || (kind.startsWith('qa:') ? kind.slice(3) + ' 一問一答' : kind);
  }
  function quizSubject(kind) {
    if (kind === 'kr' || kind.startsWith('kr:')) return '韓国語';
    if (kind === 'calc') return '算数';
    if (kind === 'qa:都道府県') return '社会';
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
  // words を わたすと、その ことばだけで クイズにする（かんこくごの「きょうの レッスン」）
  function startQuiz(kind, short, words) {
    const qs = words ? shuffle(words).map(mkKr) : buildQuestions(kind, short);
    if (!qs.length) { toast('苦手リストは空っぽ！ すごい！'); return; }
    // 読み上げ：かんこくごの 問題は 韓国語の声で
    const sayQ = (q, slow) => (q.lang === 'ko' ? sayKo(q.say, slow) : sayEn(q.say, slow));
    const names = { [kind]: quizName(kind) };
    const CLOCK = kind === 'challenge' ? 15 : SHOT_CLOCK;
    const st = { i: 0, answered: 0, ok: 0, combo: 0, maxCombo: 0, pts: 0, miss: [], timer: null, left: CLOCK, locked: false, ended: false, t0: Date.now(), star0: krMastered() };
    const isKrQuiz = kind === 'kr' || kind.startsWith('kr:');
    const el = document.createElement('div'); el.className = 'ov';
    el.style.background = 'radial-gradient(circle at 50% 30%, #3a1d5c, #0d0618)';
    el.innerHTML = `<div class="quiz">
      <div class="qhead"><button class="qclose" data-q="quit">✕ やめる</button><div class="qprog"><i></i></div><div class="combo"></div></div>
      <div class="qbody">
        ${kind === 'weak' ? '<div class="boss"><span class="boss-e">👾</span><span class="boss-bar"><i></i></span><span class="boss-hp"></span></div>' : ''}
        <div class="shotclock"><svg width="76" height="76"><circle cx="38" cy="38" r="33" stroke="#26324f" stroke-width="7" fill="none"/><circle class="ring" cx="38" cy="38" r="33" stroke="#ff5a5a" stroke-width="7" fill="none" stroke-linecap="round" stroke-dasharray="207.3" stroke-dashoffset="0"/></svg><b>24</b></div>
        <div class="qprompt"></div><div class="qmain"></div><div class="qsayw"></div><div class="qhint"></div>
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
      if (typeof HoopTTS !== 'undefined') HoopTTS.stopAll();
      st.locked = false; st.qt0 = Date.now();
      bossDraw();
      q$('.qprog i').style.width = (st.i / qs.length) * 100 + '%';
      q$('.qprompt').textContent = `${st.i + 1}/${qs.length} ・ ${q.prompt}`;
      q$('.qmain').innerHTML = q.main; q$('.qmain').classList.toggle('long', !!q.long);
      if (q.say && !q.noAuto) sayQ(q);
      q$('.qhint').textContent = q.hint || '';
      // 日本語の問題文の読み上げ（2026-12-20）: 一問一答だけ。押したときだけ読む（自動では読まない・時間は止めない）
      q$('.qsayw').innerHTML = q.type === 'qa' && !q.say && typeof HoopTTS !== 'undefined' && HoopTTS.canSpeak() ? '<button type="button" class="qsay" data-q="sayja">🔊 よむ</button>' : '';
      q$('.judge').textContent = ''; q$('.judge').className = 'judge';
      q$('.answer').textContent = '';
      const isText = !q.choices;
      q$('.qform').classList.toggle('hidden', !isText);
      q$('.choices').classList.toggle('hidden', isText);
      if (isText) { input.value = ''; input.focus(); }
      else q$('.choices').innerHTML = q.choices.map((c) => `<button class="choice${q.lang === 'ko' ? ' kr-ch' : ''}" data-c="${esc(c)}">${q.labels ? q.labels[c] : esc(c)}</button>`).join('');
      tick();
    }
    // 苦手つぶしは ボス戦：正解で ボスの HP が へる（見せ方だけ）
    function bossDraw(hit) {
      const b = q$('.boss'); if (!b) return;
      const left = qs.length - st.ok;
      b.querySelector('i').style.width = (left / qs.length) * 100 + '%';
      b.querySelector('.boss-hp').textContent = `HP ${left}`;
      if (hit) { b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
    }
    function setCombo() {
      const c = q$('.combo');
      c.textContent = st.combo >= FEVER_AT ? `🌈 FEVER ×${st.combo}` : st.combo >= 3 ? `🔥 ON FIRE ×${st.combo}` : st.combo > 0 ? `${st.combo} COMBO` : '';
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
      const j = q$('.judge');
      const wk = S.weak[q.type];
      if (q.type === 'calc' && q.lv && !q.retry) calcHit(res === 'ok');
      if (res === 'ok') {
        st.ok++; st.combo++; st.maxCombo = Math.max(st.maxCombo, st.combo);
        const p = q.retry ? 0 : 1; st.pts += p; // リベンジの正解は点に入れない（点の入り方は前と同じ）
        j.textContent = st.combo >= 3 ? `🔥 ${pick(SHOT_WORDS)}` : `NICE! +${p}`; j.className = 'judge ok';
        if (wk[q.key]) { wk[q.key]--; if (wk[q.key] <= 0) delete wk[q.key]; }
        sfx.combo(st.combo); if (st.combo >= 3) confetti(25);
        if (btn) btn.classList.add('ok');
        juiceHit(btn, st.combo, Date.now() - st.qt0);
        bossDraw(true);
        // リスニングは正解でも意味を見せる（聞いた英語と意味を結びつける）
        if (q.say) q$('.answer').innerHTML = listenLine(q);
        // かんこくご：答えが ばれるので 先に読まなかった問題は、正解のあとに 読む
        if (q.lang === 'ko' && q.noAuto) sayQ(q);
        if (q.type === 'kr') krHit(q.key, true);
        if (soft) q$('.answer').innerHTML += `<div class="rule">✅ ${esc(softNote(q.answer, val))}</div>`;
      } else {
        st.combo = 0;
        wk[q.key] = (wk[q.key] || 0) + 1;
        if (q.type === 'kr') krHit(q.key, false);
        if (q.type === 'calc') { const ks = Object.keys(wk); if (ks.length > 30) delete wk[ks[0]]; }
        if (!q.retry) st.miss.push(q);
        // リベンジ：5もんの ゲームでは、まちがえた 問題を さいごに もう1回 出す（答えを 見た あとなので できる → 苦手も その場で きえる）
        if (short && !q.retry && (st.retries = (st.retries || 0) + 1) <= 2) qs.push({ ...q, retry: true, prompt: '🔁 リベンジ！ ' + q.prompt, choices: q.choices ? shuffle(q.choices) : q.choices });
        j.textContent = res === 'time' ? '⏰ じかんぎれ！' : 'MISS…'; j.className = 'judge ng';
        const tip = ruleTip(q);
        q$('.answer').innerHTML = `正解：${esc(q.answer)}${listenLine(q)}${tip ? `<div class="rule">💡 ${esc(tip)}</div>` : ''}`;
        res === 'time' ? sfx.buzzer() : sfx.ng();
        if (btn) btn.classList.add('ng');
        buzz(60); q$('.qmain').classList.add('shake-x'); setTimeout(() => q$('.qmain') && q$('.qmain').classList.remove('shake-x'), 400);
        el.querySelectorAll('.choice').forEach((b) => { if (b.dataset.c === q.answer) b.classList.add('ok'); });
        // まちがえたら、ゆっくりもう一度読み上げる
        if (q.say) setTimeout(() => { if (!st.ended) sayQ(q, true); }, 600);
      }
      save();
      setCombo();
      // テンポよく 次へ（かんこくごは 音を 聞く時間だけ 待つ）
      const wait = res === 'ok' ? (q.lang === 'ko' ? 1150 : q.say ? 1800 : 550) : q.lang === 'ko' ? Math.max(2600, q.say.length * 250) : q.say ? 4200 : ruleTip(q) ? (q.type === 'calc' ? 5200 : 3200) : 1500;
      const adv = () => { if (st.ended || st.adv !== adv) return; st.adv = null; st.i++; if (st.i < qs.length) show(); else finish(false); };
      st.adv = adv; st.advAt = Date.now();
      setTimeout(adv, wait);
      if (res !== 'ok' && wait > 2000) q$('.answer').insertAdjacentHTML('beforeend', '<div class="tapnext">タップで つぎへ ▶</div>');
    }
    function finish(quit) {
      if (st.ended) return;
      st.ended = true;
      clearInterval(st.timer);
      el.classList.remove('fever'); // 結果は 読みやすい 背景で
      if (window.speechSynthesis) speechSynthesis.cancel();
      const n = quit ? st.answered : qs.length;
      if (quit && n === 0) { el.remove(); return; }
      const d = day();
      const perfect = !quit && n >= QUIZ_LEN && st.ok === n && !st.miss.length;
      let ticket = false;
      if (perfect) { st.pts += 2; if (d.perfect < 2) { d.perfect++; S.tickets++; ticket = true; } if (kind === 'challenge') d.cp = (d.cp || 0) + 1; }
      // 苦手つぶし：WEAK_BONUS_MIN 問以上を全問正解でチケット（1日1回。10問の全問正解チケットとは別枠）
      let weakTicket = false;
      if (kind === 'weak' && !quit && n >= WEAK_BONUS_MIN && st.ok === n && !d.wkt) { d.wkt = 1; S.tickets++; weakTicket = true; }
      const allOk = !quit && n > 0 && st.ok === n && !st.miss.length; // 見出し・コーチの ことば用（5もんで ぜんぶ せいかいも PERFECT。チケットの 判定には 使わない）
      const bossDown = kind === 'weak' && !quit && st.ok === qs.length;
      if (bossDown) S.boss = (S.boss || 0) + 1;
      // 5もんの ゲームは ベスト（10問の記録）に入れない
      if (kind !== 'weak' && !short) S.best[kind] = Math.max(S.best[kind] || 0, st.ok);
      markPlayed(kind, st.ok, st.maxCombo);
      const subject = quizSubject(kind);
      const sec = Math.round((Date.now() - st.t0) / 1000);
      const info = { kind, n, ok: st.ok, maxCombo: st.maxCombo, miss: st.miss.map((q) => q.key), sec, quit: quit || undefined, weakBonus: weakTicket || undefined, short: short || undefined, retry: st.retries ? Math.min(2, st.retries) : undefined };
      const r = st.pts > 0 ? addPoints(st.pts, 'quiz', names[kind], subject, info) : null;
      if (!r) { save(); logEvent('quiz', names[kind], subject, 0, info); }
      const tips = [...new Set(st.miss.map(ruleTip).filter(Boolean))];
      const tot = st.pts + (r && r.tipoff ? 1 : 0);
      if (perfect || allOk) { sfx.fanfare(); confetti(220); emojiRain(['🌈', '💯', '⭐', '💖'], 28); } else if (st.ok >= n * 0.7) { sfx.coin(); confetti(80); } else sfx.tap();
      el.querySelector('.quiz').innerHTML = `<div class="qbody result">
        <div style="font-family:var(--display);font-weight:800;font-size:18px">${esc(kindLabel(kind))}</div>
        ${resultStars(st.ok, n)}
        <div class="big"><span class="count-up" data-n="${st.ok}">0</span><span style="font-size:28px">/${n}</span></div>
        <div class="lvup-title ${perfect || allOk ? 'rainbow' : ''}" style="font-size:${perfect || allOk ? 40 : 30}px">${bossDown ? 'BOSS DOWN!!' : kind === 'weak' ? `👾 あと HP ${qs.length - st.ok}` : perfect || allOk ? 'PERFECT!!' : st.ok >= n * 0.7 ? 'GREAT!' : 'NICE TRY!'}</div>
        <div class="shot-pts" style="opacity:1">+${tot} PTS</div>
        ${st.maxCombo >= 3 ? `<div class="note">最大 ${st.maxCombo} 連続正解 🔥</div>` : ''}
        ${ticket ? '<div class="newtag">全問正解ボーナス 🎟️ +1</div>' : ''}
        ${weakTicket ? '<div class="newtag">🎯 苦手つぶしボーナス 🎟️ +1</div>' : ''}
        ${isKrQuiz && krMastered() > st.star0 ? `<div class="reward-big">⭐ おぼえた ことば +${krMastered() - st.star0}！（ぜんぶで ${krMastered()}こ）</div>` : ''}
        ${isKrQuiz && krGoalNote() ? `<div class="newtag">${krGoalNote()}</div>` : ''}
        ${isKrQuiz && krMastered() === st.star0 && krAlmost().length ? `<div class="note">⭐ あと1回 せいかいで おぼえる ことばが ${krAlmost().length}こ。「もう1回」で ★ に しよう！</div>` : ''}
        ${perfect && kind === 'challenge' && (d.cp || 0) <= ALLOWANCE.perfectPerDay ? `<div class="reward-big">💰 チャレンジ全問正解！ おこづかい +${ALLOWANCE.perfect}円</div>` : ''}
        ${st.miss.length ? `<ul>${st.miss.map((q) => `<li>${q.type === 'kr' ? q.missHtml : ['kanji', 'qa', 'hkanji', 'past', 'third', 'listen', 'calc'].includes(q.type) ? esc(q.key) + ' → ' + esc(q.answer) : esc(q.answer)}</li>`).join('')}</ul><div class="note">${kind === 'kr' || kind.startsWith('kr:') ? '↑ カードで さがして、声に出して 読んでみよう 📇（次の クイズにも 出るよ）' : '↑ 紙に3回書いて覚えよう ✍️（苦手つぶしにも出るよ）'}</div>` : ''}
        ${coachQuizLine(perfect || allOk, st.ok, n)}
        ${tips.length ? `<div class="rulebox"><b>💡 ルールのおさらい</b>${tips.map((t) => `<div>・${esc(t)}</div>`).join('')}</div>` : ''}
        ${paperNudge()}
        ${short && !words ? (S.tickets > 0 ? '<button class="bigbtn gacha" data-q="gacha">つぎは ③ ガチャ！ 🎁</button>' : '<button class="btn big" style="width:100%;margin-top:12px" data-q="home">ホームへ もどる</button>') : ''}
        <div class="row" style="width:100%;margin-top:14px"><button class="btn ghost" style="flex:1" data-q="again">${short ? `もう${SHORT_LEN}もん` : 'もう1回'}</button><button class="btn" style="flex:1" data-q="close">とじる</button></div>
      </div>`;
      countUp(el.querySelector('.count-up'), st.ok);
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-q]'); if (!a) return;
        el.remove();
        if (r) await afterEffects(r); else render();
        if (a.dataset.q === 'again') startQuiz(kind, short, words);
        else if (a.dataset.q === 'gacha' || a.dataset.q === 'home') { tab = a.dataset.q; render(); scrollTo(0, 0); }
      });
    }
    el.addEventListener('click', (e) => {
      const sj = e.target.closest('[data-q="sayja"]'); if (sj) { const tx = q$('.qmain').textContent; sj.disabled = true; HoopTTS.sayJa(tx, { voice: 'yamato' }).catch(() => 'none').then(() => { sj.disabled = false; }); return; }
      const lb = e.target.closest('[data-listen]'); if (lb) { const q = qs[st.i]; if (q && q.say) sayQ(q, lb.dataset.listen === 'slow'); return; }
      const c = e.target.closest('.choice'); if (c && !st.locked) { answer(c.dataset.c, c); return; }
      // まちがえた あとの 待ち時間は、画面を タップすると すぐ 次へ
      if (st.locked && st.adv && !st.ended && el.querySelector('.tapnext') && Date.now() - st.advAt > 700 && !e.target.closest('button:not(.choice)')) { st.adv(); return; }
      const qz = e.target.closest('[data-q="quit"]');
      if (qz) { if (confirm('やめる？（ここまでの正解は得点になるよ）')) finish(true); }
    });
    q$('.qform').addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim()) answer(input.value); });
    sfx.buzzer();
    show();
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
  let koVoice = null; let voicesKnown = false; // 端末の 声の一覧が 読めたか（読めない間は「声あり」と考える）
  function pickVoice() {
    if (!window.speechSynthesis) return;
    const vs = speechSynthesis.getVoices();
    enVoice = vs.find((v) => /^en[-_]US/i.test(v.lang) && /Samantha|Ava|Allison|Google US/i.test(v.name)) || vs.find((v) => /^en[-_]US/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
    koVoice = vs.find((v) => /^ko/i.test(v.lang)) || null;
    voicesKnown = vs.length > 0;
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
  // 韓国語の読み上げ（端末の 韓国語の声。入っていない端末では 音が出ない → krNoVoice で画面に案内する）
  const krNoVoice = () => !window.speechSynthesis || (voicesKnown && !koVoice);
  function sayKo(text, slow) {
    return new Promise((res) => {
      if (!window.speechSynthesis) { res(); return; }
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR'; if (koVoice) u.voice = koVoice; u.rate = slow ? 0.55 : typeof SPEECH_RATE === 'number' ? SPEECH_RATE : 0.9;
      const to = setTimeout(res, 9000);
      u.onend = u.onerror = () => { clearTimeout(to); res(); };
      speechSynthesis.speak(u);
    });
  }
  // 英語を1回聞き取る（lang を わたすと その言語で）。もう一度ボタンを押す・黙る・9秒たつ のどれかで終わる
  let spkRec = null;
  function hearEnglish(onInterim, lang = 'en-US') {
    return new Promise((res) => {
      let r;
      try { r = new SpeechRec(); } catch (e) { res({ alts: [], error: 'init' }); return; }
      r.lang = lang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 3;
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
    const sent = sampleItems(SPEAK_SENTENCES.map((w) => ({ en: w[0], ja: w[1] })), SPEAK_PLAN.filter((m) => m !== 'talk').length, 'speak', (x) => x.en);
    const talk = sampleItems(SPEAK_TALK.map((w) => ({ q: w[0], ja: w[1], tpl: w[2], ex: w[3] })), SPEAK_PLAN.filter((m) => m === 'talk').length, 'speak', (x) => x.q);
    let si = 0, ti = 0;
    return SPEAK_PLAN.map((mode) => (mode === 'talk' ? { mode, key: talk[ti].q, ...talk[ti++] } : { mode, key: sent[si].en, ...sent[si++] })).map((x) => ({ ...x, weak: !!wk[x.key] }));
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

  // ---------- かんこくご スタジオ（本人の IVE ハングル単語カードと 色で つながる。聞く → クイズ → 声に出す） ----------
  // おこづかいの 計算には 入らない（基本ミッションに しない）。点は ほかの ゲームと おなじ 1問 1P、全問正解の 🎟️ も おなじ 上限（1日2回）の中
  // まちがえた ことばは このスタジオの クイズにだけ 出す（学校の「苦手つぶし」に まざらないように）
  const KR_ALL = KR_STAGES.flatMap((s) => s.words.map(([ko, kana, ja, o]) => ({ ko, kana, ja, st: s.id, key: s.id === 'abc' ? 'abc:' + ko : ko, ...(o || {}) })));
  const KR_BY_KEY = Object.fromEntries(KR_ALL.map((w) => [w.key, w]));
  const KR_WORDS = KR_ALL.filter((w) => w.st !== 'abc'); // 「おぼえた ことば」に 数えるのは ハングルの 文字以外
  const KR_WOD_STAGES = ['hello', 'idol', 'food', 'taste', 'drink', 'color']; // 「きょうの かんこくご」に 出す ステージ
  const krStageById = (id) => KR_STAGES.find((s) => s.id === id);
  const krWordsOf = (id) => KR_ALL.filter((w) => w.st === id);
  const krN = (w) => S.kr.w[w.key] || 0;
  const krKnown = (w) => krN(w) >= KR_MASTER;
  const krMastered = () => KR_WORDS.filter(krKnown).length;
  const krAlmost = () => KR_WORDS.filter((w) => krN(w) === 1); // あと1回 正解で「おぼえた」に なる ことば
  const krProgress = (id) => { const ws = krWordsOf(id); return { done: ws.filter(krKnown).length, total: ws.length }; };
  const krPct = (a, b) => (b ? Math.min(100, (a / b) * 100) : 100);
  const krSizeCls = (ko) => (ko.length > 9 ? ' xl' : ko.length > 5 ? ' lg' : '');
  const krToday = () => { const p = KR_WORDS.filter((w) => KR_WOD_STAGES.includes(w.st)); return p[dayNum() % p.length]; };
  function krLevel() { const n = krMastered(); let i = 0; KR_LEVELS.forEach((l, j) => { if (n >= l[0]) i = j; }); return { n, i, l: KR_LEVELS[i], nx: KR_LEVELS[i + 1] }; }
  // いまの ステージ＝順番に見て、まだ おぼえていない ことばが ある 最初の ステージ（ハングルの ひみつは 別あつかい）
  function krCurrentStage() { return KR_STAGES.find((s) => s.id !== 'abc' && krProgress(s.id).done < krProgress(s.id).total) || KR_STAGES[KR_STAGES.length - 1]; }
  function krHit(key, ok) { const w = KR_BY_KEY[key]; if (!w) return; const n = krN(w); S.kr.w[key] = ok ? Math.min(3, n + 1) : Math.max(0, n - 1); }
  // ステージを えらばない時の ことば＝さわった ことば＋いまの ステージ（10こに 足りなければ 次の ステージも）
  function krPool() {
    const set = new Set(KR_WORDS.filter((w) => S.kr.w[w.key] != null));
    const order = KR_STAGES.filter((s) => s.id !== 'abc');
    for (let i = Math.max(0, order.indexOf(krCurrentStage())); i < order.length && (i === order.indexOf(krCurrentStage()) || set.size < QUIZ_LEN); i++) krWordsOf(order[i].id).forEach((w) => set.add(w));
    return [...set];
  }
  // きょうの レッスン：いまの ステージで まだ おぼえていない ことばを 5こ（カードで 見て → クイズ）
  function krLessonWords() {
    const order = KR_STAGES.filter((s) => s.id !== 'abc');
    const out = [];
    for (let i = order.indexOf(krCurrentStage()); i < order.length && out.length < SHORT_LEN; i++) {
      krWordsOf(order[i].id).filter((w) => !krKnown(w)).sort((a, b) => krN(a) - krN(b)).forEach((w) => { if (out.length < SHORT_LEN) out.push(w); });
    }
    return out.length ? out : shuffle(KR_WORDS).slice(0, SHORT_LEN);
  }
  // ---------- クイズの 問題（おぼえるほど むずかしくなる：カタカナつきで 意味 → 聞いて 意味・読み方 → 日本語から ハングル） ----------
  // 同じ意味で、どちらを選んでも正解になってしまう組。いっしょに選択肢に出さない
  const KR_SAME = [['맛있다', '맛있어요!'], ['감사합니다', '고마워요'], ['미안합니다', '죄송합니다'], ['안녕히 가세요', '잘 가세요'], ['사랑해요', '좋아해요']];
  const krClash = (a, b) => KR_SAME.some((p) => p.includes(a) && p.includes(b));
  function mkKr(w) {
    const n = krN(w);
    let mode = w.st === 'abc' ? 'read' : n <= 0 ? 'see' : pick(n === 1 ? ['hear', 'read', 'see'] : ['ja2ko', 'hear', 'read']);
    if (mode === 'hear' && krNoVoice()) mode = 'read';
    const same = krWordsOf(w.st).filter((x) => x.key !== w.key && !krClash(x.ko, w.ko));
    const pool = same.length >= 3 ? same : KR_WORDS.filter((x) => x.key !== w.key);
    const big = `<div class="kr kr-q${krSizeCls(w.ko)}">${esc(w.ko)}</div>`;
    const mini = '<button class="kr-mini" data-listen="1" aria-label="聞く">🔊</button>';
    const base = { type: 'kr', lang: 'ko', key: w.key, sub: '韓国語', say: w.ko, ja: w.ja && w.ja !== w.kana ? `${w.kana}・${w.ja}` : w.kana, missHtml: `<span class="kr">${esc(w.ko)}</span>（${esc(w.kana)}）${w.ja && w.ja !== w.kana ? ' → ' + esc(w.ja) : ''}` };
    const uniq = (a) => [...new Set(a)];
    if (mode === 'read') return { ...base, prompt: 'どう 読む？', noAuto: true, main: big, answer: w.kana, choices: choicesFor(w.kana, uniq(pool.map((x) => x.kana))) };
    if (mode === 'ja2ko') {
      const choices = choicesFor(w.ko, uniq(pool.map((x) => x.ko)));
      const labels = Object.fromEntries(choices.map((c) => [c, `<span class="kr">${esc(c)}</span>`]));
      return { ...base, prompt: 'かんこくごで なんと いう？', noAuto: true, main: esc(w.ja), long: true, answer: w.ko, choices, labels };
    }
    const choices = choicesFor(w.ja, uniq(pool.map((x) => x.ja)));
    if (mode === 'hear') return { ...base, prompt: '聞いて、いみは？', main: listenMain(), long: true, answer: w.ja, choices };
    return { ...base, prompt: 'いみは？', main: `${big}${w.kana !== w.ja ? `<div class="kr-kana">${esc(w.kana)}</div>` : ''}${mini}`, answer: w.ja, choices };
  }
  function buildKr(kind, short) {
    const id = kind.startsWith('kr:') ? kind.slice(3) : '';
    const pool = id ? krWordsOf(id) : krPool();
    return sampleItems(pool, Math.min(short ? SHORT_LEN : QUIZ_LEN, pool.length), 'kr', (w) => w.key, short ? 1 : 3).map(mkKr);
  }

  // ---------- 画面 ----------
  let krStage = null; // null＝スタジオの トップ。ステージの id／'name'／'letter'
  const krB = { c: 0, v: 0, f: 0 }; // ハングルブロックで えらんでいる 番号
  const krLt = { to: 0, off: {} }; // ファンレターの あて名（-1 は みんな）と 使わない 文
  let krReadTok = 0;
  function krStopReading() { krReadTok++; if (window.speechSynthesis) speechSynthesis.cancel(); }
  // つぎの ふしめ（レベルアップ）まで あと3こ いないの 時だけ 出す（2026-11-10・表示だけ）
  function krGoalNote() {
    const { n, nx } = krLevel(); if (!nx || nx[0] - n > 3) return '';
    return `🎯 あと${nx[0] - n}こで ${nx[0]}こ たっせい！`;
  }
  function krHomeCard() {
    const w = krToday(); const goal = krGoalNote();
    return `<div class="kr-home"><button class="kr-home-m" data-tab="korean"><small><b class="ti-kr">한</b> きょうの かんこくご</small><b class="kr${krSizeCls(w.ko)}">${esc(w.ko)}</b><span>${esc(w.kana)}${w.ja !== w.kana ? ` ＝ ${esc(w.ja)}` : ''}</span><em>${goal ? `${goal}${krAlmost().length ? ` ⭐ あと1回で ★ が ${krAlmost().length}こ` : ''} ›` : krAlmost().length ? `⭐ あと1回で ★ が ${krAlmost().length}こ ›` : 'かんこくご スタジオへ ›'}</em></button>
      <button class="kr-say" data-act="krsay" data-ko="${esc(w.ko)}" aria-label="聞く">🔊</button></div>`;
  }
  // 端末に 韓国語の声が ない時の 案内（カタカナは いつでも 見られる）
  function krVoiceNote() {
    if (!krNoVoice()) return '';
    return '<div class="kr-warn">🔇 この スマホには かんこくごの 声が 入っていないみたい。おうちの人に たのんで、スマホの 設定で 韓国語の 音声を 入れてもらうと 聞けるよ（カタカナは いつでも 見られるよ）</div>';
  }
  function krIntro() {
    S.kr.intro = 1; save();
    sfx.fanfare(); confetti(100);
    return overlay(`<div class="tut wn"><div class="tut-step">안녕하세요！</div><div class="tut-e"><b class="ti-kr big">한</b></div><div class="tut-t">かんこくご スタジオ</div>
      <div class="tut-b"><b>① IVE の カードを 用意！</b><br>ステージと カードは おなじ 色だよ<br><b>② スワイプして クイズ！</b><br>⚡ ラッシュは 30びょうの しょうぶ<br><b>③ カードを 声に出して 読む！</b><br>カードタイムは 1日1回 <b>+2P</b></div></div>`, { lockMs: 800 });
  }
  function viewKorean() {
    if (krStage === 'name') return viewKrName();
    if (krStage === 'letter') return viewKrLetter();
    if (krStage) return viewKrStage(krStage);
    const { n, l, nx } = krLevel();
    const w = krToday(); const d = S.days[todayStr()] || {}; const cur = krCurrentStage();
    const stage = (s) => { const p = krProgress(s.id); const hit = s.id === cur.id;
      return `<button class="kr-st ${hit ? 'now' : ''} ${S.kr.clear[s.id] ? 'clear' : ''}" data-act="krstage" data-id="${s.id}" style="--c:${s.color}"><span class="kr-st-e">${s.e}</span><span class="kr-st-n">${esc(s.name)}</span><span class="kr-st-p">${S.kr.clear[s.id] ? '🏅 ' : ''}${p.done}/${p.total}${hit ? ' ・ いまここ' : ''}</span><span class="xpbar"><i style="width:${krPct(p.done, p.total)}%"></i></span></button>`; };
    const fun = (act, e, nm, desc, sub) => `<button class="tile gc-kr" data-act="${act}"><span class="t-e">${e}</span><span class="t-n">${nm}</span><span class="t-d">${desc}</span><span class="t-b">${sub || ''}</span></button>`;
    return header() + `
      <div class="pg-h">かんこくご</div>
      <div class="pg-s">IVE の カードと いっしょに れんしゅう！</div>
      <div class="kr-lv"><span class="kr-lv-e">${l[3]}</span><span class="kr-lv-t"><b class="kr">${esc(l[1])}</b> <small>${esc(l[2])}</small><span class="xpbar"><i style="width:${nx ? krPct(n - l[0], nx[0] - l[0]) : 100}%"></i></span><small>おぼえた ことば <b>${n}</b>/${KR_WORDS.length}${nx ? ` ・ つぎの レベルまで あと ${nx[0] - n}こ` : ''}</small>${krGoalNote() ? `<small class="kr-goal">${krGoalNote()} レベルアップ！</small>` : ''}</span></div>
      ${krVoiceNote()}
      ${krAlmost().length ? `<button class="bigbtn star" data-act="kralmost">⭐ あと1回で おぼえる！<small>${krAlmost().length}こ あるよ。クイズで ★ に しよう</small></button>` : ''}
      <button class="bigbtn kr" data-act="krlesson">▶ きょうの レッスン<small>${cur.e} ${esc(cur.name)} ・ スワイプで ${SHORT_LEN}こ 見て クイズ</small></button>
      <button class="bigbtn rush" data-act="krrush">⚡ 30びょう ラッシュ<small>2択を どんどん！ ${S.kr.rushBest ? `ベスト ${S.kr.rushBest}問` : 'どこまで いける？'}</small></button>
      ${d.krc ? '<div class="kr-ct done"><span>📇</span><span><b>カードタイム クリア！ ✓</b><small>あしたも 1まい えらんでね</small></span></div>'
        : '<button class="kr-ct" data-act="krcardtime"><span>📇</span><span><b>カードタイム</b><small>ほんものの カードを 1まい えらんで、3回 声に出して 読んだら おす</small></span><em>+2P</em></button>'}
      ${S.kr.name ? '' : '<button class="kr-ct" data-act="krnameopen"><span>🏷️</span><span><b>じぶんの なまえを ハングルに！</b><small>まだ やってないよ。ひらがなを 入れるだけ</small></span></button>'}
      <div class="kr-word"><small>きょうの ことば</small><b class="kr${krSizeCls(w.ko)}">${esc(w.ko)}</b><span>${esc(w.kana)}${w.ja !== w.kana ? ` ＝ ${esc(w.ja)}` : ''}</span><button class="kr-say" data-act="krsay" data-ko="${esc(w.ko)}" aria-label="聞く">🔊</button></div>
      <div class="sec-title"><h2>ステージ</h2><span>カードと おなじ 色だよ</span></div>
      <div class="kr-map">${KR_STAGES.map(stage).join('')}</div>
      <div class="sec-title"><h2>おたのしみ</h2></div>
      <div class="tiles">
        ${fun('krnameopen', '🏷️', 'なまえメーカー', 'じぶんの なまえを ハングルに', S.kr.name ? `<span class="kr">${esc(S.kr.name)}</span>` : 'NEW')}
        ${fun('krletteropen', '💌', 'ファンレター', 'かんこくごで お手紙を 作る', S.kr.letter ? `${S.kr.letter}まい 作った` : 'NEW')}
        ${fun('krmatch', '🃏', 'カードあわせ', 'ハングルと いみを あわせる', S.kr.matchBest ? `ベスト ${S.kr.matchBest}びょう` : 'NEW')}
        ${fun('krspeak', '🗣️', 'まねっこ', '聞いて、まねして 言う', '')}
      </div>`;
  }
  function krRow(w) {
    return `<button class="kr-row" data-act="krsay" data-ko="${esc(w.ko)}"><span class="kr-row-m ${krKnown(w) ? 'on' : ''}">${krKnown(w) ? '★' : krN(w) > 0 ? '☆' : '・'}</span><span class="kr-row-t"><b class="kr">${esc(w.ko)}</b><small>${esc(w.kana)}${w.ja && w.ja !== w.kana ? ` ＝ ${esc(w.ja)}` : ''}${w.b ? ' ✨' : ''}</small>${w.n ? `<small class="kr-n">💡 ${esc(w.n)}</small>` : ''}</span><span class="kr-row-s">🔊</span></button>`;
  }
  function viewKrStage(id) {
    const s = krStageById(id); const p = krProgress(id);
    return header() + `
      <div class="sec-title"><h2>${s.e} ${esc(s.name)}</h2><button class="btn ghost" data-act="krback">← もどる</button></div>
      <div class="kr-hint" style="--c:${s.color}"><i></i><span>${esc(s.card)}</span></div>
      <div class="kr-prog"><span class="xpbar"><i style="width:${krPct(p.done, p.total)}%"></i></span><small>おぼえた ${p.done}/${p.total}${S.kr.clear[id] ? ' 🏅 クリア！' : ''}</small></div>
      ${id === 'abc' ? krBuilder() : ''}
      <div class="kr-acts">
        <button class="kr-act main" data-act="krcards" data-id="${id}"><span>📖</span>カードで おぼえる</button>
        <button class="kr-act main" data-act="krquiz" data-id="${id}"><span>❓</span>クイズ</button>
        ${id === 'abc' ? '' : `<button class="kr-act" data-act="krspeak" data-id="${id}"><span>🗣️</span>まねっこ</button>`}
        <button class="kr-act" data-act="krmatch" data-id="${id}"><span>🃏</span>カードあわせ</button>
      </div>
      <p class="note kr-legend">★ おぼえた　☆ もう少し　✨ カードに ない ボーナス　タップで 聞けるよ</p>
      <div class="kr-list">${krWordsOf(id).map(krRow).join('')}</div>`;
  }
  // ハングルブロック：子音＋母音（＋下の文字）で 1文字できる。文字コードは ルールどおりに 計算する
  function krSyllable() {
    const c = KR_CONS[krB.c]; const v = KR_VOWELS[krB.v]; const f = KR_FINALS[krB.f];
    return { ch: String.fromCharCode(0xac00 + (c[1] * 21 + v[1]) * 28 + f[1]), kana: KR_KANA_ROW[c[2]][v[2]] + f[2] };
  }
  function krBuilder() {
    const { ch, kana } = krSyllable();
    const keys = (arr, g) => arr.map((x, i) => `<button class="kr-key ${krB[g] === i ? 'on' : ''}" data-act="krb" data-g="${g}" data-i="${i}"><b class="kr">${x[0]}</b><small>${g === 'f' ? '' : esc(x[3] || x[2]) || 'なし'}</small></button>`).join('');
    return `<div class="kr-build">
      <div class="kr-build-out"><button class="kr-say" data-act="krsay" data-ko="${ch}" aria-label="聞く">🔊</button><b class="kr">${ch}</b><span>${esc(kana)}</span></div>
      <p class="note">ボタンを おすと 文字が できるよ。<b>가</b> ＝ ㄱ（k）＋ ㅏ（a）。下に ㄴ を つけると <b>간</b>（カン）</p>
      <div class="kr-bk"><small>① 子音（しいん）</small><div class="kr-keys">${keys(KR_CONS, 'c')}</div></div>
      <div class="kr-bk"><small>② 母音（ぼいん）</small><div class="kr-keys">${keys(KR_VOWELS, 'v')}</div></div>
      <div class="kr-bk"><small>③ 下の 文字（パッチム）</small><div class="kr-keys">${keys(KR_FINALS, 'f')}</div></div>
    </div>`;
  }
  // ---------- なまえメーカー：かな → ハングル ----------
  const krHira = (s) => String(s).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const krKata = (s) => String(s).replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  const krHasFinal = (s) => (s.charCodeAt(s.length - 1) - 0xac00) % 28 !== 0;
  // 「〜です」の 読み（下の文字が ある 名前は 이에요。ン・ッは つなげて 読む）
  const krMeKana = (kata, fin) => (!fin ? kata + 'エヨ' : kata.endsWith('ン') ? kata.slice(0, -1) + 'ニエヨ' : kata.endsWith('ッ') ? kata.slice(0, -1) + 'シエヨ' : kata + 'イエヨ');
  const KR_ROW = { u: 'うくすつぬふむゆるぐずづぶぷゅ', o: 'おこそとのほもよろをごぞどぼぽょ', i: 'いきしちにひみりぎじぢびぴ' };
  const krRowOf = (c) => Object.keys(KR_ROW).find((k) => KR_ROW[k].includes(c)) || '';
  // 長音は 書かない（韓国の 外来語表記法）：ゆうな→유나、こうた→고타、おおの→오노、にいな→니나。れい・あおい・みう は そのまま
  const krDropLong = (s) => [...s].filter((c, i, a) => { const r = krRowOf(a[i - 1] || ''); return !((c === 'う' && (r === 'u' || r === 'o')) || (c === 'お' && r === 'o') || (c === 'い' && r === 'i')); }).join('');
  // 空白で 区切った ことばは、それぞれ「ことばの はじめ」として 変換する
  function krFromKana(src) {
    const parts = krHira(src).replace(/[・ー－]/g, '').split(/[\s　]+/).filter(Boolean).map(krOneWord);
    return !parts.length || parts.includes(null) ? null : parts.join(' ');
  }
  function krOneWord(w) {
    const s = krDropLong(w);
    let out = '';
    for (let i = 0; i < s.length; ) {
      if (s[i] === 'ん' || s[i] === 'っ') {
        // 前の 文字の 下に つける（ん＝ㄴ、っ＝ㅅ）。いちばん前なら とばす
        if (out && !krHasFinal(out)) out = out.slice(0, -1) + String.fromCharCode(out.charCodeAt(out.length - 1) + (s[i] === 'ん' ? 4 : 19));
        i++; continue;
      }
      const key = KR_KANA[s.slice(i, i + 2)] ? s.slice(i, i + 2) : s[i];
      const v = KR_KANA[key];
      if (!v) return null; // 漢字や アルファベットなど
      out += Array.isArray(v) ? v[out ? 1 : 0] : v;
      i += key.length;
    }
    return out || null;
  }
  function viewKrName() {
    const nm = S.kr.name; const kata = krKata(S.kr.nameKana);
    return header() + `
      <div class="sec-title"><h2>🏷️ なまえメーカー</h2><button class="btn ghost" data-act="krback">← もどる</button></div>
      <div class="kr-box"><p class="note" style="margin-top:0">なまえを <b>ひらがな</b>か <b>カタカナ</b>で 入れてね</p>
        <div class="kr-namein"><input class="inp" id="krnamein" maxlength="12" autocomplete="off" placeholder="れい：さくら" value="${esc(S.kr.nameKana || (krFromKana(S.nick) ? S.nick : ''))}"><button class="btn" data-act="krnamego">ハングルに！</button></div></div>
      ${nm ? `<div class="kr-namecard"><small>わたしの なまえは</small><b class="kr">${esc(nm)}</b><span>${esc(kata)}</span><button class="kr-say" data-act="krsay" data-ko="${esc(nm)}" aria-label="聞く">🔊</button>
        <div class="kr-me"><b class="kr">저는 ${esc(nm)}${krHasFinal(nm) ? '이에요' : '예요'}.</b><small>チョヌン ${esc(krMeKana(kata, krHasFinal(nm)))} ＝ わたしは ${esc(kata)}です</small><button class="kr-say sm" data-act="krsay" data-ko="저는 ${esc(nm)}${krHasFinal(nm) ? '이에요' : '예요'}." aria-label="聞く">🔊</button></div></div>
        <button class="bigbtn kr" data-act="krletteropen">💌 ファンレターを 作る</button>` : ''}
      <p class="note">おうちの人や 友だちの なまえでも ためしてみてね。最後に 作った なまえが ファンレターに 入るよ。</p>`;
  }
  // ---------- ファンレター ----------
  function krLetterLines() {
    const nm = S.kr.name; const kata = krKata(S.kr.nameKana); const fin = krHasFinal(nm); const m = KR_MEMBERS[krLt.to];
    const v = { to: m ? `${m[0]} 언니,` : '아이브 언니들,', toK: m ? `${m[1]} オンニ` : 'アイブ オンニドゥル', toJ: m ? `${m[1]} お姉さん` : 'IVE の お姉さんたち', me: nm + (fin ? '이에요' : '예요'), meK: krMeKana(kata, fin), meJ: kata };
    return KR_LETTER.map((l, i) => ({ i, ko: fillLine(l[0], v), kana: fillLine(l[1], v), ja: fillLine(l[2], v) }));
  }
  function viewKrLetter() {
    const back = '<button class="btn ghost" data-act="krback">← もどる</button>';
    if (!S.kr.name) return header() + `<div class="sec-title"><h2>💌 ファンレター</h2>${back}</div><div class="kr-box">さいしょに じぶんの なまえを ハングルに しよう！<button class="btn big" style="margin-top:12px" data-act="krnameopen">🏷️ なまえメーカーへ</button></div>`;
    const who = [[-1, 'みんな'], ...KR_MEMBERS.map((m, i) => [i, m[1]])];
    const lines = krLetterLines();
    return header() + `
      <div class="sec-title"><h2>💌 ファンレター</h2>${back}</div>
      <div class="kr-chips">${who.map(([i, n]) => `<button class="kr-chip ${krLt.to === i ? 'on' : ''}" data-act="krto" data-i="${i}">${esc(n)}</button>`).join('')}</div>
      <p class="note">✓ を はずすと その文を 入れないよ。だれに 書くか えらんでね</p>
      <div class="kr-paper">${lines.map((l) => `<div class="kr-pl ${krLt.off[l.i] ? 'off' : ''}"><button class="kr-tick" data-act="krline" data-i="${l.i}" aria-label="この文を 入れる">${krLt.off[l.i] ? '' : '✓'}</button><div class="kr-pl-t"><b class="kr">${esc(l.ko)}</b><small>${esc(l.kana)}</small><small>${esc(l.ja)}</small></div><button class="kr-say sm" data-act="krsay" data-ko="${esc(l.ko)}" aria-label="聞く">🔊</button></div>`).join('')}</div>
      <button class="btn big" style="margin-top:12px" data-act="krread">🔊 ぜんぶ 読む</button>
      <button class="bigbtn kr" data-act="krdone">✍️ 紙に 書き写したら おす！<small>おうちの人に 見せてね</small></button>
      <p class="note">本当に 送りたくなったら、おうちの人と いっしょに やろうね。</p>`;
  }
  // ---------- カードで おぼえる（ショート動画みたいに 上へ スワイプ。音は 自動で 流れる。💖 で おぼえた！） ----------
  const KR_REEL_BG = ['linear-gradient(160deg,#ff4fa3,#7c3aed)', 'linear-gradient(160deg,#22a6f0,#7c3aed)', 'linear-gradient(160deg,#ff8a3d,#ff3d7f)', 'linear-gradient(160deg,#10b98f,#2563eb)', 'linear-gradient(160deg,#a855f7,#ec4899)'];
  function startKrCards(words, then) {
    if (!words.length) return;
    const st = { seen: {}, liked: {}, ended: false, lastTap: 0 };
    const stageOf = (w) => krStageById(w.st);
    const el = document.createElement('div'); el.className = 'ov kr-reel-ov';
    el.innerHTML = `<div class="kr-reel">${words.map((w, i) => `<section class="kr-reel-c" data-i="${i}" style="background:${KR_REEL_BG[i % KR_REEL_BG.length]}">
        <div class="kr-reel-t"><b class="kr${krSizeCls(w.ko)}">${esc(w.ko)}</b><span class="kr-reel-k">${esc(w.kana)}</span>${w.ja && w.ja !== w.kana ? `<span class="kr-reel-j">${esc(w.ja)}</span>` : ''}${w.n ? `<small>💡 ${esc(w.n)}</small>` : ''}</div>
        <div class="kr-reel-side"><button data-k="like" data-i="${i}"><span class="kr-heart">🤍</span><small>おぼえた</small></button><button data-k="say" data-i="${i}"><span>🔊</span><small>聞く</small></button><button data-k="slow" data-i="${i}"><span>🐢</span><small>ゆっくり</small></button></div>
        <div class="kr-reel-foot"><i style="background:${stageOf(w).color}"></i>${esc(stageOf(w).name)} ・ ${i + 1}/${words.length}${w.b ? ' ・ ✨ボーナス' : ''}</div>
        ${i === 0 ? '<div class="kr-reel-up">⬆ 上へ スワイプ</div>' : ''}
      </section>`).join('')}
      <section class="kr-reel-c end" data-i="end"><div class="kr-reel-t"><span class="kr-reel-e">🎉</span><b class="kr-reel-done"></b><small>クイズで 正解すると「★ おぼえた」に なるよ</small><button class="bigbtn kr" data-k="quiz">❓ クイズに ちょうせん！</button><button class="btn ghost" style="width:100%;margin-top:10px" data-k="close">とじる</button></div></section>
    </div><button class="kr-reel-x" data-k="close" aria-label="とじる">✕</button>`;
    document.body.appendChild(el);
    const reel = el.querySelector('.kr-reel');
    const like = (i, x, y) => {
      const w = words[i]; if (!w) return;
      const h = el.querySelector(`[data-k="like"][data-i="${i}"] .kr-heart`);
      if (!st.liked[i]) { st.liked[i] = 1; S.kr.w[w.key] = Math.max(krN(w), 1); save(); h.textContent = '💖'; h.classList.add('on'); sfx.combo(Object.keys(st.liked).length); buzz(15); }
      const r = h.getBoundingClientRect();
      burst(x == null ? r.left + r.width / 2 : x, y == null ? r.top + r.height / 2 : y, ['💖', '💗', '✨'], 12);
    };
    const finish = () => {
      if (st.ended) return; st.ended = true;
      if (obs) obs.disconnect();
      if (window.speechSynthesis) speechSynthesis.cancel();
      save();
      const seen = Object.keys(st.seen).length;
      if (seen) logEvent('krcards', '韓国語カード', '韓国語', 0, { kind: 'krcards', n: words.length, seen, liked: Object.keys(st.liked).length });
    };
    // いま 画面に 出ている カードを 読み上げる
    const obs = 'IntersectionObserver' in window ? new IntersectionObserver((es) => {
      es.forEach((e) => {
        if (!e.isIntersecting || st.ended) return;
        const c = e.target; const key = c.dataset.i;
        c.classList.add('on');
        if (key === 'end') { el.querySelector('.kr-reel-done').textContent = `${Object.keys(st.seen).length}こ 見たよ！`; sfx.coin(); confetti(90); return; }
        st.seen[key] = 1;
        if (key === '0' && !st.first) { st.first = 1; return; }
        if (S.sound) sayKo(words[Number(key)].ko);
      });
    }, { root: reel, threshold: 0.6 }) : null;
    if (obs) el.querySelectorAll('.kr-reel-c').forEach((c) => obs.observe(c));
    else { el.querySelectorAll('.kr-reel-c').forEach((c) => c.classList.add('on')); st.seen[0] = 1; el.querySelector('.kr-reel-done').textContent = 'ぜんぶ 見たよ！'; }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (b) {
        const k = b.dataset.k; const i = Number(b.dataset.i);
        if (k === 'like') like(i);
        else if (k === 'say') sayKo(words[i].ko);
        else if (k === 'slow') sayKo(words[i].ko, true);
        else if (k === 'close') { finish(); el.remove(); render(); }
        else if (k === 'quiz') { finish(); el.remove(); render(); then(); }
        return;
      }
      // カードを 2回 タップでも 💖
      const c = e.target.closest('.kr-reel-c'); if (!c || c.dataset.i === 'end') return;
      const now = Date.now();
      if (now - st.lastTap < 320) like(Number(c.dataset.i), e.clientX, e.clientY);
      st.lastTap = now;
    });
    sfx.tap();
    // 最初の 1枚は タップの 直後に 読む（iPhone は さいしょの 音に タップが いる）
    st.seen[0] = 1; el.querySelector('.kr-reel-c').classList.add('on');
    if (S.sound) sayKo(words[0].ko);
  }
  // ---------- 30びょう ラッシュ：2択を どんどん。まちがえると 2びょう へる ----------
  // 点は 正解−まちがい（1回 10Pまで）。ポイントが つくのは ラッシュ全部で 1日2回まで（それ以降は 記録だけ）
  // まちがえた問題は 苦手リストに入る。2択なので、正解しても 苦手は消さない（韓国語は「見たことがある」に するだけ）
  const RUSH = { sec: 30, penalty: 2, maxPts: 10 };
  // カードあわせ・まねっこも すぐ終わるので、ポイントが つくのは それぞれ 1日2回まで（ポイントの ふえ方を ほかの ゲームと そろえる）
  const KR_POINT_ROUNDS = 2;
  function krRoundPts(field, pts) { const d = day(); d[field] = (d[field] || 0) + 1; return d[field] <= KR_POINT_ROUNDS ? pts : 0; }
  const RUSH_MODES = {
    calc: { e: '🧮', name: 'けいさん', subject: '算数' },
    pref: { e: '🗾', name: 'とどうふけん', subject: '社会' },
    en: { e: '🔤', name: 'えいご', subject: '英語' },
    kr: { e: '<b class="ti-kr">한</b>', name: 'かんこくご', subject: '韓国語' },
  };
  const rushModeIds = () => Object.keys(RUSH_MODES).filter((m) => m !== 'pref' || qaSubjects().includes('都道府県'));
  const rushBest = (m) => (m === 'kr' ? S.kr.rushBest : S.best['rush:' + m]) || 0;
  const rushTiles = () => rushModeIds().map((m) => `<button class="rush-tile" data-act="rush" data-mode="${m}"><span>${RUSH_MODES[m].e}</span><b>${RUSH_MODES[m].name}</b><small>${rushBest(m) ? `ベスト ${rushBest(m)}もん` : 'NEW'}</small></button>`).join('');
  function rushMenu() {
    if (document.querySelector('.ov')) return;
    sfx.tap();
    overlay(`<div class="tut"><div class="tut-e">⚡</div><div class="tut-t">${RUSH.sec}びょう ラッシュ</div><p class="note" style="text-align:center;margin:0 0 12px">2たくを どんどん！ まちがえると ${RUSH.penalty}びょう へるよ</p>
      <div class="rush-tiles">${rushTiles()}</div><button class="btn ghost" style="width:100%;margin-top:12px" data-rm="close">とじる</button></div>`, {
      closeOnTap: false, cls: 'solid',
      onMount: (el, close) => { el.addEventListener('click', (e) => { if (e.target.closest('[data-rm]')) { sfx.tap(); close(); } else if (e.target.closest('[data-act="rush"]')) close(); }); },
    });
  }
  // 苦手を ときどき まぜる
  function rushPick(list, kind, keyOf) { const wk = S.weak[kind] || {}; const weak = list.filter((x) => wk[keyOf(x)]); return weak.length && Math.random() < 0.4 ? pick(weak) : pick(list); }
  function rushItem(mode, pool) {
    if (mode === 'kr') {
      const w = rushPick(pool, 'kr', (x) => x.key);
      const others = shuffle(pool.filter((x) => x.st === w.st && x.ja !== w.ja && !krClash(x.ko, w.ko)));
      const other = (others[0] || pick(KR_WORDS.filter((x) => x.ja && x.ja !== w.ja))).ja;
      return { type: 'kr', key: w.key, w, lang: 'ko', say: w.ko, answer: w.ja, other, main: `<b class="kr${krSizeCls(w.ko)}">${esc(w.ko)}</b>${krN(w) === 0 && w.kana !== w.ja ? `<span>${esc(w.kana)}</span>` : ''}`, missHtml: `<span class="kr">${esc(w.ko)}</span>（${esc(w.kana)}）→ ${esc(w.ja)}` };
    }
    if (mode === 'en') {
      const w = rushPick(SPEAK_SENTENCES, 'listen', (x) => x[0]);
      return { type: 'listen', key: w[0], lang: 'en', say: w[0], answer: w[1], other: pick(SPEAK_SENTENCES.filter((x) => x[1] !== w[1]))[1], main: `<div class="rush-m long">${esc(w[0])}</div>`, missHtml: `${esc(w[0])} → ${esc(w[1])}` };
    }
    let q = null;
    if (mode === 'calc') {
      const wk = Object.keys(S.weak.calc || {});
      if (wk.length && Math.random() < 0.3) q = calcFromKey(pick(wk));
      if (!q) q = mkCalcLv();
    } else q = mkQa(rushPick(BANK.qa.filter((x) => x.s === '都道府県'), 'qa', (x) => x.q));
    const others = q.choices.filter((c) => c !== q.answer);
    return { type: q.type, key: q.key, lv: q.lv, answer: q.answer, other: others.length ? pick(others) : '—', main: `<div class="rush-m ${q.long ? 'long' : ''}">${q.main}</div>`, missHtml: `${esc(q.key)} → ${esc(q.answer)}` };
  }
  function startRush(mode) {
    if (!rushModeIds().includes(mode)) { toast('もんだいが 見つからなかったよ'); render(); return; }
    const M = RUSH_MODES[mode]; const isKr = mode === 'kr';
    const kind = isKr ? 'krrush' : 'rush:' + mode;
    let pool = null;
    if (isKr) { const all = krPool().filter((w) => w.ko.length <= 10 && w.ja); pool = all.length >= 4 ? all : KR_WORDS.filter((w) => w.ko.length <= 10 && w.ja); }
    const st = { ok: 0, miss: [], seen: new Map(), combo: 0, maxCombo: 0, ended: false, locked: false, end: Date.now() + RUSH.sec * 1000, t0: Date.now(), q: null, lastSec: 99, timer: null };
    const el = document.createElement('div'); el.className = 'ov rush';
    el.innerHTML = `<div class="quiz"><div class="qhead"><button class="qclose" data-u="quit">✕ やめる</button><div class="qprog rush-bar"><i></i></div><div class="combo rush-sc">0</div></div>
      <div class="qbody"><div class="rush-t"></div><div class="rush-q"></div><div class="rush-c"></div><div class="rush-cb"></div></div></div>`;
    document.body.appendChild(el);
    const q$ = (x) => el.querySelector(x);
    const sayIt = (q) => { if (S.sound && q.say) (q.lang === 'ko' ? sayKo : sayEn)(q.say); };
    function next() {
      let q; let tries = 0;
      do { q = rushItem(mode, pool); tries++; } while (st.q && q.key === st.q.key && tries < 6);
      st.q = q; st.locked = false;
      q$('.rush-q').innerHTML = q.main;
      q$('.rush-q').classList.remove('in'); void q$('.rush-q').offsetWidth; q$('.rush-q').classList.add('in');
      q$('.rush-c').innerHTML = shuffle([q.answer, q.other]).map((c) => `<button class="rush-b" data-u="a" data-c="${esc(c)}">${esc(c)}</button>`).join('');
      sayIt(q);
    }
    function pick1(val, b) {
      if (st.locked || st.ended) return;
      st.locked = true;
      const q = st.q;
      if (q.type === 'calc' && q.lv) calcHit(val === q.answer);
      if (val === q.answer) {
        st.ok++; st.combo++; st.maxCombo = Math.max(st.maxCombo, st.combo);
        // 韓国語は 2択なので「おぼえた」には しない（見たことがある に するだけ）
        if (isKr) { S.kr.w[q.key] = Math.max(krN(q.w), 1); st.seen.set(q.key, q.w); }
        b.classList.add('ok'); sfx.combo(st.combo); juiceHit(b, st.combo, 9999);
        el.classList.toggle('fever', st.combo >= FEVER_AT);
        q$('.rush-sc').textContent = st.ok;
        q$('.rush-cb').textContent = st.combo >= FEVER_AT ? `🌈 FEVER ×${st.combo}` : st.combo >= 2 ? `🔥 ${st.combo} COMBO` : '';
        setTimeout(() => { if (!st.ended) next(); }, 180);
      } else {
        st.combo = 0; st.miss.push(q); st.end -= RUSH.penalty * 1000;
        const wk = S.weak[q.type];
        // 苦手に 入るのは 1回 3問まで（わざと まちがえて 苦手を ふやせないように）
        if (wk && (wk[q.key] || (st.added || 0) < 3)) { if (!wk[q.key]) st.added = (st.added || 0) + 1; wk[q.key] = (wk[q.key] || 0) + 1; if (q.type === 'calc') { const ks = Object.keys(wk); if (ks.length > 30) delete wk[ks[0]]; } }
        b.classList.add('ng'); sfx.ng(); buzz(60);
        el.classList.remove('fever'); q$('.rush-cb').textContent = '';
        el.querySelectorAll('.rush-b').forEach((x) => { if (x.dataset.c === q.answer) x.classList.add('ok'); });
        const r = b.getBoundingClientRect(); floatText(r.left + r.width / 2, r.top, `-${RUSH.penalty}びょう`, 'minus');
        q$('.rush-q').classList.add('miss'); setTimeout(() => q$('.rush-q') && q$('.rush-q').classList.remove('miss'), 400);
        setTimeout(() => { if (!st.ended) next(); }, 650);
      }
    }
    function finish(quit) {
      if (st.ended) return; st.ended = true;
      clearInterval(st.timer);
      if (window.speechSynthesis) speechSynthesis.cancel();
      el.classList.remove('fever');
      if (quit && !st.ok && !st.miss.length) { save(); el.remove(); render(); return; }
      // まちがいの分は 引く（当てずっぽうで 点が入らないように）。点が つかなかった回は 回数に 数えない
      const net = Math.min(RUSH.maxPts, Math.max(0, st.ok - st.miss.length));
      const over = (day().rush || 0) >= KR_POINT_ROUNDS;
      const pts = net > 0 ? krRoundPts('rush', net) : 0;
      const record = !quit && st.ok > rushBest(mode);
      if (record) { if (isKr) S.kr.rushBest = st.ok; else S.best[kind] = st.ok; }
      markPlayed(kind, st.ok, st.maxCombo);
      const info = { kind, n: st.ok + st.miss.length, ok: st.ok, maxCombo: st.maxCombo, miss: st.miss.map((q) => q.key), sec: Math.round((Date.now() - st.t0) / 1000), quit: quit || undefined };
      const item = `${RUSH.sec}びょう ラッシュ ${M.name}`;
      const r = pts > 0 ? addPoints(pts, 'quiz', item, M.subject, info) : null;
      if (!r) { save(); logEvent('quiz', item, M.subject, 0, info); }
      if (record) { sfx.fanfare(); confetti(220); emojiRain(['🌈', '💖', '⭐', '🎉'], 26); } else { sfx.coin(); confetti(90); }
      // 韓国語：ラッシュで 見た ことばを クイズで「★ おぼえた」に する（遊びの先に 手ごたえを つなぐ）
      const almost = isKr ? [...st.seen.values()].filter((w) => krN(w) === 1).slice(0, SHORT_LEN) : [];
      q$('.quiz').innerHTML = `<div class="qbody result"><div style="font-family:var(--display);font-weight:800;font-size:18px">⚡ ${esc(item)}</div><div class="big count-up">0</div>
        <div class="lvup-title rainbow" style="font-size:${record ? 40 : 30}px">${record ? 'NEW RECORD!!' : st.ok >= 10 ? 'GREAT!' : 'NICE TRY!'}</div>
        <div class="shot-pts ${r ? '' : 'small'}" style="opacity:1">${r ? `+${pts + (r.tipoff ? 1 : 0)} PTS` : over && net > 0 ? 'きょうの ポイントは ゲットずみ（1日2回まで）' : '+0 PTS'}</div>
        <div class="note">正解 ${st.ok} − まちがい ${st.miss.length} ・ ベスト ${rushBest(mode) || st.ok}問 ・ 最大 ${st.maxCombo} 連続 🔥</div>
        ${st.miss.length ? `<ul class="rush-ul">${[...new Map(st.miss.map((q) => [q.key, q])).values()].map((q) => `<li>${q.missHtml}</li>`).join('')}</ul>` : ''}
        ${almost.length ? `<button class="bigbtn star" data-u="star">⭐ クイズで ★おぼえた に しよう<small>あと1回 せいかいで ★ が ${almost.length}こ</small></button>` : ''}
        ${!isKr && st.miss.length && weakTotal() ? '<button class="bigbtn star" data-u="boss">👾 まちがえた問題を ボス戦で たおす</button>' : ''}
        <div class="row" style="width:100%;margin-top:14px"><button class="btn ghost" style="flex:1" data-u="again">もう1回</button><button class="btn" style="flex:1" data-u="close">とじる</button></div></div>`;
      countUp(q$('.count-up'), st.ok);
      st.after = async (k) => { el.remove(); if (r) await afterEffects(r); else render(); if (k === 'again') startRush(mode); else if (k === 'star') startQuiz('kr', true, almost); else if (k === 'boss') startQuiz('weak'); };
    }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-u]'); if (!b) return;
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
  // ---------- カードあわせ（神経衰弱）：ハングルと いみの ペアを さがす。1ペア 1P ----------
  function startKrMatch(id) {
    const pool = id ? krWordsOf(id) : krPool();
    const label = (w) => (w.ja && w.ja !== w.kana ? w.ja : w.kana);
    const fit = pool.filter((w) => w.ko.length <= 7 && label(w).length <= 9);
    const ws = [];
    // 読み・意味が おなじ ことばが 同じ回に 入らないように 6ペアを えらぶ
    for (const w of shuffle(fit.length >= 4 ? fit : pool)) { if (ws.length < 6 && !ws.some((x) => label(x) === label(w))) ws.push(w); }
    const tiles = shuffle(ws.flatMap((w, p) => [{ p, w, ko: true }, { p, w, ko: false }]));
    const st = { open: [], found: 0, flips: 0, busy: false, ended: false, t0: Date.now() };
    const el = document.createElement('div'); el.className = 'ov';
    el.style.background = 'radial-gradient(circle at 50% 30%, #3a1d5c, #0d0618)';
    el.innerHTML = `<div class="quiz"><div class="qhead"><button class="qclose" data-m="quit">✕ やめる</button><div class="qprog"><i></i></div><div class="combo">0/${ws.length}</div></div>
      <div class="qbody"><div class="qprompt">ハングルと いみの ペアを さがそう</div><div class="kr-match">${tiles.map((x, i) => `<button class="kr-tile" data-m="tile" data-i="${i}"><span>?</span></button>`).join('')}</div></div></div>`;
    document.body.appendChild(el);
    const q$ = (x) => el.querySelector(x);
    const face = (i) => { const x = tiles[i]; return x.ko ? `<b class="kr">${esc(x.w.ko)}</b>` : `<span>${esc(label(x.w))}</span>`; };
    function tap(i, b) {
      if (st.busy || st.ended || b.classList.contains('open')) return;
      b.classList.add('open'); b.innerHTML = face(i); st.flips++; sfx.tap();
      if (tiles[i].ko) sayKo(tiles[i].w.ko);
      st.open.push([i, b]);
      if (st.open.length < 2) return;
      const [[a, ba], [c, bc]] = st.open; st.open = [];
      if (tiles[a].p === tiles[c].p) {
        ba.classList.add('hit'); bc.classList.add('hit'); st.found++; sfx.ok();
        const w = tiles[a].w; S.kr.w[w.key] = Math.max(krN(w), 1);
        q$('.combo').textContent = `${st.found}/${ws.length}`; q$('.qprog i').style.width = (st.found / ws.length) * 100 + '%';
        if (st.found === ws.length) setTimeout(() => finish(false), 500);
      } else {
        st.busy = true;
        setTimeout(() => { [ba, bc].forEach((x) => { x.classList.remove('open'); x.innerHTML = '<span>?</span>'; }); st.busy = false; }, 1000);
      }
    }
    function finish(quit) {
      if (st.ended) return; st.ended = true;
      if (window.speechSynthesis) speechSynthesis.cancel();
      if (quit && !st.found) { save(); el.remove(); return; }
      const sec = Math.round((Date.now() - st.t0) / 1000);
      const record = !quit && (!S.kr.matchBest || sec < S.kr.matchBest);
      if (record) S.kr.matchBest = sec;
      markPlayed('krmatch', st.found);
      const pts = krRoundPts('krm', st.found);
      const info = { kind: 'krmatch', n: ws.length, ok: st.found, sec, flips: st.flips, quit: quit || undefined };
      const r = pts > 0 ? addPoints(pts, 'quiz', 'カードあわせ', '韓国語', info) : null;
      if (!r) { save(); logEvent('quiz', 'カードあわせ', '韓国語', 0, info); }
      if (!quit) { sfx.fanfare(); confetti(160); }
      q$('.quiz').innerHTML = `<div class="qbody result"><div style="font-family:var(--display);font-weight:800;font-size:18px">🃏 カードあわせ</div><div class="big">${sec}<span style="font-size:24px">びょう</span></div>
        <div class="lvup-title" style="font-size:32px">${record ? 'NEW RECORD!' : quit ? 'NICE TRY!' : 'CLEAR!'}</div><div class="shot-pts ${r ? '' : 'small'}" style="opacity:1">${r ? `+${pts + (r.tipoff ? 1 : 0)} PTS` : 'きょうの ポイントは ゲットずみ（1日2回まで）'}</div>
        <ul class="kr-ul">${ws.map((w) => `<li><span class="kr">${esc(w.ko)}</span>（${esc(w.kana)}）${w.ja !== w.kana ? ` → ${esc(w.ja)}` : ''}</li>`).join('')}</ul>
        <div class="row" style="width:100%;margin-top:14px"><button class="btn ghost" style="flex:1" data-m="again">もう1回</button><button class="btn" style="flex:1" data-m="close">とじる</button></div></div>`;
      st.after = async (again) => { el.remove(); if (r) await afterEffects(r); else render(); if (again) startKrMatch(id); };
    }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      const k = b.dataset.m;
      if (k === 'tile') tap(Number(b.dataset.i), b);
      else if (k === 'quit') { if (confirm('やめる？（ここまでの ペアは 得点に なるよ）')) { finish(true); if (!st.after) render(); } }
      else if (k === 'again' || k === 'close') { if (st.after) st.after(k === 'again'); }
    });
    sfx.tap();
  }
  // ---------- まねっこ：お手本を 聞いて 声に出す（聞き取れる端末は 自動で はんてい。むりな時は 自分で はんてい） ----------
  const krClean = (s) => String(s).replace(/[^가-힣]/g, '');
  function krScore(target, heard) {
    const a = krClean(target); const b = krClean(heard);
    if (!a || !b) return 0;
    const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    return L[0][0] / a.length;
  }
  let krAuto = !!SpeechRec;
  const KR_SPEAK_PASS = 0.6;
  function startKrSpeak(id) {
    const pool = (id ? krWordsOf(id) : krPool());
    const items = sampleItems(pool, Math.min(5, pool.length), 'kr', (w) => w.key);
    const st = { i: 0, ok: 0, miss: [], tries: 0, cleared: false, busy: false, ended: false, t0: Date.now() };
    const el = document.createElement('div'); el.className = 'ov';
    el.style.background = 'radial-gradient(circle at 50% 30%, #0f3b4f, #05070d)';
    el.innerHTML = `<div class="quiz spk"><div class="qhead"><button class="qclose" data-n="quit">✕ やめる</button><div class="qprog"><i></i></div><div class="combo"></div></div>
      <div class="qbody"><div class="spk-mode">🗣️ 聞いて、まねして 言おう</div><div class="kr-speak"></div>
        <div class="row spk-listen"><button class="btn ghost" data-n="play">🔊 お手本</button><button class="btn ghost" data-n="slow">🐢 ゆっくり</button></div>
        <button class="spk-mic" data-n="mic"><span class="mic-i">🎤</span><span class="mic-t">おして 話す</span></button>
        <div class="spk-heard"></div><div class="judge"></div>
        <div class="row kr-next" style="width:100%"></div></div></div>`;
    document.body.appendChild(el);
    const q$ = (x) => el.querySelector(x);
    const cur = () => items[st.i];
    function show() {
      const w = cur();
      st.tries = 0; st.cleared = false; st.busy = false; st.t1 = Date.now();
      q$('.qprog i').style.width = (st.i / items.length) * 100 + '%';
      q$('.combo').textContent = `${st.i + 1}/${items.length}`;
      q$('.kr-speak').innerHTML = `<b class="kr${krSizeCls(w.ko)}">${esc(w.ko)}</b><span>${esc(w.kana)}</span>${w.ja && w.ja !== w.kana ? `<small>${esc(w.ja)}</small>` : ''}`;
      q$('.judge').textContent = ''; q$('.judge').className = 'judge';
      q$('.spk-heard').textContent = krAuto ? '' : '声に出して 言えたら「言えた！」を おしてね';
      q$('.spk-mic').classList.toggle('hidden', !krAuto); q$('.spk-mic').classList.remove('rec');
      q$('.kr-next').innerHTML = krAuto ? '' : `<button class="btn" style="flex:1" data-n="self">言えた！ ✓</button>`;
      if (S.sound) sayKo(w.ko);
    }
    function clear() {
      if (!st.cleared) { st.cleared = true; st.ok++; }
      q$('.judge').textContent = pick(['대박!', '최고!', 'NICE!', '화이팅!']); q$('.judge').className = 'judge ok kr'; sfx.ok(); confetti(30);
      q$('.spk-mic').classList.add('hidden');
      q$('.kr-next').innerHTML = `<button class="btn" style="flex:1" data-n="next">${st.i + 1 < items.length ? 'つぎへ ▶' : 'けっかを 見る 🏁'}</button>`;
    }
    async function mic() {
      if (st.busy) { if (spkRec) { try { spkRec.stop(); } catch (e) { /* noop */ } } return; }
      st.busy = true;
      if (window.speechSynthesis) speechSynthesis.cancel();
      const b = q$('.spk-mic'); b.classList.add('rec'); q$('.mic-t').textContent = '聞いてるよ…（おわったら おす）';
      q$('.spk-heard').textContent = '';
      const r = await hearEnglish((txt) => { q$('.spk-heard').textContent = `🎧 ${txt}`; }, 'ko-KR');
      b.classList.remove('rec'); q$('.mic-t').textContent = 'おして 話す'; st.busy = false;
      if (st.ended) return;
      if (['not-allowed', 'service-not-allowed', 'init', 'start', 'audio-capture', 'language-not-supported'].includes(r.error)) {
        krAuto = false; q$('.spk-mic').classList.add('hidden');
        q$('.spk-heard').textContent = 'この スマホでは 聞き取りが 使えなかったよ。声に出して 言えたら「言えた！」を おしてね';
        q$('.kr-next').innerHTML = '<button class="btn" style="flex:1" data-n="self">言えた！ ✓</button>';
        return;
      }
      if (!r.alts.length) { q$('.spk-heard').textContent = '聞こえなかった… もう少し 大きな声で、もう1回！'; return; }
      const best = Math.max(...r.alts.map((h) => krScore(cur().ko, h)));
      q$('.spk-heard').textContent = `聞こえた：「${r.alts[0]}」`;
      if (best >= KR_SPEAK_PASS) { clear(); return; }
      st.tries++;
      q$('.judge').textContent = 'おしい！'; q$('.judge').className = 'judge ng'; sfx.ng();
      if (st.tries >= 2) q$('.kr-next').innerHTML = '<button class="btn ghost" style="flex:1" data-n="next">パス ▶</button>';
    }
    function next() {
      if (!st.cleared) st.miss.push(cur());
      st.i++;
      if (st.i < items.length) show(); else finish(false);
    }
    function finish(quit) {
      if (st.ended) return; st.ended = true;
      if (window.speechSynthesis) speechSynthesis.cancel();
      if (spkRec) try { spkRec.abort(); } catch (e) { /* noop */ }
      const n = quit ? st.i + (st.cleared ? 1 : 0) : items.length;
      if (quit && !st.ok) { save(); el.remove(); render(); return; }
      markPlayed('krspeak', st.ok);
      const pts = st.ok > 0 ? krRoundPts('krs', st.ok) : 0;
      const info = { kind: 'krspeak', n, ok: st.ok, miss: st.miss.map((w) => w.key), sec: Math.round((Date.now() - st.t0) / 1000), quit: quit || undefined, mode: krAuto ? 'auto' : 'self' };
      const r = pts > 0 ? addPoints(pts, 'quiz', 'まねっこ', '韓国語', info) : null;
      if (!r) { save(); logEvent('quiz', 'まねっこ', '韓国語', 0, info); }
      if (st.ok >= n) { sfx.fanfare(); confetti(160); } else sfx.coin();
      q$('.quiz').innerHTML = `<div class="qbody result"><div style="font-family:var(--display);font-weight:800;font-size:18px">🗣️ まねっこ</div><div class="big">${st.ok}<span style="font-size:28px">/${n}</span></div>
        <div class="lvup-title" style="font-size:30px">${st.ok >= n ? 'PERFECT!!' : 'NICE TRY!'}</div><div class="shot-pts ${r ? '' : 'small'}" style="opacity:1">${r ? `+${pts + (r.tipoff ? 1 : 0)} PTS` : st.ok > 0 ? 'きょうの ポイントは ゲットずみ（1日2回まで）' : '+0 PTS'}</div>
        ${coachQuizLine(st.ok >= n, st.ok, n)}
        <div class="row" style="width:100%;margin-top:14px"><button class="btn ghost" style="flex:1" data-n="again">もう1回</button><button class="btn" style="flex:1" data-n="close">とじる</button></div></div>`;
      st.after = async (again) => { el.remove(); if (r) await afterEffects(r); else render(); if (again) startKrSpeak(id); };
    }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-n]'); if (!b) return;
      const k = b.dataset.n;
      if (k === 'again' || k === 'close') { if (st.after) st.after(k === 'again'); return; }
      if (st.ended) return;
      if (k === 'quit') { if (confirm('やめる？（ここまでの クリアは 得点に なるよ）')) finish(true); }
      else if (k === 'play') sayKo(cur().ko);
      else if (k === 'slow') sayKo(cur().ko, true);
      else if (k === 'mic') mic();
      else if (k === 'self') { if (Date.now() - st.t1 > 400) clear(); } // 「つぎへ」の 連打で 次のカードが クリアに ならないように
      else if (k === 'next') next();
    });
    sfx.tap();
    show();
  }
  // ---------- 操作 ----------
  async function krAction(act, a) {
    const id = a.dataset.id;
    if (act === 'krsay') { krReadTok++; sayKo(a.dataset.ko); }
    else if (act === 'krback') { krStopReading(); krStage = null; sfx.tap(); render(); scrollTo(0, 0); }
    else if (act === 'krstage') { krStage = id; sfx.tap(); render(); scrollTo(0, 0); }
    else if (act === 'krnameopen') { krStage = 'name'; sfx.tap(); render(); scrollTo(0, 0); }
    else if (act === 'krletteropen') { krStage = 'letter'; sfx.tap(); render(); scrollTo(0, 0); }
    else if (act === 'krlesson') { sfx.tap(); const ws = krLessonWords(); startKrCards(ws, () => startQuiz('kr', true, ws)); }
    else if (act === 'krcards') { sfx.tap(); const ws = krWordsOf(id); startKrCards(ws.filter((w) => !krKnown(w)).length ? ws.filter((w) => !krKnown(w)) : ws, () => startQuiz('kr:' + id)); }
    else if (act === 'krquiz') { sfx.tap(); startQuiz('kr:' + id); }
    else if (act === 'krspeak') startKrSpeak(id);
    else if (act === 'krmatch') startKrMatch(id);
    else if (act === 'krrush') startRush('kr');
    else if (act === 'kralmost') { sfx.tap(); startQuiz('kr', true, shuffle(krAlmost()).slice(0, SHORT_LEN)); }
    else if (act === 'krb') { krB[a.dataset.g] = Number(a.dataset.i); sfx.tap(); render(); sayKo(krSyllable().ch); }
    else if (act === 'krcardtime') {
      const d = day(); if (d.krc) return;
      d.krc = 1;
      const r = addPoints(2, 'krcard', 'カードタイム', '韓国語', { kind: 'krcard' });
      sfx.coin(); confetti(90); toast('📇 カードタイム クリア！ +2P');
      await afterEffects(r);
    } else if (act === 'krnamego') {
      const raw = ($('#krnamein').value || '').trim();
      const ko = krFromKana(raw);
      if (!ko) { toast('ひらがなか カタカナで 入れてね', 2600); return; }
      S.kr.name = ko; S.kr.nameKana = krHira(raw).replace(/[・]/g, '').replace(/[\s　]+/g, ' '); save();
      logEvent('krname', 'なまえメーカー', '韓国語', 0, {});
      sfx.fanfare(); confetti(120); render(); sayKo(ko);
    } else if (act === 'krto') { krLt.to = Number(a.dataset.i); sfx.tap(); render(); }
    else if (act === 'krline') { const i = Number(a.dataset.i); krLt.off[i] = !krLt.off[i]; sfx.tap(); render(); }
    else if (act === 'krread') {
      const tok = ++krReadTok;
      for (const l of krLetterLines()) { if (krLt.off[l.i]) continue; if (tok !== krReadTok) return; await sayKo(l.ko); await sleep(200); }
    } else if (act === 'krdone') {
      krStopReading();
      S.kr.letter = (S.kr.letter || 0) + 1; save();
      logEvent('krletter', 'ファンレター', '韓国語', 0, { to: krLt.to });
      sfx.fanfare(); confetti(180);
      await overlay(`<div style="font-size:72px">💌</div><div class="lvup-name" style="margin:10px 0">사랑해요！</div><div class="shot-sub" style="opacity:1">かんこくごの お手紙が 書けたね！<br>おうちの人に 見せてみてね</div>`, { lockMs: 900 });
      render();
    }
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
    const catLabel = (VOICE_CATS.find((c) => c.id === voiceCat) || {}).label || '';
    const q = voiceQ; voiceQ = '';
    await postVoice(text, voiceCat, catLabel, q);
  }
  // ホームの「きょうの きもち」：ボタンを おすだけで送る（1日1回）
  async function sendMood(i) {
    const m = MOODS[i]; if (!m) return;
    const t = todayStr();
    if (S.voices.some((v) => v.cat === 'mood' && v.date === t)) return;
    await postVoice(`きょうの きもち：${m[0]} ${m[1]}`, 'mood', 'きもち', MOOD_Q);
  }
  // 声を記録して送る（1日1回 +2P・週に1回 🎟️ +1 は前と同じ）。ことばの「声」も「きょうの きもち」もここを通る
  async function postVoice(text, cat, catLabel, q) {
    const t = todayStr();
    const v = { id: rid(8), date: t, cat, q, text: text.slice(0, 400) };
    S.voices.push(v); S.voices = S.voices.slice(-50);
    const detail = { vid: v.id, cat: catLabel, q };
    let r = null;
    let ticket = false;
    if (!S.voiceDays[t]) { S.voiceDays[t] = true; r = addPoints(2, 'voice', v.text, '', detail); }
    else { save(); logEvent('voice', v.text, '', 0, detail); }
    if (S.voiceWeek !== weekKey(t)) { S.voiceWeek = weekKey(t); S.tickets++; ticket = true; save(); }
    flush();
    render();
    sfx.coin(); confetti(90);
    await overlay(`<div style="font-size:72px">💌</div><div class="lvup-name" style="margin:10px 0">おしえてくれて ありがとう！</div>
      <div class="shot-sub" style="opacity:1">おうちの人に とどけるね。${r ? '<br>+2P' : ''}${ticket ? '<br>今週 はじめての 声 🎟️ +1' : ''}</div>`, { lockMs: 900, autoClose: 2600 });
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
  // ---------- クローゼット（ステージの いしょう）----------
  // 本人が アパレル・おしゃれに きょうみが ある（2026-11-25 Daisuke）。ファンが ふえると アイテムが ふえて、じぶんで コーデを くめる。
  // ブランドの 名前・ロゴは 入れない（オリジナルの アイテムだけ）。ポイント・チケット・おこづかいは かわらない
  const CLOSET_SLOTS = [['top', 'ふく'], ['shoes', 'くつ'], ['bag', 'バッグ'], ['acc', 'アクセ']];
  const CLOSET = [
    [0, 'top', '👕', 'しろい Tシャツ'], [0, 'shoes', '👟', 'スニーカー'],
    [20, 'acc', '🎀', 'リボン'], [40, 'top', '👚', 'フリルの ブラウス'], [60, 'bag', '👜', 'ミニバッグ'], [90, 'shoes', '🩰', 'バレエシューズ'],
    [120, 'acc', '🧢', 'キャップ'], [160, 'top', '👗', 'チェックの ワンピース'], [200, 'shoes', '👢', 'あつぞこ ブーツ'], [250, 'acc', '📿', 'パールの ネックレス'],
    [300, 'top', '🧥', 'ライダース ジャケット'], [360, 'bag', '👛', 'ハートの ポーチ'], [430, 'acc', '🕶️', 'サングラス'], [500, 'shoes', '👠', 'ヒール'],
    [600, 'top', '🥻', 'ステージ ドレス'], [700, 'bag', '🎒', 'リュック'], [820, 'acc', '👒', 'リボンの ぼうし'], [950, 'acc', '💍', 'リング'],
    [1100, 'acc', '🧣', 'チェックの マフラー'], [1300, 'acc', '👑', 'おうかん'],
  ];
  const closetOpen = (it) => (S.fans || 0) >= it[0];
  const wearOf = (slot) => { const w = (S.wear || {})[slot]; const it = CLOSET.find((x) => x[1] === slot && x[3] === w && closetOpen(x)); return it || CLOSET.filter((x) => x[1] === slot && x[0] === 0)[0] || null; };
  const coord = () => CLOSET_SLOTS.map(([k]) => wearOf(k)).filter(Boolean).map((x) => x[2]).join('');
  const closetNext = () => CLOSET.find((x) => !closetOpen(x));
  function closetCard() {
    const nx = closetNext(); const have = CLOSET.filter(closetOpen).length;
    return `<button class="closetbtn" data-live="closet"><span class="cl-c">${coord()}</span><span class="cl-t"><b>👗 クローゼット</b><small>${have}/${CLOSET.length} アイテム${nx ? ` ・ つぎは ファン ${nx[0]}人で ${nx[2]}` : ' ・ コンプリート 👑'}</small></span><span class="cl-a">›</span></button>`;
  }
  function closetOv() {
    if (document.querySelector('.ov')) return;
    sfx.tap();
    const html = () => `<div class="tut closet"><div class="cl-big">${coord()}</div><div class="tut-t">きょうの コーデ</div>
      ${CLOSET_SLOTS.map(([k, name]) => `<div class="cl-h">${name}</div><div class="cl-g">${CLOSET.filter((x) => x[1] === k).map((x) => { const on = wearOf(k) === x; const ok = closetOpen(x); return `<button class="cl-i ${on ? 'on' : ''} ${ok ? '' : 'lock'}" ${ok ? `data-cw="${k}" data-n="${esc(x[3])}"` : ''}><span>${ok ? x[2] : '🔒'}</span><small>${ok ? esc(x[3]) : `ファン ${x[0]}人`}</small></button>`; }).join('')}${k === 'bag' || k === 'acc' ? `<button class="cl-i ${wearOf(k) ? '' : 'on'}" data-cw="${k}" data-n=""><span>✖️</span><small>つけない</small></button>` : ''}</div>`).join('')}
      <p class="note" style="text-align:center">🎤 ライブで ファンが ふえると、アイテムが ふえるよ</p>
      <button class="btn big" style="width:100%" data-cw="x">これで きまり！</button></div>`;
    overlay(html(), { closeOnTap: false, cls: 'solid', onMount: (el, close) => el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cw]'); if (!b) return;
      if (b.dataset.cw === 'x') { sfx.coin(); logEvent('wear', coord(), '', 0, { ...S.wear }); close(); render(); return; }
      S.wear = S.wear || {}; S.wear[b.dataset.cw] = b.dataset.n; save(); sfx.tap();
      el.querySelector('.tut').outerHTML = html();
    }) });
  }
  // ---------- ライブ（10ぷん つづく しくみ・2026-11-25） ----------
  // ねらい：ゲームが 1回 40びょうほどで おわり、そこで アプリを とじていた（勉強の時間が 1日 0〜1ぷん）。
  // 「きょく（＝みじかい ゲーム）」を じどうで つなげて、10ぷんの ステージに する。
  // じかんの かぞえ方は「きょうの 5ふん」と 同じ（studySec）。おこづかい・チケット・ポイントの ルールは かえない。
  // ライブで ふえるのは ファンの 数と かいじょうの 大きさ（見た目だけの ごほうび）。
  const VENUES = [[0, '🎸', 'ろじょう ライブ'], [80, '🏠', 'ライブハウス'], [250, '🏛️', 'ホール'], [600, '🏟️', 'アリーナ'], [1200, '🌃', 'ドーム'], [2500, '🌍', 'ワールドツアー']];
  const venueIdx = (f) => { let i = 0; VENUES.forEach((v, j) => { if (f >= v[0]) i = j; }); return i; };
  const liveSec = () => studySec(S.days[todayStr()]);
  const nextTier = (s) => TIME_TIERS.find((x) => s < x[0] * 60);
  function liveHero() {
    const s = liveSec(); const v = VENUES[venueIdx(S.fans || 0)]; const nx = nextTier(s);
    const sub = !nx ? 'きょうは さいこう！ もっと うたう？' : nx[0] === TIME_TIERS[0][0] && s < 60 ? 'ゲームが つぎつぎ はじまるよ。10ぷんで ライブ せいこう！' : `あと ${mmss(nx[0] * 60 - s)} で ${nx[1]} ${nx[2]}`;
    return `<button class="livebtn" data-live="start"><span class="lv-t">🎤 ${s >= TIME_TIERS[0][0] * 60 ? 'アンコール ライブ' : 'ライブ スタート'}</span><span class="lv-s">${sub}</span><span class="lv-v">${coord()} ・ ${v[1]} ${v[2]} ・ 💖 ファン ${S.fans || 0}人</span><span class="lv-a">▶</span></button>`;
  }
  // きょくの ならび：はじめは「できる」ものから（けいさんは レベルに 合わせた 問題・カードあわせ）。2しゅう目からは まぜる
  function liveSetlist(first) {
    const pref = qaSubjects().includes('都道府県');
    // 2026-12-04：はじめの 2きょくは、ほんにんが じぶんから あそんでいる かんこくご（ラッシュ・カードあわせ）に。けいさん（正答 42%）は 3きょくめから
    const a = [['rush:kr', '⚡', 'かんこくご ラッシュ'], ['krmatch', '🃏', 'カードあわせ'], ['short:calc', '🧮', 'けいさん 5もん'], ['rush:calc', '⚡', 'けいさん ラッシュ'], ['short:listen', '🎧', 'リスニング 5もん'], ['krlesson', '📇', 'かんこくご レッスン']];
    const b = [['rush:en', '⚡', 'えいご ラッシュ'], ['short:kr', '🇰🇷', 'かんこくご 5もん'], ...(pref ? [['short:qa:都道府県', '🗾', 'とどうふけん 5もん'], ['rush:pref', '⚡', 'とどうふけん ラッシュ']] : [])];
    return first ? a.concat(shuffle(b)) : shuffle(a.concat(b));
  }
  function livePeek() {
    if (!LIVE.q.length) LIVE.q = liveSetlist(false);
    // 3きょく おわったら 1回だけ ボスせん（まちがえた問題が 3つ以上 ある時）
    if (LIVE.songs >= 3 && !LIVE.boss && weakTotal() >= 3) { LIVE.boss = 1; LIVE.q.unshift(['weak', '👾', 'ボスせん']); }
    if (LIVE.cur && LIVE.q[0][0] === LIVE.cur[0] && LIVE.q.length > 1) LIVE.q.push(LIVE.q.shift());
    return LIVE.q[0];
  }
  // iPhone は タップの 中で 1回 声を 出しておかないと、あとから 自動で 始まる ゲームの 読み上げが 鳴らないことがある
  function liveUnlock() { try { if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch (e) { /* noop */ } }
  async function liveStart() {
    if (LIVE || document.querySelector('.ov')) return;
    liveUnlock();
    // かみの タイマーが うごいている間は ゲームの じかんが 入らない。止めわすれのまま ライブをして 0分に ならないように、先に 止める
    if (S.timer) {
      if (!confirm('べんきょうの タイマーが うごいているよ。とめてから ライブに する？')) return;
      await stopTimer();
      if (S.timer || LIVE || document.querySelector('.ov')) return;
    }
    sfx.fanfare();
    LIVE = { n: 0, songs: 0, fans: 0, gain: 0, items: [], itemNew: [], q: liveSetlist(true), cur: null, pending: null, boss: 0, venueUp: null, t0: Date.now(), sec0: liveSec() };
    liveHud(); liveNext();
  }
  function liveNext() {
    if (!LIVE) return;
    const song = livePeek(); LIVE.q.shift();
    LIVE.cur = song; LIVE.n++;
    toast(`♪ ${LIVE.n}きょくめ：${song[2]}`, 1800);
    const k = song[0];
    if (k.startsWith('short:')) startQuiz(k.slice(6), true);
    else if (k.startsWith('rush:')) startRush(k.slice(5));
    else if (k === 'krmatch') startKrMatch();
    else if (k === 'krlesson') { const ws = krLessonWords(); startKrCards(ws, () => startQuiz('kr', true, ws)); }
    else startQuiz('weak');
  }
  // 1きょく おわるたび（ゲームの 記録が 入った時）に よばれる
  function liveSong(detail) {
    if (detail.quit && !detail.ok) return; // すぐ やめた回は 数えない
    const gain = 3 + (detail.ok || 0) * 2 + ((detail.maxCombo || 0) >= 5 ? 5 : 0);
    const v0 = venueIdx(S.fans || 0); const c0 = CLOSET.filter(closetOpen).length;
    S.fans = (S.fans || 0) + gain; LIVE.fans += gain; LIVE.songs++; LIVE.gain = gain;
    const d = day(); d.lv = (d.lv || 0) + 1;
    if (venueIdx(S.fans) > v0) LIVE.venueUp = VENUES[venueIdx(S.fans)];
    CLOSET.filter(closetOpen).slice(c0).forEach((x) => { LIVE.items.push(x); LIVE.itemNew = (LIVE.itemNew || []).concat([x]); });
    save();
  }
  // ゲームの 結果の 画面に「つぎの きょく」を 足す（どの ゲームの 結果にも 同じ 形で 入る）
  function liveInject(r) {
    const s = liveSec(); const nx = nextTier(s); const song = livePeek();
    const box = document.createElement('div'); box.className = 'live-res';
    box.innerHTML = `<div class="lr-f">💖 ファン <b>+${LIVE.gain || 0}</b>${LIVE.venueUp ? `<span class="lr-v">${LIVE.venueUp[1]} かいじょうが「${LIVE.venueUp[2]}」に なった！</span>` : ''}${(LIVE.itemNew || []).map((x) => `<span class="lr-v">${x[2]} あたらしい アイテム「${esc(x[3])}」ゲット！</span>`).join('')}</div>
      <div class="lr-t">⏱ ${mmss(s)}${nx ? ` ・ あと ${mmss(nx[0] * 60 - s)} で ${nx[1]} ${nx[2]}` : ' ・ 👑 さいこうの ステージ！'}</div>
      <button class="bigbtn live" data-live="next">▶ つぎの きょく<small>${song[1]} ${song[2]}</small></button>
      <button class="live-end" data-live="end">きょうの ライブを おわる</button>`;
    r.insertBefore(box, r.firstChild);
    r.scrollTop = 0; const sc = r.closest('.quiz'); if (sc) sc.scrollTop = 0;
    LIVE.gain = 0; LIVE.venueUp = null; LIVE.itemNew = [];
  }
  new MutationObserver(() => {
    if (!LIVE) return;
    const r = document.querySelector('.ov .qbody.result');
    if (r && !r.querySelector('.live-res')) liveInject(r);
  }).observe(document.body, { childList: true, subtree: true });
  // 上に 出す 小さい 帯（ライブ中 ずっと）
  function liveHud() {
    let h = document.getElementById('livehud');
    if (!LIVE) { if (h) h.remove(); document.body.classList.remove('live-on'); return; }
    if (!h) { h = document.createElement('div'); h.id = 'livehud'; document.body.appendChild(h); document.body.classList.add('live-on'); }
    const s = liveSec(); const nx = nextTier(s);
    const html = `<b>🎤 LIVE</b><span>⏱ ${mmss(s)}${nx ? ` / ${nx[0]}:00` : ' 👑'}</span><i><u style="width:${nx ? Math.min(100, (s / (nx[0] * 60)) * 100).toFixed(1) : 100}%"></u></i><span>💖 ${LIVE.fans}</span>`;
    if (h.dataset.h !== html) { h.dataset.h = html; h.innerHTML = html; }
  }
  // きょくを とちゅうで やめた時などに 出す「ライブの とちゅう」
  function liveHub() {
    const song = livePeek(); const s = liveSec();
    const el = document.createElement('div'); el.className = 'ov solid live-hub';
    el.innerHTML = `<div class="tut"><div class="tut-e">🎤</div><div class="tut-t">ライブの とちゅう</div>
      <p class="note" style="text-align:center;margin:0 0 6px;font-size:16px">⏱ ${mmss(s)} ・ 💖 ファン +${LIVE.fans}</p>
      <button class="bigbtn live" data-live="next">▶ つぎの きょく<small>${song[1]} ${song[2]}</small></button>
      <button class="live-end" data-live="end">きょうの ライブを おわる</button></div>`;
    document.body.appendChild(el);
  }
  async function liveFinish() {
    const L = LIVE; LIVE = null; liveHud();
    const s = liveSec(); const v = venueIdx(S.fans || 0); const nv = VENUES[v + 1]; const nx = nextTier(s); const tr = tierOf(s);
    if (L.songs) logEvent('live', 'ライブ', '', 0, { songs: L.songs, fans: L.fans, sec: Math.round((Date.now() - L.t0) / 1000), study: s - L.sec0, today: s });
    save();
    if (!L.songs) { render(); return; }
    sfx.fanfare(); confetti(160);
    let again = false;
    await overlay(`<div class="tut"><div class="tut-e">${tr ? tr[1] : '🎤'}</div><div class="tut-t">${tr ? tr[2] + '！' : 'ライブ おつかれさま！'}</div>
      <div class="tut-b" style="text-align:center">♪ <b>${L.songs}きょく</b> ・ ⏱ きょう <b>${mmss(s)}</b><br>💖 ファン <b>+${L.fans}</b>（ぜんぶで ${S.fans}人）<br>${VENUES[v][1]} ${VENUES[v][2]}${nv ? `<br><small>つぎの「${nv[2]}」まで あと ${nv[0] - S.fans}人</small>` : ''}${L.items.length ? `<br>👗 あたらしい アイテム：${L.items.map((x) => x[2]).join(' ')}<br><small>ホームの クローゼットで きがえて みよう</small>` : ''}</div>
      ${nx ? `<button class="bigbtn live" data-lf="again">▶ もうすこし うたう<small>あと ${mmss(nx[0] * 60 - s)} で ${nx[1]} ${nx[2]}</small></button>` : ''}
      <button class="btn ghost" style="width:100%;margin-top:12px" data-lf="x">おわる</button></div>`, {
      closeOnTap: false, cls: 'solid',
      onMount: (el, close) => el.addEventListener('click', (e) => { const b = e.target.closest('[data-lf]'); if (!b) return; again = b.dataset.lf === 'again'; sfx.tap(); close(); }),
    });
    render(); scrollTo(0, 0);
    if (again) liveStart();
  }
  // 画面に 何も 出ていない 時だけ 次へ すすむ（WIN・ランクアップなどの おいわいが 終わるのを 待つ）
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
    if (k === 'closet') { closetOv(); return; }
    if (!LIVE) return;
    LIVE.pending = k; sfx.tap(); if (k === 'next') liveUnlock();
    const ov = b.closest('.ov');
    const c = ov && ov.querySelector('[data-q="close"], [data-u="close"], [data-m="close"]');
    if (c) c.click(); else if (ov) ov.remove();
  }, true);

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { stopDictation(); tab = t.dataset.tab; krStage = null; krStopReading(); sfx.tap(); render(); scrollTo(0, 0); if (tab === 'korean' && !S.kr.intro) krIntro(); return; }
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act.startsWith('kr')) { krAction(act, a); return; }
    if (act === 'mission') onMission(a.dataset.id);
    else if (act === 'check') onCheck(a.dataset.id);
    else if (act === 'quiz') { sfx.tap(); startQuiz(a.dataset.kind); }
    else if (act === 'speak') { sfx.tap(); startSpeak(); }
    else if (act === 'omakase') { sfx.tap(); playKind(a.dataset.kind); }
    else if (act === 'rush') { sfx.tap(); startRush(a.dataset.mode); }
    else if (act === 'rushmenu') rushMenu();
    else if (act === 'short') { sfx.tap(); if (a.dataset.kind === 'speak') startSpeak(); else startQuiz(a.dataset.kind, true); }
    else if (act === 'mood') { sfx.tap(); sendMood(Number(a.dataset.i)); }
    else if (act === 'chal') {
      const c = todayChal(); sfx.tap();
      if ((S.days[todayStr()] || {}).chal) toast('今日の挑戦状はクリアずみ！ 明日もお楽しみに 🏅');
      else if (c.go) playKind(c.go === 'omakase' ? autoPick().kind : c.go);
      else toast(c.k === 'tm' ? '⏱ タイマーは ホームの いちばん下に あるよ' : '✍️ べんきょうが おわったら、ホームの ボタンを おしてね', 2600);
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
    if (document.visibilityState === 'visible') {
      sessionBegin(); if (tab !== 'voice' && !typing()) render(); flush(); checkCheers(); syncBank();
      // ひらいたままで 月が かわった時も、先月の ふりかえりを 1回だけ 出す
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
    const hint = std >= A.bigWinMissions ? `🔥 今日は BIG WIN！ +${A.bigWin}円` : `BIG WIN まで 基本ミッション あと<b>${A.bigWinMissions - std}つ</b>（+${A.bigWin}円）`;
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
  function allowanceCard() {
    if (!ALLOWANCE.on) return '';
    const { t, a, A, up } = allowanceInfo();
    return `<button class="money mini2" data-act="money">
      <span class="mo-l">💰 ${Number(t.slice(5, 7))}月の おこづかい<small>さいだい ${yen(A.max)}</small></span><b class="mo-total">${yen(a.total)}</b>${up ? `<span class="mo-up">+${yen(up)}</span>` : ''}<span class="mo-a">›</span>
      ${restLine(a, A)}</button>`;
  }
  // こんげつの おやすみ枠（2026-11-10・表示だけ。ルールは 前と おなじ）
  function restLine(a, A) {
    if (a.over) return `<span class="mo-rest over">⚠️ おやすみの わくを こえたので きほん −${yen(a.over * A.missPenalty)}<small>まいにち つづければ、これいじょう へらないよ</small></span>`;
    return `<span class="mo-rest ${a.restLeft <= 1 ? 'low' : ''}">🛌 こんげつの おやすみ のこり <b>${a.restLeft}にち</b>${a.restLeft === 0 ? `<small>あと1にち やすむと きほんが −${yen(A.missPenalty)}</small>` : ''}</span>`;
  }
  function moneyRules() {
    const { t, a, A, wb, hint, proj } = allowanceInfo();
    return overlay(`<div class="tut"><div class="tut-e">💰</div><div class="tut-t">${Number(t.slice(5, 7))}月のおこづかい ${yen(a.total)}</div><div class="tut-b">
      ${proj != null ? `📈 このペースなら月末 約 <b>${yen(proj)}</b><br>` : ''}
      基本 <b>${yen(a.base)}</b>（${a.over ? `お休みしすぎ −${yen(a.over * A.missPenalty)}` : `お休み枠 あと${a.restLeft}日`}）<br>
      がんばりボーナス <b>+${yen(a.bonus)}</b>（BIG ${a.bigs}日・MVP ${a.mvp}週・ランク ${a.ranks}）<br>
      ${hint}<br>今週の BIG WIN ${wb}/${A.mvpDays}日 ${wb >= A.mvpDays ? '→ 週間MVP達成！🏅' : `（${A.mvpDays}日で週間MVP +${yen(A.mvp)}）`}<br><br>
      <b>ルール</b><br>
      <b>基本 ${yen(A.base)}</b><br>1か月に <b>${A.restDays}日</b> までは、勉強しない日があっても大丈夫（大会・体調が悪い日用のお休み枠）。<br>それをこえて勉強しなかった日は、<b>1日 −${yen(A.missPenalty)}</b>。${A.minStudyMin ? `<br>「勉強した日」＝ゲームで問題を解いた時間＋べんきょうタイマーが、合計 <b>${A.minStudyMin}分以上</b>の日（${Number(A.minStudyFrom.slice(5, 7))}月${Number(A.minStudyFrom.slice(8))}日から）。` : ''}<br><br>
      <b>がんばりボーナス 最大 +${yen(A.bonusMax)}</b><br>🔥 BIG WIN（基本ミッションを1日${A.bigWinMissions}つ以上）：+${yen(A.bigWin)}<br>🏅 週間MVP（月〜日でBIG WIN ${A.mvpDays}日以上）：+${yen(A.mvp)}${A.perfect ? `<br>👑 チャレンジ（上級ゲーム）全問正解：+${yen(A.perfect)}（1日${A.perfectPerDay}回まで）` : ''}<br>⭐ ${esc(RANKS[A.rankUpFrom][1])}以上にランクアップ：+${yen(A.rankUp)}<br><br>
      ※ ゲームの点数や、自分で追加したミッションはおこづかいには数えないよ。ドリルと宿題が勝負！<br><br>
      合計は <b>最大 ${yen(A.max)}</b>。毎日 BIG WIN＋毎週 MVP の、完ぺきな月だけ届く金額！<br>月末にしめて、次の月のはじめにもらえるよ。</div></div>`, { lockMs: 400 });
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
      <p class="note" style="margin-top:12px">最初の1か月は、どんどんランクが上がるよ。つかれた日は「1つだけ」でOK。続けた人が本物のスター！</p>`;
  }
  async function tutorial() {
    const slides = [
      { e: '🏠', t: 'やることは 3つ だけ！', b: `<b>①</b> べんきょうが おわったら、ホームの 大きい ボタンを おす<br><br><b>②</b> ゲームを ${SHORT_LEN}もん だけ あそぶ<br><br><b>③</b> チケットで ガチャを まわす<br><br>ホームの「いまここ！」を 見れば OK ✨` },
      { e: '💰', t: 'おこづかいが ふえる！', b: `べんきょうを 1日 <b>${ALLOWANCE.bigWinMissions}つ</b> やると <b>+${ALLOWANCE.bigWin}円</b>！<br>1週間に ${ALLOWANCE.mvpDays}日 できたら <b>+${ALLOWANCE.mvp}円</b>！<br>（ぜんぶで さいだい ${ALLOWANCE.max.toLocaleString()}円）<br><br>お休みは 1か月に ${ALLOWANCE.restDays}日まで OK。<br>それより 多く お休みすると 1日 −${ALLOWANCE.missPenalty}円。<br><br>ゲームは おこづかいには 入らないよ。べんきょうが 大事！` },
      { e: '🌟', t: 'つづけると ランクアップ', b: `毎日 やると <b>🔥 れんぞく</b>が のびるよ。<br><br>ポイントが たまると ランクが 上がる！<br><span class="tl-ladder">🌱 → 🌙 → 🎤 デビュー → ⭐ → 💫 センター → 🏟️ → 👑 レジェンド</span>` },
    ];

    for (let k = 0; k < slides.length; k++) {
      const s = slides[k];
      await new Promise((res) => {
        overlay(`<div class="tut"><div class="tut-step">${k + 1} / ${slides.length}</div><div class="tut-e">${s.e}</div><div class="tut-t">${s.t}</div><div class="tut-b">${s.b}</div>
          <button class="btn big" data-tut="next">${k + 1 < slides.length ? 'つぎへ ▶' : 'はじめる！ ✨'}</button></div>`, {
          closeOnTap: false,
          onMount: (el, close) => { el.querySelector('[data-tut]').addEventListener('click', () => { sfx.tap(); close(); res(); }); },
        });
      });
    }
    sfx.buzzer();
  }

  // アップデートのお知らせ（UPDATE_NOTE.id が変わった時に1回だけ出す）
  // 月が かわって 最初に ひらいた時に 1回だけ、先月の ふりかえり（おこづかい・BIG WIN）と 今月の さくせんを 見せる。計算は おこづかいと おなじ
  function recapDue() {
    const prev = addDays(todayStr().slice(0, 7) + '-01', -1).slice(0, 7);
    // おこづかいの ルール（2026-10 から）より前の月は 出さない
    if (prev < RECAP_FROM || S.recapSeen === prev || ALLOWANCE.on === false) return null;
    return Object.keys(S.days).some((k) => k.startsWith(prev) && S.days[k].pts > 0) ? prev : null;
  }
  function monthRecap(prev) {
    S.recapSeen = prev; save();
    const a = allowanceFor(prev); const A = ALLOWANCE;
    const pm = Number(prev.slice(5)); const nm = Number(todayStr().slice(5, 7));
    const en = (n) => n.toLocaleString('ja-JP') + 'えん';
    sfx.fanfare(); confetti(160);
    return overlay(`<div class="tut wn"><div class="tut-step">${nm}がつ スタート！</div>${UPDATE_NOTE.img ? `<img class="wn-img" src="${esc(UPDATE_NOTE.img)}" alt="" onerror="this.remove()">` : ''}<div class="tut-t">${pm}がつの ふりかえり</div>
      <div class="tut-b">💰 ${pm}がつの おこづかい <b>${en(a.total)}</b><br>（きほん ${en(a.base)} ＋ がんばりボーナス <b>+${en(a.bonus)}</b>）<br>
      🌟 BIG WIN <b>${a.bigs}かい</b> ・ べんきょうした日 ${a.studied}日<br><br>
      <b>${nm}がつの さくせん</b><br>まいにち ① べんきょう → ② ゲーム ${SHORT_LEN}もん → ③ ガチャ！<br>べんきょう ${A.bigWinMissions}つで おこづかい <b>+${en(A.bigWin)}</b>。がんばった 日の ぶんだけ ふえるよ</div></div>`, { lockMs: 900 });
  }
  function whatsNew() {
    sfx.fanfare(); confetti(120);
    return overlay(`<div class="tut wn"><div class="tut-step">NEW!</div>${UPDATE_NOTE.img ? `<img class="wn-img" src="${esc(UPDATE_NOTE.img)}" alt="" onerror="this.remove()">` : '<div class="tut-e">🆕</div>'}<div class="tut-t">${esc(UPDATE_NOTE.title)}</div>
      <div class="tut-b">${UPDATE_NOTE.items.map((x) => `<div class="wn-i">${x}</div>`).join('')}</div></div>`, { lockMs: 900 });
  }

  // ---------- 起動 ----------
  async function onboarding() {
    $('#app').innerHTML = '';
    await new Promise((res) => {
      overlay(`<div style="font-size:90px">🌟</div><div class="lvup-title" style="font-size:42px">STAR STUDY</div>
        <p class="note" style="text-align:center;margin:10px 0 18px">毎日1つ、キラッとクリアしよう。<br>連続日数・ランクアップ・ガチャで強くなる！</p>
        <input class="inp" id="obnick" placeholder="ニックネーム" maxlength="12" style="width:260px;text-align:center">
        <button class="btn big" id="obgo" style="width:260px;margin-top:12px">スタート！ ✨</button>`, {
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
      <div style="font-size:84px">🌟</div>
      <div class="lvup-title" style="font-size:38px">STAR STUDY</div>
      <p class="ins-lead">まずは <b>ホーム画面に追加</b> してね！<br>ホーム画面のアイコンから開いたときだけ、記録がおうちに届くよ。</p>
      <ol class="ins-steps">
        <li>画面の下（または上）にある <b>共有ボタン</b> <span class="ins-ic">⬆︎</span> をタップ</li>
        <li>メニューを下にスクロールして <b>「ホーム画面に追加」</b> をタップ</li>
        <li>右上の <b>「追加」</b> をタップ</li>
        <li>ホーム画面にできた <b>🌟 STAR STUDY</b> のアイコンから開く</li>
      </ol>
      <p class="note" style="text-align:center">※ このSafariの画面では使わないでね（記録が別々になっちゃうよ）</p></div>`;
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
    render();
    sessionBegin();
    // 先月の ふりかえり → アップデートの お知らせ の順に 1つずつ 出す
    (async () => {
      const rc = recapDue(); if (rc) await monthRecap(rc);
      if (S.seenUpdate !== UPDATE_NOTE.id) { S.seenUpdate = UPDATE_NOTE.id; save(); await whatsNew(); }
    })();
    flush();
    checkCheers();
    syncBank();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  boot();
})();
