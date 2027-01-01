// Teknik skor kartı: saf fonksiyon. Fiyatın tek başına değil; trend, momentum,
// konum ve hacmin birlikte verdiği 0-100 görünümdür. Yatırım tavsiyesi DEĞİLDİR.
// TEK MOTOR: Worker'daki `src/lib/scorecard.js` ile aynı çıktıyı üretmek zorundadır;
// eşitlik `borsam/test/engine-parity.test.mjs` ile kilitlidir.
import { facts } from './analysis.js';

const fmtTr = (v, d = 2) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const clamp = (v, max) => Math.max(0, Math.min(max, Math.round(v)));
const signedClamp = (v, max) => Math.max(-max, Math.min(max, Math.round(Number.isFinite(Number(v)) ? Number(v) : 0)));

export function scorecard(bars) {
  const f = facts(bars);
  if (!f) return null;
  const parts = [];

  // Geriye dönük uyumluluk: `pts` yalnız pozitif katkıyı, `rawPts` ise imzalı
  // katkıyı taşır. Negatif değerler sıfıra yuvarlanmaz; `penalty` alanına geçer.
  const addSigned = (label, raw, max, note, { excluded = false } = {}) => {
    const value = excluded ? null : signedClamp(raw, max);
    const part = {
      label,
      pts: value == null ? null : Math.max(0, value),
      rawPts: value,
      penalty: value == null ? 0 : Math.max(0, -value),
      max,
      note,
      ...(excluded ? { excluded: true } : {}),
    };
    parts.push(part);
    return part;
  };

  // Trend (25 puan): SMA20/50/200 + piyasa yapısı. Ağırlıklar toplam 25'tir;
  // fiyat ortalamaya eşitse nötrdür, hem artı hem eksi puan vermez.
  let trend = 0;
  let trendAvailable = 0;
  const o = f.ortalama ?? {};
  const above = [], below = [], equal = [];
  for (const [name, value, pts] of [['20', o.mum20, 4], ['50', o.mum50, 6], ['200', o.mum200, 10]]) {
    if (value == null || !Number.isFinite(Number(value))) continue;
    trendAvailable += pts;
    if (f.fiyat > value) { trend += pts; above.push(name); }
    else if (f.fiyat < value) { trend -= pts; below.push(name); }
    else equal.push(name);
  }
  const structureDirection = f.yapi?.yon;
  const structureUsable = ['yukarı', 'aşağı', 'yatay'].includes(structureDirection)
    && f.yapi?.status !== 'insufficient_pivots';
  if (structureUsable) {
    trendAvailable += 5;
    if (structureDirection === 'yukarı') trend += 5;
    else if (structureDirection === 'aşağı') trend -= 5;
  }
  const maNote = [
    above.length ? `${above.join('/')} ort. üstünde` : '',
    below.length ? `${below.join('/')} ort. altında` : '',
    equal.length ? `${equal.join('/')} ort. eşit` : '',
  ].filter(Boolean).join(', ') || 'ort. yok';
  const trendNote = `${maNote} · yapı ${structureDirection ?? '–'}${f.yapi?.status === 'insufficient_pivots' ? ' (pivot kanıtı eksik)' : ''}${trendAvailable < 25 ? ' · eksik gösterge' : ''}`;
  const trendPart = addSigned('Trend', trend, 25, trendNote);
  const trendPenalty = trendPart.penalty;
  if (trendPenalty) trendPart.note += ` · negatif eğilim cezası −${trendPenalty}`;

  // Momentum (15 puan): RSI + MACD histogramı + aşırı uç uyarısı. Sıfır MACD
  // histogramı negatif değil nötrdür; aşırı satım da otomatik olarak "güç" sayılmaz.
  let mom = 0;
  let momExtra = '';
  if (f.rsi14 != null) {
    if (f.rsi14 >= 55) mom += 8;
    else if (f.rsi14 <= 45) mom -= 8;
    if (f.rsi14 > 75) { mom -= 4; momExtra = ' · aşırı alım yorgunluğu'; }
    else if (f.rsi14 < 25) { mom += 4; momExtra = ' · aşırı satım tepkisi'; }
  }
  if (f.macd?.hist != null) {
    if (f.macd.hist > 0) mom += 7;
    else if (f.macd.hist < 0) mom -= 7;
  }
  const macdNote = f.macd?.hist != null
    ? `, MACD ${f.macd.hist > 0 ? '+' : f.macd.hist < 0 ? '−' : ''}${fmtTr(Math.abs(f.macd.hist))}`
    : '';
  const momentumPart = addSigned('Momentum', mom, 15, `RSI ${f.rsi14 ?? '–'}${macdNote}${momExtra}`);
  if (momentumPart.penalty) momentumPart.note += ` · negatif momentum cezası −${momentumPart.penalty}`;

  // Konum (10 puan): Bollinger konumu + yalnız fiyata yakın destek/direnç.
  // Eski kod her destek varlığında +4 veriyordu; uzak bir destek de skoru şişiriyordu.
  let pos = 0;
  if (f.bollinger && Number.isFinite(Number(f.bollinger.konum))) {
    const k = f.bollinger.konum;
    if (k > 0.5 && k <= 0.85) pos += 6;
    else if (k < 0.2) pos -= 4;
    else if (k > 0.95) pos -= 6;
  }
  const zoneDistance = (z) => {
    const alt = Number(z?.alt), ust = Number(z?.ust), price = Number(f.fiyat);
    if (!Number.isFinite(alt) || !Number.isFinite(ust) || !Number.isFinite(price) || price <= 0) return Infinity;
    return Math.abs(price - (alt + ust) / 2) / price * 100;
  };
  const nearestZone = (type) => (f.bolgeler ?? [])
    .filter((z) => z.tur === type && zoneDistance(z) <= 5)
    .sort((a, b) => zoneDistance(a) - zoneDistance(b))[0] ?? null;
  const sup = nearestZone('destek'), res = nearestZone('direnç');
  if (sup) pos += 4;
  if (res) pos -= 4;
  const positionNote = f.bollinger
    ? `Bollinger %${Math.round(f.bollinger.konum * 100)} (${f.bollinger.durum}, ${f.bollinger.rejim})${sup ? ' · yakın destek' : ''}${res ? ' · yakın direnç' : ''}`
    : 'Bant verisi yok';
  const positionPart = addSigned('Konum', pos, 10, positionNote);
  if (positionPart.penalty) positionPart.note += ` · negatif konum cezası −${positionPart.penalty}`;

  // Hacim + volatilite (7 puan); hacim yoksa bileşen dışlanır ve kalan net
  // katkı 57'lik tam modele yeniden normalize edilir (C3).
  const volumeMissing = Boolean(f.volumeMissing);
  const volumePartial = Boolean(f.volumePartial);
  const volumeStatus = f.volumeStatus ?? (volumeMissing ? 'missing' : volumePartial ? 'partial' : 'ok');
  let vol = 0;
  if (!volumeMissing) {
    if (f.sonMumHacimKati != null && f.sonMumHacimKati >= 1.5) vol += 5;
    if (f.atrYuzde > 4) vol -= 3;
    else if (f.atrYuzde > 0 && f.atrYuzde <= 2.5) vol += 2;
  }
  const volumePart = addSigned(
    'Hacim / Oynaklık', vol, 7,
    volumeMissing ? `(hacim verisi yok${volumeStatus === 'zero' ? ' · explicit sıfır' : ''})`
      : `Hacim ${f.sonMumHacimKati != null ? `${fmtTr(f.sonMumHacimKati, 1)}×` : '–'}, ATR %${fmtTr(f.atrYuzde, 1)}${volumePartial ? ' · kısmi hacim verisi' : ''}`,
    { excluded: volumeMissing },
  );
  if (volumePart.penalty) volumePart.note += ` · negatif volatilite cezası −${volumePart.penalty}`;

  const partsSum = parts.reduce((s, p) => s + (p.pts ?? 0), 0);
  const penalty = parts.reduce((s, p) => s + (p.penalty ?? 0), 0);
  const baseline = 50;
  const availableMax = parts.reduce((s, p) => s + (p.excluded ? 0 : p.max), 0);
  const scale = volumeMissing && availableMax > 0 ? 57 / availableMax : 1;
  const net = partsSum - penalty;
  const scaledNet = Math.round(net * scale);
  const unboundedRaw = baseline + scaledNet;
  const raw = clamp(unboundedRaw, 100);

  // Hacim teyidi olmadan tavan skor yanıltıcıdır: pozitif bileşenlerle 100/100'a
  // ulaşmayı 85'te sınırla. Bu sınır, nötr bir piyasa için skor üretmez.
  const volumeConfirmed = !volumeMissing && !volumePartial
    && Number.isFinite(Number(f.sonMumHacimKati)) && f.sonMumHacimKati >= 1.5;
  const cap = volumeConfirmed ? 100 : 85;
  const capped = raw > cap;
  const score = capped ? cap : raw;
  const capReason = cap === 85 ? 'volume_unconfirmed' : null;
  const label = score >= 65
    ? (capped ? 'Güçlü görünüm (hacim teyidi yok)' : 'Güçlü görünüm')
    : score >= 45 ? 'Nötr görünüm' : score >= 30 ? 'Zayıf görünüm' : 'Çok zayıf görünüm';
  const tone = score >= 65 ? 'up' : score >= 45 ? 'mid' : 'down';
  const dataQuality = volumeMissing ? 'volume_missing' : volumePartial ? 'volume_partial' : 'ok';
  const barCount = Number(f.aralik?.mumSayisi ?? 0);
  const insufficientData = barCount > 0 && barCount < 20;

  // Güven: veri doluluğu + hacim teyidi + çok temaslı bölge + gösterge/konum kapsamı.
  const confidence = clamp(
    40
    + (volumeConfirmed ? 25 : 0)
    + ((f.bolgeler ?? []).some((z) => z.temas >= 3) ? 15 : 0)
    + (f.rsi14 != null && f.macd?.hist != null ? 10 : 0)
    + (f.atrYuzde > 0 && f.atrYuzde <= 4 ? 10 : 0)
    - (insufficientData ? 20 : 0), 100,
  );
  const indicatorValues = [o.mum20, o.mum50, o.mum200, f.rsi14, f.macd?.hist, f.bollinger?.konum];
  const dataCompleteness = Math.round(indicatorValues.filter((v) => v != null && Number.isFinite(Number(v))).length / indicatorValues.length * 100);

  // v7.3.0 (P2): geriye dönük uyumlu şema — `total` ve `components` ASLA null değil.
  const comp = (p) => (p ? {
    label: p.label, pts: p.pts, rawPts: p.rawPts, penalty: p.penalty,
    max: p.max, note: p.note, ...(p.excluded ? { excluded: true } : {}),
  } : null);
  const components = {
    trend: comp(parts[0]), momentum: comp(parts[1]), position: comp(parts[2]), volume: comp(parts[3]),
  };
  return {
    score,
    total: score,
    max: 100,
    label: `${label}${volumeMissing ? ' (hacim verisi yok)' : volumePartial ? ' (kısmi hacim verisi)' : ''}${insufficientData ? ' (sınırlı veri)' : ''}`,
    tone, parts, components, penalty, trendPenalty,
    componentPenalties: Object.fromEntries(parts.map((p) => [p.label, p.penalty])),
    dataQuality, dataCompleteness, factsFiyat: f.fiyat, confidence, volumeConfirmed, capped, cap, capReason,
    volumeStatus, volumePartial, insufficientData, barCount,
    warnings: [
      ...(volumeMissing ? ['Hacim bileşeni dışlandı; kalan bileşenler 57 puanlık tam modele normalize edildi.'] : []),
      ...(volumePartial ? ['Bazı hacim barları eksik/sıfır; hacim teyidi ve tavan daha muhafazakâr.'] : []),
      ...(insufficientData ? ['En az 20 bar olmadığı için skor sınırlı veri güveniyle üretilir.'] : []),
      ...(f.yapi?.status === 'insufficient_pivots' ? ['Yapı için yeterli lokal pivot bulunamadı; trend skoru yalnız kullanılabilir göstergelerle hesaplandı.'] : []),
    ],
    atrPct: f.atrYuzde ?? null,
    // Skor modeli şeffaf: taban + pozitif parçalar − tüm negatif cezalar;
    // hacim eksikse net katkı availableMax üzerinden normalize edilir.
    scoreBreakdown: {
      baseline, parts: partsSum, positiveParts: partsSum, penalty, net, scale,
      // `scaledParts` eski istemcilerin beklediği normalize edilmiş NET
      // katkıdır. Pozitif ham toplam için ayrıca `parts`/`positiveParts` var.
      scaledParts: scaledNet, scaledNet, raw, unboundedRaw,
      cap, capped, capReason,
      formula: 'min(cap, 50 + Σparça − ceza)',
      effectiveFormula: scale === 1 ? 'min(cap, 50 + Σparça − ceza)' : 'min(cap, 50 + (Σparça − ceza) × ölçek)',
      clampFormula: 'max(0, min(100, hamSkor)); nihai skor = min(raw, cap)',
      maxParts: 57, availableMax, volumeConfirmed,
    },
    scoringProfile: 'full-v2',
    legacyProfile: 'full-v1',
    scoringModel: 'signed-components-v2.1',
  };
}

export function scorecardText(bars, name) {
  const s = scorecard(bars);
  if (!s) return 'Skor için yeterli veri yok.';
  const lines = s.parts.map((p) => {
    const value = p.rawPts ?? p.pts;
    const pts = p.pts == null ? 'hariç' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}`;
    return `- ${p.label}: ${pts}${p.penalty ? ` (ceza −${p.penalty})` : ''} — ${p.note}`;
  });
  return `**Teknik skor: ${s.score}/100 — ${s.label}** (${name})\n${lines.join('\n')}${s.penalty ? `\n- Toplam ceza: −${s.penalty}` : ''}\nBu kart geçmiş mumların özetidir; yarınki yönü söylemez, yatırım tavsiyesi değildir.`;
}
