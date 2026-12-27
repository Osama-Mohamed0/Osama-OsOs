/* TerraMind Studio — blast model registry: every equation, constant and limit used by the blast engine, with its source and how far it was confirmed.
   Rule: no number reaches the user without an entry here. status: 'confirmed' = read in the primary source or matched in two independent ones,
   'secondary' = one secondary source, 'assumption' = engineering choice of this program (always labelled as such in the interface). */
(function (TM) {
  'use strict';
  const M = TM.BlastModels = {}, G = 9.80665, FT = 0.3048, LB = 0.45359237, PSI = 6894.757;
  M.G = G;
  M.Z95 = 1.645; // one-sided 95 %

  M.SOURCES = {
    ppv: { status: 'secondary', en: 'Scaled-distance law PPV = K (D/√W)^−B; default K 1140, B 1.6 as used by Kirra after AS 2187.2', ar: 'قانون المسافة المقيسة PPV = K (D/√W)^−B؛ القيم الافتراضية K 1140 وB 1.6 كما في Kirra نقلاً عن AS 2187.2' },
    window: { status: 'confirmed', en: 'Charges within any 8 ms are added: 30 CFR 816.67', ar: 'جمع الشحنات خلال أي 8 مللي ثانية: ‎30 CFR 816.67' },
    air: { status: 'confirmed', en: 'USBM RI 8485 (1980), Table B-1, quarry blasts', ar: 'USBM RI 8485 ‏(1980)، الجدول B-1، تفجيرات المحاجر' },
    weather: { status: 'secondary', en: 'Temperature inversion and wind shear: up to +20 dB (Hunter Valley study)', ar: 'الانعكاس الحراري وقص الرياح: زيادة حتى 20 ديسيبل (دراسة Hunter Valley)' },
    fly: { status: 'confirmed', en: 'Richards & Moore: face burst and cratering, L = (K²/g)(√m/B)^2.6; K 13.5 soft to 27 hard, up to 37 observed', ar: 'Richards & Moore: انفجار الوجه والقذف من الفوهة، L = (K²/g)(√m/B)^2.6؛ K من 13.5 للّين إلى 27 للصلب، ورُصد حتى 37' },
    clear: { status: 'confirmed', en: 'Clearance factors 4 for people, 2 for equipment: Richards & Moore; Moore & Richards 2005', ar: 'معاملا الإخلاء 4 للأفراد و2 للمعدات: Richards & Moore؛ وMoore & Richards 2005' },
    lund: { status: 'secondary', en: 'Lundborg: 4.6 d^⅔ with a free face, 30 d^⅔ for a fully confined charge (d in mm)', ar: 'Lundborg: ‏4.6 d^⅔ مع وجه حر، و30 d^⅔ لشحنة محصورة تماماً (القطر بالمليمتر)' },
    roth: { status: 'secondary', en: 'Roth 1979 (Gurney): v = 0.44·VOD·√(c/m); needs the VOD of the product', ar: 'Roth 1979 ‏(Gurney): ‏v = 0.44·VOD·√(c/m)؛ يحتاج سرعة انفجار المنتج VOD' },
    wave: { status: 'assumption', en: 'Vibration waves that arrive together count together (as in Maptek BlastLogic); P-wave speed 4500 m/s unless measured', ar: 'الموجات التي تصل معاً تُجمع معاً (كما في Maptek BlastLogic)؛ سرعة موجة P ‏4500 م/ث ما لم تُقس' },
    konya: { status: 'confirmed', en: 'Konya & Walter, FHWA-HI-92-001 (1991): burden, spacing, stemming 0.7 B, subdrill 0.3 B', ar: 'Konya & Walter، ‏FHWA-HI-92-001 ‏(1991): البردن والتباعد والحشو 0.7 B والحفر الإضافي 0.3 B' },
    ash: { status: 'secondary', en: 'Ash ratios in USBM IC 8550 (Pugliese 1972)', ar: 'نسب Ash في USBM IC 8550 ‏(Pugliese 1972)' },
    jimeno: { status: 'secondary', en: 'López Jimeno (2003) table by rock strength, 65–165 mm holes', ar: 'جدول López Jimeno ‏(2003) حسب مقاومة الصخر، لثقوب 65–165 مم' },
    ratios: { status: 'secondary', en: 'Usual ranges from blasting guides: burden 25–40 d, stemming 0.7–1.0 B, subdrill 0.2–0.5 B, spacing 1–1.5 B, bench 1.5–4 B', ar: 'المدى المعتاد في أدلة التفجير: البردن 25–40 قطراً، والحشو 0.7–1.0 B، والحفر الإضافي 0.2–0.5 B، والتباعد 1–1.5 B، والمصطبة 1.5–4 B' },
    deck: { status: 'secondary', en: 'Inert deck between charges: 10–20 hole diameters (training material)', ar: 'الفاصل الخامل بين الشحنات: 10–20 قطر ثقب (مادة تدريبية)' },
    mck: { status: 'secondary', en: 'McKenzie 2018: 10·SDoB^−2.167·d^0.667; scaled-depth definition from a secondary source', ar: 'McKenzie 2018: ‏10·SDoB^−2.167·d^0.667؛ تعريف العمق المقيس من مصدر ثانوي' },
    kuz: { status: 'confirmed', en: 'Kuznetsov mean size with Cunningham strength term; rock factor A = 0.06(RMD + RDI + HF), Cunningham 2005', ar: 'مقاس Kuznetsov المتوسط بحد القوة من Cunningham؛ معامل الصخر A = 0.06(RMD + RDI + HF)، ‏Cunningham 2005' },
    unif: { status: 'confirmed', en: 'Uniformity index: Cunningham 1987', ar: 'معامل الانتظام: Cunningham 1987' },
    sweb: { status: 'confirmed', en: 'Swebrec distribution with b set so its slope at x50 equals Rosin-Rammler', ar: 'توزيع Swebrec بمعامل b يجعل ميله عند x50 مساوياً لـ Rosin-Rammler' },
    data97: { status: 'confirmed', en: 'Hudaverdi, Kulatilake & Kuzu 2010, doi:10.1002/nag.957: 97 measured blasts, ten sites', ar: 'Hudaverdi وKulatilake وKuzu ‏2010، ‏doi:10.1002/nag.957: ‏97 تفجيراً مقاساً في عشرة مواقع' },
    kinetic: { status: 'secondary', en: 'Rock kinetic energy 3–21 % of explosive energy: Sanchidrián, Segarra & López 2007', ar: 'طاقة حركة الصخر 3–21% من طاقة المتفجر: Sanchidrián وSegarra وLópez ‏2007' },
    anfo: { status: 'confirmed', en: 'ANFO energy 3.7 MJ/kg, relative weight strength 100: Dyno Nobel product guide', ar: 'طاقة ANFO ‏3.7 ميجاجول/كغ وقوته النسبية 100: دليل Dyno Nobel' },
    swell: { status: 'secondary', en: 'Muckpile swell 1.34–1.39 measured on open-pit benches (Luleå licentiate thesis)', ar: 'انتفاش الركام 1.34–1.39 مقاساً على مصاطب سطحية (أطروحة Luleå)' },
    repose: { status: 'assumption', en: 'Angle of repose 38° (published tables for broken stone: 30–45°)', ar: 'زاوية الاستقرار 38° (الجداول المنشورة للحجر المكسر: 30–45°)' },
    launch: { status: 'assumption', en: 'Rock leaves 15° above horizontal, perpendicular to the firing contours, speed scatter ±20 %', ar: 'ينطلق الصخر بزاوية 15° فوق الأفقي عمودياً على خطوط الإشعال، وتشتت السرعة ±20%' },
    relief: { status: 'secondary', en: 'Burden relief: under 3 ms/m gives coarse fragmentation (review, MDPI 2024)', ar: 'تحرير البردن: أقل من 3 مللي ث/م يعطي تكسيراً خشناً (مراجعة MDPI 2024)' }
  };

  // ---------------------------------------------------------------- ground vibration
  M.ppv = (D, W, K, B) => K * Math.pow(D / Math.sqrt(W), -B); // mm/s; D m, W kg
  M.chargeFor = (D, limit, K, B) => Math.pow(D / Math.pow(K / limit, 1 / B), 2); // kg in 8 ms that gives `limit` at D
  M.PPV_DEFAULT = { K: 1140, B: 1.6, sigma: 0.22 }; // sigma = standard deviation of log10(PPV)

  // ---------------------------------------------------------------- airblast (RI 8485, Table B-1, 0.1 Hz system)
  M.AIR = { all: { k: 0.246, b: 0.711, se: 8.4, en: 'all directions', ar: 'كل الاتجاهات' }, front: { k: 1.317, b: 0.966, se: 6.1, en: 'in front of the face', ar: 'أمام الوجه الحر' }, behind: { k: 0.056, b: 0.515, se: 7.8, en: 'behind the face', ar: 'خلف الوجه الحر' } };
  M.AIR_SD = [10, 500]; // ft/lb^(1/3): range covered by the quarry records
  M.airSD = (D, W) => (D / FT) / Math.cbrt(W / LB);
  M.airblast = function (D, W, eq) { const e = M.AIR[eq], sd = M.airSD(D, W), pa = e.k * Math.pow(sd, -e.b) * PSI; return { db: 20 * Math.log10(pa / 20e-6), se: e.se, sd, inRange: sd >= M.AIR_SD[0] && sd <= M.AIR_SD[1] }; };

  // ---------------------------------------------------------------- flyrock
  M.flyV = (K, m, conf) => K * Math.pow(Math.sqrt(m) / conf, 1.3);
  M.flyRange = (K, m, conf) => { const v = M.flyV(K, m, conf); return v * v / G; };
  M.shroud = (v, d) => v * v / (2 * G) - G * d * d / (2 * v * v); // highest point above the collar reachable at distance d
  M.v2ToReach = (d, h) => G * (h + Math.sqrt(h * h + d * d)); // smallest v² that reaches a point d away and h above
  M.lundborg = dmm => 260 * Math.pow(dmm / 25.4, 2 / 3);
  M.lundborgBench = dmm => 4.6 * Math.pow(dmm, 2 / 3); // free face; the figure above is for a fully confined charge
  M.roth = function (m, burden, rho, vod) { if (!(vod > 0)) return null; const v = 0.44 * vod * Math.sqrt(m / (rho * 1000 * burden * burden)); return v * v / G; }; // ANFO coefficient 0.44, also the higher of the two published
  M.mckenzie = function (dmm, stem, col, kgm) { const mlen = Math.min(col, (dmm >= 100 ? 10 : 8) * dmm / 1000), W = mlen * kgm; if (!(W > 0)) return null; const sdob = (stem + mlen / 2) / Math.cbrt(W); return { sdob, range: 10 * Math.pow(sdob, -2.167) * Math.pow(dmm, 0.667) }; };
  M.FLY_K = { soft: 13.5, hard: 27, max: 37 };

  // ---------------------------------------------------------------- limits. ppv(D) in mm/s, air in dB linear peak
  M.PROTECT = {
    house: { en: 'House / occupied building', ar: 'منزل / مبنى مأهول', people: true, std: 'din2' },
    heritage: { en: 'Heritage or fragile building', ar: 'مبنى أثري أو هش', people: true, std: 'din3' },
    structure: { en: 'Engineered structure / pipeline', ar: 'منشأة هندسية / خط أنابيب', people: false, std: 'custom' },
    people: { en: 'People / public road', ar: 'أفراد / طريق عام', people: true, std: 'none' },
    equipment: { en: 'Equipment', ar: 'معدات', people: false, std: 'none' }
  };
  M.LIMITS = {
    din2: { status: 'secondary', ppv: () => 5, en: 'DIN 4150-3 line 2, up to 10 Hz: 5 mm/s', ar: 'DIN 4150-3 خط 2 حتى 10 هرتز: 5 مم/ث' },
    din3: { status: 'secondary', ppv: () => 3, en: 'DIN 4150-3 line 3, up to 10 Hz: 3 mm/s', ar: 'DIN 4150-3 خط 3 حتى 10 هرتز: 3 مم/ث' },
    plaster: { status: 'confirmed', ppv: () => 12.7, en: 'USBM RI 8507, plaster, below 40 Hz: 12.7 mm/s', ar: 'USBM RI 8507 جص، أقل من 40 هرتز: 12.7 مم/ث' },
    drywall: { status: 'confirmed', ppv: () => 19.05, en: 'USBM RI 8507, drywall, below 40 Hz: 19 mm/s', ar: 'USBM RI 8507 ألواح جبسية، أقل من 40 هرتز: 19 مم/ث' },
    cfr: { status: 'confirmed', ppv: D => D <= 300 * FT ? 31.75 : D <= 5000 * FT ? 25.4 : 19.05, en: '30 CFR 816.67 by distance: 31.8 / 25.4 / 19 mm/s', ar: '30 CFR 816.67 حسب المسافة: 31.8 / 25.4 / 19 مم/ث' },
    custom: { status: 'user', ppv: () => null, en: 'Limit from your permit', ar: 'حد من ترخيصك' },
    none: { status: 'none', ppv: () => null, en: 'Not applied', ar: 'لا ينطبق' }
  };
  M.AIR_LIMIT = 134; // dB linear peak, 0.1 Hz system — the same system as the prediction equations (RI 8485 and 30 CFR 816.67)

  // ---------------------------------------------------------------- explosives. rws null = no published value held: the user must enter it
  M.RWS = { ANFO: 100, 'Packaged emulsion': 84, Emulsion: null, 'Heavy ANFO 50/50': null };
  M.VOD = { ANFO: null, 'Packaged emulsion': null, Emulsion: null, 'Heavy ANFO 50/50': null }; // m/s, from the product data sheet: used by the Roth flyrock check only
  M.WATER = { ANFO: false, 'Packaged emulsion': true, Emulsion: true, 'Heavy ANFO 50/50': false }; // may be loaded in a wet hole
  M.ANFO_MJ = 3.7;
  M.MOVE = { eta: [3, 10, 21], swell: 1.36, repose: 38, launch: 15, jitter: 0.2 };
})(typeof window !== 'undefined' ? window.TM : globalThis.TM);
