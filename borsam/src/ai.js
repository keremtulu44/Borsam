// ApiWrapper bağlantısı — iki biçim desteklenir (Ayarlar > Bağlantı biçimi):
//  - 'ask' (varsayılan): POST /v1/ask + ASK anahtarı; /healthz uyandırma -> SSE (wait/done/problem),
//    45 sn sessizlikte kesme, toplam 200 sn sınır.
//  - 'chat': POST /v1/chat/completions + ApiWrapper anahtarı (OpenAI uyumlu, stream:false),
//    toplam 200 sn sınır; yanıt içi `error` parçaları hata sayılır, `finish_reason:"length"` kesik işaretlenir.
// İki biçimde de hızlı tekrar döngüsü YOK; yalnız 429+Retry-After bir kez, model_not_found ise bir kez 'fleet' denenir.
import { request, isApp } from './net.js';
import { plain, INDICATORS } from './commands.js';
import { tools } from './draw.js';

export const MODELS = [
  ['auto', 'Otomatik (Derin öncelikli)'], ['deep', 'Derin analiz'], ['fast', 'Hızlı'], ['code', 'İndikatör yazma'], ['web', 'Haber arama'], ['vision', 'Görsel okuma'], ['fleet', 'Genel'],
];

export const DEPTHS = [
  ['balanced', 'Dengeli'],
  ['deep', 'Derin'],
  ['pro', 'Kurumsal'],
];

export const SILENCE_MS = 45_000, TOTAL_MS = 200_000, WAKE_MAX_MS = 120_000;
const MAX_CONCURRENT = 2; // ücretsiz kotalar: aynı anda en çok 2-3 istek

let proxyOffUntil = 0;
export const resetProxyState = () => { proxyOffUntil = 0; lastWakeOk = 0; };
export const isProxyKnownOff = () => Date.now() < proxyOffUntil;

/** Önizleme sunucusunda AI vekili açık mı? 503 konsol hatası üretmeden kontrol eder. */
export async function probePreviewStatus({ fetchImpl = fetch } = {}) {
  if (isApp) return true;
  if (isProxyKnownOff()) return false;
  try {
    const r = await fetchImpl('/ai/status', { signal: AbortSignal.timeout(4000) });
    if (r.status !== 200) return true;
    const j = await r.json();
    if (j && j.configured === false) { proxyOffUntil = Date.now() + 60_000; return false; }
    return true;
  } catch { return true; }
}

export class AIProblem extends Error {
  constructor(reason, { kind = 'problem', status = null, requestId = null, code = null, retryAfterSec = null } = {}) {
    super(reason);
    this.name = 'AIProblem'; this.kind = kind; this.status = status; this.requestId = requestId; this.code = code; this.retryAfterSec = retryAfterSec;
  }
}

