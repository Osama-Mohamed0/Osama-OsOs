// Engine tests — run with:  node terramind-studio/tests/run-tests.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const ctx = { console, setTimeout, clearTimeout, Math, Date, JSON, Buffer, TextEncoder, TextDecoder, Blob };
ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['vendor/delaunator.min.js', 'js/00-core.js', 'js/10-project.js', 'js/20-io.js', 'js/30-drillholes.js', 'js/35-surfaces.js', 'js/40-estimation.js', 'js/45-implicit.js', 'js/47-solidops.js', 'js/50-mining.js', 'js/52-design.js', 'js/55-workflow.js', 'js/57-blast.js', 'js/57a-blast-models.js', 'js/57b-blast-safety.js', 'js/57c-blast-frag.js', 'js/57d-blast-sim.js', 'js/58-underground.js', 'js/86-folder.js', 'js/87-blender.js', 'js/87-blender-py.js', 'js/87a-blast-video.js', 'js/87b-blast-video-py.js', 'js/62-cad.js'])
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
const TM = ctx.TM;
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ✓', name, extra); } else { fail++; console.log('  ✗', name, extra); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

(async () => {
  console.log('Desurvey');
  { const st = TM.Drill.desurvey({ x: 0, y: 0, z: 100, depth: 50 }, [{ at: 0, az: 0, dip: -90 }]); const p = TM.Drill.posAt(st, 50); ok(near(p[2], 50, 1e-9) && near(p[0], 0, 1e-9), 'vertical hole'); }
  { const st = TM.Drill.desurvey({ x: 0, y: 0, z: 0, depth: 100 }, [{ at: 0, az: 90, dip: -60 }, { at: 100, az: 90, dip: -60 }]); const p = TM.Drill.posAt(st, 100); ok(near(p[0], 50, 1e-6) && near(p[2], -86.6025, 1e-3), 'straight inclined hole', JSON.stringify(p.map(v => +v.toFixed(3)))); }
  { const st = TM.Drill.desurvey({ x: 0, y: 0, z: 0, depth: 100 }, [{ at: 0, az: 0, dip: 0 }, { at: 100, az: 90, dip: 0 }]); const p = TM.Drill.posAt(st, 100); const R = 100 / (Math.PI / 2); ok(near(p[0], R, 0.01) && near(p[1], R, 0.01), 'min-curvature quarter circle', `${p[0].toFixed(3)},${p[1].toFixed(3)} vs ${R.toFixed(3)}`); }

  console.log('Demo project + validation');
  const P = TM.Drill.makeDemo(); TM.setProject(P);
  ok(P.db.collars.length === 21, 'collars', P.db.collars.length);
  const iss = TM.Drill.validate();
  ok(iss.some(i => i.hole === 'WG008' && /Extreme/.test(i.msg)), 'flags WG008 spike');
  ok(iss.some(i => i.hole === 'WG003' && /Overlap/.test(i.msg)), 'flags WG003 overlap');
  ok(iss.some(i => i.hole === 'WG011' && /Duplicate/.test(i.msg)), 'flags WG011 duplicate');
  const fx = TM.Drill.fix(); ok(fx.overlaps === 1 && fx.duplicates === 1, 'fix overlaps/duplicates', JSON.stringify(fx));
  ok(!TM.Drill.validate().some(i => /Overlap|Duplicate/.test(i.msg)), 'clean after fix');

  console.log('Surfaces');
  { const tin = TM.rt.tin; const c = P.db.collars[0]; const z = tin.z(c.x, c.y); ok(near(z, c.z, 1.0), 'TIN z at collar', `${z.toFixed(2)} vs ${c.z}`); }
  { const pts = new Float64Array([0, 0, 10, 100, 0, 20, 100, 100, 30, 0, 100, 20, 50, 50, 20]); const tri = TM.Surf.triangulate(pts); const t = TM.Surf.TIN(pts, tri); ok(near(t.z(25, 25), 15, 1e-6), 'planar TIN interpolation'); const cf = TM.Surf.cutFill([[5100, 8100], [5200, 8100], [5200, 8200], [5100, 8200]], 320, 2); ok(near(cf.area, 1e4, 1) && cf.cut + cf.fill > 0, 'cut/fill on topo', `cut ${cf.cut.toFixed(0)} fill ${cf.fill.toFixed(0)}`); }
  { const c = TM.Surf.contours(TM.rt.tin, 10); ok(c.length > 2 && c[0].lines.length > 0, 'contours', c.length + ' levels'); }

  console.log('Compositing + variography');
  P.settings.topCut = 15; const comps = TM.Drill.composite(2);
  ok(comps.length > 1500 && comps.every(c => c.g <= 15 + 1e-9), 'composites capped', comps.length);
  let t0 = Date.now(); const av = TM.Est.autoVariography(comps, { lag: 10, nLags: 14 });
  ok(av.model.ranges[0] >= av.model.ranges[1] && av.model.ranges[1] >= av.model.ranges[2] && av.model.ranges[2] > 0, 'auto variogram model', JSON.stringify(av.model) + ` ${Date.now() - t0}ms`);

  console.log('Block model + kriging');
  const def = TM.Est.autoDefine(comps, { dx: 5, dy: 5, dz: 5 }); const bm = TM.Est.define(def); TM.Est.prepare(bm, null);
  const params = { method: 'ok', model: av.model, search: { azi: av.model.azi, dip: av.model.dip, rake: 0, ranges: av.model.ranges.map(r => Math.max(r, 20) * 1.2) }, minS: 4, maxS: 16, maxPerHole: 4, disc: 2 };
  t0 = Date.now(); const n = await TM.Est.estimate(bm, comps, params); const tk = Date.now() - t0;
  ok(n > 5000, 'OK estimated blocks', `${n} of ${bm.N} in ${tk} ms`);
  const est = []; for (let i = 0; i < bm.N; i++) if (isFinite(bm.grade[i])) est.push(bm.grade[i]);
  const cm = TM.stats(comps.map(c => c.g)).mean, bmn = TM.stats(est).mean; ok(bmn > cm * 0.5 && bmn < cm * 1.5, 'block mean vs composite mean', `${bmn.toFixed(3)} vs ${cm.toFixed(3)}`);
  ok(est.every(v => v >= 0), 'no negative estimates');
  const cls = TM.Est.classify(bm); ok(cls[1] + cls[2] + cls[3] === n, 'classification covers estimates', JSON.stringify(cls));
  const rep = TM.Est.report(bm, 0.5); ok(rep.tonnes > 1e6, 'resource @0.5', `${(rep.tonnes / 1e6).toFixed(2)} Mt @ ${rep.grade.toFixed(2)} g/t = ${(rep.oz / 1e3).toFixed(1)} koz`);
  const idwP = Object.assign({}, params, { method: 'idw', power: 2 }); const bm2 = TM.Est.define(def); TM.Est.prepare(bm2); t0 = Date.now(); await TM.Est.estimate(bm2, comps, idwP); ok(true, 'IDW runs', `${Date.now() - t0} ms`);

  console.log('Max-flow / LG');
  { const g = new TM.Mine.Graph(4); g.add(0, 2, 5); g.add(0, 3, 4); g.add(2, 1, 3); g.add(3, 1, 6); g.add(2, 3, 2); const r = g.maxflow(0, 1); ok(near(r.flow, 9, 1e-9), 'maxflow toy = 9', r.flow); }
  { // closure: ore block (+10) needs two waste blocks (−3 each) → mine all; if ore +5 and waste −3,−3 → mine nothing
    const mk = v => { const g = new TM.Mine.Graph(5); g.add(0, 2, v); g.add(3, 1, 3); g.add(4, 1, 3); g.add(2, 3, 1e18); g.add(2, 4, 1e18); return g.maxflow(0, 1).closure; };
    const a = mk(10), b = mk(5); ok(a[2] && a[3] && a[4] && !b[2] && !b[3], 'max closure logic'); }
  t0 = Date.now(); const lg = TM.Mine.buildLG(bm, { cell: 10 }); const rfs = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1];
  const res = await TM.Mine.nestedShells(lg, rfs); const tl = Date.now() - t0;
  const sh = res.shells; ok(sh.every((s, i) => i === 0 || s.ore + s.waste >= sh[i - 1].ore + sh[i - 1].waste - 1), 'shells are nested (monotone)', `${res.nodes} nodes, ${tl} ms`);
  const fin = sh[6]; ok(fin.ore > 0 && fin.value > 0, 'final pit (rf=1) positive value', `ore ${(fin.ore / 1e6).toFixed(2)} Mt @ ${fin.grade.toFixed(2)}, waste ${(fin.waste / 1e6).toFixed(2)} Mt, SR ${fin.sr.toFixed(2)}, value $${(fin.value / 1e6).toFixed(1)}M`);
  // slope check: every mined block has its 1-level-up neighbours (within cone) mined
  { const mined = new Uint8Array(lg.N); for (let id = 0; id < lg.N; id++) if (res.shellOf[id] && res.shellOf[id] <= 7) mined[id] = 1; let viol = 0; const { nx, ny, nz } = lg;
    for (let id = 0; id < lg.N; id++) { if (!mined[id]) continue; const i = id % nx, j = Math.floor(id / nx) % ny, k = Math.floor(id / (nx * ny)); if (k + 1 >= nz) continue; const up = i + nx * (j + ny * (k + 1)); if (lg.T[up] > 0 && !mined[up]) viol++; }
    ok(viol === 0, 'vertical precedence respected', viol + ' violations'); }
  const pbp = TM.Mine.pitByPit(lg, res); ok(pbp[6].best >= pbp[6].worst - 1, 'pit-by-pit best ≥ worst', `best $${(pbp[6].best / 1e6).toFixed(1)}M, worst $${(pbp[6].worst / 1e6).toFixed(1)}M`);
  ok(new Set(pbp.map(p => Math.round(p.best / 1e5))).size > 3, 'NPV best differs shell by shell', pbp.map(p => (p.best / 1e6).toFixed(1)).join(' '));
  { const s0 = TM.P.settings, keep = { cutoff: s0.cutoff, millRate: s0.millRate };
    const pb = TM.Mine.panels(lg, res.shellOf, 6); const tot = pb.flat().reduce((a, b) => a + b.ore + b.low + b.waste, 0); ok(Math.abs(tot - (res.shells[6].ore + res.shells[6].waste)) < 1, 'panels conserve shell tonnage', (tot / 1e6).toFixed(2) + ' Mt');
    s0.cutoff = 1.25; const r = TM.Mine.scheduleP(pb, s0); const mined = r.total.ore + r.total.low + r.total.waste; ok(Math.abs(mined - tot) < 1 && r.total.feed <= r.total.ore + r.total.low + 1, 'schedule mines every bench; feed = ore + reclaimed LG', `${r.life} yr, ore ${(r.total.ore / 1e6).toFixed(2)} LG ${(r.total.low / 1e6).toFixed(2)}`);
    ok(r.years.every(y => y.feed <= s0.millRate + 1 && y.moved <= s0.mineRate + 1), 'annual mill and mining capacities respected');
    s0.millRate = keep.millRate * 3; const r3 = TM.Mine.scheduleP(pb, s0); ok(r3.life < r.life || r.life === 1, 'higher mill rate shortens mine life', `${r.life} → ${r3.life} yr`);
    Object.assign(s0, keep); }

  console.log('Schedule / NPV');
  { const s = Object.assign(TM.defaultSettings(), { capex: 100, closure: 0, discount: 10, millRate: 1e12, mineRate: 1e12, mineCost: 0, procCost: 0, gaCost: 0, sellCost: 0, price: 31.1035, recovery: 100 });
    const r = TM.Mine.schedule([{ ore: 1, waste: 0, metal: 110 }], s); ok(near(r.npv, 0, 1e-6), 'NPV of 110 in yr1 at 10% − 100 = 0', r.npv); ok(near(r.irr, 0.1, 1e-6), 'IRR = 10%', r.irr); }

  { const s2 = Object.assign(TM.defaultSettings(), { capex: 120, closure: 7, discount: 8, millRate: 1, mineRate: 1e12, mineCost: 0, procCost: 0, gaCost: 0, sellCost: 0, price: 31.1035, recovery: 100 });
    const r = TM.Mine.schedule([{ ore: 1, waste: 0, metal: 73 }, { ore: 1, waste: 0, metal: 73 }, { ore: 1, waste: 0, metal: 73 }], s2); ok(r.irr > 0.2 && r.irr < 0.5, 'IRR with closure cost (negative last flow)', (r.irr * 100).toFixed(1) + '%'); }
  { TM.rt.holes.find(h => h.id === 'WG008'); const sg = TM.Drill.suggestTopCut(); ok(sg.value >= 5 && sg.value <= 20 && sg.nAbove <= 5, 'top-cut suggestion isolates the spike', `${sg.value} (${sg.rule}, ${sg.nAbove} above)`); }

  console.log('Solids');
  { const R = 20, cs = 2, n = 30; const f = new Float32Array(n * n * n); for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = (i + .5) * cs - 30, y = (j + .5) * cs - 30, z = (k + .5) * cs - 30; f[i + n * (j + n * k)] = R - Math.hypot(x, y, z); }
    const m = TM.Solid.surfaceNets({ f, nx: n, ny: n, nz: n, x0: 0, y0: 0, z0: 0, cs: [cs, cs, cs] }, 0); const v = TM.Solid.volume(m), tv = 4 / 3 * Math.PI * R ** 3;
    ok(Math.abs(v - tv) / tv < 0.03, 'surface-nets sphere volume', `${v.toFixed(0)} vs ${tv.toFixed(0)}`); ok(TM.Solid.isClosed(m).closed, 'mesh closed');
    ok(TM.Solid.inside(m, 30, 30, 30) && !TM.Solid.inside(m, 2, 2, 2), 'point-in-solid'); }
  { t0 = Date.now(); const r = await TM.Solid.rbfShell(comps, { threshold: 0.5, cell: 6, maxPts: 700 }); const v = TM.Solid.volume(r.mesh); ok(v > 1e5 && TM.Solid.isClosed(r.mesh).closed, 'RBF grade shell', `${(v / 1e3).toFixed(0)}k m³, ${r.mesh.idx.length / 3} tris, ${Date.now() - t0} ms`); }

  console.log('CAD string tools');
  { const sq = [[0, 0, 0], [0, 10, 0], [10, 10, 0], [10, 0, 0]]; const o = TM.Str.offset(TM.Str.clockwise(sq), 2, true); ok(near(TM.Str.area(o), 196, 0.5), 'offset square outward by 2 m → 14×14', TM.Str.area(o).toFixed(2));
    const dn = TM.Str.densify(sq, 1, true); ok(dn.length === 40, 'densify 1 m', dn.length); ok(TM.Str.simplify(dn, 0.01, true).length === 4, 'simplify back to 4 corners');
    const cl = TM.Str.clip({ closed: false, pts: [[-5, 5, 0], [15, 5, 0]] }, sq, true); ok(cl.length === 1 && near(cl[0][0][0], 0, 1e-3) && near(cl[0][cl[0].length - 1][0], 10, 1e-3), 'clip line to polygon');
    const m = TM.Str.measure([0, 0, 0], [30, 40, 5]); ok(near(m.horizontal, 50, 1e-9) && near(m.gradient, 10, 1e-9) && near(m.bearing, 36.87, 0.01), 'measure distance/gradient/bearing'); }
  { const n0 = TM.P.strings.length; TM.Undo.push('t'); TM.P.strings.push({ id: 'x', name: 'x', pts: [[0, 0, 0], [1, 1, 1]] }); TM.Undo.undo(); ok(TM.P.strings.length === n0, 'undo restores strings'); TM.Undo.redoOne(); ok(TM.P.strings.length === n0 + 1, 'redo'); TM.Undo.undo(); }

  console.log('Pit & dump design');
  { const c = [5300, 8300]; const toe = [[c[0] - 40, c[1] - 25, 220], [c[0] - 40, c[1] + 25, 220], [c[0] + 40, c[1] + 25, 220], [c[0] + 40, c[1] - 25, 220]];
    let t0 = Date.now(); const D = TM.Design.pit({ toe, benchH: 10, batter: 70, berm: 6, ramp: { width: 20, gradient: 10, dir: 1, start: toe[0] }, res: 2, maxBenches: 30 });
    ok(D.stats.benches >= 8 && D.stats.volume > 1e6, 'pit design benches & volume', `${D.stats.benches} benches, ${(D.stats.volume / 1e6).toFixed(2)} Mm³, ${Date.now() - t0} ms`);
    ok(near(TM.Design.zAt(D, c[0], c[1]), 220, 1e-6), 'pit floor at toe RL');
    const f = 10 / Math.tan(70 * TM.D2R); const Dh = TM.Design.pit({ toe, benchH: 10, batter: 70, berm: 6, ramp: null, res: 0.5, maxBenches: 3 }); const zFace = TM.Design.zAt(Dh, c[0] + 40 + f / 2, c[1]); ok(zFace > 223.5 && zFace < 226.5, 'face mid-height (0.5 m grid)', zFace.toFixed(2));
    ok(D.strings.some(x => x.kind === 'ramp') && D.strings.filter(x => x.kind === 'toe').length >= 8, 'toe/crest/ramp strings', D.strings.length);
    const Dn = TM.Design.pit({ toe, benchH: 10, batter: 70, berm: 6, ramp: null, res: 2, maxBenches: 30 }); ok(D.stats.volume > Dn.stats.volume, 'ramp adds waste volume', `${(D.stats.volume / 1e6).toFixed(2)} vs ${(Dn.stats.volume / 1e6).toFixed(2)} Mm³`);
    const gz = TM.topoZ(5100, 8500); const base = [[5050, 8450, gz], [5050, 8550, gz], [5150, 8550, gz], [5150, 8450, gz]]; const Du = TM.Design.dump({ base, benchH: 10, batter: 37, berm: 10, maxRL: gz + 40, res: 2 }); ok(Du.stats.volume > 1e5 && Du.stats.benches >= 2, 'dump design capacity', `${(Du.stats.volume / 1e3).toFixed(0)}k m³, ${Du.stats.benches} lifts`); }

  console.log('Wireframes & blasting');
  { const a = { closed: true, pts: [[0, 0, 0], [0, 10, 0], [10, 10, 0], [10, 0, 0]] }, b = { closed: true, pts: [[0, 0, 10], [0, 10, 10], [10, 10, 10], [10, 0, 10]] };
    const m = TM.Wire.fromSections([a, b], 40, true); const v = TM.Solid.volume(m); ok(near(v, 1000, 20) && TM.Solid.isClosed(m).closed, 'triangulate between sections', v.toFixed(1));
    const cube = (o) => TM.Wire.fromSections([{ closed: true, pts: [[o, o, o], [o, o + 10, o], [o + 10, o + 10, o], [o + 10, o, o]] }, { closed: true, pts: [[o, o, o + 10], [o, o + 10, o + 10], [o + 10, o + 10, o + 10], [o + 10, o, o + 10]] }], 40, true);
    const A = cube(0), B = cube(5); const I = TM.Wire.boolean(A, B, 'intersect', 0.5); ok(near(TM.Solid.volume(I), 125, 15), 'boolean intersect', TM.Solid.volume(I).toFixed(1)); const Un = TM.Wire.boolean(A, B, 'union', 0.5); ok(near(TM.Solid.volume(Un), 1875, 80), 'boolean union', TM.Solid.volume(Un).toFixed(0)); }
  { const r = TM.Blast.pattern({ poly: [[0, 0, 100], [0, 30, 100], [50, 30, 100], [50, 0, 100]], burden: 4, spacing: 5, pattern: 'square', azimuth: 90, dip: 90, benchH: 10, subdrill: 1, stemming: 3, diameter: 115, explosive: 'ANFO', density: 2.7 });
    ok(r.summary.holes >= 60 && r.summary.holes <= 80, 'blast pattern hole count', r.summary.holes); ok(r.summary.powder_factor_kg_t > 0.1 && r.summary.powder_factor_kg_t < 0.6, 'powder factor', r.summary.powder_factor_kg_t.toFixed(3) + ' kg/t'); }

  console.log('Blast engine: 8 ms charge, per-hole loading, relief');
  { const B = TM.Blast, grid = (R, C, dr, dh) => { const h = []; for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) h.push({ id: `R${r + 1}H${c + 1}`, charge: 100, delay: r * dr + c * dh }); return h; };
    ok(B.maxPerDelay(grid(5, 10, 67, 17)) === 300 && B.maxPerDelay(grid(8, 20, 67, 17)) === 500, '8 ms charge: 5×10 → 3 holes, 8×20 → 5 holes (67/17 ms)');
    ok(B.maxPerDelay([{ charge: 10, delay: 0 }, { charge: 20, delay: 8 }]) === 20 && B.maxPerDelay([{ charge: 10, delay: 0 }, { charge: 20, delay: 7.9 }]) === 30, 'holes exactly 8 ms apart do not share a window');
    const rnd = TM.rng(5); let same = true; for (let k = 0; k < 60; k++) { const h = Array.from({ length: 40 }, () => ({ charge: 1 + Math.floor(rnd() * 90), delay: Math.floor(rnd() * 200) })); const brute = Math.max(...h.map(a => h.filter(b => b.delay >= a.delay && b.delay < a.delay + 8).reduce((q, b) => q + b.charge, 0))); same = same && near(brute, B.maxPerDelay(h), 1e-6); } ok(same, 'sliding window equals brute force on 60 random blasts');
    const o = { poly: [[0, 0, 100], [0, 30, 100], [50, 30, 100], [50, 0, 100]], burden: 4, spacing: 5, pattern: 'square', azimuth: 90, dip: 90, benchH: 10, subdrill: 1, stemming: 3, diameter: 115, explosive: 'ANFO', density: 2.7, delayRow: 67, delayHole: 17 }; const mk = q => { const p = Object.assign({}, o, q), r = B.pattern(p); return { v: 1, kind: 'bench', params: p, holes: r.holes, summary: r.summary }; };
    const r = mk(); ok(near(r.holes[0].charge, Math.PI * 0.0575 ** 2 * 820 * 8, 1e-6) && r.summary.max_kg_per_delay > r.holes[0].charge * 1.9, 'pattern reports the 8 ms charge, not one hole', `${r.summary.mic.holes} holes`);
    ok(near(r.summary.relief.min, 67 / 4, 1e-9) && r.summary.relief.early === 0 && r.holes.filter(h => h.row === 1).every(h => h.relief === null), 'burden relief 67 ms / 4 m, first row free', r.summary.relief.min.toFixed(2));
    ok(mk({ delayRow: 0, delayHole: 0 }).summary.mic.holes === r.holes.length && mk({ delayRow: 0 }).summary.relief.early > 0, 'a zero delay is honoured and flagged');
    const st = mk({ pattern: 'staggered' }); ok(near(st.summary.relief.min, (67 - 17) / 4, 1e-9), 'staggered: relief counts the later of the two front holes', st.summary.relief.min.toFixed(2));
    const inc = mk({ dip: 75 }), incL = mk({ dip: 75, faceSide: 'left' }); ok(inc.holes[0].y < 5 && inc.holes[0].ey < inc.holes[0].y && incL.holes[0].y > 25 && incL.holes[0].ey > incL.holes[0].y, 'first row is at the free face and inclined holes lean toward it');
    const kg0 = r.summary.explosive_kg; B.apply(r, B.select(r, 'R02').map(h => [h.id, { stemming: 5 }])); const h2 = r.holes.find(h => h.id === 'R02H01'); ok(near(h2.charge, Math.PI * 0.0575 ** 2 * 820 * 6, 1e-6) && r.summary.explosive_kg < kg0 && near(r.holes[0].stemming, 3, 1e-9), 'row edit changes only that row and the totals');
    B.apply(r, [['R01H01', { charge: 30 }]]); ok(near(r.holes[0].stemming, 11 - 30 / B.kgPerMetre(115, 'ANFO'), 1e-9), 'an edited charge moves the stemming');
    const bad = fn => { try { fn(); return false; } catch (e) { return true; } }; const before = JSON.stringify(r.holes); ok(bad(() => B.apply(r, [['R01H02', { delay: 5 }], ['R99H01', { delay: 5 }]])) && bad(() => B.apply(r, [['R01H02', { charge: 9999 }]])) && bad(() => B.apply(r, [['R01H02', { delay: 'x' }]])) && JSON.stringify(r.holes) === before, 'an invalid row rejects the whole import');
    const back = mk(); const t = TM.IO.parseCSV(TM.IO.toCSV(B.CSV_HEADER, B.csvRows(r))); B.apply(back, B.editsFromTable(t.header, t.rows)); ok(back.holes.every((h, i) => near(h.charge, r.holes[i].charge, 0.051) && h.delay === r.holes[i].delay), 'loading CSV round-trip');
    const sc = B.windowScatter(r.holes, 2); ok(sc.p95 >= sc.mean && sc.p95 === B.windowScatter(r.holes, 2).p95 && B.windowScatter(r.holes, 0) === null, 'detonator scatter is repeatable', `${sc.mean.toFixed(0)} / P95 ${sc.p95.toFixed(0)} kg`);
    const old = mk(); delete old.v; delete old.kind; old.holes.forEach(h => { delete h.stemming; delete h.diameter; delete h.explosive; }); old.summary = { holes: old.holes.length, rows: 7, drill_m: 1, tonnes: old.summary.tonnes, volume_bcm: old.summary.volume_bcm, max_kg_per_delay: old.holes[0].charge }; const keep = TM.P.blast; TM.P.blast = old; TM.setProject(TM.decode(TM.encode(TM.P))); ok(TM.P.blast.v === 1 && TM.P.blast.holes[0].stemming === 3 && TM.rt.blastUpgrade.after > TM.rt.blastUpgrade.before * 1.9, 'an old project is upgraded on opening and its 8 ms charge corrected'); TM.P.blast = keep; TM.rt.blastUpgrade = null; TM.P.history.pop();
    ok(bad(() => B.pattern(Object.assign({}, o, { burden: 0 }))), 'zero burden is refused'); }

  console.log('Blast safety, fragmentation and movement');
  { const B = TM.Blast, M = TM.BlastModels, Sf = TM.BlastSafety, Fr = TM.BlastFrag, Sm = TM.BlastSim, rel = (a, b, t) => Math.abs(a / b - 1) <= t, keep = [TM.P.blast, TM.P.blastSite, TM.rt.tin];
    const mk = (R, C, q = {}) => { const p = Object.assign({ burden: 4, spacing: 4.5, pattern: 'square', azimuth: 90, dip: 90, benchH: 10, subdrill: 1, stemming: 3, diameter: 115, explosive: 'ANFO', density: 2.7, delayRow: 67, delayHole: 17, poly: [[5000, 8000, 300], [5000, 8000 + R * 4, 300], [5000 + C * 4.5, 8000 + R * 4, 300], [5000 + C * 4.5, 8000, 300]] }, q), r = B.pattern(p); return { v: 1, kind: 'bench', params: p, holes: r.holes, summary: r.summary }; };
    TM.rt.tin = null; const site = Sf.defaults(), rec = mk(5, 20), c = Sf.frame(rec).c, pt = (dx, dy, dz = 0, o = {}) => Object.assign({ name: 'P', type: 'house', x: c[0] + dx, y: c[1] + dy, z: 300 + dz }, o);
    // published worked examples (Richards & Moore, Roth 1979, Lundborg, RI 8485)
    const g8 = M.G / 9.8; ok([[27, 11, 2.6, 140, .01], [27, 8.1, 1.43, 440, .02], [13.5, 21.4, 1.6, 295, .01], [22.3, 24.6, 5, 49.7, .01], [17.2, 24.6, 4.1, 49.5, .01]].every(([K, m, b, L, t]) => rel(M.flyRange(K, m, b) * g8, L, t)), 'flyrock matches five published worked examples');
    ok(rel(M.lundborg(127), 761, .005) && rel(M.lundborg(101.6), 655.2, .005), 'Lundborg upper limit matches published values'); ok(near(M.AIR.all.k * Math.pow(100, -M.AIR.all.b), 0.0093097, 1e-6) && near(M.airblast(100 * 0.3048, 0.45359237, 'all').db, 20 * Math.log10(0.0093097 * 6894.757 / 20e-6), 1e-3), 'airblast matches RI 8485 at scaled distance 100');
    { const v = 26.05, d = 60, h = -10; let best = -1e9; for (let a = 0.5; a < 89.9; a += 0.05) { const t = a * Math.PI / 180, y = d * Math.tan(t) - M.G * d * d / (2 * v * v * Math.cos(t) ** 2); best = Math.max(best, y); } ok(near(M.shroud(v, d), best, 0.01) && near(M.v2ToReach(d, M.shroud(v, d)), v * v, 1e-6), 'flyrock envelope equals the best of all launch angles'); }
    ok(near(M.ppv(100, 100, 1140, 1.6), 1140 * Math.pow(10, -1.6), 1e-9) && near(M.ppv(250, M.chargeFor(250, 5, 1140, 1.6), 1140, 1.6), 5, 1e-9), 'vibration law and its inverse');
    { const p = pt(0, 300), a = Sf.ppvAt(rec, p, site.ppv); let brute = 0; for (const h of rec.holes) { const w = rec.holes.filter(q => q.delay >= h.delay && q.delay < h.delay + 8); brute = Math.max(brute, M.ppv(Math.min(...w.map(q => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z))), w.reduce((s, q) => s + q.charge, 0), 1140, 1.6)); } ok(near(a.p50, brute, 1e-9) && rel(a.p95 / a.p50, Math.pow(10, 1.645 * .22), 1e-9), 'vibration takes the worst 8 ms window for the point'); ok(Sf.ppvAt(rec, pt(0, 0), site.ppv).refused === true, 'vibration is refused next to the charge'); }
    { site.points = [pt(0, 2000)]; const far = Sf.run(rec, site); ok(far.decision === 'review' && far.items.every(i => i.level !== 'stop') && far.points[0].fly.sf > 4, 'a distant house passes'); site.points = [pt(0, 150)]; ok(Sf.run(rec, site).decision === 'stop', 'a house at 150 m stops the design'); site.points = [pt(0, 120, 0, { type: 'people' })]; const a = Sf.run(rec, site); site.points[0].evacuated = true; const b = Sf.run(rec, site); ok(a.decision === 'stop' && b.decision === 'review' && b.items.some(i => i.id === 'fly' && i.level === 'warn'), 'people inside the clearance zone must be evacuated');
      site.points = [pt(0, 400, 0, { limit: 1 })]; const l = Sf.run(rec, site).points[0]; ok(l.limit === 1 && near(M.ppv(l.ppv.D, l.allow, 1140, 1.6) * Math.pow(10, 1.645 * .22), 1, 1e-6), 'the permit limit replaces the published one and gives the allowed charge'); }
    { site.points = [pt(0, 400)]; const fr = TM.UG.faceRound({ w: 5, h: 5.5, advance: 3.6, preview: true })._blast, a = Sf.run(fr, site); ok(a.decision === 'review' && !a.points.length && a.items.some(i => i.id === 'local'), 'a face round without mine coordinates never gets a green card'); site.points = [pt(0, 3000)]; ok(Sf.run(rec, site).items.some(i => i.id === 'cal' && i.level === 'warn'), 'no green card before site calibration'); site.points = []; const z = Sf.run(rec, site).fly, la = Sf.launch(rec, site.fly); ok(z.zones.base.max < z.zones.equipment.max && z.zones.equipment.max < z.zones.people.max, 'clearance grows with the safety factor'); const T = { z: () => 300 }, F0 = Sf.frame(rec), one = { list: [la.list[0]], open: 0 }; F0.c = [one.list[0].h.x, one.list[0].h.y, 300]; const r = Sf.reach(one, F0, T, 4), lev = Math.max(one.list[0].vc, one.list[0].vf) ** 2 / M.G; ok(rel(r.max, 4 * lev, .01), 'on level ground the people zone is four times the range', r.max.toFixed(1)); ok(Sf.reach(one, F0, { z: (x, y) => 300 + Math.max(0, y - F0.c[1]) * 0 - (y < F0.c[1] ? 60 : 0) }, 1).max > lev * 1.2, 'lower ground extends the flyrock range'); const s2 = mk(5, 20, { stemming: 0 }); ok(Sf.run(s2, site).items.some(i => i.id === 'stem' && i.level === 'stop'), 'holes without stemming stop the design'); }
    { const f = Fr.run(rec, site), q = rec.holes[0].charge, V = 180, A = 0.06 * (40 + 17.5 + 10); ok(near(f.A, A, 1e-9) && rel(f.x50, A * Math.pow(V / q, .8) * Math.pow(q, 1 / 6) * Math.pow(100 / 115, -19 / 30) / 100, 1e-3), 'Kuz-Ram mean size', f.x50.toFixed(3)); ok(near(f.pass(f.x50), .5, 1e-6) && f.curve.every((p, i) => !i || p[1] >= f.curve[i - 1][1]) && f.x20 < f.x50 && f.x50 < f.x80 && f.x50lo < f.x50 && f.x50 < f.x50hi, 'size curve is monotonic with a range'); const e = 1e-4, d = (Fr.passing(.3 * Math.exp(e), .3, 4, Fr.bOf(1.1, .3, 4)) - Fr.passing(.3 * Math.exp(-e), .3, 4, Fr.bOf(1.1, .3, 4))) / (2 * e); ok(near(d, .5 * Math.LN2 * 1.1, 1e-4), 'Swebrec slope at x50 equals Rosin-Rammler');
      const emu = mk(3, 5, { explosive: 'Emulsion' }); ok(!!Fr.run(emu, site).refused && !!Sm.run(emu, site).refused, 'an explosive without a known strength is refused, not guessed'); const slow = mk(5, 20, { delayRow: 100 }); ok(Fr.run(slow, site).x50 === f.x50, 'delays do not change the predicted size');
      const v = Fr.validate(); ok(v.total === 97 && v.used === 91 && v.site.sigma < v.cross.sigma && v.cross.r2 > .15 && v.cross.r2 < .3 && v.site.r2 > .5, 'error measured on the published blasts', `new site ${v.cross.median.toFixed(0)} %, calibrated ${v.site.median.toFixed(0)} %`);
      // two blasts of the same mine predicted in print by the source authors: one gives the rock factor, the other must follow
      const pub = (sb, hb, pf, d, bd) => { const b = bd * d / 1000, V = b * b * sb * b * hb; return Fr.x50(1, V, pf * V); }, A1 = .39 / pub(1.10, 2.40, .55, 165, 30.30); ok(near(A1 * pub(1.00, 2.67, .75, 165, 27.27), .30, .012), 'reproduces a published Kuz-Ram prediction (Murgul)', (A1 * pub(1.00, 2.67, .75, 165, 27.27)).toFixed(3)); }
    { let okV = true, okS = true, okT = true; for (const q of [{}, { pattern: 'staggered' }, { azimuth: 37 }, { dip: 75 }, { delayRow: 0, delayHole: 0 }, { faceSide: 'left' }]) { const r = mk(5, 12, q), m = Sm.run(r, site), g = m.grid, dz = m.blockVol * m.swell / (g.cu * g.cw); okV = okV && near(m.insitu, r.holes.length * 180, 1e-3) && rel(m.muck, m.insitu * 1.36, 1e-9); okT = okT && m.throw95 < 60 && m.throwMax < 80; for (let j = 1; j < g.nw; j++) for (let i = 0; i < g.nu; i++) for (const [a, b] of [[i + g.nu * j, i + g.nu * (j - 1)], [i + g.nu * (j - 1), i + g.nu * j]]) if (g.stack[a] && g.muck[a] - g.muck[b] > Math.tan(38 * Math.PI / 180) * g.cw + dz * 1.01) okS = false; }
      ok(okV, 'muckpile keeps the rock volume exactly (× swell) in six layouts'); ok(okS, 'muckpile slopes stay at the angle of repose'); ok(okT, 'throw stays plausible'); const m = Sm.run(rec, site, { frames: true }), last = m.frames[m.frames.length - 1]; ok(Sm.range(rec, site).lo < Sm.range(rec, site).hi && m.frames.length > 20 && last.every(isFinite) && JSON.stringify(Sm.run(rec, site).throw95) === JSON.stringify(m.throw95), 'more energy throws farther; playback equals the result and is repeatable');
      { const S0 = gap => { const pts = []; for (let x = 4900; x <= 5200; x += 5) for (let y = 7850; y <= 8100; y += 2) { const e = 8020 + gap; pts.push(x, y, y > e ? 290 : 300); } return TM.Surf.TIN(new Float64Array(pts), TM.Surf.triangulate(new Float64Array(pts))); }, run = gap => { TM.rt.tin = S0(gap); const r = mk(5, 20, { faceSide: 'left', frontOffset: 4 }), o = { t: Sf.terrain(r).used, f: Sf.frontBurden(r, Sf.terrain(r)), m: Sm.run(r, site), s: Sf.run(r, site).items.filter(i => i.id === 'front').length }; TM.rt.tin = null; return o; };
        const a = run(0), b = run(-2.5), w = run(9); ok(a.t && a.m.throw95 > 6 && a.m.throw95 < 25 && rel(a.m.muck, a.m.insitu * 1.36, 1e-9) && a.s === 0, 'a surveyed bench face lets the front row move', `${a.m.throw95.toFixed(1)} m, burden ${a.f.median.toFixed(1)} m`); ok(b.s === 1 && b.f.min < 3 && w.s === 1 && w.f.median > 6, 'front-row burden is checked against the survey'); }
      { const r = mk(5, 20, { frontOffset: 4 }), h = r.holes.filter(q => q.row === 1), m = Sm.run(r, site), old = mk(5, 20); ok(r.holes.length === 100 && h.every(q => near(q.y - 8000, 4, 1e-6)) && near(Math.max(...m.grid.front.filter(isFinite)) + Sf.frame(r).n[1] * 0, Sf.frame(r).c[1] - 8000, 0.05), 'new designs keep a full burden in front of the first row and break exactly the boundary'); ok(old.holes.length === 100 && near(old.holes[0].y, 8002, 1e-6) && Sf.run(old, site).items.some(i => i.id === 'edge') && !Sf.run(r, site).items.some(i => i.id === 'edge'), 'older half-burden layouts are unchanged and flagged');
        const near_ = mk(5, 20, { frontOffset: 2 }); ok(rel(Sf.run(near_, site).fly.face / Sf.run(r, site).fly.face, Math.pow(2, 2.6), 1e-6), 'a small front burden raises the predicted face flyrock'); }
      { let okR = true; const seen = []; for (const r of [mk(10, 50), mk(8, 50, { burden: 2.5, spacing: 3, diameter: 76, stemming: 2 }), mk(6, 40, { benchH: 15 })]) { const a = Sm.run(r, site), b = Sm.run(r, site, { maxBlocks: 40000 }), g = Sm.range(r, site); okR = okR && rel(a.throw95, b.throw95, .2) && a.throw95 < 40 && g.lo <= a.throw95 && a.throw95 <= g.hi; seen.push(a.throw95.toFixed(1)); } ok(okR, 'large blasts: reach does not depend on the block size and lies inside its range', seen.join(' / ') + ' m'); }
      const big = mk(10, 50), t0 = Date.now(); Sm.run(big, site, { frames: true }); Sf.run(big, site); const ms = Date.now() - t0; ok(big.holes.length === 500 && ms < 3000, '500 holes computed quickly', ms + ' ms'); }
    { const st = TM.P.settings; TM.P.blast = rec; TM.P.blastSite = undefined; const r = TM.WF.blastCheck(); ok(r.decision && r.clear_people_m > r.clear_equipment_m && TM.P.blastSite.points.length === 0, 'one summary for the copilot and the report'); TM.P.blast.summary = JSON.parse(JSON.stringify(rec.summary)); const back = TM.decode(TM.encode(TM.P)); ok(back.blastSite.ppv.K === 1140, 'site inputs are saved with the project'); ok(Object.values(M.SOURCES).every(s => s.en && s.ar && ['confirmed', 'secondary', 'assumption'].includes(s.status)), 'every model entry has a source and a status'); }
    [TM.P.blast, TM.P.blastSite, TM.rt.tin] = keep; if (!keep[1]) delete TM.P.blastSite; }

  console.log('Formats');
  { const s = [{ strNo: 3, closed: true, pts: [[1, 2, 3], [4, 5, 6], [7, 8, 9]] }]; const back = TM.IO.readSTR(TM.IO.writeSTR(s), 't'); ok(back.length === 1 && back[0].closed && back[0].pts.length === 3 && back[0].pts[1][0] === 4 && back[0].pts[1][1] === 5, 'Surpac .str round-trip'); }
  { const csv = 'Hole,East,North,RL,Depth\n"A,1",1,2,3,4\nB,5,6,7,8'; const t = TM.IO.parseCSV(csv); const m = TM.IO.autoMap(t.header, ['hole', 'x', 'y', 'z', 'depth']); ok(t.rows[0][0] === 'A,1' && m.x === 1 && m.z === 3 && m.depth === 4, 'CSV parse + auto-map'); }
  { const enc = TM.encode({ a: new Float32Array([1.5, 2.5]), _rtX: 1 }); const dec = TM.decode(enc); ok(dec.a[1] === 2.5 && dec._rtX === undefined, 'typed array codec'); }
  { const d = TM.IO.writeDXF({ strings: [{ name: 'L1', closed: false, pts: [[0, 0, 0], [1, 1, 1]] }] }); const r = TM.IO.readDXF(d); ok(r.strings.length === 1 && r.strings[0].pts[1][2] === 1, 'DXF round-trip'); }

  { // Surpac binary string + DTM (records: int32 string no, Y X Z doubles, D text \0; DTM triangles index records incl. separators)
    const parts = [], i32 = v => { const b = Buffer.alloc(4); b.writeInt32BE(v); parts.push(b); }, f64 = v => { const b = Buffer.alloc(8); b.writeDoubleBE(v); parts.push(b); }, txt = t => parts.push(Buffer.from(t + '\0', 'latin1'));
    const rec = (sn, y, x, z, d = '') => { i32(sn); f64(y); f64(x); f64(z); txt(d); };
    parts.push(Buffer.from('cube,01-Jan-24,,\n0,0,0,0,0,0,0\n', 'latin1')); i32(0); txt('');
    const P = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]];
    P.slice(0, 4).forEach(p => rec(1, p[1], p[0], p[2], ',low')); rec(0, 0, 0, 0); P.slice(4).forEach(p => rec(2, p[1], p[0], p[2])); rec(0, 0, 0, 0); rec(0, 0, 0, 0, 'END');
    const str = new Uint8Array(Buffer.concat(parts)); const ss = TM.IO.readSTR(str, 'cube'); ok(ss.length === 2 && ss[0].pts.length === 4 && ss[0].desc === 'low' && ss[1].pts[2][2] === 10, 'Surpac binary .str', `${ss.length} strings`);
    parts.length = 0; parts.push(Buffer.from('cube.str,123;algorithm=standard\r\n', 'latin1')); i32(0); txt(''); rec(0, 0, 0, 0, 'END'); i32(1); i32(1); txt(''); i32(2); i32(1); txt('closed=yes');
    const R = k => k < 4 ? k + 1 : k + 2; // record numbers (separator after the 4th point)
    const T = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
    T.forEach((t, n) => { i32(3); i32(n + 1); t.forEach(v => i32(R(v))); i32(0); i32(0); i32(0); txt(''); });
    const m = TM.IO.readDTM(new Uint8Array(Buffer.concat(parts)), 'cube', str); ok(m.triangles === 12 && near(TM.Solid.volume(m), 1000, 1e-6) && TM.Solid.isClosed(m).closed, 'Surpac binary .dtm with companion .str', TM.Solid.volume(m)); }

  console.log('Folder import');
  { const F = TM.Folder, t = (h, rows) => ({ header: h, rows });
    ok(F.classifyTable(t(['hole_id', 'max_depth', 'x east', 'y', 'z'], [['BH01', '15', '470629', '3012805', '950']])).kind === 'collar', 'classifies collar table');
    ok(F.classifyTable(t(['azimuth', 'depth', 'dip', 'hole_id'], [['0', '15', '-90', 'BH01']])).kind === 'survey', 'classifies survey table');
    const a = F.classifyTable(t(['Type', 'depth_from', 'depth_to', 'hole_id', 'sio2'], [['OB', '0', '0.5', 'BH01', '99'], ['Ore', '0.5', '15', 'BH01', '98']])); ok(a.kind === 'assay' && a.gradeCols.length === 1 && a.textCol === 0, 'classifies assay table with a type column');
    ok(F.classifyTable(t(['Hole_ID', 'Sample_ID', 'Depth_From', 'Depth_To', 'Rock_type'], [['L-6', '83', '0.8', '1.6', 'Ps'], ['L-6', '160', '1.6', '1.8', 'Co']])).kind === 'lith', 'sample id column does not turn a geology table into assays');
    const a2 = F.classifyTable(t(['Hole_ID', 'Sample_ID', 'Depth_From', 'Depth_To', 'Thickness (m)', 'SiO2', 'Al2O3'], [['L-6', '83', '0.8', '1.6', '0.8', '57.2', '28.7']])); ok(a2.kind === 'assay' && a2.gradeCols.length === 2 && a2.gradeCols[0] === 5, 'sample id and thickness are not grade fields');
    const topo = t(['East', 'North', 'Elv'], Array.from({ length: 30 }, (_, i) => [String(470000 + i), String(3012000 + i), String(950 + i / 10)])); ok(F.classifyTable(topo).kind === 'topo', 'classifies topography points');
    ok(F.classifyTable(t(['Latitude', 'Longitude', 'Elv'], Array.from({ length: 30 }, () => ['27.2', '38.7', '950']))).kind === 'geo', 'flags lat/long copies');
    const log = F.parseLog(t(['Project Name: X', 'Borehole No: BH 7'], [['Coordinates N: 3012567', ''], ['E: 470185', ''], ['1', '1.5', '0', 'loose sediment, yellowish brown, few gravel.'], ['2', '3', '90', 'sand,well sorted,pale white,fine grains.'], ['3', '4.5', '90', 'sand,well sorted,pale white,fine grains.']]));
    ok(log && log.hole === 'BH 7' && log.E === 470185 && log.intervals.length === 3 && log.intervals[2].from === 3 && F.lithCode(log.intervals[0].desc) === 'OB' && F.lithCode(log.intervals[1].desc) === 'SND', 'parses a borehole log sheet', JSON.stringify(log && log.intervals.map(v => v.to)));
    const g = 'DSAA\n3 2\n0 20\n0 10\n1 6\n1 2 3\n4 5 6\n'; const gp = TM.IO.readSurferGrid(new TextEncoder().encode(g)); ok(gp.length === 18 && gp[3] === 10 && gp[17] === 6, 'reads an ASCII Surfer grid'); }

  console.log('Blender export');
  { const B = TM.Blender;
    ok(TM.BlenderPy === require('fs').readFileSync(path.join(ROOT, 'blender/build_scene.py'), 'utf8'), 'embedded Blender script matches blender/build_scene.py (run tools/embed-blender.js)');
    ok(B.solidKind('Ore_body_2024') === 'ore' && B.stringKind('Licence boundary') === 'boundary' && B.stringKind('Haul road') === 'road', 'classifies solids and strings');
    const sq = n => ({ name: n, closed: true, pts: [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]] });
    ok(B.propKind(sq('Settling_Pond_1'))[0] === 'water' && B.propKind(sq('Workshop'))[0] === 'building' && B.propKind(sq('ROM_pad'))[0] === 'pad' && B.propKind(Object.assign(sq('Workshop'), { closed: false })) === null, 'facility outlines become 3D props');
    const z = B.zip([{ name: 'a.txt', data: 'hello' }, { name: 'd/b.bin', data: new Uint8Array([1, 2, 3]) }], 'pkg'); const u = new Uint8Array(await z.arrayBuffer());
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), eocd = u.length - 22; ok(dv.getUint32(0, true) === 0x04034b50 && dv.getUint32(eocd, true) === 0x06054b50 && dv.getUint16(eocd + 10, true) === 2 && dv.getUint32(14, true) === 0x3610a686, 'writes a valid store-only zip (CRC-32 checked)', u.length + ' bytes'); }

  console.log('Blast video: one result file');
  { ok(TM.BlenderBlastPy === fs.readFileSync(path.join(ROOT, 'blender/build_blast.py'), 'utf8'), 'embedded blast script matches blender/build_blast.py');
    const keep = [TM.P.blast, TM.P.blastSite, TM.rt.tin], poly = [[5000, 8000, 300], [5000, 8020, 300], [5054, 8020, 300], [5054, 8000, 300]], p = { burden: 4, spacing: 4.5, pattern: 'staggered', azimuth: 90, dip: 90, benchH: 10, subdrill: 1, stemming: 3, diameter: 115, explosive: 'ANFO', density: 2.7, delayRow: 67, delayHole: 17, poly }, r = TM.Blast.pattern(p); TM.rt.tin = null; TM.P.blast = { v: 1, kind: 'bench', params: p, holes: r.holes, summary: r.summary, polygon: 'T' }; TM.P.blastSite = undefined; const c = TM.BlastSafety.frame(TM.P.blast).c; TM.BlastSafety.site().points = [{ name: 'House', type: 'house', x: c[0], y: c[1] + 300, z: 300 }];
    const V = TM.BlastVideo, b = V.build(), s = b.scene, m = s.motion, cards = V.cards(b), i16 = new Int16Array(b.motion.buffer), nc = s.ground.inu * s.ground.inw, sim = TM.BlastSim.run(TM.P.blast, null);
    ok(i16.length === m.frames * (m.n * 3 + nc) && s.holes.length === r.holes.length && s.holes.every((h, i) => h.d === r.holes[i].delay), 'the file holds every frame and every firing time');
    { const o = (m.frames - 1) * (m.n * 3 + nc), d = []; for (let k = 0; k < m.n; k++) { const u = i16[o + k * 3] / 100, w = i16[o + k * 3 + 1] / 100; d.push(w - m.front[Math.max(0, Math.min(m.front.length - 1, Math.floor((u - m.u0) / m.cu)))]); } d.sort((x, y) => x - y); ok(near(d[Math.floor(d.length * 0.95)], sim.throw95, 0.03) && near(s.result.reach95_m, sim.throw95, 0.01), 'rock reach in the motion data equals the simulation result', sim.throw95.toFixed(2) + ' m'); }
    ok(s.timemap.every(q => q[1] === 0 && near(q[3], (m.frames - 1) / m.fps, 0.01)) && near(s.timemap[1][2] - s.timemap[1][0], s.timemap[1][3], 0.011) && cards.every(q => q.t[1] > q.t[0] && q.t[1] <= b.dur + 0.01), 'slow motion and real-speed passes cover the whole blast');
    const clock = cards.filter(q => /^clock/.test(q.key)); ok(clock.length > 20 && clock.length <= 62 && /54|60|\d+/.test(clock[clock.length - 1].make('en').lines[0]) && clock[clock.length - 1].make('en').lines[0].startsWith(r.holes.length + ' of ' + r.holes.length), 'the clock ends with every hole fired');
    const mod = cards.find(q => q.key === 'models').make('ar'), dec = cards.find(q => q.key === 'decision').make('en'); ok(mod.big.length === 5 && /غير مُعاير/.test(mod.big[0].v) && dec.title === TM.BlastSafety.DECISION[b.safe.decision][0] && /[\u0600-\u06FF]/.test(s.result.findings.ar[0]) && !/[\u0600-\u06FF]/.test(s.result.findings.en.join('')), 'closing cards state the decision and the calibration of each model, each in its language'); ok(JSON.parse(JSON.stringify(s)).ground.z.length > 100 && s.camera.every(q => q.from.concat(q.to).every(isFinite)), 'scene file is complete');
    [TM.P.blast, TM.P.blastSite, TM.rt.tin] = keep; if (!keep[1]) delete TM.P.blastSite; }

  console.log('Underground');
  { const line = [[0, 0, 100], [100, 0, 100]]; const r = TM.UG.tunnel(line, { type: 'rect', w: 4, h: 4 }); const v = TM.Solid.volume(r.mesh); ok(near(v, 1600, 1) && TM.Solid.isClosed(r.mesh).closed, 'rectangular drive volume = 4×4×100', v.toFixed(1));
    const c = TM.UG.tunnel([[0, 0, 0], [0, 0, 50]], { type: 'circular', w: 4 }); const vc = TM.Solid.volume(c.mesh); ok(Math.abs(vc - Math.PI * 4 * 50) / (Math.PI * 4 * 50) < 0.03, 'circular raise volume ≈ πr²h', vc.toFixed(1));
    const a = TM.UG.profileArea(TM.UG.profile('arched', 5, 5.5, 40)); ok(near(a, 5 * 3 + Math.PI * 6.25 / 2, 0.1), 'arched profile area', a.toFixed(2)); }
  { const r = TM.UG.faceRound({ w: 5, h: 5.5, advance: 3.6, preview: true }); const k = Object.fromEntries(r.by_type.map(x => [x.kind, x.holes])); ok(k.relief === 2 && k.cut >= 8 && k.perimeter > 10 && k.lifter >= 5 && k.easer >= 1, 'face round has every hole type', JSON.stringify(k)); ok(r.powder_factor_kg_m3 > 1 && r.powder_factor_kg_m3 < 4, 'face round powder factor plausible', r.powder_factor_kg_m3 + ' kg/m³'); }
  { const rings = [[[0, 0, 0], [20, 0, 0], [20, 6, 0], [0, 6, 0]], [[0, 0, 20], [20, 0, 20], [20, 6, 20], [0, 6, 20]]]; const so = TM.Solid.make('ST_test', TM.UG.loft(rings)); TM.P.solids.push(so); ok(near(so.volume, 2400, 1) && so.closed, 'lofted stope solid is closed', so.volume.toFixed(0));
    const r = TM.UG.ringDesign({ stope: so.id, collarHeight: 1 }); ok(r.rings >= 8 && r.holes > 20 && r.powder_factor_kg_t > 0.2 && r.powder_factor_kg_t < 1.2, 'ring design inside a stope', JSON.stringify({ rings: r.rings, holes: r.holes, pf: r.powder_factor_kg_t })); TM.P.solids.pop(); TM.P.blast = null; }

  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
