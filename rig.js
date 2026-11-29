/* 人偶骨架、動作資料與繪製。世界座標：x 向右、y 向上，地板 y=0。
   角度：0 = 朝上，90 = 朝右（側面時為身體前方），180 = 朝下，-90 = 朝左。 */
(function (G) {
  const LEN = { torso: 118, neck: 14, head: 26, ua: 70, la: 62, th: 100, sh: 96, hipw: 17, shw: 30 };
  const LEG = LEN.th + LEN.sh, ST = 12 + LEG - 0.3, AY = 26; // AY：腳尖撐地時腳踝高度 // 站直時髖部高度（腿完全伸直）
  const D = Math.PI / 180;
  const dir = a => [Math.sin(a * D), Math.cos(a * D)];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const mul = (a, k) => [a[0] * k, a[1] * k];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const angOf = v => Math.atan2(v[0], v[1]) / D; // 向量 → 本系統角度
  const rot = (p, c, deg) => { const r = -deg * D, x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + x * Math.cos(r) - y * Math.sin(r), c[1] + x * Math.sin(r) + y * Math.cos(r)]; };

  function ik(A, T, L1, L2, bend) {
    const dx = T[0] - A[0], dy = T[1] - A[1];
    let d = Math.hypot(dx, dy) || 0.001;
    if (d >= L1 + L2 - 1.5) { const ux = dx / d, uy = dy / d; return [[A[0] + ux * L1, A[1] + uy * L1], [A[0] + ux * (L1 + L2), A[1] + uy * (L1 + L2)]]; } // 接近全長時完全伸直
    const dc = Math.min(Math.max(d, Math.abs(L1 - L2) + 0.5), L1 + L2 - 0.05);
    const base = Math.atan2(dy, dx);
    const c = (L1 * L1 + dc * dc - L2 * L2) / (2 * L1 * dc);
    const al = Math.acos(Math.max(-1, Math.min(1, c)));
    const ang = base + bend * al;
    const J = [A[0] + L1 * Math.cos(ang), A[1] + L1 * Math.sin(ang)];
    const E = [A[0] + dc * Math.cos(base), A[1] + dc * Math.sin(base)];
    return [J, E];
  }

  /* 平板身體：給肩膀與支點（腳踝或膝蓋），算出髖部位置與軀幹角度 */
  function bodyLine(shoulder, pivot) {
    const v = sub(pivot, shoulder), L = Math.hypot(v[0], v[1]);
    const hip = add(shoulder, mul(v, LEN.torso / L));
    return { hip, torso: angOf(sub(shoulder, hip)) };
  }

  function solve(p) {
    const lift = p.lift || 0;
    const hip = [p.hip[0], p.hip[1] + lift];
    const td = dir(p.torso), u = [td[1], -td[0]];
    const tlen = LEN.torso * (p.tls || 1), shw = LEN.shw * (p.sw || 1); // tls/sw：正面看身體後傾或轉動時的視覺縮短
    const curl = p.curl || 0, CUT = .45;
    const td2 = dir(p.torso + curl), mid = add(hip, mul(td, tlen * CUT));
    const neck = curl ? add(mid, mul(td2, tlen * (1 - CUT))) : add(hip, mul(td, tlen));
    const ha = p.torso + curl + (p.head || 0);
    const J = { view: p.view, hip, neck, td, u, ha, tlen, shw, arch: p.arch || 0, supine: p.supine >= .5, curl, mid, td2, u2: [td2[1], -td2[0]], CUT };
    J.neckTop = add(neck, mul(dir(ha), LEN.neck + 6));
    J.head = add(neck, mul(dir(ha), LEN.neck + LEN.head));
    const front = p.view === 'front';
    for (const s of ['l', 'r']) {
      const d = s === 'l' ? -1 : 1;
      const sho = front ? add(neck, mul(u, d * shw)) : add(neck, [d * 2, 0]);
      const hp = front ? add(hip, mul(u, d * LEN.hipw)) : add(hip, [d * 2, 0]);
      const A = p.arms[s], Lg = p.legs[s];
      let elb, hnd, kne, ank;
      if (A.a) { const sc = A.sc || [1, 1]; elb = add(sho, mul(dir(A.a[0]), LEN.ua * sc[0])); hnd = add(elb, mul(dir(A.a[1]), LEN.la * sc[1])); }
      else if (A.chest) { // 雙手交叉抱胸：上臂順著胸口往下貼，手肘落在下胸口，前臂再往上交叉、手放到對側肩膀
        const up = J.supine ? -1 : 1, k = s === 'l' ? 1 : 0, nrm = v => { const L = Math.hypot(v[0], v[1]) || 1; return [v[0] / L, v[1] / L]; };
        const E = add(add(neck, mul(td2, -tlen * (.5 + .04 * k))), mul(J.u2, up * (24 + 2 * k)));
        elb = add(sho, mul(nrm(sub(E, sho)), LEN.ua));
        const H = add(add(neck, mul(td2, -tlen * (.04 + .05 * k))), mul(J.u2, up * (30 + 3 * k)));
        hnd = add(elb, mul(nrm(sub(H, elb)), LEN.la)); }
      else { const T = A.rel ? add(hip, A.t) : [A.t[0], A.t[1] + lift]; [elb, hnd] = ik(sho, T, LEN.ua, LEN.la, A.b); }
      if (Lg.a) { const sc = Lg.sc || [1, 1]; kne = add(hp, mul(dir(Lg.a[0]), LEN.th * sc[0])); ank = add(kne, mul(dir(Lg.a[1]), LEN.sh * sc[1])); }
      else { const T = Lg.rel ? add(hip, Lg.t) : [Lg.t[0], Lg.t[1] + lift]; [kne, ank] = ik(hp, T, LEN.th, LEN.sh, Lg.b);
        // 膝蓋不能穿過地板：碰到就把腳稍微抬高（像真人移動時腳會離地）
        for (let i = 0; i < 30 && kne[1] < 13; i++) { T[1] += 2; [kne, ank] = ik(hp, T, LEN.th, LEN.sh, Lg.b); } }
      J[s] = { sho, hip: hp, elb, hnd, kne, ank, f: Lg.f == null ? 90 : Lg.f };
    }
    return J;
  }

  /* ---------- 插值 ---------- */
  const ANG = new Set(['torso', 'head', 'f', 'a']);
  function lerpAny(a, b, t, isAng) {
    if (typeof a === 'number') {
      if (typeof b !== 'number') return a;
      if (isAng) { let dd = ((b - a) % 360 + 540) % 360 - 180; return a + dd * t; }
      return a + (b - a) * t;
    }
    if (Array.isArray(a)) return a.map((v, i) => lerpAny(v, b[i], t, isAng));
    if (a && typeof a === 'object') {
      const o = {};
      for (const k in a) o[k] = (b && k in b) ? lerpAny(a[k], b[k], t, isAng || ANG.has(k)) : a[k];
      if (b) for (const k in b) if (!(k in o)) o[k] = b[k];
      // 同一肢體若一個用角度、一個用目標點，就不插值
      if (a.a && b && b.t) return t < .5 ? a : b;
      if (a.t && b && b.a) return t < .5 ? a : b;
      return o;
    }
    return t < .5 ? a : b;
  }
  const ease = t => .5 - .5 * Math.cos(Math.PI * Math.max(0, Math.min(1, t)));
  // Catmull-Rom 曲線插值：經過每個關鍵影格時不停頓，動作連續順暢
  function crAny(p0, p1, p2, p3, u, isAng) {
    if (typeof p1 === 'number') {
      if ([p0, p2, p3].some(v => typeof v !== 'number')) return p1;
      let a = p0, b = p2, c = p3;
      if (isAng) { const w = (x, ref) => ref + (((x - ref) % 360) + 540) % 360 - 180; a = w(p0, p1); b = w(p2, p1); c = w(p3, b); }
      const u2 = u * u, u3 = u2 * u;
      const r = .5 * ((2 * p1) + (-a + b) * u + (2 * a - 5 * p1 + 4 * b - c) * u2 + (-a + 3 * p1 - 3 * b + c) * u3);
      return Math.min(Math.max(r, Math.min(p1, b)), Math.max(p1, b)); // 不超出前後兩格之間（避免腳穿地、手腳伸過頭）
    }
    if (Array.isArray(p1)) return p1.map((v, i) => crAny(p0 && p0[i], v, p2 && p2[i], p3 && p3[i], u, isAng));
    if (p1 && typeof p1 === 'object') {
      const modes = [p0, p1, p2, p3].map(q => q && (q.a ? 'a' : q.t ? 't' : ''));
      if (modes.some(m => m !== modes[1])) return lerpAny(p1, p2, ease(u));
      const o = {};
      for (const k in p1) o[k] = (p0 && p2 && p3 && k in p2) ? crAny(p0[k], p1[k], p2[k], p3[k], u, isAng || ANG.has(k)) : p1[k];
      return o;
    }
    return u < .5 ? p1 : p2;
  }
  function poseAt(keys, t) {
    t = ((t % 1) + 1) % 1;
    for (let i = 0; i < keys.length; i++) {
      const [t0, p0] = keys[i], nx = keys[(i + 1) % keys.length];
      const t1 = i + 1 === keys.length ? 1 : nx[0];
      if (t >= t0 && t < t1) { const u = (t - t0) / (t1 - t0);
        if (keys.spline) { const n = keys.length; return crAny(keys[(i - 1 + n) % n][1], p0, nx[1], keys[(i + 2) % n][1], u, false); }
        return lerpAny(p0, nx[1], keys.linear ? u : ease(u)); }
    }
    return keys[0][1];
  }

  /* ---------- 動作 ---------- */
  const clone = o => JSON.parse(JSON.stringify(o));
  function merge(base, o) {
    const r = clone(base);
    for (const k in o) {
      if (k === 'arms' || k === 'legs') { for (const s in o[k]) r[k][s] = o[k][s]; }
      else r[k] = o[k];
    }
    return r;
  }
  const SB = { view: 'side', hip: [0, ST], torso: 2, head: 0, lift: 0,
    arms: { l: { a: [181, 178] }, r: { a: [179, 176] } },
    legs: { l: { t: [-2, 12], b: 1, f: 90 }, r: { t: [2, 12], b: 1, f: 90 } } };
  const FB = { view: 'front', hip: [0, ST], torso: 0, head: 0, lift: 0,
    arms: { l: { a: [188, 187] }, r: { a: [172, 173] } },
    legs: { l: { t: [-17, 12], b: -1 }, r: { t: [17, 12], b: 1 } } };
  const S = o => merge(SB, o), F = o => merge(FB, o);
  const both = (spec) => ({ l: clone(spec), r: clone(spec) });

  // 平板類姿勢
  function plankPose(shY, ankX, handX, forearm, extra) {
    const sh = [0, shY];
    // 由腳踝往肩膀的直線長度 = 腿 + 軀幹
    const Ltot = LEN.torso + LEG - 0.5;
    const dx = Math.sqrt(Math.max(1, Ltot * Ltot - (shY - AY) * (shY - AY)));
    sh[0] = ankX + dx;
    const { hip, torso } = bodyLine(sh, [ankX, AY]);
    const arm = forearm ? { a: [180, 90] } : { t: [handX == null ? sh[0] : handX, 12], b: -1 };
    return merge({ view: 'side', hip, torso, head: -8, lift: 0, arms: both(arm),
      legs: { l: { t: [ankX - 1, AY], b: 1, f: 165 }, r: { t: [ankX + 1, AY], b: 1, f: 165 } }, sh }, extra || {});
  }
  function kneePose(shY, kneeX, handX, forearm) {
    const Lt = LEN.torso + LEN.th;
    const dx = Math.sqrt(Lt * Lt - (shY - 14) * (shY - 14));
    const sh = [kneeX + dx, shY];
    const { hip, torso } = bodyLine(sh, [kneeX, 14]);
    const thigh = angOf(sub([kneeX, 14], hip));
    const leg = { a: [thigh, -48], f: -70 };
    const arm = forearm ? { a: [180, 90] } : { t: [handX == null ? sh[0] : handX, 12], b: -1 };
    return { view: 'side', hip, torso, head: -8, lift: 0, arms: both(arm), legs: both(leg), sh };
  }

  const EX = {};
  // ===== 熱身 =====
  EX.march = { name: '原地踏步', en: 'March in Place', view: 'side', int: 1, met: 3.5, cycle: [1.3, 1.2, 1.1], per: 2,
    tips: ['膝蓋抬到腰的高度', '手臂前後自然擺動', '腳步放輕，慢慢讓身體熱起來'],
    keys: [[0, S({ arms: { l: { a: [140, 105] }, r: { a: [208, 196] } }, legs: { r: { t: [62, 106], b: 1, f: 120 } } })],
           [.25, S({})],
           [.5, S({ arms: { r: { a: [140, 105] }, l: { a: [208, 196] } }, legs: { l: { t: [62, 106], b: 1, f: 120 } } })],
           [.75, S({})]] };
  EX.armcircle = { name: '手臂繞環', en: 'Arm Circles', view: 'side', int: 1, met: 3.0, cycle: [2, 1.8, 1.6], per: 1,
    tips: ['雙手伸直，由前往上、往後畫大圓', '肩膀放鬆不要聳肩', '動作慢、幅度大'],
    keys: [[0, S({ arms: both({ a: [180, 180] }) })], [.25, S({ arms: both({ a: [90, 90] }) })],
           [.5, S({ arms: both({ a: [0, 0] }), torso: 0 })], [.75, S({ arms: both({ a: [-90, -90] }) })]] };
  EX.armcircle.keys.linear = true; // 等速繞圈，不在每個角度停頓
  EX.stepjack = { name: '開合步', en: 'Step Jacks（低衝擊）', view: 'front', int: 2, met: 4.0, cycle: [2.0, 1.7, 1.4], per: 2,
    tips: ['一腳往側邊踏出，同時雙手舉過頭', '收回後換另一腳，左右交替', '全程不跳躍，膝蓋與腳尖同方向'],
    keys: [[0, F({})],
           [.25, F({ hip: [-10, ST - 10], arms: { l: { a: [-22, -10] }, r: { a: [22, 10] } }, legs: { l: { t: [-88, 12], b: -1 }, r: { t: [18, 12], b: 1 } } })],
           [.5, F({})],
           [.75, F({ hip: [10, ST - 10], arms: { l: { a: [-22, -10] }, r: { a: [22, 10] } }, legs: { r: { t: [88, 12], b: 1 }, l: { t: [-18, 12], b: -1 } } })]] };
  { const k = EX.stepjack.keys, mid = (i, s, x) => { const p = lerpAny(k[i][1], k[(i + 1) % 4][1], .5); p.legs[s] = { t: [x, 34], b: s === 'l' ? -1 : 1 }; return p; };
    EX.stepjack.keys = [k[0], [.125, mid(0, 'l', -54)], k[1], [.375, mid(1, 'l', -54)], k[2], [.625, mid(2, 'r', 54)], k[3], [.875, mid(3, 'r', 54)]]; }
  const squatTop = S({ arms: both({ a: [179, 177] }) });
  // 深蹲標準（ACE）：臀部先往後再往下，最低點大腿約與地面平行，側面看小腿與上半身平行，腳跟貼地
  const squatAt = (shin, thigh) => { // shin：小腿前傾角；thigh：大腿與水平的夾角（0 = 平行地面）
    const kn = [LEN.sh * Math.sin(shin * D), 12 + LEN.sh * Math.cos(shin * D)];
    const hip = [kn[0] - LEN.th * Math.cos(thigh * D), kn[1] + LEN.th * Math.sin(thigh * D)];
    return S({ hip, torso: shin, head: -shin * .6, arms: both({ a: [90, 90] }) });
  };
  const squatBot = (depth) => depth >= 1 ? squatAt(32, 0) : squatAt(20, 45);
  EX.halfsquat = { name: '半蹲', en: 'Half Squat', view: 'side', int: 2, met: 3.8, cycle: [3.0, 2.6, 2.4], per: 1,
    tips: ['雙腳與肩同寬，臀部往後坐', '蹲到大腿約 45 度就好', '膝蓋朝腳尖方向，不要內夾'],
    keys: [[0, squatTop], [.45, squatBot(.6)], [.55, squatBot(.6)]] };

  // ===== 主訓練 =====
  EX.jack = { name: '開合跳', en: 'Jumping Jacks', view: 'front', int: 4, met: 8.0, cycle: [1.1, 0.95, 0.8], per: 1,
    tips: ['雙腳跳開比髖寬，同時雙手由兩側舉過頭、幾乎拍手', '手腳同時打開、同時收回', '落地時膝蓋微彎、輕輕著地，不要直膝落地'],
    keys: [[0, F({ hip: [0, ST - 3] })],
           [.25, F({ lift: 26, arms: { l: { a: [-95, -78] }, r: { a: [95, 78] } }, legs: { l: { t: [-46, 12], b: -1 }, r: { t: [46, 12], b: 1 } } })],
           [.5, F({ hip: [0, ST - 8], arms: { l: { a: [8, 6] }, r: { a: [-8, -6] } }, legs: { l: { t: [-80, 12], b: -1 }, r: { t: [80, 12], b: 1 } } })],
           [.75, F({ lift: 26, arms: { l: { a: [-100, -112] }, r: { a: [100, 112] } }, legs: { l: { t: [-46, 12], b: -1 }, r: { t: [46, 12], b: 1 } } })]] };
  EX.squat = { name: '深蹲', en: 'Bodyweight Squat', view: 'side', int: 3, met: 5.0, cycle: [2.8, 2.4, 2.2], per: 1,
    tips: ['雙腳比肩略寬、腳尖微朝外，臀部先往後再往下', '蹲到大腿與地面平行，腳跟不離地', '膝蓋對準第二根腳趾，背打直、胸口挺起'],
    keys: [[0, squatTop], [.45, squatBot(1)], [.55, squatBot(1)]] };
  EX.squatjump = { name: '深蹲跳', en: 'Squat Jumps', view: 'side', int: 5, met: 8.0, cycle: [1.8, 1.6, 1.5], per: 1,
    tips: ['蹲下時雙手往前往下', '起跳時雙手往前往上擺，用力往上跳', '落地時膝蓋微彎緩衝、雙手往前往下，接下一下'],
    keys: [[0, squatTop],
           [.3, S({ hip: [-52, ST - 82], torso: 34, head: -18, arms: both({ a: [138, 132] }) })],
           [.55, S({ lift: 48, hip: [0, ST], torso: 0, arms: both({ a: [36, 30] }), legs: { l: { t: [-3, 12], b: 1, f: 160 }, r: { t: [3, 12], b: 1, f: 160 } } })],
           [.78, S({ hip: [-40, ST - 62], torso: 28, head: -15, arms: both({ a: [134, 128] }) })]] };
  const ARM = LEN.ua + LEN.la, HP = 12 + ARM - 0.3; // 手臂伸直時肩膀高度
  const mcBase = plankPose(HP, -150, null, false);
  // 膝蓋往前收到胸口下方，腳尖離地、大約在髖部正下方
  const mcIn = (s, k) => merge(mcBase, { legs: { [s]: { t: [mcBase.hip[0] - 8 + 30 * k, 38 + 4 * k], b: 1, f: 150 } } });
  // 換腳瞬間：一腳往後伸、一腳往前收，兩腳在空中交錯，臀部略微抬高
  const mcSw = (back) => { const fwd = back === 'r' ? 'l' : 'r';
    return merge(mcBase, { legs: { [back]: { t: [mcBase.hip[0] - 160, 80], b: 1, f: 165 }, [fwd]: { t: [mcBase.hip[0] + 8, 60], b: 1, f: 160 } } }); };
  EX.mc = { name: '登山者', en: 'Mountain Climbers', view: 'side', int: 4, met: 8.0, cycle: [1.1, 0.9, 0.75], per: 2,
    tips: ['雙手在肩膀正下方、手臂伸直，身體成一直線', '膝蓋輪流往胸口收', '臀部不要翹高，速度不是重點，核心穩定才是'],
    keys: [[0, mcIn('r', 1)], [.3, mcIn('r', 1)], [.4, mcSw('r')], [.5, mcIn('l', 1)], [.8, mcIn('l', 1)], [.9, mcSw('l')]] };
  // 慢速版（參考群甫教官示範）：膝蓋慢慢收到肚子下方、貼近地面不碰地，腳尖點地，停一下再推回直腿
  // 慢速登山者（參考群甫教官示範）：腳先往後上方抬起，膝蓋從身體下方往前擺到肚子下方（貼近地面不碰地），
  // 停一下再沿原路推回去。移動的腳用關節角度做，膝蓋走弧線，不會突然翻起來；
  // 膝蓋經過身體下方時，以肩膀為支點把臀部稍微抬高，手不離地。
  const mcSh = add(mcBase.hip, mul(dir(mcBase.torso), LEN.torso));
  const hipUp = (dy) => { const hy = mcBase.hip[1] + dy, dx = Math.sqrt(LEN.torso ** 2 - (mcSh[1] - hy) ** 2);
    const hip = [mcSh[0] - dx, hy]; return { hip, torso: angOf(sub(mcSh, hip)) }; };
  const mcLegStraight = (() => { const J = solve(mcBase), a = angOf(sub(J.r.ank, J.r.hip)); return { a: [a, a], f: 165 }; })();
  const mcSlowKey = (s, dy, leg) => { const p = clone(mcBase), h = hipUp(dy), o = s === 'r' ? 'l' : 'r'; p.hip = h.hip; p.torso = h.torso; p.legs[s] = leg;
    // 支撐腳腳尖不動：先用目標點算出關節位置，再換成角度，整段都能用曲線平順插值
    const J = solve(p)[o]; p.legs[o] = { a: [angOf(sub(J.kne, J.hip)), angOf(sub(J.ank, J.kne))], f: 165 }; return p; };
  const mcSlowSeq = (s, t0) => [
    [t0, mcSlowKey(s, 0, mcLegStraight)],
    [t0 + .07, mcSlowKey(s, 10, { a: [-138, -72], f: -130 })],
    [t0 + .13, mcSlowKey(s, 18, { a: [172, -82], f: -140 })],
    [t0 + .2, mcSlowKey(s, 10, { a: [142, -90], f: -150 })],
    [t0 + .3, mcSlowKey(s, 10, { a: [142, -90], f: -150 })],
    [t0 + .37, mcSlowKey(s, 18, { a: [172, -82], f: -140 })],
    [t0 + .43, mcSlowKey(s, 10, { a: [-138, -72], f: -130 })]];
  EX.mcslow = { name: '慢速登山者', en: 'Slow Mountain Climbers', view: 'side', int: 3, met: 5.0, cycle: [4.4, 4.0, 3.6], per: 2,
    tips: ['雙手在肩膀正下方、手臂伸直，身體成一直線', '一腳慢慢抬起，膝蓋往前收到肚子下方，貼近地面但不碰地', '停一下，再沿原路把腳推回去伸直，左右交替'],
    keys: [...mcSlowSeq('r', 0), ...mcSlowSeq('l', .5)] };
  { const both2 = (dy, r, l) => { const p = clone(mcBase), h = hipUp(dy); p.hip = h.hip; p.torso = h.torso; p.legs = { r, l }; return p; };
    const IN = { a: [132, -88], f: -150 }, OUT = mcLegStraight;
    const GO_BACK = { a: [-150, -112], f: -120 }, COME_IN = { a: [148, -104], f: -140 };
    EX.mc.keys = [[0, mcSlowKey('r', 20, IN)], [.14, mcSlowKey('r', 20, IN)], [.27, both2(24, GO_BACK, COME_IN)], [.5, mcSlowKey('l', 20, IN)], [.64, mcSlowKey('l', 20, IN)], [.77, both2(24, COME_IN, GO_BACK)]]; // 收到胸口時停一下，換腳時快速通過
    EX.mc.tips = ['雙手在肩膀正下方、手臂伸直，身體成一直線', '膝蓋輪流往胸口收，小腿在身體下方、腳尖不碰地', '臀部不要翹高，速度不是重點，核心穩定才是']; }
  // 伏地挺身：以腳尖（或膝蓋）為支點整條身體一起轉動，逐格算出姿勢，腳不會滑動或抖動
  const pushProfile = t => t < .45 ? ease(t / .45) : t < .55 ? 1 : 1 - ease((t - .55) / .45);
  const sampled = (make, n) => { const k = []; for (let i = 0; i < n; i++) k.push([i / n, make(pushProfile(i / n))]); k.linear = true; return k; };
  const puTop = plankPose(HP, -150, null, false), puHand = puTop.arms.l.t[0];
  const puAt = d => plankPose(HP + (54 - HP) * d, -150, puHand, false);
  const kpTop = kneePose(HP, -62, null, false), kpHand = kpTop.arms.l.t[0];
  const kpAt = d => kneePose(HP + (54 - HP) * d, -62, kpHand, false);
  EX.pushup = { name: '伏地挺身', en: 'Push-ups', view: 'side', int: 3, met: 3.8, cycle: [2.6, 2.2, 2.6], per: 1,
    tips: ['雙手略寬於肩，手臂伸直，身體從頭到腳成一直線', '手肘與身體約 45 度往後彎，不要往外張開', '胸口接近地面再推起，做不到時改跪姿'],
    keys: sampled(puAt, 48) };
  EX.kneepush = { name: '跪姿伏地挺身', en: 'Knee Push-ups', view: 'side', int: 2, met: 3.0, cycle: [2.6, 2.4, 2.2], per: 1,
    tips: ['膝蓋著地，從頭到膝蓋成一直線', '雙手略寬於肩，慢慢往下', '臀部不要翹起來'],
    keys: sampled(kpAt, 48) };
  const hands = both({ t: [2, 24], b: -1, rel: true });
  const lgStand = S({ arms: hands });
  const lgDown = (back) => {
    const fr = back === 'r' ? 'l' : 'r';
    return S({ hip: [-LEN.th + 2, 12 + LEN.sh + 16], torso: 2, arms: hands, legs: { [fr]: { t: [0, 12], b: 1, f: 90 }, [back]: { t: [-LEN.th - 88, AY], b: 1, f: 140 } } });
  };
  const lgMid = (back) => { const fr = back === 'r' ? 'l' : 'r';
    return S({ hip: [-36, ST - 36], torso: 2, arms: hands, legs: { [fr]: { t: [0, 12], b: 1, f: 90 }, [back]: { t: [-96, 52], b: 1, f: 125 } } }); };
  EX.backlunge = { name: '後弓箭步', en: 'Reverse Lunges', view: 'side', int: 3, met: 4.0, cycle: [3.4, 3.0, 2.6], per: 2,
    tips: ['雙腳與髖同寬，雙手扠腰，一腳往後跨一大步', '垂直往下蹲，前膝約 90 度、膝蓋在腳踝正上方，後膝接近地面', '上身保持直立，用前腳跟發力站回，左右交替'],
    keys: [[0, lgStand], [.1, lgMid('r')], [.2, lgDown('r')], [.3, lgDown('r')], [.4, lgMid('r')], [.5, lgStand], [.6, lgMid('l')], [.7, lgDown('l')], [.8, lgDown('l')], [.9, lgMid('l')]] };
  const pl = plankPose(84, -170, 0, true), pl2 = plankPose(81, -170, 0, true);
  EX.plank = { name: '棒式', en: 'Forearm Plank', view: 'side', int: 3, met: 3.8, hold: true, per: 0,
    tips: ['手肘在肩膀正下方，前臂貼地', '從頭到腳跟成一直線，臀部不翹不塌', '肚子收緊，正常呼吸不要憋氣'],
    keys: [[0, pl], [.5, pl2]], breathe: 4 };
  const kpl = kneePose(84, -78, 0, true), kpl2 = kneePose(81, -78, 0, true);
  EX.kneeplank = { name: '跪姿棒式', en: 'Knee Plank', view: 'side', int: 2, met: 3.0, hold: true, per: 0,
    tips: ['膝蓋著地，手肘在肩膀正下方', '從頭到膝蓋成一直線', '肚子收緊，正常呼吸'],
    keys: [[0, kpl], [.5, kpl2]], breathe: 4 };
  const liftLeg = (s) => {
    const p = clone(pl), ank = rot([-170, AY], p.hip, 22);
    p.legs[s] = { t: ank, b: 1, f: 175 }; return p;
  };
  EX.plankleg = { name: '棒式抬腿', en: 'Plank Leg Lifts', view: 'side', int: 4, met: 4.5, cycle: [3, 2.6, 2.4], per: 2,
    tips: ['維持棒式，一腳伸直往上抬', '抬腿時骨盆不要轉', '左右輪流，動作慢而穩'],
    keys: [[0, pl], [.2, liftLeg('r')], [.35, liftLeg('r')], [.5, pl], [.7, liftLeg('l')], [.85, liftLeg('l')]] };

  // ===== 收操 =====
  const quad = (s) => {
    const o = s === 'r' ? 'l' : 'r';
    const kn = add([2 * (s === 'l' ? -1 : 1), ST], mul(dir(198), LEN.th)), ft = add(kn, mul(dir(-8), LEN.sh));
    const grab = ft;
    return S({ arms: { [s]: { t: grab, b: -1 }, [o]: { a: [92, 86] } }, legs: { [o]: { t: [0, 12], b: 1, f: 90 }, [s]: { a: [198, -8], f: -30 } } });
  };
  EX.quad = { name: '股四頭肌伸展', en: 'Standing Quad Stretch', view: 'side', int: 0, met: 2.3, hold: true, sides: true, per: 0,
    tips: ['單腳站，另一手抓住腳背往臀部拉', '膝蓋朝下、兩膝靠攏', '伸展大腿前側，一半時間後換邊'],
    keys: [[0, quad('r')], [.45, quad('r')], [.5, quad('l')], [.95, quad('l')]] };
  const fold = (k) => S({ hip: [-28, ST - 18], torso: 118 + 10 * k, head: 14, arms: both({ t: [56 + 4 * k, 40 - 12 * k], b: -1 }) });
  EX.fold = { name: '站姿前彎', en: 'Standing Forward Fold', view: 'side', int: 0, met: 2.3, hold: true, per: 0,
    tips: ['膝蓋微彎，上半身慢慢往下垂', '雙手往腳的方向放鬆', '伸展大腿後側與下背，深呼吸'],
    keys: [[0, fold(0)], [.5, fold(1)]], breathe: 5 };
  const chest = (k) => S({ torso: -4 - 3 * k, head: -12, arms: both({ a: [206 + 6 * k, 214 + 6 * k] }) });
  EX.chest = { name: '胸部伸展', en: 'Chest Opener', view: 'side', int: 0, met: 2.3, hold: true, per: 0,
    tips: ['雙手在背後交握，手臂伸直', '肩膀往後打開，挺胸', '眼睛看前方，深呼吸'],
    keys: [[0, chest(0)], [.5, chest(1)]], breathe: 5 };
  const sbend = (d) => F({ hip: [8 * d, ST - 2], torso: -16 * d, head: -6 * d,
    arms: d > 0 ? { r: { a: [-12, -42] }, l: { a: [-155, 141] } } : { l: { a: [12, 42] }, r: { a: [155, -141] } } });
  EX.sidebend = { name: '側彎伸展', en: 'Standing Side Bend', view: 'front', int: 0, met: 2.3, hold: true, sides: true, per: 0,
    tips: ['一手扠腰，另一手舉過頭往對側彎', '感覺身體側邊被拉長', '一半時間後換邊'],
    keys: [[0, sbend(1)], [.45, sbend(1)], [.5, sbend(-1)], [.95, sbend(-1)]] };


  /* ===== 第 2–6 天新增動作 ===== */
  const solveAngle = (f, lo, hi) => { for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; (f(lo) * f(m) <= 0) ? hi = m : lo = m; } return (lo + hi) / 2; };
  // 仰躺／俯臥共用：身體中線離地 22
  const LY = 26;
  // --- 臀橋（ACE）：仰躺屈膝、腳踩地，臀部抬到膝蓋、臀部、肩膀成一直線，不過度拱腰
  const brShX = 120, brHipDown = [brShX - LEN.torso, LY], brFoot = [brHipDown[0] - 88, 12];
  const brUpAngle = solveAngle(e => { const hip = [brShX - LEN.torso * Math.cos(e * D), LY + LEN.torso * Math.sin(e * D)];
    const kn = [hip[0] - LEN.th * Math.cos(e * D), hip[1] + LEN.th * Math.sin(e * D)]; return Math.hypot(kn[0] - brFoot[0], kn[1] - brFoot[1]) - LEN.sh; }, 1, 60);
  const bridge = (k, single) => {
    const e = brUpAngle * k, hip = [brShX - LEN.torso * Math.cos(e * D), LY + LEN.torso * Math.sin(e * D)], tor = 90 + e;
    const legs = both({ t: brFoot, b: -1, f: -90 });
    if (single) { const a = angOf([-Math.cos(e * D), Math.sin(e * D)]); legs.r = { a: [a + (1 - k) * 30, a + (1 - k) * 30], f: a + 80 }; }
    return { view: 'side', supine: 1, hip, torso: tor, head: 90 - tor, lift: 0, arms: both({ a: [-92, -92] }), legs };
  };
  EX.bridge = { name: '臀橋', en: 'Glute Bridge', view: 'side', int: 2, met: 3.5, cycle: [3.2, 2.8, 2.6], per: 1,
    tips: ['仰躺、屈膝，腳掌踩地與髖同寬，雙手放身體兩側', '臀部夾緊往上抬，到膝蓋、臀部、肩膀成一直線', '不要用下背硬拱，停一下再慢慢放下'],
    keys: [[0, bridge(0)], [.45, bridge(1)], [.6, bridge(1)]] };
  EX.bridge1 = { name: '單腳臀橋', en: 'Single-Leg Glute Bridge', view: 'side', int: 3, met: 4.0, cycle: [3.6, 3.2, 3.0], per: 1,
    tips: ['臀橋姿勢，一腳伸直抬起與大腿同一直線', '用踩地那隻腳的臀部發力抬起', '骨盆保持水平，一半時間後換腳'],
    keys: [[0, bridge(0, 1)], [.45, bridge(1, 1)], [.6, bridge(1, 1)]] };

  // --- 側弓箭步（ACE）：往側邊跨步，腳尖朝前，彎曲那隻腳的小腿垂直、膝蓋對準第二趾，另一腳伸直
  const slChest = { l: { t: [-6, 96], b: -1, rel: true }, r: { t: [6, 96], b: 1, rel: true } };
  const slMid = F({ hip: [0, ST - 30], arms: slChest, legs: { l: { t: [-95, 12], b: -1 }, r: { t: [95, 12], b: 1 } } });
  const slDown = d => F({ hip: [62 * d, 146], torso: 6 * d, arms: slChest,
    legs: { l: { t: [-95, 12], b: -1 }, r: { t: [95, 12], b: 1 } } });
  EX.sidelunge = { name: '側弓箭步', en: 'Side Lunge', view: 'front', int: 3, met: 4.0, cycle: [3.6, 3.2, 2.8], per: 2,
    tips: ['雙腳打開比肩寬，腳尖朝前，雙手在胸前', '重心移到一側、臀部往後坐，那隻腳的膝蓋對準腳尖', '另一腳伸直，推回中間後換邊'],
    keys: [[0, slMid], [.2, slDown(-1)], [.3, slDown(-1)], [.5, slMid], [.7, slDown(1)], [.8, slDown(1)]] };

  // --- 高抬腿：上身直立，膝蓋抬到腰的高度，手肘彎 90 度與腳交替擺動，前腳掌落地
  const hk = (up) => { const dn = up === 'r' ? 'l' : 'r';
    return S({ lift: 10, torso: 3, arms: { [dn]: { a: [140, 45] }, [up]: { a: [212, 130] } }, legs: { [up]: { t: [70, 120], b: 1, f: 120 }, [dn]: { t: [0, 12], b: 1, f: 100 } } }); };
  const hkMid = S({ torso: 3, arms: both({ a: [175, 90] }), legs: { l: { t: [-2, 12], b: 1, f: 95 }, r: { t: [2, 12], b: 1, f: 95 } } });
  EX.highknees = { name: '高抬腿', en: 'High Knees', view: 'side', int: 4, met: 8.0, cycle: [0.9, 0.75, 0.62], per: 2,
    tips: ['原地跑，膝蓋輪流抬到腰的高度', '上身直立，手肘彎 90 度跟著腳交替擺動', '用前腳掌輕輕落地'],
    keys: [[0, hk('r')], [.25, hkMid], [.5, hk('l')], [.75, hkMid]] };
  EX.marchfast = Object.assign({}, EX.march, { name: '快速原地踏步', en: 'Fast March（低衝擊）', int: 2, met: 4.3, cycle: [1.1, 0.95, 0.85],
    tips: ['膝蓋輪流抬到腰的高度，不跳躍', '手臂配合腳步大力擺動', '速度越快越喘，維持上身直立'] });

  // --- 靠牆坐：背貼牆，大腿與地面平行，膝蓋在腳踝正上方約 90 度
  const ws = (hipY, k) => S({ hip: [-LEN.th, hipY - 2 * k], torso: 0, head: 0, arms: both({ t: [-30, hipY + 8 - 2 * k], b: -1 }), legs: both({ t: [0, 12], b: 1, f: 90 }) });
  EX.wallsit = { name: '靠牆坐', en: 'Wall Sit', view: 'side', int: 3, met: 3.5, hold: true, per: 0, prop: { wall: -LEN.th - 23 },
    tips: ['背部貼牆往下滑，大腿與地面平行', '膝蓋在腳踝正上方，約 90 度', '雙手放大腿上，正常呼吸撐住'],
    keys: [[0, ws(12 + LEN.sh, 0)], [.5, ws(12 + LEN.sh, 1)]], breathe: 4 };
  EX.wallsit_easy = { name: '靠牆半坐', en: 'Half Wall Sit', view: 'side', int: 2, met: 3.0, hold: true, per: 0, prop: { wall: -LEN.th - 23 },
    tips: ['背部貼牆往下滑，膝蓋約 45 度就好', '膝蓋不超過腳尖', '雙手放大腿上，正常呼吸撐住'],
    keys: [[0, ws(160, 0)], [.5, ws(160, 1)]], breathe: 4 };

  // --- 貓牛式：手在肩膀正下方、膝蓋在髖部正下方；吸氣塌腰抬頭（牛），吐氣拱背低頭（貓）
  const qKnee = -40, qHip = [qKnee, 12 + LEN.th + 2];
  const qSh = [qHip[0] + Math.sqrt(LEN.torso ** 2 - (HP - qHip[1]) ** 2), HP];
  const quad4 = (arch, head) => ({ view: 'side', hip: qHip, torso: angOf(sub(qSh, qHip)), head, arch, lift: 0,
    arms: both({ t: [qSh[0], 12], b: -1 }), legs: both({ a: [180, -90], f: -90 }) });
  EX.catcow = { name: '貓牛式', en: 'Cat–Cow', view: 'side', int: 0, met: 2.3, cycle: [6, 6, 6], per: 1, hold: false,
    tips: ['四足跪姿：手在肩膀正下方、膝蓋在髖部正下方', '吸氣：腹部往下沉、抬頭看前方（牛式）', '吐氣：背部往上拱、低頭看肚子（貓式），慢慢做'],
    keys: [[0, quad4(0, 0)], [.2, quad4(16, -40)], [.35, quad4(16, -40)], [.6, quad4(-18, 45)], [.75, quad4(-18, 45)]] };

  // --- 嬰兒式：從跪姿臀部往後坐向腳跟，上身前趴、額頭靠地，雙手往前伸
  const child = k => ({ view: 'side', hip: [-58, 57 + 3 * k], torso: 95 - k * 2, head: 5, lift: 0,
    arms: both({ a: [102, 94] }), legs: both({ t: [-62, 14], b: 1, f: -90 }) });
  EX.childpose = { name: '嬰兒式', en: "Child's Pose", view: 'side', int: 0, met: 2.0, hold: true, per: 0,
    tips: ['跪坐，臀部往後坐向腳跟', '上身往前趴，額頭靠地，雙手往前伸直', '放鬆肩膀與下背，慢慢深呼吸'],
    keys: [[0, child(0)], [.5, child(1)]], breathe: 5 };

  // --- 俄羅斯轉體（正面看）：坐姿上身後傾約 45 度、背打直，屈膝腳踩地，雙手在胸前合握，轉動上身把手帶到身體兩側地面
  // 正面看時，後傾的上身和朝向鏡頭的大腿都會縮短（tls、sc），轉動時肩膀變窄（sw）
  const twist = (side, feetUp) => {
    const hip = [0, 28], tilt = 9 * side;
    const tgt = side === 0 ? [0, 112] : [70 * side, 22];
    const legs = { l: { a: [-24, feetUp ? 172 : 184], sc: [.72, feetUp ? .4 : .86], f: 90 }, r: { a: [24, feetUp ? 188 : 176], sc: [.72, feetUp ? .4 : .86], f: 90 } };
    return { view: 'front', legsFront: 1, hip, torso: tilt, head: -tilt * .4, tls: .78, sw: side === 0 ? 1 : .72, lift: 0,
      arms: { l: { t: [tgt[0] - 7, tgt[1]], b: -1 }, r: { t: [tgt[0] + 7, tgt[1]], b: 1 } }, legs };
  };
  EX.twist = { name: '俄羅斯轉體', en: 'Russian Twist', view: 'front', int: 3, met: 3.8, cycle: [3.0, 2.6, 2.2], per: 2,
    tips: ['坐姿屈膝、腳踩地，上身往後傾約 45 度，背打直', '雙手在胸前合握，轉動上身把手帶到身體一側地面', '回到中間再轉另一側，骨盆和膝蓋不動'],
    keys: [[0, twist(0)], [.25, twist(1)], [.5, twist(0)], [.75, twist(-1)]] };
  EX.twistup = Object.assign({}, EX.twist, { name: '俄羅斯轉體（抬腳）', en: 'Russian Twist, Feet Up', int: 4, met: 4.5,
    tips: ['坐姿屈膝、雙腳離地，上身往後傾約 45 度', '雙手在胸前合握，左右轉動上身', '背打直不駝背，做不到就把腳放回地面'],
    keys: [[0, twist(0, 1)], [.25, twist(1, 1)], [.5, twist(0, 1)], [.75, twist(-1, 1)]] });

  // --- 死蟲式：仰躺，手臂往天花板伸直、髖膝 90 度；對側手腳慢慢往外伸直到快碰地，下背保持貼地
  const dbStart = { view: 'side', supine: 1, hip: [0, LY], torso: 90, head: 0, lift: 0,
    arms: both({ a: [0, 0] }), legs: both({ a: [0, -90], f: 0 }) };
  const dbExt = (arm) => { const leg = arm === 'r' ? 'l' : 'r'; const p = clone(dbStart);
    p.arms[arm] = { a: [80, 80] }; p.legs[leg] = { a: [-78, -78], f: -70 }; return p; };
  EX.deadbug = { name: '死蟲式', en: 'Dead Bug', view: 'side', int: 2, met: 3.5, cycle: [5.0, 4.4, 4.0], per: 2,
    tips: ['仰躺，雙手往天花板伸直，髖和膝蓋彎 90 度', '吐氣，對側手腳慢慢往外伸直到快碰地', '下背全程貼地，眼睛看天花板，吸氣收回換邊'],
    keys: [[0, dbStart], [.18, dbExt('r')], [.3, dbExt('r')], [.5, dbStart], [.68, dbExt('l')], [.8, dbExt('l')]] };

  // --- 捲腹：仰躺屈膝，雙手輕扶頭後，用腹部力量把肩胛骨抬離地面，不拉脖子
  const crunch = k => ({ view: 'side', supine: 1, hip: [0, LY], torso: 90, curl: -34 * k, head: -10 * k, lift: 0,
      arms: { l: { chest: 1, b: -1 }, r: { chest: 1, b: -1 } }, legs: both({ t: [-88, 12], b: -1, f: -90 }) });
  EX.crunch = { name: '捲腹', en: 'Crunch', view: 'side', int: 2, met: 3.8, cycle: [2.8, 2.4, 2.2], per: 1,
    tips: ['仰躺屈膝，腳掌踩地，雙手交叉抱胸', '吐氣，用腹部把胸口捲起、肩胛骨抬離地面，下背貼地', '下巴和胸口留一個拳頭距離，慢慢放下'],
    keys: [[0, crunch(0)], [.45, crunch(1)], [.55, crunch(1)]] };

  // --- 超人式：俯臥，手臂往前伸直，同時抬起手臂、胸口和雙腿，眼睛看地面
  const superman = k => ({ view: 'side', hip: [0, LY], torso: 90 - 9 * k, head: 4 * k, lift: 0,
    arms: both({ a: [88 - 14 * k, 88 - 14 * k] }), legs: both({ a: [-90 + 10 * k, -90 + 10 * k], f: -90 + 10 * k }) });
  EX.superman = { name: '超人式', en: 'Superman', view: 'side', int: 2, met: 3.5, cycle: [3.2, 2.8, 2.6], per: 1,
    tips: ['俯臥，雙手往前伸直、雙腳伸直', '吸氣，同時抬起手臂、胸口和雙腿', '眼睛看地面、脖子放鬆，停一下再慢慢放下'],
    keys: [[0, superman(0)], [.4, superman(1)], [.6, superman(1)]] };

  // --- 側棒式（正面看）：手肘在肩膀正下方，臀部抬起，頭到腳成一直線
  const spAt = (sag) => {
    const E = -150, shL = [E, 14 + LEN.ua];
    const ang = solveAngle(a => { const td = dir(a), u = [td[1], -td[0]]; const neck = add(shL, mul(u, LEN.shw)), hip = add(neck, mul(td, -LEN.torso)), hl = add(hip, mul(u, -LEN.hipw)); return add(hl, mul(td, -LEG))[1] - 12; }, -89, -40);
    const td = dir(ang), u = [td[1], -td[0]], neck = add(shL, mul(u, LEN.shw)), hip0 = add(neck, mul(td, -LEN.torso));
    const hl = add(hip0, mul(u, -LEN.hipw)), footL = add(hl, mul(td, -LEG)), footR = add(footL, mul(u, 2 * LEN.hipw));
    const hip = [hip0[0], hip0[1] - sag];
    return { view: 'front', hip, torso: ang + sag * .12, head: 10, lift: 0,
      arms: { l: { a: [180, -90] }, r: { a: [4, 4] } },
      legs: { l: { t: footL, b: -1 }, r: { t: footR, b: -1 } } };
  };
  const spA = spAt(0), spB = spAt(5), spAm = Object.assign(clone(spA), { mirror: 1 }), spBm = Object.assign(clone(spB), { mirror: 1 });
  EX.sideplank = { name: '側棒式', en: 'Side Plank', view: 'front', int: 3, met: 3.5, hold: true, sides: true, per: 0,
    tips: ['側躺，手肘在肩膀正下方，雙腳伸直疊在一起', '臀部抬起，從頭到腳成一直線，不要下沉', '上方手往上伸直，一半時間後換邊'],
    keys: [[0, spA], [.22, spB], [.45, spA], [.5, spAm], [.72, spBm], [.95, spAm]] };

  // --- 波比跳：蹲下手撐地 → 跳回平板 → 跳回蹲姿 → 起身往上跳
  const bpSh = [80, HP], bpCrouch = S({ hip: [80 - LEN.torso * Math.sin(52 * D), HP - LEN.torso * Math.cos(52 * D)], torso: 52, head: -24,
    arms: both({ t: [80, 12], b: -1 }), legs: both({ t: [0, 12], b: 1, f: 90 }) });
  const bpPlankAnk = 80 - Math.sqrt((LEN.torso + LEG - 0.5) ** 2 - (HP - AY) ** 2);
  const bpPlank = plankPose(HP, bpPlankAnk, 80, false);
  const bpHalf = (s) => merge(bpCrouch, { legs: { [s]: { t: [bpPlankAnk, AY], b: 1, f: 165 } } });
  const HANG = [6, ST - 13], UP = [6, ST + LEN.torso + 130];
  const bpStand = (o) => S(Object.assign({ arms: both({ t: HANG, b: -1 }) }, o || {}));
  // 往後跳的瞬間：雙腳幾乎伸直、離地，朝平板的位置過去（全程都用目標點，曲線才能串得順）
  const legBack = (hip, to) => { const v = sub(to, hip), L = Math.hypot(v[0], v[1]); return add(hip, mul(v, (LEG - 3) / L)); };
  const bpAirBack = (() => { const p = merge(lerpAny(bpCrouch, bpPlank, .5), { lift: 0 });
    const T = legBack(p.hip, [bpPlankAnk, 46]); p.legs = { l: { t: [T[0] - 1, T[1]], b: 1, f: 160 }, r: { t: [T[0] + 1, T[1]], b: 1, f: 160 } }; return p; })();
  const footAir = (base, s, x) => merge(base, { legs: { [s]: { t: legBack(base.hip, [x - 30, 70]), b: 1, f: 150 } } });
  // 臀部抬高、肩膀維持在手正上方（手不離地）
  const bpHipAt = (hy) => { const hip = [80 - Math.sqrt(LEN.torso ** 2 - (HP - hy) ** 2), hy]; return { hip, torso: angOf(sub([80, HP], hip)) }; };
  const bpWith = (base, hy, legs) => { const p = clone(base), h = bpHipAt(hy); p.hip = h.hip; p.torso = h.torso; p.head = -20; if (legs) p.legs = legs; return p; };
  // 跳回/跳出的過程：先蹬地讓臀部抬高、雙腳離地收在身體下方，再往後伸直（膝蓋不會碰地）
  const bpHop = (() => { const p = bpWith(bpCrouch, 104); const T = [p.hip[0] + 30, 52];
    p.legs = { l: { t: [T[0] - 1, T[1]], b: 1, f: 150 }, r: { t: [T[0] + 1, T[1]], b: 1, f: 150 } }; return p; })();
  const bpFly = (() => { const p = bpWith(bpCrouch, 118); const T = legBack(p.hip, [bpPlankAnk, 60]);
    p.legs = { l: { t: [T[0] - 1, T[1]], b: 1, f: 160 }, r: { t: [T[0] + 1, T[1]], b: 1, f: 160 } }; return p; })();
  EX.burpee = { name: '波比跳', en: 'Burpee', view: 'side', int: 5, met: 8.0, cycle: [3.8, 3.4, 3.0], per: 1,
    tips: ['蹲下雙手撐地，雙腳往後跳成平板（身體一直線）', '雙腳跳回手的後方，起身往上跳、雙手舉高', '落地膝蓋微彎，接下一下'],
    keys: [[0, bpStand()], [.11, bpCrouch], [.16, bpHop], [.21, bpFly], [.27, bpPlank], [.38, bpPlank], [.44, bpFly], [.49, bpHop], [.54, bpCrouch],
           [.65, bpStand({ hip: [0, ST - 8], arms: both({ t: [110, ST + 160], b: -1 }) })],
           [.74, bpStand({ lift: 40, arms: both({ t: UP, b: -1 }), legs: { l: { t: [-2, 12], b: 1, f: 160 }, r: { t: [2, 12], b: 1, f: 160 } } })],
           [.81, bpStand({ lift: 14, arms: both({ t: [120, ST + 90], b: -1 }) })],
           [.89, bpStand({ hip: [0, ST - 12], arms: both({ t: [10, ST - 26], b: -1 }) })]] };
  // 站姿波比：一腳先抬起收到胸口下方，再往後伸直踩到平板位置；收回時反過來
  const kneeUp = (base, s) => { const p = clone(base); p.legs[s] = { t: [p.hip[0] + 34, 46], b: 1, f: 140 }; return p; };
  const reachBack = (base, s) => { const p = clone(base); p.legs[s] = { t: legBack(p.hip, [bpPlankAnk, 56]), b: 1, f: 155 }; return p; };
  const crouchUp = bpWith(bpCrouch, 92);
  const halfR = bpWith(bpHalf('r'), 100);
  EX.burpeestep = { name: '站姿波比', en: 'Step-Back Burpee（低衝擊）', view: 'side', int: 3, met: 5.0, cycle: [6.4, 5.6, 5.0], per: 1,
    tips: ['蹲下雙手撐地，一腳一腳往後退成平板', '再一腳一腳往前收回蹲姿，不跳躍', '起身站直，雙手往上伸'],
    keys: [[0, bpStand()], [.08, bpCrouch], [.12, kneeUp(crouchUp, 'r')], [.16, reachBack(crouchUp, 'r')], [.19, halfR],
           [.22, kneeUp(halfR, 'l')], [.25, reachBack(halfR, 'l')], [.29, bpPlank], [.38, bpPlank],
           [.42, reachBack(halfR, 'l')], [.45, kneeUp(halfR, 'l')], [.48, halfR], [.51, reachBack(crouchUp, 'r')], [.54, kneeUp(crouchUp, 'r')], [.58, bpCrouch],
           [.7, bpStand()], [.8, bpStand({ arms: both({ t: UP, b: -1 }) })], [.9, bpStand({ arms: both({ t: UP, b: -1 }) })]] };

  // --- 交叉觸腳：站姿，一腳伸直往前踢，對側手往下碰腳，左右交替
  const toe = (kick) => { const st = kick === 'r' ? 'l' : 'r', a = 112, tor = 16;
    const tip = add([0, ST], mul(dir(a), LEG * .78)), sh = add([0, ST], mul(dir(tor), LEN.torso));
    const v = sub(tip, sh), L = Math.hypot(v[0], v[1]), reach = add(sh, mul(v, Math.min(1, 128 / L)));
    return S({ torso: tor, head: -10, arms: { [st]: { t: reach, b: -1 }, [kick]: { t: [-50, ST - 4], b: -1 } }, legs: { [kick]: { t: add([0, ST], mul(dir(a), LEG - 1)), b: 1, f: a - 70 }, [st]: { t: [0, 12], b: 1, f: 90 } } }); };
  const toeMid = S({ arms: both({ t: HANG, b: -1 }) });
  EX.crosstoe = { name: '交叉觸腳', en: 'Cross Toe Touch', view: 'side', int: 3, met: 5.0, cycle: [2.4, 2.0, 1.7], per: 2,
    tips: ['站直，一腳伸直往前踢到舒服的高度', '對側的手往下碰腳（碰不到碰小腿也可以）', '背不要駝，左右交替'],
    keys: [[0, toeMid], [.25, toe('r')], [.5, toeMid], [.75, toe('l')]] };

  // --- 第 6 天低衝擊有氧
  const mp = (up) => { const dn = up === 'r' ? 'l' : 'r';
    return S({ arms: { [dn]: { a: [90, 90] }, [up]: { a: [165, 20] } }, legs: { [up]: { t: [55, 100], b: 1, f: 120 }, [dn]: { t: [0, 12], b: 1, f: 90 } } }); };
  const mpMid = S({ arms: both({ a: [165, 20] }) });
  EX.marchpunch = { name: '踏步出拳', en: 'March & Punch', view: 'side', int: 2, met: 4.5, cycle: [1.4, 1.2, 1.0], per: 2,
    tips: ['原地踏步，膝蓋抬高', '雙手握拳護在下巴前，輪流往前出拳', '出拳時手臂伸直、肚子收緊'],
    keys: [[0, mp('r')], [.25, mpMid], [.5, mp('l')], [.75, mpMid]] };
  // 左右踏步：一腳往側邊跨，重心跟過去，另一腳併攏點地；膝蓋微彎、身體跟著輕輕上下，手肘彎曲在身前擺動，併腳時拍手
  const CLAP = { l: { a: [-176, 172] }, r: { a: [176, -172] } };
  const OPEN = { l: { a: [-160, -150] }, r: { a: [160, 150] } };
  const ssTog = (x, d) => F({ hip: [x, ST - 1], torso: -2 * d, head: 2 * d, arms: clone(CLAP),
    legs: d < 0 ? { l: { t: [x - 16, 12], b: -1 }, r: { t: [x + 14, 18], b: 1 } } : { l: { t: [x - 14, 18], b: -1 }, r: { t: [x + 16, 12], b: 1 } } });
  const ssWide = (x) => F({ hip: [x, ST - 2], arms: clone(OPEN), legs: { l: { t: [-36, 12], b: -1 }, r: { t: [36, 12], b: 1 } } });
  const ssLift = (x, s, fx) => { const p = ssWide(x); p.hip = [x, ST - 1]; p.legs[s] = { t: [fx, 30], b: s === 'l' ? -1 : 1 }; return p; };
  EX.sidestep = { name: '左右踏步', en: 'Side Step-Touch', view: 'front', int: 2, met: 4.0, cycle: [2.4, 2.0, 1.7], per: 2,
    tips: ['一腳往側邊跨一步，重心跟過去，另一腳併攏點地', '膝蓋放鬆微彎、腳步輕', '雙手自然擺動，左右來回'],
    keys: [[0, ssTog(-26, -1)], [.12, ssLift(-10, 'r', 20)], [.25, ssWide(4)], [.38, ssLift(16, 'l', -6)],
           [.5, ssTog(26, 1)], [.62, ssLift(10, 'l', -20)], [.75, ssWide(-4)], [.88, ssLift(-16, 'r', 6)]] };
  const kd = (up) => { const dn = up === 'r' ? 'l' : 'r';
    return S({ torso: 12, head: -8, arms: both({ a: [150, 140] }), legs: { [up]: { t: [60, 100], b: 1, f: 120 }, [dn]: { t: [0, 12], b: 1, f: 90 } } }); };
  const kdUp = S({ arms: both({ a: [8, 4] }) });
  EX.kneedrive = { name: '站姿抬膝', en: 'Standing Knee Drive', view: 'side', int: 2, met: 4.0, cycle: [2.0, 1.7, 1.5], per: 2,
    tips: ['雙手舉高過頭', '一腳膝蓋往上抬，同時雙手往下拉到膝蓋', '回到雙手舉高，左右交替'],
    keys: [[0, kdUp], [.25, kd('r')], [.5, kdUp], [.75, kd('l')]] };
  EX.squatreach = { name: '深蹲上伸', en: 'Squat to Reach', view: 'side', int: 3, met: 4.5, cycle: [3.0, 2.6, 2.3], per: 1,
    tips: ['深蹲，臀部往後坐、雙手往前', '站起來時雙手往上伸直，身體拉長', '腳跟貼地，膝蓋對準腳尖'],
    keys: [[0, S({})], [.3, squatAt(28, 12)], [.4, squatAt(28, 12)], [.7, S({ arms: both({ a: [4, 2] }) })], [.8, S({ arms: both({ a: [4, 2] }) })]] };


  /* ===== 第二批新增動作（每週輪替用） ===== */
  const STR = { a: [180, 180], f: 90 }; // 站立直腿（角度）
  // --- 踢臀跑：原地小跑，腳跟往上踢到臀部，上身直立、手臂前後擺
  const bk = (up) => { const dn = up === 'r' ? 'l' : 'r';
    return S({ lift: 8, torso: 4, arms: { [dn]: { a: [140, 45] }, [up]: { a: [212, 130] } }, legs: { [up]: { a: [192, -12], f: -120 }, [dn]: clone(STR) } }); };
  const bkMid = S({ torso: 4, arms: both({ a: [175, 90] }), legs: both(STR) });
  EX.buttkick = { name: '踢臀跑', en: 'Butt Kicks', view: 'side', int: 4, met: 7.0, cycle: [0.9, 0.78, 0.66], per: 2,
    tips: ['原地小跑，腳跟輪流往上踢向臀部', '大腿保持朝下，膝蓋不往前抬', '用前腳掌輕輕落地，手臂前後擺動'],
    keys: [[0, bk('r')], [.25, bkMid], [.5, bk('l')], [.75, bkMid]] };

  // --- 站姿抱膝：一腳膝蓋往胸口抬，雙手抱住小腿往身體拉，支撐腳站直
  const khShin = add(add([2, ST], mul(dir(22), LEN.th)), mul(dir(172), 42));
  const kh = (up) => { const dn = up === 'r' ? 'l' : 'r';
    return S({ torso: 2, head: -4, arms: both({ t: khShin, b: -1 }), legs: { [up]: { a: [22, 172], f: 110 }, [dn]: clone(STR) } }); };
  const khMid = S({ arms: both({ t: [6, ST - 13], b: -1 }), legs: both(STR) });
  EX.kneehug = { name: '站姿抱膝', en: 'Standing Knee Hug', view: 'side', int: 1, met: 3.0, cycle: [3.0, 2.6, 2.4], per: 2,
    tips: ['站直，一腳膝蓋往胸口抬', '雙手抱住小腿往身體拉，停一下', '支撐腳站穩、上身不駝背，左右交替'],
    keys: [[0, khMid], [.15, kh('r')], [.35, kh('r')], [.5, khMid], [.65, kh('l')], [.85, kh('l')]] };

  // --- 相撲深蹲：雙腳打開約兩倍肩寬、腳尖朝外，垂直往下蹲，上身直立
  const sumo = (hy) => F({ hip: [0, hy], arms: slChest, legs: { l: { t: [-70, 12], b: -1 }, r: { t: [70, 12], b: 1 } } });
  EX.sumosquat = { name: '相撲深蹲', en: 'Sumo Squat', view: 'front', int: 3, met: 5.0, cycle: [3.0, 2.6, 2.3], per: 1,
    tips: ['雙腳打開約兩倍肩寬，腳尖朝外 45 度', '上身直立，臀部垂直往下蹲到大腿接近平行', '膝蓋朝腳尖方向打開，用腳跟推地站起'],
    keys: [[0, sumo(ST - 9)], [.45, sumo(ST - 78)], [.55, sumo(ST - 78)]] };

  // --- 前弓箭步：一腳往前跨一大步，垂直往下蹲，再用前腳推回原位
  const flStand = S({ arms: hands, legs: { l: { t: [-2, 12], b: 1, f: 90 }, r: { t: [2, 12], b: 1, f: 90 } } });
  const flMid = (fr) => { const bk2 = fr === 'r' ? 'l' : 'r';
    return S({ hip: [34, ST - 22], torso: 2, arms: hands, legs: { [bk2]: { t: [0, 22], b: 1, f: 128 }, [fr]: { t: [118, 46], b: 1, f: 100 } } }); };
  const flDown = (fr) => { const bk2 = fr === 'r' ? 'l' : 'r';
    return S({ hip: [90, 12 + LEN.sh + 16], torso: 2, arms: hands, legs: { [bk2]: { t: [0, AY], b: 1, f: 140 }, [fr]: { t: [188, 12], b: 1, f: 90 } } }); };
  EX.fwdlunge = { name: '前弓箭步', en: 'Forward Lunges', view: 'side', int: 3, met: 4.5, cycle: [3.6, 3.2, 2.8], per: 2,
    tips: ['雙手扠腰，一腳往前跨一大步', '垂直往下蹲，前膝約 90 度、膝蓋不超過腳尖太多，後膝接近地面', '前腳跟用力推回原位，左右交替'],
    keys: [[0, flStand], [.1, flMid('r')], [.2, flDown('r')], [.3, flDown('r')], [.4, flMid('r')], [.5, flStand], [.6, flMid('l')], [.7, flDown('l')], [.8, flDown('l')], [.9, flMid('l')]] };

  // --- 提踵：雙腳與髖同寬，慢慢踮起腳尖，停一下再放下
  const cr = (k) => S({ lift: 13 * k, arms: hands, legs: { l: { t: [-2, 12], b: 1, f: 90 + 48 * k }, r: { t: [2, 12], b: 1, f: 90 + 48 * k } } });
  EX.calfraise = { name: '提踵', en: 'Calf Raises', view: 'side', int: 1, met: 3.0, cycle: [2.4, 2.2, 2.0], per: 1,
    tips: ['雙腳與髖同寬站直，雙手扠腰', '慢慢踮起腳尖到最高，停一下', '再慢慢放下，腳跟輕碰地面'],
    keys: [[0, cr(0)], [.4, cr(1)], [.6, cr(1)]] };

  // --- 跪姿後踢（驢踢）：四足跪姿，一腳保持膝蓋 90 度往後上方踢，腳底朝天花板
  const qBase = quad4(0, -8);
  const dk = (s) => merge(qBase, { legs: { [s]: { a: [-78, 12], f: -78 } } });
  EX.donkeykick = { name: '跪姿後踢', en: 'Donkey Kicks', view: 'side', int: 2, met: 3.5, cycle: [2.6, 2.3, 2.0], per: 2,
    tips: ['四足跪姿：手在肩膀正下方、膝蓋在髖部正下方', '膝蓋保持 90 度，用臀部把腳往後上方踢，腳底朝天花板', '大腿抬到與身體一直線就好，腰不要塌，左右交替'],
    keys: [[0, qBase], [.18, dk('r')], [.32, dk('r')], [.5, qBase], [.68, dk('l')], [.82, dk('l')]] };

  // --- 鳥狗式：四足跪姿，對側手腳同時往前、往後伸直，身體保持水平
  const bd = (arm) => { const leg = arm === 'r' ? 'l' : 'r';
    return merge(qBase, { head: -4, arms: { [arm]: { t: [qSh[0] + 128, HP + 4], b: -1 } }, legs: { [leg]: { a: [-88, -88], f: 180 } } }); };
  EX.birddog = { name: '鳥狗式', en: 'Bird Dog', view: 'side', int: 2, met: 3.0, cycle: [4.4, 4.0, 3.6], per: 2,
    tips: ['四足跪姿，背部平直', '一手往前伸、對側腳往後伸，手腳與身體成一直線', '停一下再收回，骨盆不轉、腰不塌，左右交替'],
    keys: [[0, qBase], [.18, bd('r')], [.32, bd('r')], [.5, qBase], [.68, bd('l')], [.82, bd('l')]] };

  // --- 仰臥抬腿：仰躺，雙腳併攏伸直，往上抬到與地面垂直，再慢慢放到快碰地
  const lr = (k) => { const a = -82 + 82 * k;
    return { view: 'side', supine: 1, hip: [0, LY], torso: 90, head: 0, lift: 0, arms: both({ a: [-92, -92] }), legs: both({ a: [a, a], f: a + 80 }) }; };
  EX.legraise = { name: '仰臥抬腿', en: 'Lying Leg Raises', view: 'side', int: 3, met: 3.8, cycle: [3.6, 3.2, 2.8], per: 1,
    tips: ['仰躺，雙手放身體兩側，雙腳併攏伸直', '用腹部力量把腿抬到與地面垂直', '慢慢放下到快碰地，下背全程貼地'],
    keys: [[0, lr(0)], [.45, lr(1)], [.55, lr(1)]] };

  // --- 腳踏車捲腹：仰躺，上背抬起，雙腳像踩腳踏車一樣輪流收膝與伸直
  const bc = (inS) => { const o = inS === 'r' ? 'l' : 'r';
    return { view: 'side', supine: 1, hip: [0, LY], torso: 90, curl: -26, head: -8, lift: 0,
      arms: { l: { chest: 1 }, r: { chest: 1 } }, legs: { [inS]: { a: [36, -96], f: -6 }, [o]: { a: [-72, -72], f: 8 } } }; };
  EX.bicycle = { name: '腳踏車捲腹', en: 'Bicycle Crunch', view: 'side', int: 3, met: 4.5, cycle: [2.4, 2.1, 1.8], per: 2,
    tips: ['仰躺，上背抬離地面，雙手交叉抱胸', '一腳膝蓋往胸口收、另一腳往前伸直不碰地', '像踩腳踏車一樣輪流交換，下背貼地'],
    keys: [[0, bc('r')], [.12, bc('r')], [.5, bc('l')], [.62, bc('l')]] };

  // --- 開合深蹲：雙腳跳開成寬距深蹲，再跳回併攏站起
  const sjStand = F({ hip: [0, ST - 4], arms: slChest, legs: { l: { t: [-18, 12], b: -1 }, r: { t: [18, 12], b: 1 } } });
  const sjAir = F({ hip: [0, ST - 2], lift: 22, arms: slChest, legs: { l: { t: [-44, 12], b: -1 }, r: { t: [44, 12], b: 1 } } });
  EX.squatjack = { name: '開合深蹲', en: 'Squat Jacks', view: 'front', int: 4, met: 7.0, cycle: [1.8, 1.6, 1.4], per: 1,
    tips: ['雙手在胸前，雙腳併攏微蹲', '跳開成寬距深蹲，臀部往下坐、膝蓋朝腳尖', '再跳回併攏，落地膝蓋微彎'],
    keys: [[0, sjStand], [.2, sjAir], [.4, sumo(ST - 72)], [.55, sumo(ST - 72)], [.75, sjAir]] };

  // --- 熊式棒式：四足跪姿，腳尖撐地、膝蓋離地約一個拳頭，背部平直撐住
  const bear = (k) => { const hy = qHip[1] + 6 + 1.5 * k, hip = [qKnee, hy], shX = qKnee + Math.sqrt(LEN.torso ** 2 - (HP - hy) ** 2);
    return { view: 'side', hip, torso: angOf(sub([shX, HP], hip)), head: -8, lift: 0, arms: both({ t: [shX, 12], b: -1 }),
      legs: { l: { t: [qKnee - 92, AY], b: 1, f: 165 }, r: { t: [qKnee - 90, AY], b: 1, f: 165 } } }; };
  EX.bearhold = { name: '熊式棒式', en: 'Bear Plank Hold', view: 'side', int: 3, met: 3.8, hold: true, per: 0,
    tips: ['四足跪姿，腳尖撐地', '膝蓋離地約一個拳頭高，背部平直', '肚子收緊、正常呼吸撐住'],
    keys: [[0, bear(0)], [.5, bear(1)]], breathe: 4 };

  // --- 眼鏡蛇式：俯臥，雙手在胸口兩側，慢慢把胸口推起，骨盆貼地
  const cobra = (k) => ({ view: 'side', hip: [0, LY], torso: 74 - 2 * k, curl: -38 - 4 * k, head: 8, lift: 0,
    arms: both({ t: [96, 12], b: -1 }), legs: both({ a: [-90, -90], f: -90 }) });
  EX.cobra = { name: '眼鏡蛇式', en: 'Cobra Stretch', view: 'side', int: 0, met: 2.3, hold: true, per: 0,
    tips: ['俯臥，雙手放在胸口兩側', '慢慢把胸口推起來，骨盆與大腿貼地', '肩膀往下放鬆、不聳肩，伸展腹部，深呼吸'],
    keys: [[0, cobra(0)], [.5, cobra(1)]], breathe: 5 };

  // --- 下犬式：手腳撐地，臀部往上推成倒 V，手臂與背成一直線，腳跟往地面壓
  const dd = (k) => { const hip = [-6 - 2 * k, 192 + 2 * k];
    return { view: 'side', hip, torso: 136 - k, head: 18, lift: 0, arms: both({ t: [165, 12], b: -1 }),
      legs: { l: { t: [-81, 12], b: 1, f: 90 }, r: { t: [-79, 12], b: 1, f: 90 } } }; };
  EX.downdog = { name: '下犬式', en: 'Downward Dog', view: 'side', int: 0, met: 2.5, hold: true, per: 0,
    tips: ['雙手與肩同寬撐地，臀部往上推，身體成倒三角形', '手臂和背部成一直線，頭放在兩手之間', '腳跟往地面壓，伸展小腿與大腿後側'],
    keys: [[0, dd(0)], [.5, dd(1)]], breathe: 5 };


  /* ===== 第三批新增動作 ===== */
  // 把某隻腳的目標點換成關節角度（整段都用角度，曲線插值才順）
  const legFK = (p, s, f) => { const J = solve(p)[s]; p.legs[s] = { a: [angOf(sub(J.kne, J.hip)), angOf(sub(J.ank, J.kne))], f: f == null ? p.legs[s].f : f }; return p; };

  // --- 平板觸肩：高棒式，一手離地碰對側肩膀，骨盆不晃
  const stBase = clone(mcBase), stSh = mcBase.sh;
  const tap = (s) => merge(stBase, { arms: { [s]: { t: [stSh[0] + 16, stSh[1] - 18], b: -1 } } });
  EX.shouldertap = { name: '平板觸肩', en: 'Plank Shoulder Taps', view: 'side', int: 3, met: 4.0, cycle: [2.4, 2.0, 1.7], per: 2,
    tips: ['高棒式，雙手在肩膀正下方，雙腳打開比髖寬更穩', '一手離地輕碰對側肩膀，再放回地面', '骨盆和身體不左右晃，肚子收緊，左右交替'],
    keys: [[0, stBase], [.18, tap('r')], [.3, tap('r')], [.5, stBase], [.68, tap('l')], [.8, tap('l')]] };

  // --- 反向捲腹：仰躺，髖膝 90 度，用下腹把膝蓋往胸口捲、臀部離地，肩膀貼地
  const rcNeck = [LEN.torso, LY];
  const rc = (k) => { const hy = LY + 16 * k, hip = [rcNeck[0] - Math.sqrt(LEN.torso ** 2 - (hy - LY) ** 2), hy];
    const th = -4 + 44 * k;
    return { view: 'side', supine: 1, hip, torso: angOf(sub(rcNeck, hip)), head: 90 - angOf(sub(rcNeck, hip)), lift: 0,
      arms: both({ a: [-92, -92] }), legs: both({ a: [th, th - 92], f: th - 2 }) }; };
  EX.reversecrunch = { name: '反向捲腹', en: 'Reverse Crunch', view: 'side', int: 3, met: 3.8, cycle: [3.0, 2.6, 2.3], per: 1,
    tips: ['仰躺，雙手放身體兩側，髖和膝蓋彎 90 度', '吐氣，用下腹把膝蓋往胸口捲，臀部稍微離地', '慢慢放回，肩膀和頭全程貼地、不甩腿'],
    keys: [[0, rc(0)], [.42, rc(1)], [.56, rc(1)]] };

  // --- 牆壁伏地挺身：面對牆站，雙手撐牆與肩同高，身體成一直線往牆靠近再推回
  const WALLX = 264, wpHand = [WALLX - 3, 286];
  const wp = (th) => { const hip = [LEG * Math.sin(th * D), 12 + LEG * Math.cos(th * D)];
    return { view: 'side', hip, torso: th, head: -6, lift: 0, arms: both({ t: wpHand, b: -1 }), legs: both({ a: [180 + th, 180 + th], f: 90 }) }; };
  EX.wallpush = { name: '牆壁伏地挺身', en: 'Wall Push-ups', view: 'side', int: 1, met: 2.8, cycle: [2.6, 2.4, 2.2], per: 1, prop: { wall: WALLX, side: 'r' },
    tips: ['面對牆站，雙手與肩同高同寬撐牆', '身體從頭到腳成一直線，彎手肘往牆靠近', '胸口接近牆再推回，適合伏地挺身的入門'],
    keys: [[0, wp(25)], [.45, wp(36)], [.55, wp(36)]] };

  // --- 地板三頭撐體：坐姿屈膝，雙手在臀部後方撐地、指尖朝前，彎手肘讓身體往下再推起
  const cdHand = [-86, 12];
  const cd = (hy) => ({ view: 'side', hip: [0, hy], torso: -35, head: 28, lift: 0, arms: both({ t: cdHand, b: -1 }),
    legs: { l: { t: [104, 12], b: 1, f: 90 }, r: { t: [106, 12], b: 1, f: 90 } } });
  EX.crabdip = { name: '地板三頭撐體', en: 'Floor Tricep Dips', view: 'side', int: 3, met: 3.8, cycle: [2.8, 2.4, 2.2], per: 1,
    tips: ['坐姿屈膝腳踩地，雙手在臀部後方撐地、指尖朝前', '臀部抬離地面，彎手肘讓身體往下', '用手臂後側推回，手肘往後彎、不往外開'],
    keys: [[0, cd(46)], [.45, cd(30)], [.55, cd(30)]] };

  // --- 模擬跳繩：不用繩子，原地小跳，手腕在身體兩側畫小圈
  const jrDown = S({ hip: [0, ST - 5], torso: 2, arms: both({ a: [174, 112] }), legs: { l: { t: [-2, 12], b: 1, f: 100 }, r: { t: [2, 12], b: 1, f: 100 } } });
  const jrUp = S({ lift: 14, torso: 2, arms: both({ a: [172, 150] }), legs: { l: { t: [-2, 12], b: 1, f: 128 }, r: { t: [2, 12], b: 1, f: 128 } } });
  EX.jumprope = { name: '模擬跳繩', en: 'Imaginary Jump Rope', view: 'side', int: 4, met: 8.8, cycle: [0.62, 0.55, 0.5], per: 1,
    tips: ['手肘貼近身體，手腕在兩側畫小圈，像在甩繩', '用前腳掌小幅度輕跳，離地一點點就好', '膝蓋微彎緩衝，保持節奏'],
    keys: [[0, jrDown], [.5, jrUp]] };

  // --- 滑冰跳（正面看）：往側邊跳到單腳落地，另一腳往斜後方交叉，手臂自然擺
  // 落地：支撐腳膝蓋微彎在腳尖上方，另一腳從後面交叉到支撐腳外側、腳不著地；對側手往前擺過身體
  const sk = (d) => { const x = 52 * d, sup = d > 0 ? 'r' : 'l', fr = d > 0 ? 'l' : 'r';
    const p = F({ hip: [x, ST - 30], torso: 5 * d, tls: .93, head: -3 * d, backL: d > 0 ? 1 : 0,
      arms: d > 0 ? { l: { a: [138, 128] }, r: { a: [184, 186] } } : { r: { a: [-138, -128] }, l: { a: [-184, -186] } } });
    p.legs[sup] = { t: [x + 17 * d, 12], b: d > 0 ? 1 : -1 };
    p.legs[fr] = { t: [x + 70 * d, 26], b: d > 0 ? 1 : -1 };
    return p; };
  const skMid = (air, bl) => { const p = F({ hip: [0, air ? ST - 10 : ST - 26], lift: air ? 24 : 0, backL: bl, arms: { l: { a: [178, 176] }, r: { a: [182, 184] } } });
    p.legs = air ? { l: { t: [-26, 34], b: -1 }, r: { t: [26, 34], b: 1 } } : { l: { t: [-46, 12], b: -1 }, r: { t: [46, 12], b: 1 } }; return p; };
  EX.skater = { name: '滑冰跳', en: 'Skater Hops', view: 'front', int: 4, met: 7.0, cycle: [1.8, 1.6, 1.4], per: 2,
    tips: ['往側邊跳，用單腳落地、膝蓋微彎', '另一腳從後面交叉、不著地，對側手往前擺過身體', '穩住後再跳向另一邊，像溜冰一樣'],
    keys: [[0, sk(1)], [.16, sk(1)], [.25, skMid(true, 1)], [.34, sk(-1)], [.5, sk(-1)], [.66, sk(-1)], [.75, skMid(true, 0)], [.84, sk(1)]] };
  EX.skaterstep = { name: '滑冰步', en: 'Skater Steps（低衝擊）', view: 'front', int: 2, met: 4.5, cycle: [2.6, 2.3, 2.0], per: 2,
    tips: ['往側邊跨一大步，單腳微蹲', '另一腳從後面交叉點地，不跳躍', '對側手往前擺，左右來回'],
    keys: [[0, sk(1)], [.18, sk(1)], [.32, skMid(false, 1)], [.5, sk(-1)], [.68, sk(-1)], [.82, skMid(false, 0)]] };
  for (const id of ['skater', 'skaterstep']) for (const [, p] of EX[id].keys) if (p.legs[p.backL >= .5 ? 'l' : 'r'].t[1] > 20) p.legs[p.backL >= .5 ? 'l' : 'r'].t[1] = 22;

  // --- 早安式：雙手扶頭後，膝蓋微彎，臀部往後推、上身往前傾到接近水平，背打直
  const gmArms = (tor) => both({ a: [tor + 40, tor - 99] });
  const gm = (k) => { const tor = 2 + 72 * k; return S({ hip: [-30 * k, ST - 8 * k], torso: tor, head: -10 * k, arms: gmArms(tor) }); };
  EX.goodmorning = { name: '早安式', en: 'Good Mornings', view: 'side', int: 2, met: 3.5, cycle: [3.2, 2.8, 2.5], per: 1,
    tips: ['雙腳與髖同寬，雙手輕扶頭後', '膝蓋微彎，臀部往後推，上身前傾到接近水平', '背部全程打直，用臀部和大腿後側的力量站回'],
    keys: [[0, gm(0)], [.45, gm(1)], [.55, gm(1)]] };

  // --- 單腳硬舉：單腳站，上身前傾、另一腳往後抬，從頭到後腳成一直線，雙手往地面垂
  const sdStand = () => { const p = S({ arms: both({ a: [180, 178] }) }); legFK(p, 'l'); legFK(p, 'r'); return p; };
  const sd = (free) => { const sup = free === 'r' ? 'l' : 'r', tor = 80;
    const p = S({ hip: [-14, ST - 10], torso: tor, head: -12, arms: both({ a: [178, 176] }), legs: { [sup]: { t: [0, 12], b: 1, f: 90 }, [free]: { a: [tor + 182, tor + 182], f: 180 } } });
    legFK(p, sup); return p; };
  EX.sldl = { name: '單腳硬舉', en: 'Single-Leg Deadlift', view: 'side', int: 3, met: 3.8, cycle: [4.0, 3.6, 3.2], per: 2,
    tips: ['單腳站，支撐腳膝蓋微彎', '上身往前傾、另一腳往後抬，從頭到後腳成一直線', '雙手往地面垂，骨盆保持水平，慢慢站回，左右交替'],
    keys: [[0, sdStand()], [.2, sd('r')], [.3, sd('r')], [.5, sdStand()], [.7, sd('l')], [.8, sd('l')]] };

  // --- 站姿側捲腹（正面看）：雙手扶頭後，一腳膝蓋往側邊抬，同側手肘往下碰膝蓋
  const headHands = (p) => { const J = solve(p), h = J.head, u = J.u; // 手放在頭兩側（耳朵後方），手肘往外打開
    p.arms = { l: { t: add(h, add(mul(u, -24), mul(J.td, -6))), b: 1 }, r: { t: add(h, add(mul(u, 24), mul(J.td, -6))), b: -1 } }; return p; };
  const ocMid = headHands(F({ legs: { l: { a: [180, 180], f: 90 }, r: { a: [180, 180], f: 90 } } }));
  const oc = (d) => { const s = d > 0 ? 'r' : 'l', p = clone(ocMid);
    p.torso = 14 * d; p.head = -6 * d; p.hip = [-6 * d, ST]; p.legs[s] = { a: [58 * d, 176 * d], f: 90 }; return headHands(p); };
  EX.obliquecrunch = { name: '站姿側捲腹', en: 'Standing Oblique Crunch', view: 'front', int: 2, met: 4.0, cycle: [2.0, 1.8, 1.6], per: 2,
    tips: ['雙腳與肩同寬，雙手輕扶頭後、手肘打開', '一腳膝蓋往側邊抬，同側手肘往下靠近膝蓋', '用側腹的力量捲，回到站姿後換邊'],
    keys: [[0, ocMid], [.25, oc(1)], [.5, ocMid], [.75, oc(-1)]] };

  // --- 跪姿髖屈肌伸展：弓箭步跪姿，後膝著地，骨盆往前推，伸展後腳大腿前側
  const hfKnee = [-34, 14];
  const hf = (fr, k) => { const bk3 = fr === 'r' ? 'l' : 'r', th = 200 + 10 * k, hip = sub(hfKnee, mul(dir(th), LEN.th));
    return { view: 'side', hip, torso: -2 * k, head: 0, lift: 0, arms: both({ t: [hip[0] + 52, hip[1] + 14], b: -1 }),
      legs: { [fr]: { t: [hfKnee[0] + 136, 12], b: 1, f: 90 }, [bk3]: { a: [th, -90], f: -90 } } }; };
  EX.hipflexor = { name: '跪姿髖屈肌伸展', en: 'Kneeling Hip Flexor Stretch', view: 'side', int: 0, met: 2.3, hold: true, sides: true, per: 0,
    tips: ['弓箭步跪姿，前膝 90 度在腳踝上方，後膝著地', '上身直立，骨盆慢慢往前推', '感覺後腳大腿前側被拉開，一半時間後換邊'],
    keys: [[0, hf('r', 0)], [.45, hf('r', 1)], [.5, hf('l', 0)], [.95, hf('l', 1)]] };

  // --- 仰躺腿後伸展：仰躺，一腳伸直往上抬，雙手扶住大腿後側往身體拉，另一腳平放
  const hs = (up, k) => { const dn = up === 'r' ? 'l' : 'r', a = 4 + 8 * k;
    const p = { view: 'side', supine: 1, hip: [0, LY], torso: 90, curl: -14, head: -6, lift: 0, arms: both({ t: [0, 0], b: 1 }),
      legs: { [up]: { a: [a, a], f: a + 80 }, [dn]: { a: [-90, -90], f: 0 } } };
    const knee = add([0, LY], mul(dir(a), LEN.th * .92)); p.arms = both({ t: knee, b: 1 }); return p; };
  EX.hamstring = { name: '仰躺腿後伸展', en: 'Supine Hamstring Stretch', view: 'side', int: 0, met: 2.3, hold: true, sides: true, per: 0,
    tips: ['仰躺，一腳伸直往上抬，另一腳平放地面', '雙手扶住大腿後側，慢慢往身體拉', '膝蓋盡量伸直，感覺大腿後側拉開，一半時間後換邊'],
    keys: [[0, hs('r', 0)], [.45, hs('r', 1)], [.5, hs('l', 0)], [.95, hs('l', 1)]] };


  /* ===== 第四批：依訓練部位補齊（主訓練＋收操伸展） ===== */
  // --- 原地慢跑：膝蓋微抬、腳跟往後，手肘彎曲前後擺
  const jg = (up) => { const dn = up === 'r' ? 'l' : 'r';
    return S({ lift: 6, torso: 5, arms: { [dn]: { a: [150, 60] }, [up]: { a: [205, 120] } }, legs: { [up]: { a: [152, 228], f: 150 }, [dn]: clone(STR) } }); };
  const jgMid = S({ torso: 5, arms: both({ a: [178, 90] }), legs: both(STR) });
  EX.jog = { name: '原地慢跑', en: 'Jog in Place', view: 'side', int: 3, met: 7.0, cycle: [0.8, 0.7, 0.62], per: 2,
    tips: ['原地小跑，膝蓋微微抬起、腳跟往後帶', '手肘彎 90 度前後擺動', '用前腳掌輕輕落地，保持呼吸順暢'],
    keys: [[0, jg('r')], [.25, jgMid], [.5, jg('l')], [.75, jgMid]] };

  // --- 前後跳：雙腳併攏，往前跳一小步再往後跳回，落地膝蓋微彎
  const fh = (x, air) => S({ hip: [x - (air ? 0 : 10), air ? ST - 4 : ST - 26], lift: air ? 22 : 0, torso: air ? 4 : 16, head: air ? 0 : -8,
    arms: both(air ? { a: [150, 120] } : { a: [200, 170] }), legs: { l: { t: [x - 2, 12], b: 1, f: air ? 140 : 90 }, r: { t: [x + 2, 12], b: 1, f: air ? 140 : 90 } } });
  EX.forwardhop = { name: '前後跳', en: 'Forward-Back Hops', view: 'side', int: 4, met: 7.5, cycle: [1.4, 1.2, 1.0], per: 2,
    tips: ['雙腳併攏，膝蓋微彎', '往前跳一小步，再往後跳回原位', '用前腳掌輕輕落地，雙手跟著擺動'],
    keys: [[0, fh(0)], [.25, fh(25, true)], [.5, fh(50)], [.75, fh(25, true)]] };

  // --- 登階：一腳踩上椅子或樓梯，用前腳發力站上去，再一腳一腳下來
  const BOX = { x0: 54, x1: 150, h: 46 };
  const suFloor = S({ arms: both({ a: [180, 176] }) });
  const suOne = (s) => { const o = s === 'r' ? 'l' : 'r'; return S({ hip: [30, ST - 34], torso: 12, head: -6, arms: { [s]: { a: [205, 190] }, [o]: { a: [150, 140] } },
    legs: { [s]: { t: [88, BOX.h + 12], b: 1, f: 90 }, [o]: { t: [0, 12], b: 1, f: 100 } } }); };
  const suTop = (s) => { const o = s === 'r' ? 'l' : 'r'; return S({ hip: [92, ST + BOX.h - 2], torso: 3, arms: both({ a: [182, 178] }),
    legs: { [s]: { t: [90, BOX.h + 12], b: 1, f: 90 }, [o]: { t: [94, BOX.h + 12], b: 1, f: 90 } } }); };
  const suLift = (s) => { const o = s === 'r' ? 'l' : 'r'; return S({ hip: [78, ST + BOX.h - 18], torso: 8, arms: both({ a: [182, 178] }),
    legs: { [s]: { t: [90, BOX.h + 12], b: 1, f: 90 }, [o]: { t: [40, BOX.h + 20], b: 1, f: 120 } } }); };
  EX.stepup = { name: '登階', en: 'Step-ups', view: 'side', int: 3, met: 5.0, cycle: [3.6, 3.2, 2.8], per: 2, prop: { box: BOX },
    tips: ['找穩固的椅子或樓梯，一腳整個腳掌踩上去', '用上面那隻腳的腳跟發力站上去，身體站直', '一腳一腳慢慢下來，左右交替'],
    keys: [[0, suFloor], [.1, suOne('r')], [.22, suLift('r')], [.3, suTop('r')], [.38, suLift('r')], [.46, suOne('r')],
           [.5, suFloor], [.6, suOne('l')], [.72, suLift('l')], [.8, suTop('l')], [.88, suLift('l')], [.96, suOne('l')]] };

  // --- 深蹲停留：蹲到大腿接近平行、雙手往前，撐住不動
  const sqh = (k) => { const p = squatAt(30, 6 + 2 * k); p.arms = both({ a: [92, 92] }); return p; };
  EX.squathold = { name: '深蹲停留', en: 'Squat Hold', view: 'side', int: 3, met: 4.0, hold: true, per: 0,
    tips: ['雙腳與肩同寬，蹲到大腿接近與地面平行', '雙手往前伸，胸口挺起、背打直', '膝蓋對準腳尖，正常呼吸撐住'],
    keys: [[0, sqh(0)], [.5, sqh(1)]], breathe: 4 };

  // --- 站姿側抬腿（正面看）：雙手扠腰，一腳伸直往側邊抬，身體不歪
  const slHands = { l: { t: [-26, ST + 8], b: -1, rel: false }, r: { t: [26, ST + 8], b: 1, rel: false } };
  const slr0 = F({ arms: clone(slHands), legs: { l: { a: [180, 180], f: 90 }, r: { a: [180, 180], f: 90 } } });
  const slr = (d) => { const s = d > 0 ? 'r' : 'l', p = clone(slr0); p.hip = [-5 * d, ST]; p.torso = -3 * d; p.legs[s] = { a: [180 - 36 * d, 180 - 36 * d], f: 90 }; return p; };
  EX.sidelegraise = { name: '站姿側抬腿', en: 'Standing Side Leg Raise', view: 'front', int: 2, met: 3.5, cycle: [2.4, 2.1, 1.8], per: 2,
    tips: ['雙手扠腰站直', '一腳伸直往側邊抬起，腳尖朝前', '上身不往旁邊倒，慢慢放下後換腳'],
    keys: [[0, slr0], [.2, slr(1)], [.3, slr(1)], [.5, slr0], [.7, slr(-1)], [.8, slr(-1)]] };

  // --- 站姿後抬腿：雙手扠腰，一腳伸直往後抬，夾緊臀部
  const kb0 = S({ torso: 6, arms: hands, legs: both(STR) });
  const kb = (s) => { const o = s === 'r' ? 'l' : 'r';
    const p = S({ hip: [-4, ST - 4], torso: 28, head: -14, arms: hands, legs: { [s]: { a: [-122, -122], f: 175 }, [o]: { t: [0, 12], b: 1, f: 90 } } });
    return legFK(p, o); };
  EX.kickback = { name: '站姿後抬腿', en: 'Standing Glute Kickback', view: 'side', int: 2, met: 3.5, cycle: [2.4, 2.1, 1.8], per: 2,
    tips: ['雙手扠腰，支撐腳微彎站穩', '一腳伸直往後抬，用臀部的力量夾緊', '腰不要往後拗，慢慢放下後換腳'],
    keys: [[0, kb0], [.2, kb('r')], [.3, kb('r')], [.5, kb0], [.7, kb('l')], [.8, kb('l')]] };

  // --- 游泳式：俯臥，手腳微微離地，對側手腳交替上下擺動
  const sw = (d) => { const p = superman(1); p.arms = { l: { a: [76 + 10 * d, 76 + 10 * d] }, r: { a: [76 - 10 * d, 76 - 10 * d] } };
    p.legs = { l: { a: [-80 + 8 * d, -80 + 8 * d], f: -80 }, r: { a: [-80 - 8 * d, -80 - 8 * d], f: -80 } }; return p; };
  EX.swimmer = { name: '游泳式', en: 'Swimmers', view: 'side', int: 2, met: 3.8, cycle: [1.2, 1.0, 0.9], per: 2,
    tips: ['俯臥，雙手往前伸，手腳和胸口微微離地', '對側手腳小幅度上下交替擺動，像在游泳', '眼睛看地面、脖子放鬆，肚子收緊'],
    keys: [[0, sw(1)], [.5, sw(-1)]] };

  // --- 俯臥 Y-W 舉：俯臥，雙手往前伸成 Y 字抬起，再彎手肘往後拉成 W 字，夾緊肩胛骨
  // Y：手往前斜上伸直；W：手肘往後拉到身體兩側、前臂朝前；中間手臂往兩側打開（側面看會變短）
  const YW_ARM = { Y: { a: [64, 64], sc: [1, 1] }, M: { a: [150, 70], sc: [.22, 1] }, W: { a: [-112, 72], sc: [.7, 1] } };
  const yw = (w) => ({ view: 'side', hip: [0, LY], torso: 88, curl: -20, head: 8, lift: 0,
    arms: both(YW_ARM[w]), legs: both({ a: [-90, -90], f: -90 }) });
  EX.ywraise = { name: '俯臥展臂夾背', en: 'Prone Y-W Raise', view: 'side', int: 2, met: 3.0, cycle: [3.0, 2.6, 2.4], per: 1,
    tips: ['俯臥，雙手往前斜上方伸直，胸口和手微微抬起', '彎手肘往後拉到身體兩側，夾緊肩胛骨', '再把手往前伸直，腿留在地面、脖子放鬆'],
    keys: [[0, yw('Y')], [.14, yw('Y')], [.3, yw('M')], [.46, yw('W')], [.62, yw('W')], [.8, yw('M')]] };

  /* --- 收操伸展 --- */
  // 三頭肌伸展：一手往上彎到頭後，另一手輕壓手肘
  const tri = (s, k) => { const o = s === 'r' ? 'l' : 'r', p = S({ head: -4, arms: { [s]: { a: [-8 - 6 * k, 190] }, [o]: { a: [180, 176] } } });
    const J = solve(p)[s]; p.arms[o] = { t: [J.elb[0] + 4, J.elb[1] + 2], b: -1 }; return p; };
  EX.tricep = { name: '三頭肌伸展', en: 'Overhead Triceps Stretch', view: 'side', int: 0, met: 2.3, hold: true, sides: true, per: 0,
    tips: ['一手往上舉，彎手肘讓手掌落到背後', '另一手輕輕壓住手肘往頭後方', '伸展手臂後側，一半時間後換邊'],
    keys: [[0, tri('r', 0)], [.45, tri('r', 1)], [.5, tri('l', 0)], [.95, tri('l', 1)]] };
  // 手臂交叉伸展（正面看）：一手伸直橫過胸前，另一手勾住手肘往身體拉
  const xa = (d, k) => { const s = d > 0 ? 'l' : 'r', o = d > 0 ? 'r' : 'l', p = F({ head: 4 * d });
    p.arms[s] = { a: [92 * d + 4 * k * d, 92 * d + 4 * k * d] }; const J = solve(p)[s]; p.arms[o] = { t: [J.elb[0], J.elb[1] - 4], b: d > 0 ? 1 : -1 }; return p; };
  EX.crossarm = { name: '手臂交叉伸展', en: 'Cross-Body Shoulder Stretch', view: 'front', int: 0, met: 2.3, hold: true, sides: true, per: 0,
    tips: ['一手伸直橫過胸前', '另一手勾住手肘，把手臂往身體拉', '肩膀放鬆不聳肩，一半時間後換邊'],
    keys: [[0, xa(1, 0)], [.45, xa(1, 1)], [.5, xa(-1, 0)], [.95, xa(-1, 1)]] };
  // 小腿伸展：面對牆，雙手撐牆，前腳彎、後腳伸直腳跟踩地
  const csW = 196, cs = (fr, k) => { const bk4 = fr === 'r' ? 'l' : 'r', hip = [40 + 6 * k, ST - 14 - 2 * k];
    return { view: 'side', hip, torso: 22, head: -6, lift: 0, arms: both({ t: [csW - 3, 236], b: -1 }),
      legs: { [fr]: { t: [118, 12], b: 1, f: 90 }, [bk4]: { t: [-72 - 4 * k, 12], b: 1, f: 90 } } }; };
  EX.calfstretch = { name: '小腿伸展', en: 'Wall Calf Stretch', view: 'side', int: 0, met: 2.3, hold: true, sides: true, per: 0, prop: { wall: csW, side: 'r' },
    tips: ['面對牆，雙手撐牆，一腳往後退一大步', '後腳伸直、腳跟踩地，前腳彎曲', '身體往牆靠，伸展後腳小腿，一半時間後換邊'],
    keys: [[0, cs('r', 0)], [.45, cs('r', 1)], [.5, cs('l', 0)], [.95, cs('l', 1)]] };
  // 坐姿體前彎：坐著雙腳伸直併攏，上身往前彎，雙手往腳尖伸
  const sf = (k) => ({ view: 'side', hip: [0, LY], torso: 36 + 10 * k, curl: 22 + 6 * k, head: 18, lift: 0,
    arms: both({ a: [118 + 4 * k, 112 + 4 * k] }), legs: both({ a: [90, 90], f: 0 }) });
  EX.seatedfold = { name: '坐姿體前彎', en: 'Seated Forward Fold', view: 'side', int: 0, met: 2.3, hold: true, per: 0,
    tips: ['坐著，雙腳伸直併攏，腳尖朝上', '從髖部往前彎，雙手往腳尖方向伸', '背不要硬拱，伸展大腿後側與下背，深呼吸'],
    keys: [[0, sf(0)], [.5, sf(1)]], breathe: 5 };
  // 仰臥抱膝：仰躺，雙膝往胸口收，雙手抱住小腿
  const k2c = (k) => { const th = 34 + 6 * k, p = { view: 'side', supine: 1, hip: [0, LY], torso: 90, head: -4, lift: 0, arms: both({ a: [0, 0] }),
      legs: both({ a: [th, -104], f: -20 }) };
    const J = solve(p).r, tgt = mix(J.kne, J.ank, .45); p.arms = both({ t: tgt, b: 1 }); return p; };
  EX.kneestochest = { name: '仰臥抱膝', en: 'Knees to Chest', view: 'side', int: 0, met: 2.0, hold: true, per: 0,
    tips: ['仰躺，雙膝彎曲往胸口收', '雙手抱住小腿，輕輕往身體拉', '下背和臀部放鬆，深呼吸'],
    keys: [[0, k2c(0)], [.5, k2c(1)]], breathe: 5 };
  // 仰臥 4 字伸展：仰躺，一腳屈膝，另一腳腳踝放在膝蓋上，雙手抱住下方大腿往身體拉
  const f4 = (s, k) => { const o = s === 'r' ? 'l' : 'r', th = 6 + 10 * k, hip = [0, LY];
    const kn = add(hip, mul(dir(th), LEN.th)), ank = add(hip, mul(dir(th), LEN.th * .72)), tk = add(hip, mul(dir(th - 34), LEN.th * .55));
    const shin = sub(ank, tk), sL = Math.hypot(shin[0], shin[1]);
    const p = { view: 'side', supine: 1, hip, torso: 90, curl: -14, head: -4, lift: 0, arms: both({ a: [0, 0] }),
      legs: { [o]: { a: [th, -84], f: 6 }, [s]: { a: [th - 34, angOf(shin)], sc: [.55, sL / LEN.sh], f: angOf(shin) + 70 } } };
    p.arms = both({ t: add(hip, mul(dir(th), LEN.th * .86)), b: 1 }); return p; };
  EX.figure4 = { name: '仰臥 4 字伸展', en: 'Supine Figure-4 Stretch', view: 'side', int: 0, met: 2.0, hold: true, sides: true, per: 0,
    tips: ['仰躺屈膝，一腳腳踝放在另一腳膝蓋上，形成 4 字', '雙手抱住下方那隻腳的大腿，往胸口拉', '感覺臀部外側被拉開，一半時間後換邊'],
    keys: [[0, f4('r', 0)], [.45, f4('r', 1)], [.5, f4('l', 0)], [.95, f4('l', 1)]] };
  // 小狗式：跪姿，臀部在膝蓋正上方，雙手往前走，胸口往地面沉
  const pp = (k) => { const kn = [-60, 14], hip = [kn[0], kn[1] + LEN.th];
    return { view: 'side', hip, torso: 112 + 2 * k, curl: 6, head: 0, lift: 0, arms: both({ t: [160 + 3 * k, 14], b: -1 }),
      legs: both({ a: [180, -90], f: -90 }) }; };
  EX.puppy = { name: '小狗式', en: 'Puppy Pose', view: 'side', int: 0, met: 2.0, hold: true, per: 0,
    tips: ['跪姿，臀部在膝蓋正上方', '雙手往前走、手臂伸直，胸口往地面慢慢沉', '伸展肩膀和上背，深呼吸'],
    keys: [[0, pp(0)], [.5, pp(1)]], breathe: 5 };
  // 蝴蝶式（正面看）：坐姿，腳掌相對，雙手抓住腳，膝蓋往兩側放低
  const bf = (k) => ({ view: 'front', legsFront: 1, hip: [0, 30], torso: 0, tls: .95, head: 0, lift: 0,
    arms: { l: { t: [-8, 34], b: -1 }, r: { t: [8, 34], b: 1 } },
    legs: { l: { t: [-6, 18], b: 1 - .0 * k, sc: [1, 1] }, r: { t: [6, 18], b: -1 } }, knee: k });
  EX.butterfly = { name: '蝴蝶式', en: 'Butterfly Stretch', view: 'front', int: 0, met: 2.0, hold: true, per: 0,
    tips: ['坐姿，兩腳腳掌相對，雙手抓住腳', '背打直，膝蓋慢慢往兩側放低', '伸展大腿內側，深呼吸'],
    keys: [[0, bf(0)], [.5, bf(1)]], breathe: 5 };
  // 頸部伸展（正面看）：頭往一側傾，同側手輕放頭上
  const nk = (d, k) => { const s = d > 0 ? 'r' : 'l', p = F({ head: (24 + 6 * k) * d }); const J = solve(p);
    p.arms[s] = { t: add(J.head, [-6 * d, 18]), b: d > 0 ? -1 : 1 }; return p; };
  EX.neck = { name: '頸部伸展', en: 'Neck Side Stretch', view: 'front', int: 0, met: 2.0, hold: true, sides: true, per: 0,
    tips: ['站直，頭慢慢往一側肩膀傾斜', '同側手輕放頭上，不要用力拉', '另一側肩膀往下放，一半時間後換邊'],
    keys: [[0, nk(1, 0)], [.45, nk(1, 1)], [.5, nk(-1, 0)], [.95, nk(-1, 1)]] };

  /* ---------- 繪製 ---------- */
  const COL = { skin: '#f2c6a0', skinD: '#d4a07a', shirt: '#ff6a3d', shirtD: '#d9502b', shirtF: '#c94a27',
    shorts: '#2d3d6b', shortsD: '#1f2b4f', hair: '#2a1c16', shoe: '#f4f6fb', shoeD: '#c9d1e2', sole: '#8a96b0', eye: '#2a1c16' };
  const cv = p => [p[0], -p[1]];
  function capsule(c, a, b, r1, r2, fill) {
    a = cv(a); b = cv(b);
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 0.001, nx = -dy / L, ny = dx / L;
    const an = Math.atan2(ny, nx);
    c.fillStyle = fill; c.beginPath();
    c.moveTo(a[0] + nx * r1, a[1] + ny * r1); c.lineTo(b[0] + nx * r2, b[1] + ny * r2);
    c.arc(b[0], b[1], r2, an, an + Math.PI, true);
    c.lineTo(a[0] - nx * r1, a[1] - ny * r1);
    c.arc(a[0], a[1], r1, an + Math.PI, an + 2 * Math.PI, true);
    c.closePath(); c.fill();
  }
  function circle(c, p, r, fill) { p = cv(p); c.fillStyle = fill; c.beginPath(); c.arc(p[0], p[1], r, 0, Math.PI * 2); c.fill(); }
  function poly(c, pts, fill) { c.fillStyle = fill; c.beginPath(); pts.forEach((p, i) => { const q = cv(p); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); }); c.closePath(); c.fill(); }

  function drawLeg(c, J, s, far) {
    const L = J[s], skin = far ? COL.skinD : COL.skin;
    capsule(c, L.hip, L.kne, 15, 11.5, skin);
    capsule(c, L.kne, L.ank, 11.5, 8, skin);
    capsule(c, mix(L.kne, L.ank, .8), L.ank, 8.8, 8.6, far ? '#dfe4ee' : '#ffffff');
    if (J.view === 'front') {
      const d = s === 'l' ? -1 : 1, a = cv(L.ank);
      c.fillStyle = COL.sole; c.beginPath(); c.ellipse(a[0] + d * 5, a[1] + 8, 17, 6, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = COL.shoe; c.beginPath(); c.ellipse(a[0] + d * 5, a[1] + 4, 16, 9, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = COL.shirt; c.fillRect(a[0] + d * 5 - 6, a[1] + 1, 12, 2.5);
    } else {
      const fd = dir(L.f), n = [fd[1], -fd[0]]; // n：腳底方向（順時針 90 度）
      const heel = add(L.ank, mul(fd, -7)), toe = add(L.ank, mul(fd, 24));
      capsule(c, add(heel, mul(n, 3)), add(toe, mul(n, 3)), 7.5, 6.5, far ? COL.shoeD : COL.shoe);
      capsule(c, add(heel, mul(n, 8)), add(toe, mul(n, 7.5)), 3.2, 3, COL.sole);
      capsule(c, add(L.ank, mul(fd, 4)), add(L.ank, mul(fd, 12)), 2, 2, COL.shirt);
    }
    capsule(c, L.hip, mix(L.hip, L.kne, .46), 18.5, 16.5, far ? COL.shortsD : COL.shorts);
  }
  function drawArm(c, J, s, far) {
    const A = J[s], skin = far ? COL.skinD : COL.skin;
    capsule(c, A.sho, A.elb, 11, 9, skin);
    capsule(c, A.elb, A.hnd, 9, 7, skin);
    circle(c, A.hnd, 9.5, skin);
    capsule(c, A.sho, mix(A.sho, A.elb, .42), 14, 12.5, far ? COL.shirtF : COL.shirt);
  }
  function drawTorso(c, J) {
    const ar = J.arch || 0, T = (t, w) => {
      if (J.curl && t > J.CUT) return add(J.mid, add(mul(J.td2, J.tlen * (t - J.CUT)), mul(J.u2, w + ar * 4 * t * (1 - t))));
      return add(J.hip, add(mul(J.td, J.tlen * t), mul(J.u, w + ar * 4 * t * (1 - t)))); };
    const hw = LEN.hipw;
    if (J.view === 'front') {
      poly(c, [T(.13, -(hw + 18)), T(.13, hw + 18), T(-.07, hw + 19), T(-.07, -(hw + 19))], COL.shorts);
      const sw = J.shw;
      c.fillStyle = COL.shirt; c.beginPath();
      const P = p => cv(p);
      const sL = P(T(.97, -(sw + 9))), sR = P(T(.97, sw + 9)), cL = P(T(.7, -(sw + 6))), cR = P(T(.7, sw + 6)), wL = P(T(.33, -(sw - 5))), wR = P(T(.33, sw - 5)), hL = P(T(.06, -(hw + 18))), hR = P(T(.06, hw + 18)), top = P(T(1.08, 0));
      c.moveTo(...sL); c.quadraticCurveTo(...cL, ...wL); c.lineTo(...hL); c.lineTo(...hR); c.lineTo(...wR); c.quadraticCurveTo(...cR, ...sR); c.quadraticCurveTo(...top, ...sL); c.closePath(); c.fill();
      c.fillStyle = COL.shirtD; c.beginPath();
      c.moveTo(...P(T(.9, sw - 2))); c.quadraticCurveTo(...P(T(.6, sw + 2)), ...P(T(.33, sw - 7))); c.lineTo(...P(T(.06, hw + 16))); c.lineTo(...hR); c.lineTo(...wR); c.quadraticCurveTo(...cR, ...sR); c.closePath(); c.fill();
      c.fillStyle = COL.skinD; c.beginPath(); c.moveTo(...P(T(1.01, -12))); c.quadraticCurveTo(...P(T(.9, 0)), ...P(T(1.01, 12))); c.closePath(); c.fill();
    } else {
      // 側面：u 指向身體前方
      poly(c, [T(.14, -22), T(.14, 17), T(-.02, 19), T(-.1, 6), T(-.08, -24)], COL.shorts);
      c.fillStyle = COL.shirt; c.beginPath();
      const P = p => cv(p);
      c.moveTo(...P(T(.98, -14)));
      c.quadraticCurveTo(...P(T(1.05, 4)), ...P(T(.96, 15)));
      c.quadraticCurveTo(...P(T(.74, 26)), ...P(T(.52, 17)));
      c.quadraticCurveTo(...P(T(.3, 12)), ...P(T(.08, 17)));
      c.lineTo(...P(T(.05, -22)));
      c.quadraticCurveTo(...P(T(.4, -16)), ...P(T(.7, -19)));
      c.closePath(); c.fill();
      c.fillStyle = COL.shirtD; c.beginPath();
      c.moveTo(...P(T(.95, -12))); c.quadraticCurveTo(...P(T(.7, -20)), ...P(T(.4, -15))); c.lineTo(...P(T(.06, -21))); c.lineTo(...P(T(.06, -12))); c.quadraticCurveTo(...P(T(.5, -6)), ...P(T(.92, -4))); c.closePath(); c.fill();
    }
  }
  function drawHead(c, J, time) {
    capsule(c, J.neck, J.neckTop, 10, 10, COL.skinD);
    const h = cv(J.head), r = LEN.head, rad = J.ha * D;
    const toW = (x0, y) => { const x = J.supine ? -x0 : x0; return [h[0] + x * Math.cos(rad) - y * Math.sin(rad), h[1] + x * Math.sin(rad) + y * Math.cos(rad)]; };
    // 馬尾：綁在後腦上方，受重力往下垂、輕微擺動
    const side = J.view === 'front';
    const root = side ? toW(r * .55, -r * .7) : toW(-r * .82, -r * .62);
    const sway = Math.sin((time || 0) * 5.5) * 0.18;
    const gx = Math.sin(sway) * (side ? 1 : -1) - (side ? -.25 : .35), gy = 1;
    const gl = Math.hypot(gx, gy), L = side ? 40 : 48;
    const tip = [root[0] + gx / gl * L, root[1] + gy / gl * L], mid = [root[0] + gx / gl * L * .45 - (side ? -4 : 6), root[1] + gy / gl * L * .45];
    // 躺著時馬尾不能穿過地板：碰到地面就順著地板往頭頂方向攤開
    const away = Math.sign(h[0] - cv(J.neck)[0]) || 1;
    const flo = (q) => q[1] > -3 ? [q[0] + (q[1] + 3) * away, -3] : q;
    const tip2 = flo(tip), mid2 = flo(mid); tip[0] = tip2[0]; tip[1] = tip2[1]; mid[0] = mid2[0]; mid[1] = mid2[1];
    c.fillStyle = COL.hair; c.beginPath();
    c.moveTo(root[0] - 9, root[1]); c.quadraticCurveTo(mid[0] - 11, mid[1], tip[0], tip[1]);
    c.quadraticCurveTo(mid[0] + 11, mid[1], root[0] + 9, root[1]); c.closePath(); c.fill();
    c.beginPath(); c.arc(root[0], root[1], 7, 0, Math.PI * 2); c.fill();
    c.save(); c.translate(h[0], h[1]); c.rotate(rad); if (J.supine) c.scale(-1, 1);
    if (side) {
      c.fillStyle = COL.hair; c.beginPath(); c.arc(0, -1, r + 2.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = COL.skin; c.beginPath(); c.ellipse(0, 5, r - 2, r - 2, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = COL.hair; c.beginPath(); c.moveTo(-r - 2, 2); c.quadraticCurveTo(-r * .4, -r * .15, r * .15, -r * .62); c.quadraticCurveTo(r * .55, -r * .2, r + 2, 2); c.arc(0, -1, r + 2.5, 0, Math.PI, true); c.fill();
      c.fillStyle = COL.eye; for (const x of [-9, 9]) { c.beginPath(); c.ellipse(x, 6, 2.6, 3.3, 0, 0, Math.PI * 2); c.fill(); }
      c.strokeStyle = '#b5654a'; c.lineWidth = 2.4; c.lineCap = 'round'; c.beginPath(); c.arc(0, 12, 6, .2 * Math.PI, .8 * Math.PI); c.stroke();
      c.fillStyle = 'rgba(255,120,110,.28)'; for (const x of [-15, 15]) { c.beginPath(); c.ellipse(x, 13, 5, 3, 0, 0, Math.PI * 2); c.fill(); }
    } else {
      // 側面：先畫整顆頭（皮膚），再畫蓋住頭頂與後腦的頭髮，前額留瀏海
      c.fillStyle = COL.skin; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(r - 1, 5, 5.5, 4.5, 0, 0, Math.PI * 2); c.fill(); // 鼻
      const A1 = -52 * D, A2 = 148 * D, R2 = r + 3;
      c.fillStyle = COL.hair; c.beginPath();
      c.moveTo(R2 * Math.cos(A1), R2 * Math.sin(A1));
      c.arc(0, 0, R2, A1, A2, true);
      c.quadraticCurveTo(-r * .55, r * .25, -r * .3, -r * .05);
      c.quadraticCurveTo(-r * .05, -r * .5, r * .45, -r * .42);
      c.quadraticCurveTo(r * .7, -r * .38, R2 * Math.cos(A1), R2 * Math.sin(A1));
      c.closePath(); c.fill();
      c.fillStyle = COL.skinD; c.beginPath(); c.ellipse(-r * .12, r * .12, 4.5, 6, 0, 0, Math.PI * 2); c.fill(); // 耳
      c.fillStyle = COL.eye; c.beginPath(); c.ellipse(r * .52, -r * .02, 2.6, 3.3, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#b5654a'; c.lineWidth = 2.4; c.lineCap = 'round'; c.beginPath(); c.moveTo(r * .5, r * .48); c.quadraticCurveTo(r * .68, r * .56, r * .82, r * .44); c.stroke();
      c.fillStyle = 'rgba(255,120,110,.28)'; c.beginPath(); c.ellipse(r * .3, r * .32, 5, 3, 0, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }
  function drawPerson(c, p, time) {
    if (p.mirror >= .5) { c.save(); c.scale(-1, 1); const q = Object.assign({}, p, { mirror: 0 }); const r = drawPerson(c, q, time); c.restore(); return r; }
    const J = solve(p);
    // 影子
    const xs = [J.l.ank[0], J.r.ank[0], J.l.hnd[0], J.r.hnd[0], J.hip[0]];
    const lo = Math.min(...xs), hi = Math.max(...xs), lift = p.lift || 0, k = 1 - Math.min(lift, 60) / 120;
    c.fillStyle = 'rgba(0,0,0,.32)'; c.beginPath(); c.ellipse((lo + hi) / 2, 2, ((hi - lo) / 2 + 40) * k, 9 * k, 0, 0, Math.PI * 2); c.fill();
    if (J.view === 'front') {
      if (p.legsFront) { drawTorso(c, J); drawHead(c, J, time); drawLeg(c, J, 'r', false); drawLeg(c, J, 'l', false); } // 坐姿：膝蓋在身體前面
      else { if (p.backL >= .5) { drawLeg(c, J, 'l', false); drawLeg(c, J, 'r', false); } else { drawLeg(c, J, 'r', false); drawLeg(c, J, 'l', false); } drawTorso(c, J); drawHead(c, J, time); }
      drawArm(c, J, 'r', false); drawArm(c, J, 'l', false);
    } else {
      drawArm(c, J, 'l', true); drawLeg(c, J, 'l', true);
      drawTorso(c, J); drawLeg(c, J, 'r', false);
      drawHead(c, J, time); drawArm(c, J, 'r', false);
    }
    return J;
  }
  function drawProp(c, ex) {
    if (ex.prop && ex.prop.box) { const B = ex.prop.box; c.fillStyle = '#2b3754'; c.fillRect(B.x0, -B.h, B.x1 - B.x0, B.h); c.fillStyle = '#3a4868'; c.fillRect(B.x0, -B.h, B.x1 - B.x0, 4); return; }
    if (!ex.prop || ex.prop.wall == null) return;
    const x = ex.prop.wall;
    if (ex.prop.side === 'r') { c.fillStyle = '#2b3754'; c.fillRect(x, -470, 40, 470); c.fillStyle = '#3a4868'; c.fillRect(x, -470, 4, 470); return; }
    c.fillStyle = '#2b3754'; c.fillRect(x - 40, -470, 40, 470);
    c.fillStyle = '#3a4868'; c.fillRect(x - 4, -470, 4, 470);
  }
  function bbox(ex) {
    let x0 = 1e9, x1 = -1e9, y1 = 0;
    for (let i = 0; i < 24; i++) {
      const J = solve(poseAt(ex.keys, i / 24));
      const pts = [J.head, J.neck, J.hip];
      for (const s of ['l', 'r']) pts.push(J[s].hnd, J[s].elb, J[s].kne, J[s].ank);
      for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    }
    if (ex.prop && ex.prop.wall != null) x0 = Math.min(x0, ex.prop.wall - 20);
    for (let i = 0; i < 24; i++) { const p = poseAt(ex.keys, i / 24); if (p.mirror >= .5) { const t = x0; x0 = Math.min(x0, -x1); x1 = Math.max(x1, -t); } }
    return { x0: x0 - 45, x1: x1 + 45, y0: -10, y1: y1 + 40 };
  }
  // 有真人動作捕捉資料（mocap.js）的動作，改用真人動作
  if (G.MOCAP) for (const id of ['pushup']) if (G.MOCAP[id] && EX[id]) { const k = G.MOCAP[id].slice(); k.linear = true; EX[id].keysHand = EX[id].keys; EX[id].keys = k; EX[id].mocap = true; }
  for (const id in EX) if (!EX[id].keys.linear) EX[id].keys.spline = true; // 用曲線插值讓動作連續不停頓
  for (const k in EX) { EX[k].id = k; EX[k].box = bbox(EX[k]); }

  G.RIG = { EX, poseAt, drawPerson, drawProp, solve, LEN };
})(window);