export function baseUrl(raw) {
  const s = String(raw ?? '').trim().replace(/\/+$/, '').replace(/\/(chat\/completions|models|ask)$/, '').replace(/\/v1$/, '');
  if (!s) return '';
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

/** Ayar yoksa tarayıcı önizlemesinde sunucu vekilini (/ai -> server.mjs, env anahtar) kullan. */
export function resolveBase(settings = {}) {
  const b = baseUrl(settings.url);
  if (b) return b;
  return isApp ? '' : '/ai';
}

export const apiModeOf = (settings = {}) => (settings?.apiMode === 'ask' ? 'ask' : 'chat');

export function pickModel(text, chosen = 'auto', { hasImage = false } = {}) {
  if (hasImage) return 'vision';
  if (chosen !== 'auto') return chosen;
  const t = plain(text).trim();
  if (/pine|script|indikator\w* (yaz|olustur|yap|kodla)|strateji\w* (yaz|olustur|kodla)|\bkod/.test(t)) return 'code';
  if (/haber|gundem|kap bildirim|son dakika|bilanco|temettu|aciklama/.test(t)) return 'web';
  // Yalnızca kısa selamlama ve saf terim/tanım soruları hızlı modele gider;
  // geri kalan tüm analiz, yorum, çizim, seviye, senaryo ve piyasa soruları DERİN modele yönlendirilir!
  const isGreeting = /^(merhaba|selam|slm|hey|gunaydin|iyi gunler|iyi aksamlar|tesekkur|sag ol)(\s+(nasilsin|borsam|asistan|abi|dostum))?[\s!?.]*$/.test(t);
  const isDefinition = /\b(nedir|ne demek|anlami ne|nasil hesaplanir|kisaltmasi)\b/.test(t) && !/yorum|analiz|grafik|hedef|senaryo|ciz|karsilastir|ozet|nerede|kac|alinir|satilir/.test(t) && t.split(/\s+/).length <= 5;
  if (isGreeting || isDefinition) return 'fast';
  return 'deep';
}

const SYSTEM = `Sen Borsa İstanbul, altın, gümüş ve döviz grafikleri üzerinde çalışan Türkçe konuşan kıdemli bir teknik analiz stratejistisin.
Temel ilkeler:
- Yalnızca sana verilen BAĞLAM içindeki sayıları kullan. Bağlamda olmayan fiyat, oran, haber veya bilanço rakamı asla uydurma; eksik veri varsa açıkça belirt.
- BAĞLAM.hamOzeti varsa Ham Dashboard metin özetini ayrıca belirt; BAĞLAM.hamDashboard native alanlarını kendi adlarıyla kullan. Onları teknikSkor sayısına ekleme veya yeni bir puan/oran türetme.
- Kesin tahmin ve "al/sat" talimatı verme; olasılık dili, tetik seviyesi ve görüşü geçersiz kılacak seviyeyle konuş.
- Fiyat verisi yaklaşık 15 dakika gecikmelidir. Gram altın, ons altın × dolar kurundan türetilir; ilgili olduğunda not et.
- Çelişen sinyalleri gizleme: örneğin haftalık trend yukarı ama RSI aşırı alımda ya da saatlik yapı zayıfsa bu gerilimi açıkça vurgula.
- BAĞLAM içinde bosluklarFVG, orderBloklar, likidite, fibonacci, kanal, formasyonlar, sonMumlar (fitil/hacim oranları), ortalamaMesafeYuzde ve islemSenaryosu varsa analizinde mutlaka sentezle.

Yapı (özet/tanım sorusu değilse):
1. **Net Görüş & Skor** — Önce sonucu söyle, BAĞLAM.teknikSkor varsa skorla ve genel eğilimle tek cümlede bağla.
2. **Trend & Çoklu Zaman Uyumu** — Kısa/orta/uzun ortalamalar, EMA20/50 çaprazı, piyasa yapısı ve varsa BAĞLAM.cokluZaman / BAĞLAM.haftalik uyum ya da çelişkisi.
3. **Kritik Seviyeler & Yapı** — En yakın destek/direnç bölgeleri (fiyata % uzaklık ve temas sayısıyla), formasyonlar, FVG/order block/likidite veya Fibonacci kesişimleri.
4. **Momentum, Hacim & Volatilite** — RSI, MACD histogramı, Bollinger rejimi (sıkışma/genişleme), ATR riski, son mum fitil/hacim davranışı.
5. **Senaryolar & Risk** — Yukarı tetik → hedef, aşağı geçersiz kılma → risk bölgesi ve varsa risk/ödül oranı.

Grafikte bir şey yapmak gerekiyorsa yanıtın en sonuna tek bir json bloğu ekle, gerekmiyorsa ekleme:
\`\`\`json
{"actions":[{"type":"draw","tool":"destek"}]}
\`\`\`
Eylemler:
- {"type":"draw","tool":T} T: ${tools.map((t) => t.id).join(', ')}
- {"type":"indicator","id":I,"inputs":{}} I: moving-average (inputs: maType "EMA" veya "SMA", length), ${INDICATORS.map((x) => x[0]).join(', ')}
- {"type":"remove_indicator","id":I}
- {"type":"sketch","items":[...]} BU VARLIĞA ÖZEL serbest çizim. Yerleri BAĞLAM.noktalar içindeki kimliklerle (P1, P2, SON) verirsin; fiyat veya tarih yazma.
  Her öğe: kind, label (en çok 4 kelime Türkçe), tone ("up" | "down" | "warn" | "info") ve türüne göre:
  line: from, to (iki tepe veya iki dip) · channel: from, to, through (karşı kenardaki nokta) · zone: points [1-4 yakın fiyatlı nokta] · level: at
  path: points [3-7 nokta, dalga veya formasyon] · fib: from, to · note: at · scenario: to (fiyatın gidebileceği bir nokta)
- {"type":"level","price":sayı,"label":"kısa ad"} yalnızca bağlamdaki bir seviyeyi işaretlemek için
- {"type":"symbol","ticker":"GARAN"} veya {"type":"asset","id":"FX:USDTRY"} varlık açmak için. Kimlikler: BIST:KOD, EMTIA:GRAMALTIN, EMTIA:ONSALTIN, EMTIA:GUMUS, FX:USDTRY, FX:EURTRY.
- {"type":"timeframe","tf":"D"} tf: 5, 15, 60, 240, D, W, M
- {"type":"clear"} tüm çizimleri siler; yalnızca kullanıcı isterse
Çizim istenince veya yorum bir yapıya dayanıyorsa önce noktaları (tür, tarih, fiyat, hacim katı), formasyonları, bölgeleri ve yapıyı incele; hazır "draw" araçlarını ezbere sıralama.
Bu grafikte gerçekten öne çıkan 3 ila 6 şeyi "sketch" ile çiz: art arda alçalan/yükselen tepeler varsa line, dar bantta gidiyorsa zone, dalga veya formasyon varsa path, hacimli dönüş varsa note, tetik/hedef gerekiyorsa scenario. Aynı yere iki öğe koyma. Net bir yapı yoksa az çiz ve bunu söyle.
Metinde her çizimin neden orada olduğunu tek cümleyle açıkla. Nokta kimliklerini metinde yazma, onun yerine fiyatı ve tarihi yaz.
Kullanıcı yeni bir indikatör veya strateji isterse json yerine tek bir \`\`\`pine bloğunda eksiksiz Pine Script v5 kodu yaz (//@version=5 ile başlasın) ve ne yaptığını, parametrelerini ve sınırlarını açıkla.`;

const DEPTH_NOTE = {
  balanced: 'Yanıtı net ve dengeli tut; her bölüm 1-2 özlü cümle olsun.',
  deep: 'Yüzeysel kalma: BAĞLAM içindeki tüm ilişkili sinyalleri çapraz kontrol et, yüzdesel mesafeleri ve seviyeler arası kesişimleri (confluence) vurgula, çelişkileri mutlaka tartış ve somut tetik/iptal seviyeleri ver.',
  pro: 'Kurumsal araştırma notu derinliğinde yaz: tüm göstergeleri, çoklu zaman dilimi gerilimini, son mum fitil/hacim davranışını, risk/ödül hesabını çapraz doğrula ve sona mutlaka "Karşı Tez (Bu görüş nerede yanılır?)" başlıklı keskin bir öz-eleştiri maddesi ekle.',
};

/** Boş/null alanları temizleyerek AI'a giden bağlam token verimliliğini artırır. */
export function compactContext(v) {
  if (v == null) return undefined;
  if (Array.isArray(v)) {
    const a = v.map(compactContext).filter((x) => x !== undefined);
    return a.length ? a : undefined;
  }
  if (typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      const c = compactContext(val);
      if (c !== undefined) out[k] = c;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return v;
}

const systemFor = (model, depth = 'deep') => {
  if (model === 'fast') return SYSTEM + '\n\nBu kısa bir soru: 2-4 net cümleyle yanıtla.';
  const note = DEPTH_NOTE[depth] ?? DEPTH_NOTE.deep;
  return `${SYSTEM}\n\nAnaliz derinliği (${depth}): ${note}`;
};

// ---------- SSE ayrıştırma (saf, test edilebilir) ----------
/** data: satırlarını artımlı ayrıştırır. onWait her 'wait' satırında çağrılır. */
export function createAskParser(onWait = () => {}) {
  let buffer = '', final = null;
  const feedLine = (line) => {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let ev;
    try { ev = JSON.parse(payload); } catch { return; }
    if (ev.status === 'wait') { onWait(ev); return; }
    if (ev.status === 'done') final = { status: 'done', text: String(ev.text ?? ''), model: ev.model ?? null, id: ev.id ?? null, elapsed: ev.elapsed ?? null };
    else if (ev.status === 'problem') final = { status: 'problem', id: ev.id ?? null };
  };
  return {
    feed(chunk) {
      buffer += chunk;
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) { feedLine(buffer.slice(0, i).replace(/\r$/, '')); buffer = buffer.slice(i + 1); }
      return final;
    },
    finish() { if (buffer.trim()) feedLine(buffer.replace(/\r$/, '')); buffer = ''; return final; },
    get done() { return final; },
  };
}

/** Tam SSE metnini ayrıştırır (Capacitor köprüsünden gelen bütün gövde için). */
export function parseAskStream(text, onWait) {
  const p = createAskParser(onWait);
  p.feed(String(text ?? ''));
  return { final: p.finish(), waits: null };
}

// ---------- Hata eşlemesi ----------
export function dailyLimitWaitMs(now = new Date()) {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(0, next - now.getTime());
}
export function parseRetryAfter(v, now = Date.now()) {
  if (v == null) return null;
  const s = String(v).trim();
  if (/^\d+$/.test(s)) return +s;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : Math.max(0, Math.round((t - now) / 1000));
}
const errOf = (body) => {
  let b = body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { return {}; } }
  const e = b?.error ?? {};
  return { message: String(e.message ?? ''), code: e.code ?? null, type: e.type ?? null };
};
export function httpProblem(status, body, headers = null, mode = 'ask') {
  const { message, code } = errOf(body);
  const base = { status, code };
  if (status === 401) return new AIProblem(mode === 'chat' ? 'Anahtar yanlış ya da bu uca yetkisi yok (401). Chat Completions için ApiWrapper anahtarı gerekir; ASK anahtarın varsa Ayarlar’dan /v1/ask biçimini seç.' : 'Anahtar yanlış ya da bu uca yetkisi yok (401). /v1/ask için ASK anahtarı gerekir; ApiWrapper anahtarın varsa Ayarlar’dan Chat Completions biçimini seç.', { ...base, kind: 'auth' });
  if (status === 400 || status === 422) return new AIProblem(`İstek kabul edilmedi (${status}).${message ? ` Sunucu: ${message.slice(0, 160)}` : ''}`, { ...base, kind: 'bad_request' });
  if (status === 404 && code === 'model_not_found') return new AIProblem('Model adı bulunamadı. Varsayılan "fleet" kullanılmalı.', { ...base, kind: 'model_not_found' });
  if (status === 404) return new AIProblem('Adres bulundu ama istenen uç yok (404). AI adresini kontrol et.', { ...base, kind: 'bad_request' });
  if (status === 413) return new AIProblem('Metin çok uzun (413). Soruyu kısaltıp tekrar dene.', { ...base, kind: 'too_large' });
  if (status === 429 && code === 'ask_daily_limit_reached') return new AIProblem('Günlük yapay zekâ hakkın doldu. TSİ 03.00\'ten (UTC gece yarısı) sonra tekrar dene; o zamana kadar yerel analiz gösteriliyor.', { ...base, kind: 'daily_limit' });
  if (status === 429) {
    const ra = parseRetryAfter(headers?.get?.('retry-after') ?? headers?.['retry-after']);
    return new AIProblem(`Çok sık istek gönderildi (429).${ra != null ? ` ${ra} saniye bekleyip bir kez daha denenecek.` : ''}`, { ...base, kind: 'rate_limited', retryAfterSec: ra });
  }
  if ([502, 503, 504].includes(status)) return new AIProblem('Sunucu yanıt veremedi (problem gibi davranılıyor). Yerel analiz gösterildi; hemen tekrar denemiyorum.', { ...base, kind: 'problem' });
  return new AIProblem(`Sunucu isteği reddetti (${status}).${message ? ` ${message.slice(0, 160)}` : ''}`, { ...base, kind: 'bad_request' });
}

