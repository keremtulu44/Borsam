// Uygulama yedek doğrulaması. Worker'daki src/lib/user-state.js ile aynı kural.
// Yedek yalnızca veri taşır; bağlantı/token/anahtar alanları kabul edilmez.
const SENSITIVE_KEY_RE = /(?:token|password|passwd|secret|parola|api[_-]?key|authorization|cookie|credential|^key$)/i;

export function userBlobError(blob) {
  if (!blob || typeof blob !== 'object' || Array.isArray(blob)) {
    return 'Geçersiz yedek verisi: nesne gerekli.';
  }
  const seen = new WeakSet();
  const findSensitive = (value, path) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return null;
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(key)) return `${path}.${key}`;
      const nested = findSensitive(child, `${path}.${key}`);
      if (nested) return nested;
    }
    return null;
  };
  const sensitive = findSensitive(blob, 'blob');
  return sensitive ? 'Yedekte token, anahtar veya bağlantı kimlik bilgisi bulunamaz.' : null;
}
