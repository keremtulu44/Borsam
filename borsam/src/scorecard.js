// Teknik skor kartı: saf fonksiyon. Fiyatın tek başına değil; trend, momentum,
// konum ve hacmin birlikte verdiği 0-100 görünümdür. Yatırım tavsiyesi DEĞİLDİR.
// TEK MOTOR (v7.5.2): Worker'daki `src/lib/scorecard.js` ile aynı çıktıyı üretmek zorundadır;
// eşitlik `borsam/test/engine-parity.test.mjs` ile kilitlidir.
import { facts, round } from './analysis.js';

const fmtTr = (v, d = 2) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const clamp = (v, max) => Math.max(0, Math.min(max, Math.round(v)));

export function scorecard(bars) {
  const f = facts(bars);
  if (!f) return null;
  const parts = [];
  // B3: her bileşen [0, max] aralığında pozitif katkıdır; olumsuz trend ayrı `penalty` olarak raporlanır.
  const add = (label, pts, note, max = 25) => parts.push({ label, pts: clamp(pts, max), max, note });

  // Trend (25 puan): ortalamalar + yapı (negatifse penalty'ye aktarılır)
  let trend = 0;
  const o = f.ortalama;
  const above = [], below = [];
  if (o.mum20 != null) { if (f.fiyat >= o.mum20) { trend += 5; above.push('20'); } else { trend -= 5; below.push('20'); } }
  if (o.mum50 != null) { if (f.fiyat >= o.mum50) { trend += 8; above.push('50'); } else { trend -= 8; below.push('50'); } }
  if (o.mum200 != null) { if (f.fiyat >= o.mum200) { trend += 12; above.push('200'); } else { trend -= 12; below.push('200'); } }
  if (f.yapi.yon === 'yukarı') trend += 5; else if (f.yapi.yon === 'aşağı') trend -= 5;
  const maNote = [above.length ? `${above.join('/')} ort. üstünde` : '', below.length ? `${below.join('/')} ort. altında` : ''].filter(Boolean).join(', ') || 'ort. yok';
  const trendPart = clamp(trend, 25);
  const trendPenalty = Math.max(0, Math.min(25, -trend));
  add('Trend', trendPart, `${maNote} · yapı ${f.yapi.yon}${trendPenalty ? ` · negatif eğilim cezası −${trendPenalty}` : ''}`, 25);

  // Momentum (15 puan): RSI + MACD + aşırı uç uyarısı
  let mom = 0;
  let momExtra = '';
  if (f.rsi14 != null) mom += f.rsi14 >= 55 ? 8 : f.rsi14 <= 45 ? -8 : 0;
  if (f.rsi14 != null && f.rsi14 > 75) { mom -= 4; momExtra = ' · aşırı alım yorgunluğu'; }
  else if (f.rsi14 != null && f.rsi14 < 25) { mom += 4; momExtra = ' · aşırı satım tepkisi'; }
  if (f.macd?.hist != null) mom += f.macd.hist > 0 ? 7 : -7;
  add('Momentum', mom, `RSI ${f.rsi14 ?? '–'}${f.macd?.hist != null ? `, MACD ${f.macd.hist > 0 ? '+' : '−'}${fmtTr(Math.abs(f.macd.hist))}` : ''}${momExtra}`, 15);

  // Konum (10 puan): Bollinger + destek/dirençe uzaklık
  let pos = 0;
  if (f.bollinger) pos += f.bollinger.konum >= 0.5 && f.bollinger.konum <= 0.85 ? 6 : f.bollinger.konum < 0.2 ? -4 : f.bollinger.konum > 0.95 ? -6 : 0;
  const sup = f.bolgeler.find((z) => z.tur === 'destek'), res = f.bolgeler.find((z) => z.tur === 'direnç');
  if (sup) pos += 4;
  if (res && f.fiyat > res.alt * 0.98 && f.fiyat < res.ust * 1.05) pos -= 4;
  add('Konum', pos, f.bollinger ? `Bollinger %${Math.round(f.bollinger.konum * 100)} (${f.bollinger.durum}, ${f.bollinger.rejim})` : 'Bant verisi yok', 10);

  // Hacim + volatilite (7 puan); endeks / hacimsiz seride bileşen null, skor yeniden normalize edilir (C3).
  const volumeMissing = Boolean(f.volumeMissing);
  let vol = 0;
  if (f.sonMumHacimKati != null && f.sonMumHacimKati >= 1.5) vol += 5;
  if (f.atrYuzde > 4) vol -= 3; else if (f.atrYuzde > 0 && f.atrYuzde <= 2.5) vol += 2;
  parts.push({
    label: 'Hacim / Oynaklık',
    pts: volumeMissing ? null : clamp(vol, 7),
    max: 7,
    note: volumeMissing ? '(hacim verisi yok)' : `Hacim ${f.sonMumHacimKati != null ? fmtTr(f.sonMumHacimKati, 1) + '×' : '–'}, ATR %${fmtTr(f.atrYuzde, 1)}`,
    excluded: volumeMissing,
  });

  const partsSum = parts.reduce((s, p) => s + (p.pts ?? 0), 0);
  const baseline = 50;
  const penalty = trendPenalty; // negatif trend ayrı ceza olarak düşülür, bileşenler asla negatif görünmez
  const availableMax = parts.reduce((s, p) => s + (p.excluded ? 0 : p.max), 0);
  const scale = volumeMissing && availableMax > 0 ? 57 / availableMax : 1; // 25+15+10+7 = 57
  const scaledParts = Math.round((partsSum - penalty) * scale);
  const raw = clamp(baseline + scaledParts, 100);
  // Hacim teyidi olmadan tavan skor yanıltıcıdır: pozitif bileşenlerle 100/100'a ulaşmayı 85'te sınırla.
  const volumeConfirmed = !volumeMissing && f.sonMumHacimKati != null && f.sonMumHacimKati >= 1.5;
  // BOR-29: tavan 85 (hacim teyidi yoksa) — model artık skor kartında şeffaf raporlanır.
  const cap = volumeConfirmed ? 100 : 85;
  const capped = raw > cap;
  const score = capped ? cap : raw;
  const capReason = capped ? 'volume_unconfirmed' : null;
  const label = score >= 65
    ? (capped ? 'Güçlü görünüm (hacim teyidi yok)' : 'Güçlü görünüm')
    : score >= 45 ? 'Nötr görünüm' : score >= 30 ? 'Zayıf görünüm' : 'Çok zayıf görünüm';
  const tone = score >= 65 ? 'up' : score >= 45 ? 'mid' : 'down';
  const dataQuality = volumeMissing ? 'volume_missing' : 'ok';
  // Güven: veri doluluğu + hacim teyidi + çok temaslı bölge + gösterge/konum kapsamı.
  const confidence = clamp(
    40
    + (volumeConfirmed ? 25 : 0)
    + (f.bolgeler.some((z) => z.temas >= 3) ? 15 : 0)
    + (f.rsi14 != null && f.macd?.hist != null ? 10 : 0)
    + (f.atrYuzde > 0 && f.atrYuzde <= 4 ? 10 : 0), 100,
  );
  // v7.3.0 (P2): geriye dönük uyumlu şema — `total` ve `components` artık ASLA null değil.
  // Eski istemler `scorecard.total` / `scorecard.components` bekliyordu; ikisi de dolu döner.
  const comp = (p) => (p ? { label: p.label, pts: p.pts, max: p.max, note: p.note, ...(p.excluded ? { excluded: true } : {}) } : null);
  const components = {
    trend: comp(parts[0]),
    momentum: comp(parts[1]),
    position: comp(parts[2]),
    volume: comp(parts[3]),
  };
  return {
    score,
    total: score,
    max: 100,
    label: volumeMissing ? `${label} (hacim verisi yok)` : label,
    tone, parts, components, penalty, trendPenalty,
    dataQuality, factsFiyat: f.fiyat, confidence, volumeConfirmed, capped, cap, capReason,
    atrPct: f.atrYuzde ?? null,
    // BOR-29: skor modeli tersine mühendislik gerektirmesin: taban + parçalar − ceza, tavan ve ham değer.
    scoreBreakdown: {
      baseline, parts: partsSum, penalty, scaledParts, raw, cap, capped,
      capReason, formula: 'min(cap, 50 + Σparça − ceza)',
      maxParts: 57, volumeConfirmed,
    },
    scoringProfile: 'full-v2',
    legacyProfile: 'full-v1',
  };
}

export function scorecardText(bars, name) {
  const s = scorecard(bars);
  if (!s) return 'Skor için yeterli veri yok.';
  return `**Teknik skor: ${s.score}/100 — ${s.label}** (${name})\n${s.parts.map((p) => `- ${p.label}: ${p.pts > 0 ? '+' : ''}${p.pts} — ${p.note}`).join('\n')}${s.penalty ? `\n- Toplam ceza: −${s.penalty}` : ''}\nBu kart geçmiş mumların özetidir; yarınki yönü söylemez, yatırım tavsiyesi değildir.`;
}
