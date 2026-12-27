/* TerraMind Studio — variography, block model, estimation (NN / IDW / Ordinary Kriging), classification, reporting. */
(function (TM) {
  'use strict';
  const E = TM.Est = {};
  // assay columns estimated together with the main one
  E.others = () => ((TM.P && TM.P.db && TM.P.db.fields) || []).filter(f => f !== TM.P.settings.gradeField);

  // ---------------------------------------------------------------- variogram models
  const sph = h => h >= 1 ? 1 : 1.5 * h - 0.5 * h * h * h;
  const expo = h => 1 - Math.exp(-3 * h);
  E.shape = { sph, exp: expo };
  // model: {nugget, sill (total), type, azi, dip, rake, ranges:[r1,r2,r3]}
  E.makeModel = function (m) {
    const metric = TM.anisoMetric(m.azi || 0, m.dip || 0, m.rake || 0, m.ranges[0], m.ranges[1], m.ranges[2]);
    const c1 = Math.max(m.sill - m.nugget, 1e-12), f = E.shape[m.type || 'sph'];
    const gamma = (dx, dy, dz) => { const h2 = metric(dx, dy, dz); if (h2 < 1e-12) return 0; return m.nugget + c1 * f(Math.sqrt(h2)); };
    const cov = (dx, dy, dz) => m.sill - gamma(dx, dy, dz);
    return { m, metric, gamma, cov, gammaH: h => h <= 0 ? 0 : m.nugget + c1 * f(h) };
  };

  // All composite pairs within maxD (cached per composite set) → typed arrays
  let PC = null;
  function pairs(comps, maxD, transform) {
    if (PC && PC.comps === comps && PC.maxD >= maxD && PC.tf === transform) return PC;
    const n = comps.length, v = comps.map(c => transform === 'log' ? Math.log(Math.max(c.g, 1e-3)) : c.g);
    let cap = 1 << 16, m = 0, DX = new Float32Array(cap), DY = new Float32Array(cap), DZ = new Float32Array(cap), DD = new Float32Array(cap), DV = new Float32Array(cap);
    const grow = () => { cap *= 2; const g = a => { const b = new Float32Array(cap); b.set(a); return b; }; DX = g(DX); DY = g(DY); DZ = g(DZ); DD = g(DD); DV = g(DV); };
    const order = comps.map((c, i) => i).sort((a, b) => comps[a].x - comps[b].x);
    for (let ii = 0; ii < n; ii++) { const i = order[ii], a = comps[i]; for (let jj = ii + 1; jj < n; jj++) { const j = order[jj], b = comps[j]; const dx = b.x - a.x; if (dx > maxD) break; const dy = b.y - a.y, dz = b.z - a.z; if (Math.abs(dy) > maxD || Math.abs(dz) > maxD) continue; const d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d < 1e-6 || d > maxD) continue; if (m >= cap) grow(); DX[m] = dx; DY[m] = dy; DZ[m] = dz; DD[m] = d; const q = v[i] - v[j]; DV[m] = q * q; m++; } }
    return PC = { comps, maxD, tf: transform, m, DX, DY, DZ, DD, DV };
  }
  // Experimental variogram along a direction (or omni when tolAng >= 90)
  E.experimental = function (comps, { azi = 0, dip = 0, tolAng = 22.5, band = 1e9, lag = 10, nLags = 12, transform = 'none' } = {}) {
    const u = [Math.sin(azi * TM.D2R) * Math.cos(dip * TM.D2R), Math.cos(azi * TM.D2R) * Math.cos(dip * TM.D2R), -Math.sin(dip * TM.D2R)];
    const ct = Math.cos(Math.min(tolAng, 90) * TM.D2R), omni = tolAng >= 90;
    const sum = new Float64Array(nLags), cnt = new Float64Array(nLags), dsum = new Float64Array(nLags); const maxD = lag * (nLags + 0.5);
    const P = pairs(comps, Math.max(maxD, 160), transform);
    for (let e = 0; e < P.m; e++) {
      const d = P.DD[e]; if (d > maxD) continue;
      if (!omni) { const p = (P.DX[e] * u[0] + P.DY[e] * u[1] + P.DZ[e] * u[2]) / d; if (Math.abs(p) < ct) continue; if (d * Math.sqrt(Math.max(0, 1 - p * p)) > band) continue; }
      const k = Math.round(d / lag) - 1; if (k < 0 || k >= nLags) continue; sum[k] += P.DV[e]; cnt[k]++; dsum[k] += d;
    }
    const out = []; for (let k = 0; k < nLags; k++) if (cnt[k] >= 10) out.push({ h: dsum[k] / cnt[k], g: sum[k] / cnt[k] / 2, n: cnt[k] }); return out;
  };
  // Fit nugget + one structure (range only if nugget/sill fixed)
  E.fit = function (exp, { sill, type = 'sph', fixNugget = null, fixSill = false } = {}) {
    if (!exp.length) return null; const hmax = exp[exp.length - 1].h; let best = null;
    const sills = fixSill ? [sill] : Array.from({ length: 21 }, (_, i) => sill * (0.6 + i * 0.05));
    for (const S of sills) {
      const c0s = fixNugget != null ? [fixNugget] : Array.from({ length: 26 }, (_, i) => S * i / 40);
      for (const c0 of c0s) for (let k = 1; k <= 60; k++) {
        const a = hmax * 1.3 * k / 60; let err = 0;
        for (const p of exp) { const g = p.h <= 0 ? 0 : c0 + (S - c0) * E.shape[type](p.h / a); err += p.n * (p.g - g) ** 2 / Math.max(g * g, 1e-9); }
        if (!best || err < best.err) best = { nugget: c0, range: a, sill: S, err };
      }
    }
    return best;
  };
  // Direction helpers. angles(u, v): azimuth, dip and rake that put the major axis on u and the semi-major on v
  E.angles = function (u, v) { const azi = (Math.atan2(u[0], u[1]) / TM.D2R + 360) % 360, dip = -Math.asin(TM.clamp(u[2], -1, 1)) / TM.D2R, a = azi * TM.D2R, h = [Math.cos(a), -Math.sin(a), 0], w0 = [u[1] * h[2] - u[2] * h[1], u[2] * h[0] - u[0] * h[2], u[0] * h[1] - u[1] * h[0]], dt = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; return { azi: +azi.toFixed(1), dip: +dip.toFixed(1), rake: +((Math.atan2(dt(v, w0), dt(v, h)) / TM.D2R + 180) % 180).toFixed(1) }; };
  // Best plane through points: strike (right-hand rule: dips to the right), dip, unit vectors along strike / down dip / normal (up), and how flat the cloud is (0 = a perfect plane)
  E.plane = function (pts) {
    const n = pts.length; if (n < 3) return null; const c = [0, 1, 2].map(k => pts.reduce((a, p) => a + p[k], 0) / n), C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const p of pts) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += (p[a] - c[a]) * (p[b] - c[b]) / n;
    const e = TM.eig3(C), o = [0, 1, 2].sort((a, b) => e.values[a] - e.values[b]); let N = [0, 1, 2].map(k => e.vectors[k][o[0]]); if (N[2] < 0) N = N.map(v => -v); const hz = Math.hypot(N[0], N[1]);
    const dd = hz > 1e-6 ? [N[0] / hz, N[1] / hz] : [1, 0], dip = Math.atan2(hz, N[2]), S_ = [-dd[1], dd[0], 0], D_ = [dd[0] * Math.cos(dip), dd[1] * Math.cos(dip), -Math.sin(dip)];
    return { c, n: N, s: S_, d: D_, strike: +((Math.atan2(S_[0], S_[1]) / TM.D2R + 360) % 360).toFixed(1), dip: +(dip / TM.D2R).toFixed(1), flat: Math.sqrt(Math.max(0, e.values[o[0]]) / Math.max(e.values[o[1]], 1e-9)) };
  };
  // Automatic 3D variography. The plane of the mineralisation comes first (given by the domain, or fitted to the high grades when they form a sheet); ranges are then searched inside that plane and
  // across it. Without a clear plane every direction is searched. A direction is accepted only with enough pairs, because the longest range among poorly sampled directions is usually noise.
  E.autoVariography = function (comps, opts = {}) {
    if (comps.length > 4000) { const k = comps.length / 4000; comps = Array.from({ length: 4000 }, (_, i) => comps[Math.floor(i * k)]); }
    const st = TM.stats(comps.map(c => c.g)); const sill = st.variance; const lag = opts.lag || 10, nLags = opts.nLags || 14, hMax = lag * nLags;
    const omni = E.experimental(comps, { tolAng: 90, lag, nLags }), fs_ = E.fit(omni, { sill }), fe_ = E.fit(omni, { sill, type: 'exp' }), type = opts.type || (fe_ && fs_ && fe_.err < fs_.err * 0.95 ? 'exp' : 'sph'), fo = type === 'exp' ? fe_ : fs_;
    if (!fo) throw new Error(TM.L('Not enough composite pairs for a variogram', 'عدد أزواج العينات غير كافٍ للتباين'));
    // nugget from the shortest distances available: pairs along the holes
    const close = E.experimental(comps, { tolAng: 90, lag: Math.max(1, (comps[0].len || 2)), nLags: 6 }), dh = close.length >= 3 ? E.fit(close, { sill, type }) : null;
    const nug = Math.min(dh ? dh.nugget : fo.nugget, 0.6 * fo.sill), sillF = fo.sill, warn = [];
    let plane = opts.plane || null; if (!plane && opts.plane !== false) { const cut = Math.max(st.mean + st.sd, st.sorted ? st.sorted[Math.floor(st.sorted.length * 0.85)] : 0), hg = comps.filter(c => c.g >= cut), byHole = new Map(); for (const c of hg) { const b = byHole.get(c.hole); if (!b || c.g > b.g) byHole.set(c.hole, c); } const p = E.plane([...byHole.values()].map(c => [c.x, c.y, c.z])); if (p && byHole.size >= 8 && p.flat < 0.3) plane = p; }
    const good = e => e.length >= 5 && e.reduce((a, q) => a + q.n, 0) >= 150, toAD = v => ({ azi: (Math.atan2(v[0], v[1]) / TM.D2R + 360) % 360, dip: -Math.asin(TM.clamp(v[2], -1, 1)) / TM.D2R }), dir = (v, tolAng, band, lg = lag) => E.experimental(comps, Object.assign(toAD(v), { tolAng, band: Math.max(band, lg * 1.2), lag: lg, nLags })), rng = e => { const f = good(e) ? E.fit(e, { sill: sillF, type, fixSill: true, fixNugget: nug }) : null; return f ? Math.min(f.range, hMax) : null; };
    const inPlane = (p, t) => [0, 1, 2].map(k => p.s[k] * Math.cos(t) + p.d[k] * Math.sin(t)), fan = []; let U, Vv, r1 = null, r2 = null;
    const search = p => { const R = []; for (let q = 0; q < 180; q += 15) { const v = inPlane(p, q * TM.D2R), e = dir(v, 22.5, 25); R.push({ q, v, e, r: rng(e) }); } return R; };
    if (plane) { const R = search(plane), best = R.filter(x => x.r != null).sort((a, b) => b.r - a.r)[0]; R.forEach(x => fan.push({ az: Math.round(toAD(x.v).azi), dip: Math.round(toAD(x.v).dip), range: x.r || 0, exp: x.e })); const g = best || R[0], perp = R.find(x => x.q === (g.q + 90) % 180); U = g.v; Vv = perp.v; r1 = g.r; r2 = perp.r; }
    else { let best = null; const cand = []; for (let az = 0; az < 360; az += 15) for (let dp = 0; dp <= 75; dp += 15) { if (!dp && az >= 180) continue; const a = az * TM.D2R, b = dp * TM.D2R, v = [Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), -Math.sin(b)], e = dir(v, 22.5, 25), r = rng(e); if (!dp) fan.push({ az, dip: 0, range: r || 0, exp: e }); if (r != null) cand.push({ v, r }); } cand.sort((a, b) => b.r - a.r); best = cand[0]; if (best) { U = best.v; r1 = best.r; const ax = E.angles(U, [0, 0, 1]); let b2 = null; for (let rk = 0; rk < 180; rk += 15) { const v = TM.anisoMetric(ax.azi, ax.dip, rk, 1, 1, 1).axes.v, r = rng(dir(v, 22.5, 20)); if (r != null && (!b2 || r > b2.r)) b2 = { v, r }; } Vv = b2 ? b2.v : TM.anisoMetric(ax.azi, ax.dip, 0, 1, 1, 1).axes.v; r2 = b2 && b2.r; } else { U = [0, 1, 0]; Vv = [1, 0, 0]; } }
    const fall = Math.min(fo.range, hMax); if (r1 == null) { r1 = fall; warn.push(TM.L('Too few pairs in any single direction: the all-direction range was used.', 'الأزواج قليلة في كل اتجاه منفرد: استُخدم مدى كل الاتجاهات.')); } if (r2 == null) r2 = r1; { const h0 = Math.min(omni[0].h * 1.5, r1); /* a range shorter than the closest pairs cannot be seen, only a lack of data */ if (r2 < h0) { r2 = h0; warn.push(TM.L('The cross direction has no range that can be read from this drill spacing; the shortest readable distance was used.', 'لا يمكن قراءة مدى في الاتجاه العرضي بهذا التباعد؛ استُخدمت أقصر مسافة مقروءة.')); } } if (r2 > r1) { [r1, r2] = [r2, r1]; [U, Vv] = [Vv, U.map(x => -x)]; }
    const Wv = [U[1] * Vv[2] - U[2] * Vv[1], U[2] * Vv[0] - U[0] * Vv[2], U[0] * Vv[1] - U[1] * Vv[0]], semi = dir(Vv, 22.5, 25), minor = dir(Wv, 25, 15, Math.max(1, (comps[0].len || 2))), fm = minor.length >= 3 ? E.fit(minor, { sill: sillF, type, fixSill: true, fixNugget: nug }) : null; const r3 = Math.min(fm ? fm.range : r2 / 3, r2), ang = E.angles(U, Vv);
    return { model: Object.assign({ type, nugget: +nug.toFixed(4), sill: +sillF.toFixed(4) }, ang, { ranges: [Math.round(r1), Math.round(Math.max(r2, 5)), Math.max(3, Math.round(r3))] }), plane: plane ? { strike: plane.strike, dip: plane.dip } : null, warn, omni, fan, semi, minor, stats: st };
  };

  // ---------------------------------------------------------------- block model
  E.define = function ({ x0, y0, z0, nx, ny, nz, dx, dy, dz }) {
    const N = nx * ny * nz;
    return { def: { x0, y0, z0, nx, ny, nz, dx, dy, dz }, N, grade: new Float32Array(N).fill(NaN), kv: new Float32Array(N).fill(NaN), ns: new Uint8Array(N), nh: new Uint8Array(N), dist: new Float32Array(N).fill(NaN), cls: new Uint8Array(N), frac: new Uint8Array(N), dom: new Uint8Array(N), pass: new Uint8Array(N), sor: new Float32Array(N).fill(NaN) };
  };
  E.autoDefine = function (comps, { dx = 5, dy = 5, dz = 5, pad = 30 } = {}) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const c of comps) { x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z); }
    for (const c of TM.P.db.collars) z1 = Math.max(z1, c.z);
    x0 = Math.floor((x0 - pad) / dx) * dx; y0 = Math.floor((y0 - pad) / dy) * dy; z0 = Math.floor((z0 - pad) / dz) * dz;
    return { x0, y0, z0, dx, dy, dz, nx: Math.ceil((x1 + pad - x0) / dx), ny: Math.ceil((y1 + pad - y0) / dy), nz: Math.ceil((z1 + 5 - z0) / dz) };
  };
  E.center = (def, i, j, k) => [def.x0 + (i + .5) * def.dx, def.y0 + (j + .5) * def.dy, def.z0 + (k + .5) * def.dz];
  E.idx = (def, i, j, k) => i + def.nx * (j + def.ny * k);

  // Topography fraction and domain flags. sub > 1 → boundary blocks are split into sub×sub×sub sub-blocks: the block's
  // volume factor (frac) is the share of sub-blocks that lie inside the domain solid and below topography (partial-block tonnage).
  E.prepare = function (bm, domainSolid, { sub = 1 } = {}) {
    const d = bm.def, n = domainSolid && sub > 1 ? sub : 1; bm.sub = n; let split = 0;
    for (let j = 0; j < d.ny; j++) for (let i = 0; i < d.nx; i++) {
      const cx = d.x0 + (i + .5) * d.dx, cy = d.y0 + (j + .5) * d.dy; let top = TM.topoZ(cx, cy); if (!isFinite(top)) top = Infinity;
      const zs = domainSolid ? TM.Solid.columnCrossings(domainSolid, cx, cy) : null;
      let subs = null;
      if (n > 1) { subs = []; for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) { const x = d.x0 + (i + (a + .5) / n) * d.dx, y = d.y0 + (j + (b + .5) / n) * d.dy; let t = TM.topoZ(x, y); if (!isFinite(t)) t = top; subs.push({ zs: TM.Solid.columnCrossings(domainSolid, x, y), top: t }); } if (subs.every(q => !q.zs.length) && !zs.length) subs = null; }
      for (let k = 0; k < d.nz; k++) {
        const zb = d.z0 + k * d.dz, f = TM.clamp((top - zb) / d.dz, 0, 1), id = E.idx(d, i, j, k);
        if (subs) {
          let v = 0; for (const q of subs) { const lim = Math.min(zb + d.dz, q.top), e = q.zs.length & 1; for (let c = e; c + 1 < q.zs.length; c += 2) v += Math.max(0, Math.min(lim, q.zs[c + 1]) - Math.max(zb, q.zs[c])); } // exact length of every sub-column inside the solid and below the ground: thin layers keep their volume
          const vf = v / (n * n * d.dz); bm.frac[id] = Math.round(vf * 255); bm.dom[id] = vf > 0 && bm.frac[id] > 0 ? 1 : 0; if (vf > 0 && vf < 1) split++;
        } else { bm.frac[id] = Math.round(f * 255); bm.dom[id] = f > 0 && (!zs || TM.Solid.insideFromCrossings(zs, zb + d.dz / 2)) ? 1 : 0; }
      }
    }
    bm.subSplit = split; return split;
  };

  // ---------------------------------------------------------------- faults: planes fitted to a string or surface; hard/soft search boundaries
  E.faultPlane = function (pts) {
    const n = pts.length; let cx = 0, cy = 0, cz = 0; for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; } cx /= n; cy /= n; cz /= n;
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const p of pts) { const v = [p[0] - cx, p[1] - cy, p[2] - cz]; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += v[a] * v[b]; }
    const e = TM.eig3(C); let m = 0; for (let k = 1; k < 3; k++) if (e.values[k] < e.values[m]) m = k; let nv = [e.vectors[0][m], e.vectors[1][m], e.vectors[2][m]]; if (nv[2] < 0) nv = nv.map(v => -v);
    const dip = Math.acos(Math.min(1, Math.abs(nv[2]))) / TM.D2R, dipDir = ((Math.atan2(nv[0], nv[1]) / TM.D2R) + 360) % 360;
    return { c: [cx, cy, cz], n: nv, dip: +dip.toFixed(1), dipDir: +dipDir.toFixed(1) };
  };
  E.faultSide = (f, x, y, z) => (x - f.plane.c[0]) * f.plane.n[0] + (y - f.plane.c[1]) * f.plane.n[1] + (z - f.plane.c[2]) * f.plane.n[2] >= 0 ? 1 : 0;
  E.faultBits = (faults, x, y, z) => { let b = 0; faults.forEach((f, i) => { if (E.faultSide(f, x, y, z)) b |= 1 << i; }); return b; };

  // Neighbour search (anisotropic ellipsoid, max per hole)
  function buildHash(pts, R) { const m = new Map(); const key = (a, b, c) => (a + 2048) + (b + 2048) * 4096 + (c + 2048) * 16777216; pts.forEach((p, i) => { const k = key(Math.floor(p.x / R), Math.floor(p.y / R), Math.floor(p.z / R)); let a = m.get(k); if (!a) m.set(k, a = []); a.push(i); }); return { m, key, R }; }
  function neighbours(H, pts, x, y, z, metric, maxS, maxPerHole, adj, lim = 1) {
    const R = H.R, hx = Math.floor(x / R), hy = Math.floor(y / R), hz = Math.floor(z / R), cand = [];
    for (let a = hx - 1; a <= hx + 1; a++) for (let b = hy - 1; b <= hy + 1; b++) for (let c = hz - 1; c <= hz + 1; c++) {
      const arr = H.m.get(H.key(a, b, c)); if (!arr) continue;
      for (const q of arr) { const p = pts[q]; let d2 = metric(p.x - x, p.y - y, p.z - z); if (adj) { const f = adj(q); if (!f) continue; d2 *= f; } if (d2 <= lim) cand.push([d2, q]); }
    }
    cand.sort((a, b) => a[0] - b[0]);
    if (!maxPerHole) return cand.slice(0, maxS);
    const per = new Map(), out = [];
    for (const c of cand) { const h = pts[c[1]].hole; const k = per.get(h) || 0; if (k >= maxPerHole) continue; per.set(h, k + 1); out.push(c); if (out.length >= maxS) break; }
    return out;
  }

  // Main estimation. params: {method:'ok'|'idw'|'nn', power, search:{azi,dip,rake,ranges}, minS, maxS, maxPerHole, model, disc:2}
  E.estimate = async function (bm, comps, params, onProgress) {
    const d = bm.def, sr = params.search; const metric = TM.anisoMetric(sr.azi, sr.dip, sr.rake || 0, sr.ranges[0], sr.ranges[1], sr.ranges[2]);
    const passes = params.passes && params.passes.length ? params.passes : [1]; const H = buildHash(comps, Math.max(...sr.ranges) * Math.max(...passes)); const vm = params.method === 'ok' ? E.makeModel(params.model) : null;
    const minS = params.minS || 4, maxS = params.maxS || 16, mph = params.maxPerHole || 0, p = params.power || 2;
    // block discretisation offsets
    const nd = params.method === 'ok' ? (params.disc || 2) : 1; const off = [];
    for (let a = 0; a < nd; a++) for (let b = 0; b < nd; b++) for (let c = 0; c < nd; c++) off.push([((a + .5) / nd - .5) * d.dx, ((b + .5) / nd - .5) * d.dy, ((c + .5) / nd - .5) * d.dz]);
    let cbar = 0; if (vm) { for (const u of off) for (const w of off) cbar += vm.cov(u[0] - w[0], u[1] - w[1], u[2] - w[2]); cbar /= off.length * off.length; }
    const N = bm.N; let done = 0;
    // faults: hard boundary → samples across the fault are excluded; soft → allowed within a reduced search (distance × √softFactor)
    const faults = (params.faults || []).slice(0, 30), hardM = faults.reduce((a, f, i) => f.boundary === 'hard' ? a | (1 << i) : a, 0), softM = faults.reduce((a, f, i) => f.boundary === 'soft' ? a | (1 << i) : a, 0), softF = params.softFactor || 4;
    const cBits = faults.length ? Int32Array.from(comps, c => E.faultBits(faults, c.x, c.y, c.z)) : null; let bBits = 0;
    const adj = faults.length ? q => { const df = cBits[q] ^ bBits; return df & hardM ? 0 : df & softM ? softF : 1; } : null;
    bm.grade.fill(NaN); bm.kv.fill(NaN); bm.ns.fill(0); bm.nh.fill(0); bm.dist.fill(NaN); if (bm.pass) bm.pass.fill(0); if (bm.sor) bm.sor.fill(NaN);
    // the other assays use the weights of the main one, so sums and ratios between them are kept; a missing value is skipped and the rest re-scaled
    const fl = comps.length && comps[0].q ? E.others().slice(0, comps[0].q.length) : [], at = fl.map(() => new Float32Array(N).fill(NaN)); bm.attrs = {}; fl.forEach((f, k) => { bm.attrs[f] = at[k]; }); const spread = (id, nb, w) => { for (let k = 0; k < fl.length; k++) { let a = 0, b = 0, lo = Infinity, hi = -Infinity; for (let r = 0; r < nb.length; r++) { const v = comps[nb[r][1]].q[k]; if (!isFinite(v)) continue; a += w[r] * v; b += w[r]; if (v < lo) lo = v; if (v > hi) hi = v; } if (Math.abs(b) > 0.05) at[k][id] = TM.clamp(a / b, lo, hi); } };
    await TM.chunked(N, id => {
      if (!bm.dom[id]) return;
      const i = id % d.nx, j = Math.floor(id / d.nx) % d.ny, k = Math.floor(id / (d.nx * d.ny)); const [x, y, z] = E.center(d, i, j, k);
      if (adj) bBits = E.faultBits(faults, x, y, z); let nb = [], ps = 0; for (; ps < passes.length; ps++) { nb = neighbours(H, comps, x, y, z, metric, maxS, mph, adj, passes[ps] * passes[ps]); if (nb.length >= (ps ? Math.max(2, minS >> 1) : minS)) break; } if (ps === passes.length) return; if (bm.pass) bm.pass[id] = ps + 1;
      const holes = new Set(); let ds = 0; for (const c of nb) { const s = comps[c[1]]; holes.add(s.hole); ds += Math.hypot(s.x - x, s.y - y, s.z - z); }
      bm.ns[id] = nb.length; bm.nh[id] = Math.min(255, holes.size); bm.dist[id] = ds / nb.length;
      if (params.method === 'nn') { bm.grade[id] = comps[nb[0][1]].g; spread(id, nb, nb.map((_, r) => r ? 0 : 1)); done++; return; }
      if (params.method === 'idw') { let sw = 0, sg = 0; const ws = []; for (const c of nb) { const w = 1 / Math.pow(Math.max(Math.sqrt(c[0]) * sr.ranges[0], 0.5), p); ws.push(w); sw += w; sg += w * comps[c[1]].g; } bm.grade[id] = sg / sw; spread(id, nb, ws); done++; return; }
      // ordinary block kriging
      const n = nb.length, A = [], b = new Float64Array(n + 1);
      for (let r = 0; r < n; r++) { const si = comps[nb[r][1]]; const row = new Float64Array(n + 1); for (let c = 0; c < n; c++) { const sj = comps[nb[c][1]]; row[c] = vm.cov(si.x - sj.x, si.y - sj.y, si.z - sj.z); } row[n] = 1; A.push(row); let cv = 0; for (const o of off) cv += vm.cov(si.x - x - o[0], si.y - y - o[1], si.z - z - o[2]); b[r] = cv / off.length; }
      const last = new Float64Array(n + 1); for (let c = 0; c < n; c++) last[c] = 1; A.push(last); b[n] = 1;
      const rhs = b.slice(); const w = TM.solve(A, b); if (!w) return;
      let g = 0, kv = cbar; for (let r = 0; r < n; r++) { g += w[r] * comps[nb[r][1]].g; kv -= w[r] * rhs[r]; } kv -= w[n]; if (bm.sor) { const bv = cbar; bm.sor[id] = TM.clamp((bv - kv + Math.abs(w[n])) / Math.max(bv - kv + 2 * Math.abs(w[n]), 1e-9), 0, 1); }
      bm.grade[id] = Math.max(0, g); if (fl.length) spread(id, nb, w); bm.kv[id] = Math.max(0, kv); done++;
    }, onProgress, 3000);
    bm.method = params.method; bm.params = JSON.parse(JSON.stringify(Object.assign({}, params, { faults: faults.map(f => ({ name: f.name, boundary: f.boundary })) }))); bm.estimated = done; bm.created = new Date().toISOString();
    return done;
  };

  // Expected error of the metal grade of one quarter's and one year's ore around every block (90 % confidence, % of the mean grade): kriging variance of a panel of that tonnage lying in the plane of the
  // deposit. `thick` is its thickness; `ore` the tonnes mined per year.
  // yearShare: error of a year ÷ error of a quarter at the drill spacing of the deposit (from the spacing study).
  E.panelError = async function (bm, all, params, { ore, thick, dens, mean, scale = 1, yearShare = 0.6 }, onProgress) {
    // a panel spans the full thickness, so each hole counts with three samples spread over its whole intercept, not with the three nearest to the block
    // Positions across the deposit are counted from the middle of the intercept, so bends of the vein do not look like distance.
    const per = new Map(); all.forEach(c => (per.get(c.hole) || per.set(c.hole, []).get(c.hole)).push(c)); const comps = [], fr = TM.anisoMetric(params.search.azi, params.search.dip, params.search.rake || 0, 1, 1, 1).axes, flat = (x, y, z, w) => { const p = x * fr.u[0] + y * fr.u[1] + z * fr.u[2], q = x * fr.v[0] + y * fr.v[1] + z * fr.v[2]; return [0, 1, 2].map(k => fr.u[k] * p + fr.v[k] * q + fr.w[k] * w); }; per.forEach(a => { a.sort((p, q) => p.from - q.from); const k = Math.min(3, a.length); for (let i = 0; i < k; i++) { const c = a[Math.floor((i + .5) * a.length / k)], p = flat(c.x, c.y, c.z, ((i + .5) / k - .5) * thick); comps.push({ x: p[0], y: p[1], z: p[2], g: c.g, hole: c.hole }); } });
    const d = bm.def, sr = params.search, ps = Math.max(...(params.passes || [1])), metric = TM.anisoMetric(sr.azi, sr.dip, sr.rake || 0, sr.ranges[0], sr.ranges[1], sr.ranges[2]), ax = metric.axes, H = buildHash(comps, Math.max(...sr.ranges) * ps), vm = E.makeModel(params.model), out = new Float32Array(bm.N).fill(NaN);
    const pan = [4].map(q => { const L = Math.sqrt(ore / q / dens / Math.max(thick, 1)), pts = [], K = 6; for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) { const p = ((a + .5) / K - .5) * L, r = ((b + .5) / K - .5) * L, w = ((a + b) % 2 - .5) * thick / 2; pts.push([0, 1, 2].map(k => ax.u[k] * p + ax.v[k] * r + ax.w[k] * w)); } let cb = 0; for (const u of pts) for (const v of pts) cb += u === v ? vm.cov(...[0, 1, 2].map(k => ax.u[k] * L / K / 2.6)) : vm.cov(u[0] - v[0], u[1] - v[1], u[2] - v[2]); return { pts, cb: cb / pts.length ** 2, L }; });
    const lay = Math.abs(fr.w[2]) > 0.95, memo = lay ? new Float32Array(d.nx * d.ny).fill(NaN) : null; // flat layer: one answer per column
    await TM.chunked(bm.N, id => { if (!isFinite(bm.grade[id])) return; if (lay && !isNaN(memo[id % (d.nx * d.ny)])) { out[id] = memo[id % (d.nx * d.ny)]; return; } const [x, y, z] = flat(...E.center(d, id % d.nx, Math.floor(id / d.nx) % d.ny, Math.floor(id / (d.nx * d.ny))), 0);
      pan.forEach(p => { const src = comps, nb = neighbours(H, src, x, y, z, metric, 60, 0, null, ps * ps), n = nb.length; if (n < 2) return; const A = [], b = new Float64Array(n + 1); for (let r = 0; r < n; r++) { const si = src[nb[r][1]], row = new Float64Array(n + 1); for (let c = 0; c < n; c++) { const sj = src[nb[c][1]]; row[c] = vm.cov(si.x - sj.x, si.y - sj.y, si.z - sj.z); } row[n] = 1; A.push(row); let c = 0; for (const o of p.pts) c += vm.cov(si.x - x - o[0], si.y - y - o[1], si.z - z - o[2]); b[r] = c / p.pts.length; } A.push(Float64Array.from({ length: n + 1 }, (_, k) => k < n ? 1 : 0)); b[n] = 1; const rhs = b.slice(), w = TM.solve(A, b); if (!w) return; let kv = p.cb - w[n]; for (let r = 0; r < n; r++) kv -= w[r] * rhs[r]; out[id] = scale * 164.5 * Math.sqrt(Math.max(0, kv)) / mean; if (lay) memo[id % (d.nx * d.ny)] = out[id]; });
    }, onProgress, 400);
    bm.errQ = out; bm.errY = out.map(v => v * yearShare); return pan[0].L;
  };
  // Resource classification (JORC-style categories). mode 'error': Measured when one quarter of ore is known within ±15 % at 90 % confidence, Indicated when one year is; mode 'distance': by sample distance and holes
  E.classify = function (bm, rules) {
    const r1 = bm.params && bm.params.model ? bm.params.model.ranges[0] : (bm.params ? bm.params.search.ranges[0] : 60);
    const r = Object.assign({ mDist: Math.round(r1 / 3), mHoles: 4, mSamples: 8, iDist: Math.round(r1 * 2 / 3), iHoles: 3 }, rules || bm.classRules || {}); bm.classRules = r; const byErr = bm.errQ && r.mode !== 'distance', lim = r.target > 0 ? r.target : 15; r.mode = byErr ? 'error' : 'distance'; r.target = lim;
    const cnt = [0, 0, 0, 0];
    for (let id = 0; id < bm.N; id++) {
      if (!isFinite(bm.grade[id])) { bm.cls[id] = 0; continue; }
      if (byErr) { bm.cls[id] = bm.errQ[id] <= lim ? 1 : bm.errY[id] <= lim ? 2 : 3; if (bm.pass[id] > 1) bm.cls[id] = 3; cnt[bm.cls[id]]++; continue; }
      const d = bm.dist[id], h = bm.nh[id], s = bm.ns[id], p1 = !bm.pass || bm.pass[id] <= 1; // blocks found only by the wider search passes stay Inferred
      bm.cls[id] = (p1 && d <= r.mDist && h >= r.mHoles && s >= r.mSamples) ? 1 : (p1 && d <= r.iDist && h >= r.iHoles) ? 2 : 3; cnt[bm.cls[id]]++;
    }
    return cnt;
  };
  E.CLASS = [null, { en: 'Measured', ar: 'مقاس', c: '#10B981' }, { en: 'Indicated', ar: 'مؤشر', c: '#3B82F6' }, { en: 'Inferred', ar: 'مستنتج', c: '#F59E0B' }];

  // Density of ordinary rock at a point: weathered value down to oxDepth below the surface, fresh below it
  E.rockDens = (x, y, z, s = TM.P.settings) => { if (!(s.densOx > 0 && s.oxDepth > 0)) return s.density; const t = TM.topoZ(x, y); return isFinite(t) && t - z < s.oxDepth ? s.densOx : s.density; };
  E.blockTonnes = (bm, id) => bm.def.dx * bm.def.dy * bm.def.dz * (bm.frac[id] / 255) * (bm.dens && bm.dens[id] > 0 ? bm.dens[id] : TM.P.settings.density);
  // Grade-tonnage report: optional mask (Uint8Array) and class filter
  E.report = function (bm, cutoff, { mask, cls } = {}) {
    let t = 0, m = 0, n = 0;
    for (let id = 0; id < bm.N; id++) { const g = bm.grade[id]; if (!(g >= cutoff)) continue; if (mask && !mask[id]) continue; if (cls && !cls.includes(bm.cls[id])) continue; const tt = E.blockTonnes(bm, id); t += tt; m += tt * g; n++; }
    return { tonnes: t, grade: t ? m / t : 0, metal: m, oz: m / 31.1035, blocks: n };
  };
  E.gtCurve = function (bm, opts = {}, cuts) { cuts = cuts || Array.from({ length: 61 }, (_, i) => +(i * 0.05).toFixed(2)); return cuts.map(c => Object.assign({ cutoff: c }, E.report(bm, c, opts))); };

  // Leave-one-hole-out: every composite is estimated from the other holes only, with the same model and search
  E.crossValidate = function (comps, params, maxN = 600) {
    const sr = params.search, metric = TM.anisoMetric(sr.azi, sr.dip, sr.rake || 0, sr.ranges[0], sr.ranges[1], sr.ranges[2]), vm = E.makeModel(params.model), H = buildHash(comps, Math.max(...sr.ranges)), step = Math.max(1, comps.length / maxN), out = { ok: [], idw: [], nn: [], obs: [] }, zz = [], maxS = params.maxS || 16, mph = params.maxPerHole || 0;
    for (let q = 0; q < comps.length; q += step) { const c = comps[Math.floor(q)], nb = neighbours(H, comps, c.x, c.y, c.z, metric, maxS, mph, i => comps[i].hole === c.hole ? 0 : 1); if (nb.length < (params.minS || 4)) continue; const n = nb.length, A = [], b = new Float64Array(n + 1); for (let r = 0; r < n; r++) { const si = comps[nb[r][1]], row = new Float64Array(n + 1); for (let k = 0; k < n; k++) { const sj = comps[nb[k][1]]; row[k] = vm.cov(si.x - sj.x, si.y - sj.y, si.z - sj.z); } row[n] = 1; A.push(row); b[r] = vm.cov(si.x - c.x, si.y - c.y, si.z - c.z); } A.push(Float64Array.from({ length: n + 1 }, (_, k) => k < n ? 1 : 0)); b[n] = 1; const rh = b.slice(), w = TM.solve(A, b); if (!w) continue; let g = 0, sw = 0, sg = 0, kv = params.model.sill - w[n]; for (let r = 0; r < n; r++) kv -= w[r] * rh[r]; nb.forEach((k, r) => { g += w[r] * comps[k[1]].g; const iw = 1 / Math.max(k[0], 1e-6); sw += iw; sg += iw * comps[k[1]].g; }); out.ok.push(Math.max(0, g)); zz.push((g - c.g) ** 2 / Math.max(kv, 1e-6)); out.idw.push(sg / sw); out.nn.push(comps[nb[0][1]].g); out.obs.push(c.g); }
    const score = e => { const n = e.length, o = out.obs, me = e.reduce((a, v) => a + v, 0) / n, mo = o.reduce((a, v) => a + v, 0) / n; let se = 0, xy = 0, xx = 0, yy = 0; for (let i = 0; i < n; i++) { se += (e[i] - o[i]) ** 2; xy += (e[i] - me) * (o[i] - mo); xx += (e[i] - me) ** 2; yy += (o[i] - mo) ** 2; } return { bias: mo ? me / mo - 1 : 0, rmse: Math.sqrt(se / n), r: xy / Math.sqrt(xx * yy || 1), slope: xx ? xy / xx : 0 }; };
    return out.obs.length < 10 ? { n: out.obs.length } : { n: out.obs.length, msdr: zz.reduce((a, v) => a + v, 0) / zz.length, ok: score(out.ok), idw: score(out.idw), nn: score(out.nn), points: out.obs.map((o, i) => [out.ok[i], o]) };
  };
  E.validateBM = function (bm, comps) {
    // global mean comparison + swath plot along X
    const est = []; for (let id = 0; id < bm.N; id++) if (isFinite(bm.grade[id])) est.push(bm.grade[id]);
    const cs = TM.stats(comps.map(c => c.g)), bs = TM.stats(est); const d = bm.def; const nb = 12; const w = d.nx * d.dx / nb;
    const sw = Array.from({ length: nb }, (_, k) => ({ x: d.x0 + (k + .5) * w, cs: 0, cn: 0, bs: 0, bn: 0 }));
    for (const c of comps) { const k = Math.floor((c.x - d.x0) / w); if (k >= 0 && k < nb) { sw[k].cs += c.g; sw[k].cn++; } }
    for (let id = 0; id < bm.N; id++) { if (!isFinite(bm.grade[id])) continue; const i = id % d.nx; const k = Math.floor(i * d.dx / w); if (k >= 0 && k < nb) { sw[k].bs += bm.grade[id]; sw[k].bn++; } }
    return { comps: cs, blocks: bs, swath: sw.map(s => ({ x: s.x, comp: s.cn ? s.cs / s.cn : null, block: s.bn ? s.bs / s.bn : null, n: s.cn })) };
  };
})(typeof window !== 'undefined' ? window.TM : globalThis.TM);
