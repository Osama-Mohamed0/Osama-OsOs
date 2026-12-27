/* TerraMind Studio — drill & blast: pattern layout inside a polygon, per-hole charging, tie-up sequence, charge per 8 ms window, burden relief.
   Blast record (TM.P.blast), contract version 1 — every later module (safety engine, simulation, video) reads this and nothing else:
     { v, kind: 'bench'|'ring'|'face', params, polygon, holes: [...], summary: {...} }
   Hole: { id, row, col, x, y, z (collar), ex, ey, ez (toe), length m, diameter mm, explosive, stemming m (length without charge at the collar; null = not a single column),
           charge kg, delay ms (first charge), decks: [{ top, bot (depth m), kg, delay, explosive? }] only when the hole has several charges, rule: the charge rule they came from,
           role: 'presplit' | 'trim' for wall holes (kept after the production holes; they do not break the bench), kgm: decoupled charge per metre }
   ties: [{ a, b, ms }], starts: [{ id, ms }] when the blast was tied by hand } */
(function (TM) {
  'use strict';
  const B = TM.Blast = {}, L = (e, a) => TM.L ? TM.L(e, a) : e;
  B.VERSION = 1;
  B.WINDOW_MS = 8; // charges firing within any 8 ms count as one (30 CFR 816.67)
  B.EXPLOSIVES = { ANFO: 0.82, Emulsion: 1.20, 'Heavy ANFO 50/50': 1.10, 'Packaged emulsion': 1.15 };
  const numOr = (v, d) => v == null || v === '' || !isFinite(+v) ? d : +v;
  B.kgPerMetre = (diameter, explosive, fallback) => Math.PI * Math.pow(diameter / 2000, 2) * (B.EXPLOSIVES[explosive] || fallback || 0.82) * 1000;

  // opts: {poly:[[x,y,z]], burden, spacing, pattern:'square'|'staggered', azimuth (row direction, deg), dip (deg from horizontal, 90 = vertical),
  //        faceSide:'right'|'left' (free face, looking along the row azimuth; row 1 is next to it), benchH, subdrill, stemming, diameter (mm),
  //        explosive, density (rock t/m3), delayRow (ms), delayHole (ms), scatterPct (detonator scatter, 1 sigma as % of the delay)}
  B.pattern = function (o) {
    for (const [k, n] of [['burden', L('Burden', 'البردن')], ['spacing', L('Spacing', 'التباعد')], ['benchH', L('Bench height', 'ارتفاع المصطبة')], ['diameter', L('Diameter', 'القطر')]]) if (!(+o[k] > 0)) throw new Error(n + L(' must be greater than zero.', ' يجب أن يكون أكبر من صفر.'));
    const dipDeg = numOr(o.dip, 90); if (!(dipDeg > 0 && dipDeg <= 90)) throw new Error(L('Hole dip must be above 0° and at most 90°.', 'ميل الثقب يجب أن يكون أكبر من 0° ولا يزيد عن 90°.'));
    const subdrill = numOr(o.subdrill, 0), stemming = numOr(o.stemming, 0), dRow = numOr(o.delayRow, 67), dHole = numOr(o.delayHole, 17);
    if (stemming < 0 || dRow < 0 || dHole < 0) throw new Error(L('Stemming and delays cannot be negative.', 'الحشو والتأخيرات لا تكون سالبة.'));
    const poly = o.poly, zc = o.rl != null ? o.rl : poly.reduce((a, p) => a + p[2], 0) / poly.length;
    const az = (o.azimuth || 0) * TM.D2R, ux = Math.sin(az), uy = Math.cos(az), vx = uy, vy = -ux; // u = along row (spacing), v = across rows (burden), +v = right of the row azimuth
    const c = TM.Str.centroid(poly); let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    for (const p of poly) { const du = (p[0] - c[0]) * ux + (p[1] - c[1]) * uy, dv = (p[0] - c[0]) * vx + (p[1] - c[1]) * vy; umin = Math.min(umin, du); umax = Math.max(umax, du); vmin = Math.min(vmin, dv); vmax = Math.max(vmax, dv); }
    // distance from the free-face edge of the boundary to the first row. New designs use one full burden; designs without the value were laid out at half a burden.
    const fo = numOr(o.frontOffset, o.burden / 2); if (!(fo > 0)) throw new Error(L('The first-row distance must be greater than zero.', 'مسافة الصف الأول يجب أن تكون أكبر من صفر.'));
    const holes = []; let row = 0, line = 0; const side = o.faceSide === 'left' ? -1 : 1;
    const dip = dipDeg * TM.D2R, len = (+o.benchH + subdrill) / Math.sin(dip), dirH = Math.cos(dip) * side; // inclined holes lean out toward the free face
    for (let w = fo; w <= vmax - vmin + 1e-6; w += +o.burden, line++) {
      const v = side > 0 ? vmax - w : vmin + w, shift = o.pattern === 'staggered' && line % 2 ? o.spacing / 2 : 0; let col = 0;
      for (let u = umin + o.spacing / 2 + shift; u <= umax; u += +o.spacing) {
        const x = c[0] + u * ux + v * vx, y = c[1] + u * uy + v * vy, m = (fo - o.burden / 2) * side; if (!TM.Surf.pointInPoly(x + vx * m, y + vy * m, poly)) continue; // the rock a hole breaks lies in front of it: its middle must be inside the boundary
        const z = o.collarOnTopo ? (TM.topoZ(x, y) || zc) : zc; if (!col) row++;
        holes.push({ id: `R${String(row).padStart(2, '0')}H${String(++col).padStart(2, '0')}`, row, col, x, y, z, ex: x + vx * len * dirH, ey: y + vy * len * dirH, ez: z - len * Math.sin(dip), length: len });
      }
    }
    const kgm = B.kgPerMetre(o.diameter, o.explosive, o.explDensity);
    holes.forEach(h => { h.diameter = +o.diameter; h.explosive = o.explosive || 'ANFO'; h.stemming = Math.min(stemming, h.length); h.charge = Math.max(0, h.length - stemming) * kgm; h.delay = (h.row - 1) * dRow + (h.col - 1) * dHole; });
    if (o.seq) B.sequence(holes, o); if (+o.decks > 1) holes.forEach(h => B.splitDecks(h, +o.decks, numOr(o.deckStem, 2), numOr(o.deckDelay, 25), kgm));
    const volume = TM.Str.area(poly) * o.benchH, dens = o.density || TM.P.settings.density;
    const rec = { v: B.VERSION, kind: 'bench', params: Object.assign({}, o, { poly: undefined }), holes, summary: { rows: row, volume_bcm: volume, tonnes: volume * dens, t_per_hole: o.burden * o.spacing * o.benchH * dens } };
    B.recompute(rec); return { holes, summary: rec.summary };
  };

  // ---------------------------------------------------------------- firing sequence and decks
  // seq: 'left' / 'right' = from that end of the rows, 'centre' = V opening from the middle of the first row.
  // The step along a row comes from the hole's position, not from its number, so rows of different lengths stay in step.
  B.sequence = function (holes, o) {
    const a = (+o.azimuth || 0) * Math.PI / 180, ux = Math.sin(a), uy = Math.cos(a), sp = +o.spacing, dR = numOr(o.delayRow, 67), dH = numOr(o.delayHole, 17), u = holes.map(h => h.x * ux + h.y * uy), lo = u.reduce((p, c) => Math.min(p, c), Infinity), hi = u.reduce((p, c) => Math.max(p, c), -Infinity);
    let p0 = o.seq === 'right' ? hi : lo; if (o.seq === 'centre') { const r1 = holes.map((h, i) => [h.row, u[i]]).filter(q => q[0] === 1).map(q => q[1]), m = r1.reduce((p, c) => p + c, 0) / r1.length; p0 = r1.reduce((p, c) => Math.abs(c - m) < Math.abs(p - m) - 1e-6 ? c : p); }
    const t = holes.map((h, i) => (h.row - 1) * dR + Math.floor(Math.abs(u[i] - p0) / sp + 0.02) * dH), t0 = t.reduce((p, c) => Math.min(p, c), Infinity); // the first hole fires at zero even when no hole sits at the corner of an irregular boundary
    holes.forEach((h, i) => { const d = t[i] - t0; if (h.decks) h.decks.forEach(k => { k.delay += d - h.delay; }); h.delay = d; }); return holes;
  };
  // n equal charges with inert decks between them; the lowest charge fires first and each one above it `gap` ms later
  B.splitDecks = function (h, n, inert, gap, kgm) {
    const len = (h.length - h.stemming - (n - 1) * inert) / n; if (!(len > 0)) throw new Error(`${h.id}: ` + L('the hole is too short for this number of decks.', 'الثقب أقصر من عدد الطبقات المطلوب.')); h.decks = Array.from({ length: n }, (_, i) => { const top = h.stemming + i * (len + inert); return { top, bot: top + len, kg: len * kgm, delay: h.delay + (n - 1 - i) * gap }; }); h.charge = len * n * kgm; return h;
  };
  B.isWall = h => h.role === 'presplit' || h.role === 'trim';
  // the blast without its wall holes: what breaks and moves the bench
  B.production = function (rec) { return rec.holes.some(B.isWall) ? Object.assign({}, rec, { holes: rec.holes.filter(h => !B.isWall(h)) }) : rec; };
  // Charge rule, from the bottom of the hole up: { t: 'charge', ex, by: 'm' | 'kg' | 'fill', v } · { t: 'inert' | 'air', v (m) }. What is left at the collar is stemming, never shorter than `stem`.
  // Charges with inert or air between them fire one after another, `gap` ms apart, the lowest first; touching charges fire together.
  B.loadRule = function (h, rule, stem, gap) {
    const err = (e, a) => { throw new Error(`${h.id}: ` + L(e, a)); }; if (!rule.some(r => r.t === 'charge')) err('the rule has no explosive.', 'القاعدة بلا متفجر.'); if (rule.filter(r => r.by === 'fill').length > 1) err('only one charge can fill the rest of the hole.', 'شحنة واحدة فقط يمكنها ملء باقي الثقب.');
    const seg = rule.map(r => { if (r.t !== 'charge') { if (!(+r.v > 0)) err('inert and air lengths must be greater than zero.', 'أطوال الفواصل يجب أن تكون أكبر من صفر.'); return { r, len: +r.v }; } if (!B.EXPLOSIVES[r.ex]) err('unknown explosive ' + r.ex, 'متفجر غير معروف ' + r.ex); const kgm = B.kgPerMetre(h.diameter, r.ex); if (r.by !== 'fill' && !(+r.v > 0)) err('charge amounts must be greater than zero.', 'كميات الشحن يجب أن تكون أكبر من صفر.'); return { r, kgm, len: r.by === 'fill' ? null : r.by === 'kg' ? r.v / kgm : +r.v }; });
    const used = seg.reduce((a, q) => a + (q.len || 0), 0), left = h.length - stem - used, fill = seg.find(q => q.len == null); if (left < (fill ? 0.1 : -1e-6)) err(`the rule needs ${(used + stem + (fill ? 0.1 : 0)).toFixed(1)} m and the hole is ${h.length.toFixed(1)} m.`, `القاعدة تحتاج ${(used + stem + (fill ? 0.1 : 0)).toFixed(1)} م وطول الثقب ${h.length.toFixed(1)} م.`); if (fill) fill.len = left;
    let bot = h.length, g = -1, split = true; const d = []; for (const q of seg) { const top = bot - q.len; if (q.r.t === 'charge') { if (split) g++; split = false; d.unshift({ top, bot, kg: q.len * q.kgm, delay: h.delay + g * gap, explosive: q.r.ex }); } else split = true; bot = top; }
    h.decks = d; h.rule = rule.map(r => Object.assign({}, r)); h.deckGap = gap; h.stemming = d[0].top; h.charge = d.reduce((a, q) => a + q.kg, 0); h.explosive = d.reduce((a, q) => q.kg > a.kg ? q : a).explosive; return h;
  };
  B.noRws = (h, table) => { const d = (h.decks || []).map(q => q.explosive || h.explosive).find(n => !table[n]); return d || h.explosive; };
  B.setDelay = function (h, t) { const d = t - h.delay; if (h.decks) h.decks.forEach(k => { k.delay += d; }); h.delay = t; return h; };
  B.deckTimes = function (h, gap) { let g = 0; for (let i = h.decks.length - 1; i >= 0; i--) { if (i < h.decks.length - 1 && (!h.rule || h.decks[i + 1].top - h.decks[i].bot > 0.01)) g++; h.decks[i].delay = h.delay + g * gap; } h.deckGap = gap; return h; };
  // relative weight strength of what is really in the hole (null when one product has no value)
  B.holeRws = function (h, table, one) { if (one > 0) return one; if (!h.decks) return table[h.explosive] || null; let s = 0; for (const d of h.decks) { const r = table[d.explosive || h.explosive]; if (!r) return null; s += r * d.kg; } return s / h.charge; };
  // every separate charge with its own firing time — what vibration sees
  B.events = function (holes) { const e = []; for (const h of holes) { if (!(h.charge > 0)) continue; if (h.decks) for (const d of h.decks) e.push({ id: h.id, h, charge: d.kg, delay: d.delay }); else e.push({ id: h.id, h, charge: h.charge, delay: h.delay }); } return e; };

  // ---------------------------------------------------------------- charge per delay window
  // Largest charge firing inside any window [t, t + win): two charges exactly `win` apart do not share a window.
  B.window = function (holes, win = B.WINDOW_MS) {
    const s = B.events(holes).sort((a, b) => a.delay - b.delay); let i = 0, kg = 0; const best = { kg: 0, holes: 0, t0: 0, ids: [] }; let lo = 0, hi = -1;
    for (let j = 0; j < s.length; j++) { kg += s[j].charge; while (i < j && s[j].delay - s[i].delay >= win - 1e-6) kg -= s[i++].charge; if (kg > best.kg + 1e-9) { best.kg = kg; best.t0 = s[i].delay; lo = i; hi = j; } }
    best.ids = [...new Set(s.slice(lo, hi + 1).map(h => h.id))]; best.holes = best.ids.length; best.charges = hi - lo + 1; return best;
  };
  B.maxPerDelay = (holes, win) => B.window(holes, win).kg;
  // Same window with detonator scatter: Monte Carlo on normally distributed firing times (sigma = pct % of the nominal delay). Seeded, so repeatable.
  B.windowScatter = function (holes, pct, n) {
    const s = B.events(holes); if (!(pct > 0) || !s.length) return null; n = n || (s.length > 600 ? 100 : 300);
    const rnd = TM.rng(8016), gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd()), out = [];
    for (let k = 0; k < n; k++) out.push(B.window(s.map(h => ({ charge: h.charge, delay: h.delay * (1 + gauss() * pct / 100) }))).kg);
    out.sort((a, b) => a - b); return { mean: out.reduce((a, v) => a + v, 0) / n, p95: out[Math.min(n - 1, Math.ceil(0.95 * n) - 1)], runs: n };
  };

  // ---------------------------------------------------------------- burden relief (ms per metre of burden)
  // For each hole behind the first row: time since the last of its nearest neighbours in the row ahead fired, divided by the burden.
  // null = first row, no charge, or no row directly ahead. <= 0 means the hole fires before its burden is free to move.
  B.relief = function (rec) {
    const p = rec.params || {}, burden = +(rec.kind === 'ring' ? p.ringBurden : p.burden); rec.holes.forEach(h => { h.relief = null; }); if (rec.kind === 'face' || !(burden > 0)) return null;
    const rows = new Map(); rec.holes.forEach(h => { if (h.charge > 0 && !B.isWall(h)) (rows.get(h.row) || rows.set(h.row, []).get(h.row)).push(h); });
    const keys = [...rows.keys()].sort((a, b) => a - b), reach = 2 * Math.max(burden, +p.spacing || 0); const vals = [];
    for (let k = 1; k < keys.length; k++) for (const h of rows.get(keys[k])) {
      let dm = Infinity; const front = rows.get(keys[k - 1]).map(f => { const d = Math.hypot(f.x - h.x, f.y - h.y, f.z - h.z); dm = Math.min(dm, d); return [d, f.delay]; }); if (dm > reach) continue;
      h.relief = (h.delay - Math.max(...front.filter(f => f[0] <= dm * 1.05).map(f => f[1]))) / burden; vals.push(h.relief);
    }
    return vals.length ? { min: vals.reduce((a, v) => Math.min(a, v), Infinity), max: vals.reduce((a, v) => Math.max(a, v), -Infinity), early: vals.filter(v => v <= 0).length, short: vals.filter(v => v > 0 && v < 3).length } : null;
  };

  // ---------------------------------------------------------------- record: totals, upgrade of old projects, per-hole edits
  B.recompute = function (rec) {
    const s = rec.summary, hs = rec.holes, prod = hs.filter(h => !B.isWall(h)), loaded = prod.filter(h => h.charge > 0), pkg = prod.reduce((a, h) => a + h.charge, 0); s.holes = hs.length; s.wall_holes = hs.length - prod.length;
    if (rec.kind !== 'face') s.drill_m = hs.reduce((a, h) => a + h.length, 0);
    s.explosive_kg = hs.reduce((a, h) => a + h.charge, 0); s.charge_kg_per_hole = loaded.length ? pkg / loaded.length : 0;
    s.powder_factor_kg_t = s.tonnes ? pkg / s.tonnes : 0; s.powder_factor_kg_m3 = s.volume_bcm ? pkg / s.volume_bcm : 0; s.yield_t_per_m = s.drill_m ? s.tonnes / s.drill_m : 0;
    const w = B.window(hs), sc = B.windowScatter(hs, +(rec.params || {}).scatterPct); s.max_kg_per_delay = w.kg; s.mic = { window_ms: B.WINDOW_MS, kg: w.kg, holes: w.holes, t0_ms: w.t0, ids: w.ids, p95_kg: sc ? sc.p95 : null };
    s.relief = B.relief(rec); return rec;
  };
  // Bring a blast from any earlier version to the current contract. Returns {before, after} when the 8 ms charge changed.
  B.upgrade = function (rec) {
    if (!rec || !rec.holes || !rec.summary || rec.v >= B.VERSION) return null; const p = rec.params || {}, before = rec.summary.max_kg_per_delay || 0;
    rec.kind = rec.kind || 'bench'; rec.params = p;
    rec.holes.forEach(h => { if (h.diameter == null) h.diameter = +(h.dia || p.diameter) || null; if (h.explosive == null) h.explosive = p.explosive || 'ANFO'; if (h.stemming === undefined) h.stemming = rec.kind === 'face' ? null : h.uncharged != null ? h.uncharged : numOr(p.stemming, null); });
    rec.v = B.VERSION; B.recompute(rec); const after = rec.summary.max_kg_per_delay; return Math.abs(after - before) > 0.5 ? { before, after } : null;
  };
  // "R02" = whole row, "R01H03" = one hole, comma separated; empty = all
  B.select = function (rec, text) {
    const t = String(text || '').toUpperCase().split(/[,،;\s]+/).filter(Boolean); if (!t.length) return rec.holes.slice();
    const row = h => String(h.id).toUpperCase().replace(/-?H?\d+$/, ''); return rec.holes.filter(h => t.some(k => String(h.id).toUpperCase() === k || row(h) === k));
  };
  // patch: {explosive, stemming | charge, delay, shift}. Charge and stemming stay consistent on a single column; decked rounds take a charge only.
  B.editHole = function (h, patch, kind) {
    const q = Object.assign({}, h), has = k => patch[k] != null && patch[k] !== ''; const num = k => { const v = +patch[k]; if (!isFinite(v)) throw new Error(`${h.id}: ${k} = "${patch[k]}" ` + L('is not a number.', 'ليس رقماً.')); return v; };
    if (has('stemming') && has('charge')) throw new Error(`${h.id}: ` + L('give stemming or charge, not both.', 'أدخل الحشو أو الشحنة، لا الاثنين.'));
    if (has('explosive')) { const n = Object.keys(B.EXPLOSIVES).find(k => k.toLowerCase() === String(patch.explosive).trim().toLowerCase()); if (!n) throw new Error(`${h.id}: ` + L('unknown explosive ', 'متفجر غير معروف ') + patch.explosive); if (n !== q.explosive) { if (q.stemming == null) q.charge *= B.EXPLOSIVES[n] / (B.EXPLOSIVES[q.explosive] || B.EXPLOSIVES[n]); q.explosive = n; } }
    // as drilled: the toe moves along the hole; the explosive column takes up the difference
    if (has('length')) { const l = num('length'); if (!(l > 0) || kind === 'face') throw new Error(`${h.id}: ` + L('length must be greater than zero.', 'الطول يجب أن يكون أكبر من صفر.')); const k = l / q.length; q.ex = q.x + (q.ex - q.x) * k; q.ey = q.y + (q.ey - q.y) * k; q.ez = q.z + (q.ez - q.z) * k; q.length = l; if (q.stemming != null && !has('charge')) { if (q.stemming > l) throw new Error(`${h.id}: ` + L('the drilled length is shorter than the stemming.', 'الطول المحفور أقصر من الحشو.')); if (!has('stemming')) patch = Object.assign({}, patch, { stemming: q.stemming }); } }
    if (q.decks && (has('explosive') || has('stemming') || has('charge') || has('length') || patch.stemming != null)) return B.editDecks(h, q, patch, kind);
    const column = kind !== 'face' && q.diameter > 0 && q.stemming != null, kgm = column ? q.kgm || B.kgPerMetre(q.diameter, q.explosive) : 0;
    if (has('stemming')) { if (!column) throw new Error(`${h.id}: ` + L('stemming cannot be edited on this round; edit the charge.', 'لا يمكن تعديل الحشو في هذه الجولة، عدّل الشحنة.')); q.stemming = num('stemming'); if (q.stemming < 0 || q.stemming > q.length) throw new Error(`${h.id}: ` + L('stemming must be between 0 and the hole length.', 'الحشو يجب أن يكون بين صفر وطول الثقب.')); }
    if (column && (has('stemming') || has('explosive'))) q.charge = (q.length - q.stemming) * kgm;
    if (has('charge')) { q.charge = num('charge'); if (q.charge < 0) throw new Error(`${h.id}: ` + L('charge cannot be negative.', 'الشحنة لا تكون سالبة.')); if (column) { const st = q.length - q.charge / kgm; if (st < -0.005) throw new Error(`${h.id}: ` + L(`the hole holds at most ${(q.length * kgm).toFixed(1)} kg.`, `أقصى سعة للثقب ${(q.length * kgm).toFixed(1)} كغ.`)); q.stemming = Math.max(0, st); } }
    if (has('delay')) q.delay = num('delay'); if (has('shift')) q.delay += num('shift'); if (q.decks) q.decks = q.decks.map(d => Object.assign({}, d, { delay: d.delay + q.delay - h.delay })); if (q.delay < 0) throw new Error(`${h.id}: ` + L('delay cannot be negative.', 'التأخير لا يكون سالباً.'));
    if (q.uncharged != null && q.stemming != null) q.uncharged = q.stemming; return q;
  };
  // Decked hole: keep the number of charges, the inert length between them and their delays; a charge entry changes every deck in proportion
  B.editDecks = function (h, q, patch, kind) {
    const n = h.decks.length, inert = n > 1 ? h.decks[1].top - h.decks[0].bot : 0, gap = n > 1 ? h.decks[0].delay - h.decks[1].delay : 0, kgm = B.kgPerMetre(q.diameter, q.explosive), st = patch.stemming != null && patch.stemming !== '' ? +patch.stemming : q.stemming, d = patch.delay != null && patch.delay !== '' ? +patch.delay : h.delay, dly = d + (+patch.shift || 0); if (!(dly >= 0)) throw new Error(`${h.id}: ` + L('delay cannot be negative.', 'التأخير لا يكون سالباً.')); q.decks = undefined; q.delay = dly; if (!h.rule) q.stemming = st; if (!(st >= 0)) throw new Error(`${h.id}: ` + L('stemming must be between 0 and the hole length.', 'الحشو يجب أن يكون بين صفر وطول الثقب.'));
    if (h.rule) { if (patch.explosive != null && patch.explosive !== '' && patch.explosive !== h.explosive) throw new Error(`${h.id}: ` + L('this hole has a charge rule; change the product in the rule.', 'هذا الثقب له قاعدة شحن؛ غيّر المنتج من القاعدة.')); B.loadRule(q, h.rule, st, h.deckGap); } else B.splitDecks(q, n, inert, gap, kgm); if (patch.charge != null && patch.charge !== '') { const k = +patch.charge / q.charge; if (!(k > 0) || k > 1.005) throw new Error(`${h.id}: ` + L(`the decks hold at most ${q.charge.toFixed(1)} kg.`, `أقصى سعة للطبقات ${q.charge.toFixed(1)} كغ.`)); q.decks.forEach(c => { c.kg *= k; c.top = c.bot - (c.bot - c.top) * k; }); q.charge = +patch.charge; q.stemming = q.decks[0].top; } return q;
  };
  // edits: [[holeId, patch], …] — all or nothing: a bad row changes no hole
  B.apply = function (rec, edits) {
    const at = new Map(rec.holes.map((h, i) => [String(h.id).toUpperCase(), i])), next = rec.holes.slice();
    for (const [id, patch] of edits) { const i = at.get(String(id).trim().toUpperCase()); if (i == null) throw new Error(L('Hole not in this blast: ', 'ثقب غير موجود في هذا التفجير: ') + id); const q = B.editHole(next[i], patch, rec.kind); if (rec.starts && rec.starts.length && Math.abs(q.delay - next[i].delay) > 0.06) throw new Error(`${q.id}: ` + L('this blast is tied by hand; change its delays in the tie-up window.', 'هذا التفجير مربوط يدوياً؛ غيّر التأخيرات من نافذة الربط.')); next[i] = q; }
    rec.holes = next; rec.edited = true; B.recompute(rec); return edits.length;
  };
  B.CSV_HEADER = ['hole', 'row', 'collar_e', 'collar_n', 'collar_rl', 'toe_e', 'toe_n', 'toe_rl', 'length_m', 'charge_kg', 'delay_ms', 'stemming_m', 'diameter_mm', 'explosive', 'relief_ms_m', 'decks', 'role'];
  B.csvRows = rec => rec.holes.map(h => [h.id, h.row, ...[h.x, h.y, h.z, h.ex, h.ey, h.ez].map(v => +v.toFixed(3)), +h.length.toFixed(2), +h.charge.toFixed(1), h.delay, h.stemming == null ? '' : +h.stemming.toFixed(2), h.diameter == null ? '' : h.diameter, h.explosive || '', h.relief == null ? '' : +h.relief.toFixed(1), h.decks ? h.decks.map(d => `${d.top.toFixed(2)}-${d.bot.toFixed(2)}m ${d.kg.toFixed(1)}kg ${d.explosive || h.explosive} @${d.delay}ms`).join(' | ') : '', h.role || '']);
  // Table with a "hole" column plus any of charge_kg / stemming_m / delay_ms / explosive. When both charge and stemming are given the charge (what was loaded) wins.
  B.editsFromTable = function (header, rows) {
    const H = header.map(h => String(h).trim().toLowerCase()), col = (...n) => H.findIndex(h => n.includes(h)); const c = { id: col('hole', 'id', 'hole_id', 'الثقب'), charge: col('charge_kg', 'charge', 'kg'), stemming: col('stemming_m', 'stemming'), delay: col('delay_ms', 'delay', 'ms'), explosive: col('explosive'), length: col('length_m', 'length', 'drilled_length_m') };
    if (c.id < 0 || (c.charge < 0 && c.stemming < 0 && c.delay < 0 && c.explosive < 0 && c.length < 0)) throw new Error(L('The table needs a "hole" column and at least one of: charge_kg, stemming_m, delay_ms, explosive, length_m.', 'يحتاج الجدول عمود hole وواحداً على الأقل من: charge_kg أو stemming_m أو delay_ms أو explosive أو length_m.'));
    return rows.filter(r => r[c.id] != null && String(r[c.id]).trim() !== '').map(r => { const p = {}; for (const k of ['charge', 'stemming', 'delay', 'explosive', 'length']) if (c[k] >= 0 && r[c[k]] != null && String(r[c[k]]).trim() !== '') p[k] = r[c[k]]; if (p.charge != null) delete p.stemming; return [r[c.id], p]; });
  };
})(typeof window !== 'undefined' ? window.TM : globalThis.TM);
