// Çok adımlı (multi-step) AI orkestrasyon motoru — /v1/chat/completions öncelikli.
// Akış: 1) fast Planlayıcı -> 2) Paralel Uzmanlar (MTF/vision/web/code/deep) ->
//       3) deep Eleştiri & Sentez + Doğrulanmış Çizim Planı -> 4) Önce çiz, sonra özet.
import * as ai from './ai.js';
import { plain } from './commands.js';

/** JSON yanıtını güvenli biçimde ayrıştırır (kod bloğu veya düz JSON). */
export function extractJson(raw) {
  const s = String(raw ?? '').trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  const candidates = [fenced, s].filter(Boolean);
  for (const c of candidates) {
    try { return JSON.parse(c); } catch { /* sonraki aday */ }
    const start = c.indexOf('{'), end = c.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(c.slice(start, end + 1)); } catch { /* geç */ }
    }
  }
  return null;
}

/** Verilen metnin tek adımlı (basit selam/tanım) olup olmadığını belirler. */
export function isSimpleChatQuery(text, { hasImage = false } = {}) {
  if (hasImage) return false;
  const t = plain(text).trim();
  if (!t) return true;
  if (/^(merhaba|selam|slm|hey|gunaydin|iyi gunler|iyi aksamlar|tesekkur|sag ol)(\s+(nasilsin|borsam|asistan|abi|dostum))?[\s!?.]*$/.test(t)) return true;
  if (/\b(nedir|ne demek|anlami ne|nasil hesaplanir|kisaltmasi)\b/.test(t) && !/yorum|analiz|grafik|hedef|senaryo|ciz|karsilastir|ozet|nerede|kac|alinir|satilir/.test(t) && t.split(/\s+/).length <= 5) return true;
  return false;
}

/** Planlayıcı yanıtı gelmezse kural tabanlı güvenli yedek plan döndürür. */
export function fallbackPlan(text, { wantSketch = false } = {}) {
  const t = plain(text);
  const needWeb = /haber|gundem|kap|bilanco|temettu|son dakika|aciklama|neden dus|neden yuk/.test(t);
  const needCode = /pine|script|indikator\w* (yaz|olustur|yap|kodla)|strateji\w* (yaz|olustur|kodla)|\bkod/.test(t);
  const needDraw = wantSketch || /ciz|isaret|bolge|trend|destek|direnc|kanal|fib|fvg|order block|likidite|formasyon|senaryo|analiz|yorum|incele/.test(t);
  const needVision = !needCode && /analiz|yorum|incele|grafik|gorunum|ciz|formasyon|yapi|alinir|satilir|destek|direnc|senaryo/.test(t);
  const needMtf = /analiz|yorum|incele|coklu|zaman|trend|alinir|satilir|senaryo|skor/.test(t);
  return {
    needMtf,
    needVision,
    needWeb,
    needCode,
    needDraw,
    drawMode: wantSketch || /ozel ciz|analiz|yorum|incele/.test(t) ? 'sketch' : 'tools',
    focus: text.slice(0, 140),
  };
}

/** `fast` planlayıcıdan gelen nesneyi güvenli alanlara indirger. */
export function normalizePlan(parsed, text, opts = {}) {
  const base = fallbackPlan(text, opts);
  if (!parsed || typeof parsed !== 'object') return base;
  return {
    needMtf: typeof parsed.needMtf === 'boolean' ? parsed.needMtf : base.needMtf,
    needVision: typeof parsed.needVision === 'boolean' ? parsed.needVision : base.needVision,
    needWeb: typeof parsed.needWeb === 'boolean' ? parsed.needWeb : base.needWeb,
    needCode: typeof parsed.needCode === 'boolean' ? parsed.needCode : base.needCode,
    needDraw: typeof parsed.needDraw === 'boolean' ? parsed.needDraw : base.needDraw,
    drawMode: parsed.drawMode === 'sketch' || parsed.drawMode === 'tools' ? parsed.drawMode : base.drawMode,
    focus: typeof parsed.focus === 'string' && parsed.focus.trim() ? parsed.focus.trim().slice(0, 180) : base.focus,
  };
}

