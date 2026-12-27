// Saf alarm/historical-preview evaluator. Ağ, push veya arka plan servisi içermez.

export const ALERT_CONDITIONS = new Set(['above', 'below']);

export function normalizeAlertRule(rule = {}) {
  const condition = String(rule.condition ?? '').toLowerCase();
  const price = Number(rule.price);
  if (!ALERT_CONDITIONS.has(condition) || !Number.isFinite(price) || price <= 0) {
    throw Object.assign(new Error('Geçerli alarm koşulu ve pozitif fiyat gerekli.'), { code: 'invalid_alert_rule' });
  }
  const asOf = rule.asOf == null ? null : (typeof rule.asOf === 'number' ? rule.asOf : Date.parse(rule.asOf));
  if (rule.asOf != null && !Number.isFinite(asOf)) {
    throw Object.assign(new Error('asOf geçerli bir tarih olmalı.'), { code: 'invalid_as_of' });
  }
  return {
    ...rule,
    condition,
    price,
    assetId: String(rule.assetId ?? rule.symbol ?? '').trim(),
    timeframe: String(rule.timeframe ?? rule.tf ?? 'D'),
    closedBar: rule.closedBar !== false,
    asOf,
    source: String(rule.source ?? 'local').slice(0, 100),
  };
}

function barCloseTime(bar, timeframe) {
  const time = Number(bar?.time);
  if (!Number.isFinite(time)) return null;
  const tf = String(timeframe).toUpperCase();
  const minutes = tf === 'D' || tf === '1D' ? 1440 : tf === 'W' || tf === '1W' ? 10080 : tf === 'M' || tf === '1M' ? 43200
    : Number.parseFloat(tf) || 1;
  return time + minutes * 60_000;
}

/**
 * Geçmiş barlarda koşulu değerlendirir. Gelecek bar kullanmaz; closedBar kuralı
 * formasyon halindeki son mumu evaluation dışı bırakır.
 */
export function evaluateAlertHistorical(ruleInput, bars = [], { now = Date.now() } = {}) {
  const rule = normalizeAlertRule(ruleInput);
  const list = Array.isArray(bars) ? bars : [];
  const asOf = rule.asOf ?? now;
  const eligible = list.filter((bar) => {
    const time = Number(bar?.time);
    const close = Number(bar?.close);
    if (!Number.isFinite(time) || !Number.isFinite(close)) return false;
    if (time > asOf) return false;
    if (rule.closedBar) {
      const closeAt = barCloseTime(bar, rule.timeframe);
      return closeAt != null && closeAt <= asOf;
    }
    return true;
  }).sort((a, b) => Number(a.time) - Number(b.time));
  const evaluations = eligible.map((bar) => {
    const close = Number(bar.close);
    const triggered = rule.condition === 'above' ? close >= rule.price : close <= rule.price;
    return {
      time: Number(bar.time), close, triggered,
      condition: rule.condition === 'above' ? 'close >= threshold' : 'close <= threshold',
    };
  });
  const firstTrigger = evaluations.find((item) => item.triggered) ?? null;
  return {
    ok: true,
    historical: true,
    assetId: rule.assetId,
    timeframe: rule.timeframe,
    source: rule.source,
    asOf: new Date(asOf).toISOString(),
    closedBar: rule.closedBar,
    barsEvaluated: evaluations.length,
    evaluations: evaluations.slice(-100),
    firstTrigger,
    triggered: Boolean(firstTrigger),
    status: firstTrigger ? 'triggered_historically' : evaluations.length ? 'not_triggered' : 'no_closed_bars',
    warning: 'Yalnız geçmiş veri üzerinden simülasyondur; gelecekte tetiklenme veya push garantisi vermez.',
    backend: 'local_only',
  };
}

export function alertPreviewPayload(rule, bars, options = {}) {
  return evaluateAlertHistorical(rule, bars, options);
}

export function alertExecutionMode() {
  return {
    local: 'Uygulama açıkken yerel kontrol',
    cloud: 'Worker yedek/kaçırılmış olayları; push garantisi yok',
    background: false,
  };
}
