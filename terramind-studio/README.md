# TerraMind Studio 1.5

TerraMind Studio is a mining geology, resource estimation, open-pit and underground mine planning application. It runs in the browser and is controlled by a bilingual (Arabic/English) AI copilot.

**Windows desktop app:** download the installer (`TerraMind-Studio-…-nsis.exe`) or the portable `.exe` from the repository's **Actions → TerraMind Studio desktop build → Artifacts** (or from a GitHub Release when a `v*` tag is pushed). The desktop edition adds native Open/Save dialogs, a menu bar, `.tmd` file association and unsaved-changes protection.

The browser edition needs no installation or server. On Windows, double-click `index.html` (Chrome or Edge). You can also open the published GitHub Pages site. Libraries are bundled in `vendor/`, so it works offline. The only exceptions are the fonts and the live AI connection.

> **Tip:** if a browser blocks some features when the file is opened directly, use the GitHub Pages copy. Another option is a local server: `python -m http.server` inside the folder, then open `http://localhost:8000`.

---

## الاستخدام السريع (بالعربية)

1. **أول تشغيل:** يُحمَّل مشروع تجريبي ببيانات اصطناعية. بطاقات «دعم القرار» على اليمين تقودك خطوة بخطوة.
2. **استيراد بياناتك:** من «بيانات الآبار» اختر «استيراد الآبار (CSV/Excel)».
   - اختر ملفات الأطواق والمسوحات والتحاليل والصخارة، أو ملف Excel واحداً فيه هذه الأوراق.
   - تتم مطابقة الأعمدة تلقائياً، ويمكنك تعديلها قبل الاستيراد.
   - تجد ملفات نموذجية في المجلد `samples/`.
3. **التحقق والسقف:** اضغط «تحقق» ثم «الإحصاء والسقف».
   - يكتشف التحقق التداخلات والمكررات والقيم المتطرفة وانحرافات المسح.
   - السقف (Top-cut) يُقترح تلقائياً، ويظهر على المدرج التكراري ومخطط الاحتمال.
4. **السطح الطبوغرافي:** من «التضاريس والخطوط» استورد نقاط XYZ أو ملفات `.str` (Surpac) أو DXF.
   - يُبنى سطح DTM بالتثليث.
   - من نفس القائمة: خطوط الكنتور، رسم الخطوط على السطح، وحساب القطع والردم.
5. **النمذجة:**
   - «التباين المكاني»: ملاءمة تلقائية لنموذج كروي ثلاثي الأبعاد.
   - «التقدير»: كريجنغ عادي للبلوكات (OK) أو IDW أو أقرب جار، مع إهليلج بحث، ثم «تصنيف الموارد» إلى مقاس ومؤشر ومستنتج.
   - «غلاف ضمني (RBF)»: يبني مجسماً مغلقاً لجسم الخام.
6. **الحفرة:**
   - «تحسين الحفرة (LG)»: حل Lerchs-Grossmann الدقيق بالتدفق الأعظم، مع أغلفة متداخلة وتحليل غلافاً بغلاف.
   - بعدها: «تصميم المصاطب»، ثم «الجدولة والتدفق النقدي» (صافي القيمة الحالية NPV، ومعدل العائد الداخلي IRR، وفترة الاسترداد)، ثم «الحساسية».
7. **التقرير:** «التقرير التنفيذي» يمكن طباعته أو حفظه PDF، أو تنزيله HTML، أو نسخه Markdown.
8. **الحفظ:**
   - يُحفظ العمل تلقائياً في المتصفح.
   - «حفظ ‎.tmd» ينشئ ملف مشروع واحداً مضغوطاً يحوي كل شيء.
   - اختصاران: Ctrl+S للحفظ، Ctrl+O للفتح.