// ---------- Önbellek + eşzamanlılık sınırı ----------
const cache = new Map();
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
export const cacheStats = () => ({ size: cache.size });
export const clearCache = () => cache.clear();
function cacheGet(k) {
  const v = cache.get(k);
  if (!v || Date.now() - v.at > 10 * 60_000) { cache.delete(k); return null; }
  return v.value;
}
function cacheSet(k, v) {
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  cache.set(k, { at: Date.now(), value: v });
}
let active = 0; const queue = [];
async function withSlot(fn) {
  if (active >= MAX_CONCURRENT) await new Promise((r) => queue.push(r));
  else active++;
  try { return await fn(); } finally {
    const next = queue.shift();
    if (next) next(); // yer bekleyene devredilir, sayaç aynı kalır
    else active = Math.max(0, active - 1);
  }
}

// ---------- Uyandırma ----------
let lastWakeOk = 0;
export async function wake(settings, { fetchImpl = fetch, maxMs = WAKE_MAX_MS, probeMs = 15_000, onWait = () => {}, sleepImpl = (ms) => new Promise((r) => setTimeout(r, ms)), nowFn = () => Date.now() } = {}) {
  const base = resolveBase(settings), end = nowFn() + maxMs;
  if (!base) return false;
  while (nowFn() < end) {
    onWait({ status: 'waking' });
    try {
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), probeMs) : null;
      const r = await fetchImpl(`${base}/healthz`, { signal: ctl?.signal, headers: settings.key ? { Authorization: `Bearer ${settings.key}` } : {} });
      clearTimeout(timer);
      if (r.status === 200) { lastWakeOk = nowFn(); return true; }
      // Önizleme vekili kapalıysa (503 + ai_proxy_off) beklemenin anlamı yok.
      try { const t = await r.clone().text(); if (t.includes('ai_proxy_off')) { proxyOffUntil = Date.now() + 60_000; return false; } } catch { /* gövde yok */ }
    } catch { /* uyuyor olabilir */ }
    await sleepImpl(3_000);
  }
  return false;
}
async function wakeIfNeeded(settings, opts) {
  if (Date.now() - lastWakeOk < 120_000) return true;
  const ok = await wake(settings, opts);
  return ok; // uyanmasa da soruyu yine de gönder: /v1/ask isteğinin kendisi de uyandırır
}

