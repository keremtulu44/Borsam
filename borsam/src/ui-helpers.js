// Saf UI yardımcıları (v7.5.2 main.js bölme, 1. dilim):
// DOM kurma, yerel depolama, sayı/biçimlendirme, zaman dilimi etiketleri ve SVG ikonlar.
// Bu modül durum (state) tutmaz; main.js görünüm mantığı buradan beslenir.
import { fmtPrice } from './assets.js';

export const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  // dataset yalnız okunabilir bir erişimcidir; Object.assign ile doğrudan
  // atanamaz. Veri niteliklerini ayrıca işleyip DOM'a güvenle yazarız.
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key === 'dataset' && value && typeof value === 'object') {
      for (const [dk, dv] of Object.entries(value)) {
        if (dv != null) e.dataset[dk] = String(dv);
      }
    } else e[key] = value;
  }
  e.append(...kids);
  return e;
};
// DENETİM 2027-01-01 (A1): depolama hataları sessizce yutuluyordu.
// Capacitor WebView kotası (~10 MB) dolduğunda setItem QuotaExceededError atar ve
// eski `catch {}` bunu yutuyordu: kullanıcı saatlerce çizim yapar, uygulama "kaydettim"
// sanır, kapatınca her şey gider — hiçbir uyarı olmadan. JSON.stringify'ın dairesel
// references hatası da aynı şekilde kayboluyordu. Artık hata sınıflandırılır,
// tek seferlik bir dinleyiciye bildirilir ve save() sonucu geri döner.
export const STORAGE_REASONS = Object.freeze({ quota: 'quota', serialize: 'serialize', unavailable: 'unavailable' });

let storageFailureListener = null;
/** main.js (veya test) tek bir dinleyici kaydeder; dinleyici hata fırlatırsa yutulur. */
export const setStorageFailureListener = (fn) => { storageFailureListener = typeof fn === 'function' ? fn : null; };
export const reportStorageFailure = (reason, detail = null) => {
  try { storageFailureListener?.({ reason, detail }); } catch (error) { console.warn('storage listener', error); }
};

export const classifyStorageError = (error) => {
  const name = String(error?.name ?? '');
  const code = error?.code ?? error?.number;
  if (/QuotaExceeded|NS_ERROR_DOM_QUOTA/i.test(name) || code === 22 || code === 1014) return STORAGE_REASONS.quota;
  if (/circular|Converting structure|JSON/i.test(`${name} ${error?.message ?? ''}`)) return STORAGE_REASONS.serialize;
  return STORAGE_REASONS.unavailable;
};

/** Depolama erişilebilir mi (test/Node tarafında localStorage hiç olmayabilir). */
const storageBox = () => (typeof localStorage !== 'undefined' && localStorage ? localStorage : null);

export const load = (k, d) => {
  const box = storageBox();
  if (!box) return d;
  try { return JSON.parse(box.getItem(`borsam.${k}`)) ?? d; } catch { return d; }
};
/**
 * Dizi beklenen anahtarlar için biçim doğrulamalı okuma: bozuk/eksik/sürüm
 * uyumsuz kayıtlar (nesne, sayı, string) TypeError üretmeden boş diziye düşer.
 * DENETİM 2027-01-01 (A2).
 */
export const loadList = (k) => {
  const value = load(k, []);
  return Array.isArray(value) ? value : [];
};

export const save = (k, v) => {
  const box = storageBox();
  if (!box) return { ok: false, reason: STORAGE_REASONS.unavailable };
  let payload;
  try { payload = JSON.stringify(v); } catch (error) {
    reportStorageFailure(STORAGE_REASONS.serialize, { key: k, error });
    return { ok: false, reason: STORAGE_REASONS.serialize };
  }
  try {
    box.setItem(`borsam.${k}`, payload);
    return { ok: true };
  } catch (error) {
    const reason = classifyStorageError(error);
    reportStorageFailure(reason, { key: k, error });
    return { ok: false, reason };
  }
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const num = (v, d = 2) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const pct = (v) => `${v <= -0.005 ? '−' : v >= 0.005 ? '+' : ''}%${num(Math.abs(v))}`;
export const spanPrice = (a, b, assetObj) => {
  const fa = assetObj ? fmtPrice(a, assetObj) : num(a);
  const fb = assetObj ? fmtPrice(b, assetObj) : num(b);
  return fa === fb ? fa : `${fa} – ${fb}`;
};
export const TF = { 1: '1 dk', 5: '5 dk', 15: '15 dk', 30: '30 dk', 60: '1 saat', 120: '2 saat', 240: '4 saat', D: 'Günlük', W: 'Haftalık', M: 'Aylık' };
export const TAPE = ['BIST:XU100', 'FX:USDTRY', 'EMTIA:GRAMALTIN', 'EMTIA:ONSALTIN', 'EMTIA:GUMUS', 'FX:EURTRY'];
export const TAPE_SHORT = { XU100: 'BIST 100', USDTRY: 'USD/TRY', GRAMALTIN: 'GRAM', ONSALTIN: 'ONS', GUMUS: 'GÜMÜŞ', EURTRY: 'EUR/TRY' };
export const shortCode = (a) => (a ? ({ GRAMALTIN: 'GRAM ALTIN', ONSALTIN: 'ONS ALTIN' }[a.code] ?? a.code) : '');

// ---------- SVG ikon yardımcıları ----------
export const svg = (d, cls = '') => {
  const s = el('span');
  s.innerHTML = `<svg viewBox="0 0 24 24"${cls ? ` class="${cls}"` : ''}><path d="${d}"/></svg>`;
  return s.firstChild;
};
export const ICONS = {
  altin: 'M12 3l2.5 5.5L20 9l-4 4 1 6-5-2.8L7 19l1-6L4 9l5.5-.5z',
  gumus: 'M6 6h12l-1.5 12h-9zM6 6l3 12M18 6l-3 12M8.5 10h7M8 14h8',
  dolar: 'M12 3v18M16.5 6.5c-.8-1.2-2.4-1.8-4.5-1.8-2.8 0-4.5 1.4-4.5 3.3 0 4.4 9.3 2.4 9.3 6.6 0 2-1.9 3.4-4.8 3.4-2.2 0-4-.9-4.9-2.2',
  euro: 'M15.5 4.5c-.8-.9-2-1.3-3.4-1.3C8.2 3.2 5 6.7 5 12s3.2 8.8 7.1 8.8c1.4 0 2.6-.4 3.4-1.3M3.5 10h8M4 14h7',
  hisse: 'M4 17 9 10l3.5 3L17 6M14 6h3v3',
  star: 'm12 4.2 2.3 4.8 5.3.7-3.9 3.6 1 5.2-4.7-2.6-4.7 2.6 1-5.2-3.9-3.6 5.3-.7z',
  bell: 'M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9',
  spark: 'm12 3 1.9 5.3L19 10l-5.1 1.7L12 17l-1.9-5.3L5 10l5.1-1.7z',
  line: 'M4 18 20 6M4 12h16M4 6h8',
  layers: 'm12 3 9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5l9 4.5 9-4.5',
  shield: 'M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z',
  check: 'm5 12 5 5 9-10',
  chevron: 'm9 6 6 6-6 6',
  trash: 'M3 6h18M9 6V4h6v2M7 6l1 14h8l1-14',
  minus: 'M6 12h12',
};
export const avIcon = (a, cls = '') => { const s = el('span', { className: `av ${cls}`.trim() }); s.append(svg(ICONS[a?.icon] ?? a ?? ICONS.hisse)); return s; };