9. **المساعد الذكي:**
   - يعمل دون إنترنت بمحلل أوامر عربي وإنجليزي.
   - للأسئلة الحرة أضف مفتاح API من «الذكاء والتقارير ← محرك الذكاء». المزودون المتاحون: Claude وOpenAI وGemini.
   - يُحفظ المفتاح في متصفحك فقط.
   - أمثلة على الأوامر:
     - «اعرض البلوكات فوق 1.2 غ/طن واحسب نسبة الكشف»
     - «حسّن الحفرة بميل 48 درجة وسعر 2600»
     - «جدول الإنتاج»
     - «اقترح 3 آبار تكميلية»
     - «مقطع شمالي عند 8300»

## الجديد في 1.13.1
- **محاكاة مشروطة للجودات**: 24 نسخة متكافئة تحفظ التباين الحقيقي، فلا يُنقص التقدير أجود المنتجات. تعمل تلقائياً بعد التقدير عند بيع عدة منتجات.
- **فاقد موضع العرق في الغرف**: يُقدَّر من خطأ توقع كل بئر من جيرانه ويُخصم من الحمولة والتركيز.

## الجديد في 1.13
- **المنتجات والجودات** (نموذج البلوكات): عدة منتجات لكل منها حدود دنيا وعليا لأي تحليل، وسعر ونسبة إنتاج وتعديل سعر. تُقدَّر كل التحاليل، ويذهب كل بلوك إلى المنتج الأعلى ربحاً بعد التخفيف. يناسب الكاولين والفحم والفوسفات والسيليكا.
- **التعدين الشريطي** للطبقات المسطحة: يجرّب ثمانية اتجاهات تقدم وعرضين للشريحة، ويختار الأعلى قيمة.
- **المياه الجوفية والنزح**: التدفق سنة بسنة، انخفاض الماء حول الحفرة، حوض العاصفة، المضخات وآبار المحيط. مقارن مع MODFLOW 6.
- **الإغلاق والبيئة**: كميات الإغلاق وتكلفته، بحيرة الحفرة، الكربون والغبار والضوضاء، واختبار الصخور الحمضية.
- **تحت السطحي**: غرف تتبع العرق الرفيع، الغرف والأعمدة، جدول إنتاج وتدفق نقدي، وتهوية رئيسية.
- خطأ السماكة صار جزءاً من تصنيف المورد.

## الجديد في 1.5
- **فيديو زيارة افتراضية للموقع عبر Blender:** من تبويب الذكاء الاصطناعي ← «فيديو المستثمر (Blender)». يولّد البرنامج حزمة فيها سكريبت Python يبني المشروع داخل Blender ويصوّر فيديو سينمائياً بالعربي وبالإنجليزي (من 60 إلى 90 ثانية). الهدف أن يرى المستثمر الموقع دون أن يزوره، وأن يشرح مدير المشروع المكان للعاملين.
  - **مشاهد الفيديو:** لقطة افتتاحية، ثم جولة على المرافق مع لافتات بالاسمين، ثم نظرة من مستوى العامل. بعدها الجيولوجيا (الأرض شفافة ويظهر الخام ملوّناً بالتركيز)، ثم تطور الحفرة سنة بسنة، ثم الأعمال تحت الأرض والتفجير، وأخيراً لوحة الأرقام.
  - **عناصر المشهد:** المرافق المرسومة كمضلعات مغلقة تتحول إلى مجسمات: الورشة والمصنع مبانٍ، وأحواض الترسيب ماء، ومنصة الخام والمروحة كما هي. الموقع محاط بصحراء ممتدة، والمبالغة الرأسية تلقائية للمواقع الضحلة.
  - **طريقة التشغيل:** على النسخة المكتبية زر «إخراج الفيديو الآن» يشغّل Blender مباشرة إن كان مثبتاً. على أي نسخة أخرى صدّر ملف ‎.zip ثم شغّل `render_windows.bat` من داخله. يعمل مع Blender 4.2 وما بعده (Eevee أو Cycles).
