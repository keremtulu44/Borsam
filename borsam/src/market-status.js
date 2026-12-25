// BIST seans durumu ve kare/bar tazelik (stale / ageMs) hesaplayıcısı (Europe/Istanbul: hafta içi 10:00 – 18:10).
export function bistStatus(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Istanbul',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value ?? '';
  const wd = get('weekday');
  const hh = Number(get('hour')) || 0;
  const mm = Number(get('minute')) || 0;
  const mins = hh * 60 + mm;
  const isWeekend = wd === 'Sat' || wd === 'Sun';

  if (!isWeekend && mins >= 600 && mins < 1090) {
    return { open: true, isWeekend: false, label: 'BIST Açık', detail: '10:00 – 18:10 · ~15 dk gecikmeli' };
  }
  if (!isWeekend && mins >= 580 && mins < 600) {
    return { open: false, isWeekend: false, label: 'Açılış öncesi', detail: 'Seans 10:00’da açılıyor' };
  }
  return { open: false, isWeekend, label: 'BIST Kapalı', detail: isWeekend ? 'Hafta sonu' : 'Seans 10:00 – 18:10' };
}

const parseMs = (v) => {
  if (v == null) return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v > 1e11 ? v : null;
  const p = Date.parse(String(v));
  return Number.isFinite(p) ? p : null;
};

/**
 * P1 stale / ageMs doğrulaması:
 * - Cihaz saati sapması > 5 sn ise stale.
 * - Piyasa kapalıyken (BIST akşam/hafta sonu) son kapanmış bar tazedir; stale=false döner!
 * - Piyasa açıkken gün içi zaman dilimlerinde Yahoo ~15 dk gecikme payı (en az 25 dk) tanınır;
 *   D/W/M barlarında önceki tamamlanmış seans (hafta sonu/tatil köprüsü) sahte stale üretmez.
 */
export function computeFreshness({
  now = Date.now(),
  deviceClock = null,
  chartClock = null,
  barSpanMs = 900_000,
  timeframe = 'D',
  isBist = true,
  marketStatus = null,
} = {}) {
  const nowMs = typeof now === 'number' ? now : Date.parse(String(now));
  const nowVal = Number.isFinite(nowMs) ? nowMs : Date.now();
  const deviceMs = parseMs(deviceClock);
  const chartMs = parseMs(chartClock);
  const spanMs = Number.isFinite(Number(barSpanMs)) && Number(barSpanMs) > 0 ? Number(barSpanMs) : 900_000;
  const tf = String(timeframe ?? 'D').toUpperCase().replace(/^1([DWM])$/, '$1');
  const mkt = marketStatus ?? bistStatus(new Date(nowVal));
  const marketOpen = isBist ? Boolean(mkt.open) : !mkt.isWeekend;

  const deviceSkewMs = deviceMs != null ? nowVal - deviceMs : null;
  const absDeviceSkewMs = deviceSkewMs != null ? Math.abs(deviceSkewMs) : null;
  const ageMs = chartMs != null ? Math.max(0, nowVal - chartMs) : null;
  const rawChartDeltaMs = chartMs != null ? nowVal - chartMs : null;

  const deviceStale = absDeviceSkewMs != null && absDeviceSkewMs > 5000;

  let maxExpectedAgeMs = null;
  let barStale = false;
  if (chartMs != null) {
    if (!marketOpen) {
      // Piyasa kapalı (BIST akşam / hafta sonu): son kapanmış seans barı tazedir, sahte stale üretmez!
      maxExpectedAgeMs = null;
      barStale = false;
    } else if (tf === 'D' || tf === 'W' || tf === 'M') {
      // Açık seansta D/W/M: oluşan günlük bar dünkü/önceki iş günü kapanışına dayanabilir (hafta sonu + bayram payı: 5 gün).
      maxExpectedAgeMs = tf === 'D' ? Math.max(5 * 86_400_000, 2 * spanMs) : tf === 'W' ? Math.max(16 * 86_400_000, 2 * spanMs) : Math.max(45 * 86_400_000, 2 * spanMs);
      barStale = ageMs > maxExpectedAgeMs;
    } else {
      // Açık seansta gün içi (1/5/15/30/60/120/240): Yahoo ~15 dk gecikmeli olduğundan en az 25 dk tolerans.
      maxExpectedAgeMs = Math.max(2 * spanMs, 25 * 60_000);
      barStale = ageMs > maxExpectedAgeMs;
    }
  }

  const stale = deviceStale || barStale;
  let staleReason = null;
  if (deviceStale) staleReason = 'device_clock_skew';
  else if (barStale) staleReason = 'chart_bar_too_old';

  return {
    ageMs,
    rawChartDeltaMs,
    deviceSkewMs,
    absDeviceSkewMs,
    barSpanMs: spanMs,
    marketOpen,
    bistOpen: Boolean(mkt.open),
    maxExpectedAgeMs,
    stale,
    staleReason,
  };
}