/**
 * Çizim planını doğrular: geçersiz nokta, bilinmeyen tür ve tekrar eden çizimleri temizler.
 */
export function validateSketchItems(items, pointIds) {
  const validKinds = new Set(['line', 'level', 'zone', 'path', 'channel', 'fib', 'note', 'scenario']);
  const validTones = new Set(['up', 'down', 'warn', 'info']);
  const allowed = new Set((pointIds ?? []).map((id) => String(id).trim().toUpperCase()));
  const normId = (v) => String(v ?? '').trim().toUpperCase();
  const seen = new Set();
  const out = [];

  for (const raw of (Array.isArray(items) ? items : [])) {
    if (!raw || !validKinds.has(raw.kind)) continue;
    const item = {
      kind: raw.kind,
      tone: validTones.has(raw.tone) ? raw.tone : 'info',
      label: String(raw.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40),
    };
    if (raw.extend === false) item.extend = false;

    if (raw.kind === 'line' || raw.kind === 'fib') {
      const f = normId(raw.from), t = normId(raw.to);
      if (!allowed.has(f) || !allowed.has(t) || f === t) continue;
      item.from = f; item.to = t;
    } else if (raw.kind === 'level' || raw.kind === 'note') {
      const a = normId(raw.at);
      if (!allowed.has(a)) continue;
      item.at = a;
    } else if (raw.kind === 'scenario') {
      const t = normId(raw.to);
      if (!allowed.has(t) || t === 'SON') continue;
      item.to = t;
    } else if (raw.kind === 'channel') {
      const f = normId(raw.from), t = normId(raw.to), r = normId(raw.through);
      if (!allowed.has(f) || !allowed.has(t) || !allowed.has(r) || f === t) continue;
      item.from = f; item.to = t; item.through = r;
    } else if (raw.kind === 'zone' || raw.kind === 'path') {
      const pts = [...new Set((Array.isArray(raw.points) ? raw.points : []).map(normId).filter((id) => allowed.has(id)))];
      if ((raw.kind === 'zone' && pts.length < 1) || (raw.kind === 'path' && pts.length < 3)) continue;
      item.points = pts;
    }

    const sig = `${item.kind}|${item.from ?? ''}|${item.to ?? ''}|${item.at ?? ''}|${item.through ?? ''}|${(item.points ?? []).join(',')}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(item);
    if (out.length >= 9) break;
  }
  return out;
}

const PLAN_SYSTEM = `Sen bir teknik analiz orkestrasyon planlayıcısısın. Kullanıcının isteğini incele ve hangi uzman adımlarının gerektiğini SADECE JSON olarak döndür:
{"needMtf":true,"needVision":true,"needWeb":false,"needCode":false,"needDraw":true,"drawMode":"sketch","focus":"kısa odak"}
Kurallar:
- Teknik analiz, yorum, inceleme veya "alınır mı" sorusunda needMtf=true, needVision=true, needDraw=true, drawMode="sketch".
- Haber, KAP, bilanço, temettü, neden düştü/yükseldi sorularında needWeb=true.
- Pine Script/indikatör kodu yazımı istenirse needCode=true (needVision=false, needDraw=false).
- Yalnız çizim istenirse needDraw=true (drawMode="sketch" özel çizim için).
Açıklama yazma, sadece JSON döndür.`;

const VISION_SYSTEM = `Sen bir grafik görseli okuyucususun. Sana gelen borsa grafiği görüntüsünü Türkçe olarak KISA (en fazla 6 madde) değerlendir:
- Görünür genel trend/sıkışma/kanal/üçgen/kama yapısı
- Öne çıkan uzun fitiller (reddetme), boşluklar veya ani kırılımlar
- Temiz destek/direnç dönüş kümeleri
- Sayılarda görünmeyebilecek görsel uyarılar
Kesinlikle uydurma fiyat rakamı yazma; sadece görüntüden gördüğünü net ifade et.`;

const DRAFT_SYSTEM = `Sen kıdemli bir teknik analiz uzmanısın. Sana verilen doğrulanmış teknik verileri (BAĞLAM) inceleyerek ÇELİŞKİLERİ ve GÜÇLÜ/ZAYIF sinyalleri tespit et.
Özet/pazarlama dili kullanma; doğrudan sayısal bulgulara dayanan yoğun, profesyonel bir ön rapor çıkar:
- BAĞLAM.hamOzeti / hamDashboard varsa Ham native çıktısını ayrıca belirt; mevcut teknik skorla karıştırma veya yeni puan türetme.
- Trend ve çoklu zaman dilimi uyumu / çelişkisi
- Kritik destek/direnç bölgeleri (fiyata % uzaklıklarıyla)
- Momentum (RSI/MACD), hacim, Bollinger rejimi, ATR riski
- FVG / Order Block / Likidite / Fibonacci / formasyon kesişimleri
- Geçersiz kılma (invalidation) ve risk/ödül değerlendirmesi`;

const CRITIQUE_SYNTH_SYSTEM = (depth = 'deep') => {
  const tone = depth === 'pro'
    ? 'Kurumsal masa raporu tonunda, olasılık dili ve net geçersiz kılma seviyeleriyle eksiksiz sentezle.'
    : depth === 'balanced'
      ? 'Özlü ama teknik derinliği koruyan, taranabilir maddelerle sentezle.'
      : 'Derin, net ve çelişkileri gizlemeyen analitik Türkçe ile sentezle.';
  return `Sen baş stratejist ve kalite kontrol editörüsün. Sana:
- Doğrulanmış teknik veriler (BAĞLAM)
- Bir teknik uzmanın ilk analizi (TASLAK)
- Varsa grafik görüntüsü değerlendirmesi (GORSEL)
- Varsa güncel haber/katalizör özeti (HABER)
- Grafikteki gerçek çapaların listesi (ORNEK NOKTALAR: P1..Pn, SON)
verildi.

${tone}
Kurallar:
1. Çelişkileri mutlaka açıkça belirt (ör. görselde direnç sıkışması varken RSI aşırı alımda, ya da haftalık yukarı ama saatlik kırıldı).
2. Sadece BAĞLAM / HABER içindeki sayıları kullan; asla rakam uydurma. BAĞLAM.hamOzeti / hamDashboard varsa Ham native çıktısını ayrıca belirt; mevcut teknik skorla karıştırma veya yeni puan türetme.
3. Yanıtını 5 başlıkta yapılandır:
   - **Net Görüş & Skor**
   - **Trend & Çoklu Zaman Uyumu**
   - **Kritik Seviyeler & Yapı**
   - **Momentum, Hacim & Risk**
   - **Senaryolar (Tetik → Hedef / Geçersiz Kılma)**
4. Eğer çizim gerekiyorsa yanıtın EN SONUNA tek bir JSON bloğu koy (yalnızca gerçekten anlamlı, fiyata yakın ve çakışmayan 3–7 çizim seç; gereksiz kalabalık yapma):
\`\`\`json
{"actions":[{"type":"sketch","items":[{"kind":"zone","points":["P2"],"tone":"up","label":"Ana destek"},{"kind":"line","from":"P1","to":"P4","tone":"down","label":"Düşen trend"},{"kind":"scenario","to":"P6","tone":"up","label":"Üst hedef"}]}]}
\`\`\`
Geçerli kind değerleri: line (from,to), level (at), zone (points), path (points>=3), channel (from,to,through), fib (from,to), note (at), scenario (to != SON).
Geçerli tone değerleri: up, down, warn, info.
Sadece verilen nokta kimliklerini (P1, P2, ..., SON) kullan!`;
};

/**
 * Tek bir aşamayı çalıştırır ve süreyi / kullanılan modeli döndürür.
 */
async function runStage({ settings, model, text, context = null, history = [], images = [], systemOverride = null, depth = 'deep', fetchImpl = undefined, signal = null }) {
  if (signal?.aborted) throw new DOMException('İstek durduruldu.', 'AbortError');
  const t0 = Date.now();
  const r = await ai.ask({
    settings,
    model,
    text,
    context,
    history,
    images,
    depth,
    fetchImpl,
    ...(systemOverride ? { systemOverride } : {}),
  });
  return { ...r, usedModel: r.model || model, ms: Date.now() - t0 };
}

/**
 * Çok adımlı grafik analizi ve uzman orkestrasyonunu yürütür.
 * @param {object} opts
 *   - onStep(stepInfo): canlı ilerleme şeridi için callback
 *   - getSnapshot(): JPEG grafik görüntüsü döndüren async/sync fonksiyon
 *   - ensureMtf(): çoklu zaman dilimi verisi döndüren async fonksiyon
 *   - executeActions(actions, signal): çizimleri ÖNCE çalıştırıp tamamlanan çizim özetini döndüren async fonksiyon
 */
export async function orchestrate({
  settings,
  text,
  context,
  history = [],
  userImage = null,
  points = [],
  wantSketch = false,
  depth = 'deep',
  onStep = () => {},
  getSnapshot = null,
  ensureMtf = null,
  executeActions = null,
  fetchImpl = undefined,
  signal = null,
} = {}) {
  const trace = [];
  const tAll = Date.now();
  const mode = ai.apiModeOf(settings);
  const runMulti = mode === 'chat' && !isSimpleChatQuery(text, { hasImage: !!userImage });

  // Basit sohbet / tanım veya eski /v1/ask modu: hızlı tek adım
  if (!runMulti) {
    const model = ai.pickModel(text, settings.model ?? 'auto', { hasImage: !!userImage });
    onStep({ phase: 'single', step: 1, total: 1, label: `${ai.modelLabel(model)} yanıtlıyor…` });
    const r = await runStage({
      settings, model, text, context, history, images: userImage ? [userImage] : [], depth, fetchImpl, signal,
    });
    trace.push({ stage: model, ms: r.ms, cache: !!r.fromCache });
    return {
      text: r.text,
      actions: r.actions ?? [],
      pine: r.pine ?? null,
      trace,
      elapsedMs: Date.now() - tAll,
      drawnReport: null,
      modelsUsed: [r.usedModel],
      aborted: false,
    };
  }

  // ---------- ADIM 1: fast Planlayıcı ----------
  onStep({ phase: 'plan', step: 1, total: 4, label: 'Analiz planlanıyor…' });
  let plan = fallbackPlan(text, { wantSketch });
  try {
    const pr = await runStage({
      settings,
      model: 'fast',
      text: `İstek: "${text}"\nVarlık: ${context?.varlik ?? ''} (${context?.zamanDilimi ?? ''})\nÖzel çizim istendi mi: ${wantSketch ? 'evet' : 'hayır'}`,
      context: { varlik: context?.varlik, zamanDilimi: context?.zamanDilimi, skor: context?.teknikSkor?.score ?? null },
      systemOverride: PLAN_SYSTEM,
      depth: 'balanced',
      fetchImpl,
      signal,
    });
    trace.push({ stage: 'plan (fast)', ms: pr.ms });
    plan = normalizePlan(extractJson(pr.text), text, { wantSketch });
  } catch (e) {
    if (e?.name === 'AbortError') return { aborted: true, trace, elapsedMs: Date.now() - tAll };
    // Planlayıcı düşerse kural tabanlı planla devam et!
  }
  if (signal?.aborted) return { aborted: true, trace, elapsedMs: Date.now() - tAll };

  // ---------- ADIM 2: Paralel Uzmanlar (MTF + Vision + Web + Code + Deep taslak) ----------
  const badges = [];
  if (plan.needMtf) badges.push('MTF');
  if (plan.needVision || userImage) badges.push('Görsel');
  if (plan.needWeb) badges.push('Haber');
  if (plan.needCode) badges.push('Pine');
  badges.push('Derin analiz');
  onStep({ phase: 'experts', step: 2, total: 4, label: `Uzmanlar çalışıyor: ${badges.join(' · ')}` });

  // Kod verisi (halüsinasyonsuz)
  const enrichedCtx = { ...context };
  if (plan.needMtf && ensureMtf) {
    try {
      const mtf = await ensureMtf();
      if (mtf?.length) enrichedCtx.cokluZaman = mtf;
    } catch { /* devam */ }
  }
  const shot = userImage || (plan.needVision && getSnapshot ? await getSnapshot() : null);

  // Uzman isteklerini paralel başlat
  const jobs = {};
  if (shot) {
    jobs.vision = runStage({
      settings,
      model: 'vision',
      text: userImage ? text : `Bu ${enrichedCtx.varlik ?? ''} (${enrichedCtx.zamanDilimi ?? ''}) grafiğinde görsel olarak öne çıkan trend, sıkışma, fitil reddi, boşluk ve dönüş bölgelerini kısaca çıkar.`,
      context: { varlik: enrichedCtx.varlik, zamanDilimi: enrichedCtx.zamanDilimi },
      images: [shot],
      systemOverride: VISION_SYSTEM,
      depth: 'balanced',
      fetchImpl,
      signal,
    }).then((r) => { trace.push({ stage: 'vision', ms: r.ms }); return r; }).catch((e) => {
      if (e?.name === 'AbortError') throw e;
      return null;
    });
  }
  if (plan.needWeb) {
    jobs.web = runStage({
      settings,
      model: 'web',
      text: `${enrichedCtx.varlik ?? ''} için son haber, KAP bildirimi, bilanço ve fiyatı etkileyebilecek güncel gelişmeleri özetle. Kullanıcı sorusu: ${text}`,
      context: { varlik: enrichedCtx.varlik },
      depth: 'balanced',
      fetchImpl,
      signal,
    }).then((r) => { trace.push({ stage: 'web', ms: r.ms }); return r; }).catch((e) => {
      if (e?.name === 'AbortError') throw e;
      return null;
    });
  }
  if (plan.needCode) {
    jobs.code = runStage({
      settings,
      model: 'code',
      text,
      context: enrichedCtx,
      depth,
      fetchImpl,
      signal,
    }).then((r) => { trace.push({ stage: 'code', ms: r.ms }); return r; }).catch((e) => {
      if (e?.name === 'AbortError') throw e;
      return null;
    });
  }
  if (!plan.needCode) {
    jobs.draft = runStage({
      settings,
      model: 'deep',
      text: `Kullanıcı isteği: ${text}\nOdak: ${plan.focus}`,
      context: enrichedCtx,
      history,
      systemOverride: DRAFT_SYSTEM,
      depth,
      fetchImpl,
      signal,
    }).then((r) => { trace.push({ stage: 'deep taslak', ms: r.ms }); return r; }).catch((e) => {
      if (e?.name === 'AbortError') throw e;
      return null;
    });
  }

  let res = {};
  try {
    const keys = Object.keys(jobs);
    const settled = await Promise.all(keys.map((k) => jobs[k]));
    keys.forEach((k, i) => { res[k] = settled[i]; });
  } catch (e) {
    if (e?.name === 'AbortError') return { aborted: true, trace, elapsedMs: Date.now() - tAll };
    throw e;
  }
  if (signal?.aborted) return { aborted: true, trace, elapsedMs: Date.now() - tAll };

  // Yalnız Pine kodu isteniyorsa doğrudan döndür
  if (plan.needCode && res.code) {
    return {
      text: res.code.text,
      actions: res.code.actions ?? [],
      pine: res.code.pine ?? null,
      trace,
      elapsedMs: Date.now() - tAll,
      drawnReport: null,
      modelsUsed: [...new Set(['fast', 'code'])],
      aborted: false,
    };
  }

  // ---------- ADIM 3: deep Eleştiri & Sentez + Doğrulanmış Çizim Planı ----------
  onStep({ phase: 'synth', step: 3, total: 4, label: 'Çelişkiler kontrol ediliyor ve çizim planı hazırlanıyor…' });
  const pointList = (points ?? []).map((p) => `${p.id} (${p.kind === 'high' ? 'Tepe' : p.kind === 'low' ? 'Dip' : 'Son'}: ${p.price})`).join(', ');
  const synthPrompt = [
    `KULLANICI İSTEĞİ: ${text}`,
    res.draft?.text ? `\nTEKNİK UZMAN TASLAĞI:\n${res.draft.text}` : '',
    res.vision?.text ? `\nGÖRSEL İNCELEME (VISION):\n${res.vision.text}` : '',
    res.web?.text ? `\nGÜNCEL HABER / KATALİZÖR (WEB):\n${res.web.text}` : '',
    plan.needDraw && pointList ? `\nGRAFİK NOKTALARI (sadece bunları kullan):\n${pointList}` : '',
    plan.needDraw
      ? '\nÖNEMLİ: Yanıtın en sonunda doğrulanmış 3–7 çizimden oluşan tek bir json {"actions":[{"type":"sketch","items":[...]}]} bloğu üret.'
      : '\nBu istek için çizim ekleme.',
  ].filter(Boolean).join('\n');

  let final;
  try {
    final = await runStage({
      settings,
      model: 'deep',
      text: synthPrompt,
      context: enrichedCtx,
      history,
      systemOverride: CRITIQUE_SYNTH_SYSTEM(depth),
      depth,
      fetchImpl,
      signal,
    });
    trace.push({ stage: 'deep sentez', ms: final.ms });
  } catch (e) {
    if (e?.name === 'AbortError') return { aborted: true, trace, elapsedMs: Date.now() - tAll };
    // Sentez başarısızsa taslak yanıtı yine göster!
    if (res.draft?.text) {
      final = res.draft;
    } else throw e;
  }

  // Çizim planını doğrula (geçersiz nokta/tekrar/aşırı kalabalık elenir)
  const pointIds = (points ?? []).map((p) => p.id);
  const cleanActions = [];
  for (const act of (final.actions ?? [])) {
    if (act.type === 'sketch') {
      const valid = validateSketchItems(act.items, pointIds);
      if (valid.length) cleanActions.push({ type: 'sketch', items: valid });
    } else {
      cleanActions.push(act);
    }
  }

  // ---------- ADIM 4: ÖNCE ÇİZ -> SONRA ÖZET ----------
  let drawnReport = null;
  if (cleanActions.length && executeActions) {
    onStep({ phase: 'draw', step: 4, total: 4, label: 'Tespit edilen bölgeler grafiğe çiziliyor…' });
    drawnReport = await executeActions(cleanActions, signal);
    if (signal?.aborted) return { aborted: true, trace, elapsedMs: Date.now() - tAll, drawnReport };
  } else {
    onStep({ phase: 'done', step: 4, total: 4, label: 'Özet hazır' });
  }

  const modelsUsed = [...new Set([
    'fast',
    ...(res.vision ? ['vision'] : []),
    ...(res.web ? ['web'] : []),
    'deep',
  ])];
  return {
    text: final.text,
    actions: [], // çizimler zaten yukarıda yapıldı ("önce çiz, sonra özet")
    pine: final.pine ?? null,
    trace,
    elapsedMs: Date.now() - tAll,
    drawnReport,
    modelsUsed,
    aborted: false,
  };
}