- **استيراد مجلد مشروع كامل:** من تبويب المشروع ← «استيراد مجلد مشروع» (أو Ctrl+Shift+O). تختار المجلد مرة واحدة، فيتعرّف البرنامج على كل ملف ويضعه في مكانه: الطبوغرافيا، ورؤوس الآبار، والمسوحات، والتحاليل، وسجلات الآبار الحقلية، وملفات Surpac ‎.str/.dtm، وDXF، وشبكات Surfer، والمستندات. يستبعد النسخ المكررة والطبوغرافيا المرسومة بنظام إحداثيات آخر، ثم يعرض تقريراً بما استُورد وما يحتاج مراجعة.

## الجديد في 1.4 (بعد اختباره على مشروع Surpac حقيقي)
- **ملفات Surpac الثنائية:** قراءة ملفات ‎.str و‎.dtm بالصيغة الثنائية (binary) التي يحفظها Surpac 6 وما بعده، مع ربط كل ‎.dtm بملف ‎.str الخاص به تلقائياً. حجم مجسم الغطاء المحسوب يطابق تقرير Surpac بالضبط (392,046 م³).
- **الخامات الصناعية:** نموذج اقتصادي لخامات تُباع بالطن مع مواصفة جودة، مثل رمل السيليكا والحجر الجيري والجبس. يأخذ سعر الطن ونسبة الإنتاج من المصنع (yield) ومواصفة التركيز، ويُطبَّق على تحسين الحفرة والجدولة والمؤشرات.
- **مدى الألوان وشريط حد القطع:** يتكيّفان تلقائياً مع حقل التركيز، فيعملان مع SiO2 من 97 إلى 99% كما يعملان مع الذهب من 0 إلى 3 غ/طن.
- **المقاطع:** مبالغة رأسية تلقائية أو يدوية (×1 حتى ×20) للمحاجر والرواسب الضحلة.

## الجديد في 1.3
- **الواجهة:**
  - شريط قوائم هندسي (ملف، تحرير، عرض، أدوات هندسية، مساعدة) بأيقونات واختصارات ومشاريع أخيرة.
  - كل النوافذ تُسحب من عنوانها ويتغير حجمها من الحواف، ولها شريط تمرير وأزرار ثابتة في الأسفل.
  - Enter ينفّذ الإجراء الرئيسي في النافذة، وEsc يغلقها.
- **الحسابات:**
  - مصدر واحد للأرقام: الشريط السفلي ونافذة الجدولة والتقرير التنفيذي تعطي القيم نفسها.
  - طاقة المصنع وطاقة التعدين وحد القطع تُقرأ من إعدادات المشروع.
  - المادة الواقعة بين حد القطع الحدي وحد القطع التشغيلي تذهب إلى مخزون منخفض التركيز.
  - صافي القيمة الحالية في أفضل حالة يُحسب لكل غلاف على حدة.
  - الإحصاء والتباين يُعاد حسابهما بعد تطبيق السقف.
- **الجدولة:** تُعدَّن المراحل مصطبة بمصطبة، مع احترام سقف التعدين وسقف المصنع في كل سنة.
- **النمذجة:**
  - بلوكات فرعية 2×2×2 أو 4×4×4 على حواف المجسم والسطح.
  - فوالق بحدود صلبة أو مرنة، مع إمكانية إزاحة المجسمات عبرها.
- **المنجم السطحي:**
  - طريق شاحنات مائل بنقاط انعكاس، ويدخل ميله في حساب الحجم.
  - خط القاع يُستخرج من غلاف LG.
  - لوحة حسابات حية لنمط التفجير.
  - المكب يُفحص بمعامل الانتفاش مقابل نفايات الحفرة.
  - المطابقة الشهرية بين النموذج والمساحة.
- **المنجم التحت سطحي:**
  - محسّن الغرف (على طريقة MSO).
  - مولّد المنحدر الحلزوني مع الأنفاق العرضية ومدخنة التهوية وممر الخام.
  - مجسمات الأنفاق والمداخن بمقاطع جاهزة.
  - التفجير المروحي للغرف، وجولة واجهة النفق (قطع حرق وثقوب توسيع ومحيط وأرضية).
  - حاسبة نقطة التحول من سطحي إلى تحت سطحي.

