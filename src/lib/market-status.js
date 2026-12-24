// BIST seans durumu hesaplayıcısı (Europe/Istanbul: hafta içi 10:00 – 18:10).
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
    return { open: true, label: 'BIST Açık', detail: '10:00 – 18:10 · ~15 dk gecikmeli' };
  }
  if (!isWeekend && mins >= 580 && mins < 600) {
    return { open: false, label: 'Açılış öncesi', detail: 'Seans 10:00’da açılıyor' };
  }
  return { open: false, label: 'BIST Kapalı', detail: isWeekend ? 'Hafta sonu' : 'Seans 10:00 – 18:10' };
}
