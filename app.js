/* ================= 小工具 ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const r5 = x => Math.round(x / 5) * 5;
const ymd = d => { const z = new Date(d); return z.getFullYear() + '-' + String(z.getMonth() + 1).padStart(2, '0') + '-' + String(z.getDate()).padStart(2, '0'); };
const EX = RIG.EX;

/* ================= 進度儲存（雲端 db，失敗時用瀏覽器） ================= */
const DEF = () => ({ ver: 1, xp: 0, sessions: [], badges: {}, lvAdj: 0, totals: { sec: 0, kcal: 0, sets: 0 },
  settings: { h: 165, w: 68, a: 35, exp: 1, impact: 'high', music: true, voice: true } });
const Store = {
  data: DEF(), ref: null, saving: Promise.resolve(),
  loadLocal() { try { const v = JSON.parse(localStorage.getItem('wk-progress') || 'null'); if (v && v.ver) this.data = Object.assign(DEF(), v); } catch (e) {} },
  async connect() {
    try {
      if (!window.claude || !claude.use) return;
      const [user, db] = await Promise.all([claude.use('user'), claude.use('db')]);
      if (!user || !db) return;
      const id = await user.id(); if (!id) return;
      this.ref = db.collection('data/users/' + id).doc('progress');
      const snap = await Promise.race([this.ref.get(), new Promise((_, j) => setTimeout(() => j('timeout'), 10000))]);
      if (snap.exists) {
        const remote = snap.data();
        const lc = (this.data.sessions || []).length, rc = (remote.sessions || []).length;
        if (rc >= lc) { this.data = Object.assign(DEF(), JSON.parse(JSON.stringify(remote))); this.saveLocal(); onStoreLoaded(); }
        else this.save();
      } else if (this.data.sessions.length) this.save();
    } catch (e) { this.ref = null; }
  },
  saveLocal() { try { localStorage.setItem('wk-progress', JSON.stringify(this.data)); } catch (e) {} },
  save() {
    this.saveLocal();
    if (!this.ref) return;
    const body = JSON.parse(JSON.stringify(this.data));
    this.saving = this.saving.then(() => this.ref.set(body)).catch(() => {});
  }
};
/* 備份與還原：把紀錄下載成檔案，換裝置或清資料後再匯入 */
function backupData() {
  const D = Store.data, body = JSON.stringify({ app: '居家燃脂週計畫', exportedAt: new Date().toISOString(), data: D }, null, 1);
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
  a.download = `居家燃脂備份_${ymd(new Date())}.json`; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  $('backup-msg').textContent = `已下載備份檔（${D.sessions.filter(s => s.complete).length} 次完成紀錄、${D.xp} 經驗值），請收好這個檔案。`;
}
function restoreData(file) {
  const msg = $('backup-msg'), rd = new FileReader();
  rd.onload = () => {
    let v; try { v = JSON.parse(rd.result); v = v && v.data ? v.data : v; } catch (e) { v = null; }
    if (!v || !v.ver || !Array.isArray(v.sessions) || !v.settings) { msg.textContent = '這不是這個網站的備份檔，請重新選擇。'; return; }
    const n = v.sessions.filter(s => s.complete).length;
    if (!confirm(`要用這個備份檔取代目前的紀錄嗎？\n備份裡有 ${n} 次完成紀錄、${v.xp || 0} 經驗值。\n目前的紀錄會被覆蓋。`)) { msg.textContent = '已取消，紀錄沒有變動。'; return; }
    Store.data = Object.assign(DEF(), v); Store.save();
    for (const k in monthCache) delete monthCache[k];
    renderProgress(); renderSetup();
    msg.textContent = `還原完成：${n} 次完成紀錄、${Store.data.xp} 經驗值。`;
  };
  rd.onerror = () => { msg.textContent = '讀取檔案失敗，請再試一次。'; };
  rd.readAsText(file);
}
$('btn-backup').onclick = backupData;
$('btn-restore').onclick = () => { $('restore-file').value = ''; $('restore-file').click(); };
$('restore-file').onchange = e => { const f = e.target.files[0]; if (f) restoreData(f); };
let settingsTimer = null;
function saveSettingsSoon() { Store.saveLocal(); clearTimeout(settingsTimer); settingsTimer = setTimeout(() => Store.save(), 1500); }

/* ================= 強度、時間與每月隨機菜單 ================= */
const LVN = ['入門', '中等', '進階'];
const ROUND_REST = [90, 75, 60];
const WORK_DYN = [30, 40, 45], WORK_HOLD = [20, 30, 40];
// 休息 / 運動 的比例，依動作強度分三類
const RATIO = { high: [1.5, 1.0, 0.5], mid: [1.0, 0.5, 0.34], low: [0.75, 0.5, 0.34] };
const ratioOf = ex => ex.int >= 4 ? RATIO.high : ex.int === 3 ? RATIO.mid : RATIO.low;
/* 每次運動總時間（含熱身、收操）：參考 ACSM 減重建議每週 250 分鐘以上效果較明顯，一週 6 天
   入門 30 分（一週約 2.5 小時，先養成習慣）、中等 40 分、進階 45 分（一週約 4.5 小時）；恢復日較短 */
const TARGET_MIN = [30, 40, 45], RECOVERY_MIN = [15, 20, 20];
/* 強度提升要達標：每完成 6 次訓練（一週）檢查一次
   達標＝6 次都完成 90% 以上的組數，且回報「太累了」不超過 1 次 → 下週時間 +5%；連續達標 4 週升一個程度（入門→中等→進階）
   回報「太累了」3 次以上 → 退一階；其他情況維持不變 */
const PASS_RATE = .9, STAGE_MAX = 3;
const sessOk = s => !s.setsTotal || s.sets / s.setsTotal >= PASS_RATE;
function baseLevel() {
  const S = Store.data.settings, m = S.h / 100, bmi = S.w / (m * m);
  let lv = S.exp; const why = ['運動經驗「' + ['新手', '偶爾', '規律'][S.exp] + '」起算'];
  if (bmi >= 27) { lv--; why.push('身體質量指數 27 以上先降一級，保護膝蓋'); }
  if (bmi >= 35) { lv--; why.push('身體質量指數 35 以上再降一級'); }
  if (S.a >= 60) { lv--; why.push('60 歲以上降一級'); }
  else if (S.a >= 50 && lv === 2) { lv--; why.push('50 歲以上進階改中等'); }
  return { lv: Math.max(0, Math.min(2, lv)), why, bmi };
}
function progress() {
  const D = Store.data, base = baseLevel().lv, done = D.sessions.slice(D.progFrom || 0).filter(s => s.complete && s.day);
  let stage = 0, lvB = 0, ups = 0; const blocks = Math.floor(done.length / 6);
  for (let b = 0; b < blocks; b++) {
    const blk = done.slice(b * 6, b * 6 + 6), ok = blk.every(sessOk), tired = blk.filter(x => x.feel === -1).length;
    if (ok && tired <= 1) { if (stage >= STAGE_MAX && base + lvB < 2) { lvB++; stage = 0; ups++; } else stage = Math.min(base + lvB >= 2 ? 4 : STAGE_MAX, stage + 1); }
    else if (tired >= 3) { if (stage > 0) stage--; else if (base + lvB > 0) { lvB--; stage = 2; } }
  }
  const cur = done.slice(blocks * 6);
  return { stage, lvB, ups, base, factor: 1 + .05 * stage, cur: { n: cur.length, ok: cur.filter(sessOk).length, tired: cur.filter(x => x.feel === -1).length } };
}
function progOf() { const g = progress(); return { stage: g.stage, factor: g.factor }; }