## الجديد في 1.1 (أدوات سورباك)
- **الرسم والخطوط (CAD):**
  - تحديد الخطوط والنقاط، وتحريك النقاط (Shift للالتقاط، Alt للإسقاط على السطح)، وإدراجها وحذفها، وقياس المسافة والسمت والانحدار والمساحة.
  - أدوات الخطوط: إزاحة وتوسيع، تنعيم، تكثيف، تبسيط، إسقاط على السطح، تعيين المنسوب، إزاحة وتدوير، تقسيم، وصل، قص بمضلع، نسخ وحذف.
  - تراجع وإعادة (Ctrl+Z / Ctrl+Y).
- **تصميم الحفرة من خط القاع:** مصاطب بارتفاع وزاوية وجه وعرض رصيف، وطريق نقل بعرض وانحدار. تنتهي المصاطب عند تقاطعها مع السطح، ثم يُحسب حجم الحفرة واحتياطيها وتقرير المصاطب. يمكن جعل المؤشرات تعتمد على التصميم بدل غلاف LG.
- **تصميم مكب النفايات:** طبقات وأرصفة بزاوية الاستقرار الطبيعية، مع حساب السعة.
- **المجسمات:**
  - تثليث مجسم بين مقاطع مغلقة.
  - عمليات منطقية على المجسمات: تقاطع واتحاد وطرح.
  - تقرير المجسم، ويشمل الحمولة والتركيز من نموذج البلوكات.
- **نموذج البلوكات:** حاسبة حقول بمعادلات، مثل قيمة البلوك بالدولار.
- **الحفر والتفجير:**
  - نمط مربع أو متعرج داخل مضلع.
  - حساب الحشوة وعامل التفجير وأقصى شحنة لكل تأخير.
  - تصدير جدول الثقوب.
- **لوحات المسقط والمقطع (F7):**
  - مقاطع شرقية أو شمالية بعرض محدد، أو مسقط عند منسوب معين.
  - تُعرض فيها البلوكات والآبار والمجسمات والتصميم.
  - الرسم مباشرة على المقطع، ولوحة A3 بإطار عنوان ومقياس رسم.
  - تصدير SVG أو PNG، أو طباعة إلى PDF.

## Workflow (English)

