/* TerraMind Studio — blast safety engine: vibration, airblast and flyrock at every protected point, clearance zones over the terrain, decision card.
   Input: a blast record (TM.Blast contract v1) + the project's blast site settings (TM.P.blastSite). Output: plain data; the interface and the video only read it. */
(function (TM) {
  'use strict';
  const S = TM.BlastSafety = {}, M = TM.BlastModels, B = TM.Blast, L = (e, a) => TM.L ? TM.L(e, a) : e, f0 = (v, d = 0) => TM.fmt(v, d);

  S.defaults = () => ({ v: 1, points: [], ppv: { K: M.PPV_DEFAULT.K, B: M.PPV_DEFAULT.B, sigma: M.PPV_DEFAULT.sigma, n: 0 }, fly: { K: M.FLY_K.hard, faceBurden: null, fp: 4, fe: 2 }, air: { inversion: false }, wave: { vp: 4500 }, cost: {}, frag: { mode: 'rating', rmd: 'jointed', jps: 20, jpo: 20, ucs: 80, E: 30, density: null, A: null, n: 0, dev: 0, rws: null, oversize: 1, block: null }, move: { eta: M.MOVE.eta[1], swell: M.MOVE.swell, repose: M.MOVE.repose } });
  S.site = function (P = TM.P) { const d = S.defaults(), s = P.blastSite || {}; const o = Object.assign({}, d, s); for (const k of ['ppv', 'fly', 'air', 'wave', 'cost', 'frag', 'move']) o[k] = Object.assign({}, d[k], s[k]); o.points = s.points || []; P.blastSite = o; return o; };

  // geometry shared by every module: face normal, floor, terrain
  // Front-row burden of the design, and how far the rock broken by each hole lies in front of it (its prism is centred there)
  S.frontOffset = rec => { const v = +(rec.params || {}).frontOffset; return v > 0 ? v : null; };
  S.prismShift = rec => { const v = S.frontOffset(rec); return v == null ? 0 : v - rec.params.burden / 2; };
  S.frame = function (rec) {
    const p = rec.params || {}, a = (+p.azimuth || 0) * Math.PI / 180, side = p.faceSide === 'left' ? -1 : 1, hs = B.production(rec).holes; let x = 0, y = 0, z = 0; hs.forEach(h => { x += h.x; y += h.y; z += h.z; }); const n = hs.length || 1;
    return { c: [x / n, y / n, z / n], u: [Math.sin(a), Math.cos(a)], n: [Math.cos(a) * side, -Math.sin(a) * side], H: +p.benchH || 0 };
  };
  // The survey is used only when it shows this bench: collars on the surface (within 2 m) and lower ground in front of the first row.
  S.terrain = function (rec) {
    const F = S.frame(rec), hs = B.production(rec).holes, floor = hs.reduce((a, h) => Math.min(a, h.z), Infinity) - F.H; const d = hs.map(h => TM.topoZ(h.x, h.y) - h.z).filter(isFinite).map(Math.abs).sort((a, b) => a - b);
    const flat = (why, ar) => ({ used: false, floor, z: () => floor, why: L(why, ar) });
    if (d.length < hs.length * 0.8) return flat('no surveyed surface over the blast', 'لا يوجد سطح مساحي فوق التفجير'); if (d[d.length >> 1] > 2) return flat('the surveyed surface does not pass through the hole collars', 'السطح المساحي لا يمر بأطواق الثقوب');
    const front = hs.filter(h => h.row === 1).map(h => TM.topoZ(h.x + F.n[0] * (+rec.params.burden + F.H), h.y + F.n[1] * (+rec.params.burden + F.H))).filter(isFinite).sort((a, b) => a - b); const zf = front[front.length >> 1];
    if (!(zf < F.c[2] - F.H * 0.5)) return flat('the surveyed surface shows no free face in front of the first row', 'السطح المساحي لا يُظهر وجهاً حراً أمام الصف الأول');
    return { used: true, floor, z: (X, Y) => { const z = TM.topoZ(X, Y); return isFinite(z) ? z : floor; }, why: L('surveyed surface', 'السطح المساحي') };
  };

  // Front-row burden read from the survey: distance from each first-row hole to the crest (ground 1 m below the collar) along the face normal
  S.frontBurden = function (rec, T) {
    if (!T.used) return null; const F = S.frame(rec), lim = F.H * 2 + rec.params.burden * 4, d = []; for (const h of rec.holes) { if (h.row !== 1 || B.isWall(h)) continue; let q = 0; while (q < lim && T.z(h.x + F.n[0] * q, h.y + F.n[1] * q) > h.z - 1) q += 0.25; if (q < lim) d.push(q); }
    if (!d.length) return null; d.sort((a, b) => a - b); return { min: d[0], median: d[d.length >> 1], max: d[d.length - 1] };
  };

  // Ratio of the 95 % bound to the best estimate. A law fitted from site records also carries the uncertainty of the fit (few readings → wider bound)
  S.lawFactor = (law, sd) => Math.pow(10, law.sxx > 0 && law.n > 2 ? TM.BlastCal.width({ n: law.n, s: law.sigma, xm: law.xm, sxx: law.sxx }, Math.log10(sd)) : M.Z95 * law.sigma);
  S.lawOutside = (law, sd) => !!law.sd && (sd < law.sd[0] * 0.99 || sd > law.sd[1] * 1.01);
  // 0 published constants · 1 from at least 3 blasts · 2 from at least 20 readings
  S.lawLevel = law => { const n = +law.n || 0, b = law.blasts == null ? (n >= 20 ? 3 : n >= 6 ? 3 : 0) : law.blasts; return b < 3 || n < 6 ? 0 : n >= 20 ? 2 : 1; };

  // ---------------------------------------------------------------- vibration: worst 8 ms window for this point (its own charge and its own nearest hole)
  // vp (m/s): the window is taken both by firing time and by arrival time at the point (firing time + distance / wave speed); the higher result counts
  S.ppvAt = function (rec, pt, law, vp) {
    const ev = B.events(rec.holes); if (!ev.length) return null; let best = null, near = Infinity, col = 0; for (const e of ev) { e.D = Math.hypot(e.h.x - pt.x, e.h.y - pt.y, e.h.z - pt.z); near = Math.min(near, e.D); } for (const h of rec.holes) if (h.charge > 0) col = Math.max(col, h.decks ? h.decks.reduce((a, d) => Math.max(a, d.bot - d.top), 0) : h.length - (h.stemming || 0));
    for (const wave of vp > 0 ? [0, 1000 / vp] : [0]) { const s = ev.map(e => ({ t: e.delay + e.D * wave, kg: e.charge, D: e.D })).sort((a, b) => a.t - b.t); let i = 0, kg = 0; for (let j = 0; j < s.length; j++) { kg += s[j].kg; while (s[j].t - s[i].t >= B.WINDOW_MS - 1e-6) kg -= s[i++].kg; let d = Infinity; for (let k = i; k <= j; k++) if (s[k].D < d) d = s[k].D; const v = M.ppv(d, kg, law.K, law.B); if (!best || v > best.p50 * (1 + 1e-9)) best = { p50: v, D: d, W: kg, t0: s[i].t, arrival: wave > 0 }; } }
    if (near <= col) return { refused: true, near, D: best.D, W: best.W }; // the law treats the charge as a point: meaningless closer than the charge is long
    best.p95 = best.p50 * S.lawFactor(law, best.D / Math.sqrt(best.W)); best.out = S.lawOutside(law, best.D / Math.sqrt(best.W)); best.near = near; return best;
  };
  // Chance that one blast passes the limit, from the same scatter as the 95 % bound
  S.exceed = function (v, lim) { const z = Math.log10(lim / v.p50) / (Math.log10(v.p95 / v.p50) / M.Z95), t = 1 / (1 + 0.2316419 * Math.abs(z)), q = 0.3989423 * Math.exp(-z * z / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z >= 0 ? q : 1 - q; };
  // Largest charge per 8 ms that keeps the 95 % value inside the limit
  S.allowCharge = function (D, limit, law) { if (!(law.sxx > 0)) return M.chargeFor(D, limit / Math.pow(10, M.Z95 * law.sigma), law.K, law.B); let lo = -4, hi = 7; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2, W = Math.pow(10, m); if (M.ppv(D, W, law.K, law.B) * S.lawFactor(law, D / Math.sqrt(W)) > limit) hi = m; else lo = m; } return Math.pow(10, lo); };

  // ---------------------------------------------------------------- airblast
  S.airAt = function (rec, pt, F, v, site) {
    const W = rec.summary.mic.kg, D = v.near, front = (pt.x - F.c[0]) * F.n[0] + (pt.y - F.c[1]) * F.n[1] > 0; if (!(W > 0)) return null;
    const al = site && site.air.law; if (al) { const sd = M.airSD(D, W), db = al.a + al.b * Math.log10(sd); return { eq: 'site', db, p95: db + TM.BlastCal.width(al, Math.log10(sd)), sd, inRange: !S.lawOutside(al, sd) }; }
    const c = ['all', front ? 'front' : 'behind'].map(k => Object.assign({ eq: k }, M.airblast(D, W, k))).map(r => Object.assign(r, { p95: r.db + M.Z95 * r.se })); return c.sort((a, b) => b.p95 - a.p95)[0];
  };

  // ---------------------------------------------------------------- flyrock launch speeds
  // Confinement: stemming for cratering (all directions), burden for face burst (front half only, first row and holes with no hole ahead).
  S.launch = function (rec, fly) {
    const p = rec.params, out = []; let open = 0;
    for (const h of rec.holes) {
      if (!(h.charge > 0) || B.isWall(h)) continue; const col = h.decks ? h.decks[0].bot - h.decks[0].top : h.length - (h.stemming || 0), kg = h.decks ? h.decks[0].kg : h.charge, m = col >= 1 ? kg / col : kg; // columns under 1 m: the mass itself (Richards & Moore)
      if (!(h.stemming > 0.1)) { open++; continue; }
      const face = h.row === 1 || h.relief == null, fb = +fly.faceBurden > 0 && h.row === 1 ? +fly.faceBurden : h.row === 1 && S.frontOffset(rec) ? Math.min(+p.burden, S.frontOffset(rec)) : +p.burden;
      out.push({ h, m, col, vc: M.flyV(fly.K, m, h.stemming), vf: face ? M.flyV(fly.K, m, fb) : 0 });
    }
    return { list: out, open };
  };
  // Safety factor at a point: how many times the predicted range would have to grow to reach it (over the real height difference)
  S.flyAt = function (la, pt, F) {
    let sf = Infinity, by = null; for (const q of la.list) { const dx = pt.x - q.h.x, dy = pt.y - q.h.y, d = Math.hypot(dx, dy), need = M.v2ToReach(d, pt.z - q.h.z), front = dx * F.n[0] + dy * F.n[1] > 0, v = front ? Math.max(q.vc, q.vf) : q.vc, s = need / (v * v); if (s < sf) { sf = s; by = { hole: q.h.id, mode: front && q.vf > q.vc ? 'face' : 'crater', d }; } }
    return by ? Object.assign({ sf }, by) : null;
  };
  // Clearance outline: farthest reachable ground in each direction, with the range multiplied by `factor`
  S.reach = function (la, F, T, factor, nAz = 72) {
    const vm = la.list.reduce((a, q) => Math.max(a, q.vc, q.vf), 0) * Math.sqrt(factor); if (!vm) return null; const R0 = la.list.reduce((a, q) => Math.max(a, Math.hypot(q.h.x - F.c[0], q.h.y - F.c[1])), 0), drop = 60 + F.H;
    // far limit: level range plus the extra gained by falling 60 m below the floor
    const far = R0 + vm * Math.sqrt(vm * vm + 2 * M.G * drop) / M.G, step = Math.max(1, far / 400), pts = []; let max = 0;
    for (let k = 0; k < nAz; k++) {
      const a = k / nAz * 2 * Math.PI, ux = Math.sin(a), uy = Math.cos(a); let d = far;
      for (; d > 0; d -= step) { const x = F.c[0] + ux * d, y = F.c[1] + uy * d, z = T.z(x, y); let hit = false; for (const q of la.list) { const dx = x - q.h.x, dy = y - q.h.y, front = dx * F.n[0] + dy * F.n[1] > 0, v = (front ? Math.max(q.vc, q.vf) : q.vc), v2 = v * v * factor, h = z - q.h.z; if (M.G * (h + Math.sqrt(h * h + dx * dx + dy * dy)) <= v2) { hit = true; break; } } if (hit) break; }
      d = Math.max(0, d); max = Math.max(max, d); const x = F.c[0] + ux * d, y = F.c[1] + uy * d; pts.push([x, y, T.z(x, y)]);
    }
    return { pts, max };
  };

  // ---------------------------------------------------------------- everything together
  S.run = function (rec, site) {
    site = site || S.site(); const F = S.frame(rec), T = S.terrain(rec), law = site.ppv, open = rec.kind === 'bench', items = [], add = (level, id, en, ar, extra) => items.push(Object.assign({ level, id, text: L(en, ar) }, extra));
    const la = open ? S.launch(rec, site.fly) : null, fly = la ? { K: site.fly.K, zones: la.list.length ? { base: S.reach(la, F, T, 1), equipment: S.reach(la, F, T, site.fly.fe), people: S.reach(la, F, T, site.fly.fp) } : null } : null;
    if (fly && la.list.length) {
      const top = la.list.reduce((a, q) => q.vc > a.vc ? q : a), ft = la.list.reduce((a, q) => q.vf > a.vf ? q : a); const lev = v => v * v / M.G, sc = k => Math.pow(k / site.fly.K, 2); const L0 = Math.max(lev(top.vc), lev(ft.vf)), mk = M.mckenzie(top.h.diameter, top.h.stemming, top.col, top.m);
      Object.assign(fly, { crater: lev(top.vc), face: lev(ft.vf), level: L0, low: L0 * sc(M.FLY_K.soft), high: L0 * sc(M.FLY_K.max), lundborg: M.lundborg(top.h.diameter), lundborgBench: M.lundborgBench(top.h.diameter), roth: M.roth(top.m, +rec.params.burden, +rec.params.density || TM.P.settings.density, M.VOD[top.h.explosive]), mckenzie: mk && mk.range, vmax: Math.max(top.vc, ft.vf) });
    }
    if (la && la.open) add('stop', 'stem', `${la.open} charged holes have no stemming: flyrock from them cannot be predicted.`, `${la.open} ثقب مشحون بلا حشو: لا يمكن توقع تطاير الصخور منه.`);
    // a tunnel face round is drawn in its own local axes: it has no position in the mine, so no distance to a point exists
    const local = rec.kind === 'face'; if (local) add('warn', 'local', 'This face round has no position in mine coordinates, so vibration at the protected points was not checked.', 'واجهة النفق هذه بلا موقع في إحداثيات المنجم، لذلك لم يُفحص الاهتزاز عند النقاط المحمية.');
    if (!open) add('info', 'ug', 'Airblast and flyrock are checked for surface bench blasts only.', 'ضغط الهواء والتطاير يُفحصان لتفجيرات المصاطب السطحية فقط.');
    const pts = local ? [] : site.points.map(pt => {
      const r = { pt, D: null }, ty = M.PROTECT[pt.type] || M.PROTECT.house, plaw = pt.K > 0 && pt.B > 0 ? { K: +pt.K, B: +pt.B, sigma: +pt.sigma > 0 ? +pt.sigma : law.sigma, n: 0 } : law, v = S.ppvAt(rec, pt, plaw, site.wave.vp); r.D = v ? v.near : null; const lim = +pt.limit > 0 ? +pt.limit : v ? M.LIMITS[pt.std || ty.std].ppv(v.D) : null; r.limit = lim; r.std = +pt.limit > 0 ? 'custom' : (pt.std || ty.std); r.ppv = v;
      const nm = pt.name;
      if (r.std !== 'none') {
        if (v && v.refused) add('stop', 'ppv', `${nm}: only ${f0(v.near)} m from a charge — too close for the vibration law; it needs a near-field study.`, `${nm}: على بعد ${f0(v.near)} م فقط من شحنة، وهذا أقرب من مجال قانون الاهتزاز ويحتاج دراسة خاصة.`, { pt: nm });
        if (v && !v.refused && lim) { r.allow = S.allowCharge(v.D, lim, plaw); r.poe = S.exceed(v, lim); const pe = r.poe < 0.001 ? '<0.1' : f0(r.poe * 100, r.poe < 0.1 ? 1 : 0); const t = `${f0(v.p50, 1)} – ${f0(v.p95, 1)}`; if (v.p50 > lim) add('stop', 'ppv', `${nm}: vibration ${t} mm/s, limit ${f0(lim, 1)}. Cut the charge in 8 ms to ${f0(r.allow)} kg.`, `${nm}: الاهتزاز ${t} مم/ث والحد ${f0(lim, 1)}. خفّض الشحنة خلال 8 مللي ثانية إلى ${f0(r.allow)} كغ.`, { pt: nm }); else if (v.p95 > lim) add('warn', 'ppv', `${nm}: vibration ${t} mm/s may pass the ${f0(lim, 1)} limit (chance ${pe} %). Up to ${f0(r.allow)} kg in 8 ms keeps it inside with 95 % confidence; otherwise monitor it.`, `${nm}: الاهتزاز ${t} مم/ث وقد يتجاوز الحد ${f0(lim, 1)} (احتمال ${pe}%). حتى ${f0(r.allow)} كغ خلال 8 مللي ثانية يبقيه داخل الحد بثقة 95%، وإلا فراقبه بجهاز.`, { pt: nm }); else add('ok', 'ppv', `${nm}: vibration ${t} mm/s, inside the ${f0(lim, 1)} limit (chance of passing it ${pe} %).`, `${nm}: الاهتزاز ${t} مم/ث، داخل الحد ${f0(lim, 1)} (احتمال تجاوزه ${pe}%).`, { pt: nm }); }
        const sg = v && !v.refused && lim && TM.BlastWave ? TM.BlastWave.forPoint(nm) : null; if (sg) { const w = r.wave = TM.BlastWave.at(rec, TM.BlastWave.unpack(sg), pt, { vp: site.wave.vp, B: plaw.B }), t = `${f0(w.p50, 1)} – ${f0(w.p95, 1)}`; add(w.p50 > lim ? 'stop' : w.p95 > lim ? 'warn' : 'ok', 'wavesum', `${nm}: full wave from the recorded hole ${t} mm/s, limit ${f0(lim, 1)}${w.factor.own ? '' : ' (general margin; compare 3 blasts here to narrow it)'}.`, `${nm}: الموجة الكاملة من الثقب المسجل ${t} مم/ث والحد ${f0(lim, 1)}${w.factor.own ? '' : ' (هامش عام؛ قارن 3 تفجيرات هنا لتضييقه)'}.`, { pt: nm }); }
        if (v && !v.refused && !lim) add('warn', 'ppv', `${nm}: vibration ${f0(v.p50, 1)} – ${f0(v.p95, 1)} mm/s, but no limit was entered for it.`, `${nm}: الاهتزاز ${f0(v.p50, 1)} – ${f0(v.p95, 1)} مم/ث، ولم يُدخل له حد.`, { pt: nm });
      }
      if (open && v && !v.refused && (pt.type === 'house' || pt.type === 'heritage')) {
        const a = S.airAt(rec, pt, F, v, site), al = +pt.airLimit > 0 ? +pt.airLimit : M.AIR_LIMIT, up = site.air.inversion ? 20 : 0; r.air = Object.assign(a, { limit: al, up }); const t = `${f0(a.db + up)} – ${f0(a.p95 + up)}`;
        const note = a.inRange ? ['', ''] : [' The distance is outside the measured range of the equation.', ' المسافة خارج مدى قياسات المعادلة.'];
        if (a.db + up > al) add('stop', 'air', `${nm}: airblast ${t} dB, limit ${f0(al)}.${note[0]}`, `${nm}: ضغط الهواء ${t} ديسيبل والحد ${f0(al)}.${note[1]}`, { pt: nm }); else if (a.p95 + up > al) add('warn', 'air', `${nm}: airblast ${t} dB may pass the ${f0(al)} limit.${note[0]}`, `${nm}: ضغط الهواء ${t} ديسيبل وقد يتجاوز الحد ${f0(al)}.${note[1]}`, { pt: nm }); else add(a.inRange ? 'ok' : 'warn', 'air', `${nm}: airblast ${t} dB, inside the ${f0(al)} limit.${note[0]}`, `${nm}: ضغط الهواء ${t} ديسيبل، داخل الحد ${f0(al)}.${note[1]}`, { pt: nm });
      }
      if (la && la.list.length) {
        const q = S.flyAt(la, pt, F), need = ty.people ? site.fly.fp : site.fly.fe; r.fly = Object.assign(q, { need }); const t = f0(q.sf, 1);
        if (q.sf < 1 && pt.type !== 'people' && pt.type !== 'equipment') add('stop', 'fly', `${nm}: inside the predicted flyrock range (factor ${t}). Change the design.`, `${nm}: داخل مدى التطاير المتوقع (معامل ${t}). عدّل التصميم.`, { pt: nm });
        else if (q.sf < need && !pt.evacuated) add('stop', 'fly', `${nm}: flyrock safety factor ${t}, required ${need}. ${ty.people ? 'Evacuate it before firing or change the design.' : 'Move or protect it, or change the design.'}`, `${nm}: معامل أمان التطاير ${t} والمطلوب ${need}. ${ty.people ? 'أخلِه قبل التفجير أو عدّل التصميم.' : 'انقله أو احمه أو عدّل التصميم.'}`, { pt: nm });
        else if (q.sf < need) add('warn', 'fly', `${nm}: inside the clearance zone (factor ${t}, required ${need}); marked as evacuated. Confirm it on site before firing.`, `${nm}: داخل منطقة الإخلاء (معامل ${t} والمطلوب ${need}) ومسجّل أنه سيُخلى. تأكد من ذلك ميدانياً قبل التفجير.`, { pt: nm });
        else add('ok', 'fly', `${nm}: flyrock safety factor ${t}, required ${need}.`, `${nm}: معامل أمان التطاير ${t} والمطلوب ${need}.`, { pt: nm });
      }
      return r;
    });
    if (!pts.length && !local) add('warn', 'pts', 'No protected points entered: vibration, airblast and flyrock were not checked against any building or road.', 'لم تُدخل نقاط محمية: لم يُفحص الاهتزاز وضغط الهواء والتطاير عند أي مبنى أو طريق.');
    if (open && !T.used) add('warn', 'topo', `Flyrock was calculated over flat ground at the bench floor (${T.why}).`, `حُسب التطاير فوق أرض مستوية عند قاع المصطبة (${T.why}).`);
    if (open && !S.frontOffset(rec) && !(+site.fly.faceBurden > 0)) add('warn', 'edge', 'In this design the first row is half a burden from the boundary. If the boundary is the bench crest, create the pattern again: flyrock was calculated for a full burden.', 'في هذا التصميم الصف الأول على بعد نصف بردن من الحد. إن كان الحد هو حافة المصطبة فأعد إنشاء النمط، لأن التطاير محسوب لبردن كامل.');
    const fb = open ? S.frontBurden(rec, T) : null, B0 = open ? +rec.params.burden : 0; if (fb && fb.min < B0 * 0.75) add('warn', 'front', `By the survey, the first row is only ${f0(fb.min, 1)} m from the crest at its closest hole (design burden ${f0(B0, 1)} m). Measure it and enter it in Site inputs: a small burden throws rock much farther.`, `حسب المسح، أقرب ثقب في الصف الأول يبعد ${f0(fb.min, 1)} م فقط عن حافة المصطبة (بردن التصميم ${f0(B0, 1)} م). قِسه وأدخله في مدخلات الموقع: البردن الصغير يزيد التطاير كثيراً.`);
    if (fb && fb.median > B0 * 1.5) add('warn', 'front', `By the survey, the crest is ${f0(fb.median, 1)} m in front of the first row (design burden ${f0(B0, 1)} m): the front rock may not move, raising vibration and flyrock from the collars.`, `حسب المسح، حافة المصطبة على بعد ${f0(fb.median, 1)} م أمام الصف الأول (بردن التصميم ${f0(B0, 1)} م): قد لا يتحرك الصخر الأمامي فيزيد الاهتزاز والتطاير من فوهات الثقوب.`);
    const rl = rec.summary.relief; if (rl && rl.early) add('stop', 'relief', `${rl.early} holes fire before the rock ahead of them has moved: high vibration and flyrock risk.`, `${rl.early} ثقب ينفجر قبل أن يتحرك الصخر أمامه: خطر اهتزاز وتطاير مرتفع.`); else if (rl && rl.short) add('warn', 'relief', `${rl.short} holes have under 3 ms per metre of burden relief.`, `${rl.short} ثقب تحريره أقل من 3 مللي ثانية لكل متر بردن.`);
    if (open) for (const q of TM.BlastDesign.problems(rec).concat(TM.BlastWall.problems(rec))) add(q.level, q.id, q.en, q.ar);
    if (site.air.inversion && open) add('warn', 'weather', 'Temperature inversion or low cloud: 20 dB were added to airblast. Postpone if you can.', 'انعكاس حراري أو سحب منخفضة: أُضيف 20 ديسيبل لضغط الهواء. أجّل التفجير إن أمكن.');
    const lvl = S.lawLevel(law), cal = lvl >= 2; if (pts.some(p => p.ppv && p.ppv.out)) add('warn', 'range', 'Some points are outside the scaled distances of the site readings: the fitted law is extrapolated there.', 'بعض النقاط خارج مدى المسافات المقيسة في قراءات الموقع: القانون المُعاير مستعمل خارج مداه هناك.');
    if (lvl === 1) add('warn', 'cal', `Vibration uses a preliminary site law (${law.n} readings). At least 20 are needed before relying on it.`, `الاهتزاز محسوب بقانون موقع مبدئي (${law.n} قراءة). يلزم 20 قراءة على الأقل قبل الاعتماد عليه.`); else if (!cal) add('warn', 'cal', 'Vibration uses general published constants, not your site. Treat the numbers as a first estimate until records from your blasts are fitted.', 'الاهتزاز محسوب بثوابت منشورة عامة وليست لموقعك. اعتبر الأرقام تقديراً أولياً حتى تُعاير بسجلات من تفجيراتك.');
    const rank = { stop: 3, warn: 2, info: 1, ok: 0 }; items.sort((a, b) => rank[b.level] - rank[a.level]); const worst = items.reduce((a, i) => Math.max(a, rank[i.level]), 0);
    return { v: 1, decision: worst === 3 ? 'stop' : worst === 2 ? 'review' : 'go', items, points: pts, fly, terrain: { used: T.used, why: T.why }, calibrated: cal, level: lvl, frame: F, frontBurden: fb };
  };
  S.DECISION = { stop: ['Do not fire this design', 'لا تنفّذ هذا التصميم', 'crit'], review: ['Review before firing', 'راجع قبل التنفيذ', 'warn'], go: ['Within all entered limits', 'ضمن كل الحدود المدخلة', 'ok'] };
})(typeof window !== 'undefined' ? window.TM : globalThis.TM);