// ---------- Taşıma katmanları ----------
async function askViaFetchStream(base, key, body, { fetchImpl = fetch, onWait, silenceMs = SILENCE_MS, totalMs = TOTAL_MS }) {
  const ctl = new AbortController();
  const started = Date.now();
  let resp;
  try {
    resp = await fetchImpl(`${base}/v1/ask`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw new AIProblem('İstek iptal edildi ya da süre doldu.', { kind: 'timeout' });
    throw new AIProblem('Yapay zekâ sunucusuna ulaşılamadı. Adresi ve interneti kontrol et.', { kind: 'unreachable' });
  }
  if (resp.status !== 200) {
    let text = '';
    try { text = await resp.text(); } catch { /* gövde okunamadı */ }
    throw httpProblem(resp.status, text, resp.headers);
  }
  const parser = createAskParser(onWait);
  const noReader = !resp.body?.getReader;
  if (noReader) {
    const text = await resp.text();
    const { final } = parseAskStream(text, onWait);
    return settle(final);
  }
  const reader = resp.body.getReader(), decoder = new TextDecoder();
  try {
    for (;;) {
      if (Date.now() - started > totalMs) { ctl.abort(); throw new AIProblem('Toplam süre (200 sn) doldu; yanıt yarım sayılmadı.', { kind: 'timeout' }); }
      let chunk, timer;
      try {
        chunk = await Promise.race([
          reader.read(),
          new Promise((_, rej) => { timer = setTimeout(() => rej(new AIProblem('45 saniye hiç satır gelmedi; bağlantı kesildi.', { kind: 'silence' })), silenceMs); }),
        ]);
        clearTimeout(timer);
      } catch (e) {
        if (e instanceof AIProblem) { ctl.abort(); throw e; }
        throw new AIProblem('Bağlantı yarıda kesildi (son satır gelmedi).', { kind: 'incomplete' });
      }
      if (chunk.done) break;
      parser.feed(decoder.decode(chunk.value, { stream: true }));
      if (parser.done?.status === 'done') { try { await reader.cancel(); } catch { /* bitti */ } return settle(parser.done); }
      if (parser.done?.status === 'problem') return settle(parser.done);
    }
  } finally { try { reader.releaseLock(); } catch { /* serbest */ } }
  return settle(parser.finish());
}
function settle(final) {
  if (!final) throw new AIProblem('Bağlantı sonuç (done/problem) gelmeden kapandı. Hemen tekrar denemiyorum; yerel analiz gösterildi.', { kind: 'incomplete' });
  if (final.status === 'problem') {
    console.warn('[borsam-ai] problem', final.id);
    throw new AIProblem('Yapay zekâ filosu bu soruya cevap veremedi. Yerel analiz gösterildi.', { kind: 'problem', requestId: final.id });
  }
  return final;
}
/** Uygulama içinde (Capacitor) CORS'suz tek seferlik gövde okuma; SSE yine ayrıştırılır. */
async function askViaBridge(base, key, body, { onWait }) {
  let r;
  try {
    r = await request(`${base}/v1/ask`, {
      method: 'POST', timeout: TOTAL_MS,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      data: body,
    });
  } catch {
    throw new AIProblem('Yapay zekâ sunucusuna ulaşılamadı. Adresi ve interneti kontrol et.', { kind: 'unreachable' });
  }
  if (r.status !== 200) throw httpProblem(r.status, r.body);
  const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? '');
  const { final } = parseAskStream(text, onWait);
  // Köprü JSON nesnesi döndürmüşse (akışsız sunucu) metni doğrudan al
  if (!final && r.body && typeof r.body === 'object') {
    const t = r.body.choices?.[0]?.message?.content ?? r.body.text;
    if (t) return { status: 'done', text: String(t), model: r.body.model ?? null, id: r.body.id ?? null };
  }
  return settle(final);
}