| Step | Ribbon | What it does |
|---|---|---|
| Import | Drillhole Data → Import | Collar / survey / assay / lithology from CSV or Excel. Columns are auto-mapped. Dips may be positive-down or negative-down. |
| QA/QC | Validate, Statistics & top-cut | Finds duplicates, overlaps, gaps, intervals past total depth, dog-legs and extreme values. Auto-fixes intervals. Suggests a top-cut from the tail break. |
| Desurvey | automatic | Minimum-curvature desurvey of every hole. |
| Composite | Composite | Fixed-length, length-weighted composites. Optional lithology domain. Top-cut is applied before compositing. |
| Surfaces | Terrain & Strings | XYZ points, Surpac `.str`/`.dtm` (text or binary), DXF (polylines / 3DFACE / points), OBJ. Delaunay DTM, contours, string digitising, cut & fill against a level pad or another surface. |
| Variography | Block Model → Variography | Experimental variograms (omni plus a 12-direction fan), automatic major / semi / minor axes, spherical model fit. |
| Estimation | Estimate | Ordinary block kriging (2×2×2 discretisation) / IDW / NN. Anisotropic search ellipsoid, min/max samples, max per hole. Optional domain solid. Partial blocks under topography. |
| Classification | Classify | Measured / Indicated / Inferred by distance, holes and samples. Resource table by class. |
| Validation | Validation swath | Composite vs block mean, swath plot. |
| QA/QC of the laboratory | Drillhole Data → Lab QA/QC | Standards, blanks and duplicates checked by the usual rules; lists the batches to re-assay. |
| Drill programme | Drillhole Data → Drill programme | Drill spacing needed for Indicated / Measured from the variogram, and a hole layout on the plane of the deposit with metres and cost. |
| Lodes | Geology & Solids → Lode from logging | Solid of a vein or lode from its logged code: hangingwall and footwall interpolated between holes, pinch-out half way to barren holes, check against every hole. |
| Lode estimation | Block Model → Estimate the lodes | Several lodes in one model, each from its own samples, variogram, top-cut and density; both variogram shapes tested on left-out holes; classes by the expected error of a quarter's and a year's ore. |
| Slope stability | Pit Design → Slope stability | Hoek–Brown 2002 strength, Bishop circular failure on the walls of the design, water and earthquake. |
| Haulage & fleet | Pit Design → Haulage & fleet | Truck speed from power and grade, cycle time by depth, trucks and loaders by year, mining cost and its increase with depth. |
| Solids | Geological Modeling | RBF implicit grade shells (closed meshes), solid from block model, solid ∩ pit, OBJ/STL/DXF export. |
| Pit | Pit Design & Schedule | Exact maximum closure (push-relabel) with nested shells and an 8-level slope cone by revenue factor, pit-by-pit best/worst NPV, bench contours, design → strings. |
| Schedule | Schedule & cash flow | Pushback schedule limited by mill and mining rates. Annual cash flow, NPV, IRR, payback, and price/cost sensitivity. |
| CAD | CAD & Strings | Select / move / insert / delete vertices, measure, offset, smooth, densify, simplify, drape, set RL, translate, rotate, split, join, clip, undo/redo. |
| Pit design | Pit Design → Pit design from toe | Bench expansion from a closed toe string: batter, berm, ramp (width, gradient, direction), daylighting to topography, design surface, volume, reserve, bench report. Optional KPI source. |
| Dump design | Pit Design → Dump design | Lifts stepping in from a base string at the angle of repose, capacity. |
| Solids | Geology & Solids | Triangulate between section strings, voxel Booleans (∩, ∪, −), solid report with block-model tonnes and grade. |
| Drill & blast | Drill & Blast | Square/staggered patterns in a polygon, hole dip and azimuth, sub-drill, stemming, powder factor, delays, free-face side. Charge in any 8 ms window (with optional detonator scatter), burden relief, per-hole loading edits, CSV import/export. |
| Blast design aids | Drill & Blast | Dimensions from published rules, ratio checks, decked charges, diagonal and V sequences, timing search inside a burden-relief range, firing contours and first movement, own explosives, powder factor per hole, cost per tonne. |
| Charge rules | Drill & Blast → Charge rule | Any products, inert and air in one hole, by metre, kg or fill; touching charges fire together, separated ones in sequence. |
| Tie-up & layout | Drill & Blast → Tie-up & layout | Tie holes by hand in the 3D view, one by one or a whole line; starting points; add, move and delete holes; holes with no firing path stop the blast. |
| Wall control | Drill & Blast → Wall control | Presplit or trim row along a wall line, stand-off and buffer row, checks against published rules, wall pressure and split distance when the product's VOD is known. |
| Full waveform | Drill & Blast → Full waveform | Wave at a building from a recorded single hole, always with an upper bound; analysis of measured records against frequency-dependent limits. |
| Field tablet | Drill & Blast → Field tablet | One offline HTML file for the crew (Arabic / English, tablet or phone); results return as plan against actual and become the as-loaded blast. |
| Blast safety | Drill & Blast → Safety check | Vibration, airblast and flyrock at every protected point with a 95 % range, clearance zones over the terrain, stop / review / go card with sources, PDF. |
| Blast simulation | Drill & Blast | Fragment-size curve with measured accuracy, hole-by-hole 3D playback with a volume-conserving muckpile, comparison of up to seven designs. |
| Blast video | Drill & Blast → Blast video | Arabic / English video from the simulation result (Blender 4.2+): firing order, clearance zones, slow motion with a clock, real speed, muckpile, decision, and a last card with the calibration state of every model. |
| Blast log & calibration | Drill & Blast → Log & calibration | Planned vs fired vs measured for every blast, vibration / airblast laws, rock factor and rock movement fitted from your records, tested on blasts left out of the fit, and a credibility level per model. |
| Plots | Surfaces & Plots → Plan / section plots (F7) | Plan or section sheets (A3) with grid, title block, scale bar and legend. Digitise on section. SVG/PNG/PDF export. |
| Report | AI & Reports → Executive report | Summary, QA/QC, resource by class, grade-tonnage, pit-by-pit, schedule, sensitivity, recommendations. Print/PDF, HTML or Markdown. |

