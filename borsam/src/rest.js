// Worker REST istemci katmanı (v7.7, P0/P1): uygulama-içi bulut çağrıları.
// Yapılandırma Ayarlar'daki MCP adresi + token'dan gelir (settings.mcp). APK'ya
// hiçbir token gömülmez; kullanıcı kendi token'ını girer. Okuma uçları readonly
// token ile de çalışır; yazma uçları (kullanıcı durumu/alarm onayı) tam token ister.
//
// Zarf: worker yanıtları MCP zarfıdır — { ok, data, meta, warnings, error }.
// Bütçe takibi: her yanıttaki meta.budget son değer olarak saklanır (P0-3).

const TIMEOUT_MS = 20_000;

/** MCP temel adresini temizler (sondaki / gider). mcp-bridge ile aynı kural. */
export const cleanRestBase = (u = '') => String(u ?? '').trim().replace(/\/+$/, '');

/** settings'ten REST yapılandırması: { base, token } ya da null. */
export function cfgFrom(settings) {
  const base = cleanRestBase(settings?.mcp?.url ?? '');
  const token = String(settings?.mcp?.token ?? '').trim();
  return base && token ? { base, token } : null;
}

/** Son alınan bütçe anlık görüntüsü (meta.budget) — poll disiplini bunu izler. */
let budgetSnap = null;
export const lastBudget = () => budgetSnap;
const noteBudget = (env) => {
  const b = env?.meta?.budget;
  if (b && typeof b === 'object') budgetSnap = b;
};

