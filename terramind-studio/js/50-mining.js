/* TerraMind Studio — mine planning: economics, Lerchs-Grossmann (max-flow) nested pits, pit design, scheduling. */
(function (TM) {
  'use strict';
  const M = TM.Mine = {};

  // ---------------------------------------------------------------- economics
  // Commodity models: 'gold' (grade g/t, priced per oz) or 'industrial' (e.g. silica sand: material at or above a quality
  // spec is sold per tonne of product = ore tonnes × yield; grade only decides whether a tonne is saleable).
  M.industrial = (s = TM.P.settings) => s.commodity === 'industrial';
  M.econ = function (s = TM.P.settings) {
    if (TM.Quality && TM.Quality.on(s)) return { products: true, netPrice: 1, marginalCOG: s.procCost + s.gaCost, breakevenCOG: s.procCost + s.gaCost + s.mineCost }; // the "grade" of a block is then its net value per tonne
    if (M.industrial(s)) { const valueT = (s.priceT || 0) * (1 - (s.royaltyPct || 0) / 100) * (s.yieldPct != null ? s.yieldPct : 100) / 100 - (s.sellCostT || 0); const spec = s.spec != null ? s.spec : s.cutoff; return { industrial: true, valueT, netPrice: spec > 0 ? valueT / spec : 0, marginalCOG: valueT > s.procCost + s.gaCost ? spec : Infinity, breakevenCOG: valueT > s.procCost + s.gaCost + s.mineCost ? spec : Infinity }; }
    const netPrice = (s.price * (1 - (s.royaltyPct || 0) / 100) - s.sellCost) * s.recovery / 100 / 31.1035; // $ per (g/t × t), after royalty
    return { netPrice, marginalCOG: (s.procCost + s.gaCost) / netPrice, breakevenCOG: (s.procCost + s.gaCost + s.mineCost) / netPrice };
  };
  // Revenue per tonne processed for a block/parcel of grade g (before processing and mining costs)
  // Units of the plan. Gold: g/t and koz. Products: $/t (net value of the ore) and kt of product
  M.words = (s = TM.P.settings) => { const p = !!TM.Quality && TM.Quality.on(s), t = p || M.industrial(s), gu = s.gradeUnit || 'g/t'; return { products: p, g: p ? '$/t' : gu, ga: p ? '$/طن' : gu === 'g/t' ? 'غ/طن' : gu, u: t ? 'kt' : 'koz', one: t ? 't' : 'oz', oneAr: t ? 'طن منتج' : 'أونصة' }; };
  M.valueT = function (g, s = TM.P.settings, e = M.econ(s), rf = 1) { if (e.products) return g * rf; if (e.industrial) return g >= (s.spec != null ? s.spec : s.cutoff) ? e.valueT * rf : 0; return g * e.netPrice * rf; };
  // Revenue of processed material: gold → recovered oz × (price − selling); industrial → product tonnes × net price
  M.revenue = function (feedT, metal, s = TM.P.settings, pf = 1, ratio = null) { if (TM.Quality && TM.Quality.on(s)) { const g = ratio ? metal * ratio.gross : metal, roy = (s.royaltyPct || 0) / 100; return { units: ratio ? metal * ratio.units : 0, revenue: metal + (pf - 1) * g, royalty: g * pf * roy / (1 - roy) }; } const roy = (s.royaltyPct || 0) / 100; if (M.industrial(s)) { const prod = feedT * (s.yieldPct != null ? s.yieldPct : 100) / 100, gross = prod * (s.priceT || 0) * pf; return { units: prod, revenue: gross * (1 - roy) - prod * (s.sellCostT || 0), royalty: gross * roy }; } const oz = metal / 31.1035 * s.recovery / 100, gross = oz * s.price * pf; return { units: oz, revenue: gross * (1 - roy) - oz * s.sellCost, royalty: gross * roy }; };
  // Ore actually delivered from an ore volume narrower than the mining block: planned loss, then dilution with waste of zero grade
  M.deliver = (t, m, s = TM.P.settings) => { const r = (s.oreRec > 0 ? s.oreRec : 100) / 100, d = 1 + Math.max(0, s.dilution || 0) / 100; return [t * r * d, m * r]; };
  // Mining cost per tonne at a depth below the surface
  M.mineCostAt = (depth, s = TM.P.settings) => s.mineCost + (s.mineInc || 0) * Math.max(0, depth) / 10;
  // Cash-flow model for a sequence of increments [{ore, waste, metal(g)}]
  M.schedule = function (incs, s = TM.P.settings, o = {}) {
    const pf = o.priceF || 1, cf = o.costF || 1; const rec = s.recovery / 100; const years = []; let q = incs.map(x => Object.assign({}, x)); let qi = 0, y = 0;
    while (qi < q.length && y < 300) {
      let mill = s.millRate, mine = s.mineRate; const yr = { year: y + 1, ore: 0, waste: 0, metal: 0 };
      while (qi < q.length && mill > 1e-6 && mine > 1e-6) {
        const c = q[qi]; const tot = c.ore + c.waste; if (tot < 1e-9) { qi++; continue; }
        const f = Math.min(1, c.ore > 0 ? mill / c.ore : Infinity, mine / tot);
        yr.ore += c.ore * f; yr.waste += c.waste * f; yr.metal += c.metal * f; mill -= c.ore * f; mine -= tot * f;
        c.ore -= c.ore * f; c.waste -= c.waste * f; c.metal -= c.metal * f; if (f >= 1 - 1e-9) qi++;
      }
      yr.grade = yr.ore ? yr.metal / yr.ore : 0; { const rv = M.revenue(yr.ore, yr.metal, s, pf); yr.oz = rv.units; yr.revenue = rv.revenue; }
      yr.cost = ((yr.ore + yr.waste) * s.mineCost + yr.ore * (s.procCost + s.gaCost)) * cf; yr.cash = yr.revenue - yr.cost;
      years.push(yr); y++;
    }
    const fin = M.finance(years, s);
    const tot = years.reduce((a, v) => ({ ore: a.ore + v.ore, waste: a.waste + v.waste, metal: a.metal + v.metal, oz: a.oz + v.oz, revenue: a.revenue + v.revenue, cost: a.cost + v.cost, cash: a.cash + v.cash }), { ore: 0, waste: 0, metal: 0, oz: 0, revenue: 0, cost: 0, cash: 0 });
    return { years, npv: fin.npv, irr: fin.irr, payback: fin.payback, life: years.length, total: tot, flows: fin.flows };
  };
  // Discounted cash flow: capex at t0, closure with the last year. NPV, IRR (bisection) and payback.
  // Construction spread over capexYears before the first production year; sustaining capital every year; tax on profit after straight-line depreciation (depYears, or the mine life), with losses carried forward.
  M.finance = function (years, s) {
    const r = s.discount / 100, Y = Math.max(1, Math.round(s.capexYears || 1)), sus = s.sustCapex || 0, tax = (s.taxPct || 0) / 100, n = years.length, life = s.depYears > 0 ? Math.round(s.depYears) : Math.max(1, n), pre = Array.from({ length: Y }, () => -s.capex / Y); let loss = 0; const taxes = [], adds = [];
    const op = years.map((v, i) => { let c = v.cash - sus - (i === n - 1 ? s.closure : 0); if (tax) { adds.push(sus); let dep = i < life ? s.capex / life : 0; for (let k = 0; k <= i; k++) dep += adds[k] / Math.max(1, Math.min(life, n - k)) * (i - k < Math.min(life, n - k) ? 1 : 0); let base = v.cash - dep - (i === n - 1 ? s.closure : 0) - loss; if (base < 0) { loss = -base; base = 0; } else loss = 0; const t = base * tax; taxes.push(t); c -= t; } else taxes.push(0); return c; });
    const flows = n ? pre.concat(op) : pre.slice(), npvOf = (f, rr) => f.reduce((a, c, t) => a + c / Math.pow(1 + rr, t), 0), npv = npvOf(flows, r), preTax = n ? pre.concat(op.map((c, i) => c + taxes[i])) : pre.slice();
    let irr = null; { const f = rr => npvOf(flows, rr); let lo, hi; if (f(0) > 0) { lo = 0; hi = 20; } else { lo = -0.6; hi = 0; } if ((f(lo) > 0) !== (f(hi) > 0)) { const up = f(lo) > 0; for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2; if ((f(m) > 0) === up) lo = m; else hi = m; } irr = (lo + hi) / 2; } }
    let cum = -s.capex, payback = null; years.forEach((v, i) => { const c = v.cash - sus - taxes[i], prev = cum; cum += c; if (payback == null && cum >= 0 && c > 0) payback = i + (-prev) / c; });
    return { npv, npvPreTax: npvOf(preTax, r), irr, payback, flows, taxes, tax: taxes.reduce((a, v) => a + v, 0) };
  };

  // ---------------------------------------------------------------- material classes and bench-by-bench pushback scheduling
  // ore = grade ≥ operating cut-off (settings.cutoff) → mill; low grade = marginal cut-off ≤ grade < operating cut-off → stockpile; rest = waste
  M.cutoffs = function (s = TM.P.settings) { if (TM.Quality && TM.Quality.on(s)) { const m = s.procCost + s.gaCost; return { marginal: m, operating: m, lgFrom: Infinity }; } const marg = M.econ(s).marginalCOG, op = Math.max(0, +s.cutoff || 0); return { marginal: marg, operating: op, lgFrom: op > marg ? marg : Infinity }; };
  // One pass over the regularised model: tonnes and metal per (shell, bench) for each material class
  M.panelTable = function (lg, shellOf, s = TM.P.settings) {
    const c = M.cutoffs(s), key = [c.operating, c.lgFrom, lg.N, s.dilution, s.oreRec, s.mineCost, s.mineInc, s.commodity].join('|');
    if (lg._rtPT && lg._rtPT.key === key && lg._rtPT.shellOf === shellOf) return lg._rtPT;
    let nSh = 0; for (let id = 0; id < lg.N; id++) if (shellOf[id] > nSh) nSh = shellOf[id];
    const nz = lg.nz, sz = nSh * nz, ore = new Float64Array(sz), oreM = new Float64Array(sz), low = new Float64Array(sz), lowM = new Float64Array(sz), waste = new Float64Array(sz), mc = new Float64Array(sz), plane = lg.nx * lg.ny, X = lg.X ? lg.X.map(() => new Float64Array(sz)) : null, xr = (s.oreRec > 0 ? s.oreRec : 100) / 100;
    for (let id = 0; id < lg.N; id++) { const sh = shellOf[id]; if (!sh) continue; const t = lg.T[id]; if (!(t > 0)) continue; const [ot, om] = M.cellOre(lg, id, s), g = ot > 0 ? om / ot : 0, k = Math.floor(id / plane), q = (sh - 1) * nz + k; if (g >= c.operating && ot > 0) { ore[q] += ot; oreM[q] += om; waste[q] += t - ot; if (X) for (let i = 0; i < X.length; i++) X[i][q] += lg.X[i][id] * xr; } else if (g >= c.lgFrom) { low[q] += ot; lowM[q] += om; waste[q] += t - ot; } else waste[q] += t; mc[q] += t * M.cellCost(lg, id, s); }
    return (lg._rtPT = { key, shellOf, nSh, nz, ore, oreM, low, lowM, waste, mc, X });
  };
  // Pushbacks for shells 1..upTo+1. merge=true → a single pushback (the whole pit mined bench by bench from the top).
  M.panels = function (lg, shellOf, upTo, { merge = false } = {}) {
    const T = M.panelTable(lg, shellOf), out = []; const last = Math.min(upTo + 1, T.nSh);
    const bench = (shs, k) => { const b = { k, rl: lg.zBot + k * lg.benchH, ore: 0, oreM: 0, low: 0, lowM: 0, waste: 0, mc: 0 }; for (const sh of shs) { const q = (sh - 1) * T.nz + k; b.ore += T.ore[q]; b.oreM += T.oreM[q]; b.low += T.low[q]; b.lowM += T.lowM[q]; b.waste += T.waste[q]; b.mc += T.mc[q]; if (T.X) { if (!b.x) b.x = new Array(T.X.length).fill(0); for (let i = 0; i < b.x.length; i++) b.x[i] += T.X[i][q]; } } return b; };
    const groups = merge ? [Array.from({ length: last }, (_, i) => i + 1)] : Array.from({ length: last }, (_, i) => [i + 1]);
    for (const shs of groups) { const pb = []; for (let k = T.nz - 1; k >= 0; k--) { const b = bench(shs, k); if (b.ore + b.low + b.waste > 1e-6) pb.push(b); } if (pb.length) out.push(pb); }
    return out;
  };
  // Panels for a pit defined by a floor function over the estimation block model (pit designs): one pushback, benches top-down
  // rock: Map(bench RL → {t, mc}) of everything between the surface and the design. The block model covers only the ground near the ore, so waste is taken from the design itself, never from the model.
  // phase(x, y, z) → 1, 2, …: with it the design is mined in pushbacks and the keys of `rock` are 'phase|RL'
  M.panelsFromBM = function (bm, floorAt, benchH, s = TM.P.settings, rock = null, phase = null) {
    const Q = TM.Quality && TM.Quality.on(s) ? TM.Quality.assign(bm, s) : null, xb = Q && new Float64Array(Q.nx), c = M.cutoffs(s), d = bm.def, rows = new Map(), row = (ph, rl) => { const k = ph + '|' + rl; let b = rows.get(k); if (!b) rows.set(k, b = { ph, rl, ore: 0, oreM: 0, low: 0, lowM: 0, waste: 0, mc: 0 }); return b; };
    for (let id = 0; id < bm.N; id++) { if (!bm.frac[id]) continue; const i = id % d.nx, j = Math.floor(id / d.nx) % d.ny, k = Math.floor(id / (d.nx * d.ny)); const x = d.x0 + (i + .5) * d.dx, y = d.y0 + (j + .5) * d.dy, z = d.z0 + (k + .5) * d.dz; const f = floorAt(x, y); if (!(z > f)) continue; let t = TM.Est.blockTonnes(bm, id), g = Q ? (Q.k[id] ? Q.val[id] : 0) : isFinite(bm.grade[id]) ? bm.grade[id] : 0; const b = row(phase ? phase(x, y, z) : 1, Math.floor(z / benchH) * benchH); if (!rock) b.mc += t * M.mineCostAt(TM.topoZ(x, y) - z, s); if (Q && Q.k[id]) { const q = M.deliver(t * Q.share[id], 0, s)[0]; if (!rock) b.waste += t - q; t = q; if (g >= c.operating) { if (!b.x) b.x = new Array(Q.nx).fill(0); Q.x(id, xb); for (let i = 0; i < Q.nx; i++) b.x[i] += t * xb[i]; } } else if (g > 0 && bm.partial) { const q = M.deliver(t, t * g, s); if (!rock) b.waste += t - q[0]; t = q[0]; g = q[1] / q[0]; } if (g >= c.operating && (!Q || Q.k[id])) { b.ore += t; b.oreM += t * g; } else if (g >= c.lgFrom) { b.low += t; b.lowM += t * g; } else if (!rock) b.waste += t; }
    if (rock) { const seen = new Set(); rock.forEach((q, key) => { const [ph, rl] = phase ? key.split('|').map(Number) : [1, key], b = row(ph, rl); seen.add(b); b.waste = q.t - b.ore - b.low; b.mc = q.mc; }); rows.forEach(b => { if (!seen.has(b)) { b.waste = -(b.ore + b.low); b.mc = 0; } }); // ore of a block that straddles a phase or bench edge: its rock is counted next door, so the balance is settled within the bench
      const by = new Map(); rows.forEach(b => { (by.get(b.rl) || by.set(b.rl, []).get(b.rl)).push(b); }); by.forEach(a => { let owe = 0; for (const b of a) if (b.waste < 0) { owe -= b.waste; b.waste = 0; } for (const b of a.sort((p, q) => q.waste - p.waste)) { const t = Math.min(owe, b.waste); b.waste -= t; owe -= t; } }); rows.forEach(b => { if (!(b.mc > 0)) b.mc = (b.ore + b.low + b.waste) * s.mineCost; }); }
    const out = []; rows.forEach(b => { if (b.ore + b.low + b.waste > 1e-6) (out[b.ph - 1] || (out[b.ph - 1] = [])).push(b); }); return out.filter(Boolean).map(a => a.sort((p, q) => q.rl - p.rl));
  };
  // Flat layers are mined in strips that advance across the pit, each to its full depth; upper benches lead the lower ones by the working slope. az: direction of advance
  M.strips = function (parcels, az, width, slope, topo) { const u = [Math.sin(az * TM.D2R), Math.cos(az * TM.D2R)], c = 1 / Math.tan(slope * TM.D2R), pos = (x, y, z) => x * u[0] + y * u[1] + Math.max(0, topo(x, y) - z) * c; let lo = Infinity; for (const p of parcels) lo = Math.min(lo, pos(p[0], p[1], p[2])); return (x, y, z) => Math.max(1, Math.floor((pos(x, y, z) - lo) / width) + 1); };
  // Best sequence for flat layers: eight directions of advance and two strip widths against the ordinary pushbacks; the most valuable is kept
  M.stripPlan = function (bm, a, s, o, base) {
    const D = TM.P.design; if (!D || a.kind !== 'design') return base; const parcels = TM.Design.rockParcels(D, s.benchH, s), topo = (x, y) => { const t = TM.topoZ(x, y); return isFinite(t) ? t : 0; }; let ext = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of parcels) ext = [Math.min(ext[0], p[0]), Math.min(ext[1], p[1]), Math.max(ext[2], p[0]), Math.max(ext[3], p[1])]; const long = Math.max(ext[2] - ext[0], ext[3] - ext[1]); let best = base; const dirs = o.stripAz != null ? [o.stripAz] : [0, 45, 90, 135, 180, 225, 270, 315], wid = o.stripW ? [o.stripW] : [Math.max(40, long / 16), Math.max(40, long / 28)];
    for (const az of dirs) for (const w of wid) { const ph = M.strips(parcels, az, w, Math.min(s.slope, 45), topo), rock = new Map(); for (const p of parcels) { const k = ph(p[0], p[1], p[2]) + '|' + p[3], q = rock.get(k) || { t: 0, mc: 0 }; q.t += p[4]; q.mc += p[5]; rock.set(k, q); } const pb = M.panelsFromBM(bm, a.floorAt, s.benchH, s, rock, ph), r = M.scheduleP(pb, s, o); if (!best || r.npv > best.npv) { best = r; best.strips = { az, width: Math.round(w), n: pb.length, backfill: pb.slice(3).reduce((q, b) => q + b.reduce((e, v) => e + v.waste, 0), 0) }; } } return best;
  };
  // Phases of a design: up to n groups of the optimised shells holding similar amounts of ore. A point belongs to the first group whose shell contains it; the rest of the design is the last phase.
  M.phases = function (pit, n, s = TM.P.settings) {
    if (!pit || !pit.lg || !pit.shellOf || !(n > 1)) return null; const lg = pit.lg, last = Math.min(pit.selected + 1, pit.shells.length), ore = pit.shells.slice(0, last).map(q => q.ore), tot = ore[last - 1]; if (!(tot > 0)) return null; const ends = []; for (let q = 1; q < n; q++) { let best = -1; for (let i = 0; i < last - 1; i++) if (best < 0 || Math.abs(ore[i] / tot - q / n) < Math.abs(ore[best] / tot - q / n)) best = i; if (best >= 0 && ore[best] > tot * 0.12 && ore[best] < tot * 0.9 && !ends.includes(best + 1)) ends.push(best + 1); } if (!ends.length) return null; ends.sort((a, b) => a - b);
    return (x, y, z) => { const i = Math.floor((x - lg.x0) / lg.cell), j = Math.floor((y - lg.y0) / lg.cell), k = Math.min(lg.nz - 1, Math.floor((z - lg.zBot) / lg.benchH)); if (i < 0 || j < 0 || k < 0 || i >= lg.nx || j >= lg.ny) return ends.length + 1; const sh = pit.shellOf[i + lg.nx * (j + lg.ny * k)]; if (sh) for (let e = 0; e < ends.length; e++) if (sh <= ends[e]) return e + 1; return ends.length + 1; };
  };
  // Annual schedule: benches consumed in sequence, limited by total mining capacity and by mill capacity (ore only).
  // Low-grade goes to a stockpile that is reclaimed whenever the mill has spare capacity and after mining ends.
  M.scheduleP = function (pushbacks, s = TM.P.settings, o = {}) {
    const pf = o.priceF || 1, cf = o.costF || 1, rec = s.recovery / 100, rh = s.rehandle != null ? s.rehandle : 1, useLG = s.processLG !== false;
    let ratio = null, nX = 0; if (TM.Quality && TM.Quality.on(s)) { let m = 0, g = 0, u = 0; const P = (s.products || []).length; for (const pb of pushbacks) for (const b of pb) { m += b.oreM; if (b.x) { nX = b.x.length; g += b.x[0]; for (let i = 1; i <= P; i++) u += b.x[i]; } } ratio = m > 0 ? { gross: g / m, units: u / m } : { gross: 1, units: 0 }; }
    const q = []; pushbacks.forEach((pb, pi) => pb.forEach(b => { const t = b.ore + b.low + b.waste; q.push(Object.assign({ pb: pi + 1 }, b, b.x ? { x: b.x.slice() } : null, { uc: b.mc > 0 && t > 0 ? b.mc / t : s.mineCost })); }));
    const years = [], stock = { t: 0, m: 0 }, hs = { t: 0, m: 0 }; let qi = 0; // hs: mill-grade ore uncovered early by pre-stripping the next pushback
    const dig = (c, f, yr) => { const tot = c.ore + c.low + c.waste; yr.ore += c.ore * f; yr.oreM += c.oreM * f; yr.low += c.low * f; yr.waste += c.waste * f; stock.t += c.low * f; stock.m += c.lowM * f; yr.mineC += tot * f * c.uc; yr.rlT += tot * f * c.rl; yr.pushbacks.add(c.pb); yr.rlFrom = Math.max(yr.rlFrom, c.rl); yr.rlTo = Math.min(yr.rlTo, c.rl); if (c.x) { if (!yr.x) yr.x = new Array(nX).fill(0); for (let i = 0; i < nX; i++) { yr.x[i] += c.x[i] * f; c.x[i] -= c.x[i] * f; } } for (const k of ['ore', 'oreM', 'low', 'lowM', 'waste']) c[k] -= c[k] * f; return tot * f; };
    for (let y = 0; y < 300; y++) {
      if (qi >= q.length && (!useLG || stock.t < 1e-6) && hs.t < 1e-6) break;
      let mine = s.mineRate, mill = s.millRate * (y === 0 && s.rampUp > 0 ? Math.min(100, s.rampUp) / 100 : 1); const yr = { year: y + 1, mineC: 0, rlT: 0, ore: 0, oreM: 0, low: 0, waste: 0, feed: 0, metal: 0, reclaim: 0, pushbacks: new Set(), rlFrom: -Infinity, rlTo: Infinity };
      while (qi < q.length && mine > 1e-6 && mill > 1e-6) {
        const c = q[qi], tot = c.ore + c.low + c.waste; if (tot < 1e-9) { qi++; continue; }
        const f = Math.min(1, mine / tot, c.ore > 0 ? mill / c.ore : Infinity);
        const o1 = c.ore * f, m1 = c.oreM * f; mine -= dig(c, f, yr); mill -= o1; yr.feed += o1; yr.metal += m1; if (f >= 1 - 1e-9) qi++;
        if (mill > 1e-6 && hs.t > 1e-6 && !(mine > 1e-6)) break;
      }
      if (mill > 1e-6 && hs.t > 1e-6) { const r = Math.min(mill, hs.t), g = hs.m / hs.t; yr.reclaim += r; yr.feed += r; yr.metal += r * g; hs.t -= r; hs.m -= r * g; mill -= r; }
      // spare trucks strip the next pushback, never below the bench being mined now
      if (o.lead > 0 && mine > 1e-6 && qi < q.length) { let left = mine * o.lead; const now = q[qi]; for (let j = qi + 1; j < q.length && left > 1e-6 && hs.t < s.millRate * 0.5; j++) { const c = q[j]; if (c.pb === now.pb) continue; if (c.pb > now.pb + 1 || c.rl < now.rl - 1e-6) break; const tot = c.ore + c.low + c.waste; if (tot < 1e-9) continue; const f = Math.min(1, left / tot); hs.t += c.ore * f; hs.m += c.oreM * f; left -= dig(c, f, yr); if (f < 1 - 1e-9) break; } }
      if (qi >= q.length && stock.t + hs.t < 0.02 * s.millRate) mill += 0.02 * s.millRate; // no extra year for the last few truckloads
      if (useLG && mill > 1e-6 && stock.t > 1e-6) { const r = Math.min(mill, stock.t), g = stock.m / stock.t; yr.reclaim += r; yr.feed += r; yr.metal += r * g; stock.t -= r; stock.m -= r * g; }
      if (yr.ore + yr.low + yr.waste + yr.reclaim < 1e-6) break;
      yr.moved = yr.ore + yr.low + yr.waste; yr.grade = yr.feed ? yr.metal / yr.feed : 0; yr.sr = yr.ore + yr.low ? yr.waste / (yr.ore + yr.low) : null; yr.stockpile = stock.t + hs.t;
      { const rv = M.revenue(yr.feed, yr.metal, s, pf, ratio); yr.oz = rv.units; yr.revenue = rv.revenue; yr.royalty = rv.royalty; } yr.rl = yr.moved ? yr.rlT / yr.moved : null; yr.cost = (yr.mineC + yr.feed * (s.procCost + s.gaCost) + yr.reclaim * rh) * cf; yr.cash = yr.revenue - yr.cost;
      yr.pushbacks = [...yr.pushbacks].join(','); yr.benches = isFinite(yr.rlFrom) ? `${Math.round(yr.rlFrom)}→${Math.round(yr.rlTo)}` : '—'; years.push(yr);
    }
    const fin = M.finance(years, s), z = { ore: 0, oreM: 0, low: 0, waste: 0, feed: 0, metal: 0, reclaim: 0, oz: 0, revenue: 0, cost: 0, cash: 0, royalty: 0 };
    for (const v of years) for (const k in z) z[k] += v[k];
    z.grade = z.ore ? z.oreM / z.ore : 0; z.feedGrade = z.feed ? z.metal / z.feed : 0; if (nX) { z.x = new Array(nX).fill(0); for (const v of years) if (v.x) for (let i = 0; i < nX; i++) z.x[i] += v.x[i]; }
    years.forEach((v, i) => { v.tax = fin.taxes[i]; });
    return { years, npv: fin.npv, npvPreTax: fin.npvPreTax, tax: fin.tax, irr: fin.irr, payback: fin.payback, life: years.length, total: z, flows: fin.flows, stockEnd: stock.t, pushbacks: pushbacks.length };
  };


  // Pushbacks mined one after another, or with the next one stripped early by spare trucks: the most valuable of four rates
  M.scheduleBest = (pb, s = TM.P.settings, o = {}) => { let best = M.scheduleP(pb, s, o); if (pb.length > 1) for (const lead of [0.3, 0.6, 1]) { const r = M.scheduleP(pb, s, Object.assign({}, o, { lead })); if (r.npv > best.npv) best = r; } return best; };

  // ---------------------------------------------------------------- max-flow (Dinic) for maximum closure
  function Graph(n, mHint) {
    let cap = mHint || 1024; this.n = n; this.m = 0; this.head = new Int32Array(n).fill(-1);
    this.to = new Int32Array(cap); this.nxt = new Int32Array(cap); this.cap = new Float64Array(cap);
    this.grow = () => { cap *= 2; const t = new Int32Array(cap); t.set(this.to); this.to = t; const x = new Int32Array(cap); x.set(this.nxt); this.nxt = x; const c = new Float64Array(cap); c.set(this.cap); this.cap = c; };
  }
  Graph.prototype.add = function (u, v, c) { if (this.m + 2 > this.to.length) this.grow(); const e = this.m; this.to[e] = v; this.cap[e] = c; this.nxt[e] = this.head[u]; this.head[u] = e; this.to[e + 1] = u; this.cap[e + 1] = 0; this.nxt[e + 1] = this.head[v]; this.head[v] = e + 1; this.m += 2; };
  Graph.prototype.maxflow = function (s, t) {
    const n = this.n, level = new Int32Array(n), it = new Int32Array(n), q = new Int32Array(n), stack = new Int32Array(n), estack = new Int32Array(n); let flow = 0; const EPS = 1e-9;
    const { head, to, nxt, cap } = this;
    for (;;) {
      level.fill(-1); level[s] = 0; let qh = 0, qt = 0; q[qt++] = s;
      while (qh < qt) { const u = q[qh++]; for (let e = head[u]; e !== -1; e = nxt[e]) if (cap[e] > EPS && level[to[e]] < 0) { level[to[e]] = level[u] + 1; q[qt++] = to[e]; } }
      if (level[t] < 0) break;
      for (let i = 0; i < n; i++) it[i] = head[i];
      // iterative DFS augmenting paths
      for (;;) {
        let sp = 0, u = s; stack[sp] = s; let found = false;
        while (true) {
          if (u === t) { found = true; break; }
          let e = it[u]; while (e !== -1 && !(cap[e] > EPS && level[to[e]] === level[u] + 1)) e = nxt[e]; it[u] = e;
          if (e === -1) { if (sp === 0) break; level[u] = -1; sp--; u = stack[sp]; it[u] = nxt[it[u]]; continue; }
          estack[sp] = e; sp++; u = to[e]; stack[sp] = u;
        }
        if (!found) break;
        let f = Infinity; for (let k = 0; k < sp; k++) f = Math.min(f, cap[estack[k]]);
        for (let k = 0; k < sp; k++) { cap[estack[k]] -= f; cap[estack[k] ^ 1] += f; }
        flow += f;
      }
    }
    // source side of the min cut = maximum closure
    const seen = new Uint8Array(n); let qh = 0, qt = 0; q[qt++] = s; seen[s] = 1;
    while (qh < qt) { const u = q[qh++]; for (let e = head[u]; e !== -1; e = nxt[e]) if (cap[e] > EPS && !seen[to[e]]) { seen[to[e]] = 1; q[qt++] = to[e]; } }
    return { flow, closure: seen };
  };
  M.Graph = Graph;

  // ---------------------------------------------------------------- LG model build
  // Regularise the estimation model onto an optimisation grid (cell × cell × bench height)
  M.buildLG = function (bm, { cell = 10, benchH = TM.P.settings.benchH, slope = TM.P.settings.slope } = {}) {
    const s = TM.P.settings, d = bm.def, tin = TM.rt.tin; const zTop = tin ? tin.z1 : d.z0 + d.nz * d.dz;
    const zBot = Math.floor(d.z0 / benchH) * benchH; const nz = Math.ceil((zTop - zBot) / benchH);
    const pad = Math.ceil((zTop - zBot) / Math.tan(slope * TM.D2R) / cell) * cell;
    const x0 = Math.floor((d.x0 - pad) / cell) * cell, y0 = Math.floor((d.y0 - pad) / cell) * cell;
    const nx = Math.ceil((d.x0 + d.nx * d.dx + pad - x0) / cell), ny = Math.ceil((d.y0 + d.ny * d.dy + pad - y0) / cell);
    const N = nx * ny * nz, T = new Float32Array(N), G = new Float32Array(N), topCol = new Float32Array(nx * ny);
    // tonnage from topography
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let zt = 0, c = 0; for (const [a, b] of [[.25, .25], [.75, .25], [.25, .75], [.75, .75]]) { const z = TM.topoZ(x0 + (i + a) * cell, y0 + (j + b) * cell); if (isFinite(z)) { zt += z; c++; } }
      zt = c ? zt / c : zTop; topCol[i + nx * j] = zt;
      for (let k = 0; k < nz; k++) { const zb = zBot + k * benchH; const f = TM.clamp((zt - zb) / benchH, 0, 1); T[i + nx * (j + ny * k)] = f * cell * cell * benchH * (s.densOx > 0 && s.oxDepth > 0 && zt - (zb + benchH / 2) < s.oxDepth ? s.densOx : s.density); }
    }
    // grade: tonnage-weighted average of estimation blocks whose centres fall inside
    // ore narrower than the mining block (estimated inside a solid with sub-blocks) is kept as a separate parcel: OT tonnes with OM metal; the rest of the block is waste
    const Q = TM.Quality && TM.Quality.on(s) ? TM.Quality.assign(bm, s) : null, part = !!bm.partial || !!Q, dl = 1 + Math.max(0, s.dilution || 0) / 100, X = Q ? Array.from({ length: Q.nx }, () => new Float32Array(N)) : null, xb = Q && new Float64Array(Q.nx), OT = part ? new Float32Array(N) : null, OM = part ? new Float32Array(N) : null, bv = d.dx * d.dy * d.dz;
    for (let id = 0; id < bm.N; id++) {
      const g = bm.grade[id]; if (!isFinite(g)) continue; const bi = id % d.nx, bj = Math.floor(id / d.nx) % d.ny, bk = Math.floor(id / (d.nx * d.ny));
      const x = d.x0 + (bi + .5) * d.dx, y = d.y0 + (bj + .5) * d.dy, z = d.z0 + (bk + .5) * d.dz; const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell), k = Math.floor((z - zBot) / benchH);
      if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue; const id2 = i + nx * (j + ny * k); const t = TM.Est.blockTonnes(bm, id); G[id2] += g * t; if (part) { if (!Q) { OT[id2] += t; OM[id2] += g * t; } else if (Q.k[id] && Q.val[id] > s.procCost + s.gaCost) { const ts = t * Q.share[id]; OT[id2] += ts; OM[id2] += Q.val[id] * ts * dl; Q.x(id, xb); for (let i = 0; i < Q.nx; i++) X[i][id2] += ts * dl * xb[i]; } if (bm.dens && bm.dens[id] > 0) T[id2] += bv * bm.frac[id] / 255 * (bm.dens[id] - TM.Est.rockDens(x, y, z, s)); }
    }
    // unestimated volume inside a cell is waste at zero grade
    for (let id = 0; id < N; id++) { G[id] = T[id] > 0 ? G[id] / T[id] : 0; if (part && OT[id] > T[id]) { OM[id] *= T[id] / OT[id]; if (X) for (const a of X) a[id] *= T[id] / OT[id]; OT[id] = T[id]; } }
    return { x0, y0, zBot, cell, benchH, nx, ny, nz, N, T, G, OT, OM, X, qKey: Q ? Q.key : null, topCol, slope };
  };
  // [ore tonnes, metal] a block delivers, and its mining cost per tonne
  M.cellOre = function (lg, id, s = TM.P.settings) { if (!lg.OT) return [lg.T[id], lg.T[id] * lg.G[id]]; if (!(lg.OT[id] > 0)) return [0, 0]; const q = M.deliver(lg.OT[id], lg.OM[id], s); return q[0] > lg.T[id] ? [lg.T[id], q[1]] : q; };
  M.cellCost = function (lg, id, s = TM.P.settings) { if (!s.mineInc) return s.mineCost; const pl = lg.nx * lg.ny; return M.mineCostAt(lg.topCol[id % pl] - (lg.zBot + (Math.floor(id / pl) + .5) * lg.benchH), s); };
  M.blockValue = function (lg, id, rf = 1, s = TM.P.settings) {
    const t = lg.T[id]; if (t <= 0) return 0; const e = M.econ(s), c = M.cellCost(lg, id, s), [o, m] = M.cellOre(lg, id, s), rev = o > 0 ? M.valueT(m / o, s, e, rf) : 0;
    return rev > s.procCost + s.gaCost ? o * (rev - s.procCost - s.gaCost) - t * c : -t * c;
  };
  // Precedence: every block needs the blocks inside the slope cone above it. Discs up to L levels keep the wall within a fraction of a degree of the chosen angle for any cell size;
  // arcs already implied by lower levels are left out.
  M.offsets = function (r1, L = 8) {
    const out = [], reach = [new Set(['0,0'])], disc = l => { const R = r1 * l + 1e-6, n = Math.ceil(R), a = []; for (let dj = -n; dj <= n; dj++) for (let di = -n; di <= n; di++) if (di * di + dj * dj <= R * R) a.push([di, dj]); return a; };
    for (let l = 1; l <= L; l++) { const have = new Set(); for (const [a, b, q] of out) for (const k of reach[l - q]) { const [x, y] = k.split(',').map(Number); have.add((x + a) + ',' + (y + b)); } for (const [di, dj] of disc(l)) if (!have.has(di + ',' + dj)) { out.push([di, dj, l]); have.add(di + ',' + dj); } reach.push(have); } return out;
  };

  // Maximum closure by pushing waste demand onto ore (Goldberg push–relabel on the reversed network, highest label with gap and global relabelling). ids: blocks in play; val: their value.
  // Ore blocks send their value up to the waste they need; the blocks still connected to unspent value form the pit.
  M.closure = function (ids, off, lg, val) {
    const n = ids.length, { nx, ny, nz, N } = lg, at = M._at && M._at.length >= N ? M._at : (M._at = new Int32Array(N)); at.fill(-1); for (let q = 0; q < n; q++) at[ids[q]] = q;
    const st = new Int32Array(n + 1), up = []; for (let q = 0; q < n; q++) { const id = ids[q], i = id % nx, j = Math.floor(id / nx) % ny, k = Math.floor(id / (nx * ny)); for (const [di, dj, l] of off) { const a = i + di, b = j + dj, c = k + l; if (a < 0 || b < 0 || a >= nx || b >= ny || c >= nz) continue; const w = at[a + nx * (b + ny * c)]; if (w >= 0) up.push(w); } st[q + 1] = up.length; }
    const m = up.length, U = Int32Array.from(up), dst = new Int32Array(n + 1); for (let e = 0; e < m; e++) dst[U[e] + 1]++; for (let q = 0; q < n; q++) dst[q + 1] += dst[q]; const pos = dst.slice(), De = new Int32Array(m), Df = new Int32Array(m); for (let q = 0; q < n; q++) for (let e = st[q]; e < st[q + 1]; e++) { const w = U[e], r = pos[w]++; De[r] = e; Df[r] = q; } // reverse arcs: De = forward arc, Df = its lower block
    const flow = new Float64Array(m), ex = new Float64Array(n), cap = new Float64Array(n); for (let q = 0; q < n; q++) { if (val[q] > 0) ex[q] = val[q]; else cap[q] = -val[q]; } const EPS = 1e-7, h = new Int32Array(n), BIG = n + 1, queue = new Int32Array(n), nextU = new Int32Array(n), nextD = new Int32Array(n), cnt = new Int32Array(n + 2), bk = []; let work = 0, hi = 0;
    // exact distances to blocks that can still absorb value; unreachable blocks keep their value and belong to the pit
    const relabel = () => { h.fill(BIG); let a = 0, b = 0; for (let q = 0; q < n; q++) if (cap[q] > EPS) { h[q] = 1; queue[b++] = q; } while (a < b) { const w = queue[a++], d = h[w] + 1; for (let r = dst[w]; r < dst[w + 1]; r++) { const q = Df[r]; if (h[q] === BIG) { h[q] = d; queue[b++] = q; } } for (let e = st[w]; e < st[w + 1]; e++) { const q = U[e]; if (h[q] === BIG && flow[e] > EPS) { h[q] = d; queue[b++] = q; } } } cnt.fill(0); bk.length = 0; hi = 0; for (let q = 0; q < n; q++) { nextU[q] = st[q]; nextD[q] = dst[q]; if (h[q] < BIG) { cnt[h[q]]++; if (ex[q] > EPS) put(q); } } work = 0; }, put = q => { const l = h[q]; if (l >= BIG) return; (bk[l] || (bk[l] = [])).push(q); if (l > hi) hi = l; }; relabel();
    for (;;) {
      while (hi > 0 && !(bk[hi] && bk[hi].length)) hi--; if (hi <= 0) break; const q = bk[hi].pop(); if (h[q] !== hi || !(ex[q] > EPS)) continue;
      while (ex[q] > EPS) {
        if (cap[q] > EPS && h[q] === 1) { const f = Math.min(ex[q], cap[q]); cap[q] -= f; ex[q] -= f; if (!(ex[q] > EPS)) break; }
        let e = nextU[q], r = nextD[q], pushed = false; for (; e < st[q + 1]; e++) { const w = U[e]; if (h[w] === h[q] - 1) { const f = ex[q], was = ex[w] > EPS; flow[e] += f; ex[w] += f; ex[q] = 0; if (!was) put(w); pushed = true; break; } } nextU[q] = e; if (pushed) break;
        for (; r < dst[q + 1]; r++) { const w = Df[r], ee = De[r]; if (flow[ee] > EPS && h[w] === h[q] - 1) { const f = Math.min(ex[q], flow[ee]), was = ex[w] > EPS; flow[ee] -= f; ex[w] += f; ex[q] -= f; if (!was) put(w); if (!(ex[q] > EPS)) break; } } nextD[q] = r; if (!(ex[q] > EPS)) break;
        let d = cap[q] > EPS ? 0 : BIG; for (let x = st[q]; x < st[q + 1]; x++) if (h[U[x]] < d) d = h[U[x]]; for (let x = dst[q]; x < dst[q + 1]; x++) if (flow[De[x]] > EPS && h[Df[x]] < d) d = h[Df[x]]; work += 12 + st[q + 1] - st[q] + dst[q + 1] - dst[q]; const old = h[q]; cnt[old]--; h[q] = d >= BIG ? BIG : Math.max(d + 1, old + 1); if (h[q] < BIG) cnt[h[q]]++; if (cnt[old] === 0 && old < BIG) { for (let x = 0; x < n; x++) if (h[x] > old && h[x] < BIG) { cnt[h[x]]--; h[x] = BIG; } } nextU[q] = st[q]; nextD[q] = dst[q]; if (h[q] >= BIG) break;
      }
      if (work > 6 * n + m) relabel();
    }
    // pit = everything reachable from blocks with value left
    const inn = new Uint8Array(n); let a = 0, b = 0; for (let q = 0; q < n; q++) if (ex[q] > EPS * 10) { inn[q] = 1; queue[b++] = q; } while (a < b) { const q = queue[a++]; for (let e = st[q]; e < st[q + 1]; e++) { const w = U[e]; if (!inn[w]) { inn[w] = 1; queue[b++] = w; } } for (let r = dst[q]; r < dst[q + 1]; r++) { const w = Df[r]; if (!inn[w] && flow[De[r]] > EPS) { inn[w] = 1; queue[b++] = w; } } } return inn;
  };

  // Nested pit shells via repeated maximum closure for revenue factors
  M.nestedShells = async function (lg, rfs, onProgress) {
    const { nx, ny, nz, N } = lg; const r1 = lg.benchH / Math.tan(lg.slope * TM.D2R) / lg.cell, off = M.offsets(r1);
    const rfMax = Math.max(...rfs);
    // candidate universe: upward cones of blocks positive at the highest revenue factor
    const cand = new Uint8Array(N); const pos = new Uint8Array(N);
    for (let id = 0; id < N; id++) if (M.blockValue(lg, id, rfMax) > 0) pos[id] = 1;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const id = i + nx * (j + ny * k); if (!pos[id] && !cand[id]) continue; cand[id] = 1; for (const [di, dj, l] of off) { const a = i + di, b = j + dj, c = k + l; if (a >= 0 && b >= 0 && a < nx && b < ny && c < nz) cand[a + nx * (b + ny * c)] = 1; } }
    const total = cand.reduce((q, c, id) => q + (c && lg.T[id] > 0 ? 1 : 0), 0), shellOf = new Uint8Array(N), order = rfs.map((r, i) => i).sort((p, q) => rfs[q] - rfs[p]), mined = new Array(rfs.length); // 0 = never mined; s+1 = first shell index containing the block
    // a smaller revenue factor gives a pit inside the larger one, so each solve works only on the blocks of the shell before it
    let ids = []; for (let id = 0; id < N; id++) if (cand[id] && lg.T[id] > 0) ids.push(id); let dn = 0;
    for (const si of order) {
      const rf = rfs[si], keep = new Uint8Array(N); if (ids.length) { const c = M.closure(ids, off, lg, Float64Array.from(ids, id => M.blockValue(lg, id, rf))); const next = []; c.forEach((v, q) => { if (v) { keep[ids[q]] = 1; next.push(ids[q]); } }); ids = next; }
      mined[si] = keep; if (onProgress) onProgress(++dn / rfs.length); await TM.sleep(0);
    }
    const shells = rfs.map((rf, si) => { const m = mined[si]; for (let id = 0; id < N; id++) if (m[id] && !shellOf[id]) shellOf[id] = si + 1; return M.shellStats(lg, m, rf); });
    return { shells, shellOf, rfs, nodes: total };
  };
  M.shellStats = function (lg, mined, rf) {
    const s = TM.P.settings, e = M.econ(s); let ore = 0, waste = 0, metal = 0, value = 0;
    const floor = new Float32Array(lg.nx * lg.ny).fill(NaN);
    for (let id = 0; id < lg.N; id++) {
      if (!mined[id]) continue; const t = lg.T[id], [ot, om] = M.cellOre(lg, id, s); if (ot > 0 && M.valueT(om / ot, s, e) > s.procCost + s.gaCost) { ore += ot; metal += om; waste += t - ot; } else waste += t; value += M.blockValue(lg, id, 1);
      const col = id % (lg.nx * lg.ny), k = Math.floor(id / (lg.nx * lg.ny)), zb = lg.zBot + k * lg.benchH; if (!(floor[col] <= zb)) floor[col] = zb;
    }
    return { rf, ore, waste, metal, grade: ore ? metal / ore : 0, oz: metal / 31.1035, value, sr: ore ? waste / ore : 0, floor };
  };
  // Increments between consecutive shells (aggregate; kept for compatibility). Ore uses the operating cut-off.
  M.increments = function (lg, res, upTo) {
    return M.panels(lg, res.shellOf, upTo).map(pb => pb.reduce((a, b) => ({ ore: a.ore + b.ore, waste: a.waste + b.waste + b.low, metal: a.metal + b.oreM }), { ore: 0, waste: 0, metal: 0 }));
  };
  // Pit-by-pit: best case = nested shells 1..k mined as successive pushbacks; worst case = shell k mined bench by bench with no pushbacks.
  M.pitByPit = function (lg, res, s = TM.P.settings) {
    return res.shells.map((sh, i) => {
      const best = M.scheduleP(M.panels(lg, res.shellOf, i), s), worst = M.scheduleP(M.panels(lg, res.shellOf, i, { merge: true }), s), t = best.total;
      return { shell: i + 1, rf: sh.rf, ore: t.ore, low: t.low, waste: t.waste, grade: t.grade, oz: t.oreM / 31.1035, best: best.npv, worst: worst.npv, sr: t.ore + t.low ? t.waste / (t.ore + t.low) : 0, life: best.life };
    });
  };
  // Pit floor RL at a world XY for a given shell (NaN = not mined → topography)
  M.floorAt = function (lg, floor, x, y) { const i = Math.floor((x - lg.x0) / lg.cell), j = Math.floor((y - lg.y0) / lg.cell); if (i < 0 || j < 0 || i >= lg.nx || j >= lg.ny) return NaN; return floor[i + lg.nx * j]; };

  // Pit surface heightmap (node lattice) — min(topography, shell floor), lightly smoothed for design contours
  M.pitSurface = function (lg, floor) {
    const nx = lg.nx + 1, ny = lg.ny + 1, z = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let fz = Infinity; for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) { if (a < 0 || b < 0 || a >= lg.nx || b >= lg.ny) continue; const f = floor[a + lg.nx * b]; if (isFinite(f)) fz = Math.min(fz, f); }
      const x = lg.x0 + i * lg.cell, y = lg.y0 + j * lg.cell; let t = TM.topoZ(x, y); if (!isFinite(t)) t = lg.zBot + lg.nz * lg.benchH;
      z[i + nx * j] = Math.min(t, isFinite(fz) ? fz : Infinity);
    }
    return { x0: lg.x0, y0: lg.y0, cs: lg.cell, nx, ny, z };
  };
  // Marching-squares contours of a heightmap at bench elevations → design strings
  M.benchContours = function (hm, benchH, zFrom, zTo) {
    const out = [];
    for (let lv = zFrom; lv <= zTo; lv += benchH) {
      const segs = []; const Z = (i, j) => hm.z[i + hm.nx * j] - lv - 1e-4; const P = (i, j) => [hm.x0 + i * hm.cs, hm.y0 + j * hm.cs];
      for (let j = 0; j < hm.ny - 1; j++) for (let i = 0; i < hm.nx - 1; i++) {
        const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = c.map(([a, b]) => Z(a, b)), pts = [];
        for (let e = 0; e < 4; e++) { const a = v[e], b = v[(e + 1) % 4]; if ((a > 0) !== (b > 0)) { const f = a / (a - b), pa = P(...c[e]), pb = P(...c[(e + 1) % 4]); pts.push([pa[0] + (pb[0] - pa[0]) * f, pa[1] + (pb[1] - pa[1]) * f, lv]); } }
        if (pts.length === 2) segs.push(pts); else if (pts.length === 4) { segs.push([pts[0], pts[1]]); segs.push([pts[2], pts[3]]); }
      }
      const lines = TM.Surf.chain(segs).filter(l => l.length > 3);
      if (lines.length) out.push({ z: lv, lines });
    }
    return out;
  };
})(typeof window !== 'undefined' ? window.TM : globalThis.TM);