### Project file (`.tmd`)
A `.tmd` file is a gzip-compressed JSON document. It holds the drillhole database, surfaces, strings, solids, block model arrays, pit shells, settings, history and the AI action log. Your work also autosaves to the browser (IndexedDB).

### AI copilot
- Every action is a tool with a JSON schema: **AI & Reports → Tool schemas**. The same schemas go to Claude (Anthropic SDK), OpenAI and Gemini function calling.
- Without a key, the offline parser maps Arabic and English commands to the same tools.
- The decision-support cards are produced by the auditor (`js/80-ai.js`): data errors, outliers, out-of-date models, the economic cut-off and infill targets.

### Code map
```
index.html            UI shell (5 zones)
css/app.css           dark CAD theme, print styles
js/00-core.js         math, i18n, events, typed-array codec, gzip
js/10-project.js      project model, .tmd save/open, IndexedDB autosave
js/20-io.js           CSV/XLSX, Surpac .str, DXF, OBJ, STL
js/30-drillholes.js   desurvey, validation, compositing, top-cut, demo data
js/35-surfaces.js     Delaunay TIN, z lookup, contours, cut & fill
js/40-estimation.js   variography, block model, OK/IDW/NN, classification, reporting
js/45-implicit.js     RBF implicit modelling, surface nets, volume, point-in-solid
js/50-mining.js       economics, max-flow LG, nested shells, pit-by-pit, design, schedule
js/52-design.js       pit (ramp, switchbacks) and dump design from strings
js/55-workflow.js     high-level operations shared by UI and AI (single plan for KPIs/schedule/report)
js/45a-vein.js        lodes from logged codes, contact composites, multi-lode estimation
js/45b-drillplan.js   laboratory QA/QC, drill spacing study, drill programme
js/53-geotech.js      Hoek–Brown strength and Bishop slope stability
js/54-fleet.js        haulage cycle, fleet and mining cost
js/94-mine-ui.js      windows of the four tools above
js/48-quality.js      products with several quality limits, best product per block, dilution quality
js/49-simulate.js     conditional simulation of all assays together
js/56a-water.js       transient groundwater inflow, drawdown, storm water, pumps, wells
js/56b-closure.js     closure cost, pit lake, acid-base accounting, emissions, noise
js/58a-ug-plan.js     lode-following stopes, room and pillar, underground schedule, ventilation
js/95-env-ui.js       windows of the four tools above
js/57-blast.js        open-pit drill & blast patterns, per-hole loading, 8 ms charge, burden relief
js/57a-blast-models.js  every blast equation, constant and limit with its source and confirmation status
js/57b-blast-safety.js  vibration, airblast, flyrock over terrain, clearance zones, decision card
js/57c-blast-frag.js  Kuz-Ram / Swebrec fragmentation and its measured error on published blasts
js/57d-blast-sim.js   rock movement and volume-conserving muckpile
js/87a-blast-video.js  blast video: result file, titles and cards, Blender package
js/87b-blast-video-py.js  generated from blender/build_blast.py by tools/embed-blender.js
blender/build_blast.py  draws the result file as a video; --verify checks it against the file
js/57f-blast-design.js  pattern rules, design checks, own explosives, ground per hole, timing search, isochrones, cost
js/57g-blast-wall.js  presplit, trim and buffer holes
js/57h-blast-wave.js  waveform reading, superposition, spectrum, frequency limits
js/57i-blast-ties.js  hand-tied timing network, single-hole layout edits
js/57j-blast-field.js  offline field sheet, results check, as-loaded blast
js/93-blast-tools-ui.js  dialogs of the five tools above
js/57e-blast-calib.js  blast log, site-law fitting, credibility levels, test on 204 real records
js/92-blast-log-ui.js  blast log and calibration dialogs
js/91-blast-ui.js     blast dialogs, 3D playback, design comparison
js/58-underground.js  stope optimiser, tunnels & spiral decline, ring and face-round blasting, OP→UG transition
js/60-viewport.js     three.js scene, section clipping, picking, sketching
js/70-ui.js           forms, tables, SVG charts, layers, KPIs, inspector
js/80-ai.js           tool schemas, providers, offline parser, auditor cards
js/85-report.js       executive report
js/86-folder.js       whole-folder import: file classification, duplicate/CRS checks, field-log parsing
js/87-blender.js      Blender virtual-site-visit exporter (scene.json, bilingual labels and title cards, zip)
js/87-blender-py.js   generated from blender/build_scene.py by tools/embed-blender.js
blender/build_scene.py Blender script that builds and renders the scene (bpy, Blender 4.2+)
js/88-menu.js         menu bar, keyboard shortcuts, recent projects
js/90-app.js          ribbon commands, dialogs, import wizards, boot
tests/run-tests.js    engine tests:  node terramind-studio/tests/run-tests.js
tools/make-samples.js regenerates samples/ from the demo generator
```

