// Uygulamada istekler telefonun kendi HTTP katmanından gider (tarayıcı CORS engeli yoktur).
// Tarayıcı önizlemesinde Yahoo istekleri server.mjs üzerinden geçer.
//
// v7.5.2 temizliği: `@capacitor/core` artık modül yüklenirken STATİK import edilmiyor.
// Native köprü (window.Capacitor) yalnızca gerçek APK WebView'inde vardır; Node testleri
// bu dosyayı paket kurulu olmadan da import edebilmeli (test bağımsızlığı). CapacitorHttp
// ilk native istekte tembel (lazy) yüklenir; tarayıcı/Node yolunda hiç yüklenmez.

import { validateYahooPath } from './yahoo-path.js';

const capGlobal = globalThis.Capacitor ?? null;

export const isApp = (() => {
  try {
    if (capGlobal?.isNativePlatform) return !!capGlobal.isNativePlatform();
    if (capGlobal?.getPlatform) return capGlobal.getPlatform() !== 'web';
  } catch { /* köprü bozuksa tarayıcı gibi davran */ }
  return false;
})();

let capHttpPromise = null;
/** CapacitorHttp'i yalnız native platformda ve yalnız gerektiğinde yükler. */
async function capacitorHttp() {
  if (!isApp) return null;
  capHttpPromise ??= import('@capacitor/core')
    // CapacitorHttp de thenable plugin proxy'sidir; Promise assimilation'ından
    // koruyacak düz bir sarmalayıcı içinde iade edilir.
    .then((m) => ({ http: m.CapacitorHttp ?? null }))
    .catch(() => null);
  return capHttpPromise;
}

const YAHOO = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
// Yahoo, tarayıcı taklidi yapan kimlikleri 429 ile reddediyor; uygulama kendi adını söyler.
const UA = 'Borsam/1.0';

export async function request(url, { method = 'GET', headers = {}, data, timeout = 20_000 } = {}) {
  if (isApp) {
    const wrapped = await capacitorHttp();
    const http = wrapped?.http ?? null;
    if (http) {
      const r = await http.request({ url, method, headers, data, connectTimeout: 15_000, readTimeout: timeout });
      let body = r.data;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { /* düz metin */ } }
      return { status: r.status, body };
    }
    // Native HTTP yüklenemezse fetch'e düş (APK içinde de çalışmaya devam eder).
  }
  const r = await fetch(url, { method, headers, body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(timeout) });
  const text = await r.text();
  let body = text;
  try { body = JSON.parse(text); } catch { /* düz metin */ }
  return { status: r.status, body };
}

/** MCP üzerinden gelen Yahoo chart isteğini aynı allowlist'ten geçirir. */
export async function proxyYahoo(path) {
  if (!validateYahooPath(path)) throw new Error('Geçersiz Yahoo yolu.');
  return getJson(path);
}

/** Yahoo yolu; birinci sunucu yanıt vermezse ikincisi denenir. Tarayıcıda /yahoo vekili, Node'da (test) doğrudan. */
export async function getJson(path) {
  let err;
  const bases = isApp ? YAHOO : (typeof window !== 'undefined' ? ['/yahoo', '/yahoo'] : YAHOO);
  for (const base of bases) {
    try {
      const { status, body } = await request(base + path, base.startsWith('http') ? { headers: { 'User-Agent': UA } } : {});
      if (status === 200 && body?.chart?.result) return body;
      if (status === 404) return body;
      err = new Error(status === 429 ? 'Veri kaynağı geçici olarak sınır koydu.' : `Veri kaynağı yanıt vermedi (${status}).`);
    } catch (e) { err = e; }
  }
  throw err;
}
