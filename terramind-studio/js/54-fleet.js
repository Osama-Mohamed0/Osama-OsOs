/* TerraMind Studio — haulage: truck speed from engine power and resistance, cycle time by bench depth, trucks and loaders needed every year, and the mining cost built up from them. */
(function (TM) {
  'use strict';
  const F = TM.Fleet = {}, L = (e, a) => TM.L(e, a);
  F.defaults = () => ({ payload: 91, tare: 73, power: 758, eff: 85, rr: 2.5, vFlat: 40, vDown: 25, vMax: 45, bucket: 10.5, fill: 90, swell: 1.35, loadPass: 0.6, spot: 0.8, dump: 1.2, queue: 1.5, avail: 85, util: 80, hours: 8000, maxTrucks: 60, dPlant: 1200, dDump: 900, inPit: 200, truckHr: 165, loaderHr: 420, drillBlast: 0.75, support: 0.35, truckCost: 1.6e6, loaderCost: 4.5e6 }); // 91 t class rigid truck; costs are starting assumptions in $
  // steady speed (km/h) of a truck of mass m (t) on a total resistance of g+rr (%), limited by vMax
  F.speed = (kW, eff, m, res, vMax) => res <= 0 ? vMax : Math.min(vMax, kW * eff / 100 / (m * 9.81 * res / 100) * 3.6);
  // one-way: metres in pit (flat), ramp up of `depth` m at grade %, metres outside. Minutes for the whole cycle
  F.cycle = function (o, depth, gradeRamp, dOut, density) {
    const ramp = Math.max(0, depth) / (gradeRamp / 100), len = ramp * Math.hypot(1, gradeRamp / 100), gvw = o.payload + o.tare, up = F.speed(o.power, o.eff, gvw, gradeRamp + o.rr, o.vMax), fl = Math.min(o.vFlat, F.speed(o.power, o.eff, gvw, o.rr, o.vMax)), em = Math.min(o.vMax, F.speed(o.power, o.eff, o.tare, o.rr, o.vMax)), t = (m, v) => m / 1000 / v * 60, haul = t(o.inPit + dOut, fl) + t(len, up), back = t(o.inPit + dOut, em) + t(len, o.vDown), bt = o.bucket * o.fill / 100 * density / o.swell, passes = Math.max(1, Math.ceil(o.payload / bt - 0.15)), load = passes * o.loadPass; return { min: haul + back + load + o.spot + o.dump + o.queue, haul, back, load, passes, up, len };
  };
  // plan: WF.plan(); every year gives moved tonnes, mean RL and split of ore and waste
  F.plan = function (plan, o, s = TM.P.settings) {
    const top = plan.years.reduce((a, y) => Math.max(a, y.rlFrom > -Infinity ? y.rlFrom : -Infinity), -Infinity) + s.benchH, dens = s.density, hr = o.hours * o.avail / 100 * o.util / 100; if (!isFinite(top)) throw new Error(L('The schedule has no mined benches.', 'الجدول بلا مصاطب محفورة.')); let tonnes = 0, cost = 0, maxT = 0, maxL = 0;
    const rows = plan.years.filter(y => y.moved > 0).map(y => { const depth = Math.max(0, top - y.rl), ore = y.ore + y.low, co = F.cycle(o, depth, s.rampGrade, o.dPlant, dens), cw = F.cycle(o, depth, s.rampGrade, o.dDump, dens), trips = [ore / o.payload, y.waste / o.payload], th = (trips[0] * co.min + trips[1] * cw.min) / 60, lh = (trips[0] + trips[1]) * (co.load + o.spot) / 60, trucks = Math.ceil(th / hr - 1e-6), loaders = Math.ceil(lh / hr - 1e-6), c = th * o.truckHr + lh * o.loaderHr + y.moved * (o.drillBlast + o.support); tonnes += y.moved; cost += c; maxT = Math.max(maxT, trucks); maxL = Math.max(maxL, loaders); return { year: y.year, moved: y.moved, depth, cycle: (trips[0] * co.min + trips[1] * cw.min) / Math.max(1e-9, trips[0] + trips[1]), trucks, loaders, truckHours: th, unit: c / y.moved, speedUp: co.up, passes: co.passes }; });
    // straight line of haulage cost against depth: what the optimiser should use
    const c0 = d => { const c = F.cycle(o, d, s.rampGrade, o.dDump, dens); return (c.min / 60 * o.truckHr + (c.load + o.spot) / 60 * o.loaderHr) / o.payload + o.drillBlast + o.support; }; return { rows, unit: tonnes ? cost / tonnes : 0, trucks: maxT, loaders: maxL, capital: maxT * o.truckCost + maxL * o.loaderCost, base: c0(0), per10m: (c0(200) - c0(0)) / 20 };
  };
})(typeof window !== 'undefined' ? window.TM : globalThis.TM);