### Limits to know
- The demo project is synthetic. A Competent Person must review domains, top-cut, variogram and classification before any public reporting.
- The DTM uses unconstrained Delaunay: strings are densified, not enforced as hard breaklines.
- In the pit design, the ramp is modelled as a widened berm along its path (correct footprint and waste volume). The climbing ramp surface itself is drawn as a centreline, not as a sloped surface.
- Solid Booleans are voxel-based: accuracy equals the voxel size you choose.
- Kriging and LG run on the main thread with a progress bar. Allow about 10–20 s for ~100k blocks on a laptop.
- Faults are planes fitted to a string or surface (unbounded). Displacing a solid moves the vertices on the hanging-wall side, so triangles that cross the fault are stretched rather than cut.
- The stope optimiser is a slice method on the block model (vertical panels following dip through sub-slices), not a full MSO shape optimisation. The ventilation tool sizes the main fan only; it does not simulate the air network.
- Groundwater is one layer with uniform permeability (plus an optional weathered zone). It does not model faults that carry water, several aquifers or water chemistry.
- Closure rates, machine sound levels and emission factors are starting values to be replaced by local quotes and measurements.
- The split between products assumes every block is sampled before mining. Without that grade control the best product will be less than planned.
- The open-pit → underground transition uses the active pit truncated at each RL and values the underground ore at break-even-style costs with a single production rate.

### Data credits

- Vibration test records (`js/57e-blast-calib.js`): Tabosa, de Figueiredo, Torres & Martins, [Waveform-Simulation-PPV](https://github.com/LouisTabosa/Waveform-Simulation-PPV), CC BY 4.0. Distances, charges and the largest velocity component were taken from the field data and rounded.
- Waveform test (`V.TEST` in `js/57h-blast-wave.js`): 28 multi-hole records of the same Tabosa et al. dataset against the single-hole record of each station. The hole delay is not published, so every delay from 9 to 65 ms was tried and the worst bound is used. The recordings are not redistributed here.
- Fragmentation test blasts (`js/57c-blast-frag.js`): Hudaverdi, Kulatilake & Kuzu (2010), doi:10.1002/nag.957.
- Regression example (`tests/osmre_bivdep_example.csv`): OSMRE, BIVDEP 2.0 documentation (2019).