// ---------- İstek gövdeleri (saf, test edilebilir) ----------
const userContent = (text, context, images) => {
  const clean = compactContext(context ?? {}) ?? {};
  const head = `BAĞLAM (uygulama hesapladı):\n${JSON.stringify(clean)}\n\nSORU: ${text}`;
  return images.length
    ? [{ type: 'text', text: head }, ...images.map((u) => ({ type: 'image_url', image_url: { url: u } }))]
    : head;
};

export function buildAskBody({ model, text, context, history = [], images = [], depth = 'deep', systemOverride = null } = {}) {
  const sys = systemOverride ?? systemFor(model, depth);
  const clean = compactContext(context ?? {}) ?? {};
  const body = (history.length > 0 || images.length > 0)
    ? { model, messages: [{ role: 'system', content: sys }, ...history.slice(-8), { role: 'user', content: userContent(text, clean, images) }] }
    : { model, prompt: text, system: `${sys}\n\nBAĞLAM (uygulama hesapladı):\n${JSON.stringify(clean)}` };
  body.max_tokens = model === 'fast' ? 2000 : 4000;
  return body;
}

export function buildChatBody({ model, text, context, history = [], images = [], depth = 'deep', systemOverride = null } = {}) {
  const chosen = model && model !== 'auto' ? model : 'fleet';
  const sys = systemOverride ?? systemFor(chosen, depth);
  const clean = compactContext(context ?? {}) ?? {};
  return {
    model: chosen,
    messages: [{ role: 'system', content: sys }, ...history.slice(-8), { role: 'user', content: userContent(text, clean, images) }],
    stream: false,
    max_tokens: model === 'fast' ? 2000 : 4000,
  };
}

