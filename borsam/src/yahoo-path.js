// Yahoo chart yolu için ortak, saf doğrulayıcı. Uygulama MCP handler'ı ve
// tarayıcı önizlemesinin /yahoo vekili aynı allowlist'i kullanır.
const PREFIX = '/v8/finance/chart/';
const YAHOO_PATH_RE = new RegExp(`^${PREFIX}[A-Za-z0-9._=%~-]+\\?interval=(1m|5m|15m|30m|60m|1d|1wk|1mo)&period1=\\d{1,12}&period2=\\d{1,12}&includePrePost=false$`);
const SYMBOL_RE = /^[A-Za-z0-9._~=-]+$/;

export function validateYahooPath(path) {
  if (typeof path !== 'string' || !YAHOO_PATH_RE.test(path)) return false;
  if (path.includes('..') || path.includes('//') || path.includes('\\') || path.includes('@')) return false;
  try {
    const symbol = path.slice(PREFIX.length).split('?', 1)[0];
    const decoded = decodeURIComponent(symbol);
    // Kodlanmış slash/traversal/query ayrıştırıcıları da engellenir.
    return SYMBOL_RE.test(decoded) && !decoded.includes('..');
  } catch {
    return false;
  }
}
