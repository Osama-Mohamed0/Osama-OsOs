/* TerraMind Studio — blast movement: rock blocks thrown hole by hole, falling into a volume-conserving muckpile.
   Each hole breaks its own burden × spacing × bench prism into equal blocks. A block leaves at its hole's firing time with the speed given by the share of
   explosive energy that becomes motion, flies without drag, stops on standing rock, ground or muck, then rolls until the slope is stable.
   A block is a parcel of rock used for the calculation, not a fragment. Indicative until calibrated against a surveyed muckpile. */
(function (TM) {
  'use strict';
  const S = TM.BlastSim = {}, M = TM.BlastModels, L = (e, a) => TM.L ? TM.L(e, a) : e, DT = 0.02, EVERY = 2;
  S.FPS = 1 / (DT * EVERY);

  // Throw direction per hole: away from later-firing rock, perpendicular to the firing contours (least-squares gradient of the delays around the hole)
  S.directions = function (rec, F) {
    const hs = rec.holes, p = rec.params, R = 2.2 * Math.max(+p.burden, +p.spacing), cell = new Map(), key = (i, j) => i * 100003 + j; hs.forEach((h, i) => { const k = key(Math.floor(h.x / R), Math.floor(h.y / R)); (cell.get(k) || cell.set(k, []).get(k)).push(i); });
    return hs.map(h => { let n = 0, sx = 0, sy = 0, st = 0, xx = 0, xy = 0, yy = 0, xt = 0, yt = 0; const a = Math.floor(h.x / R), b = Math.floor(h.y / R);
      for (let i = a - 1; i <= a + 1; i++) for (let j = b - 1; j <= b + 1; j++) for (const k of cell.get(key(i, j)) || []) { const q = hs[k], dx = q.x - h.x, dy = q.y - h.y; if (dx * dx + dy * dy > R * R) continue; n++; sx += dx; sy += dy; st += q.delay; xx += dx * dx; xy += dx * dy; yy += dy * dy; xt += dx * q.delay; yt += dy * q.delay; }
      const A = xx - sx * sx / n, C = yy - sy * sy / n, Bb = xy - sx * sy / n, P = xt - sx * st / n, Q = yt - sy * st / n, det = A * C - Bb * Bb; if (n < 3 || det < 1e-6 * (A + C) * (A + C) || !(A + C > 0)) return F.n; const gx = (P * C - Q * Bb) / det, gy = (Q * A - P * Bb) / det, g = Math.hypot(gx, gy); return g < 1e-3 ? F.n : [-gx / g, -gy / g]; });
  };
  S.speed = (Q, V, rho, rws, eta) => Math.sqrt(2 * (eta / 100) * M.ANFO_MJ * 1e6 * (rws / 100) * Q / (rho * 1000 * V)); // m/s

  // o: {eta, maxBlocks, frames (store the motion for playback), surface (also store the ground + muck surface per frame, for the video)}
  S.run = function (rec, site, o = {}) {
    rec = TM.Blast.production(rec); // wall holes come after the production holes, so indices stay valid for the full list
    if (rec.kind !== 'bench') return { refused: L('Rock movement is simulated for bench blasts only.', 'حركة الصخر تُحاكى لتفجيرات المصاطب فقط.') };
    site = site || TM.BlastSafety.site(); const p = rec.params, mv = site.move, eta = o.eta || +mv.eta, swell = +mv.swell, F = TM.BlastSafety.frame(rec), T = TM.BlastSafety.terrain(rec), hs = rec.holes, N = hs.length;
    if (!(eta > 0 && eta <= 100) || !(swell >= 1 && swell < 2) || !(+mv.repose > 10 && +mv.repose < 60)) return { refused: L('Check the movement inputs: energy share 0–100 %, swell 1–2, repose 10–60°.', 'راجع مدخلات الحركة: نسبة الطاقة 0–100%، الانتفاش 1–2، زاوية الاستقرار 10–60°.') };
    const Bd = +p.burden, Sp = +p.spacing, H = +p.benchH, V = Bd * Sp * H, rho = +site.frag.density || +p.density || TM.P.settings.density; if (!N) return { refused: L('No holes.', 'لا توجد ثقوب.') };
    // equal blocks per hole, near-cubic
    const slope = Math.tan(+mv.repose * Math.PI / 180), vbMax = 0.5 * slope * Math.min(Sp / 2, Bd) * (Sp / 2) * Bd / swell; // coarser than this, one block would exceed the stable step and the pile would creep
    let per = Math.max(8, Math.min(120, Math.floor((o.maxBlocks || 12000) / N))), nb, ns, nh; for (; ; per = Math.ceil(per * 1.1)) { const side = Math.cbrt(V / per); nb = Math.max(1, Math.round(Bd / side)); ns = Math.max(1, Math.round(Sp / side)); nh = Math.max(1, Math.round(H / side)); if (V / (nb * ns * nh) <= vbMax) break; }
    const K = nb * ns * nh, vb = V / K, n = N * K;
    const rwsOf = h => TM.Blast.holeRws(h, M.RWS, +site.frag.rws); for (const h of hs) if (h.charge > 0 && !rwsOf(h)) return { refused: L(`Enter the relative weight strength (RWS, ANFO = 100) of ${TM.Blast.noRws(h, M.RWS)} from its data sheet.`, `أدخل القوة الوزنية النسبية (RWS، ‏ANFO = 100) لـ ${TM.Blast.noRws(h, M.RWS)} من نشرة المنتج.`) };
    // local grid: u along the rows, w toward the free face
    const U = h => (h.x - F.c[0]) * F.u[0] + (h.y - F.c[1]) * F.u[1], W = h => (h.x - F.c[0]) * F.n[0] + (h.y - F.c[1]) * F.n[1], hu = hs.map(U), shift = TM.BlastSafety.prismShift(rec), hw = hs.map(h => W(h) + shift); let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity; for (let i = 0; i < N; i++) { u0 = Math.min(u0, hu[i]); u1 = Math.max(u1, hu[i]); w0 = Math.min(w0, hw[i]); w1 = Math.max(w1, hw[i]); }
    const vh = hs.map(h => h.charge > 0 ? S.speed(h.charge, V, rho, rwsOf(h), eta) : 0), vmax = Math.max(...vh) * (1 + M.MOVE.jitter), throwMax = Math.min(250, vmax * vmax / M.G + vmax * Math.sqrt(2 * H / M.G) + H * swell * 3);
    // ground cells are wide enough for one block to add less than half the stable step between neighbours; otherwise the pile would creep outwards for ever
    const bu = Sp / ns, bw = Bd / nb, cu = Sp / 2, cw = vb * swell / (cu * Bd / 2) <= 0.5 * slope * Math.min(cu, Bd / 2) ? Bd / 2 : Bd, gs = 2, gb = Math.round(Bd / cw), padS = Math.min(throwMax, 60) + H * 2, gu0 = u0 - Sp / 2 - padS, gw0 = w0 - Bd / 2 - H * 2, nu = Math.ceil((u1 + Sp / 2 + padS - gu0) / cu) + 1, nw = Math.ceil((w1 + Bd / 2 + throwMax + H * 2 - gw0) / cw) + 1, nc = nu * nw, dz = vb * swell / (cu * cw);
    const solid = new Float32Array(nc), stack = new Uint16Array(nc), owner = new Int32Array(nc).fill(-1), cellOf = (u, w) => { let i = Math.floor((u - gu0) / cu), j = Math.floor((w - gw0) / cw); i = i < 0 ? 0 : i >= nu ? nu - 1 : i; j = j < 0 ? 0 : j >= nw ? nw - 1 : j; return i + nu * j; };
    const D = S.directions(rec, F), top = F.c[2], floorAt = hs.map(h => h.z - H), rnd = TM.rng(4711);
    // which hole owns each cell (a cell belongs to the prism it lies in), and the front edge of the blast in every column
    const front = new Float32Array(nu).fill(-Infinity); const own = (q, i, j) => { owner[i + nu * j] = q; };
    for (let q = 0; q < N; q++) { const i0 = Math.floor((hu[q] - Sp / 2 - gu0) / cu + 0.5), j0 = Math.floor((hw[q] - Bd / 2 - gw0) / cw + 0.5); for (let j = j0; j < j0 + gb; j++) for (let i = i0; i < i0 + gs; i++) if (i >= 0 && j >= 0 && i < nu && j < nw) own(q, i, j); for (let i = Math.max(0, i0); i < Math.min(nu, i0 + gs); i++) front[i] = Math.max(front[i], hw[q] + Bd / 2); }
    { let last = -Infinity; const l = Float32Array.from(front), r = Float32Array.from(front); for (let i = 0; i < nu; i++) { if (l[i] > -Infinity) last = l[i]; l[i] = last; } last = -Infinity; for (let i = nu - 1; i >= 0; i--) { if (r[i] > -Infinity) last = r[i]; r[i] = last; } for (let i = 0; i < nu; i++) if (front[i] === -Infinity) front[i] = l[i] > -Infinity ? l[i] : r[i]; }
    // surveyed bench: the strip between the pattern edge and the crest, and the face slope below it, belong to the first row; it leaves with it
    const fb = TM.BlastSafety.frontBurden(rec, T), strip = fb && fb.median <= Bd * 1.5 + shift ? Math.max(0, fb.max - shift - Bd / 2) + H : 0;
    for (let j = 0; j < nw; j++) for (let i = 0; i < nu; i++) { const c = i + nu * j, u = gu0 + (i + 0.5) * cu, w = gw0 + (j + 0.5) * cw; if (owner[c] >= 0) { solid[c] = hs[owner[c]].z; continue; } solid[c] = T.used ? T.z(F.c[0] + u * F.u[0] + w * F.n[0], F.c[1] + u * F.u[1] + w * F.n[1]) : w > front[i] ? T.floor : top; if (strip && w > front[i] && w < front[i] + strip && u > u0 - Sp && u < u1 + Sp) solid[c] = Math.min(solid[c], T.floor); }
    const ground0 = solid.slice(), cellsOf = hs.map(() => []); for (let c = 0; c < nc; c++) if (owner[c] >= 0) cellsOf[owner[c]].push(c);
    // blocks
    const pu = new Float32Array(n), pw = new Float32Array(n), pz = new Float32Array(n), vu = new Float32Array(n), vw = new Float32Array(n), vz = new Float32Array(n), st = new Uint8Array(n), at = new Int32Array(n).fill(-1), hole = new Uint16Array(n); const el = M.MOVE.launch * Math.PI / 180, lean = Math.cos((+p.dip || 90) * Math.PI / 180) / Math.sin((+p.dip || 90) * Math.PI / 180); let b = 0;
    for (let q = 0; q < N; q++) { const h = hs[q], du = D[q][0] * F.u[0] + D[q][1] * F.u[1], dw = D[q][0] * F.n[0] + D[q][1] * F.n[1];
      for (let k = 0; k < nh; k++) for (let j = 0; j < nb; j++) for (let i = 0; i < ns; i++, b++) { const depth = (k + 0.5) * H / nh, v = vh[q] * (1 + M.MOVE.jitter * (2 * rnd() - 1)), sa = (rnd() - 0.5) * 0.17; pu[b] = hu[q] - Sp / 2 + (i + 0.5) * bu; pw[b] = hw[q] - Bd / 2 + (j + 0.5) * bw + depth * lean; pz[b] = h.z - depth; const c = Math.cos(el) * v; vu[b] = c * (du * Math.cos(sa) - dw * Math.sin(sa)); vw[b] = c * (dw * Math.cos(sa) + du * Math.sin(sa)); vz[b] = Math.sin(el) * v; hole[b] = q; } }
    const su = pu.slice(), sw = pw.slice(), sz = pz.slice();
    const order = hs.map((h, i) => i).sort((a, c) => hs[a].delay - hs[c].delay), tan = slope, nbr = [[1, 0, cu], [-1, 0, cu], [0, 1, cw], [0, -1, cw], [1, 1, Math.hypot(cu, cw)], [1, -1, Math.hypot(cu, cw)], [-1, 1, Math.hypot(cu, cw)], [-1, -1, Math.hypot(cu, cw)]], hAt = c => solid[c] + stack[c] * dz;
    const lower = (c, hc) => { const i = c % nu, j = (c - i) / nu; let best = -1, bs = tan; for (const [di, dj, d] of nbr) { const a = i + di, e = j + dj; if (a < 0 || e < 0 || a >= nu || e >= nw) continue; const m = a + nu * e, s = (hc - hAt(m)) / d; if (s > bs) { bs = s; best = m; } } return best; };
    const settle = (k, c) => { for (let g = 0; g < 400; g++) { const m = lower(c, hAt(c) + dz); if (m < 0) break; c = m; } at[k] = c; stack[c]++; pz[k] = hAt(c) - dz / 2; const i = c % nu, j = (c - i) / nu; pu[k] = gu0 + (i + 0.2 + 0.6 * rnd()) * cu; pw[k] = gw0 + (j + 0.2 + 0.6 * rnd()) * cw; st[k] = 2; };
    const frames = o.frames ? [] : null, snap = () => { const f = new Float32Array(n * 3); for (let k = 0; k < n; k++) { f[k * 3] = pu[k]; f[k * 3 + 1] = pw[k]; f[k * 3 + 2] = pz[k]; } frames.push(f); if (surf) surf.push(Float32Array.from(solid, (z, c) => z + stack[c] * dz)); }, surf = o.surface ? [] : null; if (frames) snap();
    let t = 0, next = 0, live = 0, step = 0; const flying = []; const tEnd = hs.reduce((a, h) => Math.max(a, h.delay), 0) / 1000 + 20;
    while ((next < N || live) && t < tEnd) {
      t += DT; while (next < N && hs[order[next]].delay / 1000 <= t + 1e-9) { const q = order[next++]; if (!(hs[q].charge > 0)) continue; for (const c of cellsOf[q]) solid[c] = Math.min(solid[c], floorAt[q]); for (let k = q * K; k < (q + 1) * K; k++) { st[k] = 1; flying.push(k); live++; } }
      let w = 0; for (let f = 0; f < flying.length; f++) { const k = flying[f]; vz[k] -= M.G * DT; const nU = pu[k] + vu[k] * DT, nW = pw[k] + vw[k] * DT, nz = pz[k] + vz[k] * DT, c0 = cellOf(pu[k], pw[k]), c1 = cellOf(nU, nW);
        if (c1 !== c0 && hAt(c1) > nz) { if (hAt(c1) - nz > dz + 0.5) { vu[k] = vw[k] = 0; if (hAt(c0) >= nz) { settle(k, c0); live--; continue; } pz[k] = nz; } else { settle(k, c1); live--; continue; } }
        else if (hAt(c1) >= nz) { settle(k, c1); live--; continue; } else { pu[k] = nU; pw[k] = nW; pz[k] = nz; }
        flying[w++] = k; } flying.length = w; if (frames && ++step % EVERY === 0) snap();
    }
    for (const k of flying) { settle(k, cellOf(pu[k], pw[k])); live--; }
    // final relaxation: the ground under early muck may have been blasted away later
    const top_ = new Map(); for (let k = 0; k < n; k++) if (st[k] === 2) (top_.get(at[k]) || top_.set(at[k], []).get(at[k])).push(k); let work = [...top_.keys()], guard = 0;
    while (work.length && guard++ < 400) { const again = new Set(); for (const c of work) { const s = top_.get(c); while (s && s.length) { const m = lower(c, hAt(c)); if (m < 0) break; const k = s.pop(); stack[c]--; stack[m]++; at[k] = m; (top_.get(m) || top_.set(m, []).get(m)).push(k); again.add(m); for (const [di, dj] of nbr) { const a = c % nu + di, e = Math.floor(c / nu) + dj; if (a >= 0 && e >= 0 && a < nu && e < nw) again.add(a + nu * e); } } } work = [...again].filter(c => top_.has(c)); }
    top_.forEach((s, c) => s.forEach((k, r) => { const i = c % nu, j = (c - i) / nu; if (cellOf(pu[k], pw[k]) !== c) { pu[k] = gu0 + (i + 0.2 + 0.6 * rnd()) * cu; pw[k] = gw0 + (j + 0.2 + 0.6 * rnd()) * cw; } pz[k] = solid[c] + (r + 0.5) * dz; }));
    if (frames) { const a = frames[frames.length - 1].slice(); snap(); const z = frames.pop(); for (let q = 1; q <= 10; q++) { const f = new Float32Array(n * 3), e = q / 10; for (let k = 0; k < f.length; k++) f[k] = a[k] + (z[k] - a[k]) * e; frames.push(f); }
      if (surf) { const z = surf.pop(), a = surf[surf.length - 1]; for (let q = 1; q <= 10; q++) surf.push(Float32Array.from(a, (v, k) => v + (z[k] - v) * q / 10)); } }
    // results
    const fired = []; for (let k = 0; k < n; k++) if (st[k] === 2) fired.push(k); let loose = 0, hMax = 0; const ext = []; let moved = 0, cast = 0; for (let c = 0; c < nc; c++) { loose += stack[c]; if (stack[c]) hMax = Math.max(hMax, stack[c] * dz); }
    for (const k of fired) { const c = at[k], i = c % nu, d = pw[k] - front[i]; ext.push(d); if (d > 0) cast++; moved += Math.hypot(pu[k] - su[k], pw[k] - sw[k]); } ext.sort((a, e) => a - e);
    return { v: 1, eta, swell, n, perHole: K, blockVol: vb, blockDims: [bu, bw, H / nh], insitu: fired.length * vb, muck: loose * cu * cw * dz, throw95: fired.length ? Math.max(0, ext[Math.min(ext.length - 1, Math.floor(ext.length * 0.95))]) : 0, throwMax: fired.length ? Math.max(0, ext[ext.length - 1]) : 0, meanMove: fired.length ? moved / fired.length : 0, castPct: fired.length ? cast / fired.length * 100 : 0, height: hMax, speed: Math.max(...vh), duration: t, floor: Math.min(...floorAt), top, terrain: T.used,
      grid: { u0: gu0, w0: gw0, cu, cw, nu, nw, solid, ground0, owner, front, muck: Float32Array.from(solid, (z, c) => z + stack[c] * dz), stack }, frame: F, frames, surf, hole, order };
  };
  S.world = (r, u, w) => [r.frame.c[0] + u * r.frame.u[0] + w * r.frame.n[0], r.frame.c[1] + u * r.frame.u[1] + w * r.frame.n[1]];
  // Best estimate with the published low and high share of energy as its range
  S.range = function (rec, site) { const mv = (site || TM.BlastSafety.site()).move, lo = S.run(rec, site, { eta: mv.n >= 3 && mv.lo ? mv.lo : M.MOVE.eta[0] }), hi = S.run(rec, site, { eta: mv.n >= 3 && mv.hi ? mv.hi : M.MOVE.eta[2] }); return lo.refused ? null : { lo: lo.throw95, hi: hi.throw95 }; };

  // One summary for the AI copilot, the report and any other reader
  TM.WF.blastCheck = function () {
    const rec = TM.P.blast; if (!rec) throw new Error(L('Create a blast pattern first.', 'أنشئ نمط تفجير أولاً.')); const s = TM.BlastSafety.run(rec), f = TM.BlastFrag.run(rec), m = S.run(rec), z = s.fly && s.fly.zones, r1 = (v, d = 0) => v == null ? null : +v.toFixed(d);
    return { decision: s.decision, findings: s.items.filter(i => i.level !== 'ok').map(i => i.text), passed: s.items.filter(i => i.level === 'ok').length, calibrated: s.calibrated, clear_people_m: z ? r1(z.people.max) : null, clear_equipment_m: z ? r1(z.equipment.max) : null, points: s.points.map(p => ({ name: p.pt.name, type: p.pt.type, distance_m: r1(p.D), ppv_mm_s: p.ppv && !p.ppv.refused ? [r1(p.ppv.p50, 1), r1(p.ppv.p95, 1)] : null, ppv_limit: r1(p.limit, 1), airblast_db: p.air ? [r1(p.air.db + p.air.up), r1(p.air.p95 + p.air.up)] : null, flyrock_factor: p.fly ? r1(p.fly.sf, 1) : null, flyrock_required: p.fly ? p.fly.need : null })), x50_m: f.refused ? null : r1(f.x50, 2), oversize_pct: f.refused ? null : r1(f.oversize.pct, 1), muck_reach_m: m.refused ? null : r1(m.throw95) };
  };
})(typeof window !== 'undefined' ? window.TM : globalThis.TM);