/** Worker'a tek istek. { status, body, etag } döner; ağ hatası fırlatılır. */
async function call(cfg, path, { method = 'GET', body, etag, headers = {}, timeoutMs = TIMEOUT_MS, auth = true } = {}) {
  const h = { Accept: 'application/json', ...headers };
  if (auth && cfg?.token) h.Authorization = `Bearer ${cfg.token}`;
  if (etag) h['If-None-Match'] = etag;
  const init = { method, headers: h };
  if (body !== undefined) { h['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) init.signal = AbortSignal.timeout(timeoutMs);
  const r = await fetch(`${cfg.base}${path}`, init);
  const respEtag = r.headers?.get?.('etag') ?? null;
  if (r.status === 304) return { status: 304, body: null, etag: respEtag };
  const text = await r.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
  if (parsed && typeof parsed === 'object') noteBudget(parsed);
  return { status: r.status, body: parsed, etag: respEtag };
}

/** Zarf içinden veri yükünü çıkarır (data yoksa üst düzey alanlara düşer). */
const dataOf = (body) => (body?.data && typeof body.data === 'object' ? body.data : body);

export function restError(message, body) {
  const e = new Error(message);
  e.code = body?.error?.code ?? body?.code ?? null;
  e.errorInfo = body?.error?.errorInfo ?? body?.errorInfo ?? null;
  e.body = body ?? null;
  return e;
}

/** Açılış sağlık kontrolü (P0-2): /health kimliksiz de çalışır. */
export async function restHealth(cfg) {
  if (!cfg) return null;
  const { status, body } = await call(cfg, '/health', { auth: Boolean(cfg.token) });
  if (status >= 400 || !body) throw restError(`Worker sağlık denetimi başarısız (${status})`, body);
  return body;
}

/** Sürüm uyumu + seans durumu (P0-2): get_market_status zarfı. */
export async function restStatus(cfg) {
  if (!cfg) return null;
  const { status, body } = await call(cfg, '/api/status');
  if (status >= 400 || body?.ok === false) throw restError(body?.error?.message ?? `Durum alınamadı (${status})`, body);
  return dataOf(body);
}

/** Canlı arama (P0-4): /api/search. Sonuçlar { id, code, name, market, type, ... }. */
export async function restSearch(cfg, q, limit = 20) {
  if (!cfg) return [];
  const { status, body } = await call(cfg, `/api/search?q=${encodeURIComponent(q ?? '')}&limit=${encodeURIComponent(limit)}`);
  if (status >= 400 || body?.ok === false) throw restError(body?.error?.message ?? `Arama başarısız (${status})`, body);
  const rows = dataOf(body)?.results ?? body?.results ?? [];
  return Array.isArray(rows) ? rows : [];
}

/** Worker kotası (P0-1): /api/quote/{id} → { price, change } ya da null. */
export async function restQuote(cfg, assetId) {
  if (!cfg) return null;
  const { body } = await call(cfg, `/api/quote/${encodeURIComponent(assetId)}`);
  const d = dataOf(body);
  if (!d || body?.ok === false || d.price == null) return null;
  return {
    price: d.price,
    change: d.changePct ?? d.change ?? null,
    time: d.asOf ? Date.parse(d.asOf) || Date.now() : Date.now(),
  };
}

const etagCache = new Map(); // "assetId|tf|limit" -> etag

/** Worker kotası (P0-1): /api/candles/{id}?tf=&limit= — ETag destekli (P2-13).
 *  { bars, etag, notModified } döner; 304'te bars null olur (çağıran önbelleğe düşer). */
export async function restCandles(cfg, assetId, tf = 'D', limit = 500) {
  if (!cfg) return { bars: null, etag: null, notModified: false };
  const key = `${assetId}|${tf}|${limit}`;
  const etag = etagCache.get(key) ?? null;
  const { status, body, etag: respEtag } = await call(cfg, `/api/candles/${encodeURIComponent(assetId)}?tf=${encodeURIComponent(tf)}&limit=${encodeURIComponent(limit)}`, { etag });
  if (status === 304) return { bars: null, etag: respEtag ?? etag, notModified: true };
  const d = dataOf(body);
  const bars = Array.isArray(d?.candles) ? d.candles : null;
  if (!bars?.length) throw restError(body?.error?.message ?? `Worker mumları boş döndü (${status})`, body);
  if (respEtag) {
    etagCache.set(key, respEtag);
    while (etagCache.size > 512) etagCache.delete(etagCache.keys().next().value);
  }
  return { bars, etag: respEtag, notModified: false };
}

/** TV beslemesi (worker üzerinden): /api/tv/candles/{id}. Ulaşılamazsa null. */
export async function restTvCandles(cfg, assetId, tf = 'D', limit = 500) {
  if (!cfg) return null;
  try {
    const { status, body } = await call(cfg, `/api/tv/candles/${encodeURIComponent(assetId)}?tf=${encodeURIComponent(tf)}&limit=${encodeURIComponent(limit)}`);
    if (status >= 400) return null;
    const d = dataOf(body);
    return Array.isArray(d?.candles) && d.candles.length ? d.candles : null;
  } catch { return null; }
}

/** TV beslemesi (worker üzerinden): /api/tv/quote/{id} → { price, change } ya da null. */
export async function restTvQuote(cfg, assetId) {
  if (!cfg) return null;
  try {
    const { status, body } = await call(cfg, `/api/tv/quote/${encodeURIComponent(assetId)}`);
    if (status >= 400) return null;
    const d = dataOf(body);
    if (!d || d.price == null) return null;
    return { price: d.price, change: d.changePct ?? d.change ?? null, time: Date.now() };
  } catch { return null; }
}

/** Genel araç çağrısı (P1): POST /mcp tools/call. Başarıda zarfın `data` yükünü,
 *  hata/hata-zarfında Error (code + errorInfo taşır) fırlatır. */
export async function restTool(cfg, name, args = {}) {
  if (!cfg) throw restError('Worker yapılandırması yok (Ayarlar → MCP adresi ve token gerekir).', null);
  const { status, body } = await call(cfg, '/mcp', {
    method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });
  const text = body?.result?.content?.[0]?.text;
  let env = null;
  if (typeof text === 'string') { try { env = JSON.parse(text); } catch { /* düz metin */ } }
  if (!env || body?.error) {
    throw restError(body?.error?.message ?? `Araç çağrısı başarısız (${status})`, body);
  }
  if (env.ok === false || body.result?.isError) {
    const msg = env.error?.message ?? env.data?.error ?? `${name} hata verdi.`;
    throw restError(String(msg), env);
  }
  noteBudget(env);
  return dataOf(env);
}

/** Kullanıcı durumu yedeği (P2-11): GET /api/user-state (her rol). */
export async function restUserStateGet(cfg) {
  if (!cfg) return null;
  const { status, body } = await call(cfg, '/api/user-state');
  if (status >= 400) throw restError(body?.error ?? `Kullanıcı durumu alınamadı (${status})`, body);
  return body?.state ?? null;
}

/** Kullanıcı durumu yedeği (P2-11): PUT /api/user-state (yalnız tam token). */
export async function restUserStatePut(cfg, blob) {
  if (!cfg) throw restError('Worker yapılandırması yok.', null);
  const { status, body } = await call(cfg, '/api/user-state', { method: 'PUT', body: { blob } });
  if (status >= 400) throw restError(body?.error ?? `Kullanıcı durumu kaydedilemedi (${status})`, body);
  return body;
}

/** Kaçırılmış alarmlar (P2-12): GET /api/alarms/events. */
export async function restAlarmEvents(cfg) {
  if (!cfg) return [];
  const { status, body } = await call(cfg, '/api/alarms/events');
  if (status >= 400) throw restError(body?.error ?? `Alarm olayları alınamadı (${status})`, body);
  return Array.isArray(body?.events) ? body.events : [];
}

/** Kaçırılmış alarmlar (P2-12): POST /api/alarms/ack (yalnız tam token). */
export async function restAlarmAck(cfg) {
  if (!cfg) return false;
  const { status } = await call(cfg, '/api/alarms/ack', { method: 'POST', body: {} });
  return status < 400;
}