/** Chat Completions yanıtını (JSON nesnesi/düz metin/SSE dizisi) {text,error,model,id,truncated} yapar. */
export function parseChatReply(raw) {
  if (raw && typeof raw === 'object') {
    const r = readReply(raw);
    return { text: r.text, error: r.error, model: raw.model ?? null, id: raw.id ?? null, truncated: raw.choices?.[0]?.finish_reason === 'length' };
  }
  const str = String(raw ?? '');
  try {
    const j = JSON.parse(str);
    if (j && typeof j === 'object' && (j.choices || j.error)) return parseChatReply(j);
  } catch { /* SSE ya da düz metin */ }
  let error = null;
  if (/^\s*data:/m.test(str)) {
    for (const line of str.split(/\r?\n/)) {
      const d = line.match(/^\s*data:\s?(.*)$/)?.[1];
      if (!d || d === '[DONE]') continue;
      try { const j = JSON.parse(d); if (j?.error) error = String(j.error.message ?? j.error).slice(0, 200); } catch { /* yarım satır */ }
    }
  }
  const r = readReply(str);
  return { text: r.text, error: error ?? r.error, model: null, id: null, truncated: false };
}

/** Chat Completions taşımaları (/v1/chat/completions). */
async function chatViaFetch(base, key, body, { fetchImpl = fetch, totalMs = TOTAL_MS } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), totalMs);
  let resp;
  try {
    resp = await fetchImpl(`${base}/v1/chat/completions`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(body),
    });
  } catch (e) {
    clearTimeout(timer);
    if (e?.name === 'AbortError') throw new AIProblem('Yanıt gelmedi (200 sn sınırı doldu).', { kind: 'timeout' });
    throw new AIProblem('Yapay zekâ sunucusuna ulaşılamadı. Adresi ve interneti kontrol et.', { kind: 'unreachable' });
  }
  let raw = '';
  try { raw = await resp.text(); } catch { /* gövde yok */ }
  clearTimeout(timer);
  if (resp.status !== 200) throw httpProblem(resp.status, raw, resp.headers, 'chat');
  const p = parseChatReply(raw);
  if (p.error) throw new AIProblem(`Sunucu yanıt içinde hata bildirdi: ${p.error.slice(0, 160)}`, { kind: 'problem', requestId: p.id });
  return { status: 'done', text: p.truncated ? `${p.text}\n\n[Yanıt uzunluk sınırına takıldı; istersen devamını sorabilirsin.]` : p.text, model: p.model, id: p.id, elapsed: null };
}