/* 動作依訓練部位分類（隨機抽選用） */
const CAT = {
  cardio: ['jack', 'squatjack', 'highknees', 'buttkick', 'jumprope', 'mc', 'burpee', 'squatjump', 'forwardhop', 'jog'],
  lowcardio: ['stepjack', 'marchfast', 'sidestep', 'marchpunch', 'kneedrive', 'kneehug', 'burpeestep', 'mcslow', 'crosstoe', 'obliquecrunch'],
  quad: ['squat', 'halfsquat', 'backlunge', 'fwdlunge', 'wallsit', 'wallsit_easy', 'squatreach', 'squathold', 'stepup'],
  post: ['bridge', 'bridge1', 'goodmorning', 'sldl', 'donkeykick', 'kickback'],
  hip: ['sidelunge', 'sidelegraise', 'sumosquat', 'calfraise'],
  push: ['pushup', 'kneepush', 'wallpush', 'crabdip', 'shouldertap'],
  back: ['superman', 'swimmer', 'ywraise', 'birddog'],
  core: ['plank', 'kneeplank', 'plankleg', 'sideplank', 'bearhold', 'deadbug', 'crunch', 'bicycle', 'legraise', 'reversecrunch'],
  warm: ['march', 'armcircle', 'stepjack', 'halfsquat', 'kneehug', 'calfraise', 'sidestep', 'marchpunch', 'catcow'],
  flow: ['catcow', 'birddog', 'bridge', 'kneehug', 'calfraise', 'deadbug']
};
const FALLBACK = { cardio: ['lowcardio'], lowcardio: ['cardio'], quad: ['hip', 'post'], post: ['hip', 'quad'], hip: ['post', 'quad'], push: ['back', 'core'], back: ['core'], core: ['back'] };
/* 收操伸展：每個伸展拉到的部位，以及每類訓練需要放鬆的部位 */
const STRETCH = { quad: ['quad'], hipflexor: ['hipflex', 'quad'], hamstring: ['ham'], fold: ['ham', 'back'], seatedfold: ['ham', 'back'], figure4: ['glute'],
  kneestochest: ['glute', 'back'], butterfly: ['groin'], calfstretch: ['calf'], downdog: ['calf', 'ham', 'shoulder'], chest: ['chest'], tricep: ['tri'],
  crossarm: ['shoulder'], puppy: ['shoulder', 'back'], childpose: ['back'], catcow: ['back'], cobra: ['abs'], sidebend: ['abs'], neck: ['neck'] };
const NEEDS = { cardio: ['calf', 'quad', 'ham'], lowcardio: ['calf', 'quad', 'hipflex'], quad: ['quad', 'hipflex'], post: ['ham', 'glute'], hip: ['groin', 'glute'],
  push: ['chest', 'tri', 'shoulder', 'neck'], back: ['back', 'shoulder', 'neck'], core: ['abs', 'back'] };
const CAT_NAME = { cardio: '心肺有氧', lowcardio: '低衝擊有氧', quad: '大腿前側', post: '臀部與大腿後側', hip: '臀部外側與大腿內側', push: '胸部與手臂', back: '背部', core: '核心' };
function partOf(id) {
  if (STRETCH[id]) return '伸展' + STRETCH[id].map(p => PART_NAME[p]).join('、');
  for (const c in CAT_NAME) if (CAT[c].includes(id)) return CAT_NAME[c];
  return '全身活動';
}
const PART_NAME = { quad: '大腿前側', hipflex: '髖部前側', ham: '大腿後側', glute: '臀部', groin: '大腿內側', calf: '小腿', chest: '胸部', tri: '手臂後側', shoulder: '肩膀', back: '背部', abs: '腹部', neck: '頸部' };
/* 相似動作：同一天只排其中一個 */
const FAMILY = [['bridge', 'bridge1'], ['wallsit', 'wallsit_easy', 'squathold'], ['plank', 'plankleg', 'kneeplank'], ['pushup', 'kneepush', 'wallpush'], ['mc', 'mcslow'],
  ['burpee', 'burpeestep'], ['march', 'marchfast', 'marchpunch', 'jog'], ['squat', 'halfsquat', 'squatjump', 'squatreach'], ['jack', 'stepjack', 'squatjack'], ['crunch', 'bicycle', 'reversecrunch'],
  ['kneedrive', 'kneehug'], ['backlunge', 'fwdlunge'], ['sumosquat', 'squatjack'], ['superman', 'swimmer', 'ywraise'], ['highknees', 'buttkick', 'jog']];
const famOf = id => FAMILY.filter(f => f.includes(id)).flat();
const HIGH_IMPACT = new Set(['jack', 'squatjack', 'highknees', 'buttkick', 'jumprope', 'burpee', 'squatjump', 'forwardhop', 'jog']);
const EASY_ONLY = new Set(['kneepush', 'wallpush', 'kneeplank', 'wallsit_easy', 'halfsquat']); // 中等以上不排
const BEGIN_OK = new Set(['sumosquat', 'squatreach', 'mcslow', 'bearhold', 'burpeestep', 'crosstoe', 'backlunge', 'plank', 'squathold', 'stepup']); // 入門可做的 3 級動作
function allowed(id, lv, low) {
  const ex = EX[id]; if (!ex) return false;
  if (low && HIGH_IMPACT.has(id)) return false;
  if (lv === 0) return ex.int <= 2 || BEGIN_OK.has(id);
  if (EASY_ONLY.has(id)) return false;
  return ex.int <= (lv === 1 ? 4 : 5);
}
/* 一週 6 天，依訓練部位排主訓練（每格是一個部位），第 7 天休息 */
const DAYS = [null,
  { name: '全身燃脂（一）', tpl: ['cardio', 'quad', 'push', 'post', 'core', 'cardio'] },
  { name: '下半身＋心肺', tpl: ['cardio', 'quad', 'post', 'hip', 'cardio'] },
  { name: '主動恢復', recovery: true },
  { name: '上半身＋核心', tpl: ['push', 'core', 'back', 'push', 'core'] },
  { name: '全身燃脂（二）', tpl: ['cardio', 'quad', 'back', 'cardio', 'core'] },
  { name: '低衝擊有氧', tpl: ['lowcardio', 'hip', 'lowcardio', 'post', 'lowcardio'] },
  { name: '休息', rest: true }];
const COOL_N = [4, 4, 0, 4, 4, 3]; // 每天收操幾個伸展（一週剛好用到全部 19 個，不重複）
/* 第幾週（0 起算）：每完成 6 次訓練算一週 */
function weekIdx() { return Math.floor(Store.data.sessions.filter(s => s.complete && s.day).length / 6); }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function userSeed() { const D = Store.data; if (!D.seed) { D.seed = 1 + Math.floor(Math.random() * 2e9); Store.saveLocal(); } return D.seed; }
/* 每 4 週（一個月）隨機排一次：同一週裡動作不重複、整個月每天的組合都不同，
   每次從「這個月用最少次」的動作裡隨機抽，讓所有動作輪得到 */
const monthCache = {};
function monthPlan(m, lv, low) {
  const key = [userSeed(), m, lv, low].join('|'); if (monthCache[key]) return monthCache[key];
  const R = rng(userSeed() * 31 + m * 7919 + lv * 101 + (low ? 7 : 0));
  const used = {}, sigs = new Set(), weeks = [];
  const pickLeast = (pool) => { const min = Math.min(...pool.map(id => used[id] || 0)), best = pool.filter(id => (used[id] || 0) === min);
    const id = best[Math.floor(R() * best.length)]; used[id] = (used[id] || 0) + 1; return id; };
  const draw = (cat, avoid) => {
    let pool = [];
    for (const c of [cat].concat(FALLBACK[cat] || [], ['core', 'lowcardio'])) { pool = CAT[c].filter(id => allowed(id, lv, low) && !avoid.has(id)); if (pool.length) break; }
    if (!pool.length) pool = CAT[cat].filter(id => allowed(id, lv, low));
    const id = pickLeast(pool); avoid.add(id); famOf(id).forEach(x => avoid.add(x)); return id;
  };
  for (let w = 0; w < 4; w++) {
    const wk = [null], weekUsed = new Set();
    for (let d = 1; d <= 6; d++) {
      const DAY = DAYS[d];
      if (DAY.recovery) { wk.push({ recovery: true }); continue; }
      let main, tries = 0;
      do { const av = new Set(weekUsed); main = DAY.tpl.map(c => draw(c, av)); tries++; }
      while (sigs.has(main.slice().sort().join()) && tries < 20);
      sigs.add(main.slice().sort().join()); main.forEach(id => weekUsed.add(id));
      wk.push({ main });
    }
    // 收操：依當天練到的部位挑伸展，整週一起分配（每次挑「最需要」的那一天和伸展配對），一週內不重複
    const coolUsed = new Set(), need = {}, cap = {};
    for (let d = 1; d <= 6; d++) { if (wk[d].recovery) continue; wk[d].cool = []; cap[d] = COOL_N[d - 1]; need[d] = {};
      DAYS[d].tpl.forEach(c => (NEEDS[c] || []).forEach((pt, i) => need[d][pt] = (need[d][pt] || 0) + 3 - i)); }
    const jit = {}; Object.keys(STRETCH).forEach(id => jit[id] = R() * .4);
    for (;;) {
      let best = null, bs = -1;
      for (const d in cap) if (cap[d] > 0) for (const id in STRETCH) if (!coolUsed.has(id)) {
        const sc = STRETCH[id].reduce((a, pt) => a + (need[d][pt] || 0), 0) + jit[id]; if (sc > bs) { bs = sc; best = [d, id]; } }
      if (!best) break;
      const [d, id] = best; wk[d].cool.push(id); coolUsed.add(id); cap[d]--; STRETCH[id].forEach(pt => need[d][pt] = (need[d][pt] || 0) * .3);
    }
    for (let d = 1; d <= 6; d++) {
      const day = wk[d]; if (day.recovery) continue;
      day.coolParts = [...new Set(day.cool.flatMap(id => STRETCH[id]))].map(pt => PART_NAME[pt]);
      const av = new Set(day.main.concat('march'));
      day.warm = ['march'].concat([0, 1, 2, 3].map(() => draw('warm', av)));
    }
    // 恢復日：活動度動作＋全身伸展
    const rd = wk[3], fa = new Set(weekUsed);
    rd.flow = ['march', 'armcircle'].concat([0, 1, 2].map(() => draw('flow', fa)), ['downdog', 'childpose', 'hamstring', 'quad']);
    weeks.push(wk);
  }
  return (monthCache[key] = weeks);
}
let curDay = 1, weekView = 0;
function suggestDay() {
  const done = Store.data.sessions.filter(s => s.complete && s.day);
  if (!done.length) return 1;
  const last = done[done.length - 1];
  return last.date === ymd(new Date()) ? last.day : (last.day % 6) + 1;
}

