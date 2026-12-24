// Uygulamada istekler telefonun kendi HTTP katmanından gider (tarayıcı CORS engeli yoktur).
// Tarayıcı önizlemesinde Yahoo istekleri server.mjs üzerinden geçer.
import { Capacitor, CapacitorHttp } from '@capacitor/core';

export const isApp = Capacitor.isNativePlatform();
const YAHOO = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
// Yahoo, tarayıcı taklidi yapan kimlikleri 429 ile reddediyor; uygulama kendi adını söyler.
const UA = 'Borsam/1.0';

export async function request(url, { method = 'GET', headers = {}, data, timeout = 20_000 } = {}) {
  if (isApp) {
    const r = await CapacitorHttp.request({ url, method, headers, data, connectTimeout: 15_000, readTimeout: timeout });
    let body = r.data;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { /* düz metin */ } }
    return { status: r.status, body };
  }
  const r = await fetch(url, { method, headers, body: data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(timeout) });
  const text = await r.text();
  let body = text;
  try { body = JSON.parse(text); } catch { /* düz metin */ }
  return { status: r.status, body };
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