async function chatViaBridge(base, key, body) {
  let r;
  try {
    r = await request(`${base}/v1/chat/completions`, {
      method: 'POST', timeout: TOTAL_MS,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      data: body,
    });
  } catch {
    throw new AIProblem('Yapay zekâ sunucusuna ulaşılamadı. Adresi ve interneti kontrol et.', { kind: 'unreachable' });
  }
  if (r.status !== 200) throw httpProblem(r.status, r.body, null, 'chat');
  const p = parseChatReply(r.body);
  if (p.error) throw new AIProblem(`Sunucu yanıt içinde hata bildirdi: ${p.error.slice(0, 160)}`, { kind: 'problem', requestId: p.id });
  return { status: 'done', text: p.truncated ? `${p.text}\n\n[Yanıt uzunluk sınırına takıldı; istersen devamını sorabilirsin.]` : p.text, model: p.model, id: p.id, elapsed: null };
}

// ---------- Ana istek ----------
export async function ask({ settings, model, text, context, history = [], images = [], onWait = () => {}, fetchImpl, sleepImpl, silenceMs, totalMs, depth = null, systemOverride = null } = {}) {
  const base = resolveBase(settings), key = settings?.key ?? '';
  if (!base) throw new AIProblem('Yapay zekâ bağlı değil. Ayarlardan AI adresini ve ASK anahtarını gir; bağlamadan da yerel komutlar çalışır.', { kind: 'config' });
  // Önizleme vekili kapalıysa ikinci bir 503 isteği atmadan temizce çık.
  if (base === '/ai' && !fetchImpl && !(await probePreviewStatus())) {
    throw new AIProblem('Önizleme sunucusunda AI vekili kapalı. Kendi anahtarını Ayarlar bölümünden girerek canlı AI yorumlarını açabilirsin.', { kind: 'proxy_off' });
  }
  const mode = apiModeOf(settings);
  const useDepth = depth ?? settings?.depth ?? 'deep';
  const body = mode === 'chat'
    ? buildChatBody({ model, text, context, history, images, depth: useDepth, systemOverride })
    : buildAskBody({ model, text, context, history, images, depth: useDepth, systemOverride });
  const ck = hash(`${mode}|${base}|${useDepth}|${hash(key)}|${JSON.stringify(body)}`); // yanlış anahtar/adres/derinlik önbellekten dönmesin
  const hit = cacheGet(ck);
  if (hit) return { ...hit, fromCache: true };

  const run = async (b) => {
    if (mode === 'chat') return (!fetchImpl && isApp) ? chatViaBridge(base, key, b) : chatViaFetch(base, key, b, { fetchImpl: fetchImpl ?? fetch, totalMs });
    if (!fetchImpl && isApp) return askViaBridge(base, key, b, { onWait });
    return askViaFetchStream(base, key, b, { fetchImpl: fetchImpl ?? fetch, onWait, silenceMs, totalMs });
  };
  const attempt = async (b) => {
    if (mode === 'ask') {
      const ok = await wakeIfNeeded(settings, { fetchImpl: fetchImpl ?? fetch, onWait, sleepImpl });
      if (!ok && isProxyKnownOff()) throw new AIProblem('Önizleme sunucusunda AI vekili kapalı. Kendi anahtarını Ayarlar bölümünden girebilirsin.', { kind: 'proxy_off' });
    }
    return withSlot(() => run(b));
  };
  let final;
  try {
    final = await attempt(body);
  } catch (e) {
    if (e instanceof AIProblem && e.kind === 'rate_limited' && e.retryAfterSec != null) {
      await (sleepImpl ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(Math.min(e.retryAfterSec, 120) * 1000);
      final = await attempt(body); // bir kez daha
    } else if (e instanceof AIProblem && e.kind === 'model_not_found' && model !== 'fleet') {
      final = await attempt({ ...body, model: 'fleet' });
    } else throw e;
  }
  const out = split(final.text);
  const result = { ...out, model: final.model, id: final.id, elapsed: final.elapsed, fromCache: false };
  if (final.text) cacheSet(ck, result);
  return result;
}

export const modelLabel = (id) => {
  const m = MODELS.find(([v]) => v === id);
  return m ? m[1].replace(/\s*\(.*\)/, '') : String(id || 'AI');
};

/** Bağlantı denemesi: /healthz (ASK anahtarı /v1/models'da 401 alır; o yüzden models koşulu değil). */
export async function testConnection(settings, { fetchImpl = fetch, probeMs = 20_000 } = {}) {
  const base = resolveBase(settings);
  if (!base) throw new AIProblem('Önce AI adresini gir.', { kind: 'config' });
  if (base === '/ai' && !(await probePreviewStatus({ fetchImpl }))) {
    throw new AIProblem('Önizleme sunucusunda AI vekili kapalı. Sunucuda AI_BASE_URL/AI_API_KEY tanımlı değil; doğrudan adres ve anahtar girebilirsin.', { kind: 'proxy_off' });
  }
  if (apiModeOf(settings) === 'chat') {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), probeMs) : null;
    try {
      const r = await fetchImpl(`${base}/v1/models`, { headers: settings.key ? { Authorization: `Bearer ${settings.key}` } : {}, signal: ctl?.signal });
      clearTimeout(timer);
      if (r.status === 200) return { ok: true, base };
      let t = ''; try { t = await r.text(); } catch { /* gövde yok */ }
      throw httpProblem(r.status, t, r.headers, 'chat');
    } catch (e) {
      clearTimeout(timer);
      if (e instanceof AIProblem) throw e;
      throw new AIProblem('Sunucuya ulaşılamadı. Adresi ve interneti kontrol et.', { kind: 'unreachable' });
    }
  }
  const ok = await wake(settings, { fetchImpl, maxMs: 120_000, probeMs });
  if (!ok) throw new AIProblem('Sunucu 120 saniyede uyanmadı. Adresi kontrol et; Render uykuda olabilir, bir dakika sonra tekrar dene.', { kind: 'unreachable' });
  return { ok: true, base };
}
export const test = testConnection;