function bmiCat(b) { return b < 18.5 ? ['過輕', 'cool'] : b < 24 ? ['正常', 'ok'] : b < 27 ? ['過重', 'warn'] : ['肥胖', 'hot']; }
function levelOf() {
  const B = baseLevel(), g = progress(), lv = Math.max(0, Math.min(2, B.lv + g.lvB)), why = B.why.slice();
  if (g.lvB > 0) why.push(`連續達標，升了 ${g.lvB} 級`); else if (g.lvB < 0) why.push('回報太累，降一級');
  return { lv, why, bmi: B.bmi };
}
const SW = 5, PREP = 10; // 換動作、準備時間（秒）
function compute(dayN, wOv) {
  const n = dayN || curDay, DAY = DAYS[n], S = Store.data.settings, { lv, why, bmi } = levelOf(), low = S.impact === 'low';
  const w = wOv == null ? weekIdx() : wOv, pg = progOf(), day = monthPlan(Math.floor(w / 4), lv, low)[w % 4][n];
  const base = { bmi, lv, low, why, lowRec: bmi >= 30 || S.a >= 60, day: n, dayName: DAY.name, week: w + 1, prog: pg };
  const target = Math.round((DAY.recovery ? RECOVERY_MIN[lv] : TARGET_MIN[lv]) * 60 * pg.factor);
  base.target = target;
  if (DAY.recovery) {
    const per = r5((target - PREP - (day.flow.length - 1) * 10) / day.flow.length);
    const main = day.flow.map(id => { const ex = EX[id]; return { ex, work: per, rest: 10, reps: null, cycle: ex.cycle ? ex.cycle[0] : null }; });
    return Object.assign(base, { recovery: true, main, rounds: 1, rrest: 30, warm: [], cool: [] });
  }
  // 熱身約 15%、收操約 13% 的時間，其餘給主訓練
  const wEach = Math.max(40, Math.min(75, r5((target * .15 - PREP - (day.warm.length - 1) * SW) / day.warm.length)));
  const cEach = Math.max(40, Math.min(75, r5((target * .13 - PREP - (day.cool.length - 1) * SW) / day.cool.length)));
  const warm = day.warm.map(id => ({ ex: EX[id], work: wEach, cycle: EX[id].cycle ? EX[id].cycle[1] : null }));
  const cool = day.cool.map(id => ({ ex: EX[id], work: cEach }));
  const warmT = PREP + wEach * warm.length + SW * (warm.length - 1), coolT = PREP + cEach * cool.length + SW * (cool.length - 1);
  const M = target - warmT - coolT - PREP, rrest = ROUND_REST[lv];
  const raw = day.main.map(id => { const ex = EX[id], work = ex.hold && !ex.sides ? WORK_HOLD[lv] : WORK_DYN[lv]; return { ex, work, rest: Math.max(15, work * ratioOf(ex)[lv]) }; });
  const roundDur = raw.reduce((a, it) => a + it.work + it.rest, 0) - raw[raw.length - 1].rest;
  const rounds = Math.max(2, Math.round((M + rrest) / (roundDur + rrest)));
  const f = Math.max(.7, Math.min(1.6, (M - (rounds - 1) * rrest) / (rounds * roundDur)));
  const main = raw.map(it => { const ex = it.ex, work = r5(Math.min(ex.hold ? 60 : 75, it.work * f)), rest = Math.max(15, r5(it.rest * f));
    const cyc = ex.cycle ? ex.cycle[lv] : null, reps = ex.hold || !cyc ? null : Math.round(work / cyc * ex.per);
    return { ex, work, rest, reps, cycle: ex.hold ? null : cyc }; });
  return Object.assign(base, { main, rounds, rrest, warm, cool, coolParts: day.coolParts });
}
function buildTimeline(P) {
  const tl = [];
  if (P.warm.length) tl.push({ ph: 'prep', sec: 'warm', dur: PREP, item: P.warm[0], label: '熱身準備' });
  P.warm.forEach((it, i) => {
    tl.push({ ph: 'work', sec: 'warm', dur: it.work, item: it });
    if (i < P.warm.length - 1) tl.push({ ph: 'switch', sec: 'warm', dur: 5, item: P.warm[i + 1] });
  });
  tl.push({ ph: 'prep', sec: 'main', dur: PREP, item: P.main[0], label: P.recovery ? '伸展準備' : '主訓練準備' });
  for (let r = 1; r <= P.rounds; r++) {
    P.main.forEach((it, i) => {
      tl.push({ ph: 'work', sec: 'main', dur: it.work, item: it, round: r, idx: i });
      if (i < P.main.length - 1) tl.push({ ph: 'rest', sec: 'main', dur: it.rest, item: P.main[i + 1], round: r });
      else if (r < P.rounds) tl.push({ ph: 'rrest', sec: 'main', dur: P.rrest, item: P.main[0], round: r + 1 });
    });
  }
  if (P.cool.length) tl.push({ ph: 'prep', sec: 'cool', dur: PREP, item: P.cool[0], label: '收操準備' });
  P.cool.forEach((it, i) => {
    tl.push({ ph: 'work', sec: 'cool', dur: it.work, item: it });
    if (i < P.cool.length - 1) tl.push({ ph: 'switch', sec: 'cool', dur: 5, item: P.cool[i + 1] });
  });
  return tl;
}
const tlTotal = tl => tl.reduce((a, s) => a + s.dur, 0);
function estKcal(P, tl) {
  const w = Store.data.settings.w;
  return tl.reduce((a, s) => a + (s.ph === 'work' ? s.item.ex.met : 2.0) * w * s.dur / 3600, 0);
}

