// Kullanıcıya gösterilen hata metinleri (02.01.2027 arayüz turu).
// Ham teknik metin (kod adları, HTTP gövdeleri, API adları) yerine kısa, Türkçe ve
// bir sonraki adımı söyleyen bir mesaj üretir. Bilinmeyen teknik metinler genel bir
// mesajla gizlenir; ayrıntı konsola yazılır.

const CODE_MESSAGES = Object.freeze({
  aborted: 'İşlem iptal edildi.',
  budget_exceeded: 'Çok sık istek gönderildi. Birkaç saniye sonra tekrar deneyin.',
  chart_not_ready: 'Grafik henüz hazır değil. Birkaç saniye sonra tekrar deneyin.',
  scope_mismatch: 'Grafik işlem sırasında değişti. Lütfen tekrar deneyin.',
  scope_unknown: 'Grafik bağlamı belirlenemedi. Varlığı yeniden seçip deneyin.',
  asset_not_found: 'Bu varlık bulunamadı. Arama ile tekrar deneyin.',
  drawing_not_found: 'Çizim bulunamadı; silinmiş olabilir.',
  proposal_not_found: 'Onay bekleyen işlem artık geçerli değil.',
  proposal_mismatch: 'Onay bekleyen işlem değiştiği için iptal edildi.',
  storage_write_failed: 'Kayıt yazılamadı. Depolama dolu olabilir; eski çizimleri silip tekrar deneyin.',
  pine_failed: 'Pine betiği çalıştırılamadı. Betiği kontrol edip tekrar deneyin.',
  unsupported_action: 'Bu işlem bu cihazda desteklenmiyor.',
  unsupported_method: 'Bu işlem bu cihazda desteklenmiyor.',
  forbidden_source: 'Bu kaynak bu işlem için kullanılamaz.',
  invalid_value: 'Girilen değer geçersiz. Kontrol edip tekrar deneyin.',
});

const PATTERNS = [
  [/failed to fetch|networkerror|load failed|network request failed|err_internet|err_network/i, 'Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.'],
  [/timeout|timed out|zaman aşımı|aborterror.*timeout/i, 'İstek zaman aşımına uğradı. Tekrar deneyin.'],
  [/\b401\b|\b403\b|unauthori[sz]ed|forbidden|yetki|token/i, 'Yetki reddedildi. Ayarlar → MCP Köprüsü bilgilerini kontrol edin.'],
  [/\b429\b|too many requests|rate limit|budget/i, 'Çok sık istek gönderildi. Birkaç saniye sonra tekrar deneyin.'],
  [/\b5\d\d\b|internal server|bad gateway|service unavailable|gateway timeout/i, 'Sunucuda geçici bir sorun var. Birazdan tekrar deneyin.'],
  [/quota|kotası|dolu/i, 'Depolama dolu. Eski çizimleri silip tekrar deneyin.'],
  [/grafik verisi henüz yüklenmedi|bar verisi yok|grafik hazır değil/i, 'Grafik verisi henüz yüklenmedi. Birkaç saniye sonra tekrar deneyin.'],
];

// Teknik görünen metinler (snake_case, API adı, HTTP, JSON, uzun gövde) kullanıcıya gösterilmez.
const looksTechnical = (text) => /[a-z]+_[a-z_]+|\bAPI\b|\bHTTP\b|[{}<>\[\]]|undefined|null|\bError\b|stack/i.test(text) || text.length > 140;

/**
 * Bir hatayı kullanıcıya gösterilecek kısa Türkçe metne çevirir.
 * @param {unknown} error Hata nesnesi veya metin.
 * @param {string} [fallback] Hiçbir kalıp eşleşmezse gösterilecek genel metin.
 */
export function humanizeError(error, fallback = 'İşlem tamamlanamadı. Tekrar deneyin.') {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (code && CODE_MESSAGES[code]) return CODE_MESSAGES[code];
  const raw = String(error?.message ?? error ?? '').trim();
  if (!raw) return fallback;
  for (const [pattern, message] of PATTERNS) if (pattern.test(raw)) return message;
  if (/^(Çizim|Onay|İşlem|Grafik|Bu|Yanıt|Bağlantı|Depolama|Kayıt|Varlık|Kaynak)/u.test(raw) && !looksTechnical(raw)) return raw;
  if (!looksTechnical(raw)) return raw;
  try { console.warn('[borsam] gizlenen teknik hata:', raw); } catch { /* konsol yoksa sessiz */ }
  return fallback;
}