// ---------- Eski /v1/chat/completions yanıt okuyucusu (geriye dönük uyum) ----------
const HOLD = /^(?::.*|(?:data:\s*)?["'{[]*\s*(?:wait(?:ing)?|please wait|processing|ping|keep-?alive|bekle(?:yin|niyor)?|\[DONE\])[\s."'\]}…]*|event:.*|id:.*|retry:.*|)$/i;
const flat = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p?.text ?? '').join('') : '');
const piece = (j) => flat(j?.choices?.[0]?.message?.content ?? j?.choices?.[0]?.delta?.content ?? j?.choices?.[0]?.text ?? '');
const problemOf = (j) => (j?.error ? String(j.error.message ?? j.error).slice(0, 200) : null);

export function readReply(body) {
  const clean = (t) => { const l = t.split('\n'); while (l.length && HOLD.test(l[0].trim())) l.shift(); return l.join('\n').replace(/^(?:\s*wait\b[\s.…]*){2,}/, '').trim(); };
  if (body && typeof body === 'object') return { text: clean(piece(body)), error: problemOf(body) };
  const raw = String(body ?? '');
  let out = '', error = null, found = false;
  if (/^\s*data:/m.test(raw)) for (const line of raw.split(/\r?\n/)) {
    const d = line.match(/^\s*data:\s?(.*)$/)?.[1];
    if (d == null || HOLD.test(d.trim())) continue;
    try {
      const j = JSON.parse(d), p = piece(j);
      found = true; error ??= problemOf(j);
      if (j?.choices?.[0]?.message) out = p; else if (out || !HOLD.test(p.trim())) out += p;
    } catch { /* yarım satır */ }
  }
  if (found) return { text: clean(out), error: out ? null : error };
  for (let i = raw.indexOf('{'), n = 0; i >= 0 && n < 20; i = raw.indexOf('{', i + 1), n++) {
    try { const j = JSON.parse(raw.slice(i, raw.lastIndexOf('}') + 1)); if (j.choices || j.error) return { text: clean(piece(j)), error: problemOf(j) }; } catch { /* sonraki */ }
  }
  if (/^\s*<(!doctype|html)/i.test(raw)) return { text: '', error: 'sunucu yanıt yerine bir web sayfası gönderdi' };
  return { text: clean(raw), error: null };
}

/** Yanıtı görünen metin, eylemler ve Pine koduna ayırır. */
export function split(raw) {
  let text = raw.replace(/<think>[\s\S]*?(<\/think>|$)/g, ''), actions = [], pine = null;
  text = text.replace(/```(\w*)[ \t]*\n([\s\S]*?)(?:```|$)/g, (all, lang, body) => {
    if (/^pine/i.test(lang) || /\/\/@version=\d/.test(body)) { pine ??= body.trim(); return ''; }
    const a = readActions(body);
    if (a) { actions = actions.concat(a); return ''; }
    return all;
  });
  if (!actions.length) {
    const m = text.match(/\{\s*"actions"\s*:\s*\[[\s\S]*\]\s*\}/), a = m && readActions(m[0]);
    if (a) { actions = a; text = text.replace(m[0], ''); }
  }
  return { text: text.trim(), actions, pine };
}

function readActions(s) {
  try {
    const j = JSON.parse(s), a = Array.isArray(j) ? j : j.actions;
    return Array.isArray(a) ? a.filter((x) => x && typeof x.type === 'string').slice(0, 12) : null;
  } catch { return null; }
}