/* ================= 成就 ================= */
const RANKS = [[0, '新芽'], [200, '起跑者'], [600, '燃脂者'], [1200, '鐵人'], [2500, '傳說']];
function rankOf(xp) {
  let i = 0; while (i + 1 < RANKS.length && xp >= RANKS[i + 1][0]) i++;
  const cur = RANKS[i], nxt = RANKS[i + 1];
  return { i, name: cur[1], from: cur[0], to: nxt ? nxt[0] : null, next: nxt ? nxt[1] : null };
}
const BADGES = [
  ['first', '起跑線', '完成第一次訓練', 'M12 3l2.4 5 5.6.8-4 3.9.9 5.5L12 15.6 7.1 18.2l.9-5.5-4-3.9 5.6-.8z'],
  ['full', '全勤', '一次訓練沒有跳過任何一組', 'M5 12.5l4.2 4.2L19 7'],
  ['warm', '暖身好習慣', '熱身和收操都完整做完', 'M12 3c3 4 5 6.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 2 1.3 3 2.5 3.5C11 9 11 6 12 3z'],
  ['kcal100', '小火苗', '累計消耗 100 大卡', 'M12 4c2 3 4 5 4 8a4 4 0 0 1-8 0c0-1.5.7-2.6 1.5-3.4.3 1.4 1 2.2 1.9 2.6C11 9 11 6.5 12 4z'],
  ['kcal500', '大火爐', '累計消耗 500 大卡', 'M12 2c3.5 4.5 6 7.5 6 11.5a6 6 0 0 1-12 0c0-2.5 1.2-4.3 2.4-5.4.4 2.3 1.5 3.4 2.8 4C10.8 9 10.6 5.5 12 2z'],
  ['min60', '一小時俱樂部', '累計運動 60 分鐘', 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 3v5l3.5 2'],
  ['streak3', '三天不間斷', '連續 3 天都有運動', 'M4 17l5-5 3.5 3.5L20 8M15 8h5v5'],
  ['early', '早起鳥', '早上 8 點前完成訓練', 'M4 16h16M7 16a5 5 0 0 1 10 0M12 5v3M5.5 9.5l2 1.5M18.5 9.5l-2 1.5'],
  ['levelup', '升級了', '第一次把強度往上調', 'M12 19V6M6 12l6-6 6 6'],
  ['week', '完美一週', '同一週完成 6 天訓練', 'M5 5h14v14H5zM5 9h14M9 13h2M13 13h2M9 16h2'],
  ['all6', '六天全制霸', '第 1 到第 6 天都完成過', 'M12 3l7 4v6c0 4-3 7-7 8-4-1-7-4-7-8V7z']
];
function streakOf(sessions) {
  const days = new Set(sessions.filter(s => s.complete).map(s => s.date));
  let d = new Date(); if (!days.has(ymd(d))) d.setDate(d.getDate() - 1);
  let n = 0; while (days.has(ymd(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function weekDays(sessions) {
  const now = new Date(), mon = new Date(now); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  const days = new Set(sessions.filter(s => s.complete).map(s => s.date));
  return [...Array(7)].map((_, i) => { const d = new Date(mon); d.setDate(d.getDate() + i); return { d: ymd(d), done: days.has(ymd(d)), today: ymd(d) === ymd(now) }; });
}
function checkBadges(D, sess) {
  const got = [], has = k => D.badges[k], give = k => { if (!has(k)) { D.badges[k] = sess.date; got.push(k); } };
  if (sess.complete) give('first');
  if (sess.complete && sess.skips === 0) give('full');
  if (sess.warmFull && sess.coolFull) give('warm');
  if (D.totals.kcal >= 100) give('kcal100');
  if (D.totals.kcal >= 500) give('kcal500');
  if (D.totals.sec >= 3600) give('min60');
  if (streakOf(D.sessions) >= 3) give('streak3');
  if (sess.complete && new Date(sess.at).getHours() < 8) give('early');
  if (weekDays(D.sessions).filter(x => x.done).length >= 6) give('week');
  if ([1, 2, 3, 4, 5, 6].every(n => D.sessions.some(x => x.complete && x.day === n))) give('all6');
  return got;
}
const badgeSvg = (p, cls) => `<svg viewBox="0 0 24 24" class="${cls || ''}" aria-hidden="true"><path d="${p}"/></svg>`;

/* ================= 首頁 ================= */
function renderProgress() {
  const D = Store.data, R = rankOf(D.xp);
  $('pg-rank').textContent = R.name;
  $('pg-xp').textContent = D.xp + ' 經驗值';
  $('pg-next').textContent = R.to ? `再 ${R.to - D.xp} 經驗值升到「${R.next}」` : '已達最高等級';
  $('pg-bar').style.width = (R.to ? (D.xp - R.from) / (R.to - R.from) * 100 : 100) + '%';
  $('pg-streak').innerHTML = streakOf(D.sessions) + '<small>天</small>';
  $('pg-min').innerHTML = Math.round(D.totals.sec / 60) + '<small>分鐘</small>';
  $('pg-kcal').innerHTML = Math.round(D.totals.kcal) + '<small>大卡</small>';
  const wk = weekDays(D.sessions), nm = ['一', '二', '三', '四', '五', '六', '日'];
  $('pg-week').innerHTML = wk.map((x, i) => `<span class="wd${x.done ? ' done' : ''}${x.today ? ' today' : ''}" title="${x.d}">${nm[i]}</span>`).join('');
  $('pg-weekn').textContent = `本週 ${wk.filter(x => x.done).length} / 6 天`;
  $('pg-badges').innerHTML = BADGES.map(([k, n, d, p]) => `<li class="badge${D.badges[k] ? ' on' : ''}" title="${esc(d)}">${badgeSvg(p)}<b>${esc(n)}</b><span>${D.badges[k] ? esc(D.badges[k]) : esc(d)}</span></li>`).join('');
  $('pg-bcount').textContent = `${Object.keys(D.badges).length} / ${BADGES.length}`;
}
function renderSetup() {
  curDay = suggestDay();
  const S = Store.data.settings, P = compute(curDay);
  $('btn-go').textContent = `看第 ${curDay} 天的計畫：${DAYS[curDay].name}`;
  $('o-day').textContent = `今天建議：第 ${curDay} 天・${DAYS[curDay].name}`;
  $('in-h').value = S.h; $('in-w').value = S.w; $('in-a').value = S.a;
  $('opt-music').checked = S.music; $('opt-voice').checked = S.voice;
  $('o-bmi').textContent = P.bmi.toFixed(1);
  const [c, cls] = bmiCat(P.bmi); $('o-bmicat').textContent = c; $('o-bmicat').className = 'pill ' + cls;
  $('o-bmimark').style.left = Math.max(0, Math.min(100, (P.bmi - 15) / 20 * 100)) + '%';
  $('o-level').textContent = LVN[P.lv];
  $('o-why').textContent = P.why.join('；') + '。';
  const tl = buildTimeline(P);
  $('o-time').innerHTML = Math.round(tlTotal(tl) / 60) + '<small>分鐘</small>';
  $('o-kcal').innerHTML = Math.round(estKcal(P, tl)) + '<small>大卡</small>';
  $('o-rounds').innerHTML = P.rounds + '<small>輪</small>';
  $('o-sets').innerHTML = P.rounds * P.main.length + '<small>組</small>';
  const hint = $('imp-hint');
  hint.hidden = !(P.lowRec && S.impact === 'high');
  if (!hint.hidden) hint.textContent = '依你的身體質量指數或年齡，建議選「低衝擊版」，對膝蓋比較友善。';
  document.querySelectorAll('#seg-exp button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === S.exp));
  document.querySelectorAll('#seg-imp button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S.impact));
}
const dots = n => `<span class="dots" aria-label="強度 ${n} / 5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
function renderPlan() {
  const S = Store.data.settings, P = compute(curDay), tl = buildTimeline(P);
  $('p-eyebrow').textContent = `第 ${P.week} 週・第 ${curDay} 天`;
  $('p-title').textContent = P.dayName;
  $('p-sub').textContent = `身高 ${S.h} 公分・體重 ${S.w} 公斤・${LVN[P.lv]}強度・${P.low ? '低衝擊版' : '一般版'}・約 ${Math.round(tlTotal(tl) / 60)} 分鐘・預估 ${Math.round(estKcal(P, tl))} 大卡`;
  $('sec-warm').hidden = !P.warm.length; $('sec-cool').hidden = !P.cool.length;
  $('p-warm').innerHTML = P.warm.map(it => `<li><span class="nm">${esc(it.ex.name)}</span><span class="tm">${it.work} 秒</span></li>`).join('');
  $('h-main').textContent = P.recovery ? '伸展與放鬆' : '主訓練';
  $('p-main').innerHTML = P.main.map((it, i) => `<tr><td><b>${esc(it.ex.name)}</b></td><td>${dots(it.ex.int)}</td><td class="n">${it.work} 秒</td><td class="n">${i < P.main.length - 1 ? it.rest + ' 秒' : '—'}</td><td class="n">${it.reps ? '約 ' + it.reps + ' 下' : it.ex.hold ? '撐住' : '慢慢做'}</td></tr>`).join('');
  $('p-roundnote').textContent = (P.recovery ? `今天是恢復日，強度低、動作慢，每個動作之間 10 秒換動作。` : `以上 ${P.main.length} 個動作為一輪，共 ${P.rounds} 輪，每輪之間休息 ${P.rrest} 秒。`)
    + `全程含熱身與收操約 ${Math.round(tlTotal(tl) / 60)} 分鐘（建議 ${Math.round(P.target / 60)} 分鐘${P.prog.stage ? `，已達標加長 ${P.prog.stage * 5}%` : ''}）。動作依訓練部位每月隨機排，一週內不重複。`;
  { const g = progress(), c = g.cur;
    $('p-prog').innerHTML = `<b>加強標準</b>：每完成 6 次為一週，6 次都做完 90% 以上的組數，而且回報「太累了」不超過 1 次，就算達標 → 下週時間 +5%；連續達標 4 週升一個程度（${LVN.join('→')}）。回報太累 3 次以上會退一階。<br>`
      + `<b>目前</b>：${LVN[P.lv]}・第 ${g.stage + 1} 階（時間 ${100 + g.stage * 5}%）。這週已完成 ${c.n} / 6 次，達標 ${c.ok} 次，回報太累 ${c.tired} 次。`; }
  $('p-coolnote').textContent = P.coolParts && P.coolParts.length ? `針對今天練到的部位放鬆：${P.coolParts.join('、')}。` : '';
  $('p-cool').innerHTML = P.cool.map(it => `<li><span class="nm">${esc(it.ex.name)}</span><span class="tm">${it.work} 秒</span></li>`).join('');
  const D = Store.data, sug = suggestDay(), w0 = weekIdx(), wv = w0 + weekView;
  // 一週菜單：列出每天的主訓練動作，出現在兩天以上的動作標出來
  const menu = DAYS.map((d, n) => !d || d.rest ? [] : compute(n, wv).main.map(m => m.ex));
  const cnt = {}; menu.forEach(l => l.forEach(ex => cnt[ex.id] = (cnt[ex.id] || 0) + 1));
  const dup = Object.keys(cnt).filter(k => cnt[k] > 1);
  $('p-wtabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === weekView));
  $('p-wnote').textContent = `第 ${wv + 1} 週的菜單` + (dup.length ? `：${dup.map(k => EX[k].name).join('、')} 在兩天以上出現（標橘色）。` : '：六天的主訓練動作都不重複。') + (weekView ? '' : '點選其他天可以改做那一天的內容。');
  $('p-week').innerHTML = DAYS.slice(1).map((d, i) => { const n = i + 1, mv = menu[n].map(ex => `<i${cnt[ex.id] > 1 ? ' class="dup"' : ''}>${esc(ex.name)}</i>`).join(''); did = D.sessions.filter(x => x.complete && x.day).slice(weekIdx() * 6).some(x => x.day === n);
    const st = d.rest ? '休息日' : n === curDay ? '目前選擇' : did ? '本週完成' : n === sug ? '建議' : '';
    return `<li class="${n === curDay ? 'now' : ''}">${d.rest ? `<span class="d">第${n}天</span><b>${d.name}</b>` : `<button type="button" class="daybtn" data-day="${n}"><span class="d">第${n}天</span><b>${d.name}</b><span class="mv">${mv}</span></button>`}<span class="s">${weekView ? '' : st}</span></li>`; }).join('');
  document.querySelectorAll('#p-wtabs button').forEach(b => b.onclick = () => { weekView = +b.dataset.v; renderPlan(); });
  document.querySelectorAll('#p-week .daybtn').forEach(b => b.onclick = () => { curDay = +b.dataset.day; weekView = 0; renderPlan(); window.scrollTo(0, 0); });
}
function show(view) {
  for (const v of ['home', 'plan']) $(v).hidden = v !== view;
  window.scrollTo(0, 0);
  if (view === 'home') { renderProgress(); renderSetup(); }
  if (view === 'plan') renderPlan();
}
function onStoreLoaded() { if (!$('home').hidden) { renderProgress(); renderSetup(); } else if (!$('plan').hidden) renderPlan(); }

[['in-h', 'h'], ['in-w', 'w'], ['in-a', 'a']].forEach(([id, k]) => {
  $(id).addEventListener('input', () => { const v = parseFloat($(id).value); if (v > 0) { Store.data.settings[k] = v; saveSettingsSoon(); renderSetup(); } });
});
$('opt-music').onchange = e => { Store.data.settings.music = e.target.checked; saveSettingsSoon(); };
$('opt-voice').onchange = e => { Store.data.settings.voice = e.target.checked; saveSettingsSoon(); };
document.querySelectorAll('#seg-exp button').forEach(b => b.onclick = () => { Store.data.settings.exp = +b.dataset.v; Store.data.progFrom = Store.data.sessions.length; saveSettingsSoon(); renderSetup(); });
document.querySelectorAll('#seg-imp button').forEach(b => b.onclick = () => { Store.data.settings.impact = b.dataset.v; saveSettingsSoon(); renderSetup(); });
$('btn-go').onclick = () => { curDay = suggestDay(); show('plan'); };
$('btn-back').onclick = () => show('home');

/* ================= 聲音：音樂、提示音、語音 ================= */
const AU = { ctx: null, mus: null, sfx: null, next: 0, step: 0, mode: 'rest', noise: null };
function audioInit() {
  if (AU.ctx) return;
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
  const ctx = AU.ctx = new C();
  AU.mus = ctx.createGain(); AU.mus.gain.value = 0; AU.mus.connect(ctx.destination);
  AU.sfx = ctx.createGain(); AU.sfx.gain.value = .7; AU.sfx.connect(ctx.destination);
  const b = ctx.createBuffer(1, ctx.sampleRate * .5, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; AU.noise = b;
  AU.next = ctx.currentTime + .1; setInterval(sched, 25);
}
/* 背景音樂：多種曲風（電子舞曲、放克、雷鬼動、合成器流行、搖滾、Lo-fi），每換一個動作就換曲風、調性與和弦進行；
   休息時同曲風放慢變柔和，收操改成輕柔的環境音樂 */
const PROGS = [ // 和弦進行（相對主音的半音數，m = 小三和弦）
  [[0], [7], [9, 'm'], [5]], [[9, 'm'], [5], [0], [7]], [[0], [5], [7], [5]], [[0, 'm'], [10], [8], [7]],
  [[2, 'm'], [7], [0], [9, 'm']], [[0], [9, 'm'], [5], [7]], [[5], [7], [9, 'm'], [0]], [[0, 'm'], [8], [3], [10]]];
const STYLES = [
  { n: '電子舞曲', bpm: 126, kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], bass: [2, 6, 10, 14], bw: 'sawtooth', lead: [0, 3, 6, 10, 12], lw: 'square' },
  { n: '放克', bpm: 112, kick: [0, 7, 10], snare: [4, 12], hat: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], bass: [0, 3, 7, 10, 13], bw: 'square', lead: [2, 5, 11], lw: 'triangle' },
  { n: '合成器流行', bpm: 118, kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], bass: [0, 2, 4, 6, 8, 10, 12, 14], bw: 'sawtooth', oct: true, lead: [0, 2, 4, 7, 10, 12], lw: 'sawtooth' },
  { n: '搖滾', bpm: 132, kick: [0, 8, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], bass: [0, 2, 4, 6, 8, 10, 12, 14], bw: 'sawtooth', lead: [], lw: 'square', power: true },
  { n: '碎拍', bpm: 128, kick: [0, 6, 10], snare: [4, 12, 15], hat: [2, 3, 6, 7, 10, 14], bass: [0, 6, 10, 11], bw: 'square', lead: [4, 8, 13], lw: 'square' },
  { n: '熱帶浩室', bpm: 108, kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], bass: [0, 7, 10], bw: 'sine', lead: [0, 3, 6, 9, 12], lw: 'triangle', pluck: true }];
const LOFI = { n: 'Lo-fi', bpm: 84, kick: [0, 10], snare: [8], hat: [0, 4, 8, 12], bass: [0, 10], bw: 'sine', lead: [], lw: 'triangle' };
const AMBIENT = { n: '環境', bpm: 70, kick: [], snare: [], hat: [], bass: [0], bw: 'sine', lead: [0, 6, 12], lw: 'sine', soft: true };
const ROOTS = [98, 103.8, 110, 116.5, 123.5, 130.8, 138.6, 146.8]; // G2–D3
function newStyle(kind) {
  let st;
  if (kind === 'cool') st = AMBIENT;
  else { let i; do { i = Math.floor(Math.random() * STYLES.length); } while (STYLES.length > 1 && STYLES[i] === AU.style); st = STYLES[i]; }
  AU.style = st; AU.root = ROOTS[Math.floor(Math.random() * ROOTS.length)]; AU.prog = PROGS[Math.floor(Math.random() * PROGS.length)];
  AU.bpmJit = kind === 'cool' ? 0 : Math.round((Math.random() - .5) * 8);
  if (kind === 'warm') AU.bpmJit -= 10;
}
const semi = (f, n) => f * Math.pow(2, n / 12);
function chordOf(bar) { const [d, q] = AU.prog[bar % AU.prog.length], r = semi(AU.root, d); return [r, semi(r, q === 'm' ? 3 : 4), semi(r, 7), semi(r, 12)]; }
function curStyle() { const m = AU.mode; return m === 'rest' && AU.style !== AMBIENT ? LOFI : AU.style || STYLES[0]; }
function curBpm() { const st = curStyle(); return st === LOFI ? 84 : st.bpm + (AU.bpmJit || 0); }
function sched() { const ctx = AU.ctx; if (!ctx || ctx.state !== 'running') return; const dt = 60 / curBpm() / 4; while (AU.next < ctx.currentTime + .15) { playStep(AU.step, AU.next); AU.next += dt; AU.step++; } }
function env(g, t, a, peak, dec) { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + dec); }
function noiseHit(t, type, f, peak, dec, q) { const ctx = AU.ctx, n = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = AU.noise; fl.type = type; fl.frequency.value = f; if (q) fl.Q.value = q; env(g, t, .002, peak, dec); n.connect(fl).connect(g).connect(AU.mus); n.start(t); n.stop(t + dec + .05); }
function tone(t, f, type, peak, dec, cut) { const ctx = AU.ctx, o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter(); o.type = type; o.frequency.value = f; fl.type = 'lowpass'; fl.frequency.value = cut || 2000; env(g, t, .004, peak, dec); o.connect(fl).connect(g).connect(AU.mus); o.start(t); o.stop(t + dec + .05); }
function playStep(st, t) {
  const ctx = AU.ctx, i = st % 16, bar = Math.floor(st / 16), S = curStyle(), ch = chordOf(bar), work = AU.mode === 'work', v = work ? 1 : .7;
  if (S.kick.includes(i)) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + .13); env(g, t, .003, .85 * v, .28); o.connect(g).connect(AU.mus); o.start(t); o.stop(t + .35); }
  if (S.snare.includes(i)) noiseHit(t, 'bandpass', S === LOFI ? 1200 : 1700, (S === LOFI ? .16 : .32) * v, .14, .8);
  if (S.hat.includes(i)) noiseHit(t, 'highpass', 7500, (i % 4 === 2 ? .16 : .08) * v, .045);
  if (S.bass.includes(i)) { const f = ch[0] * (S.oct && i % 4 === 2 ? 2 : 1) / (S.bw === 'sine' ? 1 : 2) * 2; tone(t, f / 2, S.bw, (S.soft ? .12 : .2) * v, S.soft ? 1.6 : .18, work ? 800 : 500);
    if (S.power) tone(t, semi(f / 2, 7), S.bw, .08 * v, .18, 900); }
  if (S.lead.length && S.lead.includes(i) && AU.mode !== 'rest') { const k = (S.lead.indexOf(i) + bar) % 4; tone(t, ch[k] * (S.soft ? 4 : 2), S.lw, S.soft ? .035 : .045, S.pluck ? .1 : S.soft ? 1.2 : .14, S.soft ? 1800 : 2600); }
  if (i === 0) { const dur = 60 / curBpm() * 4, pad = S.soft || AU.mode === 'rest' ? .06 : .028; for (const fr of ch.slice(1, 4)) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = fr; g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(pad, t + .4); g.gain.linearRampToValueAtTime(.0001, t + dur); o.connect(g).connect(AU.mus); o.start(t); o.stop(t + dur + .05); } }
}
function beep(freq, len, vol) { const ctx = AU.ctx; if (!ctx) return; const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = freq; env(g, t, .005, vol || .6, len); o.connect(g).connect(AU.sfx); o.start(t); o.stop(t + len + .05); }
function chime() { [523.3, 659.3, 784, 1046.5].forEach((f, i) => setTimeout(() => beep(f, .35, .45), i * 110)); }
function setMusic(on) {
  Store.data.settings.music = on; saveSettingsSoon();
  if (AU.mus) AU.mus.gain.setTargetAtTime(on ? .42 : 0, AU.ctx.currentTime, .05);
  $('btn-music').querySelector('span').textContent = on ? '音樂 開' : '音樂 關';
}
/* 語音：優先播放使用者自己錄的口令（voice/ 資料夾），沒有就用 Claude 語音，都沒有就只有提示音 */
/* 語音口令：ElevenLabs「Lucy」台灣女聲，事先產生好的音檔（voice/ 資料夾） */
const VOICE_KEYS = ['go', 'lastSet', 'half', 'warm', 'main', 'roundDone', 'done', 'rest', 'next', 'first', 'switchSide', 'cool', 'stretch',
  ...Object.keys(EX).filter(k => k !== 'twist' && k !== 'twistup').map(k => 'ex_' + k)];
const VOICE_CLIPS = Object.fromEntries(VOICE_KEYS.map(k => [k, 'voice/' + k + '.mp3']));
// 休息類口令放慢一點，運動類口令快一點
const SLOW_KEYS = new Set(['rest', 'next', 'first', 'switchSide', 'cool', 'stretch']);
const clipCache = {};
function preloadVoice() { if (!Store.data.settings.voice) return; for (const k of VOICE_KEYS) if (!clipCache[k]) { const a = new Audio(VOICE_CLIPS[k]); a.preload = 'auto'; clipCache[k] = a; } }
let TTS = null;
(async () => { try { if (window.claude && claude.use) TTS = await claude.use('tts'); } catch (e) { TTS = null; } })();
let clipQueue = [], clipAudio = null;
function duck(on) { if (AU.mus && AU.ctx) AU.mus.gain.setTargetAtTime(Store.data.settings.music ? (on ? .14 : .42) : 0, AU.ctx.currentTime, .08); }
function playClips(keys) {
  clipQueue = keys.slice(); if (clipAudio) { clipAudio.pause(); clipAudio.onended = null; }
  const nxt = () => {
    const k = clipQueue.shift(); if (!k) { duck(false); clipAudio = null; return; }
    const a = clipCache[k] || new Audio(VOICE_CLIPS[k]); clipCache[k] = a;
    a.currentTime = 0; a.playbackRate = SLOW_KEYS.has(k) ? .95 : 1.08; a.preservesPitch = true;
    a.onended = nxt; a.onerror = nxt; clipAudio = a; duck(true); a.play().catch(nxt);
  };
  nxt();
}
function say(text, keys) {
  if (!Store.data.settings.voice) return;
  if (keys && keys.length && keys.every(k => VOICE_CLIPS[k])) { playClips(keys); return; }
  if (TTS) TTS.speak(text, { language: 'zh-TW', voice: 'airy', rate: 1.05 }).catch(() => {});
}
function hush() { try { TTS && TTS.stop(); } catch (e) {} if (clipAudio) { clipAudio.pause(); clipAudio.onended = null; } clipQueue = []; duck(false); }

/* ================= 舞台繪製 ================= */
const cv = $('cv'), cx = cv.getContext('2d');
function fitCanvas() { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; cv.width = Math.max(1, r.width * d); cv.height = Math.max(1, r.height * d); }
new ResizeObserver(fitCanvas).observe(cv);
const cam = { x0: -260, x1: 260, y0: -10, y1: 520 };
function drawStage(ex, phase, instant) {
  const b = ex.box, k = instant ? 1 : .08;
  for (const key of ['x0', 'x1', 'y0', 'y1']) cam[key] += (b[key] - cam[key]) * k;
  const W = cv.width, H = cv.height;
  let bw = Math.max(cam.x1 - cam.x0, 380), bh = Math.max(cam.y1 - cam.y0, 330);
  const s = Math.min(W / bw, H / bh) * .94, mx = (cam.x0 + cam.x1) / 2, my = (cam.y0 + Math.max(cam.y1, cam.y0 + 330)) / 2;
  cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, W, H);
  cx.setTransform(s, 0, 0, s, W / 2 - mx * s, H / 2 + my * s);
  cx.strokeStyle = 'rgba(147,160,187,.16)'; cx.lineWidth = 2 / s * (devicePixelRatio || 1);
  for (let i = -6; i <= 6; i++) { cx.beginPath(); cx.moveTo(mx + i * 60, 2); cx.lineTo(mx + i * 140, 70); cx.stroke(); }
  cx.beginPath(); cx.moveTo(mx - 600, 2); cx.lineTo(mx + 600, 2); cx.stroke();
  RIG.drawProp(cx, ex);
  RIG.drawPerson(cx, phase, performance.now() / 1000);
}

/* ================= 播放流程 ================= */
let P = null, run = null;
const SECN = { warm: '熱身', main: '主訓練', cool: '收操' };
const secName = sec => sec === 'main' && P && P.recovery ? '伸展' : SECN[sec];
function startWorkout() {
  P = compute(curDay); audioInit(); preloadVoice(); if (AU.ctx && AU.ctx.state === 'suspended') AU.ctx.resume();
  setMusic(Store.data.settings.music);
  const tl = buildTimeline(P);
  run = { tl, i: 0, t: 0, anim: 0, paused: false, last: performance.now(), elapsed: 0, active: 0, kcal: 0, lastSec: null, done: false,
    status: tl.map(() => null), halfSaid: false, sideSaid: false, startedAt: new Date().toISOString() };
  $('player').hidden = false; $('pl-done').hidden = true; $('pl-run').hidden = false; $('pl-ctrls').hidden = false; $('pl-confirm').hidden = true;
  $('pl-strip').innerHTML = tl.map((s, i) => s.ph === 'work' ? `<i data-i="${i}" class="${s.sec}"></i>` : '').join('');
  try { navigator.wakeLock && navigator.wakeLock.request('screen').then(l => run && (run.lock = l)).catch(() => {}); } catch (e) {}
  fitCanvas(); enterPhase(true); requestAnimationFrame(loop);
}
function workCount(sec) { return run.tl.filter(s => s.ph === 'work' && (!sec || s.sec === sec)).length; }
function enterPhase(first) {
  const seg = run.tl[run.i], it = seg.item, ex = it.ex, pl = $('player');
  const isWork = seg.ph === 'work';
  const acc = isWork ? (seg.sec === 'main' ? (P.recovery ? 'var(--coolc)' : 'var(--work)') : seg.sec === 'warm' ? 'var(--warmc)' : 'var(--coolc)') : 'var(--rest)';
  pl.style.setProperty('--accent', acc);
  const pill = $('pl-phase');
  pill.textContent = isWork ? (seg.sec === 'main' ? (P.recovery ? '伸展' : '開始！') : SECN[seg.sec]) : { prep: seg.label, switch: '換下一個', rest: '休息', rrest: '輪間休息' }[seg.ph];
  // 標題列
  let ctx = `第 ${P.day} 天・` + secName(seg.sec);
  if (seg.sec === 'main' && seg.round) ctx += `・第 ${seg.round} / ${P.rounds} 輪`;
  if (seg.sec !== 'main') { const list = seg.sec === 'warm' ? P.warm : P.cool; ctx += `・${list.indexOf(it) + 1} / ${list.length}`; }
  else if (isWork) ctx += `・動作 ${seg.idx + 1} / ${P.main.length}`;
  $('pl-set').textContent = ctx;
  $('pl-name').textContent = isWork ? ex.name : (seg.ph === 'rest' || seg.ph === 'rrest' ? '喘口氣，喝口水' : '下一個：' + ex.name);
  $('pl-en').textContent = seg.ph === 'rest' || seg.ph === 'rrest' ? '下一個：' + ex.name : '訓練部位：' + partOf(ex.id);
  $('pl-tips').innerHTML = ex.tips.map(t => '<li>' + esc(t) + '</li>').join('');
  const tg = $('pl-target');
  if (isWork && seg.sec === 'main' && !P.recovery) { tg.hidden = false; $('pl-tlabel').textContent = it.reps ? '目標' : '撐住'; $('pl-reps').innerHTML = it.reps ? it.reps + '<small>下</small>' : it.work + '<small>秒</small>'; }
  else tg.hidden = true;
  $('pl-speed').hidden = isWork;
  $('pl-speed').textContent = '動作預覽';
  AU.mode = isWork ? (seg.sec === 'main' ? 'work' : 'mid') : 'rest';
  // 換曲風：熱身開始、主訓練每個動作、收操各換一次
  if (seg.sec === 'cool' && AU.style !== AMBIENT) newStyle('cool');
  else if (seg.ph === 'prep' && seg.sec === 'warm') newStyle('warm');
  else if (isWork && seg.sec === 'main') newStyle(P.recovery ? 'cool' : 'main');
  run.halfSaid = false; run.sideSaid = false; if (run.curEx !== ex.id || ex.hold) { run.anim = 0; run.curEx = ex.id; } run.lastSec = null;
  if (first) drawStage(ex, RIG.poseAt(ex.keys, 0), true);
  // 口令
  if (seg.ph === 'prep') say(`${seg.label.replace('準備', '')}開始，第一個動作，${ex.name}`, [P.recovery && seg.sec === 'main' ? 'stretch' : seg.sec, 'first', 'ex_' + ex.id]);
  else if (seg.ph === 'switch') say('下一個，' + ex.name, ['next', 'ex_' + ex.id]);
  else if (seg.ph === 'rest') say('休息，下一個，' + ex.name, ['rest', 'next', 'ex_' + ex.id]);
  else if (seg.ph === 'rrest') say(`第 ${seg.round - 1} 輪完成，休息 ${seg.dur} 秒`, ['roundDone', 'rest']);
  else if (isWork) {
    if (seg.sec === 'main') { const lastAll = seg.round === P.rounds && seg.idx === P.main.length - 1; say(lastAll ? '最後一組，加油' : '開始', [lastAll ? 'lastSet' : 'go']); }
    else say(ex.name, ['ex_' + ex.id]);
  }
  markStrip();
}
function markStrip() {
  document.querySelectorAll('#pl-strip i').forEach(el => {
    const i = +el.dataset.i, st = run.status[i];
    el.className = run.tl[i].sec + (st === 'done' ? ' done' : st === 'skip' ? ' skip' : '') + (i === run.i ? ' cur' : '');
  });
  const done = run.status.filter(s => s === 'done').length;
  $('pl-count').textContent = `${done} / ${workCount()}`;
}
function cheer(text) { const el = $('pl-cheer'); el.textContent = text; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
function loop(now) {
  if (!run || $('player').hidden || run.done) return;
  const dt = Math.min(.1, (now - run.last) / 1000); run.last = now;
  const seg = run.tl[run.i], it = seg.item, ex = it.ex;
  if (!run.paused) {
    run.t += dt; run.elapsed += dt;
    run.kcal += (seg.ph === 'work' ? ex.met : 2.0) * Store.data.settings.w * dt / 3600;
    if (seg.ph === 'work') run.active += dt;
    const cyc = ex.hold ? (ex.sides ? seg.dur : (ex.breathe || 4)) : (it.cycle || ex.cycle[1]);
    run.anim += dt * (seg.ph === 'work' ? 1 : .5) / cyc;
  }
  const remain = Math.max(0, seg.dur - run.t), sec = Math.ceil(remain - 1e-6);
  if (sec !== run.lastSec) { if (run.lastSec !== null && sec <= 3 && sec >= 1 && !run.paused) beep(880, .12); run.lastSec = sec; }
  if (seg.ph === 'work' && seg.sec === 'main' && seg.dur >= 30 && !run.halfSaid && run.t >= seg.dur / 2) { run.halfSaid = true; say('過一半了，加油', ['half']); cheer('過一半了！'); }
  if (seg.ph === 'work' && ex.sides && !run.sideSaid && run.t >= seg.dur * .47) { run.sideSaid = true; say('換邊', ['switchSide']); }
  $('pl-sec').textContent = sec;
  $('pl-ring').style.strokeDashoffset = String(100 - remain / seg.dur * 100);
  const total = tlTotal(run.tl), done = run.tl.slice(0, run.i).reduce((a, s) => a + s.dur, 0) + Math.min(run.t, seg.dur);
  $('pl-left').textContent = '剩 ' + fmt(total - done);
  $('pl-kcal').textContent = Math.round(run.kcal) + ' 大卡';
  const ph = ex.hold && !ex.sides && seg.ph !== 'work' ? 0 : run.anim;
  drawStage(ex, RIG.poseAt(ex.keys, ph));
  if (run.t >= seg.dur) advance(false);
  if (!run.done) requestAnimationFrame(loop);
}
function advance(skipped) {
  const seg = run.tl[run.i];
  if (seg.ph === 'work') {
    run.status[run.i] = skipped ? 'skip' : 'done';
    if (!skipped && seg.sec === 'main') {
      const n = run.status.filter((s, i) => s === 'done' && run.tl[i].sec === 'main').length, tot = workCount('main');
      if (n === tot) cheer('主訓練完成！');
      else if (seg.idx === P.main.length - 1) cheer(`第 ${seg.round} 輪完成！`);
      else cheer(`+10 經驗值`);
    }
  }
  run.i++; run.t = 0;
  if (run.i >= run.tl.length) { finish(true); return; }
  if (!skipped) beep(1320, .35);
  enterPhase(false);
}
function finish(complete) {
  run.done = true; hush(); AU.mode = 'rest';
  try { run.lock && run.lock.release(); } catch (e) {}
  const D = Store.data, st = run.status, tl = run.tl;
  const mainIdx = tl.map((s, i) => i).filter(i => tl[i].ph === 'work' && tl[i].sec === 'main');
  const sets = mainIdx.filter(i => st[i] === 'done').length;
  const skips = tl.filter((s, i) => s.ph === 'work' && st[i] !== 'done').length;
  const full = sec => tl.every((s, i) => s.ph !== 'work' || s.sec !== sec || st[i] === 'done');
  const sess = { at: run.startedAt, date: ymd(new Date()), day: P.day, lv: P.lv, low: P.low, sec: Math.round(run.active), kcal: Math.round(run.kcal * 10) / 10,
    sets, setsTotal: mainIdx.length, skips, warmFull: full('warm'), coolFull: full('cool'), complete, feel: null };
  const prevBest = Math.max(0, ...D.sessions.map(s => s.sets || 0));
  const xpParts = [[`完成 ${sets} 組主訓練`, sets * 10]];
  if (sess.warmFull) xpParts.push(['完整熱身', 20]);
  if (sess.coolFull) xpParts.push(['完整收操', 20]);
  if (complete) xpParts.push(['完成今天的訓練', 50]);
  if (complete && skips === 0) xpParts.push(['全勤加碼', 30]);
  const gain = xpParts.reduce((a, x) => a + x[1], 0), oldXp = D.xp;
  D.xp += gain; D.totals.sec += sess.sec; D.totals.kcal += sess.kcal; D.totals.sets += sets;
  const lvBefore = levelOf().lv; D.sessions.push(sess); if (D.sessions.length > 400) { D.progFrom = Math.max(0, (D.progFrom || 0) - (D.sessions.length - 400)); D.sessions = D.sessions.slice(-400); }
  if (levelOf().lv > lvBefore && !D.badges.levelup) D.badges.levelup = ymd(new Date());
  const newBadges = checkBadges(D, sess);
  Store.save();
  run.sess = sess;
  // 畫面
  $('pl-run').hidden = true; $('pl-ctrls').hidden = true; $('pl-confirm').hidden = true; $('pl-done').hidden = false;
  $('d-title').textContent = complete ? '完成！' : '今天先到這裡';
  $('d-eyebrow').textContent = complete ? `第 ${P.day} 天・${P.dayName}` : '已記錄完成的部分';
  $('d-time').textContent = fmt(sess.sec);
  $('d-kcal').innerHTML = Math.round(sess.kcal) + '<small>大卡</small>';
  $('d-sets').innerHTML = `${sets}<small>/ ${mainIdx.length} 組</small>`;
  $('d-streak').innerHTML = streakOf(D.sessions) + '<small>天</small>';
  $('d-pr').hidden = !(D.sessions.length > 1 && sets > prevBest);
  $('d-xplist').innerHTML = xpParts.filter(x => x[1]).map(([t, v]) => `<li><span>${esc(t)}</span><b>+${v}</b></li>`).join('');
  $('d-xpgain').textContent = '+' + gain + ' 經驗值';
  const R0 = rankOf(oldXp), R1 = rankOf(D.xp);
  $('d-rank').textContent = R1.name;
  $('d-rankup').hidden = R1.i === R0.i;
  $('d-rankup').textContent = `升級！${R0.name} → ${R1.name}`;
  const bar = $('d-bar'); const pct = x => { const R = rankOf(x); return R.to ? (x - R.from) / (R.to - R.from) * 100 : 100; };
  bar.style.transition = 'none'; bar.style.width = (R1.i === R0.i ? pct(oldXp) : 0) + '%'; void bar.offsetWidth;
  bar.style.transition = ''; setTimeout(() => bar.style.width = pct(D.xp) + '%', 250);
  $('d-xptext').textContent = R1.to ? `${D.xp} / ${R1.to} 經驗值，下一級「${R1.next}」` : `${D.xp} 經驗值`;
  const nb = BADGES.filter(b => newBadges.includes(b[0]));
  $('d-badges').hidden = !nb.length;
  $('d-blist').innerHTML = nb.map(([k, n, d, p]) => `<li class="badge on pop">${badgeSvg(p)}<b>${esc(n)}</b><span>${esc(d)}</span></li>`).join('');
  $('d-feel').hidden = false; $('d-feelres').hidden = true;
  document.querySelectorAll('#d-feel button').forEach(b => b.setAttribute('aria-pressed', 'false'));
  if (complete) { chime(); confetti(); say('全部完成，你做得很好', ['done']); }
}
function feel(v) {
  const D = Store.data;
  if (run && run.sess) run.sess.feel = v;
  const g = progress(), c = g.cur, left = 6 - c.n;
  const msg = (v === -1 ? '收到，記下「太累了」。' : v === 1 ? '收到，記下「太輕鬆」。' : '收到，記下「剛剛好」。')
    + (c.n === 0 ? '這週已評估完成，' + (g.stage ? `下週每次時間增加 ${g.stage * 5}%。` : '下週維持目前強度。')
      : `這週還有 ${left} 次，完成後依標準決定要不要加強（已回報太累 ${c.tired} 次，超過 1 次就不加強）。`);
  Store.save();
  $('d-feelres').hidden = false; $('d-feelres').textContent = msg;
  document.querySelectorAll('#d-feel button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === v)));
}
document.querySelectorAll('#d-feel button').forEach(b => b.onclick = () => feel(+b.dataset.v));

function togglePause(force) {
  if (!run || run.done) return;
  run.paused = force == null ? !run.paused : force;
  const b = $('btn-pause'); b.querySelector('span').textContent = run.paused ? '繼續' : '暫停';
  b.querySelector('path').setAttribute('d', run.paused ? 'M7 4l13 8-13 8z' : 'M6 4h4v16H6zM14 4h4v16h-4z');
  if (AU.ctx) { run.paused ? AU.ctx.suspend() : AU.ctx.resume(); }
  if (run.paused) hush();
}
function closePlayer() {
  if (run) { try { run.lock && run.lock.release(); } catch (e) {} }
  run = null; hush(); if (AU.ctx && AU.ctx.state === 'running') AU.ctx.suspend();
  $('player').hidden = true; stopConfetti();
  const b = $('btn-pause'); b.querySelector('span').textContent = '暫停'; b.querySelector('path').setAttribute('d', 'M6 4h4v16H6zM14 4h4v16h-4z');
  show('home');
}
$('btn-start').onclick = startWorkout;
$('btn-again').onclick = () => { stopConfetti(); startWorkout(); };
$('btn-home').onclick = closePlayer;
$('btn-pause').onclick = () => togglePause();
$('btn-skip').onclick = () => { if (run && !run.done) advance(true); };
$('btn-music').onclick = () => setMusic(!Store.data.settings.music);
$('btn-exit').onclick = () => { if (!run || run.done) return closePlayer(); togglePause(true); $('pl-confirm').hidden = false; };
$('btn-cancel-exit').onclick = () => { $('pl-confirm').hidden = true; togglePause(false); };
$('btn-confirm-exit').onclick = () => { $('pl-confirm').hidden = true; const any = run.status.some(s => s === 'done'); if (any) { run.paused = false; finish(false); } else closePlayer(); };
document.addEventListener('keydown', e => { if (!$('player').hidden && e.code === 'Space' && run && !run.done) { e.preventDefault(); togglePause(); } });

/* ================= 彩帶 ================= */
let confT = null;
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = $('confetti'), d = devicePixelRatio || 1; c.hidden = false; c.width = innerWidth * d; c.height = innerHeight * d;
  const g = c.getContext('2d'), cols = ['#ff6a3d', '#35cda6', '#ffc35a', '#7aa7ff', '#eef1f7'];
  const ps = [...Array(160)].map(() => ({ x: Math.random() * c.width, y: -Math.random() * c.height * .5, vx: (Math.random() - .5) * 3 * d, vy: (2 + Math.random() * 3) * d, r: Math.random() * 6, vr: (Math.random() - .5) * .3, w: (6 + Math.random() * 6) * d, h: (3 + Math.random() * 4) * d, c: cols[Math.random() * cols.length | 0] }));
  const t0 = performance.now();
  const step = now => {
    g.clearRect(0, 0, c.width, c.height);
    for (const p of ps) { p.x += p.vx; p.y += p.vy; p.vy += .03 * d; p.r += p.vr; g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore(); }
    if (now - t0 < 4500) confT = requestAnimationFrame(step); else stopConfetti();
  };
  confT = requestAnimationFrame(step);
}
function stopConfetti() { cancelAnimationFrame(confT); const c = $('confetti'); c.hidden = true; }

/* ================= 啟動 ================= */
Store.loadLocal();
show('home');
Store.connect();
